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
  [0.2, 0.97, 0.09, 0.407, 0.471, 0.588], [-0.36, 0.93, 0.13, 0.42, 0.434, 0.511], [0.23, 0.88, -0.43, 0.351, 0.311, 0.223], [0.14, 0.82, 0.55, 0.617, 0.706, 0.802],
  [-0.53, 0.78, -0.34, 0.551, 0.575, 0.585], [-0.45, 0.68, 0.58, 0.412, 0.344, 0.281], [-0.06, 0.63, -0.78, 0.763, 0.667, 0.452], [0.6, 0.57, 0.56, 0, 0.055, 0.213],
  [-0.85, 0.53, -0.01, 0.254, 0.334, 0.32], [0.65, 0.47, -0.59, 0.042, 0, 0], [-0.09, 0.43, 0.9, 0.316, 0.36, 0.273], [-0.56, 0.38, -0.74, 0.979, 0.821, 0.742],
  [-0.82, 0.28, 0.51, 0.541, 0.376, 0.288], [0.45, 0.18, 0.88, 0.798, 0.833, 0.914], [-0.93, 0.13, -0.35, 0, 0.018, 0], [0.92, 0.07, -0.37, 0.44, 0.279, 0.314],
  [-0.29, -0.02, -0.96, 1.092, 1.027, 0.926], [-0.97, -0.13, 0.2, 0.476, 0.375, 0.298], [0.12, -0.23, 0.97, 0.61, 0.587, 0.393], [-0.73, -0.27, -0.63, 0.076, 0.094, 0.116],
  [0.95, -0.32, -0.03, 0.066, 0.18, 0.225], [0.05, -0.43, -0.9, 0.505, 0.482, 0.374], [0.56, -0.48, 0.68, 0.674, 0.586, 0.549], [0.68, -0.57, -0.46, 0.398, 0.274, 0.237],
  [-0.18, -0.63, 0.76, 0.074, 0, 0], [-0.36, -0.68, -0.64, 0.54, 0.56, 0.548], [0.65, -0.73, 0.21, 0.073, 0.093, 0.094], [-0.58, -0.77, 0.26, 0.012, 0, 0],
  [0.22, -0.82, -0.52, 0.514, 0.418, 0.361], [0.16, -0.88, 0.46, 0.576, 0.595, 0.462], [-0.33, -0.93, -0.18, 0.247, 0.264, 0.25], [0.22, -0.98, -0.05, 0.355, 0.352, 0.374],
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
  [0.612, 0.707, 0.354, 1.234, 1.145, 0.933],
  [0.99, 0.139, 0, 0.477, 0.621, 0.55],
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
  [0.24, 0.02, 0.26, 0.0192, 0.0172, 0.0174, 0.4],
  [0.2, 0.14, 0.32, 0.0124, 0.0137, 0.0149, 0.4],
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
shade(0, 110, 72, [[0, 0.17], [0.5, 0.1], [1, 0]]);
for (const x of [-46, 46]) shade(x, 39, 56, [[0, 0.6], [0.86, 0.55], [1, 0]]); // 足のすぐ下だけ、細く濃い
const contact = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.5), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(blob), transparent: true, depthWrite: false }));
contact.onBeforeRender = () => { contact.material.opacity = Math.max(0.2, 1 - 9 * part('Root').position.y); }; // 跳んでいる間は薄くする
contact.rotation.x = -Math.PI / 2; contact.position.y = 0.002;
scene.add(contact);

const camera = new THREE.PerspectiveCamera(16, 1, 0.1, 50);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true; controls.enablePan = false;
controls.minDistance = 0.6; controls.maxDistance = 9; controls.maxPolarAngle = Math.PI * 0.53;
controls.target.set(0, 0.5, 0);
let roomy = 1; // 毛足の長い版は、ふくらんだ毛の分だけ引いて見る
const VIEWS = { 正面: 0, 斜め: -35, 横: -90, 背面: 180, 顔: 'face', 上: 'top' };
function view(name) {
  const v = VIEWS[name], fit = roomy * Math.max(1, 0.98 / camera.aspect);
  controls.target.set(0, v === 'face' ? 0.76 : roomy > 1 ? 0.53 : 0.5, 0);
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
  return download(window.MODEL_URL);
}
async function download(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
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
  [0.7, 0.5, 0.32], [1.14, 1.06, 0.88], [1.48, 1.54, 1.58],
  [0.4, 0.34, 0.32], [0.48, 0.4, 0.34], [1.12, 1.18, 1.24],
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
near *= smoothstep(-0.12, -0.02, rest.z); // 背中側から見える脇は、照り返しのないやわらかい陰だけにする
outgoingLight *= mix(vec3(1.0), mix(mix(crease[arm], crease[arm + 1], smoothstep(0.26, 0.38, rest.y)), crease[arm + 2], smoothstep(0.38, 0.48, rest.y)), near);
#include <opaque_fragment>`);
}
const creased = (o) => o.traverse((m) => { for (const t of m.isMesh ? [m.material].flat() : []) t.onBeforeCompile = shadeCrease; });
[body, ...fur].forEach(creased);
const flag = buildFlag();
flag.applyMatrix4(flagMatrix());
flag.castShadow = false; flag.visible = false;
part('Hand_L').add(flag);
scene.add(model);
const helper = new THREE.SkeletonHelper(model);
helper.visible = false; helper.material.depthTest = false; scene.add(helper);
$('#loading').remove();

const mixer = new THREE.AnimationMixer(model);
const FACES = { 基本: null, 笑顔: 'Smile', 大笑い: 'BigGrin', まじめ: 'Serious', 驚く: 'Surprised', 照れる: 'Shy', 考える: 'Thinking', 少し悲しい: 'SlightlySad', 悲しい: 'Sad', 泣く: 'Cry', 眠い: 'Sleepy', ウインク: 'Wink' };
const MOVES = { 静止: null, 待機: 'Idle', あいさつ: 'Wave', 歩く: 'Walk', ジャンプ: 'Jump', 旗を持つ: 'HoldFlag', 謎ダンス: 'Dance' };
// 立っているあいだに選ぶと、手や頭も動く表情
const GESTURES = { Surprised: 'PoseSurprised', Shy: 'PoseShy', Thinking: 'PoseThinking', SlightlySad: 'PoseSlightlySad', Sad: 'PoseSad' };
let action, moving = '静止', expression = null;
function move(name = moving) {
  moving = name;
  const want = name === '待機' || name === '静止' ? GESTURES[expression] ?? MOVES[name] : MOVES[name];
  const clip = gltf.animations.find((c) => c.name === want);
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
buttons('#faces', Object.keys(FACES), (n) => { expression = FACES[n]; move(); }, '基本');
buttons('#moves', Object.keys(MOVES), move, still ? '静止' : '待機');
move(still ? '静止' : '待機');
$('#spin').onchange = (e) => { controls.autoRotate = e.target.checked; };
// 毛の長さ。体・顔・骨・動きはどちらも同じなので、毛だけを読み込み、いまの骨につなぎ替える(姿勢や表情は途切れない)
const COATS = { 短い: fur, 長い: null };
let coat = '短い';
const dress = () => { for (const [n, parts] of Object.entries(COATS)) for (const f of parts ?? []) f.visible = n === coat && $('#fur').checked; };
async function longFur() {
  const { scene: other } = await new GLTFLoader().parseAsync(await download(window.FLUFFY_URL), '');
  const parts = ['Fur', 'Fur_Under', 'Fur_Long', 'Fur_Ruff'].map((n) => other.getObjectByName(n));
  for (const o of parts) {
    creased(o);
    o.traverse((m) => { if (m.isSkinnedMesh) { m.frustumCulled = false; m.receiveShadow = true; m.bind(body.skeleton, m.bindMatrix); } });
    o.visible = false;
    model.add(o);
  }
  return parts;
}
let loading;
async function wear(name) {
  if (!COATS[name]) {
    $('#coat-note').textContent = '長い毛を読み込んでいます（約72MB）';
    try { COATS[name] = await (loading ??= longFur()); $('#coat-note').textContent = ''; } catch (e) {
      loading = null; $('#coat-note').textContent = '読み込めませんでした。もう一度「長い」を押してください'; console.warn(e);
      return false;
    }
  }
  return true;
}
let wanted = coat;
async function chooseCoat(name) {
  wanted = name;
  const ok = await wear(name);
  if (wanted !== name) return; // 読み込み中に選び直した
  if (ok && coat !== name) {
    coat = name; dress();
    const next = name === '長い' ? 1.17 : 1, lift = next > 1 ? 0.03 : -0.03;
    camera.position.sub(controls.target).multiplyScalar(next / roomy).add(controls.target); // 向きはそのまま、距離だけ変える
    camera.position.y += lift; controls.target.y += lift; roomy = next;
  }
  for (const b of $('#coats').children) b.setAttribute('aria-pressed', b.textContent === coat);
}
if (window.FLUFFY_URL) { $('#coat').hidden = false; buttons('#coats', Object.keys(COATS), chooseCoat, coat); }
$('#fur').onchange = dress;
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
