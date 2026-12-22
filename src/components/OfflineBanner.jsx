import { useEffect, useState } from "react";
import { useTheme } from "../contexts/ThemeContext";
import { elencoCoda, ascoltaCoda } from "../lib/offlineOutbox";

/**
 * Avviso discreto quando manca la connessione: l'app mostra gli ultimi dati
 * salvati e mette in coda report e ore. Quando la rete torna e la coda si
 * svuota compare per pochi secondi "Tutto inviato".
 */
export default function OfflineBanner({ top = 12 }) {
  const { T } = useTheme();
  const [offline, setOffline] = useState(() => typeof navigator !== "undefined" && navigator.onLine === false);
  const [inCoda, setInCoda] = useState(0);
  const [inviati, setInviati] = useState(0);

  useEffect(() => {
    const on = () => setOffline(false), off = () => setOffline(true);
    const conta = () => elencoCoda().then(l => setInCoda(l.length));
    const ok = (e) => { setInviati(e.detail?.inviati || 0); conta(); setTimeout(() => setInviati(0), 3500); };
    window.addEventListener("online", on); window.addEventListener("offline", off);
    window.addEventListener("asm-outbox-inviati", ok);
    const stop = ascoltaCoda(conta);
    conta();
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); window.removeEventListener("asm-outbox-inviati", ok); stop(); };
  }, []);

  let testo = null, colore = T.ink;
  if (offline) testo = `Offline · vedi gli ultimi dati salvati${inCoda ? ` · ${inCoda} da inviare` : ""}`;
  else if (inviati) { testo = `✓ Inviato quello salvato offline (${inviati})`; colore = T.green; }
  else if (inCoda) testo = `Invio in corso · ${inCoda} da inviare`;
  if (!testo) return null;

  return (
    <div role="status" style={{ position: "fixed", top, left: "50%", transform: "translateX(-50%)", zIndex: 45, pointerEvents: "none", maxWidth: "calc(100vw - 24px)" }}>
      <div style={{ background: T.glassBg || T.surface, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `0.5px solid ${T.borderMd}`, boxShadow: T.shadowMd, borderRadius: 99, padding: "6px 14px", fontFamily: "var(--font-ui)", fontSize: 12, fontWeight: 600, color: colore, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", display: "flex", alignItems: "center", gap: 8 }}>
        {offline && <span style={{ width: 7, height: 7, borderRadius: "50%", background: T.yellow, flexShrink: 0 }} />}
        {testo}
      </div>
    </div>
  );
}
