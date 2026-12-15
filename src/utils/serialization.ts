import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Asset, Project, SceneData, ObjectData, Keyframe } from '../types';
import { SHAPES } from '../engine/geometry';
import { createStandard, defaultMaterial } from '../engine/MaterialManager';
import { createLight, updateLight, defaultLight } from '../engine/LightManager';
import { updateCamera } from '../engine/CameraManager';
import { evaluateObject, CHANNELS } from '../engine/AnimationManager';
import { loadAsset, toBase64 } from '../engine/ModelLoader';
import { baseObject, createMesh, uid, uniqueName } from '../engine/ObjectManager';
import { useStore, sceneOf, commitProject, notify } from '../store/editorStore';

export function download(name: string, blob: Blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
const safeName = (s: string) => s.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'scene';

export function serializeProject(p: Project) {
  const used = new Set(p.scenes.flatMap((s) => s.objects.flatMap((o) => (o.model ? [o.model.assetId] : []))));
  return JSON.stringify({ ...p, assets: Object.fromEntries(Object.entries(p.assets).filter(([id]) => used.has(id))) });
}
export function saveProject() {
  const p = useStore.getState().project;
  download(`${safeName(p.name)}.json`, new Blob([serializeProject(p)], { type: 'application/json' }));
  notify('Project saved to your downloads');
}

/* ---------- loading: validate everything that comes from a file ---------- */
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
const vec = (v: unknown, d: number) => [0, 1, 2].map((i) => num((v as number[])?.[i], d)) as [number, number, number];
/** Keep only fields that match the type of the default. */
function like<T extends object>(def: T, v: unknown): T {
  const out = { ...def } as Record<string, unknown>;
  for (const k of Object.keys(out)) {
    const x = (v as Record<string, unknown>)?.[k];
    if (typeof x === typeof out[k] && (typeof x !== 'number' || Number.isFinite(x))) out[k] = x;
  }
  return out as T;
}

function readObject(raw: any, assets: Project['assets']): ObjectData | null {
  if (!raw || typeof raw.id !== 'string') return null;
  const o: ObjectData = {
    ...baseObject(str(raw.name, 'Object'), 'group'), id: raw.id, parentId: typeof raw.parentId === 'string' ? raw.parentId : null,
    visible: raw.visible !== false, locked: raw.locked === true,
    position: vec(raw.position, 0), rotation: vec(raw.rotation, 0), scale: vec(raw.scale, 1),
  };
  if (raw.kind === 'mesh' && raw.mesh && Object.prototype.hasOwnProperty.call(SHAPES, raw.mesh.shape)) {
    const def = createMesh(raw.mesh.shape);
    const params = like(def.mesh!.params, raw.mesh.params);
    for (const p of SHAPES[def.mesh!.shape].params) params[p.key] = Math.min(p.max, Math.max(p.min, params[p.key]));
    Object.assign(o, { kind: 'mesh', mesh: { shape: def.mesh!.shape, params }, material: like(defaultMaterial(), raw.material) });
  } else if (raw.kind === 'light' && raw.light) {
    const type = ['directional', 'point', 'spot', 'ambient', 'hemisphere'].includes(raw.light.type) ? raw.light.type : 'point';
    const light = like(defaultLight(type), raw.light);
    light.type = type;
    light.shadowSize = [512, 1024, 2048, 4096].includes(light.shadowSize) ? light.shadowSize : 1024;
    Object.assign(o, { kind: 'light', light });
  } else if (raw.kind === 'camera') {
    Object.assign(o, { kind: 'camera', camera: like({ fov: 40, near: 0.1, far: 200 }, raw.camera) });
  } else if (raw.kind === 'model' && raw.model && assets[raw.model.assetId]) {
    Object.assign(o, { kind: 'model', model: { assetId: raw.model.assetId, override: raw.model.override === true }, material: like(defaultMaterial(), raw.material) });
  } else if (raw.kind === 'model' && raw.model) {
    o.name = `[Missing model] ${o.name}`;
  }
  for (const c of CHANNELS) {
    const list = raw.keys?.[c];
    if (!Array.isArray(list)) continue;
    const size = c === 'visible' ? 1 : 3;
    const keys: Keyframe[] = list
      .filter((k: any) => Number.isFinite(k?.f) && Array.isArray(k.v) && k.v.length === size && k.v.every(Number.isFinite))
      .map((k: any) => ({ f: Math.round(k.f), v: [...k.v], i: ['linear', 'easeIn', 'easeOut', 'easeInOut', 'constant'].includes(k.i) ? k.i : 'linear' }))
      .sort((a: Keyframe, b: Keyframe) => a.f - b.f);
    if (keys.length) o.keys[c] = keys;
  }
  return o;
}

export function parseProject(text: string): Project {
  const raw = JSON.parse(text);
  if (raw?.format !== 'web3d-studio' || !Array.isArray(raw.scenes) || !raw.scenes.length) throw new Error('This is not a Web 3D Studio project file');
  if (raw.version !== undefined && raw.version !== 1) throw new Error(`Unsupported project file version: ${String(raw.version)}`);
  const assets: Record<string, Asset> = {};
  for (const [id, a] of Object.entries<any>(raw.assets ?? {}))
    if (a && typeof a.data === 'string' && ['glb', 'gltf', 'obj', 'stl'].includes(a.format)) assets[id] = { name: str(a.name, 'model'), format: a.format, data: a.data };
  const scenes: SceneData[] = raw.scenes.map((s: any) => {
    let objects = (Array.isArray(s.objects) ? s.objects : []).map((o: unknown) => readObject(o, assets)).filter(Boolean) as ObjectData[];
    const byId = new Map(objects.map((o) => [o.id, o]));
    objects = objects.map((o) => {
      // Drop parent links that are missing or circular.
      const seen = new Set([o.id]);
      for (let p = o.parentId; p; p = byId.get(p)?.parentId ?? null) {
        if (seen.has(p) || !byId.has(p)) return { ...o, parentId: null };
        seen.add(p);
      }
      return o;
    });
    const set = like({ start: 1, end: 250, fps: 24, background: '#393939', environment: 0.35 }, s.settings);
    set.start = Math.max(0, Math.round(set.start));
    set.end = Math.max(set.start + 1, Math.round(set.end));
    set.fps = Math.min(120, Math.max(1, set.fps));
    return {
      id: str(s.id, uid()), name: str(s.name, 'Scene'), objects, settings: set,
      activeCameraId: objects.some((o) => o.id === s.activeCameraId && o.camera) ? s.activeCameraId : null,
    };
  });
  return { format: 'web3d-studio', version: 1, name: str(raw.name, 'Untitled'), scenes, assets, activeSceneId: scenes.some((s) => s.id === raw.activeSceneId) ? raw.activeSceneId : scenes[0].id };
}

/* ---------- import ---------- */
export async function importModel(file: File) {
  const format = file.name.split('.').pop()?.toLowerCase() as Asset['format'];
  if (!['glb', 'gltf', 'obj', 'stl'].includes(format)) return notify('Supported formats: .glb, .gltf (self-contained), .obj, .stl', true);
  if (file.size > 60 * 1024 * 1024) return notify('That file is over 60 MB', true);
  useStore.setState({ busy: `Importing ${file.name}…` });
  try {
    const asset: Asset = { name: file.name, format, data: toBase64(await file.arrayBuffer()) };
    const assetId = uid();
    const template = await loadAsset(assetId, asset);
    const box = new THREE.Box3().setFromObject(template);
    const size = box.getSize(new THREE.Vector3()).length();
    const scale = size > 40 || (size > 0 && size < 0.1) ? +(4 / size).toPrecision(3) : 1;
    const id = uid();
    commitProject((p) => ({
      ...p,
      assets: { ...p.assets, [assetId]: asset },
      scenes: p.scenes.map((s) => (s.id !== p.activeSceneId ? s : {
        ...s,
        objects: [...s.objects, {
          ...baseObject(uniqueName(s, file.name.replace(/\.[^.]+$/, '')), 'model'), id,
          rotation: format === 'stl' ? [-90, 0, 0] : [0, 0, 0], scale: [scale, scale, scale],
          model: { assetId, override: false }, material: defaultMaterial(),
        } as ObjectData],
      })),
    }));
    useStore.setState({ selection: [id] });
    notify(scale === 1 ? `Imported ${file.name}` : `Imported ${file.name} (rescaled ×${scale} to fit)`);
  } catch (err) {
    notify(`Import failed: ${(err as Error).message ?? err}`, true);
  } finally {
    useStore.setState({ busy: null });
  }
}

/* ---------- GLB export ---------- */
export async function buildGLB(project: Project): Promise<ArrayBuffer> {
  const data = sceneOf(project);
  const { start, end, fps } = data.settings;
  const root = new THREE.Scene();
  root.name = data.name;
  const nodes = new Map<string, THREE.Object3D>();
  const tracks: THREE.KeyframeTrack[] = [];
  const DEG = Math.PI / 180;

  for (const o of data.objects) {
    let node: THREE.Object3D;
    if (o.mesh) node = new THREE.Mesh(SHAPES[o.mesh.shape].build(o.mesh.params), createStandard(o.material!));
    else if (o.camera) { const c = new THREE.PerspectiveCamera(); updateCamera(c, o.camera); node = c; }
    else if (o.light && !['ambient', 'hemisphere'].includes(o.light.type)) {
      // glTF lights point down -Z with no separate target.
      const light = createLight(o.light);
      updateLight(light, o.light);
      node = light;
    } else node = new THREE.Group();
    if (o.model) {
      const copy = cloneSkinned(await loadAsset(o.model.assetId, project.assets[o.model.assetId]));
      if (o.model.override) {
        const mat = createStandard(o.material!);
        copy.traverse((c) => { if ((c as THREE.Mesh).isMesh) (c as THREE.Mesh).material = mat; });
      }
      node.add(copy);
    }
    node.name = o.name;
    node.position.fromArray(o.position);
    node.rotation.set(o.rotation[0] * DEG, o.rotation[1] * DEG, o.rotation[2] * DEG);
    node.scale.fromArray(o.scale);
    node.visible = o.visible || !!o.keys.visible;
    nodes.set(o.id, node);

    // Bake every frame so easing curves survive in any viewer.
    const animated = (['position', 'rotation', 'scale'] as const).filter((c) => o.keys[c]?.length);
    if (!animated.length) continue;
    const times: number[] = [], values: Record<string, number[]> = { position: [], rotation: [], scale: [] };
    for (let f = start; f <= end; f++) {
      const at = evaluateObject(o, f);
      times.push((f - start) / fps);
      values.position.push(...at.position);
      values.rotation.push(...new THREE.Quaternion().setFromEuler(new THREE.Euler(at.rotation[0] * DEG, at.rotation[1] * DEG, at.rotation[2] * DEG)).toArray());
      values.scale.push(...at.scale);
    }
    for (const c of animated)
      tracks.push(c === 'rotation'
        ? new THREE.QuaternionKeyframeTrack(`${node.uuid}.quaternion`, times, values.rotation)
        : new THREE.VectorKeyframeTrack(`${node.uuid}.${c}`, times, values[c]));
  }
  for (const o of data.objects) ((o.parentId && nodes.get(o.parentId)) || root).add(nodes.get(o.id)!);

  const animations = tracks.length ? [new THREE.AnimationClip('Animation', -1, tracks)] : [];
  return (await new GLTFExporter().parseAsync(root, { binary: true, animations, onlyVisible: true })) as ArrayBuffer;
}

export async function exportGLB() {
  const p = useStore.getState().project;
  useStore.setState({ busy: 'Exporting GLB…' });
  try {
    download(`${safeName(sceneOf(p).name)}.glb`, new Blob([await buildGLB(p)], { type: 'model/gltf-binary' }));
    const skipped = sceneOf(p).objects.some((o) => o.keys.visible || o.keys.color || o.light?.type === 'ambient' || o.light?.type === 'hemisphere');
    notify(skipped ? 'GLB exported. glTF cannot store ambient/hemisphere lights or colour/visibility animation.' : 'GLB exported');
  } catch (err) {
    notify(`Export failed: ${(err as Error).message ?? err}`, true);
  } finally {
    useStore.setState({ busy: null });
  }
}
