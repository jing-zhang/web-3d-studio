import { useState } from 'react';
import { Box, Camera, ChevronDown, ChevronRight, Eye, EyeOff, Folder, Lightbulb, Lock, LockOpen, Package, Trash2, Layers } from 'lucide-react';
import type { ObjectData } from '../../types';
import { useStore, useScene, select, setParent, commit, updateObject } from '../../store/editorStore';
import * as om from '../../engine/ObjectManager';
import { command, menuItems, OBJECT_CONTEXT } from '../../utils/commands';
import { openMenu, useUI } from '../ui';

const ICONS = { mesh: Box, light: Lightbulb, camera: Camera, group: Folder, model: Package };
const patch = (id: string, p: Partial<ObjectData>) => commit((s) => ({ ...s, objects: s.objects.map((o) => (o.id === id ? { ...o, ...p } : o)) }));

function Item({ object, depth }: { object: ObjectData; depth: number }) {
  const scene = useScene();
  const selection = useStore((s) => s.selection);
  const renaming = useUI((s) => s.renaming === object.id);
  const [open, setOpen] = useState(true);
  const [over, setOver] = useState(false);
  const kids = scene.objects.filter((o) => o.parentId === object.id);
  const index = selection.indexOf(object.id);
  const Icon = ICONS[object.kind];
  const bg = index < 0 ? 'hover:bg-white/5' : index === selection.length - 1 ? 'bg-[#4772b3]' : 'bg-[#34507a]';

  const rename = (value: string) => {
    useUI.setState({ renaming: null });
    const name = value.trim();
    if (name && name !== object.name) patch(object.id, { name: om.uniqueName(scene, name) });
  };

  return (
    <li role="none">
      <div role="treeitem" aria-selected={index >= 0} tabIndex={0}
        className={`flex items-center gap-1 pr-1 ${bg} ${over ? 'outline outline-1 outline-orange-400' : ''}`} style={{ paddingLeft: depth * 12 + 4 }}
        draggable={!renaming}
        onDragStart={(e) => e.dataTransfer.setData('text/x-object', object.id)}
        onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault(); e.stopPropagation(); setOver(false);
          const id = e.dataTransfer.getData('text/x-object');
          if (id && id !== object.id) setParent(id, object.id);
        }}
        onClick={(e) => select(object.id, e.shiftKey || e.ctrlKey || e.metaKey)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(object.id, e.shiftKey); }
          if (e.key === 'F2') { e.preventDefault(); useUI.setState({ renaming: object.id }); }
        }}
        onDoubleClick={() => useUI.setState({ renaming: object.id })}
        onContextMenu={(e) => { e.preventDefault(); if (index < 0) select(object.id); openMenu(e.clientX, e.clientY, menuItems(OBJECT_CONTEXT)); }}>
        <button aria-label={open ? 'Collapse' : 'Expand'} className={`w-3 shrink-0 ${kids.length ? '' : 'invisible'}`} onClick={(e) => { e.stopPropagation(); setOpen(!open); }}>
          {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        </button>
        <Icon size={13} className={`shrink-0 ${object.id === scene.activeCameraId ? 'text-white' : 'text-orange-300'}`} />
        {renaming ? (
          <input autoFocus aria-label="Object name" className="min-w-0 flex-1" defaultValue={object.name} onClick={(e) => e.stopPropagation()}
            onFocus={(e) => e.target.select()} onBlur={(e) => rename(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') e.currentTarget.value = object.name;
              if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
            }} />
        ) : (
          <span className={`min-w-0 flex-1 truncate py-[3px] ${object.visible ? '' : 'text-neutral-500'}`}>{object.name}{object.id === scene.activeCameraId ? ' ●' : ''}</span>
        )}
        <button title={object.locked ? 'Unlock' : 'Lock'} aria-label={`Lock ${object.name}`} aria-pressed={object.locked} className={object.locked ? 'text-orange-300' : 'opacity-35 hover:opacity-100'}
          onClick={(e) => { e.stopPropagation(); patch(object.id, { locked: !object.locked }); }}>{object.locked ? <Lock size={12} /> : <LockOpen size={12} />}</button>
        <button title={object.visible ? 'Hide' : 'Show'} aria-label={`Show ${object.name}`} aria-pressed={object.visible} className="opacity-70 hover:opacity-100"
          onClick={(e) => { e.stopPropagation(); updateObject(object.id, { visible: !object.visible }); }}>
          {object.visible ? <Eye size={13} /> : <EyeOff size={13} />}</button>
        <button title="Delete" aria-label={`Delete ${object.name}`} className="opacity-35 hover:text-red-400 hover:opacity-100" disabled={object.locked}
          onClick={(e) => { e.stopPropagation(); commit((s) => om.removeObjects(s, [object.id])); useStore.setState({ selection: selection.filter((x) => x !== object.id), keySel: [] }); }}><Trash2 size={12} /></button>
      </div>
      {open && kids.length > 0 && <ul role="group">{kids.map((k) => <Item key={k.id} object={k} depth={depth + 1} />)}</ul>}
    </li>
  );
}

export default function ObjectHierarchy() {
  const scene = useScene();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="panel-title"><span>Outliner</span><button className="btn" title="Group selected (Ctrl+G)" onClick={command('group').run}><Folder size={12} /> Group</button></div>
      <div className="min-h-0 flex-1 overflow-auto py-1" onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { const id = e.dataTransfer.getData('text/x-object'); if (id) setParent(id, null); }}
        onClick={(e) => e.target === e.currentTarget && select(null)}>
        <div className="flex items-center gap-1 px-2 pb-0.5 text-neutral-300"><Layers size={13} />{scene.name}</div>
        <ul role="tree">{scene.objects.filter((o) => !o.parentId).map((o) => <Item key={o.id} object={o} depth={1} />)}</ul>
      </div>
    </div>
  );
}
