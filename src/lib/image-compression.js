// Browser-side image conversion. No original image is sent to the server.
export const MAX_INPUT_BYTES = 20 * 1024 * 1024;
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
export const TARGET_BYTES = 400 * 1024;
export const MAX_WIDTH = 1600;
export const MAX_HEIGHT = 2400;
const qualities = [0.85, 0.78, 0.7, 0.62, 0.55];
const mimeTypes = ["image/jpeg", "image/png", "image/webp"];

export function fitDimensions(
  width,
  height,
  maxWidth = MAX_WIDTH,
  maxHeight = MAX_HEIGHT,
) {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 1 ||
    height < 1
  )
    throw Error("The image has invalid dimensions.");
  const ratio = Math.min(1, maxWidth / width, maxHeight / height);
  return {
    width: Math.max(1, Math.round(width * ratio)),
    height: Math.max(1, Math.round(height * ratio)),
  };
}

async function checkInput(file) {
  if (file.size === 0) throw Error("The image is empty.");
  if (file.size > MAX_INPUT_BYTES)
    throw Error("Original images must be 20 MB or smaller.");
  if (file.type && !mimeTypes.includes(file.type))
    throw Error("Choose a JPEG, PNG or WebP image.");
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const has = (offset, values) => values.every((v, i) => b[offset + i] === v);
  const format = has(0, [255, 216, 255])
    ? "image/jpeg"
    : has(0, [137, 80, 78, 71, 13, 10, 26, 10])
      ? "image/png"
      : has(0, [82, 73, 70, 70]) && has(8, [87, 69, 66, 80])
        ? "image/webp"
        : "";
  if (!format || (file.type && format !== file.type))
    throw Error("Invalid image. Choose a valid JPEG, PNG or WebP.");
}

async function decodeImage(file) {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: "from-image",
      });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        dispose: () => bitmap.close(),
      };
    } catch {
      /* Some browsers cannot decode every format with ImageBitmap. */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () =>
        reject(Error("Could not open this image. It may be damaged."));
      image.src = url;
    });
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      dispose: () => URL.revokeObjectURL(url),
    };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

function encode(canvas, quality) {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.type !== "image/webp" || blob.size === 0)
            return reject(
              Error(
                "This browser could not create a WebP image. Try a recent Chrome, Firefox or Safari.",
              ),
            );
          resolve(blob);
        },
        "image/webp",
        quality,
      );
    } catch {
      reject(Error("Could not compress this image. Try a smaller photograph."));
    }
  });
}

// The optional browser adapters allow the sizing/compression policy to be tested in Node.
export async function optimizeImage(
  file,
  {
    decode = decodeImage,
    createCanvas = () => document.createElement("canvas"),
  } = {},
) {
  await checkInput(file);
  const source = await decode(file);
  let canvas;
  try {
    const originalWidth = source.width,
      originalHeight = source.height;
    let { width, height } = fitDimensions(originalWidth, originalHeight);
    if (originalWidth * originalHeight > 80_000_000)
      throw Error(
        "This image has too many pixels. Choose an image below 80 megapixels.",
      );
    canvas = createCanvas();
    let best = null;
    for (let round = 0; round < 5; round++) {
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx)
        throw Error("Image processing is not available in this browser.");
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(source.source, 0, 0, width, height);
      for (const quality of qualities) {
        const blob = await encode(canvas, quality);
        const result = {
          blob,
          width,
          height,
          quality,
          originalWidth,
          originalHeight,
          originalBytes: file.size,
          compressedBytes: blob.size,
          name: file.name || "Image",
        };
        if (!best || blob.size < best.blob.size) best = result;
        if (blob.size <= TARGET_BYTES) return result;
      }
      // Reduce dimensions only if quality reduction alone cannot reach the target.
      if (Math.max(width, height) <= 640) break;
      const scale = Math.max(0.8, 640 / Math.max(width, height));
      const next = fitDimensions(
        originalWidth,
        originalHeight,
        Math.max(1, Math.floor(width * scale)),
        Math.max(1, Math.floor(height * scale)),
      );
      if (next.width === width && next.height === height) break;
      ({ width, height } = next);
    }
    if (!best || best.blob.size > MAX_UPLOAD_BYTES)
      throw Error(
        "Could not compress this image below 2 MB. Try a smaller image.",
      );
    return best;
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    source.dispose();
  }
}
export function formatBytes(bytes) {
  return bytes >= 1024 * 1024
    ? (bytes / (1024 * 1024)).toFixed(2) + " MB"
    : bytes >= 1024
      ? Math.round(bytes / 1024) + " KB"
      : bytes + " B";
}
