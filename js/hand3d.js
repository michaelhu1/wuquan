// Procedural 3D hands. No model files: each hand is built from capsules and a rounded palm, with
// real finger joints, so it can curl into rock, paper or scissors and move the way a player does:
// pumping to the beat, snapping into a throw, then swinging off in a direction.
import * as THREE from '../vendor/three/three.module.js';

const OPEN = [0.06, 0.05, 0.04], CLOSED = [1.5, 1.75, 1.25];        // joint curl in radians
// Fingers from the thumb side outward: index, middle, ring, pinky.
const FINGERS = [
  { x: 0.36, len: 1.0, r: 0.122 }, { x: 0.12, len: 1.1, r: 0.126 },
  { x: -0.12, len: 1.02, r: 0.122 }, { x: -0.36, len: 0.82, r: 0.108 },
];
const copy = (pose) => JSON.parse(JSON.stringify(pose));
const POSES = {
  rock:     { curl: [CLOSED, CLOSED, CLOSED, CLOSED], spread: [0, 0, 0, 0], thumb: [0.55, 0.9, 0.75, 0.7] },
  paper:    { curl: [OPEN, OPEN, OPEN, OPEN], spread: [-0.16, -0.05, 0.06, 0.2], thumb: [-0.85, 0.1, 0.1, 0.05] },
  scissors: { curl: [OPEN, OPEN, CLOSED, CLOSED], spread: [-0.2, 0.16, 0, 0], thumb: [0.55, 0.9, 0.75, 0.7] },
  // Handshake grip: fingers together and half wrapped, thumb up.
  shake:    { curl: [[0.5, 0.75, 0.4], [0.5, 0.75, 0.4], [0.55, 0.8, 0.4], [0.6, 0.8, 0.4]], spread: [0, 0, 0, 0], thumb: [-0.35, 0.25, 0.25, 0.15] },
};
const DIR = { up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0] };

function roundedRect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, -r); s.quadraticCurveTo(x + w, 0, x + w - r, 0);
  s.lineTo(x + r, 0); s.quadraticCurveTo(x, 0, x, -r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
function slab(w, h, depth, r, mat) {
  const g = new THREE.ExtrudeGeometry(roundedRect(w, h, r), { depth, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.07, bevelSegments: 4, curveSegments: 10 });
  g.translate(0, 0, -depth / 2);
  return new THREE.Mesh(g, mat);
}
/** A chain of capsule segments with a joint group at each knuckle. Returns { root, joints }. */
function digit(lengths, r, mat) {
  const joints = []; let parent = null, root = null;
  lengths.forEach((len, i) => {
    const j = new THREE.Group();
    const rad = r * (1 - i * 0.08);
    const seg = new THREE.Mesh(new THREE.CapsuleGeometry(rad, len, 6, 14), mat);
    seg.position.y = len / 2;
    j.add(seg);
    if (parent) { j.position.y = lengths[i - 1]; parent.add(j); } else root = j;
    joints.push(j); parent = j;
  });
  return { root, joints };
}

class Hand {
  constructor(color) {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.02 });
    this.group = new THREE.Group();          // placed by the layout
    this.body = new THREE.Group();           // animated: bounce, swing, tilt
    this.group.add(this.body);
    const palm = slab(1.0, 1.0, 0.22, 0.22, mat);
    palm.position.y = 0.06;
    const arm = slab(0.7, 0.95, 0.18, 0.2, mat);
    arm.position.y = -0.82;
    this.body.add(palm, arm);
    this.fingers = FINGERS.map(f => {
      const d = digit([f.len * 0.46, f.len * 0.3, f.len * 0.24], f.r, mat);
      d.root.position.set(f.x, 0.02, 0);
      this.body.add(d.root);
      return d;
    });
    this.thumb = digit([0.42, 0.34, 0.28], 0.135, mat);
    this.thumb.root.position.set(0.46, -0.66, 0.04);
    this.body.add(this.thumb.root);
    this.body.position.y = 0.45;             // so the hand turns about the middle of the palm
    this.home = new THREE.Vector3(); this.offset = new THREE.Vector2(); this.target = new THREE.Vector2();
    this.kick = 0; this.punch = 0;
    this.twist = new THREE.Vector2(); this.twistGoal = new THREE.Vector2();   // extra tilt (x) and roll (y)
    this.pose = copy(POSES.rock); this.goal = POSES.rock;
    this.apply();
  }
  setShape(shape, snap = false) {
    this.goal = POSES[shape] || POSES.rock;
    if (snap) { this.pose = copy(this.goal); this.apply(); }
  }
  /** Pump down and back up, like shaking a fist to the beat. */
  beat(strength = 1) { this.kick = strength; }
  /** Throw: punch toward the viewer and snap into the shape. */
  throwShape(shape) { this.setShape(shape); this.punch = 1; this.kick = 1; }
  /** Swing off in a direction and hold there. */
  point(dir) { const d = DIR[dir]; if (d) this.target.set(d[0], d[1]); this.twistGoal.set(0, 0); this.kick = 0.4; }
  /**
   * Opening handshake: the hand reaches forward edge-on, thumb up, as if gripping the other
   * player's hand, and sways to one side (-1 left, 1 right) on each count.
   */
  shake(side) { this.setShape('shake'); this.twistGoal.set(0.95, 1.25); this.target.set(side * 0.55, -0.15); this.kick = 0.7; }
  /** Back to the middle with a fist. */
  reset() { this.target.set(0, 0); this.twistGoal.set(0, 0); this.setShape('rock'); }
  apply() {
    this.fingers.forEach((f, i) => {
      f.joints.forEach((j, k) => { j.rotation.x = this.pose.curl[i][k]; });
      f.root.rotation.z = this.pose.spread[i];
    });
    const [z, x, a, b] = this.pose.thumb;
    this.thumb.root.rotation.set(x, 0, z);
    this.thumb.joints[1].rotation.x = a; this.thumb.joints[2].rotation.x = b;
  }
  update(dt, reach) {
    const k = 1 - Math.exp(-dt * 22);                      // fingers snap quickly
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 3; j++) this.pose.curl[i][j] += (this.goal.curl[i][j] - this.pose.curl[i][j]) * k;
      this.pose.spread[i] += (this.goal.spread[i] - this.pose.spread[i]) * k;
    }
    for (let i = 0; i < 4; i++) this.pose.thumb[i] += (this.goal.thumb[i] - this.pose.thumb[i]) * k;
    this.apply();
    this.offset.lerp(this.target, 1 - Math.exp(-dt * 14)); // the swing is a little slower and heavier
    this.kick *= Math.exp(-dt * 9); this.punch *= Math.exp(-dt * 7);
    const flip = Math.cos(this.group.rotation.y) < 0 ? -1 : 1;   // a hand seen from behind mirrors x
    this.group.position.set(
      this.home.x + this.offset.x * reach.x,
      this.home.y + this.offset.y * reach.y - this.kick * 0.32,
      this.home.z + this.punch * 0.9);
    this.body.rotation.z = -this.offset.x * 0.55 * flip;   // lean into the swing
    this.twist.lerp(this.twistGoal, 1 - Math.exp(-dt * 12));
    this.body.rotation.x = -this.offset.y * 0.35 + this.kick * 0.22 + this.twist.x;
    this.body.rotation.y = this.twist.y;
  }
}

/**
 * Create the scene on a canvas. Returns { cpu, you, setLayout(mode), dispose() }.
 * Layout 'cam': only the opponent's hand, drawn over the camera picture.
 * Layout 'tap': opponent's hand above, the player's own hand (seen from behind) below.
 */
export function createHands(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  camera.position.z = 13;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x3a2d78, 1.5));
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(2.5, 4, 6); scene.add(key);
  const rim = new THREE.DirectionalLight(0xff3d8b, 1.4); rim.position.set(-4, 1, -3); scene.add(rim);

  const cpu = new Hand(0xf2b48c), you = new Hand(0x8fd8ff);
  you.group.rotation.y = Math.PI;                          // the player's own hand, seen from behind
  scene.add(cpu.group, you.group);

  let mode = 'tap', reach = { x: 1, y: 1 }, alive = true, last = performance.now();
  function layout() {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    const viewH = 2 * camera.position.z * Math.tan(camera.fov * Math.PI / 360), viewW = viewH * camera.aspect;
    you.group.visible = mode === 'tap';
    if (mode === 'cam') {
      const s = Math.min(viewH / 5.2, viewW / 3.4);
      cpu.group.scale.setScalar(s); cpu.home.set(0, viewH * 0.14, 0);
      reach = { x: Math.min(viewW * 0.3, s * 1.9), y: Math.min(viewH * 0.22, s * 1.3) };
    } else {
      // Both hands sit in the upper part of the stage, clear of the text along the bottom.
      const s = Math.min(viewH / 9.5, viewW / 3.8);
      cpu.group.scale.setScalar(s); you.group.scale.setScalar(s);
      cpu.home.set(0, viewH * 0.27, 0); you.home.set(0, -viewH * 0.11, 0);
      reach = { x: Math.min(viewW * 0.3, s * 1.8), y: s * 0.55 };
    }
  }
  const ro = new ResizeObserver(layout); ro.observe(canvas);
  function frame(now) {
    if (!alive) return;
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    cpu.update(dt, reach); if (you.group.visible) you.update(dt, reach);
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  layout(); requestAnimationFrame(frame);
  return {
    cpu, you,
    setLayout(m) { mode = m; layout(); },
    dispose() { alive = false; ro.disconnect(); renderer.dispose(); },
  };
}
