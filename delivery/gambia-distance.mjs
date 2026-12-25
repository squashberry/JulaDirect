/**
 * JulaDirect delivery distance estimator.
 *
 * Distances are estimates between named locality reference points, NOT
 * turn-by-turn road distances or doorstep measurements. The road factor is a
 * configurable planning approximation. Use routeOverridesKm for routes whose
 * known road distance has been checked operationally.
 *
 * Only the localities in SUPPORTED_AREAS are serviceable. Unknown places fail
 * closed; the estimator never guesses a nearby supported town.
 */
const DEFAULT_ROAD_FACTOR = 1.25;
const EARTH_RADIUS_METERS = 6371008.8;

const area = (name, localGovernmentArea, district, lat, lng, aliases = []) => ({
  name, localGovernmentArea, district, lat, lng, aliases
});

export const SUPPORTED_AREAS = Object.freeze({
  // Banjul City
  banjul: area('Banjul', 'Banjul City', 'Banjul', 13.4549, -16.5790, ['Banjul City']),

  // Kanifing Municipality (the urban Greater Banjul settlements)
  serrekunda: area('Serrekunda', 'Kanifing Municipality', 'Kanifing', 13.4380, -16.6800, ['Serekunda', 'Sere Kunda', 'Serre Kunda']),
  westfield: area('Westfield', 'Kanifing Municipality', 'Kanifing', 13.4440, -16.6740, ['West Field']),
  bakau: area('Bakau', 'Kanifing Municipality', 'Kanifing', 13.48056, -16.66972),
  fajara: area('Fajara', 'Kanifing Municipality', 'Kanifing', 13.4770, -16.6860),
  kotu: area('Kotu', 'Kanifing Municipality', 'Kanifing', 13.4660, -16.7040),
  kololi: area('Kololi', 'Kanifing Municipality', 'Kanifing', 13.4510, -16.7130),
  'cape point': area('Cape Point', 'Kanifing Municipality', 'Kanifing', 13.4890, -16.6670),
  kanifing: area('Kanifing', 'Kanifing Municipality', 'Kanifing', 13.4560, -16.6750),
  'manjai kunda': area('Manjai Kunda', 'Kanifing Municipality', 'Kanifing', 13.4550, -16.7040, ['Manjai']),
  'latrikunda sabiji': area('Latrikunda Sabiji', 'Kanifing Municipality', 'Kanifing', 13.4110, -16.6730, ['Latrikunda', 'Latri Kunda Sabiji']),
  tallinding: area('Tallinding', 'Kanifing Municipality', 'Kanifing', 13.4280, -16.6640, ['Talinding']),
  bundung: area('Bundung', 'Kanifing Municipality', 'Kanifing', 13.4240, -16.6770, ['Bundung Six Junction', 'Bundung Borehole']),
  bakoteh: area('Bakoteh', 'Kanifing Municipality', 'Kanifing', 13.4330, -16.6980),
  'dippa kunda': area('Dippa Kunda', 'Kanifing Municipality', 'Kanifing', 13.4430, -16.6850),
  'faji kunda': area('Faji Kunda', 'Kanifing Municipality', 'Kanifing', 13.4150, -16.6620, ['Fajikunda']),
  'old jeshwang': area('Old Jeshwang', 'Kanifing Municipality', 'Kanifing', 13.4560, -16.6590, ['Old Jeswang']),
  'new jeshwang': area('New Jeshwang', 'Kanifing Municipality', 'Kanifing', 13.4450, -16.6540, ['New Jeswang']),
  'ebo town': area('Ebo Town', 'Kanifing Municipality', 'Kanifing', 13.4380, -16.6500),

  // Brikama Local Government Area — Kombo North
  abuko: area('Abuko', 'Brikama Local Government Area', 'Kombo North', 13.3980, -16.6550),
  lamin: area('Lamin', 'Brikama Local Government Area', 'Kombo North', 13.3630, -16.6110),
  sukuta: area('Sukuta', 'Brikama Local Government Area', 'Kombo North', 13.4140, -16.7150),
  bijilo: area('Bijilo', 'Brikama Local Government Area', 'Kombo North', 13.4270, -16.7250),
  brusubi: area('Brusubi', 'Brikama Local Government Area', 'Kombo North', 13.41394, -16.73016),
  brufut: area('Brufut', 'Brikama Local Government Area', 'Kombo North', 13.3860, -16.7580),
  'old yundum': area('Old Yundum', 'Brikama Local Government Area', 'Kombo North', 13.3700, -16.6800),
  yundum: area('Yundum', 'Brikama Local Government Area', 'Kombo North', 13.3600, -16.7000),
  farato: area('Farato', 'Brikama Local Government Area', 'Kombo North', 13.3000, -16.6800),
  jambur: area('Jambur', 'Brikama Local Government Area', 'Kombo South', 13.3100, -16.7000),
  tanji: area('Tanji', 'Brikama Local Government Area', 'Kombo North', 13.3600, -16.7900),

  // Brikama Local Government Area — Kombo Central
  brikama: area('Brikama', 'Brikama Local Government Area', 'Kombo Central', 13.27216, -16.64939),
  busumbala: area('Busumbala', 'Brikama Local Government Area', 'Kombo North', 13.3650, -16.7350),

  // Brikama Local Government Area — Kombo South
  sanyang: area('Sanyang', 'Brikama Local Government Area', 'Kombo South', 13.3010, -16.7330),
  gunjur: area('Gunjur', 'Brikama Local Government Area', 'Kombo South', 13.1850, -16.7550),
  tujering: area('Tujering', 'Brikama Local Government Area', 'Kombo South', 13.2500, -16.7700),
  jambanjelly: area('Jambanjelly', 'Brikama Local Government Area', 'Kombo South', 13.3000, -16.7200)
});

const AREA_LOOKUP = new Map();
for (const [id, value] of Object.entries(SUPPORTED_AREAS)) {
  AREA_LOOKUP.set(id, id);
  AREA_LOOKUP.set(value.name.toLowerCase(), id);
  for (const alias of value.aliases) AREA_LOOKUP.set(alias.toLowerCase(), id);
}

function normalize(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[.,]/g, '')
    .replace(/\s+/g, ' ');
}

function resolveArea(value) {
  const normalized = normalize(value);
  const id = AREA_LOOKUP.get(normalized);
  if (!id) throw new Error('UNSUPPORTED_DELIVERY_AREA');
  return { id, ...SUPPORTED_AREAS[id] };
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
 * @param {string} fromArea Supported origin locality name or key.
 * @param {string} toArea Supported destination locality name or key.
 * @param {{roadFactor?:number, routeOverridesKm?:Record<string,number>}} options
 */
export function estimateGambiaDistance(fromArea, toArea, options = {}) {
  const from = resolveArea(fromArea);
  const to = resolveArea(toArea);

  if (from.id === to.id) {
    return {
      from: from.name, to: to.name,
      fromDistrict: from.district, toDistrict: to.district,
      distanceKm: 0, distanceMeters: 0,
      method: 'same-supported-locality',
      isEstimate: true
    };
  }

  const routeKey = [from.id, to.id].sort().join(':');
  const overrideKm = options.routeOverridesKm?.[routeKey];
  if (overrideKm !== undefined) {
    if (!Number.isFinite(overrideKm) || overrideKm <= 0) {
      throw new Error('INVALID_ROUTE_OVERRIDE');
    }
    return {
      from: from.name, to: to.name,
      fromDistrict: from.district, toDistrict: to.district,
      distanceKm: Math.round(overrideKm * 10) / 10,
      distanceMeters: Math.round(overrideKm * 100) * 100,
      method: 'configured-road-route',
      isEstimate: false
    };
  }

  const factor = options.roadFactor ?? DEFAULT_ROAD_FACTOR;
  if (!Number.isFinite(factor) || factor < 1 || factor > 2.5) {
    throw new Error('INVALID_ROAD_FACTOR');
  }

  const estimatedRoadMeters = haversineMeters(from, to) * factor;
  return {
    from: from.name, to: to.name,
    fromDistrict: from.district, toDistrict: to.district,
    distanceKm: Math.round(estimatedRoadMeters / 100) / 10,
    distanceMeters: Math.round(estimatedRoadMeters / 100) * 100,
    method: 'locality-centres-with-road-factor',
    isEstimate: true
  };
}

export function listSupportedDeliveryAreas() {
  return Object.entries(SUPPORTED_AREAS).map(([id, value]) => ({
    id,
    name: value.name,
    localGovernmentArea: value.localGovernmentArea,
    district: value.district
  }));
}
