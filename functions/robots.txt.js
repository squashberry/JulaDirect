/* Robots policy for public JulaDirect discovery.
   Keep private workspaces and account flows out of search while explicitly
   permitting search crawlers. Training crawlers are controlled separately. */
export async function onRequestGet({ request }) {
  const origin = new URL(request.url).origin;
  const privatePaths = [
    "/admin/", "/supplier/", "/delivery/", "/worker/", "/affiliate/", "/restaurant/",
    "/cart", "/checkout", "/me", "/orders", "/wishlist", "/compare", "/saved-searches",
    "/login", "/signup", "/forgot-password", "/reset-password", "/verify-email"
  ];
  const queryTraps = [
    "/*?*q=", "/*?*min=", "/*?*max=", "/*?*sort=", "/*?*condition=", "/*?*location=",
    "/*?*stock=", "/*?*delivery=", "/*?*brandModel=", "/*?*page=", "/*?*preview_banner="
  ];
  const lines = [];
  const addGroup = agent => {
    lines.push("User-agent: " + agent, "Allow: /");
    privatePaths.forEach(path => lines.push("Disallow: " + path));
    queryTraps.forEach(path => lines.push("Disallow: " + path));
    lines.push("");
  };
  addGroup("*");
  addGroup("Googlebot");
  // Google Search and AI Overviews use Googlebot. Google-Extended is a separate\n  // Gemini training/non-Search grounding control, so leave that opt-in off.\n  lines.push("User-agent: Google-Extended", "Disallow: /", "");
  addGroup("OAI-SearchBot");
  addGroup("ChatGPT-User");
  lines.push("User-agent: GPTBot", "Disallow: /", "");
  lines.push("Sitemap: " + origin + "/sitemap.xml");
  lines.push("# AI-readable overview: " + origin + "/llms.txt", "");
  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" }
  });
}