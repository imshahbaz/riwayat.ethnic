import { z } from "zod";
import { categoryIdSchema, safeImage } from "../lib/domain.js";

const slugSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Use lowercase letters, numbers and single hyphens for the slug.",
  );
export const categorySchema = z.object({
  name: z.string().trim().min(2, "Enter a category name.").max(100),
  slug: slugSchema,
  description: z.string().trim().max(500),
  image: z
    .union([
      safeImage.refine(
        (s) => s.startsWith("/") || URL.canParse(s),
        "Enter a valid HTTPS image URL.",
      ),
      z.literal(""),
    ])
    .default(""),
  active: z.boolean(),
  displayOrder: z.number().int().min(0).max(100000),
});
const versionSchema = z.number().int().min(0);
const defaults = [
  {
    slug: "open-jodhpuri",
    name: "Open Jodhpuri",
    description: "Royal tailoring, reimagined.",
    image: "/images/open-jodhpuri.webp",
    displayOrder: 10,
  },
  {
    slug: "indo-western",
    name: "Indo-Western",
    description: "Tradition meets contemporary style.",
    image: "/images/indo-western.webp",
    displayOrder: 20,
  },
  {
    slug: "celebrity-inspired",
    name: "Celebrity Inspired",
    description: "Statement looks for special occasions.",
    image: "/images/celebrity-inspired.webp",
    displayOrder: 30,
  },
  {
    slug: "royal-sherwanis",
    name: "Royal Sherwanis",
    description: "Regal wedding sherwanis with classic craftsmanship.",
    image: "/images/open-jodhpuri.webp",
    displayOrder: 40,
  },
  {
    slug: "kurta-sets",
    name: "Kurta Sets",
    description: "Effortless festive kurtas tailored for comfort and poise.",
    image: "/images/indo-western.webp",
    displayOrder: 50,
  },
  {
    slug: "nehru-jackets",
    name: "Nehru Jackets",
    description: "Crisp waistcoats to elevate any celebration.",
    image: "/images/celebrity-inspired.webp",
    displayOrder: 60,
  },
  {
    slug: "bandhgala-suits",
    name: "Bandhgala Suits",
    description: "Classic closed-neck tailoring for formal evenings.",
    image: "/images/open-jodhpuri.webp",
    displayOrder: 70,
  },
  {
    slug: "achkan-sets",
    name: "Achkan Sets",
    description: "Heritage knee-length silhouettes for grand weddings.",
    image: "/images/indo-western.webp",
    displayOrder: 80,
  },
  {
    slug: "pathani-suits",
    name: "Pathani Suits",
    description: "Relaxed, bold-shouldered festive ensembles.",
    image: "/images/celebrity-inspired.webp",
    displayOrder: 90,
  },
  {
    slug: "tuxedo-jodhpuri",
    name: "Tuxedo Jodhpuri",
    description: "Modern fusion of tuxedo lapels and Indian tailoring.",
    image: "/images/open-jodhpuri.webp",
    displayOrder: 100,
  },
  {
    slug: "festive-blazers",
    name: "Festive Blazers",
    description: "Embroidered statement blazers for sangeet nights.",
    image: "/images/indo-western.webp",
    displayOrder: 110,
  },
];
const ignoreDuplicate = async (promise) => {
  try {
    await promise;
  } catch (e) {
    if (e.code !== 11000) throw e;
  }
};
export async function migrateCategories(repo) {
  // Legacy products already store these exact identifiers. Never rewrite their references.
  // The marker prevents deliberately deleted defaults from reappearing on restart.
  const marker = await repo.get("settings", "categories-v1");
  if (marker) return;
  for (const c of defaults) {
    if (!(await repo.get("categories", c.slug)))
      await ignoreDuplicate(
        repo.insert("categories", {
          ...c,
          _id: c.slug,
          active: true,
          version: 0,
          createdAt: new Date().toISOString(),
        }),
      );
  }
  await ignoreDuplicate(
    repo.insert("settings", {
      _id: "categories-v1",
      version: 0,
      completedAt: new Date().toISOString(),
    }),
  );
}
export const sortedCategories = (rows) =>
  rows.sort(
    (a, b) =>
      a.displayOrder - b.displayOrder ||
      a.name.localeCompare(b.name) ||
      a._id.localeCompare(b._id),
  );
const publicCategory = ({
  _id,
  name,
  slug,
  description,
  image,
  displayOrder,
  active,
}) => ({ _id, name, slug, description, image, displayOrder, active });
export async function activeProducts(repo) {
  const [products, categories] = await Promise.all([
    repo.list("products"),
    repo.list("categories"),
  ]);
  const visible = new Set(categories.filter((c) => c.active).map((c) => c._id));
  return products.filter((p) => p.active && visible.has(p.category));
}

// Serialize category and product mutations within the existing single API instance,
// so a category cannot be deleted while another request assigns a product to it.
export function createCatalogWrite() {
  let tail = Promise.resolve();
  return (task) => {
    const result = tail.then(task);
    tail = result.catch(() => {});
    return result;
  };
}
export function mountCategoryRoutes(app, { repo, admin, fail, catalogWrite }) {
  app.get("/api/categories", async (_, res) =>
    res.json(
      sortedCategories(await repo.list("categories"))
        .filter((c) => c.active)
        .map(publicCategory),
    ),
  );
  app.get("/api/admin/categories", admin, async (_, res) =>
    res.json(sortedCategories(await repo.list("categories"))),
  );
  app.post("/api/admin/categories", admin, async (req, res) =>
    catalogWrite(async () => {
      const c = categorySchema.parse(req.body);
      if (await repo.findCategoryBySlug(c.slug))
        return fail(res, "A category with this slug already exists.", 409);
      if ((await repo.list("categories")).length >= 200)
        return fail(res, "A maximum of 200 categories is supported.", 409);
      const created = await repo.insert("categories", {
        ...c,
        _id: String(await repo.nextSequence("categories")),
        version: 0,
        createdAt: new Date().toISOString(),
      });
      res.status(201).json(created);
    }),
  );
  app.put("/api/admin/categories/:id", admin, async (req, res) =>
    catalogWrite(async () => {
      const id = categoryIdSchema.parse(req.params.id),
        c = categorySchema.parse(req.body),
        version = versionSchema.parse(req.body.version);
      if (!(await repo.get("categories", id)))
        return fail(res, "Category not found.", 404);
      const existing = await repo.findCategoryBySlug(c.slug);
      if (existing && existing._id !== id)
        return fail(res, "A category with this slug already exists.", 409);
      const updated = await repo.update("categories", id, version, {
        ...c,
        updatedAt: new Date().toISOString(),
      });
      if (!updated)
        return fail(res, "Category was modified. Refresh and try again.", 409);
      res.json(updated);
    }),
  );
  app.delete("/api/admin/categories/:id", admin, async (req, res) =>
    catalogWrite(async () => {
      const id = categoryIdSchema.parse(req.params.id),
        version = versionSchema.parse(req.body?.version);
      const category = await repo.get("categories", id);
      if (!category) return fail(res, "Category not found.", 404);
      if (await repo.hasProductsInCategory(id))
        return fail(
          res,
          "This category has products. Move them to another category before deleting it.",
          409,
        );
      if (!(await repo.remove("categories", id, version)))
        return fail(res, "Category was modified. Refresh and try again.", 409);
      res.json({ ok: true });
    }),
  );
}
