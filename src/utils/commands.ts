/** Every editor action in one place: menus, F3 search, context menus and shortcuts all use this. */
import type { LightType, Shape, Shading } from '../types';
import * as st from '../store/editorStore';
import { useStore, sceneOf, activeObject } from '../store/editorStore';
import { createCamera, createLight, createMesh, baseObject, newProject, lookRotation, round, worldMatrix } from '../engine/ObjectManager';
import { LIGHT_NAMES } from '../engine/LightManager';
import { SHAPES } from '../engine/geometry';
import { engine } from '../engine/SceneManager';
import { nearestEuler } from '../engine/TransformManager';
import { VIEW_DIRS, type ViewName } from '../engine/CameraManager';
import * as THREE from 'three';
import { download, exportGLB, importModel, parseProject, saveProject } from './serialization';
import { demoProject } from './demo';
import { useUI, type MenuEntry } from '../components/ui';
import { t } from '../i18n';

export interface Command { id: string; group: string; label: string; keys?: string; run: () => void; enabled?: () => boolean }

export function pickFile(accept: string, then: (file: File) => void) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.onchange = () => input.files?.[0] && then(input.files[0]);
  input.click();
}
export function openProjectFile(file: File) {
  file.text()
    .then((t) => { st.loadProject(parseProject(t)); engine?.frame([]); st.notify(`Opened ${file.name}`); })
    .catch((e) => st.notify(`Could not open: ${e.message}`, true));
}
const replaceProject = (p: ReturnType<typeof newProject>, question: string) => {
  if (useStore.getState().past.length && !confirm(question)) return;
  st.loadProject(p);
};

const state = () => useStore.getState();
const hasSelection = () => state().selection.length > 0;
const active = () => activeObject(state());

/** New objects appear at the world origin (Blender uses the 3D cursor). */
function add(obj: ReturnType<typeof createMesh>) {
  useStore.setState({ cameraView: false });
  st.addObject(obj);
}

function patchSelected(fn: (o: NonNullable<ReturnType<typeof active>>) => object) {
  const { selection } = state();
  st.begin();
  for (const o of sceneOf(state().project).objects) if (selection.includes(o.id) && !o.locked) st.updateObject(o.id, fn(o));
  st.end();
}

function alignCameraToView() {
  const scene = sceneOf(state().project);
  const sel = active();
  const cam = sel?.camera ? sel : scene.objects.find((o) => o.id === scene.activeCameraId);
  if (!cam || !engine) return st.notify('There is no active camera', true);
  if (cam.locked) return st.notify('The camera is locked', true);
  const { position, quaternion } = engine.viewPose();
  const local = worldMatrix(scene, cam.parentId).invert().multiply(new THREE.Matrix4().compose(position, quaternion, new THREE.Vector3(1, 1, 1)));
  const p = new THREE.Vector3(), q = new THREE.Quaternion();
  local.decompose(p, q, new THREE.Vector3());
  st.updateObject(cam.id, { position: p.toArray().map(round) as [number, number, number], rotation: nearestEuler(q, cam.rotation) });
  useStore.setState({ cameraView: true });
}

function toggleCameraView() {
  const s = state();
  if (!s.cameraView && !sceneOf(s.project).activeCameraId) return st.notify('There is no active camera', true);
  useStore.setState({ cameraView: !s.cameraView });
}

function lookThroughSelected() {
  const o = active();
  if (!o?.camera) return st.notify('Select a camera first', true);
  st.commit((s) => ({ ...s, activeCameraId: o.id }));
  useStore.setState({ cameraView: true });
}

async function renderImage() {
  if (!engine) return;
  const blob = await engine.renderImage();
  if (!blob) return st.notify('Add a camera (and set it active) to render', true);
  download('render.png', blob);
  st.notify('Rendered 1920×1080 PNG from the active camera');
}

function stepKey(dir: 1 | -1) {
  const s = state(), scene = sceneOf(s.project);
  const ids = s.selection.length ? s.selection : scene.objects.map((o) => o.id);
  const frames = scene.objects.filter((o) => ids.includes(o.id)).flatMap((o) => Object.values(o.keys).flatMap((k) => k!.map((x) => x.f)));
  const next = frames.filter((f) => (f - s.frame) * dir > 0).sort((a, b) => (a - b) * dir)[0];
  if (next !== undefined) st.setFrame(next);
}

const list: Command[] = [];
const cmd = (group: string, id: string, label: string, run: () => void, keys?: string, enabled?: () => boolean) =>
  list.push({ group, id, label, run, keys, enabled });

cmd('File', 'new', 'New Project', () => replaceProject(newProject(), 'Start a new project? Unsaved changes will be lost.'));
cmd('File', 'demo', 'Open Demo Animation', () => { replaceProject(demoProject(), 'Replace the current project with the demo?'); engine?.frame([]); });
cmd('File', 'open', 'Open Project…', () => pickFile('.json,application/json', openProjectFile), 'Ctrl+O');
cmd('File', 'save', 'Save Project', saveProject, 'Ctrl+S');
cmd('File', 'export', 'Export Scene (GLB)', () => void exportGLB());
cmd('File', 'import', 'Import Model…', () => pickFile('.glb,.gltf,.obj,.stl', (f) => void importModel(f)));
cmd('File', 'render', 'Render Image (PNG)', () => void renderImage());

cmd('Edit', 'undo', 'Undo', st.undo, 'Ctrl+Z', () => state().past.length > 0);
cmd('Edit', 'redo', 'Redo', st.redo, 'Ctrl+Shift+Z', () => state().future.length > 0);
cmd('Edit', 'duplicate', 'Duplicate', () => { if (st.duplicateSelected()) requestAnimationFrame(() => engine?.transforms.start('translate')); }, 'Shift+D', hasSelection);
cmd('Edit', 'delete', 'Delete', st.deleteSelected, 'X', hasSelection);
cmd('Edit', 'selectAll', 'Select All', st.selectAll, 'A');
cmd('Edit', 'deselect', 'Deselect All', () => st.select(null), 'Alt+A');
cmd('Edit', 'search', 'Search Commands…', () => useUI.setState({ dialog: 'search' }), 'F3');
cmd('Edit', 'prefs', 'Preferences…', () => useUI.setState({ dialog: 'prefs' }));

for (const [shape, def] of Object.entries(SHAPES)) cmd('Add', `add-${shape}`, def.label, () => add(createMesh(shape as Shape)));
for (const type of ['directional', 'point', 'spot', 'ambient', 'hemisphere'] as LightType[])
  cmd('Add', `add-${type}`, type === 'directional' ? 'Sun (Directional) Light' : LIGHT_NAMES[type], () => add(createLight(type)));
cmd('Add', 'add-camera', 'Camera', () => {
  const o = createCamera();
  if (engine && !state().cameraView) {
    const { position, quaternion } = engine.viewPose();
    o.position = position.toArray().map(round) as typeof o.position;
    o.rotation = nearestEuler(quaternion, lookRotation(o.position, [0, 0, 0]));
  }
  add(o);
});
cmd('Add', 'add-empty', 'Empty Group', () => add(baseObject('Group', 'group')));

cmd('Object', 'move', 'Move', () => engine?.transforms.start('translate'), 'G', hasSelection);
cmd('Object', 'rotate', 'Rotate', () => engine?.transforms.start('rotate'), 'R', hasSelection);
cmd('Object', 'scale', 'Scale', () => engine?.transforms.start('scale'), 'S', hasSelection);
cmd('Object', 'resetLoc', 'Reset Location', () => patchSelected(() => ({ position: [0, 0, 0] })), 'Alt+G', hasSelection);
cmd('Object', 'resetRot', 'Reset Rotation', () => patchSelected(() => ({ rotation: [0, 0, 0] })), 'Alt+R', hasSelection);
cmd('Object', 'resetScale', 'Reset Scale', () => patchSelected(() => ({ scale: [1, 1, 1] })), 'Alt+S', hasSelection);
cmd('Object', 'rename', 'Rename', () => useUI.setState({ renaming: active()?.id ?? null }), 'F2', hasSelection);
cmd('Object', 'hide', 'Hide Selected', () => patchSelected(() => ({ visible: false })), 'H', hasSelection);
cmd('Object', 'unhide', 'Show All', () => { st.commit((s) => ({ ...s, objects: s.objects.map((o) => (o.visible ? o : { ...o, visible: true })) })); }, 'Alt+H');
cmd('Object', 'lock', 'Lock / Unlock', () => {
  const o = active();
  if (!o) return;
  const { selection } = state();
  st.commit((s) => ({ ...s, objects: s.objects.map((x) => (selection.includes(x.id) ? { ...x, locked: !o.locked } : x)) }));
}, undefined, hasSelection);
cmd('Object', 'group', 'Group Selected', st.groupSelected, 'Ctrl+G', hasSelection);
cmd('Object', 'ungroup', 'Ungroup / Clear Parent', st.ungroupSelected, 'Alt+P', hasSelection);
cmd('Object', 'setCamera', 'Set as Active Camera', () => { const o = active(); if (o?.camera) st.commit((s) => ({ ...s, activeCameraId: o.id })); }, undefined, () => !!active()?.camera);

cmd('View', 'frameSel', 'Frame Selected', () => engine?.frame(state().selection), 'F');
cmd('View', 'frameAll', 'Frame All', () => engine?.frame([]), 'Home');
for (const [name, keys] of [['front', '1'], ['right', '3'], ['top', '7'], ['back', ''], ['left', ''], ['bottom', '']] as [ViewName, string][])
  if (VIEW_DIRS[name]) cmd('View', `view-${name}`, `${name[0].toUpperCase()}${name.slice(1)} View`, () => engine?.setView(name), keys);
cmd('View', 'ortho', 'Perspective / Orthographic', () => useStore.setState((s) => ({ ortho: !s.ortho, cameraView: false })), '5');
cmd('View', 'camView', 'Camera View', toggleCameraView, '0');
cmd('View', 'lookThrough', 'Look Through Selected Camera', lookThroughSelected, undefined, () => !!active()?.camera);
cmd('View', 'alignCam', 'Align Camera to View', alignCameraToView, 'Ctrl+Alt+0');
cmd('View', 'preview', 'Pin Camera Preview', () => useStore.setState((s) => ({ showPreview: !s.showPreview })));
for (const mode of ['wireframe', 'solid', 'material', 'rendered'] as Shading[])
  cmd('View', `shade-${mode}`, `Shading: ${mode === 'material' ? 'Material Preview' : mode[0].toUpperCase() + mode.slice(1)}`, () => useStore.setState({ shading: mode }));
cmd('View', 'props', 'Toggle Properties Panel', () => useStore.setState((s) => ({ showProps: !s.showProps })), 'N');

cmd('Animation', 'key', 'Insert Keyframe', () => st.insertKeyframe(), 'I', hasSelection);
cmd('Animation', 'play', 'Play / Pause', st.togglePlay, 'Space');
cmd('Animation', 'stop', 'Stop', st.stop);
cmd('Animation', 'prevFrame', 'Previous Frame', () => st.setFrame(state().frame - 1), '←');
cmd('Animation', 'nextFrame', 'Next Frame', () => st.setFrame(state().frame + 1), '→');
cmd('Animation', 'prevKey', 'Previous Keyframe', () => stepKey(-1), '↓');
cmd('Animation', 'nextKey', 'Next Keyframe', () => stepKey(1), '↑');
cmd('Animation', 'copyKeys', 'Copy Keyframes', st.copySelectedKeys, 'Ctrl+C', () => state().keySel.length > 0);
cmd('Animation', 'pasteKeys', 'Paste Keyframes', st.pasteClipboard, 'Ctrl+V', () => state().clipboard.length > 0);
cmd('Animation', 'delKeys', 'Delete Selected Keyframes', st.removeSelectedKeys, 'Delete', () => state().keySel.length > 0);
cmd('Animation', 'loop', 'Toggle Loop', () => useStore.setState((s) => ({ loop: !s.loop })));
cmd('Animation', 'autoKey', 'Toggle Auto Keyframe', () => useStore.setState((s) => ({ autoKey: !s.autoKey })));

cmd('Scene', 'sceneNew', 'New Scene', () => st.addScene(false));
cmd('Scene', 'sceneDup', 'Duplicate Scene', () => st.addScene(true));
cmd('Scene', 'sceneReset', 'Reset Scene', st.resetScene);
cmd('Scene', 'sceneDel', 'Delete Scene', st.deleteScene, undefined, () => state().project.scenes.length > 1);

cmd('Help', 'help', 'Shortcuts & Help', () => useUI.setState({ dialog: 'help' }));

export const commands = list;
export const command = (id: string) => list.find((c) => c.id === id)!;
export function menuItems(ids: string[]): MenuEntry[] {
  return ids.map((id) => {
    if (id === '-') return '-';
    const c = command(id);
    return { label: t(useStore.getState().prefs.language, `command.${id}`, c.label), keys: c.keys, run: c.run, disabled: c.enabled ? !c.enabled() : false };
  });
}
export const ADD_IDS = () => [...list.filter((c) => c.group === 'Add')].flatMap((c) => (c.id === 'add-directional' || c.id === 'add-camera' ? ['-', c.id] : [c.id]));
export const OBJECT_CONTEXT = ['move', 'rotate', 'scale', '-', 'duplicate', 'rename', 'delete', '-', 'key', 'hide', 'lock', '-', 'group', 'ungroup', 'setCamera', 'frameSel'];
