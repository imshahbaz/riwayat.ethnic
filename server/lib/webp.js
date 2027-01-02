// Validate the static WebP container and declared frame dimensions without
// installing an image decoder on the server. This is structural validation,
// not a full pixel decode.
export const MAX_WEBP_BYTES = 2 * 1024 * 1024;
const invalid = () => {
  throw Error(
    "Invalid or unsupported WebP image. Please reselect the original image and compress it again.",
  );
};
export function validateWebP(b) {
  if (!Buffer.isBuffer(b) || b.length < 26 || b.length > MAX_WEBP_BYTES)
    invalid();
  if (
    b.toString("ascii", 0, 4) !== "RIFF" ||
    b.toString("ascii", 8, 12) !== "WEBP" ||
    b.readUInt32LE(4) !== b.length - 8
  )
    invalid();
  let offset = 12,
    canvas = null,
    frame = null,
    flags = 0,
    alpha = false,
    icc = false;
  while (offset < b.length) {
    if (offset + 8 > b.length) invalid();
    const type = b.toString("ascii", offset, offset + 4),
      length = b.readUInt32LE(offset + 4),
      start = offset + 8,
      end = start + length,
      next = end + (length % 2);
    if (next > b.length || (length % 2 && b[end] !== 0)) invalid();
    if (type === "VP8X") {
      if (offset !== 12 || canvas || length !== 10) invalid();
      flags = b[start];
      // Reject reserved bits, animation, and private input metadata.
      if ((flags & ~0x30) !== 0 || b[start + 1] || b[start + 2] || b[start + 3])
        invalid();
      canvas = {
        width: b.readUIntLE(start + 4, 3) + 1,
        height: b.readUIntLE(start + 7, 3) + 1,
      };
    } else if (type === "ICCP") {
      if (!canvas || !(flags & 0x20) || icc || alpha || frame || length < 1)
        invalid();
      icc = true;
    } else if (type === "ALPH") {
      if (
        !canvas ||
        !(flags & 0x10) ||
        alpha ||
        frame ||
        length < 2 ||
        b[start] & 0xc0
      )
        invalid();
      alpha = true;
    } else if (type === "VP8 ") {
      if (
        frame ||
        length < 11 ||
        b[start] & 1 ||
        b[start + 3] !== 0x9d ||
        b[start + 4] !== 1 ||
        b[start + 5] !== 0x2a
      )
        invalid();
      const partition = b.readUIntLE(start, 3) >>> 5;
      if (partition === 0 || partition > length - 10) invalid();
      frame = {
        width: b.readUInt16LE(start + 6) & 0x3fff,
        height: b.readUInt16LE(start + 8) & 0x3fff,
      };
    } else if (type === "VP8L") {
      if (frame || alpha || length < 6 || b[start] !== 0x2f) invalid();
      const bits = b.readUInt32LE(start + 1);
      if (bits >>> 29) invalid();
      frame = {
        width: (bits & 0x3fff) + 1,
        height: ((bits >>> 14) & 0x3fff) + 1,
      };
    } else invalid(); // No animation, EXIF, XMP or unexpected payload chunks.
    offset = next;
  }
  if (!frame || !frame.width || !frame.height || offset !== b.length) invalid();
  if (
    canvas &&
    (canvas.width !== frame.width ||
      canvas.height !== frame.height ||
      Boolean(flags & 0x20) !== icc)
  )
    invalid();
  if (frame.width > 1600 || frame.height > 2400)
    throw Error("Optimized images must be at most 1600 × 2400 pixels.");
  return frame;
}
