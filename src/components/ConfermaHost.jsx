import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useTheme } from "../contexts/ThemeContext";
import { registraConfermaHost } from "../lib/conferma";
import HoldButton from "./HoldButton";

// Dialogo di conferma globale usato da conferma() (src/lib/conferma.js).
export default function ConfermaHost() {
  const { T } = useTheme();
  const [req, setReq] = useState(null);
  const [closing, setClosing] = useState(false);

  useEffect(() => registraConfermaHost(r => {
    setReq(prev => { prev?.resolve(false); return r; });
    setClosing(false);
  }), []);

  const chiudi = useCallback((esito) => {
    if (!req) return;
    req.resolve(esito);
    setClosing(true);
    setTimeout(() => { setReq(null); setClosing(false); }, 160);
  }, [req]);

  useEffect(() => {
    if (!req) return;
    const onKey = e => { if (e.key === "Escape") { e.stopPropagation(); chiudi(false); } };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [req, chiudi]);

  if (!req) return null;
  const rosso = req.pericolo ? T.red : T.navy;

  return createPortal(
    <div
      onMouseDown={e => { if (e.target === e.currentTarget) chiudi(false); }}
      style={{
        position: "fixed", inset: 0, zIndex: 100000,
        background: "rgba(0,0,0,0.32)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
        animation: closing ? "asm-fade-out 160ms ease both" : "asm-backdrop-in 180ms ease both",
      }}
    >
      <div
        role="alertdialog" aria-modal="true" aria-label={req.titolo || req.messaggio}
        style={{
          width: "100%", maxWidth: 360, background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur,
          border: `0.5px solid ${T.glassBorder}`, borderRadius: 18, boxShadow: T.shadowLg, padding: "22px 20px 16px",
          animation: closing ? "asm-dialog-out 160ms ease both" : "asm-dialog-in 260ms var(--ease-spring) both",
        }}
      >
        {req.titolo && <div style={{ fontSize: 16, fontWeight: 700, color: T.ink, marginBottom: 6, textAlign: "center" }}>{req.titolo}</div>}
        <div style={{ fontSize: 14, lineHeight: 1.45, color: T.ink, textAlign: "center", whiteSpace: "pre-line" }}>{req.messaggio}</div>
        {req.tieni && (
          <div style={{ fontFamily: "var(--font-label)", fontSize: 10, color: T.muted, textAlign: "center", marginTop: 10, letterSpacing: "0.04em" }}>
            Tieni premuto il pulsante per confermare
          </div>
        )}
        <div style={{ display: "flex", gap: 8, marginTop: 18 }}>
          <button type="button" onClick={() => chiudi(false)} style={{
            flex: 1, minHeight: 40, border: `0.5px solid ${T.borderMd}`, borderRadius: 10, background: "transparent", color: T.ink, cursor: "pointer",
            fontFamily: "var(--font-label)", fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase",
          }}>Annulla</button>
          {req.tieni ? (
            <HoldButton color={rosso} onConfirm={() => chiudi(true)} style={{ flex: 1.4 }} autoFocus>{req.etichetta}</HoldButton>
          ) : (
            <button type="button" autoFocus onClick={() => chiudi(true)} style={{
              flex: 1.4, minHeight: 40, border: "none", borderRadius: 10, background: rosso, color: "#fff", cursor: "pointer",
              fontFamily: "var(--font-label)", fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", fontWeight: 600,
            }}>{req.etichetta}</button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
