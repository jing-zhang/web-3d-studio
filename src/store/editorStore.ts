import { create } from 'zustand';
import type { Channel, Interp, ObjectData, Project, SceneData, Shading, Tool } from '../types';
import * as anim from '../engine/AnimationManager';
import * as om from '../engine/ObjectManager';
import type { Language } from '../i18n';

export interface Prefs { autosave: boolean; grid: boolean; snapMove: number; snapRotate: number; snapScale: number; interp: Interp; language: Language }
const DEFAULT_PREFS: Prefs = { autosave: true, grid: true, snapMove: 0.5, snapRotate: 15, snapScale: 0.1, interp: 'easeInOut', language: 'en' };

export const storage = {
  get(key: string) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key: string, value: string) { try { localStorage.setItem(key, value); return true; } catch { return false; } },
};

const AUTOSAVE_DB = 'web3d-studio';
const AUTOSAVE_STORE = 'autosave';
const openAutosaveDb = () => new Promise<IDBDatabase>((resolve, reject) => {
  if (!globalThis.indexedDB) return reject(new Error('IndexedDB is unavailable'));
  const request = indexedDB.open(AUTOSAVE_DB, 1);
  request.onupgradeneeded = () => {
    if (!request.result.objectStoreNames.contains(AUTOSAVE_STORE)) request.result.createObjectStore(AUTOSAVE_STORE);
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

export async function getAutosave(key: string): Promise<string | null> {
  try {
    const db = await openAutosaveDb();
    return await new Promise<string | null>((resolve, reject) => {
      const request = db.transaction(AUTOSAVE_STORE, 'readonly').objectStore(AUTOSAVE_STORE).get(key);
      request.onsuccess = () => resolve(typeof request.result === 'string' ? request.result : null);
      request.onerror = () => reject(request.error);
    });
  } catch {
    return storage.get(key);
  }
}

export async function setAutosave(key: string, value: string): Promise<boolean> {
  try {
    const db = await openAutosaveDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(AUTOSAVE_STORE, 'readwrite');
      tx.objectStore(AUTOSAVE_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch {
    return storage.set(key, value);
  }
}
const loadPrefs = (): Prefs => {
  try {
    const saved = { ...DEFAULT_PREFS, ...JSON.parse(storage.get('web3d.prefs') || '{}') };
    return { ...saved, language: saved.language === 'zh' ? 'zh' : 'en' };
  } catch { return DEFAULT_PREFS; }
};

export interface State {
  project: Project;
  past: Project[];
  future: Project[];
  txn: Project | null;
  selection: string[];
  frame: number;
  playing: boolean;
  loop: boolean;
  speed: number;
  autoKey: boolean;
  tool: Tool;
  shading: Shading;
  ortho: boolean;
  cameraView: boolean;
  showProps: boolean;
  showPreview: boolean;
  keySel: string[];
  clipboard: anim.ClipKey[];
  prefs: Prefs;
  toast: { text: string; error?: boolean; n: number } | null;
  busy: string | null;
  modalHint: string | null;
}

export const useStore = create<State>(() => {
  const project = om.newProject();
  return {
    project, past: [], future: [], txn: null,
    selection: [project.scenes[0].objects[2].id], frame: 1, playing: false, loop: true, speed: 1, autoKey: false,
    tool: 'translate', shading: 'material', ortho: false, cameraView: false, showProps: true, showPreview: false,
    keySel: [], clipboard: [], prefs: loadPrefs(), toast: null, busy: null, modalHint: null,
  };
});

const get = useStore.getState;
const set = useStore.setState;

export const sceneOf = (p: Project): SceneData => p.scenes.find((s) => s.id === p.activeSceneId) ?? p.scenes[0];
export const useScene = () => useStore((s) => sceneOf(s.project));
export const activeObject = (s: State) => sceneOf(s.project).objects.find((o) => o.id === s.selection[s.selection.length - 1]);
export const useActive = () => useStore(activeObject);

export function notify(text: string, error = false) {
  set((s) => ({ toast: { text, error, n: (s.toast?.n ?? 0) + 1 } }));
}
export function setPrefs(patch: Partial<Prefs>) {
  const prefs = { ...get().prefs, ...patch };
  storage.set('web3d.prefs', JSON.stringify(prefs));
  set({ prefs });
}

/* ---------- history ---------- */
const withScene = (p: Project, fn: (s: SceneData) => SceneData): Project => {
  const scene = sceneOf(p), next = fn(scene);
  return next === scene ? p : { ...p, scenes: p.scenes.map((s) => (s.id === scene.id ? next : s)) };
};
const LIMIT = 100;

/** Apply an undoable change to the project (inside a transaction it joins that step). */
export function commitProject(fn: (p: Project) => Project) {
  const { project, past, txn } = get();
  const next = fn(project);
  if (next === project) return;
  if (txn) set({ project: next });
  else set({ project: next, past: [...past.slice(-LIMIT), project], future: [] });
}
export const commit = (fn: (s: SceneData) => SceneData) => commitProject((p) => withScene(p, fn));

export function begin() {
  if (!get().txn) set({ txn: get().project });
}
export function end() {
  const { txn, project, past } = get();
  if (!txn) return;
  set({ txn: null, ...(txn !== project ? { past: [...past.slice(-LIMIT), txn], future: [] } : {}) });
}
export function cancel() {
  const { txn } = get();
  if (txn) set({ project: txn, txn: null });
}

const restore = (project: Project, past: Project[], future: Project[]) => {
  const frame = get().frame;
  const p = withScene(project, (s) => anim.evaluateScene(s, frame));
  const ids = new Set(sceneOf(p).objects.map((o) => o.id));
  set({ project: p, past, future, txn: null, keySel: [], selection: get().selection.filter((id) => ids.has(id)) });
};
export function undo() {
  end();
  const { past, future, project } = get();
  if (past.length) restore(past[past.length - 1], past.slice(0, -1), [project, ...future]);
}
export function redo() {
  const { past, future, project } = get();
  if (future.length) restore(future[0], [...past, project], future.slice(1));
}

/** Replace the whole document (new / open). */
export function loadProject(project: Project) {
  const scene = sceneOf(project);
  const frame = scene.settings.start;
  set({
    project: withScene(project, (s) => anim.evaluateScene(s, frame)), past: [], future: [], txn: null,
    selection: [], keySel: [], frame, playing: false, cameraView: false,
  });
}

/* ---------- time ---------- */
/** Move the playhead. Animated values are written into the scene without creating undo steps. */
export function setFrame(f: number) {
  const frame = Math.max(0, Math.round(f));
  set((s) => ({ frame, project: withScene(s.project, (sc) => anim.evaluateScene(sc, frame)) }));
}
export const refreshAnimation = () => setFrame(get().frame);
export function togglePlay() {
  const { playing, frame } = get();
  const { start, end: last } = sceneOf(get().project).settings;
  if (!playing && (frame < start || frame >= last)) setFrame(start);
  set({ playing: !playing });
}
export function stop() {
  set({ playing: false });
  setFrame(sceneOf(get().project).settings.start);
}

/* ---------- objects ---------- */
export function select(id: string | null, additive = false) {
  const { selection } = get();
  if (!id) return additive ? undefined : set({ selection: [] });
  if (!additive) return set({ selection: [id] });
  const rest = selection.filter((x) => x !== id);
  // Shift-click: toggle if already active, otherwise make it the active one.
  set({ selection: selection[selection.length - 1] === id ? rest : [...rest, id] });
}
export function selectAll() {
  set({ selection: sceneOf(get().project).objects.filter((o) => o.visible && !o.locked).map((o) => o.id) });
}

export function addObject(obj: ObjectData) {
  commit((s) => ({
    ...s,
    objects: [...s.objects, { ...obj, name: om.uniqueName(s, obj.name) }],
    activeCameraId: s.activeCameraId ?? (obj.kind === 'camera' ? obj.id : null),
  }));
  set({ selection: [obj.id] });
}

/** Patch an object. With auto-key on, edited animatable values are keyed at the current frame. */
export function updateObject(id: string, patch: Partial<ObjectData>) {
  const { autoKey, frame, prefs } = get();
  commit((s) => ({
    ...s,
    objects: s.objects.map((o) => {
      if (o.id !== id) return o;
      let next = { ...o, ...patch };
      if (autoKey) {
        const channels = anim.CHANNELS.filter((c) => (c === 'color' ? patch.material && patch.material.color !== o.material?.color : c in patch));
        if (channels.length) next = anim.insertKeys(next, frame, channels, prefs.interp);
      }
      return next;
    }),
  }));
}

export function deleteSelected() {
  const { selection } = get();
  const locked = sceneOf(get().project).objects.filter((o) => selection.includes(o.id) && o.locked);
  const ids = selection.filter((id) => !locked.some((o) => o.id === id));
  if (locked.length) notify(`${locked.length} locked object(s) were not deleted`, true);
  if (!ids.length) return;
  commit((s) => om.removeObjects(s, ids));
  set({ selection: locked.map((o) => o.id), keySel: [] });
}
export function duplicateSelected() {
  const { selection } = get();
  if (!selection.length) return false;
  let ids: string[] = [];
  commit((s) => { const r = om.duplicateObjects(s, selection); ids = r.ids; return r.scene; });
  set({ selection: ids });
  return true;
}
export function groupSelected() {
  const { selection } = get();
  if (!selection.length) return notify('Select objects to group first', true);
  let id = '';
  commit((s) => { const r = om.groupObjects(s, selection); id = r.id; return r.scene; });
  set({ selection: [id] });
}
export function ungroupSelected() {
  const o = activeObject(get());
  if (!o) return;
  const kids = sceneOf(get().project).objects.filter((x) => x.parentId === o.id).map((x) => x.id);
  if (kids.length) { commit((s) => om.ungroup(s, o.id)); set({ selection: kids }); }
  else if (o.parentId) commit((s) => om.reparent(s, o.id, null));
  refreshAnimation();
}
export function setParent(id: string, parentId: string | null) {
  const o = sceneOf(get().project).objects.find((x) => x.id === id);
  commit((s) => om.reparent(s, id, parentId));
  if (o && Object.keys(o.keys).length) notify('Note: existing keyframes are now relative to the new parent');
  refreshAnimation();
}

/* ---------- keyframes ---------- */
export function insertKeyframe(channels?: Channel[]) {
  const { selection, frame, prefs } = get();
  if (!selection.length) return notify('Select an object to keyframe', true);
  commit((s) => ({
    ...s,
    objects: s.objects.map((o) => {
      if (!selection.includes(o.id)) return o;
      const list = channels ?? (['position', 'rotation', 'scale', ...(['visible', 'color'] as Channel[]).filter((c) => o.keys[c])] as Channel[]);
      return anim.insertKeys(o, frame, list, prefs.interp);
    }),
  }));
  notify(`Keyframe inserted at frame ${frame}`);
}
export function removeSelectedKeys() {
  const { keySel } = get();
  if (!keySel.length) return;
  commit((s) => anim.deleteKeys(s, keySel));
  set({ keySel: [] });
  refreshAnimation();
}
export function copySelectedKeys() {
  const clip = anim.copyKeys(sceneOf(get().project), get().keySel);
  if (clip.length) { set({ clipboard: clip }); notify(`Copied ${clip.length} keyframe(s)`); }
}
export function pasteClipboard() {
  const { clipboard, frame, selection } = get();
  if (!clipboard.length) return;
  let sel: string[] = [];
  commit((s) => { const r = anim.pasteKeys(s, clipboard, frame, selection[selection.length - 1]); sel = r.sel; return r.scene; });
  set({ keySel: sel });
  refreshAnimation();
}

/* ---------- scenes ---------- */
export function switchScene(id: string) {
  end();
  set((s) => ({ project: { ...s.project, activeSceneId: id }, selection: [], keySel: [], playing: false, cameraView: false }));
  refreshAnimation();
}
export function addScene(duplicate: boolean) {
  commitProject((p) => {
    const src = sceneOf(p);
    const names = new Set(p.scenes.map((s) => s.name));
    let n = p.scenes.length + 1;
    while (names.has(`Scene ${n}`)) n++;
    const scene = duplicate ? { ...structuredClone(src), id: om.uid(), name: `Scene ${n}` } : om.defaultScene(`Scene ${n}`);
    return { ...p, scenes: [...p.scenes, scene], activeSceneId: scene.id };
  });
  set({ selection: [], keySel: [], cameraView: false });
  refreshAnimation();
}
export function deleteScene() {
  commitProject((p) => {
    if (p.scenes.length < 2) return p;
    const scenes = p.scenes.filter((s) => s.id !== p.activeSceneId);
    return { ...p, scenes, activeSceneId: scenes[0].id };
  });
  set({ selection: [], keySel: [], cameraView: false });
  refreshAnimation();
}
export function resetScene() {
  commit((s) => ({ ...om.defaultScene(s.name), id: s.id }));
  set({ selection: [], keySel: [], cameraView: false });
}
