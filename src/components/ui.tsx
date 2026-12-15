import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { create } from 'zustand';
import { ChevronDown, ChevronRight, Diamond } from 'lucide-react';
import { begin, end, cancel, useStore, insertKeyframe, commit, refreshAnimation } from '../store/editorStore';
import type { Channel, ObjectData } from '../types';

export type MenuEntry = { label: string; keys?: string; run: () => void; disabled?: boolean } | '-';
export const useUI = create<{
  menu: { x: number; y: number; items: MenuEntry[]; owner?: string } | null;
  dialog: 'search' | 'prefs' | 'help' | null;
  renaming: string | null;
}>(() => ({ menu: null, dialog: null, renaming: null }));
export const openMenu = (x: number, y: number, items: MenuEntry[], owner?: string) => useUI.setState({ menu: { x, y, items, owner } });
export const closeMenu = () => useUI.setState({ menu: null });

export function PopupMenu() {
  const menu = useUI((s) => s.menu);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !menu) return;
    el.style.left = `${Math.max(4, Math.min(menu.x, innerWidth - el.offsetWidth - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(menu.y, innerHeight - el.offsetHeight - 4))}px`;
  }, [menu]);
  useEffect(() => {
    if (!menu) return;
    ref.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([disabled])')?.focus();
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (!ref.current?.contains(t) && !t.closest('[data-menubar]')) closeMenu();
    };
    window.addEventListener('pointerdown', down, true);
    return () => window.removeEventListener('pointerdown', down, true);
  }, [menu]);
  if (!menu) return null;
  return (
    <div ref={ref} className="menu max-h-[calc(100vh-8px)] overflow-auto" role="menu"
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
        e.preventDefault();
        const items = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not([disabled])') ?? []);
        if (!items.length) return;
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 :
          e.key === 'ArrowDown' ? (index + 1) % items.length : (index - 1 + items.length) % items.length;
        items[next]?.focus();
      }}>
      {menu.items.map((it, i) =>
        it === '-' ? <div key={i} className="my-1 h-px bg-neutral-700" /> : (
          <button key={i} role="menuitem" className="menu-item" disabled={it.disabled} onClick={() => { closeMenu(); it.run(); }}>
            <span>{it.label}</span><kbd>{it.keys}</kbd>
          </button>
        ))}
    </div>
  );
}

export function Modal({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    const focusable = () => Array.from(dialog?.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])') ?? []);
    (dialog?.querySelector<HTMLElement>('input, button, select') ?? dialog)?.focus();
    const keydown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); closeRef.current(); return; }
      if (e.key !== 'Tab') return;
      const items = focusable();
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', keydown);
    return () => { document.removeEventListener('keydown', keydown); previous?.focus(); };
  }, []);
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center bg-black/50 pt-[10vh]" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={`flex max-h-[75vh] w-full flex-col overflow-hidden rounded-md border border-black bg-[#2a2a2a] shadow-2xl ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
        <div className="panel-title">{title}<button className="btn" onClick={onClose}>Close</button></div>
        <div className="overflow-auto p-3">{children}</div>
      </div>
    </div>
  );
}

/** Drag sideways to scrub, click to type. One undo step per gesture. */
export function NumberField({ value, onChange, step = 0.1, min = -Infinity, max = Infinity, digits = 3, label, title, disabled }: {
  value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; digits?: number;
  label?: string; title?: string; disabled?: boolean;
}) {
  const [text, setText] = useState<string | null>(null);
  const skip = useRef(false);
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const shown = String(+value.toFixed(digits));

  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX, v0 = value;
    let moved = false;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0;
      if (!moved && Math.abs(dx) < 3) return;
      if (!moved) { moved = true; begin(); }
      onChange(+clamp(v0 + dx * step * (ev.shiftKey ? 0.1 : 0.5)).toFixed(digits));
    };
    const stopDrag = (ev: Event) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stopDrag);
      window.removeEventListener('pointercancel', stopDrag);
      if (moved) ev.type === 'pointercancel' ? cancel() : end();
      else setText(shown);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stopDrag);
    window.addEventListener('pointercancel', stopDrag);
  };
  const submit = () => {
    if (text !== null && !skip.current) {
      const v = Number(text.trim().replace(',', '.'));
      if (text.trim() && Number.isFinite(v) && text !== shown) onChange(clamp(v));
    }
    skip.current = false;
    setText(null);
  };

  return (
    <div className="flex min-w-0 items-center gap-1" title={title}>
      {label && <span className="w-3 shrink-0 text-neutral-400">{label}</span>}
      {text === null ? (
        <div role="spinbutton" aria-label={title ?? label} aria-valuenow={value} aria-valuemin={min === -Infinity ? undefined : min}
          aria-valuemax={max === Infinity ? undefined : max} tabIndex={disabled ? -1 : 0}
          className={`min-w-0 flex-1 truncate rounded-[3px] border border-[#111] bg-[#545454] px-1.5 py-[2px] text-right tabular-nums ${disabled ? 'opacity-50' : 'cursor-ew-resize hover:bg-[#656565]'}`}
          onPointerDown={drag} onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); setText(shown); }
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              begin();
              onChange(clamp(+(value + (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1)).toFixed(digits)));
              end();
            }
            if (e.key === 'PageUp' || e.key === 'PageDown') {
              e.preventDefault();
              begin();
              onChange(clamp(+(value + (e.key === 'PageUp' ? step : -step) * 10).toFixed(digits)));
              end();
            }
            if (e.key === 'Home' || e.key === 'End') {
              e.preventDefault();
              begin();
              onChange(e.key === 'Home' ? min : max);
              end();
            }
          }}>{shown}</div>
      ) : (
        <input autoFocus aria-label={title ?? label} className="min-w-0 flex-1 text-right" value={text}
          onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} onBlur={submit}
          onKeyDown={(e) => {
            if (e.key === 'Escape') skip.current = true;
            if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
          }} />
      )}
    </div>
  );
}

export function ColorField({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return <input type="color" aria-label={label} className="w-full" value={value} onFocus={begin} onBlur={end} onChange={(e) => onChange(e.target.value)} />;
}

export function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[92px_1fr] items-center gap-2 py-[2px]">
      <span className="truncate text-right text-neutral-400">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function Section({ title, children, extra, closed }: { title: string; children: ReactNode; extra?: ReactNode; closed?: boolean }) {
  const [open, setOpen] = useState(!closed);
  return (
    <section className="border-b border-black/60">
      <div className="panel-title">
        <button className="flex flex-1 items-center gap-1 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}{title}
        </button>
        {extra}
      </div>
      {open && <div className="px-2 py-1.5">{children}</div>}
    </section>
  );
}

/** Diamond that shows / toggles the key of one channel at the current frame. */
export function KeyButton({ object, channel }: { object: ObjectData; channel: Channel }) {
  const frame = useStore((s) => s.frame);
  const keys = object.keys[channel];
  const here = keys?.some((k) => k.f === frame);
  const toggle = () => {
    if (!here) return insertKeyframe([channel]);
    commit((s) => ({
      ...s,
      objects: s.objects.map((o) => {
        if (o.id !== object.id) return o;
        const rest = o.keys[channel]!.filter((k) => k.f !== frame);
        const next = { ...o.keys };
        if (rest.length) next[channel] = rest; else delete next[channel];
        return { ...o, keys: next };
      }),
    }));
    refreshAnimation();
  };
  return (
    <button className="p-0.5" title={here ? 'Remove keyframe' : 'Insert keyframe for this property'} aria-label={`Keyframe ${channel}`} onClick={toggle}>
      <Diamond size={11} fill={here ? '#e9c84a' : 'none'} color={keys ? '#e9c84a' : '#888'} />
    </button>
  );
}
