import { P } from '../policy/params.js';

export interface ServiceabilityData {
  now: { city: string; prefixes: string[] }[];
  cutoffHourIST: number;
  codBlockedPrefixes: string[];
  note: string;
}

export interface PincodeResult {
  valid: boolean;
  pincode: string;
  city?: string;
  nowAvailable: boolean;
  codAvailable: boolean;
  cutoffHour: number;
  summary: string;
}

export const normalizePincode = (s: string): string | undefined => s.match(/\b([1-9]\d{5})\b/)?.[1];

export function checkPincode(raw: string, data: ServiceabilityData): PincodeResult {
  const pin = normalizePincode(raw);
  if (!pin) return { valid: false, pincode: raw.trim(), nowAvailable: false, codAvailable: false, cutoffHour: data.cutoffHourIST, summary: 'That does not look like a valid 6-digit Indian pin code.' };
  const city = data.now.find((c) => c.prefixes.some((p) => pin.startsWith(p)))?.city;
  const codAvailable = !data.codBlockedPrefixes.some((p) => pin.startsWith(p));
  const cutoff = data.cutoffHourIST > 12 ? `${data.cutoffHourIST - 12} pm` : `${data.cutoffHourIST} am`;
  const parts = [
    city
      ? `Kerb Now is available in ${city} (${pin}): order before ${cutoff} IST and it arrives by 8 pm the next day.`
      : `Kerb Now is not available at ${pin}. Kerb Xpress and standard delivery are.`,
    `Standard delivery: dispatch 7 to 12 working days after verification, then ${P.transitDays[0]} to ${P.transitDays[1]} days with the courier.`,
    codAvailable ? 'Partial cash on delivery is available.' : 'Cash on delivery is not available here, so pay online.',
  ];
  return { valid: true, pincode: pin, city, nowAvailable: !!city, codAvailable, cutoffHour: data.cutoffHourIST, summary: parts.join(' ') };
}
