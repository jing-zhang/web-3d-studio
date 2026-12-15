/** Owns the renderer and mirrors the store's scene data into real Three.js objects. */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { ObjectData, SceneData } from '../types';
import { useStore, sceneOf, select, setFrame, notify, type State } from '../store/editorStore';
import { SHAPES } from './geometry';
import { applyShading, createStandard, updateStandard } from './MaterialManager';
import { createLight, updateLight, lightHelper } from './LightManager';
import { updateCamera, cameraHelper, RENDER_ASPECT, VIEW_DIRS, type ViewName } from './CameraManager';
import { TransformManager } from './TransformManager';
import { Outline } from './Outline';
import { loadAsset } from './ModelLoader';

const DEG = Math.PI / 180;

interface Entry {
  data: ObjectData;
  node: THREE.Group;
  content?: THREE.Object3D;
  helper?: THREE.Object3D;
  proxy?: THREE.Mesh;
  activeCam?: boolean;
}

const proxyGeo = new THREE.SphereGeometry(0.3, 8, 6);
const proxyMat = new THREE.MeshBasicMaterial({ visible: false });

export let engine: SceneManager | null = null;

export class SceneManager {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly persp = new THREE.PerspectiveCamera(45, 1, 0.05, 2000);
  readonly ortho = new THREE.OrthographicCamera(-5, 5, 5, -5, -1000, 2000);
  camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = this.persp;
  readonly orbit: OrbitControls;
  readonly transforms: TransformManager;
  readonly entries = new Map<string, Entry>();
  onViewChange: ((q: THREE.Quaternion) => void) | null = null;
  private outline = new Outline();
  private helpers = new THREE.Group();
  private studioEnv: THREE.Texture;
  private width = 1;
  private height = 1;
  private dirty = true;
  private clock = performance.now();
  private accumulator = 0;
  private unsubscribe: () => void;
  private observer: ResizeObserver;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.domElement.className = 'absolute inset-0 block touch-none';
    host.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.studioEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const grid = new THREE.GridHelper(40, 40, 0x5c5c5c, 0x4b4b4b);
    const axis = (to: THREE.Vector3, color: number) =>
      new THREE.Line(new THREE.BufferGeometry().setFromPoints([to.clone().negate(), to]), new THREE.LineBasicMaterial({ color }));
    this.helpers.add(grid, axis(new THREE.Vector3(20, 0.002, 0).setY(0.002), 0xc4484f), axis(new THREE.Vector3(0, 0.002, 20), 0x3f77c9), axis(new THREE.Vector3(0, 3, 0), 0x6ba32c));
    this.scene.add(this.helpers);

    this.persp.position.set(3.5, 6.5, 11);
    this.orbit = new OrbitControls(this.persp, this.renderer.domElement);
    this.orbit.target.set(0, 0.8, 0);
    this.orbit.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.ROTATE, RIGHT: THREE.MOUSE.PAN };
    this.orbit.zoomToCursor = true;
    this.orbit.update();
    this.orbit.addEventListener('change', () => this.invalidate());

    this.transforms = new TransformManager(this);
    this.bindPicking();

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();

    this.unsubscribe = useStore.subscribe((s, prev) => this.sync(s, prev));
    this.sync(useStore.getState());
    this.renderer.setAnimationLoop((t) => this.tick(t));
    engine = this;
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    this.unsubscribe();
    this.observer.disconnect();
    this.transforms.dispose();
    this.orbit.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    engine = null;
  }

  invalidate() { this.dirty = true; }

  private resize() {
    this.width = Math.max(1, this.host.clientWidth);
    this.height = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(this.width, this.height);
    this.updateProjection();
    this.invalidate();
  }

  private updateProjection() {
    const aspect = this.width / this.height;
    this.persp.aspect = aspect;
    this.persp.updateProjectionMatrix();
    const h = this.ortho.userData.half ?? 5;
    this.ortho.left = -h * aspect; this.ortho.right = h * aspect; this.ortho.top = h; this.ortho.bottom = -h;
    this.ortho.updateProjectionMatrix();
  }

  private setOrtho(on: boolean) {
    const next = on ? this.ortho : this.persp;
    if (next === this.camera) return;
    const prev = this.camera, target = this.orbit.target;
    const dir = prev.position.clone().sub(target);
    const tan = Math.tan((this.persp.fov * DEG) / 2);
    if (on) {
      this.ortho.userData.half = dir.length() * tan;
      this.ortho.zoom = 1;
      this.ortho.position.copy(prev.position);
    } else {
      const half = (this.ortho.userData.half ?? 5) / this.ortho.zoom;
      this.persp.position.copy(target).add(dir.setLength(half / tan));
    }
    next.quaternion.copy(prev.quaternion);
    this.camera = next;
    this.orbit.object = next;
    this.transforms.setCamera(next);
    this.updateProjection();
    this.orbit.update();
  }

  /* ---------- store → three.js ---------- */
  private sync(s: State, prev?: State) {
    const data = sceneOf(s.project);
    const before = prev && sceneOf(prev.project);
    if (!prev || data !== before || s.shading !== prev.shading) this.syncObjects(data, s, !prev || s.shading !== prev.shading);
    if (!prev || s.ortho !== prev.ortho) this.setOrtho(s.ortho);
    this.helpers.children[0].visible = s.prefs.grid;
    this.orbit.enabled = !s.cameraView && !this.transforms.busy;
    this.transforms.refresh(s);
    this.invalidate();
  }

  private syncObjects(data: SceneData, s: State, reshade: boolean) {
    const rendered = s.shading === 'rendered';
    this.scene.background = new THREE.Color(rendered ? data.settings.background : '#393939');
    this.scene.environment = rendered || s.shading === 'material' ? this.studioEnv : null;
    this.scene.environmentIntensity = rendered ? data.settings.environment : 0.9;

    const seen = new Set(data.objects.map((o) => o.id));
    for (const [id, e] of this.entries) {
      if (seen.has(id)) continue;
      e.node.removeFromParent();
      this.disposeEntry(e);
      this.entries.delete(id);
    }
    for (const o of data.objects) {
      let e = this.entries.get(o.id);
      const activeCam = data.activeCameraId === o.id;
      if (e && e.data === o && !reshade && e.activeCam === activeCam) continue;
      if (!e) {
        e = { data: o, node: new THREE.Group() };
        e.node.userData.id = o.id;
        this.entries.set(o.id, e);
        this.build(e, o, activeCam);
      } else this.update(e, o, activeCam);
      e.data = o;
      e.activeCam = activeCam;
      const n = e.node;
      n.name = o.name;
      n.visible = o.visible;
      n.position.fromArray(o.position);
      n.rotation.set(o.rotation[0] * DEG, o.rotation[1] * DEG, o.rotation[2] * DEG);
      n.scale.fromArray(o.scale);
      this.shade(e, s);
    }
    for (const o of data.objects) {
      const node = this.entries.get(o.id)!.node;
      const parent = (o.parentId && this.entries.get(o.parentId)?.node) || this.scene;
      if (node.parent !== parent) parent.add(node);
    }
  }

  private shade(e: Entry, s: State) {
    if (e.data.light && e.content) e.content.visible = s.shading === 'rendered';
    e.content?.traverse((c) => { if ((c as THREE.Mesh).isMesh) applyShading(c as THREE.Mesh, s.shading); });
  }

  private setHelper(e: Entry, helper: THREE.Object3D) {
    if (e.helper) { e.node.remove(e.helper); this.disposeTree(e.helper); }
    helper.userData.helper = true;
    e.helper = helper;
    e.node.add(helper);
  }

  private addProxy(e: Entry) {
    e.proxy = new THREE.Mesh(proxyGeo, proxyMat);
    e.proxy.userData.proxy = true;
    e.node.add(e.proxy);
  }

  private build(e: Entry, o: ObjectData, activeCam: boolean) {
    if (o.mesh) {
      const mesh = new THREE.Mesh(SHAPES[o.mesh.shape].build(o.mesh.params), createStandard(o.material!));
      mesh.userData.material = mesh.material;
      mesh.castShadow = mesh.receiveShadow = true;
      e.content = mesh;
    } else if (o.light) {
      e.content = createLight(o.light);
      updateLight(e.content as THREE.Light, o.light);
      this.setHelper(e, lightHelper(o));
      this.addProxy(e);
    } else if (o.camera) {
      this.setHelper(e, cameraHelper(o.camera, activeCam));
      this.addProxy(e);
    } else if (o.kind === 'group') {
      const axes = new THREE.AxesHelper(0.35);
      this.setHelper(e, axes);
      this.addProxy(e);
    } else if (o.model) this.buildModel(e, o);
    if (e.content) e.node.add(e.content);
  }

  private buildModel(e: Entry, o: ObjectData) {
    const asset = useStore.getState().project.assets[o.model!.assetId];
    if (!asset) return;
    useStore.setState({ busy: `Loading ${asset.name}…` });
    loadAsset(o.model!.assetId, asset)
      .then((template) => {
        if (this.entries.get(o.id) !== e) return;
        const copy = cloneSkinned(template);
        copy.traverse((c) => {
          const m = c as THREE.Mesh;
          if (!m.isMesh) return;
          m.userData.original = m.material;
          m.userData.material = m.material;
          m.castShadow = m.receiveShadow = true;
        });
        e.content = copy;
        e.node.add(copy);
        this.overrideModel(e, e.data);
        this.shade(e, useStore.getState());
        this.invalidate();
      })
      .catch((err) => notify(`Could not load ${asset.name}: ${err.message ?? err}`, true))
      .finally(() => useStore.setState({ busy: null }));
  }

  private overrideModel(e: Entry, o: ObjectData) {
    e.content?.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.isMesh) return;
      if (o.model!.override && o.material) {
        const own = (m.userData.override ??= createStandard(o.material)) as THREE.MeshStandardMaterial;
        updateStandard(own, o.material);
        m.userData.material = own;
      } else m.userData.material = m.userData.original;
    });
  }

  private update(e: Entry, o: ObjectData, activeCam: boolean) {
    const old = e.data;
    if (o.mesh) {
      const mesh = e.content as THREE.Mesh;
      if (o.mesh !== old.mesh) { mesh.geometry.dispose(); mesh.geometry = SHAPES[o.mesh.shape].build(o.mesh.params); }
      if (o.material !== old.material) updateStandard(mesh.userData.material, o.material!);
    } else if (o.light) {
      if (o.light !== old.light) {
        if (o.light.type !== old.light!.type) {
          e.node.remove(e.content!);
          (e.content as THREE.Light).dispose();
          e.content = createLight(o.light);
          e.node.add(e.content);
        }
        updateLight(e.content as THREE.Light, o.light);
        this.setHelper(e, lightHelper(o));
      }
    } else if (o.camera) {
      if (o.camera !== old.camera || activeCam !== e.activeCam) this.setHelper(e, cameraHelper(o.camera, activeCam));
    } else if (o.model && (o.model !== old.model || o.material !== old.material)) this.overrideModel(e, o);
  }

  private disposeTree(root: THREE.Object3D) {
    root.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.geometry || m.geometry === proxyGeo) return;
      m.geometry.dispose();
      (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose());
    });
  }
  private disposeEntry(e: Entry) {
    // Child objects have their own entries; only release what this entry created.
    if (e.data.mesh && e.content) { (e.content as THREE.Mesh).geometry.dispose(); ((e.content as THREE.Mesh).userData.material as THREE.Material).dispose(); }
    if (e.data.light) (e.content as THREE.Light).dispose();
    if (e.data.model) this.disposeTree(e.node);
    if (e.helper) this.disposeTree(e.helper);
  }

  /* ---------- picking ---------- */
  private bindPicking() {
    const el = this.renderer.domElement;
    let down: { x: number; y: number; button: number } | null = null;
    el.addEventListener('pointerdown', (ev) => {
      down = this.transforms.busy || this.transforms.hovering ? null : { x: ev.clientX, y: ev.clientY, button: ev.button };
    });
    el.addEventListener('pointerup', (ev) => {
      if (!down || down.button !== 0 || ev.button !== 0) return;
      if (Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 4) return;
      select(this.pick(ev.clientX, ev.clientY), ev.shiftKey);
    });
  }

  pick(clientX: number, clientY: number): string | null {
    const s = useStore.getState();
    const r = this.renderer.domElement.getBoundingClientRect();
    let x = clientX - r.left, y = clientY - r.top, w = r.width, h = r.height;
    let cam: THREE.Camera = this.camera;
    if (s.cameraView) {
      const shot = this.shotCamera(s);
      if (shot) { const f = this.frameRect(); x -= f.x; y -= f.y; w = f.w; h = f.h; cam = shot; }
    }
    const ray = new THREE.Raycaster();
    this.scene.updateMatrixWorld();
    ray.setFromCamera(new THREE.Vector2((x / w) * 2 - 1, -(y / h) * 2 + 1), cam);
    const targets: THREE.Object3D[] = [];
    const locked = new Set(sceneOf(s.project).objects.filter((o) => o.locked).map((o) => o.id));
    for (const [id, e] of this.entries) {
      if (locked.has(id) || !this.isShown(e.node)) continue;
      if (e.proxy && !(s.cameraView)) targets.push(e.proxy);
      if (e.content && !e.data.light) e.content.traverse((c) => { if ((c as THREE.Mesh).isMesh) targets.push(c); });
    }
    let hit: THREE.Object3D | null = ray.intersectObjects(targets, false)[0]?.object ?? null;
    while (hit && !hit.userData.id) hit = hit.parent;
    return hit?.userData.id ?? null;
  }

  private isShown(o: THREE.Object3D | null) {
    for (; o; o = o.parent) if (!o.visible) return false;
    return true;
  }

  /* ---------- views ---------- */
  setView(name: ViewName) {
    useStore.setState({ cameraView: false, ortho: true });
    const d = this.camera.position.distanceTo(this.orbit.target) || 10;
    this.camera.position.set(...VIEW_DIRS[name]).normalize().multiplyScalar(d).add(this.orbit.target);
    this.orbit.update();
    this.invalidate();
  }

  frame(ids: string[]) {
    useStore.setState({ cameraView: false });
    const box = new THREE.Box3();
    this.scene.updateMatrixWorld();
    for (const [id, e] of this.entries) {
      // "Frame all" ignores cameras and locked backdrops such as ground planes.
      if (ids.length ? !ids.includes(id) : e.data.locked || e.data.camera) continue;
      if (e.content && !e.data.light) box.expandByObject(e.content);
      else box.expandByPoint(e.node.getWorldPosition(new THREE.Vector3()));
    }
    if (box.isEmpty()) return;
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const radius = Math.max(sphere.radius, 0.5);
    const dir = this.camera.position.clone().sub(this.orbit.target).normalize();
    this.orbit.target.copy(sphere.center);
    this.camera.position.copy(sphere.center).addScaledVector(dir, (radius / Math.sin((this.persp.fov * DEG) / 2)) * 1.2);
    if (this.camera === this.ortho) { this.ortho.userData.half = radius * 1.3; this.ortho.zoom = 1; this.updateProjection(); }
    this.orbit.update();
    this.invalidate();
  }

  /** World transform of the editor view, used to snap a scene camera to it. */
  viewPose() {
    return { position: this.camera.position.clone(), quaternion: this.camera.quaternion.clone() };
  }

  /* ---------- cameras ---------- */
  private shotCamera(s: State, id = sceneOf(s.project).activeCameraId): THREE.PerspectiveCamera | null {
    const e = id ? this.entries.get(id) : undefined;
    if (!e?.data.camera) return null;
    const cam = new THREE.PerspectiveCamera();
    updateCamera(cam, e.data.camera);
    this.scene.updateMatrixWorld();
    e.node.matrixWorld.decompose(cam.position, cam.quaternion, new THREE.Vector3());
    cam.updateMatrixWorld();
    return cam;
  }

  /** Letterboxed 16:9 area (CSS px, top-left origin) used by the camera view. */
  frameRect() {
    const pad = 16, top = 44; // keep clear of the viewport header
    let w = this.width - pad * 2, h = w / RENDER_ASPECT;
    if (h > this.height - top - pad) { h = this.height - top - pad; w = h * RENDER_ASPECT; }
    w = Math.max(10, w); h = Math.max(10, h);
    return { x: (this.width - w) / 2, y: top + (this.height - top - pad - h) / 2, w, h };
  }

  private withoutHelpers(fn: () => void) {
    const hidden: THREE.Object3D[] = [this.helpers, this.transforms.helper];
    for (const e of this.entries.values()) if (e.helper) hidden.push(e.helper);
    const was = hidden.map((o) => o.visible);
    hidden.forEach((o) => (o.visible = false));
    fn();
    hidden.forEach((o, i) => (o.visible = was[i]));
  }

  /** Render the active camera to a PNG. */
  renderImage(width = 1920, height = 1080): Promise<Blob | null> {
    const s = useStore.getState();
    const cam = this.shotCamera(s);
    if (!cam) return Promise.resolve(null);
    const all = { ...s, shading: 'rendered' as const };
    this.syncObjects(sceneOf(s.project), all, true);
    const ratio = this.renderer.getPixelRatio();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    let done!: Promise<Blob | null>;
    this.withoutHelpers(() => {
      this.renderer.render(this.scene, cam);
      done = new Promise((res) => this.renderer.domElement.toBlob(res, 'image/png'));
    });
    this.renderer.setPixelRatio(ratio);
    this.syncObjects(sceneOf(s.project), s, true);
    this.resize();
    return done;
  }

  /* ---------- loop ---------- */
  private tick(time: number) {
    const dt = Math.min(0.25, Math.max(0, (time - this.clock) / 1000));
    this.clock = time;
    this.advance(dt);
    if (!this.dirty) return;
    this.dirty = false;
    this.draw();
  }

  private advance(dt: number) {
    const s = useStore.getState();
    if (!s.playing) { this.accumulator = 0; return; }
    const { start, end, fps } = sceneOf(s.project).settings;
    this.accumulator += dt * fps * s.speed;
    const steps = Math.floor(this.accumulator);
    if (!steps) return;
    this.accumulator -= steps;
    let f = s.frame + steps;
    if (f > end) {
      if (s.loop) f = start + ((f - start) % Math.max(1, end - start + 1));
      else { f = end; useStore.setState({ playing: false }); }
    }
    setFrame(f);
  }

  private draw() {
    const r = this.renderer, s = useStore.getState(), data = sceneOf(s.project);
    r.setScissorTest(false);
    r.setViewport(0, 0, this.width, this.height);
    const shot = s.cameraView ? this.shotCamera(s) : null;
    let cam: THREE.Camera = this.camera;
    let rect = { x: 0, y: 0, w: this.width, h: this.height };
    if (shot) {
      cam = shot;
      rect = this.frameRect();
      r.setClearColor(0x161616);
      r.clear();
      r.setViewport(rect.x, this.height - rect.y - rect.h, rect.w, rect.h);
      r.setScissor(rect.x, this.height - rect.y - rect.h, rect.w, rect.h);
      r.setScissorTest(true);
      this.withoutHelpers(() => r.render(this.scene, cam));
    } else r.render(this.scene, cam);

    const selected: { object: THREE.Object3D; active: boolean }[] = [];
    s.selection.forEach((id, i) => {
      const e = this.entries.get(id);
      if (e?.content && !e.data.light && this.isShown(e.node)) selected.push({ object: e.content, active: i === s.selection.length - 1 });
    });
    this.outline.render(r, cam, selected, rect, this.height);
    // Selected non-mesh objects are tinted through their helper lines.
    for (const [id, e] of this.entries) {
      const m = (e.helper as THREE.LineSegments | undefined)?.material as THREE.LineBasicMaterial | undefined;
      if (!m || e.data.kind === 'group') continue;
      m.userData.base ??= m.color.getHex();
      m.color.setHex(s.selection.includes(id) ? 0xff9a2e : m.userData.base);
    }

    const sel = data.objects.find((o) => o.id === s.selection[s.selection.length - 1]);
    const previewId = sel?.camera ? sel.id : s.showPreview ? data.activeCameraId : null;
    const preview = previewId && !shot ? this.shotCamera(s, previewId) : null;
    if (preview) {
      const w = Math.min(260, this.width * 0.4), h = w / RENDER_ASPECT;
      // Light border around the inset.
      r.setScissor(this.width - w - 11, 9, w + 2, h + 2);
      r.setScissorTest(true);
      r.setClearColor(0xbbbbbb);
      r.clear(true, false, false);
      r.setViewport(this.width - w - 10, 10, w, h);
      r.setScissor(this.width - w - 10, 10, w, h);
      r.setScissorTest(true);
      this.withoutHelpers(() => r.render(this.scene, preview));
    }
    r.setScissorTest(false);
    this.host.style.setProperty('--preview', preview ? '1' : '0');
    this.onViewChange?.(cam.quaternion);
  }
}
