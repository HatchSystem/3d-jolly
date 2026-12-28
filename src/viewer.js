import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildFlag } from './props.js';
import { flagMatrix } from './rig.js';

const $ = (s) => document.querySelector(s);
const stage = $('#stage');
const renderer = new THREE.WebGLRenderer({ canvas: $('canvas'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#f4f3f2');
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.06).texture;
scene.environmentIntensity = 0.3;
// 光は正本の明暗(右横寄りの光、左側は暖色の影)を、場所ごとの色差が最小になるよう合わせ込んである
const key = new THREE.DirectionalLight(new THREE.Color(1, 1.03, 1.05), 1.694);
key.position.set(0.778, 0.575, 0.256).normalize().multiplyScalar(6);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -1, right: 1, top: 1.1, bottom: -1, near: 0.5, far: 12 });
key.shadow.radius = 8; key.shadow.intensity = 1; key.shadow.bias = -0.0006; key.shadow.normalBias = 0.012;
key.target.position.set(0, 0.45, 0);
const fill = new THREE.DirectionalLight('#fff4ea', 0);
fill.position.set(-2, 1.2, 1.4);
const rim = new THREE.DirectionalLight('#fff6ec', 0.2);
rim.position.set(-0.8, 1.8, -2);
scene.add(key, key.target, fill, rim, new THREE.HemisphereLight(new THREE.Color(0.437, 0.361, 0.222), new THREE.Color(1.743, 1.436, 1.271), 0.907));

// 接地影
const blob = document.createElement('canvas'); blob.width = blob.height = 128;
const g2 = blob.getContext('2d'), gr = g2.createRadialGradient(64, 64, 8, 64, 64, 64);
gr.addColorStop(0, 'rgba(70,50,35,.42)'); gr.addColorStop(0.55, 'rgba(70,50,35,.2)'); gr.addColorStop(1, 'rgba(70,50,35,0)');
g2.fillStyle = gr; g2.fillRect(0, 0, 128, 128);
const contact = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.5), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(blob), transparent: true, depthWrite: false }));
contact.rotation.x = -Math.PI / 2; contact.position.y = 0.002;
scene.add(contact);

const camera = new THREE.PerspectiveCamera(16, 1, 0.1, 50);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.enablePan = false;
controls.minDistance = 0.6; controls.maxDistance = 9; controls.maxPolarAngle = Math.PI * 0.53;
controls.target.set(0, 0.5, 0);
const VIEWS = { 正面: 0, 斜め: -35, 横: -90, 背面: 180, 顔: 'face', 上: 'top' };
function view(name) {
  const v = VIEWS[name], fit = Math.max(1, 0.98 / camera.aspect);
  controls.target.set(0, v === 'face' ? 0.76 : 0.5, 0);
  const a = typeof v === 'number' ? (v * Math.PI) / 180 : 0, d = (v === 'face' ? 2.2 : 4.05) * fit, e = v === 'top' ? 0.85 : 0.02;
  camera.position.set(Math.sin(a) * Math.cos(e) * d, controls.target.y + Math.sin(e) * d, Math.cos(a) * Math.cos(e) * d);
  controls.update();
}
new ResizeObserver(() => {
  const { clientWidth: w, clientHeight: h } = stage;
  renderer.setSize(w, h, false);
  const before = camera.aspect; camera.aspect = w / h; camera.updateProjectionMatrix();
  if (before !== camera.aspect) view('正面');
}).observe(stage);

// 単一HTML版はGLBを埋め込み(MODEL)、Web公開版は隣のファイルを読み込む(MODEL_URL)
async function modelBytes() {
  if (window.MODEL) {
    const bytes = Uint8Array.from(atob(window.MODEL), (c) => c.charCodeAt(0));
    delete window.MODEL;
    return bytes.buffer;
  }
  const response = await fetch(window.MODEL_URL);
  if (!response.ok) throw new Error(`${window.MODEL_URL}: ${response.status}`);
  return response.arrayBuffer();
}
const gltf = await modelBytes().then((b) => new GLTFLoader().parseAsync(b, '')).catch((e) => {
  $('#loading').textContent = 'モデルを読み込めませんでした。ページを再読み込みしてください';
  throw e;
});
const model = gltf.scene;
const part = (n) => model.getObjectByName(n);
const fur = [part('Fur'), part('Fur_Under')], body = part('Body'), skin = part('Face_Skin'), face = part('Face_Features');
model.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.receiveShadow = true; } });
body.castShadow = true; skin.castShadow = true;
const flag = buildFlag();
flag.applyMatrix4(flagMatrix());
flag.castShadow = false; flag.visible = false;
part('Hand_L').add(flag);
scene.add(model);
const helper = new THREE.SkeletonHelper(model);
helper.visible = false; helper.material.depthTest = false; scene.add(helper);
$('#loading').remove();

const mixer = new THREE.AnimationMixer(model);
const FACES = { 基本: null, 喜ぶ: 'Happy', とても喜ぶ: 'Joy', 驚く: 'Surprised', 考える: 'Thinking', 困る: 'Troubled', 泣く: 'Cry', がんばる: 'Determined', 眠い: 'Sleepy', ウインク: 'Wink' };
const MOVES = { 静止: null, 待機: 'Idle', あいさつ: 'Wave', 歩く: 'Walk', ジャンプ: 'Jump', 旗を持つ: 'HoldFlag' };
let action, expression = null;
function move(name) {
  const clip = gltf.animations.find((c) => c.name === MOVES[name]);
  const next = clip && mixer.clipAction(clip);
  flag.visible = MOVES[name] === 'HoldFlag';
  if (next === action) return;
  action?.fadeOut(0.3);
  next?.reset().fadeIn(0.3).play();
  action = next;
}
function buttons(id, names, act, initial) {
  const box = $(id);
  for (const n of names) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = n;
    if (initial) b.setAttribute('aria-pressed', n === initial);
    b.onclick = () => { act(n); if (initial) for (const o of box.children) o.setAttribute('aria-pressed', o === b); };
    box.append(b);
  }
}
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
buttons('#views', Object.keys(VIEWS), view);
buttons('#faces', Object.keys(FACES), (n) => { expression = FACES[n]; }, '基本');
buttons('#moves', Object.keys(MOVES), move, still ? '静止' : '待機');
move(still ? '静止' : '待機');
$('#spin').onchange = (e) => { controls.autoRotate = e.target.checked; };
$('#fur').onchange = (e) => { for (const f of fur) f.visible = e.target.checked; };
$('#wire').onchange = (e) => { for (const m of [body, skin, face]) m.material.wireframe = e.target.checked; };
$('#bones').onchange = (e) => { helper.visible = e.target.checked; };

const timer = new THREE.Timer(), dict = face.morphTargetDictionary, inf = face.morphTargetInfluences;
let clock = 0;
renderer.setAnimationLoop((now) => {
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 0.05);
  clock += dt;
  mixer.update(dt);
  for (const [n, i] of Object.entries(dict)) if (n !== 'Blink') inf[i] += ((n === expression ? 1 : 0) - inf[i]) * (1 - Math.exp(-dt * 14));
  const b = clock % 3.7;
  inf[dict.Blink] = !still && !expression && b > 3.5 ? Math.sin(((b - 3.5) / 0.2) * Math.PI) : 0;
  controls.update(dt);
  renderer.render(scene, camera);
});
window.viewer = { camera, controls, scene, renderer, mixer, model, view, move, clips: gltf.animations };
