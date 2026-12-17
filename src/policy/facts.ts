// The vocabulary policy rules are written in. The chunker rejects a rule that uses a name not listed here,
// so a typo in a policy document fails at ingest time instead of silently never matching.
export const FACT_NAMES = [
  // order state
  'delivered', 'dispatched', 'cancelled', 'sellerConfirmed',
  // elapsed time, computed in code
  'hoursSincePlaced', 'hoursSinceDelivery', 'daysSinceDelivery', 'daysSinceShipped', 'minutesSinceReveal', 'workingDaysSinceVerification',
  // what the product or order is
  'nowOrXpress', 'surpriseBox', 'personalized', 'finalSale', 'saleOrder', 'cod',
  // exchange conditions
  'sizeExchangeEligible', 'hasOtherSize',
  // what the customer told us
  'unworn', 'tagAttached',
  // payment record
  'duplicateCharge',
] as const;

export type FactName = (typeof FACT_NAMES)[number];

/** Facts that describe WHAT the product or order is. A rule that needs more of these to be true is more specific. */
export const SCOPE_FACTS: readonly FactName[] = ['personalized', 'finalSale', 'saleOrder', 'surpriseBox', 'nowOrXpress', 'cod'];

/** Human wording for the scope facts, used when a decision explains why a narrower rule won. */
export const SCOPE_LABEL: Record<string, string> = {
  personalized: 'custom (personalised) pairs',
  finalSale: 'final sale pairs',
  saleOrder: 'Year-End Sale orders',
  surpriseBox: 'Surprise Boxes',
  nowOrXpress: 'Kerb Now and Kerb Xpress orders',
  cod: 'cash on delivery orders',
};
