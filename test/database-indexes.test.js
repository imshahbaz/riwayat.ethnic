import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ensureIndexes,
  integrityIndexes,
  queryIndexes,
} from "../server/lib/database-indexes.js";

test("integrity and performance indexes remain separate", () => {
  assert.equal(integrityIndexes.length, 4);
  assert.ok(integrityIndexes.every(([, , options]) => options.unique));
  assert.equal(queryIndexes.length, 6);
  assert.ok(queryIndexes.every(([, , options]) => !options?.unique));
  assert.ok(
    integrityIndexes.some(
      ([collection, keys]) => collection === "orders" && keys.requestId === 1,
    ),
  );
});

test("index setup logs failures safely and continues with remaining indexes", async () => {
  const attempted = [],
    warnings = [];
  const db = {
    collection: (name) => ({
      async createIndex(keys, options) {
        attempted.push({ name, keys, options });
        if (name === "customers")
          throw Object.assign(new Error("private connection details"), {
            code: 123,
          });
      },
    }),
  };
  await ensureIndexes(db, integrityIndexes, {
    log() {},
    warn(message) {
      warnings.push(message);
    },
  });
  assert.equal(attempted.length, 4);
  assert.match(warnings[0], /customers: email .*code 123/);
  assert.doesNotMatch(warnings[0], /private connection details/);
  assert.equal(attempted[3].options.unique, true);
});
