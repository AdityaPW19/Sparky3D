# Export Sparky GLB with every action (body_/face_/flames_), plain base material, JPEG texture.
import bpy, sys
OUT = sys.argv[-1]
o = bpy.data.objects['char1']; rig = bpy.data.objects['Sparky_Rig']
mat = bpy.data.materials.new('Sparky'); nt = mat.node_tree if mat.node_tree else None
mat.use_nodes = True; nt = mat.node_tree
bsdf = nt.nodes['Principled BSDF']; tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = bpy.data.images['Image_0']
uv = nt.nodes.new('ShaderNodeUVMap'); uv.uv_map = 'UVMap'; nt.links.new(uv.outputs[0], tex.inputs[0])
nt.links.new(tex.outputs[0], bsdf.inputs['Base Color']); bsdf.inputs['Roughness'].default_value = 1.0
o.data.materials.clear(); o.data.materials.append(mat)
for m in o.modifiers:
    if m.type == 'SOLIDIFY': m.show_viewport = False; m.show_render = False
for ob in bpy.data.objects: ob.select_set(ob in (o, rig))
rig.animation_data.action = bpy.data.actions['body_idle']
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_texcoords=True, export_normals=True,
    export_skins=True, export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True,
    export_def_bones=False, export_all_influences=False, export_optimize_animation_size=True,
    export_image_format='JPEG', export_jpeg_quality=90, export_cameras=False, export_lights=False, export_apply=False,
    export_anim_slide_to_zero=True, export_reset_pose_bones=True)
print('EXPORTED', OUT)
