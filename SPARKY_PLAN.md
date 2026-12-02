# Sparky 3D: expressive face, rig, cel shading, and web plan

Target: **three.js / React Three Fiber, GLB**, smooth on mid-range mobile. Face is **drawn** (sprite layers on a second UV map, EvilXpirit-style), not jaw/shape-key based. Eyes get **flattened** so they are fully drawn. Sprites are **vector-generated** from `sparky-references/`. Talking uses **pre-baked clips**.

Working file: `Sparky3D_animated_face.blend`. Each phase saves a new numbered copy (`Sparky3D_P1_mesh.blend`, `Sparky3D_P2_rig.blend`, …), so nothing earlier is overwritten. `Sparky3D_original.blend` is never touched.

## Do we need shading first?

**No.** The order is driven by what invalidates what:

1. **Geometry** changes (weld, flatten eyes) renumber vertices. That destroys weights and the face UV map, so it must come first.
2. **Rig + weights** depend on final geometry.
3. **Face UV + sprites** depend on final geometry, and sprites must be drawn against the final face shape.
4. **Cel shading** is just the last node that consumes the composited face + base color. It can be built last without reworking anything.

The one thing that has to be decided early is the **look**: flat colors, line weight, and shadow tint. Sprites are drawn to match it. So Phase 4 makes a quick style frame (one neutral face + rough cel shader) before the full sprite sheets are drawn.

Also, **Blender shaders and drivers don't export to glTF.** The Blender shader is a *preview*. The real cel and face shader is written for three.js, and the two are built to match.

## Key design decisions (from the EvilXpirit doc, adapted)

| Topic | EvilXpirit (anime) | Sparky (cartoon, web) |
|---|---|---|
| Face controls | Object custom properties + drivers | **Non-deforming control bones**, where bone location encodes the face state. Bone animation exports in GLB clips. three.js reads the bones each frame and sets shader uniforms, and Blender drivers read the same bones for the preview. One source of truth. |
| State interpolation | Constant F-curves | Constant keys → glTF **STEP** interpolation |
| Sprite sheets | 9 separate images | **One packed face atlas** (fewer texture binds, KTX2-compressed) |
| Expression range | Discrete cells only | Discrete cells for shapes, **plus continuous** brow offset/tilt, pupil scale, eye squash, head squash/stretch, and overlays (tears, blush, sweat, anger mark, sparkles) |
| Gaze | `eye.L/R` Damped Track to `eye_target` | Same bones, plus a runtime override in three.js (look at camera or pointer) |
| Cel shading | Eevee `Shader to RGB` + 0.30 threshold | three.js custom shader: 2-band step, warm shadow tint, optional rim glow for the flame; Eevee preview matches it |
| Outline | Solidify inverted hull (extra geometry) | Inverted hull drawn as a **second pass in the shader** (no doubled mesh in the GLB); Solidify used only for the Blender preview |
| View-dependent iris correction | Present | Skipped at first; added only if the 3/4 views need it |

## Phases

Each phase ends with a **review**: I show renders or a demo and you approve before the next phase starts.

### Phase 1: Mesh cleanup (foundation)
- Weld the Meshy split vertices (15,750 → ~7,700 verts) while keeping `UVMap` and the painted `Image_0`.
- Remove the stray loose bits (3 tiny islands, 2 loose verts).
- **Flatten the eye rings** and the small highlight bumps, using the same surface-fit method as the mouth. Keep the 3D nose.
- Clean the normals: Meshy's faceted custom normals cause blotchy cel bands, so they get cleared and smooth normals rebuilt (keeping hard edges only where needed). Check vertex count against the mobile budget.
- Paint the skin color under the old eye areas so nothing shows through the sprites.
- **Show:** before/after front, 3/4, and side renders; mesh stats; shaded-band test with a hard light.

### Phase 2: New rig (skeleton only)
- Build a clean skeleton with three.js-friendly names: root, hips, spine ×3, neck, head, plus a **head squash/stretch** bone.
- **Flame bones:** small chains for the flame tips, for secondary wobble.
- Arms: clavicle, upper arm, forearm, hand. **Fingers: thumb + 3 fingers × 3 joints per hand.**
- Legs: thigh, shin, foot, toe.
- Non-deforming: `eye.L`, `eye.R`, `eye_target`, and the face control bones.
- Budget: about 60 deform bones.
- **Show:** bone overlay renders (front, side, hands close-up) and a bone list.

### Phase 3: Skin weights
- Automatic weights on the welded mesh, then cleanup: smooth joints, hard 100% on rigid parts (shoes, the head as one mass, the glove cuff), at most 4 influences per vertex, normalized.
- **Pose test suite:** arms up/down/forward, elbow and knee bends, squat, head turn/tilt, head squash/stretch, fist, open hand, point, thumbs up, flame wobble.
- **Show:** a contact sheet of every test pose, with problem areas called out and fixed.

### Phase 4: Face system prototype + style frame + web spike (de-risk)
- Create the `FaceUV` second UV map: front-projected **face region only** (no hair, flame, or ears).
- Draw **one** neutral set (eyes, iris, brows, mouth) and place it with the `FaceCellUV`/`FaceIrisUV` logic.
- Build a rough cel shader + outline for the preview, and lock the look: band threshold, shadow tint, line color/weight.
- **Web spike:** export a test GLB and load it in a minimal R3F page. Confirm TEXCOORD_1, control-bone tracks, STEP keys, skinning, and the shader in a mobile browser. This catches export problems before any big art work.
- **Show:** face alignment at front/3/4 in Blender, plus the same model running in the browser.

### Phase 5: Full face sprite atlas
- Draw vector-generated sheets in the reference style (dark-brown outlined mouth, cream teeth, coral tongue, brown iris with two highlights, red brows), with consistent registration guides and padding.
- **Eyes (per side):** open, half, closed, happy ^ ^, surprised/wide, angry, sad, sleepy, squint, wink-closed, X_X dizzy, heart, star, crying (tear-filled), shocked tiny-pupil.
- **Mouth:** neutral smile, closed, big open smile (reference), laugh, grin with teeth, sad frown, crying wail, pout, smirk, surprised "O", scared wavy, tongue-out, gritted/angry, "uh" flat, and visemes **rest/M-B-P, A, E, I, O, U, F-V, L, TH**.
- **Brows:** neutral, raised, angry, sad, worried, determined (plus continuous offset/tilt).
- **Overlays:** tears (streams/drops), blush, sweat drop, anger mark, sparkles.
- **Show:** the atlas sheet, plus a render grid of every state on the model.

### Phase 6: Control system + expression library
- Control bones → Blender drivers (preview) for each state and continuous value. Gaze uses Damped Track with clamped iris travel, and irises go behind the lids.
- **Named expression presets** (pose-library style): neutral, happy, excited, laughing, sad, crying, angry, surprised, scared, pouting, smug, sleepy, confused, love-struck, starstruck, embarrassed, thinking, determined, disgusted, wink, dizzy, and more.
- **Show:** an expression grid render, a gaze test (extreme left/right/up/down, closed lids hide the irises), and blink/wink tests.

### Phase 7: Final cel shading + outline (Blender preview = web reference)
- Tune the band threshold, shadow tint, and light direction on face and body, and an optional flame rim glow. Outline width and color; check fingers, nose, and flame silhouettes for seams.
- **Show:** a turntable and close-ups under the final lighting.

### Phase 8: Animation clips (pre-baked)
- `Idle` (breathing, flame wobble, random blinks, eye darts).
- `Talk_Neutral`, `Talk_Happy`, `Talk_Excited`, `Talk_Sad` (viseme timing + brows + gestures).
- Expression transition clips (e.g. `React_Surprised`, `React_Cry`, `React_Laugh`, `React_Pout`), `Wave`, `ThumbsUp`.
- Face channels use constant (STEP) keys; body uses smooth keys with squash and stretch.
- **Show:** playblast videos of each clip.

### Phase 9: Web export + three.js runtime
- GLB export: meshopt compression, KTX2 textures (base color 2048 → 1024 mobile variant, face atlas with UASTC for clean alpha), and only the clips that are needed.
- R3F `<Sparky />` component: the cel+face shader (ported from Phase 7), outline pass, a control-bone → uniform bridge, clip playback/blending, a runtime gaze override (pointer/camera), and an `expression` prop to trigger presets.
- **Performance targets:** 60 fps on mid-range Android/iOS, ≤ 3 draw calls for the character, GLB size targeted under ~3 MB.
- **Show:** a live demo page with an expression picker, clip buttons, and eye tracking following the pointer; mobile FPS numbers.

### Phase 10: QA + handoff
- Reopen-and-verify (no missing images, drivers point to the right rig), compare Blender vs web side by side, and write a short animator guide (how to key expressions, talk timing, gaze) and a developer guide (component API).

## Locked decisions (Phase 4)
- **Look:** warm orange/amber shadow tint `(0.95, 0.62, 0.40)`, subtle band (threshold ≈ 0.12–0.15), dark-brown outline `(0.07, 0.012, 0.003)` at 3.5 mm. No outline is drawn on the face area.
- **Face controls:** these are bones. `ctl_*` bones are stepped states (local X, 1 cm = 1 state), and `shp_*` bones are smooth sliders (Y/Z). `ctl_fx` X/Y/±Z sets tears/blush/sweat/anger, and `eye_target` sets gaze.
- **Face layout:** sprite layout lives in `tools/face-sprites/layout.json`. The art is SVG in `tools/face-sprites/sprites/<layer>/<index>_<name>.svg`, built with `node build.mjs`.
- **Web runtime:** `web/src/sparky.js`, started with `npm run dev`.

## Face state index (Phase 5)
| Control | States |
|---|---|
| Eyes (`ctl_eye.L/R` X) | 0 open, 1 half, 2 closed, 3 happy ^^, 4 wide, 5 angry, 6 sad, 7 sleepy, 8 squint, 9 dizzy, 10 crying, 11 tight >&lt;, 12 annoyed, 13 smug, 14 shocked, 15 wince |
| Iris (`ctl_iris` X) | 0 normal, 1 heart, 2 star, 3 tiny |
| Brows (`ctl_brow.L/R` X) | 0 neutral, 1 raised, 2 angry, 3 sad, 4 worried, 5 determined, 6 flat, 7 skeptic |
| Mouth (`ctl_mouth` X) | 0 smile, 1 open smile, 2 laugh, 3 grin, 4 frown, 5 wail, 6 pout, 7 smirk, 8 surprised O, 9 scared, 10 tongue, 11 gritted, 12 flat, 13 kiss, 14–22 visemes M/B/P · A · E · I · O · U · F/V · L · TH, 23 sad open |
| Nose (`ctl_nose` X) | 0 normal, 1 scrunch |
| FX (`ctl_fx`) | X tears, Y blush, +Z sweat, −Z anger mark (0–1) |

The sprites are generated by `node gen_face.mjs && node build.mjs`. `node sheet.mjs` makes a 2D contact sheet.

## Status (Phases 6�9 delivered together)
- **Animations:** `tools/blender/anims.py` ? `Sparky3D_P6_anim.blend`: 46 body, 33 face and 3 flame clips, all layerable.
- **Web viewer:** `web/` (three.js + Vite), loading the garage environment, a static-image fallback, tracking, play mode, look controls and downloads. See `web/README.md`.
- **Anatomy pass (P7):** `tools/blender/p7_hands.py` makes the glove palms and cuffs rigid. `anims.py` uses `reach`/`aim` (arm IK + hand orientation), and `finish()` runs a head/torso collision pass on every key, so hands never enter the head.
- **Rebuild:** `tools/rebuild-face.ps1` (face sprites) and `tools/build-web.ps1` (animations + GLB + site).

## Testing done every phase
- Scripted renders from fixed cameras (front, 3/4, side, close-ups) so before/after comparisons are like-for-like.
- Automated checks: vertex/bone counts, max influences, unweighted verts, missing images, driver targets.
- Nothing moves to the next phase without your approval.


