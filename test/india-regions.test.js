import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  indianStates,
  indianUnionTerritories,
  indianRegions,
} from "../server/lib/india-regions.js";
import { checkoutSchema } from "../server/lib/domain.js";

test("checkout accepts all 28 states and 8 union territories and rejects other values", () => {
  assert.equal(indianStates.length, 28);
  assert.equal(indianUnionTerritories.length, 8);
  assert.equal(new Set(indianRegions).size, 36);
  const payload = (state) => ({
    customer: {
      name: "Test Customer",
      email: "buyer@example.com",
      phone: "9876543210",
      address: "Test delivery address",
      city: "Indore",
      state,
      pin: "452001",
    },
    items: [{ productId: randomUUID(), size: "40", quantity: 1 }],
    requestId: randomUUID(),
  });
  for (const state of indianRegions)
    assert.equal(checkoutSchema.safeParse(payload(state)).success, true, state);
  for (const state of ["", "Invalid state", "California"]) {
    const invalid = checkoutSchema.safeParse(payload(state));
    assert.equal(invalid.success, false);
    assert.equal(
      invalid.error.issues[0].message,
      "Select a valid Indian state or union territory.",
    );
  }
});
