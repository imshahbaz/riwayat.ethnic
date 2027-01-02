import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";

export const OTP_TTL = 10 * 60 * 1000;
export const OTP_COOLDOWN = 60 * 1000;
const WINDOW = 60 * 60 * 1000,
  MAX_SENDS = 5,
  MAX_ATTEMPTS = 5;
const digest = (value) => createHash("sha256").update(value).digest("hex");
const equal = (a, b) =>
  typeof a === "string" &&
  typeof b === "string" &&
  a.length === b.length &&
  timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
export class VerificationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function createEmailVerification({
  repo,
  secret,
  provider,
  demo,
  now = Date.now,
}) {
  const collection = "email_verifications";
  const codeHash = (id, key, code) =>
    createHmac("sha256", secret)
      .update(JSON.stringify(["email-otp", id, key, code]))
      .digest("hex");
  const tokenParts = (token) =>
    typeof token === "string" && /^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(token)
      ? token.split(".")
      : null;
  async function read(token) {
    const parts = tokenParts(token);
    if (!parts) return null;
    const record = await repo.get(collection, parts[0]);
    return record && !record.used && equal(record.tokenHash, digest(parts[1]))
      ? record
      : null;
  }
  const view = (record) => ({
    verificationRequired: true,
    email: record.email,
    expiresIn: Math.max(0, Math.ceil((record.expiresAt - now()) / 1000)),
    resendIn: Math.max(0, Math.ceil((record.resendAt - now()) / 1000)),
    demoOtp: demo,
  });
  async function send(record, code) {
    try {
      await provider.send({
        to: record.email,
        subject: "Riwayat email verification",
        text:
          "Your Riwayat verification code is " +
          code +
          ". It expires in 10 minutes. Never share this code. If you did not request it, ignore this email.",
      });
    } catch {
      // Invalidate the undelivered code while retaining the hourly send budget.
      await repo.update(collection, record._id, record.version, {
        expiresAt: 0,
        resendAt: 0,
        otpHash: null,
      });
      throw new VerificationError(
        "Unable to send the verification email. Please try again shortly.",
        503,
      );
    }
  }
  async function issue(id, flow, previous, token) {
    const time = now(),
      windowStart =
        previous && time - previous.windowStart < WINDOW
          ? previous.windowStart
          : time;
    const sends = windowStart === previous?.windowStart ? previous.sends : 0;
    if (previous && time < previous.resendAt)
      throw new VerificationError(
        "Please wait before requesting another code.",
        429,
      );
    if (sends >= MAX_SENDS)
      throw new VerificationError(
        "Too many verification emails. Try again in an hour.",
        429,
      );
    const key = digest(token),
      code = demo ? "123456" : String(randomInt(0, 1000000)).padStart(6, "0");
    const fields = {
      ...flow,
      tokenHash: key,
      otpHash: codeHash(id, key, code),
      expiresAt: time + OTP_TTL,
      resendAt: time + OTP_COOLDOWN,
      windowStart,
      sends: sends + 1,
      attempts: 0,
      used: false,
    };
    const record = {
      _id: id,
      ...fields,
      version: previous ? previous.version + 1 : 0,
    };
    if (previous) {
      if (!(await repo.update(collection, id, previous.version, fields)))
        throw new VerificationError(
          "A verification request changed. Please try again.",
          409,
        );
    } else {
      try {
        await repo.insert(collection, record);
      } catch (e) {
        if (e.code === 11000)
          throw new VerificationError(
            "A verification request already exists. Please wait and try again.",
            429,
          );
        throw e;
      }
    }
    await send(record, code);
    return { token: id + "." + token, verification: view(record) };
  }
  return {
    async start(id, flow) {
      return issue(
        id,
        flow,
        await repo.get(collection, id),
        randomBytes(32).toString("hex"),
      );
    },
    async pending(token) {
      const record = await read(token);
      return record ? view(record) : null;
    },
    async resend(token) {
      const record = await read(token);
      if (!record)
        throw new VerificationError(
          "Start registration or sign in again.",
          401,
        );
      const { email, name, passwordHash, flow } = record;
      return issue(
        record._id,
        { email, name, passwordHash, flow },
        record,
        tokenParts(token)[1],
      );
    },
    async verify(token, code) {
      const record = await read(token);
      if (!record)
        throw new VerificationError(
          "Start registration or sign in again.",
          401,
        );
      if (now() >= record.expiresAt || record.attempts >= MAX_ATTEMPTS)
        throw new VerificationError(
          "Code expired or attempt limit reached. Request a new code.",
        );
      const matches = equal(
        codeHash(record._id, record.tokenHash, code),
        record.otpHash,
      );
      const fields = matches
        ? { used: true, otpHash: null, passwordHash: null }
        : { attempts: record.attempts + 1 };
      if (!(await repo.update(collection, record._id, record.version, fields)))
        throw new VerificationError(
          "Verification changed. Please try again.",
          409,
        );
      if (!matches)
        throw new VerificationError(
          record.attempts + 1 >= MAX_ATTEMPTS
            ? "Too many incorrect codes. Request a new code."
            : "Incorrect verification code.",
        );
      return record;
    },
  };
}
