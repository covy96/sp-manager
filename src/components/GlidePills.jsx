import { useLayoutEffect, useRef, useState } from "react";

/**
 * Contenitore di "pillole" a scelta singola con indicatore che scivola
 * da una all'altra (anche su più righe). I figli segnano quella attiva con
 * data-glide-active="true" e non disegnano il proprio sfondo da attivi.
 *
 * Props: pillStyle (sfondo/raggio della pillola), style, className, deps (rimisura)
 */
export default function GlidePills({ children, style = {}, pillStyle = {}, className, as: Tag = "div" }) {
  const ref = useRef(null);
  const [box, setBox] = useState(null);
  const [ready, setReady] = useState(false);
  const last = useRef(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const a = el.querySelector(':scope > [data-glide-active="true"]');
      if (!a) { setBox(null); return; }
      const b = { left: a.offsetLeft, top: a.offsetTop, width: a.offsetWidth, height: a.offsetHeight };
      const p = last.current;
      if (!p || p.left !== b.left || p.top !== b.top || p.width !== b.width || p.height !== b.height) {
        last.current = b;
        setBox(b);
      }
    };
    measure();
    const raf = requestAnimationFrame(() => setReady(true));
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    const mo = new MutationObserver(measure);
    mo.observe(el, { subtree: true, attributes: true, attributeFilter: ["data-glide-active"], childList: true });
    return () => { cancelAnimationFrame(raf); ro?.disconnect(); mo.disconnect(); };
  }, []);

  return (
    <Tag ref={ref} className={className} style={{ position: "relative", isolation: "isolate", ...style }}>
      <span aria-hidden style={{
        position: "absolute", zIndex: -1, pointerEvents: "none",
        left: box?.left ?? 0, top: box?.top ?? 0, width: box?.width ?? 0, height: box?.height ?? 0,
        opacity: box ? 1 : 0,
        transition: ready
          ? "left 340ms var(--ease-spring), top 340ms var(--ease-spring), width 340ms var(--ease-spring), height 340ms var(--ease-spring), opacity 150ms ease"
          : "none",
        ...pillStyle,
      }} />
      {children}
    </Tag>
  );
}
