<div align="center">

# PonyVerse 3D · 小马捏捏乐

**你是什么马？——小马捏捏乐**

一个在浏览器里捏 3D 小马的网页小工具。可以手捏，也可以传一张真人或二次元正脸照自动生成。

[![在线打开](https://img.shields.io/badge/在线体验-GitHub_Pages-ff4d94?style=flat-square)](https://bolt2012-china.github.io/PonyVerse-3D/)
[![Three.js](https://img.shields.io/badge/Three.js-r170-6b5bff?style=flat-square)](https://threejs.org/)
[![MediaPipe](https://img.shields.io/badge/MediaPipe-Vision-00c2a8?style=flat-square)](https://developers.google.com/mediapipe)
[![License: MIT](https://img.shields.io/badge/License-MIT-ffbe0b?style=flat-square)](./LICENSE)

<br />

<img src="./docs/studio-preview.png" alt="界面预览" width="90%" />

</div>

---

## 能做什么

<table>
<tr>
<td width="55%" valign="top">

**照片变小马**
上传一张正脸图，本地跑 MediaPipe 的人脸关键点（478 点）和人像分割，照片不会上传到任何服务器。程序会从头发像素里取出主色和两档挑染，按头发区域的宽高、边缘纹理和额前覆盖情况挑一套接近的发型（比如中分、斜刘海、齐刘海、长直发或卷发），再顺带识别肤色、瞳色、眼镜和围巾，最后用照片里的颜色画一枚可爱标志。自动生成完不满意的地方可以继续手调。

**按缕调头发**
内置 11 套发型模板（直发齐刘海、短碎发、蓬蓬卷、大波浪、侧披长发、低马尾、姬发、中分、双马尾、丸子头、狼尾）。每一缕头发都是一条独立的 3D 样条管：点哪缕就只显示哪缕的控制点，拖粉色发根可以整缕挪位置，按 `R` 绕根部转角度，按 `Ctrl + D` 复制当前这缕。想自己加头发的话，可以从长发、齐刘海、碎刘海、鬓发、外翘碎发、卷发、马尾、丸子、呆毛里选一种直接往头上加，勾选「对称」会左右各加一缕。

**眼睛和嘴巴分开选**
6 种基础眼型（圆眼、猫眼、垂眼、半眯、方圆眼、竖瞳），4 种高光。表情拆成了眼睛（正常、笑眼、眯眼、眨眼、半眯、睁大、委屈、瞪眼）和嘴巴（微笑、抿嘴、咧嘴、张嘴笑、吐舌、坏笑、O 型、撇嘴、不满）两组，可以随便混搭，外加一个脸红开关。

**标志、配饰和导出**
臀部的可爱标志能换预设图案，也能自己传图片上去，直接在马身上拖动改位置。头饰、眼镜、颈饰、袜靴四个槽位各自能调大小和颜色。捏好之后可以存透明底 PNG、导出带网址二维码的 2:3 竖版海报、导出 `.glb` 模型，或者存成 JSON 以后接着改。

</td>
<td width="45%" valign="top" align="center">

<img src="./docs/poster-preview.png" alt="分享海报预览" width="94%" />

<br />
<sub>点顶部「分享」生成的竖版海报，底部自带当前网页二维码</sub>

</td>
</tr>
</table>

## 操作说明

| 操作 | 说明 |
| :--- | :--- |
| 左键拖动 / 右键拖动 / 滚轮 | 旋转 / 平移 / 缩放镜头 |
| 切到「鬃毛」模式，点一缕头发 | 选中这缕头发并显示控制点，粉色球是发根 |
| 拖粉色发根 | 整缕头发平移 |
| `G` / `R`（鬃毛模式） | 在「移动控制点」和「绕发根旋转整缕」之间切换 |
| `Ctrl + D`（鬃毛模式） | 复制当前选中的这缕头发 |
| 切到「眼睛」模式，在眼睛上拖动 | 让视线跟着鼠标走 |
| 切到「标志」模式，在臀部拖动 | 挪动可爱标志的位置 |
| `Ctrl + Z` / `Ctrl + Y` | 撤销 / 重做 |

## 本地运行

需要 Node.js 18 或更高版本。

```bash
git clone https://github.com/bolt2012-china/PonyVerse-3D.git
cd PonyVerse-3D
npm install
npm run dev
```

打包静态文件：

```bash
npm run build
```

生成的文件在 `dist/` 下。仓库里带了 `.github/workflows/deploy.yml`，推到 `main` 分支会自动部署到 GitHub Pages。

## 代码结构

```text
src/
├── main.ts                                 # 入口、面板事件、撤销栈、分享弹窗
├── style.css                               # 界面样式
├── core/
│   ├── SceneManager.ts                     # Three.js 场景、卡通明暗、描边、离屏立绘渲染
│   ├── PonyMeshBuilder.ts                  # 身体、翅膀、角、嘴型、腮红网格
│   ├── SplineHairSystem.ts                 # 样条发缕网格、齐切封口、飘动动画
│   ├── EyeSystem.ts                        # Canvas 绘制眼型、高光、眼皮和眉毛
│   ├── CutieMarkSystem.ts                  # 臀部贴花投影
│   └── DirectEditController.ts             # 视口内拖拽发缕、视线和贴花
├── data/
│   ├── mlpLorePresets.ts                   # 角色预设、发型与尾型数据
│   └── strandTemplates.ts                  # 单缕加发模板与左右镜像
├── services/
│   ├── CharacterPonifier.ts                # 照片转小马的颜色与比例提取
│   ├── FaceLandmarkService.ts              # MediaPipe 人脸关键点
│   ├── PortraitSegmentationService.ts      # MediaPipe 人像分割
│   ├── SharePoster.ts                      # 分享海报与二维码绘制
│   └── Hunyuan3DService.ts                 # 可选的本地 Hunyuan3D 接口
├── types/pony.ts                           # 类型定义
└── utils/exporters.ts                      # PNG / GLB / JSON 导出
```

## 开源许可

[MIT](./LICENSE)。用到了 [Three.js](https://github.com/mrdoob/three.js)（MIT）、[@mediapipe/tasks-vision](https://github.com/google-ai-edge/mediapipe)（Apache-2.0）和 [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator)（MIT）。
