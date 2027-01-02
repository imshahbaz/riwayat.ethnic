// Keep integrity indexes on the startup path. Query indexes are optimizations,
// not prerequisites for serving requests, and may be slow on Mongo-compatible servers.
export const integrityIndexes = [
  ["customers", { email: 1 }, { unique: true }],
  ["categories", { slug: 1 }, { unique: true }],
  ["orders", { requestId: 1 }, { unique: true, sparse: true }],
  ["addresses", { customerId: 1, fingerprint: 1 }, { unique: true }],
];
export const queryIndexes = [
  ["orders", { createdAt: -1, _id: -1 }],
  ["orders", { status: 1, createdAt: -1, _id: -1 }],
  ["orders", { customerId: 1, createdAt: -1, _id: -1 }],
  ["products", { active: 1, createdAt: -1, _id: -1 }],
  ["products", { active: 1, category: 1, createdAt: -1, _id: -1 }],
  ["products", { createdAt: -1, _id: -1 }],
];

// Keep the existing compatibility behavior for servers that reject an index
// definition, but report the failed index (never log connection credentials).
export async function ensureIndexes(db, indexes, logger = console) {
  for (const [collection, keys, options = {}] of indexes) {
    const label = collection + ": " + Object.keys(keys).join(",");
    const started = Date.now();
    logger.log("[indexes] Checking " + label);
    try {
      await db.collection(collection).createIndex(keys, options);
      logger.log(
        "[indexes] Ready " + label + " (" + (Date.now() - started) + "ms)",
      );
    } catch (error) {
      logger.warn(
        "[indexes] Could not create " +
          label +
          " (" +
          error.name +
          (typeof error.code === "number" ? ", code " + error.code : "") +
          ")",
      );
    }
  }
}
