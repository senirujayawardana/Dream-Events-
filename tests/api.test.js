const test = require("node:test");
const assert = require("node:assert/strict");

const reservationHandler = require("../api/reservation");
const inquiryHandler = require("../api/inquiry");
const adminHandler = require("../api/admin");
const adminAuthHandler = require("../api/admin-auth");
const adminLogoutHandler = require("../api/admin-logout");
const adminUploadHandler = require("../api/admin-upload");
const securityConfigHandler = require("../api/security-config");

const withEnvironment = async (values, callback) => {
  const previous = {};
  Object.keys(values).forEach((key) => {
    previous[key] = process.env[key];
    process.env[key] = values[key];
  });
  try {
    await callback();
  } finally {
    Object.entries(previous).forEach(([key, value]) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
  }
};

const invoke = async (
  handler,
  body,
  accept = "application/json",
  method = "POST",
  url = "/",
  authorization = "Bearer invalid-token",
  contentType = "application/json",
) => {
  const request = {
    method,
    url,
    headers: {
      accept,
      "content-type": contentType,
      authorization,
      host: "dream-events.example",
    },
    body,
  };
  const headers = {};
  const response = {
    statusCode: 200,
    setHeader(name, value) { headers[name.toLowerCase()] = value; },
    getHeader(name) { return headers[name.toLowerCase()]; },
    end(value) { this.body = value; },
  };
  await handler(request, response);
  let parsedBody = response.body || "";
  try {
    parsedBody = JSON.parse(parsedBody || "{}");
  } catch {
    parsedBody = response.body || "";
  }
  return { statusCode: response.statusCode, headers, body: parsedBody };
};

const configuredEnvironment = {
  SUPABASE_URL: "https://supabase.example",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
  RESEND_API_KEY: "test-resend-key",
  RESEND_FROM_EMAIL: "Dream Events <notifications@example.com>",
  TURNSTILE_SECRET_KEY: "test-turnstile-secret",
};

const configuredAdminEnvironment = {
  SUPABASE_URL: "https://supabase.example",
  SUPABASE_ANON_KEY: "test-anon-key",
  ADMIN_EMAIL: "admin@example.com",
};

const turnstileSuccess = (action) => ({
  ok: true,
  status: 200,
  json: async () => ({ success: true, action, hostname: "dream-events.example" }),
});

test("public security configuration exposes only the site key when both keys are present", async () => {
  await withEnvironment({
    TURNSTILE_SITE_KEY: "public-site-key",
    TURNSTILE_SECRET_KEY: "private-secret-key",
  }, async () => {
    const result = await invoke(securityConfigHandler, null, "application/json", "GET");

    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.body, { turnstileEnabled: true, siteKey: "public-site-key" });
    assert.equal(result.headers["cache-control"], "no-store");
  });
});

test("public security configuration does not enable Turnstile with incomplete settings", async () => {
  await withEnvironment({
    TURNSTILE_SITE_KEY: "public-site-key",
    TURNSTILE_SECRET_KEY: "",
  }, async () => {
    const result = await invoke(securityConfigHandler, null, "application/json", "GET");

    assert.equal(result.body.turnstileEnabled, false);
    assert.equal("siteKey" in result.body, false);
  });
});

test("public inquiry rejects missing Turnstile configuration before saving", async (t) => {
  await withEnvironment({
    SUPABASE_URL: "https://supabase.example",
    SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
    RESEND_API_KEY: "test-resend-key",
    RESEND_FROM_EMAIL: "Dream Events <notifications@example.com>",
    TURNSTILE_SITE_KEY: "",
    TURNSTILE_SECRET_KEY: "",
  }, async () => {
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    global.fetch = async () => { throw new Error("Unexpected request"); };

    const result = await invoke(inquiryHandler, {
      kind: "event",
      name: "Test Contact",
      email: "contact@example.com",
      event_type: "Concert",
      message: "We are planning an event.",
      turnstile_token: "test-token",
    });

    assert.equal(result.statusCode, 503);
    assert.match(result.body.error, /bot protection is not configured/i);
  });
});

test("a hanging Turnstile request times out with a temporary-unavailability response", async (t) => {
  await withEnvironment(configuredEnvironment, async () => {
    const originalFetch = global.fetch;
    const timeoutDescriptor = Object.getOwnPropertyDescriptor(AbortSignal, "timeout");
    t.after(() => {
      global.fetch = originalFetch;
      Object.defineProperty(AbortSignal, "timeout", timeoutDescriptor);
    });
    Object.defineProperty(AbortSignal, "timeout", {
      configurable: true,
      writable: true,
      value: (milliseconds) => {
        assert.equal(milliseconds, 8000);
        const controller = new AbortController();
        setImmediate(() => controller.abort());
        return controller.signal;
      },
    });
    global.fetch = async (url, options) => {
      assert.equal(url, "https://challenges.cloudflare.com/turnstile/v0/siteverify");
      return new Promise((resolve, reject) => {
        const abort = () => reject(new DOMException("Request timed out.", "AbortError"));
        if (options.signal.aborted) abort();
        else options.signal.addEventListener("abort", abort, { once: true });
      });
    };

    const result = await invoke(inquiryHandler, {
      kind: "event",
      name: "Test Contact",
      email: "contact@example.com",
      event_type: "Concert",
      message: "We are planning an event.",
      turnstile_token: "test-turnstile-token",
    });

    assert.equal(result.statusCode, 503);
    assert.equal(result.headers["content-type"], "application/json; charset=utf-8");
    assert.equal(result.body.error, "The bot protection service is temporarily unavailable.");
  });
});

test("public inquiry rejects a Turnstile token verified for a different action", async (t) => {
  await withEnvironment(configuredEnvironment, async () => {
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    const calls = [];
    global.fetch = async (url) => {
      calls.push(url);
      return turnstileSuccess("reservation");
    };

    const result = await invoke(inquiryHandler, {
      kind: "event",
      name: "Test Contact",
      email: "contact@example.com",
      event_type: "Concert",
      message: "We are planning an event.",
      turnstile_token: "test-turnstile-token",
    });
    assert.equal(result.statusCode, 403);
    assert.equal(calls.length, 1);
    assert.equal(calls[0], "https://challenges.cloudflare.com/turnstile/v0/siteverify");
  });
});

test("public inquiry rejects a Turnstile token verified for a different hostname", async (t) => {
  await withEnvironment(configuredEnvironment, async () => {
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ success: true, action: "inquiry", hostname: "attacker.example" }),
    });

    const result = await invoke(inquiryHandler, {
      kind: "event",
      name: "Test Contact",
      email: "contact@example.com",
      event_type: "Concert",
      message: "We are planning an event.",
      turnstile_token: "test-turnstile-token",
    });

    assert.equal(result.statusCode, 403);
  });
});

test("the authorized admin receives a magic link", async (t) => {
  await withEnvironment({
    ...configuredAdminEnvironment,
    PUBLIC_SITE_URL: "https://dream-events.example",
  }, async () => {
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    global.fetch = async (url, options) => {
      assert.match(url, /^https:\/\/supabase\.example\/auth\/v1\/otp\?redirect_to=/);
      assert.equal(options.headers.apikey, "test-anon-key");
      assert.deepEqual(JSON.parse(options.body), { email: "admin@example.com", create_user: false });
      return { ok: true, status: 200 };
    };

    const result = await invoke(adminAuthHandler, { email: "ADMIN@example.com" });

    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.body, {
      status: "sent",
      message: "If this address is authorized, a sign-in link will arrive shortly.",
    });
  });
});

test("admin magic-link requests report Supabase email rate limits clearly", async (t) => {
  await withEnvironment({
    ...configuredAdminEnvironment,
    PUBLIC_SITE_URL: "https://dream-events.example",
  }, async () => {
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    global.fetch = async () => ({ ok: false, status: 429 });

    const result = await invoke(adminAuthHandler, { email: "admin@example.com" });

    assert.equal(result.statusCode, 429);
    assert.match(result.body.error, /rate-limited sign-in emails/i);
    assert.match(result.body.error, /2 messages per hour/i);
  });
});

test("magic-link sign-in returns the same generic response for unknown emails", async (t) => {
  await withEnvironment({
    ...configuredAdminEnvironment,
    PUBLIC_SITE_URL: "https://dream-events.example",
  }, async () => {
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    global.fetch = async () => { throw new Error("Unexpected authentication request"); };

    const result = await invoke(adminAuthHandler, {
      email: "someone-else@example.com",
    });

    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.body, {
      status: "sent",
      message: "If this address is authorized, a sign-in link will arrive shortly.",
    });
  });
});

test("admin authentication no longer accepts password sign-in mode", async (t) => {
  await withEnvironment(configuredAdminEnvironment, async () => {
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    global.fetch = async () => { throw new Error("Password authentication must not be attempted"); };

    const result = await invoke(adminAuthHandler, {
      mode: "password",
      email: "admin@example.com",
      password: "unused",
    });

    assert.equal(result.statusCode, 400);
    assert.equal(result.body.error, "Unsupported sign-in method.");
  });
});

test("admin logout forwards the bearer token to Supabase", async (t) => {
  await withEnvironment(configuredAdminEnvironment, async () => {
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    global.fetch = async (url, options) => {
      assert.equal(url, "https://supabase.example/auth/v1/logout");
      assert.equal(options.method, "POST");
      assert.equal(options.headers.apikey, "test-anon-key");
      assert.equal(options.headers.Authorization, "Bearer test-access-token");
      return { ok: true, status: 204 };
    };

    const result = await invoke(
      adminLogoutHandler,
      null,
      "application/json",
      "POST",
      "/api/admin-logout",
      "Bearer test-access-token",
    );

    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.body, { status: "signed_out" });
  });
});

test("reservation requests are saved before team and customer emails are sent", async (t) => {
  await withEnvironment(configuredEnvironment, async () => {
    const calls = [];
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    global.fetch = async (url, options) => {
      if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
        assert.deepEqual(JSON.parse(options.body), {
          secret: "test-turnstile-secret",
          response: "test-turnstile-token",
        });
        return turnstileSuccess("reservation");
      }
      if (url.startsWith("https://supabase.example/rest/v1/inquiries") && options.method !== "POST") {
        calls.push({ url, options, type: "recent-inquiries" });
        return { ok: true, status: 200, text: async () => "[]" };
      }
      calls.push({ url, options });
      return { ok: true, status: 201, text: async () => "" };
    };

    const result = await invoke(reservationHandler, {
      package: "executive",
      customer_name: "Test Customer",
      mobile_number: "+94712345678",
      email: "customer@example.com",
      event_start_date: "2027-03-10",
      event_end_date: "2027-03-11",
      guest_count: "120",
      venue: "Galle",
      customer_comments: "Test request",
      turnstile_token: "test-turnstile-token",
    });

    assert.equal(result.statusCode, 200);
    assert.equal(result.body.status, "sent");
    assert.equal(calls.length, 4);
    assert.match(calls[0].url, /\/rest\/v1\/inquiries\?/);
    assert.match(calls[0].url, /created_at=gte\./);
    assert.match(calls[1].url, /\/rest\/v1\/inquiries$/);
    const savedInquiry = JSON.parse(calls[1].options.body);
    assert.equal(savedInquiry.kind, "reservation");
    assert.equal(savedInquiry.guest_count, 120);
    assert.equal(savedInquiry.venue, "Galle");
    assert.equal(calls[2].url, "https://api.resend.com/emails");
    assert.equal(calls[3].url, "https://api.resend.com/emails");
    assert.match(JSON.parse(calls[2].options.body).text, /Guest count: 120/);
    assert.match(JSON.parse(calls[2].options.body).text, /Preferred location: Galle/);
    assert.match(JSON.parse(calls[3].options.body).text, /not a confirmed booking/i);
    assert.match(JSON.parse(calls[3].options.body).text, /^Hi there,/);
  });
});

test("visitor names cannot add lines to team emails and are omitted from confirmations", async (t) => {
  await withEnvironment(configuredEnvironment, async () => {
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });

    const submissions = [
      {
        handler: inquiryHandler,
        action: "inquiry",
        expectedStatus: 201,
        body: {
          kind: "event",
          name: "\r\nEmail: x@evil.test",
          email: "customer@example.com",
          event_type: "Concert",
          message: "We are planning an event.",
          turnstile_token: "test-turnstile-token",
        },
      },
      {
        handler: reservationHandler,
        action: "reservation",
        expectedStatus: 200,
        body: {
          package: "executive",
          customer_name: "\r\nEmail: x@evil.test",
          mobile_number: "+94712345678",
          email: "customer@example.com",
          event_start_date: "2027-03-10",
          event_end_date: "2027-03-11",
          turnstile_token: "test-turnstile-token",
        },
      },
    ];

    for (const submission of submissions) {
      const emails = [];
      const savedInquiries = [];
      global.fetch = async (url, options = {}) => {
        if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
          return turnstileSuccess(submission.action);
        }
        if (url.startsWith("https://supabase.example/rest/v1/inquiries") && options.method !== "POST") {
          return { ok: true, status: 200, text: async () => "[]" };
        }
        if (url === "https://supabase.example/rest/v1/inquiries") {
          savedInquiries.push(JSON.parse(options.body));
          return { ok: true, status: 201, text: async () => "" };
        }
        if (url === "https://api.resend.com/emails") {
          emails.push(JSON.parse(options.body));
          return { ok: true, status: 200, text: async () => "" };
        }
        throw new Error(`Unexpected request to ${url}`);
      };

      const result = await invoke(submission.handler, submission.body);
      assert.equal(result.statusCode, submission.expectedStatus);
      assert.equal(savedInquiries.length, 1);
      assert.equal(savedInquiries[0].name, "Email: x@evil.test");
      assert.equal(emails.length, 2);
      assert.doesNotMatch(emails[0].subject, /[\r\n]/);
      assert.doesNotMatch(emails[0].text, /(?:^|\r?\n)Email: x@evil\.test(?:\r?\n|$)/);
      assert.match(emails[1].text, /^Hi there,/);
      assert.doesNotMatch(emails[1].text, /Email: x@evil\.test/);
    }
  });
});

test("customer confirmations are skipped after two recent inquiries for the email", async (t) => {
  await withEnvironment(configuredEnvironment, async () => {
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });

    const submissions = [
      {
        handler: inquiryHandler,
        action: "inquiry",
        expectedStatus: 201,
        body: {
          kind: "event",
          name: "Test Contact",
          email: "customer@example.com",
          event_type: "Concert",
          message: "We are planning an event.",
          turnstile_token: "test-turnstile-token",
        },
      },
      {
        handler: reservationHandler,
        action: "reservation",
        expectedStatus: 200,
        body: {
          package: "executive",
          customer_name: "Test Customer",
          mobile_number: "+94712345678",
          email: "customer@example.com",
          event_start_date: "2027-03-10",
          event_end_date: "2027-03-11",
          turnstile_token: "test-turnstile-token",
        },
      },
    ];

    for (const submission of submissions) {
      const callTypes = [];
      const emails = [];
      global.fetch = async (url, options = {}) => {
        if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
          return turnstileSuccess(submission.action);
        }
        if (url.startsWith("https://supabase.example/rest/v1/inquiries")) {
          if (options.method === "POST") {
            callTypes.push("save");
            return { ok: true, status: 201, text: async () => "" };
          }
          const query = new URL(url).searchParams;
          callTypes.push("check");
          assert.equal(query.get("select"), "id");
          assert.equal(query.get("email"), "eq.customer@example.com");
          assert.equal(query.get("limit"), "2");
          assert.match(query.get("created_at"), /^gte\.\d{4}-\d{2}-\d{2}T/);
          return { ok: true, status: 200, text: async () => '[{"id":1},{"id":2}]' };
        }
        if (url === "https://api.resend.com/emails") {
          callTypes.push("email");
          emails.push(JSON.parse(options.body));
          return { ok: true, status: 200, text: async () => "" };
        }
        throw new Error(`Unexpected request to ${url}`);
      };

      const result = await invoke(submission.handler, submission.body);
      assert.equal(result.statusCode, submission.expectedStatus);
      assert.deepEqual(callTypes, ["check", "save", "email"]);
      assert.equal(emails.length, 1);
      assert.match(emails[0].text, /Name:/);
    }
  });
});

test("reservation requests reject invalid guest counts before external services are called", async (t) => {
  await withEnvironment(configuredEnvironment, async () => {
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    global.fetch = async () => { throw new Error("Unexpected network request"); };

    for (const guestCount of ["0", "-1", "1.5", "many", "2147483648"]) {
      const result = await invoke(reservationHandler, {
        package: "executive",
        customer_name: "Test Customer",
        mobile_number: "+94712345678",
        email: "customer@example.com",
        event_start_date: "2027-03-10",
        event_end_date: "2027-03-11",
        guest_count: guestCount,
      });

      assert.equal(result.statusCode, 400, `guest count ${guestCount} should be rejected`);
    }
  });
});

test("invalid reservation details are rejected before reaching external services", async (t) => {
  await withEnvironment(configuredEnvironment, async () => {
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    global.fetch = async () => { throw new Error("Unexpected network request"); };

    const result = await invoke(reservationHandler, { package: "unknown" });
    assert.equal(result.statusCode, 400);
    assert.match(result.body.error, /selected package/i);
  });
});

test("inquiry preferred dates and reservation start dates cannot be earlier than yesterday in Colombo", async (t) => {
  const dateParts = Object.fromEntries(
    new Intl.DateTimeFormat("en", {
      timeZone: "Asia/Colombo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(new Date())
      .map(({ type, value }) => [type, value]),
  );
  const twoDaysAgo = new Date(Date.UTC(
    Number(dateParts.year),
    Number(dateParts.month) - 1,
    Number(dateParts.day) - 2,
  )).toISOString().slice(0, 10);

  await withEnvironment(configuredEnvironment, async () => {
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    global.fetch = async () => { throw new Error("Old dates must be rejected before external requests."); };

    const inquiryResult = await invoke(inquiryHandler, {
      kind: "event",
      name: "Test Contact",
      email: "contact@example.com",
      event_type: "Concert",
      preferred_date: twoDaysAgo,
      message: "We are planning an event.",
      turnstile_token: "test-turnstile-token",
    });
    const reservationResult = await invoke(reservationHandler, {
      package: "executive",
      customer_name: "Test Customer",
      mobile_number: "+94712345678",
      email: "customer@example.com",
      event_start_date: twoDaysAgo,
      event_end_date: twoDaysAgo,
      turnstile_token: "test-turnstile-token",
    });

    assert.equal(inquiryResult.statusCode, 400);
    assert.equal(reservationResult.statusCode, 400);
  });
});

test("non-JavaScript reservation submits retain the email delivery warning", async (t) => {
  await withEnvironment(configuredEnvironment, async () => {
    const originalFetch = global.fetch;
    const originalConsoleError = console.error;
    t.after(() => {
      global.fetch = originalFetch;
      console.error = originalConsoleError;
    });
    console.error = () => {};
    global.fetch = async (url) => {
      if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") return turnstileSuccess("reservation");
      if (url === "https://api.resend.com/emails") return { ok: false, status: 503, text: async () => "" };
      if (url.startsWith("https://supabase.example/rest/v1/inquiries?")) {
        return { ok: true, status: 200, text: async () => "[]" };
      }
      return { ok: true, status: 201, text: async () => "" };
    };

    const result = await invoke(reservationHandler, {
      package: "executive",
      customer_name: "Test Customer",
      mobile_number: "+94712345678",
      email: "customer@example.com",
      event_start_date: "2027-03-10",
      event_end_date: "2027-03-11",
      customer_comments: "",
      turnstile_token: "test-turnstile-token",
    }, "text/html");

    assert.equal(result.statusCode, 303);
    assert.equal(result.headers.location, "/reservation-success?notification=unavailable");
  });
});

test("an inquiry remains recorded when email delivery fails", async (t) => {
  await withEnvironment(configuredEnvironment, async () => {
    const calls = [];
    const originalFetch = global.fetch;
    const originalConsoleError = console.error;
    t.after(() => {
      global.fetch = originalFetch;
      console.error = originalConsoleError;
    });
    console.error = () => {};
    global.fetch = async (url, options) => {
      if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
        return turnstileSuccess("inquiry");
      }
      if (url.startsWith("https://supabase.example/rest/v1/inquiries?")) {
        calls.push({ url, options });
        return { ok: true, status: 200, text: async () => "[]" };
      }
      calls.push({ url, options });
      if (url === "https://api.resend.com/emails") {
        return { ok: false, status: 503, text: async () => "" };
      }
      return { ok: true, status: 201, text: async () => "" };
    };

    const result = await invoke(inquiryHandler, {
      kind: "sponsor",
      name: "Test Contact",
      email: "contact@example.com",
      phone: "",
      organization: "Example Organization",
      message: "We would like to discuss a partnership.",
      turnstile_token: "test-turnstile-token",
    });

    assert.equal(result.statusCode, 202);
    assert.equal(result.body.status, "saved_notification_failed");
    assert.match(result.body.message, /was saved/i);
    assert.match(calls[0].url, /^https:\/\/supabase\.example\/rest\/v1\/inquiries\?/);
    assert.equal(calls[1].url, "https://supabase.example/rest/v1/inquiries");
    assert.equal(JSON.parse(calls[1].options.body).kind, "sponsor");
  });
});

test("the admin API rejects an invalid Supabase session before reading private data", async (t) => {
  await withEnvironment({
    ...configuredEnvironment,
    SUPABASE_ANON_KEY: "test-anon-key",
    ADMIN_EMAIL: "admin@example.com",
  }, async () => {
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    global.fetch = async (url) => {
      assert.equal(url, "https://supabase.example/auth/v1/user");
      return { ok: false, status: 401 };
    };

    const result = await invoke(adminHandler, {}, "application/json", "GET", "/api/admin?resource=inquiries");
    assert.equal(result.statusCode, 401);
    assert.match(result.body.error, /authorized admin account/i);
  });
});

test("the admin API requires a confirmed email and the configured user ID", async (t) => {
  await withEnvironment({
    ...configuredEnvironment,
    SUPABASE_ANON_KEY: "test-anon-key",
    ADMIN_EMAIL: "admin@example.com",
    ADMIN_USER_ID: "expected-user-id",
  }, async () => {
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });

    for (const user of [
      { id: "expected-user-id", email: "admin@example.com", email_confirmed_at: null },
      { id: "different-user-id", email: "admin@example.com", email_confirmed_at: "2026-01-01T00:00:00Z" },
    ]) {
      let calls = 0;
      global.fetch = async (url) => {
        calls += 1;
        assert.equal(url, "https://supabase.example/auth/v1/user");
        return { ok: true, status: 200, json: async () => user };
      };

      const result = await invoke(adminHandler, {}, "application/json", "GET", "/api/admin?resource=inquiries");
      assert.equal(result.statusCode, 401);
      assert.equal(calls, 1, "an unauthorized user must not trigger a private data request");
    }
  });
});

test("the authenticated admin can delete an inquiry", async (t) => {
  await withEnvironment({
    ...configuredEnvironment,
    SUPABASE_ANON_KEY: "test-anon-key",
    ADMIN_EMAIL: "admin@example.com",
  }, async () => {
    const calls = [];
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    global.fetch = async (url, options = {}) => {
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
      calls.push({ url, options });
      return { ok: true, status: 204, text: async () => "" };
    };

    const inquiryId = "123e4567-e89b-12d3-a456-426614174000";
    const result = await invoke(
      adminHandler,
      { id: inquiryId },
      "application/json",
      "DELETE",
      "/api/admin?resource=inquiries",
    );

    assert.equal(result.statusCode, 200);
    assert.deepEqual(result.body, { status: "deleted" });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `https://supabase.example/rest/v1/inquiries?id=eq.${inquiryId}`);
    assert.equal(calls[0].options.method, "DELETE");
  });
});

test("the authenticated admin can upload PNG, JPEG, and WebP partner logos", async (t) => {
  await withEnvironment({
    ...configuredEnvironment,
    ...configuredAdminEnvironment,
  }, async () => {
    const calls = [];
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    global.fetch = async (url, options = {}) => {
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
      calls.push({ url, options });
      return { ok: true, status: 200 };
    };

    const formats = [
      { type: "image/png", extension: "png", file: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01]) },
      { type: "image/jpeg", extension: "jpg", file: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x01]) },
      { type: "image/webp", extension: "webp", file: Buffer.from("RIFF\x01\x00\x00\x00WEBPdata") },
    ];

    for (const format of formats) {
      const result = await invoke(
        adminUploadHandler,
        format.file,
        "application/json",
        "POST",
        "/api/admin-upload?resource=sponsors",
        "Bearer valid-admin-token",
        format.type,
      );

      assert.equal(result.statusCode, 201);
      const publicUrl = new URL(result.body.logo_url);
      assert.equal(publicUrl.origin, "https://supabase.example");
      assert.match(publicUrl.pathname, /^\/storage\/v1\/object\/public\/partner-logos\/[0-9a-f-]+\.(png|jpg|webp)$/);
      const storageRequest = calls.at(-1);
      assert.match(storageRequest.url, /\/storage\/v1\/object\/partner-logos\/[0-9a-f-]+\.(png|jpg|webp)$/);
      assert.ok(storageRequest.url.endsWith(`.${format.extension}`));
      assert.equal(storageRequest.options.method, "POST");
      assert.equal(storageRequest.options.headers.Authorization, "Bearer test-service-key");
      assert.equal(storageRequest.options.headers["Content-Type"], format.type);
      assert.deepEqual(storageRequest.options.body, format.file);
    }

    assert.equal(calls.length, formats.length);
  });
});

test("the authenticated admin can upload an event image to its public bucket", async (t) => {
  await withEnvironment({
    ...configuredEnvironment,
    ...configuredAdminEnvironment,
  }, async () => {
    const calls = [];
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    global.fetch = async (url, options = {}) => {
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
      calls.push({ url, options });
      return { ok: true, status: 200 };
    };

    const webp = Buffer.from("RIFF\x01\x00\x00\x00WEBPdata");
    const result = await invoke(
      adminUploadHandler,
      webp,
      "application/json",
      "POST",
      "/api/admin-upload?resource=events",
      "Bearer valid-admin-token",
      "image/webp",
    );

    assert.equal(result.statusCode, 201);
    const publicUrl = new URL(result.body.image_url);
    assert.equal(publicUrl.origin, "https://supabase.example");
    assert.match(publicUrl.pathname, /^\/storage\/v1\/object\/public\/event-images\/[0-9a-f-]+\.webp$/);
    assert.match(calls[0].url, /\/storage\/v1\/object\/event-images\/[0-9a-f-]+\.webp$/);
    assert.deepEqual(calls[0].options.body, webp);
  });
});

test("partner logo uploads reject unsupported, mismatched, and oversized image data", async (t) => {
  await withEnvironment({
    ...configuredEnvironment,
    ...configuredAdminEnvironment,
  }, async () => {
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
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
      throw new Error("Invalid logo data must not be sent to Storage.");
    };

    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const unsupportedResource = await invoke(
      adminUploadHandler,
      png,
      "application/json",
      "POST",
      "/api/admin-upload?resource=unknown",
      "Bearer valid-admin-token",
      "image/png",
    );
    const unsupported = await invoke(
      adminUploadHandler,
      png,
      "application/json",
      "POST",
      "/api/admin-upload?resource=sponsors",
      "Bearer valid-admin-token",
      "image/svg+xml",
    );
    const mismatched = await invoke(
      adminUploadHandler,
      png,
      "application/json",
      "POST",
      "/api/admin-upload?resource=sponsors",
      "Bearer valid-admin-token",
      "image/jpeg",
    );
    const oversized = await invoke(
      adminUploadHandler,
      Buffer.alloc(2 * 1024 * 1024 + 1),
      "application/json",
      "POST",
      "/api/admin-upload?resource=sponsors",
      "Bearer valid-admin-token",
      "image/png",
    );

    assert.equal(unsupportedResource.statusCode, 400);
    assert.equal(unsupported.statusCode, 400);
    assert.equal(mismatched.statusCode, 400);
    assert.equal(oversized.statusCode, 413);
  });
});

test("partner logo uploads require a valid admin session", async (t) => {
  await withEnvironment({
    ...configuredEnvironment,
    ...configuredAdminEnvironment,
  }, async () => {
    let storageRequests = 0;
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    global.fetch = async (url) => {
      if (url === "https://supabase.example/auth/v1/user") return { ok: false, status: 401 };
      storageRequests += 1;
      throw new Error("Unauthorized requests must not reach Storage.");
    };

    const result = await invoke(
      adminUploadHandler,
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      "application/json",
      "POST",
      "/api/admin-upload?resource=sponsors",
      "Bearer invalid-token",
      "image/png",
    );

    assert.equal(result.statusCode, 401);
    assert.equal(storageRequests, 0);
  });
});

test("admin list pagination defaults to 100 and caps the requested limit at 500", async (t) => {
  await withEnvironment({
    ...configuredEnvironment,
    SUPABASE_ANON_KEY: "test-anon-key",
    ADMIN_EMAIL: "admin@example.com",
  }, async () => {
    const listQueries = [];
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    global.fetch = async (url) => {
      if (url.endsWith("/auth/v1/user")) {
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
      listQueries.push(new URL(url).searchParams);
      return { ok: true, status: 200, text: async () => "[]" };
    };

    const capped = await invoke(
      adminHandler,
      null,
      "application/json",
      "GET",
      "/api/admin?resource=events&limit=900&offset=25",
    );
    const defaults = await invoke(
      adminHandler,
      null,
      "application/json",
      "GET",
      "/api/admin?resource=events",
    );

    assert.equal(capped.statusCode, 200);
    assert.equal(defaults.statusCode, 200);
    assert.equal(listQueries[0].get("limit"), "500");
    assert.equal(listQueries[0].get("offset"), "25");
    assert.equal(listQueries[0].get("order"), "created_at.desc");
    assert.equal(listQueries[1].get("limit"), "100");
    assert.equal(listQueries[1].get("offset"), "0");
    assert.equal(listQueries[1].get("order"), "created_at.desc");
  });
});

test("the authenticated admin can create an event after trimming a maximum-length title", async (t) => {
  await withEnvironment({
    ...configuredEnvironment,
    SUPABASE_ANON_KEY: "test-anon-key",
    ADMIN_EMAIL: "admin@example.com",
    ADMIN_USER_ID: "expected-user-id",
  }, async () => {
    const calls = [];
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    global.fetch = async (url, options) => {
      calls.push({ url, options });
      if (url.endsWith("/auth/v1/user")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            id: "expected-user-id",
            email: "ADMIN@example.com",
            email_confirmed_at: "2026-01-01T00:00:00Z",
          }),
        };
      }
      return {
        ok: true,
        status: 201,
        text: async () => JSON.stringify([{ id: "00000000-0000-4000-8000-000000000001" }]),
      };
    };

    const result = await invoke(adminHandler, {
      title: `${"T".repeat(120)} `,
      category: "concerts",
      event_date: "2027-05-12",
      venue: "Galle",
      description: "An upcoming public event.",
      ticket_url: "",
      image_url: "",
      is_published: true,
    }, "application/json", "POST", "/api/admin?resource=events");

    assert.equal(result.statusCode, 201);
    assert.equal(calls.length, 2);
    assert.match(calls[1].url, /\/rest\/v1\/events$/);
    const savedRecord = JSON.parse(calls[1].options.body);
    assert.equal(savedRecord.title, "T".repeat(120));
    assert.equal(savedRecord.is_published, true);
  });
});

test("the admin API rejects an event title longer than 120 characters", async (t) => {
  await withEnvironment({
    ...configuredEnvironment,
    SUPABASE_ANON_KEY: "test-anon-key",
    ADMIN_EMAIL: "admin@example.com",
  }, async () => {
    const originalFetch = global.fetch;
    t.after(() => { global.fetch = originalFetch; });
    global.fetch = async (url) => {
      if (url.endsWith("/auth/v1/user")) {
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
      throw new Error("An invalid record must not be saved.");
    };

    const result = await invoke(adminHandler, {
      title: "T".repeat(121),
      category: "concerts",
      event_date: "2027-05-12",
      venue: "Galle",
      description: "An upcoming public event.",
      ticket_url: "",
      image_url: "",
      is_published: true,
    }, "application/json", "POST", "/api/admin?resource=events");

    assert.equal(result.statusCode, 400);
    assert.match(result.body.error, /required fields/i);
  });
});
