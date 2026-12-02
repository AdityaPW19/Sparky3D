// Removes animation channels that belong to another layer (body_/face_/flames_), then prunes unused data.
// Blender's sampled export writes every bone into every action; without this, the layers blend into each other.
// usage (from web/): node tools/strip-anim.mjs in.glb out.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';

const [input, output] = process.argv.slice(2);
const famOf = n => /^flame/.test(n) ? 'flames' : /^(ctl_|shp_|eye)/.test(n) ? 'face' : 'body';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
let removed = 0;
for (const anim of doc.getRoot().listAnimations()) {
  const fam = anim.getName().split('_')[0];
  if (!['body', 'face', 'flames'].includes(fam)) continue;
  for (const ch of anim.listChannels()) {
    const node = ch.getTargetNode();
    if (node && famOf(node.getName()) !== fam) { const s = ch.getSampler(); ch.dispose(); s.dispose(); removed++; }
  }
}
await doc.transform(prune({ propertyTypes: ['Accessor'], keepAttributes: true, keepLeaves: true }));  // only orphaned key data; TEXCOORD_1 (FaceUV) is unused by the material but needed by the face shader
await io.write(output, doc);
console.log(`strip-anim: removed ${removed} cross-layer channels`);
