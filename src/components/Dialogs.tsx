import { useState } from 'react';
import { commands } from '../utils/commands';
import { useStore, setPrefs } from '../store/editorStore';
import { INTERPS } from '../engine/AnimationManager';
import type { Interp } from '../types';
import { Modal, NumberField, Row, useUI } from './ui';
import { t } from '../i18n';

function Search({ close }: { close: () => void }) {
  const [q, setQ] = useState('');
  const [index, setIndex] = useState(0);
  const words = q.toLowerCase().split(/\s+/);
  const found = commands.filter((c) => c.id !== 'search' && (!c.enabled || c.enabled()) && words.every((w) => `${c.group} ${c.label}`.toLowerCase().includes(w)));
  const at = Math.min(index, found.length - 1);
  const go = (i: number) => { const c = found[i]; if (c) { close(); c.run(); } };
  return (
    <Modal title="Search Commands" onClose={close}>
      <input autoFocus aria-label="Search commands" className="mb-2 w-full !py-1" placeholder="Type a command…" value={q}
        onChange={(e) => { setQ(e.target.value); setIndex(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setIndex(Math.min(at + 1, found.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setIndex(Math.max(at - 1, 0)); }
          if (e.key === 'Enter') { e.preventDefault(); go(at); }
        }} />
      <div className="max-h-[50vh] overflow-auto">
        {found.map((c, i) => (
          <button key={c.id} ref={(el) => { if (i === at) el?.scrollIntoView({ block: 'nearest' }); }} className={`menu-item ${i === at ? '!bg-[#4772b3]' : ''}`} onClick={() => go(i)}>
            <span><span className="text-neutral-400">{c.group} › </span>{c.label}</span><kbd>{c.keys}</kbd>
          </button>
        ))}
        {!found.length && <p className="text-neutral-500">No matching command.</p>}
      </div>
    </Modal>
  );
}

function Preferences({ close }: { close: () => void }) {
  const prefs = useStore((s) => s.prefs);
  const language = prefs.language;
  return (
    <Modal title={t(language, 'prefs.title', 'Preferences')} onClose={close}>
      <Row label={t(language, 'prefs.language', 'Language')}>
        <select aria-label={t(language, 'prefs.language', 'Language')} className="w-full" value={prefs.language} onChange={(e) => setPrefs({ language: e.target.value as 'en' | 'zh' })}>
          <option value="en">{t(language, 'language.en', 'English')}</option>
          <option value="zh">{t(language, 'language.zh', '中文')}</option>
        </select>
      </Row>
      <Row label={t(language, 'prefs.autosave', 'Autosave')}><label className="flex items-center gap-1.5"><input type="checkbox" checked={prefs.autosave} onChange={(e) => setPrefs({ autosave: e.target.checked })} />{t(language, 'prefs.autosaveHint', 'keep a copy in this browser')}</label></Row>
      <Row label={t(language, 'prefs.grid', 'Grid and axes')}><input type="checkbox" aria-label="Grid" checked={prefs.grid} onChange={(e) => setPrefs({ grid: e.target.checked })} /></Row>
      <Row label={t(language, 'prefs.moveSnap', 'Move snap')}><NumberField title="Move snap" value={prefs.snapMove} min={0.01} max={10} step={0.02} onChange={(snapMove) => setPrefs({ snapMove })} /></Row>
      <Row label={t(language, 'prefs.rotateSnap', 'Rotate snap °')}><NumberField title="Rotate snap" value={prefs.snapRotate} min={1} max={90} step={0.5} onChange={(snapRotate) => setPrefs({ snapRotate })} /></Row>
      <Row label={t(language, 'prefs.scaleSnap', 'Scale snap')}><NumberField title="Scale snap" value={prefs.snapScale} min={0.01} max={1} step={0.01} onChange={(snapScale) => setPrefs({ snapScale })} /></Row>
      <Row label={t(language, 'prefs.newKeys', 'New keys')}>
        <select aria-label="Default interpolation" className="w-full" value={prefs.interp} onChange={(e) => setPrefs({ interp: e.target.value as Interp })}>
          {INTERPS.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
        </select>
      </Row>
      <p className="pt-2 text-neutral-500">{t(language, 'prefs.snapHint', 'Hold Ctrl while moving, rotating or scaling to snap.')}</p>
    </Modal>
  );
}

const HELP: [string, [string, string][]][] = [
  ['Navigate', [['Left drag', 'Orbit'], ['Right / Shift+middle drag', 'Pan'], ['Wheel', 'Zoom'], ['1 / 3 / 7', 'Front / side / top'], ['5', 'Perspective ↔ orthographic'], ['0', 'Camera view'], ['F / Home', 'Frame selected / all'], ['Z', 'Cycle shading']]],
  ['Objects', [['Click / Shift+click', 'Select / multi-select'], ['Shift+A', 'Add menu'], ['G / R / S', 'Move / rotate / scale'], ['then X / Y / Z, numbers', 'Constrain axis, exact value'], ['Alt+G / R / S', 'Reset transform'], ['Shift+D', 'Duplicate'], ['X / Delete', 'Delete'], ['H / Alt+H', 'Hide / show all'], ['Ctrl+G / Alt+P', 'Group / ungroup'], ['F2', 'Rename'], ['N', 'Properties panel'], ['F3', 'Search commands']]],
  ['Animation', [['I or K', 'Insert keyframe'], ['Space', 'Play / pause'], ['← / →', 'Step one frame'], ['↓ / ↑', 'Previous / next key'], ['Drag diamonds', 'Move keys'], ['Ctrl+C / Ctrl+V', 'Copy / paste keys'], ['Delete over timeline', 'Delete keys'], ['Wheel on ruler', 'Zoom timeline'], ['Shift+wheel', 'Scroll timeline']]],
];

export default function Dialogs() {
  const dialog = useUI((s) => s.dialog);
  const close = () => useUI.setState({ dialog: null });
  if (dialog === 'search') return <Search close={close} />;
  if (dialog === 'prefs') return <Preferences close={close} />;
  if (dialog !== 'help') return null;
  return (
    <Modal title="Shortcuts & Help" onClose={close} wide>
      <div className="grid gap-4 sm:grid-cols-3">
        {HELP.map(([title, rows]) => (
          <div key={title}>
            <h3 className="mb-1 font-semibold text-orange-300">{title}</h3>
            {rows.map(([k, v]) => <div key={k} className="mb-1"><div className="text-neutral-100">{k}</div><div className="text-neutral-400">{v}</div></div>)}
          </div>
        ))}
      </div>
      <p className="mt-3 text-neutral-400">Animate: select an object, go to a frame, move it, press I. Go to a later frame, move it again, press I, then press Space.</p>
      <p className="mt-1 text-neutral-400">Y is up (the glTF / Three.js convention). Save your work with File → Save Project; autosave lives only in this browser.</p>
    </Modal>
  );
}
