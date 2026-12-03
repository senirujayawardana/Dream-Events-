const { readBody, respond } = require("./_lib");

module.exports = async (request, response) => {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    respond(response, 405, { error: "Method not allowed." });
    return;
  }

  const form = readBody(request);
  const email = typeof form?.email === "string" ? form.email.trim().toLowerCase() : "";
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const supabaseUrl = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  const siteUrl = process.env.PUBLIC_SITE_URL;

  if (form?.mode !== undefined && form.mode !== "magic_link") {
    respond(response, 400, { error: "Unsupported sign-in method." });
    return;
  }
  if (!supabaseUrl || !anonKey || !adminEmail || !siteUrl) {
    respond(response, 503, { error: "Admin sign-in is not configured yet." });
    return;
  }
  if (!email || email !== adminEmail) {
    respond(response, 200, { status: "sent", message: "If this address is authorized, a sign-in link will arrive shortly." });
    return;
  }

  const supabaseBaseUrl = supabaseUrl.replace(/\/+$/, "");
  const endpoint = `${supabaseBaseUrl}/auth/v1/otp?redirect_to=${encodeURIComponent(new URL("/admin", siteUrl).toString())}`;
  let result;
  try {
    result = await fetch(endpoint, {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: { apikey: anonKey, "Content-Type": "application/json" },
      body: JSON.stringify({ email, create_user: false }),
    });
  } catch {
    respond(response, 502, { error: "The sign-in service is temporarily unavailable. Please try again." });
    return;
  }

  if (!result.ok) {
    console.error(`Supabase sign-in request failed with HTTP ${result.status}.`);
    if (result.status === 429) {
      respond(response, 429, { error: "Supabase has temporarily rate-limited sign-in emails. Please wait before trying again. The built-in email service allows 2 messages per hour; configure custom SMTP if this limit is too low." });
      return;
    }
    respond(response, 502, { error: "A sign-in link could not be sent. Check the Supabase Auth email configuration." });
    return;
  }

  respond(response, 200, { status: "sent", message: "If this address is authorized, a sign-in link will arrive shortly." });
};
