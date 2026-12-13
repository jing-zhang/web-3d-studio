/** Keyframe evaluation and editing. Pure functions over scene data. */
import * as THREE from 'three';
import type { Channel, Interp, Keyframe, ObjectData, SceneData, Vec3 } from '../types';

export const CHANNELS: Channel[] = ['position', 'rotation', 'scale', 'visible', 'color'];
export const CHANNEL_LABEL: Record<Channel, string> = { position: 'Location', rotation: 'Rotation', scale: 'Scale', visible: 'Visibility', color: 'Color' };
export const INTERPS: { id: Interp; label: string }[] = [
  { id: 'linear', label: 'Linear' }, { id: 'easeIn', label: 'Ease In' }, { id: 'easeOut', label: 'Ease Out' },
  { id: 'easeInOut', label: 'Ease In Out' }, { id: 'constant', label: 'Constant' },
];
const EASE: Record<Interp, (t: number) => number> = {
  linear: (t) => t,
  easeIn: (t) => t * t * t,
  easeOut: (t) => 1 - (1 - t) ** 3,
  easeInOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  constant: () => 0,
};

export function sample(keys: Keyframe[], frame: number): number[] {
  if (frame <= keys[0].f) return keys[0].v;
  const last = keys[keys.length - 1];
  if (frame >= last.f) return last.v;
  let i = 0;
  while (keys[i + 1].f <= frame) i++;
  const a = keys[i], b = keys[i + 1];
  const t = EASE[a.i]((frame - a.f) / (b.f - a.f));
  return a.v.map((v, k) => v + (b.v[k] - v) * t);
}

const linearColor = (hex: string) => new THREE.Color(hex).toArray();
const hexColor = (v: number[]) => '#' + new THREE.Color().fromArray(v).getHexString();

export function readChannel(o: ObjectData, c: Channel): number[] | null {
  if (c === 'visible') return [o.visible ? 1 : 0];
  if (c === 'color') return o.material ? linearColor(o.material.color) : null;
  return [...o[c]];
}

export function evaluateObject(o: ObjectData, frame: number): ObjectData {
  let out = o;
  for (const c of CHANNELS) {
    const keys = o.keys[c];
    if (!keys?.length) continue;
    const v = sample(keys, frame);
    if (c === 'visible') {
      if (out.visible !== v[0] > 0.5) out = { ...out, visible: v[0] > 0.5 };
    } else if (c === 'color') {
      const hex = hexColor(v);
      if (out.material && out.material.color !== hex) out = { ...out, material: { ...out.material, color: hex } };
    } else if (v.some((x, k) => x !== out[c][k])) out = { ...out, [c]: v as Vec3 };
  }
  return out;
}

export function evaluateScene(scene: SceneData, frame: number): SceneData {
  let changed = false;
  const objects = scene.objects.map((o) => {
    const n = evaluateObject(o, frame);
    changed ||= n !== o;
    return n;
  });
  return changed ? { ...scene, objects } : scene;
}

const sortKeys = (keys: Keyframe[]) => [...keys].sort((a, b) => a.f - b.f);
export function putKey(keys: Keyframe[] = [], key: Keyframe) {
  return sortKeys([...keys.filter((k) => k.f !== key.f), key]);
}

export function insertKeys(o: ObjectData, frame: number, channels: Channel[], interp: Interp): ObjectData {
  const keys = { ...o.keys };
  for (const c of channels) {
    const v = readChannel(o, c);
    if (!v) continue;
    const prev = keys[c]?.find((k) => k.f === frame);
    keys[c] = putKey(keys[c], { f: frame, v, i: prev?.i ?? (c === 'visible' ? 'constant' : interp) });
  }
  return { ...o, keys };
}

/** A key selection entry is "objectId|channel|frame". */
export const keyId = (obj: string, c: Channel, f: number) => `${obj}|${c}|${f}`;
export const parseKeyId = (id: string) => {
  const [obj, channel, f] = id.split('|');
  return { obj, channel: channel as Channel, f: Number(f) };
};

function mapSelected(scene: SceneData, sel: string[], fn: (keys: Keyframe[], frames: Set<number>) => Keyframe[]): SceneData {
  const set = sel.map(parseKeyId);
  return {
    ...scene,
    objects: scene.objects.map((o) => {
      const mine = set.filter((s) => s.obj === o.id);
      if (!mine.length) return o;
      const keys = { ...o.keys };
      for (const c of CHANNELS) {
        const frames = new Set(mine.filter((s) => s.channel === c).map((s) => s.f));
        if (!frames.size || !keys[c]) continue;
        const next = fn(keys[c]!, frames);
        if (next.length) keys[c] = next;
        else delete keys[c];
      }
      return { ...o, keys };
    }),
  };
}

export const deleteKeys = (scene: SceneData, sel: string[]) => mapSelected(scene, sel, (keys, fr) => keys.filter((k) => !fr.has(k.f)));
export const setInterp = (scene: SceneData, sel: string[], i: Interp) =>
  mapSelected(scene, sel, (keys, fr) => keys.map((k) => (fr.has(k.f) ? { ...k, i } : k)));
export const setKeyValue = (scene: SceneData, sel: string[], v: number[]) =>
  mapSelected(scene, sel, (keys, fr) => keys.map((k) => (fr.has(k.f) ? { ...k, v } : k)));

/** Shift selected keys in time. Moved keys replace any unselected key they land on. */
export function moveKeys(scene: SceneData, sel: string[], delta: number): { scene: SceneData; sel: string[] } {
  if (!sel.length) return { scene, sel };
  const d = Math.max(delta, -Math.min(...sel.map((s) => parseKeyId(s).f)));
  const next = mapSelected(scene, sel, (keys, fr) => {
    const moved = keys.filter((k) => fr.has(k.f)).map((k) => ({ ...k, f: k.f + d }));
    const taken = new Set(moved.map((k) => k.f));
    return sortKeys([...keys.filter((k) => !fr.has(k.f) && !taken.has(k.f)), ...moved]);
  });
  return { scene: next, sel: sel.map((s) => { const p = parseKeyId(s); return keyId(p.obj, p.channel, p.f + d); }) };
}

export interface ClipKey { obj: string; channel: Channel; offset: number; v: number[]; i: Interp }
export function copyKeys(scene: SceneData, sel: string[]): ClipKey[] {
  if (!sel.length) return [];
  const first = Math.min(...sel.map((s) => parseKeyId(s).f));
  return sel.flatMap((s) => {
    const p = parseKeyId(s);
    const k = scene.objects.find((o) => o.id === p.obj)?.keys[p.channel]?.find((x) => x.f === p.f);
    return k ? [{ obj: p.obj, channel: p.channel, offset: p.f - first, v: [...k.v], i: k.i }] : [];
  });
}
/** Paste at `frame`. Keys copied from a single object go onto `target` if given. */
export function pasteKeys(scene: SceneData, clip: ClipKey[], frame: number, target?: string): { scene: SceneData; sel: string[] } {
  const single = new Set(clip.map((c) => c.obj)).size === 1;
  const sel: string[] = [];
  const objects = scene.objects.map((o) => {
    const mine = clip.filter((c) => (single && target ? o.id === target : o.id === c.obj) && !(c.channel === 'color' && !o.material));
    if (!mine.length) return o;
    const keys = { ...o.keys };
    for (const c of mine) {
      keys[c.channel] = putKey(keys[c.channel], { f: frame + c.offset, v: [...c.v], i: c.i });
      sel.push(keyId(o.id, c.channel, frame + c.offset));
    }
    return { ...o, keys };
  });
  return { scene: { ...scene, objects }, sel };
}
