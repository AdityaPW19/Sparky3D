// Phase 5: generates the full Sparky expression sprite set into sprites/<layer>/<index>_<name>.svg
// Eye states are all derived from the measured open eye (gen_eyes.mjs): same silhouette, cut by lid curves.
// Character-LEFT orientation (mirrored by the shader for the right side): inner/nose side = small x, outer = large x.
// Usage: node gen_face.mjs && node build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { EYE, C, svg, silhouettePath, band, profile, eyeOpen, eyeClosed, iris } from './gen_eyes.mjs';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1'));
const layout = JSON.parse(fs.readFileSync(path.join(here, 'layout.json'), 'utf8'));

function write(layer, idx, name, content) {
  const dir = path.join(here, 'sprites', layer);
  fs.mkdirSync(dir, { recursive: true });
  const pre = String(idx).padStart(2, '0') + '_';
  // never overwrite hand edits: a PNG, or an SVG marked "manual" in its file name
  if (fs.readdirSync(dir).some(f => f.startsWith(pre) && (f.endsWith('.png') || f.includes('manual')))) return;
  for (const f of fs.readdirSync(dir)) if (f.startsWith(String(idx).padStart(2, '0') + '_')) fs.unlinkSync(path.join(dir, f));
  fs.writeFileSync(path.join(dir, `${String(idx).padStart(2, '0')}_${name}.svg`), content);
}

const existing = (layer, i) => { const d = path.join(here, 'sprites', layer); const f = fs.readdirSync(d).find(n => n.startsWith(String(i).padStart(2, '0') + '_') && n.endsWith('.svg')); return f ? fs.readFileSync(path.join(d, f), 'utf8') : svg(256, 170, ''); };
// ------------------------------------------------------------------ eyes
const SIL = silhouettePath();
const lidT = d => profile(EYE.lid, d);
const ARC = band(-60, 166, d => -0.008 * Math.min(1, lidT(d) / 0.02), lidT);
const LID_W = 20;               // lid stroke width (px) for cut lids, ~ the measured arc thickness
const LAV_W = 26;               // lavender under a cut lid (half of it is visible)
const q = (a, c, b) => `M${a[0]},${a[1]} Q${c[0]},${c[1]} ${b[0]},${b[1]}`;
const below = (a, c, b) => `${q(a, c, b)} L${b[0]},300 L${a[0]},300 Z`;   // region under a curve
const above = (a, c, b) => `${q(a, c, b)} L${b[0]},-40 L${a[0]},-40 Z`;    // region over a curve

/**
 * Lidded eye: opening = silhouette ∩ below(upper) ∩ above(lower).
 * upper/lower: [inner, control, outer] points of a quadratic lid curve (curves extend past the eye).
 */
function lidded({ upper, lower = null, scale = 1, extraLine = '', extraWhite = '', hideIris = false, inOpening = '' }) {
  const tf = scale === 1 ? '' : ` transform="translate(128 128) scale(${scale}) translate(-128 -128)"`;
  const clipU = upper ? `<clipPath id="u"><path d="${below(...upper)}"/></clipPath>` : '';
  const clipL = lower ? `<clipPath id="l"><path d="${above(...lower)}"/></clipPath>` : '';
  const defs = `<defs><clipPath id="s"><path d="${SIL}"/></clipPath>${clipU}${clipL}</defs>`;
  const wrapU = s => upper ? `<g clip-path="url(#u)">${s}</g>` : s;
  const wrapL = s => lower ? `<g clip-path="url(#l)">${s}</g>` : s;
  const lavOpen = band(-28, 164, d => lidT(d) - 0.01, d => lidT(d) + profile(EYE.lav, d));
  const opening = wrapL(wrapU(`<path d="${SIL}" fill="${C.white}"/>` +
    (upper ? `<g clip-path="url(#s)"><path d="${q(...upper)}" stroke="${C.lav}" stroke-width="${LAV_W}" fill="none"/></g>`
           : `<g clip-path="url(#s)"><path d="${lavOpen}" fill="${C.lav}"/></g>`) + extraWhite));
  const white = hideIris ? '' : `<g${tf}>${opening}</g>`;
  const line = `<g${tf}>${hideIris ? opening : ''}${wrapL(wrapU(`<path d="${ARC}" fill="${C.line}"/>`))}` +
    (upper ? `<g clip-path="url(#s)"><path d="${q(...upper)}" stroke="${C.line}" stroke-width="${LID_W}" fill="none"/></g>` : '') +
    (lower ? `<g clip-path="url(#s)">${wrapU(`<path d="${q(...lower)}" stroke="${C.line}" stroke-width="7" fill="none" stroke-linecap="round"/>`)}</g>` : '') +
    (inOpening ? `<g clip-path="url(#s)">${wrapL(wrapU(inOpening))}</g>` : '') + `${extraLine}</g>`;
  return { white: svg(256, 256, defs + white), line: svg(256, 256, defs + line) };
}
// closed-type eyes: no white (iris hidden), only a drawn line
const closedEye = body => ({ white: svg(256, 256, ''), line: svg(256, 256, body) });
// tapered crescent stroke: thick in the middle, pointed ends
function crescent(a, b, bulge, thick) {
  const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
  return `<path d="M${a[0]},${a[1]} Q${mx},${my - 2 * bulge} ${b[0]},${b[1]} Q${mx},${my - 2 * bulge + 2 * thick} ${a[0]},${a[1]} Z" fill="${C.line}" stroke="${C.line}" stroke-width="5" stroke-linejoin="round"/>`;
}
const pool = `<path d="M30,176 Q70,166 100,174 T160,172 T236,170 L236,260 L30,260 Z" fill="#8FD6FF" fill-opacity="0.78"/>` +
  `<path d="M60,182 Q90,176 118,182" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round" fill="none" opacity="0.9"/>`;
const tearBead = `<path d="M206,196 C194,214 196,232 208,234 C220,232 222,214 206,196 Z" fill="#8FD6FF" stroke="#3B9FE0" stroke-width="3"/>`;
const spiral = (() => {
  let d = 'M128,132'; for (let t = 0; t <= 4.2 * Math.PI; t += 0.2) { const r = 4 + 9.5 * t; d += ` L${(128 + r * Math.cos(t)).toFixed(1)},${(132 + r * Math.sin(t)).toFixed(1)}`; }
  return `<path d="${d}" stroke="${C.line}" stroke-width="9" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
})();

const EYES = [
  ['open', eyeOpen()],
  ['half', lidded({ upper: [[10, 112], [128, 92], [246, 112]] })],
  ['closed', eyeClosed()],
  ['happy', closedEye(crescent([46, 164], [210, 164], 46, 17))],
  ['wide', lidded({ upper: null, scale: 1.09 })],
  ['angry', lidded({ upper: [[10, 156], [128, 112], [246, 58]] })],
  ['sad', lidded({ upper: [[10, 64], [128, 96], [246, 150]] })],
  ['sleepy', lidded({ upper: [[10, 142], [128, 128], [246, 142]] })],
  ['squint', lidded({ upper: [[10, 116], [128, 86], [246, 116]], lower: [[10, 196], [128, 150], [246, 196]] })],
  ['dizzy', lidded({ upper: null, hideIris: true, inOpening: spiral })],
  ['crying', lidded({ upper: [[10, 70], [128, 92], [246, 140]], inOpening: pool, extraLine: tearBead })],
  ['tight', closedEye(`<path d="M206,82 L66,140 L206,198" stroke="${C.line}" stroke-width="18" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`)],
  ['annoyed', lidded({ upper: [[10, 120], [128, 118], [246, 120]] })],
  ['smug', lidded({ upper: [[10, 128], [128, 110], [246, 118]], lower: [[10, 206], [128, 172], [246, 206]] })],
  ['shocked', lidded({ upper: null, scale: 1.12 })],
  ['wince', closedEye(crescent([44, 128], [212, 128], -30, 15) + `<path d="M40,96 L18,84 M44,150 L20,160" stroke="${C.line}" stroke-width="7" stroke-linecap="round"/>`)],
];
EYES.forEach(([name, e], i) => { write('eyeWhite', i, name, e.white); write('eyeLine', i, name, e.line); });

// ------------------------------------------------------------------ irises (cell 256 = 9.4 cm, not mirrored)
const IRIS = [
  ['normal', iris()],
  ['heart', svg(256, 256, `<path d="M128,214 C60,166 34,128 40,92 C46,56 96,44 128,86 C160,44 210,56 216,92 C222,128 196,166 128,214 Z" fill="#F0384E" stroke="#9E1428" stroke-width="7" stroke-linejoin="round"/>
  <ellipse cx="86" cy="92" rx="22" ry="15" fill="#FFFFFF" transform="rotate(-30 86 92)"/><circle cx="72" cy="124" r="8" fill="#FFFFFF"/>`)],
  ['star', svg(256, 256, (() => {
    let d = ''; for (let k = 0; k < 10; k++) { const r = k % 2 ? 44 : 100, a = -Math.PI / 2 + k * Math.PI / 5; d += `${k ? 'L' : 'M'}${(128 + r * Math.cos(a)).toFixed(1)},${(134 + r * Math.sin(a)).toFixed(1)} `; }
    return `<path d="${d}Z" fill="#FFC81E" stroke="#C8640A" stroke-width="8" stroke-linejoin="round"/><circle cx="104" cy="112" r="14" fill="#FFFFFF"/>`;
  })())],
  ['tiny', svg(256, 256, `<circle cx="128" cy="128" r="34" fill="#2A1206" stroke="#140602" stroke-width="5"/><circle cx="118" cy="116" r="10" fill="#FFFFFF"/>`)],
];
IRIS.forEach(([n, s], i) => write('iris', i, n, s));

// ------------------------------------------------------------------ brows (cell 256x128 = 11 x 5.5 cm), inner = left
const RED = '#E8231B';
const brow = d => svg(256, 128, `<path d="${d}" fill="${RED}" stroke="${RED}" stroke-width="18" stroke-linejoin="round"/>`);
const BROWS = [
  ['neutral', 'M58,94 C62,30 194,30 198,94 C188,58 68,58 58,94 Z'],
  ['raised', 'M60,90 C64,14 192,14 196,90 C186,44 70,44 60,90 Z'],
  ['angry', 'M50,104 Q118,58 208,34 Q126,80 50,104 Z'],
  ['sad', 'M50,40 Q142,36 206,100 Q136,64 50,40 Z'],
  ['worried', 'M50,34 C104,22 150,62 206,96 C150,80 104,48 50,34 Z'],
  ['determined', 'M50,90 Q128,52 208,58 Q128,74 50,90 Z'],
  ['flat', 'M56,76 Q128,64 200,76 Q128,72 56,76 Z'],
  ['skeptic', 'M54,92 C84,40 170,18 204,46 C170,40 96,56 54,92 Z'],
];
BROWS.forEach(([n, d], i) => write('brow', i, n, brow(d)));

// ------------------------------------------------------------------ mouths (cell 256x170 = 14 x 9.3 cm)
const INK = '#3A1205', CAV = '#6A2A0C', TEETH = '#F6EDC8', TONGUE = '#EC6E56', TONGUE_D = '#D2483C';
let mid = 0;
function open(shape, { teethTop = null, teethBot = null, tongue = null, extra = '', corners = null } = {}) {
  const id = 'c' + (mid++);
  const inner = [
    teethTop ? `<path d="${teethTop}" fill="${TEETH}"/>` : '',
    teethBot ? `<path d="${teethBot}" fill="${TEETH}"/>` : '',
    tongue ? `<ellipse cx="${tongue[0]}" cy="${tongue[1]}" rx="${tongue[2] + 8}" ry="${tongue[3] + 6}" fill="${TONGUE_D}"/><ellipse cx="${tongue[0]}" cy="${tongue[1] + 5}" rx="${tongue[2]}" ry="${tongue[3]}" fill="${TONGUE}"/>` : '',
  ].join('');
  return svg(256, 170, `<defs><clipPath id="${id}"><path d="${shape}"/></clipPath></defs>
  <path d="${shape}" fill="${CAV}"/><g clip-path="url(#${id})">${inner}</g>
  <path d="${shape}" fill="none" stroke="${INK}" stroke-width="7" stroke-linejoin="round"/>
  ${corners ? `<path d="${corners}" stroke="${INK}" stroke-width="7" stroke-linecap="round" fill="none"/>` : ''}${extra}`);
}
const line = (d, w = 10, extra = '') => svg(256, 170, `<path d="${d}" stroke="${INK}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" fill="none"/>${extra}`);
const teethRow = (x0, x1, y, h) => `M${x0},${y - 20} L${x1},${y - 20} L${x1},${y} Q128,${y + h * 0.4} ${x0},${y} Z`;

const SMILE_OPEN = 'M48,36 Q128,48 208,36 C210,114 166,150 128,150 C90,150 46,114 48,36 Z';
const MOUTHS = [
  ['smile', existing('mouth', 0)],
  ['open_smile', existing('mouth', 1)],
  ['laugh', open('M34,30 Q128,50 222,30 C224,124 174,164 128,164 C82,164 32,124 34,30 Z',
    { teethTop: 'M30,24 Q128,46 226,24 L226,50 Q128,70 30,50 Z', tongue: [128, 162, 70, 46], corners: 'M24,24 Q30,28 36,31 M232,24 Q226,28 220,31' })],
  ['grin', open('M40,46 Q128,64 216,46 Q210,124 128,128 Q46,124 40,46 Z',
    { teethTop: 'M30,30 L226,30 L226,88 Q128,98 30,88 Z', teethBot: 'M30,92 Q128,102 226,92 L226,140 L30,140 Z',
      extra: `<path d="M44,88 Q128,100 212,88" stroke="${INK}" stroke-width="4" fill="none"/>`, corners: 'M32,40 Q36,46 42,48 M224,40 Q220,46 214,48' })],
  ['frown', line('M60,104 Q128,56 196,104', 10, `<path d="M50,110 Q54,104 62,104 M206,110 Q202,104 194,104" stroke="${INK}" stroke-width="7" stroke-linecap="round" fill="none"/>`)],
  ['wail', open('M58,66 Q128,34 198,66 Q216,120 196,150 Q128,166 60,150 Q40,120 58,66 Z',
    { teethTop: 'M50,40 Q128,22 206,40 L206,74 Q128,52 50,74 Z', tongue: [128, 160, 60, 30] })],
  ['pout', line('M98,96 Q128,80 158,96', 9, `<path d="M108,104 Q128,120 148,104" stroke="${INK}" stroke-width="6" stroke-linecap="round" fill="none"/>`)],
  ['smirk', line('M76,92 Q146,110 196,70', 10, `<path d="M190,62 Q200,64 204,74" stroke="${INK}" stroke-width="7" stroke-linecap="round" fill="none"/>`)],
  ['surprised_o', open('M128,48 C168,48 172,84 168,110 C164,140 148,150 128,150 C108,150 92,140 88,110 C84,84 88,48 128,48 Z',
    { teethTop: 'M80,40 L176,40 L176,62 Q128,70 80,62 Z', tongue: [128, 150, 34, 22] })],
  ['scared', open('M48,70 Q66,58 84,70 T120,70 T156,70 T192,70 T214,68 L214,104 Q196,116 178,104 T142,104 T106,104 T70,104 T44,104 Z',
    { teethTop: 'M30,40 L226,40 L226,120 L30,120 Z', extra: `<path d="M84,70 L84,104 M120,70 L120,104 M156,70 L156,104 M192,70 L192,104" stroke="${INK}" stroke-width="3"/>` })],
  ['tongue', open('M58,40 Q128,52 198,40 C198,98 164,120 128,120 C92,120 58,98 58,40 Z',
    { teethTop: 'M50,34 Q128,48 206,34 L206,56 Q128,70 50,56 Z',
      extra: `<path d="M120,104 Q118,156 146,160 Q174,158 170,104 Z" fill="${TONGUE}" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/><path d="M145,112 L145,140" stroke="${TONGUE_D}" stroke-width="4" stroke-linecap="round"/>` })],
  ['gritted', open('M56,58 Q128,46 200,58 L204,112 Q128,124 52,112 Z',
    { teethTop: 'M40,40 L216,40 L216,130 L40,130 Z',
      extra: `<path d="M54,86 Q128,80 202,86 M90,54 L90,118 M128,50 L128,122 M166,54 L166,118" stroke="${INK}" stroke-width="4" fill="none"/>` })],
  ['flat', line('M78,86 L178,86')],
  ['kiss', line('M118,58 Q150,68 126,86 Q150,102 118,114', 9)],
  // ---- visemes (talking)
  ['v_mbp', line('M84,82 Q128,94 172,82', 10, `<path d="M112,96 Q128,104 144,96" stroke="${INK}" stroke-width="5" stroke-linecap="round" fill="none"/>`)],
  ['v_a', open('M78,46 Q128,56 178,46 C180,116 152,140 128,140 C104,140 76,116 78,46 Z',
    { teethTop: 'M70,40 Q128,54 186,40 L186,60 Q128,72 70,60 Z', tongue: [128, 140, 40, 26] })],
  ['v_e', open('M54,56 Q128,68 202,56 C198,98 162,114 128,114 C94,114 58,98 54,56 Z',
    { teethTop: 'M44,48 Q128,64 212,48 L212,72 Q128,84 44,72 Z', teethBot: 'M40,104 Q128,92 216,104 L216,130 L40,130 Z' })],
  ['v_i', open('M64,64 Q128,72 192,64 Q190,98 128,102 Q66,98 64,64 Z',
    { teethTop: 'M50,50 L206,50 L206,82 Q128,88 50,82 Z', teethBot: 'M50,84 Q128,90 206,84 L206,110 L50,110 Z' })],
  ['v_o', open('M128,52 C160,52 162,82 160,102 C158,126 146,134 128,134 C110,134 98,126 96,102 C94,82 96,52 128,52 Z',
    { tongue: [128, 136, 26, 16] })],
  ['v_u', open('M128,66 C146,66 150,82 148,94 C146,108 138,112 128,112 C118,112 110,108 108,94 C106,82 110,66 128,66 Z',
    { extra: `<path d="M100,72 L94,66 M156,72 L162,66 M100,106 L94,112 M156,106 L162,112" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>` })],
  ['v_fv', open('M70,62 Q128,72 186,62 Q180,100 128,104 Q76,100 70,62 Z',
    { teethTop: 'M60,50 L196,50 L196,84 Q128,92 60,84 Z', extra: `<path d="M80,94 Q128,110 176,94" stroke="${INK}" stroke-width="6" stroke-linecap="round" fill="none"/>` })],
  ['v_l', open('M74,50 Q128,60 182,50 C182,110 154,130 128,130 C102,130 74,110 74,50 Z',
    { teethTop: 'M66,44 Q128,58 190,44 L190,62 Q128,74 66,62 Z', extra: `<ellipse cx="128" cy="78" rx="26" ry="14" fill="${TONGUE}"/>`, tongue: [128, 134, 34, 18] })],
  ['v_th', open('M76,66 Q128,74 180,66 Q176,100 128,104 Q80,100 76,66 Z',
    { teethTop: 'M66,56 L190,56 L190,80 Q128,86 66,80 Z', extra: `<path d="M108,86 Q128,108 148,86 Z" fill="${TONGUE}" stroke="${INK}" stroke-width="4"/>` })],
  ['sad_open', open('M88,100 Q128,66 168,100 Q164,126 128,128 Q92,126 88,100 Z', { tongue: [128, 132, 30, 14] })],
];
MOUTHS.forEach(([n, s], i) => write('mouth', i, n, s));

// ------------------------------------------------------------------ overlays (cell 256 = 16 cm, centre (8.62,-1), mirrored)
const OV = [
  ['tears', svg(256, 256, `
  <path d="M96,182 C88,206 104,226 94,256 L122,256 C128,228 110,206 116,182 Z" fill="#8FD6FF" fill-opacity="0.92" stroke="#3B9FE0" stroke-width="3"/>
  <path d="M150,186 C146,204 156,222 150,248 L170,248 C174,224 162,206 166,186 Z" fill="#8FD6FF" fill-opacity="0.92" stroke="#3B9FE0" stroke-width="3"/>
  <path d="M102,196 L100,220" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round"/>`)],
  ['blush', svg(256, 256, `
  <ellipse cx="170" cy="196" rx="34" ry="18" fill="#FF5A5A" fill-opacity="0.5"/>
  <path d="M152,206 L162,186 M168,208 L178,188 M184,206 L194,186" stroke="#E83C3C" stroke-width="4" stroke-linecap="round" opacity="0.85"/>`)],
  ['sweat', svg(256, 256, `
  <path d="M222,22 C206,48 204,66 222,70 C240,66 238,48 222,22 Z" fill="#8FD6FF" stroke="#3B9FE0" stroke-width="4" stroke-linejoin="round"/>
  <path d="M216,50 Q214,58 218,62" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round" fill="none"/>`)],
  ['anger', svg(256, 256, `<g transform="translate(222 34)" stroke="#E8231B" stroke-width="7" stroke-linecap="round" fill="none">
  <path d="M-20,-6 Q-8,-6 -6,-20"/><path d="M20,-6 Q8,-6 6,-20"/><path d="M-20,6 Q-8,6 -6,20"/><path d="M20,6 Q8,6 6,20"/></g>`)],
];
OV.forEach(([n, s], i) => write('overlay', i, n, s));

// ------------------------------------------------------------------ nose (cell 256x128 = 4 x 2 cm), from sparky-references/nose.png
const noseSvg = (sy = 1) => svg(256, 128, `<defs><linearGradient id="n" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#FFA62E"/><stop offset="1" stop-color="#F57A10"/></linearGradient></defs>
  <g transform="translate(128 64) scale(1 ${sy}) translate(-128 -64)">
  <ellipse cx="128" cy="66" rx="112" ry="50" fill="url(#n)" stroke="#C94A06" stroke-width="10"/>
  <ellipse cx="128" cy="56" rx="84" ry="26" fill="#FF9A1E" opacity="0.6"/>
  <ellipse cx="124" cy="40" rx="44" ry="15" fill="#FFF2B8"/></g>`);
const NOSES = [['normal', noseSvg(1)], ['scrunch', noseSvg(0.72)]];
NOSES.forEach(([n, s], i) => write('nose', i, n, s));

// ------------------------------------------------------------------ layout: state names + overlay cell
layout.states.eye = [...EYES.map(e => e[0])];
layout.states.mouth = MOUTHS.map(m => m[0]);
layout.states.iris = IRIS.map(m => m[0]);
layout.states.brow = BROWS.map(m => m[0]);
layout.states.overlay = OV.map(m => m[0]);
layout.states.nose = NOSES.map(m => m[0]);
// nose sits in the free area right of the mouth block; reference: 2.6 x 1.5 cm, centred just below the eye line
layout.layers.nose = { x: 1024, y: 1536, cols: 2, rows: 1, cw: 256, ch: 128, sizeCm: [4.25, 2.2], centerCm: [0.0, -2.9], mirror: false };
layout.layers.brow.rows = 2;
layout.layers.overlay.sizeCm = [16, 16];
layout.layers.overlay.centerCm = [8.62, -1.0];
fs.writeFileSync(path.join(here, 'layout.json'), JSON.stringify(layout, null, 2));
console.log(`eyes ${EYES.length}, irises ${IRIS.length}, brows ${BROWS.length}, mouths ${MOUTHS.length}, overlays ${OV.length}`);




