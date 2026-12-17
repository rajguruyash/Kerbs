const inrFmt = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const inrFmt2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const inr = (n) => '₹' + (Number.isInteger(n) ? inrFmt.format(n) : inrFmt2.format(n));
export const pctOff = (mrp, price) => (mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0);
export const fmtDate = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
export const fmtDateTime = (iso) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
export const sizeLabel = (s) => (/^\d/.test(s) ? `UK ${s}` : s);
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
export const CATEGORY = { lifestyle: 'Lifestyle', running: 'Running', basketball: 'Basketball', skate: 'Skate', trail: 'Trail', care: 'Care', box: 'Surprise Box' };
