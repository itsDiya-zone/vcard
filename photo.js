"use strict";

// Version 40-M has 2334 data bytes. Byte mode needs 20 header bits.
const QR_LIMIT = 18 * 47 + 31 * 48 - 3;
const PHOTO_SIZES = [128, 96, 80, 64, 48, 32];
const MAX_PHOTO_BYTES = Math.floor((QR_LIMIT * 3) / 4);

function urlBytes(url) {
  return new TextEncoder().encode(url).length;
}

function base64Url(data) {
  return data.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

// Flatten transparency on white so the JPEG and WebP share the same background.
function squareCanvas(image, size) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingQuality = "high";
  const side = Math.min(image.width, image.height);
  ctx.drawImage(
    image,
    (image.width - side) / 2,
    (image.height - side) / 2,
    side,
    side,
    0,
    0,
    size,
    size,
  );
  return canvas;
}

function jpegData(canvas) {
  const data = canvas.toDataURL("image/jpeg", 1);
  return data.startsWith("data:image/jpeg;base64,") ? data.split(",")[1] : null;
}

// Keep only small canvases in memory after decoding the selected file.
async function preparePhoto(file) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    !file.size ||
    file.size > 10000000
  ) {
    throw Error("Pilih fail JPEG, PNG atau WebP sehingga 10 MB.");
  }
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const signature = String.fromCharCode(...header);
  const matches = {
    "image/jpeg": signature.startsWith("\xff\xd8\xff"),
    "image/png": signature.startsWith("\x89PNG\r\n\x1a\n"),
    "image/webp": signature.startsWith("RIFF") && signature.slice(8) === "WEBP",
  };
  if (!matches[file.type]) throw Error("Format fail gambar tidak sah.");

  const image = new Image();
  image.src = URL.createObjectURL(file);
  try {
    await image.decode();
    if (image.width * image.height > 40000000) throw Error();
    const canvases = PHOTO_SIZES.map((size) => squareCanvas(image, size));
    const preview = squareCanvas(image, Math.min(384, image.width, image.height));
    return {
      original: file.size,
      canvases,
      cache: new Map(),
      src: preview.toDataURL(),
      reference: pixels(canvases[0]),
      jpeg: jpegData(preview),
    };
  } catch {
    throw Error("Gambar tidak dapat dibaca atau melebihi 40 megapiksel.");
  } finally {
    URL.revokeObjectURL(image.src);
  }
}

// Keep the opaque VP8 image, dropping optional metadata such as color profiles.
function compactWebP(src) {
  const raw = atob(src.split(",")[1]);
  const view = new DataView(Uint8Array.from(raw, (char) => char.charCodeAt(0)).buffer);
  let offset = 12;
  while (offset + 8 <= raw.length) {
    const length = view.getUint32(offset + 4, true);
    const end = offset + 8 + length + (length % 2);
    if (raw.startsWith("VP8 ", offset) && end <= raw.length) {
      const chunk = raw.slice(offset, end);
      view.setUint32(4, chunk.length + 4, true);
      return btoa(String.fromCharCode(...new Uint8Array(view.buffer, 0, 12)) + chunk);
    }
    offset = end;
  }
  throw Error("Format WebP ini tidak disokong.");
}

// Encode each size and quality once, always from its original crop.
function encodePhoto(source, canvas, quality) {
  const key = canvas.width + "-" + quality;
  if (!source.cache.has(key)) {
    const src = canvas.toDataURL("image/webp", quality / 100);
    if (!src.startsWith("data:image/webp;base64,")) {
      throw Error("Pelayar ini tidak menyokong pengekodan WebP.");
    }
    const data = compactWebP(src);
    source.cache.set(key, {
      src: "data:image/webp;base64," + data,
      value: base64Url(data),
      bytes: atob(data).length,
      size: canvas.width,
      quality,
    });
  }
  return source.cache.get(key);
}

// Search for a high quality setting that fits the available Base64URL space.
function bestFit(source, canvas, available) {
  let low = 5;
  // At 100 Chrome switches to lossless VP8L, outside our compact VP8 format.
  let high = 99;
  let best;
  while (low <= high) {
    const quality = Math.floor((low + high) / 2);
    const candidate = encodePhoto(source, canvas, quality);
    if (candidate.value.length <= available) {
      best = candidate;
      low = quality + 1;
    } else high = quality - 1;
  }
  // WebP sizes can dip at a higher setting. Compare nearby encodings too:
  // the highest setting is not always the closest match to the original.
  const nearby = [];
  const centre = best?.quality ?? 5;
  for (let q = Math.max(5, centre - 2); q <= Math.min(99, centre + 3); q++) {
    const candidate = encodePhoto(source, canvas, q);
    if (candidate.value.length <= available) nearby.push(candidate);
  }
  return nearby;
}

function pixels(canvas) {
  return canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
}

// Compare decoded pixels at the same display size. Give the centre of the
// portrait more weight, including small contrast changes around eyes and hair.
async function portraitError(reference, candidate) {
  const image = new Image();
  image.src = candidate.src;
  await image.decode();
  const size = PHOTO_SIZES[0];
  const sample = pixels(squareCanvas(image, size));
  let error = 0;
  const differences = new Float32Array(size * size);
  for (let i = 0; i < differences.length; i++) {
    const x = i % size;
    const y = Math.floor(i / size);
    const offset = i * 4;
    const r = sample[offset] - reference[offset];
    const g = sample[offset + 1] - reference[offset + 1];
    const b = sample[offset + 2] - reference[offset + 2];
    const light = 0.299 * r + 0.587 * g + 0.114 * b;
    differences[i] = light;
    const dx = x ? light - differences[i - 1] : 0;
    const dy = y ? light - differences[i - size] : 0;
    const distance = (x / size - 0.5) ** 2 + (y / size - 0.5) ** 2;
    const weight = 1 + 3 * Math.exp(-12 * distance);
    error +=
      weight * (light ** 2 + 0.4 * (dx ** 2 + dy ** 2) + 0.05 * (r * r + g * g + b * b));
  }
  // Pixel differences can understate block artifacts at very low quality.
  // Prefer a cleaner smaller crop when the two scores are close.
  const compressionPenalty = Math.max(0, 45 - candidate.quality) / 45;
  return error * (1 + compressionPenalty ** 2);
}

async function fitPhoto(source, card) {
  // The unpadded photo uses only single-byte URL-safe characters.
  const available = QR_LIMIT - urlBytes(cardUrl({ ...card, photo: "" }).href);
  const candidates = source.canvases.flatMap((canvas) => bestFit(source, canvas, available));
  const errors = await Promise.all(
    candidates.map(
      (candidate) => (candidate.error ??= portraitError(source.reference, candidate)),
    ),
  );
  const best = candidates[errors.indexOf(Math.min(...errors))];
  if (!best || urlBytes(cardUrl({ ...card, photo: best.value }).href) > QR_LIMIT) {
    throw Error(
      "Gambar tidak muat dalam kod QR. Pendekkan maklumat atau jana QR tanpa gambar.",
    );
  }
  return best;
}

// Only accept the small, single-frame lossy WebP files produced by this editor.
async function restorePhoto(value) {
  if (
    !value ||
    value.length > Math.ceil((MAX_PHOTO_BYTES * 4) / 3) ||
    !/^[A-Za-z0-9_-]+$/.test(value)
  )
    throw Error();
  const raw = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
  if (raw.length < 30 || raw.length > MAX_PHOTO_BYTES || base64Url(btoa(raw)) !== value)
    throw Error();
  const view = new DataView(Uint8Array.from(raw, (char) => char.charCodeAt(0)).buffer);
  const size = view.getUint16(26, true);
  const chunk = view.getUint32(16, true);
  if (
    !raw.startsWith("RIFF") ||
    raw.slice(8, 16) !== "WEBPVP8 " ||
    view.getUint32(4, true) !== raw.length - 8 ||
    chunk + (chunk % 2) !== raw.length - 20 ||
    raw.slice(23, 26) !== "\x9d\x01\x2a" ||
    !PHOTO_SIZES.includes(size) ||
    size !== view.getUint16(28, true)
  )
    throw Error();

  const image = new Image();
  image.src = "data:image/webp;base64," + btoa(raw);
  await image.decode();
  if (image.width !== size || image.height !== size) throw Error();
  return {
    value,
    src: image.src,
    size,
    bytes: raw.length,
    jpeg: jpegData(squareCanvas(image, size)),
  };
}
