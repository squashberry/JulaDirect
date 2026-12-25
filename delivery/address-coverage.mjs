import { SUPPORTED_AREAS } from './gambia-distance.mjs';

const EARTH_RADIUS_METERS = 6371008.8;
const MAX_LOCALITY_DISTANCE_METERS = 4500;

function normalize(value) {
  return String(value ?? '').trim().toLowerCase().replace(/[.,]/g, '').replace(/\\s+/g, ' ');
}

function distanceMeters(a, b) {
  const rad = n => n * Math.PI / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const lat1 = rad(a.lat);
  const lat2 = rad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(h));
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
 * Resolve a geocoder feature only when it is in the supported Greater Banjul
 * service area. It uses explicit locality labels first, then a conservative
 * 4.5 km proximity check against supported locality reference points.
 */
export function resolveSupportedAddress(feature) {
  const p = feature?.properties || {};
  const coordinates = feature?.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  const [lng, lat] = coordinates.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 13.15 || lat > 13.55 || lng < -16.88 || lng > -16.52) return null;
  if (p.country && !/gambia/i.test(p.country)) return null;

  const localityValues = [p.city, p.suburb, p.village, p.town, p.district, p.county, p.name].filter(Boolean);
  let id = null;
  for (const value of localityValues) {
    id = aliases.get(normalize(value));
    if (id) break;
  }

  let nearestDistance = Infinity;
  if (!id) {
    for (const [candidateId, area] of Object.entries(SUPPORTED_AREAS)) {
      const d = distanceMeters({ lat, lng }, area);
      if (d < nearestDistance) {
        nearestDistance = d;
        id = candidateId;
      }
    }
    if (nearestDistance > MAX_LOCALITY_DISTANCE_METERS) return null;
  }

  const area = SUPPORTED_AREAS[id];
  return {
    id,
    area: area.name,
    region: areaGroup(area),
    lat,
    lng,
    localityDistanceMeters: Number.isFinite(nearestDistance) ? Math.round(nearestDistance) : null
  };
}
