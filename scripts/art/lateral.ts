import type { ArtSpec, Archetype } from '../../src/types.js';
import { edge, ink, mix, shade } from './color.js';
import { n1, qpt, qtan, type Pt } from './geom.js';

type Bez = [Pt, Pt, Pt, Pt];
const bez = ([p0, p1, p2, p3]: Bez, t: number): Pt => {
  const u = 1 - t;
  return [u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]];
};
const bezTan = ([p0, p1, p2, p3]: Bez, t: number): Pt => {
  const u = 1 - t;
  const dx = 3 * u * u * (p1[0] - p0[0]) + 6 * u * t * (p2[0] - p1[0]) + 3 * t * t * (p3[0] - p2[0]);
  const dy = 3 * u * u * (p1[1] - p0[1]) + 6 * u * t * (p2[1] - p1[1]) + 3 * t * t * (p3[1] - p2[1]);
  const l = Math.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
};

/** Everything that defines the side view of one kind of shoe. Local coordinates: heel at x=0, toe at x=600, ground at y=0, up is negative. */
export interface Profile {
  /** total height, for vertical centring */
  h: number;
  outsole: string;
  midsole: string;
  upper: string;
  tongue: string;
  collarCrescent: string;
  collarLine: string;
  vamp: Bez;
  laceRange: [number, number];
  laceCount: number;
  eyestayW: number;
  toecap: string;
  heel: string;
  /** archetype-specific overlay panels (saddle, wing, foxing, bumper...) */
  panels: { d: string; fill: 'ov' | 'ac' | 'up2' | 'mid'; stitch?: boolean }[];
  mark: { x: number; y: number; size: number; rot?: number; anchor?: 'start' | 'middle' };
  /** short vertical grooves or tread notches along the sole */
  treadFrom: number; treadTo: number; treadY: number;
  /** a decorative stripe on the midsole */
  midStripe?: string;
  stitches: string[];
}

export const PROFILES: Partial<Record<Archetype, Profile>> = {
  lowtop: {
    h: 202,
    outsole: 'M0,-38 C-2,-22 4,-4 26,0 L488,0 C540,0 586,-12 598,-40 C602,-50 600,-58 594,-60 L26,-52 C10,-52 2,-46 0,-38 Z',
    midsole: 'M0,-38 C-1,-28 2,-19 12,-14 L26,-12 L488,-12 C536,-12 582,-24 597,-46 L594,-60 L26,-52 C10,-52 2,-46 0,-38 Z',
    upper: 'M6,-48 C2,-90 2,-134 16,-170 C22,-178 30,-182 40,-180 C60,-174 80,-152 104,-138 C130,-126 160,-132 182,-152 L208,-186 C214,-194 224,-200 236,-198 C248,-196 256,-188 266,-182 L288,-168 C360,-140 450,-134 522,-116 C566,-106 596,-92 600,-66 L596,-58 L26,-52 Z',
    tongue: 'M182,-152 L208,-186 C214,-194 224,-200 236,-198 C248,-196 256,-188 266,-182 L288,-168 Z',
    collarCrescent: 'M40,-180 C64,-190 102,-170 132,-148 C156,-146 180,-156 196,-172 L182,-152 C160,-132 130,-126 104,-138 C80,-152 60,-174 40,-180 Z',
    collarLine: 'M40,-180 C60,-174 80,-152 104,-138 C130,-126 160,-132 182,-152',
    vamp: [[288, -168], [360, -140], [450, -134], [520, -114]],
    laceRange: [0.05, 0.7], laceCount: 5, eyestayW: 38,
    toecap: 'M452,-130 C480,-126 502,-122 522,-116 C566,-106 596,-92 600,-66 L596,-58 L476,-56 C470,-82 462,-108 452,-130 Z',
    heel: 'M6,-48 C2,-90 2,-134 16,-170 C22,-178 30,-182 40,-180 C58,-174 72,-160 84,-148 C92,-120 92,-86 90,-54 L26,-52 Z',
    panels: [],
    mark: { x: 150, y: -84, size: 30, anchor: 'middle' },
    treadFrom: 40, treadTo: 520, treadY: -6,
    stitches: ['M30,-30 L488,-26 C536,-26 574,-36 590,-52', 'M182,-152 C198,-120 214,-90 224,-54'],
  },
  runner: {
    h: 212,
    outsole: 'M0,-66 C-3,-40 6,-8 34,0 L360,0 C440,0 530,-6 584,-34 C602,-44 606,-62 600,-80 L590,-86 L30,-78 C10,-76 2,-72 0,-66 Z',
    midsole: 'M0,-66 C-2,-44 6,-20 30,-12 L360,-12 C440,-12 528,-18 580,-42 C596,-52 600,-68 598,-80 L590,-86 L30,-78 C10,-76 2,-72 0,-66 Z',
    upper: 'M8,-76 C4,-116 6,-150 22,-176 C30,-188 44,-192 56,-188 C80,-176 100,-156 128,-148 C156,-140 184,-146 202,-162 L226,-196 C232,-206 244,-210 256,-206 C268,-202 276,-194 286,-186 L308,-170 C380,-140 470,-128 530,-112 C570,-102 594,-96 598,-84 L590,-86 L30,-78 Z',
    tongue: 'M202,-162 L226,-196 C232,-206 244,-210 256,-206 C268,-202 276,-194 286,-186 L308,-170 Z',
    collarCrescent: 'M56,-188 C80,-198 118,-182 142,-160 C170,-158 194,-168 208,-182 L202,-162 C184,-146 156,-140 128,-148 C100,-156 80,-176 56,-188 Z',
    collarLine: 'M56,-188 C80,-176 100,-156 128,-148 C156,-140 184,-146 202,-162',
    vamp: [[308, -170], [380, -140], [470, -128], [530, -112]],
    laceRange: [0.04, 0.72], laceCount: 5, eyestayW: 30,
    toecap: 'M512,-116 C550,-108 584,-98 598,-84 L590,-86 L520,-82 C520,-96 518,-106 512,-116 Z',
    heel: 'M8,-76 C4,-116 6,-150 22,-176 C30,-188 44,-192 56,-188 C70,-182 82,-170 94,-160 C104,-130 100,-100 96,-80 L30,-78 Z',
    panels: [
      { d: 'M120,-84 C176,-104 262,-142 322,-168 L338,-158 C282,-128 214,-96 160,-82 Z', fill: 'ov' },
      { d: 'M170,-80 C220,-92 290,-118 340,-140 L352,-130 C304,-106 238,-82 194,-78 Z', fill: 'ac' },
    ],
    mark: { x: 258, y: -112, size: 24, rot: -17, anchor: 'middle' },
    treadFrom: 60, treadTo: 520, treadY: -6,
    midStripe: 'M40,-44 C140,-40 300,-44 440,-52 C500,-56 548,-64 584,-78',
    stitches: ['M214,-160 C230,-130 244,-100 254,-84'],
  },
  hightop: {
    h: 330,
    outsole: 'M0,-54 C-2,-32 4,-6 28,0 L500,0 C550,0 590,-12 600,-34 C604,-44 602,-52 596,-58 L28,-62 C10,-62 2,-60 0,-54 Z',
    midsole: 'M0,-54 C-1,-30 3,-18 14,-13 L28,-12 L500,-12 C546,-12 584,-24 597,-46 L596,-58 L28,-62 C10,-62 2,-60 0,-54 Z',
    upper: 'M8,-60 C0,-120 2,-190 16,-250 C22,-268 36,-274 50,-270 C84,-262 118,-250 150,-244 C176,-240 196,-250 206,-268 L222,-318 C226,-330 238,-336 250,-332 C262,-328 268,-316 276,-302 L296,-252 C340,-196 400,-160 470,-132 C536,-108 586,-92 598,-72 L596,-58 L28,-62 Z',
    tongue: 'M206,-268 L222,-318 C226,-330 238,-336 250,-332 C262,-328 268,-316 276,-302 L296,-252 C262,-256 232,-262 206,-268 Z',
    collarCrescent: 'M50,-270 C84,-282 126,-270 156,-258 C180,-258 200,-268 214,-282 L206,-268 C196,-250 176,-240 150,-244 C118,-250 84,-262 50,-270 Z',
    collarLine: 'M50,-270 C84,-262 118,-250 150,-244 C176,-240 196,-250 206,-268',
    vamp: [[296, -252], [340, -196], [400, -160], [470, -132]],
    laceRange: [0.04, 0.96], laceCount: 7, eyestayW: 36,
    toecap: 'M470,-132 C536,-108 586,-92 598,-72 L596,-58 L496,-60 C496,-86 488,-112 470,-132 Z',
    heel: 'M8,-60 C0,-120 2,-190 16,-250 C22,-268 36,-274 50,-270 C66,-266 82,-258 96,-250 C106,-200 104,-120 100,-62 L28,-62 Z',
    panels: [
      { d: 'M150,-244 C176,-240 196,-250 206,-268 C220,-230 240,-190 252,-150 C262,-116 262,-90 258,-62 L110,-62 C118,-100 124,-130 128,-160 C134,-196 142,-226 150,-244 Z', fill: 'ov' },
    ],
    mark: { x: 188, y: -118, size: 30, anchor: 'middle' },
    treadFrom: 60, treadTo: 520, treadY: -6,
    midStripe: 'M14,-34 L500,-34 C546,-34 582,-44 596,-56',
    stitches: ['M30,-84 C80,-90 140,-92 258,-70'],
  },
  skate: {
    h: 202,
    outsole: 'M0,-32 C-2,-18 4,-4 24,0 L540,0 C580,0 598,-10 602,-30 C604,-38 602,-44 596,-46 L26,-42 C10,-42 2,-38 0,-32 Z',
    midsole: 'M0,-32 C-1,-22 2,-14 12,-10 L26,-8 L540,-8 C578,-8 596,-18 600,-34 L596,-46 L26,-42 C10,-42 2,-38 0,-32 Z',
    upper: 'M4,-40 C0,-80 2,-120 14,-152 C20,-162 32,-166 44,-163 C70,-156 96,-138 124,-130 C152,-122 182,-130 200,-146 L220,-176 C226,-186 238,-190 250,-186 C262,-182 270,-174 280,-166 L304,-150 C380,-130 470,-124 530,-106 C570,-96 598,-84 602,-58 L596,-46 L26,-42 Z',
    tongue: 'M200,-146 L220,-176 C226,-186 238,-190 250,-186 C262,-182 270,-174 280,-166 L304,-150 Z',
    collarCrescent: 'M44,-163 C70,-174 108,-156 134,-138 C160,-138 184,-148 206,-164 L200,-146 C182,-130 152,-122 124,-130 C96,-138 70,-156 44,-163 Z',
    collarLine: 'M44,-163 C70,-156 96,-138 124,-130 C152,-122 182,-130 200,-146',
    vamp: [[304, -150], [380, -130], [470, -124], [530, -106]],
    laceRange: [0.05, 0.66], laceCount: 5, eyestayW: 32,
    toecap: 'M470,-120 C500,-116 520,-112 530,-106 C570,-96 598,-84 602,-58 L596,-46 L480,-44 C480,-70 478,-100 470,-120 Z',
    heel: 'M4,-40 C0,-80 2,-120 14,-152 C20,-162 32,-166 44,-163 C58,-158 72,-148 84,-140 C90,-110 90,-76 88,-44 L26,-42 Z',
    panels: [
      { d: 'M4,-40 L596,-46 L598,-60 L8,-56 Z', fill: 'ov' },
    ],
    mark: { x: 190, y: -92, size: 26, anchor: 'middle' },
    treadFrom: 40, treadTo: 540, treadY: -4,
    stitches: ['M20,-70 C100,-76 200,-80 320,-84', 'M182,-146 C196,-120 208,-90 214,-56'],
  },
  chunky: {
    h: 242,
    outsole: 'M0,-84 C-3,-52 8,-8 40,0 L380,0 C460,0 540,-6 586,-28 C606,-40 610,-58 604,-76 L592,-86 L34,-92 C10,-92 2,-90 0,-84 Z',
    midsole: 'M0,-84 C-2,-56 8,-22 38,-12 L380,-12 C458,-12 536,-18 582,-38 C600,-48 604,-64 602,-78 L592,-86 L34,-92 C10,-92 2,-90 0,-84 Z',
    upper: 'M10,-90 C4,-130 6,-170 22,-200 C28,-210 42,-214 54,-210 C80,-200 100,-178 130,-168 C160,-158 190,-166 208,-182 L232,-214 C238,-222 250,-226 262,-222 C274,-218 282,-208 292,-200 L314,-184 C380,-160 470,-152 534,-134 C572,-124 598,-110 604,-92 L592,-86 L34,-92 Z',
    tongue: 'M208,-182 L232,-214 C238,-222 250,-226 262,-222 C274,-218 282,-208 292,-200 L314,-184 Z',
    collarCrescent: 'M54,-210 C80,-220 118,-204 142,-182 C170,-180 194,-190 218,-206 L208,-182 C190,-166 160,-158 130,-168 C100,-178 80,-200 54,-210 Z',
    collarLine: 'M54,-210 C80,-200 100,-178 130,-168 C160,-158 190,-166 208,-182',
    vamp: [[314, -184], [380, -160], [470, -152], [534, -134]],
    laceRange: [0.05, 0.7], laceCount: 5, eyestayW: 34,
    toecap: 'M474,-146 C500,-144 518,-140 534,-134 C572,-124 598,-110 604,-92 L592,-86 L500,-88 C500,-108 490,-130 474,-146 Z',
    heel: 'M10,-90 C4,-130 6,-170 22,-200 C28,-210 42,-214 54,-210 C70,-204 84,-192 98,-182 C108,-150 106,-120 102,-92 L34,-92 Z',
    panels: [
      { d: 'M130,-168 C160,-158 190,-166 208,-182 C226,-150 258,-124 322,-112 C340,-110 352,-104 352,-92 L132,-92 C122,-120 124,-146 130,-168 Z', fill: 'ov' },
      { d: 'M352,-92 C352,-104 340,-110 322,-112 L322,-92 Z', fill: 'ac' },
    ],
    mark: { x: 240, y: -118, size: 24, anchor: 'middle' },
    treadFrom: 60, treadTo: 540, treadY: -6,
    midStripe: 'M20,-52 C160,-48 330,-52 470,-60 C530,-64 570,-74 598,-88',
    stitches: ['M214,-182 C246,-150 280,-132 322,-124'],
  },
};

export interface LateralOpts { flip?: boolean; showMark?: boolean }

/** Draws one shoe seen from the side, in local coordinates, with all textures and shading. Returns <defs> content and the body. */
export function lateral(spec: ArtSpec, p: Profile, o: LateralOpts = {}): { defs: string; body: string } {
  const { upper, overlay, accent, midsole, outsole, lace } = spec;
  const tex = spec.texture;
  const line = edge(upper);
  const lineMid = edge(midsole);
  const lineOut = edge(outsole);
  const uid = 'u';
  const defs: string[] = [];

  defs.push(`<clipPath id="${uid}"><path d="${p.upper}"/></clipPath>`);
  defs.push(`<linearGradient id="lit" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".30"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".20"/></linearGradient>`);
  defs.push(`<linearGradient id="litSide" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".12"/><stop offset=".25" stop-color="#000" stop-opacity="0"/><stop offset=".75" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity=".16"/></linearGradient>`);
  defs.push(`<linearGradient id="solelit" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".16"/></linearGradient>`);
  if (tex === 'mesh') defs.push(`<pattern id="tex" width="7" height="7" patternUnits="userSpaceOnUse"><circle cx="3.5" cy="3.5" r="1.45" fill="#000" opacity=".22"/><circle cx="0" cy="0" r="1.1" fill="#000" opacity=".12"/><circle cx="7" cy="7" r="1.1" fill="#000" opacity=".12"/></pattern>`);
  if (tex === 'knit') defs.push(`<pattern id="tex" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(32)"><rect width="5" height="1.3" fill="#000" opacity=".15"/><rect y="2.6" width="5" height=".7" fill="#fff" opacity=".18"/></pattern>`);
  if (tex === 'canvas') defs.push(`<pattern id="tex" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height=".9" fill="#000" opacity=".11"/><rect width=".9" height="4" fill="#000" opacity=".09"/></pattern>`);
  if (tex === 'suede') defs.push(`<filter id="grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="7" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .55 -.14"/></filter>`);

  const out: string[] = [];
  // ---- sole: outsole, midsole, tread notches
  out.push(`<path d="${p.outsole}" fill="${outsole}" stroke="${lineOut}" stroke-width="2.2" stroke-linejoin="round"/>`);
  const notches: string[] = [];
  for (let x = p.treadFrom; x < p.treadTo; x += 15) notches.push(`M${x},${p.treadY - 3} L${x},${p.treadY + 4}`);
  out.push(`<path d="${notches.join(' ')}" stroke="${shade(outsole, -0.3)}" stroke-width="2.4" opacity=".55" stroke-linecap="round"/>`);
  out.push(`<path d="${p.midsole}" fill="${midsole}" stroke="${lineMid}" stroke-width="2.2" stroke-linejoin="round"/>`);
  out.push(`<path d="${p.midsole}" fill="url(#solelit)"/>`);
  if (p.midStripe) out.push(`<path d="${p.midStripe}" fill="none" stroke="${accent}" stroke-width="7" stroke-linecap="round" opacity=".95"/>`);

  // ---- upper: base colour
  out.push(`<path d="${p.upper}" fill="${upper}"/>`);
  out.push(`<g clip-path="url(#${uid})">`);
  // tongue (a touch different from the side panel)
  out.push(`<path d="${p.tongue}" fill="${shade(upper, luma(upper) > 0.5 ? -0.07 : 0.1)}" stroke="${line}" stroke-width="1.6"/>`);
  // panels
  for (const pn of p.panels) {
    const fill = pn.fill === 'ov' ? overlay : pn.fill === 'ac' ? accent : pn.fill === 'mid' ? midsole : shade(upper, -0.08);
    out.push(`<path d="${pn.d}" fill="${fill}" stroke="${edge(fill)}" stroke-width="1.8" stroke-linejoin="round"/>`);
  }
  // toe cap and heel counter
  out.push(`<path d="${p.toecap}" fill="${overlay}" stroke="${edge(overlay)}" stroke-width="1.8"/>`);
  out.push(`<path d="${p.heel}" fill="${overlay}" stroke="${edge(overlay)}" stroke-width="1.8"/>`);
  // eyestay strip along the lace line
  out.push(eyestay(p, overlay));
  // texture
  if (tex === 'suede') out.push(`<rect x="-10" y="-340" width="640" height="360" filter="url(#grain)" opacity=".8"/>`);
  else if (tex && tex !== 'leather') out.push(`<rect x="-10" y="-340" width="640" height="360" fill="url(#tex)"/>`);
  if (tex === 'leather') out.push(creases(p));
  // stitching
  for (const s of p.stitches) out.push(`<path d="${s}" fill="none" stroke="${stitchColor(upper, accent)}" stroke-width="1.7" stroke-dasharray="4 4" opacity=".9"/>`);
  // lighting
  out.push(`<rect x="-10" y="-340" width="640" height="360" fill="url(#lit)"/>`);
  out.push(`<rect x="-10" y="-340" width="640" height="360" fill="url(#litSide)"/>`);
  out.push(`</g>`);

  // collar: inside lining, then the padded rim
  const lining = shade(mix(upper, '#000000', 0.55), 0);
  out.push(`<path d="${p.collarCrescent}" fill="${lining}" stroke="${edge(lining)}" stroke-width="1.6"/>`);
  out.push(`<path d="${p.collarLine}" fill="none" stroke="${shade(upper, luma(upper) > 0.5 ? -0.16 : 0.16)}" stroke-width="9" stroke-linecap="round" opacity=".9"/>`);
  out.push(`<path d="${p.collarLine}" fill="none" stroke="${accentOnUpper(upper, accent)}" stroke-width="2.2" stroke-linecap="round" transform="translate(0,-4)" opacity=".85"/>`);
  out.push(`<path d="${p.upper}" fill="none" stroke="${line}" stroke-width="2.4" stroke-linejoin="round"/>`);

  // laces
  out.push(laces(p, lace, upper));
  // mark
  if (o.showMark !== false && spec.mark) {
    const m = p.mark;
    const fill = ink(overlay === upper ? upper : upper);
    const markColor = luma(upper) > 0.5 ? (luma(accent) < 0.75 ? accent : '#2b2b2f') : (luma(accent) > 0.35 ? accent : '#f2f2ef');
    out.push(`<text x="${m.x}" y="${m.y}" text-anchor="${m.anchor ?? 'middle'}" font-family="'Helvetica Neue',Helvetica,Arial,sans-serif" font-weight="800" font-size="${m.size}" letter-spacing="${m.size * 0.06}" fill="${markColor}" ${m.rot ? `transform="rotate(${m.rot} ${m.x} ${m.y})"` : ''}>${esc(spec.mark)}</text>`);
    void fill;
  }
  return { defs: defs.join(''), body: out.join('') };
}

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
const luma = (c: string) => { const n = parseInt(c.replace('#', '').padEnd(6, '0').slice(0, 6), 16); return (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; };
const stitchColor = (upper: string, accent: string) => (Math.abs(luma(upper) - luma(accent)) > 0.25 ? accent : luma(upper) > 0.5 ? shade(upper, -0.32) : shade(upper, 0.35));
const accentOnUpper = (upper: string, accent: string) => (Math.abs(luma(upper) - luma(accent)) > 0.18 ? accent : luma(upper) > 0.5 ? shade(upper, -0.25) : shade(upper, 0.3));

function eyestay(p: Profile, overlay: string): string {
  const top: Pt[] = [], bottom: Pt[] = [];
  const [a, b] = p.laceRange;
  for (let i = 0; i <= 10; i++) {
    const t = a - 0.04 + ((b + 0.04 - (a - 0.04)) * i) / 10;
    const pt = bez(p.vamp, Math.max(0, Math.min(1, t)));
    const tg = bezTan(p.vamp, Math.max(0, Math.min(1, t)));
    const nrm: Pt = [-tg[1], tg[0]]; // points to the lower side of the shoe for a right-facing profile
    const sgn = nrm[1] > 0 ? 1 : -1;
    top.push(pt);
    bottom.push([pt[0] + nrm[0] * sgn * p.eyestayW, pt[1] + nrm[1] * sgn * p.eyestayW]);
  }
  const d = `M${top.map((q) => `${n1(q[0])},${n1(q[1])}`).join(' L')} L${bottom.reverse().map((q) => `${n1(q[0])},${n1(q[1])}`).join(' L')} Z`;
  return `<path d="${d}" fill="${overlay}" stroke="${edge(overlay)}" stroke-width="1.6" stroke-linejoin="round" opacity=".96"/>`;
}

function creases(p: Profile): string {
  // two soft flex creases at the ball of the foot, where leather folds
  const [x, y] = bez(p.vamp, 0.86);
  return `<path d="M${n1(x - 26)},${n1(y + 18)} C${n1(x - 8)},${n1(y + 10)} ${n1(x + 10)},${n1(y + 12)} ${n1(x + 26)},${n1(y + 22)} M${n1(x - 30)},${n1(y + 32)} C${n1(x - 10)},${n1(y + 24)} ${n1(x + 12)},${n1(y + 26)} ${n1(x + 30)},${n1(y + 36)}" fill="none" stroke="#000" stroke-opacity=".12" stroke-width="2" stroke-linecap="round"/>`;
}

function laces(p: Profile, lace: string, upper: string): string {
  const [a, b] = p.laceRange;
  const parts: string[] = [];
  const outline = edge(lace);
  for (let i = 0; i < p.laceCount; i++) {
    const t = a + ((b - a) * i) / Math.max(1, p.laceCount - 1);
    const pt = bez(p.vamp, t);
    const tg = bezTan(p.vamp, t);
    let nx = -tg[1], ny = tg[0];
    if (ny < 0) { nx = -nx; ny = -ny; }
    const len = p.eyestayW * 1.02;
    const tilt = 0.52; // toward the toe, about 30 degrees
    const dx = nx * Math.cos(tilt) + tg[0] * Math.sin(tilt), dy = ny * Math.cos(tilt) + tg[1] * Math.sin(tilt);
    const x1 = pt[0] - nx * 3, y1 = pt[1] - ny * 3;
    const x2 = pt[0] + dx * len, y2 = pt[1] + dy * len;
    parts.push(`<path d="M${n1(x1)},${n1(y1)} L${n1(x2)},${n1(y2)}" stroke="${outline}" stroke-width="10" stroke-linecap="round"/>`);
    parts.push(`<path d="M${n1(x1)},${n1(y1)} L${n1(x2)},${n1(y2)}" stroke="${lace}" stroke-width="7" stroke-linecap="round"/>`);
    parts.push(`<circle cx="${n1(pt[0])}" cy="${n1(pt[1])}" r="3.6" fill="${shade(upper, -0.55)}" stroke="${edge(lace)}" stroke-width="1"/>`);
  }
  return parts.join('');
}

// `qpt` and `qtan` are re-exported for the other views.
export { qpt, qtan };
