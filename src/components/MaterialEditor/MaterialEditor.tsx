import type { MaterialData, ObjectData } from '../../types';
import { updateObject, begin, end } from '../../store/editorStore';
import { ColorField, KeyButton, NumberField, Row, Section } from '../ui';

export default function MaterialEditor({ object }: { object: ObjectData }) {
  const m = object.material!;
  const set = (p: Partial<MaterialData>) => updateObject(object.id, { material: { ...m, ...p } });
  const off = object.model && !object.model.override;
  const check = (label: string, key: 'transparent' | 'wireframe' | 'flat') => (
    <Row label={label}><input type="checkbox" aria-label={label} checked={m[key]} onChange={(e) => set({ [key]: e.target.checked })} /></Row>
  );
  const slider = (label: string, key: 'metalness' | 'roughness' | 'opacity', disabled = false) => (
    <Row label={label}>
      <div className="flex items-center gap-2">
        <input type="range" aria-label={`${label} slider`} className="min-w-0 flex-1 accent-[#4772b3]" min={0} max={1} step={0.01} value={m[key]} disabled={disabled}
          onPointerDown={begin}
          onPointerUp={end}
          onChange={(e) => set({ [key]: Number(e.target.value) })} />
        <div className="w-14"><NumberField title={label} value={m[key]} step={0.01} min={0} max={1} digits={2} disabled={disabled} onChange={(v) => set({ [key]: v })} /></div>
      </div>
    </Row>
  );
  return (
    <Section title="Material">
      {object.model && (
        <Row label="Override">
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={object.model.override}
            onChange={(e) => updateObject(object.id, { model: { ...object.model!, override: e.target.checked } })} />replace imported materials</label>
        </Row>
      )}
      <fieldset disabled={off} className={off ? 'opacity-40' : ''}>
        <Row label="Base color">
          <div className="flex items-center gap-1"><ColorField label="Base color" value={m.color} onChange={(color) => set({ color })} /><KeyButton object={object} channel="color" /></div>
        </Row>
        {slider('Metallic', 'metalness')}
        {slider('Roughness', 'roughness')}
        {check('Transparency', 'transparent')}
        {slider('Opacity', 'opacity', !m.transparent)}
        {check('Wireframe', 'wireframe')}
        {check('Flat shading', 'flat')}
      </fieldset>
    </Section>
  );
}
