/** Gizmo (TransformControls) and Blender-style modal G / R / S. */
import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import type { ObjectData, Vec3 } from '../types';
import { useStore, sceneOf, updateObject, begin, end, cancel, notify, type State } from '../store/editorStore';
import { round } from './ObjectManager';
import type { SceneManager } from './SceneManager';

const DEG = Math.PI / 180;
export type ModalMode = 'translate' | 'rotate' | 'scale';

/** Pick the Euler representation (degrees) closest to the previous value so animation never flips. */
export function nearestEuler(q: THREE.Quaternion, prev: Vec3): Vec3 {
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
  const a = [e.x / DEG, e.y / DEG, e.z / DEG];
  const b = [a[0] + 180, 180 - a[1], a[2] + 180];
  const wrap = (c: number[]) => c.map((v, i) => v + 360 * Math.round((prev[i] - v) / 360)) as Vec3;
  const dist = (c: Vec3) => c.reduce((s, v, i) => s + Math.abs(v - prev[i]), 0);
  const [wa, wb] = [wrap(a), wrap(b)];
  return (dist(wa) <= dist(wb) ? wa : wb).map(round) as Vec3;
}

interface Start { id: string; data: ObjectData; pos: THREE.Vector3; world: THREE.Vector3; quat: THREE.Quaternion; parent: THREE.Matrix4; parentQuat: THREE.Quaternion }
interface Modal {
  mode: ModalMode; starts: Start[]; axis: 0 | 1 | 2 | null; typed: string;
  origin: { x: number; y: number }; angle: number; lastAngle: number;
}

export class TransformManager {
  private gizmo: TransformControls;
  private modal: Modal | null = null;
  private mouse = { x: 0, y: 0, ctrl: false };
  private dragStart: Start[] = [];
  private abort = new AbortController();

  constructor(private engine: SceneManager) {
    const dom = engine.renderer.domElement;
    this.gizmo = new TransformControls(engine.camera, dom);
    this.gizmo.setSize(0.85);
    engine.scene.add(this.gizmo.getHelper());
    this.gizmo.addEventListener('change', () => engine.invalidate());
    this.gizmo.addEventListener('dragging-changed', (ev) => {
      const dragging = ev.value as boolean;
      engine.orbit.enabled = !dragging;
      if (dragging) {
        begin();
        this.dragStart = this.capture();
      } else end();
    });
    this.gizmo.addEventListener('objectChange', () => this.fromGizmo());

    const opt = { capture: true, signal: this.abort.signal };
    window.addEventListener('pointermove', (e) => {
      this.mouse = { x: e.clientX, y: e.clientY, ctrl: e.ctrlKey || e.metaKey };
      this.setSnap(this.mouse.ctrl);
      if (this.modal) this.apply();
    }, opt);
    window.addEventListener('keydown', (e) => this.onKey(e), opt);
    window.addEventListener('keyup', (e) => { if (e.key === 'Control' || e.key === 'Meta') this.setSnap(false); }, opt);
    window.addEventListener('pointerdown', (e) => {
      if (!this.modal) return;
      e.preventDefault();
      e.stopPropagation();
      this.finish(e.button !== 2);
    }, opt);
    window.addEventListener('contextmenu', (e) => { if (this.modal || performance.now() - this.ended < 300) { e.preventDefault(); e.stopPropagation(); } }, opt);
  }

  private ended = -1000;
  get busy() { return !!this.modal || this.gizmo.dragging; }
  get hovering() { return this.gizmo.object !== undefined && this.gizmo.axis !== null; }
  get helper() { return this.gizmo.getHelper(); }
  setCamera(c: THREE.Camera) { this.gizmo.camera = c; }
  dispose() { this.abort.abort(); this.gizmo.dispose(); }

  private setSnap(on: boolean) {
    const p = useStore.getState().prefs;
    this.gizmo.translationSnap = on ? p.snapMove : null;
    this.gizmo.rotationSnap = on ? p.snapRotate * DEG : null;
    this.gizmo.scaleSnap = on ? p.snapScale : null;
  }

  /** Attach the gizmo to the active object (if it is editable). */
  refresh(s: State) {
    const data = sceneOf(s.project);
    const o = data.objects.find((x) => x.id === s.selection[s.selection.length - 1]);
    const node = o && this.engine.entries.get(o.id)?.node;
    if (!node || o.locked || !o.visible || s.tool === 'select' || s.cameraView || s.playing || this.modal) {
      if (this.gizmo.object) this.gizmo.detach();
      return;
    }
    if (this.gizmo.object !== node) this.gizmo.attach(node);
    this.gizmo.setMode(s.tool);
    this.gizmo.setSpace(s.tool === 'scale' ? 'local' : 'world');
  }

  /** Editable selected objects, skipping children of other selected objects. Active object last. */
  private capture(): Start[] {
    const s = useStore.getState(), data = sceneOf(s.project);
    const byId = new Map(data.objects.map((o) => [o.id, o]));
    const chosen = new Set(s.selection);
    this.engine.scene.updateMatrixWorld();
    return s.selection.flatMap((id) => {
      const o = byId.get(id), node = this.engine.entries.get(id)?.node;
      if (!o || !node || o.locked) return [];
      for (let p = o.parentId; p; p = byId.get(p)?.parentId ?? null) if (chosen.has(p)) return [];
      return [{
        id, data: o, pos: node.position.clone(), world: node.getWorldPosition(new THREE.Vector3()), quat: node.quaternion.clone(),
        parent: node.parent!.matrixWorld.clone(), parentQuat: node.parent!.getWorldQuaternion(new THREE.Quaternion()),
      }];
    });
  }

  private fromGizmo() {
    const node = this.gizmo.object;
    if (!node) return;
    const main = this.dragStart.find((s) => s.id === node.userData.id);
    if (!main) return;
    const mode = this.gizmo.getMode();
    if (mode === 'translate') {
      const world = node.position.clone().applyMatrix4(main.parent);
      this.translate(this.dragStart, world.sub(main.world));
    } else if (mode === 'rotate') {
      const q = main.parentQuat.clone().multiply(node.quaternion);
      const delta = q.multiply(main.parentQuat.clone().multiply(main.quat).invert());
      this.rotate(this.dragStart, delta);
    } else {
      const f = node.scale.toArray().map((v, i) => v / (main.data.scale[i] || 1)) as Vec3;
      this.scale(this.dragStart, f);
    }
  }

  private translate(starts: Start[], delta: THREE.Vector3) {
    for (const s of starts) {
      const p = s.world.clone().add(delta).applyMatrix4(s.parent.clone().invert());
      updateObject(s.id, { position: p.toArray().map(round) as Vec3 });
    }
  }
  private rotate(starts: Start[], delta: THREE.Quaternion) {
    for (const s of starts) {
      const local = s.parentQuat.clone().invert().multiply(delta).multiply(s.parentQuat).multiply(s.quat);
      const current = sceneOf(useStore.getState().project).objects.find((o) => o.id === s.id)!;
      updateObject(s.id, { rotation: nearestEuler(local, current.rotation) });
    }
  }
  private scale(starts: Start[], f: Vec3) {
    for (const s of starts) updateObject(s.id, { scale: s.data.scale.map((v, i) => round(v * f[i])) as Vec3 });
  }

  /* ---------- modal ---------- */
  start(mode: ModalMode) {
    if (this.modal || useStore.getState().cameraView) return;
    useStore.setState({ playing: false });
    const starts = this.capture();
    if (!starts.length) return notify('Nothing to transform — select an unlocked object', true);
    begin();
    const rect = this.engine.renderer.domElement.getBoundingClientRect();
    if (!this.mouse.x && !this.mouse.y) this.mouse = { x: rect.left + rect.width * 0.7, y: rect.top + rect.height / 2, ctrl: false };
    const c = this.screen(starts[starts.length - 1].world);
    const lastAngle = Math.atan2(this.mouse.y - c.y, this.mouse.x - c.x);
    this.modal = { mode, starts, axis: null, typed: '', origin: { x: this.mouse.x, y: this.mouse.y }, angle: 0, lastAngle };
    this.engine.orbit.enabled = false;
    this.gizmo.detach();
    this.apply();
  }

  private finish(confirm: boolean) {
    if (!this.modal) return;
    this.modal = null;
    this.ended = performance.now();
    if (confirm) end();
    else cancel();
    useStore.setState({ modalHint: null });
    this.engine.orbit.enabled = true;
    this.refresh(useStore.getState());
    this.engine.invalidate();
  }

  private onKey(e: KeyboardEvent) {
    const m = this.modal;
    if (!m) return;
    e.preventDefault();
    e.stopPropagation();
    const k = e.key.toLowerCase();
    if (k === 'escape') return this.finish(false);
    if (k === 'enter' || k === ' ') return this.finish(true);
    if (k === 'x' || k === 'y' || k === 'z') {
      const axis = 'xyz'.indexOf(k) as 0 | 1 | 2;
      m.axis = m.axis === axis ? null : axis;
    } else if (/^[0-9.]$/.test(k)) m.typed += k;
    else if (k === '-') m.typed = m.typed.startsWith('-') ? m.typed.slice(1) : '-' + m.typed;
    else if (k === 'backspace') m.typed = m.typed.slice(0, -1);
    this.apply();
  }

  private screen(world: THREE.Vector3) {
    const r = this.engine.renderer.domElement.getBoundingClientRect();
    const p = world.clone().project(this.engine.camera);
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }

  private ray(x: number, y: number) {
    const r = this.engine.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.engine.camera);
    return ray.ray;
  }

  private apply() {
    const m = this.modal!;
    const prefs = useStore.getState().prefs;
    const cam = this.engine.camera;
    const pivot = m.starts[m.starts.length - 1].world;
    const snap = (v: number, step: number) => (this.mouse.ctrl ? Math.round(v / step) * step : v);
    const typed = m.typed && !isNaN(Number(m.typed)) ? Number(m.typed) : null;
    const unit = (i: number) => new THREE.Vector3(+(i === 0), +(i === 1), +(i === 2));
    let value = '';

    if (m.mode === 'translate') {
      const delta = new THREE.Vector3();
      if (typed !== null) {
        delta.copy(unit(m.axis ?? 0)).multiplyScalar(typed);
      } else if (m.axis === null) {
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(cam.getWorldDirection(new THREE.Vector3()), pivot);
        const a = this.ray(m.origin.x, m.origin.y).intersectPlane(plane, new THREE.Vector3());
        const b = this.ray(this.mouse.x, this.mouse.y).intersectPlane(plane, new THREE.Vector3());
        if (a && b) delta.copy(b.sub(a));
        delta.set(snap(delta.x, prefs.snapMove), snap(delta.y, prefs.snapMove), snap(delta.z, prefs.snapMove));
      } else {
        // Project mouse movement onto the constrained axis as it appears on screen.
        const a = this.screen(pivot), b = this.screen(pivot.clone().add(unit(m.axis)));
        const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
        if (len > 1) delta.copy(unit(m.axis)).multiplyScalar(snap(((this.mouse.x - m.origin.x) * dx + (this.mouse.y - m.origin.y) * dy) / len, prefs.snapMove));
      }
      this.translate(m.starts, delta);
      value = `D ${delta.x.toFixed(3)}, ${delta.y.toFixed(3)}, ${delta.z.toFixed(3)}`;
    } else if (m.mode === 'rotate') {
      const c = this.screen(pivot);
      const now = Math.atan2(this.mouse.y - c.y, this.mouse.x - c.x);
      let step = now - m.lastAngle;
      step -= Math.PI * 2 * Math.round(step / (Math.PI * 2));
      m.angle += step;
      m.lastAngle = now;
      const toView = cam.getWorldDirection(new THREE.Vector3()).negate();
      const axis = m.axis === null ? toView : unit(m.axis);
      // Screen y points down, so a clockwise drag is a negative turn about the view axis.
      let deg = typed ?? snap((-m.angle / DEG) * (axis.dot(toView) < 0 ? -1 : 1), prefs.snapRotate);
      this.rotate(m.starts, new THREE.Quaternion().setFromAxisAngle(axis, deg * DEG));
      value = `${deg.toFixed(1)}°`;
    } else {
      const c = this.screen(pivot);
      const from = Math.max(20, Math.hypot(m.origin.x - c.x, m.origin.y - c.y));
      const f = typed ?? snap(Math.hypot(this.mouse.x - c.x, this.mouse.y - c.y) / from, prefs.snapScale);
      this.scale(m.starts, [0, 1, 2].map((i) => (m.axis === null || m.axis === i ? f : 1)) as Vec3);
      value = `× ${f.toFixed(3)}`;
    }
    const name = { translate: 'Move', rotate: 'Rotate', scale: 'Scale' }[m.mode];
    useStore.setState({
      modalHint: `${name}${m.axis === null ? '' : ` along ${'XYZ'[m.axis]}`}: ${value}${m.typed ? `  [${m.typed}]` : ''}  ·  X/Y/Z axis · type a value · Click/Enter confirm · Esc/Right-click cancel`,
    });
  }
}
