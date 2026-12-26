import "jsr:@supabase/functions-js/edge-runtime.d.ts";

type OutboxRow = {
  id: string;
  event_type: string;
  event_key: string;
  idempotency_key: string;
  recipient_email: string;
  payload: Record<string, unknown>;
  provider: "brevo" | "resend" | null;
};

const env = (name: string) => Deno.env.get(name) || "";
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

function content(row: OutboxRow) {
  const p = row.payload || {};
  const order = esc(p.order_number || p.order_id || "your order");
  const name = esc(p.buyer_name || p.seller_name || p.applicant_name || p.sender_name || "there");
  const amount = p.amount ?? p.total;
  const currency = esc(p.currency || "GMD");
  const amountText = amount == null ? "" : currency + " " + Number(amount).toLocaleString("en-GM", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const copy: Record<string, { subject: string; heading: string; message: string }> = {
    "order.created": { subject: "JulaDirect order received — " + order, heading: "We've received your order", message: "Hi " + name + ", your order " + order + " has been received." },
    "seller.new_order": { subject: "New JulaDirect order — " + order, heading: "You have a new order", message: "Hi " + name + ", a new order (" + order + ") has been placed with your store." },
    "payment.succeeded": { subject: "Payment successful — " + order, heading: "Payment successful", message: "Hi " + name + ", payment for order " + order + " has been confirmed." },
    "order.shipped": { subject: "Your order is on its way — " + order, heading: "Your order is on its way", message: "Hi " + name + ", order " + order + " has been dispatched and is moving through delivery." },
    "order.status_changed": { subject: "Order update — " + order, heading: "Your order has been updated", message: "Hi " + name + ", the status of order " + order + " is now " + esc(p.status_label || p.order_status || "updated") + "." },
    "order.delivered": { subject: "Your order has been delivered — " + order, heading: "Order delivered", message: "Hi " + name + ", delivery for order " + order + " has been marked complete." },
    "refund.issued": { subject: "Refund issued — " + order, heading: "Your refund has been issued", message: "Hi " + name + ", a refund for order " + order + " has been confirmed." },
    "seller.payout_processed": { subject: "Your JulaDirect payout was processed", heading: "Payout processed", message: "Hi " + name + ", your seller payout has been confirmed." },
    "security.login": { subject: "New sign-in to your JulaDirect account", heading: "New sign-in detected", message: "Hi " + name + ", your JulaDirect account was just signed in. If this wasn't you, secure your account and contact support." },
    "seller.application_received": { subject: "New seller application — " + esc(p.business_name || ""), heading: "New seller application", message: esc(p.applicant_name || "A user") + " submitted a seller application." },
    "support.new_message": { subject: "New JulaDirect support message", heading: "New support message", message: name + " sent a message to JulaDirect support." },
    "platform.announcement": { subject: "JulaDirect announcement: " + esc(p.title || ""), heading: esc(p.title || "JulaDirect announcement"), message: esc(p.message || "") }
  };
  const item = copy[row.event_type] || { subject: "JulaDirect account update", heading: "Account update", message: "Hi " + name + ", there's an update to your JulaDirect account." };
  const extra = [
    amountText ? "Amount: " + amountText : "",
    p.business_name ? "Business: " + esc(p.business_name) : "",
    p.store_location ? "Location: " + esc(p.store_location) : "",
    p.delivery_status ? "Delivery status: " + esc(p.delivery_status) : "",
    p.status_label ? "Order status: " + esc(p.status_label) : "",
    p.fulfillment_type ? "Fulfilment: " + esc(p.fulfillment_type === "pickup" ? "Pickup" : "Delivery") : "",
    p.delivery_address ? "Delivery address: " + esc(p.delivery_address) : "",
    p.pickup_station_name ? "Pickup station: " + esc(p.pickup_station_name) : "",
    p.payment_method ? "Payment method: " + esc(p.payment_method) : "",
    p.payment_status ? "Payment status: " + esc(p.payment_status) : "",
    p.provider_reference ? "Reference: " + esc(p.provider_reference) : "",
    p.message_preview ? "Message: " + esc(p.message_preview) : ""
  ].filter(Boolean);
  const text = item.message + (extra.length ? "\n" + extra.join("\n") : "") + "\n\nJulaDirect — Trade. Shop. Connect.";
  const list = extra.length ? "<ul>" + extra.map(x => "<li>" + x + "</li>").join("") + "</ul>" : "";
  const items = Array.isArray(p.items) ? p.items.map((it: Record<string, unknown>) => "<li>" + esc(it.title) + " × " + esc(it.quantity) + " — " + esc(it.subtotal) + "</li>").join("") : "";
  const itemList = items ? "<h2 style=\"font-size:16px;margin:24px 0 8px\">Order items</h2><ul>" + items + "</ul>" : "";
  const html = '<!doctype html><html><body style="margin:0;background:#f5f7fb;font-family:Arial,sans-serif;color:#172033"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:28px 12px"><tr><td align="center"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border-radius:12px;padding:32px"><tr><td><div style="font-size:22px;font-weight:700;color:#1455c0">JulaDirect</div><h1 style="font-size:22px;margin:24px 0 12px">' + item.heading + '</h1><p style="font-size:15px;line-height:1.6">' + item.message + '</p>' + (amountText ? '<p style="font-size:16px;font-weight:700">' + amountText + '</p>' : '') + itemList + list + '<p style="margin-top:28px;color:#64748b;font-size:13px">JulaDirect — Trade. Shop. Connect.</p></td></tr></table></td></tr></table></body></html>';
  return { subject: item.subject, html, text };
}

async function rpc(name: string, body: Record<string, unknown>) {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const url = env("SUPABASE_URL").replace(/\/$/, "");
  if (!key || !url) throw new Error("Supabase function credentials are missing");
  const response = await fetch(url + "/rest/v1/rpc/" + name, {
    method: "POST",
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const raw = await response.text();
  if (!response.ok) throw new Error("Outbox database operation failed (" + response.status + ")");
  return raw ? JSON.parse(raw) : null;
}
async function claim(limit: number): Promise<OutboxRow[]> {
  return await rpc("juladirect_claim_email_outbox", { p_limit: limit }) as OutboxRow[];
}
async function complete(row: OutboxRow, provider: "brevo" | "resend", messageId: string) {
  await rpc("juladirect_complete_email_outbox", { p_id: row.id, p_provider: provider, p_message_id: messageId });
}
async function fail(row: OutboxRow, error: string, retrySeconds = 300, uncertain = false, permanent = false) {
  await rpc("juladirect_fail_email_outbox", { p_id: row.id, p_error: error, p_retry_seconds: retrySeconds, p_uncertain: uncertain, p_permanent: permanent });
}

async function sendBrevo(row: OutboxRow, mail: ReturnType<typeof content>) {
  const key = env("BREVO_API_KEY");
  if (!key) return { kind: "permanent" as const, error: "BREVO_API_KEY is not configured" };
  const response = await fetch("https://api.brevo.com/v4/emails", {
    method: "POST",
    headers: { "api-key": key, "Content-Type": "application/json", "Idempotency-Key": row.idempotency_key },
    body: JSON.stringify({
      from: "JulaDirect <support@juladirect.com>",
      to: [{ email: row.recipient_email }],
      subject: mail.subject, html: mail.html, text: mail.text,
      tags: ["juladirect", row.event_type],
      metadata: { outbox_id: row.id, event_key: row.event_key }
    }),
    signal: AbortSignal.timeout(20000)
  });
  const raw = await response.text();
  let data: Record<string, unknown> = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { /* no provider response body is logged */ }
  if (response.ok) return { kind: "sent" as const, messageId: String(data.messageId || data.id || "") };
  if (response.status === 429) return { kind: "retry" as const, error: "Brevo rate limited the request" };
  if (response.status >= 500 || response.status === 408) return { kind: "uncertain" as const, error: "Brevo returned " + response.status + "; delivery may be uncertain" };
  return { kind: "permanent" as const, error: "Brevo rejected the message (" + response.status + ")" };
}

async function sendResend(row: OutboxRow, mail: ReturnType<typeof content>) {
  const key = env("RESEND_API_KEY");
  if (!key) return { kind: "permanent" as const, error: "RESEND_API_KEY is not configured" };
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + key, "Content-Type": "application/json", "Idempotency-Key": row.idempotency_key },
    body: JSON.stringify({
      from: "JulaDirect <support@juladirect.com>", to: [row.recipient_email],
      subject: mail.subject, html: mail.html, text: mail.text,
      tags: [{ name: "event", value: row.event_type }, { name: "outbox_id", value: row.id }]
    }),
    signal: AbortSignal.timeout(20000)
  });
  const raw = await response.text();
  let data: Record<string, unknown> = {};
  try { data = raw ? JSON.parse(raw) : {}; } catch { /* no provider response body is logged */ }
  if (response.ok) return { kind: "sent" as const, messageId: String(data.id || "") };
  if (response.status === 429) return { kind: "retry" as const, error: "Resend rate limited the request" };
  if (response.status >= 500 || response.status === 408) return { kind: "uncertain" as const, error: "Resend returned " + response.status + "; delivery may be uncertain" };
  return { kind: "permanent" as const, error: "Resend rejected the message (" + response.status + ")" };
}

async function processRow(row: OutboxRow) {
  if (row.event_type.startsWith("order.") || row.event_type === "seller.new_order") {
    const orderId = String(row.payload?.order_id || "");
    const key = env("SUPABASE_SERVICE_ROLE_KEY");
    const url = env("SUPABASE_URL").replace(/\/$/, "");
    if (orderId && key && url) {
      const itemsResponse = await fetch(url + "/rest/v1/order_items?select=title,quantity,price,subtotal&order_id=eq." + encodeURIComponent(orderId), {
        headers: { apikey: key, Authorization: "Bearer " + key }
      });
      if (itemsResponse.ok) {
        const items = await itemsResponse.json();
        row = { ...row, payload: { ...row.payload, items } };
      }
    }
  }
  const mail = content(row);
  try {
    if (row.provider === "resend") {
      const r = await sendResend(row, mail);
      if (r.kind === "sent") return await complete(row, "resend", r.messageId);
      if (r.kind === "retry") return await fail(row, r.error, 180);
      return await fail(row, r.error, 900, r.kind === "uncertain", r.kind === "permanent");
    }
    const r = await sendBrevo(row, mail);
    if (r.kind === "sent") return await complete(row, "brevo", r.messageId);
    if (r.kind === "retry") return await fail(row, r.error, 180);
    if (r.kind === "uncertain") return await fail(row, r.error, 900, true);
    if (!env("RESEND_API_KEY")) return await fail(row, r.error + "; reserve provider is not configured", 900, false, true);

    const url = env("SUPABASE_URL").replace(/\/$/, "");
    const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY");
    const patch = await fetch(url + "/rest/v1/juladirect_email_outbox?id=eq." + encodeURIComponent(row.id), {
      method: "PATCH",
      headers: { apikey: serviceKey, Authorization: "Bearer " + serviceKey, "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "resend", updated_at: new Date().toISOString() })
    });
    if (!patch.ok) throw new Error("Could not switch outbox row to reserve provider");
    const reserve = await sendResend(row, mail);
    if (reserve.kind === "sent") return await complete(row, "resend", reserve.messageId);
    if (reserve.kind === "retry") return await fail(row, reserve.error, 300);
    return await fail(row, reserve.error, 900, reserve.kind === "uncertain", reserve.kind === "permanent");
  } catch (error) {
    // A timeout may happen after provider acceptance. Do not switch providers or retry blindly.
    await fail(row, "Provider request outcome uncertain: " + String((error as Error)?.message || error).slice(0,250), 900, true);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const expected = env("JULADIRECT_EMAIL_CRON_SECRET");
  const supplied = req.headers.get("x-juladirect-cron-secret") || "";
  if (!expected || supplied !== expected) return json({ error: "Unauthorized" }, 401);
  try {
    const rows = await claim(25);
    for (const row of rows) await processRow(row);
    return json({ success: true, claimed: rows.length });
  } catch (error) {
    return json({ error: String((error as Error)?.message || error).slice(0,300) }, 500);
  }
});
