# Jolly 3Dモデル

ビューア: https://hatchsystem.github.io/3d-jolly/

正本画像の輪郭を実測し、three.js で立体化したキャラクターです。身長 1.0、足もとが原点、正面は +Z です。

| ファイル | 用途 |
| --- | --- |
| `dist/jolly.glb` | 完全版。細かい下毛の層に、極細の上毛を約25万本植えたもの（約93万三角形） |
| `dist/jolly-lite.glb` | 軽量版。毛なし（約12万三角形）。ゲームやWeb、ARなど |
| `dist/flag.glb` | 小道具の旗 |
| `dist/viewer.html` | ダブルクリックで開くビューア（完全版を内蔵、約10MB）。作り直せるのでリポジトリには含めていません。`npm install` のあと `npm run viewer` で作れます |

キャラクターのGLBには、どれも同じものが入っています。

- ボーン15本: `Root / Hips / Spine / Chest / Head`、左右の `Arm / ForeArm / Hand / Leg / Foot`
- 表情モーフ（`Face_Features`）: `Smile BigGrin Serious Surprised Shy Thinking SlightlySad Sad Cry Sleepy Wink Blink`（すべて0で基本の顔）。ほほの赤み（`Face_Blush`）にも同じ名前のモーフがあり、同じ値を入れると照れる・まじめ・笑顔などで赤みが増します
- アニメーション: `Idle Wave Walk Run Jump Roll HoldFlag Dance Blink`（`Roll` はその場で回る前転。`Dance` は約1.8秒で繰り返す「謎ダンス」。音楽は含みません）
- 身ぶり: `PoseSurprised PoseShy PoseThinking PoseSlightlySad PoseSad`（手をほほや口元に添える、頭を傾けるなど。同じ名前の表情モーフと組み合わせて使います）
- 毛と肌の色は頂点カラー、目・口・旗は小さな色見本のテクスチャです。顔の肌には、スエードのような細かなきめのテクスチャ（GLBに内蔵）を重ねています。本体には、テクスチャを描き足すためのUVも付いています。
- 完全版の下毛（`Fur_Under`）だけ、毛の模様のテクスチャ（GLBに内蔵）を使います。8枚の層を、層ごとに違うアルファのしきい値で抜いて毛を表しています。

## 作り直す

```
npm install
npm run build
npm start      # http://localhost:5178
```

形は `src/shape.js`、毛は `src/model.js`、場所ごとの色の濃淡は `src/tone.js`、表情は `src/face.js`、ボーンと動きは `src/rig.js`、旗は `src/props.js`、下毛の模様は `src/furtexture.js` で調整できます。

光と、腕が体に触れるところの陰は、ビューア（`src/viewer.js`）だけの設定です。GLBには入らないので、ほかのソフトではそのソフトの光で見えます。

## 公開ページ

`main` にプッシュすると、GitHub Actions が `npm run site` でビューアを作り、GitHub Pages に公開します。

ビューアには、`jolly.glb` を約7MBに詰めたもの（`site/jolly.bin`）を渡し、ブラウザの中でGLBに戻します。詰めるのは `scripts/pack.mjs`、戻すのは `src/unpack.js` です。位置は身長の約6万分の1に丸めるので、見た目は変わりません。

プルリクエストは受け付けていません。

## ライセンス

[MIT](LICENSE)
