import { useTheme } from "../contexts/ThemeContext";

/**
 * Elenco clienti in stile 2.0: righe compatte in una sola scheda (iniziali,
 * nome, azienda · progetti · commesse, totale a destra). Toccando una riga si
 * aprono sotto i progetti e le commesse collegati; "Elimina" sta lì dentro.
 * Usato da /clienti e da Impostazioni → Clienti.
 */
const currency = v => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(Number(v) || 0);
const iniziali = s => String(s || "?").trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || "").join("") || "?";
const COLORI = ["#13315C", "#1a6b3c", "#7c3aed", "#b45309", "#be185d", "#0e7490"];
const colore = s => COLORI[[...String(s || "")].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % COLORI.length];

export default function ClientiLista({ clienti, getProjects, getCommesse, expandedId, setExpandedId, onDelete, navigate, isMobile }) {
  const { T } = useTheme();
  const link = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, width: "100%", padding: "9px 12px", background: "transparent", border: "none", borderRadius: 10, cursor: "pointer", textAlign: "left", fontFamily: "var(--font-ui)" };
  const titoletto = { fontSize: 13, fontWeight: 600, color: T.muted, margin: "4px 0 4px 12px" };

  return (
    <div className="asm-fade-in" style={{ background: T.surface, border: `1px solid ${T.border}`, borderRadius: T.radius, backdropFilter: T.blurSm, WebkitBackdropFilter: T.blurSm, boxShadow: T.shadow, overflow: "hidden" }}>
      {clienti.map((c, i) => {
        const aperto = expandedId === c.id;
        const projs = getProjects(c);
        const comms = getCommesse(c);
        const totale = comms.reduce((s, com) => s + (Number(com.importo_offerta_base) || 0), 0);
        const sotto = [c.company && c.company !== c.full_name ? c.company : null, `${projs.length} ${projs.length === 1 ? "progetto" : "progetti"}`, `${comms.length} ${comms.length === 1 ? "commessa" : "commesse"}`].filter(Boolean).join(" · ");
        return (
          <div key={c.id} style={{ borderTop: i ? `0.5px solid ${T.border}` : "none", background: aperto ? T.surface2 : "transparent", transition: "background 160ms ease" }}>
            <button onClick={() => setExpandedId(aperto ? null : c.id)} className="glass-row"
              style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", padding: isMobile ? "12px 14px" : "12px 20px", background: "none", border: "none", cursor: "pointer", textAlign: "left", fontFamily: "var(--font-ui)" }}>
              <span style={{ width: 36, height: 36, borderRadius: "50%", flexShrink: 0, background: colore(c.full_name), color: "#fff", fontSize: 13, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>{iniziali(c.full_name)}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: "block", fontSize: 15, fontWeight: 600, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.full_name}</span>
                <span style={{ display: "block", fontSize: 13, color: T.muted, marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sotto}</span>
              </span>
              {totale > 0 && <span style={{ fontSize: 14, fontWeight: 650, color: T.ink, flexShrink: 0 }}>{currency(totale)}</span>}
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={T.muted} strokeWidth="2.2" strokeLinecap="round" style={{ flexShrink: 0, transform: aperto ? "rotate(90deg)" : "none", transition: "transform 200ms ease" }}><path d="M9 6l6 6-6 6" /></svg>
            </button>

            {aperto && (
              <div style={{ padding: isMobile ? "0 10px 12px 58px" : "0 16px 14px 64px", display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 8 }}>
                <div>
                  <div style={titoletto}>Progetti</div>
                  {projs.length === 0 ? <div style={{ fontSize: 13, color: T.muted, padding: "6px 12px" }}>Nessun progetto</div>
                    : projs.map(p => (
                      <button key={p.id} onClick={() => navigate(`/progetti/${p.id}`)} style={link} className="glass-row">
                        <span style={{ fontSize: 14, fontWeight: 600, color: p.archived ? T.muted : T.ink, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}{p.archived ? <span style={{ fontWeight: 400 }}> · archiviato</span> : null}</span>
                        <span style={{ color: T.muted }}>›</span>
                      </button>
                    ))}
                </div>
                <div>
                  <div style={titoletto}>Commesse</div>
                  {comms.length === 0 ? <div style={{ fontSize: 13, color: T.muted, padding: "6px 12px" }}>Nessuna commessa</div>
                    : comms.map(com => (
                      <button key={com.id} onClick={() => navigate(`/commesse/${com.id}`)} style={link} className="glass-row">
                        <span style={{ minWidth: 0 }}>
                          <span style={{ display: "block", fontSize: 14, fontWeight: 600, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{com.nome_commessa}</span>
                          {com.numero_offerta && <span style={{ display: "block", fontSize: 12, color: T.muted }}>offerta {com.numero_offerta}</span>}
                        </span>
                        <span style={{ fontSize: 14, fontWeight: 600, color: T.ink, whiteSpace: "nowrap" }}>{currency(com.importo_offerta_base)}</span>
                      </button>
                    ))}
                </div>
                {onDelete && (
                  <div style={{ gridColumn: "1 / -1", display: "flex", justifyContent: "flex-end", paddingTop: 4 }}>
                    <button onClick={() => onDelete(c.id)} style={{ background: "none", border: "none", cursor: "pointer", color: T.red, fontFamily: "var(--font-ui)", fontSize: 14, fontWeight: 600, padding: "6px 8px" }}>Elimina cliente</button>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
