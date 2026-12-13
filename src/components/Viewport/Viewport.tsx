import { useEffect, useRef, useState } from 'react';
import { Camera, Circle, CircleDot, Globe, PictureInPicture2, Sun, Grid3x3 } from 'lucide-react';
import * as THREE from 'three';
import { SceneManager, engine } from '../../engine/SceneManager';
import type { ViewName } from '../../engine/CameraManager';
import type { Shading } from '../../types';
import { useStore, useScene, useActive, select, setPrefs } from '../../store/editorStore';
import { command, menuItems, ADD_IDS, OBJECT_CONTEXT, openProjectFile } from '../../utils/commands';
import { importModel } from '../../utils/serialization';
import { openMenu } from '../ui';

const SHADING: { id: Shading; label: string; Icon: typeof Sun }[] = [
  { id: 'wireframe', label: 'Wireframe', Icon: Globe },
  { id: 'solid', label: 'Solid', Icon: Circle },
  { id: 'material', label: 'Material preview', Icon: CircleDot },
  { id: 'rendered', label: 'Rendered (scene lights and shadows)', Icon: Sun },
];

/** Clickable X / Y / Z navigation widget that follows the view. */
function AxisWidget() {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!engine) return;
    const axes: [string, number[], string, ViewName][] = [
      ['X', [1, 0, 0], '#e0555d', 'right'], ['Y', [0, 1, 0], '#7cb82f', 'top'], ['Z', [0, 0, 1], '#4a8ae8', 'front'],
      ['', [-1, 0, 0], '#e0555d', 'left'], ['', [0, -1, 0], '#7cb82f', 'bottom'], ['', [0, 0, -1], '#4a8ae8', 'back'],
    ];
    const svg = ref.current!;
    engine.onViewChange = (q) => {
      const inv = q.clone().invert();
      const pts = axes.map((a) => ({ a, v: new THREE.Vector3(...(a[1] as [number, number, number])).applyQuaternion(inv) })).sort((x, y) => x.v.z - y.v.z);
      svg.innerHTML = pts.map(({ a: [label, , color, view], v }) => {
        const x = 40 + v.x * 28, y = 40 - v.y * 28;
        return `<g data-view="${view}" style="cursor:pointer">` +
          (label ? `<line x1="40" y1="40" x2="${x}" y2="${y}" stroke="${color}" stroke-width="2"/>` : '') +
          `<circle cx="${x}" cy="${y}" r="${label ? 8 : 6}" fill="${color}" fill-opacity="${label ? 1 : 0.35}" stroke="${color}"/>` +
          (label ? `<text x="${x}" y="${y + 3.5}" text-anchor="middle" font-size="10" font-weight="700" fill="#111">${label}</text>` : '') + '</g>';
      }).join('');
    };
    engine.invalidate();
  }, []);
  return (
    <svg ref={ref} width="80" height="80" aria-label="View axes" className="absolute right-2 top-10"
      onClick={(e) => { const v = (e.target as Element).closest('[data-view]')?.getAttribute('data-view'); if (v) engine?.setView(v as ViewName); }} />
  );
}

export default function Viewport() {
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const shading = useStore((s) => s.shading);
  const ortho = useStore((s) => s.ortho);
  const cameraView = useStore((s) => s.cameraView);
  const preview = useStore((s) => s.showPreview);
  const grid = useStore((s) => s.prefs.grid);
  const hint = useStore((s) => s.modalHint);
  const busy = useStore((s) => s.busy);
  const frame = useStore((s) => s.frame);
  const scene = useScene();
  const sel = useActive();

  useEffect(() => {
    let manager: SceneManager | undefined;
    try {
      manager = new SceneManager(host.current!);
      setReady(true);
    } catch (e) {
      setError(`Could not start WebGL: ${(e as Error).message}. Enable hardware acceleration or try another browser.`);
    }
    return () => manager?.dispose();
  }, []);

  const down = useRef({ x: 0, y: 0 });
  const context = (e: React.MouseEvent) => {
    e.preventDefault();
    // A right-drag pans; only a right-click opens the menu.
    if (Math.hypot(e.clientX - down.current.x, e.clientY - down.current.y) > 4) return;
    const hit = engine?.pick(e.clientX, e.clientY);
    if (hit && !useStore.getState().selection.includes(hit)) select(hit);
    openMenu(e.clientX, e.clientY, hit ? menuItems(OBJECT_CONTEXT) : [
      ...menuItems(ADD_IDS()), '-', ...menuItems(['selectAll', 'frameAll']),
    ]);
  };
  const drop = (e: React.DragEvent) => {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (!f) return;
    if (f.name.toLowerCase().endsWith('.json')) openProjectFile(f);
    else void importModel(f);
  };

  return (
    <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-[#393939]" onDragOver={(e) => e.preventDefault()} onDrop={drop}>
      <div ref={host} className="absolute inset-0" aria-label="3D viewport"
        onPointerDownCapture={(e) => (down.current = { x: e.clientX, y: e.clientY })} onContextMenu={context} />
      {error && <div className="absolute inset-0 flex items-center justify-center p-8 text-center text-red-300">{error}</div>}

      <div className="pointer-events-none absolute left-3 top-2 drop-shadow-[0_1px_1px_#000]">
        <div>{cameraView ? 'Camera View' : `User ${ortho ? 'Orthographic' : 'Perspective'}`}</div>
        <div className="text-neutral-300">({frame}) {scene.name}{sel ? ` | ${sel.name}` : ''}</div>
      </div>

      <div className="absolute right-2 top-1.5 flex gap-1">
        <button className={`btn ${cameraView ? 'on' : ''}`} title="Camera view (0)" aria-label="Camera view" onClick={command('camView').run}><Camera size={13} /></button>
        <button className={`btn ${preview ? 'on' : ''}`} title="Pin active camera preview" aria-label="Camera preview" onClick={command('preview').run}><PictureInPicture2 size={13} /></button>
        <button className="btn" title="Perspective / orthographic (5)" onClick={command('ortho').run}>{ortho ? 'Ortho' : 'Persp'}</button>
        <button className={`btn ${grid ? 'on' : ''}`} title="Grid and axes" aria-label="Toggle grid"
          onClick={() => setPrefs({ grid: !grid })}><Grid3x3 size={13} /></button>
        <span className="w-1" />
        {SHADING.map(({ id, label, Icon }) => (
          <button key={id} className={`btn ${shading === id ? 'on' : ''}`} title={`${label} (Z cycles)`} aria-label={label} aria-pressed={shading === id}
            onClick={() => useStore.setState({ shading: id })}><Icon size={13} /></button>
        ))}
      </div>

      {ready && <AxisWidget />}
      {cameraView && <FrameGuides />}
      {hint && <div className="absolute inset-x-0 bottom-0 bg-black/75 px-3 py-1 text-center text-orange-200">{hint}</div>}
      {busy && (
        <div role="status" className="absolute left-1/2 top-1/2 flex -translate-x-1/2 -translate-y-1/2 items-center gap-2 rounded bg-black/80 px-4 py-2">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-neutral-500 border-t-white" />{busy}
        </div>
      )}
    </main>
  );
}

/** Thirds, centre and safe-area guides over the camera frame. */
function FrameGuides() {
  const [rect, setRect] = useState({ x: 0, y: 0, w: 0, h: 0 });
  useEffect(() => {
    const update = () => engine && setRect(engine.frameRect());
    update();
    const id = setInterval(update, 200);
    return () => clearInterval(id);
  }, []);
  return (
    <svg className="pointer-events-none absolute" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h }} viewBox="0 0 160 90" preserveAspectRatio="none">
      <g fill="none" stroke="#fff" vectorEffect="non-scaling-stroke">
        <rect x="0" y="0" width="160" height="90" strokeOpacity=".8" strokeWidth=".4" />
        <path d="M53.3 0V90M106.7 0V90M0 30H160M0 60H160" strokeOpacity=".25" strokeWidth=".25" />
        <rect x="8" y="4.5" width="144" height="81" strokeOpacity=".35" strokeWidth=".25" strokeDasharray="2 1.5" />
        <path d="M76 45H84M80 41V49" strokeOpacity=".6" strokeWidth=".3" />
      </g>
    </svg>
  );
}
