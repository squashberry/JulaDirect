import test from 'node:test';
import assert from 'node:assert/strict';
import {
  estimateGambiaDistance,
  listSupportedDeliveryAreas
} from './gambia-distance.mjs';

test('only the six currently enabled checkout areas are supported', () => {
  assert.deepEqual(
    listSupportedDeliveryAreas().map(area => area.name).sort(),
    ['Bakau', 'Banjul', 'Brikama', 'Fajara', 'Kololi', 'Serrekunda'].sort()
  );
});

test('same-area distance is zero', () => {
  assert.equal(estimateGambiaDistance('Serrekunda', 'Serrekunda').distanceMeters, 0);
});

test('Serrekunda spelling alias resolves to the supported area', () => {
  assert.equal(
    estimateGambiaDistance('Serekunda', 'Bakau').from,
    'Serrekunda'
  );
});

test('different supported areas produce a positive estimated road distance', () => {
  const result = estimateGambiaDistance('Banjul', 'Brikama');
  assert.ok(result.distanceMeters > 0);
  assert.equal(result.method, 'estimated-from-supported-area-centres');
});

test('unsupported areas are rejected rather than guessed', () => {
  assert.throws(
    () => estimateGambiaDistance('Kotu', 'Serrekunda'),
    /UNSUPPORTED_DELIVERY_AREA/
  );
});

test('configured route overrides are symmetric and validated', () => {
  const result = estimateGambiaDistance('Banjul', 'Brikama', {
    routeOverridesKm: { 'banjul:brikama': 30.5 }
  });
  assert.equal(result.distanceKm, 30.5);
  assert.equal(result.distanceMeters, 30500);
  assert.throws(
    () => estimateGambiaDistance('Banjul', 'Brikama', {
      routeOverridesKm: { 'banjul:brikama': -1 }
    }),
    /INVALID_ROUTE_OVERRIDE/
  );
});
