export async function onRequestGet({ env }) {
  if (!env.JULADIRECT_MEDIA) return new Response("Preview panel unavailable.", { status: 503 });
  const object = await env.JULADIRECT_MEDIA.get("brand/juladirect-share-panel.png");
  if (!object) return new Response("Preview panel not found.", { status: 404 });
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("Content-Type", "image/png");
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(object.body, { status: 200, headers });
}
