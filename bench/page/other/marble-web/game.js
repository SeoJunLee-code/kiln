import * as THREE from 'three';
import * as CANNON from 'cannon';

const W = 960, H = 540, DT = 1 / 60, START = [0, 1, 0], MAX = 8;
const BLUE = '#2f6bff', YELLOW = '#ffd21f', GREEN = '#21c45a';
const hud = document.getElementById('hud').getContext('2d');
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('view'), antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(); scene.background = new THREE.Color('#aebfd2'); scene.fog = new THREE.Fog('#aebfd2', 30, 70);
const camera = new THREE.PerspectiveCamera(55, W / H, 0.1, 200);
scene.add(new THREE.HemisphereLight('#ffffff', '#667788', 1.4));
const sun = new THREE.DirectionalLight('#ffffff', 2.4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 60 }); scene.add(sun, sun.target);

const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.8, 0) });
world.defaultContactMaterial.friction = 0.9; world.defaultContactMaterial.restitution = 0.1;
function platform(x, y, z, w, d, color = '#8f949f', tilt = 0, type = CANNON.Body.STATIC) {
  const body = new CANNON.Body({ mass: 0, type, shape: new CANNON.Box(new CANNON.Vec3(w / 2, 0.25, d / 2)), position: new CANNON.Vec3(x, y, z) });
  body.quaternion.setFromEuler(tilt, 0, 0); world.addBody(body);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.5, d), new THREE.MeshStandardMaterial({ color, roughness: 0.8 }));
  mesh.castShadow = mesh.receiveShadow = true; mesh.position.copy(body.position); mesh.quaternion.copy(body.quaternion); scene.add(mesh);
  return { body, mesh };
}
platform(0, 0, -4, 8, 14); platform(0, 1.13, -14.3, 4, 7.2, '#7a7f8c', 0.32); platform(0, 2.25, -22, 10, 9);
platform(9, 2.25, -22, 8.4, 1.6, '#7a7f8c'); platform(17, 2.25, -22, 8, 9);
const lift = platform(17, 2.25, -28.7, 4, 4, '#b08a5a', 0, CANNON.Body.KINEMATIC);
platform(17, 6, -35, 9, 8.4);

const ball = new CANNON.Body({ mass: 1, shape: new CANNON.Sphere(0.5), position: new CANNON.Vec3(...START) }); world.addBody(ball);
const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.5, 40, 24), new THREE.MeshStandardMaterial({ color: BLUE, roughness: 0.35 })); ballMesh.castShadow = true; scene.add(ballMesh);
const COINS = [[-2.5, 0.9, -8], [3.5, 3.1, -24], [9, 3.1, -22], [19, 3.1, -20], [15, 6.85, -34]];
const coinMeshes = COINS.map(p => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.12, 32).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: YELLOW, roughness: 0.4 })); m.position.set(...p); m.castShadow = true; scene.add(m); return m; });
const GATE = new THREE.Vector3(17, 6.8, -37), gate = new THREE.Group();
for (const [x, y, w, h] of [[16, 7.4, 0.4, 2.4], [18, 7.4, 0.4, 2.4], [17, 8.7, 2.4, 0.4]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.4), new THREE.MeshStandardMaterial({ color: GREEN })); m.position.set(x, y, -37); m.castShadow = true; gate.add(m); }
gate.visible = false; scene.add(gate);

const keys = {};
let state = 'title', taken, falls, ticks, won;
function place(x, y, z) { ball.position.set(x, y, z); ball.velocity.setZero(); ball.angularVelocity.setZero(); ball.quaternion.set(0, 0, 0, 1); }
function newGame() { state = 'play'; taken = COINS.map(() => false); falls = 3; ticks = 0; won = false; place(...START); }
function step() {
  if (state !== 'play') return;
  ticks++;
  const y = 4.125 - Math.cos(ticks / 90) * 1.875; lift.body.velocity.set(0, (y - lift.body.position.y) / DT, 0);
  const dx = (keys.ArrowRight ? 1 : 0) - (keys.ArrowLeft ? 1 : 0), dz = (keys.ArrowDown ? 1 : 0) - (keys.ArrowUp ? 1 : 0), v = ball.velocity;
  if (dx && v.x * dx < MAX) v.x += dx * 0.2;
  if (dz && v.z * dz < MAX) v.z += dz * 0.2;
  v.x *= 0.985; v.z *= 0.985;
  world.step(DT);
  COINS.forEach((c, i) => { if (!taken[i] && Math.hypot(ball.position.x - c[0], ball.position.y - c[1], ball.position.z - c[2]) < 1) taken[i] = true; });
  if (taken.every(Boolean) && GATE.distanceTo(ball.position) < 1.3) { won = true; state = 'end'; return; }
  if (ball.position.y < -8) { falls--; if (falls > 0) place(...START); else state = 'end'; }
}
addEventListener('keydown', e => { if (e.code.startsWith('Arrow') || e.code === 'Enter') e.preventDefault(); keys[e.code] = true; if (!e.repeat && e.code === 'Enter' && state !== 'play') newGame(); });
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

function text(s, x, y, size, color) { hud.fillStyle = color; hud.font = `600 ${size}px system-ui, sans-serif`; hud.textAlign = 'center'; hud.textBaseline = 'middle'; hud.fillText(s, x, y); }
function draw() {
  hud.clearRect(0, 0, W, H);
  if (state !== 'play') {
    hud.fillStyle = '#1c2530'; hud.fillRect(0, 0, W, H); hud.fillStyle = BLUE; hud.beginPath(); hud.arc(480, 265, 26, 0, Math.PI * 2); hud.fill();
    text(state === 'title' ? 'MARBLE' : won ? 'YOU WON' : 'YOU LOST', 480, 170, 72, '#fff');
    text(state === 'title' ? 'Enter to start - arrows roll, take five coins, find the gate' : `${Math.round(ticks / 60)} seconds - Enter to play again`, 480, 350, 26, '#bcc7d4');
    return;
  }
  const p = ball.position; ballMesh.position.copy(p); ballMesh.quaternion.copy(ball.quaternion); lift.mesh.position.copy(lift.body.position);
  coinMeshes.forEach((m, i) => { m.visible = !taken[i]; m.rotation.y = ticks / 25; }); gate.visible = taken.every(Boolean);
  camera.position.set(p.x, p.y + 5, p.z + 8.5); camera.lookAt(p.x, p.y, p.z - 3);
  sun.position.set(p.x + 9, p.y + 20, p.z + 6); sun.target.position.copy(p);
  renderer.render(scene, camera);
  let n = 0; for (const t of taken) if (!t) { hud.fillStyle = YELLOW; hud.fillRect(20 + n++ * 32, 18, 24, 24); }
  for (let i = 0; i < falls; i++) { hud.fillStyle = BLUE; hud.fillRect(916 - i * 32, 18, 24, 24); }
}
let last = 0, acc = 0;
function frame(now) { acc += Math.min(0.25, (now - (last || now)) / 1000); last = now; while (acc >= DT) { step(); acc -= DT; } draw(); requestAnimationFrame(frame); }
requestAnimationFrame(frame);
window.__game = { get state() { return state; }, get won() { return won; }, get falls() { return falls; }, get taken() { return taken; }, get ticks() { return ticks; }, ball, lift: lift.body, gate, keys, place, step, draw };
