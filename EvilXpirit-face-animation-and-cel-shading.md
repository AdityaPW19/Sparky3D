# EvilXpirit: texture-driven face animation and cel shading

This is a Blender 5.1 / Eevee handoff for animators, texture artists, and implementation agents. It compares the [face-rig reference](./evilxpirit3-face-rig-blender.blend) with the [casual-walk baseline](./evilxpirit3-casual-walk.blend). Neither model was edited or saved during the investigation. Do any future conversion in a new `.blend` copy.

## What makes the face work

The face is **drawn on the existing head surface**. Four integer properties switch transparent sprite cells for the mouth, lids, and brows. Two constrained bones move the iris textures inside the visible eye whites. The body rig still deforms the head normally, but there is **no jaw rig, mouth mesh, facial shape key, or deforming eyeball** in this setup. Open mouths, teeth, tongue, and dark interiors are painted artwork.

| | Casual walk | Face-rig reference |
|---|---|---|
| Mesh | `char1` / `Mesh_0`, 28,226 vertices, 26,070 polygons | Same vertex coordinates/order and polygon indices/order, verified; modifier-generated outline not included in those counts |
| UVs | `UVMap` | Identical `UVMap`, plus `FaceUV` |
| Body animation | Active `Locomotion - Casual Walk (Forward Travel)`; also has an in-place walk and a greeting | Active `Talk` (1–144), plus `HandWave` (1–88); neither replaces the walk for a conversion |
| Face animation | No face custom properties or gaze bones | Object properties `eye_L`, `eye_R`, `brows`, `mouth`; gaze bones `eye.L`, `eye.R`, `eye_target` |
| Surface | `Image_0` into Principled BSDF; AgX | Different `Image_0`, layered sprites, `AnimeCel`, `Outline`, `Toon_Key`; Standard |

Both use Eevee and 24 fps. The casual scene is 1–90, but its active forward-walk action's keyed range is 1–31. Preserve the existing scene range and root-motion curves unless the new shot calls for a change.

## Animator quick start

1. Select the **Armature object**, not an individual bone. In **Object Properties > Custom Properties**, find `mouth`, `eye_L`, `eye_R`, and `brows`. In this file they are on the object, not on the armature data or on `Head`.
2. Set a state at the intended frame, then hover the value and press **I** (or right-click and insert a keyframe). In the Graph Editor, select only these four property curves and set **Interpolation > Constant**. Do not change body or gaze curves to Constant by accident. When editing an already keyed action, key the new value or scrubbing will restore the action's value.
3. Use the same `eye_L` and `eye_R` keys for a blink, or key just one for a wink. These are **character-side** names. One verified blink in `Talk`: frame **34 = 1**, **35 = 2**, **37 = 1**, **38 = 0** on both. It holds closed on 35–36 and is open again at 38. Another starts at 100. `brows` is shared by both sides; `Talk` raises them at 80 and resets them at 92.
4. For speech, mark sounds on the timeline and key the closest mouth drawing. Let states hold until the next meaningful sound; use `0` for rests and closed consonants such as M/B/P, or draw an extra closed viseme if neutral is not the right silhouette. A verified start of `Talk` is **1: neutral, 4: U, 7: A, 10: E, 14: O, 17: neutral**. This illustrates the timing, not a universal mapping from letters to sounds.
5. To look around, enter **Pose Mode**, select `eye_target`, move it sideways or vertically, and key **Location**. Don't key `eye.L` and `eye.R` rotations directly; their constraints aim them. For a held look followed by a quick glance, key a short move with linear or controlled Bezier interpolation. Neither saved action has a keyed `eye_target` channel; the gaze rig responds when moved, but `Talk` is not a recorded gaze performance.

### State chart

Indices start at the **top left** of the image, go right, then continue on the next row. Labels below are the reference's custom-property labels, not inferred phoneme timing.

| Control | Atlas grid | States in order |
|---|---:|---|
| `eye_L`, `eye_R` | 3 columns × 3 rows, per side | `0` neutral/tired, `1` half, `2` closed, `3` happy closed, `4` surprised, `5` angry, `6` sad, `7` awake, `8` squint |
| `brows` | 2 × 2, per side | `0` neutral, `1` raised, `2` angry, `3` sad |
| `mouth` | 4 × 3 | `0` neutral, `1` A, `2` I, `3` U / small round, `4` E, `5` O, `6` smile, `7` open smile, `8` grumpy, `9` smirk, `10` shy smile. Cell `11` is blank and is not exposed as a valid state. |

## Making face textures for another model

The nine loose PNGs at the top level of [face_textures](./face_textures/) match the nine packed sprite images byte for byte. The VRM variants in the subfolder are not what this shader uses. The saved image paths originally pointed elsewhere; use the packed copies or explicitly relink to the supplied PNGs.

| Artwork | Reference dimensions | Authoring rule |
|---|---:|---|
| [Mouth.png](./face_textures/Mouth.png), datablock `Face_Mouth` | 3200 × 1170; each cell 800 × 390 | Draw all shapes in the same transparent cell template. Align mouth center and facial baseline across cells; vary silhouette, teeth and tongue inside the shape. Use dark interior, clean line weight and consistent highlights. Don't paint a skin-colored rectangle behind each cell. |
| `Eye_White_L/R.png`, `Eye_Lines_L/R.png` | L: 2325 × 1257 (775 × 419/cell); R: 2169 × 1275 (723 × 425/cell) | Make a matching line atlas and white atlas for each side. The white alpha defines the opening, including where irises are allowed. Leave it fully transparent in closed states. Put lashes, lid lines and creases in the line atlas, above the iris. |
| `Eye_Iris_L/R.png` | L: 452 × 452; R: 459 × 459 | One square transparent sprite per eye, not a grid. Include iris, pupil, and highlights; align to the neutral center. It moves independently of the lid atlas. |
| `Brows_L/R.png` | L: 1496 × 456 (748 × 228/cell); R: 1302 × 478 (651 × 239/cell) | Match state order on both sheets so one property changes both. Leave room inside the cell for raised and angled brows. |

Start with the model's rest face viewed straight on. Put one neutral drawing on the mesh and check alignment at front and three-quarter angles before filling the atlas. Use consistent registration guides and padding inside every cell; linear sampling near a cell edge can pick up a neighboring pose. Export straight-alpha sRGB RGBA PNGs. For a different model the pixel dimensions can change, but cells must divide evenly, and eye whites and lines for a given side must register exactly.

Keep the original body UV map. Clean the base texture underneath swappable features so old lips, brows, or pupils cannot show through transparent pixels. In the reference, the active packed `Image_0`, the retained `Image_0_original`, and the walk file's `Image_0` are three distinct packed payloads. Treat the active face atlas as the reference for an exact EvilXpirit match; for another character, make a clean variant of **that character's** atlas instead of pasting this one over it.

## Building the face shader

### 1. Place the face layers with a second UV map

Keep `UVMap` for the base image. Store face-only, head-local projection coordinates in a second per-corner layer, `FaceUV`. The reference uses unnormalized coordinates: 1,490 triangles have mapped face coordinates and the other 24,580 polygons have every corner at `(1000, 1000)`, outside all face-layer rectangles. No polygon mixes mapped corners with sentinel corners. Avoid mapping through hair, ears, back of head, or clothing; overlapping geometry can otherwise receive decals. For this exact mesh transfer the reference's face loops rather than regenerating them. For a similar mesh, front-project the selected surface in rest pose and calibrate the rectangles below to its head, not its posed/world coordinates.

`FaceCellUV` takes `FaceUV`, `Center`, `Sign`, `Origin`, `Size`, `Cols`, `Rows`, and `State`. It subtracts `Center`, multiplies local U by `Sign`, then subtracts `Origin` and divides by `Size` to get cell-local `(u,v)`. Its mask is 1 strictly inside the unit rectangle and 0 outside. It rounds the state and computes:

```text
row = floor(state / cols)
col = state - row * cols
atlas_u = (u + col) / cols
atlas_v = (v + rows - 1 - row) / rows
```

In the reference, every `Sign` is `+1`; the L/R sheets are separate drawings, not a mirrored atlas. Validate indices at the control boundary: the group rounds but does not clamp to the number of valid drawings.

| Layer | Center (U,V) | Origin (U,V) | Size (U,V) |
|---|---:|---:|---:|
| Left eye white and lines | (0, 0) | (2.34195, -1.38354) | (7.04585, 3.81249) |
| Right eye white and lines | (0, 0) | (-8.67375, -1.40965) | (6.57817, 3.86472) |
| Left brow | (0, 0) | (2.36976, 1.69805) | (6.80038, 2.07583) |
| Right brow | (0, 0) | (-7.72032, 1.61971) | (5.91917, 2.18029) |
| Mouth | (0, -6.1) | (-3.8, -2.4) | (8.0, 3.9) |

### 2. Wire controls, masks and alpha compositing

- Each Object custom property drives a same-named Value node in `Material_0` through a Single Property driver pointing to the destination armature object (for example `["mouth"]`). Feed the value into the relevant `FaceCellUV.State` inputs. Use independent material instances and driver targets when multiple characters share a scene.
- Reference order: **base → left white → left iris → left lines → left brow → right white → right iris → right lines → right brow → mouth → `AnimeCel.Color`**. Each sprite image uses **Linear** interpolation and **Clip** extension. In an RGBA Mix node, the factor for a regular layer is `image alpha × rectangle mask × protection`. For an iris it is `iris alpha × effective white alpha`, where effective white alpha already includes the rectangle and protection. This keeps pupils behind lids, even when looking past the eye opening. Keep the final skin surface opaque; PNG alpha is a decal blend factor, not a hole in the head.
- The material also samples `Face_HairProtect` on `UVMap` in Non-Color and uses `1 − mask` as protection. The reopened reference has an all-black generated 2048 × 2048 image, so this branch is currently neutral everywhere. If decals bleed onto hair on a new model, first restrict which faces receive `FaceUV`. For extra protection, paint white over protected parts of the base UV layout, black elsewhere, then save/pack the mask; don't assume an effective hair mask is already painted in the reference.

### 3. Add texture-driven gaze

Create non-deforming `eye.L`, `eye.R`, and `eye_target`, all parented to `Head`. The eye bones start near the centers of the eye drawings and point forward; the target sits in front of both. Each eye has a full-strength **Damped Track** targeting `Armature` / `eye_target`, tracking local **+Y**. The target follows the head because it is a child of `Head`. There is no mesh weight on the gaze bones.

For exact EvilXpirit placement, these are armature-data coordinates (not world coordinates; the armature object is scaled to 0.01):

| Bone | Head XYZ | Tail XYZ |
|---|---|---|
| `eye.L` | (5.21, -4.60, 149.80) | (5.21, -7.00, 149.80) |
| `eye.R` | (-5.23, -4.60, 149.80) | (-5.23, -7.00, 149.80) |
| `eye_target` | (0, -45.00, 149.80) | (0, -45.00, 153.80) |

Read evaluated local `ROT_Z` for horizontal and `ROT_X` for vertical with Blender Transform Channel drivers on the corresponding eye bone. Reference mappings (`r` is the specified rotation in radians):

```text
gazeL_u = clamp(2.0 * (r + 0.128), -1.0, 1.0)   # left ROT_Z
gazeR_u = clamp(2.0 * (r - 0.129), -1.0, 1.0)   # right ROT_Z
gaze_v  = clamp(1.2 * r, -0.35, 0.30)           # each side's ROT_X
```

`FaceIrisUV` samples `(FaceUV − Center − Gaze − Origin) / Size`. L center is `(4.5416, 0.45089)`, origin `(-1.61587, -1.61587)`, size `(3.23175, 3.23175)`; R center is `(-4.53295, 0.48354)`, origin `(-1.64036, -1.64036)`, size `(3.28071, 3.28071)`. Start centered and tune neutral bias and motion range on the new face. On the reference, a local target X move of ±10 gives roughly ±0.46–0.49 horizontal driver offset, while a local Y move of ±6 gives roughly ±0.176 vertical offset (the target bone's local +Y points up in rest pose).

The reference has a separate, **view-dependent** horizontal correction. Let `d = dot(Geometry.Incoming, Tangent(FaceUV))`. Before `FaceIrisUV`, it adds a clamped Smoothstep Map Range from `[0.05, 1.35]` to `[0, -1.15]` using `d + 0.46019` for L, and to `[0, +1.15]` using `-d + 0.50449` for R. This is separate from target animation. Build basic gaze first; copy or retune this correction only if needed for a closer match at angled views.

## Reproducing the cel-shaded look

The active surface is **not** the Principled node or the stored `MToon` group. `AnimeCel` is the sole active surface path. Its white-vs-shadow decision uses lighting, not the brightness of the painted colors:

1. `Diffuse BSDF` (neutral gray `0.8`, roughness `0`) → `Shader to RGB` → `RGB to BW` → `Greater Than` with threshold **0.30**.
2. Use that comparison to pick a multiplier: **shadow `(0.72, 0.64, 0.86)`** or **lit `(1, 1, 1)`**. Multiply the composited artwork by this color. Feed the result into **Emission**, strength **1**, then to the output through the group's alpha mix (input **1.0** for this character).
3. Set **Eevee** and **Standard**, Look **None**, Exposure **0**, Gamma **1** to match. The key is white Sun `Toon_Key`, energy **3.0**, angle **2°**, Euler **(55°, 0°, -25°)**. The original white 1000 W point light is also present. Start with the same lighting to compare, then tune the sun direction and threshold together to place the bands on the face. The threshold is a hard two-band cut, not a smooth ramp.
4. Add the **inverted hull** after the Armature modifier: `Outline` Solidify, thickness **0.15 in mesh-local units**, offset **+1**, Flip Normals **on**, Fill Rim **off**, material offset **1**. The `OutlineMask` group in the reference gives all vertices weight 1; match the apparent width, not the raw thickness number, if mesh scale differs. The second material `Outline` culls backfaces and emits dark purple `(0.04, 0.025, 0.06)` at strength 1. A Light Path `Is Shadow Ray` drives a mix to Transparent for shadow rays. This is not Freestyle. Check the nose, hair, fingers and clothing silhouette for seams or doubled edges.

[`Shader to RGB` is Eevee-only](https://docs.blender.org/manual/en/5.1/render/shader_nodes/color/shader_to_rgb.html). Blender drivers, node groups, and the Solidify shell are not a portable FBX/glTF/VRM facial rig or material. A realtime/export target needs its own shader or a bake; do not treat it as equivalent to the `.blend` setup.

## Agent handoff: convert a walk model without replacing its rig

1. **Duplicate the walk `.blend` first.** Capture its active Action and slot, scene range, representative root/foot poses, and shoulder/hoodie corrective shape-key behavior. Do not append the whole face-rig Armature or overwrite the walking action.
2. **Transfer only what matches.** For these two exact files the mesh indices and `UVMap` match, so copy the `FaceUV` values by corner index. Append/copy the face material (including groups and packed images) and `Outline`, and add the hull modifier and mask group to the existing mesh. For a different mesh, rebuild `FaceUV` and use newly authored textures and placement values. The walk rig has 24 bones and the reference has 57; the face setup does not require the other differences.
3. **Retarget face controls to the walk Armature.** Add only the four custom properties and three gaze bones if missing. Point the four property-variable IDs, four gaze-variable IDs, and both eye constraint targets to the destination rig. Keep armature modifier targets, corrective drivers, existing animation, and deform weights intact. The reference no longer has a `headfront` vertex group and has different `Head` weights; the walk rig's `headfront` has 5,589 positively weighted vertices. Don't copy the reference's deform flags or delete those groups as part of the texture transfer.
4. **Rebuild the look without changing the locomotion.** Apply the reference color settings and lighting as a look pass. Preserve the walk camera, animation and root motion as your baseline; use a separate face close-up for inspection. Pack or explicitly relink all added artwork before handoff.
5. **Add face animation without replacing the body take.** In a copy of the active walk action, key only the four Object custom-property channels and `eye_target` location as needed. If borrowing from `Talk`, copy only the desired face channels to the destination action slot and retime to the shot. `Talk` also contains 16 bone quaternion channels, so assigning the whole action would remove the active walk performance.
6. **Acceptance checks.** Compare root travel, foot poses, and existing clothing correctives against the untouched baseline. Test every mouth state `0–10`, independent winks, both closed states, and brow states `0–3`. Scrub between keys: sprite cells must hold without flashing other states. Test neutral, extreme left/right and up/down gaze; irises must stay inside the opening and disappear behind closed lids. Inspect facial alignment, outline, and visible shade bands under the same lighting from front and three-quarter angles. Reopen the output file and verify drivers still target the correct armature and that no images are missing.

### Evidence and limits

Compared both saved files with Blender 5.1.1 in a separate background process: mesh indices and coordinates, UVs, action curves, deform groups, texture/alpha wiring, packed texture hashes, and render settings. Evaluated the face property drivers at blink, mouth, and brow keys and verified nonzero horizontal and vertical gaze responses by moving the target only in the temporary process. Four disposable front-view Eevee close-ups confirmed the neutral and open mouth sprites, the closed lids at frame 35, the reopened eyes at 38, and the hard shadow division across the face. No conversion, production render, or export was made.
