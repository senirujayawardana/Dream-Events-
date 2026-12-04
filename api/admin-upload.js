const { randomUUID } = require("node:crypto");
const { metric } = require("@vercel/functions");
const { requireAdmin, respond } = require("./_lib");

const maxFileSize = 2 * 1024 * 1024;
const uploadTargets = {
  events: { bucket: "event-images", field: "image_url", metricType: "event_image" },
  sponsors: { bucket: "partner-logos", field: "logo_url", metricType: "partner_logo" },
};
const allowedTypes = new Map([
  ["image/jpeg", { extension: "jpg", matches: (file) => file.length >= 3 && file[0] === 0xff && file[1] === 0xd8 && file[2] === 0xff }],
  ["image/png", { extension: "png", matches: (file) => file.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) }],
  ["image/webp", { extension: "webp", matches: (file) => file.length >= 12 && file.toString("ascii", 0, 4) === "RIFF" && file.toString("ascii", 8, 12) === "WEBP" }],
]);

const respondWithMetrics = (response, statusCode, payload, startedAt, assetType) => {
  const outcome = statusCode === 201 ? "success" : "error";
  metric("admin_asset_upload.requests", 1, { asset_type: assetType, outcome });
  metric("admin_asset_upload.duration_ms", performance.now() - startedAt, { asset_type: assetType, outcome });
  respond(response, statusCode, payload);
};

const readUploadBody = async (request) => {
  if (Buffer.isBuffer(request.body)) return request.body;
  if (request.body instanceof Uint8Array) return Buffer.from(request.body);

  const contentLength = request.headers["content-length"];
  if (contentLength !== undefined) {
    const declaredLength = Number(contentLength);
    if (!Number.isSafeInteger(declaredLength) || declaredLength < 0) {
      const error = new Error("The image upload has an invalid content length.");
      error.statusCode = 400;
      throw error;
    }
    if (declaredLength > maxFileSize) {
      request.resume?.();
      const error = new Error("Choose an image that is 2 MB or smaller.");
      error.statusCode = 413;
      throw error;
    }
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    request.on("data", (chunk) => {
      if (tooLarge) return;
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += bytes.length;
      if (size > maxFileSize) {
        tooLarge = true;
        request.resume?.();
        const error = new Error("Choose an image that is 2 MB or smaller.");
        error.statusCode = 413;
        reject(error);
        return;
      }
      chunks.push(bytes);
    });
    request.on("end", () => {
      if (!tooLarge) resolve(Buffer.concat(chunks, size));
    });
    request.on("error", reject);
  });
};

const uploadObject = async (bucket, objectName, contentType, file) => {
  const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) throw new Error("Supabase is not configured.");

  let response;
  try {
    response = await fetch(`${supabaseUrl}/storage/v1/object/${bucket}/${objectName}`, {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        "Content-Type": contentType,
        "x-upsert": "false",
        "cache-control": "max-age=31536000",
      },
      body: file,
    });
  } catch {
    throw new Error("Supabase Storage is temporarily unavailable.");
  }

  if (!response.ok) {
    console.error(`Supabase Storage upload failed with HTTP ${response.status}.`);
    throw new Error("The logo image could not be uploaded.");
  }
  return `${supabaseUrl}/storage/v1/object/public/${bucket}/${objectName}`;
};

const adminUploadHandler = async (request, response) => {
  const startedAt = performance.now();
  const resourceName = new URL(request.url || "/", "http://localhost").searchParams.get("resource");
  const target = Object.hasOwn(uploadTargets, resourceName) ? uploadTargets[resourceName] : null;
  const metricType = target?.metricType || "unknown";
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    respondWithMetrics(response, 405, { error: "Method not allowed." }, startedAt, metricType);
    return;
  }

  let authorized;
  try {
    authorized = await requireAdmin(request);
  } catch (error) {
    respondWithMetrics(response, 503, { error: error instanceof Error ? error.message : "Admin access is unavailable." }, startedAt, metricType);
    return;
  }
  if (!authorized) {
    respondWithMetrics(response, 401, { error: "Sign in with the authorized admin account." }, startedAt, metricType);
    return;
  }
  if (!target) {
    respondWithMetrics(response, 400, { error: "Choose an event image or partner logo." }, startedAt, metricType);
    return;
  }

  const contentType = request.headers["content-type"]?.split(";")[0].trim().toLowerCase();
  const imageType = allowedTypes.get(contentType);
  if (!imageType) {
    respondWithMetrics(response, 400, { error: "Upload a PNG, JPEG, or WebP image." }, startedAt, metricType);
    return;
  }

  try {
    const file = await readUploadBody(request);
    if (!file.length) {
      respondWithMetrics(response, 400, { error: "Choose an image to upload." }, startedAt, metricType);
      return;
    }
    if (file.length > maxFileSize) {
      respondWithMetrics(response, 413, { error: "Choose an image that is 2 MB or smaller." }, startedAt, metricType);
      return;
    }
    if (!imageType.matches(file)) {
      respondWithMetrics(response, 400, { error: "The image contents do not match the selected file type." }, startedAt, metricType);
      return;
    }

    const objectName = `${randomUUID()}.${imageType.extension}`;
    const publicUrl = await uploadObject(target.bucket, objectName, contentType, file);
    respondWithMetrics(response, 201, { [target.field]: publicUrl }, startedAt, metricType);
  } catch (error) {
    const statusCode = Number.isInteger(error?.statusCode) ? error.statusCode : 503;
    respondWithMetrics(response, statusCode, {
      error: error instanceof Error ? error.message : "The image could not be uploaded.",
    }, startedAt, metricType);
  }
};

module.exports = adminUploadHandler;
module.exports.config = { api: { bodyParser: false } };
