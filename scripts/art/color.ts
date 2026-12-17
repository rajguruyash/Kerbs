export type RGB = [number, number, number];

export const hex2rgb = (h: string): RGB => {
  const s = h.replace('#', '');
  const n = s.length === 3 ? s.split('').map((c) => c + c).join('') : s;
  return [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16)) as RGB;
};
export const rgb2hex = (c: RGB) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export const mix = (a: string, b: string, t: number) => {
  const x = hex2rgb(a), y = hex2rgb(b);
  return rgb2hex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t) as RGB);
};
/** t > 0 lightens towards white, t < 0 darkens towards black. */
export const shade = (c: string, t: number) => (t >= 0 ? mix(c, '#ffffff', t) : mix(c, '#000000', -t));
export const luma = (c: string) => { const [r, g, b] = hex2rgb(c); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; };
/** An outline colour that reads on this fill: darker for light fills, a lighter edge for near-black fills. */
export const edge = (c: string) => (luma(c) < 0.16 ? shade(c, 0.28) : luma(c) > 0.82 ? shade(c, -0.34) : shade(c, -0.42));
/** Text colour that reads on a fill. */
export const ink = (c: string) => (luma(c) > 0.55 ? '#16161a' : '#ffffff');
