<div align="center">

# PonyVerse 3D · 小马捏捏乐

**你是什么马？——小马捏捏乐**

浏览器里捏一匹 3D 小马。可以手搓，也可以丢一张正脸照（真人、动漫都行）自动生成。

[在线打开](https://bolt2012-china.github.io/PonyVerse-3D/) · [MIT](./LICENSE)

[![Pages](https://img.shields.io/badge/GitHub_Pages-在线-ff4d94?style=flat-square)](https://bolt2012-china.github.io/PonyVerse-3D/)
[![Three.js](https://img.shields.io/badge/Three.js-r170-6b5bff?style=flat-square)](https://threejs.org/)
[![MediaPipe](https://img.shields.io/badge/MediaPipe-Vision-00c2a8?style=flat-square)](https://developers.google.com/mediapipe)

<br />

<img src="./docs/hero-pony.png" alt="紫悦立绘" width="78%" />

</div>

---

## 界面

<img src="./docs/studio-preview.png" alt="工作室界面" width="100%" />

左边是 3D 视口，下面分区：生成、形象、五官、发型、装扮、导出。手机上也是这一套，视口在上、面板在下。

## 能做什么

### 照片变小马

选一张正脸照（最多 4 张，侧面/背面一起选更好认马尾、丸子）。照片只在你自己的浏览器里处理，不上传。

- 真人：MediaPipe 关键点 + 人像分割，读发色、肤色、瞳色（虹膜和眼白对比）、刘海和长短
- 动漫：另走检测路径，能认出常见双马尾等
- 生成完还能接着手改

<img src="./docs/ponify-example.jpg" alt="照片变小马示例：初音 → 双马尾小马" width="100%" />

<sub>左：原图 · 中：生成后的脸 · 右：全身。发色、双马尾和瞳色是从这张图里读出来的。</sub>

### 手搓造型

| 部分 | 内容 |
| :--- | :--- |
| 身体 | 陆马 / 飞马 / 独角兽 / 天角兽 / 夜骐，体型滑条，8 个动画角色预设 |
| 发型 | 11 套鬃毛 + 6 套尾巴；整片合成曲面，不是一根根管子飘在头上 |
| 发缕 | 点选、拖发根、旋转、复制；粗细 / 卷度 / 挑染可调 |
| 眼睛 | 6 种眼型、表情和嘴巴分开选，可混搭 |
| 配饰 | 头饰、眼镜、颈饰、袜靴；位置可平移、旋转 |
| 标志 | 预设或自己传图，直接在马身上拖 |

### 导出

透明底 PNG、带网页二维码的竖版海报、`.glb`（本站导出的导回来还能继续改）、JSON 存档。

<table>
<tr>
<td width="42%" valign="top" align="center">

<img src="./docs/poster-preview.jpg" alt="分享海报" width="92%" />

<sub>分享海报，底部有二维码</sub>

</td>
<td width="58%" valign="top" align="center">

<img src="./docs/manes-gallery.jpg" alt="11 种发型" width="70%" />

<sub>11 种鬃毛模板</sub>

</td>
</tr>
</table>

## 角色一览

<img src="./docs/characters-gallery.jpg" alt="八个角色预设" width="100%" />

紫悦、云宝、碧琪、珍奇、柔柔、苹果嘉儿、宇宙公主、夜卫。

## 操作

| 操作 | 说明 |
| :--- | :--- |
| 拖动 / 右键 / 滚轮 | 旋转 / 平移 / 缩放 |
| 「鬃毛」模式点一缕 | 只显示这缕的控制点；粉球是发根 |
| 拖粉球 / `R` / `Ctrl+D` | 平移 / 绕根旋转 / 复制 |
| 「眼睛」模式拖眼睛 | 视线跟着走 |
| 「标志」「配饰」模式 | 在身上拖位置、转角度 |
| `Ctrl+Z` / `Ctrl+Y` | 撤销 / 重做 |

## 本地运行

需要 Node.js 18+。首次 `dev` / `build` 会自动拉取 MediaPipe 模型到 `public/`（已写进 `.gitignore`）。

```bash
git clone https://github.com/bolt2012-china/PonyVerse-3D.git
cd PonyVerse-3D
npm install
npm run dev
```

```bash
npm run build   # 输出在 dist/
```

推到 `main` 后，GitHub Actions 会部署到 Pages。

## 代码结构

```text
src/
├── main.ts                      # 入口、面板、撤销、分享
├── style.css
├── core/
│   ├── SceneManager.ts          # 场景、卡通明暗、描边、立绘
│   ├── PonyMeshBuilder.ts       # 身体 / 翅膀 / 角 / 嘴
│   ├── HairMass.ts              # 发束合成曲面（SDF + surface nets）
│   ├── hairMass.worker.ts       # 精细头发后台计算
│   ├── SplineHairSystem.ts      # 发缕编辑、草稿预览、飘动
│   ├── SdfSculpt.ts             # 身体 / 头发共用的网格化
│   ├── EyeSystem.ts             # Canvas 眼型与表情
│   ├── CutieMarkSystem.ts
│   └── DirectEditController.ts  # 视口拖拽
├── data/
│   ├── mlpLorePresets.ts        # 角色、发型、尾巴
│   ├── strandTemplates.ts       # 单缕加发
│   └── studioPalettes.ts        # 随机配色
├── services/
│   ├── CharacterPonifier.ts     # 照片 → 小马
│   ├── AnimeFaceDetector.ts     # 动漫脸检测
│   ├── AnimeFaceReader.ts
│   ├── HairSilhouette.ts        # 多视角头发轮廓
│   ├── FaceLandmarkService.ts
│   ├── PortraitSegmentationService.ts
│   ├── SharePoster.ts
│   └── Hunyuan3DService.ts      # 可选本地接口
├── types/pony.ts
└── utils/exporters.ts           # PNG / GLB / JSON
```

## 开源许可

[MIT](./LICENSE)。用到了 [Three.js](https://github.com/mrdoob/three.js)（MIT）、[@mediapipe/tasks-vision](https://github.com/google-ai-edge/mediapipe)（Apache-2.0）、[lbpcascade_animeface](https://github.com/nagadomi/lbpcascade_animeface)（相关许可证见上游）和 [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator)（MIT）。
