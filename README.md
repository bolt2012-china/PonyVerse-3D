<div align="center">

# 🦄 PonyVerse 3D · 小马捏捏乐

### **「你是什么马？——小马捏捏乐」**

*零门槛 3D 小马捏脸工坊 · 真人照片一键变小马 · 视口直接拽头发 · 一键生成带二维码分享海报*

[![Online Demo](https://img.shields.io/badge/✨_在线开捏-GitHub_Pages-ff4d94?style=for-the-badge)](https://bolt2012-china.github.io/PonyVerse-3D/)
[![Three.js](https://img.shields.io/badge/Three.js-r170-6b5bff?style=for-the-badge&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![MediaPipe](https://img.shields.io/badge/MediaPipe-Vision-00c2a8?style=for-the-badge&logo=google&logoColor=white)](https://developers.google.com/mediapipe)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.6-3178c6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-ffbe0b?style=for-the-badge)](./LICENSE)

<br />

<img src="./docs/studio-preview.png" alt="小马捏捏工坊界面预览" width="92%" />

</div>

---

## 🌟 这是什么？

**PonyVerse 3D（小马捏捏乐）** 是一个运行在浏览器里的 **2.5D 赛璐璐风格 3D 小马角色捏脸与换装工坊**。无需安装任何软件，打开网页就能：

- 📸 **传一张照片，测测你是什么马**：端侧人脸特征点 + 语义分割自动提取发色、肤色、瞳色、刘海走向、眼镜与围巾配饰，把三次元照片变成专属小马。
- 💇 **3D 视口直接上手薅头发**：每一缕鬃毛和尾巴都是独立的 3D 样条曲线——点选单缕、拖粉色发根整缕平移、按 `R` 绕根部旋转、按 `Ctrl+D` 复制发缕，还能从 **10 种散件模板**（呆毛、丸子、卷发、齐刘海、外翘碎发等）自由加发。
- 👀 **眼部 × 嘴部表情自由拼配**：8 种眼神 × 9 种嘴型 + 脸红开关，组合出几十种鲜活神态。
- ✨ **一键出圈分享海报**：随时导出 2:3 高清立绘海报，自动配好角色专属色卡与当前网址二维码，长按或保存即可发朋友圈/小红书。

---

## 🎨 核心亮点

<table>
<tr>
<td width="55%" valign="top">

### 1. 照片变小马（端侧实时推理，不上传服务器）
- 基于 **MediaPipe Face Landmarker（478 点）+ Selfie Multiclass Segmentation** 在浏览器本地完成识别，照片不出本机。
- 自动分析：
  - **发色三色阶**（主色 / 挑染 1 / 挑染 2）与 **虹膜双色渐变**
  - **发型结构**：长短、蓬松度、卷曲度、中分 / 斜刘海 / 齐刘海走向，自动把刘海与发长贴合到照片比例
  - **五官神韵**：眼型圆扁、眼尾上挑/下垂、笑意嘴角、镜框与帽子/围巾配饰
- 用原图色调自动绘制一枚专属 **可爱标志（Cutie Mark）**。

### 2. 11 款整头发型 + 10 种散件自由拼搭
- **经典角色与潮流发型模板**：直发齐刘海、短碎发、蓬蓬卷、大波浪、侧披长发、低马尾、**姬发（樱花妹齐刘海）**、**中分**、**双马尾**、**丸子头**、**高层次狼尾（Wolf Cut）**。
- **散件加发**：长发、齐刘海、碎刘海、鬓发、外翘碎发、卷发、马尾、丸子、呆毛、自由发缕，支持一键**左右对称添加**。
- **单缕精修**：只显示当前选中发缕的控制点，视野干净不挡脸；支持粗细、卷度、挑染宽度实时调节。

</td>
<td width="45%" valign="top" align="center">

<img src="./docs/poster-preview.png" alt="一键生成带二维码分享海报" width="96%" />

*▲ 一键生成 2:3 分享海报（含角色名、种族发型、主题色卡与网页二维码）*

</td>
</tr>
</table>

### 3. 六大种族 × 五种体型 × 精细五官
- **种族**：陆马、飞马（可调羽翼张合）、独角兽（可调角长与魔法发光）、天角兽、夜骐（蝠翼 + 绒耳 + 竖瞳）、麒麟。
- **体型**：标准、幼驹、高挑、壮实、公主，支持身高、胖瘦、腿长、头身比、嘴套圆方无级调节。
- **6 款辨识度眼型**：圆眼（紫悦）、猫眼（珍奇蓝眼影）、垂眼（柔柔）、半眯（云宝）、方圆眼（苹果嘉儿雀斑）、竖瞳（夜骐），支持双点 / 星星 / 爱心 / 单点高光与视口内直接拖动视线。
- **分区表情组合**：
  - **眼睛（8 种）**：正常、笑眼、眯眼、眨眼、半眯、睁大、委屈、瞪眼
  - **嘴巴（9 种）**：微笑、抿嘴、咧嘴、张嘴笑、吐舌、坏笑、O 型、撇嘴、不满

### 4. 可爱标志贴花 & 换装工坊 & GLB 导出
- 内置 8 款图案，也支持上传任意透明 PNG 作为可爱标志，在 3D 臀部表面直接拖动位置、缩放与旋转，支持单侧/双侧贴花。
- 头部、眼镜、颈部、腿部四槽位配饰（皇冠、蝴蝶结、巫师帽、圆框眼镜、星星墨镜、围巾、条纹袜、金蹄靴等），尺寸与颜色均可单独调整。
- 支持导出透明背景 PNG、**分享海报 PNG**、标准 **`.glb` 3D 模型**（可放进 Blender / Unity / Three.js），以及 JSON 存档读写。

---

## 🕹️ 快捷键与交互速览

| 模式 / 按键 | 作用 |
| :--- | :--- |
| **鼠标左键拖动 / 右键拖动 / 滚轮** | 旋转镜头 / 平移镜头 / 缩放 |
| **顶部「鬃毛」模式 → 点击任意一缕头发** | 选中该缕并显示其样条控制点（粉色为发根） |
| **拖动粉色发根** | 整缕头发平移 |
| **`G` / `R`（鬃毛模式下）** | 切换「移动控制点」与「绕发根旋转整缕」 |
| **`Ctrl + D`（鬃毛模式下）** | 复制当前选中的一缕头发 |
| **顶部「眼睛」模式 → 在眼睛上拖动** | 眼球视线跟随鼠标转动 |
| **顶部「标志」模式 → 在臀部拖动** | 直接在马身曲面上挪动可爱标志位置 |
| **`Ctrl + Z` / `Ctrl + Y`** | 撤销 / 重做（最多 40 步历史栈） |

---

## 🚀 本地运行与构建

环境要求：**Node.js >= 18**。

```bash
# 1. 克隆仓库
git clone https://github.com/bolt2012-china/PonyVerse-3D.git
cd PonyVerse-3D

# 2. 安装依赖
npm install

# 3. 启动本地开发服务器
npm run dev

# 4. 构建生产版本（输出至 dist/）
npm run build
```

仓库已内置 `.github/workflows/deploy.yml`，推送到 `main` 分支后会自动构建并发布到 **GitHub Pages**（需要在仓库 `Settings → Pages → Build and deployment` 中把 Source 设为 **GitHub Actions**）。

---

## 🗂️ 目录结构

```text
PonyVerse-3D/
├── index.html                        # 工坊主界面与分享海报弹窗
├── src/
│   ├── main.ts                       # 应用入口、UI 绑定、历史栈与分享流程
│   ├── style.css                     # 柔和粉紫主题样式
│   ├── core/
│   │   ├── SceneManager.ts           # Three.js 场景、卡通渲染、彩色描边与立绘离屏渲染
│   │   ├── PonyMeshBuilder.ts        # 程序化小马身体、翅膀、角、嘴型与腮红网格构建
│   │   ├── SplineHairSystem.ts       # Bishop 架样条管状发缕、齐切封口与飘动物理
│   │   ├── EyeSystem.ts              # 2D Canvas 实时绘制 6 种眼型、高光、眼皮与眼神表情
│   │   ├── CutieMarkSystem.ts        # 臀部曲面贴花投影与自定义图片上传
│   │   └── DirectEditController.ts   # 视口内直接编辑（发缕平移/旋转、视线拖拽、贴花拖拽）
│   ├── data/
│   │   ├── mlpLorePresets.ts         # 8 位角色预设、11 款发型与 6 款尾型样条数据
│   │   └── strandTemplates.ts        # 10 种散件加发模板与左右镜像工具
│   ├── services/
│   │   ├── CharacterPonifier.ts      # 照片 → 小马转换管线（色彩聚类 + 五官比例映射）
│   │   ├── FaceLandmarkService.ts    # MediaPipe 478 点人脸特征检测封装
│   │   ├── PortraitSegmentationService.ts # MediaPipe 人像语义分割（头发/皮肤/衣物/配饰）
│   │   ├── SharePoster.ts            # 2:3 分享海报与网址二维码合成
│   │   └── Hunyuan3DService.ts       # 可选本地 Hunyuan3D 接口对接
│   ├── types/
│   │   └── pony.ts                   # 角色、发缕、眼型、表情与配饰类型定义
│   └── utils/
│       └── exporters.ts              # PNG、GLB 与 JSON 存档导入导出
└── .github/workflows/deploy.yml      # GitHub Pages 自动部署流水线
```

---

## 📜 开源许可与致谢

本项目代码基于 **[MIT License](./LICENSE)** 开源。

用到的开源依赖（均为宽松开源许可）：
- [Three.js](https://github.com/mrdoob/three.js) — MIT License
- [@mediapipe/tasks-vision](https://github.com/google-ai-edge/mediapipe) — Apache-2.0 License
- [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) — MIT License
