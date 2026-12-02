// Contact sheet of every face state as a mini face on skin colour. Usage: node sheet.mjs out/sheet.png
import fs from 'node:fs';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const L = JSON.parse(fs.readFileSync(path.join(here, 'layout.json'), 'utf8'));
const load = layer => { const Ly = L.layers[layer], d = path.join(here, 'sprites', layer), r = {};
  for (const f of fs.readdirSync(d).sort((a, b) => (a.endsWith('.png') ? 1 : 0) - (b.endsWith('.png') ? 1 : 0)))
    r[+f.slice(0, 2)] = f.endsWith('.svg') ? fs.readFileSync(path.join(d, f), 'utf8') : `<svg xmlns="http://www.w3.org/2000/svg" width="${Ly.cw}" height="${Ly.ch}"><image width="${Ly.cw}" height="${Ly.ch}" href="data:image/png;base64,${fs.readFileSync(path.join(d, f)).toString('base64')}"/></svg>`;
  return r; };
const S = { nose: load('nose'), eyeWhite: load('eyeWhite'), eyeLine: load('eyeLine'), iris: load('iris'), brow: load('brow'), mouth: load('mouth'), overlay: load('overlay') };
let uid = 0;
const inner = svg => { const p = `z${uid++}_`; return svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/id="([^"]+)"/g, `id="${p}$1"`).replace(/url\(#([^)]+)\)/g, `url(#${p}$1)`); };

const PX = 9; // px per cm in a tile
function place(layer, st, side, ox, oy, extraT = '') {
  const Ly = L.layers[layer], s = S[layer][st]; if (!s) return '';
  const [cu, cv] = Ly.centerCm, [su, sv] = Ly.sizeCm, flip = side < 0 && Ly.mirror;
  const x = ox + (side * cu - su / 2) * PX, y = oy - (cv + sv / 2) * PX;
  const t = flip ? `translate(${x + su * PX},${y}) scale(-1,1)` : `translate(${x},${y})`;
  return `<g transform="${t}${extraT}"><svg width="${su * PX}" height="${sv * PX}" viewBox="0 0 ${Ly.cw} ${Ly.ch}" preserveAspectRatio="none" overflow="visible">${inner(s)}</svg></g>`;
}
function face({ eye = 0, iris = 0, brow = 0, mouth = 0, nose = 0, ov = [] }, ox, oy) {
  let g = '';
  for (const side of [1, -1]) {
    const m = `m${uid++}`;
    g += place('eyeWhite', eye, side, ox, oy);
    g += `<mask id="${m}" mask-type="alpha">${place('eyeWhite', eye, side, ox, oy)}</mask><g mask="url(#${m})">${place('iris', iris, side, ox, oy)}</g>`;
    g += place('eyeLine', eye, side, ox, oy) + place('brow', brow, side, ox, oy);
    for (const o of ov) g += place('overlay', o, side, ox, oy);
  }
  return g + place('nose', nose, 1, ox, oy) + place('mouth', mouth, 1, ox, oy);
}
const tiles = [];
const st = L.states;
st.eye.forEach((n, i) => tiles.push([`eye ${i} ${n}`, { eye: i }]));
st.iris.forEach((n, i) => tiles.push([`iris ${i} ${n}`, { iris: i }]));
st.brow.forEach((n, i) => tiles.push([`brow ${i} ${n}`, { brow: i, mouth: 12 }]));
st.mouth.forEach((n, i) => tiles.push([`mouth ${i} ${n}`, { mouth: i }]));
st.overlay.forEach((n, i) => tiles.push([`fx ${i} ${n}`, { ov: [i] }]));
const TW = 300, TH = 270, cols = 8, rows = Math.ceil(tiles.length / cols);
let body = '';
tiles.forEach(([label, s], i) => {
  const x = (i % cols) * TW, y = Math.floor(i / cols) * TH;
  body += `<rect x="${x + 3}" y="${y + 3}" width="${TW - 6}" height="${TH - 6}" rx="14" fill="#F9C51E"/>`;
  body += `<svg x="${x}" y="${y}" width="${TW}" height="${TH}" overflow="hidden">${face(s, TW / 2, 118)}</svg>`;
  body += `<text x="${x + 12}" y="${y + TH - 12}" font-family="Segoe UI, Arial" font-size="20" fill="#5A2A00">${label}</text>`;
});
const out = process.argv[2] || path.join(here, 'out', 'sheet.png');
fs.writeFileSync(out, new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${cols * TW}" height="${rows * TH}"><rect width="100%" height="100%" fill="#333"/>${body}</svg>`, { font: { loadSystemFonts: true } }).render().asPng());
console.log('sheet', out, tiles.length, 'tiles');


