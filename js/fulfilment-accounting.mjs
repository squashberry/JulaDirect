// Pure fulfilment accounting. Monetary inputs must come from trusted server pricing,
// never from the browser. This module is not yet wired into checkout.
export function calculateRoute({handover, receiving, sameStation = false, payer, routeCost, stationFee = 50}) {
  if (!['direct','station'].includes(handover) || !['home','station'].includes(receiving) ||
      !['seller','buyer'].includes(payer) || !Number.isFinite(routeCost) || routeCost < 0 ||
      !Number.isFinite(stationFee) || stationFee < 0) throw new Error('Invalid route');
  const directToStation = handover === 'direct' && receiving === 'station';
  const sellerDirect = handover === 'direct';
  const cost = directToStation ? Math.max(routeCost, stationFee) : routeCost;
  const sellerCompensation = sellerDirect ? Math.max(0, cost - (directToStation ? stationFee : 0)) : 0;
  return {
    route: sellerDirect ? (receiving === 'station' ? 'seller_to_buyer_station' : 'seller_to_home') :
      (receiving === 'home' ? 'station_to_home' : sameStation ? 'same_station' : 'station_transfer'),
    buyerDeliveryFee: payer === 'buyer' ? cost : 0,
    sellerDeliveryDeduction: payer === 'seller' ? cost : 0,
    sellerDeliveryCompensation: sellerCompensation,
    platformDeliveryAllocation: cost - sellerCompensation
  };
}
