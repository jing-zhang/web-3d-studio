# Web 3D Studio

[English](README.md) | [简体中文](README.zh-CN.md)

这是一个受 Blender 启发、运行在浏览器中的 3D 建模与动画编辑器，同时提供一个可以编辑相同项目文件的命令行工具。项目基于 Three.js、React、TypeScript、Zustand 和 Tailwind 构建。

![Web 3D Studio 截图](publish/image.png)

编辑器支持基础模型建模、变换操控器、摄影机、带阴影的灯光、材质编辑器、时间轴关键帧动画、撤销/重做、项目保存与加载、模型导入以及 GLB 导出。所有功能均可离线运行，无需服务器，终端用户无需安装。

## 快速开始

需要 Node.js 22 或更高版本。

```sh
npm install
npm run build        # 执行类型检查，然后生成 dist/index.html
```

在桌面浏览器中打开 `dist/index.html`。构建产物是一个自包含的单文件，因此也可以复制到任意位置后直接打开。

已构建的独立版本位于 [publish/web-3d-studio.html](publish/web-3d-studio.html)。可以在桌面浏览器中直接打开，无需构建或服务器。

开发时使用热更新：

```sh
npm run dev
```

## 使用编辑器

- **导航：** 鼠标左键拖动旋转视图；右键或 Shift+鼠标中键拖动平移；滚动鼠标滚轮缩放。按 `1`、`3`、`7` 切换正视图、侧视图和顶视图；按 `5` 切换正交视图；按 `0` 进入摄影机视图。
- **添加物体：** 按 `Shift+A`，或点击工具栏中的 **+** 按钮。
- **变换：** 选择物体后按 `G`（移动）、`R`（旋转）或 `S`（缩放）。按 `X`、`Y` 或 `Z` 限制轴向，输入数字设置精确数值。按住 `Ctrl` 可吸附。工具栏中的操控工具也可以用鼠标完成相同操作。
- **制作动画：** 选择物体，移动到指定帧，修改物体属性，再按 `I` 插入关键帧。按 `Space` 播放。时间轴支持拖动关键帧、复制和粘贴，以及线性、缓入、缓出、缓入缓出和恒定插值。
- **快速查找：** 按 `F3` 打开命令搜索。按 `N` 切换属性面板。使用 `Ctrl+Z` / `Ctrl+Shift+Z` 撤销或重做。
- **文件：** 在“文件”菜单中选择“保存项目”可写入 `.json` 文件；选择“打开项目”可以重新读取项目。模型导入支持 `.glb`、自包含的 `.gltf`、不带材质文件的 `.obj` 和 `.stl`。导出场景会生成 `.glb` 文件；渲染图像会从活动摄影机保存一张 1920×1080 的 PNG 图片。

编辑器会自动保存到浏览器的本地存储。该副本按浏览器分别保存，不能替代手动保存的项目文件。

可在菜单栏中打开 **帮助 → 快捷键与帮助** 查看完整快捷键列表。

编辑器界面可通过菜单栏中的语言选择器切换英文或中文。

## 使用命令行工具

`studio` 会读取和写入相同格式的 `.json` 项目文件。每个命令都会输出一个 JSON 对象，方便脚本和 AI Agent 解析。

```sh
npm run build:cli                       # 写入 dist-cli/studio.mjs
node dist-cli/studio.mjs new scene.json --name "我的场景"
node dist-cli/studio.mjs add scene.json mesh --shape torus --name Ring --at 0,2,-3
node dist-cli/studio.mjs key scene.json Ring --frame 1 --channels rotation
node dist-cli/studio.mjs export-glb scene.json ring.glb
node dist-cli/studio.mjs help
```

成功时输出 `{"ok": true, "command": …, "result": …}`。失败时输出 `{"ok": false, "error": …}` 并以退出码 1 结束。完整命令参考请查看 [docs/CLI.md](docs/CLI.md)。

## AI 建模技能

本仓库包含一个供兼容 AI 编程助手使用的工作区技能：[web-3d-studio-modeling](.agents/skills/web-3d-studio-modeling/SKILL.md)。它说明如何使用 `studio` 命令行工具创建、编辑、制作动画、验证和导出场景。

在支持工作区技能的 AI 助手中打开本仓库后，可以这样提出请求：“使用 Web 3D Studio 建模技能，创建一棵低多边形树并导出为 GLB。”如果刚添加技能后未被识别，请新建 AI 助手会话或重新加载工作区。

要添加其他工作区技能，请创建 `.agents/skills/<skill-name>/SKILL.md`，在文件开头添加包含 `name` 和简短 `description` 的 YAML front matter，然后编写供 AI 使用的操作说明和示例。命令行示例应与 [docs/CLI.md](docs/CLI.md) 保持一致。

## 项目结构

```
src/
  main.tsx, App.tsx          入口和整体布局
  types.ts                   共享数据类型（项目文件格式）
  store/editorStore.ts       Zustand 状态、撤销/重做历史和操作
  engine/                    Three.js 引擎，不包含 React
    SceneManager.ts          渲染器、拾取、摄影机视图、与状态同步
    TransformManager.ts      操控器和 G/R/S 模态变换
    ObjectManager.ts         场景操作（添加、组合、复制等）
    AnimationManager.ts      关键帧计算和编辑
    geometry, MaterialManager, LightManager, CameraManager, Outline, ModelLoader
  components/                React 界面：菜单栏、工具栏、视口、物体层级、
                             属性面板、材质编辑器、时间轴和对话框
  utils/
    commands.ts              所有编辑器操作，供菜单、搜索和快捷键使用
    keyboardShortcuts.ts     快捷键绑定
    serialization.ts         项目加载/保存、格式校验、模型导入和 GLB 导出
    demo.ts                  内置演示动画
  cli/                       Studio 命令行工具
docs/CLI.md                  命令参考文档
.agents/skills/              供兼容 AI 助手使用的工作区技能
```

项目文件是使用 `format: "web3d-studio"` 标识的 JSON 格式。加载时会校验全部字段，并丢弃无法识别的内容，因此手动编辑的文件不会使编辑器崩溃。

## 脚本

| 脚本 | 功能 |
|---|---|
| `npm run build` | 类型检查并将单文件编辑器构建到 `dist/index.html`。 |
| `npm run dev` | 启动开发服务器。 |
| `npm run typecheck` | 仅执行 TypeScript 类型检查。 |
| `npm run build:cli` | 将命令行工具打包到 `dist-cli/studio.mjs`。 |

## 测试

仓库中的说明提到使用 Playwright 驱动无头 Chromium 的端到端测试 `t.py`，覆盖变换、关键帧、播放、摄影机、着色、场景、保存/加载、导入、导出和自动保存，并检查页面不发起网络请求。

```sh
npm run build
pip install playwright && python -m playwright install chromium
python t.py
```

构建完成后，在项目根目录运行测试。测试使用软件 WebGL，并未在真实 GPU 硬件上运行。

## 已知限制

- 编辑器没有编辑模式、布尔运算、曲线编辑器或逐面编辑功能。
- GLB 导出无法保存颜色或可见性动画，也不会导出环境光和半球光；命令行工具具有相同限制。
- 模型导入只支持完全自包含的 `.glb` 或 `.gltf`。Draco 或 KTX2 压缩模型无法加载。
- 命令行工具不能渲染图片，也不能导入模型，因为模型导入需要浏览器文件选择器。
- 自动化测试仅在 Chromium 中运行，尚未测试 Firefox 和 Safari。
