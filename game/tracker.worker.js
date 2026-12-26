/* Body tracking on its own thread, so the picture never waits for the camera. Gets one camera picture at a time and answers with the body points. */
let marker = null;
onmessage = async ({ data: d }) => {
  if (d.start) {
    try {
      const { FilesetResolver, PoseLandmarker } = await import('../lib/vision_bundle.mjs'), files = await FilesetResolver.forVisionTasks(new URL('../lib/wasm', location.href).href);
      const make = delegate => PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: new URL('../lib/pose_landmarker_lite.task', location.href).href, delegate }, runningMode: 'VIDEO', numPoses: 1 });
      let on = 'GPU'; try { marker = await make('GPU'); } catch { on = 'CPU'; marker = await make('CPU'); }
      postMessage({ ready: on });
    } catch (e) { postMessage({ failed: String(e?.message || e) }); }
    return;
  }
  const t0 = performance.now(); let lm = null, wl = null, bad = null; try { const r = marker.detectForVideo(d.pic, d.at); lm = r.landmarks[0] || null; wl = r.worldLandmarks[0] || null; } catch (e) { bad = String(e?.message || e); }
  d.pic.close(); postMessage({ lm, wl, t: d.t, id: d.id, bad, ms: performance.now() - t0 });
};
