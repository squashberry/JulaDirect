import { resolveSupportedAddress } from '../delivery/address-coverage.mjs';

(() => {
  'use strict';

  const SEARCH_URL = 'https://photon.komoot.io/api/';
  const BBOX = '-16.88,13.15,-16.52,13.55';
  const COORDINATE_KEY = 'jd-ck-coordinates';
  const $ = id => document.getElementById(id);
  let timer = null;
  let controller = null;
  let activeResults = [];
  let selected = null;

  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  function formatFeature(feature) {
    const p = feature.properties || {};
    const street = [p.housenumber, p.street].filter(Boolean).join(' ');
    return [...new Set([street, p.name, p.suburb, p.city || p.village || p.town].filter(Boolean))].join(', ');
  }

  function style() {
    if (document.getElementById('jd-address-autocomplete-style')) return;
    const node = document.createElement('style');
    node.id = 'jd-address-autocomplete-style';
    node.textContent = `
      .jd-address-search-wrap{position:relative;grid-column:1/-1}
      .jd-address-search-wrap label{display:block;margin-bottom:7px;font-weight:650}
      .jd-address-search-wrap input{width:100%;min-height:46px;padding:12px 14px;border:1px solid var(--border,#d7deea);border-radius:10px;background:var(--surface,#fff);color:var(--text,#14213d);font:inherit}
      .jd-address-search-wrap input:focus{outline:2px solid rgba(37,99,235,.22);border-color:#2563eb}
      .jd-address-search-help{display:block;margin-top:6px;color:var(--text-secondary,#64748b);font-size:12px}
      .jd-address-results{position:absolute;z-index:1000;top:100%;left:0;right:0;max-height:280px;overflow:auto;background:var(--surface,#fff);border:1px solid var(--border,#d7deea);border-radius:12px;box-shadow:0 12px 30px rgba(15,23,42,.14);margin-top:5px}
      .jd-address-result{display:block;width:100%;padding:11px 13px;text-align:left;border:0;border-bottom:1px solid var(--border,#edf0f5);background:transparent;color:var(--text,#14213d);font:inherit;cursor:pointer}
      .jd-address-result:last-child{border-bottom:0}.jd-address-result:hover,.jd-address-result:focus{background:rgba(37,99,235,.07);outline:0}
      .jd-address-result small{display:block;margin-top:3px;color:var(--text-secondary,#64748b);font-size:11px}
      .jd-address-status{font-size:12px;color:var(--text-secondary,#64748b);padding:10px 12px}
      @media(prefers-reduced-motion:reduce){.jd-address-results{scroll-behavior:auto}}
    `;
    document.head.appendChild(node);
  }

  function setStatus(box, message) {
    box.innerHTML = '<div class="jd-address-status">' + escapeHTML(message) + '</div>';
    box.hidden = !message;
    const input = box.parentElement?.querySelector('input[aria-autocomplete=\"list\"]');
    if (input) input.setAttribute('aria-expanded', String(Boolean(message)));
  }

  function renderResults(box, features) {
    activeResults = features;
    if (!features.length) {
      setStatus(box, 'No matching address in JulaDirect’s supported delivery areas. Try a nearby street, landmark or town.');
      return;
    }
    box.innerHTML = features.map((feature, index) => {
      const label = formatFeature(feature) || 'Unnamed place';
      const match = resolveSupportedAddress(feature);
      return '<button type="button" class="jd-address-result" data-result="' + index + '">' +
        '<span>' + escapeHTML(label) + '</span><small>' + escapeHTML(match.area + ' · ' + match.region) + '</small></button>';
    }).join('');
    box.hidden = false;
  }

  async function search(query, box) {
    if (controller) controller.abort();
    controller = new AbortController();
    setStatus(box, 'Searching supported delivery areas…');
    const url = new URL(SEARCH_URL);
    url.searchParams.set('q', query + ', The Gambia');
    url.searchParams.set('limit', '12');
    url.searchParams.set('lang', 'en');
    url.searchParams.set('bbox', BBOX);
    try {
      const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error('Address search is temporarily unavailable.');
      const data = await response.json();
      const features = (data.features || [])
        .map(feature => ({ feature, coverage: resolveSupportedAddress(feature) }))
        .filter(item => item.coverage)
        .map(item => item.feature);
      renderResults(box, features);
    } catch (error) {
      if (error.name !== 'AbortError') setStatus(box, "Address search is unavailable right now. Please try another street, landmark or town within JulaDirect's supported delivery areas.");
    }
  }

  function init() {
    const address = $('address');
    const region = $('region');
    const area = $('area');
    if (!address || !region || !area || document.getElementById('jdAddressSearch')) return;
    style();

    const wrap = document.createElement('div');
    wrap.className = 'jd-address-search-wrap';
    wrap.innerHTML = `
      <label for="jdAddressSearch">Find your delivery location</label>
      <input id="jdAddressSearch" type="search" autocomplete="off" placeholder="Search street, landmark, junction or town" aria-autocomplete="list" aria-expanded="false">
      <small class="jd-address-search-help">Choose a matching result to fill your delivery area automatically. Only supported JulaDirect areas are accepted.</small>
      <div class="jd-address-results" role="listbox" hidden></div>
    `;
    const addressGrid = address.closest('.field');
    const grid = addressGrid?.parentElement;
    if (grid) grid.insertBefore(wrap, addressGrid);
    else address.parentElement?.before(wrap);

    const input = $('jdAddressSearch');
    const box = wrap.querySelector('.jd-address-results');

    input.addEventListener('input', () => {
      selected = null;
      try { localStorage.removeItem(COORDINATE_KEY); } catch {}
      document.dispatchEvent(new CustomEvent('jd:delivery-location-cleared'));
      input.setAttribute('aria-expanded', 'false');
      clearTimeout(timer);
      const query = input.value.trim();
      if (query.length < 3) {
        input.setAttribute('aria-expanded', 'false');
        box.hidden = true;
        box.innerHTML = '';
        return;
      }
      timer = setTimeout(() => search(query, box), 350);
    });

    box.addEventListener('click', event => {
      const button = event.target.closest('[data-result]');
      if (!button) return;
      const feature = activeResults[Number(button.dataset.result)];
      const match = resolveSupportedAddress(feature);
      if (!match) return;
      selected = { ...match, label: formatFeature(feature) };
      input.value = selected.label;
      const saved = { ...selected, provider: 'Photon / OpenStreetMap', selectedAt: new Date().toISOString() };
      try { localStorage.setItem(COORDINATE_KEY, JSON.stringify(saved)); } catch {}
      region.value = match.region;
      region.dispatchEvent(new Event('change', { bubbles: true }));
      area.value = match.area;
      area.dispatchEvent(new Event('change', { bubbles: true }));
      address.value = selected.label;
      address.dispatchEvent(new Event('input', { bubbles: true }));
      document.dispatchEvent(new CustomEvent('jd:delivery-location-selected'));
      box.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      const help = wrap.querySelector('.jd-address-search-help');
      help.textContent = 'Location selected: ' + match.area + '. Add your house number or delivery details in the address field below.';
    });

    input.addEventListener('keydown', event => {
      if (event.key === 'Escape') { box.hidden = true; input.setAttribute('aria-expanded', 'false'); }
      if (event.key === 'Enter' && input.value.trim().length >= 3) {
        event.preventDefault();
        const first = box.querySelector('[data-result]');
        if (!box.hidden && first) first.click();
      }
    });
    document.addEventListener('click', event => {
      if (!wrap.contains(event.target)) { box.hidden = true; input.setAttribute('aria-expanded', 'false'); }
    });

    try {
      const saved = JSON.parse(localStorage.getItem(COORDINATE_KEY) || 'null');
      if (saved?.label && saved?.area && saved?.region) input.value = saved.label;
    } catch {}
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
