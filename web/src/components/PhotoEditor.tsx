/**
 * The markup window for a photo that's attached but not sent yet (✎ on it above the message box): crop,
 * turn, pen, marker, arrow, box, circle, hide (big blocks), and text. The drawing itself is in markup.ts.
 *
 * What's on the photo is one value (Markup) that's replaced on every change, so undo is a list of them.
 * It's kept with the attachment: opening the photo again goes on where you left off, from the original.
 */
import { type PointerEvent as RPointerEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { EMPTY, FONTS, type Markup, type Pt, type Rect, type Shape, type TextShape, cropOf, finishedPhoto, layoutText, paint, turnMarkup, turnedPhoto, unitOf } from '../markup';
import { Icon } from './ui';

type Tool = 'crop' | 'pen' | 'marker' | 'arrow' | 'box' | 'circle' | 'hide' | 'text';
const TOOLS: { id: Tool; label: string; icon: string }[] = [
  { id: 'crop', label: 'Crop', icon: 'crop' },
  { id: 'pen', label: 'Pen', icon: 'pencil' },
  { id: 'marker', label: 'Marker', icon: 'marker' },
  { id: 'arrow', label: 'Arrow', icon: 'arrow' },
  { id: 'box', label: 'Box', icon: 'box' },
  { id: 'circle', label: 'Circle', icon: 'circle' },
  { id: 'text', label: 'Text', icon: 'text' },
  { id: 'hide', label: 'Hide', icon: 'hide' },
];
const COLORS = ['#ffffff', '#000000', '#e53935', '#fb8c00', '#fdd835', '#43a047', '#1e88e5', '#8e24aa'];
const MIN_CROP = 16;

interface History {
  past: Markup[];
  now: Markup;
  next: Markup[];
  step: string | null; // changes with the same name in a row (typing, a slider) are one step
}
let shapeId = 0;

export function PhotoEditor({ source, initial, onDone, onClose }: { source: File; initial?: Markup; onDone: (file: File, markup: Markup) => void; onClose: () => void }) {
  const start = initial ?? EMPTY;
  const [bmp, setBmp] = useState<ImageBitmap | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [hist, setHist] = useState<History>({ past: [], now: start, next: [], step: null });
  const [live, setLive] = useState<Markup | null>(null); // while dragging: not a step yet
  const [tool, setTool] = useState<Tool>('pen');
  const [drawColor, setDrawColor] = useState('#e53935');
  const [lastFont, setLastFont] = useState<TextShape['font']>('plain');
  const [textColor, setTextColor] = useState<string | null>(null); // null: not chosen, so it goes with the font
  const textColorFor = (f: TextShape['font']) => textColor ?? (f === 'impact' ? '#ffffff' : '#e53935'); // Impact: white with a black edge, like a meme
  const color = tool === 'text' ? textColorFor(lastFont) : drawColor;
  const [sizes, setSizes] = useState<Record<Tool, number>>({ crop: 0, pen: 20, marker: 25, arrow: 25, box: 20, circle: 20, hide: 30, text: 40 });
  const [selected, setSelected] = useState<number | null>(null); // a text
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const textBox = useRef<HTMLTextAreaElement>(null);
  const [room, setRoom] = useState({ w: 0, h: 0 });
  const [, setFonts] = useState(0); // the Impact lookalike is in: draw again
  const doc = live ?? hist.now;

  useEffect(() => {
    let gone = false;
    let made: ImageBitmap | null = null;
    createImageBitmap(source).then(
      (b) => (gone ? b.close() : ((made = b), setBmp(b))),
      () => !gone && setError('This browser can’t open this kind of photo to edit it. It can still be sent as it is.'),
    );
    document.fonts.load("40px 'Anton'").then(() => !gone && setFonts(1), () => {});
    return () => {
      gone = true;
      made?.close();
    };
  }, [source]);

  const photo = useMemo(() => (bmp ? turnedPhoto(bmp, doc.turns) : null), [bmp, doc.turns]);

  // How large it's shown: the crop fills the room there is; while cropping, the whole photo
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const cropping = tool === 'crop';
  const crop: Rect = photo ? cropOf(doc, photo) : { x: 0, y: 0, w: 1, h: 1 };
  const area: Rect = photo && cropping ? { x: 0, y: 0, w: photo.width, h: photo.height } : crop;
  const pad = cropping ? 28 : 16; // room to grab the corners
  const scale = photo ? Math.max(0.01, Math.min((room.w - pad) / area.w, (room.h - pad) / area.h, 4)) : 1;
  const cssW = Math.max(1, Math.round(area.w * scale));
  const cssH = Math.max(1, Math.round(area.h * scale));

  useLayoutEffect(() => {
    const c = canvas.current;
    if (!c || !photo || room.w < 1) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    c.width = Math.round(cssW * dpr);
    c.height = Math.round(cssH * dpr);
    const ctx = c.getContext('2d')!;
    const k = c.width / area.w;
    // A new text without letters yet: something to see
    paint(ctx, photo, doc.shapes.map((s) => (s.kind === 'text' && !s.text ? { ...s, text: 'Text' } : s)), area, k, crop);
    const sel = doc.shapes.find((s): s is TextShape => s.id === selected && s.kind === 'text');
    if (sel && tool === 'text') {
      const b = layoutText(ctx, sel.text ? sel : { ...sel, text: 'Text' }, unitOf(photo), crop.w * 0.94).box;
      const m = (6 * dpr) / k;
      for (const [style, dash] of [['#000', []], ['#fff', [6, 5]]] as const) {
        ctx.strokeStyle = style;
        ctx.lineWidth = (1.5 * dpr) / k;
        ctx.setLineDash(dash.map((d) => (d * dpr) / k));
        ctx.strokeRect(b.x - m, b.y - m, b.w + 2 * m, b.h + 2 * m);
      }
      ctx.setLineDash([]);
    }
  });

  const change = useCallback((now: Markup, step: string | null = null) => {
    setLive(null);
    setHist((h) => (step && step === h.step ? { ...h, now, next: [] } : { past: [...h.past, h.now], now, next: [], step }));
  }, []);
  const undo = useCallback(() => {
    setLive(null);
    setHist((h) => (h.past.length ? { past: h.past.slice(0, -1), now: h.past[h.past.length - 1], next: [h.now, ...h.next], step: null } : h));
  }, []);
  const redo = useCallback(() => {
    setLive(null);
    setHist((h) => (h.next.length ? { past: [...h.past, h.now], now: h.next[0], next: h.next.slice(1), step: null } : h));
  }, []);

  const withoutEmpty = (m: Markup): Markup => ({ ...m, shapes: m.shapes.filter((s) => s.kind !== 'text' || s.text.trim()) });
  const text = doc.shapes.find((s): s is TextShape => s.id === selected && s.kind === 'text');
  const patchText = (p: Partial<TextShape>, step: string) => {
    if (!text) return;
    change({ ...hist.now, shapes: hist.now.shapes.map((s) => (s.id === text.id ? ({ ...s, ...p } as Shape) : s)) }, `${step}-${text.id}`);
  };
  function pickTool(t: Tool) {
    setTool(t);
    setSelected(null);
    if (doc.shapes.some((s) => s.kind === 'text' && !s.text.trim())) setHist((h) => ({ ...h, now: withoutEmpty(h.now) }));
  }
  const changed = hist.now !== start && JSON.stringify(withoutEmpty(hist.now)) !== JSON.stringify(start);

  const close = useCallback(() => {
    if (busy) return;
    if (changed && !confirm('Throw away what you changed on this photo?')) return;
    onClose();
  }, [busy, changed, onClose]);

  async function done() {
    if (!photo || busy) return;
    const m = withoutEmpty(hist.now);
    setBusy(true);
    try {
      await document.fonts.load("40px 'Anton'").catch(() => {});
      onDone(await finishedPhoto(source, photo, m), m);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target === textBox.current;
      const key = e.key.toLowerCase();
      if (e.key === 'Escape') {
        if (selected !== null) setSelected(null);
        else close();
      } else if ((e.ctrlKey || e.metaKey) && !typing && (key === 'z' || key === 'y')) {
        e.preventDefault();
        if (key === 'y' || e.shiftKey) redo();
        else undo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && selected !== null) {
        change({ ...hist.now, shapes: hist.now.shapes.filter((s) => s.id !== selected) });
        setSelected(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---- drawing and dragging ----
  const drag = useRef<{ from: Pt; move: (p: Pt) => Markup; last: Markup | null; isText?: boolean } | null>(null);
  const pointOf = (e: RPointerEvent): Pt => {
    const r = canvas.current!.getBoundingClientRect();
    return [area.x + ((e.clientX - r.left) / r.width) * area.w, area.y + ((e.clientY - r.top) / r.height) * area.h];
  };

  function onDown(e: RPointerEvent) {
    if (!photo || busy || drag.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const p = pointOf(e);
    if (!cropping && (p[0] < area.x || p[1] < area.y || p[0] > area.x + area.w || p[1] > area.y + area.h)) return;
    const now = hist.now;
    const add = (s: Shape): Markup => ({ ...now, shapes: [...now.shapes, s] });
    const id = Date.now() * 100 + (shapeId++ % 100); // also unique next to those from an earlier visit
    if (cropping) {
      const near = (e.pointerType === 'touch' ? 30 : 16) / scale;
      const c = crop;
      const inY = p[1] > c.y - near && p[1] < c.y + c.h + near;
      const inX = p[0] > c.x - near && p[0] < c.x + c.w + near;
      const closest = (a: number, b: number, v: number) => (Math.min(Math.abs(v - a), Math.abs(v - b)) > near ? null : Math.abs(v - a) < Math.abs(v - b) ? 'a' : 'b');
      const sx = inY ? closest(c.x, c.x + c.w, p[0]) : null; // which side is held: left/right, top/bottom
      const sy = inX ? closest(c.y, c.y + c.h, p[1]) : null;
      const inside = p[0] > c.x && p[0] < c.x + c.w && p[1] > c.y && p[1] < c.y + c.h;
      if (!sx && !sy && !inside) return;
      const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
      const min = Math.min(MIN_CROP, photo.width, photo.height);
      drag.current = {
        from: p,
        last: null,
        move: (q) => {
          const dx = q[0] - p[0];
          const dy = q[1] - p[1];
          let [x0, y0, x1, y1] = [c.x, c.y, c.x + c.w, c.y + c.h];
          if (!sx && !sy) {
            const mx = clamp(dx, -x0, photo.width - x1);
            const my = clamp(dy, -y0, photo.height - y1);
            [x0, x1, y0, y1] = [x0 + mx, x1 + mx, y0 + my, y1 + my];
          }
          if (sx === 'a') x0 = clamp(x0 + dx, 0, x1 - min);
          if (sx === 'b') x1 = clamp(x1 + dx, x0 + min, photo.width);
          if (sy === 'a') y0 = clamp(y0 + dy, 0, y1 - min);
          if (sy === 'b') y1 = clamp(y1 + dy, y0 + min, photo.height);
          return { ...now, crop: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
        },
      };
    } else if (tool === 'text') {
      // On a text: select and drag it. Elsewhere: a new one there (or just let go of the selected one)
      const ctx = canvas.current!.getContext('2d')!;
      const m = 10 / scale;
      const hit = [...now.shapes].reverse().find((s): s is TextShape => {
        if (s.kind !== 'text') return false;
        const b = layoutText(ctx, s.text ? s : { ...s, text: 'Text' }, unitOf(photo), crop.w * 0.94).box;
        return p[0] > b.x - m && p[0] < b.x + b.w + m && p[1] > b.y - m && p[1] < b.y + b.h + m;
      });
      if (!hit) {
        e.preventDefault(); // keep the focus for the text field
        if (selected !== null) {
          setSelected(null);
          const clean = withoutEmpty(now);
          if (clean.shapes.length !== now.shapes.length) setHist((h) => ({ ...h, now: clean }));
          return;
        }
        change(add({ id, kind: 'text', at: p, text: '', font: lastFont, outline: lastFont === 'impact', color, size: sizes.text }), `text-${id}`);
        setSelected(id);
        setTimeout(() => textBox.current?.focus(), 0);
        return;
      }
      setSelected(hit.id);
      drag.current = { from: p, last: null, isText: true, move: (q) => ({ ...now, shapes: now.shapes.map((s) => (s === hit ? { ...hit, at: [hit.at[0] + q[0] - p[0], hit.at[1] + q[1] - p[1]] } : s)) }) };
    } else if (tool === 'pen' || tool === 'marker') {
      const pts: Pt[] = [p];
      const at = (): Markup => add({ id, kind: tool, pts: [...pts], color, size: sizes[tool] });
      drag.current = { from: p, last: at(), move: (q) => (pts.push(q), at()) };
      setLive(at());
    } else {
      const kind = tool;
      drag.current = {
        from: p,
        last: null,
        move: (q) => {
          let b = q;
          if (e.shiftKey && kind !== 'arrow') {
            const d = Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])); // Shift: a square or a real circle
            b = [p[0] + Math.sign(q[0] - p[0]) * d, p[1] + Math.sign(q[1] - p[1]) * d];
          }
          return add({ id, kind, a: p, b, color, size: sizes[kind] });
        },
      };
    }
    stage.current!.setPointerCapture(e.pointerId);
  }
  function onMove(e: RPointerEvent) {
    const d = drag.current;
    if (!d) return;
    const p = pointOf(e);
    if (!d.last && Math.hypot(p[0] - d.from[0], p[1] - d.from[1]) * scale < 3) return; // a click, not a drag
    d.last = d.move(p);
    setLive(d.last);
  }
  function onUp(cancelled = false) {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.last && !cancelled) change(d.last);
    else setLive(null);
    if (d.isText && !d.last) textBox.current?.focus();
  }

  const size = text ? text.size : sizes[tool];
  const activeColor = text ? text.color : color;
  const setSize = (v: number) => (setSizes((s) => ({ ...s, [tool]: v })), text && patchText({ size: v }, 'size'));
  const setAnyColor = (c: string) => ((tool === 'text' ? setTextColor : setDrawColor)(c), text && patchText({ color: c }, 'color'));
  const c = { left: (crop.x - area.x) * scale, top: (crop.y - area.y) * scale, width: crop.w * scale, height: crop.h * scale };

  return (
    <div className="photo-editor" role="dialog" aria-modal="true" aria-label="Edit photo">
      <header>
        <button className="icon-btn" onClick={close} aria-label="Cancel" title="Cancel (Esc)">
          <Icon name="close" />
        </button>
        <strong>Edit photo</strong>
        <button className="icon-btn" onClick={() => (setSelected(null), undo())} disabled={!hist.past.length} aria-label="Undo" title="Undo (Ctrl+Z)">
          <Icon name="undo" />
        </button>
        <button className="icon-btn flip" onClick={() => (setSelected(null), redo())} disabled={!hist.next.length} aria-label="Redo" title="Redo (Ctrl+Y)">
          <Icon name="undo" />
        </button>
        <button className="btn primary" onClick={() => void done()} disabled={!photo || busy}>
          {busy ? 'Saving…' : 'Done'}
        </button>
      </header>

      {/* The whole stage listens, not just the photo: the crop's handles stick out of it */}
      <div className="photo-stage" ref={stage} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={() => onUp()} onPointerCancel={() => onUp(true)}>
        {error ? (
          <p className="photo-error" role="alert">
            {error}
          </p>
        ) : !photo ? (
          <span className="spinner" aria-label="Loading" />
        ) : (
          <div className="photo-canvas" style={{ width: cssW, height: cssH }}>
            <canvas
              ref={canvas}
              className={`tool-${tool}`}
              style={{ width: cssW, height: cssH }}
              aria-label="The photo"
            />
            {cropping && (
              <div className="crop-frame" style={c} aria-hidden="true">
                {['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se'].map((k) => (
                  <i key={k} className={k} />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <footer>
        <div className="photo-options">
          {cropping ? (
            <>
              <button className="btn" onClick={() => photo && change(turnMarkup(hist.now, photo.height))} disabled={!photo}>
                <Icon name="turn" size={18} /> Turn
              </button>
              <button className="btn" onClick={() => change({ ...hist.now, crop: null })} disabled={!doc.crop}>
                Whole photo
              </button>
              <span className="photo-hint">Drag the edges or corners</span>
            </>
          ) : (
            <>
              {tool === 'text' && text && (
                <div className="photo-text">
                  <textarea ref={textBox} rows={1} value={text.text} placeholder="Type your text" aria-label="Text on the photo" onChange={(e) => patchText({ text: e.target.value }, 'text')} />
                  <button
                    className="icon-btn"
                    onClick={() => (change({ ...hist.now, shapes: hist.now.shapes.filter((s) => s.id !== text.id) }), setSelected(null))}
                    aria-label="Delete this text"
                    title="Delete this text"
                  >
                    <Icon name="trash" />
                  </button>
                </div>
              )}
              {tool === 'text' && (
                <div className="photo-fonts" role="group" aria-label="Font">
                  {FONTS.map((f) => (
                    <button
                      key={f.id}
                      className={(text ? text.font : lastFont) === f.id ? 'on' : undefined}
                      style={{ fontFamily: f.css, fontWeight: f.weight }}
                      onClick={() => (setLastFont(f.id), patchText({ font: f.id, outline: f.id === 'impact', ...(textColor ? {} : { color: textColorFor(f.id) }) }, 'font'))}
                      aria-pressed={(text ? text.font : lastFont) === f.id}
                    >
                      {f.label}
                    </button>
                  ))}
                  {text && (
                    <button className={text.outline ? 'on' : undefined} onClick={() => patchText({ outline: !text.outline }, 'outline')} aria-pressed={text.outline}>
                      Outline
                    </button>
                  )}
                </div>
              )}
              {tool !== 'hide' && (
                <div className="photo-colors" role="group" aria-label="Color">
                  {COLORS.map((x) => (
                    <button key={x} className={activeColor === x ? 'on' : undefined} style={{ background: x }} onClick={() => setAnyColor(x)} aria-label={`Color ${x}`} aria-pressed={activeColor === x} />
                  ))}
                  <label className={COLORS.includes(activeColor) ? undefined : 'on'} title="Another color">
                    <input type="color" value={activeColor} onChange={(e) => setAnyColor(e.target.value)} aria-label="Another color" />
                  </label>
                </div>
              )}
              <label className="photo-size">
                <span>Size</span>
                <input type="range" min={1} max={100} value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="Size" />
              </label>
              {tool === 'text' && !text && <span className="photo-hint">Click on the photo where the text should go</span>}
              {tool === 'hide' && <span className="photo-hint">Drag over what nobody should see</span>}
            </>
          )}
        </div>
        <div className="photo-tools" role="group" aria-label="Tools">
          {TOOLS.map((t) => (
            <button key={t.id} className={tool === t.id ? 'on' : undefined} onClick={() => pickTool(t.id)} aria-pressed={tool === t.id}>
              <Icon name={t.icon} size={22} />
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </footer>
    </div>
  );
}
