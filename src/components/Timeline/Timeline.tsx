import { useEffect, useRef, useState } from 'react';
import { Play, Pause, Square, SkipBack, SkipForward, ChevronFirst, ChevronLast, Repeat, ChevronDown, ChevronRight, Diamond, CircleDot } from 'lucide-react';
import type { Channel, Interp, ObjectData } from '../../types';
import { useStore, useScene, setFrame, togglePlay, stop, insertKeyframe, commit, begin, end, select, refreshAnimation, removeSelectedKeys, copySelectedKeys, pasteClipboard } from '../../store/editorStore';
import * as anim from '../../engine/AnimationManager';
import { command, menuItems } from '../../utils/commands';
import { NumberField, ColorField, openMenu } from '../ui';
import * as THREE from 'three';
import { t } from '../../i18n';

const LABEL_W = 150;
const PAD = 12;

export default function Timeline() {
  const scene = useScene();
  const language = useStore((s) => s.prefs.language);
  const { start, end: last, fps } = scene.settings;
  const frame = useStore((s) => s.frame);
  const playing = useStore((s) => s.playing);
  const loop = useStore((s) => s.loop);
  const speed = useStore((s) => s.speed);
  const autoKey = useStore((s) => s.autoKey);
  const selection = useStore((s) => s.selection);
  const keySel = useStore((s) => s.keySel);
  const [ppf, setPpf] = useState(0); // pixels per frame; 0 = fit range
  const [offset, setOffset] = useState(0); // first visible frame
  const [width, setWidth] = useState(600);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const track = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);

  const fit = Math.max(0.5, (width - PAD * 2) / Math.max(1, last - start));
  const scale = ppf || fit;
  const first = ppf ? offset : start;
  const x = (f: number) => PAD + (f - first) * scale;
  const visible = (width - PAD * 2) / scale;
  const maxScroll = Math.max(last, ...scene.objects.flatMap((o) => Object.values(o.keys).flatMap((k) => k!.map((q) => q.f))));

  useEffect(() => {
    const ro = new ResizeObserver(() => track.current && setWidth(track.current.clientWidth));
    ro.observe(track.current!);
    return () => ro.disconnect();
  }, []);

  // Wheel zooms around the pointer, shift/horizontal wheel scrolls. Needs a non-passive listener.
  useEffect(() => {
    const el = root.current!;
    const wheel = (e: WheelEvent) => {
      const overLabels = e.clientX - el.getBoundingClientRect().left < LABEL_W;
      if (overLabels && !e.ctrlKey) return;
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault();
        setPpf(scale);
        setOffset(Math.max(0, first + (e.deltaX || e.deltaY) / scale));
      } else if (e.ctrlKey || e.metaKey || !(e.target as HTMLElement).closest('[data-rows]')) {
        e.preventDefault();
        const px = e.clientX - track.current!.getBoundingClientRect().left - PAD;
        const at = first + px / scale;
        const next = Math.min(60, Math.max(0.5, scale * Math.exp(-e.deltaY * 0.0015)));
        setPpf(next);
        setOffset(Math.max(0, at - px / next));
      }
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [scale, first]);

  // Keep the playhead in view while playing or stepping.
  useEffect(() => {
    if (ppf && (frame < offset || frame > offset + visible)) setOffset(Math.max(0, frame - (frame < offset ? visible * 0.9 : visible * 0.1)));
  }, [frame]); // eslint-disable-line

  const drag = (e: React.PointerEvent, move: (ev: PointerEvent) => void, done?: () => void) => {
    e.preventDefault();
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      done?.();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const frameAt = (clientX: number) => Math.max(0, Math.round(first + (clientX - track.current!.getBoundingClientRect().left - PAD) / scale));
  const scrub = (e: React.PointerEvent) => {
    if (e.button === 1) {
      const x0 = e.clientX, f0 = first;
      setPpf(scale);
      return drag(e, (ev) => setOffset(Math.max(0, f0 - (ev.clientX - x0) / scale)));
    }
    if (e.button !== 0) return;
    useStore.setState({ playing: false, keySel: [] });
    setFrame(frameAt(e.clientX));
    drag(e, (ev) => setFrame(frameAt(ev.clientX)));
  };

  const keyDown = (e: React.PointerEvent, ids: string[], owner: string) => {
    e.stopPropagation();
    const s = useStore.getState();
    if (e.button === 2) {
      if (!ids.every((i) => s.keySel.includes(i))) useStore.setState({ keySel: ids });
      return;
    }
    if (e.button !== 0) return;
    const had = ids.every((i) => s.keySel.includes(i));
    if (e.shiftKey) return useStore.setState({ keySel: had ? s.keySel.filter((i) => !ids.includes(i)) : [...s.keySel, ...ids] });
    if (!had) useStore.setState({ keySel: ids });
    if (!s.selection.includes(owner)) select(owner);
    // Drag: always offset from the state at drag start, so passing over keys does not destroy them.
    const x0 = e.clientX;
    const sel = useStore.getState().keySel;
    let base: typeof scene | null = null, applied = 0;
    drag(e, (ev) => {
      const delta = Math.round((ev.clientX - x0) / scale);
      if (delta === applied) return;
      if (!base) { begin(); base = currentScene(); }
      applied = delta;
      const r = anim.moveKeys(base, sel, delta);
      commit(() => r.scene);
      useStore.setState({ keySel: r.sel });
    }, () => { if (base) { end(); refreshAnimation(); } });
  };

  const keyMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    openMenu(e.clientX, e.clientY, [
      ...menuItems(['key', '-', 'copyKeys', 'pasteKeys', 'delKeys', '-']),
      ...anim.INTERPS.map((i) => ({ label: `Interpolation: ${i.label}`, disabled: !useStore.getState().keySel.length, run: () => applyInterp(i.id) })),
    ]);
  };
  const applyInterp = (i: Interp) => { commit((s) => anim.setInterp(s, useStore.getState().keySel, i)); refreshAnimation(); };

  const step = [1, 2, 5, 10, 20, 25, 50, 100, 250, 500, 1000].find((s) => s * scale >= 42) ?? 2000;
  const ticks: number[] = [];
  for (let f = Math.ceil(first / step) * step; x(f) <= width; f += step) ticks.push(f);

  const rows = scene.objects.filter((o) => selection.includes(o.id) || Object.keys(o.keys).length);
  const activeId = selection[selection.length - 1];

  const diamonds = (o: ObjectData, channels: Channel[]) => {
    const frames = new Map<number, string[]>();
    for (const c of channels) for (const k of o.keys[c] ?? []) frames.set(k.f, [...(frames.get(k.f) ?? []), anim.keyId(o.id, c, k.f)]);
    return [...frames].filter(([f]) => x(f) > -8 && x(f) < width + 8).map(([f, ids]) => {
      const on = ids.some((i) => keySel.includes(i));
      return (
        <button key={f} data-key={`${o.name}:${channels.length > 1 ? 'all' : channels[0]}:${f}`} title={`Frame ${f}`} aria-label={`Key ${o.name} frame ${f}`}
          className="absolute top-1/2 h-[9px] w-[9px] -translate-x-1/2 -translate-y-1/2 rotate-45 border border-black"
          style={{ left: x(f), background: on ? '#ffb02e' : '#cfcfcf' }}
          onPointerDown={(e) => keyDown(e, ids, o.id)} onContextMenu={keyMenu} />
      );
    });
  };

  const icon = 'btn !px-1.5';
  return (
    <div ref={root} data-timeline className="flex h-full min-h-0 flex-col bg-[#303030]">
      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-black bg-[#333] px-2 py-1 whitespace-nowrap">
        <button className={`${icon} ${autoKey ? '!bg-red-700' : ''}`} title="Auto keyframe: record changes automatically" aria-label="Auto keyframe" aria-pressed={autoKey} onClick={() => useStore.setState({ autoKey: !autoKey })}><CircleDot size={13} /></button>
        <button className="btn" title={`${t(language, 'timeline.insert', 'Insert Keyframe')} (I)`} onClick={() => insertKeyframe()}><Diamond size={12} />{t(language, 'timeline.insert', 'Insert Keyframe')}</button>
        <span className="mx-auto" />
        <button className={icon} title="Jump to start" aria-label="Jump to start" onClick={() => setFrame(start)}><ChevronFirst size={14} /></button>
        <button className={icon} title="Previous keyframe (↓)" aria-label="Previous keyframe" onClick={command('prevKey').run}><SkipBack size={13} /></button>
        <button className={icon} title="Previous frame (←)" aria-label="Previous frame" onClick={() => setFrame(frame - 1)}>‹</button>
        <button className={`${icon} ${playing ? 'on' : ''}`} title="Play / pause (Space)" aria-label={playing ? 'Pause' : 'Play'} onClick={togglePlay}>{playing ? <Pause size={14} /> : <Play size={14} />}</button>
        <button className={icon} title="Stop" aria-label="Stop" onClick={stop}><Square size={12} /></button>
        <button className={icon} title="Next frame (→)" aria-label="Next frame" onClick={() => setFrame(frame + 1)}>›</button>
        <button className={icon} title="Next keyframe (↑)" aria-label="Next keyframe" onClick={command('nextKey').run}><SkipForward size={13} /></button>
        <button className={icon} title="Jump to end" aria-label="Jump to end" onClick={() => setFrame(last)}><ChevronLast size={14} /></button>
        <button className={`${icon} ${loop ? 'on' : ''}`} title="Loop playback" aria-label="Loop" aria-pressed={loop} onClick={() => useStore.setState({ loop: !loop })}><Repeat size={13} /></button>
        <select aria-label="Playback speed" title="Playback speed" value={speed} onChange={(e) => useStore.setState({ speed: Number(e.target.value) })}>
          {[0.25, 0.5, 1, 1.5, 2, 4].map((v) => <option key={v} value={v}>{v}×</option>)}
        </select>
        <span className="mx-auto" />
        <span className="text-neutral-400">Frame</span><div className="w-14"><NumberField title="Current frame" value={frame} min={0} step={0.2} digits={0} onChange={(v) => setFrame(v)} /></div>
        <span className="text-neutral-400">Start</span><div className="w-12"><NumberField title="Start frame" value={start} min={0} max={last - 1} step={0.2} digits={0} onChange={(v) => commit((s) => ({ ...s, settings: { ...s.settings, start: Math.round(v) } }))} /></div>
        <span className="text-neutral-400">End</span><div className="w-12"><NumberField title="End frame" value={last} min={start + 1} max={100000} step={0.4} digits={0} onChange={(v) => commit((s) => ({ ...s, settings: { ...s.settings, end: Math.round(v) } }))} /></div>
        <span className="text-neutral-500">{fps} fps</span>
        <button className="btn" title="Zoom out" onClick={() => { setOffset(first); setPpf(Math.max(0.5, scale / 1.4)); }}>−</button>
        <button className="btn" title="Zoom in" onClick={() => { setOffset(Math.max(0, frame - visible / 2.8)); setPpf(Math.min(60, scale * 1.4)); }}>+</button>
        <button className="btn" title="Fit frame range" onClick={() => setPpf(0)}>Fit</button>
      </div>

      <div className="flex shrink-0 border-b border-black">
        <div className="shrink-0 border-r border-black px-2 py-0.5 text-neutral-400" style={{ width: LABEL_W }}>Timeline</div>
        <div ref={track} data-ruler className="relative h-6 min-w-0 flex-1 cursor-col-resize overflow-hidden bg-[#252525]" onPointerDown={scrub} onContextMenu={keyMenu}>
          {ticks.map((f) => <span key={f} className="pointer-events-none absolute top-1 -translate-x-1/2 text-[10px] text-neutral-400" style={{ left: x(f) }}>{f}</span>)}
          <span className="pointer-events-none absolute top-0.5 z-10 -translate-x-1/2 rounded bg-[#4772b3] px-1.5 text-[11px] text-white" style={{ left: x(frame) }}>{frame}</span>
        </div>
      </div>

      <div className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto" data-rows>
        <div className="relative min-h-full">
          {/* range shading, grid and playhead */}
          <div className="pointer-events-none absolute inset-y-0 right-0 overflow-hidden" style={{ left: LABEL_W }}>
            <div className="absolute inset-y-0 bg-white/[.035]" style={{ left: x(start), width: Math.max(0, x(last) - x(start)) }} />
            {ticks.map((f) => <div key={f} className="absolute inset-y-0 w-px bg-black/30" style={{ left: x(f) }} />)}
            <div className="absolute inset-y-0 z-10 w-px bg-[#5a8dd6]" style={{ left: x(frame) }} />
          </div>
          {rows.map((o) => {
            const channels = anim.CHANNELS.filter((c) => o.keys[c]);
            const open = o.id === activeId && !collapsed[o.id];
            return (
              <div key={o.id}>
                <div className="flex h-5">
                  <div className={`flex shrink-0 items-center gap-1 border-r border-black px-1 ${selection.includes(o.id) ? 'bg-[#3f4f68]' : 'bg-[#2c2c2c]'}`} style={{ width: LABEL_W }}>
                    <button aria-label={`Channels of ${o.name}`} className={channels.length && o.id === activeId ? '' : 'invisible'} onClick={() => setCollapsed({ ...collapsed, [o.id]: open })}>
                      {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
                    </button>
                    <button className="min-w-0 flex-1 truncate text-left" onClick={(e) => select(o.id, e.shiftKey)}>{o.name}</button>
                  </div>
                  <div className="relative min-w-0 flex-1 overflow-hidden border-b border-black/30" onPointerDown={scrub} onContextMenu={keyMenu}>{diamonds(o, anim.CHANNELS)}</div>
                </div>
                {open && channels.map((c) => (
                  <div key={c} className="flex h-[18px]">
                    <div className="shrink-0 truncate border-r border-black pl-6 text-neutral-400" style={{ width: LABEL_W }}>{anim.CHANNEL_LABEL[c]}</div>
                    <div className="relative min-w-0 flex-1 overflow-hidden" onPointerDown={scrub} onContextMenu={keyMenu}>{diamonds(o, [c])}</div>
                  </div>
                ))}
              </div>
            );
          })}
          {!rows.length && <p className="relative p-2 text-neutral-500">Select an object and press I to insert a keyframe. File → Open Demo Animation shows an example.</p>}
        </div>
      </div>

      <div className="flex shrink-0 items-center" style={{ paddingLeft: LABEL_W }}>
        <input type="range" aria-label="Scroll timeline" className={`h-3 w-full accent-neutral-500 ${ppf ? '' : 'invisible'}`} min={0} step={1} disabled={!ppf}
          max={Math.max(1, Math.ceil(maxScroll - visible + 20), Math.ceil(first))} value={first} onChange={(e) => setOffset(Number(e.target.value))} />
      </div>
      {keySel.length > 0 && <KeyBar applyInterp={applyInterp} />}
    </div>
  );
}

const currentScene = () => {
  const p = useStore.getState().project;
  return p.scenes.find((s) => s.id === p.activeSceneId)!;
};

/** Editor for the selected keyframe(s): frame number, value and interpolation. */
function KeyBar({ applyInterp }: { applyInterp: (i: Interp) => void }) {
  const scene = useScene();
  const keySel = useStore((s) => s.keySel);
  const found = keySel.flatMap((id) => {
    const p = anim.parseKeyId(id);
    const o = scene.objects.find((q) => q.id === p.obj);
    const k = o?.keys[p.channel]?.find((q) => q.f === p.f);
    return k && o ? [{ ...p, k, name: o.name }] : [];
  });
  if (!found.length) return null;
  const firstFrame = Math.min(...found.map((f) => f.f));
  const one = found.length === 1 ? found[0] : null;
  const interps = new Set(found.map((f) => f.k.i));
  const move = (to: number) => {
    let sel = keySel;
    commit((s) => { const r = anim.moveKeys(s, keySel, Math.round(to) - firstFrame); sel = r.sel; return r.scene; });
    useStore.setState({ keySel: sel });
    refreshAnimation();
  };
  const value = (v: number[]) => { commit((s) => anim.setKeyValue(s, keySel, v)); refreshAnimation(); };
  return (
    <div className="flex shrink-0 items-center gap-2 overflow-x-auto border-t border-black bg-[#383838] px-2 py-1 whitespace-nowrap">
      <span className="text-neutral-300">{one ? `${one.name} · ${anim.CHANNEL_LABEL[one.channel]}` : `${found.length} keys`}</span>
      <span className="text-neutral-400">Frame</span><div className="w-14"><NumberField title="Keyframe number" value={firstFrame} min={0} step={0.2} digits={0} onChange={move} /></div>
      {one && (one.channel === 'position' || one.channel === 'rotation' || one.channel === 'scale') && one.k.v.map((v, i) => (
        <div key={i} className="w-20"><NumberField label={'XYZ'[i]} title={`Key value ${'XYZ'[i]}`} value={v} step={one.channel === 'rotation' ? 1 : 0.02}
          onChange={(n) => value(one.k.v.map((q, j) => (j === i ? n : q)))} /></div>
      ))}
      {one?.channel === 'visible' && <label className="flex items-center gap-1"><input type="checkbox" checked={one.k.v[0] > 0.5} onChange={(e) => value([e.target.checked ? 1 : 0])} />Visible</label>}
      {one?.channel === 'color' && <div className="w-16"><ColorField label="Key color" value={'#' + new THREE.Color().fromArray(one.k.v).getHexString()} onChange={(h) => value(new THREE.Color(h).toArray())} /></div>}
      <select aria-label="Interpolation" title="Interpolation to the next key" value={interps.size === 1 ? [...interps][0] : ''} onChange={(e) => applyInterp(e.target.value as Interp)}>
        {interps.size > 1 && <option value="">Mixed</option>}
        {anim.INTERPS.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
      </select>
      <button className="btn" onClick={copySelectedKeys}>Copy</button>
      <button className="btn" onClick={pasteClipboard} title="Paste at the current frame">Paste</button>
      <button className="btn" onClick={removeSelectedKeys}>Delete</button>
    </div>
  );
}
