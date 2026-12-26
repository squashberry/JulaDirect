/*
  JulaDirect Ads: create a ModemPay hosted checkout for ONE campaign.

  The browser sends only {campaign_id, idempotency_key}. The amount, currency and
  eligibility come from the database (ads_prepare_payment), which runs with the
  payer's own JWT so auth.uid() is the advertiser. Nothing here trusts a price,
  status or discount from the client. A campaign is marked paid ONLY by the signed
  ModemPay webhook (ads_process_payment), never by the return URL.
*/
const ALLOWED_ORIGINS = ["https://ads.juladirect.com", "https://juladirect.com"];

function corsFor(req: Request) {
  const origin = req.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin"
  };
}

const env = (name: string) => Deno.env.get(name) || "";

function serviceKey(): string {
  const direct = env("SUPABASE_SERVICE_ROLE_KEY") || env("SUPABASE_SERVICE_KEY");
  if (direct) return direct;
  const raw = env("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      return parsed.default || Object.values(parsed)[0] || "";
    } catch { return raw; }
  }
  return "";
}
const supabaseUrl = () => env("SUPABASE_URL").replace(/\/$/, "");

async function readJson(response: Response) {
  const raw = await response.text();
  try { return raw ? JSON.parse(raw) : {}; } catch { return { raw: raw.slice(0, 500) }; }
}

async function rpc(name: string, args: Record<string, unknown>, token?: string) {
  const key = serviceKey();
  if (!key) throw new Error("Supabase service credentials are not configured");
  const response = await fetch(supabaseUrl() + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: { apikey: key, Authorization: "Bearer " + (token || key), "Content-Type": "application/json" },
    body: JSON.stringify(args)
  });
  const data = await readJson(response);
  if (!response.ok) {
    const err: any = new Error(String(data?.message || data?.hint || "Request failed (" + response.status + ")"));
    err.status = response.status;
    throw err;
  }
  return data;
}

async function authenticatedUser(req: Request) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) throw Object.assign(new Error("Sign in to pay for a campaign."), { code: "AUTH_REQUIRED", status: 401 });
  const response = await fetch(supabaseUrl() + "/auth/v1/user", {
    headers: { apikey: serviceKey(), Authorization: "Bearer " + token }
  });
  const data = await readJson(response);
  if (!response.ok || !data?.id) throw Object.assign(new Error("Your session has expired. Sign in again."), { code: "AUTH_REQUIRED", status: 401 });
  return { user: data, token };
}

const ERRORS: Record<string, [number, string]> = {
  AUTH_REQUIRED: [401, "Sign in to pay for a campaign."],
  NOT_FOUND: [404, "That campaign was not found on your account."],
  ALREADY_PAID: [409, "This campaign is already paid."],
  INVALID_STATE: [409, "This campaign is not waiting for payment. Open it and submit it again."],
  SLOT_UNAVAILABLE: [409, "That slot was taken while you were checking out. Choose different dates."],
  PRICE_NOT_AVAILABLE: [409, "This placement has no active price right now."],
  INVALID_START_DATE: [409, "The start date has passed. Choose a new start date."],
  PLACEMENT_NOT_FOUND: [409, "This placement is no longer available."],
  ADVERTISER_REQUIRED: [409, "Set up your advertiser profile first."],
  INVALID_IDEMPOTENCY_KEY: [400, "Invalid request."]
};

function mapError(error: any) {
  const message = String(error?.message || "");
  for (const code of Object.keys(ERRORS)) {
    if (message.includes(code)) return { code, status: ERRORS[code][0], error: ERRORS[code][1] };
  }
  if (error?.code && error?.status) return { code: error.code, status: error.status, error: message };
  return { code: "FAILED", status: 500, error: "Payment could not be started. Please try again." };
}

function safeProviderMessage(value: unknown) {
  return String(value || "Provider request failed").replace(/sk_(?:live|test)_[A-Za-z0-9_-]+/g, "[redacted]").slice(0, 300);
}

Deno.serve(async (req: Request) => {
  const cors = corsFor(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });

  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const { token } = await authenticatedUser(req);

    if (env("MODEMPAY_CHECKOUT_ENABLED") !== "true" || !env("MODEMPAY_API_KEY") || !env("MODEMPAY_WEBHOOK_SECRET")) {
      return json({ error: "Online payment is not enabled for JulaDirect Ads yet.", code: "NOT_ENABLED" }, 503);
    }

    const input = await req.json().catch(() => ({}));
    const campaignId = String(input.campaign_id || "");
    const idempotency = String(input.idempotency_key || "");
    if (!/^[0-9a-f-]{36}$/i.test(campaignId) || idempotency.length < 12 || idempotency.length > 128) {
      return json({ error: "Invalid request.", code: "INVALID_REQUEST" }, 400);
    }

    // Runs as the payer. The database decides ownership, state, slot hold and amount.
    const prepared: any = await rpc("ads_prepare_payment", { p_campaign_id: campaignId, p_idempotency_key: idempotency }, token);
    const paymentId = String(prepared?.payment_id || "");
    const amount = Number(prepared?.amount);
    if (!paymentId || !(amount > 0) || prepared?.currency !== "GMD") {
      return json({ error: "Payment could not be prepared.", code: "FAILED" }, 500);
    }

    // An open checkout already exists: reuse it, never create a second charge.
    if (prepared.status === "pending" && /^https:\/\//i.test(String(prepared.payment_link || ""))) {
      return json({ success: true, payment_url: prepared.payment_link, payment_id: paymentId, reused: true });
    }

    const returnUrl = "https://ads.juladirect.com/app/#/pay/return?campaign=" + encodeURIComponent(campaignId);
    const base = (env("MODEMPAY_BASE_URL") || "https://api.modempay.com").replace(/\/$/, "");

    const providerResponse = await fetch(base + "/v1/payments", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + env("MODEMPAY_API_KEY"),
        "Content-Type": "application/json",
        "Idempotency-Key": "juladirect-ads-payment-" + paymentId
      },
      body: JSON.stringify({
        data: {
          amount,
          currency: "GMD",
          title: "JulaDirect Ads: " + String(prepared.campaign_name || "campaign").slice(0, 60),
          description: "Advertising campaign on JulaDirect",
          payment_methods: ["wallet"],
          metadata: { ads_payment_id: paymentId, ads_campaign_id: campaignId, juladirect_ads: "1" },
          return_url: returnUrl,
          cancel_url: returnUrl,
          from_sdk: false
        }
      })
    });

    const providerBody: any = await readJson(providerResponse);
    const data = providerBody?.data?.data || providerBody?.data || providerBody;

    if (!providerResponse.ok) {
      await rpc("ads_fail_payment", { p_payment_id: paymentId, p_message: safeProviderMessage(providerBody?.message || providerBody?.error) });
      return json({ error: "ModemPay could not create the payment request. You have not been charged.", code: "PROVIDER_ERROR" }, 502);
    }

    const paymentUrl = String(data?.payment_link || data?.checkout_url || "");
    if (!/^https:\/\//i.test(paymentUrl) || !/modempay\.com\//i.test(paymentUrl)) {
      return json({ error: "ModemPay did not return a valid checkout page. Contact support@juladirect.com with this campaign.", code: "PROVIDER_ERROR" }, 502);
    }

    await rpc("ads_attach_provider", {
      p_payment_id: paymentId,
      p_intent_id: data?.id || data?.payment_intent_id || data?.intent_id || null,
      p_link: paymentUrl,
      p_payload: { provider_status: data?.status || "pending", expires_at: data?.expires_at || null }
    });

    return json({ success: true, payment_url: paymentUrl, payment_id: paymentId });
  } catch (error) {
    const mapped = mapError(error);
    return json({ error: mapped.error, code: mapped.code }, mapped.status);
  }
});
