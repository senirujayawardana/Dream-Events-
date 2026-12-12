const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const siteOrigin = "https://www.dreamevents.com.lk";
const readFrontend = (file) => fs.readFileSync(path.join(root, "frontend", file), "utf8");

test("date keys use the local calendar date at 01:00 in Asia/Colombo", () => {
  const source = readFrontend("script.js");
  const helperMatch = source.match(/const toLocalDateKey = \(date\) => \{[\s\S]*?\n\};/);
  assert.ok(helperMatch, "script.js should define the local date key helper");

  const previousTimezone = process.env.TZ;
  process.env.TZ = "Asia/Colombo";
  try {
    const localDate = new Date(2026, 11, 1, 1);
    const toLocalDateKey = vm.runInNewContext(`${helperMatch[0]}; toLocalDateKey`);
    assert.equal(localDate.getHours(), 1);
    assert.equal(localDate.toISOString().slice(0, 10), "2026-11-30");
    assert.equal(toLocalDateKey(localDate), "2026-12-01");
  } finally {
    if (previousTimezone === undefined) delete process.env.TZ;
    else process.env.TZ = previousTimezone;
  }
});

test("public pages declare unique titles, descriptions, canonicals, and large social images", () => {
  const pages = [
    ["index.html", `${siteOrigin}/`],
    ["packages.html", `${siteOrigin}/packages`],
    ["story.html", `${siteOrigin}/story`],
    ["sponsorship.html", `${siteOrigin}/sponsorship`],
  ];
  const titles = new Set();

  pages.forEach(([file, canonical]) => {
    const html = readFrontend(file);
    const title = html.match(/<title>(.*?)<\/title>/)?.[1];
    assert.ok(title, `${file} should have a title`);
    assert.ok(title.length <= 60, `${file} title should fit a search result title`);
    assert.ok(!titles.has(title), `${file} should have a unique title`);
    titles.add(title);
    assert.match(html, /<meta\s+name="description"\s+content="[^"]{70,170}"/);
    assert.ok(html.includes(`<link rel="canonical" href="${canonical}" />`), `${file} should use its canonical URL`);
    assert.ok(html.includes(`<meta property="og:url" content="${canonical}" />`), `${file} should use its canonical social URL`);
    assert.match(html, /<meta property="og:image" content="https:\/\/www\.dreamevents\.com\.lk\/assets\/[^"]+"/);
    assert.match(html, /<meta name="twitter:card" content="summary_large_image"/);
  });
});

test("legal pages have unique titles, descriptions, and canonical URLs", () => {
  [
    ["privacy.html", `${siteOrigin}/privacy`],
    ["booking-terms.html", `${siteOrigin}/booking-terms`],
  ].forEach(([file, canonical]) => {
    const html = readFrontend(file);
    assert.match(html, /<title>[^<]+<\/title>/);
    assert.match(html, /<meta\s+name="description"\s+content="[^"]{70,170}"/);
    assert.ok(html.includes(`<link rel="canonical" href="${canonical}" />`));
  });
});

test("homepage structured data identifies the site and organization at the canonical origin", () => {
  const html = readFrontend("index.html");
  const schemas = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map((match) => JSON.parse(match[1]));
  const organization = schemas.find((schema) => schema["@type"] === "Organization");
  const website = schemas.find((schema) => schema["@type"] === "WebSite");

  assert.ok(organization);
  assert.equal(organization.url, `${siteOrigin}/`);
  assert.equal(organization.name, "Dream Events");
  assert.ok(organization.sameAs.includes("https://www.instagram.com/dream_events.lk/"));
  assert.ok(website);
  assert.equal(website.url, siteOrigin);
  assert.equal(website.name, "Dream Events");
  assert.deepEqual(website.alternateName, ["Dream Events Sri Lanka", "dreamevents.com.lk"]);
  assert.equal(website.publisher["@id"], organization["@id"]);
  assert.match(html, /<meta property="og:site_name" content="Dream Events" \/>/);
});

test("public pages use a square branded favicon", () => {
  const pages = fs.readdirSync(path.join(root, "frontend")).filter((file) => file.endsWith(".html"));
  const favicon = fs.readFileSync(path.join(root, "frontend", "assets", "dream-events-favicon.svg"), "utf8");

  assert.match(favicon, /viewBox="0 0 64 64"/);
  pages.forEach((file) => {
    assert.match(readFrontend(file), /<link rel="icon" type="image\/svg\+xml" href="\/assets\/dream-events-favicon\.svg" sizes="any" \/>/);
  });
});

test("homepage SEO copy and service links match the requested search topics", () => {
  const homepage = readFrontend("index.html");

  assert.match(homepage, /<title>Dream Events \| Event Planner in Sri Lanka<\/title>/);
  assert.match(homepage, /<p class="eyebrow"><span class="eyebrow-line"><\/span> Sri Lanka<\/p>/);
  assert.match(homepage, /<h1>Make your<br \/>moment mean <em>more\.<\/em><\/h1>/);
  assert.doesNotMatch(homepage, /<p class="eyebrow"><span class="eyebrow-line"><\/span>[^<]*Southern Province/);
  assert.doesNotMatch(homepage, /class="hero-tagline"/);
  assert.match(homepage, /From Matara,[\s\S]*more than 3,000 guests/);
  assert.match(homepage, /<h2 class="reveal">Concert and festival production in Sri Lanka<\/h2>/);
  assert.match(homepage, /<h2 class="reveal">Weddings and celebrations in the Southern Province<\/h2>/);
  assert.match(homepage, /<a href="#mihiraviye-gallery">See our concerts &amp; festivals/);
  assert.match(homepage, /<a href="#past-events">See our corporate event work/);
  assert.match(homepage, /<a href="#past-events">See our weddings &amp; celebrations/);
  assert.match(homepage, /id="mihiraviye-gallery"/);
  assert.match(homepage, /id="past-events"/);
});

test("Our work navigation opens the Mihiraviye feature from every public page", () => {
  const homepage = readFrontend("index.html");
  assert.match(homepage, /<a href="#work">Our work<\/a>/);
  assert.match(homepage, /<section class="featured" id="work">/);

  ["packages.html", "reservation.html", "sponsorship.html", "story.html"].forEach((file) => {
    assert.match(readFrontend(file), /<a href="\/#work">Our work<\/a>/, `${file} should link to the Mihiraviye feature`);
  });
});

test("static images have dimensions, WebP sources, and async lazy decoding", () => {
  const pages = fs.readdirSync(path.join(root, "frontend")).filter((file) => file.endsWith(".html"));

  pages.forEach((file) => {
    const html = readFrontend(file);
    const images = [...html.matchAll(/<img\b[^>]*>/gi)];

    images.forEach((match) => {
      const tag = match[0];
      assert.match(tag, /\bwidth="\d+"/, `${file} image should declare its width`);
      assert.match(tag, /\bheight="\d+"/, `${file} image should declare its height`);
      if (/\bloading="lazy"/i.test(tag)) {
        assert.match(tag, /\bdecoding="async"/i, `${file} lazy images should decode asynchronously`);
      }

      const src = tag.match(/\bsrc="([^"]+)"/i)?.[1];
      if (!src || !/\.jpe?g$/i.test(src)) return;

      const beforeImage = html.slice(0, match.index);
      const pictureStart = beforeImage.lastIndexOf("<picture>");
      assert.ok(pictureStart > beforeImage.lastIndexOf("</picture>"), `${file} JPEG should be inside a picture`);
      const pictureContent = html.slice(pictureStart, match.index);
      const webpSource = pictureContent.match(/<source srcset="([^"]+\.webp)" type="image\/webp"\s*\/>/i)?.[1];
      assert.equal(webpSource, src.replace(/\.jpe?g$/i, ".webp"), `${file} should offer a matching WebP`);
      assert.ok(fs.existsSync(path.join(root, "frontend", webpSource)), `${webpSource} should exist`);
    });
  });

  const homepage = readFrontend("index.html");
  assert.match(homepage, /src="assets\/mihiraviye\/crowd-from-stage\.jpeg"[\s\S]*?fetchpriority="high"[^>]*loading="eager"/);
  const script = readFrontend("script.js");
  assert.match(script, /image\.width = 640;[\s\S]*?image\.height = 360;[\s\S]*?image\.loading = "lazy";[\s\S]*?image\.decoding = "async";/);
  assert.match(script, /logo\.width = 160;[\s\S]*?logo\.height = 60;[\s\S]*?logo\.loading = "lazy";[\s\S]*?logo\.decoding = "async";/);
});

test("site fonts use swap and preconnect to both Google font hosts", () => {
  const pages = fs.readdirSync(path.join(root, "frontend")).filter((file) => file.endsWith(".html"));

  pages.forEach((file) => {
    const html = readFrontend(file);
    assert.match(html, /href="https:\/\/fonts\.googleapis\.com"/, `${file} should preconnect to the font stylesheet host`);
    assert.match(html, /href="https:\/\/fonts\.gstatic\.com" crossorigin/, `${file} should preconnect to the font file host`);
    assert.match(html, /fonts\.googleapis\.com\/css2\?[^"]*display=swap/, `${file} should request swap font display`);
  });
});

test("homepage FAQs use the requested questions without exposing TODO placeholders", () => {
  const homepage = readFrontend("index.html");
  const faq = homepage.match(/<div class="faq-list">([\s\S]*?)<\/div>\s*<\/div>\s*<\/section>/)?.[1];
  assert.ok(faq, "the homepage FAQ should exist");
  const questions = [...faq.matchAll(/<summary>(.*?)<\/summary>/g)].map((match) => match[1]);
  const answers = [...faq.matchAll(/<p>(.*?)<\/p>/gs)].map((match) => match[1]);

  assert.deepEqual(questions, [
    "How much does an event cost?",
    "How far ahead should I book?",
    "Do you organise events outside the Southern Province?",
    "Can I see your past events?",
    "How do I enquire?",
  ]);
  assert.equal(answers.length, 5);
  assert.match(answers[0], /LKR 275,000[\s\S]*LKR 4,500,000[\s\S]*LKR 200,000/);
  assert.match(answers[1], /Share your preferred date and requirements/);
  assert.match(answers[1], /discuss availability and next steps/);
  assert.match(answers[2], /Include your preferred location/);
  assert.doesNotMatch(faq, /TODO:/);
});

test("upcoming events section and links appear only when events are available", () => {
  const homepage = readFrontend("index.html");
  const script = readFrontend("script.js");

  assert.doesNotMatch(homepage, /Loading upcoming events|Loading client stories/);
  assert.match(homepage, /id="upcoming-events"[^>]*\shidden/);
  assert.equal((homepage.match(/href="#upcoming-events" hidden/g) || []).length, 2);
  assert.match(script, /if \(!upcomingEvents\.length\) return;\s*eventSection\.hidden = false;\s*eventSectionLinks\.forEach\(\(link\) => \{ link\.hidden = false; \}\);/);
  assert.match(script, /if \(!result\.length\) \{\s*testimonialSection\.hidden = true;/);
});

test("public page loading screens show on navigation and hand off to available butterflies", () => {
  const publicPages = [
    "index.html",
    "story.html",
    "packages.html",
    "sponsorship.html",
    "reservation.html",
    "reservation-success.html",
    "privacy.html",
    "booking-terms.html",
  ];
  const script = readFrontend("script.js");

  publicPages.forEach((file) => {
    const html = readFrontend(file);
    assert.match(html, /page-loader-active/);
    assert.match(html, /id="page-loader"[^>]*role="status"[\s\S]*class="page-loader-butterfly"/);
  });
  assert.match(readFrontend("index.html"), /<body class="page-loader-active home-page" aria-busy="true">/);
  assert.doesNotMatch(readFrontend("admin.html"), /id="page-loader"/);
  assert.match(script, /const minimumLoadingDuration = document\.body\.classList\.contains\("home-page"\) \? 3000 : 2000;/);
  assert.match(script, /const butterflyFlightDuration = 1100;/);
  assert.match(script, /const loaderFadeDuration = 300;/);
  assert.match(script, /minimumLoadingDuration - outroDuration - elapsedLoadingTime/);
  assert.match(readFrontend("styles.css"), /transition: opacity \.3s ease-in-out/);
  assert.match(readFrontend("styles.css"), /transition: transform 1\.1s cubic-bezier/);
  assert.match(script, /if \(document\.readyState === "complete"\) scheduleHandoff\(\);\s*else window\.addEventListener\("load", scheduleHandoff, \{ once: true \}\);/);
  assert.ok(script.includes('const targetButterflySelector = ".hero-visual .butterfly-flight-one, .story-hero-visual .butterfly-flight-one, .packages-hero .packages-butterfly-one, .investor-hero .packages-butterfly-one";'));
});

test("published partner logos remain visible independently of client stories", () => {
  const homepage = readFrontend("index.html");
  const script = readFrontend("script.js");

  assert.match(homepage, /<section class="client-partners section-wrap" id="partners"[^>]*hidden>[\s\S]*<h2 class="section-kicker" id="partners-heading">Our partners<\/h2>[\s\S]*<div class="client-logo-row" id="client-logos"/);
  assert.match(script, /const partnerSection = document\.querySelector\("#partners"\);/);
  assert.match(script, /clientLogos\.hidden = false;\s*partnerSection\.hidden = false;/);
  assert.match(script, /Partner logos are temporarily unavailable\.[\s\S]*clientLogos\.hidden = false;\s*partnerSection\.hidden = false;/);
});

test("sitemap lists indexable pages and robots excludes the admin page", () => {
  const sitemap = readFrontend("sitemap.xml");
  const robots = readFrontend("robots.txt");
  const listedPages = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1]);

  assert.deepEqual(listedPages, [
    `${siteOrigin}/`,
    `${siteOrigin}/packages`,
    `${siteOrigin}/story`,
    `${siteOrigin}/sponsorship`,
    `${siteOrigin}/privacy`,
    `${siteOrigin}/booking-terms`,
  ]);
  assert.match(robots, /User-agent: \*\s+Allow: \//);
  assert.match(robots, /Disallow: \/admin\s/);
  assert.match(robots, /Disallow: \/reservation\s/);
  assert.match(robots, new RegExp(`Sitemap: ${siteOrigin.replaceAll(".", "\\.")}/sitemap\\.xml`));
  assert.doesNotMatch(sitemap, /admin\.html|reservation\.html|reservation-success\.html/);
});

test("Vercel enables clean URLs and permanently redirects legacy paths", () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, "vercel.json"), "utf8"));

  assert.equal(config.cleanUrls, true);
  assert.equal(config.trailingSlash, false);
  assert.deepEqual(config.redirects, [
    { source: "/index.html", destination: "/", statusCode: 301 },
    { source: "/investor-relations", destination: "/sponsorship", statusCode: 301 },
    { source: "/investor-relations.html", destination: "/sponsorship", statusCode: 301 },
    { source: "/:path*.html", destination: "/:path", statusCode: 301 },
  ]);
  assert.deepEqual(config.rewrites, [
    { source: "/sponsorship", destination: "/sponsorship.html" },
  ]);
});

test("HTML files use clean internal links and canonical page URLs", () => {
  const htmlFiles = fs.readdirSync(path.join(root, "frontend"))
    .filter((file) => file.endsWith(".html"));

  htmlFiles.forEach((file) => {
    const html = readFrontend(file);
    assert.doesNotMatch(html, /href="[^"]*\.html(?:[?#][^"]*)?"/, `${file} should not link to .html URLs`);
    assert.doesNotMatch(html, /href="(?:\/)?index\.html(?:#[^"]*)?"/, `${file} should link to the clean homepage`);
  });
});

test("public pages share the full footer without exposing the admin sign-in URL", () => {
  [
    "index.html",
    "packages.html",
    "story.html",
    "sponsorship.html",
    "reservation.html",
    "reservation-success.html",
    "privacy.html",
    "booking-terms.html",
  ].forEach((file) => {
    const html = readFrontend(file);
    assert.doesNotMatch(html, /href=["'](?:\/admin|admin\.html)/, `${file} should not expose the admin page`);
    assert.doesNotMatch(html, />\s*Admin sign in\s*</i, `${file} should not show an admin sign-in link`);
    assert.match(html, /href="\/sponsorship"[^>]*>Sponsorship<\/a>/, `${file} should link to the sponsorship page`);
    assert.doesNotMatch(html, /Investor relations/i, `${file} should use the current sponsorship wording`);
    assert.doesNotMatch(html, /(?:psln|mdxt)=/i, `${file} should not retain tracking parameters`);
    assert.match(html, /href="\/privacy"/, `${file} should link to the privacy policy`);
    assert.match(html, /href="\/booking-terms"/, `${file} should link to the booking terms`);
    assert.match(html, /class="site-footer home-footer"/, `${file} should use the shared footer layout`);
    assert.match(html, /id="founder-contacts"/, `${file} should include the founder contact section`);
    assert.match(html, /href="#founder-contacts">Meet the founders<\/a>/, `${file} should link to its founder contact section`);
    assert.match(html, /https:\/\/wa\.me\/94710710706/, `${file} should include the founders' contact links`);
    assert.doesNotMatch(html, /class="whatsapp-float"/, `${file} should not include a floating WhatsApp contact`);
  });
});

test("public inquiry forms link to the privacy policy and booking terms", () => {
  [
    ["index.html", "event-inquiry-form"],
    ["sponsorship.html", "sponsor-inquiry-form"],
    ["reservation.html", "reservation-form"],
  ].forEach(([file, id]) => {
    const html = readFrontend(file);
    const form = html.match(new RegExp(`<form[^>]*id="${id}"[\\s\\S]*?</form>`))?.[0];
    assert.ok(form, `${id} should exist`);
    assert.match(form, /href="\/privacy"/);
    assert.match(form, /href="\/booking-terms"/);
  });
});

test("package pricing and reservation language describe enquiries rather than confirmed bookings", () => {
  const packages = readFrontend("packages.html");
  const reservation = readFrontend("reservation.html");
  const success = readFrontend("reservation-success.html");
  const normalizedPackages = packages.replace(/\s+/g, " ");

  assert.match(normalizedPackages, /<strong>From LKR 900,000<\/strong>/);
  assert.match(normalizedPackages, /<strong>Planning fee only:<\/strong> LKR 200,000/);
  assert.doesNotMatch(packages, /Reserve this package/);
  assert.match(reservation, /name="guest_count"/);
  assert.match(reservation, /name="venue"/);
  assert.match(success, /not a confirmed booking/i);
});

test("event calendar starts collapsed and can be opened by visitors", () => {
  const homepage = readFrontend("index.html");
  const calendar = homepage.match(/<details class="event-calendar-disclosure"[\s\S]*?<\/details>/)?.[0];

  assert.ok(calendar, "the calendar should use a native disclosure element");
  assert.doesNotMatch(calendar, /<details[^>]*\bopen\b/);
  assert.match(calendar, /<summary[^>]*>Browse events by date<\/summary>/);
  assert.match(calendar, /id="event-calendar"/);
  assert.match(homepage, /id="event-list"/);
  assert.match(readFrontend("script.js"), /wrapper\.classList\.add\("client-logo-fallback"\)/);
});

test("homepage email CTA uses mailto while retaining the inquiry form", () => {
  const homepage = readFrontend("index.html");
  const cta = homepage.match(/<a[^>]*href="mailto:dreammakerofc@gmail\.com[^"]*"[^>]*>Start a conversation/);

  assert.ok(cta, "the conversation CTA should open an email client");
  assert.match(homepage, /<form id="event-inquiry-form"/, "the on-page inquiry form should remain available");
  assert.doesNotMatch(homepage, /mail\.google\.com\/mail\/\?view=cm/);
});

test("sponsorship page keeps its title and clean canonical metadata", () => {
  const sponsorship = readFrontend("sponsorship.html");

  assert.match(sponsorship, /<title>Event Sponsorship &amp; Partnerships \| Dream Events<\/title>/);
  assert.match(sponsorship, /<link rel="canonical" href="https:\/\/www\.dreamevents\.com\.lk\/sponsorship" \/>/);
  assert.match(sponsorship, /<meta property="og:url" content="https:\/\/www\.dreamevents\.com\.lk\/sponsorship" \/>/);
});

test("private and transactional pages are marked noindex", () => {
  ["admin.html", "reservation.html", "reservation-success.html"].forEach((file) => {
    assert.match(readFrontend(file), /<meta name="robots" content="noindex/);
  });
});
