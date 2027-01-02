import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  calculateOrder,
  shippingUpdate,
  orderUpdateSchema,
} from "../server/lib/domain.js";
import { customerOrder } from "../server/routes/customer.js";
import { makeRepository } from "../server/lib/repository.js";
import { migrateCategories } from "../server/routes/categories.js";
const port = 39177,
  base = "http://127.0.0.1:" + port;
let child, dir, cookie, buyerCookie, firstOrderId;
async function call(url, method = "GET", body, auth = false) {
  const r = await fetch(base + "/api" + url, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(auth ? { Cookie: typeof auth === "string" ? auth : cookie } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return {
    status: r.status,
    data: await r.json(),
    cookie: r.headers.get("set-cookie"),
    cookies: r.headers.getSetCookie(),
  };
}
const cookieNamed = (response, name) =>
  response.cookies.find((c) => c.startsWith(name + "="))?.split(";")[0];
const verifyCode = (response, code = "123456") =>
  call(
    "/customer/verification/verify",
    "POST",
    { code },
    cookieNamed(response, "riwayat_verify"),
  );
before(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "riwayat-test-"));
  child = spawn(process.execPath, ["server/index.js"], {
    env: {
      ...process.env,
      NODE_ENV: "development",
      DEMO_MODE: "true",
      PORT: String(port),
      PUBLIC_ORIGIN: base,
      ADMIN_EMAIL: "test@example.com",
      ADMIN_PASSWORD: "test-password-unique-123",
      JWT_SECRET: "test-only-long-secret-not-production-1234",
      SHIPPING_PAISE: "9900",
      UPLOAD_DIR: dir,
      SMTP_HOST: "",
      EMAIL_PROVIDER: "demo",
    },
    stdio: "inherit",
  });
  for (let i = 0; i < 60; i++) {
    try {
      if ((await call("/health")).status === 200) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error("Server did not start");
});
after(async () => {
  child?.kill();
  await rm(dir, { recursive: true, force: true });
});
test("verified checkout: authentication, server pricing, idempotency and shipping validation", async () => {
  const { data: p } = await call("/products");
  assert.ok(p.length >= 3);
  const product = p[0];
  const item = {
    productId: product._id,
    size: product.variants[0].size,
    quantity: 2,
    pricePaise: 1,
  };
  const customer = {
    name: "Test Customer",
    email: "testbuyer@example.com",
    phone: "9876543210",
    address: "Test example address",
    city: "Indore",
    state: "Madhya Pradesh",
    pin: "452001",
  };
  const order = { customer, items: [item], requestId: randomUUID() };
  assert.equal(
    (await call("/orders", "POST", order, "riwayat_customer=invalid-token"))
      .status,
    401,
  );
  const reg = await call("/customer/register", "POST", {
    name: customer.name,
    email: "TestBuyer@EXAMPLE.COM",
    password: "unique-test-password",
  });
  assert.equal(reg.status, 202);
  assert.equal(reg.data.email, customer.email);
  assert.equal(reg.data.demoOtp, true);
  const pendingCookie = cookieNamed(reg, "riwayat_verify");
  assert.ok(pendingCookie);
  assert.equal(
    (await call("/orders", "POST", order, pendingCookie)).status,
    401,
  );
  assert.equal(
    (await call("/customer/session", "GET", undefined, pendingCookie)).data
      .customer,
    null,
  );
  assert.equal((await verifyCode(reg, "999999")).status, 400);
  const verified = await verifyCode(reg);
  assert.equal(verified.status, 200);
  buyerCookie = cookieNamed(verified, "riwayat_customer");
  assert.ok(buyerCookie);
  assert.equal(
    (
      await call(
        "/orders",
        "POST",
        { ...order, customer: { ...customer, email: "victim@example.com" } },
        buyerCookie,
      )
    ).status,
    400,
  );
  let r = await call(
    "/orders",
    "POST",
    { ...order, customerId: "spoofed-id", accountCheckout: false },
    buyerCookie,
  );
  assert.equal(r.status, 201);
  assert.equal(r.data.totalPaise, product.pricePaise * 2 + 9900);
  assert.equal(r.data.status, "pending_payment");
  assert.equal(r.data.customer, undefined);
  assert.equal(r.cookie, null);
  assert.equal((await call("/orders", "POST", order, buyerCookie)).status, 200);
  assert.equal(
    (
      await call(
        "/orders",
        "POST",
        { ...order, customer: { ...customer, name: "Other Customer" } },
        buyerCookie,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await call(
        "/orders",
        "POST",
        {
          ...order,
          requestId: randomUUID(),
          items: [{ ...item, quantity: 4 }],
        },
        buyerCookie,
      )
    ).status,
    400,
  );
  assert.equal((await call("/admin/orders")).status, 401);
  const login = await call("/admin/login", "POST", {
    email: "test@example.com",
    password: "test-password-unique-123",
  });
  assert.equal(login.status, 200);
  cookie = login.cookie.split(";")[0];
  assert.ok(login.cookie.includes("HttpOnly"));
  assert.equal((await call("/orders", "POST", order, true)).status, 401);
  const orders = await call("/admin/orders", "GET", undefined, true);
  assert.equal(orders.data.length, 1);
  assert.equal(orders.data[0].customer.email, customer.email);
  assert.match(orders.data[0].customerId, /^\d+$/);
  const id = r.data.orderId;
  firstOrderId = id;
  assert.equal(
    (
      await call(
        "/admin/orders/" + id,
        "PATCH",
        { status: "confirmed", version: 0 },
        true,
      )
    ).status,
    400,
  );
  const shipment = { courierName: "Test Courier", trackingId: "TEST-123" };
  const patch = (body, auth = true) =>
    call("/admin/orders/" + id, "PATCH", body, auth);
  assert.equal(
    (await patch({ status: "shipped", version: 0, ...shipment })).status,
    409,
  );
  assert.equal(
    (
      await patch({
        status: "confirmed",
        version: 0,
        paymentVerified: true,
        ...shipment,
      })
    ).status,
    400,
  );
  const confirmed = await patch({
    status: "confirmed",
    version: 0,
    paymentVerified: true,
  });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.data.status, "confirmed");
  assert.equal(confirmed.data.courierName, "");
  assert.equal(confirmed.data.trackingId, "");
  assert.equal(
    (await patch({ status: "shipped", version: 0, ...shipment })).status,
    409,
  );
  assert.equal(
    (await patch({ status: "shipped", version: 1, ...shipment }, false)).status,
    401,
  );
  for (const invalid of [
    {},
    { tracking: "TEST-123" },
    { courierName: shipment.courierName },
    { trackingId: shipment.trackingId },
    { ...shipment, courierName: "  " },
    { ...shipment, trackingId: "  " },
    { ...shipment, courierName: "a".repeat(101) },
    { ...shipment, trackingId: "a".repeat(251) },
  ]) {
    assert.equal(
      (await patch({ status: "shipped", version: 1, ...invalid })).status,
      400,
    );
  }
  const missing = await patch({ status: "shipped", version: 1 });
  assert.match(missing.data.error, /courier name and tracking ID/i);
  const shipped = await patch({
    status: "shipped",
    version: 1,
    courierName: " Test Courier ",
    trackingId: " TEST-123 ",
  });
  assert.equal(shipped.status, 200);
  assert.equal(shipped.data.courierName, shipment.courierName);
  assert.equal(shipped.data.trackingId, shipment.trackingId);
  assert.equal(shipped.data.status, "shipped");
  assert.equal(
    (await patch({ status: "shipped", version: 2, trackingId: " " })).status,
    400,
  );
  const stored = (
    await call("/admin/orders", "GET", undefined, true)
  ).data.find((o) => o._id === id);
  assert.equal(stored.courierName, shipment.courierName);
  assert.equal(stored.trackingId, shipment.trackingId);
  assert.equal(stored.version, 2);
});
test("admin can create and update a product; hidden products stay private", async () => {
  const product = {
    name: "Example test product",
    category: "open-jodhpuri",
    description: "Example description",
    pricePaise: 300000,
    images: ["/images/open-jodhpuri.webp"],
    variants: [{ size: "40", stock: 2 }],
    active: false,
  };
  const r = await call("/admin/products", "POST", product, true);
  assert.equal(r.status, 201);
  assert.ok(!(await call("/products")).data.find((p) => p._id === r.data._id));
  assert.equal(
    (
      await call(
        "/admin/products/" + r.data._id,
        "PUT",
        { ...product, version: 0, active: true },
        true,
      )
    ).status,
    200,
  );
  assert.ok((await call("/products")).data.find((p) => p._id === r.data._id));
});
test("duplicate line quantities are combined before stock checks", () => {
  const id = randomUUID();
  assert.throws(
    () =>
      calculateOrder(
        [
          { productId: id, size: "40", quantity: 2 },
          { productId: id, size: "40", quantity: 2 },
        ],
        [{ _id: id, active: true, variants: [{ size: "40", stock: 3 }] }],
        0,
      ),
    /maximum of 3/,
  );
});

test("verified customers can place orders, but cannot impersonate or view other customers", async () => {
  const buyer = {
    name: "Test Customer",
    email: "testbuyer@example.com",
    password: "unique-test-password",
  };
  const second = {
    name: "Second Customer",
    email: "otherbuyer@example.com",
    password: "another-test-password",
  };
  assert.equal((await call("/customer/register", "POST", buyer)).status, 409);
  const other = await call("/customer/register", "POST", second);
  assert.equal(other.status, 202);
  const pendingCookie = cookieNamed(other, "riwayat_verify");
  assert.ok(pendingCookie);
  assert.equal(
    (await call("/customer/orders", "GET", undefined, pendingCookie)).status,
    401,
  );
  assert.equal(
    (await call("/customer/verification", "GET", undefined, pendingCookie)).data
      .verification.email,
    second.email,
  );
  assert.equal(
    (await call("/customer/verification/verify", "POST", { code: "123456" }))
      .status,
    401,
  );
  const otherVerified = await verifyCode(other);
  assert.equal(otherVerified.status, 200);
  const secondCookie = cookieNamed(otherVerified, "riwayat_customer");
  assert.ok(secondCookie);
  assert.equal((await verifyCode(other)).status, 401);
  assert.equal(
    (
      await call("/customer/login", "POST", {
        email: buyer.email,
        password: "wrong-password",
      })
    ).status,
    401,
  );
  const login = await call("/customer/login", "POST", {
    email: "TESTBUYER@example.com",
    password: buyer.password,
  });
  assert.equal(login.status, 200);
  assert.deepEqual(login.data.customer, {
    name: buyer.name,
    email: buyer.email,
    customerNumber: 1001,
  });
  const firstCookie = cookieNamed(login, "riwayat_customer");
  assert.equal(
    (await call("/customer/session", "GET", undefined, firstCookie)).data
      .customer.email,
    buyer.email,
  );
  assert.equal((await call("/customer/orders")).status, 401);
  assert.equal(
    (await call("/customer/orders", "GET", undefined, true)).status,
    401,
  );
  assert.equal(
    (await call("/admin/orders", "GET", undefined, firstCookie)).status,
    401,
  );
  const ownFirst = await call(
    "/customer/orders/" + firstOrderId,
    "GET",
    undefined,
    firstCookie,
  );
  assert.equal(ownFirst.status, 200);
  assert.equal(ownFirst.data.status, "shipped");
  assert.equal(ownFirst.data.courierName, "Test Courier");
  assert.equal(ownFirst.data.trackingId, "TEST-123");
  assert.equal(
    (
      await call(
        "/customer/orders/" + firstOrderId,
        "GET",
        undefined,
        secondCookie,
      )
    ).status,
    404,
  );
  const original = (
    await call("/admin/orders", "GET", undefined, true)
  ).data.find((o) => o._id === firstOrderId);
  const retry = {
    customer: { ...original.customer, email: second.email },
    items: original.lines.map((l) => ({
      productId: l.productId,
      size: l.size,
      quantity: l.quantity,
    })),
    requestId: original.requestId,
  };
  assert.equal(
    (await call("/orders", "POST", retry, secondCookie)).status,
    409,
  );
  const product = (await call("/products")).data[0];
  const order = {
    customer: {
      name: buyer.name,
      email: buyer.email,
      phone: "9876543210",
      address: "Test delivery address",
      city: "Indore",
      state: "Madhya Pradesh",
      pin: "452001",
    },
    items: [
      { productId: product._id, size: product.variants[0].size, quantity: 1 },
    ],
    requestId: randomUUID(),
  };
  assert.equal((await call("/orders", "POST", order)).status, 401);
  assert.equal(
    (await call("/orders", "POST", order, secondCookie)).status,
    400,
  );
  const placed = await call("/orders", "POST", order, firstCookie);
  assert.equal(placed.status, 201);
  assert.equal(
    (
      await call(
        "/orders",
        "POST",
        { ...order, accountCheckout: false },
        firstCookie,
      )
    ).status,
    200,
  );
  const own = await call("/customer/orders", "GET", undefined, firstCookie);
  assert.equal(own.status, 200);
  assert.equal(own.data.orders.length, 2);
  assert.ok(own.data.orders.some((o) => o.orderId === placed.data.orderId));
  assert.equal(own.data.orders[0].customer, undefined);
  assert.equal(own.data.orders[0].customerId, undefined);
  assert.equal(own.data.hasMore, false);
  assert.deepEqual(
    (await call("/customer/orders?page=2", "GET", undefined, firstCookie)).data
      .orders,
    [],
  );
  assert.deepEqual(
    (await call("/customer/orders", "GET", undefined, secondCookie)).data
      .orders,
    [],
  );
  assert.equal(
    (
      await call(
        "/customer/orders/" + placed.data.orderId,
        "GET",
        undefined,
        secondCookie,
      )
    ).status,
    404,
  );
  const confirmed = await call(
    "/admin/orders/" + placed.data.orderId,
    "PATCH",
    { status: "confirmed", version: 0, paymentVerified: true },
    true,
  );
  assert.equal(confirmed.status, 200);
  const shipAccount = await call(
    "/admin/orders/" + placed.data.orderId,
    "PATCH",
    {
      status: "shipped",
      version: 1,
      courierName: "Example Courier",
      trackingId: "ACCOUNT-123",
    },
    true,
  );
  assert.equal(shipAccount.status, 200);
  const delivered = await call(
    "/admin/orders/" + placed.data.orderId,
    "PATCH",
    { status: "completed", version: 2 },
    true,
  );
  assert.equal(delivered.status, 200);
  const deliveredDetail = await call(
    "/customer/orders/" + placed.data.orderId,
    "GET",
    undefined,
    firstCookie,
  );
  assert.equal(deliveredDetail.status, 200);
  assert.equal(deliveredDetail.data.status, "completed");
  assert.equal(deliveredDetail.data.courierName, "Example Courier");
  assert.equal(deliveredDetail.data.trackingId, "ACCOUNT-123");
  const logout = await call("/customer/logout", "POST", {}, firstCookie);
  assert.equal(logout.status, 200);
  assert.ok(logout.cookie.includes("riwayat_customer=;"));
  assert.ok(logout.cookie.includes("Expires="));
});

test("category migration retains legacy product references and never recreates deleted defaults", async () => {
  const repo = await makeRepository({ demo: true });
  await repo.insert("products", {
    _id: "legacy-product",
    category: "open-jodhpuri",
    active: true,
  });
  await migrateCategories(repo);
  await migrateCategories(repo);
  assert.equal((await repo.list("categories")).length, 11);
  assert.equal(
    (await repo.get("products", "legacy-product")).category,
    "open-jodhpuri",
  );
  assert.equal(
    (await repo.get("categories", "open-jodhpuri")).name,
    "Open Jodhpuri",
  );
  await repo.update("categories", "open-jodhpuri", 0, {
    name: "Renamed",
    slug: "royal-jodhpuri",
  });
  await repo.remove("categories", "celebrity-inspired", 0);
  await migrateCategories(repo);
  assert.equal((await repo.list("categories")).length, 10);
  assert.equal(
    (await repo.get("categories", "open-jodhpuri")).slug,
    "royal-jodhpuri",
  );
  assert.equal(await repo.get("categories", "celebrity-inspired"), null);
});

test("admin categories: CRUD, slug uniqueness, version checks, product visibility and deletion protection", async () => {
  const defaults = (await call("/categories")).data;
  assert.deepEqual(
    defaults.map((c) => c.slug),
    [
      "open-jodhpuri",
      "indo-western",
      "celebrity-inspired",
      "royal-sherwanis",
      "kurta-sets",
      "nehru-jackets",
      "bandhgala-suits",
      "achkan-sets",
      "pathani-suits",
      "tuxedo-jodhpuri",
      "festive-blazers",
    ],
  );
  const value = {
    name: "Wedding Wear",
    slug: "wedding-wear",
    description: "Wedding collection",
    image: "/images/open-jodhpuri.webp",
    active: true,
    displayOrder: 1,
  };
  assert.equal((await call("/admin/categories")).status, 401);
  assert.equal((await call("/admin/categories", "POST", value)).status, 401);
  assert.equal(
    (
      await call("/admin/categories/open-jodhpuri", "PUT", {
        ...value,
        version: 0,
      })
    ).status,
    401,
  );
  assert.equal(
    (await call("/admin/categories/open-jodhpuri", "DELETE", { version: 0 }))
      .status,
    401,
  );
  assert.equal(
    (
      await call(
        "/admin/categories",
        "POST",
        { ...value, slug: "Bad Slug" },
        true,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await call(
        "/admin/categories",
        "POST",
        { ...value, image: "javascript:alert(1)" },
        true,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await call(
        "/admin/categories",
        "POST",
        { ...value, displayOrder: -1 },
        true,
      )
    ).status,
    400,
  );
  const creates = await Promise.all([
    call("/admin/categories", "POST", value, true),
    call("/admin/categories", "POST", value, true),
  ]);
  assert.deepEqual(creates.map((r) => r.status).sort(), [201, 409]);
  const created = creates.find((r) => r.status === 201).data;
  const catPath = "/admin/categories/" + created._id;
  const editable = (await call("/admin/categories", "GET", undefined, true))
    .data;
  assert.equal(editable[0]._id, created._id);
  assert.equal(editable[0].version, 0);
  assert.equal((await call("/categories")).data[0].slug, value.slug);
  const publicCat = (await call("/categories")).data[0];
  assert.equal(publicCat.version, undefined);
  assert.equal(
    (
      await call(
        catPath,
        "PUT",
        { ...value, slug: "open-jodhpuri", version: 0 },
        true,
      )
    ).status,
    409,
  );
  const product = {
    name: "Wedding jacket",
    category: created._id,
    description: "Test wedding outfit",
    pricePaise: 350000,
    images: ["/images/open-jodhpuri.webp"],
    variants: [{ size: "40", stock: 3 }],
    active: true,
  };
  assert.equal(
    (
      await call(
        "/admin/products",
        "POST",
        { ...product, category: "does-not-exist" },
        true,
      )
    ).status,
    400,
  );
  const added = await call("/admin/products", "POST", product, true);
  assert.equal(added.status, 201);
  assert.equal(
    (
      await call(
        "/admin/products/" + added.data._id,
        "PUT",
        { ...product, category: "unknown", version: 0 },
        true,
      )
    ).status,
    400,
  );
  assert.equal(
    (await call(catPath, "DELETE", { version: 0 }, true)).status,
    409,
  );
  // An edited slug never changes the stable product/category relationship.
  const edited = await call(
    catPath,
    "PUT",
    { ...value, slug: "royal-wedding", name: "Royal Wedding", version: 0 },
    true,
  );
  assert.equal(edited.status, 200);
  assert.equal(edited.data._id, created._id);
  assert.equal(
    (await call("/products")).data.find((p) => p._id === added.data._id)
      .category,
    created._id,
  );
  assert.equal(
    (await call(catPath, "PUT", { ...value, version: 0 }, true)).status,
    409,
  );
  const hidden = await call(
    catPath,
    "PUT",
    { ...value, slug: "royal-wedding", active: false, version: 1 },
    true,
  );
  assert.equal(hidden.status, 200);
  assert.ok(
    !(await call("/categories")).data.some((c) => c._id === created._id),
  );
  assert.ok(
    !(await call("/products")).data.some((p) => p._id === added.data._id),
  );
  assert.ok(
    (await call("/admin/products", "GET", undefined, true)).data.some(
      (p) => p._id === added.data._id,
    ),
  );
  const order = {
    customer: {
      name: "Test Customer",
      email: "testbuyer@example.com",
      phone: "9876543210",
      address: "Test delivery address",
      city: "Indore",
      state: "Madhya Pradesh",
      pin: "452001",
    },
    items: [{ productId: added.data._id, size: "40", quantity: 1 }],
    requestId: randomUUID(),
  };
  assert.equal((await call("/orders", "POST", order, buyerCookie)).status, 409);
  // Hidden products still protect their category from deletion.
  assert.equal(
    (
      await call(
        "/admin/products/" + added.data._id,
        "PUT",
        { ...product, active: false, version: 0 },
        true,
      )
    ).status,
    200,
  );
  assert.equal(
    (await call(catPath, "DELETE", { version: 2 }, true)).status,
    409,
  );
  assert.equal(
    (
      await call(
        "/admin/products/" + added.data._id,
        "PUT",
        { ...product, category: "open-jodhpuri", version: 1 },
        true,
      )
    ).status,
    200,
  );
  assert.equal(
    (await call(catPath, "DELETE", { version: 1 }, true)).status,
    409,
  );
  assert.equal(
    (await call(catPath, "DELETE", { version: 2 }, true)).status,
    200,
  );
  assert.ok(
    !(await call("/admin/categories", "GET", undefined, true)).data.some(
      (c) => c._id === created._id,
    ),
  );
  assert.equal(
    (await call("/products")).data.find((p) => p._id === added.data._id)
      .category,
    "open-jodhpuri",
  );
});

test("admin WebP uploads require authentication, validate format and preserve optimized bytes", async () => {
  const image = await readFile(
    new URL("../public/images/open-jodhpuri.webp", import.meta.url),
  );
  const upload = async (body, type = "image/webp", auth = true) => {
    const r = await fetch(base + "/api/admin/uploads", {
      method: "POST",
      headers: { "Content-Type": type, ...(auth ? { Cookie: cookie } : {}) },
      body,
    });
    return { status: r.status, data: await r.json() };
  };
  assert.equal((await upload(image, "image/webp", false)).status, 401);
  assert.equal((await upload(image, "image/jpeg")).status, 415);
  assert.equal((await upload(Buffer.from("RIFFbrokenWEBP"))).status, 400);
  assert.equal((await upload(image.subarray(0, 25))).status, 400);
  const large = Buffer.from(image);
  large.writeUInt16LE(1700, 26);
  assert.equal((await upload(large)).status, 400);
  assert.equal((await upload(Buffer.alloc(2 * 1024 * 1024 + 1))).status, 413);
  const saved = await upload(image);
  assert.equal(saved.status, 200);
  assert.match(
    saved.data.url,
    /^\/uploads\/(products|categories)\/[a-f0-9-]+\.webp$/,
  );
  assert.equal(saved.data.bytes, image.length);
  assert.equal(saved.data.width, 900);
  assert.equal(saved.data.height, 1200);
  const retrieved = await fetch(base + saved.data.url);
  assert.equal(retrieved.status, 200);
  assert.match(retrieved.headers.get("content-type"), /image\/webp/);
  assert.deepEqual(Buffer.from(await retrieved.arrayBuffer()), image);
});

test("legacy shipped orders retain tracking on completion and can add structured details", async () => {
  const repo = await makeRepository({ demo: true });
  try {
    const legacy = {
      _id: randomUUID(),
      status: "shipped",
      tracking: "Old Courier / OLD-123",
      version: 0,
      lines: [],
      createdAt: new Date().toISOString(),
    };
    await repo.insert("orders", legacy);
    const p = orderUpdateSchema.parse({ status: "completed", version: 0 });
    const update = shippingUpdate(legacy, p);
    assert.deepEqual(update, { fields: {} });
    const delivered = await repo.update("orders", legacy._id, 0, {
      status: p.status,
      ...update.fields,
    });
    assert.equal(delivered.tracking, legacy.tracking);
    assert.equal(customerOrder(delivered).tracking, legacy.tracking);
    assert.equal(customerOrder(delivered).courierName, "");
    assert.equal(customerOrder(delivered).trackingId, "");
    assert.ok(
      shippingUpdate(delivered, {
        status: "completed",
        courierName: "Old Courier",
      }).error,
    );
    const corrected = shippingUpdate(
      delivered,
      orderUpdateSchema.parse({
        status: "completed",
        version: 1,
        courierName: "Old Courier",
        trackingId: "OLD-123",
      }),
    );
    const updated = await repo.update(
      "orders",
      legacy._id,
      1,
      corrected.fields,
    );
    assert.equal(customerOrder(updated).courierName, "Old Courier");
    assert.equal(customerOrder(updated).trackingId, "OLD-123");
    assert.equal(updated.tracking, legacy.tracking);
  } finally {
    await repo.close();
  }
});

test("saved customer addresses: auth, auto-save on order, default, duplicate prevention and order snapshot preservation", async () => {
  assert.equal((await call("/customer/addresses")).status, 401);
  assert.equal(
    (
      await call("/customer/addresses", "POST", {
        name: "X",
        phone: "9876543210",
        address: "Some street 123",
        city: "Indore",
        state: "Madhya Pradesh",
        pin: "452001",
      })
    ).status,
    401,
  );
  const initial = await call(
    "/customer/addresses",
    "GET",
    undefined,
    buyerCookie,
  );
  assert.equal(initial.status, 200);
  assert.equal(initial.data.addresses.length, 2);
  const autoSaved = initial.data.addresses.find((a) => a.isDefault);
  assert.ok(autoSaved);
  assert.equal(autoSaved.city, "Indore");
  // Duplicate prevention (whitespace/case-insensitive)
  const dup = await call(
    "/customer/addresses",
    "POST",
    {
      name: "  test customer ",
      phone: "9876543210",
      address: "test  example address",
      city: "INDORE",
      state: "Madhya Pradesh",
      pin: "452001",
    },
    buyerCookie,
  );
  assert.equal(dup.status, 409);
  // Create second address as default
  const second = await call(
    "/customer/addresses",
    "POST",
    {
      name: "Office Desk",
      phone: "9876543211",
      address: "42 MG Road, Floor 3",
      city: "Bengaluru",
      state: "Karnataka",
      pin: "560001",
      isDefault: true,
    },
    buyerCookie,
  );
  assert.equal(second.status, 201);
  assert.equal(second.data.address.isDefault, true);
  const list2 = await call(
    "/customer/addresses",
    "GET",
    undefined,
    buyerCookie,
  );
  assert.equal(list2.data.addresses.length, 3);
  assert.equal(list2.data.addresses[0]._id, second.data.address._id);
  const autoSavedAfter = list2.data.addresses.find(
    (a) => a._id === autoSaved._id,
  );
  assert.equal(autoSavedAfter.isDefault, false);
  // Update first address and verify order snapshot is preserved
  const updated = await call(
    "/customer/addresses/" + autoSaved._id,
    "PUT",
    {
      name: "Updated Name",
      phone: "9876543210",
      address: "New Street 999",
      city: "Bhopal",
      state: "Madhya Pradesh",
      pin: "462001",
      isDefault: false,
      version: autoSavedAfter.version,
    },
    buyerCookie,
  );
  assert.equal(updated.status, 200);
  assert.equal(updated.data.address.city, "Bhopal");
  const adminOrders = await call("/admin/orders", "GET", undefined, true);
  const firstOrder = adminOrders.data.find((o) => o._id === firstOrderId);
  assert.equal(firstOrder.customer.city, "Indore");
  // Another customer cannot access or mutate buyerCookie's addresses
  const reg2 = await call("/customer/register", "POST", {
    name: "Other User",
    email: "otheraddr@example.com",
    password: "unique-test-password",
  });
  const ver2 = await verifyCode(reg2);
  const otherCookie = cookieNamed(ver2, "riwayat_customer");
  assert.equal(
    (await call("/customer/addresses", "GET", undefined, otherCookie)).data
      .addresses.length,
    0,
  );
  assert.equal(
    (
      await call(
        "/customer/addresses/" + autoSaved._id,
        "DELETE",
        undefined,
        otherCookie,
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await call(
        "/customer/addresses/" + autoSaved._id + "/default",
        "POST",
        {},
        otherCookie,
      )
    ).status,
    404,
  );
  // Deleting default address promotes remaining address to default
  assert.equal(
    (
      await call(
        "/customer/addresses/" + second.data.address._id,
        "DELETE",
        undefined,
        buyerCookie,
      )
    ).status,
    200,
  );
  const list3 = await call(
    "/customer/addresses",
    "GET",
    undefined,
    buyerCookie,
  );
  assert.equal(list3.data.addresses.length, 2);
  assert.equal(list3.data.addresses[0].isDefault, true);
});
