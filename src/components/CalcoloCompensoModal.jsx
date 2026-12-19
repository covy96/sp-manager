import { useMemo, useState } from "react";
import { useTheme } from "../contexts/ThemeContext";
import BodyPortal from "./BodyPortal";
import { FormRow, FormGroup, inputPiatto } from "./FormRows";
import { COMPENSO_DEFAULT, calcolaCompensoDlPm } from "../lib/compensoDlPm";
import { euro } from "../lib/offertaModel";

const fmt = (n, dec = 4) => (Number(n) || 0).toLocaleString("it-IT", { maximumFractionDigits: dec });

// Popup "Calcola compenso" per Project Management e Direzione Lavori
// (D.M. 17/06/2016). Al salvataggio restituisce { pm, dl, dati } al chiamante,
// che scrive i due importi nelle sezioni dell'offerta.
export default function CalcoloCompensoModal({ iniziale, onClose, onSave }) {
  const { T, isDark } = useTheme();
  const [dati, setDati] = useState(() => ({ ...COMPENSO_DEFAULT, ...(iniziale || {}) }));
  const [parametriAperti, setParametriAperti] = useState(false);
  const [dettaglioAperto, setDettaglioAperto] = useState(false);
  const r = useMemo(() => calcolaCompensoDlPm(dati), [dati]);
  const set = (k) => (e) => setDati(d => ({ ...d, [k]: e.target.value }));
  const puoSalvare = r.totale > 0;
  const parametriModificati = ["gEdilizia", "gImpianti", "qDl", "aliquotaPm"].some(k => Number(dati[k]) !== Number(COMPENSO_DEFAULT[k]));

  // Campo numerico senza bordo, allineato a destra (stile righe "Nuovo progetto")
  const numero = (k, { suffix, step = "any", width = 140, placeholder = "0" } = {}) => (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <input type="number" inputMode="decimal" min={0} step={step} value={dati[k]} onChange={set(k)} placeholder={placeholder} aria-label={k} className="asm-no-spin"
        style={inputPiatto(T, { width, textAlign: "right", fontWeight: 600 })} />
      {suffix && <span style={{ fontSize: 14, color: T.muted }}>{suffix}</span>}
    </span>
  );
  const rigaCampo = (icon, label, campo, { hint, last } = {}) => (
    <FormRow icon={icon} last={last}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 15, color: T.ink }}>{label}</div>
          {hint && <div style={{ fontSize: 12, color: T.muted, marginTop: 2 }}>{hint}</div>}
        </div>
        {campo}
      </div>
    </FormRow>
  );
  const rigaParam = (label, hint, campo, last) => (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "11px 16px", borderBottom: last ? "none" : `0.5px solid ${T.border}` }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 14, color: T.ink }}>{label}</div>
        <div style={{ fontSize: 12, color: T.muted, marginTop: 2 }}>{hint}</div>
      </div>
      {campo}
    </div>
  );
  const Riga = ({ label, valore, forte, colore }) => (
    <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12, padding: "8px 0", borderTop: `0.5px solid ${T.border}` }}>
      <span style={{ fontSize: 13, color: forte ? T.ink : T.muted, fontWeight: forte ? 600 : 400 }}>{label}</span>
      <span style={{ fontSize: 13, fontWeight: forte ? 650 : 500, color: colore || T.ink, whiteSpace: "nowrap" }}>{valore}</span>
    </div>
  );
  const chevron = (aperto) => <span style={{ color: T.muted, fontSize: 12, transform: aperto ? "rotate(180deg)" : "none", transition: "transform .2s", display: "inline-block" }}>▾</span>;
  const pctPm = r.totale > 0 ? (r.pm / r.totale) * 100 : 50;

  return (
    <BodyPortal>
      <div className="asm-modal-bg" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
        style={{ position: "fixed", inset: 0, zIndex: 90, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
        <div className="asm-modal-content" role="dialog" aria-label="Calcola compenso PM e DL"
          style={{ width: "100%", maxWidth: 560, background: isDark ? T.glassBg : "#F2F3F7", backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.glassBorder}`, boxShadow: T.shadowLg, borderRadius: 24, padding: "clamp(16px, 4vw, 24px)", maxHeight: "90vh", overflowY: "auto", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
            <div>
              <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-0.02em", color: T.ink }}>Compenso PM e Direzione Lavori</div>
              <div style={{ fontSize: 13, color: T.muted, marginTop: 4 }}>Calcolo secondo D.M. 17/06/2016</div>
            </div>
            <button onClick={onClose} aria-label="Chiudi" style={{ background: "none", border: "none", cursor: "pointer", color: T.muted, fontSize: 22, lineHeight: 1 }}>×</button>
          </div>

          {/* Risultato in alto: si aggiorna mentre scrivi */}
          <div style={{ background: T.navy, color: "#fff", borderRadius: 18, padding: "18px 20px" }}>
            <div style={{ fontSize: 13, opacity: 0.75 }}>Totale PM + DL{Number(dati.sconto) ? `, già scontato del ${fmt(dati.sconto, 2)}%` : ""}</div>
            <div style={{ fontSize: 32, fontWeight: 700, letterSpacing: "-0.03em", marginTop: 4, lineHeight: 1.1 }}>{euro(r.totale)}</div>
            {puoSalvare ? (<>
              <div style={{ display: "flex", gap: 3, height: 8, marginTop: 14 }}>
                <div style={{ flex: pctPm, background: "#9DB8E0", borderRadius: "99px 3px 3px 99px" }} />
                <div style={{ flex: 100 - pctPm, background: "#fff", borderRadius: "3px 99px 99px 3px" }} />
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginTop: 10, fontSize: 13 }}>
                <span><span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 99, background: "#9DB8E0", marginRight: 6 }} />Project Management <b style={{ marginLeft: 4 }}>{euro(r.pm)}</b></span>
                <span><span style={{ display: "inline-block", width: 8, height: 8, borderRadius: 99, background: "#fff", marginRight: 6 }} />Direzione Lavori <b style={{ marginLeft: 4 }}>{euro(r.dl)}</b></span>
              </div>
              {r.settimanale > 0 && <div style={{ fontSize: 12, opacity: 0.75, marginTop: 6 }}>{euro(r.settimanale)} a settimana</div>}
            </>) : (
              <div style={{ fontSize: 13, opacity: 0.75, marginTop: 8 }}>Inserisci i costi dei lavori per vedere il compenso.</div>
            )}
          </div>

          <FormGroup>
            {rigaCampo("edificio", "Opere edili", numero("edili", { suffix: "€", step: 1000, width: 130 }))}
            {rigaCampo("impianti", "Impianti", numero("impianti", { suffix: "€", step: 1000, width: 130 }))}
            {rigaCampo("data", "Durata lavori", numero("settimane", { suffix: "sett.", step: 1, width: 70 }))}
            {rigaCampo("percento", "Sconto", numero("sconto", { suffix: "%", step: 1, width: 60 }), { hint: "affinità e contestualità, di solito 15–25%", last: true })}
          </FormGroup>

          {/* Parametri del decreto: chiusi di default, riassunto in una riga */}
          <div style={{ background: T.inputBg, border: `1px solid ${T.border}`, borderRadius: 16, overflow: "hidden" }}>
            <button type="button" onClick={() => setParametriAperti(x => !x)}
              style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", background: "none", border: "none", cursor: "pointer", textAlign: "left", fontFamily: "var(--font-ui)" }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 15, color: T.ink }}>Parametri {parametriModificati && <span style={{ fontSize: 11, fontWeight: 600, color: "#b45309", background: "color-mix(in srgb, #b45309 12%, transparent)", borderRadius: 99, padding: "2px 8px", marginLeft: 6 }}>modificati</span>}</div>
                <div style={{ fontSize: 12, color: T.muted, marginTop: 2 }}>G {fmt(dati.gEdilizia, 2)} / {fmt(dati.gImpianti, 2)} · Q {fmt(dati.qDl, 2)} · PM {fmt(dati.aliquotaPm, 2)}%</div>
              </div>
              {chevron(parametriAperti)}
            </button>
            {parametriAperti && (
              <div style={{ borderTop: `0.5px solid ${T.border}` }}>
                {rigaParam("G edilizia", "tav. Z-1, base 0,95", numero("gEdilizia", { step: 0.05, width: 70 }))}
                {rigaParam("G impianti", "0,85 mecc./clima, 1,15 elettrici", numero("gImpianti", { step: 0.05, width: 70 }))}
                {rigaParam("Q direzione lavori", "tav. Z-2 QcI.01, base 0,32", numero("qDl", { step: 0.01, width: 70 }))}
                {rigaParam("Aliquota PM", "% dell'importo lavori, base 1,5", numero("aliquotaPm", { suffix: "%", step: 0.1, width: 60 }), !parametriModificati)}
                {parametriModificati && (
                  <div style={{ padding: "10px 16px" }}>
                    <button type="button" onClick={() => setDati(d => ({ ...COMPENSO_DEFAULT, edili: d.edili, impianti: d.impianti, settimane: d.settimane, sconto: d.sconto }))}
                      style={{ fontSize: 13, fontWeight: 600, background: "none", border: "none", color: T.navy, cursor: "pointer", padding: 0, fontFamily: "var(--font-ui)" }}>↺ Ripristina parametri base</button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Dettaglio del calcolo: per chi vuole controllare i numeri */}
          {puoSalvare && (
            <div style={{ padding: "0 4px" }}>
              <button type="button" onClick={() => setDettaglioAperto(x => !x)}
                style={{ display: "flex", alignItems: "center", gap: 8, background: "none", border: "none", cursor: "pointer", padding: 0, fontSize: 13, fontWeight: 600, color: T.navy, fontFamily: "var(--font-ui)" }}>
                {dettaglioAperto ? "Nascondi il dettaglio del calcolo" : "Mostra il dettaglio del calcolo"} {chevron(dettaglioAperto)}
              </button>
              {dettaglioAperto && (
                <div style={{ marginTop: 10 }}>
                  <Riga label={`DL opere edili (P ${fmt(r.pEdili)})`} valore={euro(r.dlEdili)} />
                  <Riga label={`DL impianti (P ${fmt(r.pImpianti)})`} valore={euro(r.dlImpianti)} />
                  <Riga label="Direzione Lavori lorda" valore={euro(r.dlLordo)} />
                  <Riga label={`Project Management lordo (${fmt(dati.aliquotaPm, 2)}% di ${euro(r.importo)})`} valore={euro(r.pmLordo)} />
                  <Riga label={`Sconto ${fmt(dati.sconto, 2)}%`} valore={`− ${euro(r.scontoImporto)}`} colore={T.red} />
                  <Riga label="Project Management" valore={euro(r.pm)} forte />
                  <Riga label="Direzione Lavori" valore={euro(r.dl)} forte />
                  <div style={{ fontSize: 11, color: T.muted, marginTop: 6 }}>CP = V · G · Q · P, con P = 0,03 + 10 / V^0,4</div>
                </div>
              )}
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" }}>
            <button onClick={onClose} style={{ background: "transparent", color: T.ink, border: `1px solid ${T.borderMd}`, borderRadius: 99, padding: "10px 18px", fontSize: 14, fontWeight: 600, cursor: "pointer", fontFamily: "var(--font-ui)" }}>Annulla</button>
            <button onClick={() => onSave({ pm: r.pm, dl: r.dl, dati })} disabled={!puoSalvare}
              style={{ background: T.navy, color: "#fff", border: "none", borderRadius: 99, padding: "10px 20px", fontSize: 14, fontWeight: 600, fontFamily: "var(--font-ui)", boxShadow: puoSalvare ? "0 4px 14px rgba(19,49,92,0.25)" : "none", opacity: puoSalvare ? 1 : 0.45, cursor: puoSalvare ? "pointer" : "default" }}>Metti nell'offerta</button>
          </div>
        </div>
      </div>
    </BodyPortal>
  );
}
