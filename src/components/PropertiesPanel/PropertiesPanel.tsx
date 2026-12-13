import { useMemo } from 'react';
import * as THREE from 'three';
import type { CameraData, LightData, LightType, ObjectData, SceneSettings, Vec3 } from '../../types';
import { useStore, useScene, useActive, updateObject, commit, setFrame } from '../../store/editorStore';
import { SHAPES } from '../../engine/geometry';
import { focalFromFov, fovFromFocal } from '../../engine/CameraManager';
import { LIGHT_NAMES } from '../../engine/LightManager';
import { uniqueName } from '../../engine/ObjectManager';
import { command } from '../../utils/commands';
import MaterialEditor from '../MaterialEditor/MaterialEditor';
import { ColorField, KeyButton, NumberField, Row, Section } from '../ui';

function Transform({ object }: { object: ObjectData }) {
  const rows = [['Location', 'position', 0.02], ['Rotation °', 'rotation', 1], ['Scale', 'scale', 0.01]] as const;
  return (
    <Section title="Transform">
      {rows.map(([label, key, step]) => (
        <div key={key} className="mb-1.5">
          <div className="mb-0.5 flex items-center justify-between text-neutral-400">{label}<KeyButton object={object} channel={key} /></div>
          <div className="grid grid-cols-3 gap-1">
            {[0, 1, 2].map((i) => (
              <NumberField key={i} label={'XYZ'[i]} title={`${label.replace(' °', '')} ${'XYZ'[i]}`} step={step} value={object[key][i]} disabled={object.locked}
                onChange={(v) => { const next = [...object[key]] as Vec3; next[i] = v; updateObject(object.id, { [key]: next }); }} />
            ))}
          </div>
        </div>
      ))}
    </Section>
  );
}

function Geometry({ object }: { object: ObjectData }) {
  const { shape, params } = object.mesh!;
  const info = useMemo(() => {
    const g = SHAPES[shape].build(params);
    g.computeBoundingBox();
    const size = g.boundingBox!.getSize(new THREE.Vector3());
    const verts = g.attributes.position.count, tris = (g.index ? g.index.count : verts) / 3;
    g.dispose();
    return { verts, tris, size };
  }, [shape, params]);
  return (
    <Section title="Geometry">
      {SHAPES[shape].params.map((p) => (
        <Row key={p.key} label={p.label}>
          <NumberField title={p.label} value={params[p.key]} min={p.min} max={p.max} step={p.int ? 0.2 : 0.02} digits={p.int ? 0 : 3}
            onChange={(v) => updateObject(object.id, { mesh: { shape, params: { ...params, [p.key]: p.int ? Math.round(v) : v } } })} />
        </Row>
      ))}
      <Row label="Vertices">{info.verts}</Row>
      <Row label="Triangles">{info.tris}</Row>
      <Row label="Dimensions">{info.size.toArray().map((v, i) => +(v * Math.abs(object.scale[i])).toFixed(2)).join(' × ')}</Row>
    </Section>
  );
}

function LightSettings({ object }: { object: ObjectData }) {
  const l = object.light!;
  const set = (p: Partial<LightData>) => updateObject(object.id, { light: { ...l, ...p } });
  const shadows = l.type !== 'ambient' && l.type !== 'hemisphere';
  const num = (label: string, key: keyof LightData, step: number, min: number, max: number, digits = 2) => (
    <Row label={label}><NumberField title={label} value={l[key] as number} step={step} min={min} max={max} digits={digits} onChange={(v) => set({ [key]: v })} /></Row>
  );
  return (
    <Section title="Light">
      <Row label="Type">
        <select aria-label="Light type" className="w-full" value={l.type} onChange={(e) => set({ type: e.target.value as LightType })}>
          {Object.entries(LIGHT_NAMES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </Row>
      <Row label={l.type === 'hemisphere' ? 'Sky color' : 'Color'}><ColorField label="Light color" value={l.color} onChange={(color) => set({ color })} /></Row>
      {l.type === 'hemisphere' && <Row label="Ground color"><ColorField label="Ground color" value={l.groundColor} onChange={(groundColor) => set({ groundColor })} /></Row>}
      {num('Intensity', 'intensity', 0.1, 0, 10000)}
      {(l.type === 'point' || l.type === 'spot') && num('Range (0=∞)', 'distance', 0.2, 0, 1000)}
      {l.type === 'spot' && num('Cone angle °', 'angle', 0.5, 1, 89, 1)}
      {l.type === 'spot' && num('Edge softness', 'penumbra', 0.01, 0, 1)}
      {shadows && <Row label="Cast shadow"><input type="checkbox" aria-label="Cast shadow" checked={l.castShadow} onChange={(e) => set({ castShadow: e.target.checked })} /></Row>}
      {shadows && l.castShadow && (<>
        <Row label="Shadow map">
          <select aria-label="Shadow map size" className="w-full" value={l.shadowSize} onChange={(e) => set({ shadowSize: Number(e.target.value) })}>
            {[512, 1024, 2048, 4096].map((n) => <option key={n} value={n}>{n}px</option>)}
          </select>
        </Row>
        {num('Shadow bias', 'shadowBias', 0.0001, -0.05, 0.05, 4)}
        {num('Softness', 'shadowRadius', 0.1, 0, 10)}
      </>)}
      <p className="pt-1 text-neutral-500">Lights and shadows show in Rendered shading.</p>
    </Section>
  );
}

function CameraSettings({ object }: { object: ObjectData }) {
  const c = object.camera!;
  const active = useScene().activeCameraId === object.id;
  const set = (p: Partial<CameraData>) => updateObject(object.id, { camera: { ...c, ...p } });
  return (
    <Section title="Camera">
      <Row label="Field of view °"><NumberField title="Field of view" value={c.fov} min={1} max={160} step={0.5} digits={1} onChange={(fov) => set({ fov })} /></Row>
      <Row label="Focal length mm"><NumberField title="Focal length" value={focalFromFov(c.fov)} min={2.2} max={1000} step={0.5} digits={1} onChange={(mm) => set({ fov: fovFromFocal(mm) })} /></Row>
      <Row label="Near clip"><NumberField title="Near clip" value={c.near} min={0.001} max={1000} step={0.01} onChange={(near) => set({ near })} /></Row>
      <Row label="Far clip"><NumberField title="Far clip" value={c.far} min={0.1} max={100000} step={1} onChange={(far) => set({ far })} /></Row>
      <div className="flex flex-wrap gap-1 pt-1">
        <button className="btn" disabled={active} onClick={command('setCamera').run}>{active ? 'Active camera' : 'Set active'}</button>
        <button className="btn" onClick={command('lookThrough').run}>Look through</button>
        <button className="btn" onClick={command('alignCam').run}>Align to view</button>
      </div>
    </Section>
  );
}

function SceneSettingsPanel({ closed }: { closed: boolean }) {
  const scene = useScene();
  const set = (p: Partial<SceneSettings>) => commit((s) => ({ ...s, settings: { ...s.settings, ...p } }));
  const { settings } = scene;
  return (
    <Section key={String(closed)} title="Scene / World" closed={closed}>
      <Row label="Background"><ColorField label="Background" value={settings.background} onChange={(background) => set({ background })} /></Row>
      <Row label="World light"><NumberField title="World light" value={settings.environment} min={0} max={5} step={0.02} digits={2} onChange={(environment) => set({ environment })} /></Row>
      <Row label="Frame rate"><NumberField title="Frame rate" value={settings.fps} min={1} max={120} step={0.2} digits={0} onChange={(fps) => { set({ fps: Math.round(fps) }); setFrame(useStore.getState().frame); }} /></Row>
      <p className="pt-1 text-neutral-500">Background and world light show in Rendered shading.</p>
    </Section>
  );
}

export default function PropertiesPanel() {
  const object = useActive();
  const scene = useScene();
  const kind = object && (object.mesh ? SHAPES[object.mesh.shape].label + ' mesh' : object.light ? LIGHT_NAMES[object.light.type] : { camera: 'Camera', group: 'Group', model: 'Imported model' }[object.kind as 'camera']);
  return (
    <div className="h-full overflow-auto">
      {object ? (
        <div key={object.id}>
          <Section title="Object">
            <Row label="Name">
              <input aria-label="Name" className="w-full" defaultValue={object.name} key={object.name}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                onBlur={(e) => { const n = e.target.value.trim(); if (n && n !== object.name) updateObject(object.id, { name: uniqueName(scene, n) }); else e.target.value = object.name; }} />
            </Row>
            <Row label="Type">{kind}</Row>
            <Row label="Visible">
              <div className="flex items-center gap-1"><input type="checkbox" aria-label="Visible" checked={object.visible} onChange={(e) => updateObject(object.id, { visible: e.target.checked })} /><KeyButton object={object} channel="visible" /></div>
            </Row>
            <Row label="Locked"><input type="checkbox" aria-label="Locked" checked={object.locked} onChange={(e) => updateObject(object.id, { locked: e.target.checked })} /></Row>
          </Section>
          <Transform object={object} />
          {object.mesh && <Geometry object={object} />}
          {object.material && <MaterialEditor object={object} />}
          {object.light && <LightSettings object={object} />}
          {object.camera && <CameraSettings object={object} />}
        </div>
      ) : <p className="p-3 text-neutral-500">Nothing selected. Click an object in the viewport or outliner.</p>}
      <SceneSettingsPanel closed={!!object} />
    </div>
  );
}
