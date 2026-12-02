// Generates Sparky's eye sprites from measurements of sparky-references/eyes.png (screen-right eye = character LEFT).
// Coordinates: cell 256x256 px = 14 cm. Angle 0 = outer side, 90 = up, 180 = inner (nose) side.
// Usage: node gen_eyes.mjs
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const OUT = d => path.join(here, 'sprites', d);

export const EYE = {
  cx: 128, cy: 128, R: 92,                 // eye half-width in px (eye ~10 cm wide)
  // silhouette radius / R, every 15 deg from 0, measured from the reference alpha
  sil: [1.0, .967, .959, .95, .95, .959, .967, .983, .975, .975, .967, .983, .992, 1.033, 1.074, 1.083, 1.033, .959, .975, .983, 1.025, 1.058, 1.058, 1.025],
  // upper-lid arc thickness (fraction of eye width) by angle; spans outer-bottom -> top -> inner
  lid: [[-60, 0], [-52, .03], [-35, .07], [0, .09], [45, .1], [90, .105], [125, .097], [150, .065], [166, 0]],
  // lavender lid shadow just inside the arc
  lav: [[-26, 0], [-8, .03], [30, .045], [90, .05], [135, .042], [162, 0]],
  // iris in eye-box units (0..1, y down)
  iris: { u: 0.325, v: 0.58, rx: 0.345, ry: 0.405 },
};

export const C = { line: '#2A0F04', lav: '#D9D5F2', white: '#FFFFFF' };

export function silR(deg) {
  const s = EYE.sil, n = s.length, x = (((deg % 360) + 360) % 360) / 15;
  const i = Math.floor(x), t = x - i;
  const p = k => s[((i + k) % n + n) % n];
  const [p0, p1, p2, p3] = [p(-1), p(0), p(1), p(2)];  // Catmull-Rom (periodic)
  return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}
export function profile(knots, deg) {
  if (deg <= knots[0][0] || deg >= knots[knots.length - 1][0]) return 0;
  for (let k = 0; k < knots.length - 1; k++) {
    const [a, va] = knots[k], [b, vb] = knots[k + 1];
    if (deg >= a && deg <= b) { const t = (deg - a) / (b - a), s = t * t * (3 - 2 * t); return va + (vb - va) * s; }
  }
  return 0;
}
const pt = (deg, rPx) => {
  const a = deg * Math.PI / 180;
  return [EYE.cx + Math.cos(a) * rPx, EYE.cy - Math.sin(a) * rPx];
};
const poly = pts => 'M' + pts.map(p => p[0].toFixed(2) + ',' + p[1].toFixed(2)).join(' L') + ' Z';

export function silhouettePath(scaleY = 1) {
  const pts = [];
  for (let d = 0; d < 360; d += 2) { const [x, y] = pt(d, silR(d) * EYE.R); pts.push([x, EYE.cy + (y - EYE.cy) * scaleY]); }
  return poly(pts);
}
// band between radius offsets (in eye-width fractions) along an angle range
export function band(fromDeg, toDeg, inner, outer) {
  const W = 2 * EYE.R, a = [], b = [];
  for (let d = fromDeg; d <= toDeg + 1e-6; d += 1) {
    const r = silR(d) * EYE.R;
    a.push(pt(d, r - outer(d) * W)); b.push(pt(d, r - inner(d) * W));
  }
  return poly([...a, ...b.reverse()]);
}

export const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n${body}\n</svg>\n`;

export function eyeOpen() {
  const lidT = d => profile(EYE.lid, d), lavT = d => profile(EYE.lav, d);
  // lavender lid shadow lives in the white layer, so the iris covers it
  const white = svg(256, 256, [
    `  <defs><clipPath id="s"><path d="${silhouettePath()}"/></clipPath></defs>`,
    `  <path d="${silhouettePath()}" fill="${C.white}"/>`,
    `  <g clip-path="url(#s)"><path d="${band(-28, 164, d => lidT(d) - 0.01, d => lidT(d) + lavT(d))}" fill="${C.lav}"/></g>`,
  ].join('\n'));
  const line = svg(256, 256, [
    // lid extends 1.5px past the silhouette so no white fringe shows outside it
    `  <path d="${band(-60, 166, d => -0.008 * Math.min(1, lidT(d) / 0.02), lidT)}" fill="${C.line}"/>`,
  ].join('\n'));
  return { white, line };
}

export function eyeClosed() {
  // soft downward lid line, thick in the middle, tapered ends (same ink as the open lid)
  const x0 = 40, x1 = 216, y = 140, sag = 26, th = 15;
  const body = `  <path d="M${x0},${y} Q128,${y + 2 * sag} ${x1},${y} Q128,${y + 2 * sag - th * 2} ${x0},${y} Z" fill="${C.line}" stroke="${C.line}" stroke-width="3" stroke-linejoin="round"/>`;
  return { white: svg(256, 256, ''), line: svg(256, 256, body) };
}

export function iris() {
  // iris cell 256 px = 9.4 cm; eye is ~10.06 cm wide / 9.73 cm tall
  const pxcm = 256 / 9.4, ew = 10.06, eh = 9.73;
  const rx = EYE.iris.rx * ew * pxcm, ry = EYE.iris.ry * eh * pxcm;
  const P = (du, dv) => [128 + du * ew * pxcm, 128 + dv * eh * pxcm];
  const [pcx, pcy] = P(0.31 - EYE.iris.u, 0.52 - EYE.iris.v);
  const [h1x, h1y] = P(0.24 - EYE.iris.u, 0.385 - EYE.iris.v);
  const [h2x, h2y] = P(0.14 - EYE.iris.u, 0.57 - EYE.iris.v);
  const prx = 0.225 * ew * pxcm, pry = 0.31 * eh * pxcm;
  return svg(256, 256, `  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="0.25" y2="1">
      <stop offset="0" stop-color="#241004"/><stop offset="0.45" stop-color="#4E2408"/><stop offset="0.8" stop-color="#9A5214"/><stop offset="1" stop-color="#D08424"/>
    </linearGradient>
    <radialGradient id="p" cx="0.45" cy="0.4" r="0.6"><stop offset="0.8" stop-color="#070201"/><stop offset="1" stop-color="#1A0903"/></radialGradient>
  </defs>
  <g transform="rotate(7 128 128)">
    <ellipse cx="128" cy="128" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="url(#g)"/>
    <ellipse cx="${pcx.toFixed(1)}" cy="${pcy.toFixed(1)}" rx="${prx.toFixed(1)}" ry="${pry.toFixed(1)}" fill="url(#p)"/>
    <ellipse cx="128" cy="128" rx="${(rx - 4).toFixed(1)}" ry="${(ry - 4).toFixed(1)}" fill="none" stroke="#1C0A02" stroke-width="8"/>
  </g>
  <circle cx="${h1x.toFixed(1)}" cy="${h1y.toFixed(1)}" r="${(0.11 * ew * pxcm).toFixed(1)}" fill="#FFFFFF"/>
  <circle cx="${h2x.toFixed(1)}" cy="${h2y.toFixed(1)}" r="${(0.042 * ew * pxcm).toFixed(1)}" fill="#FFFFFF"/>`);
}

if (process.argv[1] && process.argv[1].endsWith('gen_eyes.mjs')) {
  const o = eyeOpen(), c = eyeClosed();
  fs.writeFileSync(path.join(OUT('eyeWhite'), '00_open.svg'), o.white);
  fs.writeFileSync(path.join(OUT('eyeLine'), '00_open.svg'), o.line);
  fs.writeFileSync(path.join(OUT('eyeWhite'), '02_closed.svg'), c.white);
  fs.writeFileSync(path.join(OUT('eyeLine'), '02_closed.svg'), c.line);
  fs.writeFileSync(path.join(OUT('iris'), '00_normal.svg'), iris());
  // iris centre in FaceUV cm, from the eye centre (cell centre) and measured offset
  const L = JSON.parse(fs.readFileSync(path.join(here, 'layout.json'), 'utf8'));
  const [ecu, ecv] = L.layers.eyeWhite.centerCm, ewcm = 2 * EYE.R / 256 * L.layers.eyeWhite.sizeCm[0];
  L.layers.iris.centerCm = [+(ecu + (EYE.iris.u - 0.5) * ewcm).toFixed(3), +(ecv - (EYE.iris.v - 0.5) * ewcm * 0.967).toFixed(3)];
  fs.writeFileSync(path.join(here, 'layout.json'), JSON.stringify(L, null, 2));
  console.log('eyes generated; iris centre cm', L.layers.iris.centerCm);
}



