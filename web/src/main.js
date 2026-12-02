import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { zipSync } from 'fflate';
import { Sparky, FACE_STATES } from './sparky.js';
import runtimeSrc from './sparky.js?raw';

const $ = s => document.querySelector(s);
const isMobile = matchMedia('(pointer: coarse)').matches || innerWidth < 760;
const toast = (t, ms = 1600) => { const e = $('#toast'); e.textContent = t; e.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('show'), ms); };

// ------------------------------------------------------------------ renderer / scene
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isMobile, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: location.search.includes('test') });
renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.05, 60);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.53; controls.minDistance = 0.6; controls.maxDistance = 9;
const hemi = new THREE.HemisphereLight(0xffffff, 0x3a3a48, 1.6); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffffff, 1.6); scene.add(sun);
const amb = new THREE.AmbientLight(0xffffff, 0.3); scene.add(amb);
{ const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.8; pm.dispose(); }

// ------------------------------------------------------------------ load
const manager = new THREE.LoadingManager();
manager.onProgress = (url, a, b) => { $('#loadtxt').textContent = `Loading Sparky… ${a}/${b}`; };
const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
const [gltf, garageGltf, atlas, layout, meta] = await Promise.all([
  loader.loadAsync('./sparky_web.glb'), loader.loadAsync('./garage.glb'),
  new THREE.TextureLoader(manager).loadAsync('./face_atlas.png'),
  fetch('./face_layout.json').then(r => r.json()), fetch('./sparky_clips.json').then(r => r.json()),
]);
atlas.colorSpace = THREE.SRGBColorSpace; atlas.generateMipmaps = false; atlas.minFilter = THREE.LinearFilter;
const sparky = new Sparky(gltf, atlas, layout, meta);
window.sparky = sparky;

// garage: floor at y=0, centred
const garage = garageGltf.scene; scene.add(garage);
let gbox = new THREE.Box3().setFromObject(garage);
const gc = gbox.getCenter(new THREE.Vector3());
const down = new THREE.Raycaster(new THREE.Vector3(gc.x, gbox.max.y - 0.05, gc.z), new THREE.Vector3(0, -1, 0));
const floorHit = down.intersectObject(garage, true).find(h => h.distance > 0.5);
const floorY = floorHit ? floorHit.point.y : gbox.min.y;
garage.position.set(-gc.x, -floorY, -gc.z); garage.updateMatrixWorld(true);
gbox = new THREE.Box3().setFromObject(garage);
let garageTris = 0; garage.traverse(o => { if (o.isMesh) { garageTris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; o.frustumCulled = true; } });

// actor wrapper: movement/rotation/scale live here, the glTF root stays untouched
const actor = new THREE.Group(); actor.add(sparky.root); scene.add(actor);
actor.updateMatrixWorld(true);
const feet = -new THREE.Box3().setFromObject(sparky.mesh, true).min.y;
let SIZE = 1.35;
const setSize = s => { SIZE = s; actor.scale.setScalar(s); sparky.root.position.y = feet; };
setSize(SIZE);
const HOME = new THREE.Vector3(0.35, 0, 0.6), HOME_CAM = new THREE.Vector3(-1.25, 1.5, -3.2);
actor.position.copy(HOME);
// blob shadow
const shadowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 4, 64, 64, 62); r.addColorStop(0, 'rgba(0,0,0,0.55)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c); })();
const blob = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.75), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
blob.rotation.x = -Math.PI / 2; blob.position.y = 0.003; scene.add(blob);

// ------------------------------------------------------------------ camera presets
const head = () => actor.position.clone().add(new THREE.Vector3(0, 0.75 * SIZE, 0));
const rel = (x, y, z) => new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), actor.rotation.y).add(actor.position);
const CAMS = {
  'Garage corner': () => ({ pos: HOME_CAM.clone().add(actor.position).sub(HOME), tgt: actor.position.clone().add(new THREE.Vector3(0.25, 0.75, 0.6)) }),
  'Front': () => ({ pos: rel(0, 0.75, 2.6), tgt: rel(0, 0.62, 0) }),
  'Face close-up': () => ({ pos: rel(0.12, 0.8 * SIZE, 1.15), tgt: rel(0, 0.76 * SIZE, 0) }),
  'Three-quarter': () => ({ pos: rel(1.6, 0.9, 1.9), tgt: rel(0, 0.6, 0) }),
  'Low hero': () => ({ pos: rel(-0.8, 0.25, 1.7), tgt: rel(0, 0.85, 0) }),
  'Back': () => ({ pos: rel(0.4, 1.0, -2.4), tgt: rel(0, 0.6, 0) }),
};
let camTween = null;
function keepInside(p) { const m = 0.25; p.x = THREE.MathUtils.clamp(p.x, gbox.min.x + m, gbox.max.x - m); p.z = THREE.MathUtils.clamp(p.z, gbox.min.z + m, gbox.max.z - m); p.y = THREE.MathUtils.clamp(p.y, 0.15, gbox.max.y - 0.3); return p; }
function setCam(name, instant = false) {
  const c = CAMS[name](); keepInside(c.pos); if (instant) { camera.position.copy(c.pos); controls.target.copy(c.tgt); controls.update(); return; }
  camTween = { from: camera.position.clone(), fromT: controls.target.clone(), to: c.pos, toT: c.tgt, t: 0 };
}
const HOME_YAW = Math.atan2(HOME_CAM.x - HOME.x, HOME_CAM.z - HOME.z) + 0.25;
actor.rotation.y = HOME_YAW;
setCam('Garage corner', true);
// ------------------------------------------------------------------ background modes
const BG = { mode: isMobile ? 'image' : 'garage', color: '#1d1d26', rt: null };
function captureBackground() {
  const w = renderer.domElement.width, h = renderer.domElement.height;
  BG.rt?.dispose(); BG.rt = new THREE.WebGLRenderTarget(w, h, { colorSpace: THREE.SRGBColorSpace });
  const vis = actor.visible, bv = blob.visible; actor.visible = false; blob.visible = false; garage.visible = true;
  scene.background = null; renderer.setRenderTarget(BG.rt); renderer.render(scene, camera); renderer.setRenderTarget(null);
  actor.visible = vis; blob.visible = bv; BG.rt.texture.colorSpace = THREE.SRGBColorSpace;
}
function setBackground(mode) {
  BG.mode = mode;
  if (mode === 'garage') { garage.visible = true; scene.background = null; renderer.setClearColor(0x000000, 1); }
  else if (mode === 'image') { captureBackground(); garage.visible = false; scene.background = BG.rt.texture; }
  else if (mode === 'color') { garage.visible = false; scene.background = new THREE.Color(BG.color); }
  else if (mode === 'transparent') { garage.visible = false; scene.background = null; renderer.setClearColor(0x000000, 0); document.body.style.background = 'repeating-conic-gradient(#2a2a2a 0 25%, #333 0 50%) 0 0/24px 24px'; return; }
  document.body.style.background = '';
}

// ------------------------------------------------------------------ lighting
const L = { az: -30, el: 40, intensity: 1, ambient: 1 };
function applyLight() {
  const a = THREE.MathUtils.degToRad(L.az), e = THREE.MathUtils.degToRad(L.el);
  const dir = new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
  sparky.uniforms.lightDir.value.copy(dir); sun.position.copy(dir.clone().multiplyScalar(5));
  sun.intensity = 1.6 * L.intensity; hemi.intensity = 1.6 * L.ambient; amb.intensity = 0.3 * L.ambient; scene.environmentIntensity = 0.8 * L.ambient;
  sparky.uniforms.brightness.value = 0.55 + 0.45 * L.intensity;
}
applyLight();

// ------------------------------------------------------------------ UI helpers
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) k.startsWith('on') ? e.addEventListener(k.slice(2), v) : k === 'html' ? (e.innerHTML = v) : e.setAttribute(k, v);
  for (const k of kids.flat()) if (k != null) e.append(k);
  return e;
}
const slider = (label, min, max, step, val, fn, fmt = v => (+v).toFixed(2)) => {
  const v = h('span', { class: 'v' }, fmt(val));
  const i = h('input', { type: 'range', min, max, step, value: val, oninput: e => { v.textContent = fmt(e.target.value); fn(+e.target.value); } });
  return h('div', { class: 'row' }, h('label', {}, label), i, v);
};
const check = (label, val, fn) => {
  const i = h('input', { type: 'checkbox', onchange: e => fn(e.target.checked) }); i.checked = val;
  return h('label', { class: 'chk' }, i, label);
};
const select = (label, opts, val, fn) => {
  const s = h('select', { onchange: e => fn(e.target.value) }, ...opts.map(o => { const op = h('option', { value: Array.isArray(o) ? o[0] : o }, Array.isArray(o) ? o[1] : o); return op; }));
  s.value = val; return h('div', { class: 'row' }, h('label', {}, label), s);
};
const pretty = n => n.replace(/_/g, ' ').replace(/\b123\b/, '1·2·3');
const resetBtn = (label, fn) => h('button', { class: 'reset', onclick: () => { fn(); toast(label + ' reset'); } }, '↺ Reset ' + label.toLowerCase());
const btnGroups = { body: [], face: [] };
function markOn(fam, name) { for (const b of btnGroups[fam]) b.classList.toggle('on', b.dataset.n === name); }

// ------------------------------------------------------------------ playback
function playBody(name) {
  stopReel(false);
  if (game.on && !['jump'].includes(name)) game.emote = true;
  sparky.play(name, { fade: 0.3 }); updateNow();
}
function updateNow() {
  $('#nowBody').textContent = pretty(sparky.current.body || '');
  $('#nowFace').textContent = sparky.manualFace ? 'custom face' : pretty(sparky.current.face || '');
  markOn('body', sparky.current.body); markOn('face', sparky.current.face);
}
sparky.onOneShotDone = () => { game.emote = false; updateNow(); };
sparky.play('idle');

// ------------------------------------------------------------------ Animate tab
const CATS = {
  'Idle, sit & lie': ['idle', 'idle_breathe_big', 'idle_look_around', 'idle_yawn', 'idle_impatient', 'sit_down', 'sit_floor', 'lie_side', 'lie_back'],
  'Talk & teach': ['talk', 'explain', 'point', 'count_123', 'think', 'nod_yes', 'shake_no', 'encourage', 'thumbs_up', 'thumbs_down', 'clap'],
  'Emotes': ['wave', 'laugh', 'cheer', 'victory', 'salute', 'namaste', 'bow', 'tease', 'surprised', 'shocked', 'scared', 'confused', 'shrug', 'angry', 'sad', 'cry'],
  'Dance & tricks': ['dance_bounce', 'dance_disco', 'dance_wave', 'jump', 'backflip'],
  'Locomotion (in place)': ['walk', 'run', 'walk_back', 'strafe_left', 'strafe_right', 'turn_left', 'turn_right'],
};
{
  const t = $('#tab-anim');
  for (const [cat, list] of Object.entries(CATS)) {
    t.append(h('h4', {}, cat));
    const g = h('div', { class: 'grid' });
    for (const n of list) {
      if (!sparky.clips.body[n]) continue;
      const once = meta.clips['body_' + n]?.loop === false;
      const b = h('button', { 'data-n': n, title: once ? 'plays once, then returns to the last loop' : 'loop', onclick: () => playBody(n) }, pretty(n), once ? h('span', { class: 'once' }, ' ¹') : null);
      btnGroups.body.push(b); g.append(b);
    }
    t.append(g);
  }
  const autoChk = check('Auto face (each animation brings its own expression)', true, v => { sparky.autoFace = v; });
  const flameSel = select('Flames layer', Object.keys(sparky.clips.flames).map(n => [n, pretty(n)]), 'idle', v => sparky.playFlames(v));
  t.prepend(resetBtn('Animation', () => {
    autoChk.querySelector('input').checked = true; sparky.autoFace = true; flameSel.querySelector('select').value = 'idle';
    sparky.setSpeed(1); $('#speed').value = 1; $('#speedv').textContent = '1×'; sparky.playFace('neutral'); playBody('idle');
  }));
  t.append(h('h4', {}, 'Layers'), autoChk, flameSel,
    h('p', { class: 'note' }, '¹ one-shot: plays once then returns to the last looping animation. Body, face and flames are separate layers, so any face works with any body animation (Face tab).'));
}

// ------------------------------------------------------------------ Face tab
{
  const t = $('#tab-face');
  t.append(h('h4', {}, 'Face animations'));
  const g = h('div', { class: 'grid' });
  for (const n of Object.keys(sparky.clips.face).sort()) {
    const b = h('button', { 'data-n': n, onclick: () => { sparky.faceLocked = lockChk.querySelector('input').checked; sparky.playFace(n); updateNow(); } }, pretty(n));
    btnGroups.face.push(b); g.append(b);
  }
  const lockChk = check('Keep this face when the body animation changes', false, v => { sparky.faceLocked = v; });
  t.append(g, lockChk);
  // manual builder
  const F0 = { eye: 0, eyeR: null, brow: 0, mouth: 0, iris: 0, nose: 0, fx: [0, 0, 0, 0], squash: 0, browUp: 0, browTilt: 0, pupil: 0, blink: true };
  const F = structuredClone(F0);
  const apply = () => { sparky.setManualFace({ ...F, fx: [...F.fx] }); updateNow(); };
  const opts = arr => arr.map((n, i) => [i, `${i} · ${n}`]);
  const fb = h('div');
  const buildFace = () => fb.replaceChildren(h('h4', {}, 'Build a face (mix & match)'),
    select('Eyes', opts(FACE_STATES.eye), F.eye, v => { F.eye = +v; apply(); }),
    select('Right eye', [['', 'same as left'], ...opts(FACE_STATES.eye)], F.eyeR ?? '', v => { F.eyeR = v === '' ? null : +v; apply(); }),
    select('Brows', opts(FACE_STATES.brow), F.brow, v => { F.brow = +v; apply(); }),
    select('Mouth', opts(FACE_STATES.mouth), F.mouth, v => { F.mouth = +v; apply(); }),
    select('Iris', opts(FACE_STATES.iris), F.iris, v => { F.iris = +v; apply(); }),
    select('Nose', opts(FACE_STATES.nose), F.nose, v => { F.nose = +v; apply(); }),
    slider('Eye squash', -6, 3, 0.1, F.squash, v => { F.squash = v; apply(); }),
    slider('Brow height', -1.5, 2, 0.05, F.browUp, v => { F.browUp = v; apply(); }),
    slider('Brow tilt', -4, 4, 0.1, F.browTilt, v => { F.browTilt = v; apply(); }),
    slider('Pupil size', -5, 4, 0.1, F.pupil, v => { F.pupil = v; apply(); }),
    slider('Tears', 0, 1, 0.05, F.fx[0], v => { F.fx[0] = v; apply(); }),
    slider('Blush', 0, 1, 0.05, F.fx[1], v => { F.fx[1] = v; apply(); }),
    slider('Sweat', 0, 1, 0.05, F.fx[2], v => { F.fx[2] = v; F.fx[3] = 0; apply(); }),
    slider('Anger mark', 0, 1, 0.05, F.fx[3], v => { F.fx[3] = v; F.fx[2] = 0; apply(); }),
    check('Auto blink', F.blink, v => { F.blink = v; apply(); }),
    h('button', { onclick: apply }, 'Apply custom face'),
    h('p', { class: 'note' }, 'Custom faces override face animations until you pick a face animation again.'));
  t.prepend(resetBtn('Face', () => {
    Object.assign(F, structuredClone(F0)); lockChk.querySelector('input').checked = false; sparky.faceLocked = false;
    const pair = meta.pairs?.[sparky.current.body]?.face?.replace(/^face_/, '');
    sparky.playFace(sparky.clips.face[pair] ? pair : 'neutral'); buildFace(); updateNow();
  }));
  buildFace(); t.append(fb);
}

// ------------------------------------------------------------------ Track tab
const pointer = new THREE.Vector2(); let pointerSeen = false;
canvas.addEventListener('pointermove', e => { pointer.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); pointerSeen = true; });
const wander = { t: 0, p: new THREE.Vector3() };
function buildTrack() {
  const t = $('#tab-track');
  t.replaceChildren();
  t.append(resetBtn('Tracking', () => { Object.assign(sparky.track, { mode: 'off', head: 0.8, eyes: 1 }); buildTrack(); }),
    h('h4', {}, 'Eye & head tracking'),
    select('Look at', [['off', 'Off (animation only)'], ['pointer', 'Mouse / finger'], ['camera', 'The viewer (camera)'], ['wander', 'Wander around']], sparky.track.mode, v => { sparky.track.mode = v; }),
    slider('Head follow', 0, 1, 0.05, sparky.track.head, v => { sparky.track.head = v; }),
    slider('Eye follow', 0, 1, 0.05, sparky.track.eyes, v => { sparky.track.eyes = v; }),
    h('p', { class: 'note' }, 'Tracking is layered on top of any animation: the eyes lead, the head and neck follow with limits, so irises stay inside the eyes. Great for guided tutorials (“look at this button”).'),
    h('h4', {}, 'Tutorial helpers'),
    h('div', { class: 'grid two' },
      h('button', { onclick: () => { sparky.track.mode = 'camera'; playBody('talk'); toast('Talking to you 👋'); } }, 'Talk to viewer'),
      h('button', { onclick: () => { sparky.track.mode = 'pointer'; playBody('explain'); toast('Move the pointer – he presents it'); } }, 'Present & follow'),
      h('button', { onclick: () => { sparky.track.mode = 'camera'; playBody('point'); } }, 'Point at viewer'),
      h('button', { onclick: () => { sparky.track.mode = 'camera'; playBody('count_123'); } }, 'Count 1-2-3')));
}
buildTrack();

// ------------------------------------------------------------------ Game / play mode
const game = { on: false, keys: {}, vel: new THREE.Vector3(), yaw: HOME_YAW, joy: new THREE.Vector2(), state: 'idle', emote: false };
addEventListener('keydown', e => { game.keys[e.code] = true; if (game.on && e.code === 'Space') { e.preventDefault(); gameJump(); } });
addEventListener('keyup', e => { game.keys[e.code] = false; });
function gameJump() { if (sparky.current.body !== 'jump') { sparky.play('jump'); game.emote = true; updateNow(); } }
{
  const t = $('#tab-game');
  t.append(h('h4', {}, 'Play mode'),
    check('Enable play mode (walk him around the garage)', false, v => {
      game.on = v; $('#joy').classList.toggle('hidden', !v || !isMobile); $('#jumpBtn').classList.toggle('hidden', !v || !isMobile);
      if (v) { stopReel(false); toast(isMobile ? 'Use the joystick · ⤒ to jump' : 'WASD / arrows to move · Shift run · Space jump'); }
      else { sparky.play('idle'); }
    }),
    h('p', { class: 'note' }, 'Desktop: WASD / arrow keys move relative to the camera, hold Shift to run, Space to jump, 1–9 for quick emotes. Mobile: on-screen joystick (push far to run) and jump button. The camera follows him; orbit freely.'),
    h('h4', {}, 'Quick emotes (keys 1–9)'),
    h('div', { class: 'grid' }, ...['wave', 'thumbs_up', 'laugh', 'dance_bounce', 'cheer', 'shrug', 'angry', 'backflip', 'salute'].map((n, i) => h('button', { onclick: () => playBody(n) }, `${i + 1} ${pretty(n)}`))));
  addEventListener('keydown', e => {
    if (!game.on) return; const k = +e.key; const list = ['wave', 'thumbs_up', 'laugh', 'dance_bounce', 'cheer', 'shrug', 'angry', 'backflip', 'salute'];
    if (k >= 1 && k <= 9) playBody(list[k - 1]);
  });
  // joystick
  const joy = $('#joy'), stick = $('#stick'); let jid = null;
  const jmove = e => { const r = joy.getBoundingClientRect(); const x = (e.clientX - r.left - r.width / 2) / (r.width / 2), y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
    const v = new THREE.Vector2(x, y); if (v.length() > 1) v.normalize(); game.joy.copy(v); stick.style.transform = `translate(${v.x * 40}px, ${v.y * 40}px)`; };
  joy.addEventListener('pointerdown', e => { jid = e.pointerId; joy.setPointerCapture(jid); jmove(e); });
  joy.addEventListener('pointermove', e => { if (e.pointerId === jid) jmove(e); });
  const jend = () => { jid = null; game.joy.set(0, 0); stick.style.transform = ''; };
  joy.addEventListener('pointerup', jend); joy.addEventListener('pointercancel', jend);
  $('#jumpBtn').addEventListener('pointerdown', gameJump);
}
function updateGame(dt) {
  const k = game.keys;
  let ix = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0) + game.joy.x;
  let iy = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0) - game.joy.y;
  const mag = Math.min(1, Math.hypot(ix, iy)); const running = (k.ShiftLeft || k.ShiftRight) || Math.hypot(game.joy.x, game.joy.y) > 0.85;
  const camF = new THREE.Vector3(); camera.getWorldDirection(camF); camF.y = 0; camF.normalize();
  const camR = new THREE.Vector3().crossVectors(camF, new THREE.Vector3(0, 1, 0));
  const want = camF.multiplyScalar(iy).add(camR.multiplyScalar(ix));
  const busy = game.emote && sparky.current.body !== 'walk' && sparky.current.body !== 'run';
  if (mag > 0.1) game.emote = false;
  const speed = mag > 0.1 && !busy ? (running ? 2.1 : 0.9) * SIZE / 1.35 : 0;
  if (speed > 0) {
    want.normalize(); const target = Math.atan2(want.x, want.z);
    let d = target - game.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); game.yaw += d * (1 - Math.exp(-dt * 10));
    const step = want.multiplyScalar(speed * dt); const before = actor.position.clone(); actor.position.add(step);
    const m = 0.45; actor.position.x = THREE.MathUtils.clamp(actor.position.x, gbox.min.x + m, gbox.max.x - m); actor.position.z = THREE.MathUtils.clamp(actor.position.z, gbox.min.z + m, gbox.max.z - m);
    const moved = actor.position.clone().sub(before); camera.position.add(moved); controls.target.add(moved);
  }
  actor.rotation.y = game.yaw;
  const state = speed === 0 ? 'idle' : running ? 'run' : 'walk';
  if (!busy && state !== game.state) { game.state = state; sparky.play(state, { fade: 0.25 }); updateNow(); }
  else if (!busy && sparky.current.body !== state && !game.emote) { sparky.play(state, { fade: 0.25 }); updateNow(); }
}

// ------------------------------------------------------------------ Scene tab
let turntable = false, skeletonHelper = null;
const SCENE0 = { bg: BG.mode, color: BG.color, fov: camera.fov, size: SIZE, quality: String(Math.min(devicePixelRatio, isMobile ? 1.5 : 2)) };
let quality = SCENE0.quality;
function buildScene() {
  const t = $('#tab-scene');
  t.replaceChildren();
  t.append(resetBtn('Scene', () => {
    BG.color = SCENE0.color; setBackground(SCENE0.bg);
    turntable = false; controls.autoRotate = false; camera.fov = SCENE0.fov; camera.updateProjectionMatrix();
    setSize(SCENE0.size); blob.visible = true; quality = SCENE0.quality; renderer.setPixelRatio(Math.min(devicePixelRatio, +quality)); onResize();
    actor.position.copy(HOME); game.yaw = HOME_YAW; actor.rotation.y = HOME_YAW; setCam('Garage corner'); buildScene();
  }),
    h('h4', {}, 'Background'),
    select('Environment', [['garage', 'Sci-fi garage (3D)'], ['image', 'Garage (static image, fastest)'], ['color', 'Solid colour'], ['transparent', 'Transparent']], BG.mode, v => setBackground(v)),
    h('div', { class: 'row' }, h('label', {}, 'Colour'), h('input', { type: 'color', value: BG.color, oninput: e => { BG.color = e.target.value; if (BG.mode === 'color') setBackground('color'); } })),
    h('button', { onclick: () => { if (BG.mode === 'image') setBackground('image'); else toast('Switch to “static image” first'); } }, 'Re-capture static image from this view'),
    h('h4', {}, 'Camera'),
    h('div', { class: 'grid two' }, ...Object.keys(CAMS).map(n => h('button', { onclick: () => setCam(n) }, n))),
    check('Turntable (auto-rotate camera)', turntable, v => { turntable = v; controls.autoRotate = v; controls.autoRotateSpeed = 1.5; }),
    slider('Field of view', 25, 75, 1, camera.fov, v => { camera.fov = v; camera.updateProjectionMatrix(); }, v => v + '°'),
    h('h4', {}, 'Character'),
    slider('Size', 0.6, 2.4, 0.05, SIZE, v => setSize(v)),
    slider('Turn', -180, 180, 1, Math.round(THREE.MathUtils.radToDeg(Math.atan2(Math.sin(game.yaw), Math.cos(game.yaw)))), v => { game.yaw = THREE.MathUtils.degToRad(v); actor.rotation.y = game.yaw; }, v => v + '°'),
    check('Ground shadow', blob.visible, v => { blob.visible = v; }),
    h('button', { onclick: () => { actor.position.copy(HOME); game.yaw = HOME_YAW; actor.rotation.y = HOME_YAW; setCam('Garage corner'); } }, 'Reset position'),
    h('h4', {}, 'Quality'),
    select('Resolution', [['1', 'Low (1×)'], ['1.5', 'Medium (1.5×)'], ['2', 'High (2×)']], quality, v => { quality = v; renderer.setPixelRatio(Math.min(devicePixelRatio, +v)); onResize(); }));
}
buildScene();

// ------------------------------------------------------------------ Look tab
const L0 = { ...L };
const lookFile = () => ({ sparky: sparky.getLook(), scene: { light: { ...L }, exposure: renderer.toneMappingExposure } });
function buildLook() {
  const t = $('#tab-look'), U = sparky.uniforms, K = sparky.getLook();
  t.replaceChildren();
  const PRESETS = [['Classic', 0, 0, '#ff8a1f'], ['Blue flame', 0.55, 0.0, '#3b8cff'], ['Green', 0.25, 0.3, '#39d353'], ['Purple', 0.75, 0.15, '#a259ff'],
    ['Pink', 0.88, 0.45, '#ff5fa2'], ['Ice', 0.5, 0.85, '#7fe3ff'], ['Gold', 0.05, 0.6, '#ffd23f'], ['Red team', 0.97, 0.5, '#ff3b3b']];
  const sw = h('div', { class: 'swatches' }, ...PRESETS.map(([n, f, c, col]) => h('button', { title: n, style: `background:${col}`, onclick: () => { sparky.setLook({ flameHue: f, clothHue: c }); buildLook(); toast(n); } })));
  t.append(resetBtn('Look', () => { sparky.setLook(sparky.defaultLook); Object.assign(L, L0); applyLight(); renderer.toneMappingExposure = 1; buildLook(); }),
    h('h4', {}, 'Colour themes'), sw,
    slider('Flame & skin hue', 0, 1, 0.01, K.flameHue, v => { U.hueFlame.value = v; }),
    slider('Clothes hue', 0, 1, 0.01, K.clothHue, v => { U.hueCloth.value = v; }),
    slider('Saturation', 0, 2, 0.05, K.saturation, v => { U.satBoost.value = v; }),
    h('h4', {}, 'Cel shading'),
    slider('Shadow amount', -0.5, 0.8, 0.01, K.shadow, v => { U.threshold.value = v; }),
    h('div', { class: 'row' }, h('label', {}, 'Shadow colour'), h('input', { type: 'color', value: K.shadowColor, oninput: e => U.shadowTint.value.set(e.target.value) })),
    slider('Rim light', 0, 1, 0.05, K.rim, v => { U.rim.value = v; }),
    h('div', { class: 'row' }, h('label', {}, 'Rim colour'), h('input', { type: 'color', value: K.rimColor, oninput: e => U.rimColor.value.set(e.target.value) })),
    slider('Outline width', 0, 0.01, 0.0005, K.outlineWidth, v => sparky.setLook({ outlineWidth: v }), v => (v * 1000).toFixed(1) + 'mm'),
    h('div', { class: 'row' }, h('label', {}, 'Outline colour'), h('input', { type: 'color', value: K.outlineColor, oninput: e => sparky.outlineUniforms.color.value.set(e.target.value) })),
    h('h4', {}, 'Lighting'),
    slider('Light direction', -180, 180, 1, L.az, v => { L.az = v; applyLight(); }, v => v + '°'),
    slider('Light height', -10, 90, 1, L.el, v => { L.el = v; applyLight(); }, v => v + '°'),
    slider('Light intensity', 0.2, 2, 0.05, L.intensity, v => { L.intensity = v; applyLight(); }),
    slider('Room ambient', 0, 2.5, 0.05, L.ambient, v => { L.ambient = v; applyLight(); }),
    slider('Exposure', 0.3, 2, 0.05, renderer.toneMappingExposure, v => { renderer.toneMappingExposure = v; }),
    h('h4', {}, 'Use this look in your project'),
    h('div', { class: 'grid two' },
      h('button', { onclick: () => { navigator.clipboard.writeText(JSON.stringify(sparky.getLook(), null, 2)).then(() => toast('Copied – use sparky.setLook(…)'), () => toast('Clipboard blocked – use Download')); } }, 'Copy settings'),
      h('button', { onclick: () => saveBlob(new Blob([JSON.stringify(lookFile(), null, 2)], { type: 'application/json' }), 'sparky_look.json') }, 'Download sparky_look.json'),
      h('button', { onclick: () => lookInput.click() }, 'Load sparky_look.json')),
    h('p', { class: 'note' }, 'These settings are applied live by the Sparky shader (sparky.js). They are not baked into the GLB. To use them elsewhere, save sparky_look.json and call sparky.setLook(json.sparky). The zip in the Get tab includes your current look.'));
}
const lookInput = h('input', { type: 'file', accept: '.json,application/json', style: 'display:none', onchange: async e => {
  const f = e.target.files[0]; if (!f) return;
  try { const j = JSON.parse(await f.text()); sparky.setLook(j.sparky || j); if (j.scene?.light) { Object.assign(L, j.scene.light); applyLight(); } if (j.scene?.exposure) renderer.toneMappingExposure = j.scene.exposure; buildLook(); toast('Look loaded'); }
  catch { toast('Not a valid look file'); }
  e.target.value = '';
} });
document.body.append(lookInput);
buildLook();

// ------------------------------------------------------------------ Info tab
const statsEl = h('div', { class: 'stats' });
{
  const t = $('#tab-info'), s = sparky.stats;
  t.append(h('h4', {}, 'Live stats'), statsEl,
    h('h4', {}, 'Inspect'),
    check('Wireframe', false, v => { sparky.mesh.material.wireframe = v; sparky.outline.visible = !v; }),
    check('Show skeleton / rig', false, v => {
      if (v) { skeletonHelper = new THREE.SkeletonHelper(sparky.root); skeletonHelper.material.depthTest = false; skeletonHelper.material.linewidth = 2; scene.add(skeletonHelper); }
      else { scene.remove(skeletonHelper); skeletonHelper = null; }
    }),
    check('X-ray body (see the rig)', false, v => { const m = sparky.mesh.material; m.transparent = v; m.opacity = v ? 0.35 : 1; m.depthWrite = !v; sparky.outline.visible = !v; }),
    h('h4', {}, 'Model'),
    h('div', { class: 'stats' },
      h('div', {}, 'Triangles'), h('div', {}, s.tris.toLocaleString()), h('div', {}, 'Vertices'), h('div', {}, s.verts.toLocaleString()),
      h('div', {}, 'Bones (deforming)'), h('div', {}, `${s.bones} (${s.deformBones})`), h('div', {}, 'Fingers'), h('div', {}, 'thumb + 3 × 3 joints / hand'),
      h('div', {}, 'Max influences'), h('div', {}, '4 per vertex'), h('div', {}, 'Animation clips'), h('div', {}, `${Object.keys(sparky.clips.body).length} body · ${Object.keys(sparky.clips.face).length} face · ${Object.keys(sparky.clips.flames).length} flames`),
      h('div', {}, 'Face states'), h('div', {}, '16 eyes · 24 mouths · 8 brows · 4 irises · 2 noses · 4 fx'),
      h('div', {}, 'Garage triangles'), h('div', {}, Math.round(garageTris).toLocaleString())));
}
const clock = new THREE.Timer(); let fps = 0, frames = 0, acc = 0;
function updateStats() {
  const i = renderer.info;
  statsEl.replaceChildren(...[['FPS', fps.toFixed(0)], ['Draw calls', i.render.calls], ['Triangles drawn', i.render.triangles.toLocaleString()], ['Textures', i.memory.textures],
    ['Body', pretty(sparky.current.body || '')], ['Face', sparky.manualFace ? 'custom' : pretty(sparky.current.face || '')], ['Flames', pretty(sparky.current.flames || '')]].flatMap(([a, b]) => [h('div', {}, a), h('div', {}, String(b))]));
}

// ------------------------------------------------------------------ Get tab
{
  const t = $('#tab-get');
  const files = [['sparky_web.glb', 'Web-optimised model (meshopt, ~3 MB)'], ['sparky.glb', 'Full model + rig + all animations (uncompressed)'], ['face_atlas.png', 'Face sprite atlas'], ['face_layout.json', 'Atlas layout / state names'],
    ['sparky_clips.json', 'Clip list + face/flame pairings'], ['garage.glb', 'Sci-fi garage environment']];
  t.append(h('h4', {}, 'Download'));
  for (const [f, d] of files) {
    const a = h('a', { class: 'dl', href: './' + f, download: f }, h('b', {}, f), ' – ', d, h('span', {}, '…'));
    fetch('./' + f, { method: 'HEAD' }).then(r => { const n = +r.headers.get('content-length'); if (n) a.querySelector('span').textContent = (n / 1e6).toFixed(2) + ' MB'; }).catch(() => {});
    t.append(a);
  }
  t.append(h('a', { class: 'dl', href: '#', onclick: e => { e.preventDefault(); const b = new Blob([runtimeSrc], { type: 'text/javascript' }); saveBlob(b, 'sparky.js'); } }, h('b', {}, 'sparky.js'), ' – three.js runtime (face shader, layers, tracking)'));
  t.append(h('button', { onclick: downloadAll }, '⬇ Download everything (.zip)'));
  t.append(h('h4', {}, 'Use it in your project'), h('pre', {}, `import { Sparky } from './sparky.js';
const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('sparky_web.glb');
const atlas = await new THREE.TextureLoader().loadAsync('face_atlas.png');
atlas.colorSpace = THREE.SRGBColorSpace;
const layout = await (await fetch('face_layout.json')).json();
const meta = await (await fetch('sparky_clips.json')).json();
const sparky = new Sparky(gltf, atlas, layout, meta);
scene.add(gltf.scene);
sparky.play('wave');          // body + paired face + flames
sparky.playFace('laugh');     // any face over any body
sparky.track.mode = 'camera'; sparky.lookAt(camera.position);
// each frame: sparky.update(dt)`),
    h('p', { class: 'note' }, 'Clips are named body_*, face_* and flames_*. They animate separate bones, so play one of each at the same time. Face states are driven by control bones (ctl_*, shp_*), so they work in any glTF player that runs the Sparky shader.'));
}
function saveBlob(blob, name) { const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }
async function downloadAll() {
  toast('Preparing zip…');
  const names = ['sparky.glb', 'sparky_web.glb', 'face_atlas.png', 'face_layout.json', 'sparky_clips.json'];
  const files = {};
  for (const n of names) files[n] = new Uint8Array(await (await fetch('./' + n)).arrayBuffer());
  files['sparky.js'] = new TextEncoder().encode(runtimeSrc);
  files['sparky_look.json'] = new TextEncoder().encode(JSON.stringify(lookFile(), null, 2));
  files['README.txt'] = new TextEncoder().encode('Sparky 3D\n\nsparky.glb: mesh, 65-bone rig (fingers, flames), face control bones, body_/face_/flames_ animation clips.\nface_atlas.png + face_layout.json: face sprites read by the shader in sparky.js (three.js).\nsparky_clips.json: clip lengths, loop flags and default face/flame pairings.\n');
  saveBlob(new Blob([zipSync(files, { level: 6 })], { type: 'application/zip' }), 'sparky-3d.zip');
}

// ------------------------------------------------------------------ top bar, reel, screenshot
let paused = false;
$('#btnPlay').onclick = () => { paused = !paused; sparky.setPaused(paused); $('#btnPlay').textContent = paused ? '▶' : '⏸'; };
$('#speed').oninput = e => { sparky.setSpeed(+e.target.value); $('#speedv').textContent = (+e.target.value).toFixed(2).replace(/\.?0+$/, '') + '×'; };
$('#btnShot').onclick = () => { renderer.render(scene, camera); canvas.toBlob(b => saveBlob(b, 'sparky.png')); };
$('#btnFull').onclick = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
$('#btnReset').onclick = () => { if (game.on) document.querySelector('#tab-game input[type=checkbox]').click(); stopReel(false); document.querySelectorAll('.tab button.reset').forEach(b => b.click()); toast('Everything reset'); };
$('#btnPanel').onclick = () => { $('#panel').classList.toggle('closed'); document.body.classList.toggle('panel-closed'); };
if (isMobile) { $('#panel').classList.add('closed'); document.body.classList.add('panel-closed'); }
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => {
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x.id === 'tab-' + b.dataset.tab));
});
const REEL = ['wave', 'talk', 'explain', 'count_123', 'thumbs_up', 'laugh', 'dance_bounce', 'jump', 'surprised', 'confused', 'scared', 'angry', 'sad', 'cry', 'cheer',
  'tease', 'salute', 'namaste', 'dance_disco', 'backflip', 'shocked', 'idle_yawn', 'sit_down', 'think', 'victory', 'dance_wave', 'bow'];
const reel = { on: false, i: 0, t: 0 };
function stopReel(resetBtn = true) { if (!reel.on) return; reel.on = false; $('#btnReel').classList.remove('on'); controls.autoRotate = turntable; }
$('#btnReel').onclick = () => {
  if (reel.on) { stopReel(); return; }
  reel.on = true; reel.i = -1; reel.t = 0; $('#btnReel').classList.add('on'); controls.autoRotate = true; controls.autoRotateSpeed = 0.8; nextReel();
};
function nextReel() {
  reel.i = (reel.i + 1) % REEL.length; const n = REEL[reel.i];
  sparky.play(n, { fade: 0.35 }); updateNow(); toast(pretty(n), 1200);
  const m = meta.clips['body_' + n]; reel.t = Math.max(3.2, (m.frames / 24) * (m.loop === false ? 1.15 : 2)) / sparky.speed;
}

// ------------------------------------------------------------------ main loop
function onResize() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); if (BG.mode === 'image') setBackground('image'); }
addEventListener('resize', onResize);
setBackground(BG.mode);
const ray = new THREE.Raycaster();
renderer.setAnimationLoop(t => {
  clock.update(t); const dt = Math.min(clock.getDelta(), 0.05);
  if (camTween) {
    camTween.t = Math.min(1, camTween.t + dt * 1.6); const e = 1 - Math.pow(1 - camTween.t, 3);
    camera.position.lerpVectors(camTween.from, camTween.to, e); controls.target.lerpVectors(camTween.fromT, camTween.toT, e);
    if (camTween.t >= 1) camTween = null;
  }
  if (reel.on) { reel.t -= dt; if (reel.t <= 0) nextReel(); }
  if (game.on) updateGame(dt);
  // tracking target
  const T = sparky.track;
  if (T.mode === 'camera') sparky.lookAt(camera.position);
  else if (T.mode === 'pointer' && pointerSeen) {
    ray.setFromCamera(pointer, camera); const hp = head();
    const n = camera.getWorldDirection(new THREE.Vector3()).negate(); const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, hp.clone().add(n.clone().multiplyScalar(0.6)));
    const p = new THREE.Vector3(); if (ray.ray.intersectPlane(plane, p)) sparky.lookAt(p);
  } else if (T.mode === 'wander') {
    wander.t -= dt; if (wander.t <= 0) { wander.t = 1.5 + Math.random() * 2.5;
      const f = new THREE.Vector3(Math.sin(actor.rotation.y), 0, Math.cos(actor.rotation.y));
      wander.p.copy(head()).add(f.multiplyScalar(2)).add(new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.3) * 1.2, 0)); }
    sparky.lookAt(wander.p);
  }
  if (!paused) sparky.update(dt * 1); else sparky.update(0);
  blob.position.x = actor.position.x; blob.position.z = actor.position.z; blob.scale.setScalar(SIZE / 1.35);
  controls.update(dt);
  if (garage.visible || BG.mode === 'image') keepInside(camera.position);
  renderer.render(scene, camera);
  frames++; acc += dt; if (acc > 0.5) { fps = frames / acc; frames = 0; acc = 0; if ($('#tab-info').classList.contains('on')) updateStats(); }
});
$('#loading').classList.add('done');
window.app = { scene, camera, controls, renderer, actor, garage, setCam, setBackground, playBody };
if (import.meta.env.DEV && location.search.includes('test')) import('./harness.js').then(m => m.installHarness(window.app, sparky));






