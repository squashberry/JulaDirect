/**
 * JulaDirect distance estimator for the six areas currently offered at checkout.
 * This is an estimate between locality centres, not turn-by-turn navigation.
 * Do not add an area here until checkout and operations officially support it.
 */
const DEFAULT_ROAD_FACTOR = 1.28;
const EARTH_RADIUS_METERS = 6371008.8;

export const SUPPORTED_AREAS = Object.freeze({
  banjul: { name: 'Banjul', region: 'Greater Banjul Area', lat: 13.4549, lng: -16.5790 },
  serrekunda: { name: 'Serrekunda', region: 'Greater Banjul Area', lat: 13.4383, lng: -16.6780 },
  bakau: { name: 'Bakau', region: 'Greater Banjul Area', lat: 13.4890, lng: -16.6810 },
  kololi: { name: 'Kololi', region: 'Greater Banjul Area', lat: 13.4470, lng: -16.7170 },
  fajara: { name: 'Fajara', region: 'Greater Banjul Area', lat: 13.4770, lng: -16.6860 },
  brikama: { name: 'Brikama', region: 'West Coast Region', lat: 13.2710, lng: -16.6490 }
});

const ALIASES = Object.freeze({
  serekunda: 'serrekunda',
  'sere kunda': 'serrekunda'
});

function normalize(value) {
  return String(value ?? '').trim().toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ');
}

function resolveArea(value) {
  const normalized = normalize(value);
  const id = ALIASES[normalized] || normalized.replace(/\s+/g, '_');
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
 * @param {string} fromArea Supported origin area name or key.
 * @param {string} toArea Supported destination area name or key.
 * @param {{roadFactor?:number, routeOverridesKm?:Record<string,number>}} options
 */
export function estimateGambiaDistance(fromArea, toArea, options = {}) {
  const from = resolveArea(fromArea);
  const to = resolveArea(toArea);
  if (from.id === to.id) {
    return { from: from.name, to: to.name, distanceKm: 0, distanceMeters: 0, method: 'same-supported-area' };
  }

  const routeKey = [from.id, to.id].sort().join(':');
  const overrideKm = options.routeOverridesKm?.[routeKey];
  if (overrideKm !== undefined) {
    if (!Number.isFinite(overrideKm) || overrideKm < 0) throw new Error('INVALID_ROUTE_OVERRIDE');
    return {
      from: from.name, to: to.name,
      distanceKm: Math.round(overrideKm * 10) / 10,
      distanceMeters: Math.round(overrideKm * 1000),
      method: 'configured-area-route'
    };
  }

  const factor = options.roadFactor ?? DEFAULT_ROAD_FACTOR;
  if (!Number.isFinite(factor) || factor < 1 || factor > 2.5) throw new Error('INVALID_ROAD_FACTOR');
  const estimatedRoadMeters = haversineMeters(from, to) * factor;
  return {
    from: from.name, to: to.name,
    distanceKm: Math.round(estimatedRoadMeters / 100) / 10,
    distanceMeters: Math.round(estimatedRoadMeters / 100) * 100,
    method: 'estimated-from-supported-area-centres'
  };
}

export function listSupportedDeliveryAreas() {
  return Object.entries(SUPPORTED_AREAS).map(([id, area]) => ({
    id, name: area.name, region: area.region
  }));
}
