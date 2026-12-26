export async function onRequestGet({ request }) {
  const origin = new URL(request.url).origin;
  const body = [
    "# JulaDirect",
    "",
    "> JulaDirect is an online marketplace in The Gambia where people can discover products from local sellers.",
    "",
    "## Public pages",
    "",
    "- Home: " + origin + "/",
    "- Explore marketplace listings: " + origin + "/explore",
    "- Food and restaurants: " + origin + "/food",
    "- How it works: " + origin + "/how-it-works",
    "- About JulaDirect: " + origin + "/about",
    "- Help: " + origin + "/help",
    "- Customer care: " + origin + "/customer-care",
    "",
    "## Discovery",
    "",
    "- XML sitemap: " + origin + "/sitemap.xml",
    "- Robots policy: " + origin + "/robots.txt",
    "",
    "JulaDirect serves The Gambia. Public product and seller pages may change as listings are added, updated, or removed.",
    "Use the linked public pages and sitemap as the source of truth for current listings, prices, availability, seller details and policies.",
    ""
  ].join("\n");
  return new Response(body, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600"
    }
  });
}
