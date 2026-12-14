// AI draft transcription for seller voice notes. Staff only. Optional: the review page works without it.
// Secrets: OPENAI_API_KEY (speech-to-text). Quality note: general speech models handle Wolof, Mandinka and Fula poorly,
// so the result is only a DRAFT for a human reviewer to correct. It is never published automatically.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!, anon = Deno.env.get("SUPABASE_ANON_KEY")!, service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const key = Deno.env.get("OPENAI_API_KEY");
    if (!key) return json({ error: "AI_NOT_CONFIGURED" }, 501);
    const auth = req.headers.get("Authorization") || "";
    const asUser = createClient(url, anon, { global: { headers: { Authorization: auth } } });
    const { data: staff, error: se } = await asUser.rpc("is_support_staff");
    if (se || !staff) return json({ error: "FORBIDDEN" }, 403);
    const { id } = await req.json();
    if (!id) return json({ error: "ID_REQUIRED" }, 400);
    const admin = createClient(url, service);
    const { data: note } = await admin.from("product_voice_notes").select("audio_path,language").eq("id", id).maybeSingle();
    if (!note?.audio_path) return json({ error: "NO_AUDIO" }, 404);
    const file = await admin.storage.from("voice-notes").download(note.audio_path);
    if (file.error || !file.data) return json({ error: "AUDIO_UNAVAILABLE" }, 404);
    const form = new FormData();
    form.append("file", new File([file.data], "note." + (note.audio_path.split(".").pop() || "webm"), { type: file.data.type || "audio/webm" }));
    form.append("model", "whisper-1");
    form.append("prompt", "Product description for a Gambian marketplace, spoken in " + note.language + ".");
    const r = await fetch("https://api.openai.com/v1/audio/transcriptions", { method: "POST", headers: { Authorization: "Bearer " + key }, body: form });
    const out = await r.json();
    if (!r.ok) return json({ error: "AI_FAILED", detail: out?.error?.message || r.status }, 502);
    return json({ draft: String(out.text || "").trim() });
  } catch (e) {
    return json({ error: "SERVER_ERROR", detail: String((e as Error).message || e) }, 500);
  }
});
