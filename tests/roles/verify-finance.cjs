const { reportRoot: awnReportRoot } = require("../../scripts/output-paths.cjs");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  { randomUUID: uuid } = require("node:crypto");
const root = path.resolve(__dirname, "../.."),
  base = process.env.AWN_ROLE_QA_URL || "http://localhost:5067";
const state = JSON.parse(
  fs.readFileSync(path.join(awnReportRoot, "artifacts/academic-qa-context.json"), "utf8").replace(/^\uFEFF/, ""),
);
assert(/^Awn_AcademicQA_\d{8}_\d{6}_[a-f0-9]{6}$/.test(state.Database));
const flow = JSON.parse(fs.readFileSync(path.join(awnReportRoot, "artifacts/finance-flow-fixture.json"), "utf8"));
const password = fs
  .readFileSync(process.env.AWN_ADMIN_CREDENTIAL_FILE, "utf8")
  .match(/^Password: (.+)$/m)[1]
  .trim();
const linkBody=(r,allowed,note)=>Object.fromEntries(["studentId","guardianId","relationshipCode","isPrimaryContact","canViewAttendance","canViewGrades","validFrom","validTo","status","revision"].map(k=>[k,r[k]]).concat([["canViewFinance",allowed],["note",note]]));
let checks = 0;
async function expect(r, status, label) {
  const raw = await r.text();
  assert.equal(r.status, status, label + ": " + raw);
  checks++;
  return raw && r.headers.get("content-type")?.includes("application/json") ? JSON.parse(raw) : raw;
}
function eq(a, b, label) {
  assert.deepEqual(a, b, label);
  checks++;
}
function client() {
  const jar = new Map();
  let csrf = "";
  return {
    async request(p, o = {}) {
      const r = await fetch(base + p, {
        ...o,
        redirect: "manual",
        headers: { ...o.headers, Cookie: [...jar].map(([k, v]) => k + "=" + v).join("; ") },
      });
      for (const c of r.headers.getSetCookie()) {
        const x = c.split(";")[0],
          i = x.indexOf("=");
        jar.set(x.slice(0, i), x.slice(i + 1));
      }
      csrf = r.headers.get("X-XSRF-TOKEN") || csrf;
      return r;
    },
    send(p, b, m = "POST") {
      return this.request(p, {
        method: m,
        headers: { "Content-Type": "application/json", "X-XSRF-TOKEN": csrf },
        body: JSON.stringify(b),
      });
    },
    async data(p) {
      return (await expect(await this.request(p), 200, p)).data;
    },
    async login(username) {
      csrf = (await (await this.request("/index.html")).text()).match(
        /name="awn-csrf-token" content="([^"]+)"/,
      )[1];
      await expect(await this.send("/api/auth/login", { username, password }), 200, "login " + username);
    },
  };
}
(async () => {
  const school = flow.school,
    prefix = "/api/finance/" + school,
    finance = client(),
    reviewer = client(),
    principal = client(),
    parent = client(),
    teacher = client(),
    admin = client(),
    stranger = client();
  await expect(await finance.request(prefix + "/accounts"), 401, "Anonymous finance denied");
  await admin.login("awn.admin");
  const makerUsername = "role.qa.finance-admin." + uuid().slice(0, 8);
  const makerId = (await expect(await admin.send("/api/admin/users", {
    name: "Finance QA Administrator",
    username: makerUsername,
    role: "admin",
    // A finance admin works in one school's finance department (migration 070).
    scope: "school:" + school,
    departments: ["finance"],
  }), 201, "Create finance administrator")).data.user.id;
  await finance.login(makerUsername);
  const makerGrant = (await finance.data("/api/auth/contexts")).records.find(
    (r) => r.role === "admin" && String(r.schoolId).toLowerCase() === String(school).toLowerCase(),
  ).grantId;
  await principal.login("principal");
  await parent.login(flow.parent.username);
  await teacher.login("teacher");
  await stranger.login("parent");
  const reviewerUsername = "role.qa.finance-reviewer." + uuid().slice(0, 8);
  const reviewerId = (await expect(await admin.send("/api/admin/users", {
    name: "Finance QA Reviewer",
    username: reviewerUsername,
    role: "admin",
    scope: "school:" + school,
    departments: ["finance"],
  }), 201, "Create independent administrator reviewer")).data.user.id;
  await reviewer.login(reviewerUsername);
  const reviewerGrant = (await reviewer.data("/api/auth/contexts")).records.find(
    (r) => r.role === "admin" && String(r.schoolId).toLowerCase() === String(school).toLowerCase(),
  ).grantId;
  const principalGrant = (await principal.data("/api/auth/contexts")).records.find(
    (r) => r.role === "principal" && r.schoolId === school,
  ).grantId;
  for (const c of [teacher, principal])
    await expect(await c.request(prefix + "/catalog"), 403, "No implicit finance access");
  await expect(
    await parent.request("/api/finance/" + state.OtherSchoolId + "/accounts"),
    404,
    "Parent cannot cross school",
  );
  await expect(await finance.request(prefix + "/accounts?limit=999"), 400, "Pagination bound");
  const itemBody = {
    requestId: uuid(),
    code: "FIN-" + uuid().slice(0, 8),
    name: "QA tuition",
    description: "Finance integration",
  };
  const item = (await expect(await finance.send(prefix + "/items", itemBody), 201, "Create fee item")).data
    .id;
  eq(
    (await expect(await finance.send(prefix + "/items", itemBody), 201, "Retry fee item")).data.id,
    item,
    "Idempotent item",
  );
  await expect(
    await finance.send(prefix + "/items", { ...itemBody, name: "Different payload" }),
    409,
    "Request id conflict",
  );
  await expect(
    await principal.send(prefix + "/items", { ...itemBody, requestId: uuid() }),
    403,
    "Principal cannot prepare charges",
  );
  const accountBody = { requestId: uuid(), studentId: flow.student.id, yearId: flow.year, currency: "JOD" };
  const account = (
    await expect(await finance.send(prefix + "/accounts", accountBody), 201, "Create student account")
  ).data.id;
  await expect(
    await finance.send(prefix + "/accounts", { ...accountBody, requestId: uuid() }),
    409,
    "Unique student year",
  );
  const chargePath = prefix + "/accounts/" + account + "/charges";
  const chargeBody = {
    requestId: uuid(),
    feeItemId: item,
    amount: 1000,
    description: "QA annual tuition",
    installments: [
      { dueDate: "2026-10-01", amount: 400 },
      { dueDate: "2026-12-01", amount: 600 },
    ],
  };
  await expect(
    await finance.send(chargePath, { ...chargeBody, installments: [{ dueDate: "2026-10-01", amount: 999 }] }),
    400,
    "Unbalanced plan rejected atomically",
  );
  await expect(
    await finance.send(chargePath, { ...chargeBody, feeItemId: uuid() }),
    404,
    "Unknown fee item rejected",
  );
  const charge = (await expect(await finance.send(chargePath, chargeBody), 201, "Create charge and plan"))
    .data.id;
  eq(
    (await expect(await finance.send(chargePath, chargeBody), 201, "Retry entire charge")).data.id,
    charge,
    "No duplicate charge",
  );
  let statement = await finance.data(prefix + "/accounts/" + account);
  eq(
    statement.totals,
    { gross: 1000, net: 1000, discount: 0, paid: 0, balance: 1000, overdue: 400 },
    "Initial ledger exact",
  );
  eq(statement.charges.length, 1, "One charge");
  const schedule = {
    requestId: uuid(),
    revision: statement.charges[0].revision,
    installments: [
      { dueDate: "2026-10-01", amount: 300 },
      { dueDate: "2026-12-01", amount: 700 },
    ],
  };
  await expect(
    await finance.send(prefix + "/charges/" + charge + "/schedule", schedule),
    200,
    "Schedule before payment",
  );
  await expect(
    await finance.send(prefix + "/charges/" + charge + "/schedule", { ...schedule, requestId: uuid() }),
    409,
    "Stale revision denied",
  );
  statement = await finance.data(prefix + "/accounts/" + account);
  const first = statement.installments[0].id,
    second = statement.installments[1].id;
  const paymentBody = { requestId: uuid(), amount: 200, method: "cash", reference: null };
  const payPath = prefix + "/installments/" + first + "/payments";
  await expect(await finance.send(payPath, { ...paymentBody, amount: -1 }), 400, "Negative payment denied");
  await expect(
    await finance.send(payPath, { ...paymentBody, amount: 0.0001 }),
    400,
    "Invalid currency precision denied",
  );
  await expect(await finance.send(payPath, { ...paymentBody, amount: 301 }), 409, "Overpayment denied");
  await expect(
    await finance.request(payPath, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(paymentBody),
    }),
    400,
    "Anti-forgery enforced",
  );
  const pay = (await expect(await finance.send(payPath, paymentBody), 201, "Record cash")).data.id;
  eq(
    (await expect(await finance.send(payPath, paymentBody), 201, "Retry cash after response loss")).data.id,
    pay,
    "No repeated cash",
  );
  await expect(
    await finance.send(payPath, { ...paymentBody, amount: 201 }),
    409,
    "Same payment reference cannot change",
  );
  const parallel = { ...paymentBody, requestId: uuid(), amount: 100 };
  const retries = await Promise.all([finance.send(payPath, parallel), finance.send(payPath, parallel)]);
  const ids = [];
  for (const r of retries) ids.push((await expect(r, 201, "Concurrent same payment")).data.id);
  eq(ids[0], ids[1], "Concurrent idempotency");
  const competing = await Promise.all([
    finance.send(prefix + "/installments/" + second + "/payments", {
      ...paymentBody,
      requestId: uuid(),
      amount: 500,
    }),
    finance.send(prefix + "/installments/" + second + "/payments", {
      ...paymentBody,
      requestId: uuid(),
      amount: 500,
    }),
  ]);
  eq(competing.map((r) => r.status).sort(), [201, 409], "Competing payments cannot exceed balance");
  for (const r of competing) await r.text();
  statement = await finance.data(prefix + "/accounts/" + account);
  eq(statement.totals.paid, 800, "Exact net paid");
  eq(statement.totals.balance, 200, "Exact remaining");
  eq(statement.payments.length, 3, "Exactly three receipts");
  eq(statement.installments[0].storedStatus, "paid", "Installment state reflects payment");
  await expect(
    await finance.send(prefix + "/charges/" + charge + "/schedule", {
      ...schedule,
      requestId: uuid(),
      revision: statement.charges[0].revision,
    }),
    409,
    "Paid installment history preserved",
  );
  const receipt = statement.payments.find((r) => r.id === pay).receiptId;
  await expect(
    await parent.request(prefix + "/accounts/" + account),
    404,
    "No finance permission on family link",
  );
  await expect(
    await parent.request(prefix + "/receipts/" + receipt),
    404,
    "Receipt protected by family right",
  );
  eq(
    (await parent.data(prefix + "/accounts?studentId=" + flow.student.id)).records,
    [],
    "No accounts without family finance right",
  );
  const links = admin;
  let row = (await links.data("/api/school-links/" + school + "/guardians")).records.find(
    (r) => r.id === flow.link,
  );
  assert(row);
  checks++;
  await expect(
    await links.send(
      "/api/school-links/" + school + "/guardians/" + row.id,
      linkBody(row,true,"Enable finance follow-up for isolated QA"),
      "PATCH",
    ),
    200,
    "Authorize parent finance follow-up",
  );
  eq((await parent.data(prefix + "/accounts/" + account)).totals.balance, 200, "Parent sees live balance");
  await expect(
    await parent.send(payPath, { ...paymentBody, requestId: uuid() }),
    403,
    "Parent cannot record payment",
  );
  await expect(await parent.request(prefix + "/catalog"), 403, "Parent cannot list school children");
  await expect(await parent.request(prefix + "/approvals"), 403, "Parent cannot see internal approvals");
  await expect(await stranger.request(prefix + "/accounts/" + account), 404, "Unrelated parent denied");
  await expect(
    await stranger.request("/finance/receipts/" + school + "/" + receipt),
    404,
    "Unrelated parent cannot print receipt",
  );
  const html = await expect(
    await parent.request("/finance/receipts/" + school + "/" + receipt),
    200,
    "Parent print receipt",
  );
  assert(html.includes("إيصال استلام") && html.includes(statement.payments.find((r) => r.id === pay).serial));
  checks++;
  async function ask(type, amount, paymentId = null, target = charge) {
    return (
      await expect(
        await finance.send(prefix + "/charges/" + target + "/approvals", {
          requestId: uuid(),
          type,
          amount,
          paymentId,
          reason: "QA independent approval",
        }),
        201,
        "Request " + type,
      )
    ).data.id;
  }
  async function decision(id, decision = "approved", actor = reviewer, requestId = uuid()) {
    const r = (await actor.data(prefix + "/approvals")).records.find((r) => r.id === id);
    assert(r);
    checks++;
    const body = { requestId, revision: r.revision, decision, note: "QA independent finance decision" };
    return { body, response: await actor.send(prefix + "/approvals/" + id + "/decision", body) };
  }
  const discount = await ask("discount", 50);
  eq(
    (await finance.data(prefix + "/accounts/" + account)).totals.net,
    1000,
    "Pending discount has no effect",
  );
  const pending = (await finance.data(prefix + "/approvals")).records.find((r) => r.id === discount);
  eq(pending.isOwnRequest, true, "Maker sees their own pending request");
  const reviewerQueue = await reviewer.data(prefix + "/approvals");
  eq(reviewerQueue.canApprove, true, "Independent finance reviewer can decide");
  eq(reviewerQueue.records.find((r) => r.id === discount).isOwnRequest, false, "Reviewer sees a request prepared by another employee");
  await expect(await principal.request(prefix + "/approvals"), 403, "Principal cannot access financial review queue");
  await expect(
    await finance.send(prefix + "/approvals/" + discount + "/decision", {
      requestId: uuid(),
      revision: pending.revision,
      decision: "approved",
      note: "Forbidden self approval",
    }),
    403,
    "Finance preparer cannot approve their own request",
  );
  await expect(await principal.send(prefix + "/approvals/" + discount + "/decision", {
    requestId: uuid(), revision: pending.revision, decision: "approved", note: "Principal decision forbidden",
  }), 403, "Principal cannot approve another user's financial request");
  await expect(await reviewer.send(`/api/finance/${state.OtherSchoolId}/approvals/${discount}/decision`, {
    requestId: uuid(), revision: pending.revision, decision: "approved", note: "Cross-school decision",
  }), 404, "Request cannot be addressed through another school");
  const approved = await decision(discount);
  await expect(approved.response, 200, "Independent finance reviewer approves discount");
  eq(
    (await parent.data(prefix + "/accounts/" + account)).totals,
    { gross: 1000, net: 950, discount: 50, paid: 800, balance: 150, overdue: 0 },
    "Approved discount reflected to parent",
  );
  await expect(
    await reviewer.send(prefix + "/approvals/" + discount + "/decision", approved.body),
    200,
    "Repeat decision safe",
  );
  await expect(
    await reviewer.send(prefix + "/approvals/" + discount + "/decision", {
      ...approved.body,
      requestId: uuid(),
    }),
    409,
    "Already decided immutable",
  );
  const refund = await ask("refund", 100, pay);
  eq((await finance.data(prefix + "/accounts/" + account)).totals.paid, 800, "Pending refund has no effect");
  const refunded = await decision(refund);
  await expect(refunded.response, 200, "Independent finance reviewer approves refund");
  statement = await parent.data(prefix + "/accounts/" + account);
  eq(statement.totals.paid, 700, "Refund deducted from net paid");
  eq(statement.totals.balance, 250, "Refund reopens receivable");
  eq(
    statement.payments.find((r) => r.id === pay).refunded,
    100,
    "Receipt original retained and reversal appended",
  );
  eq(statement.refunds.length, 1, "One immutable reversal");
  await expect(
    await reviewer.send(prefix + "/approvals/" + refund + "/decision", refunded.body),
    200,
    "Refund retry does not append twice",
  );
  await expect(
    await finance.send(prefix + "/charges/" + charge + "/approvals", {
      requestId: uuid(),
      type: "refund",
      paymentId: pay,
      amount: 101,
      reason: "Over-refund",
    }),
    409,
    "Excess refund denied",
  );
  const reject = await ask("discount", 10);
  await expect((await decision(reject, "rejected")).response, 200, "Reject discount");
  eq(
    (await finance.data(prefix + "/accounts/" + account)).totals.net,
    950,
    "Rejected discount leaves ledger",
  );
  const cancelCharge = (
    await expect(
      await finance.send(chargePath, {
        ...chargeBody,
        requestId: uuid(),
        amount: 50,
        installments: [{ dueDate: "2026-12-01", amount: 50 }],
      }),
      201,
      "Create cancellable charge",
    )
  ).data.id;
  const cancel = await ask("cancel_charge", 50, null, cancelCharge);
  await expect((await decision(cancel)).response, 200, "Approve charge cancellation");
  statement = await finance.data(prefix + "/accounts/" + account);
  eq(statement.totals.net, 950, "Cancellation excluded from totals");
  eq(
    statement.charges.find((r) => r.id === cancelCharge).storedStatus,
    "cancelled",
    "Cancelled charge retained",
  );
  // Maker/checker also holds when a person has both roles in separate contexts.
  await expect(
    await admin.send("/api/admin/access?schoolId=" + school, {
      userId: makerId,
      role: "principal",
      note: "QA maker-checker role context test",
    }),
    201,
    "QA second role",
  );
  const selfRequest = await ask("discount", 1);
  const selfPending = (await finance.data(prefix + "/approvals")).records.find((r) => r.id === selfRequest);
  const contexts = await finance.data("/api/auth/contexts");
  await expect(
    await finance.send("/api/auth/contexts", {
      grantId: contexts.records.find((r) => r.role === "principal").grantId,
    }),
    200,
    "Switch maker into principal context",
  );
  await expect(await finance.send(prefix + "/approvals/" + selfRequest + "/decision", {
    requestId: uuid(), revision: selfPending.revision, decision: "approved", note: "Cross-context self decision forbidden",
  }), 403, "Same person cannot approve own request across roles");
  await expect(
    await finance.send("/api/auth/contexts", {
      grantId: makerGrant,
    }),
    200,
    "Restore administrator context",
  );
  row = (await links.data("/api/school-links/" + school + "/guardians")).records.find(
    (r) => r.id === flow.link,
  );
  await expect(
    await links.send(
      "/api/school-links/" + school + "/guardians/" + row.id,
      linkBody(row,false,"Revoke finance follow-up in QA"),
      "PATCH",
    ),
    200,
    "Revoke family finance permission",
  );
  await expect(
    await parent.request(prefix + "/accounts/" + account),
    404,
    "Revoked family right immediately enforced",
  );
  await expect(
    await parent.request("/finance/receipts/" + school + "/" + receipt),
    404,
    "Revoked receipt right immediately enforced",
  );
  fs.writeFileSync(path.join(awnReportRoot, "artifacts/finance-sql-fixture.json"), JSON.stringify({
    school, payment: pay, charge, maker: makerId,
    checker: reviewerId, checkerGrant: reviewerGrant, schoolDate: statement.today,
    principal: (await principal.data("/api/auth/me")).user.id, principalGrant,
  }));
  const result = {
    verifiedAt: new Date().toISOString(),
    database: state.Database,
    checks,
    result: "PASS",
    scope:
      "Finance read/write, exact balances, payment idempotency/concurrency, independent approvals, family privacy and receipts",
  };
  fs.writeFileSync(path.join(awnReportRoot, "artifacts/finance-api-result.json"), JSON.stringify(result, null, 2));
  console.log("PASS " + checks + " finance integration checks.");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
