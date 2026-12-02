# usage: blender -b P4.blend --python p4_look.py -- outprefix  (renders face states via control bones)
import bpy, sys, math, numpy as np, os, tempfile
out = sys.argv[-1]
sc = bpy.context.scene; rig = bpy.data.objects['Sparky_Rig']; PB = rig.pose.bones
sc.render.resolution_x = 520; sc.render.resolution_y = 520
cam = bpy.data.objects['Camera']; cam.data.type = 'ORTHO'; sc.camera = cam
sc.eevee.taa_render_samples = 8
def setc(bone, x=0, y=0, z=0): PB[bone].location = (x / 100, y / 100, z / 100)
def reset():
    for pb in PB: pb.location = (0, 0, 0)
def shot(name, loc, rot, os_):
    cam.location = loc; cam.rotation_euler = [math.radians(a) for a in rot]; cam.data.ortho_scale = os_
    bpy.context.view_layer.update()
    p = os.path.join(tempfile.gettempdir(), f'lk_{name}.png'); sc.render.filepath = p; bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(p); a = np.array(im.pixels[:], np.float32).reshape(520, 520, 4); bpy.data.images.remove(im); return a
FRONT = ((-0.0035, -2, 0.27), (90, 0, 0), 0.62); F34 = ((1.0, -1.73, 0.27), (90, 0, 30), 0.66)
tiles = []
cases = [
    ('neutral_front', FRONT, {}),
    ('neutral_34', F34, {}),
    ('open_smile', FRONT, {'ctl_mouth': (1,)}),
    ('blink', FRONT, {'ctl_eye.L': (2,), 'ctl_eye.R': (2,)}),
    ('wink_L', F34, {'ctl_eye.L': (2,), 'ctl_mouth': (1,)}),
    ('look_left', FRONT, {'eye_target': (12, 0, 0)}),
    ('look_right_up', FRONT, {'eye_target': (-15, 10, 0)}),
    ('look_down', FRONT, {'eye_target': (0, -12, 0)}),
    ('brow_up_tilt', FRONT, {'shp_brow.L': (0, 1.0, 2.5), 'shp_brow.R': (0, 1.0, 2.5), 'shp_pupil': (0, -3)}),
    ('eye_squash', FRONT, {'shp_eye.L': (0, -4), 'shp_eye.R': (0, -4)}),
    ('body_34', ((1.3, -2.2, 0.15), (88, 0, 30), 1.15), {}),
    ('head_turn', F34, {'_head': True}),
]
for name, cam_, ctl in cases:
    reset()
    for pb in PB: pb.rotation_mode = 'XYZ'; pb.rotation_euler = (0, 0, 0)
    for b, v in ctl.items():
        if b == '_head': PB['head'].rotation_euler = (0, 0, math.radians(-30)); continue
        setc(b, *v)
    tiles.append(shot(name, *cam_)); print('TILE', len(tiles), name)
cols = 4; rows = math.ceil(len(tiles) / cols); S = 520; g = 6
sheet = np.ones((rows * S + (rows - 1) * g, cols * S + (cols - 1) * g, 4), np.float32)
for i, t in enumerate(tiles):
    r, c = divmod(i, cols); r = rows - 1 - r; sheet[r * (S + g):r * (S + g) + S, c * (S + g):c * (S + g) + S] = t
im = bpy.data.images.new('s', sheet.shape[1], sheet.shape[0], alpha=True); im.pixels[:] = sheet.ravel()
im.filepath_raw = out; im.file_format = 'PNG'; im.save(); print('SHEET', out)
