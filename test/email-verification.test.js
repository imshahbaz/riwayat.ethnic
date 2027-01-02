import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { makeRepository } from "../server/lib/repository.js";
import {
  createEmailVerification,
  OTP_COOLDOWN,
  OTP_TTL,
} from "../server/services/email-verification.js";
import {
  createEmailProvider,
  BrevoEmailProvider,
  DemoEmailProvider,
} from "../server/services/email.js";
const email = "test@example.com",
  id = createHash("sha256").update(email).digest("hex");
const flow = {
  flow: "register",
  email,
  name: "Test",
  passwordHash: "test-only-hash",
};
async function fixture(demo = true) {
  const repo = await makeRepository({ demo: true });
  let time = 1000000;
  const messages = [];
  const verification = createEmailVerification({
    repo,
    secret: "test-only-secret",
    provider: {
      async send(message) {
        messages.push(message);
      },
    },
    demo,
    now: () => time,
  });
  return {
    repo,
    verification,
    messages,
    advance: (ms) => {
      time += ms;
    },
  };
}
test("OTP challenge is browser-bound, hashed, single-use, expiring and rate-limited", async () => {
  const { repo, verification, advance, messages } = await fixture();
  const first = await verification.start(id, flow);
  assert.equal(first.verification.demoOtp, true);
  assert.equal(first.verification.expiresIn, 600);
  const stored = await repo.get("email_verifications", id);
  assert.notEqual(stored.otpHash, "123456");
  assert.notEqual(stored.tokenHash, first.token.split(".")[1]);
  assert.equal(await verification.pending("not-a-token"), null);
  await assert.rejects(
    verification.verify(id + "." + "0".repeat(64), "123456"),
    /Start registration/,
  );
  await assert.rejects(verification.start(id, flow), /wait/);
  await assert.rejects(verification.resend(first.token), /wait/);
  for (let i = 0; i < 5; i++)
    await assert.rejects(
      verification.verify(first.token, "999999"),
      /Incorrect|Too many/,
    );
  await assert.rejects(
    verification.verify(first.token, "123456"),
    /attempt limit/,
  );
  advance(OTP_COOLDOWN);
  const resent = await verification.resend(first.token);
  assert.equal(resent.token, first.token);
  assert.equal(messages.length, 2);
  advance(OTP_TTL);
  await assert.rejects(verification.verify(first.token, "123456"), /expired/);
  const next = await verification.resend(first.token);
  assert.equal(messages.length, 3);
  const results = await Promise.allSettled([
    verification.verify(next.token, "123456"),
    verification.verify(next.token, "123456"),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(await verification.pending(next.token), null);
  const used = await repo.get("email_verifications", id);
  assert.equal(used.passwordHash, null);
  assert.equal(used.otpHash, null);
  advance(OTP_COOLDOWN);
  const fourth = await verification.start(id, flow);
  advance(OTP_COOLDOWN);
  await verification.resend(fourth.token);
  advance(OTP_COOLDOWN);
  await assert.rejects(
    verification.resend(fourth.token),
    /Too many verification emails/,
  );
  await repo.close();
});
test("production OTP uses generated six-digit code and no code is returned in API view", async () => {
  const { repo, verification, messages } = await fixture(false);
  const result = await verification.start(id, flow);
  assert.equal(result.verification.demoOtp, false);
  assert.equal(result.verification.code, undefined);
  const code = messages[0].text.match(/code is (\d{6})/)[1];
  assert.match(code, /^\d{6}$/);
  assert.equal((await verification.verify(result.token, code)).email, email);
  await repo.close();
});
test("failed send invalidates code, allows retry, and returns a safe error", async () => {
  const repo = await makeRepository({ demo: true });
  const verification = createEmailVerification({
    repo,
    secret: "test-only-secret",
    provider: {
      async send() {
        throw Error("private provider information");
      },
    },
    demo: true,
  });
  await assert.rejects(
    verification.start(id, flow),
    (e) => e.status === 503 && !e.message.includes("private provider"),
  );
  const saved = await repo.get("email_verifications", id);
  assert.equal(saved.otpHash, null);
  assert.equal(saved.expiresAt, 0);
  await repo.close();
});
test("Brevo strategy sends transactional email; demo strategy forbidden outside demo", async () => {
  assert.ok(
    createEmailProvider({ NODE_ENV: "development" }, { demo: true }) instanceof
      DemoEmailProvider,
  );
  assert.throws(
    () =>
      createEmailProvider(
        { NODE_ENV: "production", EMAIL_PROVIDER: "demo" },
        { demo: true },
      ),
    /Invalid EMAIL_PROVIDER/,
  );
  assert.throws(
    () => createEmailProvider({ EMAIL_PROVIDER: "demo" }, { demo: false }),
    /Invalid EMAIL_PROVIDER/,
  );
  assert.throws(
    () => createEmailProvider({ NODE_ENV: "production" }, { demo: false }),
    /BREVO_API_KEY/,
  );
  const calls = [];
  const provider = new BrevoEmailProvider({
    apiKey: "test-placeholder",
    senderEmail: "sender@example.com",
    fetchImpl: async (...args) => {
      calls.push(args);
      return { ok: true };
    },
  });
  await provider.send({
    to: email,
    subject: "Verification",
    text: "Example message",
  });
  const [url, options] = calls[0];
  assert.equal(url, "https://api.brevo.com/v3/smtp/email");
  assert.equal(options.method, "POST");
  assert.equal(options.headers["api-key"], "test-placeholder");
  assert.deepEqual(JSON.parse(options.body), {
    sender: { email: "sender@example.com", name: "Riwayat" },
    to: [{ email }],
    subject: "Verification",
    textContent: "Example message",
  });
});
test("legacy account needs verification before old sessions or password login can access orders", async () => {
  const [
    { default: express },
    { default: cookieParser },
    { default: jwt },
    { scryptSync },
    { mountCustomerRoutes },
  ] = await Promise.all([
    import("express"),
    import("cookie-parser"),
    import("jsonwebtoken"),
    import("node:crypto"),
    import("../server/routes/customer.js"),
  ]);
  const repo = await makeRepository({ demo: true }),
    secret = "test-only-secret-long-enough-for-session";
  const password = "legacy-password",
    salt = "legacy-test-salt";
  const passwordHash =
    salt +
    ":" +
    scryptSync(password, salt, 64, {
      N: 32768,
      r: 8,
      p: 3,
      maxmem: 48 * 1024 * 1024,
    }).toString("hex");
  await repo.insert("customers", {
    _id: id,
    name: "Legacy Customer",
    email,
    passwordHash,
  });
  await repo.insert("orders", {
    _id: "legacy-account-order",
    customerId: id,
    status: "confirmed",
    lines: [],
    createdAt: new Date().toISOString(),
  });
  const app = express();
  app.use(express.json(), cookieParser());
  const verification = createEmailVerification({
    repo,
    secret,
    provider: new DemoEmailProvider(),
    demo: true,
  });
  const noop = (req, res, next) => next();
  mountCustomerRoutes(app, {
    repo,
    secret,
    cookie: { httpOnly: true, sameSite: "strict", path: "/" },
    limits: {
      customerLoginLimit: noop,
      customerRegisterLimit: noop,
      verificationLimit: noop,
    },
    fail: (res, message, status = 400) =>
      res.status(status).json({ error: message }),
    verification,
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = "http://127.0.0.1:" + server.address().port + "/api";
  const call = (path, body, cookie) =>
    fetch(base + "/customer" + path, {
      method: body ? "POST" : "GET",
      headers: {
        ...(body ? { "content-type": "application/json" } : {}),
        ...(cookie ? { cookie } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const oldCookie =
    "riwayat_customer=" +
    jwt.sign({ role: "customer" }, secret, {
      algorithm: "HS256",
      issuer: "riwayat",
      audience: "customer",
      subject: id,
      expiresIn: "7d",
    });
  try {
    assert.equal((await call("/orders", null, oldCookie)).status, 401);
    const login = await call("/login", { email, password });
    assert.equal(login.status, 202);
    const pending = login.headers
      .getSetCookie()
      .find((c) => c.startsWith("riwayat_verify="))
      .split(";")[0];
    assert.equal((await call("/orders", null, pending)).status, 401);
    const verified = await call(
      "/verification/verify",
      { code: "123456" },
      pending,
    );
    assert.equal(verified.status, 200);
    const session = verified.headers
      .getSetCookie()
      .find((c) => c.startsWith("riwayat_customer="))
      .split(";")[0];
    assert.ok((await repo.get("customers", id)).emailVerifiedAt);
    assert.equal((await call("/orders", null, oldCookie)).status, 401);
    const orders = await call("/orders", null, session);
    assert.equal(orders.status, 200);
    assert.deepEqual(
      (await orders.json()).orders.map((o) => o.orderId),
      ["legacy-account-order"],
    );
    assert.equal((await call("/login", { email, password })).status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await repo.close();
  }
});
