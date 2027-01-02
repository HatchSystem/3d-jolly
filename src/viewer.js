import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildFlag } from './props.js';
import { unpack } from './unpack.js';
import { flagMatrix, JOINTS } from './rig.js';
import { parts } from './shape.js';

const $ = (s) => document.querySelector(s);
const stage = $('#stage');
const renderer = new THREE.WebGLRenderer({ canvas: $('canvas'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.LinearToneMapping;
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
const glows = GLOWS.map(([x, y, z, r, g, b, reach]) => {
  const glow = new THREE.PointLight(new THREE.Color(r, g, b), 1, reach);
  glow.position.set(x, y, z);
  scene.add(glow);
  return glow;
});

// 接地影
const sheet = () => Object.assign(document.createElement('canvas'), { width: 256, height: 256 }).getContext('2d');
function shade(g2, x, rx, ry, stops) {
  const gr = g2.createRadialGradient(0, 0, 0, 0, 0, 1);
  for (const [t, a] of stops) gr.addColorStop(t, `rgba(84,78,76,${a})`);
  g2.setTransform(rx, 0, 0, ry, 128 + x, 130); g2.fillStyle = gr; g2.fillRect(-1, -1, 2, 2);
}
const soles = sheet(), round = sheet();
shade(soles, 0, 110, 72, [[0, 0.17], [0.5, 0.1], [1, 0]]);
for (const x of [-46, 46]) shade(soles, x, 39, 56, [[0, 0.6], [0.86, 0.55], [1, 0]]); // 足のすぐ下だけ、細く濃い
shade(round, 0, 120, 120, [[0, 0.5], [0.4, 0.34], [0.75, 0.1], [1, 0]]); // 転がっている体の下
const [contact, under] = [[soles, 0.72, 0.5], [round, 0.62, 0.5]].map(([{ canvas }, w, h]) => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false, toneMapped: false }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.002;
  scene.add(m);
  return m;
});
const hip = new THREE.Vector3(), crown = new THREE.Vector3();
function groundShadow() {
  const jump = part('Root').position.y, { x, z } = part('Hips').quaternion, upright = 1 - 2 * (x * x + z * z); // upright: 1=立っている, -1=逆立ち
  const ankles = ['L', 'R'].map((s) => part(`Foot_${s}`).getWorldPosition(new THREE.Vector3())), feet = Math.min(...ankles.map((a) => a.y)) - jump - JOINTS.Foot_L[2];
  contact.material.opacity = Math.max(0.2, 1 - 9 * jump) * (1 - THREE.MathUtils.smoothstep(feet, 0.02, 0.06)); // 跳んでいる間は薄くし、両足が床を離れて転がる間は消す
  contact.position.z = ((ankles[0].z + ankles[1].z) / 2) * (1 - THREE.MathUtils.smoothstep(upright, 0.95, 0.999)); // かがんで足が後ろへずれたら、影もついていく
  under.material.opacity = 1 - THREE.MathUtils.smoothstep(upright, 0.3, 0.9);
  part('Hips').localToWorld(hip.set(0, 0.05, -0.18)); part('Head').localToWorld(crown.set(0, 0.17, 0));
  under.position.z = THREE.MathUtils.lerp(hip.z, crown.z, THREE.MathUtils.smoothstep(hip.y - crown.y, -0.4, 0.25)); // 床に近いほうの下へ
  under.updateMatrixWorld(); contact.updateMatrixWorld();
  for (const g of glows) g.intensity = 1 - under.material.opacity; // 足もとの照り返しは、床に近づいた頭や背中には当てない
}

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

// 単一HTML版は詰めたモデルを埋め込み(MODEL)、Web公開版は隣のファイルを読み込む(MODEL_URL)
async function modelBytes() {
  let packed;
  if (window.MODEL) {
    packed = new Blob([Uint8Array.from(atob(window.MODEL), (c) => c.charCodeAt(0))]).stream();
    delete window.MODEL;
  } else {
    const small = typeof DecompressionStream !== 'undefined', url = small ? window.MODEL_URL : 'jolly.glb'; // 展開できない古いブラウザには、詰めていないGLBを渡す
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url}: ${response.status}`);
    if (!small) return response.arrayBuffer();
    let got = 0;
    packed = response.body.pipeThrough(new TransformStream({
      transform(chunk, to) {
        got += chunk.length;
        $('#loading').textContent = `モデルを読み込んでいます ${Math.min(100, Math.round((100 * got) / window.MODEL_SIZE))}%`;
        to.enqueue(chunk);
      },
    }));
  }
  return unpack(await new Response(packed.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}
const gltf = await modelBytes().then((b) => new GLTFLoader().parseAsync(b, '')).catch((e) => {
  $('#loading').textContent = 'モデルを読み込めませんでした。ページを再読み込みしてください';
  throw e;
});
const model = gltf.scene;
const part = (n) => model.getObjectByName(n);
const fur = [part('Fur'), part('Fur_Under')], body = part('Body'), skin = part('Face_Skin'), face = part('Face_Features'), blush = part('Face_Blush');
model.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.receiveShadow = true; } });
// 毛先の透けを、並べ替えの要らないアンチエイリアスの網点で出す。画面のアルファは書き換えない(ページの下地が透けてしまう)
if (fur[0]) Object.assign(fur[0].material, { alphaToCoverage: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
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
// 輪郭のうぶ毛の色。そのままだと赤みが強く浮くので、正本のふちに合わせて白っぽく寄せる [陰の側, 明るい側]
const RIM = [[0.89, 0.95, 1.03], [0.97, 1.015, 1.07]];
const RIM_TOP = [0.79, 0.82, 0.92], RIM_FOOT = [0.84, 0.82, 0.83]; // 頭のてっぺんと足では、いちばん外側だけさらに落とす
const CAST = [1.05, 0.957, 0.87]; // 上げた腕が体に落とす影の色。部屋の光だけだと青灰色になるので、毛の中で跳ね返った光の黄みを足す
const crease = { gapMap: { value: gapMap }, toRest: { value: new THREE.Matrix4() }, crease: { value: CREASE.map((c) => new THREE.Color(...c)) }, lifted: { value: new THREE.Vector2() }, rim: { value: [...RIM, RIM_TOP, RIM_FOOT].map((c) => new THREE.Color(...c)) }, castTint: { value: new THREE.Color(...CAST) } };
const chest = body.skeleton.bones.findIndex((b) => b.name === 'Chest'), restChest = body.skeleton.boneInverses[chest].clone().invert();
// 設定シートはどの向きもほぼ同じ明るさで写っている。正面に当てはめた光のままだと左右で明るさが変わるので、見る向きに応じて露出を補う [向き, 倍率]
const EXPOSURE = [[-180, 0.97], [-90, 1.13], [-30, 1.13], [0, 1], [30, 0.95], [90, 0.885], [180, 0.97]];
function exposure({ position: { x, z } }) {
  const a = THREE.MathUtils.radToDeg(Math.atan2(x, z)), i = Math.max(1, EXPOSURE.findIndex(([b]) => a <= b)), [[a0, e0], [a1, e1]] = [EXPOSURE[i - 1], EXPOSURE[i]];
  return THREE.MathUtils.lerp(e0, e1, THREE.MathUtils.smoothstep(a, a0, a1));
}
scene.onBeforeRender = (_, __, cam) => {
  crease.toRest.value.copy(body.skeleton.bones[chest].matrixWorld).invert().premultiply(restChest).multiply(cam.matrixWorld);
  renderer.toneMappingExposure = exposure(cam);
  crease.lifted.value.set(lift('L'), lift('R'));
  groundShadow();
  face.morphTargetInfluences.forEach((v, i) => { blush.morphTargetInfluences[i] = v; });
};
// 腕を下ろした姿勢から、体に対してどれだけ回したか(0=下ろしている, 1=上げている)
const turn = new THREE.Matrix4(), turned = new THREE.Quaternion();
function lift(side) {
  const { bones, boneInverses } = body.skeleton, i = bones.findIndex((b) => b.name === `Arm_${side}`);
  turn.copy(bones[chest].matrixWorld).invert().premultiply(restChest).multiply(bones[i].matrixWorld).multiply(boneInverses[i]);
  return THREE.MathUtils.smoothstep(2 * Math.acos(Math.min(1, Math.abs(turned.setFromRotationMatrix(turn).w))), 0.15, 0.7);
}
const armBones = body.skeleton.bones.map((b) => (/Arm|Hand/.test(b.name) ? 1 : 0));
function shadeCrease(shader) {
  Object.assign(shader.uniforms, crease);
  // 腕を深く曲げると、折り目で地肌が毛より手前に出る。地肌の奥行きだけを少し後ろへずらし、近くの毛に必ず隠れるようにする
  if (this === body.material) shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
vec4 behind = projectionMatrix * vec4(mvPosition.xyz + normalize(mvPosition.xyz) * 0.015, 1.0);
gl_Position.z = behind.z / behind.w * gl_Position.w;`);
  shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
varying float vArm;
const float ARM[${armBones.length}] = float[](${armBones.map((t) => t.toFixed(1))});`)
    .replace('#include <skinnormal_vertex>', `#include <skinnormal_vertex>
vArm = skinWeight.x * ARM[int(skinIndex.x)] + skinWeight.y * ARM[int(skinIndex.y)] + skinWeight.z * ARM[int(skinIndex.z)] + skinWeight.w * ARM[int(skinIndex.w)];`);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying float vArm;
uniform sampler3D gapMap; uniform mat4 toRest; uniform vec3 crease[6]; uniform vec2 lifted; uniform vec3 rim[4]; uniform vec3 castTint;
float castShade = 0.0;`)
    .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getShadow( directionalShadowMap', 'castBy( UNROLLED_LOOP_INDEX, directLight.direction, geometryNormal, getShadow( directionalShadowMap').replace('vDirectionalShadowCoord[ i ] ) : 1.0;', 'vDirectionalShadowCoord[ i ] ) ) : 1.0;'))
    .replace('#include <lights_pars_begin>', `#include <lights_pars_begin>
float castBy(int i, vec3 l, vec3 n, float lit) { if (i == 0) castShade = (1.0 - lit) * smoothstep(0.0, 0.3, dot(l, n)); return lit; }`)
    .replace('#include <opaque_fragment>', `vec3 rest = (toRest * vec4(normal * 0.01 - vViewPosition, 1.0)).xyz;
float near = vArm * (1.0 - smoothstep(0.0, 0.05, texture(gapMap, (rest - vec3(${LOW})) / ${SPAN.toFixed(2)}).r));
int arm = rest.x > 0.0 ? 0 : 3;
near *= smoothstep(-0.12, -0.02, rest.z); // 背中側から見える脇は、照り返しのないやわらかい陰だけにする
vec3 tint = mix(mix(crease[arm], crease[arm + 1], smoothstep(0.26, 0.38, rest.y)), crease[arm + 2], smoothstep(0.38, 0.48, rest.y));
outgoingLight *= mix(vec3(1.0), mix(tint, mix(min(tint, 1.0), vec3(1.0), 0.6), rest.x > 0.0 ? lifted.x : lifted.y), near); // 正本に合わせた明暗は腕を下ろした姿のもの。上げたら肩の明るさは消し、わきの陰は薄める
outgoingLight *= mix(vec3(1.0), castTint, castShade * max(lifted.x, lifted.y) * (1.0 - vArm) * smoothstep(0.2, 0.3, rest.y));
vec3 edge = mix(rim[0], rim[1], smoothstep(0.5, 0.85, luminance(outgoingLight)));
edge = mix(edge, vec3(0.95, 0.96, 0.95), vArm * (rest.x > 0.0 ? lifted.x : lifted.y)); // 上げた腕の下側のふちが青白く浮かないようにする
float facing = dot(normal, normalize(vViewPosition));
outgoingLight *= mix(edge, vec3(1.0), smoothstep(0.0, 0.5, facing));
outgoingLight *= mix(mix(vec3(1.0), rim[2], smoothstep(0.84, 0.94, rest.y)) * mix(rim[3], vec3(1.0), smoothstep(0.08, 0.16, rest.y)), vec3(1.0), smoothstep(0.0, 0.35, facing));
#include <opaque_fragment>`);
}
for (const o of [body, ...fur]) o.traverse((m) => { for (const t of m.isMesh ? [m.material].flat() : []) t.onBeforeCompile = shadeCrease; });
body.material.customProgramCacheKey = () => 'body'; // 同じ関数でも地肌だけ中身が違うので、毛と使い回さない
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
const MOVES = { 静止: null, 待機: 'Idle', あいさつ: 'Wave', 歩く: 'Walk', 走る: 'Run', ジャンプ: 'Jump', 前転: 'Roll', 旗を持つ: 'HoldFlag', 謎ダンス: 'Dance' };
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
