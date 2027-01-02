import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { createRateLimits } from "./lib/rate-limits.js";
import jwt from "jsonwebtoken";
import nodemailer from "nodemailer";
import { randomUUID, timingSafeEqual, createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { makeRepository } from "./lib/repository.js";
import {
  productSchema,
  checkoutSchema,
  calculateOrder,
  transitions,
  orderUpdateSchema,
  shippingUpdate,
} from "./lib/domain.js";
import {
  mountCustomerRoutes,
  normalizeEmail,
  saveCustomerAddressIfNew,
} from "./routes/customer.js";
import {
  migrateCategories,
  activeProducts,
  createCatalogWrite,
  mountCategoryRoutes,
} from "./routes/categories.js";
import { validateWebP, MAX_WEBP_BYTES } from "./lib/webp.js";
import { createEmailProvider, DemoEmailProvider } from "./services/email.js";
import { createEmailVerification } from "./services/email-verification.js";

console.log("[startup] Validating configuration");
const env = process.env,
  prod = env.NODE_ENV === "production",
  demo = env.DEMO_MODE === "true";
if (prod && demo) throw Error("DEMO_MODE must be false in production.");
if (!demo && !env.MONGO_URI) throw Error("MONGO_URI is required.");
if (
  !env.ADMIN_EMAIL ||
  !env.ADMIN_PASSWORD ||
  env.ADMIN_PASSWORD.length < 8 ||
  !env.JWT_SECRET ||
  env.JWT_SECRET.length < 32
)
  throw Error(
    "Configure ADMIN_EMAIL, ADMIN_PASSWORD (8+ characters) and JWT_SECRET (32+ characters).",
  );
if (
  prod &&
  (!env.PUBLIC_ORIGIN ||
    !env.PUBLIC_ORIGIN.startsWith("https://") ||
    env.ADMIN_PASSWORD.startsWith("replace-") ||
    env.JWT_SECRET.startsWith("replace-"))
)
  throw Error("Set a real HTTPS PUBLIC_ORIGIN and strong secrets.");
const shippingPaise = Number(env.SHIPPING_PAISE || 0);
if (
  !Number.isSafeInteger(shippingPaise) ||
  shippingPaise < 0 ||
  shippingPaise > 1000000
)
  throw Error("Invalid SHIPPING_PAISE.");
const whatsapp = (env.WHATSAPP_NUMBER || "").replace(/\D/g, "");
const emailProvider = createEmailProvider(env, { demo });
console.log("[startup] Preparing upload directories");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const uploadDir = path.resolve(env.UPLOAD_DIR || path.join(root, "uploads"));
await mkdir(path.join(uploadDir, "products"), { recursive: true });
await mkdir(path.join(uploadDir, "categories"), { recursive: true });
const repo = await makeRepository({
  demo,
  uri: env.MONGO_URI,
  dbName: env.MONGO_DB || "riwayat",
});
if (demo) await migrateCategories(repo);
const catalogWrite = createCatalogWrite();
const app = express();
if (prod) app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(
  helmet({
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
    contentSecurityPolicy: {
      directives: {
        scriptSrc: ["'self'", "https://accounts.google.com"],
        frameSrc: ["'self'", "https://accounts.google.com"],
        connectSrc: ["'self'", "https://accounts.google.com"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://accounts.google.com"],
        imgSrc: ["'self'", "https:", "data:", "blob:"],
        upgradeInsecureRequests: prod ? [] : null,
      },
    },
  }),
);
app.use(express.json({ limit: "100kb" }), cookieParser());
app.use(
  "/uploads",
  express.static(uploadDir, { dotfiles: "deny", index: false, maxAge: "1d" }),
);
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    const origin = req.get("origin");
    if (origin && origin !== (env.PUBLIC_ORIGIN || "http://localhost:5173"))
      return res.status(403).json({ error: "Origin not allowed." });
    if (prod && !origin)
      return res.status(403).json({ error: "Origin required." });
  }
  next();
});
const hash = (s) => createHash("sha256").update(s).digest();
const match = (a, b) => timingSafeEqual(hash(a), hash(b));
const cookie = {
  httpOnly: true,
  secure: prod,
  sameSite: "strict",
  path: "/",
  maxAge: 8 * 60 * 60 * 1000,
};

function admin(req, res, next) {
  try {
    const t = jwt.verify(req.cookies.riwayat_admin || "", env.JWT_SECRET, {
      algorithms: ["HS256"],
      issuer: "riwayat",
    });
    if (t.role !== "admin") throw Error();
    next();
  } catch {
    return res.status(401).json({ error: "Sign in as admin." });
  }
}
const fail = (res, message, status = 400) =>
  res.status(status).json({ error: message });
mountCategoryRoutes(app, { repo, admin, fail, catalogWrite });
const verification = createEmailVerification({
  repo,
  secret: env.JWT_SECRET,
  provider: emailProvider,
  demo: emailProvider instanceof DemoEmailProvider,
});
const googleClientId = (env.GOOGLE_CLIENT_ID || "").trim();
const limits = createRateLimits(demo);
const getCustomer = mountCustomerRoutes(app, {
  repo,
  secret: env.JWT_SECRET,
  cookie,
  limits,
  fail,
  verification,
  googleClientId,
});
const publicProduct = (p) => ({
  _id: p._id,
  name: p.name,
  category: p.category,
  description: p.description,
  ...(p.highlights?.length ? { highlights: p.highlights } : {}),
  ...(p.washCare ? { washCare: p.washCare } : {}),
  ...(p.additionalInfo ? { additionalInfo: p.additionalInfo } : {}),
  ...(p.productCode ? { productCode: p.productCode } : {}),
  pricePaise: p.pricePaise,
  images: p.images,
  variants: p.variants,
  active: p.active,
});
if (demo) {
  const cats = [
    ["Open Jodhpuri", "open-jodhpuri", "/images/open-jodhpuri.webp", 429900],
    ["Indo-Western", "indo-western", "/images/indo-western.webp", 549900],
    [
      "Celebrity Inspired",
      "celebrity-inspired",
      "/images/celebrity-inspired.webp",
      479900,
    ],
    ["Royal Sherwani", "royal-sherwanis", "/images/open-jodhpuri.webp", 699900],
    ["Festive Kurta", "kurta-sets", "/images/indo-western.webp", 299900],
    [
      "Nehru Jacket",
      "nehru-jackets",
      "/images/celebrity-inspired.webp",
      249900,
    ],
  ];
  for (const [label, category, img, basePrice] of cats) {
    for (let i = 1; i <= 10; i++) {
      await repo.insert("products", {
        _id: randomUUID(),
        name: `${label} Piece ${i}`,
        category,
        pricePaise: basePrice + (i - 1) * 20000,
        description:
          "Illustrative sample product for local preview. Replace with your actual product information and photographs.",
        images: [img],
        variants: ["38", "40", "42", "44"].map((size) => ({ size, stock: 3 })),
        active: true,
        version: 0,
        createdAt: new Date(Date.now() - i * 1000).toISOString(),
      });
    }
  }
}

app.get("/api/health", async (_, res) => {
  try {
    await repo.health();
    res.json({ ok: true });
  } catch (error) {
    console.error(
      "[health] Database ping failed:",
      error.name,
      typeof error.code === "number" ? error.code : "",
    );
    res.status(503).json({ ok: false, error: "Database unavailable." });
  }
});

app.get("/api/config", (_, res) =>
  res.json({ demo, whatsapp, shippingPaise, googleClientId }),
);

app.get("/api/products", async (req, res) => {
  const activeCats = new Set(
    (await repo.list("categories")).filter((c) => c.active).map((c) => c._id),
  );
  const cat = typeof req.query.category === "string" ? req.query.category : "";
  const categoryIds = cat
    ? activeCats.has(cat)
      ? [cat]
      : []
    : [...activeCats];
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor : "";
  const hasPaging =
    req.query.limit !== undefined || req.query.cursor !== undefined;
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 12));
  const rawRows = await repo.listPublicProducts({
    categoryIds,
    cursor: hasPaging ? cursor : "",
    limit: hasPaging ? limit + 1 : 0,
  });
  if (!hasPaging) return res.json(rawRows.map(publicProduct));
  const hasMore = rawRows.length > limit;
  const pageRaw = hasMore ? rawRows.slice(0, limit) : rawRows;
  const nextCursor =
    hasMore && pageRaw.length
      ? pageRaw[pageRaw.length - 1].createdAt +
        "|" +
        pageRaw[pageRaw.length - 1]._id
      : null;
  res.json({ products: pageRaw.map(publicProduct), nextCursor, hasMore });
});

app.post(
  "/api/orders",
  async (req, res, next) => {
    const account = await getCustomer(req);
    if (!account)
      return fail(
        res,
        "Please sign in with a verified email to place an order.",
        401,
      );
    req.checkoutAccount = account;
    next();
  },
  limits.orderIpLimit,
  limits.orderAccountLimit,
  async (req, res) => {
    const parsed = checkoutSchema.safeParse(req.body);
    if (!parsed.success) return fail(res, parsed.error.issues[0].message);
    const { customer, items, requestId } = parsed.data;
    const account = req.checkoutAccount;
    if (normalizeEmail(customer.email) !== account.email)
      return fail(res, "Use your verified account email for checkout.");
    const customerId = account._id;
    customer.email = account.email;
    const requestHash = createHash("sha256")
      .update(JSON.stringify({ customer, items }))
      .digest("hex");
    const existing = await repo.findOrderByRequestId(requestId);
    const sameRequest = (o) =>
      o.requestHash === requestHash && o.customerId === customerId;
    const receipt = (o) => ({
      orderId: o._id,
      ...(o.orderNumber ? { orderNumber: o.orderNumber } : {}),
      status: o.status,
      totalPaise: o.totalPaise,
    });
    if (existing)
      return sameRequest(existing)
        ? res.json(receipt(existing))
        : fail(res, "Order request already used.", 409);
    let totals;
    try {
      totals = calculateOrder(items, await activeProducts(repo), shippingPaise);
    } catch (e) {
      return fail(res, e.message, 409);
    }
    const orderId = String(await repo.nextSequence("orders"));
    const order = {
      _id: orderId,
      orderNumber: Number(orderId),
      requestId,
      requestHash,
      customer,
      customerId,
      ...totals,
      status: "pending_payment",
      tracking: "",
      courierName: "",
      trackingId: "",
      version: 0,
      createdAt: new Date().toISOString(),
    };
    try {
      await repo.insert("orders", order);
    } catch (e) {
      if (e.code === 11000) {
        const o = await repo.findOrderByRequestId(requestId);
        return o && sameRequest(o)
          ? res.json(receipt(o))
          : fail(res, "Order request already used.", 409);
      }
      throw e;
    }
    try {
      await saveCustomerAddressIfNew(repo, customerId, customer);
    } catch (e) {
      console.error("Address auto-save failed", e.message);
    }
    res.status(201).json(receipt(order));
    if (env.SMTP_HOST && env.SMTP_FROM) {
      const transport = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: Number(env.SMTP_PORT || 587),
        secure: Number(env.SMTP_PORT) === 465,
        requireTLS: Number(env.SMTP_PORT) !== 465,
        auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      });
      transport
        .sendMail({
          from: env.SMTP_FROM,
          to: env.ADMIN_EMAIL,
          subject: "New Riwayat order " + order._id,
          text: "An order is awaiting confirmation. Open the admin dashboard to review it.",
        })
        .catch((e) => console.error("Email notification failed", e.message));
    }
  },
);

app.post("/api/admin/login", limits.adminLoginLimit, (req, res) => {
  const schema = z.object({
    email: z.string().max(180),
    password: z.string().max(256),
  });
  const p = schema.safeParse(req.body);
  if (
    !p.success ||
    !match(p.data.email.toLowerCase(), env.ADMIN_EMAIL.toLowerCase()) ||
    !match(p.data.password, env.ADMIN_PASSWORD)
  )
    return fail(res, "Invalid credentials.", 401);
  res
    .cookie(
      "riwayat_admin",
      jwt.sign({ role: "admin" }, env.JWT_SECRET, {
        algorithm: "HS256",
        issuer: "riwayat",
        expiresIn: "8h",
      }),
      cookie,
    )
    .json({ ok: true });
});

app.post("/api/admin/logout", (_, res) =>
  res
    .clearCookie("riwayat_admin", { ...cookie, maxAge: undefined })
    .json({ ok: true }),
);

app.get("/api/admin/session", admin, (_, res) => res.json({ ok: true }));

app.get("/api/admin/products", admin, async (req, res) => {
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor : "";
  const hasPaging =
    req.query.limit !== undefined || req.query.cursor !== undefined;
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const rows = await repo.listAdminProducts({
    cursor: hasPaging ? cursor : "",
    limit: hasPaging ? limit + 1 : 0,
  });
  if (!hasPaging) return res.json(rows);
  const hasMore = rows.length > limit;
  const products = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor =
    hasMore && products.length
      ? products[products.length - 1].createdAt +
        "|" +
        products[products.length - 1]._id
      : null;
  res.json({ products, nextCursor, hasMore });
});

app.post("/api/admin/products", admin, async (req, res) =>
  catalogWrite(async () => {
    const p = productSchema.parse(req.body);
    if (!(await repo.get("categories", p.category)))
      return fail(res, "Select an existing category.");
    res
      .status(201)
      .json(
        await repo.insert("products", {
          ...p,
          _id: String(await repo.nextSequence("products")),
          version: 0,
          createdAt: new Date().toISOString(),
        }),
      );
  }),
);

app.put("/api/admin/products/:id", admin, async (req, res) =>
  catalogWrite(async () => {
    const p = productSchema.parse(req.body);
    const version = z.number().int().min(0).parse(req.body.version);
    if (!(await repo.get("categories", p.category)))
      return fail(res, "Select an existing category.");
    const updated = await repo.update("products", req.params.id, version, p);
    if (!updated)
      return fail(res, "Product was modified. Reload and try again.", 409);
    res.json(updated);
  }),
);

app.post(
  "/api/admin/uploads",
  admin,
  express.raw({ type: "image/webp", limit: MAX_WEBP_BYTES, inflate: false }),
  async (req, res) => {
    if (!req.is("image/webp"))
      return fail(res, "Upload an optimized WebP image.", 415);
    const b = req.body;
    let dimensions;
    try {
      dimensions = validateWebP(b);
    } catch (e) {
      return fail(res, e.message);
    }
    const folder =
      req.query.folder === "categories" ? "categories" : "products";
    const name = randomUUID() + ".webp";
    await writeFile(path.join(uploadDir, folder, name), b, { flag: "wx" });
    res.json({
      url: "/uploads/" + folder + "/" + name,
      bytes: b.length,
      ...dimensions,
    });
  },
);

app.get("/api/admin/orders", admin, async (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : "";
  const cursor = typeof req.query.cursor === "string" ? req.query.cursor : "";
  const hasPaging =
    req.query.limit !== undefined || req.query.cursor !== undefined;
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const rows = (
    await repo.listAdminOrders({
      status,
      cursor: hasPaging ? cursor : "",
      limit: hasPaging ? limit + 1 : 0,
    })
  ).map(({ requestHash, ...o }) => o);
  if (!hasPaging) return res.json(rows);
  const hasMore = rows.length > limit;
  const orders = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor =
    hasMore && orders.length
      ? orders[orders.length - 1].createdAt +
        "|" +
        orders[orders.length - 1]._id
      : null;
  res.json({ orders, nextCursor, hasMore });
});

app.patch("/api/admin/orders/:id", admin, async (req, res) => {
  const p = orderUpdateSchema.parse(req.body);
  const order = await repo.get("orders", req.params.id);
  if (!order) return fail(res, "Order not found.", 404);
  if (
    p.status !== order.status &&
    !transitions[order.status].includes(p.status)
  )
    return fail(res, "Invalid status transition.", 409);
  if (order.version !== p.version)
    return fail(res, "Order changed. Reload and try again.", 409);
  if (
    order.status === "pending_payment" &&
    p.status === "confirmed" &&
    !p.paymentVerified
  )
    return fail(
      res,
      "Receive and verify payment before confirming, and adjust inventory.",
    );
  const shipping = shippingUpdate(order, p);
  if (shipping.error) return fail(res, shipping.error);
  const updated = await repo.update("orders", order._id, p.version, {
    status: p.status,
    ...shipping.fields,
    updatedAt: new Date().toISOString(),
  });
  if (!updated) return fail(res, "Order changed. Reload and try again.", 409);
  const { requestHash, ...safe } = updated;
  res.json(safe);
});
app.use("/api", (_, res) => fail(res, "Not found.", 404));
app.use(express.static(path.join(root, "dist")));

app.get(/.*/, (_, res) => res.sendFile(path.join(root, "dist", "index.html")));
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof z.ZodError) return fail(res, err.issues[0].message);
  if (err.type === "entity.too.large")
    return fail(res, "File or request is too large.", 413);
  console.error(err.message);
  fail(res, "Something went wrong. Please try again.", 500);
});
const server = app.listen(Number(env.PORT || 3000), "0.0.0.0", () => {
  console.log(
    "Riwayat listening on " +
      (env.PORT || 3000) +
      (demo ? " (temporary demo data)" : ""),
  );
  // Pagination indexes improve query performance but must not delay container readiness.
  if (repo.prepareQueryIndexes)
    repo.prepareQueryIndexes().catch((error) => {
      console.error("[indexes] Query index maintenance failed:", error.name);
    });
});
for (const signal of ["SIGTERM", "SIGINT"])
  process.once(signal, () =>
    server.close(async () => {
      await repo.close();
      process.exit(0);
    }),
  );
