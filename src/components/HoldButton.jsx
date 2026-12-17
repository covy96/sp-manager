import { useEffect, useRef, useState } from "react";

/**
 * Pulsante "tieni premuto per confermare": tenendolo premuto si riempie
 * da sinistra; se lo lasci prima torna indietro, a pieno conferma.
 * Funziona anche da tastiera (tieni premuto Spazio o Invio).
 */
export default function HoldButton({ onConfirm, children, color = "#b91c1c", duration = 1000, autoFocus = false, busy = false, disabled = false, style = {} }) {
  const [holding, setHolding] = useState(false);
  const [done, setDone] = useState(false);
  const [hint, setHint] = useState(false);
  const timer = useRef(null);
  const startAt = useRef(0);

  useEffect(() => () => clearTimeout(timer.current), []);
  // azione finita (es. errore e il dialogo resta aperto): si può riprovare
  const wasBusy = useRef(busy);
  useEffect(() => {
    if (wasBusy.current && !busy) { setDone(false); setHolding(false); }
    wasBusy.current = busy;
  }, [busy]);
  const inattivo = disabled || busy;

  const start = () => {
    if (done || inattivo) return;
    startAt.current = Date.now();
    setHolding(true);
    setHint(false);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setDone(true);
      try { navigator.vibrate?.(12); } catch { /* non supportato */ }
      setTimeout(() => onConfirm?.(), 160);
    }, duration);
  };
  const cancel = () => {
    if (done) return;
    clearTimeout(timer.current);
    if (holding && Date.now() - startAt.current < 250) setHint(true); // tocco breve: spiega
    setHolding(false);
  };

  const fill = holding || done;
  // riempimento e testo bianco usano lo stesso clip-path, così restano allineati
  const fillTransition = done ? "none" : holding ? `clip-path ${duration}ms linear` : "clip-path 380ms var(--ease-spring)";
  const clip = fill ? "inset(0 0 0 0)" : "inset(0 100% 0 0)";

  return (
    <button
      type="button"
      autoFocus={autoFocus}
      disabled={disabled}
      aria-busy={busy || undefined}
      onPointerDown={e => { if (e.button === 0) start(); }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onKeyDown={e => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); start(); } }}
      onKeyUp={e => { if (e.key === " " || e.key === "Enter") cancel(); }}
      onBlur={cancel}
      onContextMenu={e => e.preventDefault()}
      className={`asm-hold${hint ? " asm-hold-hint" : ""}`}
      onAnimationEnd={() => setHint(false)}
      aria-label={`${typeof children === "string" ? children : "Conferma"} (tieni premuto)`}
      style={{
        position: "relative", overflow: "hidden",
        border: "none", borderRadius: 10, padding: "10px 18px", minHeight: 40,
        background: `color-mix(in srgb, ${color} 12%, transparent)`,
        color, cursor: disabled ? "not-allowed" : busy ? "wait" : "pointer",
        opacity: disabled ? 0.5 : 1,
        fontFamily: "var(--font-label)", fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", fontWeight: 600,
        userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none", touchAction: "manipulation",
        transform: holding && !done ? "scale(0.97)" : done ? "scale(1.02)" : "scale(1)",
        transition: "transform 200ms var(--ease-spring)",
        WebkitTapHighlightColor: "transparent",
        ...style,
      }}
    >
      {/* testo base */}
      <span style={{ whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: 6 }}>{busy && <span className="asm-spin" aria-hidden />}{done && !busy ? "✓ " : ""}{children}</span>
      {/* riempimento con lo stesso testo in bianco: un solo elemento ritagliato,
          così colore e testo avanzano sempre insieme */}
      <span aria-hidden style={{
        position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center",
        background: color, color: "#fff", whiteSpace: "nowrap",
        clipPath: clip, WebkitClipPath: clip, transition: fillTransition,
        gap: 6,
      }}>{busy && <span className="asm-spin" aria-hidden />}{done && !busy ? "✓ " : ""}{children}</span>
    </button>
  );
}
