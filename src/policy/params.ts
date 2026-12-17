// Numbers the code needs in order to COMPUTE things (fees, deadlines, ETAs). The words customers read come from the
// policy documents; tests/dataset.test.ts checks that every number here appears in the prose of the policy it mirrors,
// so the two cannot drift apart silently.
export const P = {
  cancelWindowHours: 3, // X1
  surpriseWindowMinutes: 5, // Z1
  surpriseFeePct: 15, // Z1
  codAdvancePct: 15, // X4
  cancelDeductionPct: 3, // F3
  damageHours: 72, // D1
  wrongItemHours: 72, // R1
  sizeExchangeDays: 30, // R5
  saleExchangeDays: 45, // H2
  saleChangeOfMindDays: 15, // H1
  buyerPromiseDays: 10, // A2
  priceMatchHours: 6, // M1
  exchangeFeeMin: 500, // R5
  exchangeFeePct: 10, // R5
  emiMonths: 9, // B2
  emiMinPrice: 3000, // B2
  dispatchWorkingDays: [7, 12] as const, // S1
  dispatchPeakWorkingDays: 14, // S1, S4
  transitDays: [2, 6] as const, // S2
  traceDays: 10, // S6
  replaceDays: 14, // S7
  refundWorkingDays: [7, 10] as const, // F2
  inspectionBusinessDays: 2, // F2
  refundBusinessDays: 3, // F2
  pickupCalendarDays: 3, // F2, R5
  duplicateReversalBusinessDays: [5, 7] as const, // B4
  customLeadWorkingDays: [15, 20] as const, // P3
  escalationReplyBusinessDays: 1, // K3
} as const;

const cents = (n: number) => Math.round(n * 100) / 100;

/** The higher of ₹500 or 10% of the pair's price (R5). */
export const exchangeFee = (price: number) => Math.max(P.exchangeFeeMin, cents((price * P.exchangeFeePct) / 100));

/** 15% of the amount paid for a Surprise Box, rounded down to the paisa (Z1). */
export const surpriseCancelCharge = (paid: number) => Math.floor(paid * P.surpriseFeePct) / 100;

/** 3% banking deduction on a cancelled order (F3). */
export const cancelDeduction = (amount: number) => Math.floor(amount * P.cancelDeductionPct) / 100;

/** Monthly EMI estimate shown on product cards (B2). */
export const emiEstimate = (price: number) => (price >= P.emiMinPrice ? Math.round(price / P.emiMonths) : undefined);

/** The online advance on a partial-COD order (X4). */
export const codAdvance = (total: number) => Math.floor(total * P.codAdvancePct) / 100;
