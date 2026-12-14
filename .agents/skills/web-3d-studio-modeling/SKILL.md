---
name: web-3d-studio-modeling
description: Create, edit, animate, validate, and export 3D scenes for Web 3D Studio using its project CLI. Use when asked to make a model, scene, prop, environment, animation, or GLB for this project.
---

# Web 3D Studio Modeling

Use the Web 3D Studio CLI to create and modify project files. It edits the same JSON format as the browser editor and can export GLB files.

## Find the CLI

Run commands from the Web 3D Studio project root. The CLI is:

```sh
node dist-cli/studio.mjs
```

If that file is missing or does not include required commands, build it with `npm run build:cli`. Dependencies may need to be installed first. Read `docs/CLI.md` or run `node dist-cli/studio.mjs help` for current command syntax; do not guess flags.

## Workflow

1. Clarify the requested subject, style, approximate scale, colors/materials, file destination, and whether animation or GLB export is needed. If details are not specified, choose sensible defaults and proceed.
2. Inspect an existing project with `info`, `list`, and `validate`, or create one with `new <file> --name <name>`. Do not overwrite an existing project unless explicitly asked; `new` supports `--force`.
3. Build the model from a small number of appropriately sized primitives. Use descriptive, unique object names; place the parts with `--at`, `--rotation`, and `--scale`; set colors with `--color`; and use `--parent` or `group` when hierarchy helps.
4. Refine the result with `set`. Prefer changing existing objects over deleting and recreating them. Use lights and a camera when they improve the scene.
5. If animation is requested, set each pose before using `key` to record its channels at that frame. Choose an interpolation mode intentionally.
6. Run `validate <file>` and inspect `info`, `list`, and, for animation, `eval <file> --frame <n>` at representative frames. Fix issues reported by validation.
7. Export with `export-glb <file> <output.glb>` only when requested. Preserve the editable `.json` project as well.
8. Report the created files, important modeling choices, validation/export result, and any limitations.

## Modeling guidance

- Positions use world units, rotations use degrees in XYZ order, and Y is up.
- Available primitive shapes are `cube`, `uvsphere`, `icosphere`, `cylinder`, `cone`, `torus`, `plane`, and `circle`. Use `node dist-cli/studio.mjs help add` for exact options and supported parameters.
- Compose recognizable silhouettes from simple primitives; avoid unnecessary part counts. Use groups for logical assemblies and ensure pieces align intentionally.
- Use hex colors such as `#4aa3df`. The CLI's `--color` sets the object's material color.
- Use camera and light objects to make a scene usable in the editor. The first camera added becomes active.
- Prefer a project JSON file as the editable source of truth. GLB export follows the format limitations documented in `docs/CLI.md`.
- The CLI does not create mesh topology, import model assets, render preview images, or provide booleans/Edit Mode. Be transparent about these limits and do not claim a rendered visual inspection unless one was actually performed.

## Command examples

```sh
node dist-cli/studio.mjs new scene.json --name "Low-poly tree"
node dist-cli/studio.mjs add scene.json mesh --shape cylinder --name Trunk --at 0,1,0 --scale 0.25,1,0.25 --color '#76502b'
node dist-cli/studio.mjs add scene.json mesh --shape cone --name Crown --at 0,2.4,0 --scale 1.2,1.4,1.2 --color '#3d8b54'
node dist-cli/studio.mjs validate scene.json
node dist-cli/studio.mjs export-glb scene.json tree.glb
```
