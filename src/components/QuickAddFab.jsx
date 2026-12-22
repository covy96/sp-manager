import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useTheme } from "../contexts/ThemeContext";
import { useStudio } from "../hooks/useStudio";
import BodyPortal from "./BodyPortal";

/**
 * Pulsante "+" fisso sul telefono, a portata di pollice sopra la barra in basso.
 * Azioni rapide: Registra ore (Timesheet), Nuovo task e Nuovo report di cantiere
 * (scegliendo prima il progetto). Il progetto apre lo strumento giusto tramite
 * location.state.quick ("task" | "report"), letto da ProjectDetailPage.
 */
const AZIONI = [
  { id: "ore",    label: "Registra ore",              sub: "Timesheet di oggi",           icon: "M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z" },
  { id: "task",   label: "Nuovo task",                sub: "Scegli il progetto",          icon: "M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9" },
  { id: "report", label: "Nuovo report di cantiere",  sub: "Scegli il progetto",          icon: "M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6" },
];

const RECENTI_KEY = "asm_quick_progetti_recenti";
const leggiRecenti = () => { try { return JSON.parse(localStorage.getItem(RECENTI_KEY) || "[]"); } catch { return []; } };
const salvaRecente = id => { try { localStorage.setItem(RECENTI_KEY, JSON.stringify([id, ...leggiRecenti().filter(x => x !== id)].slice(0, 5))); } catch { /* storage pieno */ } };

export default function QuickAddFab({ hidden = false }) {
  const { T, isDark } = useTheme();
  const navigate = useNavigate();
  const { studioId } = useStudio();
  const [open, setOpen] = useState(false);
  const [azione, setAzione] = useState(null); // null = elenco azioni; "task" | "report" = scelta progetto
  const [progetti, setProgetti] = useState(null);
  const [cerca, setCerca] = useState("");
  const cercaRef = useRef(null);

  const chiudi = () => { setOpen(false); setAzione(null); setCerca(""); };

  useEffect(() => {
    if (!azione || progetti || !studioId) return;
    supabase.from("projects").select("id,name,client,archived")
      .eq("studio", studioId).eq("archived", false).eq("nascosto_offerta", false).is("deleted_at", null)
      .order("name", { ascending: true })
      .then(({ data }) => setProgetti(data || []));
  }, [azione, progetti, studioId]);
  useEffect(() => { if (azione) setTimeout(() => cercaRef.current?.focus(), 250); }, [azione]);

  const elenco = useMemo(() => {
    if (!progetti) return [];
    const q = cerca.trim().toLowerCase();
    if (q) return progetti.filter(p => `${p.name} ${p.client || ""}`.toLowerCase().includes(q)).slice(0, 30);
    const rec = leggiRecenti();
    const recenti = rec.map(id => progetti.find(p => p.id === id)).filter(Boolean);
    return [...recenti, ...progetti.filter(p => !rec.includes(p.id))].slice(0, 30);
  }, [progetti, cerca]);

  const scegli = (a) => {
    if (a.id === "ore") { chiudi(); navigate("/timesheet", { state: { quick: "ore", n: Date.now() } }); return; }
    setAzione(a.id);
  };
  const apriProgetto = (p) => {
    salvaRecente(p.id);
    const quick = azione;
    chiudi();
    navigate(`/progetti/${p.id}`, { state: { quick, n: Date.now() } });
  };

  if (hidden) return null;
  const bg = isDark ? "#1c1c1e" : "#ffffff";
  const riga = { display: "flex", alignItems: "center", gap: 14, width: "100%", padding: "12px 16px", border: "none", background: "transparent", cursor: "pointer", textAlign: "left", fontFamily: "var(--font-ui)", minHeight: 52 };

  return (
    <>
      <button aria-label="Aggiungi" onClick={() => setOpen(true)} className="asm-fab"
        style={{ position: "fixed", right: 16, bottom: "calc(64px + env(safe-area-inset-bottom) + 14px)", zIndex: 41, width: 52, height: 52, borderRadius: "50%", border: "none", background: T.navy, color: "#fff", boxShadow: "0 6px 18px rgba(19,49,92,0.35)", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
      </button>

      {open && (
        <BodyPortal>
          <div onClick={chiudi} style={{ position: "fixed", inset: 0, zIndex: 300, background: "rgba(0,0,0,0.35)", animation: "asm-backdrop-in 180ms ease both", display: "flex", alignItems: "flex-end" }}>
            <div onClick={e => e.stopPropagation()} className="asm-sheet-in"
              style={{ width: "100%", background: bg, borderRadius: "18px 18px 0 0", paddingBottom: "calc(env(safe-area-inset-bottom) + 8px)", maxHeight: "80vh", display: "flex", flexDirection: "column", boxShadow: "0 -6px 24px rgba(0,0,0,0.2)" }}>
              <div style={{ width: 36, height: 4, borderRadius: 2, background: T.borderMd, margin: "8px auto 4px" }} />
              {!azione ? (
                <>
                  <div style={{ padding: "6px 16px 8px", fontFamily: "var(--font-ui)", fontSize: 13, color: T.muted }}>Aggiungi velocemente</div>
                  {AZIONI.map(a => (
                    <button key={a.id} onClick={() => scegli(a)} style={riga}>
                      <span style={{ width: 36, height: 36, borderRadius: 10, background: T.navyLight || "rgba(19,49,92,0.08)", color: T.navy, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d={a.icon} /></svg>
                      </span>
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: "block", fontSize: 15, fontWeight: 600, color: T.ink }}>{a.label}</span>
                        <span style={{ display: "block", fontSize: 12, color: T.muted, marginTop: 1 }}>{a.sub}</span>
                      </span>
                      <span style={{ color: T.muted, fontSize: 18 }}>›</span>
                    </button>
                  ))}
                </>
              ) : (
                <>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 12px 8px" }}>
                    <button onClick={() => { setAzione(null); setCerca(""); }} aria-label="Indietro" style={{ border: "none", background: "transparent", color: T.navy, fontSize: 15, fontFamily: "var(--font-ui)", cursor: "pointer", padding: "6px 4px" }}>‹ Indietro</button>
                    <span style={{ flex: 1, textAlign: "center", fontFamily: "var(--font-ui)", fontSize: 15, fontWeight: 600, color: T.ink, marginRight: 60 }}>{azione === "task" ? "Nuovo task in…" : "Nuovo report in…"}</span>
                  </div>
                  <div style={{ padding: "0 16px 8px" }}>
                    <input ref={cercaRef} value={cerca} onChange={e => setCerca(e.target.value)} placeholder="Cerca progetto o cliente"
                      style={{ width: "100%", height: 38, borderRadius: 10, border: `0.5px solid ${T.borderMd}`, background: T.inputBg, color: T.inputText || T.ink, padding: "0 12px", fontFamily: "var(--font-ui)", fontSize: 16, outline: "none" }} />
                  </div>
                  <div style={{ overflowY: "auto", flex: 1 }}>
                    {!progetti && <div style={{ padding: 20, textAlign: "center", fontFamily: "var(--font-ui)", fontSize: 13, color: T.muted }}>Caricamento…</div>}
                    {progetti && elenco.length === 0 && <div style={{ padding: 20, textAlign: "center", fontFamily: "var(--font-ui)", fontSize: 13, color: T.muted }}>Nessun progetto trovato</div>}
                    {elenco.map(p => (
                      <button key={p.id} onClick={() => apriProgetto(p)} style={{ ...riga, minHeight: 48, borderTop: `0.5px solid ${T.border}` }}>
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span style={{ display: "block", fontSize: 15, fontWeight: 600, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</span>
                          {p.client && <span style={{ display: "block", fontSize: 12, color: T.muted }}>{p.client}</span>}
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </BodyPortal>
      )}
    </>
  );
}
