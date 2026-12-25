/**
 * JulaDirect delivery distance estimator for SUPPORTED Gambian areas only.
 *
 * This is an area-to-area estimate, not turn-by-turn navigation. Each entry
 * below is an area JulaDirect has explicitly chosen to support. Unknown areas
 * are rejected instead of silently guessed.
 *
 * Distances are estimates derived from locality-centre coordinates and a
 * configurable road-distance multiplier. Add a curated override for known
 * routes where the normal estimate is unsuitable (e.g. river crossings).
 */

const DEFAULT_ROAD_FACTOR = 1.28;
const EARTH_RADIUS_METERS = 6371008.8;

export const SUPPORTED_AREAS = Object.freeze({
  banjul: { name: 'Banjul', lat: 13.4549, lng: -16.5790 },
  serrekunda: { name: 'Serrekunda', lat: 13.4383, lng: -16.6780 },
  westfield: { name: 'Westfield', lat: 13.4457, lng: -16.6788 },
  bakau: { name: 'Bakau', lat: 13.4890, lng: -16.6810 },
  fajara: { name: 'Fajara', lat: 13.4770, lng: -16.6860 },
  kotu: { name: 'Kotu', lat: 13.4590, lng: -16.7060 },
  kololi: { name: 'Kololi', lat: 13.4470, lng: -16.7170 },
  bijilo: { name: 'Bijilo', lat: 13.4260, lng: -16.7240 },
  brusubi: { name: 'Brusubi', lat: 13.4070, lng: -16.7310 },
  sukuta: { name: 'Sukuta', lat: 13.4100, lng: -16.6810 },
  brufut: { name: 'Brufut', lat: 13.3810, lng: -16.7540 },
  tanji: { name: 'Tanji', lat: 13.3660, lng: -16.7940 },
  sanyang: { name: 'Sanyang', lat: 13.2670, lng: -16.7610 },
  gunjur: { name: 'Gunjur', lat: 13.2010, lng: -16.7330 },
  brikama: { name: 'Brikama', lat: 13.2710, lng: -16.6490 },
  farato: { name: 'Farato', lat: 13.3100, lng: -16.6740 },
  busumbala: { name: 'Busumbala', lat: 13.2870, lng: -16.6160 },
  lamin: { name: 'Lamin', lat: 13.3650, lng: -16.6300 },
  abuko: { name: 'Abuko', lat: 13.4050, lng: -16.6600 },
  old_yundum: { name: 'Old Yundum', lat: 13.3610, lng: -16.6770 },
  kerr_serign: { name: 'Kerr Serign', lat: 13.4430, lng: -16.7200 },
  manjai: { name: 'Manjai', lat: 13.4380, lng: -16.6890 },
  latrikunda: { name: 'Latrikunda', lat: 13.4340, lng: -16.6690 },
  kanifing: { name: 'Kanifing', lat: 13.4510, lng: -16.6670 },
  tallainding: { name: 'Tallinding', lat: 13.4240, lng: -16.6600 },
  kunkujang: { name: 'Kunkujang', lat: 13.3190, lng: -16.6480 }
});

const ALIASES = Object.freeze({
  serekunda: 'serrekunda',
  'sere kunda': 'serrekunda',
  'west field': 'westfield',
  'old yundum': 'old_yundum',
  'kerr serign': 'kerr_serign',
  tallinding: 'tallainding'
});

function normalize(value) {
  return String(value ?? '').trim().toLowerCase().replace(/[.,]/g, '').replace(/\\s+/g, ' ');
}

function resolveArea(value) {
  const normalized = normalize(value);
  const id = ALIASES[normalized] || normalized.replace(/\\s+/g, '_');
  const area = SUPPORTED_AREAS[id];
  if (!area) throw new Error('UNSUPPORTED_DELIVERY_AREA');
  return { id, ...area };
}

function haversineMeters(a, b) {
  const rad = value => value * Math.PI / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const lat1 = rad(a.lat);
  const lat2 = rad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(h));
}

/**
 * Estimate distance between two supported JulaDirect delivery areas.
 *
 * @param {string} fromArea Supported origin area key or name.
 * @param {string} toArea Supported destination area key or name.
 * @param {{roadFactor?:number, routeOverridesKm?:Record<string,number>}} options
 */
export function estimateGambiaDistance(fromArea, toArea, options = {}) {
  const from = resolveArea(fromArea);
  const to = resolveArea(toArea);
  const routeKey = [from.id, to.id].sort().join(':');
  const reverseKey = [to.id, from.id].sort().join(':');
  const overrides = options.routeOverridesKm || {};
  const overrideKm = overrides[routeKey] ?? overrides[reverseKey];

  if (overrideKm !== undefined) {
    if (!Number.isFinite(overrideKm) || overrideKm < 0) {
      throw new Error('INVALID_ROUTE_OVERRIDE');
    }
    return {
      from: from.name,
      to: to.name,
      distanceKm: Math.round(overrideKm * 10) / 10,
      distanceMeters: Math.round(overrideKm * 1000),
      method: 'configured-area-route'
    };
  }

  const factor = options.roadFactor ?? DEFAULT_ROAD_FACTOR;
  if (!Number.isFinite(factor) || factor < 1 || factor > 2.5) {
    throw new Error('INVALID_ROAD_FACTOR');
  }

  const straightLineMeters = haversineMeters(from, to);
  const estimatedRoadMeters = straightLineMeters * factor;

  return {
    from: from.name,
    to: to.name,
    distanceKm: Math.round(estimatedRoadMeters / 100) / 10,
    distanceMeters: Math.round(estimatedRoadMeters / 100) * 100,
    method: 'estimated-from-supported-area-centres'
  };
}

/** Return the supported areas for checkout/admin location selectors. */
export function listSupportedDeliveryAreas() {
  return Object.entries(SUPPORTED_AREAS).map(([id, area]) => ({
    id,
    name: area.name
  }));
}
