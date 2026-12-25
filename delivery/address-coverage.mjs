import { SUPPORTED_AREAS } from './gambia-distance.mjs';

function normalize(value) {
  return String(value ?? '').trim().toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ');
}

const aliases = new Map();
for (const [id, area] of Object.entries(SUPPORTED_AREAS)) {
  aliases.set(normalize(id), id);
  aliases.set(normalize(area.name), id);
  for (const alias of area.aliases || []) aliases.set(normalize(alias), id);
}

function areaGroup(area) {
  if (area.localGovernmentArea === 'Banjul City') return 'Banjul City';
  if (area.localGovernmentArea === 'Kanifing Municipality') return 'Kanifing Municipality';
  return area.district;
}

/**
 * Only accepts geocoder features that explicitly identify a supported
 * locality. It deliberately does not guess from nearest-town distance.
 */
export function resolveSupportedAddress(feature) {
  const p = feature?.properties || {};
  const coordinates = feature?.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  const [lng, lat] = coordinates.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 13.15 || lat > 13.55 || lng < -16.88 || lng > -16.52) return null;
  if (!/gambia/i.test(String(p.country || ''))) return null;

  const localityValues = [p.city, p.suburb, p.village, p.town, p.district, p.county].filter(Boolean);
  let id = null;
  for (const value of localityValues) {
    id = aliases.get(normalize(value));
    if (id) break;
  }
  if (!id) return null;

  const area = SUPPORTED_AREAS[id];
  return {
    id,
    area: area.name,
    region: areaGroup(area),
    lat,
    lng
  };
}
