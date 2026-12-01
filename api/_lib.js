const respond = (response, statusCode, payload) => {
  response.statusCode = statusCode;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  if (!response.getHeader?.("Cache-Control")) response.setHeader("Cache-Control", "no-store");
  response.end(JSON.stringify(payload));
};

const readBody = (request) => {
  if (request.body && typeof request.body === "object" && !Array.isArray(request.body)) {
    return request.body;
  }
  if (typeof request.body !== "string") return null;

  if (request.headers["content-type"]?.includes("application/x-www-form-urlencoded")) {
    return Object.fromEntries(new URLSearchParams(request.body));
  }
  try {
    const body = JSON.parse(request.body);
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
};

const cleanSingleLine = (value, max) =>
  typeof value === "string"
    ? value
      .replace(/[\u0000-\u001F\u007F-\u009F]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, max)
    : "";

const getSupabaseConfig = () => {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Supabase is not configured.");
  return { url: url.replace(/\/+$/, ""), key };
};

const supabaseRequest = async (path, options = {}) => {
  const { url, key } = getSupabaseConfig();
  const signal = AbortSignal.timeout(8000);
  let response;
  try {
    response = await fetch(`${url}/rest/v1/${path}`, {
      ...options,
      signal,
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    });
  } catch {
    throw new Error("Supabase is temporarily unavailable.");
  }

  if (!response.ok) {
    console.error(`Supabase request failed with HTTP ${response.status}.`);
    throw new Error("The data service could not complete the request.");
  }
  if (response.status === 204) return null;
  let text;
  try {
    text = await response.text();
  } catch {
    throw new Error("Supabase is temporarily unavailable.");
  }
  return text ? JSON.parse(text) : null;
};

const insertInquiry = (inquiry) =>
  supabaseRequest("inquiries", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify(inquiry),
  });

const hasRecentInquiryConfirmationLimit = async (email) => {
  const query = new URLSearchParams({
    select: "id",
    email: `eq.${email}`,
    created_at: `gte.${new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()}`,
    limit: "2",
  });
  const inquiries = await supabaseRequest(`inquiries?${query}`);
  if (!Array.isArray(inquiries)) throw new Error("The data service returned invalid inquiry results.");
  return inquiries.length >= 2;
};

const sendEmail = async ({ to, subject, text, replyTo }) => {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) throw new Error("Email delivery is not configured.");

  let response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to: [to], subject, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
    });
  } catch {
    throw new Error("The email service is temporarily unavailable.");
  }

  if (!response.ok) {
    console.error(`Resend request failed with HTTP ${response.status}.`);
    throw new Error("The email service could not send the message.");
  }
};

const verifyTurnstile = async (token, expectedAction, requestHost) => {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) throw new Error("Bot protection is not configured.");
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) return false;
  if (typeof requestHost !== "string" || !requestHost.trim()) return false;
  let expectedHostname;
  try {
    expectedHostname = new URL(`http://${requestHost}`).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (!expectedHostname) return false;

  const signal = AbortSignal.timeout(8000);
  let response;
  try {
    response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token }),
    });
  } catch {
    throw new Error("The bot protection service is temporarily unavailable.");
  }
  if (!response.ok) throw new Error("The bot protection service is temporarily unavailable.");

  let result;
  try {
    result = await response.json();
  } catch {
    if (signal.aborted) throw new Error("The bot protection service is temporarily unavailable.");
    throw new Error("The bot protection service returned an invalid response.");
  }
  return result.success === true &&
    result.action === expectedAction &&
    typeof result.hostname === "string" &&
    result.hostname.toLowerCase() === expectedHostname;
};

const isValidDate = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

const isDateOnOrAfterColomboYesterday = (value) => {
  if (!isValidDate(value)) return false;
  const dateParts = Object.fromEntries(
    new Intl.DateTimeFormat("en", {
      timeZone: "Asia/Colombo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    })
      .formatToParts(new Date())
      .map(({ type, value: partValue }) => [type, partValue]),
  );
  const todayKey = `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
  const yesterday = new Date(`${todayKey}T00:00:00.000Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  return value >= yesterday.toISOString().slice(0, 10);
};

const isValidEmail = (value) =>
  typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const safeHttpUrl = (value, optional = false) => {
  if (optional && value === "") return true;
  if (typeof value !== "string" || value.length > 2048) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
};

const requireAdmin = async (request) => {
  const adminEmail = process.env.ADMIN_EMAIL;
  const adminUserId = process.env.ADMIN_USER_ID?.trim();
  const { url } = getSupabaseConfig();
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!adminEmail || !anonKey) throw new Error("Admin access is not configured.");

  const authorization = request.headers.authorization || "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return false;

  let response;
  const signal = AbortSignal.timeout(8000);
  try {
    response = await fetch(`${url.replace(/\/+$/, "")}/auth/v1/user`, {
      signal,
      headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
    });
  } catch {
    throw new Error("The authentication service is temporarily unavailable.");
  }
  if (!response.ok) return false;

  let user;
  try {
    user = await response.json();
  } catch (error) {
    if (signal.aborted) throw new Error("The authentication service is temporarily unavailable.");
    throw error;
  }
  return typeof user?.email === "string" &&
    user.email.toLowerCase() === adminEmail.toLowerCase() &&
    typeof user.email_confirmed_at === "string" &&
    user.email_confirmed_at.length > 0 &&
    (!adminUserId || user.id === adminUserId);
};

module.exports = {
  cleanSingleLine,
  hasRecentInquiryConfirmationLimit,
  insertInquiry,
  isDateOnOrAfterColomboYesterday,
  isValidDate,
  isValidEmail,
  readBody,
  requireAdmin,
  respond,
  safeHttpUrl,
  sendEmail,
  supabaseRequest,
  verifyTurnstile,
};
