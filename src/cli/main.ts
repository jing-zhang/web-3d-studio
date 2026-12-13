#!/usr/bin/env node
/**
 * studio: command-line access to Web 3D Studio project files (.json).
 * Every command prints one JSON document to stdout:
 *   {"ok": true,  "command": "...", "result": ...}
 *   {"ok": false, "command": "...", "error": "..."}   (exit code 1)
 * Positions and rotations are in world units and degrees, Y up.
 */
import { writeFileSync } from 'node:fs';
import * as om from '../engine/ObjectManager';
import { SHAPES } from '../engine/geometry';
import { LIGHT_NAMES } from '../engine/LightManager';
import { CHANNELS, INTERPS, deleteKeys, evaluateScene, insertKeys, keyId } from '../engine/AnimationManager';
import { buildGLB } from '../utils/serialization';
import type { Channel, Interp, LightType, ObjectData, SceneData, Shape, Vec3 } from '../types';
import { CliError, activeScene, findObject, loadProject, saveProject, withScene } from './io';

type Flags = Record<string, string | true>;
interface Args { pos: string[]; flags: Flags }
interface Spec { usage: string; summary: string; mutates: boolean; run: (a: Args) => unknown }

const BOOLEAN_FLAGS = new Set(['force', 'help']);

/* ---------- argument helpers ---------- */
function tokenize(argv: string[]): Args {
  const pos: string[] = [];
  const flags: Flags = {};
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (!t.startsWith('--')) { pos.push(t); continue; }
    const eq = t.indexOf('=');
    const name = eq > 0 ? t.slice(2, eq) : t.slice(2);
    if (eq > 0) flags[name] = t.slice(eq + 1);
    else if (BOOLEAN_FLAGS.has(name)) flags[name] = true;
    else {
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) throw new CliError(`--${name} needs a value`);
      flags[name] = next;
      i++;
    }
  }
  return { pos, flags };
}

const need = (v: string | undefined, what: string) => {
  if (!v) throw new CliError(`missing ${what}`);
  return v;
};
const opt = (f: Flags, name: string) => {
  const v = f[name];
  if (v === true) throw new CliError(`--${name} needs a value`);
  return v;
};
const optNum = (f: Flags, name: string, fallback?: number) => {
  const v = opt(f, name);
  if (v === undefined) {
    if (fallback === undefined) throw new CliError(`--${name} is required`);
    return fallback;
  }
  const n = Number(v);
  if (!Number.isFinite(n)) throw new CliError(`--${name} must be a number, got "${v}"`);
  return n;
};
const vec3 = (raw: string, what: string): Vec3 => {
  const parts = raw.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) throw new CliError(`${what} must be three numbers like 1,2,3; got "${raw}"`);
  return parts as Vec3;
};
const parseValue = (raw: string): unknown => {
  try { return JSON.parse(raw); } catch { return raw; }
};
const frameOf = (f: Flags, scene: SceneData) => Math.round(optNum(f, 'frame', scene.settings.start));
const replaceObject = (scene: SceneData, o: ObjectData): SceneData => ({ ...scene, objects: scene.objects.map((x) => (x.id === o.id ? o : x)) });

function summary(o: ObjectData) {
  return {
    id: o.id, name: o.name, kind: o.kind, parentId: o.parentId, visible: o.visible, locked: o.locked,
    position: o.position, rotation: o.rotation, scale: o.scale,
    ...(o.mesh ? { shape: o.mesh.shape, params: o.mesh.params } : {}),
    ...(o.light ? { lightType: o.light.type } : {}),
    ...(o.material ? { color: o.material.color } : {}),
    keyedChannels: Object.keys(o.keys),
  };
}

/* ---------- property setting ---------- */
const CHANNEL_OF: Record<string, Channel> = { position: 'position', rotation: 'rotation', scale: 'scale', visible: 'visible', 'material.color': 'color' };

function applySet(scene: SceneData, o: ObjectData, path: string, raw: string): string[] {
  const warnings: string[] = [];
  const bool = () => {
    if (raw !== 'true' && raw !== 'false') throw new CliError(`${path} must be true or false`);
    return raw === 'true';
  };
  switch (path) {
    case 'name': {
      const name = raw.trim();
      if (!name) throw new CliError('name cannot be empty');
      if (scene.objects.some((x) => x !== o && x.name === name)) throw new CliError(`another object is already named "${name}"`);
      o.name = name;
      break;
    }
    case 'position': case 'rotation': case 'scale':
      o[path] = vec3(raw, path);
      break;
    case 'visible': case 'locked':
      o[path] = bool();
      break;
    case 'active':
      if (!o.camera) throw new CliError('"active" only applies to camera objects');
      if (bool()) scene.activeCameraId = o.id;
      else if (scene.activeCameraId === o.id) scene.activeCameraId = null;
      break;
    default: {
      const parts = path.split('.');
      if (!['material', 'light', 'camera', 'mesh'].includes(parts[0])) throw new CliError(`unknown property "${path}"`);
      let target: Record<string, unknown> | undefined = o as unknown as Record<string, unknown>;
      for (const part of parts.slice(0, -1)) {
        target = target?.[part] as Record<string, unknown> | undefined;
        if (!target || typeof target !== 'object') throw new CliError(`${path} does not exist on "${o.name}" (${o.kind})`);
      }
      const key = parts[parts.length - 1];
      if (!(key in target)) throw new CliError(`${path} does not exist on "${o.name}" (${o.kind})`);
      const value = parseValue(raw);
      if (typeof target[key] !== typeof value) throw new CliError(`${path} expects a ${typeof target[key]}, got "${raw}"`);
      if (/color$/i.test(key) && !/^#[0-9a-f]{6}$/i.test(String(value))) throw new CliError(`${path} must be a hex color like #ff8800`);
      if (parts[0] === 'mesh' && parts[1] === 'params' && o.mesh) {
        const def = SHAPES[o.mesh.shape].params.find((p) => p.key === key);
        if (!def) throw new CliError(`${o.mesh.shape} has no parameter "${key}"`);
        const n = value as number;
        if (n < def.min || n > def.max) throw new CliError(`${path} must be between ${def.min} and ${def.max}`);
        if (def.int && !Number.isInteger(n)) throw new CliError(`${path} must be a whole number`);
      }
      if (parts[0] === 'light' && key === 'type' && !Object.hasOwn(LIGHT_NAMES, String(value))) throw new CliError(`light type must be one of ${Object.keys(LIGHT_NAMES).join(', ')}`);
      target[key] = value;
      const channel = CHANNEL_OF[path];
      if (channel && o.keys[channel]?.length) warnings.push(`"${path}" is keyframed, so it will change again the next time a frame is evaluated. Use "key" to change keyed values.`);
    }
  }
  return warnings;
}

/** three's GLTFExporter reads Blobs with FileReader, which Node lacks. Blob.arrayBuffer() covers what it needs. */
function installFileReader() {
  if (typeof globalThis.FileReader !== 'undefined') return;
  class NodeFileReader {
    result: ArrayBuffer | string | null = null;
    onload: (() => void) | null = null;
    onloadend: (() => void) | null = null;
    private done(value: ArrayBuffer | string) {
      this.result = value;
      this.onload?.();
      this.onloadend?.();
    }
    readAsArrayBuffer(b: Blob) { void b.arrayBuffer().then((ab) => this.done(ab)); }
    readAsDataURL(b: Blob) {
      void b.arrayBuffer().then((ab) => this.done(`data:${b.type || 'application/octet-stream'};base64,${Buffer.from(ab).toString('base64')}`));
    }
  }
  (globalThis as unknown as { FileReader: unknown }).FileReader = NodeFileReader;
}

/* ---------- commands ---------- */
const COMMANDS: Record<string, Spec> = {
  new: {
    usage: 'new <file> [--name NAME] [--force]', summary: 'Create a project with a default scene (camera, sun, cube).', mutates: true,
    run: ({ pos, flags }) => {
      const file = need(pos[0], 'file');
      if (!flags.force && (() => { try { loadProject(file); return true; } catch { return false; } })()) throw new CliError(`${file} already exists; pass --force to overwrite`);
      const p = om.newProject();
      if (flags.name) p.name = String(flags.name);
      saveProject(file, p);
      return { file, name: p.name, scene: activeScene(p).name, objects: activeScene(p).objects.map(summary) };
    },
  },
  info: {
    usage: 'info <file>', summary: 'Project overview: name, scenes, frame range.', mutates: false,
    run: ({ pos }) => {
      const p = loadProject(need(pos[0], 'file'));
      const s = activeScene(p);
      return { name: p.name, activeScene: s.name, settings: s.settings, scenes: p.scenes.map((x) => ({ id: x.id, name: x.name, objects: x.objects.length })) };
    },
  },
  list: {
    usage: 'list <file>', summary: 'List objects in the active scene.', mutates: false,
    run: ({ pos }) => activeScene(loadProject(need(pos[0], 'file'))).objects.map(summary),
  },
  add: {
    usage: 'add <file> <mesh|light|camera|group> [--shape cube] [--type point] [--name N] [--at x,y,z] [--rotation x,y,z] [--scale x,y,z] [--color #hex] [--parent OBJ]',
    summary: 'Add an object. Shapes: ' + Object.keys(SHAPES).join(', ') + '. Light types: ' + Object.keys(LIGHT_NAMES).join(', ') + '.', mutates: true,
    run: ({ pos, flags }) => {
      const file = need(pos[0], 'file');
      const kind = need(pos[1], 'kind (mesh, light, camera or group)');
      const p = loadProject(file);
      let scene = activeScene(p);
      let o: ObjectData;
      if (kind === 'mesh') {
        const shape = opt(flags, 'shape') ?? 'cube';
        if (!Object.hasOwn(SHAPES, shape)) throw new CliError(`unknown shape "${shape}"; use one of ${Object.keys(SHAPES).join(', ')}`);
        o = om.createMesh(shape as Shape);
      } else if (kind === 'light') {
        const type = opt(flags, 'type') ?? 'point';
        if (!Object.hasOwn(LIGHT_NAMES, type)) throw new CliError(`unknown light type "${type}"; use one of ${Object.keys(LIGHT_NAMES).join(', ')}`);
        o = om.createLight(type as LightType);
      } else if (kind === 'camera') o = om.createCamera();
      else if (kind === 'group') o = om.baseObject('Group', 'group');
      else throw new CliError(`unknown kind "${kind}"; use mesh, light, camera or group`);

      if (opt(flags, 'name')) o.name = String(opt(flags, 'name'));
      o.name = om.uniqueName(scene, o.name);
      if (opt(flags, 'at')) o.position = vec3(opt(flags, 'at')!, '--at');
      if (opt(flags, 'rotation')) o.rotation = vec3(opt(flags, 'rotation')!, '--rotation');
      if (opt(flags, 'scale')) o.scale = vec3(opt(flags, 'scale')!, '--scale');
      if (opt(flags, 'color')) {
        const color = opt(flags, 'color')!;
        if (!o.material) throw new CliError('--color only applies to meshes');
        if (!/^#[0-9a-f]{6}$/i.test(color)) throw new CliError('--color must be a hex color like #ff8800');
        o.material = { ...o.material, color };
      }
      if (opt(flags, 'parent')) o.parentId = findObject(scene, opt(flags, 'parent')!).id;
      if (kind === 'camera' && !scene.activeCameraId) scene.activeCameraId = o.id;
      scene = { ...scene, objects: [...scene.objects, o] };
      saveProject(file, withScene(p, scene));
      return summary(o);
    },
  },
  set: {
    usage: 'set <file> <object> <property> <value>',
    summary: 'Set a property. Properties: name, position, rotation, scale (x,y,z), visible, locked, active (cameras), material.color|metalness|roughness|opacity|transparent|wireframe|flat, mesh.params.<name>, light.<name>, camera.<name>.',
    mutates: true,
    run: ({ pos }) => {
      const [file, ref, path, raw] = [need(pos[0], 'file'), need(pos[1], 'object'), need(pos[2], 'property'), pos[3]];
      if (raw === undefined) throw new CliError('missing value');
      const p = loadProject(file);
      const scene = activeScene(p);
      const o = findObject(scene, ref);
      const warnings = applySet(scene, o, path, raw);
      saveProject(file, withScene(p, scene));
      return { ...summary(o), ...(warnings.length ? { warnings } : {}) };
    },
  },
  remove: {
    usage: 'remove <file> <object>...', summary: 'Delete objects and their children. Locked objects are refused.', mutates: true,
    run: ({ pos }) => {
      const file = need(pos[0], 'file');
      if (pos.length < 2) throw new CliError('missing object');
      const p = loadProject(file);
      let scene = activeScene(p);
      const targets = pos.slice(1).map((r) => findObject(scene, r));
      const locked = targets.find((o) => o.locked);
      if (locked) throw new CliError(`"${locked.name}" is locked; unlock it first with: set ${file} ${locked.name} locked false`);
      scene = om.removeObjects(scene, targets.map((o) => o.id));
      saveProject(file, withScene(p, scene));
      return { removed: targets.map((o) => o.name) };
    },
  },
  duplicate: {
    usage: 'duplicate <file> <object>...', summary: 'Duplicate objects (children come along).', mutates: true,
    run: ({ pos }) => {
      const file = need(pos[0], 'file');
      if (pos.length < 2) throw new CliError('missing object');
      const p = loadProject(file);
      const scene = activeScene(p);
      const r = om.duplicateObjects(scene, pos.slice(1).map((ref) => findObject(scene, ref).id));
      saveProject(file, withScene(p, r.scene));
      return r.ids.map((id) => summary(r.scene.objects.find((o) => o.id === id)!));
    },
  },
  group: {
    usage: 'group <file> <object>... [--name NAME]', summary: 'Group objects under a new empty parent.', mutates: true,
    run: ({ pos, flags }) => {
      const file = need(pos[0], 'file');
      if (pos.length < 2) throw new CliError('missing object');
      const p = loadProject(file);
      const scene0 = activeScene(p);
      const r = om.groupObjects(scene0, pos.slice(1).map((ref) => findObject(scene0, ref).id));
      let scene = r.scene;
      const group = scene.objects.find((o) => o.id === r.id)!;
      if (opt(flags, 'name')) group.name = om.uniqueName({ ...scene, objects: scene.objects.filter((o) => o !== group) }, String(opt(flags, 'name')));
      saveProject(file, withScene(p, scene));
      return summary(group);
    },
  },
  ungroup: {
    usage: 'ungroup <file> <object>', summary: 'Remove a group (its children move up one level) or clear one object\'s parent.', mutates: true,
    run: ({ pos }) => {
      const file = need(pos[0], 'file');
      const p = loadProject(file);
      let scene = activeScene(p);
      const o = findObject(scene, need(pos[1], 'object'));
      if (scene.objects.some((x) => x.parentId === o.id)) scene = om.ungroup(scene, o.id);
      else if (o.parentId) scene = om.reparent(scene, o.id, null);
      else throw new CliError(`"${o.name}" has no children and no parent`);
      saveProject(file, withScene(p, scene));
      return scene.objects.map(summary);
    },
  },
  parent: {
    usage: 'parent <file> <object> <parent|none>', summary: 'Attach an object to another object, keeping its place in the world.', mutates: true,
    run: ({ pos }) => {
      const file = need(pos[0], 'file');
      const p = loadProject(file);
      let scene = activeScene(p);
      const o = findObject(scene, need(pos[1], 'object'));
      const target = need(pos[2], 'parent (or "none")');
      const parentId = target === 'none' ? null : findObject(scene, target).id;
      const next = om.reparent(scene, o.id, parentId);
      if (next === scene && parentId !== o.parentId) throw new CliError('that would make an object its own ancestor');
      scene = next;
      saveProject(file, withScene(p, scene));
      return { ...summary(o), ...(o.keys && Object.keys(o.keys).length ? { warnings: ['Keyframes are stored relative to the parent, so animation may look different now.'] } : {}) };
    },
  },
  key: {
    usage: 'key <file> <object> [--frame N] [--channels position,rotation,scale] [--interp easeInOut]',
    summary: 'Insert keyframes from the object\'s current values. Channels: ' + CHANNELS.join(', ') + '. Interpolation: ' + INTERPS.map((i) => i.id).join(', ') + '.',
    mutates: true,
    run: ({ pos, flags }) => {
      const file = need(pos[0], 'file');
      const p = loadProject(file);
      let scene = activeScene(p);
      const o = findObject(scene, need(pos[1], 'object'));
      const frame = frameOf(flags, scene);
      if (frame < 0) throw new CliError('frame must be 0 or later');
      const channels = (opt(flags, 'channels') ?? 'position,rotation,scale').split(',').map((s) => s.trim()) as Channel[];
      for (const c of channels) {
        if (!CHANNELS.includes(c)) throw new CliError(`unknown channel "${c}"; use ${CHANNELS.join(', ')}`);
        if (c === 'color' && !o.material) throw new CliError('color keys need an object with a material');
      }
      const interp = (opt(flags, 'interp') ?? 'easeInOut') as Interp;
      if (!INTERPS.some((i) => i.id === interp)) throw new CliError(`unknown interpolation "${interp}"`);
      scene = replaceObject(scene, insertKeys(o, frame, channels, interp));
      saveProject(file, withScene(p, scene));
      return { object: o.name, frame, channels, interp, keyedChannels: Object.keys(scene.objects.find((x) => x.id === o.id)!.keys) };
    },
  },
  delkey: {
    usage: 'delkey <file> <object> <channel> --frame N', summary: 'Delete one keyframe.', mutates: true,
    run: ({ pos, flags }) => {
      const file = need(pos[0], 'file');
      const p = loadProject(file);
      let scene = activeScene(p);
      const o = findObject(scene, need(pos[1], 'object'));
      const channel = need(pos[2], 'channel') as Channel;
      const frame = frameOf(flags, scene);
      if (!o.keys[channel]?.some((k) => k.f === frame)) throw new CliError(`no ${channel} keyframe at frame ${frame} on "${o.name}"`);
      scene = deleteKeys(scene, [keyId(o.id, channel, frame)]);
      saveProject(file, withScene(p, scene));
      return { object: o.name, deleted: { channel, frame } };
    },
  },
  keys: {
    usage: 'keys <file> [object]', summary: 'List keyframes. Color values are linear RGB 0-1; visibility is 0 or 1.', mutates: false,
    run: ({ pos }) => {
      const scene = activeScene(loadProject(need(pos[0], 'file')));
      const list = pos[1] ? [findObject(scene, pos[1])] : scene.objects;
      return list.filter((o) => Object.keys(o.keys).length).map((o) => ({
        object: o.name, id: o.id,
        channels: Object.fromEntries(Object.entries(o.keys).map(([c, ks]) => [c, (ks ?? []).map((k) => ({ frame: k.f, value: k.v, interp: k.i }))])),
      }));
    },
  },
  eval: {
    usage: 'eval <file> [--frame N]', summary: 'Show each object\'s transform at a frame (read-only).', mutates: false,
    run: ({ pos, flags }) => {
      const scene = activeScene(loadProject(need(pos[0], 'file')));
      const frame = frameOf(flags, scene);
      const ev = evaluateScene(scene, frame);
      return { frame, objects: ev.objects.map((o) => ({ name: o.name, position: o.position, rotation: o.rotation, scale: o.scale, visible: o.visible, color: o.material?.color })) };
    },
  },
  pose: {
    usage: 'pose <file> [--frame N]', summary: 'Apply the animation at a frame to the stored transforms (what the editor does when you scrub).', mutates: true,
    run: ({ pos, flags }) => {
      const file = need(pos[0], 'file');
      const p = loadProject(file);
      const scene = activeScene(p);
      const frame = frameOf(flags, scene);
      const next = evaluateScene(scene, frame);
      saveProject(file, withScene(p, next));
      return { frame, objects: next.objects.length };
    },
  },
  range: {
    usage: 'range <file> [--start N] [--end N] [--fps N]', summary: 'Set the frame range and frame rate.', mutates: true,
    run: ({ pos, flags }) => {
      const file = need(pos[0], 'file');
      const p = loadProject(file);
      const scene = activeScene(p);
      const settings = { ...scene.settings };
      settings.start = Math.round(optNum(flags, 'start', settings.start));
      settings.end = Math.round(optNum(flags, 'end', settings.end));
      settings.fps = Math.round(optNum(flags, 'fps', settings.fps));
      if (settings.start < 0) throw new CliError('start must be 0 or later');
      if (settings.end <= settings.start) throw new CliError('end must be after start');
      if (settings.fps < 1 || settings.fps > 120) throw new CliError('fps must be between 1 and 120');
      saveProject(file, withScene(p, { ...scene, settings }));
      return settings;
    },
  },
  scenes: {
    usage: 'scenes <file>', summary: 'List scenes.', mutates: false,
    run: ({ pos }) => {
      const p = loadProject(need(pos[0], 'file'));
      return p.scenes.map((s) => ({ id: s.id, name: s.name, active: s.id === p.activeSceneId, objects: s.objects.length }));
    },
  },
  'scene-new': {
    usage: 'scene-new <file> <name>', summary: 'Add a default scene and make it active.', mutates: true,
    run: ({ pos }) => {
      const file = need(pos[0], 'file');
      const name = need(pos[1], 'scene name');
      const p = loadProject(file);
      if (p.scenes.some((s) => s.name === name)) throw new CliError(`a scene named "${name}" already exists`);
      const scene = om.defaultScene(name);
      saveProject(file, { ...p, scenes: [...p.scenes, scene], activeSceneId: scene.id });
      return { id: scene.id, name };
    },
  },
  'scene-use': {
    usage: 'scene-use <file> <name|id>', summary: 'Make a scene the active one.', mutates: true,
    run: ({ pos }) => {
      const file = need(pos[0], 'file');
      const p = loadProject(file);
      const s = p.scenes.find((x) => x.id === pos[1] || x.name === pos[1]);
      if (!s) throw new CliError(`no scene "${pos[1]}"`);
      saveProject(file, { ...p, activeSceneId: s.id });
      return { active: s.name };
    },
  },
  'export-glb': {
    usage: 'export-glb <file> <out.glb>', summary: 'Export the active scene as a GLB with animation baked per frame.', mutates: false,
    run: async ({ pos }) => {
      const p = loadProject(need(pos[0], 'file'));
      const out = need(pos[1], 'output path');
      installFileReader();
      const buf = await buildGLB(p);
      writeFileSync(out, Buffer.from(buf));
      return { file: out, bytes: buf.byteLength };
    },
  },
  validate: {
    usage: 'validate <file>', summary: 'Check that a project loads and report likely problems.', mutates: false,
    run: ({ pos }) => {
      const p = loadProject(need(pos[0], 'file'));
      const warnings: string[] = [];
      for (const s of p.scenes) {
        const names = s.objects.map((o) => o.name);
        const dupes = names.filter((n, i) => names.indexOf(n) !== i);
        if (dupes.length) warnings.push(`scene "${s.name}": duplicate names ${[...new Set(dupes)].join(', ')}`);
        if (!s.activeCameraId) warnings.push(`scene "${s.name}": no active camera (camera view and GLB camera will be missing)`);
      }
      return { valid: true, scenes: p.scenes.length, objects: p.scenes.reduce((n, s) => n + s.objects.length, 0), warnings };
    },
  },
  help: {
    usage: 'help [command]', summary: 'Show commands. Add --help to any command for its usage.', mutates: false,
    run: ({ pos }) => {
      if (pos[0]) {
        const c = COMMANDS[pos[0]];
        if (!c) throw new CliError(`unknown command "${pos[0]}"`);
        return { command: pos[0], usage: c.usage, summary: c.summary, mutates: c.mutates };
      }
      return Object.entries(COMMANDS).map(([name, c]) => ({ command: name, usage: c.usage, summary: c.summary, mutates: c.mutates }));
    },
  },
};

function emit(command: string, result: unknown) {
  process.stdout.write(JSON.stringify({ ok: true, command, result }, null, 2) + '\n');
}

async function main() {
  const [name = 'help', ...rest] = process.argv.slice(2);
  const spec = COMMANDS[name];
  if (!spec) {
    process.stdout.write(JSON.stringify({ ok: false, command: name, error: `unknown command "${name}"; run: studio help` }, null, 2) + '\n');
    process.exitCode = 1;
    return;
  }
  try {
    const args = tokenize(rest);
    if (args.flags.help) return emit(name, { command: name, usage: spec.usage, summary: spec.summary, mutates: spec.mutates });
    emit(name, await spec.run(args));
  } catch (e) {
    const error = e instanceof CliError ? e.message : `unexpected error: ${(e as Error).message}`;
    process.stdout.write(JSON.stringify({ ok: false, command: name, error }, null, 2) + '\n');
    process.exitCode = 1;
  }
}

void main();
