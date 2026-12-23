/* JulaDirect branded social preview generator.
   Generates a separate 1200x630 JPEG in the browser so the original listing
   photo stays untouched. The R2 copy is only used for link previews. */
(() => {
  "use strict";

  const ROOT = "https://juladirect.com";
  const NAVY = "#0a1a3f";
  const BLUE = "#1451e6";
  const BLUE_LIGHT = "#2f6bff";
  const WHITE = "#ffffff";
  const uuid = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ""));

  function previewUrl(kind, id, version) {
    const url = new URL("/api/share-preview/" + encodeURIComponent(kind) + "/" + encodeURIComponent(id), ROOT);
    if (version) url.searchParams.set("v", String(version));
    return url.href;
  }

  function loadPhoto(source) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.decoding = "async";
      image.onload = () => image.naturalWidth > 0 ? resolve(image) : reject(new Error("Image has no dimensions"));
      image.onerror = () => reject(new Error("The original photo cannot be used for this preview"));
      image.src = source;
    });
  }

  function drawCover(ctx, image, x, y, width, height) {
    const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
    const sourceWidth = width / scale;
    const sourceHeight = height / scale;
    const sourceX = Math.max(0, (image.naturalWidth - sourceWidth) / 2);
    const sourceY = Math.max(0, (image.naturalHeight - sourceHeight) / 2);
    ctx.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, x, y, width, height);
  }

  function wrapText(ctx, text, maxWidth, maxLines) {
    const words = String(text || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
    const lines = [];
    let line = "";
    for (const word of words) {
      const test = line ? line + " " + word : word;
      if (line && ctx.measureText(test).width > maxWidth) {
        lines.push(line);
        line = word;
        if (lines.length === maxLines) break;
      } else {
        line = test;
      }
    }
    if (line && lines.length < maxLines) lines.push(line);
    if (words.length && lines.length === maxLines) {
      const joined = lines.join(" ");
      const all = words.join(" ");
      if (joined.length < all.length) {
        let last = lines[lines.length - 1];
        while (last && ctx.measureText(last + "…").width > maxWidth) last = last.slice(0, -1);
        lines[lines.length - 1] = last.trimEnd() + "…";
      }
    }
    return lines;
  }

  function drawBrandedCard(image, title, description, kind) {
    const canvas = document.createElement("canvas");
    canvas.width = 1200;
    canvas.height = 630;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("Canvas is unavailable");

    const photoWidth = 824;
    const panelX = 824;
    const panelWidth = 376;
    ctx.fillStyle = NAVY;
    ctx.fillRect(0, 0, 1200, 630);
    drawCover(ctx, image, 0, 0, photoWidth, 630);

    const shade = ctx.createLinearGradient(0, 0, photoWidth, 0);
    shade.addColorStop(0, "rgba(7,17,43,0)");
    shade.addColorStop(0.78, "rgba(7,17,43,0)");
    shade.addColorStop(1, "rgba(7,17,43,.20)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, photoWidth, 630);

    ctx.fillStyle = BLUE;
    ctx.fillRect(panelX, 0, 10, 630);
    ctx.fillStyle = NAVY;
    ctx.fillRect(panelX + 10, 0, panelWidth - 10, 630);

    const x = panelX + 42;
    const maxWidth = 292;
    ctx.textBaseline = "alphabetic";
    ctx.font = '800 42px "Inter", "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = WHITE;
    ctx.fillText("Jula", x, 244);
    const julaWidth = ctx.measureText("Jula").width;
    ctx.fillStyle = BLUE_LIGHT;
    ctx.fillText("Direct", x + julaWidth - 1, 244);

    ctx.fillStyle = "#b9d0ff";
    ctx.font = '700 13px "Inter", "Segoe UI", Arial, sans-serif';
    ctx.fillText("TRADE. SHOP. CONNECT.", x + 1, 273);

    ctx.fillStyle = BLUE_LIGHT;
    ctx.fillRect(x, 302, 50, 5);

    const kindLabel = kind === "product" ? "AVAILABLE ON JULADIRECT" : kind === "supplier" ? "JULADIRECT SUPPLIER" : "JULADIRECT SELLER";
    ctx.fillStyle = "#b9d0ff";
    ctx.font = '700 12px "Inter", "Segoe UI", Arial, sans-serif';
    ctx.fillText(kindLabel, x, 347);

    ctx.fillStyle = WHITE;
    ctx.font = '800 27px "Inter", "Segoe UI", Arial, sans-serif';
    const titleLines = wrapText(ctx, title || "Discover on JulaDirect", maxWidth, 3);
    titleLines.forEach((line, index) => ctx.fillText(line, x, 392 + index * 36));

    const descriptionTop = 392 + titleLines.length * 36 + 20;
    ctx.fillStyle = "#dbe7ff";
    ctx.font = '400 17px "Inter", "Segoe UI", Arial, sans-serif';
    const descriptionLines = wrapText(ctx, description || "Discover products and trusted sellers across The Gambia.", maxWidth, 5);
    descriptionLines.forEach((line, index) => ctx.fillText(line, x, descriptionTop + index * 25));

    ctx.fillStyle = BLUE;
    ctx.fillRect(x, 574, 44, 4);
    ctx.fillStyle = "#b9d0ff";
    ctx.font = '600 12px "Inter", "Segoe UI", Arial, sans-serif';
    ctx.fillText("juladirect.com", x, 603);
    return canvas;
  }

  function canvasBlob(canvas, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Could not encode share preview")), "image/jpeg", quality);
    });
  }

  async function makeBlob(source, title, description, kind) {
    if (!source) throw new Error("No product or profile photo is available");
    await document.fonts?.ready;
    const image = await loadPhoto(source);
    const canvas = drawBrandedCard(image, title, description, kind);
    for (const quality of [0.88, 0.82, 0.76, 0.7]) {
      const blob = await canvasBlob(canvas, quality);
      if (blob.size <= 850 * 1024) return blob;
    }
    throw new Error("The generated share preview is too large");
  }

  async function ensure(options) {
    const kind = String(options?.kind || "");
    const id = String(options?.id || "");
    if (!["product", "seller", "supplier"].includes(kind) || !uuid(id)) return false;

    const auth = window.GamBasketAuth;
    if (!auth) return false;
    await auth.ready();
    const session = await auth.getSession();
    const client = auth.getClient();
    const config = window.JULADIRECT_CONFIG || window.GAMBASKET_CONFIG;
    const apiKey = config?.SUPABASE_PUBLISHABLE_KEY || config?.SUPABASE_ANON_KEY;
    if (!session?.access_token || !client || !apiKey) return false;

    const target = previewUrl(kind, id, options.version);
    try {
      const existing = await fetch(target + (target.includes("?") ? "&" : "?") + "check=1", {
        method: "HEAD",
        cache: "no-store"
      });
      if (existing.headers.get("X-JulaDirect-Preview-Generated") === "1" &&
          existing.headers.get("X-JulaDirect-Preview-Version") === String(options.version || "")) return true;
    } catch { /* continue with generation */ }

    try {
      const photoUrl = new URL(previewUrl(kind, id, options.version));
      photoUrl.searchParams.set("source", "1");
      const blob = await makeBlob(photoUrl.href, options.title, options.description, kind);
      const form = new FormData();
      form.append("kind", kind);
      form.append("id", id);
      form.append("version", String(options.version || ""));
      form.append("file", blob, "juladirect-share-preview.jpg");
      const response = await fetch("/api/share-preview/upload", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + session.access_token,
          apikey: apiKey
        },
        body: form,
        credentials: "same-origin"
      });
      if (!response.ok) {
        const detail = await response.json().catch(() => ({}));
        throw new Error(detail.error || "The branded preview was not saved");
      }
      return true;
    } catch (error) {
      console.info("[JulaDirect share preview]", error?.message || error);
      return false;
    }
  }

  window.JDSharePreview = { ensure, url: previewUrl };
})();
