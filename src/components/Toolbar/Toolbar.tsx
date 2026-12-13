import { MousePointer2, Move3d, Rotate3d, Scale3d, Plus, Diamond, Undo2, Redo2 } from 'lucide-react';
import type { Tool } from '../../types';
import { useStore, undo, redo, insertKeyframe } from '../../store/editorStore';
import { ADD_IDS, menuItems } from '../../utils/commands';
import { openMenu } from '../ui';

const TOOLS: { id: Tool; label: string; Icon: typeof Move3d }[] = [
  { id: 'select', label: 'Select', Icon: MousePointer2 },
  { id: 'translate', label: 'Move gizmo', Icon: Move3d },
  { id: 'rotate', label: 'Rotate gizmo', Icon: Rotate3d },
  { id: 'scale', label: 'Scale gizmo', Icon: Scale3d },
];

export default function Toolbar() {
  const tool = useStore((s) => s.tool);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const cls = 'btn !h-8 !w-8 !p-0';
  return (
    <nav aria-label="Tools" className="flex w-10 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-black bg-[#2b2b2b] py-1.5">
      {TOOLS.map(({ id, label, Icon }) => (
        <button key={id} title={label} aria-label={label} aria-pressed={tool === id} className={`${cls} ${tool === id ? 'on' : ''}`}
          onClick={() => useStore.setState({ tool: id })}><Icon size={17} /></button>
      ))}
      <div className="my-1 h-px w-6 bg-neutral-600" />
      <button title="Add object (Shift+A)" aria-label="Add object" className={cls}
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); openMenu(r.right + 4, r.top, menuItems(ADD_IDS())); }}><Plus size={17} /></button>
      <button title="Insert keyframe (I)" aria-label="Insert keyframe" className={cls} onClick={() => insertKeyframe()}><Diamond size={15} /></button>
      <div className="my-1 h-px w-6 bg-neutral-600" />
      <button title="Undo (Ctrl+Z)" aria-label="Undo" className={cls} disabled={!canUndo} onClick={undo}><Undo2 size={16} /></button>
      <button title="Redo (Ctrl+Shift+Z)" aria-label="Redo" className={cls} disabled={!canRedo} onClick={redo}><Redo2 size={16} /></button>
    </nav>
  );
}
