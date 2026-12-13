# studio: command-line tool for Web 3D Studio

`studio` edits the same `.json` project files the browser editor saves and opens. It runs in Node 22 or later, needs no browser, and works offline.

```
node dist-cli/studio.mjs <command> [args] [--flags]
```

## Output contract

Every command prints one JSON document to stdout.

```json
{ "ok": true,  "command": "add", "result": { ... } }
{ "ok": false, "command": "add", "error": "no object \"Nope\" in scene \"Scene\"" }
```

Failures exit with code 1. Errors are plain sentences that say what to change. Nothing is written when a command fails.

Units: positions in world units, rotations in degrees (XYZ order), Y is up. Colors are hex strings like `#4aa3df`. In `eval` and `keys`, colors are linear RGB 0–1, as Three.js stores them.

## Commands

| Command | Purpose |
|---|---|
| `new <file> [--name N] [--force]` | Create a project with a camera, a sun and a cube. |
| `info <file>` | Project name, scenes, frame range. |
| `list <file>` | Objects in the active scene. |
| `add <file> mesh --shape S [--name N] [--at x,y,z] [--rotation x,y,z] [--scale x,y,z] [--color #hex] [--parent OBJ]` | Shapes: cube, uvsphere, icosphere, cylinder, cone, torus, plane, circle. |
| `add <file> light --type T …` | Types: directional, point, spot, ambient, hemisphere. |
| `add <file> camera …` | The first camera added becomes the active one. |
| `add <file> group …` | Empty parent object. |
| `set <file> <object> <property> <value>` | See properties below. |
| `remove <file> <object>...` | Deletes objects and their children. Refuses locked objects. |
| `duplicate <file> <object>...` | |
| `group <file> <object>... [--name N]` | Groups objects under a new parent. |
| `ungroup <file> <object>` | Removes a group, or clears one object's parent. |
| `parent <file> <object> <parent\|none>` | Reparents, keeping the world position. |
| `key <file> <object> [--frame N] [--channels position,rotation,scale] [--interp I]` | Keys the object's current values. |
| `delkey <file> <object> <channel> --frame N` | Removes one keyframe. |
| `keys <file> [object]` | Lists keyframes. |
| `eval <file> [--frame N]` | Transforms at a frame, read-only. |
| `pose <file> [--frame N]` | Writes the animated values at a frame into the stored transforms. |
| `range <file> [--start N] [--end N] [--fps N]` | Frame range and rate. |
| `scenes <file>`, `scene-new <file> <name>`, `scene-use <file> <name>` | Scene management. |
| `export-glb <file> <out.glb>` | GLB with animation baked per frame. |
| `validate <file>` | Checks the file and reports likely problems. |
| `help [command]`, `<command> --help` | Usage. |

Interpolation options: `linear`, `easeIn`, `easeOut`, `easeInOut`, `constant`.

Object references accept an id, an exact name, or a case-insensitive name. An ambiguous name fails and lists the ids.

### Properties for `set`

- `name`, `visible` (true/false), `locked` (true/false)
- `position`, `rotation`, `scale`: `x,y,z`
- `active` (cameras only): true makes it the scene camera
- `material.color`, `material.metalness`, `material.roughness`, `material.opacity`, `material.transparent`, `material.wireframe`, `material.flat`
- `mesh.params.<name>`: for example `mesh.params.radius`. Ranges are checked.
- `light.type`, `light.color`, `light.intensity`, `light.angle`, `light.castShadow`, and the other light fields
- `camera.fov`, `camera.near`, `camera.far`

If you set a keyed property, the result includes a warning. Use `key` to change keyed values.

## Workflow: animate something

```sh
S="node dist-cli/studio.mjs"
$S new scene.json --name "Bouncing ball"
$S add scene.json mesh --shape uvsphere --name Ball --at 0,1,0 --color '#e8743b'
$S key scene.json Ball --frame 1 --channels position
$S set scene.json Ball position 0,4,0
$S key scene.json Ball --frame 24 --channels position --interp easeIn
$S set scene.json Ball position 0,1,0
$S key scene.json Ball --frame 48 --channels position --interp easeOut
$S eval scene.json --frame 12
$S export-glb scene.json ball.glb
```

Keys are recorded from the object's current values, so set the pose, then key it.

## Limits

- No PNG rendering and no shading. Those need WebGL, so use the browser editor (File → Render Image).
- Edit Mode, booleans and the graph editor are not available.
- GLB export follows the editor's limits. glTF cannot store color or visibility animation, and ambient and hemisphere lights are skipped.
- Imported models (`model` objects) are kept in the file but cannot be created from the CLI, because importing needs a file read in the browser.
