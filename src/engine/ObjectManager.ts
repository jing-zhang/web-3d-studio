/** Pure operations on scene data. No rendering here. */
import * as THREE from 'three';
import type { LightType, ObjectData, Project, SceneData, Shape, Vec3 } from '../types';
import { defaultMaterial } from './MaterialManager';
import { defaultLight, LIGHT_NAMES } from './LightManager';
import { SHAPES } from './geometry';

export const uid = () =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const DEG = Math.PI / 180;

export function uniqueName(scene: SceneData, base: string) {
  const names = new Set(scene.objects.map((o) => o.name));
  if (!names.has(base)) return base;
  const stem = base.replace(/\.\d{3}$/, '');
  for (let n = 1; ; n++) {
    const name = `${stem}.${String(n).padStart(3, '0')}`;
    if (!names.has(name)) return name;
  }
}

export function baseObject(name: string, kind: ObjectData['kind']): ObjectData {
  return { id: uid(), name, kind, parentId: null, visible: true, locked: false, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], keys: {} };
}
export function createMesh(shape: Shape): ObjectData {
  const def = SHAPES[shape];
  return {
    ...baseObject(def.label, 'mesh'),
    mesh: { shape, params: Object.fromEntries(def.params.map((p) => [p.key, p.value])) },
    material: defaultMaterial(),
  };
}
export function createLight(type: LightType): ObjectData {
  const o = { ...baseObject(LIGHT_NAMES[type], 'light'), light: defaultLight(type) };
  o.position = type === 'ambient' ? [-2, 3, 0] : [3, 4, 2];
  if (type === 'directional' || type === 'spot') o.rotation = [-50, 40, 0];
  // Aim spot/sun at the origin.
  if (type === 'directional' || type === 'spot') o.rotation = lookRotation(o.position, [0, 0, 0]);
  return o;
}
export function createCamera(): ObjectData {
  const o = { ...baseObject('Camera', 'camera'), camera: { fov: 40, near: 0.1, far: 200 } };
  o.position = [8, 4.5, 6];
  o.rotation = lookRotation(o.position, [0, 0.5, 0]);
  return o;
}
export function lookRotation(from: Vec3, to: Vec3): Vec3 {
  const m = new THREE.Matrix4().lookAt(new THREE.Vector3(...from), new THREE.Vector3(...to), new THREE.Vector3(0, 1, 0));
  const e = new THREE.Euler().setFromRotationMatrix(m);
  return [e.x / DEG, e.y / DEG, e.z / DEG].map(round) as Vec3;
}
export const round = (n: number) => Math.round(n * 10000) / 10000;

export function defaultScene(name = 'Scene'): SceneData {
  const cube = createMesh('cube');
  cube.position = [0, 1, 0];
  const cam = createCamera();
  const sun = createLight('directional');
  sun.name = 'Light';
  return {
    id: uid(), name, objects: [cam, sun, cube], activeCameraId: cam.id,
    settings: { start: 1, end: 250, fps: 24, background: '#393939', environment: 0.35 },
  };
}
export function newProject(): Project {
  const scene = defaultScene();
  return { format: 'web3d-studio', version: 1, name: 'Untitled', scenes: [scene], activeSceneId: scene.id, assets: {} };
}

export function descendants(scene: SceneData, ids: string[]) {
  const set = new Set(ids);
  let grew = true;
  while (grew) {
    grew = false;
    for (const o of scene.objects)
      if (o.parentId && set.has(o.parentId) && !set.has(o.id)) { set.add(o.id); grew = true; }
  }
  return set;
}
const topLevel = (scene: SceneData, ids: string[]) => {
  const byId = new Map(scene.objects.map((o) => [o.id, o]));
  return ids.filter((id) => {
    for (let p = byId.get(id)?.parentId; p; p = byId.get(p)?.parentId) if (ids.includes(p)) return false;
    return byId.has(id);
  });
};

export function removeObjects(scene: SceneData, ids: string[]): SceneData {
  const gone = descendants(scene, ids);
  const objects = scene.objects.filter((o) => !gone.has(o.id));
  const activeCameraId = scene.activeCameraId && gone.has(scene.activeCameraId)
    ? objects.find((o) => o.kind === 'camera')?.id ?? null : scene.activeCameraId;
  return { ...scene, objects, activeCameraId };
}

export function duplicateObjects(scene: SceneData, ids: string[]): { scene: SceneData; ids: string[] } {
  const roots = topLevel(scene, ids);
  const all = descendants(scene, roots);
  const map = new Map([...all].map((id) => [id, uid()]));
  let next = scene;
  for (const src of scene.objects.filter((o) => all.has(o.id))) {
    const copy: ObjectData = { ...structuredClone(src), id: map.get(src.id)!, parentId: src.parentId ? map.get(src.parentId) ?? src.parentId : null, name: uniqueName(next, src.name) };
    next = { ...next, objects: [...next.objects, copy] };
  }
  return { scene: next, ids: roots.map((id) => map.get(id)!) };
}

export function worldMatrix(scene: SceneData, id: string | null): THREE.Matrix4 {
  const o = scene.objects.find((x) => x.id === id);
  if (!o) return new THREE.Matrix4();
  const local = new THREE.Matrix4().compose(
    new THREE.Vector3(...o.position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rotation[0] * DEG, o.rotation[1] * DEG, o.rotation[2] * DEG)),
    new THREE.Vector3(...o.scale),
  );
  return worldMatrix(scene, o.parentId).multiply(local);
}

/** Move an object under a new parent while keeping its world transform. */
export function reparent(scene: SceneData, id: string, parentId: string | null): SceneData {
  const obj = scene.objects.find((o) => o.id === id);
  if (!obj || obj.parentId === parentId || (parentId && descendants(scene, [id]).has(parentId))) return scene;
  const m = worldMatrix(scene, parentId).invert().multiply(worldMatrix(scene, id));
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  m.decompose(p, q, s);
  const e = new THREE.Euler().setFromQuaternion(q);
  const next: ObjectData = {
    ...obj, parentId,
    position: p.toArray().map(round) as Vec3,
    rotation: [e.x / DEG, e.y / DEG, e.z / DEG].map(round) as Vec3,
    scale: s.toArray().map(round) as Vec3,
  };
  return { ...scene, objects: scene.objects.map((o) => (o.id === id ? next : o)) };
}

export function groupObjects(scene: SceneData, ids: string[]): { scene: SceneData; id: string } {
  const roots = topLevel(scene, ids);
  const group = baseObject(uniqueName(scene, 'Group'), 'group');
  const objs = scene.objects.filter((o) => roots.includes(o.id));
  group.parentId = objs.every((o) => o.parentId === objs[0]?.parentId) ? objs[0]?.parentId ?? null : null;
  const center = new THREE.Vector3();
  for (const o of objs) center.add(new THREE.Vector3().setFromMatrixPosition(worldMatrix(scene, o.id)));
  center.divideScalar(objs.length || 1).applyMatrix4(worldMatrix(scene, group.parentId).invert());
  group.position = center.toArray().map(round) as Vec3;
  let next: SceneData = { ...scene, objects: [...scene.objects, group] };
  for (const id of roots) next = reparent(next, id, group.id);
  return { scene: next, id: group.id };
}

export function ungroup(scene: SceneData, groupId: string): SceneData {
  const group = scene.objects.find((o) => o.id === groupId);
  if (!group) return scene;
  let next = scene;
  for (const child of scene.objects.filter((o) => o.parentId === groupId)) next = reparent(next, child.id, group.parentId);
  return group.kind === 'group' ? removeObjects(next, [groupId]) : next;
}
