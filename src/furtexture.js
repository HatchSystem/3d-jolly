// 下毛の模様。1タイルに 64x64 本の毛を並べ、アルファに「その画素での毛の高さ」を入れる。
// 層ごとにアルファのしきい値を上げていくと、毛が先細りになり、短い毛から順に消える。
export const FUR_TILE = 0.1; // タイル1枚が覆う大きさ(身長=1)

export function furTexture(size = 512, cells = 64) {
  let seed = 77;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const c = size / cells, R = c * 0.74, hair = [];
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) hair.push([(i + 0.5 + (rnd() - 0.5) * 0.8) * c, (j + 0.5 + (rnd() - 0.5) * 0.8) * c, 0.55 + 0.45 * rnd(), 0.93 + 0.07 * rnd()]);
  const data = new Uint8Array(size * size * 2), wrap = (d) => d - size * Math.round(d / size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const cx = Math.floor(x / c), cy = Math.floor(y / c);
    let best = 0, shade = 0.93;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const h = hair[((cy + dj + cells) % cells) * cells + ((cx + di + cells) % cells)];
      const a = h[2] * (1 - (Math.hypot(wrap(x + 0.5 - h[0]), wrap(y + 0.5 - h[1])) / R) ** 2);
      if (a > best) { best = a; shade = h[3]; }
    }
    data[(y * size + x) * 2] = Math.round(shade * 255);
    data[(y * size + x) * 2 + 1] = Math.round(Math.min(1, best * 1.25) * 255);
  }
  return { width: size, height: size, data }; // グレー+アルファ
}
