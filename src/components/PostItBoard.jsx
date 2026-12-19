import { useEffect, useLayoutEffect, useRef, useState } from "react";

// Lavagna di post-it: ogni nota si prende e si sposta dove si vuole.
// Posizioni salvate in localStorage per utente: x in frazione della larghezza (regge il resize), y in px.
const W = 210, H = 168, GAP = 14;

function hash(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return h; }

export default function PostItBoard({ notes, storageKey, renderNote, onOpen }) {
  const boardRef = useRef(null);
  const [width, setWidth] = useState(0);
  const [pos, setPos] = useState(() => { try { return JSON.parse(localStorage.getItem(storageKey) || "{}"); } catch { return {}; } });
  const [ordine, setOrdine] = useState(() => { try { return JSON.parse(localStorage.getItem(storageKey + "_z") || "[]"); } catch { return []; } });
  const [drag, setDrag] = useState(null); // { id, dx, dy, x, y, mosso }
  const dragRef = useRef(null);

  useLayoutEffect(() => {
    const el = boardRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el); setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  useEffect(() => { try { localStorage.setItem(storageKey, JSON.stringify(pos)); } catch {} }, [pos, storageKey]);
  useEffect(() => { try { localStorage.setItem(storageKey + "_z", JSON.stringify(ordine)); } catch {} }, [ordine, storageKey]);

  // Posizione di partenza per le note mai spostate: griglia ordinata
  const cols = Math.max(1, Math.floor((width + GAP) / (W + GAP)));
  const posDi = (n, i) => {
    const p = pos[n.id];
    const maxX = Math.max(0, width - W);
    if (p) return { x: Math.min(maxX, Math.max(0, p.fx * maxX)), y: Math.max(0, p.y) };
    return { x: (i % cols) * (W + GAP), y: Math.floor(i / cols) * (H + GAP) };
  };

  const altezza = Math.max(H + 40, ...notes.map((n, i) => (drag?.id === n.id ? drag.y : posDi(n, i).y) + H + 40));

  const giu = (e, n, i) => {
    if (e.button !== undefined && e.button !== 0) return;
    const p = posDi(n, i);
    const r = boardRef.current.getBoundingClientRect();
    const d = { id: n.id, dx: e.clientX - r.left - p.x, dy: e.clientY - r.top - p.y, x: p.x, y: p.y, sx: e.clientX, sy: e.clientY, mosso: false };
    dragRef.current = d; setDrag(d);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const muovi = (e) => {
    const d = dragRef.current; if (!d) return;
    const r = boardRef.current.getBoundingClientRect();
    const mosso = d.mosso || Math.abs(e.clientX - d.sx) + Math.abs(e.clientY - d.sy) > 4;
    const x = Math.min(Math.max(0, r.width - W), Math.max(0, e.clientX - r.left - d.dx));
    const y = Math.max(0, e.clientY - r.top - d.dy);
    const nd = { ...d, x, y, mosso }; dragRef.current = nd; setDrag(nd);
  };
  const su = (n) => {
    const d = dragRef.current; dragRef.current = null; setDrag(null);
    if (!d) return;
    if (!d.mosso) { onOpen(n); return; }
    const maxX = Math.max(1, width - W);
    setPos(p => ({ ...p, [n.id]: { fx: d.x / maxX, y: Math.round(d.y) } }));
    setOrdine(o => [...o.filter(id => id !== n.id), n.id]);
  };

  const z = (id) => { const k = ordine.indexOf(id); return k === -1 ? 1 : k + 2; };

  return (
    <div>
      <div ref={boardRef} style={{ position: "relative", height: altezza, transition: drag ? "none" : "height .2s" }}>
        {width > 0 && notes.map((n, i) => {
          const inDrag = drag?.id === n.id;
          const p = inDrag ? { x: drag.x, y: drag.y } : posDi(n, i);
          const rot = ((hash(n.id) % 5) - 2) * 0.6;
          return (
            <div key={n.id}
              onPointerDown={e => giu(e, n, i)} onPointerMove={muovi} onPointerUp={() => su(n)} onPointerCancel={() => { dragRef.current = null; setDrag(null); }}
              onKeyDown={e => { if (e.key === "Enter") onOpen(n); }} tabIndex={0} role="button"
              style={{
                position: "absolute", left: 0, top: 0, width: W, height: H, touchAction: "none", userSelect: "none",
                transform: `translate(${p.x}px, ${p.y}px) rotate(${inDrag ? 0 : rot}deg) scale(${inDrag && drag.mosso ? 1.04 : 1})`,
                transition: inDrag ? "transform .08s" : "transform .25s cubic-bezier(.2,.8,.2,1)",
                zIndex: inDrag ? 999 : z(n.id), cursor: inDrag && drag.mosso ? "grabbing" : "grab",
                filter: inDrag && drag.mosso ? "drop-shadow(0 14px 22px rgba(0,0,0,0.18))" : "none",
              }}>
              {renderNote(n)}
            </div>
          );
        })}
      </div>
      {Object.keys(pos).length > 0 && (
        <button type="button" onClick={() => { setPos({}); setOrdine([]); }}
          style={{ marginTop: 6, border: "none", background: "none", color: "var(--asm-muted, #888)", fontFamily: "var(--font-ui)", fontSize: 13, cursor: "pointer", padding: 0 }}>
          Rimetti in ordine
        </button>
      )}
    </div>
  );
}
