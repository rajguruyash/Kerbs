// "under 10k", "below ₹8,000", "budget of 1.5 lakh", "between 8k and 12k"
const AMOUNT = String.raw`(?:rs\.?|inr|₹)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|thousand|lakh|lac|l)?`;

function toNumber(n: string, unit?: string): number {
  const base = Number(n.replace(/,/g, ''));
  const u = (unit ?? '').toLowerCase();
  if (u === 'k' || u === 'thousand') return base * 1000;
  if (u === 'lakh' || u === 'lac' || u === 'l') return base * 100000;
  return base;
}

export interface Budget { min?: number; max?: number }

export function parseBudget(text: string): Budget {
  const t = text.toLowerCase();
  const between = t.match(new RegExp(String.raw`between\s*${AMOUNT}\s*(?:and|to|-)\s*${AMOUNT}`));
  if (between) return { min: toNumber(between[1], between[2]), max: toNumber(between[3], between[4]) };
  const max = t.match(new RegExp(String.raw`(?:under|below|less than|upto|up to|within|max(?:imum)?|budget(?: of)?|cheaper than|not more than)\s*${AMOUNT}`));
  const min = t.match(new RegExp(String.raw`(?:over|above|more than|at least|minimum|starting from)\s*${AMOUNT}`));
  const out: Budget = {};
  if (max) out.max = toNumber(max[1], max[2]);
  if (min) out.min = toNumber(min[1], min[2]);
  return out;
}
