// Sparky runtime for three.js
// - cel shader with face sprite atlas (FaceUV = TEXCOORD_1) + inverted-hull outline
// - layered animation: body_* + face_* + flames_* clips play simultaneously (disjoint bones)
// - head + eye tracking, manual face controls, auto-blink, hue/lighting controls
import * as THREE from 'three';

const STATE_BONES = ['ctl_mouth', 'ctl_nose', 'ctl_eye.L', 'ctl_eye.R', 'ctl_brow.L', 'ctl_brow.R', 'ctl_iris'];
const SHAPE_BONES = ['shp_eye.L', 'shp_eye.R', 'shp_brow.L', 'shp_brow.R', 'shp_pupil', 'ctl_fx', 'eye_target'];
const LAYER_ORDER = ['eyeWhite', 'eyeLine', 'iris', 'brow', 'overlay', 'mouth', 'nose'];
const key = n => n.replace(/[.\s]/g, '');

const vert = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
attribute vec2 uv1;
varying vec2 vUv; varying vec2 vFace; varying vec3 vN; varying vec3 vView;
void main() {
  vUv = uv;
  vFace = vec2(uv1.x, 1.0 - uv1.y);   // glTF flips V; FaceUV is centimetres on the head
  #include <skinbase_vertex>
  #include <begin_vertex>
  #include <beginnormal_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  vN = normalize(mat3(modelMatrix) * objectNormal);
  #include <project_vertex>
  vView = normalize(cameraPosition - (modelMatrix * vec4(transformed, 1.0)).xyz);
}`;

const frag = /* glsl */ `
#include <common>
uniform sampler2D baseMap; uniform sampler2D atlas;
uniform vec3 lightDir; uniform float threshold; uniform vec3 shadowTint; uniform float brightness;
uniform float hueFlame; uniform float hueCloth; uniform float satBoost; uniform float rim; uniform vec3 rimColor;
uniform vec4 Lc[7]; uniform vec4 Lg[7]; uniform vec2 Lm[7];
uniform float sMouth, sNose, sEyeL, sEyeR, sBrowL, sBrowR, sIris;
uniform vec2 gaze; uniform float pupil;
uniform float sqL, sqR, browOffL, browOffR, browRotL, browRotR;
uniform vec4 fx;
varying vec2 vUv; varying vec2 vFace; varying vec3 vN; varying vec3 vView;

vec3 rgb2hsv(vec3 c) {
  vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float d = q.x - min(q.w, q.y); float e = 1.0e-10;
  return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
}
vec3 hsv2rgb(vec3 c) { vec3 p = abs(fract(c.xxx + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0); return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y); }

vec4 cell(int l, float side, float state, vec2 off, float rot, vec2 scl) {
  vec4 c = Lc[l]; vec4 g = Lg[l]; vec2 m = Lm[l];
  float flip = (side < 0.0 && m.y > 0.5) ? -1.0 : 1.0;
  vec2 d = vec2((vFace.x - c.x * side - off.x) * flip, vFace.y - c.y - off.y);
  float cs = cos(rot), sn = sin(rot);
  vec2 r = vec2(d.x * cs + d.y * sn, d.y * cs - d.x * sn) / scl;
  vec2 cl = r / c.zw + 0.5;
  if (cl.x <= 0.0 || cl.x >= 1.0 || cl.y <= 0.0 || cl.y >= 1.0) return vec4(0.0);
  float s = floor(state + 0.5);
  float row = floor(s / m.x); float col = s - row * m.x;
  vec2 cc = clamp(cl, 1.0 / g.zw, 1.0 - 1.0 / g.zw);
  vec2 px = vec2(g.x + (col + cc.x) * g.z, g.y + row * g.w + (1.0 - cc.y) * g.w);
  return texture2D(atlas, vec2(px.x / 2048.0, 1.0 - px.y / 2048.0));
}
vec3 over(vec3 b, vec4 s) { return mix(b, s.rgb, s.a); }

void main() {
  vec3 col = texture2D(baseMap, vUv).rgb;
  // recolour: flame/skin hues and clothing hues are shifted independently
  vec3 hsv = rgb2hsv(col);
  float flameMask = step(0.3, hsv.y) * ((1.0 - smoothstep(0.17, 0.2, hsv.x)) + smoothstep(0.95, 0.97, hsv.x));
  float clothMask = step(0.25, hsv.y) * smoothstep(0.45, 0.5, hsv.x) * (1.0 - smoothstep(0.72, 0.76, hsv.x));
  hsv.x = fract(hsv.x + hueFlame * flameMask + hueCloth * clothMask);
  hsv.y = clamp(hsv.y * satBoost, 0.0, 1.0);
  col = hsv2rgb(hsv);
  if (vFace.x < 500.0) {
    for (int k = 0; k < 2; k++) {
      float side = k == 0 ? 1.0 : -1.0;
      float sEye = k == 0 ? sEyeL : sEyeR; float sq = k == 0 ? sqL : sqR;
      float sBrow = k == 0 ? sBrowL : sBrowR; float bo = k == 0 ? browOffL : browOffR; float br = k == 0 ? browRotL : browRotR;
      vec4 w = cell(0, side, sEye, vec2(0.0), 0.0, vec2(1.0, sq));
      col = over(col, w);
      vec4 ir = cell(2, side, sIris, gaze, 0.0, vec2(pupil));
      col = over(col, vec4(ir.rgb, ir.a * w.a));
      col = over(col, cell(1, side, sEye, vec2(0.0), 0.0, vec2(1.0, sq)));
      col = over(col, cell(3, side, sBrow, vec2(0.0, bo), br, vec2(1.0)));
      for (int f = 0; f < 4; f++) {
        float a = f == 0 ? fx.x : f == 1 ? fx.y : f == 2 ? fx.z : fx.w;
        if (a > 0.001) { vec4 o = cell(4, side, float(f), vec2(0.0), 0.0, vec2(1.0)); col = over(col, vec4(o.rgb, o.a * a)); }
      }
    }
    col = over(col, cell(6, 1.0, sNose, vec2(0.0), 0.0, vec2(1.0)));
    col = over(col, cell(5, 1.0, sMouth, vec2(0.0), 0.0, vec2(1.0)));
  }
  vec3 n = normalize(vN);
  float lit = step(threshold, dot(n, normalize(lightDir)));
  vec3 c = col * mix(shadowTint, vec3(1.0), lit) * brightness;
  float fr = pow(1.0 - max(dot(n, normalize(vView)), 0.0), 3.0);
  c += rimColor * rim * step(0.5, fr);
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

const outlineVert = /* glsl */ `
#include <common>
#include <skinning_pars_vertex>
uniform float width;
attribute vec2 uv1;
void main() {
  #include <skinbase_vertex>
  #include <begin_vertex>
  #include <beginnormal_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  transformed += normalize(objectNormal) * (uv1.x < 500.0 ? 0.0 : width);
  #include <project_vertex>
}`;
const outlineFrag = /* glsl */ `uniform vec3 color;
void main() { gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`;

export const FACE_STATES = {
  eye: ['open', 'half', 'closed', 'happy', 'wide', 'angry', 'sad', 'sleepy', 'squint', 'dizzy', 'crying', 'tight', 'annoyed', 'smug', 'shocked', 'wince'],
  brow: ['neutral', 'raised', 'angry', 'sad', 'worried', 'determined', 'flat', 'skeptic'],
  mouth: ['smile', 'open smile', 'laugh', 'grin', 'frown', 'wail', 'pout', 'smirk', 'surprised O', 'scared', 'tongue', 'gritted', 'flat', 'kiss',
    'M B P', 'A', 'E', 'I', 'O', 'U', 'F V', 'L', 'TH', 'sad open'],
  iris: ['normal', 'heart', 'star', 'tiny'],
  nose: ['normal', 'scrunch'],
};

export class Sparky {
  constructor(gltf, atlasTex, layout, meta = {}) {
    this.root = gltf.scene; this.meta = meta;
    this.root.traverse(o => { if (o.isSkinnedMesh) this.mesh = o; });
    const mesh = this.mesh; mesh.frustumCulled = false;
    this.skeleton = mesh.skeleton;
    this.bones = {}; this.skeleton.bones.forEach(b => { this.bones[key(b.name)] = b; });
    this.rest = {};
    for (const n of [...STATE_BONES, ...SHAPE_BONES]) {
      const b = this.bones[key(n)]; if (!b) throw new Error('missing control bone ' + n);
      this.rest[n] = { bone: b, p: b.position.clone() };
    }
    const Lc = [], Lg = [], Lm = [];
    for (const name of LAYER_ORDER) {
      const L = layout.layers[name];
      Lc.push(new THREE.Vector4(L.centerCm[0], L.centerCm[1], L.sizeCm[0], L.sizeCm[1]));
      Lg.push(new THREE.Vector4(L.x, L.y, L.cw, L.ch));
      Lm.push(new THREE.Vector2(L.cols, L.mirror ? 1 : 0));
    }
    const u = this.uniforms = {
      baseMap: { value: mesh.material.map }, atlas: { value: atlasTex },
      lightDir: { value: new THREE.Vector3(-0.383, 0.643, 0.663) }, threshold: { value: 0.15 },
      shadowTint: { value: new THREE.Color(0.95, 0.62, 0.40) }, brightness: { value: 1.0 },
      hueFlame: { value: 0 }, hueCloth: { value: 0 }, satBoost: { value: 1 }, rim: { value: 0 }, rimColor: { value: new THREE.Color(1, 0.75, 0.3) },
      Lc: { value: Lc }, Lg: { value: Lg }, Lm: { value: Lm },
      sMouth: { value: 0 }, sNose: { value: 0 }, sEyeL: { value: 0 }, sEyeR: { value: 0 }, sBrowL: { value: 0 }, sBrowR: { value: 0 }, sIris: { value: 0 },
      gaze: { value: new THREE.Vector2() }, pupil: { value: 1 },
      sqL: { value: 1 }, sqR: { value: 1 }, browOffL: { value: 0 }, browOffR: { value: 0 }, browRotL: { value: 0 }, browRotR: { value: 0 },
      fx: { value: new THREE.Vector4() },
    };
    mesh.material = new THREE.ShaderMaterial({ uniforms: u, vertexShader: vert, fragmentShader: frag });
    this.outlineUniforms = { width: { value: 0.0035 }, color: { value: new THREE.Color(0.07, 0.012, 0.003) } };
    this.outline = new THREE.SkinnedMesh(mesh.geometry, new THREE.ShaderMaterial({ uniforms: this.outlineUniforms, vertexShader: outlineVert, fragmentShader: outlineFrag, side: THREE.BackSide }));
    this.outline.bind(this.skeleton, mesh.bindMatrix); this.outline.frustumCulled = false;
    this.outline.position.copy(mesh.position); this.outline.quaternion.copy(mesh.quaternion); this.outline.scale.copy(mesh.scale);
    mesh.parent.add(this.outline);

    // ---------------- animation layers
    this.mixer = new THREE.AnimationMixer(this.root);
    this.clips = { body: {}, face: {}, flames: {} };
    const stateKeys = STATE_BONES.map(key);
    const famOf = bone => /^flame/.test(bone) ? 'flames' : /^(ctl_|shp_|eye)/.test(bone) ? 'face' : 'body';
    for (const c of gltf.animations) {
      const fam = c.name.split('_')[0];
      if (!this.clips[fam]) continue;
      // each layer may only drive its own bones, otherwise rest-pose tracks from other layers get blended in
      c.tracks = c.tracks.filter(t => famOf(t.name.split('.')[0]) === fam);
      for (const t of c.tracks) if (stateKeys.includes(key(t.name.split('.')[0]))) t.setInterpolation(THREE.InterpolateDiscrete);
      this.clips[fam][c.name.slice(fam.length + 1)] = c;
    }
    this.current = { body: null, face: null, flames: null };
    this.actions = { body: null, face: null, flames: null };
    this.loopBody = 'idle'; this.autoFace = true; this.faceLocked = false; this.speed = 1;
    this.mixer.addEventListener('finished', e => {
      if (e.action === this.actions.body) {
        const done = this.current.body; this.play(this.loopBody, { fade: 0.35 });
        this.onOneShotDone && this.onOneShotDone(done);
      }
    });

    // ---------------- tracking
    this.track = { mode: 'off', head: 0.8, eyes: 1, target: new THREE.Vector3(), yaw: 0, pitch: 0, gx: 0, gy: 0 };
    this.manualFace = null; this.blink = { next: 2, t: -1 };
    this.root.updateMatrixWorld(true);
    const head = this.bones.head;
    const hq = head.getWorldQuaternion(new THREE.Quaternion()), rq = this.root.getWorldQuaternion(new THREE.Quaternion());
    const toLocal = hq.clone().invert().multiply(rq);   // model frame -> head frame (character faces model +Z)
    this.headFwdLocal = new THREE.Vector3(0, 0, 1).applyQuaternion(toLocal).normalize();
    this.headUpLocal = new THREE.Vector3(0, 1, 0).applyQuaternion(toLocal).normalize();
    this.defaultLook = this.getLook();
  }

  /** current look as plain JSON (save it, then pass it to setLook() in any project) */
  getLook() {
    const u = this.uniforms, o = this.outlineUniforms, d = u.lightDir.value;
    return {
      flameHue: u.hueFlame.value, clothHue: u.hueCloth.value, saturation: u.satBoost.value,
      shadow: u.threshold.value, shadowColor: '#' + u.shadowTint.value.getHexString(),
      rim: u.rim.value, rimColor: '#' + u.rimColor.value.getHexString(),
      outlineWidth: o.width.value, outlineColor: '#' + o.color.value.getHexString(),
      brightness: u.brightness.value, lightDir: [d.x, d.y, d.z],
    };
  }
  /** apply a full or partial look; missing keys are left unchanged */
  setLook(l = {}) {
    const u = this.uniforms, o = this.outlineUniforms;
    if (l.flameHue != null) u.hueFlame.value = l.flameHue;
    if (l.clothHue != null) u.hueCloth.value = l.clothHue;
    if (l.saturation != null) u.satBoost.value = l.saturation;
    if (l.shadow != null) u.threshold.value = l.shadow;
    if (l.shadowColor) u.shadowTint.value.set(l.shadowColor);
    if (l.rim != null) u.rim.value = l.rim;
    if (l.rimColor) u.rimColor.value.set(l.rimColor);
    if (l.outlineWidth != null) { o.width.value = l.outlineWidth; this.outline.visible = l.outlineWidth > 0; }
    if (l.outlineColor) o.color.value.set(l.outlineColor);
    if (l.brightness != null) u.brightness.value = l.brightness;
    if (l.lightDir) u.lightDir.value.set(...l.lightDir).normalize();
    return this;
  }

  get stats() {
    const g = this.mesh.geometry; const tris = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
    return { tris, verts: g.attributes.position.count, bones: this.skeleton.bones.length,
      deformBones: this.skeleton.bones.filter(b => !/^(ctl_|shp_|eye|root)/.test(b.name)).length,
      clips: Object.values(this.clips).reduce((a, c) => a + Object.keys(c).length, 0) };
  }

  _start(fam, name, { fade = 0.3, once = null } = {}) {
    const clip = this.clips[fam][name]; if (!clip) return null;
    const meta = (this.meta.clips || {})[`${fam}_${name}`] || {};
    const loopOnce = once ?? (meta.loop === false);
    const a = this.mixer.clipAction(clip);
    a.reset(); a.setLoop(loopOnce ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = loopOnce;
    a.timeScale = this.speed; a.enabled = true; a.setEffectiveWeight(1);
    const prev = this.actions[fam];
    a.play();
    if (prev && prev !== a) prev.crossFadeTo(a, fam === 'face' ? 0.0001 : fade, false);
    this.actions[fam] = a; this.current[fam] = name;
    return a;
  }
  /** play a body clip; its paired face + flames follow unless the face is locked/manual */
  play(name, opts = {}) {
    const meta = (this.meta.clips || {})['body_' + name] || {};
    if (meta.loop !== false) this.loopBody = name;
    this._start('body', name, opts);
    const pair = (this.meta.pairs || {})[name];
    if (pair) {
      if (this.autoFace && !this.faceLocked && !this.manualFace) this._start('face', pair.face.replace(/^face_/, ''));
      this._start('flames', pair.flames.replace(/^flames_/, ''), { fade: 0.6 });
    }
  }
  playFace(name) { this.manualFace = null; this._start('face', name); }
  playFlames(name) { this._start('flames', name, { fade: 0.6 }); }
  setSpeed(s) { this.speed = s; for (const a of Object.values(this.actions)) if (a) a.timeScale = s; }
  setPaused(p) { for (const a of Object.values(this.actions)) if (a) a.paused = p; }

  /** manual face: {eye, eyeR, brow, mouth, iris, nose, fx:[tears,blush,sweat,anger], squash, browUp, browTilt, pupil, blink} */
  setManualFace(f) {
    if (this.actions.face) { this.actions.face.stop(); this.actions.face = null; this.current.face = null; }
    this.manualFace = { blink: true, ...f };
    this._applyManual();
  }
  _applyManual(blinkClosed = false) {
    const f = this.manualFace; if (!f) return;
    const S = (n, x = 0, y = 0, z = 0) => this.setControl(n, x, y, z);
    const eye = blinkClosed ? 2 : f.eye ?? 0, eyeR = blinkClosed ? 2 : f.eyeR ?? f.eye ?? 0;
    S('ctl_eye.L', eye); S('ctl_eye.R', eyeR); S('ctl_brow.L', f.brow ?? 0); S('ctl_brow.R', f.browR ?? f.brow ?? 0);
    S('ctl_mouth', f.mouth ?? 0); S('ctl_iris', f.iris ?? 0); S('ctl_nose', f.nose ?? 0);
    const fx = f.fx || [0, 0, 0, 0]; S('ctl_fx', fx[0], fx[1], fx[2] - fx[3]);
    S('shp_eye.L', 0, f.squash ?? 0); S('shp_eye.R', 0, f.squash ?? 0);
    S('shp_brow.L', 0, f.browUp ?? 0, f.browTilt ?? 0); S('shp_brow.R', 0, f.browUp ?? 0, f.browTilt ?? 0);
    S('shp_pupil', 0, f.pupil ?? 0); S('eye_target', 0, 0, 0);
  }
  setControl(name, x = 0, y = 0, z = 0) {
    const r = this.rest[name]; r.bone.position.copy(r.p).add(new THREE.Vector3(x, y, z).multiplyScalar(0.01));
  }
  _d(n) { const r = this.rest[n]; return r.bone.position.clone().sub(r.p).multiplyScalar(100); }

  update(dt) {
    // undo last frame's tracking offset so clips without neck/head keys don't accumulate it
    if (this._trackBase) for (const [b, q] of this._trackBase) b.quaternion.copy(q);
    this.mixer.update(dt);
    this._trackBase = [this.bones.neck, this.bones.head].map(b => [b, b.quaternion.clone()]);
    const mf = this.manualFace;
    if (mf && mf.blink && ![2, 3, 9, 11, 15].includes(mf.eye ?? 0)) {
      this.blink.next -= dt;
      if (this.blink.next <= 0 && this.blink.t < 0) this.blink.t = 0.13;
      if (this.blink.t >= 0) { this.blink.t -= dt; this._applyManual(this.blink.t >= 0); if (this.blink.t < 0) this.blink.next = 2 + Math.random() * 3; }
    }
    this._tracking(dt);
    const u = this.uniforms, d = n => this._d(n), cl = (v, a, b) => Math.min(b, Math.max(a, v));
    u.sMouth.value = d('ctl_mouth').x; u.sNose.value = d('ctl_nose').x; u.sEyeL.value = d('ctl_eye.L').x; u.sEyeR.value = d('ctl_eye.R').x;
    u.sBrowL.value = d('ctl_brow.L').x; u.sBrowR.value = d('ctl_brow.R').x; u.sIris.value = d('ctl_iris').x;
    u.sqL.value = Math.max(0.2, 1 + d('shp_eye.L').y * 0.1); u.sqR.value = Math.max(0.2, 1 + d('shp_eye.R').y * 0.1);
    const bl = d('shp_brow.L'), br = d('shp_brow.R');
    u.browOffL.value = bl.y; u.browOffR.value = br.y; u.browRotL.value = bl.z * 0.1; u.browRotR.value = br.z * 0.1;
    u.pupil.value = Math.max(0.3, 1 + d('shp_pupil').y * 0.1);
    const f = d('ctl_fx'); u.fx.value.set(cl(f.x, 0, 1), cl(f.y, 0, 1), cl(f.z, 0, 1), cl(-f.z, 0, 1));
    const t = d('eye_target');
    const clipGaze = new THREE.Vector2(cl(t.x * 0.11, -2.2, 2.2), cl(t.y * 0.11, -1.8, 1.8));
    if (this.track.mode !== 'off' && this.track.eyes > 0) u.gaze.value.copy(clipGaze.lerp(new THREE.Vector2(this.track.gx, this.track.gy), this.track.eyes));
    else u.gaze.value.copy(clipGaze);
  }

  /** world-space point for head/eye tracking */
  lookAt(v) { this.track.target.copy(v); }

  _tracking(dt) {
    const T = this.track; const on = T.mode !== 'off';
    const head = this.bones.head; this.root.updateMatrixWorld(true);
    const rq = this.root.getWorldQuaternion(new THREE.Quaternion()), rqi = rq.clone().invert();
    const hq = head.getWorldQuaternion(new THREE.Quaternion());
    const hp = head.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.15 * this.root.getWorldScale(new THREE.Vector3()).y, 0));
    const fwd = this.headFwdLocal.clone().applyQuaternion(hq).applyQuaternion(rqi);
    const dir = on ? T.target.clone().sub(hp).applyQuaternion(rqi).normalize() : fwd.clone();
    const yawOf = v => Math.atan2(v.x, v.z), pitchOf = v => Math.asin(THREE.MathUtils.clamp(v.y, -1, 1));
    let dy = yawOf(dir) - yawOf(fwd); dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    const dp = pitchOf(dir) - pitchOf(fwd);
    const k = 1 - Math.exp(-dt * 8);
    const wantY = on ? THREE.MathUtils.clamp(dy, -0.75, 0.75) * T.head : 0, wantP = on ? THREE.MathUtils.clamp(dp, -0.3, 0.3) * T.head : 0;
    T.yaw += (wantY - T.yaw) * k; T.pitch += (wantP - T.pitch) * k;
    if (Math.abs(T.yaw) + Math.abs(T.pitch) > 1e-4) {
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(rq);
      const right = this.headUpLocal.clone().cross(this.headFwdLocal).applyQuaternion(hq).normalize();
      const dq = new THREE.Quaternion().setFromAxisAngle(up, T.yaw).multiply(new THREE.Quaternion().setFromAxisAngle(right, -T.pitch));
      for (const [b, w] of [[this.bones.neck, 0.35], [head, 0.65]]) {
        const bq = b.getWorldQuaternion(new THREE.Quaternion());
        const part = new THREE.Quaternion().slerp(dq, w);
        const pqi = b.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
        b.quaternion.copy(pqi.multiply(part.multiply(bq)));
        b.updateMatrixWorld(true);
      }
    }
    const remY = on ? dy - T.yaw : 0, remP = on ? dp - T.pitch : 0;
    const ke = 1 - Math.exp(-dt * 18);
    T.gx += (THREE.MathUtils.clamp(remY * 3.2, -2.0, 2.0) - T.gx) * ke;
    T.gy += (THREE.MathUtils.clamp(remP * 3.2, -1.6, 1.4) - T.gy) * ke;
  }
}


