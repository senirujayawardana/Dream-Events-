const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const readFrontend = (file) => fs.readFileSync(path.join(root, "frontend", file), "utf8");

const linearize = (value) => {
  const channel = Number.parseInt(value, 16) / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
};

const luminance = (hex) => (
  0.2126 * linearize(hex.slice(1, 3))
  + 0.7152 * linearize(hex.slice(3, 5))
  + 0.0722 * linearize(hex.slice(5, 7))
);

const contrastRatio = (foreground, background) => {
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
};

test("homepage skip link reaches main content and public copy has no TODOs", () => {
  const html = readFrontend("index.html");
  const css = readFrontend("styles.css");

  assert.match(html, /<a class="skip-link" href="#main-content">Skip to main content<\/a>/);
  assert.match(html, /<main id="main-content" tabindex="-1">/);
  assert.match(css, /\.skip-link:focus \{[^}]*outline: 3px solid var\(--teal-dark\)/);
  assert.doesNotMatch(html, /\bTODO:/);
});

test("muted text meets WCAG AA contrast on site light backgrounds", () => {
  const css = readFrontend("styles.css");
  const muted = css.match(/--muted:\s*(#[0-9a-f]{6})/i)?.[1];
  const backgrounds = [
    "#ffffff",
    "#f9fbfc",
    "#f8fbfc",
    "#f8fafb",
    "#f3f8f9",
    "#f7fafb",
    "#e9f4f6",
    "#e8eff4",
    "#e3f1f3",
    "#e3eeec",
    "#d7eff2",
  ];

  assert.ok(muted, "styles.css should define the muted text color");
  backgrounds.forEach((background) => {
    assert.ok(
      contrastRatio(muted, background) >= 4.5,
      `${muted} should meet 4.5:1 contrast on ${background}`,
    );
  });
});

test("hero sticker and photo caption maintain text contrast", () => {
  const css = readFrontend("styles.css");
  const tealDark = css.match(/--teal-dark:\s*(#[0-9a-f]{6})/i)?.[1];
  const sticker = css.match(/\.hero-sticker\s*\{[^}]*background:\s*var\(--teal-dark\)/);
  const caption = css.match(/\.hero-image-label\s*\{[^}]*background:\s*rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/);

  assert.ok(tealDark && sticker, "the hero sticker should use the darker brand teal");
  assert.ok(contrastRatio("#ffffff", tealDark) >= 4.5, "white sticker text should meet WCAG AA");
  assert.ok(caption, "the photo caption should have a dark backing");
  const [, red, green, blue, alpha] = caption;
  const composite = `#${[red, green, blue]
    .map((channel) => Math.round(Number(channel) * Number(alpha) + 255 * (1 - Number(alpha)))
      .toString(16)
      .padStart(2, "0"))
    .join("")}`;
  assert.ok(contrastRatio("#ffffff", composite) >= 4.5, "white caption text should meet WCAG AA over a white image");
});

test("form controls provide an opaque keyboard focus indicator", () => {
  const css = readFrontend("styles.css");
  const focusRule = css.match(/\.reservation-field input:focus-visible[^}]+/);

  assert.ok(focusRule, "form fields should define a keyboard focus style");
  assert.match(focusRule[0], /\.reservation-field select:focus-visible/);
  assert.match(focusRule[0], /outline:\s*2px solid var\(--teal-dark\)/);
  assert.match(focusRule[0], /outline-offset:\s*2px/);
});

test("scroll animations run regardless of reduced-motion preferences", () => {
  const css = readFrontend("styles.css");
  const script = readFrontend("script.js");

  assert.match(css, /\.reveal\s*\{\s*opacity:\s*1;\s*transform:\s*none;/);
  assert.match(css, /\.reveal-ready \.reveal:not\(\.is-visible\)\s*\{\s*opacity:\s*0;/);
  assert.match(script, /document\.documentElement\.classList\.add\("reveal-ready"\)/);
  assert.doesNotMatch(script, /prefers-reduced-motion|reducedMotionQuery/);
  assert.doesNotMatch(css, /prefers-reduced-motion/);
});

test("butterflies keep flying when reduced motion is enabled", () => {
  const html = readFrontend("index.html");
  const css = readFrontend("styles.css");
  const script = readFrontend("script.js");

  assert.doesNotMatch(html, /butterfly-motion-toggle|Butterfly movement: off/);
  assert.doesNotMatch(script, /butterflyMotionToggle|butterflyMotionEnabled|butterfly-motion-enabled/);
  assert.doesNotMatch(css, /prefers-reduced-motion/);
  assert.match(css, /\.butterfly-flight-one \{[^}]*animation: butterfly-flight-one 10s ease-in-out infinite;/);
  assert.match(css, /\.packages-butterfly-one \{[^}]*animation: package-butterfly-one 11s ease-in-out infinite;/);
});

test("butterfly wings receive randomized flap timing on all pages", () => {
  const script = readFrontend("script.js");
  const artwork = readFrontend("assets/butterfly.svg");

  assert.match(script, /\.butterfly-flight img, \.packages-butterfly img/);
  assert.match(script, /Math\.random\(\) \* duration/);
  assert.match(script, /animation\.setAttribute\("dur"/);
  assert.match(script, /animation\.setAttribute\("begin"/);
  assert.match(artwork, /class="wing-left"/);
  assert.match(artwork, /class="wing-right"/);
});

test("event calendar uses a labeled group of native buttons with selected state", () => {
  const html = readFrontend("index.html");
  const script = readFrontend("script.js");

  assert.match(html, /id="event-calendar" role="group" aria-label="Upcoming event dates"/);
  assert.doesNotMatch(html, /role="grid"/);
  assert.doesNotMatch(script, /setAttribute\("role", "(?:columnheader|gridcell)"\)/);
  assert.match(script, /dayButton\.setAttribute\("aria-pressed", String\(dateKey === selectedDate\)\);/);
  assert.match(script, /dayButton\.dataset\.dateKey = dateKey;/);
  assert.match(script, /renderCalendar\(\);\s*eventCalendar\.querySelector\(`\[data-date-key="\$\{dateKey\}"\]`\)\.focus\(\);/);
});
