import { Box } from 'lucide-react';
import { begin, commitProject, end, sceneOf, setPrefs, switchScene, useStore } from '../../store/editorStore';
import { ADD_IDS, menuItems } from '../../utils/commands';
import { openMenu, closeMenu, useUI } from '../ui';
import { t } from '../../i18n';

const MENUS: Record<string, () => string[]> = {
  File: () => ['new', 'demo', 'open', 'save', '-', 'import', 'export', 'render'],
  Edit: () => ['undo', 'redo', '-', 'duplicate', 'delete', 'selectAll', 'deselect', '-', 'search', 'prefs'],
  Add: ADD_IDS,
  Object: () => ['move', 'rotate', 'scale', '-', 'resetLoc', 'resetRot', 'resetScale', '-', 'rename', 'hide', 'unhide', 'lock', '-', 'group', 'ungroup', 'setCamera'],
  View: () => ['frameSel', 'frameAll', '-', 'view-front', 'view-back', 'view-right', 'view-left', 'view-top', 'view-bottom', 'ortho', '-', 'camView', 'lookThrough', 'alignCam', 'preview', '-', 'shade-wireframe', 'shade-solid', 'shade-material', 'shade-rendered', 'props'],
  Animation: () => ['key', 'play', 'stop', '-', 'prevFrame', 'nextFrame', 'prevKey', 'nextKey', '-', 'copyKeys', 'pasteKeys', 'delKeys', '-', 'loop', 'autoKey'],
  Scene: () => ['sceneNew', 'sceneDup', 'sceneReset', 'sceneDel'],
  Help: () => ['help', 'search'],
};

export default function MenuBar() {
  const project = useStore((s) => s.project);
  const language = useStore((s) => s.prefs.language);
  const owner = useUI((s) => s.menu?.owner);
  const open = (name: string, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    openMenu(r.left, r.bottom + 2, menuItems(MENUS[name]()), name);
  };
  return (
    <header data-menubar className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-black bg-[#262626] px-2 py-1">
      <Box size={15} className="mr-1 shrink-0 text-orange-400" />
      {Object.keys(MENUS).map((name) => (
        <button key={name} className={`rounded-[3px] px-2 py-0.5 hover:bg-neutral-600 ${owner === name ? 'bg-neutral-600' : ''}`}
          onClick={(e) => (owner === name ? closeMenu() : open(name, e.currentTarget))}
          onPointerEnter={(e) => owner && owner !== name && open(name, e.currentTarget)}>{t(language, `menu.${name}`, name)}</button>
      ))}
      <div className="ml-auto flex shrink-0 items-center gap-1.5 pl-3">
        <select aria-label={t(language, 'language.label', 'Language')} title={t(language, 'language.label', 'Language')}
          value={language} onChange={(e) => setPrefs({ language: e.target.value as 'en' | 'zh' })}>
          <option value="en">{t(language, 'language.en', 'English')}</option>
          <option value="zh">{t(language, 'language.zh', '中文')}</option>
        </select>
        <input aria-label="Project name" title="Project name" className="w-32" value={project.name}
          onFocus={begin} onBlur={end}
          onChange={(e) => commitProject((p) => ({ ...p, name: e.target.value }))} />
        <select aria-label="Scene" title="Active scene" value={project.activeSceneId} onChange={(e) => switchScene(e.target.value)}>
          {project.scenes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <input aria-label="Scene name" title="Rename scene" className="w-24" value={sceneOf(project).name}
          onFocus={begin} onBlur={end}
          onChange={(e) => commitProject((p) => ({ ...p, scenes: p.scenes.map((s) => (s.id === p.activeSceneId ? { ...s, name: e.target.value } : s)) }))} />
      </div>
    </header>
  );
}
