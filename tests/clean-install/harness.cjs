// Isolated clean-install host: installs INSTALL-AWN.sql into a temporary database and never opens Awn.
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync, spawnSync, spawn } = require("node:child_process");

const root = path.resolve(__dirname, "../..");
const installName = "Awn_BusinessRulesValidation_20261030"; // the only names migrations 006/007 accept besides Awn
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function sql(database, query) {
  assert.notEqual(database.toLowerCase(), "awn", "Refusing to touch Awn");
  return execFileSync("sqlcmd", ["-S", "localhost", "-E", "-C", "-b", "-I", "-f", "65001", "-W", "-h", "-1", "-d", database, "-Q", "SET NOCOUNT ON;" + query],
    { encoding: "utf8", windowsHide: true }).trim();
}

function client(base, label = "anonymous") {
  const jar = new Map();
  let csrf = "";
  const self = {
    label,
    async request(route, method = "GET", body) {
      const headers = { Cookie: [...jar].map((pair) => pair.join("=")).join("; ") };
      if (method !== "GET") headers["X-XSRF-TOKEN"] = csrf;
      let payload = body;
      if (body !== undefined && !(body instanceof FormData)) {
        headers["Content-Type"] = "application/json";
        payload = JSON.stringify(body);
      }
      const response = await fetch(base + route, { method, headers, body: payload, redirect: "manual" });
      for (const cookie of response.headers.getSetCookie()) {
        const first = cookie.split(";")[0], at = first.indexOf("=");
        jar.set(first.slice(0, at), first.slice(at + 1));
      }
      csrf = response.headers.get("X-XSRF-TOKEN") || csrf;
      const text = await response.text();
      let json;
      try { json = JSON.parse(text); } catch { /* HTML or empty response */ }
      return { status: response.status, text, data: json?.data, id: json?.data?.id };
    },
    // retry: wait out a 429 (the production rate limiter stays unchanged); false returns the first answer.
    async login(username, password, { retry = true } = {}) {
      const page = await self.request("/index.html");
      csrf = page.text.match(/name="awn-csrf-token" content="([^"]+)"/)?.[1] || "";
      for (let attempt = 0; ; attempt++) {
        const response = await self.request("/api/auth/login", "POST", { username, password });
        if (response.status !== 429 || !retry || attempt === 8) return response;
        await sleep(10000);
      }
    },
  };
  return self;
}

// env: extra configuration for the host, e.g. { Session__IdleMinutes: "1" }.
async function start({ impersonate = true, port = 5077, env: extra = {} } = {}) {
  const suffix = crypto.randomBytes(3).toString("hex"), stamp = new Date().toISOString().replace(/\D/g, "");
  const database = `Awn_AcademicQA_${stamp.slice(0, 8)}_${stamp.slice(8, 14)}_${suffix}`;
  const token = crypto.randomBytes(16).toString("hex");
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "awn-clean-install-"));
  let owned = null, host = null, credentialFile = null, log = "";

  async function stop() {
    if (host && host.exitCode === null) {
      const closed = new Promise((resolve) => host.once("exit", resolve));
      host.kill();
      await Promise.race([closed, sleep(10000)]);
    }
    if (owned) {
      assert(owned === installName || /^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$/.test(owned));
      sql("master", `IF NOT EXISTS(SELECT 1 FROM [${owned}].sys.extended_properties WHERE class=0 AND name=N'Awn.QaRunToken' AND CONVERT(nvarchar(100),value)=N'${token}') THROW 52572,'Not owned by this run.',1;ALTER DATABASE [${owned}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE;DROP DATABASE [${owned}];`);
      owned = null;
    }
    if (credentialFile) fs.rmSync(credentialFile, { force: true });
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  }

  try {
    await fetch(`http://localhost:${port}/`).then(() => { throw new Error(`Port ${port} is already in use`); }, () => {});
    const data = sql("master", "SELECT CONVERT(nvarchar(400),SERVERPROPERTY('InstanceDefaultDataPath'));");
    sql("master", `IF DB_ID('${installName}') IS NOT NULL THROW 50000,'Install validation name is in use.',1;CREATE DATABASE [${installName}] ON (NAME=N'Awn',FILENAME=N'${data}${database}.mdf') LOG ON (NAME=N'Awn_log',FILENAME=N'${data}${database}_log.ldf');`);
    sql(installName, `EXEC sys.sp_addextendedproperty @name=N'Awn.QaRunToken',@value=N'${token}';`);
    owned = installName;
    const script = path.join(work, "install.sql");
    fs.writeFileSync(script, fs.readFileSync(path.join(root, "database/scripts/INSTALL-AWN.sql"), "utf8")
      .replace("USE [Awn];", `USE [${installName}];`)
      .replace("@ExpectedDatabase sysname=N'Awn'", `@ExpectedDatabase sysname=N'${installName}'`));
    execFileSync("sqlcmd", ["-S", "localhost", "-E", "-C", "-b", "-f", "65001", "-d", installName, "-i", script], { windowsHide: true, stdio: "pipe", maxBuffer: 16e6 });
    sql("master", `ALTER DATABASE [${installName}] MODIFY NAME=[${database}];`);
    owned = database;

    const bin = path.join(work, "bin"), hook = path.join(work, "hook");
    const build = (project, output) => execFileSync("dotnet", ["build", path.join(root, project), "-c", "Release", "-o", output, "--nologo"], { stdio: "pipe", windowsHide: true, maxBuffer: 16e6 });
    build("awn-mvc/awn-mvc.csproj", bin);
    if (impersonate) build("tests/clean-install/backend-impersonation/BackendImpersonation.csproj", hook);

    const dll = path.join(bin, "awn-mvc.dll"), content = path.join(root, "awn-mvc");
    const environment = {
      ...process.env,
      ConnectionStrings__Awn: `Server=localhost;Database=${database};Integrated Security=True;Encrypt=True;TrustServerCertificate=True;Application Name=Awn clean install QA`,
      DataProtection__KeysPath: path.join(work, "keys"), Storage__Root: path.join(work, "files"), Storage__Namespace: database,
      Frontend__DemoMode: "false", SmartAssistant__Enabled: "false", AccountProvisioning__InitialPassword: "",
    };
    // The installer runs this command with its own administrative SQL identity, before the service account is used.
    const cli = (mode) => spawnSync("dotnet", [dll, "--contentRoot", content, "--create-initial-admin", "qa.owner"],
      { env: { ...environment, ASPNETCORE_ENVIRONMENT: mode }, encoding: "utf8", windowsHide: true, timeout: 60000 });
    const setup = { production: cli("Production") };
    let created = setup.production;
    if (created.status !== 0) created = cli("Development");
    const name = created.stdout?.match(/initial-admin-[0-9a-f]{32}\.txt/)?.[0];
    assert(name, "No initial admin was created: " + created.stderr);
    credentialFile = path.join(process.env.LOCALAPPDATA, "Awn", "Setup", name);
    const temporaryPassword = fs.readFileSync(credentialFile, "utf8").match(/^Password: (.+)$/m)[1].trim();
    setup.repeat = cli("Production");
    setup.accounts = Number(sql(database, "SELECT COUNT(*) FROM security.UserAccount;"));

    const env = { ...environment, ...extra, ASPNETCORE_ENVIRONMENT: "Development" };
    const marker = path.join(work, "impersonated");
    if (impersonate) {
      sql(database, "CREATE USER qa_backend WITHOUT LOGIN;ALTER ROLE awn_backend ADD MEMBER qa_backend;");
      env.DOTNET_STARTUP_HOOKS = path.join(hook, "BackendImpersonation.dll");
      env.AWN_QA_IMPERSONATION_MARKER = marker;
      env.ConnectionStrings__Awn += ";Pooling=False"; // an impersonated session must not return to the pool
    }
    const base = `http://localhost:${port}`;
    host = spawn("dotnet", [dll, "--contentRoot", content, "--urls", base], { env, windowsHide: true });
    for (const stream of [host.stdout, host.stderr]) stream.on("data", (chunk) => { log += chunk; });
    for (let attempt = 0; ; attempt++) {
      assert.equal(host.exitCode, null, "Host exited: " + log.slice(-1500));
      if (await fetch(base + "/index.html").then((r) => r.ok, () => false)) break;
      assert(attempt < 120, "Host did not become ready");
      await sleep(250);
    }
    return {
      base, database, setup, temporaryPassword, stop,
      client: (label) => client(base, label),
      sql: (query) => sql(database, query),
      log: () => log,
      impersonated: () => fs.existsSync(marker),
    };
  } catch (error) {
    await stop();
    throw error;
  }
}

module.exports = { start, sleep };
