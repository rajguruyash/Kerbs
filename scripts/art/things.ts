import type { ArtSpec } from '../../src/types.js';
import { edge, luma, mix, shade } from './color.js';
import type { Piece } from './views.js';

const sans = "'Helvetica Neue',Helvetica,Arial,sans-serif";
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
const txt = (x: number, y: number, size: number, fill: string, s: string, o: { weight?: number; track?: number; anchor?: string; opacity?: number } = {}) =>
  `<text x="${x}" y="${y}" text-anchor="${o.anchor ?? 'middle'}" font-family="${sans}" font-weight="${o.weight ?? 800}" font-size="${size}" letter-spacing="${o.track ?? 0}" fill="${fill}"${o.opacity ? ` opacity="${o.opacity}"` : ''}>${esc(s)}</text>`;
const poly = (pts: [number, number][], fill: string, stroke: string, sw = 2) => `<path d="M${pts.map((p) => p.join(',')).join(' L')} Z" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/>`;

// ---------------------------------------------------------------------- the Surprise Box
const W = 360, H = 250, D = 230, DX = 84, DY = -62, LID = 62;

function bow(cx: number, cy: number, c: string): string {
  const e = edge(c);
  return `<g transform="translate(${cx},${cy})"><ellipse cx="-24" cy="-6" rx="30" ry="15" transform="rotate(-18 -24 -6)" fill="${c}" stroke="${e}" stroke-width="2"/><ellipse cx="24" cy="-6" rx="30" ry="15" transform="rotate(18 24 -6)" fill="${c}" stroke="${e}" stroke-width="2"/><rect x="-11" y="-17" width="22" height="22" rx="6" fill="${shade(c, -0.08)}" stroke="${e}" stroke-width="2"/></g>`;
}

export function surpriseBox(spec: ArtSpec, view: string): Piece {
  const { upper: up, overlay: ov, accent: ac, midsole: mid, outsole: dk } = spec;
  const tier = (spec.mark ?? '').toUpperCase();
  const lid = mix(up, '#ffffff', 0.12), lidTop = mix(up, '#ffffff', 0.3), side = mid, e = edge(up);
  const defs = `<linearGradient id="bx" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".18"/></linearGradient>`;
  const label = (cx: number, cy: number, sc = 1) => [
    txt(cx, cy - 14 * sc, 40 * sc, ac, 'KERB', { track: 3 * sc }),
    txt(cx, cy + 12 * sc, 15 * sc, ac, 'SURPRISE BOX', { weight: 700, track: 3 * sc }),
    txt(cx, cy + 40 * sc, 22 * sc, ov, tier, { track: 4 * sc }),
  ].join('');

  if (view === 'lateral' || view === 'medial') {
    const X = (x: number) => (view === 'lateral' ? x : W - x);
    const P = (x: number, y: number): [number, number] => [X(x), y];
    const rib0 = W / 2 - 24, rib1 = W / 2 + 24;
    const body = [
      poly([P(W, -H), P(W + DX, -H + DY), P(W + DX, DY), P(W, 0)], side, e),
      poly([P(0, -H), P(W, -H), P(W, 0), P(0, 0)], up, e),
      poly([P(0, -H), P(W, -H), P(W, -H + LID), P(0, -H + LID)], lid, e),
      poly([P(W, -H), P(W + DX, -H + DY), P(W + DX, -H + DY + LID), P(W, -H + LID)], mix(side, '#ffffff', 0.08), e),
      poly([P(0, -H), P(W, -H), P(W + DX, -H + DY), P(DX, -H + DY)], lidTop, e),
      poly([P(rib0, -H), P(rib1, -H), P(rib1, 0), P(rib0, 0)], ov, edge(ov), 1.6),
      poly([P(rib0 + DX * (rib0 / W) * 0 + 0, -H), P(rib1, -H), P(rib1 + DX, -H + DY), P(rib0 + DX, -H + DY)], mix(ov, '#ffffff', 0.18), edge(ov), 1.6),
      bow(X(W / 2 + DX / 2), -H + DY / 2 - 2, ov),
      label(X(W * 0.25), -90),
      txt(X(W * 0.76), -50, 150, mix(ac, up, 0.2), '?', { opacity: 0.85 }),
      `<path d="${`M${P(0, -H)} L${P(W, -H)} L${P(W, 0)} L${P(0, 0)} Z`}" fill="url(#bx)"/>`,
    ].join('');
    return { defs, body, bbox: [view === 'lateral' ? -6 : -DX - 6, -H + DY - 24, view === 'lateral' ? W + DX + 6 : W + 6, 6], ground: 0 };
  }
  if (view === 'top') {
    const Dd = 260;
    const body = [
      `<rect x="0" y="${-Dd}" width="${W}" height="${Dd}" rx="10" fill="${lidTop}" stroke="${e}" stroke-width="2.4"/>`,
      `<rect x="14" y="${-Dd + 14}" width="${W - 28}" height="${Dd - 28}" rx="6" fill="none" stroke="${shade(lidTop, -0.14)}" stroke-width="2"/>`,
      `<rect x="${W / 2 - 24}" y="${-Dd}" width="48" height="${Dd}" fill="${ov}" stroke="${edge(ov)}" stroke-width="1.6"/>`,
      `<rect x="0" y="${-Dd / 2 - 24}" width="${W}" height="48" fill="${ov}" stroke="${edge(ov)}" stroke-width="1.6"/>`,
      bow(W / 2, -Dd / 2 + 6, mix(ov, '#ffffff', 0.15)),
      txt(W * 0.2, -Dd + 54, 26, ac, 'KERB', { track: 3 }),
      txt(W * 0.79, -22, 14, ac, tier, { track: 3 }),
      `<rect x="0" y="${-Dd}" width="${W}" height="${Dd}" rx="10" fill="url(#bx)"/>`,
    ].join('');
    return { defs, body, bbox: [-6, -Dd - 6, W + 6, 6] };
  }
  if (view === 'heel') {
    const bars: string[] = [];
    let x = 36;
    for (let i = 0; i < 26; i++) { const w = 2 + ((i * 7) % 4); bars.push(`<rect x="${x}" y="-60" width="${w}" height="34" fill="${ac}" opacity=".9"/>`); x += w + 3; }
    const body = [
      `<rect x="0" y="${-H}" width="${W}" height="${H}" rx="8" fill="${up}" stroke="${e}" stroke-width="2.4"/>`,
      `<rect x="0" y="${-H}" width="${W}" height="${LID}" rx="8" fill="${lid}" stroke="${e}" stroke-width="2.4"/>`,
      `<rect x="${W / 2 - 24}" y="${-H}" width="48" height="${H}" fill="${ov}" stroke="${edge(ov)}" stroke-width="1.6"/>`,
      txt(W * 0.24, -130, 18, ac, 'THIS SIDE', { track: 3 }),
      `<path d="M${W * 0.24 - 14},-96 L${W * 0.24},-118 L${W * 0.24 + 14},-96" fill="none" stroke="${ac}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`,
      txt(W * 0.76, -118, 16, ac, 'KERB', { track: 3 }),
      txt(W * 0.76, -98, 11, ac, 'Handle with care', { weight: 600, track: 1, opacity: 0.9 }),
      bars.join('').replace(/x="(\d+)"/g, (_m, a) => `x="${Number(a) + 0}"`),
      `<rect x="0" y="${-H}" width="${W}" height="${H}" rx="8" fill="url(#bx)"/>`,
    ].join('');
    return { defs, body, bbox: [-6, -H - 6, W + 6, 6], ground: 0 };
  }
  if (view === 'toe') {
    const marks: string[] = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) marks.push(txt(46 + c * 70, -H + 108 + r * 46, 30, ac, '?', { opacity: 0.35 }));
    const body = [
      `<rect x="0" y="${-H}" width="${D}" height="${H}" rx="8" fill="${side}" stroke="${e}" stroke-width="2.4"/>`,
      `<rect x="0" y="${-H}" width="${D}" height="${LID}" rx="8" fill="${mix(side, '#ffffff', 0.1)}" stroke="${e}" stroke-width="2.4"/>`,
      marks.join(''),
      txt(D / 2, -H + 38, 16, ac, 'SEALED', { track: 4 }),
      txt(D / 2, -22, 15, ov, 'No. 0417', { track: 3, weight: 700 }),
      `<rect x="0" y="${-H}" width="${D}" height="${H}" rx="8" fill="url(#bx)"/>`,
    ].join('');
    return { defs, body, bbox: [-6, -H - 6, D + 6, 6], ground: 0 };
  }
  // sole: the underside of the carton
  const kraft = mix(mid, '#c8a878', 0.5);
  const body = [
    `<rect x="0" y="-260" width="${W}" height="260" rx="10" fill="${kraft}" stroke="${edge(kraft)}" stroke-width="2.4"/>`,
    `<rect x="${W / 2 - 22}" y="-260" width="44" height="260" fill="${mix(kraft, '#ffffff', 0.22)}"/>`,
    `<rect x="0" y="-146" width="${W}" height="3" fill="${shade(kraft, -0.25)}"/>`,
    `<rect x="26" y="-96" width="130" height="58" rx="4" fill="#f4f4f1" stroke="${shade(kraft, -0.3)}"/>`,
    Array.from({ length: 22 }, (_, i) => `<rect x="${34 + i * 5.4}" y="-88" width="${1.6 + (i % 3)}" height="28" fill="#1b1b1d"/>`).join(''),
    txt(W * 0.74, -66, 22, shade(kraft, -0.55), 'KERB', { track: 4 }),
    txt(W * 0.74, -44, 11, shade(kraft, -0.55), 'SURPRISE BOX', { weight: 600, track: 2.5 }),
    `<rect x="0" y="-260" width="${W}" height="260" rx="10" fill="url(#bx)"/>`,
  ].join('');
  return { defs, body, bbox: [-6, -266, W + 6, 6] };
}

// ---------------------------------------------------------------------- the Care Kit
function bottle(x: number, y: number, s: number, spec: ArtSpec): string {
  const { upper: teal, overlay: white, accent: org, midsole: dark } = spec;
  const e = edge(teal);
  return `<g transform="translate(${x},${y}) scale(${s})">
    <rect x="-30" y="-176" width="60" height="30" rx="7" fill="${dark}" stroke="${edge(dark)}" stroke-width="2"/>
    <rect x="-22" y="-148" width="44" height="18" fill="${shade(teal, -0.1)}" stroke="${e}" stroke-width="2"/>
    <path d="M-38,-128 Q-38,-134 -26,-134 L26,-134 Q38,-134 38,-128 L38,-8 Q38,0 28,0 L-28,0 Q-38,0 -38,-8 Z" fill="${teal}" stroke="${e}" stroke-width="2.4"/>
    <rect x="-38" y="-108" width="76" height="76" fill="${white}" stroke="${edge(white)}" stroke-width="1.6"/>
    ${txt(0, -80, 17, teal, 'KERB', { track: 2 })}${txt(0, -62, 8.5, dark, 'FOAM CLEANER', { track: 1, weight: 700 })}
    <rect x="-38" y="-46" width="76" height="9" fill="${org}"/>
    <path d="M-30,-120 L-30,-12" stroke="#fff" stroke-opacity=".28" stroke-width="5" stroke-linecap="round"/>
  </g>`;
}
function brush(x: number, y: number, s: number, rot: number, spec: ArtSpec): string {
  const { overlay: white, accent: org, midsole: dark, outsole: kraft } = spec;
  return `<g transform="translate(${x},${y}) rotate(${rot}) scale(${s})">
    <rect x="-90" y="-20" width="130" height="40" rx="18" fill="${dark}" stroke="${edge(dark)}" stroke-width="2"/>
    <rect x="-70" y="-4" width="60" height="8" rx="4" fill="${org}"/>
    <rect x="30" y="-24" width="62" height="48" rx="8" fill="${kraft}" stroke="${edge(kraft)}" stroke-width="2"/>
    ${Array.from({ length: 6 }, (_, i) => `<path d="M${38 + i * 9},-22 L${38 + i * 9},22" stroke="${shade(kraft, -0.25)}" stroke-width="2.4"/>`).join('')}
    <rect x="30" y="-24" width="62" height="10" rx="4" fill="${white}" opacity=".4"/>
  </g>`;
}
function cloth(x: number, y: number, s: number, spec: ArtSpec): string {
  const { overlay: white, accent: org, upper: teal } = spec;
  return `<g transform="translate(${x},${y}) scale(${s})">
    <path d="M-70,-4 L-62,-92 L66,-96 L72,-2 Z" fill="${white}" stroke="${edge(white)}" stroke-width="2.2" stroke-linejoin="round"/>
    <path d="M-66,-30 L69,-34 M-64,-62 L68,-66" stroke="${org}" stroke-width="5"/>
    <path d="M-70,-4 L-62,-92 L-50,-90 L-58,-2 Z" fill="${teal}" opacity=".16"/>
    <path d="M-70,-4 L72,-2 L72,6 L-70,8 Z" fill="${shade(white, -0.12)}" stroke="${edge(white)}" stroke-width="1.6"/>
  </g>`;
}
function tin(x: number, y: number, w: number, h: number, spec: ArtSpec): string {
  const { upper: teal, overlay: white, accent: org } = spec;
  const e = edge(teal);
  return `<g transform="translate(${x},${y})">
    <rect x="0" y="${-h}" width="${w}" height="${h}" rx="14" fill="${teal}" stroke="${e}" stroke-width="2.4"/>
    <rect x="0" y="${-h}" width="${w}" height="${h * 0.26}" rx="14" fill="${mix(teal, '#ffffff', 0.14)}" stroke="${e}" stroke-width="2.4"/>
    <rect x="${w * 0.1}" y="${-h * 0.66}" width="${w * 0.5}" height="${h * 0.44}" rx="8" fill="${white}" stroke="${edge(white)}" stroke-width="1.6"/>
    ${txt(w * 0.35, -h * 0.47, h * 0.2, teal, 'KERB', { track: 3 })}${txt(w * 0.35, -h * 0.33, h * 0.075, shade(teal, -0.4), 'SNEAKER CARE KIT', { track: 1.6, weight: 700 })}
    <rect x="${w * 0.66}" y="${-h * 0.62}" width="${w * 0.24}" height="${h * 0.36}" rx="8" fill="${org}"/>
    ${txt(w * 0.78, -h * 0.36, h * 0.34, '#ffffff', '+', { weight: 700 })}
  </g>`;
}

export function careKit(spec: ArtSpec, view: string): Piece {
  const { upper: teal, overlay: white, accent: org, midsole: dark } = spec;
  const defs = `<linearGradient id="bx" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".2"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".14"/></linearGradient>`;
  let body = '', bbox: [number, number, number, number] = [-20, -260, 360, 8];
  if (view === 'lateral') {
    body = tin(0, -20, 380, 180, spec) + bottle(322, 0, 1.05, spec) + brush(120, -24, 1, -4, spec);
    bbox = [-12, -222, 392, 8];
  } else if (view === 'medial') {
    body = bottle(60, 0, 1.2, spec) + cloth(200, 0, 1.25, spec) + brush(400, -20, 1.15, -78, spec);
    bbox = [0, -238, 470, 8];
  } else if (view === 'top') {
    body = [
      `<rect x="0" y="-250" width="300" height="190" rx="16" fill="${teal}" stroke="${edge(teal)}" stroke-width="2.4"/>`,
      `<rect x="16" y="-234" width="268" height="158" rx="10" fill="none" stroke="${mix(teal, '#ffffff', 0.25)}" stroke-width="2"/>`,
      txt(150, -160, 44, white, 'KERB', { track: 4 }), txt(150, -128, 14, white, 'SNEAKER CARE KIT', { track: 3, weight: 700 }),
      `<circle cx="372" cy="-196" r="38" fill="${dark}" stroke="${edge(dark)}" stroke-width="2.4"/><circle cx="372" cy="-196" r="26" fill="${org}"/><circle cx="372" cy="-196" r="9" fill="${dark}"/>`,
      `<g transform="translate(360,-96) rotate(-8)"><rect x="-86" y="-26" width="172" height="52" rx="24" fill="${dark}"/><rect x="38" y="-30" width="64" height="60" rx="8" fill="${spec.outsole}" stroke="${edge(spec.outsole)}" stroke-width="2"/></g>`,
      `<rect x="40" y="-48" width="130" height="100" rx="6" transform="translate(0,-4)" fill="${white}" stroke="${edge(white)}" stroke-width="2"/><path d="M48,-30 L162,-30 M48,-2 L162,-2 M48,26 L162,26" stroke="${org}" stroke-width="5" transform="translate(0,-4)"/>`,
    ].join('');
    bbox = [-8, -258, 470, 60];
    body = body.replace('translate(0,-4)', 'translate(0,-4)');
  } else if (view === 'heel') {
    body = bottle(0, 0, 2.1, spec);
    bbox = [-90, -380, 90, 8];
  } else if (view === 'toe') {
    body = brush(0, -60, 2.2, 0, spec);
    bbox = [-210, -150, 230, 30];
  } else {
    const steps = ['1  Brush off loose dirt', '2  Work in the foam', '3  Wipe with the cloth', 'Not for suede.'];
    body = [
      `<rect x="0" y="-250" width="300" height="190" rx="16" fill="${shade(teal, -0.06)}" stroke="${edge(teal)}" stroke-width="2.4"/>`,
      txt(24, -208, 22, white, 'HOW TO USE', { anchor: 'start', track: 3 }),
      ...steps.map((s, i) => txt(24, -172 + i * 30 + (i === 3 ? 8 : 0), 17, i === 3 ? org : white, s, { anchor: 'start', weight: i === 3 ? 800 : 600, track: 0.4 })),
      `<rect x="224" y="-110" width="58" height="42" rx="4" fill="#f4f4f1"/>${Array.from({ length: 11 }, (_, i) => `<rect x="${229 + i * 4.4}" y="-105" width="${1.4 + (i % 3)}" height="32" fill="#1b1b1d"/>`).join('')}`,
    ].join('');
    bbox = [-8, -258, 308, 6];
  }
  body += view === 'lateral' || view === 'medial' ? '' : '';
  return { defs, body: `<g>${body}</g>`, bbox, ground: view === 'top' || view === 'sole' ? undefined : 0 };
}
export { luma };
