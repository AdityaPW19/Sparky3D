# Sparky 3D showcase (web)

This is an interactive three.js viewer for Sparky. It works on desktop and mobile.

```
npm install
npm run dev        # http://localhost:5173  (add --host to open it on your phone over Wi-Fi)
npm run build      # static site in dist/, deployable to any static host (Netlify, Vercel, GitHub Pages, S3)
```

To rebuild the animations and assets from Blender, run `..\tools\build-web.ps1`.

## What's in the viewer
| Tab | Features |
|---|---|
| 🕺 Animate | 46 body clips: idle variants, sitting, talk, explain, point, counting 1-2-3, think, nod/shake, encourage, thumbs up/down, clap, wave, laugh, cheer, victory, salute, namaste, bow, tease, surprised, shocked, scared, confused, shrug, angry, sad, cry, 3 dances, jump, backflip, and walk/run/back/strafe/turn |
| 😀 Face | 33 face clips (emotions plus talking in 5 moods). You can lock a face over any body clip, or build a custom face (eyes, brows, mouth, iris, nose, squash, brow tilt, pupil size, tears/blush/sweat/anger). |
| 👀 Track | Head and eye tracking that follows the mouse or finger, the camera, or wanders on its own. It layers on top of any animation, with separate strength sliders for head and eyes. |
| 🎮 Play | Walk him around the garage. Desktop: WASD/arrows, Shift to run, Space to jump, 1–9 for emotes. Mobile: joystick and jump button. |
| 🏠 Scene | 3D garage, static garage image (the mobile default and the fastest), solid colour, or transparent. Camera presets, turntable, FOV, size, resolution. |
| 🎨 Look | Colour themes, flame/skin and clothes hue, saturation, cel shadow amount and colour, rim light, outline, light direction/height/intensity, ambient, exposure |
| 📊 Info | FPS, draw calls, triangles, wireframe, skeleton, x-ray |
| ⬇ Get | Downloads (GLB, atlas, layout, clip list, runtime) and a one-click zip |

The top bar has pause, speed, a 🎬 demo reel that auto-plays everything, a 📷 screenshot button, and fullscreen.

## Using Sparky in another project
Copy `sparky_web.glb`, `face_atlas.png`, `face_layout.json`, `sparky_clips.json` and `src/sparky.js`:

```js
import { Sparky } from './sparky.js';
const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('sparky_web.glb');
const atlas = await new THREE.TextureLoader().loadAsync('face_atlas.png'); atlas.colorSpace = THREE.SRGBColorSpace;
const sparky = new Sparky(gltf, atlas, await (await fetch('face_layout.json')).json(), await (await fetch('sparky_clips.json')).json());
scene.add(gltf.scene);
sparky.play('wave');                 // body clip + its paired face + flames
sparky.playFace('laugh');            // any face over any body
sparky.track.mode = 'camera';        // head + eye tracking
// every frame: sparky.lookAt(camera.position); sparky.update(dt);
```

### Look settings (outline, colours, cel shadow)
The look is not stored in the GLB. It's applied at runtime by `sparky.js`. Tune it in the viewer's 🎨 Look tab, then click **Download sparky_look.json** (or **Copy settings**). The zip also includes your current look.
```js
const look = await (await fetch('sparky_look.json')).json();
sparky.setLook(look.sparky);                          // or a partial object:
sparky.setLook({ outlineWidth: 0.005, outlineColor: '#000000', flameHue: 0.55, shadow: 0.2, rim: 0.4 });
sparky.getLook();                                     // current values
sparky.setLook(sparky.defaultLook);                   // reset
```
Keys: `flameHue`, `clothHue` (0–1), `saturation`, `shadow` (cel threshold), `shadowColor`, `rim`, `rimColor`, `outlineWidth` (metres), `outlineColor`, `brightness`, `lightDir` ([x, y, z]). The `scene` part of the file holds the viewer's light and exposure values. Those belong to your own scene, so use them only as a reference.

Clips are split into three layers that use separate bones, so they always combine cleanly:
- `body_*`: skeleton
- `face_*`: face control bones (`ctl_*` stepped states, `shp_*` sliders, `eye_target`)
- `flames_*`: 20 flame bones for secondary motion
