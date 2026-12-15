import { useEffect, useState } from 'react';
import MenuBar from './components/MenuBar/MenuBar';
import Toolbar from './components/Toolbar/Toolbar';
import Viewport from './components/Viewport/Viewport';
import ObjectHierarchy from './components/ObjectHierarchy/ObjectHierarchy';
import PropertiesPanel from './components/PropertiesPanel/PropertiesPanel';
import Timeline from './components/Timeline/Timeline';
import Dialogs from './components/Dialogs';
import { PopupMenu } from './components/ui';
import { useStore, loadProject, notify, useActive, getAutosave, setAutosave } from './store/editorStore';
import { bindShortcuts } from './utils/keyboardShortcuts';
import { parseProject, serializeProject } from './utils/serialization';

const AUTOSAVE = 'web3d.autosave';

function useAutosave() {
  useEffect(() => {
    void getAutosave(AUTOSAVE).then((saved) => {
      if (saved && useStore.getState().prefs.autosave) {
        try { loadProject(parseProject(saved)); notify('Restored your autosaved project (File → New Project to start over)'); }
        catch { notify('The autosave could not be read', true); }
      }
    });
    let timer = 0, warned = false;
    const save = () => {
      clearTimeout(timer);
      timer = 0;
      const s = useStore.getState();
      if (!s.prefs.autosave || s.txn) return;
      void setAutosave(AUTOSAVE, serializeProject(s.project)).then((ok) => {
        if (!ok && !warned) {
          warned = true;
          notify('Autosave failed (storage is full or blocked). Use File → Save Project.', true);
        }
      });
    };
    const unsubscribe = useStore.subscribe((s, p) => {
      if (s.project === p.project || s.playing) return;
      clearTimeout(timer);
      timer = window.setTimeout(save, 1200);
    });
    const flush = () => timer && save();
    window.addEventListener('pagehide', flush);
    return () => { unsubscribe(); clearTimeout(timer); window.removeEventListener('pagehide', flush); };
  }, []);
}

function Toast() {
  const toast = useStore((s) => s.toast);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!toast) return;
    setShown(true);
    const t = setTimeout(() => setShown(false), toast.error ? 6000 : 3000);
    return () => clearTimeout(t);
  }, [toast]);
  if (!toast || !shown) return null;
  return <div role="status" className={`pointer-events-none fixed left-14 top-20 z-50 max-w-md rounded border px-3 py-1.5 shadow-lg ${toast.error ? 'border-red-800 bg-red-950' : 'border-neutral-700 bg-neutral-900'}`}>{toast.text}</div>;
}

/** Drag handle that resizes a neighbouring panel. */
function Splitter({ vertical, onDrag, onKey }: { vertical?: boolean; onDrag: (e: PointerEvent) => void; onKey: (delta: number) => void }) {
  return (
    <div role="separator" tabIndex={0} aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuemin={vertical ? 200 : 110} aria-valuemax={vertical ? innerWidth * 0.6 : innerHeight * 0.65}
      className={`shrink-0 touch-none bg-black hover:bg-[#4772b3] ${vertical ? 'w-[3px] cursor-col-resize' : 'h-[3px] cursor-row-resize'}`}
      onKeyDown={(e) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        const positive = e.key === 'ArrowRight' || e.key === 'ArrowUp';
        onKey(positive ? 12 : -12);
      }}
      onPointerDown={(e) => {
        e.preventDefault();
        const up = () => { window.removeEventListener('pointermove', onDrag); window.removeEventListener('pointerup', up); };
        window.addEventListener('pointermove', onDrag);
        window.addEventListener('pointerup', up);
      }} />
  );
}

export default function App() {
  const showProps = useStore((s) => s.showProps);
  const hasObject = !!useActive();
  const [side, setSide] = useState(() => (innerWidth < 900 ? 230 : 300));
  const [bottom, setBottom] = useState(() => Math.max(150, Math.round(innerHeight * 0.26)));
  useAutosave();
  useEffect(bindShortcuts, []);

  return (
    <div className="flex h-full flex-col" onContextMenu={(e) => { if (!(e.target as HTMLElement).closest('input')) e.preventDefault(); }}
      // Keyboard shortcuts must keep working after clicking a button, checkbox or slider.
      onPointerUp={(e) => { const t = (e.target as HTMLElement).closest('button, input[type=checkbox], input[type=range]') as HTMLElement | null; if (t) setTimeout(() => t.blur()); }}>
      <MenuBar />
      <div className="flex min-h-0 flex-1">
        <Toolbar />
        <Viewport />
        <Splitter vertical onDrag={(e) => setSide(Math.min(innerWidth * 0.6, Math.max(200, innerWidth - e.clientX)))}
          onKey={(delta) => setSide((value) => Math.min(innerWidth * 0.6, Math.max(200, value + delta)))} />
        <aside className="flex min-h-0 shrink-0 flex-col bg-[#303030]" style={{ width: side, maxWidth: '45vw' }} data-selected={hasObject}>
          <div className={`flex min-h-0 flex-col ${showProps ? 'h-[34%]' : 'flex-1'}`}><ObjectHierarchy /></div>
          {showProps && <><div className="h-[3px] shrink-0 bg-black" /><div className="min-h-0 flex-1" aria-label="Properties"><PropertiesPanel /></div></>}
        </aside>
      </div>
      <Splitter onDrag={(e) => setBottom(Math.min(innerHeight * 0.65, Math.max(110, innerHeight - e.clientY)))}
        onKey={(delta) => setBottom((value) => Math.min(innerHeight * 0.65, Math.max(110, value + delta)))} />
      <div className="shrink-0" style={{ height: bottom }}><Timeline /></div>
      <PopupMenu />
      <Dialogs />
      <Toast />
    </div>
  );
}
