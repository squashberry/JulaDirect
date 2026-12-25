// Distance pricing core. Call only on the server with verified road distances.
// Rates must be configured by operations; no guessed production tariffs.
export function quoteDelivery({route, payer, distanceMeters, rates}) {
  const routes = ['same_station','station_transfer','station_to_home','seller_to_buyer_station','seller_to_home'];
  if (!routes.includes(route) || !['buyer','seller'].includes(payer)) throw new Error('INVALID_ROUTE');
  const {base, perKm, minimum, stationFee, rounding} = rates;
  for (const n of [base, perKm, minimum, stationFee, rounding]) {
    if (!Number.isFinite(n) || n < 0) throw new Error('INVALID_RATE');
  }
  if (rounding <= 0) throw new Error('INVALID_ROUNDING');
  if (route !== 'same_station' && (!Number.isFinite(distanceMeters) || distanceMeters < 0)) throw new Error('ROUTE_UNAVAILABLE');
  const handling = ['same_station','station_transfer','station_to_home','seller_to_buyer_station'].includes(route) ? stationFee : 0;
  const transport = route === 'same_station' ? 0 : Math.max(minimum, base + distanceMeters / 1000 * perKm);
  const total = Math.ceil((transport + handling) / rounding) * rounding;
  const sellerTransport = route === 'seller_to_buyer_station' || route === 'seller_to_home';
  return {route, payer, distanceMeters: route === 'same_station' ? 0 : distanceMeters,
    total, stationFee: handling, buyerDeliveryFee: payer === 'buyer' ? total : 0,
    sellerDeliveryDeduction: payer === 'seller' ? total : 0,
    sellerDeliveryCompensation: sellerTransport ? total - handling : 0};
}
