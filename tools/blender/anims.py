# Phase 6-8: Sparky animation library. Three independent, layerable clip families:
#   body_*   : body bones only (root/hips/spine/arms/fingers/legs/head)
#   face_*   : face control bones only (ctl_*, shp_*, eye_target)  -> any face over any body
#   flames_* : flame bones only (secondary motion layer)
# usage: blender -b Sparky3D_P5_atlas.blend --python anims.py -- out.blend out_pairs.json
import bpy, sys, os, math, json, random
import numpy as np
from mathutils import Matrix, Vector, Quaternion

args = sys.argv[sys.argv.index('--') + 1:]
OUT_BLEND, OUT_JSON = args[0], args[1]
sc = bpy.context.scene; sc.render.fps = 24
rig = bpy.data.objects['Sparky_Rig']; PB = rig.pose.bones; D = math.radians
for pb in PB: pb.rotation_mode = 'QUATERNION'
rig.animation_data_create()
for a in list(bpy.data.actions): bpy.data.actions.remove(a)

FINGERS = ('thumb', 'index', 'middle', 'ring')
BODY = [b.name for b in rig.data.bones if not b.name.startswith(('flame', 'ctl_', 'shp_', 'eye'))]
FLAMES = [b.name for b in rig.data.bones if b.name.startswith('flame')]
FACE_STATE = ['ctl_mouth', 'ctl_nose', 'ctl_eye.L', 'ctl_eye.R', 'ctl_brow.L', 'ctl_brow.R', 'ctl_iris']
FACE_SHAPE = ['shp_eye.L', 'shp_eye.R', 'shp_brow.L', 'shp_brow.R', 'shp_pupil', 'ctl_fx', 'eye_target']

def upd(): bpy.context.view_layer.update()
def reset(bones):
    for n in bones:
        pb = PB[n]; pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0); pb.scale = (1, 1, 1)
def mname(n): return n[:-2] + '.R' if n.endswith('.L') else n

class P:
    """pose builder on top of rest; world-axis ops mirror automatically to .R"""
    def __init__(self): self.aims = {}
    def w(self, b, axis, deg, mirror=True):
        todo = [(b, Vector(axis))]
        if mirror and b.endswith('.L'):
            a = Vector(axis); todo.append((mname(b), Vector((a.x, -a.y, -a.z))))
        for n, a in todo:
            pb = PB[n]; upd(); Mw = rig.matrix_world @ pb.matrix; t = Mw.translation.copy()
            R = Matrix.Translation(t) @ Matrix.Rotation(D(deg), 4, a.normalized()) @ Matrix.Translation(-t)
            pb.matrix = rig.matrix_world.inverted() @ R @ Mw
        upd(); return self
    def l(self, b, deg, axis='X', mirror=True):
        for n in [b] + ([mname(b)] if mirror and b.endswith('.L') else []):
            ax = {'X': (1, 0, 0), 'Y': (0, 1, 0), 'Z': (0, 0, 1)}[axis]
            PB[n].rotation_quaternion = PB[n].rotation_quaternion @ Quaternion(ax, D(deg))
        upd(); return self
    def mv(self, b, d):
        pb = PB[b]; upd(); M = rig.matrix_world @ pb.matrix; M.translation += Vector(d)
        pb.matrix = rig.matrix_world.inverted() @ M; upd(); return self
    def sc(self, b, s): PB[b].scale = s; upd(); return self
    def curl(self, f, deg, side='L', mirror=True, joints=(1, 2, 3)):
        """set (not add) finger joint bends, so stacked hand poses never over-curl the puffy glove"""
        degs = deg if isinstance(deg, (tuple, list)) else (deg,) * len(joints)
        for k, d in zip(joints, degs):
            b = f'{f}_0{k}.{side}'
            for n in [b] + ([mname(b)] if mirror and side == 'L' else []): PB[n].rotation_quaternion = Quaternion((1, 0, 0), D(d))
        upd(); return self
    def hand(self, kind, side='L', mirror=True):
        # puffy cartoon glove: fingers can't fold like a human hand, so fists use softer per-joint curls
        m = mirror and side == 'L'; FIST = (55, 70, 45); THUMB_IN = (20, 25, 15)
        if kind == 'fist':
            for f in ('index', 'middle', 'ring'): self.curl(f, FIST, side, m)
            self.curl('thumb', THUMB_IN, side, m)
        elif kind == 'relax':
            for f in ('index', 'middle', 'ring'): self.curl(f, 14, side, m)
            self.curl('thumb', 8, side, m)
        elif kind == 'thumb':
            for f in ('index', 'middle', 'ring'): self.curl(f, FIST, side, m)
            self.curl('thumb', (-15, 0, 0), side, m)
        elif kind == 'point':
            for f in ('middle', 'ring'): self.curl(f, FIST, side, m)
            self.curl('thumb', THUMB_IN, side, m); self.curl('index', 2, side, m)
        elif kind == 'two':
            self.curl('ring', FIST, side, m); self.curl('thumb', THUMB_IN, side, m)
        elif kind == 'three':
            self.curl('thumb', THUMB_IN, side, m)
        elif kind == 'open':
            for f in ('index', 'middle', 'ring'): self.curl(f, -6, side, m)
            self.curl('thumb', (-15, 0, 0), side, m)
        return self
    # ---- anatomy-aware arm tools (targets are given for the RIGHT arm in rest-pose metres; .L is mirrored)
    def reach(self, S, wrist, pole=(-0.6, 0.45, -0.65), mirror=False):
        """two-bone IK: put the wrist of arm S at `wrist` (chest space, right-arm coordinates)"""
        for side in [S] + (['L'] if mirror and S == 'R' else []):
            upd(); Mc = (rig.matrix_world @ PB['chest'].matrix) @ CHEST_REST.inverted()
            t = Mc @ mirp(wrist, side); pl = (Mc.to_3x3() @ mird(pole, side)).normalized()
            ua, fa = PB[f'upper_arm.{side}'], PB[f'forearm.{side}']
            s = rig.matrix_world @ ua.head; a, b = ARM_LEN
            d = t - s; dist = min(max(d.length, abs(a - b) + 1e-3), a + b - 1e-4); dr = d.normalized()
            cosA = (a * a + dist * dist - b * b) / (2 * a * dist); sinA = math.sqrt(max(0, 1 - cosA * cosA))
            pp = (pl - dr * pl.dot(dr)).normalized()
            elbow = s + dr * a * cosA + pp * a * sinA; wt = s + dr * dist
            rot_about(ua, s, ((rig.matrix_world @ ua.tail) - s).rotation_difference(elbow - s))
            e = rig.matrix_world @ fa.head
            rot_about(fa, e, ((rig.matrix_world @ fa.tail) - e).rotation_difference(wt - e))
        return self
    def aim(self, S, fingers, thumb, share=0.5, mirror=False):
        """orient the hand: knuckles/fingers point along `fingers`, thumb side towards `thumb` (right-arm coordinates)"""
        for side in [S] + (['L'] if mirror and S == 'R' else []):
            self.aims[side] = (mird(fingers, side), mird(thumb, side), share); aim_hand(side, *self.aims[side])
        return self
    def wrist(self, S):
        """current wrist position of arm S in right-arm rest coordinates"""
        upd(); Mc = (rig.matrix_world @ PB['chest'].matrix) @ CHEST_REST.inverted()
        return mirp(Mc.inverted() @ (rig.matrix_world @ PB[f'hand.{S}'].head), S)
    def hand_dirs(self, S):
        R = (rig.matrix_world @ PB[f'hand.{S}'].matrix).to_3x3()
        return mird(R @ Vector((0, 1, 0)), S).normalized(), mird(R @ HAND_TL[S], S).normalized()
    def arm(self, S, wrist, fingers, thumb, a=1.0, pole=(-0.6, 0.45, -0.65), share=0.5):
        """blend arm S (a: 0..1) from its current pose to: wrist at `wrist`, fingers/thumb pointing as given"""
        if a <= 0: return self
        w0 = self.wrist(S); f0, t0 = self.hand_dirs(S)
        self.reach(S, w0.lerp(Vector(wrist), a), pole)
        self.aim(S, f0.lerp(Vector(fingers).normalized(), a), t0.lerp(Vector(thumb).normalized(), a), share)
        return self
    def arms(self, wrist, fingers, thumb, a=1.0, **kw):
        for S in 'RL': self.arm(S, wrist, fingers, thumb, a, **kw)
        return self
    def finish(self):
        """keep hands/arms out of the head and torso, then restore the requested hand orientation"""
        for S in 'LR':
            solve_arm(S)
            if S in self.aims: aim_hand(S, *self.aims[S]); solve_arm(S, 10)
        return self
    # ---- composite helpers
    def arms_down(self, deg=-42, mirror=True):  # relaxed arms from the A-pose
        return self.w('upper_arm.L', (0, -1, 0), deg, mirror).l('forearm.L', 12, 'X', mirror)
    def stance(self):
        self.arms_down(); self.hand('relax'); return self

FWD = (-1, 0, 0)   # world axis that swings a hanging limb forward / tips head+torso forward is +X
SIDE = (0, -1, 0)  # raises .L outward (mirrors to .R)
YAW = (0, 0, 1)    # + turns to character's left

# ============================================================ anatomy helpers (big head, short arms)
from mathutils.bvhtree import BVHTree
XC = -0.0035                                   # symmetry plane
BN = rig.data.bones
CHEST_REST = rig.matrix_world @ BN['chest'].matrix_local
ARM_LEN = (BN['upper_arm.R'].length, BN['forearm.R'].length)
def mirp(v, S): v = Vector(v); return Vector((2 * XC - v.x, v.y, v.z)) if S == 'L' else v
def mird(v, S): v = Vector(v); return Vector((-v.x, v.y, v.z)) if S == 'L' else v
def rot_about(pb, piv, q):
    upd(); Mw = rig.matrix_world @ pb.matrix
    pb.matrix = rig.matrix_world.inverted() @ Matrix.Translation(piv) @ q.to_matrix().to_4x4() @ Matrix.Translation(-piv) @ Mw; upd()

def _collider(pred, ref):
    o = bpy.data.objects['char1']; me = o.data; gi = {g.index: g.name for g in o.vertex_groups}
    own = [sum(g.weight for g in v.groups if pred(gi[g.group])) > 0.5 for v in me.vertices]
    polys = [tuple(p.vertices) for p in me.polygons if all(own[i] for i in p.vertices)]
    return dict(bvh=BVHTree.FromPolygons([v.co.copy() for v in me.vertices], polys), ref=ref, rest=rig.matrix_world @ BN[ref].matrix_local)
HEADC = _collider(lambda n: n == 'head' or n.startswith('flame'), 'head')   # head + flame hair, rest pose
TORSOC = _collider(lambda n: n in ('chest', 'spine', 'hips', 'neck'), 'chest')

# ---- floor contact (lying poses): measured on the real deformed mesh
_o = bpy.data.objects['char1']
_MODS = [m for m in _o.modifiers if m.type != 'ARMATURE' and m.show_viewport]
for _m in _MODS: _m.show_viewport = False                      # evaluated mesh must keep the original vertex order
_gi = {g.index: g.name for g in _o.vertex_groups}
def _mask(pred):
    return np.array([sum(g.weight for g in v.groups if pred(_gi[g.group])) > 0.5 for v in _o.data.vertices])
MASK = dict(head=_mask(lambda n: n == 'head' or n.startswith('flame')), hips=_mask(lambda n: n in ('hips', 'spine')),
            feet=_mask(lambda n: n.startswith(('foot', 'toe'))))
_co = np.empty(len(_o.data.vertices) * 3); _o.data.vertices.foreach_get('co', _co)
FLOOR = float(_co.reshape(-1, 3)[:, 2].min())                    # shoe soles in the rest pose
def mesh_z():
    upd(); dg = bpy.context.evaluated_depsgraph_get(); oe = _o.evaluated_get(dg); me = oe.to_mesh()
    a = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', a); oe.to_mesh_clear()
    return a.reshape(-1, 3)[:, 2]
def _bisect(fn, lo, hi, n=15):
    flo = fn(lo)
    for _ in range(n):
        mid = (lo + hi) / 2; fm = fn(mid)
        if (fm > 0) == (flo > 0): lo, flo = mid, fm
        else: hi = mid
    return (lo + hi) / 2
SETTLE = {}
def lie(p, key, base, tilt_axis, leg_axis, contact=('head', 'hips'), level_leg=None):
    """lay the body (posed upright) on the floor: rotate the root by `base` plus a solved tilt so both contact groups
    touch the ground, swing both legs about `leg_axis` so the feet rest too (or so `level_leg` lies level), then drop it onto the floor"""
    th = {n: PB[n].rotation_quaternion.copy() for n in ('thigh.L', 'thigh.R')}
    upd(); root0 = rig.matrix_world @ PB['root'].matrix; piv = rig.matrix_world @ PB['hips'].head
    def apply(phi, psi, dz=0.0):
        for n, q in th.items(): PB[n].rotation_quaternion = q
        PB['root'].matrix = rig.matrix_world.inverted() @ root0; upd()
        if psi: p.w('thigh.L', leg_axis, psi, False).w('thigh.R', leg_axis, psi, False)
        R = Matrix.Rotation(D(phi), 4, Vector(tilt_axis)) @ Matrix.Rotation(D(base[1]), 4, Vector(base[0]))
        PB['root'].matrix = rig.matrix_world.inverted() @ Matrix.Translation(piv + Vector((0, 0, dz))) @ R @ Matrix.Translation(-piv) @ root0; upd()
    def low():
        z = mesh_z(); return {k: float(z[m].min()) for k, m in MASK.items()}, float(z.min())
    if key not in SETTLE:
        def gap(phi): apply(phi, 0); g, _ = low(); return g[contact[0]] - g[contact[1]]
        if os.environ.get('SPARKY_DEBUG'):
            print('GAPSCAN', key, [(a, round(gap(a), 3)) for a in range(-60, 61, 15)])
        phi = _bisect(gap, -40.0, 40.0)
        apply(phi, 0); g, _ = low(); ref = min(g[contact[0]], g[contact[1]])
        def fgap(psi): apply(phi, psi); g2, _ = low(); return g2['feet'] - ref
        if level_leg:   # side recline: the bottom leg lies along the floor (ankle level with the hip joint)
            def fgap(psi):
                apply(phi, psi); return (rig.matrix_world @ PB[f'foot.{level_leg}'].head).z - (rig.matrix_world @ PB[f'thigh.{level_leg}'].head).z
        if os.environ.get('SPARKY_DEBUG'):
            print('FEETSCAN', key, [(a, round(fgap(a), 3)) for a in range(-60, 61, 15)])
        psi = _bisect(fgap, -60.0, 60.0)
        apply(phi, psi); _, zmin = low(); SETTLE[key] = (phi, psi, FLOOR - zmin)
        print('SETTLE', key, 'tilt %.1f legs %.1f drop %.3f' % SETTLE[key])
    apply(*SETTLE[key])
def sdist(col, p):
    """signed distance of world point p to the collider surface (negative = inside) + outward world normal"""
    Mp = rig.matrix_world @ PB[col['ref']].matrix; T = col['rest'] @ Mp.inverted()
    loc, n, _, d = col['bvh'].find_nearest(T @ p)
    if loc is None: return 1.0, Vector((0, 0, 1))
    sgn = 1 if ((T @ p) - loc).dot(n) >= 0 else -1
    return sgn * d, ((Mp @ col['rest'].inverted()).to_3x3() @ n).normalized()
def arm_points(S):
    def at(b, t): pb = PB[b]; return rig.matrix_world @ pb.head.lerp(pb.tail, t)
    pts = [(at(f'forearm.{S}', 0.0), 0.016, False), (at(f'forearm.{S}', 0.6), 0.016, False),
           (at(f'hand.{S}', 0.3), 0.026, True), (at(f'hand.{S}', 0.95), 0.026, True)]
    for f in ('index', 'middle', 'ring', 'thumb'):
        pts += [(at(f'{f}_02.{S}', 0.0), 0.013, True), (at(f'{f}_03.{S}', 1.0), 0.010, True)]
    return pts
def solve_arm(S, iters=40):
    """swing the arm at the shoulder until no hand/finger/forearm sample is inside the head (or a hand inside the torso)"""
    ua = PB[f'upper_arm.{S}']
    for it in range(iters):
        worst = None
        for pt, r, is_hand in arm_points(S):
            for col, k in ((HEADC, 1.0), (TORSOC, 0.55 if is_hand else 0.0)):
                if not k: continue
                d, n = sdist(col, pt); pen = r * k - d
                if pen > 0.0015 and (worst is None or pen > worst[0]): worst = (pen, pt, n)
            pen = r * 0.8 - (pt.z - FLOOR)                       # never through the ground (lying / sitting clips)
            if pen > 0.0015 and (worst is None or pen > worst[0]): worst = (pen, pt, Vector((0, 0, 1)))
        if worst is None: return it
        pen, pt, n = worst; piv = rig.matrix_world @ ua.head; arm = pt - piv; ax = arm.cross(n)
        if ax.length < 1e-6: ax = arm.cross(Vector((0, -1, 0)))
        ang = min(D(6), pen / max(arm.length, 0.04) + D(0.3))
        rot_about(ua, piv, Quaternion(ax.normalized(), ang))
    return iters

HAND_TL = {}   # thumb-side axis of each hand in its own bone space (bone Y = towards the knuckles)
for _S in 'LR':
    _R = BN[f'hand.{_S}'].matrix_local.to_3x3()
    _l = _R.inverted() @ (BN[f'thumb_02.{_S}'].head_local - BN[f'hand.{_S}'].head_local); _l.y = 0; HAND_TL[_S] = _l.normalized()
def aim_hand(S, fingers, thumb, share):
    f = Vector(fingers).normalized(); t = Vector(thumb); t = (t - f * t.dot(f)).normalized()
    a1 = Vector((0, 1, 0)); a2 = HAND_TL[S]
    A = Matrix((a1, a2, a1.cross(a2))).transposed(); Bm = Matrix((f, t, f.cross(t))).transposed()
    hb = PB[f'hand.{S}']; upd(); head = (rig.matrix_world @ hb.matrix).translation
    Mw = Matrix.Translation(head) @ (Bm @ A.transposed()).to_4x4()
    hb.matrix = rig.matrix_world.inverted() @ Mw; upd()
    if share:   # hand the wrist twist partly to the forearm so the glove cuff doesn't candy-wrap
        fb = PB[f'forearm.{S}']; Bf, Bh = BN[f'forearm.{S}'], BN[f'hand.{S}']
        rel = (fb.matrix.to_3x3().inverted() @ hb.matrix.to_3x3()) @ (Bf.matrix_local.to_3x3().inverted() @ Bh.matrix_local.to_3x3()).inverted()
        q = rel.to_quaternion(); tw = 2 * math.atan2(q.y, q.w); tw = math.atan2(math.sin(tw), math.cos(tw))
        fb.rotation_quaternion = fb.rotation_quaternion @ Quaternion((0, 1, 0), tw * share); upd()
        hb.matrix = rig.matrix_world.inverted() @ Mw; upd()

def act_new(name):
    a = bpy.data.actions.new(name); a.use_fake_user = True; rig.animation_data.action = a; PREVQ.clear(); return a

def fcurves(a):
    out = []
    for layer in getattr(a, 'layers', []):
        for strip in layer.strips:
            for cb in strip.channelbags: out += list(cb.fcurves)
    return out or list(getattr(a, 'fcurves', []))

PREVQ = {}
def key_bones(bones, f, rot=True, loc=True, scale=False):
    for n in bones:
        pb = PB[n]
        if rot:
            q = pb.rotation_quaternion.copy(); pv = PREVQ.get(n, Quaternion())
            if pv is not None and pv.dot(q) < 0: q.negate(); pb.rotation_quaternion = q
            PREVQ[n] = q.copy()
            pb.keyframe_insert('rotation_quaternion', frame=f)
        if loc: pb.keyframe_insert('location', frame=f)
        if scale: pb.keyframe_insert('scale', frame=f)

CLIPS = {}
ONLY = [k for k in os.environ.get('SPARKY_ONLY', '').split(',') if k]   # quick iteration: SPARKY_ONLY=lie_ builds only matching body clips
def body(name, length, keys, loop=True, scale=False):
    """keys: dict frame -> pose fn(P)  or  (frames iterable, fn(P, f))"""
    if ONLY and not any(k in name for k in ONLY): return
    act_new('body_' + name)
    if isinstance(keys, tuple):
        frames, gen = keys; items = [(f, (lambda p, f=f: gen(p, f))) for f in frames]
    else:
        items = sorted(keys.items())
    for f, posefn in items:
        reset(PB.keys()); upd(); p = P(); posefn(p); p.finish(); key_bones(BODY, f + 1, scale=scale)
    reset(PB.keys())
    CLIPS['body_' + name] = dict(frames=length, loop=loop)

def cyc(length, step=2): return range(0, length + 1, step)
TAU = 2 * math.pi

# ============================================================ BODY CLIPS
def idle_base(p, f, L=72, amp=1.0):
    t = f / L; s = math.sin(TAU * t)
    p.stance()
    p.l('chest', 2.0 * amp * s, 'X', False).l('spine', -1.0 * amp * s, 'X', False)
    p.w('upper_arm.L', SIDE, 2.5 * amp * s)
    p.w('head', YAW, 2 * amp * math.sin(TAU * t * 0.5), False).w('head', (1, 0, 0), 1.5 * amp * math.sin(TAU * t + 1), False)
    p.mv('hips', (0, 0, -0.002 * amp * (1 - math.cos(TAU * t))))

body('idle', 72, (cyc(72, 6), idle_base))
body('idle_breathe_big', 96, (cyc(96, 8), lambda p, f: idle_base(p, f, 96, 2.0)))

def look_around(p, f):
    idle_base(p, f, 144, 0.6)
    yaw = 0
    for a, b, v0, v1 in [(0, 20, 0, 38), (20, 50, 38, 38), (50, 70, 38, -38), (70, 105, -38, -38), (105, 125, -38, 0)]:
        if a <= f <= b: yaw = v0 + (v1 - v0) * (0.5 - 0.5 * math.cos(math.pi * (f - a) / (b - a)))
    p.w('neck', YAW, yaw * 0.3, False).w('head', YAW, yaw * 0.7, False).w('chest', YAW, yaw * 0.15, False)
    if 20 <= f <= 50 or 70 <= f <= 105: p.w('head', (1, 0, 0), -6, False)
body('idle_look_around', 144, (cyc(144, 6), look_around))

def yawn(p, f):
    p.stance()
    k = {0: 0, 14: 0.4, 30: 1, 54: 1, 70: 0.2, 84: 0}
    fs = sorted(k); a = 0
    for i in range(len(fs) - 1):
        if fs[i] <= f <= fs[i + 1]: a = k[fs[i]] + (k[fs[i + 1]] - k[fs[i]]) * (0.5 - 0.5 * math.cos(math.pi * (f - fs[i]) / (fs[i + 1] - fs[i])))
    p.arms((-0.235, -0.02, 0.08), (-0.35, -0.1, 1), (0.6, -0.6, 0), a); p.w('chest', (1, 0, 0), -10 * a, False).w('head', (1, 0, 0), -14 * a, False)
    p.hand('fist') if a > 0.6 else None
    p.mv('hips', (0, 0, 0.006 * a))
body('idle_yawn', 84, (cyc(84, 4), yawn), loop=False)

def tap_foot(p, f):
    idle_base(p, f, 48, 0.5)
    p.w('upper_arm.L', FWD, 10).l('forearm.L', 50, 'X')  # arms crossed-ish
    tap = max(0, math.sin(TAU * f / 12))
    p.w('foot.R', (1, 0, 0), -18 * tap, False)
    p.w('head', YAW, 8, False)
body('idle_impatient', 48, (cyc(48, 3), tap_foot))

def sit(p, f, L=96):
    s = math.sin(TAU * f / L)
    p.mv('hips', (0, 0.0, -0.215))
    p.w('thigh.L', FWD, 88).w('shin.L', (1, 0, 0), 8).w('foot.L', FWD, -10)
    p.w('thigh.L', SIDE, 10)
    p.w('spine', (1, 0, 0), -8 + 1.5 * s, False)
    p.w('upper_arm.L', SIDE, -30).w('upper_arm.L', FWD, 25).l('forearm.L', 25, 'X'); p.hand('relax')
    p.w('head', (1, 0, 0), 4 + 2 * s, False)
body('sit_floor', 96, (cyc(96, 8), sit))

def sit_down(p, f):
    a = min(1, f / 30); a = 0.5 - 0.5 * math.cos(math.pi * a)
    if a < 1:
        p.stance(); bend = math.sin(math.pi * a) * 40
        p.mv('hips', (0, 0.03 * a, -0.215 * a)); p.w('thigh.L', FWD, 88 * a + bend * 0.5).w('shin.L', (1, 0, 0), 60 * math.sin(math.pi * a))
        p.w('spine', (1, 0, 0), 20 * math.sin(math.pi * a), False)
    else: sit(p, 0)
body('sit_down', 36, (cyc(36, 3), sit_down), loop=False)

def walk(p, f, L=24, k=1.0, back=False):
    t = f / L; t = -t if back else t; s = math.sin(TAU * t); c = math.cos(TAU * t)
    p.stance()
    p.mv('hips', (0, 0, 0.007 * k * math.cos(2 * TAU * t)))
    p.w('hips', YAW, 6 * k * s, False).w('chest', YAW, -9 * k * s, False)
    p.w('thigh.L', FWD, 26 * k * s, False).w('thigh.R', FWD, -26 * k * s, False)
    p.w('shin.L', (1, 0, 0), 8 + 34 * k * max(0, c), False).w('shin.R', (1, 0, 0), 8 + 34 * k * max(0, -c), False)
    p.w('foot.L', FWD, -10 * k * s, False).w('foot.R', FWD, 10 * k * s, False)
    p.w('upper_arm.L', FWD, -22 * k * s, False).w('upper_arm.R', FWD, 22 * k * s, False)
    p.w('head', (1, 0, 0), 1.5 * math.cos(2 * TAU * t), False)
body('walk', 24, (cyc(24), walk))
body('walk_back', 24, (cyc(24), lambda p, f: walk(p, f, 24, 0.8, True)))

def run(p, f, L=16):
    t = f / L; s = math.sin(TAU * t); c = math.cos(TAU * t)
    p.arms_down(-30); p.l('forearm.L', 70, 'X'); p.hand('fist')
    p.mv('hips', (0, 0, 0.018 * abs(math.sin(TAU * t)) - 0.01))
    p.w('spine', (1, 0, 0), 10, False).w('hips', YAW, 8 * s, False).w('chest', YAW, -12 * s, False)
    p.w('thigh.L', FWD, 45 * s, False).w('thigh.R', FWD, -45 * s, False)
    p.w('shin.L', (1, 0, 0), 15 + 70 * max(0, c), False).w('shin.R', (1, 0, 0), 15 + 70 * max(0, -c), False)
    p.w('upper_arm.L', FWD, -40 * s, False).w('upper_arm.R', FWD, 40 * s, False)
    p.w('head', (1, 0, 0), -6, False)
body('run', 16, (cyc(16), run))

def strafe(p, f, d=1, L=24):
    t = f / L; s = math.sin(TAU * t); c = math.cos(TAU * t)
    p.stance(); lead = 'L' if d > 0 else 'R'; trail = 'R' if d > 0 else 'L'
    sp = 14 * (0.5 - 0.5 * c)
    p.w(f'thigh.{lead}', (0, -d, 0), sp, False).w(f'thigh.{trail}', (0, -d, 0), -sp * 0.4 + 6 * (0.5 + 0.5 * c), False)
    p.w(f'shin.{lead}', (1, 0, 0), 25 * max(0, s), False).w(f'shin.{trail}', (1, 0, 0), 25 * max(0, -s), False)
    p.mv('hips', (0, 0, 0.006 * math.cos(2 * TAU * t))).w('spine', (0, -1, 0), -3 * d, False)
    p.w('upper_arm.L', SIDE, 8 + 6 * c)
body('strafe_left', 24, (cyc(24), lambda p, f: strafe(p, f, 1)))
body('strafe_right', 24, (cyc(24), lambda p, f: strafe(p, f, -1)))

def turn(p, f, d=1, L=24):
    walk(p, f, L, 0.45); p.w('head', YAW, 18 * d, False).w('chest', YAW, 8 * d, False)
body('turn_left', 24, (cyc(24), lambda p, f: turn(p, f, 1)))
body('turn_right', 24, (cyc(24), lambda p, f: turn(p, f, -1)))

def talk(p, f, L=96):
    t = f / L; s = math.sin(TAU * t)
    idle_base(p, f, L, 0.6)
    g = 0.5 + 0.5 * math.sin(TAU * t * 2); h = math.sin(TAU * t * 3)
    # right hand gestures palm-up in front of the chest, under the head rim
    p.arm('R', (-0.13 - 0.03 * g, -0.11, 0.0 + 0.02 * g + 0.006 * h), (-0.35, -0.9, 0.15), (-1, 0.35, 0.1)); p.hand('open', 'R', False)
    p.arm('L', (-0.14, -0.07, -0.05 + 0.015 * (0.5 + 0.5 * math.sin(TAU * t * 2 + 2))), (-0.2, -0.6, -0.75), (0.2, -0.6, 0.6), 0.7)
    p.w('head', (1, 0, 0), 4 * math.sin(TAU * t * 4), False).w('head', YAW, 6 * s, False)
body('talk', 96, (cyc(96, 4), talk))

def explain(p, f, L=96):
    t = f / L
    idle_base(p, f, L, 0.5)
    a = 0.5 - 0.5 * math.cos(TAU * t)
    # left hand presents to the side palm-up, right index makes the point at chest height
    p.arm('L', Vector((-0.15, -0.105, -0.01)).lerp(Vector((-0.215, -0.07, 0.02)), a), (-0.6, -0.8, 0.1), (-1, 0.6, 0.15)); p.hand('open', 'L', False)
    p.arm('R', (-0.085, -0.12, 0.02 + 0.006 * math.sin(TAU * t * 4)), (0.15, -0.6, 0.8), (1, -0.1, 0)); p.hand('point', 'R', False)
    p.w('head', YAW, 18 * a, False).w('chest', YAW, 8 * a, False)
    p.w('head', (1, 0, 0), 3 * math.sin(TAU * t * 4), False)
body('explain', 96, (cyc(96, 4), explain))

def point_viewer(p, f):
    a = min(1, f / 10); a = 0.5 - 0.5 * math.cos(math.pi * a)
    p.stance(); p.w('chest', YAW, -10 * a, False).w('head', (0, -1, 0), -5 * a, False)
    p.arm('R', (-0.095, -0.13, 0.035), (0.05, -1, 0.15), (0.1, 0, 1), a); p.hand('point', 'R', False)
    p.mv('hips', (0, 0, -0.004 * math.sin(math.pi * min(1, f / 48))))
body('point', 48, {0: lambda p: point_viewer(p, 0), 10: lambda p: point_viewer(p, 10), 40: lambda p: point_viewer(p, 40), 48: lambda p: point_viewer(p, 48)}, loop=False)

def laugh(p, f, L=48):
    t = f / L; b = abs(math.sin(TAU * t * 3))
    p.stance()
    p.w('spine', (1, 0, 0), -10 - 5 * b, False).w('head', (1, 0, 0), -10 - 6 * b, False)
    p.w('shoulder.L', SIDE, 6 * b).mv('hips', (0, 0, 0.008 * b))
    # hands holding the belly
    p.arms((-0.08, -0.11, -0.025 + 0.006 * b), (1, -0.2, -0.3), (0, 0.2, 1)); p.hand('relax')
body('laugh', 48, (cyc(48, 2), laugh))

def jump(p, f):
    # 0 stand, 8 crouch, 12 takeoff, 22 apex, 32 land, 40 recover
    p.stance()
    crouch = {0: 0, 8: 1, 12: 0, 30: 0, 33: 1, 42: 0}; up = {0: 0, 12: 0.02, 22: 0.30, 31: 0.0, 42: 0}
    def interp(k):
        fs = sorted(k)
        for i in range(len(fs) - 1):
            if fs[i] <= f <= fs[i + 1]:
                u = (f - fs[i]) / (fs[i + 1] - fs[i]); return k[fs[i]] + (k[fs[i + 1]] - k[fs[i]]) * (0.5 - 0.5 * math.cos(math.pi * u))
        return k[fs[-1]]
    cr = interp(crouch); h = interp(up)
    if 12 <= f <= 31: h = 0.30 * math.sin(math.pi * (f - 12) / 19)
    air = 1 if 12 < f < 31 else 0
    p.mv('root', (0, 0, h))
    p.mv('hips', (0, 0.02 * cr, -0.06 * cr)).w('thigh.L', FWD, 55 * cr + 30 * air).w('shin.L', (1, 0, 0), 95 * cr + 50 * air).w('foot.L', FWD, -40 * cr)
    p.w('spine', (1, 0, 0), 18 * cr, False)
    p.w('upper_arm.L', FWD, -30 * cr + 120 * air * math.sin(math.pi * max(0, min(1, (f - 12) / 19)))).w('upper_arm.L', SIDE, 30 * air)
body('jump', 42, (cyc(42, 2), jump), loop=False)

def backflip(p, f):
    p.stance()
    crouch = max(0, 1 - abs(f - 8) / 6) if f < 14 else max(0, 1 - abs(f - 36) / 5)
    p.mv('hips', (0, 0.02 * crouch, -0.06 * crouch)).w('thigh.L', FWD, 55 * crouch).w('shin.L', (1, 0, 0), 95 * crouch).w('spine', (1, 0, 0), 18 * crouch, False)
    if 12 <= f <= 34:
        u = (f - 12) / 22; ang = 360 * (0.5 - 0.5 * math.cos(math.pi * u)); h = 0.55 * math.sin(math.pi * u)
        tuck = math.sin(math.pi * u)
        p.w('thigh.L', FWD, 100 * tuck).w('shin.L', (1, 0, 0), 120 * tuck).w('upper_arm.L', FWD, 100 * tuck).l('forearm.L', 40 * tuck, 'X')
        c = Vector((-0.0035, 0, 0.12))  # spin around the belly
        R = Matrix.Rotation(D(-ang), 4, 'X')
        M = Matrix.Translation(c + Vector((0, 0, h))) @ R @ Matrix.Translation(-c)
        pb = PB['root']; upd(); pb.matrix = rig.matrix_world.inverted() @ M @ (rig.matrix_world @ pb.matrix); upd()
body('backflip', 46, (cyc(46, 1), backflip), loop=False)

def count123(p, f):
    p.stance()
    # hand up beside the face (outside the head rim), palm to the viewer
    p.arm('R', (-0.205, -0.085, 0.055), (-0.4, -0.25, 0.9), (1, -0.2, 0), min(1, f / 6))
    kind = 'fist' if f < 14 else 'point' if f < 38 else 'two' if f < 62 else 'three'
    p.hand(kind, 'R', False)
    beat = max(0, 1 - min(abs(f - x) for x in (14, 38, 62)) / 5)
    p.w('upper_arm.R', FWD, 6 * beat, False).w('head', (1, 0, 0), 5 * beat, False).w('head', YAW, -8, False)
body('count_123', 96, (list(range(0, 97, 2)), count123), loop=False)

def angry(p, f, L=48):
    t = f / L; stomp = max(0, math.sin(TAU * t * 2))
    p.arms_down(-30); p.w('upper_arm.L', FWD, -12); p.l('forearm.L', 40, 'X'); p.hand('fist')
    p.w('spine', (1, 0, 0), 10, False).w('head', (1, 0, 0), 8, False).w('shoulder.L', SIDE, 8)
    shake = math.sin(TAU * t * 8) * 4
    p.w('upper_arm.L', FWD, shake).w('chest', YAW, shake * 0.5, False)
    p.w('thigh.R', FWD, 25 * stomp, False).w('shin.R', (1, 0, 0), 30 * stomp, False)
body('angry', 48, (cyc(48, 2), angry))

def surprised(p, f):
    a = min(1, f / 6); a = math.sin(math.pi / 2 * a)
    p.stance(); p.mv('root', (0, 0.03 * a, 0.03 * math.sin(math.pi * min(1, f / 10))))
    p.w('spine', (1, 0, 0), -12 * a, False).w('head', (1, 0, 0), -6 * a, False)
    p.arms((-0.2, -0.085, 0.05), (-0.45, -0.3, 0.85), (1, -0.1, 0), a); p.hand('open')
body('surprised', 40, (list(range(0, 12, 2)) + [20, 40], surprised), loop=False)

def shocked(p, f):
    a = min(1, f / 5)
    p.stance(); p.mv('root', (0, 0.06 * a, 0.08 * math.sin(math.pi * min(1, f / 12))))
    p.w('spine', (1, 0, 0), -18 * a, False).w('head', (1, 0, 0), -10 * a, False)
    jit = 0.004 * math.sin(f * 2.5) if f > 14 else 0
    p.arms((-0.24, -0.03, 0.06 + jit), (-0.65, -0.2, 0.75), (1, -0.2, 0.3), a); p.hand('open')
    p.w('thigh.L', SIDE, 12 * a).sc('head', (1 + 0.06 * a * math.cos(f), 1 + 0.12 * a * math.sin(math.pi * min(1, f / 8)), 1 + 0.06 * a))
body('shocked', 40, (list(range(0, 41, 2)), shocked), loop=False, scale=True)

def scared(p, f, L=32):
    t = f / L; tr = math.sin(TAU * t * 8)
    p.stance(); p.mv('hips', (0, 0.02, -0.04)).w('thigh.L', FWD, 30).w('shin.L', (1, 0, 0), 45)
    p.w('spine', (1, 0, 0), 12, False).w('head', (1, 0, 0), 10, False)
    p.w('chest', YAW, 2.5 * tr, False).w('head', YAW, 2 * tr, False)
    # shaking hands held up in front of the chest, palms out
    p.arms((-0.085, -0.115, 0.03 + 0.004 * tr), (0.1, -0.25, 1), (1, -0.1, 0)); p.hand('open')
body('scared', 32, (cyc(32, 1), scared))

def confused(p, f, L=72):
    t = f / L; scr = math.sin(TAU * t * 6)
    idle_base(p, f, L, 0.4)
    # scratching the lower side of the head
    p.arm('R', (-0.215, -0.03, 0.075 + 0.004 * scr), (0.45, 0.0, 1), (0, -1, 0)); p.hand('relax', 'R', False)
    p.curl('index', 25 + 20 * scr, 'R', False); p.curl('middle', 25 + 20 * scr, 'R', False)
    p.w('head', (0, -1, 0), 14, False).w('head', YAW, -6, False)
    p.arm('L', (-0.17, -0.07, -0.01), (-0.7, -0.7, 0.1), (-1, 0.5, 0.2)); p.hand('open', 'L', False)
body('confused', 72, (cyc(72, 3), confused))

def shrug(p, f):
    a = math.sin(math.pi * min(1, f / 36))
    p.stance(); p.w('shoulder.L', SIDE, 14 * a)
    p.arms((-0.18, -0.07, -0.005), (-0.7, -0.7, 0.1), (-1, 0.5, 0.2), a); p.hand('open')
    p.w('head', (0, -1, 0), 10 * a, False)
body('shrug', 36, (cyc(36, 3), shrug), loop=False)

def encourage(p, f, L=48):
    t = f / L; pump = max(0, math.sin(TAU * t * 2))
    idle_base(p, f, L, 0.4)
    p.arms((-0.1, -0.11, 0.0 + 0.04 * pump), (0.3, -0.5, 0.8), (1, 0, 0)); p.hand('fist')
    p.mv('hips', (0, 0, 0.01 * pump)).w('head', (1, 0, 0), -6 * pump, False)
body('encourage', 48, (cyc(48, 2), encourage))

def cheer(p, f, L=32):
    t = f / L; b = abs(math.sin(TAU * t))
    p.stance(); p.mv('root', (0, 0, 0.06 * b)).w('thigh.L', FWD, 20 * b).w('shin.L', (1, 0, 0), 40 * b)
    p.w('head', (1, 0, 0), -10, False)
    # fists up and out beside the head (can't go overhead: the head is in the way)
    p.arms((-0.235, -0.03, 0.075 + 0.012 * b), (-0.35, -0.15, 1), (0.6, -0.6, 0)); p.hand('fist')
body('cheer', 32, (cyc(32, 2), cheer))

def tease(p, f, L=48):
    t = f / L; w = math.sin(TAU * t * 4)
    p.stance()
    fd = Vector((-0.3, -0.2, 1)); fd.rotate(Quaternion((0, 1, 0), D(18 * w)))
    p.arms((-0.225, -0.04, 0.07), fd, (1, 0, 0)); p.hand('open')
    p.w('head', (0, -1, 0), 12 * math.sin(TAU * t * 2), False).w('hips', YAW, 8 * math.sin(TAU * t * 2), False)
body('tease', 48, (cyc(48, 2), tease))

def sad(p, f, L=96):
    t = f / L; s = math.sin(TAU * t)
    p.arms_down(-50); p.hand('relax')
    p.w('spine', (1, 0, 0), 12, False).w('chest', (1, 0, 0), 6 + 1.5 * s, False).w('head', (1, 0, 0), 18, False)
    p.w('shoulder.L', SIDE, -8).w('head', YAW, 4 * s, False).mv('hips', (0, 0, -0.006))
body('sad', 96, (cyc(96, 8), sad))

def cry(p, f, L=48):
    t = f / L; sob = abs(math.sin(TAU * t * 3)); r = TAU * t * 3
    p.stance()
    p.w('spine', (1, 0, 0), 8, False).w('head', (1, 0, 0), 10 - 4 * sob, False).w('shoulder.L', SIDE, 6 * sob)
    # fists rubbing just under the face (his eyes are out of reach)
    p.arms((-0.055 + 0.008 * math.sin(r), -0.115, 0.02 + 0.008 * math.cos(r)), (0.3, -0.4, 1), (1, 0, 0)); p.hand('fist')
body('cry', 48, (cyc(48, 2), cry))

def thumbs(p, f, down=False):
    a = min(1, f / 10); a = 0.5 - 0.5 * math.cos(math.pi * a)
    pump = 0.006 * math.sin((f - 14) * 0.5) if f > 14 else 0
    p.stance()
    # fist turned sideways in front of the chest (fingers to the midline, palm to the body) so the thumb reads clearly
    p.arm('R', (-0.12, -0.115, 0.005 + pump), (1, -0.35, 0.0), (0, 0, -1 if down else 1), a, share=0.6)
    p.hand('thumb', 'R', False)
    p.w('head', (0, -1, 0), (-8 if not down else 6) * a, False)
body('thumbs_up', 48, (list(range(0, 13, 2)) + list(range(16, 49, 4)), lambda p, f: thumbs(p, f)), loop=False)
body('thumbs_down', 48, (list(range(0, 13, 2)) + list(range(16, 49, 4)), lambda p, f: thumbs(p, f, True)), loop=False)

def salute(p, f):
    a = min(1, f / 10); a = math.sin(math.pi / 2 * a)
    p.stance(); p.w('spine', (1, 0, 0), -4 * a, False).w('head', (1, 0, 0), -4 * a, False)
    # flat hand angled up to the side of the head rim (his brow is out of reach)
    p.arm('R', (-0.185, -0.1, 0.07), (0.45, -0.3, 0.85), (0.1, -0.9, -0.4), a); p.hand('open', 'R', False); p.curl('thumb', 25, 'R', False)
body('salute', 48, (list(range(0, 13, 2)) + [24, 40, 48], salute), loop=False)

def namaste(p, f):
    a = min(1, f / 12); a = 0.5 - 0.5 * math.cos(math.pi * a)
    bow = math.sin(math.pi * max(0, min(1, (f - 14) / 30)))
    p.stance(); p.w('spine', (1, 0, 0), 18 * bow, False).w('head', (1, 0, 0), 12 * bow, False)
    # palms pressed together in front of the chest, fingertips forward-up under the chin
    p.arms((-0.027, -0.1, -0.012), (0.0, -0.6, 0.8), (0, 1, 0), a); p.hand('open')
body('namaste', 60, (cyc(60, 3), namaste), loop=False)

def bow(p, f):
    b = math.sin(math.pi * min(1, f / 40))
    p.stance(); p.w('spine', (1, 0, 0), 28 * b, False).w('chest', (1, 0, 0), 10 * b, False).w('head', (1, 0, 0), 10 * b, False)
    p.w('upper_arm.L', FWD, 10 * b)
body('bow', 40, (cyc(40, 4), bow), loop=False)

def wave(p, f, L=48):
    t = f / L; w = math.sin(TAU * t * 2)
    idle_base(p, f, L, 0.4)
    # arm out to the side, hand up beside the head, palm to the viewer, waving side to side
    fd = Vector((-0.25, -0.1, 1)); fd.rotate(Quaternion((0, 1, 0), D(-24 * w)))
    p.arm('R', (-0.222 - 0.008 * w, -0.05, 0.065), fd, (1, -0.15, 0)); p.hand('open', 'R', False)
    p.w('head', (0, -1, 0), -6, False)
body('wave', 48, (cyc(48, 3), wave))

def nod(p, f, yes=True, L=36):
    t = f / L; s = math.sin(TAU * t * 2) * math.sin(math.pi * t)
    p.stance(); p.w('head', (1, 0, 0) if yes else YAW, (12 if yes else 22) * s, False)
body('nod_yes', 36, (cyc(36, 2), nod), loop=False)
body('shake_no', 36, (cyc(36, 2), lambda p, f: nod(p, f, False)), loop=False)

def think(p, f, L=96):
    idle_base(p, f, L, 0.4)
    # index finger tapping the chin from below, other hand under the elbow
    tap = 0.004 * max(0, math.sin(TAU * f / 24))
    p.arm('R', (-0.05, -0.12, 0.025 + tap), (0.3, -0.35, 0.9), (1, 0, 0.2)); p.hand('point', 'R', False)
    p.arm('L', (-0.07, -0.1, -0.025), (1, -0.2, 0.1), (0, -0.3, 1)); p.hand('relax', 'L', False)
    p.w('head', (0, -1, 0), 8, False).w('head', (1, 0, 0), -8, False).w('head', YAW, 10 * math.sin(TAU * f / L), False)
body('think', 96, (cyc(96, 6), think))

def clap(p, f, L=24):
    t = f / L; c = 0.5 + 0.5 * math.cos(TAU * t * 2)
    p.stance()
    p.arms((-0.03 - 0.035 * c, -0.105, -0.005), (0.15 * c, -1, 0.35), (0, 0, 1)); p.hand('open')
    p.mv('hips', (0, 0, 0.004 * (1 - c)))
body('clap', 24, (cyc(24, 1), clap))

UP_OUT = (-0.235, -0.03, 0.08)   # highest safe wrist spot: beside the head, under the side flames
def dance1(p, f, L=48):  # bouncy arm pump
    t = f / L; b = abs(math.sin(TAU * t * 2)); s = math.sin(TAU * t)
    p.stance(); p.mv('root', (0, 0, 0.03 * b)).mv('hips', (0.02 * s, 0, -0.02 * (1 - b)))
    p.w('thigh.L', FWD, 30 * max(0, s)).w('shin.L', (1, 0, 0), 50 * max(0, s))
    p.w('thigh.R', FWD, 30 * max(0, -s), False).w('shin.R', (1, 0, 0), 50 * max(0, -s), False)
    for S, u in (('L', max(0, s)), ('R', max(0, -s))):
        p.arm(S, Vector((-0.16, -0.08, -0.02)).lerp(Vector(UP_OUT), u), (-0.3, -0.3, 0.9), (1, 0, 0))
    p.hand('fist')
    p.w('head', (0, -1, 0), 12 * s, False).w('chest', (0, -1, 0), -6 * s, False)
body('dance_bounce', 48, (cyc(48, 2), dance1))

def dance2(p, f, L=64):  # disco point + side step
    t = f / L; s = math.sin(TAU * t); half = 1 if (f // 16) % 2 == 0 else -1
    p.stance(); p.mv('hips', (0.03 * s, 0, -0.01 * abs(math.cos(TAU * t * 2))))
    p.w('thigh.L', SIDE, 15 * max(0, s)).w('thigh.R', (0, 1, 0), 15 * max(0, -s), False)
    side = 'L' if half > 0 else 'R'; other = 'R' if half > 0 else 'L'
    p.arm(side, (-0.24, -0.045, 0.075), (-0.55, -0.15, 0.82), (0.4, -0.6, 0.3)); p.hand('point', side, False)
    p.arm(other, (-0.105, 0.005, -0.07), (0.35, 0.2, -1), (0, -1, 0)); p.hand('relax', other, False)
    p.w('chest', YAW, 20 * half, False).w('head', YAW, 15 * half, False)
body('dance_disco', 64, (cyc(64, 2), dance2))

def dance3(p, f, L=32):  # arm wave / robot-ish sway
    t = f / L; s = math.sin(TAU * t); c = math.cos(TAU * t)
    p.stance(); p.mv('hips', (0, 0, -0.012 * abs(s)))
    for S, ph in (('L', s), ('R', -s)):
        p.arm(S, (-0.235, -0.045, 0.02 + 0.045 * ph), (-1, -0.2, 0.35 * ph), (0, -1, 0))
    p.w('chest', (0, -1, 0), 8 * s, False).w('head', (0, -1, 0), -10 * s, False)
    p.w('thigh.L', FWD, 10 * max(0, c)).w('shin.L', (1, 0, 0), 25 * max(0, c))
    p.hand('open')
body('dance_wave', 32, (cyc(32, 2), dance3))

def victory(p, f):
    a = min(1, f / 10)
    p.stance(); p.mv('root', (0, 0, 0.12 * math.sin(math.pi * min(1, f / 16))))
    p.arm('R', UP_OUT, (-0.3, -0.2, 1), (1, -0.1, 0), a); p.hand('two', 'R', False)
    p.arm('L', (-0.1, -0.11, 0.01), (0.3, -0.5, 0.8), (1, 0, 0), a); p.hand('fist', 'L', False)
    p.w('head', (0, -1, 0), -10 * a, False)
body('victory', 48, (list(range(0, 17, 2)) + [24, 36, 48], victory), loop=False)

# ---- lying on the floor (chill / sleep). Posed upright in the body frame, then `lie` lays him down on the real mesh contact.
def lie_side(p, f, L=96):  # reclining on his right side, cheek propped on the hand, top leg bent
    t = f / L; br = math.sin(TAU * t); tap = max(0, math.sin(TAU * t * 2)) ** 2
    p.stance(); p.w('chest', (1, 0, 0), -1.5 * br, False)
    p.w('thigh.L', FWD, 32, False).w('shin.L', (1, 0, 0), 55 + 10 * tap, False).w('foot.L', FWD, -12, False)
    p.w('thigh.R', FWD, 6, False).w('head', (1, 0, 0), -4, False)
    # curl the torso up off the ground side (his head is far wider than his hips)
    p.w('spine', (0, 1, 0), 14, False).w('chest', (0, 1, 0), 12, False).w('neck', (0, 1, 0), 6, False)
    p.arm('R', (-0.17, -0.12, 0.06), (0.25, -0.2, 1), (0, -1, 0), pole=(-1, -0.3, -0.2)); p.hand('relax', 'R', False)
    p.arm('L', (-0.12, -0.04, -0.085 + 0.003 * br), (0.1, -0.15, -1), (0, -1, 0)); p.hand('relax', 'L', False)
    lie(p, 'lie_side', ((0, 1, 0), -90), (0, 1, 0), (0, -1, 0), level_leg='R')
body('lie_side', 96, (cyc(96, 8), lie_side))

def lie_back(p, f, L=120):  # flat on the back, arms and legs open (starfish) - sleeping / chilling
    t = f / L; br = math.sin(TAU * t)
    p.stance(); p.w('chest', (1, 0, 0), -2 * br, False).w('head', (1, 0, 0), 18 + 1.5 * br, False)
    p.arms((-0.235, 0.05, 0.06 + 0.003 * br), (-0.8, 0.1, 0.6), (0, 0, 1)); p.hand('relax')
    p.w('thigh.L', SIDE, 14).w('foot.L', FWD, -18)
    lie(p, 'lie_back', ((1, 0, 0), -90), (1, 0, 0), FWD)
body('lie_back', 120, (cyc(120, 10), lie_back))

# ============================================================ FACE CLIPS
EYE = dict(open=0, half=1, closed=2, happy=3, wide=4, angry=5, sad=6, sleepy=7, squint=8, dizzy=9, crying=10, tight=11, annoyed=12, smug=13, shocked=14, wince=15)
BROW = dict(neutral=0, raised=1, angry=2, sad=3, worried=4, determined=5, flat=6, skeptic=7)
MOUTH = dict(smile=0, open_smile=1, laugh=2, grin=3, frown=4, wail=5, pout=6, smirk=7, o=8, scared=9, tongue=10, gritted=11, flat=12, kiss=13,
             mbp=14, a=15, e=16, i=17, vo=18, u=19, fv=20, l=21, th=22, sad_open=23)
IRIS = dict(normal=0, heart=1, star=2, tiny=3)
VIS = ['mbp', 'a', 'e', 'i', 'vo', 'u', 'fv', 'l', 'th']

def face(name, length, keys, loop=True):
    """keys: list of (frame, dict) ; dict keys: eye eyeR brow browR mouth iris nose fx gaze sq sqR boff brot pupil"""
    act_new('face_' + name)
    state = dict(eye='open', eyeR=None, brow='neutral', browR=None, mouth='smile', iris='normal', nose=0, fx=(0, 0, 0), gaze=(0, 0), sq=0, sqR=None, boff=0, brot=0, pupil=0)
    for f, d in keys:
        state.update(d)
        s = state
        def L(b, x=0, y=0, z=0): PB[b].location = (x / 100, y / 100, z / 100)
        L('ctl_eye.L', EYE[s['eye']]); L('ctl_eye.R', EYE[s['eyeR'] or s['eye']])
        L('ctl_brow.L', BROW[s['brow']]); L('ctl_brow.R', BROW[s['browR'] or s['brow']])
        L('ctl_mouth', MOUTH[s['mouth']]); L('ctl_iris', IRIS[s['iris']]); L('ctl_nose', s['nose'])
        L('shp_eye.L', 0, s['sq']); L('shp_eye.R', 0, s['sqR'] if s['sqR'] is not None else s['sq'])
        L('shp_brow.L', 0, s['boff'], s['brot']); L('shp_brow.R', 0, s['boff'], s['brot']); L('shp_pupil', 0, s['pupil'])
        fx = s['fx']; L('ctl_fx', fx[0], fx[1], fx[2])
        PB['eye_target'].location = (s['gaze'][0] / 11, s['gaze'][1] / 11, 0)
        key_bones(FACE_STATE + FACE_SHAPE, f + 1, rot=False, loc=True)
        state['eyeR'] = d.get('eyeR', None) if 'eyeR' in d else state['eyeR']
    for fc in fcurves(bpy.data.actions['face_' + name]):
        if '"ctl_' in fc.data_path and '"ctl_fx"' not in fc.data_path:
            for k in fc.keyframe_points: k.interpolation = 'CONSTANT'
    reset(FACE_STATE + FACE_SHAPE)
    CLIPS['face_' + name] = dict(frames=length, loop=loop)

def with_blinks(base, length, blink_at, extra=()):
    ks = [(0, dict(base))]
    for b in blink_at:
        ks += [(b, dict(eye='half')), (b + 1, dict(eye='closed')), (b + 3, dict(eye='half')), (b + 4, dict(eye=base.get('eye', 'open')))]
    ks += list(extra); ks.sort(key=lambda k: k[0]); ks.append((length, dict(base)))
    # make later keys inherit base
    return ks

def talking(base, length, seed, blink_at=(), mouth_pool=VIS, rest='mbp'):
    rnd = random.Random(seed); ks = [(0, dict(base, mouth=rest))]; f = 2
    while f < length - 4:
        if rnd.random() < 0.15: ks.append((f, dict(mouth=rest))); f += rnd.choice((4, 6)); continue
        ks.append((f, dict(mouth=rnd.choice(mouth_pool)))); f += rnd.choice((3, 3, 4, 5))
    for b in blink_at: ks += [(b, dict(eye='closed')), (b + 3, dict(eye=base.get('eye', 'open')))]
    ks.sort(key=lambda k: k[0]); ks.append((length, dict(base, mouth=rest))); return ks

face('neutral', 120, with_blinks(dict(eye='open', mouth='smile'), 120, (40, 100)))
face('happy', 96, with_blinks(dict(eye='open', brow='raised', mouth='open_smile', boff=0.4), 96, (60,)))
face('very_happy', 72, [(0, dict(eye='happy', brow='raised', mouth='laugh', boff=0.5, fx=(0, 0.6, 0)))])
face('excited', 72, with_blinks(dict(eye='wide', brow='raised', mouth='open_smile', iris='star', boff=0.8, pupil=1), 72, (50,)))
face('laugh', 48, [(0, dict(eye='happy', brow='raised', mouth='laugh', boff=0.6, nose=1)), (6, dict(mouth='open_smile')), (12, dict(mouth='laugh')),
                   (18, dict(mouth='open_smile')), (24, dict(mouth='laugh')), (30, dict(mouth='open_smile')), (36, dict(mouth='laugh')), (42, dict(mouth='open_smile'))])
face('sad', 96, with_blinks(dict(eye='sad', brow='sad', mouth='frown', gaze=(0, -1.0)), 96, (50,)))
face('cry', 48, [(0, dict(eye='crying', brow='worried', mouth='wail', fx=(1, 0, 0))), (12, dict(mouth='sad_open')), (24, dict(mouth='wail')), (36, dict(mouth='sad_open'))])
face('angry', 48, [(0, dict(eye='angry', brow='angry', mouth='gritted', fx=(0, 0, -1), nose=1, brot=0)), (24, dict(mouth='frown'))])
face('furious', 24, [(0, dict(eye='angry', brow='angry', mouth='wail', fx=(0, 0, -1), nose=1, boff=-0.4)), (12, dict(mouth='gritted'))])
face('surprised', 40, [(0, dict(eye='open', mouth='smile')), (2, dict(eye='wide', brow='raised', mouth='o', boff=1.0, iris='normal', pupil=-1))])
face('shocked', 40, [(0, dict(eye='open', mouth='smile')), (2, dict(eye='shocked', brow='raised', mouth='wail', iris='tiny', boff=1.2, fx=(0, 0, 1)))])
face('scared', 32, [(0, dict(eye='wide', brow='worried', mouth='scared', iris='tiny', fx=(0, 0, 1))), (8, dict(gaze=(-1.2, 0))), (16, dict(gaze=(1.2, 0))), (24, dict(gaze=(0, 0)))])
face('confused', 72, with_blinks(dict(eye='open', brow='skeptic', mouth='flat', gaze=(0.8, 0.8), brot=0), 72, (40,), [(36, dict(mouth='smirk'))]))
face('thinking', 96, with_blinks(dict(eye='half', brow='skeptic', mouth='pout', gaze=(1.2, 1.2)), 96, (64,)))
face('tease', 48, [(0, dict(eye='open', eyeR='closed', brow='raised', mouth='tongue')), (24, dict(eye='open', eyeR='closed', mouth='tongue'))])
face('pout', 72, with_blinks(dict(eye='annoyed', brow='determined', mouth='pout', fx=(0, 0.7, 0), gaze=(-1, 0)), 72, (44,)))
face('love', 72, with_blinks(dict(eye='open', brow='raised', mouth='open_smile', iris='heart', fx=(0, 1, 0)), 72, (50,)))
face('smug', 72, with_blinks(dict(eye='smug', brow='skeptic', mouth='smirk'), 72, (54,)))
face('sleepy', 96, [(0, dict(eye='sleepy', brow='flat', mouth='flat')), (40, dict(eye='closed')), (60, dict(eye='sleepy'))])
face('yawn', 84, [(0, dict(eye='open', mouth='smile')), (12, dict(eye='closed', brow='raised', mouth='vo', boff=0.6)), (24, dict(mouth='wail', eye='tight')),
                  (58, dict(mouth='vo', eye='closed')), (68, dict(eye='sleepy', mouth='flat', boff=0)), (84, dict(eye='open', mouth='smile'))], loop=False)
face('dizzy', 48, [(0, dict(eye='dizzy', brow='worried', mouth='kiss'))])
face('embarrassed', 72, with_blinks(dict(eye='happy', brow='worried', mouth='grin', fx=(0, 1, 0.7)), 72, ()))
face('determined', 72, with_blinks(dict(eye='squint', brow='determined', mouth='flat'), 72, (48,)))
face('disgusted', 48, [(0, dict(eye='squint', brow='angry', mouth='tongue', nose=1))])
face('wink', 36, [(0, dict(eye='open', mouth='smile')), (6, dict(eyeR='closed', brow='raised', mouth='grin')), (30, dict(eye='open', eyeR='open', mouth='smile'))], loop=False)
face('look_around', 144, with_blinks(dict(eye='open', mouth='smile'), 144, (60, 118),
     [(14, dict(gaze=(1.8, 0.2))), (46, dict(gaze=(-1.8, 0.2))), (62, dict(gaze=(-1.8, 0.2))), (100, dict(gaze=(0, 0)))]))
face('wince', 24, [(0, dict(eye='wince', brow='worried', mouth='gritted'))])
face('asleep', 120, [(0, dict(eye='closed', brow='flat', mouth='smile', boff=-0.2)), (50, dict(mouth='u')), (74, dict(mouth='smile'))])
face('talk', 96, talking(dict(eye='open', brow='neutral', mouth='mbp'), 96, 1, (44,)))
face('talk_happy', 96, talking(dict(eye='open', brow='raised', boff=0.4), 96, 2, (60,), VIS + ['open_smile', 'open_smile']))
face('talk_excited', 96, talking(dict(eye='wide', brow='raised', boff=0.8, iris='star'), 96, 3, (), VIS + ['laugh', 'open_smile']))
face('talk_sad', 96, talking(dict(eye='sad', brow='sad', gaze=(0, -0.8)), 96, 4, (50,), VIS + ['sad_open'], 'frown'))
face('talk_angry', 96, talking(dict(eye='angry', brow='angry', fx=(0, 0, -1)), 96, 5, (), VIS + ['gritted'], 'gritted'))
face('count', 96, talking(dict(eye='open', brow='raised'), 96, 6, (70,), ['vo', 'u', 'e', 'i', 'th', 'a']))

# ============================================================ FLAME CLIPS (secondary motion layer)
def flames(name, length, amp, speed):
    act_new('flames_' + name)
    ph = {n: random.Random(n).random() * TAU for n in FLAMES}
    for f in range(0, length + 1, 2):
        reset(FLAMES); t = f / length
        for n in FLAMES:
            tip = n.split('_')[-1].startswith('02')
            a = amp * (1.6 if tip else 1.0)
            s = math.sin(TAU * speed * t + ph[n] + (0.9 if tip else 0))
            c = math.sin(TAU * speed * t * (2 if 'top' in n else 1) + ph[n] * 1.7)
            PB[n].rotation_quaternion = Quaternion((1, 0, 0), D(a * s)) @ Quaternion((0, 0, 1), D(a * 0.6 * c))
            PB[n].scale = (1, 1 + 0.04 * amp / 6 * math.sin(TAU * speed * 2 * t + ph[n]), 1)
        key_bones(FLAMES, f + 1, loc=False, scale=True)
    reset(FLAMES); CLIPS['flames_' + name] = dict(frames=length, loop=True)
flames('idle', 96, 5, 2)
flames('active', 48, 9, 2)
flames('intense', 24, 14, 2)

# ============================================================ pairings + save
PAIR = {  # body -> (default face, flames)
    'idle': ('neutral', 'idle'), 'idle_breathe_big': ('neutral', 'idle'), 'idle_look_around': ('look_around', 'idle'), 'idle_yawn': ('yawn', 'idle'),
    'idle_impatient': ('pout', 'idle'), 'sit_floor': ('neutral', 'idle'), 'sit_down': ('neutral', 'idle'),
    'walk': ('happy', 'active'), 'walk_back': ('neutral', 'active'), 'run': ('determined', 'intense'), 'strafe_left': ('neutral', 'active'),
    'strafe_right': ('neutral', 'active'), 'turn_left': ('neutral', 'idle'), 'turn_right': ('neutral', 'idle'),
    'talk': ('talk', 'idle'), 'explain': ('talk_happy', 'idle'), 'point': ('wink', 'idle'), 'laugh': ('laugh', 'active'), 'jump': ('excited', 'intense'),
    'backflip': ('excited', 'intense'), 'count_123': ('count', 'idle'), 'angry': ('angry', 'intense'), 'surprised': ('surprised', 'active'),
    'shocked': ('shocked', 'intense'), 'scared': ('scared', 'active'), 'confused': ('confused', 'idle'), 'shrug': ('confused', 'idle'),
    'encourage': ('talk_excited', 'active'), 'cheer': ('very_happy', 'intense'), 'tease': ('tease', 'active'), 'sad': ('sad', 'idle'), 'cry': ('cry', 'idle'),
    'thumbs_up': ('happy', 'idle'), 'thumbs_down': ('pout', 'idle'), 'salute': ('determined', 'idle'), 'namaste': ('happy', 'idle'), 'bow': ('neutral', 'idle'),
    'wave': ('happy', 'idle'), 'nod_yes': ('happy', 'idle'), 'shake_no': ('pout', 'idle'), 'think': ('thinking', 'idle'), 'clap': ('very_happy', 'active'),
    'dance_bounce': ('very_happy', 'intense'), 'dance_disco': ('smug', 'intense'), 'dance_wave': ('happy', 'active'), 'victory': ('very_happy', 'intense'),
    'lie_side': ('smug', 'idle'), 'lie_back': ('asleep', 'idle'),
}
rig.animation_data.action = bpy.data.actions.get('body_idle') or next(a for a in bpy.data.actions if a.name.startswith('body_'))
for pb in PB: pb.location = (0, 0, 0); pb.rotation_quaternion = (1, 0, 0, 0); pb.scale = (1, 1, 1)
sc.frame_start, sc.frame_end = 1, 72
json.dump({'fps': 24, 'clips': CLIPS, 'pairs': {k: {'face': 'face_' + v[0], 'flames': 'flames_' + v[1]} for k, v in PAIR.items()}}, open(OUT_JSON, 'w'), indent=1)
print('CLIPS', len(CLIPS), 'body', sum(k.startswith('body') for k in CLIPS), 'face', sum(k.startswith('face') for k in CLIPS))
for _m in _MODS: _m.show_viewport = True
bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)

