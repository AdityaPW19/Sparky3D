# Contact sheets of body clips (4 frames each). usage: blender -b P6.blend --python clipsheet.py -- outprefix [filter]
import bpy, sys, math, os, tempfile, numpy as np, blf
args = sys.argv[sys.argv.index('--') + 1:]
OUT = args[0]; FILT = args[1] if len(args) > 1 else ''
sc = bpy.context.scene; rig = bpy.data.objects['Sparky_Rig']
sc.render.engine = 'BLENDER_WORKBENCH'; sh = sc.display.shading; sh.light = 'FLAT'; sh.color_type = 'TEXTURE'; sh.show_cavity = True; sh.cavity_type = 'BOTH'; sh.show_object_outline = True
for m in bpy.data.objects['char1'].modifiers:
    if m.type == 'SOLIDIFY': m.show_render = False
S = 300; sc.render.resolution_x = S; sc.render.resolution_y = S
cam = bpy.data.objects['Camera']; cam.data.type = 'ORTHO'; sc.camera = cam
cam.location = (1.25, -2.2, 0.32); cam.rotation_euler = (math.radians(84), 0, math.radians(30)); cam.data.ortho_scale = 1.2
acts = sorted(a.name for a in bpy.data.actions if a.name.startswith('body_') and FILT in a.name)
tmp = os.path.join(tempfile.gettempdir(), 'cs.png'); rows = []
for name in acts:
    a = bpy.data.actions[name]; rig.animation_data.action = a
    f0, f1 = [int(x) for x in a.frame_range]
    row = []
    for k in range(5):
        sc.frame_set(f0 + round((f1 - f0) * k / 4)); sc.render.filepath = tmp; bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(tmp); row.append(np.array(im.pixels[:], np.float32).reshape(S, S, 4)); bpy.data.images.remove(im)
    rows.append((name, np.concatenate(row, 1))); print('ROW', name)
per = 6
for si in range(0, len(rows), per):
    grp = rows[si:si + per]; H = S * 2
    cols = 1; nr = math.ceil(len(grp) / cols)
    sheet = np.full((nr * (S + 30), cols * (5 * S + 20), 4), 0.12, np.float32); sheet[..., 3] = 1
    for i, (n, r) in enumerate(grp):
        rr, cc = divmod(i, cols); y = (nr - 1 - rr) * (S + 30); x = cc * (5 * S + 20)
        sheet[y:y + S, x:x + 5 * S] = r
    im = bpy.data.images.new('s', sheet.shape[1], sheet.shape[0]); im.pixels[:] = sheet.ravel()
    p = f"{OUT}{si // per}.png"; im.filepath_raw = p; im.file_format = 'PNG'; im.save()
    print('SHEET', p, [n for n, _ in grp])

