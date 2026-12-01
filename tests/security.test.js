const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const listHtmlFiles = (directory) =>
  fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return listHtmlFiles(entryPath);
    return entry.isFile() && path.extname(entry.name).toLowerCase() === ".html" ? [entryPath] : [];
  });

test("Vercel sends baseline browser security headers on every route", () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
  const headers = config.headers.find((rule) => rule.source === "/(.*)")?.headers;
  const headerMap = new Map(headers?.map(({ key, value }) => [key.toLowerCase(), value]));

  assert.equal(headerMap.get("x-content-type-options"), "nosniff");
  assert.equal(headerMap.get("x-frame-options"), "DENY");
  assert.equal(headerMap.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.equal(headerMap.get("permissions-policy"), "camera=(), geolocation=(), microphone=()");

  const csp = headerMap.get("content-security-policy");
  assert.ok(csp);
  const scriptSource = csp.split(";").map((directive) => directive.trim()).find((directive) => directive.startsWith("script-src "));
  assert.equal(scriptSource, "script-src 'self' https://challenges.cloudflare.com");
  assert.match(csp, /frame-src https:\/\/challenges\.cloudflare\.com/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
});

test("frontend HTML has no inline executable scripts, event handlers, or javascript URLs", () => {
  const htmlFiles = listHtmlFiles(path.join(root, "frontend"));
  assert.ok(htmlFiles.length > 0, "frontend should contain HTML files");

  htmlFiles.forEach((file) => {
    const html = fs.readFileSync(file, "utf8");
    const relativePath = path.relative(root, file);
    const scriptTags = [...html.matchAll(/<script\b([^>]*)>/gi)];
    scriptTags.forEach(([, attributes]) => {
      const hasSource = /(?:^|\s)src\s*=/i.test(attributes);
      const isJsonLd = /(?:^|\s)type\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json'|application\/ld\+json)(?:\s|$)/i.test(attributes);
      assert.ok(hasSource || isJsonLd, `${relativePath} contains an inline executable script`);
    });

    [...html.matchAll(/<[a-z][^>]*>/gi)].forEach(([tag]) => {
      assert.doesNotMatch(tag, /(?:^|\s)on[a-z0-9_-]+\s*=/i, `${relativePath} contains an inline event handler`);
    });
    assert.doesNotMatch(html, /javascript\s*:/i, `${relativePath} contains a javascript URL`);
  });
});

test("the admin sign-in page is not indexed or cached", () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));
  const rule = config.headers.find((item) => item.source === "/admin");
  const headerMap = new Map(rule?.headers.map(({ key, value }) => [key.toLowerCase(), value]));

  assert.equal(headerMap.get("x-robots-tag"), "noindex, nofollow, noarchive");
  assert.equal(headerMap.get("cache-control"), "no-store, max-age=0, must-revalidate");
  assert.match(fs.readFileSync(path.join(root, "frontend", "admin.html"), "utf8"), /name="robots" content="noindex, nofollow, noarchive"/);
});

test("all public forms include server-verifiable Turnstile challenges", () => {
  const frontend = path.join(root, "frontend");
  const forms = [
    ["index.html", "event-inquiry-form", "inquiry"],
    ["sponsorship.html", "sponsor-inquiry-form", "inquiry"],
    ["reservation.html", "reservation-form", "reservation"],
  ];

  forms.forEach(([file, formId, action]) => {
    const html = fs.readFileSync(path.join(frontend, file), "utf8");
    const form = html.match(new RegExp("<form[^>]*id=\"" + formId + "\"[\\s\\S]*?</form>"))?.[0];

    assert.ok(form, `${formId} should exist`);
    assert.match(form, new RegExp(`data-turnstile data-action="${action}"`));
    assert.match(form, /name="turnstile_token"/);
    assert.match(form, /type="submit" disabled/);
  });
});
