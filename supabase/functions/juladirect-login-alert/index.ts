import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const env = (name: string) => Deno.env.get(name) || "";
const corsHeaders = {
  "Access-Control-Allow-Origin": "https://juladirect.com",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin"
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

function decodeClaims(token: string): Record<string, unknown> {
  const part = token.split(".")[1];
  if (!part) throw new Error("Invalid session token");
  const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")));
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
    const supabaseUrl = env("SUPABASE_URL").replace(/\/$/, "");
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!serviceKey || !supabaseUrl || !token) return json({ error: "Authentication required" }, 401);

    const authResponse = await fetch(supabaseUrl + "/auth/v1/user", {
      headers: { apikey: serviceKey, Authorization: "Bearer " + token }
    });
    if (!authResponse.ok) return json({ error: "Invalid session" }, 401);
    const user = await authResponse.json();
    if (!user?.id || !user?.email) return json({ error: "Verified email account required" }, 400);

    const claims = decodeClaims(token);
    const sessionId = String(claims.session_id || "");
    if (!sessionId) return json({ error: "Session identifier unavailable" }, 400);

    const profileResponse = await fetch(
      supabaseUrl + "/rest/v1/profiles?select=first_name,last_name&id=eq." + encodeURIComponent(user.id) + "&limit=1",
      { headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey } }
    );
    const profiles = profileResponse.ok ? await profileResponse.json() : [];
    const profile = profiles?.[0] || {};
    const name = [profile.first_name, profile.last_name].filter(Boolean).join(" ").trim();

    const queued = await fetch(supabaseUrl + "/rest/v1/rpc/juladirect_queue_email", {
      method: "POST",
      headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json" },
      body: JSON.stringify({
        p_event_type: "security.login",
        p_event_key: sessionId,
        p_recipient_email: user.email,
        p_recipient_user_id: user.id,
        p_payload: { name, login_at: new Date().toISOString() }
      })
    });
    if (!queued.ok) return json({ error: "Could not queue the security alert" }, 500);
    return json({ success: true, queued: true });
  } catch {
    return json({ error: "Could not process the login alert" }, 500);
  }
});
