import { useEffect, useState } from "react";
import ProgressLabel from "../../components/ProgressLabel";
import { usePageTitleOnMount } from "../../hooks/usePageTitle";
import { useStudio } from "../../hooks/useStudio";
import { supabase } from "../../lib/supabase";
import { useTheme } from "../../contexts/ThemeContext";
import { useToast } from "../../contexts/ToastContext";
import {
  BLOCCHI_FISSI, MODALITA_PAGAMENTO, INQUADRAMENTO,
  RATE_C_DEFAULT, DEFAULTS_BASE, sezioniBase, descrizioneSuggerita,
} from "../../lib/offertaTemplate";
import { conferma } from "../../lib/conferma";

const mono = { fontFamily: "var(--font-label)" };
const pulisci = (t) => String(t).replace(/\*\*/g, "");

export default function RegolazioneOffertaPage() {
  const { T } = useTheme();
  const showToast = useToast();
  usePageTitleOnMount("Regolazione offerta");
  const { studioId, studio } = useStudio();

  const [ov, setOv]         = useState({});     // override su studio.offerta_template
  const [savedJson, setSavedJson] = useState("{}"); // ultimo stato salvato, per segnalare modifiche pendenti
  const [saving, setSaving] = useState(false);
  const [open, setOpen]     = useState({ flag: true }); // sezioni collassabili
  const [sezOpen, setSezOpen] = useState({});   // sotto-sezioni "Sezioni e voci"

  // Preset rapidi (voci_offerta_template)
  const [preset, setPreset]       = useState([]);
  const [newNome, setNewNome]     = useState("");
  const [newPrezzo, setNewPrezzo] = useState("");
  // Logo copertina
  const [coverLogoUrl, setCoverLogoUrl] = useState("");
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const applyTemplate = (tpl) => {
    const t = tpl && typeof tpl === "object" ? JSON.parse(JSON.stringify(tpl)) : {};
    setOv(t);
    setSavedJson(JSON.stringify(t));
  };

  useEffect(() => {
    applyTemplate(studio?.offerta_template);
    setCoverLogoUrl(studio?.offerta_logo_url || "");
  }, [studio?.id]);

  const dirty = JSON.stringify(ov) !== savedJson;
  // Avvisa prima di chiudere/ricaricare la pagina con modifiche non salvate.
  useEffect(() => {
    if (!dirty) return;
    const h = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const handleCoverLogoUpload = async (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    setUploadingLogo(true);
    const ext = (file.name.split(".").pop() || "png").toLowerCase();
    const path = `${studioId}/offerta-cover-logo.${ext}`;
    const { error: upErr } = await supabase.storage.from("report-logos").upload(path, file, { upsert: true });
    if (upErr) { showToast("Errore upload: " + upErr.message, "error"); setUploadingLogo(false); return; }
    const { data: { publicUrl } } = supabase.storage.from("report-logos").getPublicUrl(path);
    const newUrl = publicUrl + "?t=" + Date.now();
    await supabase.from("studios").update({ offerta_logo_url: newUrl }).eq("id", studioId);
    setCoverLogoUrl(newUrl);
    showToast("Logo copertina caricato", "success");
    setUploadingLogo(false);
  };
  const removeCoverLogo = async () => {
    await supabase.from("studios").update({ offerta_logo_url: null }).eq("id", studioId);
    setCoverLogoUrl("");
    showToast("Logo copertina rimosso", "success");
  };

  useEffect(() => { if (studioId) loadPreset(); }, [studioId]);
  const loadPreset = async () => {
    const { data } = await supabase.from("voci_offerta_template").select("*").eq("studio", studioId).order("order", { ascending: true }).order("created_at", { ascending: true });
    setPreset(data || []);
  };

  // ── stili ────────────────────────────────────────────────────────────────
  const inputSt = { width: "100%", padding: "8px 10px", boxSizing: "border-box", border: `0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: T.surface, color: T.ink, fontSize: 12.5, fontFamily: "var(--font-ui)", outline: "none" };
  const labelSt = { ...mono, fontSize: 10, letterSpacing: "0.18em", textTransform: "uppercase", color: T.muted, marginBottom: 6 };
  const cardSt = { background: T.surface, border: `1px solid ${T.border}`, borderRadius: T.radius, boxShadow: T.shadow, marginBottom: 16, overflow: "hidden" };

  const Check = ({ checked, onChange }) => (
    <input type="checkbox" checked={!!checked} onChange={onChange} style={{ accentColor: T.navy, width: 14, height: 14, flexShrink: 0, cursor: "pointer" }} />
  );

  // ── accessor / mutatori override ───────────────────────────────────────────
  const getDefault = (k) => { const d = ov.defaults || {}; return d[k] !== undefined ? d[k] : DEFAULTS_BASE[k]; };
  const setDefault = (k, v) => setOv(o => ({ ...o, defaults: { ...(o.defaults || {}), [k]: v } }));
  const toggleInArray = (k, id) => {
    const cur = getDefault(k) || [];
    setDefault(k, cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]);
  };

  const getSez = (sid) => ov.sezioni?.[sid] || {};
  const setSez = (sid, patch) => setOv(o => ({ ...o, sezioni: { ...(o.sezioni || {}), [sid]: { ...(o.sezioni?.[sid] || {}), ...patch } } }));
  const setVoceOv = (sid, vid, patch) => setOv(o => {
    const sez = o.sezioni?.[sid] || {};
    return { ...o, sezioni: { ...(o.sezioni || {}), [sid]: { ...sez, voci: { ...(sez.voci || {}), [vid]: { ...(sez.voci?.[vid] || {}), ...patch } } } } };
  });
  const addVoceExtra = (sid) => setOv(o => {
    const sez = o.sezioni?.[sid] || {};
    const extra = Array.isArray(sez.vociExtra) ? sez.vociExtra : [];
    return { ...o, sezioni: { ...(o.sezioni || {}), [sid]: { ...sez, vociExtra: [...extra, { id: `x${Date.now().toString(36)}`, testo: "", prezzo: true, prezzoLabel: "", prezzoDefault: "" }] } } };
  });
  const setVoceExtra = (sid, idx, patch) => setOv(o => {
    const sez = o.sezioni?.[sid] || {};
    return { ...o, sezioni: { ...(o.sezioni || {}), [sid]: { ...sez, vociExtra: (sez.vociExtra || []).map((v, i) => i === idx ? { ...v, ...patch } : v) } } };
  });
  const removeVoceExtra = (sid, idx) => setOv(o => {
    const sez = o.sezioni?.[sid] || {};
    return { ...o, sezioni: { ...(o.sezioni || {}), [sid]: { ...sez, vociExtra: (sez.vociExtra || []).filter((_, i) => i !== idx) } } };
  });
  // Sezioni create dallo studio: titolo + modo prezzo in ov.sezioniCustom, voci in ov.sezioni[id].vociExtra.
  const tutteSez = sezioniBase(ov);
  const addSezione = () => {
    const id = `cs${Date.now().toString(36)}`;
    setOv(o => ({ ...o, sezioniCustom: [...(Array.isArray(o.sezioniCustom) ? o.sezioniCustom : []), { id, titolo: "", modoPrezzo: "voci" }] }));
    setSezOpen(s => ({ ...s, [id]: true }));
  };
  const setSezCustom = (id, patch) => setOv(o => ({ ...o, sezioniCustom: (o.sezioniCustom || []).map(c => c.id === id ? { ...c, ...patch } : c) }));
  const removeSezione = async (id) => {
    if (!(await conferma("Eliminare questa sezione e le sue voci? Sparirà anche dalle offerte che la usano."))) return;
    setOv(o => {
      const { [id]: _, ...sezioni } = o.sezioni || {};
      const d = o.defaults || {};
      return {
        ...o,
        sezioniCustom: (o.sezioniCustom || []).filter(c => c.id !== id),
        sezioni,
        defaults: Array.isArray(d.sezioniAttive) ? { ...d, sezioniAttive: d.sezioniAttive.filter(x => x !== id) } : d,
      };
    });
  };
  // Riordina le voci di una sezione salvando l'ordine completo degli id.
  const moveVoce = (sid, ord, pos, dir) => {
    const j = pos + dir;
    if (j < 0 || j >= ord.length) return;
    const arr = [...ord];
    [arr[pos], arr[j]] = [arr[j], arr[pos]];
    setSez(sid, { ordine: arr });
  };

  const getBloc = (id, field, def) => { const b = ov.blocchi?.[id] || {}; return b[field] !== undefined ? b[field] : def; };
  const setBloc = (id, patch) => setOv(o => ({ ...o, blocchi: { ...(o.blocchi || {}), [id]: { ...(o.blocchi?.[id] || {}), ...patch } } }));

  const rateC = ov.pagamento?.rateCDefault || RATE_C_DEFAULT;
  const setRateC = (arr) => setOv(o => ({ ...o, pagamento: { ...(o.pagamento || {}), rateCDefault: arr } }));

  // ── salvataggio ────────────────────────────────────────────────────────────
  const salva = async () => {
    setSaving(true);
    const { data, error } = await supabase.from("studios").update({ offerta_template: ov }).eq("id", studioId).select("offerta_template");
    setSaving(false);
    if (error) { showToast("Errore salvataggio: " + error.message, "error"); return; }
    // Con la RLS un UPDATE non permesso non dà errore: aggiorna 0 righe. Lo segnaliamo.
    if (!data || data.length === 0) { showToast("Salvataggio non riuscito: nessuna modifica scritta (permessi sullo studio?)", "error"); return; }
    applyTemplate(data[0].offerta_template);
    showToast("Regolazione salvata", "success");
  };

  const resetTutto = async () => {
    if (!(await conferma("Ripristinare tutti i valori di default? Le personalizzazioni verranno perse."))) return;
    setSaving(true);
    const { data, error } = await supabase.from("studios").update({ offerta_template: {} }).eq("id", studioId).select("offerta_template");
    setSaving(false);
    if (error || !data || data.length === 0) { showToast("Ripristino non riuscito" + (error ? ": " + error.message : ""), "error"); return; }
    applyTemplate({});
    showToast("Ripristinato ai default", "success");
  };

  // Preset rapidi CRUD
  const addPreset = async (e) => {
    e.preventDefault();
    if (!newNome.trim()) return;
    const { error } = await supabase.from("voci_offerta_template").insert({ studio: studioId, nome: newNome.trim(), prezzo_default: Number(newPrezzo) || 0, order: preset.length });
    if (error) { showToast("Errore salvataggio preset: " + error.message, "error"); return; }
    setNewNome(""); setNewPrezzo(""); await loadPreset();
  };
  const delPreset = async (id) => { if (!(await conferma("Eliminare questa voce preset?"))) return; await supabase.from("voci_offerta_template").delete().eq("id", id); await loadPreset(); };

  const Header = ({ id, titolo, sub }) => (
    <div onClick={() => setOpen(o => ({ ...o, [id]: !o[id] }))}
      style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", cursor: "pointer", borderBottom: open[id] ? `0.5px solid ${T.border}` : "none" }}>
      <div>
        <div style={{ fontSize: 13.5, fontWeight: 600, color: T.ink }}>{titolo}</div>
        {sub && <div style={{ ...mono, fontSize: 9.5, color: T.muted, marginTop: 2 }}>{sub}</div>}
      </div>
      <span style={{ color: T.muted, fontSize: 12 }}>{open[id] ? "▲" : "▼"}</span>
    </div>
  );

  return (
    <div style={{ maxWidth: 760, paddingBottom: 80 }}>
      <div style={{ marginBottom: 20 }}>
        <div style={{ fontSize: 26, fontWeight: 700, color: T.ink, letterSpacing: '-0.025em', marginBottom: 4 }}>Regolazione offerta</div>
        <div style={{ ...mono, fontSize: 10, color: T.muted, lineHeight: 1.6 }}>
          Personalizza il documento d'offerta per il tuo studio: testi fissi, flag di default, prezzi
          precompilati e voci. Le modifiche valgono per le nuove offerte. Nei testi: <b>«…»</b> = campo
          da compilare, <b>**…**</b> = grassetto.
        </div>
      </div>

      {/* ── Logo copertina ─────────────────────────────────────────────────── */}
      <div style={cardSt}>
        <div style={{ padding: "16px 20px" }}>
          <div style={{ ...labelSt, marginBottom: 8 }}>Logo copertina</div>
          <div style={{ ...mono, fontSize: 9.5, color: T.muted, marginBottom: 12, lineHeight: 1.5 }}>
            Immagine mostrata in copertina del documento d'offerta (PDF/Word). Se vuoto, si usa il logo dei report. PNG con sfondo trasparente consigliato.
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
            {coverLogoUrl
              ? <img src={coverLogoUrl} alt="logo copertina" style={{ height: 48, maxWidth: 240, objectFit: "contain", border: `1px solid ${T.border}`, borderRadius: T.radiusSm, padding: 6, background: "#fff" }} />
              : <div style={{ ...mono, fontSize: 10, color: T.muted, height: 48, display: "flex", alignItems: "center" }}>Nessun logo copertina</div>}
            <label style={{ ...mono, fontSize: 10, letterSpacing: "0.06em", textTransform: "uppercase", border: `0.5px solid ${T.navy}`, borderRadius: T.radiusSm, color: T.navy, padding: "8px 16px", cursor: uploadingLogo ? "default" : "pointer", background: "transparent" }}>
              {uploadingLogo ? "Carico…" : (coverLogoUrl ? "Cambia" : "Carica logo")}
              <input type="file" accept="image/*" onChange={handleCoverLogoUpload} disabled={uploadingLogo} style={{ display: "none" }} />
            </label>
            {coverLogoUrl && <button onClick={removeCoverLogo} style={{ ...mono, fontSize: 10, background: "none", border: "none", color: T.red, cursor: "pointer" }}>Rimuovi</button>}
          </div>
        </div>
      </div>

      {/* ── 1. Flag di default ─────────────────────────────────────────────── */}
      <div style={cardSt}>
        <Header id="flag" titolo="Flag di default" sub="Cosa è attivo quando crei una nuova offerta" />
        {open.flag && (
          <div style={{ padding: "16px 20px", display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ display: "flex", gap: 20, flexWrap: "wrap" }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", ...mono, fontSize: 11.5, color: T.ink }}>
                <Check checked={getDefault("copertina")} onChange={() => setDefault("copertina", !getDefault("copertina"))} /> Pagina di copertina
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", ...mono, fontSize: 11.5, color: T.ink }}>
                <Check checked={getDefault("firma")} onChange={() => setDefault("firma", !getDefault("firma"))} /> Includi firma
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", ...mono, fontSize: 11.5, color: T.ink }}>
                <Check checked={getDefault("inquadramentoAttivo")} onChange={() => setDefault("inquadramentoAttivo", !getDefault("inquadramentoAttivo"))} /> Inquadramento progetto
              </label>
            </div>

            <div>
              <div style={labelSt}>Prestazioni attive di default</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 20px" }}>
                {tutteSez.map(s => (
                  <label key={s.id} style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", ...mono, fontSize: 11, color: T.ink }}>
                    <Check checked={(getDefault("sezioniAttive") || []).includes(s.id)} onChange={() => toggleInArray("sezioniAttive", s.id)} /> {s.titolo}
                  </label>
                ))}
              </div>
            </div>

            <div>
              <div style={labelSt}>Testi fissi attivi di default</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 20px" }}>
                {BLOCCHI_FISSI.map(b => (
                  <label key={b.id} style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", ...mono, fontSize: 11, color: T.ink }}>
                    <Check checked={(getDefault("blocchiAttivi") || []).includes(b.id)} onChange={() => toggleInArray("blocchiAttivi", b.id)} /> {b.titolo}
                  </label>
                ))}
              </div>
            </div>

            <div>
              <div style={labelSt}>Opzioni di pagamento attive di default</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 20px" }}>
                {MODALITA_PAGAMENTO.map(o => (
                  <label key={o.id} style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", ...mono, fontSize: 11, color: T.ink }}>
                    <Check checked={(getDefault("opzioniPagamento") || []).includes(o.id)} onChange={() => toggleInArray("opzioniPagamento", o.id)} /> Opzione {o.id}
                  </label>
                ))}
              </div>
            </div>

            <div>
              <div style={labelSt}>Rate opzione C (default)</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {rateC.map((r, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <input type="number" value={r.percentuale} onChange={e => setRateC(rateC.map((x, j) => j === i ? { ...x, percentuale: e.target.value } : x))} style={{ ...inputSt, width: 70, textAlign: "right" }} />
                    <span style={{ ...mono, fontSize: 11, color: T.muted }}>%</span>
                    <input value={r.descrizione} onChange={e => setRateC(rateC.map((x, j) => j === i ? { ...x, descrizione: e.target.value } : x))} placeholder="descrizione rata" style={{ ...inputSt, flex: 1 }} />
                    <button onClick={() => setRateC(rateC.filter((_, j) => j !== i))} style={{ background: "none", border: "none", cursor: "pointer", color: T.red, fontSize: 15, padding: "0 4px" }}>×</button>
                  </div>
                ))}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <button onClick={() => setRateC([...rateC, { percentuale: 0, descrizione: "" }])} style={{ ...mono, fontSize: 10, border: `0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: "transparent", color: T.muted, padding: "6px 12px", cursor: "pointer" }}>+ Aggiungi rata</button>
                  {(() => { const t = rateC.reduce((s, r) => s + (Number(r.percentuale) || 0), 0); return <span style={{ ...mono, fontSize: 10, color: t === 100 ? T.green : T.red }}>Totale {t}%</span>; })()}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ── 2. Sezioni e voci (prezzi + testi + aggiungi) ──────────────────── */}
      <div style={cardSt}>
        <Header id="voci" titolo="Sezioni e voci" sub="Riordina (▲▼), testi, prezzo fisso o a cadauno, aggiungi/nascondi voci" />
        {open.voci && (
          <div style={{ padding: "12px 20px", display: "flex", flexDirection: "column", gap: 8 }}>
            {tutteSez.map(sez => {
              const so = getSez(sez.id);
              const isOpen = sezOpen[sez.id];
              const cs = sez.custom ? (ov.sezioniCustom || []).find(c => c.id === sez.id) : null;
              return (
                <div key={sez.id} style={{ border: `1px solid ${T.border}`, borderRadius: T.radiusSm }}>
                  <div onClick={() => setSezOpen(s => ({ ...s, [sez.id]: !s[sez.id] }))}
                    style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 12px", cursor: "pointer" }}>
                    <div style={{ fontSize: 12, fontWeight: 600, color: cs && !cs.titolo ? T.muted : T.ink }}>
                      {cs && !cs.titolo ? "Nuova sezione" : sez.titolo}
                      {cs && <span style={{ ...mono, fontSize: 8.5, letterSpacing: "0.1em", color: T.navy, marginLeft: 8, fontWeight: 400 }}>AGGIUNTA</span>}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span style={{ ...mono, fontSize: 10, color: T.muted }}>{sez.modoPrezzo === "voci" ? "prezzo per voce" : "forfait"}</span>
                      <span style={{ color: T.muted, fontSize: 11 }}>{isOpen ? "▲" : "▼"}</span>
                    </div>
                  </div>
                  {isOpen && (
                    <div style={{ padding: "10px 12px", borderTop: `0.5px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 10 }}>
                      {cs && (
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <input value={cs.titolo || ""} onChange={e => setSezCustom(cs.id, { titolo: e.target.value })} placeholder="Titolo sezione (es. CONSULENZA ENERGETICA)" autoFocus={!cs.titolo} style={{ ...inputSt, flex: "1 1 220px", fontWeight: 600 }} />
                          <select value={sez.modoPrezzo} onChange={e => setSezCustom(cs.id, { modoPrezzo: e.target.value })} style={{ ...inputSt, width: 160, fontSize: 10.5, cursor: "pointer" }}>
                            <option value="voci">Prezzo per voce</option>
                            <option value="forfait">Forfait</option>
                          </select>
                          <button onClick={() => removeSezione(cs.id)} style={{ ...mono, fontSize: 10, background: "none", border: "none", color: T.red, cursor: "pointer", padding: 0 }}>elimina sezione</button>
                        </div>
                      )}
                      {sez.modoPrezzo === "forfait" && (
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <span style={{ ...mono, fontSize: 10, color: T.muted }}>Prezzo forfait default</span>
                          <input type="number" value={so.prezzoDefault ?? ""} onChange={e => setSez(sez.id, { prezzoDefault: e.target.value === "" ? undefined : Number(e.target.value) })} placeholder="€" style={{ ...inputSt, width: 120, textAlign: "right" }} />
                        </div>
                      )}
                      {sez.conDescrizione && (
                        <div style={{ display: "flex", flexDirection: "column", gap: 6, paddingBottom: 10, borderBottom: `0.5px solid ${T.border}` }}>
                          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                            <span style={{ ...mono, fontSize: 8.5, letterSpacing: "0.1em", color: T.navy }}>DESCRIZIONE (SENZA PUNTO)</span>
                            {!(so.descrizione || "").trim() && (
                              <button onClick={() => setSez(sez.id, { descrizione: descrizioneSuggerita(sez.titolo.charAt(0) + sez.titolo.slice(1).toLowerCase().replace(/\b(\w)/g, c => c.toUpperCase())) })}
                                style={{ ...mono, fontSize: 10, background: "none", border: "none", color: T.navy, cursor: "pointer", padding: 0 }}>usa testo suggerito</button>
                            )}
                          </div>
                          <textarea value={so.descrizione || ""} onChange={e => setSez(sez.id, { descrizione: e.target.value })} rows={3}
                            placeholder="Breve paragrafo mostrato sotto il titolo, prima delle voci, senza pallino. Vuoto = non compare."
                            style={{ ...inputSt, resize: "vertical", fontSize: 11.5 }} />
                        </div>
                      )}
                      {/* voci in ordine, riordinabili */}
                      {(() => {
                        const defVoci = sez.gruppi.flatMap(g => g.voci);
                        const extraVoci = so.vociExtra || [];
                        const defMap = Object.fromEntries(defVoci.map(v => [v.id, v]));
                        const extraIdxMap = Object.fromEntries(extraVoci.map((v, i) => [v.id, i]));
                        const allIds = [...defVoci.map(v => v.id), ...extraVoci.map(v => v.id)];
                        const ord = Array.isArray(so.ordine) && so.ordine.length
                          ? [...so.ordine.filter(id => allIds.includes(id)), ...allIds.filter(id => !so.ordine.includes(id))]
                          : allIds;
                        const conPrezzoSez = sez.modoPrezzo === "voci";
                        return ord.map((id, pos) => {
                          const isExtra = id in extraIdxMap;
                          const arrows = (
                            <div style={{ display: "flex", flexDirection: "column", gap: 2, flexShrink: 0, paddingTop: 2 }}>
                              <button onClick={() => moveVoce(sez.id, ord, pos, -1)} disabled={pos === 0} style={{ background: "none", border: "none", cursor: pos === 0 ? "default" : "pointer", color: pos === 0 ? T.border : T.muted, fontSize: 11, lineHeight: 1, padding: "1px 4px" }}>▲</button>
                              <button onClick={() => moveVoce(sez.id, ord, pos, 1)} disabled={pos === ord.length - 1} style={{ background: "none", border: "none", cursor: pos === ord.length - 1 ? "default" : "pointer", color: pos === ord.length - 1 ? T.border : T.muted, fontSize: 11, lineHeight: 1, padding: "1px 4px" }}>▼</button>
                            </div>
                          );
                          if (isExtra) {
                            const idx = extraIdxMap[id];
                            const v = extraVoci[idx];
                            const isCad = /cad/i.test(v.prezzoLabel || "");
                            return (
                              <div key={id} style={{ display: "flex", gap: 8, padding: "8px 0", borderBottom: `0.5px solid ${T.border}`, background: T.surface2 }}>
                                {arrows}
                                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                                  <div style={{ ...mono, fontSize: 8.5, letterSpacing: "0.1em", color: T.navy }}>VOCE AGGIUNTA</div>
                                  <textarea value={v.testo} onChange={e => setVoceExtra(sez.id, idx, { testo: e.target.value })} rows={2} placeholder="Testo della voce…" style={{ ...inputSt, resize: "vertical", fontSize: 11.5 }} />
                                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                    <span style={{ ...mono, fontSize: 8.5, letterSpacing: "0.1em", color: T.navy, whiteSpace: "nowrap" }}>NOME APP</span>
                                    <input value={v.nomeApp || ""} onChange={e => setVoceExtra(sez.id, idx, { nomeApp: e.target.value })} placeholder="es. CILA — solo per ricerca, non nel PDF" style={{ ...inputSt, height: 26, fontSize: 11, padding: "4px 8px" }} />
                                  </div>
                                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                                    <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", ...mono, fontSize: 10, color: T.muted }}>
                                      <Check checked={v.prezzo !== false} onChange={() => setVoceExtra(sez.id, idx, { prezzo: v.prezzo === false })} /> Con prezzo
                                    </label>
                                    {v.prezzo !== false && (
                                      <select value={isCad ? "cad" : "fisso"} onChange={e => setVoceExtra(sez.id, idx, { prezzoLabel: e.target.value === "cad" ? "Cad. €" : "" })} style={{ ...inputSt, width: 160, fontSize: 10.5, cursor: "pointer" }}>
                                        <option value="fisso">Prezzo fisso</option>
                                        <option value="cad">A numero (Cad. €)</option>
                                      </select>
                                    )}
                                    {v.prezzo !== false && isCad && <span style={{ ...mono, fontSize: 10, color: T.muted }}>usa «_» nel testo per il numero</span>}
                                    <button onClick={() => removeVoceExtra(sez.id, idx)} style={{ ...mono, fontSize: 10, background: "none", border: "none", color: T.red, cursor: "pointer", padding: 0 }}>rimuovi</button>
                                  </div>
                                </div>
                                {v.prezzo !== false && (
                                  <input type="number" value={v.prezzoDefault ?? ""} onChange={e => setVoceExtra(sez.id, idx, { prezzoDefault: e.target.value === "" ? undefined : Number(e.target.value) })} placeholder="€ default" style={{ ...inputSt, width: 100, height: 30, textAlign: "right", flexShrink: 0 }} />
                                )}
                              </div>
                            );
                          }
                          const v = defMap[id];
                          const vo = so.voci?.[v.id] || {};
                          const nascosta = !!vo.nascosta;
                          const testo = vo.testo != null && vo.testo !== "" ? vo.testo : v.testo;
                          const labelEff = vo.prezzoLabel !== undefined ? vo.prezzoLabel : v.prezzoLabel;
                          const isCad = /cad/i.test(labelEff || "");
                          const hasPrezzo = conPrezzoSez && v.prezzo;
                          return (
                            <div key={id} style={{ display: "flex", gap: 8, padding: "8px 0", borderBottom: `0.5px solid ${T.border}`, opacity: nascosta ? 0.5 : 1 }}>
                              {arrows}
                              <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                                <textarea value={testo} onChange={e => setVoceOv(sez.id, v.id, { testo: e.target.value })} rows={2} style={{ ...inputSt, resize: "vertical", fontSize: 11.5 }} />
                                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                  <span style={{ ...mono, fontSize: 8.5, letterSpacing: "0.1em", color: T.navy, whiteSpace: "nowrap" }}>NOME APP</span>
                                  <input value={vo.nomeApp || ""} onChange={e => setVoceOv(sez.id, v.id, { nomeApp: e.target.value })} placeholder="es. CILA — solo per ricerca, non nel PDF" style={{ ...inputSt, height: 26, fontSize: 11, padding: "4px 8px" }} />
                                </div>
                                <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                                  <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer", ...mono, fontSize: 10, color: T.muted }}>
                                    <Check checked={nascosta} onChange={() => setVoceOv(sez.id, v.id, { nascosta: !nascosta })} /> Nascondi
                                  </label>
                                  {hasPrezzo && (
                                    <select value={isCad ? "cad" : "fisso"} onChange={e => setVoceOv(sez.id, v.id, { prezzoLabel: e.target.value === "cad" ? "Cad. €" : "" })} style={{ ...inputSt, width: 160, fontSize: 10.5, cursor: "pointer" }}>
                                      <option value="fisso">Prezzo fisso</option>
                                      <option value="cad">A numero (Cad. €)</option>
                                    </select>
                                  )}
                                  {hasPrezzo && isCad && <span style={{ ...mono, fontSize: 10, color: T.muted }}>usa «_» nel testo per il numero</span>}
                                  {vo.testo != null && vo.testo !== v.testo && (
                                    <button onClick={() => setVoceOv(sez.id, v.id, { testo: undefined })} style={{ ...mono, fontSize: 10, background: "none", border: "none", color: T.navy, cursor: "pointer", padding: 0 }}>ripristina testo</button>
                                  )}
                                </div>
                              </div>
                              {hasPrezzo && (
                                <input type="number" value={vo.prezzoDefault ?? ""} onChange={e => setVoceOv(sez.id, v.id, { prezzoDefault: e.target.value === "" ? undefined : Number(e.target.value) })} placeholder={labelEff || "€ default"} style={{ ...inputSt, width: 100, height: 30, textAlign: "right", flexShrink: 0 }} />
                              )}
                            </div>
                          );
                        });
                      })()}
                      <button onClick={() => addVoceExtra(sez.id)} style={{ ...mono, fontSize: 10, border: `0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: "transparent", color: T.muted, padding: "6px 12px", cursor: "pointer", alignSelf: "flex-start" }}>+ Aggiungi voce a questa sezione</button>
                    </div>
                  )}
                </div>
              );
            })}
            <button onClick={addSezione} style={{ ...mono, fontSize: 10, border: `0.5px solid ${T.navy}`, borderRadius: T.radiusSm, background: "transparent", color: T.navy, padding: "8px 14px", cursor: "pointer", alignSelf: "flex-start", marginTop: 4 }}>+ Nuova sezione</button>
          </div>
        )}
      </div>

      {/* ── 3. Testi fissi ─────────────────────────────────────────────────── */}
      <div style={cardSt}>
        <Header id="testi" titolo="Testi fissi" sub="Titolo, paragrafi ed elenchi dei blocchi finali" />
        {open.testi && (
          <div style={{ padding: "12px 20px", display: "flex", flexDirection: "column", gap: 8 }}>
            {BLOCCHI_FISSI.map(b => {
              const isOpen = sezOpen["b_" + b.id];
              const paragrafi = getBloc(b.id, "paragrafi", b.paragrafi);
              const elenco = getBloc(b.id, "elenco", b.elenco);
              const titolo = getBloc(b.id, "titolo", b.titolo);
              return (
                <div key={b.id} style={{ border: `1px solid ${T.border}`, borderRadius: T.radiusSm }}>
                  <div onClick={() => setSezOpen(s => ({ ...s, ["b_" + b.id]: !s["b_" + b.id] }))} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 12px", cursor: "pointer" }}>
                    <div style={{ fontSize: 12, fontWeight: 600, color: T.ink }}>{titolo}</div>
                    <span style={{ color: T.muted, fontSize: 11 }}>{isOpen ? "▲" : "▼"}</span>
                  </div>
                  {isOpen && (
                    <div style={{ padding: "10px 12px", borderTop: `0.5px solid ${T.border}`, display: "flex", flexDirection: "column", gap: 10 }}>
                      <div>
                        <div style={labelSt}>Titolo</div>
                        <input value={titolo} onChange={e => setBloc(b.id, { titolo: e.target.value })} style={inputSt} />
                      </div>
                      <div>
                        <div style={labelSt}>Paragrafi</div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          {paragrafi.map((p, i) => (
                            <div key={i} style={{ display: "flex", gap: 6 }}>
                              <textarea value={p} onChange={e => setBloc(b.id, { paragrafi: paragrafi.map((x, j) => j === i ? e.target.value : x) })} rows={2} style={{ ...inputSt, resize: "vertical", fontSize: 11.5 }} />
                              <button onClick={() => setBloc(b.id, { paragrafi: paragrafi.filter((_, j) => j !== i) })} style={{ background: "none", border: "none", cursor: "pointer", color: T.red, fontSize: 15, padding: "0 4px", flexShrink: 0 }}>×</button>
                            </div>
                          ))}
                          <button onClick={() => setBloc(b.id, { paragrafi: [...paragrafi, ""] })} style={{ ...mono, fontSize: 10, border: `0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: "transparent", color: T.muted, padding: "6px 12px", cursor: "pointer", alignSelf: "flex-start" }}>+ Paragrafo</button>
                        </div>
                      </div>
                      <div>
                        <div style={labelSt}>Elenco puntato</div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                          {elenco.map((p, i) => (
                            <div key={i} style={{ display: "flex", gap: 6 }}>
                              <input value={p} onChange={e => setBloc(b.id, { elenco: elenco.map((x, j) => j === i ? e.target.value : x) })} style={inputSt} />
                              <button onClick={() => setBloc(b.id, { elenco: elenco.filter((_, j) => j !== i) })} style={{ background: "none", border: "none", cursor: "pointer", color: T.red, fontSize: 15, padding: "0 4px", flexShrink: 0 }}>×</button>
                            </div>
                          ))}
                          <button onClick={() => setBloc(b.id, { elenco: [...elenco, ""] })} style={{ ...mono, fontSize: 10, border: `0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: "transparent", color: T.muted, padding: "6px 12px", cursor: "pointer", alignSelf: "flex-start" }}>+ Voce elenco</button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            <div>
              <div style={labelSt}>Inquadramento progetto (testo)</div>
              <textarea value={ov.inquadramento?.testo != null ? ov.inquadramento.testo : INQUADRAMENTO.testo}
                onChange={e => setOv(o => ({ ...o, inquadramento: { ...(o.inquadramento || {}), testo: e.target.value } }))}
                rows={3} style={{ ...inputSt, resize: "vertical", fontSize: 11.5 }} />
            </div>
          </div>
        )}
      </div>

      {/* ── 4. Preset rapidi ───────────────────────────────────────────────── */}
      <div style={cardSt}>
        <Header id="preset" titolo="Preset voci rapide" sub="Voci pronte per il form di inserimento rapido offerta" />
        {open.preset && (
          <div style={{ padding: "16px 20px" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}>
              {preset.length === 0 && <div style={{ ...mono, fontSize: 10, color: T.muted }}>Nessun preset. Aggiungine uno qui sotto.</div>}
              {preset.map(v => (
                <div key={v.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", border: `0.5px solid ${T.border}`, borderRadius: T.radiusSm }}>
                  <div style={{ flex: 1, minWidth: 0, fontSize: 12.5, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{v.nome}</div>
                  <div style={{ ...mono, fontSize: 11.5, color: T.navy, fontWeight: 600 }}>{Number(v.prezzo_default) > 0 ? Number(v.prezzo_default).toLocaleString("it-IT", { minimumFractionDigits: 2 }) + " €" : "—"}</div>
                  <button onClick={() => delPreset(v.id)} style={{ background: "none", border: `0.5px solid ${T.red}`, borderRadius: T.radiusSm, ...mono, fontSize: 10, color: T.red, padding: "4px 10px", cursor: "pointer" }}>×</button>
                </div>
              ))}
            </div>
            <form onSubmit={addPreset} style={{ display: "flex", gap: 10, alignItems: "flex-end", flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 200px", minWidth: 0 }}>
                <div style={labelSt}>Nome voce *</div>
                <input value={newNome} onChange={e => setNewNome(e.target.value)} placeholder="es. Progetto esecutivo" style={inputSt} required />
              </div>
              <div style={{ flex: "0 0 130px" }}>
                <div style={labelSt}>Prezzo default</div>
                <input type="number" value={newPrezzo} onChange={e => setNewPrezzo(e.target.value)} placeholder="0" style={inputSt} />
              </div>
              <button type="submit" style={{ background: T.navy, color: T.bg, border: "none", borderRadius: T.radiusSm, ...mono, fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", padding: "10px 20px", cursor: "pointer", whiteSpace: "nowrap" }}>+ Aggiungi</button>
            </form>
          </div>
        )}
      </div>

      {/* ── Barra salvataggio ──────────────────────────────────────────────── */}
      <div style={{ position: "sticky", bottom: 12, zIndex: 5, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "10px 12px", background: T.surface, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.border}`, borderRadius: T.radius, boxShadow: T.shadowMd }}>
        <button onClick={resetTutto} style={{ background: "none", border: `0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, ...mono, fontSize: 10, letterSpacing: "0.06em", textTransform: "uppercase", color: T.muted, padding: "10px 16px", cursor: "pointer" }}>Ripristina default</button>
        {dirty && !saving && <span style={{ ...mono, fontSize: 10, color: T.red, marginLeft: "auto" }}>Modifiche non salvate</span>}
        <button onClick={salva} disabled={saving} style={{ background: T.navy, color: T.bg, border: "none", borderRadius: T.radiusSm, ...mono, fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", padding: "10px 28px", cursor: saving ? "not-allowed" : "pointer", opacity: saving ? 0.6 : 1 }}>
          <ProgressLabel busy={saving} busyLabel="Salvo">Salva regolazione</ProgressLabel>
        </button>
      </div>
    </div>
  );
}
