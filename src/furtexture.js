// 下毛の模様。先のすぼまった縦長の毛束を重ね、その中に細い毛を並べる。アルファに「その画素での毛の高さ」を入れる。
// 層ごとにアルファのしきい値を上げていくと、毛束の芯と毛先だけが上の層に残り、束と束のあいだは低く暗い谷になる。
export const FUR_TILE = 0.1; // タイル1枚が覆う大きさ(身長=1)。縦(V)が毛流れの向きで、V の小さいほうが毛先

const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

export function furTexture(size = 512) {
  const rnd = random(77);
  // nx × ny 個の束を少しずつずらして並べる。どの画素でも、いちばん高い束が見える
  const layer = (nx, ny, wide, long, low) => {
    const cw = size / nx, ch = size / ny, items = Array.from({ length: nx * ny }, (_, k) => [((k % nx) + 0.5 + (rnd() - 0.5) * 0.9) * cw, (Math.floor(k / nx) + 0.5 + (rnd() - 0.5) * 0.9) * ch, lerp(low, 1, rnd()), rnd()]);
    const reach = Math.ceil(long), side = Math.ceil(wide), wrap = (d) => d - size * Math.round(d / size);
    return (x, y) => {
      const cx = Math.floor(x / cw), cy = Math.floor(y / ch);
      let best = 0, tone = 0.5;
      for (let j = -reach; j <= reach; j++) for (let i = -side; i <= side; i++) {
        const t = items[((cy + j + ny) % ny) * nx + ((cx + i + nx) % nx)], s = wrap(y - t[1]) / (long * ch) + 0.5; // s: 毛先0 → 根元1
        if (s <= 0 || s >= 1) continue;
        const u = wrap(x - t[0]) / (wide * cw * 1.45 * s ** 0.55 * (1 - s) ** 0.3), h = t[2] * (1 - 0.55 * s) * (1 - u * u);
        if (h > best) { best = h; tone = t[3]; }
      }
      return [best, tone];
    };
  };
  const lock = layer(27, 10, 0.75, 1.7, 0.7), hair = layer(72, 22, 0.85, 1.8, 0.6);
  const data = new Uint8Array(size * size * 2);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [a, ta] = lock(x + 0.5, y + 0.5), [b, tb] = hair(x + 0.5, y + 0.5), k = (y * size + x) * 2;
    data[k] = Math.round(255 * clamp(lerp(0.96, 1, Math.min(1, a * 1.5)) * lerp(0.98, 1.01, ta) * lerp(0.97, 1, tb)));
    data[k + 1] = Math.round(255 * clamp((0.42 + 0.8 * a) * (0.4 + 0.78 * b)));
  }
  return { width: size, height: size, data }; // グレー+アルファ
}

// 顔の肌のきめ。細かな起毛と、ゆるいむらを重ねる。なめらかすぎる面は、反射がなくても樹脂のように光って見える
const NAP = [[0.8, 0.014], [2.2, 0.003], [6, 0.0015]]; // [ぼかしの幅(画素), 濃淡の強さ]
export const NAP_MEAN = 0.95; // 平均の明るさ(リニア)。肌の色のほうで、この分を割り戻す
export function suedeTexture(size = 1024) {
  const rnd = random(5), sum = new Float32Array(size * size);
  for (const [width, strength] of NAP) {
    let a = Float32Array.from(sum, () => rnd() - 0.5);
    const reach = Math.ceil(width * 2.5), kernel = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-((i - reach) ** 2) / (2 * width * width)));
    for (const along of [true, false]) {
      const b = new Float32Array(size * size);
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) for (let i = -reach; i <= reach; i++) {
        b[y * size + x] += kernel[i + reach] * (along ? a[y * size + ((x + i + size) % size)] : a[((y + i + size) % size) * size + x]);
      }
      a = b;
    }
    const spread = Math.sqrt(a.reduce((s, t) => s + t * t, 0) / a.length);
    a.forEach((t, k) => (sum[k] += (strength * t) / spread));
  }
  const data = new Uint8Array(size * size * 3), base = 1.055 * NAP_MEAN ** (1 / 2.4) - 0.055;
  sum.forEach((t, k) => data.fill(Math.round(255 * clamp(base * (1 + t))), k * 3, k * 3 + 3));
  return { width: size, height: size, data };
}

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v) => Math.min(1, Math.max(0, v));
