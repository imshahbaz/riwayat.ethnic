import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import { z } from "zod";
import { VerificationError } from "../services/email-verification.js";
import { addressSchema, addressFingerprint } from "../lib/domain.js";


const derive = promisify(scrypt);
const scryptOptions = { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 };
export const normalizeEmail = (email) => email.trim().toLowerCase();
const emailSchema = z
  .string()
  .trim()
  .email()
  .max(180)
  .transform(normalizeEmail);
const passwordSchema = z.string().min(8, "Use at least 8 characters.").max(128);
const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});
const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: emailSchema,
  password: passwordSchema,
});
const customerKey = (email) => createHash("sha256").update(email).digest("hex");
const safeCustomer = (c) => ({
  name: c.name,
  email: c.email,
  ...(c.avatar ? { avatar: c.avatar } : {}),
  ...(c.customerNumber ? { customerNumber: c.customerNumber } : {}),
});

async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const key = await derive(password, salt, 64, scryptOptions);
  return salt + ":" + key.toString("hex");
}

async function verifyPassword(password, stored) {
  // Run the same expensive derivation for unknown accounts.
  const [salt, expected] = (
    stored || "0".repeat(32) + ":" + "0".repeat(128)
  ).split(":");
  const actual = await derive(password, salt, 64, scryptOptions);
  const expectedBuffer = Buffer.from(expected, "hex");
  return (
    expectedBuffer.length === actual.length &&
    timingSafeEqual(actual, expectedBuffer)
  );
}
export const customerOrder = (o) => ({
  orderId: o._id,
  ...(o.orderNumber ? { orderNumber: o.orderNumber } : {}),
  status: o.status,
  tracking: o.tracking || "",
  courierName: o.courierName || "",
  trackingId: o.trackingId || "",
  createdAt: o.createdAt,
  updatedAt: o.updatedAt || o.createdAt,
  lines: o.lines.map((l) => ({
    name: l.name,
    size: l.size,
    quantity: l.quantity,
    unitPricePaise: l.unitPricePaise,
    image: l.image,
  })),
  subtotalPaise: o.subtotalPaise,
  shippingPaise: o.shippingPaise,
  totalPaise: o.totalPaise,
});

export function mountCustomerRoutes(
  app,
  { repo, secret, cookie, limits, fail, verification, googleClientId = "" },
) {
  const sessionCookie = "riwayat_customer",
    verificationCookie = "riwayat_verify";
  const verificationCookieOptions = { ...cookie, maxAge: 60 * 60 * 1000 };
  const options = {
    algorithms: ["HS256"],
    issuer: "riwayat",
    audience: "customer",
  };
  const customerCookie = { ...cookie, maxAge: 7 * 24 * 60 * 60 * 1000 };
  const issue = (res, c) =>
    res.cookie(
      sessionCookie,
      jwt.sign({ role: "customer", emailVerified: true }, secret, {
        algorithm: "HS256",
        issuer: "riwayat",
        audience: "customer",
        subject: c._id,
        expiresIn: "7d",
      }),
      customerCookie,
    );
  async function getCustomer(req) {
    let token;
    try {
      token = jwt.verify(req.cookies[sessionCookie] || "", secret, options);
    } catch {
      return null;
    }
    if (
      token.role !== "customer" ||
      token.emailVerified !== true ||
      typeof token.sub !== "string" ||
      !/^[a-zA-Z0-9_-]{1,64}$/.test(token.sub)
    )
      return null;
    const record = await repo.get("customers", token.sub);
    return record?.emailVerifiedAt ? record : null;
  }
  async function requireCustomer(req, res, next) {
    const c = await getCustomer(req);
    if (!c) return fail(res, "Please sign in to view your orders.", 401);
    req.customer = c;
    next();
  }

  const { customerLoginLimit, customerRegisterLimit, verificationLimit } =
    limits;
  const handleVerification = (fn) => async (req, res) => {
    try {
      await fn(req, res);
    } catch (e) {
      if (e instanceof VerificationError) return fail(res, e.message, e.status);
      throw e;
    }
  };
  const pending = (res, result) =>
    res
      .cookie(verificationCookie, result.token, verificationCookieOptions)
      .status(202)
      .json(result.verification);
  app.post(
    "/api/customer/register",
    customerRegisterLimit,
    handleVerification(async (req, res) => {
      const p = registerSchema.parse(req.body),
        id = customerKey(p.email);
      if (await repo.findCustomerByEmail(p.email))
        return fail(
          res,
          "An account with this email already exists. Please sign in to continue.",
          409,
        );
      const passwordHash = await hashPassword(p.password);
      return pending(
        res,
        await verification.start(id, {
          flow: "register",
          email: p.email,
          name: p.name,
          passwordHash,
        }),
      );
    }),
  );
  app.post(
    "/api/customer/login",
    customerLoginLimit,
    handleVerification(async (req, res) => {
      const p = loginSchema.parse(req.body);
      const record = await repo.findCustomerByEmail(p.email);
      const matches = await verifyPassword(p.password, record?.passwordHash);
      if (!record || !matches)
        return fail(res, "Invalid email or password.", 401);
      if (!record.emailVerifiedAt)
        return pending(
          res,
          await verification.start(record._id, {
            flow: "legacy",
            email: record.email,
            name: record.name,
            passwordHash: record.passwordHash,
          }),
        );
      issue(res, record).json({ customer: safeCustomer(record) });
    }),
  );
  const googleClient = googleClientId ? new OAuth2Client(googleClientId) : null;
  app.post("/api/customer/google", customerLoginLimit, async (req, res) => {
    if (!googleClient)
      return fail(res, "Google sign-in is not configured.", 503);
    const { credential } = z
      .object({ credential: z.string().min(10).max(4096) })
      .parse(req.body);
    let payload;
    try {
      const ticket = await googleClient.verifyIdToken({
        idToken: credential,
        audience: googleClientId,
      });
      payload = ticket.getPayload();
    } catch {
      return fail(res, "Invalid Google sign-in token.", 401);
    }
    if (!payload?.email || payload.email_verified !== true)
      return fail(res, "Google account email is not verified.", 401);
    const email = normalizeEmail(payload.email);
    const now = new Date().toISOString();
    let record = await repo.findCustomerByEmail(email);
    if (!record) {
      const customerNumber = await repo.nextSequence("customers");
      const name = (payload.name || email.split("@")[0]).trim().slice(0, 100);
      record = {
        _id: String(customerNumber),
        customerNumber,
        name,
        email,
        avatar: payload.picture || "",
        authProvider: "google",
        passwordHash: null,
        createdAt: now,
        emailVerifiedAt: now,
        lastLoginAt: now,
      };
      try {
        await repo.insert("customers", record);
      } catch (e) {
        if (e.code === 11000) record = await repo.findCustomerByEmail(email);
        else throw e;
      }
    } else {
      const name = (payload.name || record.name).trim().slice(0, 100);
      record =
        (await repo.updateCustomerGoogleProfile(record._id, {
          name,
          avatar: payload.picture || record.avatar || "",
          lastLoginAt: now,
          emailVerifiedAt: now,
        })) || record;
    }
    issue(res, record).json({ customer: safeCustomer(record) });
  });
  app.get("/api/customer/verification", async (req, res) =>
    res.json({
      verification: await verification.pending(req.cookies[verificationCookie]),
    }),
  );
  app.post(
    "/api/customer/verification/resend",
    verificationLimit,
    handleVerification(async (req, res) => {
      return pending(
        res,
        await verification.resend(req.cookies[verificationCookie]),
      );
    }),
  );
  app.post("/api/customer/verification/cancel", (_, res) =>
    res
      .clearCookie(verificationCookie, {
        ...verificationCookieOptions,
        maxAge: undefined,
      })
      .json({ ok: true }),
  );
  app.post(
    "/api/customer/verification/verify",
    verificationLimit,
    handleVerification(async (req, res) => {
      const { code } = z
        .object({
          code: z
            .string()
            .regex(/^\d{6}$/, "Enter the 6-digit verification code."),
        })
        .parse(req.body);
      const challenge = await verification.verify(
        req.cookies[verificationCookie],
        code,
      );
      const verifiedAt = new Date().toISOString();
      let record;
      if (challenge.flow === "register") {
        if (await repo.findCustomerByEmail(challenge.email))
          return fail(
            res,
            "An account with this email already exists. Please sign in to continue.",
            409,
          );
        const customerNumber = await repo.nextSequence("customers");
        record = {
          _id: String(customerNumber),
          customerNumber,
          name: challenge.name,
          email: challenge.email,
          passwordHash: challenge.passwordHash,
          createdAt: verifiedAt,
          emailVerifiedAt: verifiedAt,
        };
        try {
          await repo.insert("customers", record);
        } catch (e) {
          if (e.code === 11000)
            return fail(
              res,
              "An account with this email already exists. Please sign in to continue.",
              409,
            );
          throw e;
        }
      } else {
        record = await repo.markEmailVerified(
          challenge._id,
          challenge.passwordHash,
          verifiedAt,
        );
        if (!record?.emailVerifiedAt)
          return fail(res, "Account changed. Please sign in again.", 409);
      }
      res.clearCookie(verificationCookie, {
        ...verificationCookieOptions,
        maxAge: undefined,
      });
      issue(res, record).json({ customer: safeCustomer(record) });
    }),
  );
  app.post("/api/customer/password", requireCustomer, async (req, res) => {
    const { password } = z.object({ password: passwordSchema }).parse(req.body);
    const passwordHash = await hashPassword(password);
    const updated = await repo.setCustomerPassword(
      req.customer._id,
      passwordHash,
    );
    if (!updated) return fail(res, "Account not found.", 404);
    res.json({ customer: safeCustomer(updated) });
  });
  app.post("/api/customer/logout", (_, res) =>
    res
      .clearCookie(verificationCookie, {
        ...verificationCookieOptions,
        maxAge: undefined,
      })
      .clearCookie(sessionCookie, { ...customerCookie, maxAge: undefined })
      .json({ ok: true }),
  );
  app.get("/api/customer/session", async (req, res) => {
    const c = await getCustomer(req);
    res.json({ customer: c ? safeCustomer(c) : null });
  });
  app.get("/api/customer/orders", requireCustomer, async (req, res) => {
    const page = z.coerce
      .number()
      .int()
      .min(1)
      .max(10000)
      .default(1)
      .parse(req.query.page);
    const limit = 20;
    const orders = await repo.listOrdersByCustomer(
      req.customer._id,
      (page - 1) * limit,
      limit + 1,
    );
    res.json({
      orders: orders.slice(0, limit).map(customerOrder),
      page,
      hasMore: orders.length > limit,
    });
  });
  app.get("/api/customer/orders/:id", requireCustomer, async (req, res) => {
    const id = z.string().min(1).max(64).parse(req.params.id);
    const order = await repo.get("orders", id);
    // A reference alone never grants access to another account's orders.
    if (!order || order.customerId !== req.customer._id)
      return fail(res, "Order not found.", 404);
    res.json(customerOrder(order));
  });
  const safeAddress = (a) => ({
    _id: a._id,
    name: a.name,
    phone: a.phone,
    address: a.address,
    city: a.city,
    state: a.state,
    pin: a.pin,
    isDefault: !!a.isDefault,
    version: a.version,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  });
  app.get("/api/customer/addresses", requireCustomer, async (req, res) => {
    const list = await repo.listAddressesByCustomer(req.customer._id);
    res.json({ addresses: list.map(safeAddress) });
  });
  app.post("/api/customer/addresses", requireCustomer, async (req, res) => {
    const parsed = addressSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, parsed.error.issues[0].message);
    const data = parsed.data;
    const fingerprint = addressFingerprint(data);
    if (await repo.findAddressByFingerprint(req.customer._id, fingerprint))
      return fail(res, "This address is already saved.", 409);
    const existing = await repo.listAddressesByCustomer(req.customer._id);
    const isDefault = data.isDefault || existing.length === 0;
    const now = new Date().toISOString();
    const doc = {
      _id: String(await repo.nextSequence("addresses")),
      customerId: req.customer._id,
      name: data.name,
      phone: data.phone,
      address: data.address,
      city: data.city,
      state: data.state,
      pin: data.pin,
      fingerprint,
      isDefault,
      version: 0,
      createdAt: now,
      updatedAt: now,
    };
    if (isDefault) await repo.clearDefaultAddress(req.customer._id, doc._id);
    await repo.insert("addresses", doc);
    res.status(201).json({ address: safeAddress(doc) });
  });
  const ownedAddress = async (rawId, customerId) => {
    const id = z.string().min(1).max(64).parse(rawId);
    const existing = await repo.get("addresses", id);
    return existing && existing.customerId === customerId ? existing : null;
  };
  app.put("/api/customer/addresses/:id", requireCustomer, async (req, res) => {
    const existing = await ownedAddress(req.params.id, req.customer._id);
    if (!existing) return fail(res, "Address not found.", 404);
    const id = existing._id;
    const parsed = addressSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, parsed.error.issues[0].message);
    const version = z.number().int().min(0).parse(req.body.version);
    const data = parsed.data;
    const fingerprint = addressFingerprint(data);
    const dup = await repo.findAddressByFingerprint(
      req.customer._id,
      fingerprint,
    );
    if (dup && dup._id !== id)
      return fail(res, "This address is already saved.", 409);
    const now = new Date().toISOString();
    if (data.isDefault) await repo.clearDefaultAddress(req.customer._id, id);
    const updated = await repo.update("addresses", id, version, {
      name: data.name,
      phone: data.phone,
      address: data.address,
      city: data.city,
      state: data.state,
      pin: data.pin,
      fingerprint,
      isDefault: data.isDefault,
      updatedAt: now,
    });
    if (!updated)
      return fail(res, "Address was modified. Reload and try again.", 409);
    res.json({ address: safeAddress(updated) });
  });
  app.post(
    "/api/customer/addresses/:id/default",
    requireCustomer,
    async (req, res) => {
      const existing = await ownedAddress(req.params.id, req.customer._id);
      if (!existing) return fail(res, "Address not found.", 404);
      const id = existing._id;
      await repo.clearDefaultAddress(req.customer._id, id);
      const updated = await repo.update("addresses", id, existing.version, {
        isDefault: true,
        updatedAt: new Date().toISOString(),
      });
      if (!updated)
        return fail(res, "Address was modified. Reload and try again.", 409);
      res.json({ address: safeAddress(updated) });
    },
  );
  app.delete(
    "/api/customer/addresses/:id",
    requireCustomer,
    async (req, res) => {
      const existing = await ownedAddress(req.params.id, req.customer._id);
      if (!existing) return fail(res, "Address not found.", 404);
      const id = existing._id;
      const removed = await repo.remove("addresses", id, existing.version);
      if (!removed)
        return fail(res, "Address was modified. Reload and try again.", 409);
      if (existing.isDefault) {
        const remaining = await repo.listAddressesByCustomer(req.customer._id);
        if (remaining.length)
          await repo.update(
            "addresses",
            remaining[0]._id,
            remaining[0].version,
            { isDefault: true, updatedAt: new Date().toISOString() },
          );
      }
      res.json({ ok: true });
    },
  );
  return getCustomer;
}

export async function saveCustomerAddressIfNew(repo, customerId, addr) {
  const fingerprint = addressFingerprint(addr);
  if (await repo.findAddressByFingerprint(customerId, fingerprint)) return null;
  const existing = await repo.listAddressesByCustomer(customerId);
  const now = new Date().toISOString();
  const doc = {
    _id: String(await repo.nextSequence("addresses")),
    customerId,
    name: addr.name,
    phone: addr.phone,
    address: addr.address,
    city: addr.city,
    state: addr.state,
    pin: addr.pin,
    fingerprint,
    isDefault: existing.length === 0,
    version: 0,
    createdAt: now,
    updatedAt: now,
  };
  await repo.insert("addresses", doc);
  return doc;
}
