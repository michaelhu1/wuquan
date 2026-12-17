// Webcam hand reading with MediaPipe HandLandmarker. Everything runs on the player's device;
// no video ever leaves the browser. The library, wasm and model are vendored in /vendor so the
// game makes no third-party requests.

const BASE = new URL('../vendor/mediapipe/', import.meta.url).href;
const FINGERS = { index: [5, 6, 7, 8], middle: [9, 10, 11, 12], ring: [13, 14, 15, 16], pinky: [17, 18, 19, 20] };
const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
// 1.0 = perfectly straight finger, about 0.6 = curled. Works at any hand rotation.
const straightness = (w, [m, p, q, t]) => d3(w[m], w[t]) / (d3(w[m], w[p]) + d3(w[p], w[q]) + d3(w[q], w[t]));

/** rock | paper | scissors | point | null, from 3D world landmarks. */
export function classifyShape(world) {
  const e = {};
  for (const k in FINGERS) e[k] = straightness(world, FINGERS[k]) > 0.82;
  const n = e.index + e.middle + e.ring + e.pinky;
  if (n === 0) return 'rock';
  if (n >= 3 && e.index && e.middle) return 'paper';
  if (e.index && e.middle) return 'scissors';
  if (e.index) return 'point';
  return null;
}

/** up | down | left | right | null as the player sees it on the mirrored screen. */
export function classifyDirection(lm, world, aspect) {
  if (straightness(world, FINGERS.index) <= 0.82) return null;
  const dx = -(lm[8].x - lm[5].x) * aspect, dy = lm[8].y - lm[5].y;
  if (Math.hypot(dx, dy) < 0.05) return null;            // finger aimed at the lens
  const a = Math.atan2(-dy, dx) * 180 / Math.PI;         // 0 = right, 90 = up
  for (const [name, c] of [['right', 0], ['up', 90], ['left', 180], ['down', -90]])
    if (Math.abs(((a - c + 540) % 360) - 180) <= 40) return name;
  return null;
}

/**
 * Start the camera and hand tracking.
 * onFrame({ t, shape, dir, landmarks }) fires once per camera frame; t is the capture time on
 * the performance.now() timeline (estimated when the browser does not report it).
 */
export async function startVision(video, onFrame, { cameraDelay = 80 } = {}) {
  const { FilesetResolver, HandLandmarker } = await import(BASE + 'vision_bundle.mjs');
  const fileset = await FilesetResolver.forVisionTasks(BASE + 'wasm');
  const opts = (delegate) => ({
    baseOptions: { delegate, modelAssetPath: BASE + 'hand_landmarker.task' },
    runningMode: 'VIDEO', numHands: 1,
  });
  let hands;
  try { hands = await HandLandmarker.createFromOptions(fileset, opts('GPU')); }
  catch { hands = await HandLandmarker.createFromOptions(fileset, opts('CPU')); }

  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } },
    audio: false,
  });
  video.srcObject = stream;
  await video.play();

  let alive = true, lastTs = 0;
  const useRvfc = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
  const step = (now, meta) => {
    if (!alive) return;
    if (video.readyState >= 2 && now > lastTs) {
      lastTs = now;
      const r = hands.detectForVideo(video, now);
      const t = meta?.captureTime ?? now - cameraDelay;
      if (r.landmarks?.length) {
        const lm = r.landmarks[0], w = r.worldLandmarks[0];
        onFrame({ t, shape: classifyShape(w), landmarks: lm,
          dir: classifyDirection(lm, w, (video.videoWidth || 4) / (video.videoHeight || 3)) });
      } else onFrame({ t, shape: null, dir: null, landmarks: null });
    }
    next();
  };
  const next = () => useRvfc ? video.requestVideoFrameCallback(step) : requestAnimationFrame((n) => step(n));
  next();

  return {
    stop() {
      alive = false;
      stream.getTracks().forEach(tr => tr.stop());
      video.srcObject = null;
      hands.close();
    },
  };
}
