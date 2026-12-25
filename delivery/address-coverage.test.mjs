import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSupportedAddress } from './address-coverage.mjs';

const feature = (coordinates, properties = {}) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates },
  properties: { country: 'The Gambia', ...properties }
});

test('resolves an explicitly named supported locality', () => {
  const result = resolveSupportedAddress(feature([-16.674, 13.444], { suburb: 'Westfield' }));
  assert.equal(result.area, 'Westfield');
  assert.equal(result.region, 'Kanifing Municipality');
});

test('accepts a supported locality alias', () => {
  const result = resolveSupportedAddress(feature([-16.68, 13.438], { city: 'Serekunda' }));
  assert.equal(result.area, 'Serrekunda');
});

test('rejects locations outside the Greater Banjul search boundary', () => {
  assert.equal(resolveSupportedAddress(feature([-16.1, 13.4], { city: 'Brikama' })), null);
});

test('does not guess a locality from nearby coordinates', () => {
  assert.equal(resolveSupportedAddress(feature([-16.674, 13.444], { suburb: 'Unlisted settlement' })), null);
});

test('rejects geocoder results without a Gambian country label', () => {
  assert.equal(resolveSupportedAddress(feature([-16.674, 13.444], { suburb: 'Westfield', country: 'Senegal' })), null);
});
