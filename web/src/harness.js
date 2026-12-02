// Dev-only visual test harness (loaded via ?test). window.__grid(list, opts) renders tiles and POSTs a PNG to /__save.
import * as THREE from 'three';
export function installHarness(app, sparky) {
  const { camera, renderer, scene, controls } = app;
  window.__grid = async (list, { cam = 'Front', W = 300, H = 340, cols = 6, name = 'grid.png', face = null } = {}) => {
    const rows = Math.ceil(list.length / cols);
    const ov = document.createElement('canvas'); ov.width = W * cols; ov.height = H * rows; const g = ov.getContext('2d'); g.font = 'bold 18px sans-serif';
    const prevPR = renderer.getPixelRatio(); renderer.setPixelRatio(1); renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix();
    list.forEach((item, i) => {
      const [body, frac, faceName] = item;
      sparky.mixer.stopAllAction(); for (const k in sparky.actions) sparky.actions[k] = null;
      sparky.manualFace = null; sparky.faceLocked = false;
      sparky.play(body, { fade: 0 });
      if (faceName || face) sparky._start('face', faceName || face, { fade: 0 });
      const dur = sparky.actions.body.getClip().duration;
      for (const fam of ['body', 'face', 'flames']) { const x = sparky.actions[fam]; if (x) { x.setEffectiveWeight(1); x.time = Math.min(x.getClip().duration - 0.001, (fam === 'body' ? dur : x.getClip().duration) * frac); } }
      sparky.update(0);
      if (typeof cam === 'function') cam(); else app.setCam(cam, true);
      controls.update(); renderer.render(scene, camera);
      const x = (i % cols) * W, y = Math.floor(i / cols) * H;
      g.drawImage(renderer.domElement, x, y, W, H); g.fillStyle = '#000b'; g.fillRect(x, y + H - 26, W, 26);
      g.fillStyle = '#ffcc33'; g.fillText(`${body} ${Math.round(frac * 100)}% · ${sparky.current.face || ''}`, x + 6, y + H - 8);
    });
    renderer.setPixelRatio(prevPR); renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    await fetch('/__save?name=' + name, { method: 'POST', body: ov.toDataURL('image/png') });
    return name;
  };
  window.__shot = async (name = 'shot.png') => { renderer.render(scene, camera); await fetch('/__save?name=' + name, { method: 'POST', body: renderer.domElement.toDataURL('image/png') }); };
}
