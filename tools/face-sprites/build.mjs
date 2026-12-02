// Build face_atlas.png from sprites/<layer>/<index>_<name>.svg using layout.json.
// Usage: node build.mjs [--preview eye=0,mouth=0,brow=0,iris=0]
import fs from 'node:fs';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const layout = JSON.parse(fs.readFileSync(path.join(here, 'layout.json'), 'utf8'));
const A = layout.atlasSize;
const outDir = path.join(here, 'out');
fs.mkdirSync(outDir, { recursive: true });

function loadSprites(layer) {
  const dir = path.join(here, 'sprites', layer);
  if (!fs.existsSync(dir)) return {};
  const res = {};
  const L = layout.layers[layer];
  const files = fs.readdirSync(dir).sort((a, b) => (a.endsWith('.png') ? 1 : 0) - (b.endsWith('.png') ? 1 : 0));
  for (const f of files) {
    const m = f.match(/^(\d+)_.*\.(svg|png)$/);
    if (!m) continue;
    // hand-painted PNG (same cell size) overrides the generated SVG of the same index
    res[+m[1]] = m[2] === 'svg' ? fs.readFileSync(path.join(dir, f), 'utf8')
      : `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${L.cw}" height="${L.ch}"><image width="${L.cw}" height="${L.ch}" preserveAspectRatio="none" href="data:image/png;base64,${fs.readFileSync(path.join(dir, f)).toString('base64')}"/></svg>`;
  }
  return res;
}

let uid = 0;
// Strip the outer <svg> and namespace ids so cells can share one document.
function inner(svg) {
  const p = `c${uid++}_`;
  const body = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  return body.replace(/id="([^"]+)"/g, `id="${p}$1"`).replace(/url\(#([^)]+)\)/g, `url(#${p}$1)`).replace(/href="#([^"]+)"/g, `href="#${p}$1"`);
}

const cells = [];
const manifest = {};
for (const [name, L] of Object.entries(layout.layers)) {
  const sprites = loadSprites(name);
  manifest[name] = Object.keys(sprites).map(Number).sort((a, b) => a - b);
  for (const [k, svg] of Object.entries(sprites)) {
    const i = +k;
    if (i >= L.cols * L.rows) throw new Error(`${name}: state ${i} exceeds grid`);
    const col = i % L.cols, row = Math.floor(i / L.cols);
    const x = L.x + col * L.cw, y = L.y + row * L.ch;
    cells.push(`<svg x="${x}" y="${y}" width="${L.cw}" height="${L.ch}" viewBox="0 0 ${L.cw} ${L.ch}" overflow="hidden">${inner(svg)}</svg>`);
  }
}
const atlasSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${A}" height="${A}" viewBox="0 0 ${A} ${A}">${cells.join('\n')}</svg>`;
fs.writeFileSync(path.join(outDir, 'face_atlas.png'), new Resvg(atlasSvg, { background: 'rgba(0,0,0,0)' }).render().asPng());
fs.writeFileSync(path.join(outDir, 'face_manifest.json'), JSON.stringify({ layout, present: manifest }, null, 1));
console.log('atlas written; states present:', JSON.stringify(manifest));

// ---- flat 2D preview of the face (FaceUV centimetres -> pixels), front view
const arg = (process.argv.find(a => a.startsWith('--preview=')) || '--preview=').slice(10);
const st = Object.fromEntries(arg.split(',').filter(Boolean).map(s => s.split('=')).map(([k, v]) => [k, +v]));
const S = +(process.env.PX_PER_CM || 24), W = Math.round(40 * S), H = Math.round(36 * S), ox = W / 2, oy = 18 * S; // u in [-20,20], v in [-18,18]
const all = Object.fromEntries(Object.keys(layout.layers).map(n => [n, loadSprites(n)]));
function place(layer, state, side) {
  const L = layout.layers[layer]; const svg = all[layer][state]; if (!svg) return '';
  const [cu, cv] = L.centerCm; const [su, sv] = L.sizeCm;
  const m = side < 0 && L.mirror ? -1 : 1;
  const u = side * cu, x = ox + (u - su / 2) * S, y = oy - (cv + sv / 2) * S;
  const t = m < 0 ? `translate(${x + su * S},${y}) scale(-1,1)` : `translate(${x},${y})`;
  return `<g transform="${t}"><svg width="${su * S}" height="${sv * S}" viewBox="0 0 ${L.cw} ${L.ch}" preserveAspectRatio="none">${inner(svg)}</svg></g>`;
}
const parts = [];
for (const side of [1, -1]) {
  parts.push(place('eyeWhite', st.eye ?? 0, side));
  const mid = `m${side > 0 ? 'L' : 'R'}`;
  parts.push(`<mask id="${mid}" mask-type="alpha">${place('eyeWhite', st.eye ?? 0, side)}</mask><g mask="url(#${mid})">${place('iris', st.iris ?? 0, side)}</g>`);
  parts.push(place('eyeLine', st.eye ?? 0, side));
  parts.push(place('brow', st.brow ?? 0, side));
}
parts.push(place('mouth', st.mouth ?? 0, 1));
const nose = `<ellipse cx="${ox + 1.0 * S}" cy="${oy + 2.7 * S}" rx="${1.3 * S}" ry="${0.8 * S}" fill="#F28A2E"/>`;
const preview = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#F7C31C"/>${nose}${parts.join('')}</svg>`;
fs.writeFileSync(path.join(outDir, 'preview.png'), new Resvg(preview).render().asPng());
console.log('preview written', st);

