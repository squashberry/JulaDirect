const KEY_PATTERN = /^products-[0-9a-f-]{36}-[0-9a-f-]{36}\.(?:webp|jpg|png)$/i;

export async function onRequestGet({ request, env, params }) {
  if (!env.JULADIRECT_MEDIA) {
    return new Response("Image storage is not available.", { status: 503 });
  }

  const key = String(params?.key || "");
  if (!KEY_PATTERN.test(key)) {
    return new Response("Not found.", { status: 404 });
  }

  const object = await env.JULADIRECT_MEDIA.get(`products/${key}`);
  if (!object) return new Response("Not found.", { status: 404 });

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("ETag", object.httpEtag);
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
  if (request.headers.get("If-None-Match") === object.httpEtag) {
    return new Response(null, { status: 304, headers });
  }

  return new Response(object.body, { status: 200, headers });
}
