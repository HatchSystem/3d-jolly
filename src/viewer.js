import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildFlag } from './props.js';
import { flagMatrix } from './rig.js';
import { parts } from './shape.js';

const $ = (s) => document.querySelector(s);
const stage = $('#stage');
const renderer = new THREE.WebGLRenderer({ canvas: $('canvas'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#f4f3f2');
// 光は正本の明暗との差が最小になるよう当てはめた値。環境光は、やわらかい光のかたまり [向き x, y, z, 強さ r, g, b] の集まりで表す
const LOBES = [
  [0.2, 0.97, 0.09, 0.189, 0.198, 0.272], [-0.36, 0.93, 0.13, 0.086, 0.032, 0.052], [0.23, 0.88, -0.43, 0.359, 0.381, 0.41], [0.14, 0.82, 0.55, 0.08, 0.117, 0.185],
  [-0.53, 0.78, -0.34, 0.243, 0.225, 0.236], [0.68, 0.72, -0.11, 0.26, 0.257, 0.291], [-0.45, 0.68, 0.58, 0.336, 0.319, 0.306], [-0.06, 0.63, -0.78, 0.893, 0.873, 0.761],
  [-0.85, 0.53, -0.01, 0.125, 0.132, 0.083], [0.65, 0.47, -0.59, 0.02, 0, 0], [-0.09, 0.43, 0.9, 0.415, 0.468, 0.454], [-0.56, 0.38, -0.74, 0.657, 0.564, 0.585],
  [0.93, 0.32, 0.17, 0.064, 0.193, 0.213], [-0.82, 0.28, 0.51, 0.369, 0.243, 0.196], [0.26, 0.22, -0.94, 0.385, 0.323, 0.158], [0.45, 0.18, 0.88, 0.173, 0.14, 0.28],
  [-0.93, 0.13, -0.35, 0.086, 0.171, 0.159], [0.92, 0.07, -0.37, 0.308, 0.189, 0.194], [-0.43, 0.03, 0.9, 0.092, 0.018, 0], [-0.29, -0.02, -0.96, 0.82, 0.77, 0.788],
  [-0.97, -0.13, 0.2, 0.439, 0.357, 0.299], [0.57, -0.18, -0.8, 0.23, 0.158, 0.114], [0.12, -0.23, 0.97, 0.781, 0.732, 0.627], [0.95, -0.32, -0.03, 0.108, 0.169, 0.169],
  [0.05, -0.43, -0.9, 0.574, 0.626, 0.629], [0.56, -0.48, 0.68, 0.445, 0.381, 0.411], [-0.84, -0.52, -0.12, 0.275, 0.314, 0.268], [0.68, -0.57, -0.46, 0.341, 0.301, 0.304],
  [-0.18, -0.63, 0.76, 0.414, 0.354, 0.178], [-0.36, -0.68, -0.64, 0.031, 0.049, 0.128], [-0.58, -0.77, 0.26, 0.283, 0.212, 0.17], [0.22, -0.82, -0.52, 0.336, 0.348, 0.344],
  [0.16, -0.88, 0.46, 0.495, 0.509, 0.492], [-0.33, -0.93, -0.18, 0.215, 0.212, 0.215], [0.22, -0.98, -0.05, 0.132, 0.093, 0.105],
];
const sky = new Float32Array(64 * 32 * 4).fill(1);
for (let j = 0, q = 0; j < 32; j++) for (let i = 0; i < 64; i++, q += 4) {
  const a = ((i + 0.5) / 32 - 1) * Math.PI, e = ((j + 0.5) / 32 - 0.5) * Math.PI, d = [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)];
  for (let k = 0; k < 3; k++) sky[q + k] = LOBES.reduce((s, l) => s + l[3 + k] * Math.exp(9 * (d[0] * l[0] + d[1] * l[1] + d[2] * l[2] - 1)), 0);
}
const soft = new THREE.DataTexture(Uint16Array.from(sky, THREE.DataUtils.toHalfFloat), 64, 32, THREE.RGBAFormat, THREE.HalfFloatType);
Object.assign(soft, { mapping: THREE.EquirectangularReflectionMapping, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, needsUpdate: true });
scene.environment = new THREE.PMREMGenerator(renderer).fromEquirectangular(soft).texture;
// 影を落とす光 [向き x, y, z, 強さ r, g, b]
const SUNS = [
  [0.791, 0.407, 0.457, 1.25, 1.161, 0.942],
  [0.299, 0.707, 0.641, 0.988, 1.037, 1.09],
];
for (const [x, y, z, r, g, b] of SUNS) {
  const sun = new THREE.DirectionalLight(new THREE.Color(r, g, b), 1);
  sun.target.position.set(0, 0.45, 0);
  sun.position.set(x, y, z).multiplyScalar(6).add(sun.target.position);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -1, right: 1, top: 1.1, bottom: -1, near: 0.5, far: 12 });
  Object.assign(sun.shadow, { radius: 12, bias: -0.0006, normalBias: 0.012 });
  scene.add(sun, sun.target);
}
// 右わきや足もとの照り返し。近くだけを照らす弱い光 [位置 x, y, z, 強さ r, g, b, 届く距離]
const GLOWS = [
  [0.16, 0.06, 0.32, 0.0156, 0.0151, 0.0161, 0.4],
  [0.3, 0.08, 0.22, 0.0101, 0.009, 0.0074, 0.4],
];
for (const [x, y, z, r, g, b, reach] of GLOWS) {
  const glow = new THREE.PointLight(new THREE.Color(r, g, b), 1, reach);
  glow.position.set(x, y, z);
  scene.add(glow);
}

// 接地影
const blob = document.createElement('canvas'); blob.width = blob.height = 256;
const g2 = blob.getContext('2d');
function shade(x, rx, ry, stops) {
  const gr = g2.createRadialGradient(0, 0, 0, 0, 0, 1);
  for (const [t, a] of stops) gr.addColorStop(t, `rgba(84,78,76,${a})`);
  g2.setTransform(rx, 0, 0, ry, 128 + x, 130); g2.fillStyle = gr; g2.fillRect(-1, -1, 2, 2);
}
shade(0, 110, 88, [[0, 0.17], [0.5, 0.1], [1, 0]]);
for (const x of [-46, 46]) shade(x, 39, 76, [[0, 0.6], [0.86, 0.55], [1, 0]]); // 足のすぐ下だけ、細く濃い
const contact = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.5), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(blob), transparent: true, depthWrite: false }));
contact.onBeforeRender = () => { contact.material.opacity = Math.max(0.2, 1 - 9 * part('Root').position.y); }; // 跳んでいる間は薄くする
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

// 腕が体に触れるくぼみの陰。色として焼き込むと腕を上げたときにしみになるので、体の形(SDF)を小さな立体の表に写し、腕の毛から体までのすき間が狭いほど暗くする
const LOW = [-0.38, 0.08, -0.36], SPAN = 0.72, GRID = 40, gaps = new Float32Array(GRID ** 3);
for (let k = 0, q = 0; k < GRID; k++) for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++, q++) {
  const at = (n, axis) => LOW[axis] + ((n + 0.5) / GRID) * SPAN;
  gaps[q] = parts(at(i, 0), at(j, 1), at(k, 2)).torso;
}
const gapMap = new THREE.Data3DTexture(Uint16Array.from(gaps, THREE.DataUtils.toHalfFloat), GRID, GRID, GRID);
Object.assign(gapMap, { format: THREE.RedFormat, type: THREE.HalfFloatType, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, needsUpdate: true });
// 陰の色。[低い, 中ほど, 高い] × [左腕, 右腕]。正本では、左腕の側は照り返しで金色に明るく、右腕の側は下へ行くほど濃い焦げ茶になる
const CREASE = [
  [0.68, 0.48, 0.3], [1.12, 1.12, 1.02], [1.1, 1.08, 1.04],
  [0.4, 0.32, 0.3], [0.56, 0.48, 0.42], [1.04, 1.04, 1.04],
];
const crease = { gapMap: { value: gapMap }, toRest: { value: new THREE.Matrix4() }, crease: { value: CREASE.map((c) => new THREE.Color(...c)) } };
const chest = body.skeleton.bones.findIndex((b) => b.name === 'Chest'), restChest = body.skeleton.boneInverses[chest].clone().invert();
scene.onBeforeRender = (_, __, cam) => crease.toRest.value.copy(body.skeleton.bones[chest].matrixWorld).invert().premultiply(restChest).multiply(cam.matrixWorld);
const armBones = body.skeleton.bones.map((b) => (/Arm|Hand/.test(b.name) ? 1 : 0));
function shadeCrease(shader) {
  Object.assign(shader.uniforms, crease);
  shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
varying float vArm;
const float ARM[${armBones.length}] = float[](${armBones.map((t) => t.toFixed(1))});`)
    .replace('#include <skinnormal_vertex>', `#include <skinnormal_vertex>
vArm = skinWeight.x * ARM[int(skinIndex.x)] + skinWeight.y * ARM[int(skinIndex.y)] + skinWeight.z * ARM[int(skinIndex.z)] + skinWeight.w * ARM[int(skinIndex.w)];`);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying float vArm;
uniform sampler3D gapMap; uniform mat4 toRest; uniform vec3 crease[6];`)
    .replace('#include <opaque_fragment>', `vec3 rest = (toRest * vec4(normal * 0.01 - vViewPosition, 1.0)).xyz;
float near = vArm * (1.0 - smoothstep(0.0, 0.05, texture(gapMap, (rest - vec3(${LOW})) / ${SPAN.toFixed(2)}).r));
int arm = rest.x > 0.0 ? 0 : 3;
outgoingLight *= mix(vec3(1.0), mix(mix(crease[arm], crease[arm + 1], smoothstep(0.26, 0.38, rest.y)), crease[arm + 2], smoothstep(0.38, 0.48, rest.y)), near);
#include <opaque_fragment>`);
}
for (const o of [body, ...fur]) o.traverse((m) => { for (const t of m.isMesh ? [m.material].flat() : []) t.onBeforeCompile = shadeCrease; });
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
const MOVES = { 静止: null, 待機: 'Idle', あいさつ: 'Wave', 歩く: 'Walk', ジャンプ: 'Jump', 旗を持つ: 'HoldFlag', 謎ダンス: 'Dance' };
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
window.viewer = { crease, camera, controls, scene, renderer, mixer, model, view, move, clips: gltf.animations };
