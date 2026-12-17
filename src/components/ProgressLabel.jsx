import { useEffect, useRef, useState } from "react";

/**
 * Contenuto di un pulsante che "avanza" mentre l'azione è in corso:
 * una barra riempie il pulsante da sinistra (con spinner e testo di attesa),
 * a fine azione completa il riempimento e svanisce.
 *
 * Uso: <button ...><ProgressLabel busy={saving} busyLabel="Salvataggio">Salva</ProgressLabel></button>
 * Lo stile (position/overflow del pulsante) è in index.css → .asm-prog
 */
export default function ProgressLabel({ busy, busyLabel, children }) {
  const [phase, setPhase] = useState(busy ? "busy" : "idle");
  const prev = useRef(busy);

  useEffect(() => {
    const was = prev.current;
    prev.current = busy;
    if (busy) { setPhase("busy"); return; }
    if (!was) return;
    setPhase("finish");
    const t = setTimeout(() => setPhase("idle"), 520);
    return () => clearTimeout(t);
  }, [busy]);

  return (
    <span className="asm-prog" data-phase={phase} aria-busy={busy || undefined}>
      <span className="asm-prog-fill" aria-hidden />
      {phase === "busy" && <span className="asm-spin" aria-hidden />}
      <span>{busy && busyLabel ? busyLabel : children}</span>
    </span>
  );
}
