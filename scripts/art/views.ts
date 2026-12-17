import type { ArtSpec, Archetype } from '../../src/types.js';
import { edge, luma, mix, shade } from './color.js';
import { mirrorY, n1, scaleAbout, smooth, type Pt } from './geom.js';

export type Shoe = Exclude<Archetype, 'box' | 'kit'>;
export interface Piece { defs: string; body: string; bbox: [number, number, number, number]; ground?: number }

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
const sans = "'Helvetica Neue',Helvetica,Arial,sans-serif";
const stitch = (upper: string, accent: string) => (Math.abs(luma(upper) - luma(accent)) > 0.25 ? accent : luma(upper) > 0.5 ? shade(upper, -0.3) : shade(upper, 0.35));

/** One light source for every view: from the upper left, so the top of every shape is lit and the underside falls away. */
const lightDefs = (id: string, x1: number, y1: number, x2: number, y2: number) =>
  `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="#fff" stop-opacity=".30"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".24"/></linearGradient>`;

function textureDefs(spec: ArtSpec): string {
  switch (spec.texture) {
    case 'mesh': return `<pattern id="tex" width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="3.5" cy="3.5" r="1.45" fill="#000" opacity=".22"/><circle cx="0" cy="0" r="1.1" fill="#000" opacity=".12"/><circle cx="7" cy="7" r="1.1" fill="#000" opacity=".12"/></pattern>`;
    case 'knit': return `<pattern id="tex" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(32)"><rect width="5" height="1.3" fill="#000" opacity=".15"/><rect y="2.6" width="5" height=".7" fill="#fff" opacity=".18"/></pattern>`;
    case 'canvas': return `<pattern id="tex" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height=".9" fill="#000" opacity=".11"/><rect width=".9" height="4" fill="#000" opacity=".09"/></pattern>`;
    case 'suede': return `<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="7" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .55 -.14"/></filter>`;
    default: return '';
  }
}
const textureRect = (spec: ArtSpec, x: number, y: number, w: number, h: number) =>
  spec.texture === 'suede' ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" filter="url(#grain)" opacity=".8"/>`
    : spec.texture && spec.texture !== 'leather' ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#tex)"/>` : '';

// ======================================================================= TOP
const OUTLINE: Pt[] = [[0, 0], [8, 30], [34, 58], [90, 72], [170, 74], [250, 82], [340, 98], [420, 108], [490, 107], [545, 94], [582, 66], [598, 30], [603, 0]];
const TOP: Record<Shoe, { w: number; taper: number; toeCap: number; laceFrom: number; laceTo: number; laces: number }> = {
  lowtop: { w: 1.0, taper: 0.1, toeCap: 478, laceFrom: 218, laceTo: 410, laces: 5 },
  runner: { w: 0.94, taper: 0.22, toeCap: 500, laceFrom: 226, laceTo: 420, laces: 5 },
  hightop: { w: 1.0, taper: 0.08, toeCap: 486, laceFrom: 168, laceTo: 420, laces: 7 },
  skate: { w: 1.06, taper: 0, toeCap: 480, laceFrom: 214, laceTo: 410, laces: 5 },
  chunky: { w: 1.12, taper: 0.04, toeCap: 480, laceFrom: 222, laceTo: 418, laces: 5 },
};
const outline = (k: Shoe): Pt[] => {
  const s = TOP[k];
  return mirrorY(OUTLINE.map(([x, y]) => [x, y * s.w * (x > 430 ? 1 - (s.taper * (x - 430)) / 170 : 1)] as Pt));
};

export function top(spec: ArtSpec, k: Shoe): Piece {
  const s = TOP[k];
  const out = outline(k);
  const outD = smooth(out, true);
  const rimD = smooth(scaleAbout(out, 1.03, 1.075, 300, 0), true);
  const stitchD = smooth(scaleAbout(out, 0.945, 0.9, 300, 0), true);
  const { upper, overlay, accent, midsole, lace } = spec;
  const lining = mix(upper, '#000000', 0.62);
  const holeHalf: Pt[] = [[22, 0], [28, 30], [62, 52], [100, 54], [138, 44], [160, 24], [166, 0]];
  const hole = mirrorY(holeHalf);
  const holeD = smooth(hole, true);
  const tongueHalf: Pt[] = [[146, 0], [152, -26], [176, -37], [232, -34], [300, -29], [380, -25], [440, -23], [446, 0]].map(([x, y]) => [x, -y] as Pt);
  const tongueD = smooth(mirrorY(tongueHalf), true);

  const eyestay = (sign: 1 | -1): string => {
    const a = s.laceFrom - 16, b = s.laceTo + 18;
    const pts: Pt[] = [];
    for (let i = 0; i <= 6; i++) { const x = a + ((b - a) * i) / 6; pts.push([x, sign * (14 + (x - a) * 0.014)]); }
    const outer: Pt[] = [];
    for (let i = 6; i >= 0; i--) { const x = a + ((b - a) * i) / 6; outer.push([x + (i === 0 ? -6 : i === 6 ? 8 : 0), sign * (60 + (x - a) * 0.03)]); }
    return `<path d="${smooth([...pts, ...outer], true, 0.4)}" fill="${overlay}" stroke="${edge(overlay)}" stroke-width="1.6" stroke-linejoin="round"/>`;
  };

  const laces: string[] = [];
  const lc = edge(lace);
  const hw = 36;
  for (let i = 0; i < s.laces; i++) {
    const x = s.laceFrom + ((s.laceTo - s.laceFrom) * i) / (s.laces - 1);
    const dx = 20;
    for (const [y1, y2] of [[-hw, hw], [hw, -hw]] as const) {
      laces.push(`<path d="M${n1(x)},${y1} L${n1(x + dx)},${y2}" stroke="${lc}" stroke-width="9.5" stroke-linecap="round"/><path d="M${n1(x)},${y1} L${n1(x + dx)},${y2}" stroke="${lace}" stroke-width="6.4" stroke-linecap="round"/>`);
    }
    for (const y of [-hw, hw]) laces.push(`<circle cx="${n1(x + (y > 0 ? dx : 0))}" cy="${y}" r="4.4" fill="${shade(upper, -0.6)}" stroke="${edge(lace)}" stroke-width="1.2"/>`);
  }
  // the bow, just behind the first lace pair
  const bx = s.laceFrom - 20;
  const bow = `<g transform="translate(${bx},0)"><ellipse cx="-4" cy="-17" rx="24" ry="10" transform="rotate(-24 -4 -17)" fill="${lace}" stroke="${lc}" stroke-width="2.4"/><ellipse cx="-4" cy="17" rx="24" ry="10" transform="rotate(24 -4 17)" fill="${lace}" stroke="${lc}" stroke-width="2.4"/><circle r="7" fill="${lace}" stroke="${lc}" stroke-width="2.4"/></g>`;

  const defs = lightDefs('litT', 0, -120, 0, 120) + textureDefs(spec) + `<clipPath id="cT"><path d="${outD}"/></clipPath>`;
  const body = [
    `<path d="${rimD}" fill="${midsole}" stroke="${edge(midsole)}" stroke-width="2.4" stroke-linejoin="round"/>`,
    `<path d="${outD}" fill="${upper}"/>`,
    `<g clip-path="url(#cT)">`,
    `<path d="M${s.toeCap},-150 C${s.toeCap - 24},-60 ${s.toeCap - 24},60 ${s.toeCap},150 L700,150 L700,-150 Z" fill="${overlay}" stroke="${edge(overlay)}" stroke-width="1.8"/>`,
    `<path d="M-20,-150 L98,-150 C118,-60 118,60 98,150 L-20,150 Z" fill="${overlay}" stroke="${edge(overlay)}" stroke-width="1.8"/>`,
    textureRect(spec, -20, -150, 700, 300),
    `<path d="${holeD}" fill="${lining}" stroke="${edge(lining)}" stroke-width="1.6"/>`,
    `<path d="${smooth(scaleAbout(hole, 0.72, 0.62, 95, 4), true)}" fill="${shade(lining, 0.16)}"/>`,
    `<path d="${holeD}" fill="none" stroke="${shade(upper, luma(upper) > 0.5 ? -0.14 : 0.16)}" stroke-width="13" stroke-linejoin="round" opacity=".92"/>`,
    `<path d="${tongueD}" fill="${shade(upper, luma(upper) > 0.5 ? -0.07 : 0.1)}" stroke="${edge(upper)}" stroke-width="1.6"/>`,
    eyestay(-1), eyestay(1),
    `<path d="${stitchD}" fill="none" stroke="${stitch(upper, accent)}" stroke-width="1.7" stroke-dasharray="4 4" opacity=".85"/>`,
    `<rect x="-20" y="-150" width="700" height="300" fill="url(#litT)"/>`,
    `</g>`,
    laces.join(''), bow,
    `<path d="${outD}" fill="none" stroke="${edge(upper)}" stroke-width="2.4" stroke-linejoin="round"/>`,
  ].join('');
  return { defs, body, bbox: [-10, -122, 614, 122] };
}

// ======================================================================= SOLE (the underside)
type Tread = 'herring' | 'lug' | 'waffle';
const TREAD: Record<Shoe, Tread> = { lowtop: 'herring', runner: 'lug', hightop: 'herring', skate: 'waffle', chunky: 'lug' };

export function sole(spec: ArtSpec, k: Shoe): Piece {
  const out = outline(k);
  const outD = smooth(out, true);
  const rimD = smooth(scaleAbout(out, 1.03, 1.075, 300, 0), true);
  const inner = smooth(scaleAbout(out, 0.9, 0.86, 300, 0), true);
  const { outsole, midsole, accent } = spec;
  const dark = shade(outsole, luma(outsole) > 0.4 ? -0.34 : 0.3);
  const tread = TREAD[k];
  const pat =
    tread === 'herring' ? `<pattern id="trd" width="24" height="16" patternUnits="userSpaceOnUse"><path d="M0,16 L12,2 L24,16" fill="none" stroke="${dark}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></pattern>`
    : tread === 'lug' ? `<pattern id="trd" width="22" height="22" patternUnits="userSpaceOnUse"><rect x="2.5" y="2.5" width="17" height="17" rx="4" fill="${dark}" opacity=".5"/></pattern>`
    : `<pattern id="trd" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect x="1.2" y="1.2" width="11.6" height="11.6" rx="1.5" fill="${dark}" opacity=".42"/></pattern>`;
  const defs = lightDefs('litS', 0, -120, 0, 120) + pat + `<clipPath id="cS"><path d="${inner}"/></clipPath>`;
  const body = [
    `<path d="${rimD}" fill="${midsole}" stroke="${edge(midsole)}" stroke-width="2.4" stroke-linejoin="round"/>`,
    `<path d="${outD}" fill="${outsole}" stroke="${edge(outsole)}" stroke-width="2.4" stroke-linejoin="round"/>`,
    `<g clip-path="url(#cS)">`,
    `<rect x="-10" y="-130" width="170" height="260" fill="url(#trd)"/>`,
    `<rect x="318" y="-130" width="320" height="260" fill="url(#trd)"/>`,
    `<path d="M160,-130 C190,-40 190,40 160,130 L318,130 C292,40 292,-40 318,-130 Z" fill="${shade(outsole, luma(outsole) > 0.4 ? -0.1 : 0.12)}"/>`,
    `<circle cx="64" cy="0" r="40" fill="none" stroke="${dark}" stroke-width="3.4" opacity=".7"/>`,
    `<circle cx="64" cy="0" r="18" fill="none" stroke="${dark}" stroke-width="3" opacity=".7"/>`,
    `<path d="M338,-96 C380,-110 440,-114 520,-104 M338,96 C380,110 440,114 520,104" fill="none" stroke="${accent}" stroke-width="5" stroke-linecap="round" opacity=".75"/>`,
    spec.mark ? `<text x="240" y="9" text-anchor="middle" font-family="${sans}" font-weight="800" font-size="26" letter-spacing="2" fill="${dark}" opacity=".8">${esc(spec.mark.length > 6 ? 'KERB' : spec.mark)}</text>` : '',
    `</g>`,
    `<rect x="-10" y="-130" width="700" height="260" fill="url(#litS)"/>`.replace('<rect', '<rect clip-path="url(#cSout)"'),
    `<path d="${outD}" fill="none" stroke="${edge(outsole)}" stroke-width="2.4" stroke-linejoin="round"/>`,
  ].join('');
  return { defs: defs + `<clipPath id="cSout"><path d="${outD}"/></clipPath>`, body, bbox: [-10, -124, 614, 124] };
}

// ======================================================================= HEEL (seen from behind)
const HEEL: Record<Shoe, { hw: number; H: number; mid: number; out: number; counter: number; tab: boolean }> = {
  lowtop: { hw: 66, H: 170, mid: 38, out: 10, counter: 0.5, tab: true },
  runner: { hw: 68, H: 180, mid: 56, out: 12, counter: 0.62, tab: true },
  hightop: { hw: 70, H: 300, mid: 44, out: 11, counter: 0.34, tab: false },
  skate: { hw: 72, H: 160, mid: 32, out: 9, counter: 0.28, tab: false },
  chunky: { hw: 78, H: 200, mid: 70, out: 14, counter: 0.5, tab: true },
};

export function heel(spec: ArtSpec, k: Shoe): Piece {
  const h = HEEL[k];
  const { upper, overlay, accent, midsole, outsole } = spec;
  const base = h.out + h.mid, H = h.H, hw = h.hw;
  const span = H - base;
  const upperD = `M${-hw},${-base} C${-hw - 3},${-base - span * 0.35} ${-hw + 6},${-base - span * 0.8} ${-hw + 14},${-H + 8} Q${-hw + 22},${-H - 4} ${-hw + 40},${-H} C-18,${-H} -12,${-H + 16} 0,${-H + 16} C12,${-H + 16} 18,${-H} ${hw - 40},${-H} Q${hw - 22},${-H - 4} ${hw - 14},${-H + 8} C${hw - 6},${-base - span * 0.8} ${hw + 3},${-base - span * 0.35} ${hw},${-base} Z`;
  const rimD = `M${-hw + 14},${-H + 8} Q${-hw + 22},${-H - 4} ${-hw + 40},${-H} C-18,${-H} -12,${-H + 16} 0,${-H + 16} C12,${-H + 16} 18,${-H} ${hw - 40},${-H} Q${hw - 22},${-H - 4} ${hw - 14},${-H + 8}`;
  const lining = mix(upper, '#000000', 0.62);
  const yc = -base - span * h.counter;
  const rim = shade(upper, luma(upper) > 0.5 ? -0.15 : 0.17);
  const tabH = Math.min(70, span * 0.4);
  const midY = -h.out - h.mid;
  const defs = lightDefs('litH', 0, -H, 0, 0) + textureDefs(spec) + `<clipPath id="cH"><path d="${upperD}"/></clipPath>`;
  const body = [
    // soles
    `<rect x="${-hw - 4}" y="${-h.out}" width="${2 * (hw + 4)}" height="${h.out}" rx="${Math.min(7, h.out / 1.4)}" fill="${outsole}" stroke="${edge(outsole)}" stroke-width="2.2"/>`,
    `<path d="M${-hw - 7},${-h.out} L${hw + 7},${-h.out} L${hw + 4},${midY} L${-hw - 4},${midY} Z" fill="${midsole}" stroke="${edge(midsole)}" stroke-width="2.2" stroke-linejoin="round"/>`,
    ['runner', 'chunky', 'hightop'].includes(k) ? `<path d="M${-hw - 5},${-h.out - h.mid * 0.5} L${hw + 5},${-h.out - h.mid * 0.5}" stroke="${accent}" stroke-width="${Math.max(5, h.mid * 0.16)}" opacity=".95"/>` : '',
    `<path d="M${-hw - 7},${-h.out} L${hw + 7},${-h.out} L${hw + 4},${midY} L${-hw - 4},${midY} Z" fill="url(#litH)"/>`,
    // upper
    `<path d="${upperD}" fill="${upper}"/>`,
    `<g clip-path="url(#cH)">`,
    textureRect(spec, -hw - 6, -H - 6, 2 * hw + 12, H),
    `<path d="M${-hw - 4},${-base + 4} L${-hw - 4},${yc} Q0,${yc - 34} ${hw + 4},${yc} L${hw + 4},${-base + 4} Z" fill="${overlay}" stroke="${edge(overlay)}" stroke-width="1.8"/>`,
    `<path d="M0,${-base} L0,${yc - 12}" stroke="${stitch(overlay, accent)}" stroke-width="1.8" stroke-dasharray="4 4" fill="none"/>`,
    `<path d="M${-hw + 12},${-base - 6} C${-hw + 10},${yc + 20} ${-hw + 18},${yc - 30} ${-hw + 30},${yc - 60} M${hw - 12},${-base - 6} C${hw - 10},${yc + 20} ${hw - 18},${yc - 30} ${hw - 30},${yc - 60}" stroke="${stitch(upper, accent)}" stroke-width="1.6" stroke-dasharray="4 4" fill="none" opacity=".8"/>`,
    `<rect x="${-hw - 6}" y="${-H - 6}" width="${2 * hw + 12}" height="${H}" fill="url(#litH)"/>`,
    `</g>`,
    // collar: lining inside, padded rim over it
    `<path d="${rimD}" transform="translate(0,-8)" fill="none" stroke="${lining}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>`,
    `<path d="${rimD}" fill="none" stroke="${rim}" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>`,
    `<path d="${rimD}" transform="translate(0,-4.5)" fill="none" stroke="${accent === overlay ? shade(accent, 0.2) : accent}" stroke-width="2" stroke-linecap="round" opacity=".9"/>`,
    h.tab ? `<path d="M-13,${-H + 12} L13,${-H + 12} L13,${-H + 12 + tabH} Q0,${-H + 20 + tabH} -13,${-H + 12 + tabH} Z" fill="${overlay}" stroke="${edge(overlay)}" stroke-width="1.8"/>` : '',
    spec.mark ? `<text x="0" y="${n1(yc + (-base - yc) * 0.52)}" text-anchor="middle" font-family="${sans}" font-weight="800" font-size="${spec.mark.length > 4 ? 15 : 22}" letter-spacing="1.4" fill="${luma(overlay) > 0.55 ? (luma(accent) < 0.7 && Math.abs(luma(accent) - luma(overlay)) > 0.3 ? accent : '#1b1b1f') : (Math.abs(luma(accent) - luma(overlay)) > 0.3 ? accent : '#f2f2ef')}">${esc(spec.mark.length > 8 ? 'KERB' : spec.mark)}</text>` : '',
    `<path d="${upperD}" fill="none" stroke="${edge(upper)}" stroke-width="2.4" stroke-linejoin="round"/>`,
  ].join('');
  return { defs, body, bbox: [-hw - 12, -H - 12, hw + 12, 4], ground: 0 };
}

// ======================================================================= TOE (seen from the front)
const TOE: Record<Shoe, { hw: number; dome: number; top: number; mid: number; out: number; laces: number }> = {
  lowtop: { hw: 98, dome: 96, top: 172, mid: 38, out: 10, laces: 5 },
  runner: { hw: 94, dome: 88, top: 178, mid: 56, out: 12, laces: 5 },
  hightop: { hw: 100, dome: 100, top: 306, mid: 44, out: 11, laces: 8 },
  skate: { hw: 104, dome: 92, top: 162, mid: 32, out: 9, laces: 5 },
  chunky: { hw: 110, dome: 106, top: 196, mid: 70, out: 14, laces: 5 },
};

export function toe(spec: ArtSpec, k: Shoe): Piece {
  const t = TOE[k];
  const { upper, overlay, accent, midsole, outsole, lace } = spec;
  const hw = t.hw, base = t.out + t.mid, domeTop = base + t.dome, topY = t.top;
  const lining = mix(upper, '#000000', 0.62);
  const vampHw = 64, collarHw = 52;
  const domeD = `M${-hw},${-base} C${-hw},${-base - t.dome * 0.5} ${-hw * 0.7},${-domeTop + 6} ${-vampHw},${-domeTop - 2} L${vampHw},${-domeTop - 2} C${hw * 0.7},${-domeTop + 6} ${hw},${-base - t.dome * 0.5} ${hw},${-base} Z`;
  const vampD = `M${-vampHw - 2},${-domeTop + 4} C${-vampHw + 2},${-domeTop - 26} ${-collarHw - 4},${-topY + 40} ${-collarHw},${-topY + 12} L${collarHw},${-topY + 12} C${collarHw + 4},${-topY + 40} ${vampHw - 2},${-domeTop - 26} ${vampHw + 2},${-domeTop + 4} Z`;
  const capTop = base + t.dome * 0.58;
  const capD = `M${-hw - 2},${-base} L${-hw - 2},${-base - t.dome * 0.42} Q0,${-capTop - 22} ${hw + 2},${-base - t.dome * 0.42} L${hw + 2},${-base} Z`;
  const laceYs: number[] = [];
  for (let i = 0; i < t.laces; i++) laceYs.push(domeTop + 10 + ((topY - 22 - domeTop - 10) * i) / (t.laces - 1));
  const lc = edge(lace);
  const lacesSvg = laceYs.map((y, i) => {
    const w = vampHw - 14 - (i / t.laces) * 10;
    return `<path d="M${-w},${-y + 3} L${w},${-y - 3}" stroke="${lc}" stroke-width="11" stroke-linecap="round"/><path d="M${-w},${-y + 3} L${w},${-y - 3}" stroke="${lace}" stroke-width="7.6" stroke-linecap="round"/>`;
  }).join('');
  const midY = -t.out - t.mid;
  const defs = lightDefs('litF', 0, -topY, 0, 0) + textureDefs(spec) + `<clipPath id="cF"><path d="${domeD}"/><path d="${vampD}"/></clipPath>`;
  const body = [
    // collar and tongue behind
    `<ellipse cx="${-collarHw + 8}" cy="${-topY + 16}" rx="26" ry="15" fill="${lining}" stroke="${edge(lining)}" stroke-width="1.6"/>`,
    `<ellipse cx="${collarHw - 8}" cy="${-topY + 16}" rx="26" ry="15" fill="${lining}" stroke="${edge(lining)}" stroke-width="1.6"/>`,
    `<rect x="-34" y="${-topY - 4}" width="68" height="${topY - domeTop + 24}" rx="20" fill="${shade(upper, luma(upper) > 0.5 ? -0.08 : 0.1)}" stroke="${edge(upper)}" stroke-width="1.8"/>`,
    // soles
    `<rect x="${-hw - 4}" y="${-t.out}" width="${2 * (hw + 4)}" height="${t.out}" rx="${Math.min(8, t.out / 1.3)}" fill="${outsole}" stroke="${edge(outsole)}" stroke-width="2.2"/>`,
    `<path d="M${-hw - 8},${-t.out} L${hw + 8},${-t.out} Q${hw + 10},${midY + 4} ${hw + 2},${midY} L${-hw - 2},${midY} Q${-hw - 10},${midY + 4} ${-hw - 8},${-t.out} Z" fill="${midsole}" stroke="${edge(midsole)}" stroke-width="2.2" stroke-linejoin="round"/>`,
    ['runner', 'chunky', 'hightop'].includes(k) ? `<path d="M${-hw - 6},${-t.out - t.mid * 0.5} L${hw + 6},${-t.out - t.mid * 0.5}" stroke="${accent}" stroke-width="${Math.max(5, t.mid * 0.16)}" opacity=".95"/>` : '',
    // vamp, with eyestays, then the toe box over it
    `<path d="${vampD}" fill="${upper}"/>`,
    `<g clip-path="url(#cF)">`,
    `<path d="M${-vampHw - 4},${-domeTop - 80} L${-vampHw + 22},${-domeTop - 80} L${-vampHw + 22},${-topY - 10} L${-vampHw - 4},${-topY - 10} Z" fill="none"/>`,
    `<path d="M${-vampHw - 6},${-domeTop + 6} L${-vampHw + 18},${-domeTop + 6} L${-collarHw + 16},${-topY + 8} L${-collarHw - 6},${-topY + 8} Z" fill="${overlay}" stroke="${edge(overlay)}" stroke-width="1.5"/>`,
    `<path d="M${vampHw + 6},${-domeTop + 6} L${vampHw - 18},${-domeTop + 6} L${collarHw - 16},${-topY + 8} L${collarHw + 6},${-topY + 8} Z" fill="${overlay}" stroke="${edge(overlay)}" stroke-width="1.5"/>`,
    `<path d="${domeD}" fill="${upper}"/>`,
    textureRect(spec, -hw - 4, -domeTop - 4, 2 * hw + 8, t.dome + 4),
    `<path d="${capD}" fill="${overlay}" stroke="${edge(overlay)}" stroke-width="1.8"/>`,
    `<path d="M${-hw + 14},${-base - t.dome * 0.36} Q0,${-capTop - 6} ${hw - 14},${-base - t.dome * 0.36}" fill="none" stroke="${stitch(overlay, accent)}" stroke-width="1.7" stroke-dasharray="4 4" opacity=".9"/>`,
    `<rect x="${-hw - 4}" y="${-topY - 4}" width="${2 * hw + 8}" height="${topY}" fill="url(#litF)"/>`,
    `</g>`,
    lacesSvg,
    `<path d="${domeD}" fill="none" stroke="${edge(upper)}" stroke-width="2.4" stroke-linejoin="round"/>`,
    `<path d="${vampD}" fill="none" stroke="${edge(upper)}" stroke-width="2.4" stroke-linejoin="round"/>`.replace('fill="none"', 'fill="none" clip-path="none"'),
  ].join('');
  return { defs, body, bbox: [-hw - 14, -topY - 20, hw + 14, 4], ground: 0 };
}
