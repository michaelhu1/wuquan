// Webcam hand reading with MediaPipe HandLandmarker. Everything runs on the player's device;
// no video ever leaves the browser. The library, wasm and model are vendored in /vendor so the
// game makes no third-party requests.

const BASE = new URL('../vendor/mediapipe/', import.meta.url).href;
const FINGERS = { index: [5, 6, 7, 8], middle: [9, 10, 11, 12], ring: [13, 14, 15, 16], pinky: [17, 18, 19, 20] };
const THUMB = [1, 2, 3, 4];
const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
// 1.0 = perfectly straight finger, about 0.6 = curled. Works at any hand rotation.
const straightness = (w, [m, p, q, t]) => d3(w[m], w[t]) / (d3(w[m], w[p]) + d3(w[p], w[q]) + d3(w[q], w[t]));
const EXTENDED = 0.78;                                   // deliberately generous: half-open fingers count
const fingersOut = (w) => Object.values(FINGERS).filter(f => straightness(w, f) > EXTENDED).length;
/** Thumb sticking out from the hand: straight, and its tip well away from the index knuckle. */
const thumbOut = (w) => straightness(w, THUMB) > 0.9 && d3(w[4], w[5]) > 0.75 * d3(w[0], w[5]);

/**
 * Throw beat: every visible hand is read as rock, paper or scissors, nothing else.
 * No fingers out is rock, one or two is scissors, three or more is paper. This is how players
 * read sloppy hands in real 舞拳, and it covers one-finger and thumb-and-index scissors.
 */
export function classifyThrow(world) {
  const n = fingersOut(world);
  if (n === 0) return 'rock';
  return n <= 2 ? 'scissors' : 'paper';
}

/**
 * Point beat: up | down | left | right as the player sees it on the mirrored screen.
 * Players point with whatever leads: index, two fingers, pinky, the whole hand, or just the thumb.
 * So the direction is the average of every extended finger; if only the thumb is out, the thumb.
 * A closed fist, or fingers aimed at the lens, return null and the referee falls back to the
 * direction the hand flicked (see judgeMotion).
 */
export function classifyDirection(lm, world, aspect) {
  let dx = 0, dy = 0;
  const out = Object.values(FINGERS).filter(f => straightness(world, f) > EXTENDED);
  if (out.length) for (const [mcp, , , tip] of out) { dx += lm[tip].x - lm[mcp].x; dy += lm[tip].y - lm[mcp].y; }
  else if (thumbOut(world)) { dx = lm[4].x - lm[2].x; dy = lm[4].y - lm[2].y; }
  else return null;
  const n = Math.max(out.length, 1);
  dx = -dx * aspect / n; dy = dy / n;                     // mirror x to match what the player sees
  const size = Math.hypot((lm[9].x - lm[0].x) * aspect, lm[9].y - lm[0].y);
  if (Math.hypot(dx, dy) < 0.3 * size) return null;       // foreshortened: aimed at the lens
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy < 0 ? 'up' : 'down';
}

/** Palm centre and hand size in mirrored, aspect-corrected screen units, for flick detection. */
export function palmOf(lm, aspect) {
  const ids = [0, 5, 9, 13, 17];
  let x = 0, y = 0;
  for (const i of ids) { x += lm[i].x; y += lm[i].y; }
  return { x: -x / ids.length * aspect, y: y / ids.length,
    size: Math.hypot((lm[9].x - lm[0].x) * aspect, lm[9].y - lm[0].y) };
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
    minHandDetectionConfidence: 0.3, minHandPresenceConfidence: 0.3, minTrackingConfidence: 0.3,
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
        const aspect = (video.videoWidth || 4) / (video.videoHeight || 3);
        onFrame({ t, shape: classifyThrow(w), landmarks: lm, palm: palmOf(lm, aspect),
          dir: classifyDirection(lm, w, aspect) });
      } else onFrame({ t, shape: null, dir: null, landmarks: null, palm: null });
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
