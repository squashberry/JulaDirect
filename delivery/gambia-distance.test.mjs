import test from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateGambiaDistance,
  listSupportedDeliveryAreas
} from './gambia-distance.mjs';

test('the service catalogue covers Banjul, Kanifing and supported Kombo districts', () => {
  const areas = listSupportedDeliveryAreas();
  assert.ok(areas.length >= 30);
  assert.ok(areas.some(area => area.name === 'Banjul' && area.district === 'Banjul'));
  assert.ok(areas.some(area => area.name === 'Serrekunda' && area.localGovernmentArea === 'Kanifing Municipality'));
  assert.ok(areas.some(area => area.name === 'Brikama' && area.district === 'Kombo Central'));
  assert.ok(areas.some(area => area.name === 'Gunjur' && area.district === 'Kombo South'));
});

test('Westfield is a supported Kanifing locality', () => {
  const result = estimateGambiaDistance('Banjul', 'Westfield');
  assert.ok(result.distanceMeters > 0);
  assert.equal(result.to, 'Westfield');
  assert.equal(result.toDistrict, 'Kanifing');
});

test('same-locality distance is zero', () => {
  assert.equal(estimateGambiaDistance('Serrekunda', 'Serrekunda').distanceMeters, 0);
});

test('common spelling aliases resolve', () => {
  assert.equal(estimateGambiaDistance('Serekunda', 'Bakau').from, 'Serrekunda');
  assert.equal(estimateGambiaDistance('Talinding', 'Bakoteh').from, 'Tallinding');
});

test('different supported localities produce a positive estimate with district metadata', () => {
  const result = estimateGambiaDistance('Banjul', 'Brikama');
  assert.ok(result.distanceMeters > 0);
  assert.equal(result.method, 'locality-centres-with-road-factor');
  assert.equal(result.fromDistrict, 'Banjul');
  assert.equal(result.toDistrict, 'Kombo Central');
  assert.equal(result.isEstimate, true);
});

test('unsupported places are rejected rather than assigned an invented distance', () => {
  assert.throws(() => estimateGambiaDistance('Farafenni', 'Serrekunda'), /UNSUPPORTED_DELIVERY_AREA/);
  assert.throws(() => estimateGambiaDistance('Kotu', 'Farafenni'), /UNSUPPORTED_DELIVERY_AREA/);
});

test('configured route overrides are symmetric and validated', () => {
  const result = estimateGambiaDistance('Banjul', 'Brikama', {
    routeOverridesKm: { 'banjul:brikama': 30.5 }
  });
  assert.equal(result.distanceKm, 30.5);
  assert.equal(result.distanceMeters, 30500);
  assert.equal(result.method, 'configured-road-route');
  assert.equal(result.isEstimate, false);
  assert.throws(() => estimateGambiaDistance('Banjul', 'Brikama', {
    routeOverridesKm: { 'banjul:brikama': -1 }
  }), /INVALID_ROUTE_OVERRIDE/);
});

test('invalid road factors are rejected', () => {
  assert.throws(() => estimateGambiaDistance('Banjul', 'Brikama', { roadFactor: 0.5 }), /INVALID_ROAD_FACTOR/);
});
