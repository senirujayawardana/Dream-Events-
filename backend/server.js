const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const reservationHandler = require("../api/reservation");
const apiHandlers = {
  "/api/admin": require("../api/admin"),
  "/api/admin-auth": require("../api/admin-auth"),
  "/api/admin-logout": require("../api/admin-logout"),
  "/api/admin-upload": require("../api/admin-upload"),
  "/api/content": require("../api/content"),
  "/api/inquiry": require("../api/inquiry"),
  "/api/reservation": reservationHandler,
  "/api/security-config": require("../api/security-config"),
};
const frontendRoot = path.resolve(__dirname, "..", "frontend");

const contentTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".xml": "application/xml; charset=utf-8",
};

const sendText = (response, statusCode, message) => {
  response.writeHead(statusCode, { "Content-Type": "text/plain; charset=utf-8" });
  response.end(message);
};

const server = http.createServer((request, response) => {
  let pathname;
  let requestUrl;
  try {
    requestUrl = new URL(request.url || "/", "http://localhost");
    pathname = decodeURIComponent(requestUrl.pathname);
    if (pathname.includes("\0")) {
      sendText(response, 400, "Invalid request path.");
      return;
    }
  } catch {
    sendText(response, 400, "Invalid request path.");
    return;
  }

  if (apiHandlers[pathname]) {
    const handler = apiHandlers[pathname];
    const isImageUpload = pathname === "/api/admin-upload";
    const bodyLimit = isImageUpload ? 2 * 1024 * 1024 : 10_000;
    let body = isImageUpload ? [] : "";
    let bodySize = 0;
    let bodyTooLarge = false;
    if (["POST", "PATCH", "PUT", "DELETE"].includes(request.method)) {
      request.on("data", (chunk) => {
        if (bodyTooLarge) return;
        if (isImageUpload) {
          const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          bodySize += bytes.length;
          body.push(bytes);
        } else {
          body += chunk;
          bodySize = Buffer.byteLength(body);
        }
        if (bodySize > bodyLimit) {
          bodyTooLarge = true;
          sendText(response, 413, "Request is too large.");
          request.resume();
        }
      });
      request.on("end", () => {
        if (bodyTooLarge) return;
        request.body = isImageUpload ? Buffer.concat(body, bodySize) : body;
        Promise.resolve().then(() => handler(request, response)).catch((error) => {
          console.error("Unable to process API request:", error);
          if (response.headersSent) {
            response.destroy(error);
          } else {
            sendText(response, 500, "Unable to process API request.");
          }
        });
      });
    } else {
      Promise.resolve().then(() => handler(request, response)).catch((error) => {
        console.error("Unable to process API request:", error);
        if (response.headersSent) {
          response.destroy(error);
        } else {
          sendText(response, 500, "Unable to process API request.");
        }
      });
    }
    return;
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" });
    response.end("Method not allowed.");
    return;
  }

  if (pathname === "/index.html") {
    response.writeHead(301, { Location: `/${requestUrl.search}` });
    response.end();
    return;
  }
  if (pathname === "/investor-relations") {
    response.writeHead(301, { Location: `/sponsorship${requestUrl.search}` });
    response.end();
    return;
  }
  if (pathname.endsWith(".html")) {
    response.writeHead(301, {
      Location: `${pathname.slice(0, -".html".length)}${requestUrl.search}`,
    });
    response.end();
    return;
  }
  if (pathname.length > 1 && pathname.endsWith("/")) {
    response.writeHead(301, {
      Location: `${pathname.slice(0, -1)}${requestUrl.search}`,
    });
    response.end();
    return;
  }

  if (pathname === "/api/health") {
    const health = JSON.stringify({ status: "ok", service: "dream-events" });
    response.writeHead(200, {
      "Cache-Control": "no-store",
      "Content-Length": Buffer.byteLength(health),
      "Content-Type": "application/json; charset=utf-8",
    });
    response.end(request.method === "HEAD" ? undefined : health);
    return;
  }

  const sendStaticError = (error) => {
    console.error("Unable to serve static file:", error);
    if (response.headersSent) {
      response.destroy();
    } else {
      sendText(response, 500, "Unable to read requested file.");
    }
  };

  try {
    const relativePath = pathname === "/sponsorship"
      ? "sponsorship.html"
      : pathname.replace(/^[/\\]+/, "") || "index.html";
    const filePath = path.resolve(frontendRoot, relativePath);
    const pathFromRoot = path.relative(frontendRoot, filePath);
    if (
      pathFromRoot === ".." ||
      pathFromRoot.startsWith(`..${path.sep}`) ||
      path.isAbsolute(pathFromRoot)
    ) {
      sendText(response, 403, "Forbidden.");
      return;
    }

    const serveFile = (requestedFilePath, allowCleanFallback) => fs.stat(requestedFilePath, (statError, stats) => {
      try {
        if (statError) {
          const notFound = statError.code === "ENOENT" || statError.code === "ENOTDIR";
          if (notFound && allowCleanFallback) {
            serveFile(`${requestedFilePath}.html`, false);
            return;
          }
          if (!notFound) console.error("Unable to inspect requested file:", statError);
          sendText(response, notFound ? 404 : 500, notFound ? "Not found." : "Unable to read requested file.");
          return;
        }

        if (!stats.isFile()) {
          sendText(response, 404, "Not found.");
          return;
        }

        const extension = path.extname(requestedFilePath).toLowerCase();
        response.writeHead(200, {
          "Cache-Control": "no-cache",
          "Content-Length": stats.size,
          "Content-Type": contentTypes[extension] || "application/octet-stream",
          "X-Content-Type-Options": "nosniff",
        });

        if (request.method === "HEAD") {
          response.end();
          return;
        }

        const fileStream = fs.createReadStream(requestedFilePath);
        fileStream.on("error", (streamError) => {
          console.error("Unable to stream requested file:", streamError);
          if (response.headersSent) {
            response.destroy();
          } else {
            sendText(response, 500, "Unable to read requested file.");
          }
        });
        fileStream.pipe(response);
      } catch (error) {
        sendStaticError(error);
      }
    });
    serveFile(filePath, path.extname(filePath) === "");
  } catch (error) {
    sendStaticError(error);
  }
});

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  server.on("error", (error) => {
    console.error("Dream Events server failed to start:", error);
    process.exitCode = 1;
  });

  server.listen(port, "127.0.0.1", () => {
    console.log(`Dream Events is running at http://127.0.0.1:${port}`);
  });
}

module.exports = server;
