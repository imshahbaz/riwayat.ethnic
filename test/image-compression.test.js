import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  optimizeImage,
  fitDimensions,
  TARGET_BYTES,
  MAX_INPUT_BYTES,
  MAX_UPLOAD_BYTES,
} from "../src/lib/image-compression.js";
import { validateWebP } from "../server/lib/webp.js";

const file = (type = "image/jpeg", header = [255, 216, 255, 0], size = 1024) =>
  new File(
    [
      Uint8Array.from(header),
      new Uint8Array(Math.max(0, size - header.length)),
    ],
    "photo.jpg",
    { type },
  );
function adapters(width, height, encodedSize, mime = "image/webp") {
  const calls = [];
  let disposed = false,
    draws = 0;
  const canvas = {
    width: 0,
    height: 0,
    getContext() {
      return {
        drawImage() {
          draws++;
        },
      };
    },
    toBlob(cb, type, quality) {
      calls.push({ width: this.width, height: this.height, type, quality });
      cb({ type: mime, size: encodedSize(this.width, this.height, quality) });
    },
  };
  return {
    options: {
      decode: async () => ({
        source: {},
        width,
        height,
        dispose: () => {
          disposed = true;
        },
      }),
      createCanvas: () => canvas,
    },
    calls,
    disposed: () => disposed,
    draws: () => draws,
  };
}
test("resize fits the rectangle without upscaling or distorting images", () => {
  assert.deepEqual(fitDimensions(4000, 6000), { width: 1600, height: 2400 });
  assert.deepEqual(fitDimensions(6000, 4000), { width: 1600, height: 1067 });
  assert.deepEqual(fitDimensions(400, 800), { width: 400, height: 800 });
  assert.deepEqual(fitDimensions(1, 5000), { width: 1, height: 2400 });
  assert.throws(() => fitDimensions(0, 100), /invalid dimensions/);
});
test("compression begins at 85% and keeps small images below target without padding", async () => {
  const a = adapters(400, 800, () => 50 * 1024);
  const result = await optimizeImage(file(), a.options);
  assert.equal(result.quality, 0.85);
  assert.equal(result.compressedBytes, 50 * 1024);
  assert.deepEqual(a.calls, [
    { width: 400, height: 800, type: "image/webp", quality: 0.85 },
  ]);
  assert.equal(a.disposed(), true);
});
test("compression first reduces quality, then dimensions when necessary", async () => {
  const a = adapters(4000, 6000, (w, h, q) =>
    w === 1600 ? TARGET_BYTES + 1 : q >= 0.7 ? TARGET_BYTES + 2 : 300 * 1024,
  );
  const result = await optimizeImage(file(), a.options);
  assert.equal(result.width, 1280);
  assert.equal(result.height, 1920);
  assert.equal(result.quality, 0.62);
  assert.equal(a.calls[0].quality, 0.85);
  assert.equal(a.calls[4].quality, 0.55);
  assert.equal(a.calls[5].width, 1280);
  assert.equal(a.calls[5].quality, 0.85);
  assert.ok(result.compressedBytes <= TARGET_BYTES);
  assert.equal(a.disposed(), true);
  assert.equal(a.draws(), 2);
});
test("validates JPEG, PNG and WebP input, rejects unsupported or oversized originals", async () => {
  const a = adapters(100, 100, () => 1024);
  await optimizeImage(
    file("image/png", [137, 80, 78, 71, 13, 10, 26, 10]),
    a.options,
  );
  await optimizeImage(
    file("image/webp", [82, 73, 70, 70, 0, 0, 0, 0, 87, 69, 66, 80]),
    a.options,
  );
  await optimizeImage(file("", [255, 216, 255, 0]), a.options);
  await assert.rejects(
    optimizeImage(file("image/gif", [71, 73, 70, 56]), a.options),
    /JPEG, PNG or WebP/,
  );
  await assert.rejects(
    optimizeImage(file("image/png", [255, 216, 255, 0]), a.options),
    /Invalid image/,
  );
  await assert.rejects(
    optimizeImage(new File([], "empty.png", { type: "image/png" }), a.options),
    /empty/,
  );
  await assert.rejects(
    optimizeImage(
      file("image/jpeg", [255, 216, 255, 0], MAX_INPUT_BYTES + 1),
      a.options,
    ),
    /20 MB/,
  );
});
test("compression never uploads over 2 MB; reports browser encoding failure", async () => {
  const a = adapters(2000, 3000, () => MAX_UPLOAD_BYTES + 1);
  await assert.rejects(optimizeImage(file(), a.options), /below 2 MB/);
  assert.ok(a.disposed());
  const b = adapters(100, 150, () => 500 * 1024);
  assert.equal(
    (await optimizeImage(file(), b.options)).compressedBytes,
    500 * 1024,
  );
  const c = adapters(100, 150, () => 1024, "image/png");
  await assert.rejects(
    optimizeImage(file(), c.options),
    /could not create a WebP/,
  );
  assert.ok(c.disposed());
});
const real = readFileSync(
  new URL("../public/images/open-jodhpuri.webp", import.meta.url),
);
test("server verifies WebP container, frame dimensions, truncation and limits", () => {
  assert.deepEqual(validateWebP(real), { width: 900, height: 1200 });
  assert.throws(
    () => validateWebP(real.subarray(0, real.length - 1)),
    /Invalid/,
  );
  const fake = Buffer.alloc(32);
  fake.write("RIFF");
  fake.write("WEBP", 8);
  assert.throws(() => validateWebP(fake), /Invalid/);
  const big = Buffer.from(real);
  big.writeUInt16LE(1700, 26);
  assert.throws(() => validateWebP(big), /1600/);
  assert.throws(
    () => validateWebP(Buffer.alloc(MAX_UPLOAD_BYTES + 1)),
    /Invalid/,
  );
  const junk = Buffer.concat([real, Buffer.from("EXIF"), Buffer.alloc(4)]);
  junk.writeUInt32LE(junk.length - 8, 4);
  assert.throws(() => validateWebP(junk), /Invalid/);
});
