// A cookie and anti-forgery aware client for Awn's API, the same one the clean-install tests use.
"use strict";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function client(base, label = "anonymous") {
  const jar = new Map();
  let csrf = "";
  const self = {
    label,
    async request(route, method = "GET", body, { timeout } = {}) {
      const headers = { Cookie: [...jar].map((pair) => pair.join("=")).join("; ") };
      if (method !== "GET") headers["X-XSRF-TOKEN"] = csrf;
      let payload = body;
      if (body !== undefined && !(body instanceof FormData)) {
        headers["Content-Type"] = "application/json";
        payload = JSON.stringify(body);
      }
      let response;
      try {
        response = await fetch(base + route, { method, headers, body: payload, redirect: "manual", signal: timeout ? AbortSignal.timeout(timeout) : undefined });
      } catch (error) {
        if (error.name === "TimeoutError") return { status: 408, text: "timed out after " + timeout + " ms" };
        // A connection the server already closed: one more try on a new one.
        response = await fetch(base + route, { method, headers, body: payload, redirect: "manual" });
      }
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

module.exports = { client };
