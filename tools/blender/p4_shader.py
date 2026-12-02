# Phase 4: face control bones + sprite compositing shader + rough cel + outline
import bpy, json, sys, math
from mathutils import Vector
args = sys.argv[sys.argv.index('--') + 1:]
ATLAS, LAYOUT, OUT = args[0], args[1], args[2]
lay = json.load(open(LAYOUT)); L = lay['layers']; A = float(lay['atlasSize'])
o = bpy.data.objects['char1']; rig = bpy.data.objects['Sparky_Rig']

# ---------------------------------------------------------------- control bones
CTRL = {  # state bones (X = state index, stepped) and shape bones (smooth sliders)
    'ctl_mouth': (0.00, -0.30, 0.42),
    'ctl_eye.L': (0.09, -0.30, 0.50), 'ctl_eye.R': (-0.09, -0.30, 0.50),
    'ctl_brow.L': (0.09, -0.30, 0.56), 'ctl_brow.R': (-0.09, -0.30, 0.56),
    'ctl_iris': (0.00, -0.30, 0.50),
    'ctl_nose': (0.00, -0.30, 0.38),
    'shp_eye.L': (0.14, -0.30, 0.50), 'shp_eye.R': (-0.14, -0.30, 0.50),
    'shp_brow.L': (0.14, -0.30, 0.56), 'shp_brow.R': (-0.14, -0.30, 0.56),
    'shp_pupil': (0.00, -0.30, 0.46),
    'ctl_fx': (0.00, -0.30, 0.62),
}
bpy.context.view_layer.objects.active = rig
for ob in bpy.context.selected_objects: ob.select_set(False)
rig.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
eb = rig.data.edit_bones
off = rig.matrix_world.inverted()
for n, p in CTRL.items():
    if n in eb: eb.remove(eb[n])
    b = eb.new(n); h = off @ Vector(p); b.head = h; b.tail = h + Vector((0, 0, 0.02))
    b.parent = eb['head']; b.use_deform = False
    b.align_roll(Vector((0, -1, 0)))   # local X = world +X, local Y = world up
bpy.ops.object.mode_set(mode='OBJECT')
col = rig.data.collections.get('Face') or rig.data.collections.new('Face')
for n in CTRL: col.assign(rig.data.bones[n])
for n in CTRL:
    pb = rig.pose.bones[n]; pb.lock_rotation = (True, True, True); pb.lock_scale = (True, True, True)
    pb.custom_shape = None
# control objects must not deform the mesh
for n in CTRL:
    if o.vertex_groups.get(n): o.vertex_groups.remove(o.vertex_groups[n])

# ---------------------------------------------------------------- node helpers
def mathn(nt, op, a, b=None, c=None, clamp=False):
    n = nt.nodes.new('ShaderNodeMath'); n.operation = op; n.use_clamp = clamp
    for i, v in enumerate([a, b, c]):
        if v is None: continue
        if isinstance(v, (int, float)): n.inputs[i].default_value = v
        else: nt.links.new(v, n.inputs[i])
    return n.outputs[0]

# ---------------------------------------------------------------- FaceCell group
def face_cell_group():
    name = 'FaceCell'
    if name in bpy.data.node_groups: bpy.data.node_groups.remove(bpy.data.node_groups[name])
    g = bpy.data.node_groups.new(name, 'ShaderNodeTree')
    ins = ['CenterU', 'CenterV', 'SizeU', 'SizeV', 'Flip', 'OffU', 'OffV', 'Rot', 'ScaleU', 'ScaleV', 'State', 'Cols', 'CellX', 'CellY', 'CW', 'CH']
    g.interface.new_socket('FaceUV', in_out='INPUT', socket_type='NodeSocketVector')
    for s in ins:
        sk = g.interface.new_socket(s, in_out='INPUT', socket_type='NodeSocketFloat')
        if s in ('Flip', 'ScaleU', 'ScaleV'): sk.default_value = 1.0
    g.interface.new_socket('AtlasUV', in_out='OUTPUT', socket_type='NodeSocketVector')
    g.interface.new_socket('Mask', in_out='OUTPUT', socket_type='NodeSocketFloat')
    gi = g.nodes.new('NodeGroupInput'); go = g.nodes.new('NodeGroupOutput')
    I = lambda s: gi.outputs[s]
    sep = g.nodes.new('ShaderNodeSeparateXYZ'); g.links.new(I('FaceUV'), sep.inputs[0])
    m = lambda *a, **k: mathn(g, *a, **k)
    du = m('MULTIPLY', m('SUBTRACT', m('SUBTRACT', sep.outputs[0], I('CenterU')), I('OffU')), I('Flip'))
    dv = m('SUBTRACT', m('SUBTRACT', sep.outputs[1], I('CenterV')), I('OffV'))
    cs, sn = m('COSINE', I('Rot')), m('SINE', I('Rot'))
    ru = m('ADD', m('MULTIPLY', du, cs), m('MULTIPLY', dv, sn))
    rv = m('SUBTRACT', m('MULTIPLY', dv, cs), m('MULTIPLY', du, sn))
    cu = m('ADD', m('DIVIDE', m('DIVIDE', ru, I('ScaleU')), I('SizeU')), 0.5)
    cv = m('ADD', m('DIVIDE', m('DIVIDE', rv, I('ScaleV')), I('SizeV')), 0.5)
    mask = m('MULTIPLY', m('MULTIPLY', m('GREATER_THAN', cu, 0.0), m('LESS_THAN', cu, 1.0)),
             m('MULTIPLY', m('GREATER_THAN', cv, 0.0), m('LESS_THAN', cv, 1.0)))
    s = m('ROUND', I('State'))
    row = m('FLOOR', m('DIVIDE', s, I('Cols')))
    colv = m('SUBTRACT', s, m('MULTIPLY', row, I('Cols')))
    # 1px inset keeps linear filtering inside the cell
    cuc = m('MINIMUM', m('MAXIMUM', cu, m('DIVIDE', 1.0, I('CW'))), m('SUBTRACT', 1.0, m('DIVIDE', 1.0, I('CW'))))
    cvc = m('MINIMUM', m('MAXIMUM', cv, m('DIVIDE', 1.0, I('CH'))), m('SUBTRACT', 1.0, m('DIVIDE', 1.0, I('CH'))))
    px = m('ADD', I('CellX'), m('MULTIPLY', m('ADD', colv, cuc), I('CW')))
    py = m('ADD', m('ADD', I('CellY'), m('MULTIPLY', row, I('CH'))), m('MULTIPLY', m('SUBTRACT', 1.0, cvc), I('CH')))
    comb = g.nodes.new('ShaderNodeCombineXYZ')
    g.links.new(m('DIVIDE', px, A), comb.inputs[0]); g.links.new(m('SUBTRACT', 1.0, m('DIVIDE', py, A)), comb.inputs[1])
    g.links.new(comb.outputs[0], go.inputs['AtlasUV']); g.links.new(mask, go.inputs['Mask'])
    return g

FC = face_cell_group()

# ---------------------------------------------------------------- material
mat = o.material_slots[0].material
mat.name = 'Sparky_Cel'
nt = mat.node_tree
for n in list(nt.nodes): nt.nodes.remove(n)
N, Ln = nt.nodes.new, nt.links.new
uvb = N('ShaderNodeUVMap'); uvb.uv_map = 'UVMap'
base = N('ShaderNodeTexImage'); base.image = bpy.data.images['Image_0']; Ln(uvb.outputs[0], base.inputs[0])
uvf = N('ShaderNodeUVMap'); uvf.uv_map = 'FaceUV'
if 'FaceAtlas' in bpy.data.images: bpy.data.images.remove(bpy.data.images['FaceAtlas'])
atlas = bpy.data.images.load(ATLAS); atlas.name = 'FaceAtlas'; atlas.alpha_mode = 'STRAIGHT'; atlas.pack()

def value(label, default=0.0):
    v = N('ShaderNodeValue'); v.label = v.name = label; v.outputs[0].default_value = default; return v.outputs[0]

def drive(sock_node_name, bone, chan, expr='v'):
    node = nt.nodes[sock_node_name]
    fc = node.outputs[0].driver_add('default_value'); d = fc.driver; d.type = 'SCRIPTED'; d.expression = expr
    var = d.variables.new(); var.name = 'v'; var.type = 'TRANSFORMS'
    t = var.targets[0]; t.id = rig; t.bone_target = bone; t.transform_type = chan; t.transform_space = 'LOCAL_SPACE'

# controls (state = local X location in cm-free "index" units; continuous values on Y/Z)
CTL = {}
for n in ['mouth', 'nose', 'eyeL', 'eyeR', 'browL', 'browR', 'browLoffV', 'browRoffV', 'browLrot', 'browRrot', 'eyeLsqV', 'eyeRsqV', 'iris', 'pupil', 'gazeU', 'gazeV',
          'tears', 'blush', 'sweat', 'anger']:
    CTL[n] = value('ctl_' + n, 1.0 if n in ('eyeLsqV', 'eyeRsqV', 'pupil') else 0.0)
# channel map: bone local X/Y/Z location. 1 unit of location = 1 state step (states), cm (offsets), radians*... see guide
S = 100.0   # bone location in metres -> 'index' (1 cm move = 1 state)
drive('ctl_mouth', 'ctl_mouth', 'LOC_X', f'v*{S}')
drive('ctl_nose', 'ctl_nose', 'LOC_X', f'v*{S}')
drive('ctl_eyeL', 'ctl_eye.L', 'LOC_X', f'v*{S}'); drive('ctl_eyeR', 'ctl_eye.R', 'LOC_X', f'v*{S}')
drive('ctl_eyeLsqV', 'shp_eye.L', 'LOC_Y', f'max(0.2,1+v*{S}*0.1)'); drive('ctl_eyeRsqV', 'shp_eye.R', 'LOC_Y', f'max(0.2,1+v*{S}*0.1)')
drive('ctl_browL', 'ctl_brow.L', 'LOC_X', f'v*{S}'); drive('ctl_browR', 'ctl_brow.R', 'LOC_X', f'v*{S}')
drive('ctl_browLoffV', 'shp_brow.L', 'LOC_Y', f'v*{S}'); drive('ctl_browRoffV', 'shp_brow.R', 'LOC_Y', f'v*{S}')
drive('ctl_browLrot', 'shp_brow.L', 'LOC_Z', f'v*{S}*0.1'); drive('ctl_browRrot', 'shp_brow.R', 'LOC_Z', f'v*{S}*0.1')
drive('ctl_iris', 'ctl_iris', 'LOC_X', f'v*{S}'); drive('ctl_pupil', 'shp_pupil', 'LOC_Y', f'max(0.3,1+v*{S}*0.1)')
drive('ctl_tears', 'ctl_fx', 'LOC_X', f'min(1,max(0,v*{S}))'); drive('ctl_blush', 'ctl_fx', 'LOC_Y', f'min(1,max(0,v*{S}))')
drive('ctl_sweat', 'ctl_fx', 'LOC_Z', f'min(1,max(0,v*{S}))'); drive('ctl_anger', 'ctl_fx', 'LOC_Z', f'min(1,max(0,-v*{S}))')
drive('ctl_gazeU', 'eye_target', 'LOC_X', 'min(2.2,max(-2.2,v*11))')
drive('ctl_gazeV', 'eye_target', 'LOC_Y', 'min(1.8,max(-1.8,v*11))')

def cell(layer, side, state, offU=None, offV=None, rot=None, scaleU=None, scaleV=None, centerShift=None):
    Ly = L[layer]; g = N('ShaderNodeGroup'); g.node_tree = FC
    Ln(uvf.outputs[0], g.inputs['FaceUV'])
    cu, cv = Ly['centerCm']; mirror = Ly['mirror']
    g.inputs['CenterU'].default_value = cu * side; g.inputs['CenterV'].default_value = cv
    g.inputs['SizeU'].default_value, g.inputs['SizeV'].default_value = Ly['sizeCm']
    g.inputs['Flip'].default_value = (-1.0 if (side < 0 and mirror) else 1.0)
    for k, v in [('Cols', Ly['cols']), ('CellX', Ly['x']), ('CellY', Ly['y']), ('CW', Ly['cw']), ('CH', Ly['ch'])]: g.inputs[k].default_value = v
    for k, v in [('State', state), ('OffU', offU), ('OffV', offV), ('Rot', rot), ('ScaleU', scaleU), ('ScaleV', scaleV)]:
        if v is None: continue
        if isinstance(v, (int, float)): g.inputs[k].default_value = v
        else: Ln(v, g.inputs[k])
    tex = N('ShaderNodeTexImage'); tex.image = atlas; tex.interpolation = 'Linear'; tex.extension = 'CLIP'
    Ln(g.outputs['AtlasUV'], tex.inputs[0])
    a = mathn(nt, 'MULTIPLY', tex.outputs['Alpha'], g.outputs['Mask'])
    return tex.outputs['Color'], a

def over(col_below, col, alpha):
    mx = N('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MIX'
    Ln(alpha, mx.inputs['Factor']); Ln(col_below, mx.inputs['A']); Ln(col, mx.inputs['B']); return mx.outputs['Result']

c = base.outputs['Color']
for side, eye, sq, bro, boff, brot in [(1, 'eyeL', 'eyeLsqV', 'browL', 'browLoffV', 'browLrot'), (-1, 'eyeR', 'eyeRsqV', 'browR', 'browRoffV', 'browRrot')]:
    wc, wa = cell('eyeWhite', side, CTL[eye], scaleV=CTL[sq])
    c = over(c, wc, wa)
    ic, ia = cell('iris', side, CTL['iris'], offU=CTL['gazeU'], offV=CTL['gazeV'], scaleU=CTL['pupil'], scaleV=CTL['pupil'])
    c = over(c, ic, mathn(nt, 'MULTIPLY', ia, wa))
    lc, la = cell('eyeLine', side, CTL[eye], scaleV=CTL[sq])
    c = over(c, lc, la)
    bc, ba = cell('brow', side, CTL[bro], offV=CTL[boff], rot=CTL[brot])
    c = over(c, bc, ba)
    for k, fx in enumerate(['tears', 'blush', 'sweat', 'anger']):
        oc, oa = cell('overlay', side, k)
        c = over(c, oc, mathn(nt, 'MULTIPLY', oa, CTL[fx]))
nc, na = cell('nose', 1, CTL['nose'])
c = over(c, nc, na)
mc, ma = cell('mouth', 1, CTL['mouth'])
c = over(c, mc, ma)
face_rgb = c

# ---------------------------------------------------------------- rough cel (2 bands)
dif = N('ShaderNodeBsdfDiffuse'); dif.inputs['Color'].default_value = (0.8, 0.8, 0.8, 1)
s2r = N('ShaderNodeShaderToRGB'); Ln(dif.outputs[0], s2r.inputs[0])
bw = N('ShaderNodeRGBToBW'); Ln(s2r.outputs[0], bw.inputs[0])
thr = value('cel_threshold', 0.115)
lit = mathn(nt, 'GREATER_THAN', bw.outputs[0], thr)
tint = N('ShaderNodeMix'); tint.data_type = 'RGBA'; tint.label = 'shadow_tint'
tint.inputs['A'].default_value = (0.95, 0.62, 0.40, 1); tint.inputs['B'].default_value = (1, 1, 1, 1); Ln(lit, tint.inputs['Factor'])
mul = N('ShaderNodeMix'); mul.data_type = 'RGBA'; mul.blend_type = 'MULTIPLY'; mul.inputs['Factor'].default_value = 1.0
Ln(face_rgb, mul.inputs['A']); Ln(tint.outputs['Result'], mul.inputs['B'])
em = N('ShaderNodeEmission'); Ln(mul.outputs['Result'], em.inputs[0])
out = N('ShaderNodeOutputMaterial'); Ln(em.outputs[0], out.inputs[0])

# ---------------------------------------------------------------- outline (inverted hull, preview only)
om = bpy.data.materials.get('Sparky_Outline') or bpy.data.materials.new('Sparky_Outline')
om.use_nodes = True; ont = om.node_tree
for n in list(ont.nodes): ont.nodes.remove(n)
e = ont.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = (0.07, 0.012, 0.003, 1)
oo = ont.nodes.new('ShaderNodeOutputMaterial'); ont.links.new(e.outputs[0], oo.inputs[0])
om.use_backface_culling = True
if len(o.data.materials) < 2: o.data.materials.append(om)
else: o.data.materials[1] = om
for m in list(o.modifiers):
    if m.type == 'SOLIDIFY': o.modifiers.remove(m)
sol = o.modifiers.new('Outline', 'SOLIDIFY')
sol.thickness = 0.0035; sol.offset = 1.0; sol.use_flip_normals = True; sol.use_rim = False
sol.material_offset = 1; sol.use_quality_normals = True
# no hull on the drawn face (it pokes through shallow concavities); silhouette verts keep it
fuv = o.data.uv_layers['FaceUV'].data
onface = set()
for p in o.data.polygons:
    for li in p.loop_indices:
        if fuv[li].uv.x < 500: onface.add(o.data.loops[li].vertex_index)
if o.vertex_groups.get('OutlineMask'): o.vertex_groups.remove(o.vertex_groups['OutlineMask'])
om_vg = o.vertex_groups.new(name='OutlineMask')
om_vg.add([v.index for v in o.data.vertices if v.index not in onface], 1.0, 'REPLACE')
sol.vertex_group = 'OutlineMask'; sol.thickness_vertex_group = 0.0
print('outline masked verts', len(onface))

# ---------------------------------------------------------------- scene look
sc = bpy.context.scene
sc.render.engine = 'BLENDER_EEVEE'; sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
sc.view_settings.exposure = 0; sc.view_settings.gamma = 1
for ob in bpy.data.objects:
    if ob.type == 'LIGHT': ob.hide_render = True; ob.hide_viewport = True
key = bpy.data.objects.get('Toon_Key')
if not key:
    key = bpy.data.objects.new('Toon_Key', bpy.data.lights.new('Toon_Key', 'SUN')); sc.collection.objects.link(key)
key.data.energy = 3.0; key.data.angle = math.radians(2); key.data.use_shadow = False
key.rotation_euler = (math.radians(50), 0, math.radians(-30))
key.hide_render = False; key.hide_viewport = False
sc.world.color = (0.18, 0.18, 0.2)
print('FACE SHADER OK; controls', list(CTRL))
bpy.ops.wm.save_as_mainfile(filepath=OUT)

