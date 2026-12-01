const { respond } = require("./_lib");

module.exports = async (request, response) => {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    respond(response, 405, { error: "Method not allowed." });
    return;
  }

  const authorization = request.headers.authorization || "";
  const token = authorization.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) {
    respond(response, 401, { error: "A valid admin session is required." });
    return;
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) {
    respond(response, 503, { error: "Admin sign-out is not configured yet." });
    return;
  }

  let result;
  try {
    result = await fetch(`${supabaseUrl.replace(/\/+$/, "")}/auth/v1/logout`, {
      method: "POST",
      signal: AbortSignal.timeout(8000),
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${token}`,
      },
    });
  } catch {
    respond(response, 502, { error: "The sign-out service is temporarily unavailable. Please try again." });
    return;
  }

  if (!result.ok) {
    console.error(`Supabase sign-out request failed with HTTP ${result.status}.`);
    respond(response, 502, { error: "The admin session could not be revoked. Please try again." });
    return;
  }

  respond(response, 200, { status: "signed_out" });
};
