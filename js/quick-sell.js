/* JulaDirect Quick Sell: secure single-item listing flow for regular members. */
(() => {
  "use strict";

  const COMMISSION_RATE = 5;
  const MAX_SOURCE_BYTES = 15 * 1024 * 1024;
  const MAX_OPTIMIZED_BYTES = 2 * 1024 * 1024;
  const MAX_IMAGES = 8;
  const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
  const $ = id => document.getElementById(id);
  const form = $("quickSellForm");
  if (!form) return;

  const photoPicker = $("quickSellImageFiles");
  const submitButton = form.querySelector('button[type="submit"]');
  const status = $("quickSellStatus");
  const existingPanel = $("quickSellExisting");
  const attributesContainer = $("quickSellAttributes");
  let currentUser = null;
  const handoverSelect = $("quickSellHandoverStation");
  const handoverWrap = $("quickSellHandoverStationWrap");
  const handoverHelp = $("quickSellHandoverHelp");
  const handoverRadios = [...document.querySelectorAll('input[name="quickSellHandoverMethod"]')];
  const refreshHandover = () => {
    const method = handoverRadios.find(input => input.checked)?.value || "station_dropoff";
    const needsStation = method === "station_dropoff";
    handoverWrap.hidden = !needsStation;
    handoverSelect.required = needsStation;
    handoverSelect.disabled = !needsStation;
    handoverHelp.textContent = needsStation
      ? "Your selected station is only your handover point. JulaDirect handles transfer to the buyer's chosen station or onward delivery to their address."
      : "You handle the handover. Take the order to the buyer's selected station or deliver to their address, depending on their checkout choice.";
  };
  handoverRadios.forEach(input => input.addEventListener("change", refreshHandover));
  async function loadHandoverStations() {
    const client = window.supabaseClient || window.GamBasketAuth?.getClient?.();
    if (!client) throw new Error("Station service is unavailable.");
    const { data, error } = await client.rpc("juladirect_get_pickup_station_config");
    if (error) throw error;
    const stations = Array.isArray(data?.stations)
      ? data.stations.filter(station => station?.id && station?.station_name && station?.is_active !== false)
      : [];
    handoverSelect.innerHTML = '<option value="">Choose your handover station</option>';
    stations.forEach(station => {
      const option = document.createElement("option");
      option.value = station.id;
      option.textContent = [station.station_name, station.area, station.region].filter(Boolean).join(" — ");
      handoverSelect.appendChild(option);
    });
    if (!data?.available || !stations.length) handoverSelect.innerHTML = '<option value="">No active stations available</option>';
    refreshHandover();
  }
  loadHandoverStations().catch(error => {
    handoverSelect.innerHTML = '<option value="">Could not load stations — refresh and try again</option>';
    setStatus(error.message || "Stations could not be loaded.", "error");
  });

  function setStatus(message, kind = "info") {
    if (!status) return;
    status.textContent = message;
    status.dataset.state = kind;
  }

  function money(value) {
    return new Intl.NumberFormat("en-GM", { maximumFractionDigits: 2 }).format(value);
  }

  function updateCommissionEstimate() {
    const price = Number($("quickSellPrice")?.value || 0);
    const amount = Number.isFinite(price) && price > 0 ? price * COMMISSION_RATE / 100 : 0;
    const output = $("quickSellCommissionEstimate");
    if (output) output.textContent = amount > 0 ? "D " + money(amount) : "Enter a price";
  }

  function renderActiveListing(listing, success = false) {
    form.hidden = true;
    existingPanel.hidden = false;
    const title = $("quickSellExistingTitle");
    const state = $("quickSellExistingStatus");
    const note = $("quickSellExistingNote");
    const link = $("quickSellExistingLink");
    const heading = $("quickSellExistingHeading");

    const listingTitle = String(listing?.title || "Your Quick Sell item").slice(0, 120);
    const listingStatus = String(listing?.status || "pending_review").toLowerCase();
    title.textContent = listingTitle;
    existingPanel.dataset.listingId = String(listing?.id || "");
    heading.textContent = success ? "Your item has been submitted" : "You already have an active listing";

    if (listingStatus === "approved") {
      state.textContent = "Live on the JulaDirect marketplace";
      note.textContent = "Your item is available to buyers. Once it sells, or you withdraw it before an order is placed, you can list another personal item.";
      link.hidden = false;
      link.href = "product.html?id=" + encodeURIComponent(listing.id);
      link.textContent = "View your live listing";
    } else if (listingStatus === "suspended") {
      state.textContent = "This listing is temporarily suspended";
      note.textContent = "Contact JulaDirect support about this listing before submitting another personal item.";
      link.hidden = true;
      link.removeAttribute("href");
    } else {
      state.textContent = success ? "Pending marketplace review" : "Pending marketplace review";
      note.textContent = "Your item stays hidden from public shoppers until approved. You can withdraw it while it has no order history, then submit another personal item.";
      link.hidden = true;
      link.removeAttribute("href");
    }
    const withdrawButton = $("quickSellWithdraw");
    if (withdrawButton) withdrawButton.hidden = !listing?.id;
    const withdrawStatus = $("quickSellWithdrawStatus");
    if (withdrawStatus) withdrawStatus.textContent = "";
    if (success) setStatus("Submission complete. Your Quick Sell listing is awaiting marketplace review.", "success");
  }

  $("quickSellWithdraw")?.addEventListener("click", async () => {
    const listingId = existingPanel?.dataset.listingId;
    if (!listingId) {
      setStatus("The listing ID could not be verified. Reload this page and try again.", "error");
      return;
    }
    if (!window.confirm("Withdraw this Quick Sell item? It will no longer appear in the marketplace. You can create another personal listing afterward.")) return;

    const button = $("quickSellWithdraw");
    const note = $("quickSellWithdrawStatus");
    const client = window.GamBasketAuth?.getClient?.() || window.supabaseClient;
    if (!client) {
      if (note) note.textContent = "The listing service is unavailable. Reload this page and try again.";
      return;
    }
    button.disabled = true;
    button.textContent = "Withdrawing…";
    if (note) note.textContent = "Checking the listing and its order history…";
    try {
      const { error } = await client.rpc("juladirect_withdraw_quick_sell_listing", {
        p_product_id: listingId
      });
      if (error) throw error;
      existingPanel.hidden = true;
      existingPanel.dataset.listingId = "";
      form.hidden = false;
      form.reset();
      await renderAttributes();
      updateCommissionEstimate();
      setStatus("Listing withdrawn. You can now submit another personal item.", "success");
      photoPicker.value = "";
    } catch (error) {
      if (note) note.textContent = error?.message || "This listing could not be withdrawn. Contact JulaDirect support for help.";
    } finally {
      button.disabled = false;
      button.textContent = "Withdraw this listing";
    }
  });

  async function renderAttributes(values = {}) {
    const helper = window.GamBasketProductAttributes;
    if (helper) await helper.render(attributesContainer, $("quickSellCategory").value, values);
  }

  async function optimizePhoto(file, index) {
    if (!ALLOWED_TYPES.has(String(file.type || "").toLowerCase())) {
      throw new Error("Photo " + (index + 1) + " must be a JPG, PNG or WebP image.");
    }
    if (!file.size || file.size > MAX_SOURCE_BYTES) {
      throw new Error("Each original photo must be 15 MB or smaller.");
    }
    if (typeof createImageBitmap !== "function") {
      throw new Error("This browser cannot optimize product photos. Please use an updated browser.");
    }

    let bitmap;
    try {
      bitmap = await createImageBitmap(file);
      const maxDimension = 1600;
      const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d", { alpha: true });
      if (!context) throw new Error("Photo optimization is unavailable in this browser.");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

      const makeBlob = quality => new Promise(resolve => canvas.toBlob(resolve, "image/webp", quality));
      let blob = await makeBlob(0.82);
      if (!blob) throw new Error("Photo " + (index + 1) + " could not be optimized.");
      for (const quality of [0.74, 0.66, 0.58]) {
        if (blob.size <= 1.8 * 1024 * 1024) break;
        blob = await makeBlob(quality);
        if (!blob) throw new Error("Photo " + (index + 1) + " could not be optimized.");
      }
      if (!blob.size || blob.size > MAX_OPTIMIZED_BYTES) {
        throw new Error("Photo " + (index + 1) + " is still too large after compression. Choose a smaller image.");
      }
      const mime = ALLOWED_TYPES.has(blob.type) ? blob.type : "image/webp";
      const extension = mime === "image/png" ? "png" : mime === "image/jpeg" ? "jpg" : "webp";
      return new File([blob], "quick-sell-" + (index + 1) + "." + extension, {
        type: mime,
        lastModified: Date.now()
      });
    } finally {
      bitmap?.close?.();
    }
  }

  async function loadSessionAndCurrentListing() {
    const auth = window.GamBasketAuth;
    if (!auth) throw new Error("The JulaDirect sign-in service is unavailable. Reload this page.");
    await auth.ready?.();
    currentUser = await auth.getUser();
    if (!currentUser) {
      window.location.href = "login.html?redirect=" + encodeURIComponent("quick-sell.html");
      return;
    }

    const client = auth.getClient?.() || window.supabaseClient;
    if (!client) throw new Error("JulaDirect could not connect to your account.");
    const { data, error } = await client.from("products")
      .select("id,title,status,price,main_image,created_at,stock")
      .eq("seller_id", currentUser.id)
      .eq("is_quick_sell", true)
      .in("status", ["pending_review", "approved", "suspended"])
      .gt("stock", 0)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error("Your current Quick Sell listing could not be checked. Reload the page and try again.");
    if (data) renderActiveListing(data);
    else form.hidden = false;
  }

  $("quickSellCategory")?.addEventListener("change", () => {
    renderAttributes().catch(error => setStatus(error.message || "Product details could not be loaded.", "error"));
  });
  $("quickSellPrice")?.addEventListener("input", updateCommissionEstimate);

  photoPicker?.addEventListener("change", () => {
    const files = Array.from(photoPicker.files || []);
    if (files.length > MAX_IMAGES) {
      photoPicker.value = "";
      setStatus("Choose no more than eight photos.", "error");
      return;
    }
    if (files.some(file => !ALLOWED_TYPES.has(String(file.type || "").toLowerCase()) || file.size > MAX_SOURCE_BYTES)) {
      photoPicker.value = "";
      setStatus("Use JPG, PNG or WebP photos, up to 15 MB each before compression.", "error");
      return;
    }
    setStatus(files.length + " photo" + (files.length === 1 ? "" : "s") + " selected. They will be optimized before upload.", "info");
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (submitButton.disabled) return;
    if (!form.reportValidity()) return;

    const files = Array.from(photoPicker?.files || []);
    if (!files.length || files.length > MAX_IMAGES) {
      setStatus("Add between one and eight product photos.", "error");
      photoPicker?.focus();
      return;
    }

    const name = $("quickSellName").value.trim();
    const price = Number($("quickSellPrice").value);
    const description = $("quickSellDescription").value.trim();
    const category = window.GamBasketProductAttributes?.canonicalCategory($("quickSellCategory").value) || $("quickSellCategory").value;
    const condition = $("quickSellCondition").value;
    const location = $("quickSellLocation").value.trim();
    if (!name || !Number.isFinite(price) || price <= 0 || price > 1000000000 || !description || !location) {
      form.reportValidity();
      return;
    }

    let attributes = {};
    try {
      attributes = window.GamBasketProductAttributes?.read(attributesContainer) || {};
    } catch (error) {
      setStatus(error.message || "Check the additional product details.", "error");
      return;
    }

    const auth = window.GamBasketAuth;
    const config = window.GAMBASKET_CONFIG || {};
    let session;
    try {
      await auth.ready?.();
      session = await auth.getSession();
    } catch {
      setStatus("Your sign-in session could not be refreshed. Sign in again and retry.", "error");
      return;
    }
    if (!session?.access_token || !config.SUPABASE_PUBLISHABLE_KEY) {
      window.location.href = "login.html?redirect=" + encodeURIComponent("quick-sell.html");
      return;
    }

    submitButton.disabled = true;
    const originalLabel = submitButton.textContent;
    submitButton.textContent = "Preparing photos…";
    try {
      const body = new FormData();
      body.append("listing", JSON.stringify({
        title: name,
        price,
        description,
        category_id: category,
        condition,
        location,
        attributes,
        seller_handover_method: handoverRadios.find(input => input.checked)?.value || "station_dropoff",
        seller_handover_station_id: handoverSelect.value || null
      }));

      for (let index = 0; index < files.length; index++) {
        setStatus("Optimizing photo " + (index + 1) + " of " + files.length + "…", "info");
        body.append("photos", await optimizePhoto(files[index], index));
      }

      submitButton.textContent = "Submitting for review…";
      setStatus("Uploading your photos and submitting your item for marketplace review…", "info");
      const response = await fetch(window.location.origin + "/api/quick-sell/submit", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + session.access_token,
          apikey: config.SUPABASE_PUBLISHABLE_KEY
        },
        body,
        credentials: "same-origin"
      });

      let result = null;
      try { result = await response.json(); } catch {}
      if (!response.ok) {
        if (response.status === 409 || result?.code === "active_quick_sell_exists") {
          if (result?.listing) renderActiveListing(result.listing);
          else await loadSessionAndCurrentListing();
        }
        throw new Error(result?.error || "Your item could not be submitted. Please try again.");
      }

      const listing = result?.listing || {};
      renderActiveListing({
        id: listing.id,
        title: name,
        status: listing.status || "pending_review",
        stock: 1
      }, true);
    } catch (error) {
      setStatus(error?.message || "Your item could not be submitted. Please try again.", "error");
    } finally {
      submitButton.disabled = false;
      submitButton.textContent = originalLabel;
    }
  });

  updateCommissionEstimate();
  renderAttributes().catch(error => setStatus(error.message || "Product details could not be loaded.", "error"));
  loadSessionAndCurrentListing().catch(error => {
    setStatus(error.message || "Quick Sell could not be loaded. Refresh the page.", "error");
    form.hidden = true;
  });
})();