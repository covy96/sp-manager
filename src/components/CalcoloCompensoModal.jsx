import { useMemo, useState } from "react";
import { useTheme } from "../contexts/ThemeContext";
import BodyPortal from "./BodyPortal";
import { COMPENSO_DEFAULT, calcolaCompensoDlPm } from "../lib/compensoDlPm";
import { euro } from "../lib/offertaModel";

const mono = { fontFamily: "var(--font-label)" };
const fmt = (n, dec = 4) => (Number(n) || 0).toLocaleString("it-IT", { maximumFractionDigits: dec });

// Popup "Calcola compenso" per Project Management e Direzione Lavori
// (D.M. 17/06/2016). Al salvataggio restituisce { pm, dl, dati } al chiamante,
// che scrive i due importi nelle sezioni dell'offerta.
export default function CalcoloCompensoModal({ iniziale, onClose, onSave }) {
  const { T } = useTheme();
  const [dati, setDati] = useState(() => ({ ...COMPENSO_DEFAULT, ...(iniziale || {}) }));
  const r = useMemo(() => calcolaCompensoDlPm(dati), [dati]);
  const set = (k) => (e) => setDati(d => ({ ...d, [k]: e.target.value }));

  const inputSt = {
    width: "100%", padding: "8px 10px", boxSizing: "border-box",
    border: `0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm,
    background: T.surface, color: T.ink, fontSize: 13,
    fontFamily: "var(--font-ui)", outline: "none", textAlign: "right",
  };
  const labelSt = { ...mono, fontSize: 9.5, letterSpacing: "0.14em", textTransform: "uppercase", color: T.muted, marginBottom: 4 };
  const sezSt = { ...mono, fontSize: 10, letterSpacing: "0.18em", textTransform: "uppercase", color: T.muted, margin: "18px 0 8px" };
  const btn = (primary) => ({
    background: primary ? T.navy : "transparent", color: primary ? T.bg : T.ink,
    border: `1px solid ${primary ? T.navy : T.borderMd}`, borderRadius: T.radiusSm,
    padding: "10px 18px", ...mono, fontSize: 11, letterSpacing: "0.12em", textTransform: "uppercase",
    cursor: "pointer",
  });

  const Campo = ({ k, label, suffix, step = "any", hint }) => (
    <label style={{ display: "block", minWidth: 0 }}>
      <div style={labelSt}>{label}</div>
      <div style={{ position: "relative" }}>
        <input type="number" inputMode="decimal" min={0} step={step} value={dati[k]} onChange={set(k)}
          style={{ ...inputSt, paddingRight: suffix ? 26 : 10 }} />
        {suffix && <span style={{ position: "absolute", right: 9, top: "50%", transform: "translateY(-50%)", ...mono, fontSize: 11, color: T.muted, pointerEvents: "none" }}>{suffix}</span>}
      </div>
      {hint && <div style={{ ...mono, fontSize: 9, color: T.muted, marginTop: 3 }}>{hint}</div>}
    </label>
  );

  const Riga = ({ label, valore, forte, colore }) => (
    <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, padding: "6px 0", borderBottom: `0.5px solid ${T.border}` }}>
      <span style={{ fontSize: 12, color: forte ? T.ink : T.muted, fontWeight: forte ? 600 : 400 }}>{label}</span>
      <span style={{ ...mono, fontSize: forte ? 13.5 : 12, fontWeight: forte ? 700 : 400, color: colore || (forte ? T.navy : T.ink), whiteSpace: "nowrap" }}>{valore}</span>
    </div>
  );

  const griglia = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(128px, 1fr))", gap: 12 };
  const puoSalvare = r.totale > 0;

  return (
    <BodyPortal>
      <div className="asm-modal-bg" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
        style={{ position: "fixed", inset: 0, zIndex: 90, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
        <div className="asm-modal-content" role="dialog" aria-label="Calcola compenso PM e DL"
          style={{ width: "100%", maxWidth: 600, background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.glassBorder}`, boxShadow: T.shadowLg, borderRadius: T.radiusLg, padding: "clamp(16px, 4vw, 24px)", maxHeight: "90vh", overflowY: "auto", boxSizing: "border-box" }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
            <div>
              <div style={{ ...mono, fontSize: 10, letterSpacing: "0.18em", color: T.muted }}>CALCOLO COMPENSO</div>
              <div style={{ fontSize: 18, fontWeight: 600, color: T.ink, marginTop: 4 }}>Project Management e Direzione Lavori</div>
              <div style={{ ...mono, fontSize: 9.5, color: T.muted, marginTop: 4 }}>D.M. 17/06/2016 · CP = V · G · Q · P, P = 0,03 + 10 / V^0,4</div>
            </div>
            <button onClick={onClose} aria-label="Chiudi" style={{ background: "none", border: "none", cursor: "pointer", color: T.muted, fontSize: 22, lineHeight: 1 }}>×</button>
          </div>

          <div style={sezSt}>Dati lavori</div>
          <div style={griglia}>
            {Campo({ k: "edili", label: "Costi opere edili", suffix: "€", step: 1000 })}
            {Campo({ k: "impianti", label: "Costi impianti", suffix: "€", step: 1000 })}
            {Campo({ k: "settimane", label: "Durata (settimane)", step: 1 })}
          </div>

          <div style={sezSt}>Parametri</div>
          <div style={griglia}>
            {Campo({ k: "gEdilizia", label: "G edilizia", step: 0.05, hint: "tav. Z-1 · base 0,95" })}
            {Campo({ k: "gImpianti", label: "G impianti", step: 0.05, hint: "0,85 mecc./clima · 1,15 elettrici" })}
            {Campo({ k: "qDl", label: "Q direzione lavori", step: 0.01, hint: "tav. Z-2 QcI.01 · base 0,32" })}
            {Campo({ k: "aliquotaPm", label: "Aliquota PM", suffix: "%", step: 0.1, hint: "% importo lavori · base 1,5" })}
            {Campo({ k: "sconto", label: "Sconto", suffix: "%", step: 1, hint: "affinità/contestualità · 15–25" })}
          </div>
          <button type="button" onClick={() => setDati(d => ({ ...COMPENSO_DEFAULT, edili: d.edili, impianti: d.impianti, settimane: d.settimane }))}
            style={{ ...mono, fontSize: 9.5, background: "none", border: "none", color: T.navy, cursor: "pointer", padding: 0, marginTop: 10 }}>↺ Ripristina parametri base</button>

          <div style={{ marginTop: 18, padding: "12px 16px", background: T.surface, border: `1px solid ${T.border}`, borderRadius: T.radius }}>
            <Riga label={`DL opere edili (P ${fmt(r.pEdili)})`} valore={euro(r.dlEdili)} />
            <Riga label={`DL impianti (P ${fmt(r.pImpianti)})`} valore={euro(r.dlImpianti)} />
            <Riga label="Direzione Lavori lorda" valore={euro(r.dlLordo)} />
            <Riga label={`Project Management lordo (${fmt(dati.aliquotaPm, 2)}% di ${euro(r.importo)})`} valore={euro(r.pmLordo)} />
            <Riga label={`Sconto ${fmt(dati.sconto, 2)}%`} valore={`− ${euro(r.scontoImporto)}`} colore={T.red} />
            <Riga label="Project Management" valore={euro(r.pm)} forte />
            <Riga label="Direzione Lavori" valore={euro(r.dl)} forte />
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, paddingTop: 10 }}>
              <span style={{ ...mono, fontSize: 10, letterSpacing: "0.14em", color: T.muted }}>TOTALE PM + DL</span>
              <span style={{ ...mono, fontSize: 16, fontWeight: 700, color: T.navy }}>{euro(r.totale)}</span>
            </div>
            {r.settimanale > 0 && (
              <div style={{ ...mono, fontSize: 10, color: T.muted, textAlign: "right", marginTop: 4 }}>{euro(r.settimanale)} / settimana</div>
            )}
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20, flexWrap: "wrap" }}>
            <button onClick={onClose} style={btn(false)}>Annulla</button>
            <button onClick={() => onSave({ pm: r.pm, dl: r.dl, dati })} disabled={!puoSalvare}
              style={{ ...btn(true), opacity: puoSalvare ? 1 : 0.5, cursor: puoSalvare ? "pointer" : "default" }}>Salva nell'offerta</button>
          </div>
        </div>
      </div>
    </BodyPortal>
  );
}
