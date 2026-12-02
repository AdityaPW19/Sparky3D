# Phase 7: cartoon glove weights. The glove (palm + cuff) is a rigid mitt on the hand bone; fingers only bend near the knuckles.
# Removes forearm influence from glove verts and fades finger influence out towards the wrist.
# usage: blender -b Sparky3D_P5_atlas.blend --python p7_hands.py   (saves in place)
import bpy, numpy as np
from mathutils import Vector

o = bpy.data.objects['char1']; me = o.data; rig = bpy.data.objects['Sparky_Rig']; B = rig.data.bones
im = bpy.data.images['Image_0']; W, H = im.size
px = np.array(im.pixels[:], dtype=np.float32).reshape(H, W, 4)
uv = me.uv_layers['UVMap'].data
vcol = {}
for l in me.loops:
    if l.vertex_index not in vcol:
        u = uv[l.index].uv; vcol[l.vertex_index] = px[min(H - 1, int(u.y * H)), min(W - 1, int(u.x * W)), :3]
VG = o.vertex_groups
def ss(a, b, x): t = min(1, max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t)

for S in 'LR':
    hand = B[f'hand.{S}']; h0 = hand.head_local
    K = sum((B[f'{f}_01.{S}'].head_local for f in ('index', 'middle', 'ring')), Vector()) / 3
    axis = (K - h0); L = axis.length; axis.normalize()
    fingers = [n for n in B.keys() if n.endswith('.' + S) and n.split('_')[0] in ('thumb', 'index', 'middle', 'ring')]
    arm = [f'forearm.{S}', f'upper_arm.{S}']
    gi = {VG[n].index: n for n in fingers + arm + [f'hand.{S}'] if n in VG}
    changed = 0
    for v in me.vertices:
        w = {gi[g.group]: g.weight for g in v.groups if g.group in gi and g.weight > 0}
        if not any(n in w for n in fingers + [f'hand.{S}']): continue
        white = vcol[v.index].min() > 0.7
        t = (v.co - h0).dot(axis) / L
        if not white and t > -0.1: white = True       # glove interior / cuff lip not textured white
        if not white: continue
        for n in arm: w.pop(n, None)
        keep = ss(0.45, 0.85, t)                        # 0 at the wrist side of the palm, 1 past the knuckles
        moved = 0
        for n in fingers:
            if n in w and not n.startswith('thumb'):
                moved += w[n] * (1 - keep); w[n] *= keep
            elif n in w:                                 # thumb sits at the side of the palm: fade it out a bit earlier
                k2 = ss(0.25, 0.65, t); moved += w[n] * (1 - k2); w[n] *= k2
        w[f'hand.{S}'] = w.get(f'hand.{S}', 0) + moved
        tot = sum(w.values())
        if tot <= 0: continue
        for n in fingers + arm + [f'hand.{S}']:
            if n in VG: VG[n].remove([v.index])
        for n, x in w.items():
            if x / tot > 0.005: VG[n].add([v.index], x / tot, 'REPLACE')
        changed += 1
    print('HANDS', S, 'verts reweighted', changed)
bpy.ops.wm.save_mainfile()
