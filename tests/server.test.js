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
