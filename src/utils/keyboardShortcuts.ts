import { useStore, removeSelectedKeys } from '../store/editorStore';
import { command, menuItems, ADD_IDS } from './commands';
import { openMenu, closeMenu, useUI } from '../components/ui';

const run = (id: string) => {
  const c = command(id);
  if (!c.enabled || c.enabled()) c.run();
};

export function bindShortcuts() {
  const mouse = { x: innerWidth / 2, y: innerHeight / 2, overTimeline: false };
  const move = (e: PointerEvent) => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.overTimeline = !!(e.target as HTMLElement).closest?.('[data-timeline]');
  };
  const key = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    const ui = useUI.getState();
    if (e.key === 'Escape' && (ui.menu || ui.dialog)) { closeMenu(); useUI.setState({ dialog: null }); return; }
    if (t.closest?.('input, textarea, select') || ui.dialog) return;
    const k = e.key.toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    const digit = /^(Digit|Numpad)([0-9])$/.exec(e.code)?.[2];
    let id: string | null = null;

    if (k === 'f3') id = 'search';
    else if (k === 'f2') id = 'rename';
    else if (mod && e.altKey && digit === '0') id = 'alignCam';
    else if (mod) {
      if (k === 'z') id = e.shiftKey ? 'redo' : 'undo';
      else if (k === 'y') id = 'redo';
      else if (k === 's') id = 'save';
      else if (k === 'o') id = 'open';
      else if (k === 'g') id = 'group';
      else if (k === 'c' && useStore.getState().keySel.length) id = 'copyKeys';
      else if (k === 'v' && useStore.getState().clipboard.length) id = 'pasteKeys';
    } else if (e.altKey) {
      // e.code is used because Alt changes the typed character on macOS.
      id = ({ KeyA: 'deselect', KeyG: 'resetLoc', KeyR: 'resetRot', KeyS: 'resetScale', KeyH: 'unhide', KeyP: 'ungroup' } as Record<string, string>)[e.code] ?? null;
    } else if (e.shiftKey && k === 'd') id = 'duplicate';
    else if (e.shiftKey && k === 'a') { e.preventDefault(); return openMenu(mouse.x, mouse.y, menuItems(ADD_IDS())); }
    else if (digit) id = ({ '1': 'view-front', '3': 'view-right', '7': 'view-top', '5': 'ortho', '0': 'camView' } as Record<string, string>)[digit] ?? null;
    else if (k === 'x' || k === 'delete' || k === 'backspace') {
      // Like Blender, the delete key acts on whatever area the pointer is over.
      if (mouse.overTimeline) { e.preventDefault(); return removeSelectedKeys(); }
      id = 'delete';
    } else if (k === ' ') {
      if (t.closest?.('button')) t.blur();
      id = 'play';
    } else if (k === 'z') {
      const order = ['wireframe', 'solid', 'material', 'rendered'] as const;
      useStore.setState((s) => ({ shading: order[(order.indexOf(s.shading) + 1) % 4] }));
      return;
    } else {
      id = ({
        g: 'move', r: 'rotate', s: 'scale', a: 'selectAll', h: 'hide', n: 'props', f: 'frameSel', '.': 'frameSel', home: 'frameAll',
        i: 'key', k: 'key', arrowleft: 'prevFrame', arrowright: 'nextFrame', arrowdown: 'prevKey', arrowup: 'nextKey',
      } as Record<string, string>)[k] ?? null;
    }
    if (!id) return;
    e.preventDefault();
    if (e.repeat && !['prevFrame', 'nextFrame', 'undo', 'redo'].includes(id)) return;
    run(id);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('keydown', key);
  return () => { window.removeEventListener('pointermove', move); window.removeEventListener('keydown', key); };
}
