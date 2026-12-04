const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");

const server = require("../backend/server");

const withServer = async (callback) => {
  await new Promise((resolve, reject) => {
    const handleError = (error) => reject(error);
    server.once("error", handleError);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", handleError);
      resolve();
    });
  });

  try {
    await callback(server.address().port);
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
};

const get = (port, requestPath) => new Promise((resolve, reject) => {
  const request = http.get({
    hostname: "127.0.0.1",
    port,
    path: requestPath,
    agent: false,
  }, (response) => {
    let body = "";
    response.setEncoding("utf8");
    response.on("data", (chunk) => { body += chunk; });
    response.on("end", () => resolve({ statusCode: response.statusCode, body }));
  });
  request.on("error", reject);
});

const post = (port, requestPath, body, headers = {}) => new Promise((resolve, reject) => {
  const request = http.request({
    hostname: "127.0.0.1",
    port,
    path: requestPath,
    method: "POST",
    headers: {
      "Content-Length": body.length,
      "Content-Type": "image/png",
      ...headers,
    },
    agent: false,
  }, (response) => {
    let responseBody = "";
    response.setEncoding("utf8");
    response.on("data", (chunk) => { responseBody += chunk; });
    response.on("end", () => resolve({ statusCode: response.statusCode, body: responseBody }));
  });
  request.on("error", reject);
  request.end(body);
});

test("the local server rejects decoded NUL bytes in request paths", async () => {
  await withServer(async (port) => {
    const response = await get(port, "/%00");

    assert.equal(response.statusCode, 400);
    assert.equal(response.body, "Invalid request path.");
  });
});

test("the local server returns 500 when the static-file branch throws", async () => {
  const originalStat = fs.stat;
  const originalConsoleError = console.error;
  try {
    fs.stat = () => { throw new Error("Simulated filesystem failure."); };
    console.error = () => {};
    await withServer(async (port) => {
      const response = await get(port, "/not-a-real-file");

      assert.equal(response.statusCode, 500);
      assert.equal(response.body, "Unable to read requested file.");
    });
  } finally {
    fs.stat = originalStat;
    console.error = originalConsoleError;
  }
});

test("the local server accepts binary partner logos larger than the JSON body limit", async () => {
  const env = {
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    ADMIN_EMAIL: process.env.ADMIN_EMAIL,
  };
  const originalFetch = global.fetch;
  const body = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(12_000),
  ]);
  try {
    process.env.SUPABASE_URL = "https://supabase.example";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
    process.env.SUPABASE_ANON_KEY = "test-anon-key";
    process.env.ADMIN_EMAIL = "admin@example.com";
    global.fetch = async (url) => {
      if (url === "https://supabase.example/auth/v1/user") {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: "admin-user-id",
            email: "admin@example.com",
            email_confirmed_at: "2026-01-01T00:00:00Z",
          }),
        };
      }
      return { ok: true, status: 200 };
    };

    await withServer(async (port) => {
      const response = await post(port, "/api/admin-upload?resource=sponsors", body, {
        Authorization: "Bearer valid-admin-token",
      });

      assert.equal(response.statusCode, 201);
      assert.match(JSON.parse(response.body).logo_url, /\/partner-logos\/[0-9a-f-]+\.png$/);
    });
  } finally {
    global.fetch = originalFetch;
    Object.entries(env).forEach(([key, value]) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
  }
});
