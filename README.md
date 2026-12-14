# Web 3D Studio

[English](README.md) | [简体中文](README.zh-CN.md)

A browser-based 3D modelling and animation editor inspired by Blender, plus a command-line tool that edits the same project files. Built with Three.js, React, TypeScript, Zustand and Tailwind.

![Web 3D Studio screenshot](publish/image.png)

The editor covers primitive modelling, transform gizmos, cameras, lights with shadows, a material editor, keyframe animation with a timeline, undo/redo, project save and load, model import, and GLB export. Everything runs offline, with no server and no install for end users.

## Quick start

Requires Node.js 22 or later.

```sh
npm install
npm run build        # type-checks, then writes dist/index.html
```

Open `dist/index.html` in a desktop browser. The build produces one self-contained file, so you can also copy it anywhere and open it directly.

A pre-built standalone copy of the editor is available at [publish/web-3d-studio.html](publish/web-3d-studio.html). Open it directly in a desktop browser; no build step or server is required.

For development with hot reload:

```sh
npm run dev
```

## Using the editor

- **Navigate:** left-drag to orbit, right- or shift-middle-drag to pan, scroll to zoom. `1`, `3`, `7` switch to front, side and top views; `5` toggles orthographic; `0` enters camera view.
- **Add objects:** `Shift+A`, or the **+** button in the toolbar.
- **Transform:** select an object, then press `G` (move), `R` (rotate) or `S` (scale). Type `X`, `Y` or `Z` to constrain an axis and digits for an exact value. Hold `Ctrl` to snap. The gizmo tools in the toolbar do the same by mouse.
- **Animate:** select an object, move to a frame, change it, press `I`. Play with `Space`. The timeline supports drag-to-move keys, copy and paste, and interpolation types (linear, ease in, ease out, ease in-out, constant).
- **Find anything:** `F3` opens command search. `N` toggles the properties panel. `Ctrl+Z` / `Ctrl+Shift+Z` undo and redo.
- **Files:** File menu → Save Project writes a `.json` file. Open Project reads one back. Import Model accepts `.glb`, self-contained `.gltf`, `.obj` (without material files) and `.stl`. Export Scene writes a `.glb`. Render Image saves a 1920×1080 PNG from the active camera.

The editor autosaves to the browser's local storage. That copy is per browser and is not a substitute for saving a project file.

Open **Help → Shortcuts & Help** in the menu bar for the full shortcut list.

## Using the command-line tool

`studio` reads and writes the same `.json` project files. Every command prints a JSON object, so scripts and AI agents can parse the results.

```sh
npm run build:cli                       # writes dist-cli/studio.mjs
node dist-cli/studio.mjs new scene.json --name "My scene"
node dist-cli/studio.mjs add scene.json mesh --shape torus --name Ring --at 0,2,-3
node dist-cli/studio.mjs key scene.json Ring --frame 1 --channels rotation
node dist-cli/studio.mjs export-glb scene.json ring.glb
node dist-cli/studio.mjs help
```

Success prints `{"ok": true, "command": …, "result": …}`. Failure prints `{"ok": false, "error": …}` and exits with code 1. The full command reference is in [docs/CLI.md](docs/CLI.md).

## AI modeling skill

This repository includes a workspace skill for compatible AI coding agents: [web-3d-studio-modeling](.agents/skills/web-3d-studio-modeling/SKILL.md). It explains how to create, edit, animate, validate, and export scenes with the `studio` CLI.

With this repository open in an agent that supports workspace skills, ask for example: “Use the Web 3D Studio modeling skill to create a low-poly tree and export it as GLB.” If the skill was just added and is not detected, start a new agent session or reload the workspace.

To add another workspace skill, create `.agents/skills/<skill-name>/SKILL.md`. Add YAML front matter with a `name` and a short `description`, followed by instructions and examples for the agent. Keep CLI examples aligned with [docs/CLI.md](docs/CLI.md).

## Project layout

```
src/
  main.tsx, App.tsx          entry point and layout
  types.ts                   shared data types (the project file format)
  store/editorStore.ts       Zustand state, undo/redo history, actions
  engine/                    Three.js side: no React
    SceneManager.ts          renderer, picking, camera views, sync from store
    TransformManager.ts      gizmo and G/R/S modal transforms
    ObjectManager.ts         pure scene operations (add, group, duplicate…)
    AnimationManager.ts      keyframe evaluation and editing
    geometry, MaterialManager, LightManager, CameraManager, Outline, ModelLoader
  components/                React UI: MenuBar, Toolbar, Viewport, ObjectHierarchy,
                             PropertiesPanel, MaterialEditor, Timeline, Dialogs
  utils/
    commands.ts              every editor action, used by menus, search and shortcuts
    keyboardShortcuts.ts     key bindings
    serialization.ts         project load/save with validation, import, GLB export
    demo.ts                  the built-in demo animation
  cli/                       the studio command-line tool
docs/CLI.md                  command reference
.agents/skills/              workspace skills for compatible AI agents
```

The project file is JSON with `format: "web3d-studio"`. Loading validates every field and drops anything it cannot interpret, so a hand-edited file cannot crash the editor.

## Scripts

| Script | Does |
|---|---|
| `npm run build` | Type-check and build the single-file editor to `dist/index.html`. |
| `npm run dev` | Development server. |
| `npm run typecheck` | TypeScript check only. |
| `npm run build:cli` | Bundle the CLI to `dist-cli/studio.mjs`. |

## Testing

`t.py` is an end-to-end test script. It drives the built editor in headless Chromium through Playwright, covering transforms, keyframes, playback, cameras, shading, scenes, save/load, import, export and autosave. It also checks that the page makes no network requests.

```sh
npm run build
pip install playwright && python -m playwright install chromium
python t.py
```

Run it from the project root, after a build. The last run passed all 56 checks. The test uses software WebGL, so it has not been run on real GPU hardware.

## Known limits

- The editor has no Edit Mode, booleans, graph editor or per-face editing.
- GLB export cannot store color or visibility animation, and drops ambient and hemisphere lights. The CLI has the same limits.
- Imports accept glTF only as a self-contained `.glb` or `.gltf`. Draco or KTX2 compressed models will not load.
- The CLI cannot render images, and it cannot import models, since importing needs a browser file picker.
- Automated tests ran only in Chromium. Firefox and Safari have not been tested.
