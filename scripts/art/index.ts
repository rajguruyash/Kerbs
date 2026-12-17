import type { ArtSpec } from '../../src/types.js';
import { lateral, PROFILES } from './lateral.js';
import { heel, sole, toe, top, type Piece, type Shoe } from './views.js';
import { careKit, surpriseBox } from './things.js';

export const ANGLES = ['lateral', 'medial', 'top', 'heel', 'toe', 'sole'] as const;
export type Angle = (typeof ANGLES)[number];
export const ANGLE_LABEL: Record<Angle, string> = { lateral: 'Outer side', medial: 'Inner side', top: 'From above', heel: 'Heel', toe: 'Toe', sole: 'Sole' };
const THING_LABEL: Record<Angle, string> = { lateral: 'Front', medial: 'Other side', top: 'From above', heel: 'Back', toe: 'Side', sole: 'Underneath' };

const CW = 800, CH = 560;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function piece(spec: ArtSpec, angle: Angle): Piece {
  const k = spec.archetype;
  if (k === 'box') return surpriseBox(spec, angle);
  if (k === 'kit') return careKit(spec, angle);
  const shoe = k as Shoe;
  switch (angle) {
    case 'lateral': {
      const p = PROFILES[shoe]!;
      const l = lateral(spec, p);
      return { defs: l.defs, body: l.body, bbox: [-8, -p.h - 8, 610, 6], ground: 0 };
    }
    case 'medial': {
      const p = PROFILES[shoe]!;
      const l = lateral(spec, p, { showMark: false });
      return { defs: l.defs, body: `<g transform="translate(602,0) scale(-1,1)">${l.body}</g>`, bbox: [-8, -p.h - 8, 610, 6], ground: 0 };
    }
    case 'top': return top(spec, shoe);
    case 'heel': return heel(spec, shoe);
    case 'toe': return toe(spec, shoe);
    case 'sole': return sole(spec, shoe);
  }
}

/** One SVG for one angle of one product. Transparent background, so the page decides what sits behind it. */
export function renderAngle(title: string, spec: ArtSpec, angle: Angle): string {
  const pc = piece(spec, angle);
  const [x0, y0, x1, y1] = pc.bbox;
  const bw = x1 - x0, bh = y1 - y0;
  const isThing = spec.archetype === 'box' || spec.archetype === 'kit';
  const cap = angle === 'heel' || angle === 'toe' ? 2.1 : isThing ? 1.9 : 1.5;
  const s = Math.min((CW - 2 * 64) / bw, (CH - 2 * 70) / bh, cap);
  const cx = CW / 2, cy = CH / 2 - 14;
  const tx = cx - (x0 + bw / 2) * s, ty = cy - (y0 + bh / 2) * s;
  const groundY = (pc.ground !== undefined ? ty + pc.ground * s : ty + y1 * s) + 3;
  const label = (isThing ? THING_LABEL : ANGLE_LABEL)[angle];
  const aria = esc(`${title}, ${label.toLowerCase()}`);
  const shRx = Math.min(CW * 0.42, bw * s * 0.5);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CW} ${CH}" role="img" aria-label="${aria}">`,
    `<title>${aria}</title>`,
    `<defs><radialGradient id="sh"><stop offset="0" stop-color="#000" stop-opacity=".30"/><stop offset=".6" stop-color="#000" stop-opacity=".1"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>${pc.defs}</defs>`,
    `<ellipse cx="${cx}" cy="${groundY.toFixed(1)}" rx="${shRx.toFixed(1)}" ry="${(shRx * 0.075).toFixed(1)}" fill="url(#sh)"/>`,
    `<g transform="translate(${tx.toFixed(2)},${ty.toFixed(2)}) scale(${s.toFixed(4)})" stroke-linejoin="round">${pc.body}</g>`,
    `</svg>`,
  ].join('');
}
