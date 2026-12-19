import { useEffect, useState, useMemo, useRef } from "react";
import ProgressLabel from "./ProgressLabel";
import { useProjectTool, ToolModal, ToolPill } from "./ProjectTools";
import { supabase } from "../lib/supabase";
import { useTheme } from "../contexts/ThemeContext";
import { useIsMobile } from "../hooks/useIsMobile";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import { useEscKey } from "../hooks/useEscKey";
import { useToast } from "../contexts/ToastContext";
import SlidingTabs from "./SlidingTabs";
import { FormRow, FormGroup, inputPiatto } from "./FormRows";
import { conferma } from "../lib/conferma";

const CATEGORIE = [
  "Edile", "Elettricista", "Idraulico", "Illuminotecnica", "Falegnameria",
  "Serramenti", "Cucina", "Pittura", "Arredo", "Altro",
];

function currency(v) {
  return new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 2 }).format(Number(v) || 0);
}
function fmtDate(d) {
  return d ? new Date(d).toLocaleDateString("it-IT") : "—";
}

// voce: preventivo principale o "extra" (parent_id valorizzato)
const EMPTY_VOCE = { categoria: "Edile", fornitore: "", data_preventivo: "", importo: "", note: "" };
const EMPTY_PAG = { data_pagamento: new Date().toISOString().slice(0, 10), importo: "", note: "" };

export default function CapexPanel({ projectId, studioId, projectName }) {
  const { T } = useTheme();
  const isMobile = useIsMobile();
  const showToast = useToast();

  const mono = { fontFamily: "var(--font-ui)" };
  const inputSt = {
    width: '100%', height: 36, padding: '0 10px', boxSizing: 'border-box',
    border: `1px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: T.surface, color: T.ink,
    fontSize: 12, fontFamily: "var(--font-ui)", outline: 'none',
  };

  const [voci, setVoci]       = useState([]);
  const [pagamenti, setPagamenti] = useState([]); // tutti i pagamenti delle voci accettate del progetto
  const [loading, setLoading] = useState(true);
  const tool = useProjectTool("capex");
  const { open: modalOpen, setOpen: setModalOpen } = tool;
  useBodyScrollLock(tool.modal);
  useEscKey(() => setModalOpen(false), tool.modal);

  const [tab, setTab] = useState("preventivi");
  const [form, setForm] = useState(EMPTY_VOCE);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [catFocus, setCatFocus] = useState(false);
  const [extraParent, setExtraParent] = useState(null); // preventivo a cui agganciare un "extra"
  const modalScrollRef = useRef(null);

  const [expanded, setExpanded] = useState(null);   // voce_id con registro pagamenti aperto
  const [pagForm, setPagForm] = useState(EMPTY_PAG);
  const [savingPag, setSavingPag] = useState(false);

  useEffect(() => {
    if (!projectId || !studioId) return;
    load();
  }, [projectId, studioId]);

  const load = async () => {
    setLoading(true);
    const { data: v } = await supabase
      .from("capex_voci")
      .select("*")
      .eq("project_id", projectId)
      .is("deleted_at", null)
      .order("created_at", { ascending: true });
    const vv = v || [];
    setVoci(vv);
    const ids = vv.map(x => x.id);
    if (ids.length) {
      const { data: p } = await supabase
        .from("capex_pagamenti")
        .select("*")
        .in("voce_id", ids)
        .order("data_pagamento", { ascending: true });
      setPagamenti(p || []);
    } else {
      setPagamenti([]);
    }
    setLoading(false);
  };

  // ── Calcoli ──────────────────────────────────────────────────────────
  const pagatoByVoce = useMemo(() => {
    const m = {};
    pagamenti.forEach(p => { m[p.voce_id] = (m[p.voce_id] || 0) + Number(p.importo || 0); });
    return m;
  }, [pagamenti]);

  const accettate = useMemo(() => voci.filter(v => v.accettato), [voci]);
  const totaleAccettato = useMemo(() => accettate.reduce((s, v) => s + Number(v.importo || 0), 0), [accettate]);
  const totalePagato    = useMemo(() => accettate.reduce((s, v) => s + (pagatoByVoce[v.id] || 0), 0), [accettate, pagatoByVoce]);
  const totaleResiduo   = totaleAccettato - totalePagato;

  // Divide un insieme di voci accettate in preventivo originale (voce senza
  // parent) ed extra (parent_id valorizzato), con accettato e pagato per parte.
  const splitOrigExtra = (items) => {
    const r = { orig: { acc: 0, pag: 0, n: 0 }, extra: { acc: 0, pag: 0, n: 0 } };
    items.forEach(v => {
      const b = v.parent_id ? r.extra : r.orig;
      b.acc += Number(v.importo || 0);
      b.pag += pagatoByVoce[v.id] || 0;
      b.n += 1;
    });
    r.tot = { acc: r.orig.acc + r.extra.acc, pag: r.orig.pag + r.extra.pag, n: r.orig.n + r.extra.n };
    return r;
  };
  const splitTotale = useMemo(() => splitOrigExtra(accettate), [accettate, pagatoByVoce]);

  // Chiave categoria normalizzata (trim + case-insensitive) così "Edile",
  // "edile" e "Edile " finiscono nello stesso gruppo per il confronto.
  const catKey = (c) => (c || "Altro").trim().toLowerCase() || "altro";

  const breakdownCategoria = useMemo(() => {
    const m = {};
    accettate.forEach(v => {
      const k = catKey(v.categoria);
      if (!m[k]) m[k] = { label: (v.categoria || "Altro").trim() || "Altro", accettato: 0, pagato: 0 };
      m[k].accettato += Number(v.importo || 0);
      m[k].pagato += pagatoByVoce[v.id] || 0;
    });
    return Object.values(m).sort((a, b) => b.accettato - a.accettato);
  }, [accettate, pagatoByVoce]);

  // Extra raggruppati per voce padre
  const extrasByParent = useMemo(() => {
    const m = {};
    voci.forEach(v => { if (v.parent_id) (m[v.parent_id] = m[v.parent_id] || []).push(v); });
    return m;
  }, [voci]);

  // Preventivi raggruppati per categoria (normalizzata) — voci principali +
  // extra orfani (il cui padre è stato eliminato) trattati come top-level.
  const vociPerCategoria = useMemo(() => {
    const parentIds = new Set(voci.filter(v => !v.parent_id).map(v => v.id));
    const m = {};
    voci.forEach(v => {
      // Mostra come top-level: voci senza parent, oppure extra il cui padre non esiste più
      if (v.parent_id && parentIds.has(v.parent_id)) return; // extra normale, gestito dal padre
      const k = catKey(v.categoria);
      if (!m[k]) m[k] = { label: (v.categoria || "Altro").trim() || "Altro", list: [] };
      m[k].list.push(v);
    });
    return Object.values(m).sort((a, b) => a.label.localeCompare(b.label));
  }, [voci]);

  // Accettati raggruppati per operatore (voce radice = parent_id || id)
  const accettatePerOperatore = useMemo(() => {
    const groups = {};
    accettate.forEach(v => {
      const rootId = v.parent_id || v.id;
      if (!groups[rootId]) {
        const root = voci.find(x => x.id === rootId) || v;
        groups[rootId] = { rootId, label: root.fornitore || "—", categoria: root.categoria, items: [] };
      }
      groups[rootId].items.push(v);
    });
    Object.values(groups).forEach(g => g.items.sort((a, b) => (a.parent_id ? 1 : 0) - (b.parent_id ? 1 : 0)));
    return Object.values(groups);
  }, [accettate, voci]);

  // ── Azioni voce ────────────────────────────────────────────────────
  const resetForm = () => { setForm(EMPTY_VOCE); setEditingId(null); setExtraParent(null); };

  // Avvia l'inserimento di un extra agganciato a un operatore: pre-compila
  // categoria e fornitore dal padre (bloccati) e porta il form in cima.
  const startAddExtra = (parent) => {
    setEditingId(null);
    setExtraParent(parent);
    setForm({ categoria: parent.categoria || "", fornitore: parent.fornitore || "", data_preventivo: "", importo: "", note: "" });
    if (modalScrollRef.current) { if (tool.inline) modalScrollRef.current.scrollIntoView({ behavior: "smooth", block: "start" }); else modalScrollRef.current.scrollTo({ top: 0, behavior: "smooth" }); }
  };

  const handleSaveVoce = async () => {
    const importo = Number(String(form.importo).replace(",", "."));
    if (!form.categoria.trim()) { showToast("Categoria obbligatoria"); return; }
    if (!(importo >= 0)) { showToast("Importo non valido"); return; }
    setSaving(true);
    // In modalità extra eredita categoria/fornitore dal padre.
    const payload = {
      project_id: projectId,
      categoria: (extraParent ? extraParent.categoria : form.categoria).trim(),
      fornitore: (extraParent ? extraParent.fornitore : form.fornitore)?.trim() || null,
      data_preventivo: form.data_preventivo || null,
      importo,
      note: form.note.trim() || null,
    };
    let error;
    if (editingId) {
      ({ error } = await supabase.from("capex_voci").update({ ...payload, updated_at: new Date().toISOString() }).eq("id", editingId));
    } else {
      ({ error } = await supabase.from("capex_voci").insert({ ...payload, parent_id: extraParent ? extraParent.id : null }));
    }
    setSaving(false);
    if (error) { showToast("Errore salvataggio: " + error.message); return; }
    resetForm();
    load();
  };

  const startEdit = (v) => {
    setEditingId(v.id);
    setForm({
      categoria: v.categoria || "Edile",
      fornitore: v.fornitore || "",
      data_preventivo: v.data_preventivo || "",
      importo: v.importo ?? "",
      note: v.note || "",
    });
    setTab("preventivi");
  };

  const toggleAccettato = async (v) => {
    // Togliere l'accettazione chiede conferma: i pagamenti registrati restano
    // salvati e ricompaiono se il preventivo viene accettato di nuovo.
    if (v.accettato) {
      const nPag = pagamenti.filter(p => p.voce_id === v.id).length;
      const nome = v.parent_id ? (v.note || "Extra") : (v.fornitore || "questo preventivo");
      const msg = `Togliere "${nome}" dagli accettati?`
        + (nPag > 0 ? `\n\nHa ${nPag} pagament${nPag === 1 ? "o registrato" : "i registrati"} (${currency(pagatoByVoce[v.id] || 0)}): non verranno cancellati, ma non saranno conteggiati finché il preventivo non viene accettato di nuovo.` : "");
      if (!(await conferma(msg))) return;
    }
    const { error } = await supabase.from("capex_voci").update({ accettato: !v.accettato, updated_at: new Date().toISOString() }).eq("id", v.id);
    if (error) { showToast("Errore: " + error.message); return; }
    setVoci(prev => prev.map(x => x.id === v.id ? { ...x, accettato: !x.accettato } : x));
  };

  const softDeleteVoce = async (v) => {
    const now = new Date().toISOString();
    const { error } = await supabase.from("capex_voci").update({ deleted_at: now }).eq("id", v.id);
    setConfirmDelete(null);
    if (error) { showToast("Errore eliminazione: " + error.message); return; }
    // Cascade: elimina anche gli extra figli
    if (!v.parent_id) {
      await supabase.from("capex_voci").update({ deleted_at: now }).eq("parent_id", v.id);
    }
    load();
  };

  // ── Azioni pagamento ─────────────────────────────────────────────────
  const handleAddPagamento = async (voce) => {
    const importo = Number(String(pagForm.importo).replace(",", "."));
    if (!(importo > 0)) { showToast("Importo pagamento non valido"); return; }
    setSavingPag(true);
    const { error } = await supabase.from("capex_pagamenti").insert({
      voce_id: voce.id,
      data_pagamento: pagForm.data_pagamento || new Date().toISOString().slice(0, 10),
      importo,
      note: pagForm.note.trim() || null,
    });
    setSavingPag(false);
    if (error) { showToast("Errore pagamento: " + error.message); return; }
    setPagForm(EMPTY_PAG);
    load();
  };

  const deletePagamento = async (id) => {
    const { error } = await supabase.from("capex_pagamenti").delete().eq("id", id);
    if (error) { showToast("Errore: " + error.message); return; }
    setPagamenti(prev => prev.filter(p => p.id !== id));
  };

  // ── Export ───────────────────────────────────────────────────────────
  const exportXlsx = async () => {
    const rows = [["Categoria", "Fornitore", "Data preventivo", "Importo", "Accettato", "Pagato", "Residuo", "Note"]];
    // voci principali seguite dai rispettivi extra
    voci.filter(v => !v.parent_id).forEach(v => {
      const emit = (x, isExtra) => {
        const pag = pagatoByVoce[x.id] || 0;
        rows.push([
          x.categoria || "", (isExtra ? "↳ extra " : "") + (x.fornitore || ""), x.data_preventivo || "",
          Number(x.importo || 0), x.accettato ? "Sì" : "No",
          x.accettato ? pag : "", x.accettato ? Number(x.importo || 0) - pag : "",
          x.note || "",
        ]);
      };
      emit(v, false);
      (extrasByParent[v.id] || []).forEach(e => emit(e, true));
    });
    rows.push([]);
    rows.push(["", "", "Totale accettato", totaleAccettato]);
    rows.push(["", "", "Totale pagato", totalePagato]);
    rows.push(["", "", "Totale da pagare", totaleResiduo]);
    // xlsx (~400 kB) caricato solo all'export, non con la pagina progetto
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "CAPEX");
    XLSX.writeFile(wb, `capex-${(projectName || "progetto").replace(/\s+/g, "-")}.xlsx`);
  };

  // ── PILL ───────────────────────────────────────────────────────────
  const hasData = voci.length > 0;
  const widget = (<>
    {tool.inline ? <ToolPill tool={tool} label="Capex" onClick={() => { setModalOpen(true); setConfirmDelete(null); }} /> : (
    <button {...tool.pillProps} onClick={() => { setModalOpen(true); setConfirmDelete(null); }} style={{
      display: 'flex', alignItems: 'center', gap: 8,
      border: `1px solid ${hasData ? T.navy : T.borderMd}`, borderRadius: T.radiusSm,
      background: hasData ? T.navyLight : 'transparent',
      height: 34, padding: '0 12px', cursor: 'pointer',
    }}>
      <span style={{ ...mono, fontSize: 12,  color: hasData ? T.navy : T.muted, fontWeight: 600 }}>
        CAPEX
      </span>
      {hasData ? (
        <span style={{ ...mono, fontSize: 12, color: T.navy, border: `1px solid ${T.navy}`, borderRadius: T.radiusSm, padding: '1px 6px' }}>
          {currency(totaleAccettato)}
        </span>
      ) : (
        <span style={{ ...mono, fontSize: 12, color: T.muted }}>+ Aggiungi</span>
      )}
    </button>
    )}
  </>);

  // ── Riga preventivo ──────────────────────────────────────────────────
  const renderRigaPreventivo = (v, isExtra = false, first = false) => {
    const isDel = confirmDelete === v.id;
    const pill = { borderRadius: 99, fontFamily: 'var(--font-ui)', fontSize: 13, padding: '5px 12px', cursor: 'pointer', flexShrink: 0 };
    const icona = { width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center', border: 'none', background: 'transparent', cursor: 'pointer', flexShrink: 0 };
    return (
      <div key={v.id} style={{ display: 'flex', alignItems: 'center', flexWrap: isMobile ? 'wrap' : 'nowrap', gap: 12, rowGap: 8, padding: isExtra ? '10px 16px 10px 40px' : '12px 16px', borderTop: first ? 'none' : `0.5px solid ${T.border}`, position: 'relative' }}>
        {isExtra && <span style={{ position: 'absolute', left: 22, top: 0, bottom: '50%', width: 10, borderLeft: `1.5px solid ${T.borderMd}`, borderBottom: `1.5px solid ${T.borderMd}`, borderBottomLeftRadius: 6 }} />}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {isExtra && <span style={{ fontSize: 12, fontWeight: 600, color: '#b45309', background: 'rgba(180,83,9,0.10)', borderRadius: 99, padding: '1px 8px' }}>Extra</span>}
            <span style={{ fontSize: 15, fontWeight: 600, color: T.ink }}>{isExtra ? (v.note || "Extra") : (v.fornitore || "—")}</span>
          </div>
          <div style={{ fontSize: 13, color: T.muted, marginTop: 2 }}>{[fmtDate(v.data_preventivo), !isExtra && v.note].filter(Boolean).join(' · ')}</div>
        </div>
        <div style={{ fontSize: 15, fontWeight: 650, color: T.ink, flexShrink: 0 }}>{currency(v.importo)}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0, ...(isMobile ? { flexBasis: '100%', justifyContent: 'flex-end' } : {}) }}>
          <button onClick={() => toggleAccettato(v)} style={{ ...pill, border: `1px solid ${v.accettato ? T.green : T.border}`, background: v.accettato ? T.greenLight : 'transparent', color: v.accettato ? T.green : T.ink, fontWeight: v.accettato ? 600 : 500 }}>
            {v.accettato ? "✓ Accettato" : "Accetta"}
          </button>
          {isDel ? (
            <>
              <button onClick={() => softDeleteVoce(v)} style={{ ...pill, border: 'none', background: T.red, color: '#fff', fontWeight: 600 }}>Elimina</button>
              <button onClick={() => setConfirmDelete(null)} style={{ ...pill, border: `1px solid ${T.border}`, background: 'transparent', color: T.ink }}>No</button>
            </>
          ) : (
            <>
              <button onClick={() => startEdit(v)} aria-label="Modifica" title="Modifica" style={{ ...icona, color: T.muted }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>
              </button>
              <button onClick={() => setConfirmDelete(v.id)} aria-label="Elimina" title="Elimina" style={{ ...icona, color: T.red }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  // ── Tab Preventivi ─────────────────────────────────────────────────
  const formPreventivo = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, background: T.inputBg, border: `1px solid ${T.border}`, borderRadius: 16, padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <div style={{ fontSize: 15, fontWeight: 650, color: extraParent ? '#b45309' : T.ink }}>
          {extraParent ? `Extra per ${extraParent.fornitore || "—"}` : editingId ? "Modifica preventivo" : "Nuovo preventivo"}
        </div>
        {extraParent && <button onClick={resetForm} style={{ border: 'none', background: 'none', color: T.muted, fontFamily: 'var(--font-ui)', fontSize: 13, cursor: 'pointer' }}>Annulla extra</button>}
      </div>
      {extraParent ? (
        <input value={form.note} onChange={e => setForm(p => ({ ...p, note: e.target.value }))} placeholder="Descrizione extra" aria-label="Descrizione extra"
          style={inputPiatto(T, { fontSize: 20, fontWeight: 700, letterSpacing: '-0.02em', padding: '2px 2px' })} />
      ) : (
        <input value={form.fornitore} onChange={e => setForm(p => ({ ...p, fornitore: e.target.value }))} placeholder="Fornitore o impresa" aria-label="Fornitore"
          style={inputPiatto(T, { fontSize: 20, fontWeight: 700, letterSpacing: '-0.02em', padding: '2px 2px' })} />
      )}
      <FormGroup>
        <FormRow icon="servizi">
          <input value={form.categoria} disabled={!!extraParent}
            onChange={e => setForm(p => ({ ...p, categoria: e.target.value }))}
            onFocus={() => setCatFocus(true)} onBlur={() => setTimeout(() => setCatFocus(false), 150)}
            placeholder="Categoria (Edile, Impianti…)" aria-label="Categoria" autoComplete="off"
            style={inputPiatto(T, { opacity: extraParent ? 0.6 : 1 })} />
          {catFocus && (() => {
            const q = (form.categoria || '').toLowerCase();
            const matches = CATEGORIE.filter(c => c.toLowerCase().includes(q));
            if (matches.length === 0) return null;
            return (
              <div className="asm-menu asm-menu-t" style={{ position: 'absolute', left: 40, right: 8, top: '100%', marginTop: 4, zIndex: 200, background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.glassBorder}`, borderRadius: 12, boxShadow: T.shadowMd, padding: 4, maxHeight: 220, overflowY: 'auto' }}>
                {matches.map(c => (
                  <button key={c} type="button" onMouseDown={() => { setForm(p => ({ ...p, categoria: c })); setCatFocus(false); }}
                    style={{ display: 'block', width: '100%', padding: '9px 12px', textAlign: 'left', background: 'none', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 14, color: T.ink, fontFamily: "var(--font-ui)" }}
                    onMouseEnter={e => e.currentTarget.style.background = T.surface2}
                    onMouseLeave={e => e.currentTarget.style.background = 'none'}>{c}</button>
                ))}
              </div>
            );
          })()}
        </FormRow>
        <FormRow icon="euro">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ fontSize: 15, color: T.ink }}>Importo</span>
            <input type="number" min="0" step="0.01" value={form.importo} onChange={e => setForm(p => ({ ...p, importo: e.target.value }))} placeholder="0,00 €" aria-label="Importo" style={inputPiatto(T, { width: 140, textAlign: 'right', fontWeight: 600 })} />
          </div>
        </FormRow>
        <FormRow icon="data">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ fontSize: 15, color: T.ink }}>Data</span>
            <input type="date" value={form.data_preventivo} onChange={e => setForm(p => ({ ...p, data_preventivo: e.target.value }))} aria-label="Data preventivo" style={inputPiatto(T, { width: 150, textAlign: 'right' })} />
          </div>
        </FormRow>
        {!extraParent && (
          <FormRow icon="note" last>
            <input value={form.note} onChange={e => setForm(p => ({ ...p, note: e.target.value }))} placeholder="Note" aria-label="Note" style={inputPiatto(T)} />
          </FormRow>
        )}
      </FormGroup>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        {editingId && <button onClick={resetForm} style={{ border: `1px solid ${T.border}`, borderRadius: 99, background: 'transparent', color: T.ink, fontFamily: 'var(--font-ui)', fontSize: 14, padding: '9px 18px', cursor: 'pointer' }}>Annulla</button>}
        <button onClick={handleSaveVoce} disabled={saving} style={{ background: T.navy, color: '#fff', border: 'none', borderRadius: 99, fontFamily: 'var(--font-ui)', fontSize: 14, fontWeight: 600, padding: '9px 20px', cursor: saving ? 'not-allowed' : 'pointer', opacity: saving ? 0.6 : 1 }}>
          <ProgressLabel busy={saving} busyLabel="Salvataggio">{editingId ? "Salva modifiche" : extraParent ? "Aggiungi extra" : "Aggiungi preventivo"}</ProgressLabel>
        </button>
      </div>
    </div>
  );

  const tabPreventivi = (
    <div style={{ display: 'grid', gridTemplateColumns: isMobile || voci.length === 0 ? '1fr' : 'minmax(0,1fr) 340px', gap: 20, alignItems: 'start' }}>
      {voci.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0, order: isMobile ? 2 : 0 }}>
          {vociPerCategoria.map(({ label, list }) => {
            const tot = list.reduce((s, v) => s + (Number(v.importo) || 0), 0);
            return (
              <div key={label.toLowerCase()} style={{ background: T.inputBg, border: `1px solid ${T.border}`, borderRadius: 16, overflow: 'hidden' }}>
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, padding: '12px 16px', borderBottom: `0.5px solid ${T.border}` }}>
                  <span style={{ fontSize: 15, fontWeight: 650, color: T.ink }}>{label}</span>
                  <span style={{ fontSize: 13, color: T.muted }}>{list.length} {list.length === 1 ? "preventivo" : "preventivi"} · {currency(tot)}</span>
                </div>
                {list.map((v, i) => {
                  const extras = extrasByParent[v.id] || [];
                  return (
                    <div key={v.id} style={{ borderTop: i ? `0.5px solid ${T.border}` : 'none' }}>
                      {renderRigaPreventivo(v, false, true)}
                      {extras.map(e => renderRigaPreventivo(e, true, true))}
                      <button onClick={() => startAddExtra(v)} style={{ display: 'block', margin: '0 0 10px 40px', border: 'none', background: 'transparent', color: T.navy, fontFamily: 'var(--font-ui)', fontSize: 13, fontWeight: 600, padding: '2px 0', cursor: 'pointer' }}>
                        + Aggiungi extra
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
      <div style={voci.length === 0 && !isMobile ? { maxWidth: 520 } : undefined}>
        {voci.length === 0 && <div style={{ fontSize: 14, color: T.muted, marginBottom: 14 }}>Nessun preventivo ancora: inserisci il primo qui sotto.</div>}
        {formPreventivo}
      </div>
    </div>
  );

  // ── Card voce accettata (riusata per operatore principale + extra) ──
  const renderAccettataCard = (v, isExtra = false) => {
    const pagato = pagatoByVoce[v.id] || 0;
    const residuo = Number(v.importo || 0) - pagato;
    const overpaid = pagato > Number(v.importo || 0);
    const isOpen = expanded === v.id;
    const pags = pagamenti.filter(p => p.voce_id === v.id);
    return (
                <div key={v.id} style={{ borderTop: `0.5px solid ${T.border}` }}>
                  <div role="button" tabIndex={0} onClick={() => { setExpanded(isOpen ? null : v.id); setPagForm(EMPTY_PAG); }}
                    style={{ display: 'grid', gridTemplateColumns: isMobile ? 'minmax(0,1fr) auto' : 'minmax(120px,1fr) 104px 96px 104px 16px', alignItems: 'center', columnGap: 16, rowGap: 6, padding: isExtra ? '10px 16px 10px 40px' : '12px 16px', cursor: 'pointer', position: 'relative' }}>
                    {isExtra && <span style={{ position: 'absolute', left: 22, top: 0, bottom: '50%', width: 10, borderLeft: `1.5px solid ${T.borderMd}`, borderBottom: `1.5px solid ${T.borderMd}`, borderBottomLeftRadius: 6 }} />}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        {isExtra && <span style={{ fontSize: 12, fontWeight: 600, color: '#b45309', background: 'rgba(180,83,9,0.10)', borderRadius: 99, padding: '1px 8px', flexShrink: 0 }}>Extra</span>}
                        <span style={{ fontSize: 14, fontWeight: isExtra ? 500 : 600, color: T.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{isExtra ? (v.note || "Extra") : "Preventivo"}</span>
                      </div>
                      <div style={{ fontSize: 12, color: T.muted, marginTop: 2 }}>{pags.length ? `${pags.length} ${pags.length === 1 ? 'pagamento' : 'pagamenti'}` : 'nessun pagamento'}</div>
                    </div>
                    {isMobile ? (
                      <div style={{ textAlign: 'right', fontSize: 14, fontWeight: 600, color: residuo < 0 ? T.red : residuo === 0 ? T.green : T.ink }}>{residuo === 0 ? 'Saldato' : currency(residuo)}</div>
                    ) : (<>
                      <div style={{ textAlign: 'right', fontSize: 14, color: T.ink }}>{currency(v.importo)}</div>
                      <div style={{ textAlign: 'right', fontSize: 14, color: overpaid ? T.red : T.green }}>{currency(pagato)}</div>
                      <div style={{ textAlign: 'right', fontSize: 14, fontWeight: 600, color: residuo < 0 ? T.red : (residuo === 0 ? T.muted : T.ink) }}>{currency(residuo)}</div>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={T.muted} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ transition: 'transform .15s', transform: isOpen ? 'rotate(90deg)' : 'none', justifySelf: 'end' }}><polyline points="9 18 15 12 9 6"/></svg>
                    </>)}
                  </div>

                  {isOpen && (
                    <div style={{ padding: isMobile ? '4px 16px 14px' : '4px 16px 14px 40px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
                        <div style={{ ...mono, fontSize: 12,  color: T.muted }}>Registro pagamenti</div>
                        <button onClick={() => toggleAccettato(v)} title="Riporta il preventivo tra quelli non accettati" style={{ border: `1px solid ${T.border}`, borderRadius: 99, background: 'transparent', color: T.muted, ...mono, fontSize: 13, padding: '5px 12px', cursor: 'pointer', flexShrink: 0 }}>
                          ↺ Togli da accettati
                        </button>
                      </div>
                      {pags.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 12 }}>
                          {pags.map(p => (
                            <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 12px', background: T.surface2, borderRadius: 10 }}>
                              <span style={{ ...mono, fontSize: 12, color: T.muted, flexShrink: 0 }}>{fmtDate(p.data_pagamento)}</span>
                              <span style={{ ...mono, fontSize: 12, color: T.ink, flex: 1 }}>{currency(p.importo)}</span>
                              {p.note && <span style={{ ...mono, fontSize: 12, color: T.muted, flex: 2, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.note}</span>}
                              <button onClick={() => deletePagamento(p.id)} style={{ border: 'none', background: 'none', color: T.red, ...mono, fontSize: 12, cursor: 'pointer', flexShrink: 0 }}>✕</button>
                            </div>
                          ))}
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, ...mono, fontSize: 12, color: T.muted, paddingRight: 28 }}>
                            <span>Totale pagato:</span>
                            <span style={{ color: overpaid ? T.red : T.green }}>{currency(pagato)}</span>
                          </div>
                        </div>
                      )}
                      {/* form nuovo pagamento */}
                      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                        <div style={isMobile ? { flex: '1 1 40%', minWidth: 0 } : { width: 140 }}>
                          <div style={{ ...mono, fontSize: 12,  color: T.muted, marginBottom: 6 }}>Data</div>
                          <input type="date" value={pagForm.data_pagamento} onChange={e => setPagForm(p => ({ ...p, data_pagamento: e.target.value }))} style={inputSt} />
                        </div>
                        <div style={isMobile ? { flex: '1 1 40%', minWidth: 0 } : { width: 120 }}>
                          <div style={{ ...mono, fontSize: 12,  color: T.muted, marginBottom: 6 }}>Importo (€)</div>
                          <input type="number" min="0" step="0.01" value={pagForm.importo} onChange={e => setPagForm(p => ({ ...p, importo: e.target.value }))} placeholder="0,00" style={{ ...inputSt, ...mono }} />
                        </div>
                        <div style={{ flex: 1, minWidth: 120 }}>
                          <div style={{ ...mono, fontSize: 12,  color: T.muted, marginBottom: 6 }}>Nota</div>
                          <input value={pagForm.note} onChange={e => setPagForm(p => ({ ...p, note: e.target.value }))} placeholder="Es. acconto" style={inputSt} />
                        </div>
                        <button onClick={() => handleAddPagamento(v)} disabled={savingPag} style={{ background: T.navy, color: '#fff', border: 'none', borderRadius: 99, fontWeight: 600, ...mono, fontSize: 13, padding: '8px 16px', cursor: savingPag ? 'not-allowed' : 'pointer', opacity: savingPag ? 0.6 : 1, height: 36 }}>
                          <ProgressLabel busy={savingPag}>+ Pagamento</ProgressLabel>
                        </button>
                      </div>
                      {pagato > Number(v.importo || 0) && (
                        <div style={{ ...mono, fontSize: 12, color: T.red, marginTop: 8 }}>
                          ⚠ Il pagato supera l'importo accettato (variante/extra).
                        </div>
                      )}
                    </div>
                  )}
                </div>
    );
  };

  // ── Riga avanzamento pagamenti (originale / extra / totale) ─────────
  const pct = (pag, acc) => acc > 0 ? Math.round((pag / acc) * 100) : null;
  const renderProgressRow = (label, b, { strong = false, accent = T.green } = {}) => {
    const p = pct(b.pag, b.acc);
    const over = b.pag > b.acc + 0.005;
    const res = b.acc - b.pag;
    const barColor = over ? T.red : accent;
    return (
      <div key={label} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
          <span style={{ ...mono, fontSize: strong ? 14 : 13, color: strong ? T.ink : T.muted, fontWeight: strong ? 600 : 400, flex: 1, minWidth: 0 }}>{label}</span>
          <span style={{ ...mono, fontSize: strong ? 16 : 13, fontWeight: 600, color: over ? T.red : (p === 100 ? T.green : T.ink), flexShrink: 0 }}>
            {p === null ? "—" : `${p}%`}
          </span>
        </div>
        <div style={{ height: strong ? 8 : 6, borderRadius: 99, background: T.borderMd, overflow: 'hidden' }}>
          <div style={{ width: `${Math.min(100, p || 0)}%`, height: '100%', borderRadius: 99, background: barColor, transition: 'width .3s ease' }} />
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', ...mono, fontSize: 13, color: T.muted }}>
          <span><span style={{ color: over ? T.red : T.green }}>{currency(b.pag)}</span> pagati su <span style={{ color: T.ink }}>{currency(b.acc)}</span></span>
          <span style={{ color: res < -0.005 ? T.red : (Math.abs(res) < 0.005 ? T.muted : T.navy) }}>
            {res < -0.005 ? `pagato in eccesso ${currency(-res)}` : Math.abs(res) < 0.005 ? "saldato" : `residuo ${currency(res)}`}
          </span>
        </div>
      </div>
    );
  };

  // Blocco con le tre righe: preventivo originale, extra, totale
  const renderProgressBlock = (sp) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {sp.orig.n > 0 && renderProgressRow("Preventivo originale", sp.orig, { accent: T.green })}
      {sp.extra.n > 0 && renderProgressRow(`Extra (${sp.extra.n})`, sp.extra, { accent: T.brass })}
      {sp.orig.n > 0 && sp.extra.n > 0 && (
        <div style={{ paddingTop: 12, borderTop: `0.5px solid ${T.border}` }}>
          {renderProgressRow("Totale", sp.tot, { strong: true, accent: T.green })}
        </div>
      )}
    </div>
  );

  // ── Tab Accettati ─────────────────────────────────────────────────
  const tabAccettati = (
    accettate.length === 0 ? (
      <div style={{ textAlign: 'center', padding: '32px 20px', fontSize: 14, color: T.muted }}>
        Nessun preventivo accettato. Accetta un preventivo dalla scheda Preventivi.
      </div>
    ) : (
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'minmax(0,1fr) 340px', gap: 20, alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0, order: isMobile ? 2 : 0 }}>
          {accettatePerOperatore.map(g => {
            const sp = splitOrigExtra(g.items);
            const p = pct(sp.tot.pag, sp.tot.acc) || 0;
            const over = sp.tot.pag > sp.tot.acc + 0.005;
            const res = sp.tot.acc - sp.tot.pag;
            return (
              <div key={g.rootId} style={{ background: T.inputBg, border: `1px solid ${T.border}`, borderRadius: 16, overflow: 'hidden' }}>
                <div style={{ padding: '14px 16px 12px' }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 16, fontWeight: 650, color: T.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.label}</div>
                      <div style={{ fontSize: 13, color: T.muted, marginTop: 2 }}>{g.categoria || 'Altro'}{sp.extra.n ? ` · ${sp.extra.n} extra` : ''}</div>
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div style={{ fontSize: 16, fontWeight: 700, color: over ? T.red : p >= 100 ? T.green : T.ink }}>{p}%</div>
                      <div style={{ fontSize: 12, color: T.muted }}>pagato</div>
                    </div>
                  </div>
                  <div style={{ height: 6, borderRadius: 99, background: T.borderMd, overflow: 'hidden', margin: '10px 0 6px' }}>
                    <div style={{ width: `${Math.min(100, p)}%`, height: '100%', borderRadius: 99, background: over ? T.red : T.green }} />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', fontSize: 13, color: T.muted }}>
                    <span><span style={{ color: T.green, fontWeight: 600 }}>{currency(sp.tot.pag)}</span> pagati su {currency(sp.tot.acc)}</span>
                    <span style={{ color: res < -0.005 ? T.red : Math.abs(res) < 0.005 ? T.green : T.ink, fontWeight: 600 }}>{res < -0.005 ? `in eccesso ${currency(-res)}` : Math.abs(res) < 0.005 ? 'Saldato' : `da pagare ${currency(res)}`}</span>
                  </div>
                </div>
                {!isMobile && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(120px,1fr) 104px 96px 104px 16px', columnGap: 16, padding: '6px 16px', borderTop: `0.5px solid ${T.border}`, fontSize: 12, color: T.muted }}>
                    <span>Voce</span><span style={{ textAlign: 'right' }}>Accettato</span><span style={{ textAlign: 'right' }}>Pagato</span><span style={{ textAlign: 'right' }}>Residuo</span><span />
                  </div>
                )}
                {g.items.map(v => renderAccettataCard(v, !!v.parent_id))}
              </div>
            );
          })}
        </div>

        {/* Riepilogo cantiere */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ background: T.inputBg, border: `1px solid ${T.border}`, borderRadius: 16, padding: 16 }}>
            {(() => { const pt = pct(totalePagato, totaleAccettato) || 0; return (
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <svg width="72" height="72" viewBox="0 0 36 36" style={{ flexShrink: 0 }}>
                  <circle cx="18" cy="18" r="15" fill="none" stroke={T.borderMd} strokeWidth="3.5" />
                  <circle cx="18" cy="18" r="15" fill="none" stroke={T.green} strokeWidth="3.5" strokeLinecap="round" strokeDasharray={`${Math.min(100, pt) * 0.9425} 94.25`} transform="rotate(-90 18 18)" />
                  <text x="18" y="20.5" textAnchor="middle" style={{ fontSize: 8, fontWeight: 700, fill: T.ink, fontFamily: 'var(--font-ui)' }}>{pt}%</text>
                </svg>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, color: T.muted }}>Da pagare</div>
                  <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', color: totaleResiduo < 0 ? T.red : T.ink }}>{currency(totaleResiduo)}</div>
                  <div style={{ fontSize: 13, color: T.muted, marginTop: 2 }}>pagati {currency(totalePagato)} su {currency(totaleAccettato)}</div>
                </div>
              </div>
            ); })()}
            {splitTotale.extra.n > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 16, paddingTop: 14, borderTop: `0.5px solid ${T.border}` }}>
                {renderProgressRow("Preventivi originali", splitTotale.orig, { accent: T.green })}
                {renderProgressRow(`Extra (${splitTotale.extra.n})`, splitTotale.extra, { accent: T.brass })}
              </div>
            )}
          </div>
          {breakdownCategoria.length > 1 && (
            <div style={{ background: T.inputBg, border: `1px solid ${T.border}`, borderRadius: 16, padding: 16 }}>
              <div style={{ fontSize: 15, fontWeight: 650, color: T.ink, marginBottom: 12 }}>Per categoria</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {breakdownCategoria.map(d => renderProgressRow(d.label, { acc: d.accettato, pag: d.pagato }, { accent: T.navy }))}
              </div>
            </div>
          )}
        </div>
      </div>
    )
  );

  // ── MODAL ────────────────────────────────────────────────────────
  const modal = (
    <ToolModal tool={tool}
      overlayStyle={{ position: 'fixed', inset: 0, zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(14,14,13,0.5)', padding: isMobile ? 12 : 16 }}
      cardProps={{ ref: modalScrollRef }}
      cardStyle={{ width: '100%', maxWidth: 880, boxSizing: 'border-box', background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.borderMd}`, borderRadius: T.radiusLg, padding: isMobile ? 18 : 28, maxHeight: '90vh', overflowY: 'auto' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 20 }}>
          <div>
            <div style={{ fontSize: 22, fontWeight: 700, color: T.ink, letterSpacing: '-0.02em' }}>Capex</div>
            <div style={{ fontSize: 14, color: T.muted, marginTop: 4 }}>{voci.length === 0 ? "Raccogli qui i preventivi di imprese e fornitori, poi accettali e segna i pagamenti." : (() => { const acc = voci.filter(v => v.accettato); return `${voci.length} ${voci.length === 1 ? "preventivo" : "preventivi"}, ${acc.length} ${acc.length === 1 ? "accettato" : "accettati"} per ${currency(acc.reduce((t, v) => t + (Number(v.importo) || 0), 0))}.`; })()}</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {voci.length > 0 && (
              <button onClick={exportXlsx} style={{ border: `1px solid ${T.border}`, borderRadius: 99, background: 'transparent', color: T.ink, ...mono, fontSize: 14, padding: '7px 14px', cursor: 'pointer', whiteSpace: 'nowrap' }}>↓ Excel</button>
            )}
            {!tool.inline && <button onClick={() => { setModalOpen(false); resetForm(); setConfirmDelete(null); }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: T.muted, fontSize: 20, lineHeight: 1 }}>×</button>}
          </div>
        </div>

        {/* Switch Preventivi/Accettati — stesso SlidingTabs del resto dell'app */}
        <div style={{ marginBottom: 24 }}>
          <SlidingTabs
            tabs={[
              { key: "preventivi", label: `Preventivi ${voci.length}` },
              { key: "accettati", label: `Accettati ${accettate.length}` },
            ]}
            active={tab}
            onChange={setTab}
          />
        </div>

        {tab === "preventivi" ? tabPreventivi : tabAccettati}
    </ToolModal>
  );

  if (loading) return null;

  return (
    <>
      {widget}
      {modal}
    </>
  );
}
