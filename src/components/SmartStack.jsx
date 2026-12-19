import { useEffect, useRef, useState } from "react";
import { useTheme } from "../contexts/ThemeContext";

// Box che cambia "slide" in base a quante cose ha da mostrare:
//  - 0 elementi → mostra `empty`
//  - 1 elemento → card ferma
//  - 2+ elementi → si scorre col dito / frecce, pallini sotto,
//    e (se `auto` > 0) avanza da solo ogni `auto` ms finché non lo tocchi.
export default function SmartStack({ items, renderItem, empty, auto = 0, keyOf = (x, i) => x?.id ?? i, minHeight }) {
  const { T } = useTheme();
  const ref = useRef(null);
  const [idx, setIdx] = useState(0);
  const pausa = useRef(false);
  // Trascinamento col mouse (sul telefono basta lo scroll nativo col dito)
  const drag = useRef(null);
  const appenaTrascinato = useRef(false);
  const onPointerDown = (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || n < 2) return;
    const el = ref.current; if (!el) return;
    drag.current = { x: e.clientX, left: el.scrollLeft, mosso: false };
  };
  const onPointerMove = (e) => {
    const d = drag.current; const el = ref.current;
    if (!d || !el) return;
    const dx = e.clientX - d.x;
    if (!d.mosso && Math.abs(dx) > 5) {
      d.mosso = true;
      el.style.scrollSnapType = "none";
      el.style.cursor = "grabbing";
      try { el.setPointerCapture(e.pointerId); } catch { /* ignora */ }
    }
    if (d.mosso) el.scrollLeft = d.left - dx;
  };
  const onPointerUp = () => {
    const d = drag.current; const el = ref.current;
    drag.current = null;
    if (!d || !el || !d.mosso) return;
    appenaTrascinato.current = true;
    setTimeout(() => { appenaTrascinato.current = false; }, 0);
    const w = el.clientWidth || 1;
    const dx = d.left - el.scrollLeft;
    const base = Math.round(d.left / w);
    // basta un piccolo trascinamento (oltre 1/6 della larghezza) per cambiare slide
    const k = Math.abs(dx) > w / 6 ? base + (dx < 0 ? 1 : -1) : base;
    el.style.cursor = "";
    vai(Math.min(n - 1, Math.max(0, k)));
    setTimeout(() => { if (ref.current) ref.current.style.scrollSnapType = "x mandatory"; }, 450);
  };
  const n = items.length;

  // Se un elemento sparisce (es. task completato) resta su un indice valido
  useEffect(() => { if (idx > n - 1) vai(Math.max(0, n - 1), false); }, [n]); // eslint-disable-line react-hooks/exhaustive-deps

  const vai = (k, smooth = true) => {
    const el = ref.current; if (!el) return;
    el.scrollTo({ left: k * el.clientWidth, behavior: smooth ? "smooth" : "auto" });
    setIdx(k);
  };

  useEffect(() => {
    if (!auto || n < 2) return;
    const t = setInterval(() => {
      if (pausa.current || document.hidden) return;
      const el = ref.current; if (!el) return;
      const cur = Math.round(el.scrollLeft / el.clientWidth);
      vai((cur + 1) % n);
    }, auto);
    return () => clearInterval(t);
  }, [auto, n]); // eslint-disable-line react-hooks/exhaustive-deps

  if (n === 0) return <div style={{ minHeight }}>{empty}</div>;

  const freccia = (dir) => {
    const dis = dir < 0 ? idx === 0 : idx === n - 1;
    return (
      <button type="button" aria-label={dir < 0 ? "Precedente" : "Successivo"} disabled={dis}
        onClick={() => vai(Math.min(n - 1, Math.max(0, idx + dir)))}
        style={{
          width: 26, height: 26, borderRadius: 99, padding: 0, flexShrink: 0,
          display: "inline-flex", alignItems: "center", justifyContent: "center",
          background: "var(--glass-bg)", border: "1px solid var(--glass-edge)",
          color: T.ink, opacity: dis ? 0.3 : 0.8, cursor: dis ? "default" : "pointer",
        }}>
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" style={{ transform: dir < 0 ? "rotate(180deg)" : "none" }}>
          <path d="M3.5 1.5 7 5l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
    );
  };

  return (
    <div
      onMouseEnter={() => { pausa.current = true; }}
      onMouseLeave={() => { pausa.current = false; }}
      onTouchStart={() => { pausa.current = true; }}
      style={{ minWidth: 0 }}>
      <div ref={ref} className="smart-stack"
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
        onClickCapture={e => { if (appenaTrascinato.current) { e.stopPropagation(); e.preventDefault(); } }}
        onDragStart={e => e.preventDefault()}
        onScroll={e => { const el = e.currentTarget; const k = Math.round(el.scrollLeft / el.clientWidth); if (k !== idx) setIdx(k); }}
        style={{ display: "flex", overflowX: n > 1 ? "auto" : "hidden", scrollSnapType: "x mandatory", minHeight, cursor: n > 1 ? "grab" : undefined, userSelect: n > 1 ? "none" : undefined }}>
        {items.map((it, i) => (
          <div key={keyOf(it, i)} style={{ flex: "0 0 100%", minWidth: 0, scrollSnapAlign: "start", scrollSnapStop: "always" }}>
            {renderItem(it, i)}
          </div>
        ))}
      </div>
      {n > 1 && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 12 }}>
          {freccia(-1)}
          <div style={{ display: "flex", gap: 5, alignItems: "center", overflow: "hidden" }}>
            {items.slice(0, 12).map((it, i) => (
              <button key={keyOf(it, i)} type="button" aria-label={`Vai a ${i + 1}`} onClick={() => vai(i)}
                style={{
                  width: i === idx ? 18 : 6, height: 6, borderRadius: 99, padding: 0, border: "none",
                  background: i === idx ? T.navy : T.borderMd, cursor: "pointer",
                  transition: "width .3s var(--ease-spring), background .2s",
                }} />
            ))}
          </div>
          {freccia(1)}
        </div>
      )}
    </div>
  );
}
