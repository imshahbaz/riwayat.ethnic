import { z } from "zod";
import { createHash } from "node:crypto";
import { indianRegions } from "./india-regions.js";

export const categoryIdSchema = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Invalid category identifier.");
export const statuses = [
  "pending_payment",
  "confirmed",
  "shipped",
  "completed",
  "cancelled",
];
export const transitions = {
  pending_payment: ["confirmed", "cancelled"],
  confirmed: ["shipped", "cancelled"],
  shipped: ["completed"],
  completed: [],
  cancelled: [],
};
// Shipping details are stored separately; legacy free-text tracking is left intact.
export const orderUpdateSchema = z.object({
  status: z.enum(statuses),
  version: z.number().int().min(0),
  paymentVerified: z.boolean().optional(),
  courierName: z
    .string()
    .trim()
    .max(100, "Courier name must be 100 characters or fewer.")
    .optional(),
  trackingId: z
    .string()
    .trim()
    .max(250, "Tracking ID must be 250 characters or fewer.")
    .optional(),
});

export function shippingUpdate(order, update) {
  const shipping = order.status !== "shipped" && update.status === "shipped";
  const editing =
    update.courierName !== undefined || update.trackingId !== undefined;
  if (editing && !["shipped", "completed"].includes(update.status))
    return {
      error:
        "Courier details can only be saved for shipped or delivered orders.",
    };
  if (!shipping && !editing) return { fields: {} }; // Older shipments can still be marked delivered.
  const courierName = (update.courierName ?? order.courierName ?? "").trim();
  const trackingId = (update.trackingId ?? order.trackingId ?? "").trim();
  if (!courierName || !trackingId)
    return { error: "Enter both the courier name and tracking ID." };
  return { fields: { courierName, trackingId } };
}
export const safeImage = z
  .string()
  .max(500)
  .refine(
    (s) =>
      /^\/((images|uploads)\/(?:[a-zA-Z0-9._-]+\/)*[a-zA-Z0-9._-]+)$/.test(s) ||
      /^https:\/\//i.test(s),
    "Use an uploaded image or HTTPS URL",
  );
export const productSchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: categoryIdSchema,
  description: z.string().trim().min(1).max(3000),
  highlights: z
    .array(z.string().trim().min(1).max(200))
    .max(20)
    .optional()
    .default([]),
  washCare: z.string().trim().max(300).optional().default(""),
  additionalInfo: z.string().trim().max(500).optional().default(""),
  productCode: z.string().trim().max(60).optional().default(""),
  pricePaise: z.number().int().min(100).max(100000000),
  images: z.array(safeImage).min(1).max(8),
  variants: z
    .array(
      z.object({
        size: z.string().trim().min(1).max(20),
        stock: z.number().int().min(0).max(10000).nullable(),
      }),
    )
    .min(1)
    .max(30)
    .refine(
      (a) => new Set(a.map((v) => v.size.toUpperCase())).size === a.length,
      "Duplicate sizes",
    ),
  active: z.boolean(),
});
export const addressFields = {
  name: z.string().trim().min(2).max(100),
  phone: z
    .string()
    .regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian number"),
  address: z.string().trim().min(8).max(250),
  city: z.string().trim().min(2).max(80),
  state: z
    .string()
    .trim()
    .refine(
      (s) => indianRegions.includes(s),
      "Select a valid Indian state or union territory.",
    ),
  pin: z
    .string()
    .trim()
    .regex(/^[1-9]\d{5}$/, "Enter a valid 6-digit Indian PIN code"),
};
export const addressSchema = z.object({
  ...addressFields,
  isDefault: z.boolean().optional().default(false),
});

export function addressFingerprint(a) {
  const norm = (s) =>
    String(s || "")
      .trim()
      .replace(/\s+/g, " ")
      .toLowerCase();
  return createHash("sha256")
    .update(
      JSON.stringify([
        norm(a.name),
        norm(a.phone),
        norm(a.address),
        norm(a.city),
        norm(a.state),
        norm(a.pin),
      ]),
    )
    .digest("hex");
}
export const checkoutSchema = z.object({
  customer: z.object({
    ...addressFields,
    email: z.string().trim().email().max(180),
    notes: z.string().trim().max(500).optional().default(""),
  }),
  items: z
    .array(
      z.object({
        productId: z.string().min(1).max(64),
        size: z.string().min(1).max(20),
        quantity: z.number().int().min(1).max(3),
      }),
    )
    .min(1)
    .max(30),
  requestId: z.string().uuid(),
});

export function calculateOrder(items, products, shippingPaise) {
  const combined = new Map();
  for (const item of items) {
    const k = JSON.stringify([item.productId, item.size]);
    const qty = (combined.get(k)?.quantity || 0) + item.quantity;
    if (qty > 3) throw Error("A maximum of 3 units per size is allowed.");
    combined.set(k, { ...item, quantity: qty });
  }
  const lines = [...combined.values()].map((item) => {
    const p = products.find((p) => p._id === item.productId && p.active);
    const v = p?.variants.find((v) => v.size === item.size);
    if (!p || !v || (v.stock !== null && v.stock < item.quantity))
      throw Error(
        "An item is unavailable in the selected size. Please update your bag.",
      );
    return {
      productId: p._id,
      ...(p.productCode ? { productCode: p.productCode } : {}),
      name: p.name,
      size: v.size,
      quantity: item.quantity,
      unitPricePaise: p.pricePaise,
      image: p.images[0],
    };
  });
  const subtotalPaise = lines.reduce(
    (s, l) => s + l.unitPricePaise * l.quantity,
    0,
  );
  return {
    lines,
    subtotalPaise,
    shippingPaise,
    totalPaise: subtotalPaise + shippingPaise,
  };
}
