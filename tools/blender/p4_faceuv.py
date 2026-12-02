# Phase 4: FaceUV = head-local front projection in centimetres, sentinel elsewhere
import bpy, bmesh, sys, numpy as np
out = sys.argv[-1]
XC, ZC = -0.0035, 0.25          # face origin (symmetry plane, eye line)
SENT = 1000.0
o = bpy.data.objects['char1']; me = o.data
hgi = o.vertex_groups['head'].index
headw = np.zeros(len(me.vertices))
for v in me.vertices:
    for g in v.groups:
        if g.group == hgi: headw[v.index] = g.weight
P = np.array([v.co[:] for v in me.vertices])
bm = bmesh.new(); bm.from_mesh(me); bm.normal_update()
# nose: most forward point near centre below the eyes
c = (np.abs(P[:, 0] - XC) < 0.03) & (P[:, 2] > 0.18) & (P[:, 2] < 0.24)
ni = np.where(c)[0][np.argmin(P[c, 1])]
print('NOSE tip', np.round(P[ni], 4), 'uv', round((P[ni, 0] - XC) * 100, 2), round((P[ni, 2] - ZC) * 100, 2))
inreg = (headw > 0.999) & (P[:, 1] < 0.0)
if 'FaceUV' in me.uv_layers: me.uv_layers.remove(me.uv_layers['FaceUV'])
me.uv_layers.new(name='FaceUV')
bm.free(); bm = bmesh.new(); bm.from_mesh(me); bm.normal_update()
lay = bm.loops.layers.uv['FaceUV']
n_in = 0
for f in bm.faces:
    ok = all(inreg[v.index] for v in f.verts) and f.normal.y < -0.15
    for l in f.loops:
        if ok:
            p = l.vert.co; l[lay].uv = ((p.x - XC) * 100.0, (p.z - ZC) * 100.0)
        else:
            l[lay].uv = (SENT, SENT)
    n_in += ok
bm.to_mesh(me)
U = np.array([[(P[i, 0] - XC) * 100, (P[i, 2] - ZC) * 100] for i in np.where(inreg)[0]])
print('FACEUV polys mapped', n_in, 'of', len(me.polygons), 'u range', U[:, 0].min().round(2), U[:, 0].max().round(2), 'v range', U[:, 1].min().round(2), U[:, 1].max().round(2))
# keep UVMap as the active render map for the base texture
me.uv_layers.active = me.uv_layers['UVMap']; me.uv_layers['UVMap'].active_render = True
bpy.ops.wm.save_as_mainfile(filepath=out)
