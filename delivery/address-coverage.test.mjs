import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSupportedAddress } from './address-coverage.mjs';

const feature = (name, coordinates, extra = {}) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates },
  properties: { name, country: 'The Gambia', ...extra }
});

test('resolves named supported localities and their checkout area', () => {
  const result = resolveSupportedAddress(feature('Westfield', [-16.674, 13.444]));
  assert.equal(result.area, 'Westfield');
  assert.equal(result.region, 'Kanifing Municipality');
});

test('accepts a supported locality alias', () => {
  const result = resolveSupportedAddress(feature('Serekunda', [-16.68, 13.438]));
  assert.equal(result.area, 'Serrekunda');
});

test('rejects places outside the supported bounding area', () => {
  assert.equal(resolveSupportedAddress(feature('Far town', [-16.1, 13.4])), null);
});

test('rejects a location too far from every supported locality', () => {
  assert.equal(resolveSupportedAddress(feature('Unmapped place', [-16.80, 13.20])), null);
});

test('rejects non-Gambian geocoder results', () => {
  assert.equal(resolveSupportedAddress(feature('Place', [-16.674, 13.444], { country: 'Senegal' })), null);
});
