# Phase 4 web spike: keyed test action + GLB export (Blender preview material swapped for a plain glTF one in the export copy)
import bpy, sys, math
OUT = sys.argv[-1]
sc = bpy.context.scene; rig = bpy.data.objects['Sparky_Rig']; o = bpy.data.objects['char1']; PB = rig.pose.bones
sc.render.fps = 24
for pb in PB: pb.rotation_mode = 'QUATERNION'
rig.animation_data_create()
act = bpy.data.actions.new('SpikeTest'); rig.animation_data.action = act
def key(bone, frame, loc=None, rotq=None, constant=False):
    pb = PB[bone]
    if loc is not None:
        pb.location = [v / 100 for v in loc]; pb.keyframe_insert('location', frame=frame)
    if rotq is not None:
        pb.rotation_quaternion = rotq; pb.keyframe_insert('rotation_quaternion', frame=frame)
# face states (index = cm on local X), constant
seq = [(1, 0, 0, 0), (12, 1, 0, 0), (24, 1, 2, 0), (27, 1, 0, 0), (40, 0, 0, 2), (52, 0, 0, 0), (64, 1, 2, 2), (67, 1, 0, 0), (96, 0, 0, 0)]
for f, mouth, eyeL, eyeR in seq:
    key('ctl_mouth', f, (mouth, 0, 0)); key('ctl_eye.L', f, (eyeL, 0, 0)); key('ctl_eye.R', f, (eyeR, 0, 0))
key('shp_brow.L', 1, (0, 0, 0)); key('shp_brow.R', 1, (0, 0, 0)); key('shp_brow.L', 70, (0, 1, 2)); key('shp_brow.R', 70, (0, 1, 2)); key('shp_brow.L', 90, (0, 0, 0)); key('shp_brow.R', 90, (0, 0, 0))
for f, x, y in [(1, 0, 0), (30, 15, 0), (55, -15, 8), (80, 0, -10), (96, 0, 0)]: key('eye_target', f, (x, y, 0))
# body: head tilt, right-arm wave, flame wobble
from mathutils import Quaternion, Vector
for f, a in [(1, 0), (24, 10), (48, -10), (72, 8), (96, 0)]: key('head', f, rotq=Quaternion(Vector((0, 0, 1)), math.radians(a)))
for f, a in [(1, 0), (12, 25), (24, -25), (36, 25), (48, -25), (60, 25), (72, -25), (84, 25), (96, 0)]:
    for n in ['flame_top_01', 'flame_front_01', 'flame_upper_01.L', 'flame_upper_01.R']:
        key(n, f, rotq=Quaternion(Vector((1, 0, 0)), math.radians(a * 0.6)))
for fc in act.fcurves if hasattr(act, 'fcurves') else []:
    pass
# constant interpolation for face state channels
def all_fcurves(a):
    if hasattr(a, 'fcurves') and len(a.fcurves): return list(a.fcurves)
    out = []
    for layer in getattr(a, 'layers', []):
        for strip in layer.strips:
            for cb in strip.channelbags: out += list(cb.fcurves)
    return out
nconst = 0
for fc in all_fcurves(act):
    if '"ctl_' in fc.data_path and '"ctl_fx"' not in fc.data_path:
        for k in fc.keyframe_points: k.interpolation = 'CONSTANT'
        nconst += 1
print('constant fcurves', nconst, 'total', len(all_fcurves(act)))
sc.frame_start, sc.frame_end = 1, 96
# ---- export copy: plain Principled material so glTF carries the base texture
mat = bpy.data.materials.new('Sparky_Export'); mat.use_nodes = True; nt = mat.node_tree
bsdf = nt.nodes['Principled BSDF']; tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = bpy.data.images['Image_0']
uv = nt.nodes.new('ShaderNodeUVMap'); uv.uv_map = 'UVMap'; nt.links.new(uv.outputs[0], tex.inputs[0])
nt.links.new(tex.outputs[0], bsdf.inputs['Base Color'])
o.data.materials.clear(); o.data.materials.append(mat)
for m in o.modifiers:
    if m.type == 'SOLIDIFY': m.show_viewport = False; m.show_render = False
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=False, export_texcoords=True, export_normals=True,
                          export_skins=True, export_animations=True, export_def_bones=False, export_all_influences=False,
                          export_force_sampling=True, export_apply=False, export_cameras=False, export_lights=False,
                          export_image_format='WEBP' if False else 'AUTO')
print('EXPORTED', OUT)
