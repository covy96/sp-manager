import { useEffect, useMemo, useState } from "react";
import ProgressLabel from "../components/ProgressLabel";
import SlidingTabs from "../components/SlidingTabs";
import { useNavigate } from "react-router-dom";
import { usePageTitleOnMount } from "../hooks/usePageTitle";
import { useStudio } from "../hooks/useStudio";
import { numeroNuovaFattura } from "../lib/numerazioneDocumenti";
import { supabase } from "../lib/supabase";
import { useTheme } from '../contexts/ThemeContext';
import { useIsMobile } from "../hooks/useIsMobile";
import { useEscKey } from "../hooks/useEscKey";
import { useToast } from "../contexts/ToastContext";
import { usePermissions } from "../hooks/usePermissions";
import { parseDay, annoProforma, annoIncasso } from "../lib/statisticheModel";
import { conferma } from "../lib/conferma";

function currency(v) {
  return new Intl.NumberFormat("it-IT",{style:"currency",currency:"EUR",maximumFractionDigits:2}).format(Number(v)||0);
}
function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('it-IT',{day:'numeric',month:'short',year:'numeric'});
}
function isOverdue(dataScadenza, pagato) {
  if (pagato || !dataScadenza) return false;
  return new Date(dataScadenza) < new Date();
}

export default function FatturePage() {
  const { T } = useTheme();
  const showToast = useToast();
  const isMobile = useIsMobile();
  usePageTitleOnMount("Fatture");
  const navigate = useNavigate();
  const { studioId, studio } = useStudio();
  const permissions = usePermissions();
  const tipoFatturazione = studio?.tipo_fatturazione || 'proforma';

  const [fatture, setFatture]           = useState([]);
  const [commesse, setCommesse]         = useState([]);
  const [loading, setLoading]           = useState(true);
  const [filtro, setFiltro]             = useState("tutte"); // aperte | scadute | pagate | tutte
  const [cerca, setCerca]               = useState("");
  const [menuId, setMenuId]             = useState(null);
  const [meseSel, setMeseSel]           = useState(null); // barra selezionata nel grafico
  const [annoFiltro, setAnnoFiltro]     = useState(new Date().getFullYear());
  const [sortCol, setSortCol]           = useState("data_pagamento");
  const [sortAsc, setSortAsc]           = useState(false);
  const [sortColF, setSortColF]         = useState("data_emissione");
  const [sortAscF, setSortAscF]         = useState(false);
  const handleSortP = col => { if (sortCol===col) setSortAsc(p=>!p); else { setSortCol(col); setSortAsc(false); } };
  const handleSortF = col => { if (sortColF===col) setSortAscF(p=>!p); else { setSortColF(col); setSortAscF(false); } };
  const [modalOpen, setModalOpen]       = useState(false);
  useEscKey(() => setModalOpen(false), modalOpen);
  const [editFattura, setEditFattura]   = useState(null);
  const [form, setForm]                 = useState({
    numero_fattura:'', commessa_id:'', data_emissione:'', termini_pagamento:60,
    data_scadenza:'', importo_totale:'', note:'', numero_fattura_fiscale:'',
  });
  const [proformePagate, setProformePagate] = useState([]);
  const [proformeTutte, setProformeTutte]   = useState([]); // tutte (SRL mode)
  const [saving, setSaving]             = useState(false);
  const [formError, setFormError]       = useState('');

  const loadData = async () => {
    if (!studioId) return;
    setLoading(true);
    const [{ data:fatt }, { data:comm }, { data:profPagate }, { data:profTutte }] = await Promise.all([
      supabase.from("fatture").select("*").eq("studio",studioId).is("deleted_at",null).order("data_emissione",{ascending:false}),
      supabase.from("commesse").select("id,nome_commessa,cliente").eq("studio",studioId).is("deleted_at",null),
      supabase.from("proforma").select("*").eq("studio",studioId).eq("pagato",true).is("deleted_at",null).order("data_pagamento",{ascending:false}),
      supabase.from("proforma").select("*").eq("studio",studioId).is("deleted_at",null).order("created_at",{ascending:false}),
    ]);
    setFatture(fatt??[]);
    setCommesse(comm??[]);
    setProformePagate(profPagate??[]);
    setProformeTutte(profTutte??[]);
    setLoading(false);
  };

  useEffect(()=>{ loadData(); },[studioId]);

  const commessaName = id => commesse.find(c=>c.id===id)?.nome_commessa||'—';
  const commessaCliente = id => commesse.find(c=>c.id===id)?.cliente||'—';

  const isFatturaSRL = tipoFatturazione === 'fattura';

  // Anno di riferimento: proforma/fatture SRL → data creazione (o pagamento se
  // manca, mai la data di registrazione nell'app se c'è un'altra data);
  // proforma pagate → data pagamento; fatture → data emissione.
  const annoFattura   = f => (parseDay(f.data_emissione) || parseDay(f.created_at))?.getFullYear() ?? null;
  const annoPagamento = annoIncasso;

  const anniDisponibili = useMemo(() => {
    const anni = new Set();
    anni.add(new Date().getFullYear());
    if (isFatturaSRL) proformeTutte.forEach(p => { const y = annoProforma(p); if (y) anni.add(y); });
    else if (tipoFatturazione === 'proforma') proformePagate.forEach(p => { const y = annoPagamento(p); if (y) anni.add(y); });
    else fatture.forEach(f => { const y = annoFattura(f); if (y) anni.add(y); });
    return Array.from(anni).sort((a,b)=>b-a);
  }, [fatture, proformeTutte, proformePagate, isFatturaSRL, tipoFatturazione]);

  // Liste filtrate per anno (KPI e tabelle seguono l'anno scelto)
  const proformeAnno = useMemo(() => annoFiltro === 0 ? proformeTutte : proformeTutte.filter(p => annoProforma(p) === annoFiltro), [proformeTutte, annoFiltro]);
  const pagateAnno   = useMemo(() => annoFiltro === 0 ? proformePagate : proformePagate.filter(p => annoPagamento(p) === annoFiltro), [proformePagate, annoFiltro]);
  const fattureAnno  = useMemo(() => annoFiltro === 0 ? fatture : fatture.filter(f => annoFattura(f) === annoFiltro), [fatture, annoFiltro]);

  // KPI
  const totaleEmesso  = isFatturaSRL
    ? proformeAnno.reduce((s,p)=>s+(Number(p.importo_totale)||0),0)
    : tipoFatturazione === 'proforma'
      ? pagateAnno.reduce((s,p)=>s+(Number(p.importo_totale)||0),0)
      : fattureAnno.reduce((s,f)=>s+(Number(f.importo_totale)||0),0);
  const totalePagato  = isFatturaSRL
    ? proformeAnno.filter(p=>p.pagato).reduce((s,p)=>s+(Number(p.importo_totale)||0),0)
    : tipoFatturazione === 'proforma'
      ? totaleEmesso
      : fattureAnno.filter(f=>f.pagato).reduce((s,f)=>s+(Number(f.importo_totale)||0),0);
  const daIncassare   = isFatturaSRL
    ? proformeAnno.filter(p=>!p.pagato).reduce((s,p)=>s+(Number(p.importo_totale)||0),0)
    : tipoFatturazione === 'proforma'
      ? 0
      : fattureAnno.filter(f=>!f.pagato).reduce((s,f)=>s+(Number(f.importo_totale)||0),0);
  const scadute       = isFatturaSRL
    ? proformeAnno.filter(p=>isOverdue(p.data_scadenza,p.pagato)).length
    : tipoFatturazione === 'proforma'
      ? 0
      : fattureAnno.filter(f=>isOverdue(f.data_scadenza,f.pagato)).length;


  const openNew = () => {
    setEditFattura(null);
    const today = new Date().toISOString().slice(0,10);
    const scad = new Date(); scad.setDate(scad.getDate()+60);
    setForm({ numero_fattura:'', commessa_id:'', data_emissione:today, termini_pagamento:60, data_scadenza:scad.toISOString().slice(0,10), importo_totale:'', note:'', numero_fattura_fiscale:'' });
    setFormError(''); setModalOpen(true);
    // N° proposto (modificabile): successivo all'ultima fattura creata.
    supabase.from("fatture").select("numero_fattura, numero_fattura_fiscale, data_emissione, created_at").eq("studio", studioId).then(({ data }) => {
      const numero = numeroNuovaFattura(proformeTutte, data || [], today);
      if (numero) setForm(f => (f.numero_fattura ? f : { ...f, numero_fattura: numero }));
    });
  };

  const openEdit = (f) => {
    setEditFattura(f);
    setForm({
      numero_fattura: f.numero_fattura||'',
      commessa_id: f.commessa_id||'',
      data_emissione: f.data_emissione||'',
      termini_pagamento: f.termini_pagamento||60,
      data_scadenza: f.data_scadenza||'',
      importo_totale: f.importo_totale||'',
      note: f.note||'',
      numero_fattura_fiscale: f.numero_fattura_fiscale||'',
    });
    setFormError(''); setModalOpen(true);
  };

  const handleSave = async e => {
    e.preventDefault();
    if (!form.numero_fattura.trim()||!form.data_emissione) { setFormError('Numero fattura e data emissione sono obbligatori.'); return; }
    setSaving(true); setFormError('');
    const payload = {
      studio: studioId,
      numero_fattura: form.numero_fattura.trim(),
      commessa_id: form.commessa_id||null,
      data_emissione: form.data_emissione,
      termini_pagamento: Number(form.termini_pagamento)||60,
      data_scadenza: form.data_scadenza||null,
      importo_totale: Number(form.importo_totale)||0,
      note: form.note||null,
      numero_fattura_fiscale: form.numero_fattura_fiscale||null,
    };
    let saveError = null;
    if (editFattura) {
      const { error } = await supabase.from("fatture").update(payload).eq("id",editFattura.id);
      saveError = error;
    } else {
      const { error } = await supabase.from("fatture").insert({...payload,pagato:false});
      saveError = error;
    }
    setSaving(false);
    if (saveError) { setFormError("Errore salvataggio: " + saveError.message); return; }
    setModalOpen(false);
    showToast(editFattura ? "Fattura aggiornata" : "Fattura creata", "success");
    loadData();
  };

  const handleSegnaComePagata = async (f) => {
    const today = new Date().toISOString().slice(0,10);
    await supabase.from("fatture").update({ pagato:true, data_pagamento:today }).eq("id",f.id);
    setFatture(p=>p.map(x=>x.id===f.id?{...x,pagato:true,data_pagamento:today}:x));
  };

  const handleAnnullaPagamento = async (f) => {
    await supabase.from("fatture").update({ pagato:false, data_pagamento:null }).eq("id",f.id);
    setFatture(p=>p.map(x=>x.id===f.id?{...x,pagato:false,data_pagamento:null}:x));
  };

  const handleDelete = async (id) => {
    if (!(await conferma("Eliminare questa fattura? Verrà spostata nel cestino."))) return;
    const { error } = await supabase.rpc('elimina_fattura', { p_id: id });
    if (error) { showToast('Errore: ' + error.message); return; }
    setFatture(p=>p.filter(x=>x.id!==id));
    showToast("Fattura eliminata", "success");
  };

  // ── Handlers SRL (proforma table) ────────────────────────────────
  const handleSRLPagata = async (f) => {
    const today = new Date().toISOString().slice(0,10);
    await supabase.from("proforma").update({ pagato:true, data_pagamento:today }).eq("id",f.id);
    setProformeTutte(p=>p.map(x=>x.id===f.id?{...x,pagato:true,data_pagamento:today}:x));
  };

  const handleSRLAnnulla = async (f) => {
    await supabase.from("proforma").update({ pagato:false, data_pagamento:null }).eq("id",f.id);
    setProformeTutte(p=>p.map(x=>x.id===f.id?{...x,pagato:false,data_pagamento:null}:x));
  };

  const handleSRLDelete = async (id) => {
    if (!(await conferma("Eliminare questa fattura? Verrà spostata nel cestino."))) return;
    const { error } = await supabase.rpc('elimina_proforma', { p_id: id });
    if (error) { showToast('Errore: ' + error.message); return; }
    setProformeTutte(p=>p.filter(x=>x.id!==id));
    showToast("Fattura eliminata", "success");
  };

  // Calcola scadenza da emissione + termini
  const updateScadenza = (emissione, termini) => {
    if (!emissione||!termini) return;
    const d = new Date(emissione); d.setDate(d.getDate()+Number(termini));
    setForm(p=>({...p,data_scadenza:d.toISOString().slice(0,10)}));
  };

  const thSt = {fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.2em',textTransform:'uppercase',color:T.muted,padding:'8px 16px',borderBottom:`0.5px solid ${T.border}`,textAlign:'left'};
  const tdSt = {padding:'10px 16px',borderBottom:`0.5px solid ${T.border}`,fontSize:12,color:T.ink};
  const inputSt = {width:'100%',padding:'8px 12px',boxSizing:'border-box',border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm,background:T.surface,color:T.ink,fontSize:13,fontFamily:"var(--font-ui)",outline:'none'};
  const lbSt = {fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.2em',textTransform:'uppercase',color:T.muted,marginBottom:6,display:'block'};



  // Righe normalizzate: stessa forma per le tre modalità di fatturazione
  const modo = isFatturaSRL ? 'srl' : tipoFatturazione === 'proforma' ? 'proforma' : 'fatture';
  const conStato = modo !== 'proforma';
  const righeTutte = useMemo(() => {
    if (modo === 'srl') return proformeTutte.map(p => ({ id:p.id, kind:'srl', raw:p, numero:p.numero_proforma, commessa_id:p.commessa_id, data:p.data_creazione || p.created_at, scadenza:p.data_scadenza, importo:Number(p.importo_totale)||0, pagato:!!p.pagato, data_pagamento:p.data_pagamento, anno:annoProforma(p) }));
    if (modo === 'proforma') return proformePagate.map(p => ({ id:p.id, kind:'proforma', raw:p, numero:p.numero_proforma, fiscale:p.numero_fattura, commessa_id:p.commessa_id, data:p.data_pagamento, importo:Number(p.importo_totale)||0, pagato:true, data_pagamento:p.data_pagamento, anno:annoPagamento(p) }));
    return fatture.map(f => ({ id:f.id, kind:'fattura', raw:f, numero:f.numero_fattura, fiscale:f.numero_fattura_fiscale, commessa_id:f.commessa_id, data:f.data_emissione || f.created_at, scadenza:f.data_scadenza, termini:f.termini_pagamento, importo:Number(f.importo_totale)||0, pagato:!!f.pagato, data_pagamento:f.data_pagamento, anno:annoFattura(f) }));
  }, [modo, proformeTutte, proformePagate, fatture]); // eslint-disable-line react-hooks/exhaustive-deps
  const righeAnno = useMemo(() => annoFiltro === 0 ? righeTutte : righeTutte.filter(r => r.anno === annoFiltro), [righeTutte, annoFiltro]);
  const conteggi = {
    aperte: righeAnno.filter(r => !r.pagato).length,
    scadute: righeAnno.filter(r => isOverdue(r.scadenza, r.pagato)).length,
    pagate: righeAnno.filter(r => r.pagato).length,
    tutte: righeAnno.length,
  };
  const normT = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const elenco = useMemo(() => {
    const q = normT(cerca.trim());
    let l = q ? righeTutte : righeAnno;
    if (conStato && filtro === 'aperte') l = l.filter(r => !r.pagato);
    if (conStato && filtro === 'scadute') l = l.filter(r => isOverdue(r.scadenza, r.pagato));
    if (conStato && filtro === 'pagate') l = l.filter(r => r.pagato);
    if (q) l = l.filter(r => [r.numero, r.fiscale, commessaName(r.commessa_id), commessaCliente(r.commessa_id)].some(v => normT(v).includes(q)));
    return [...l].sort((x, y) => (y.data ? new Date(y.data) : 0) - (x.data ? new Date(x.data) : 0));
  }, [righeTutte, righeAnno, filtro, cerca, conStato, commesse]); // eslint-disable-line react-hooks/exhaustive-deps
  const gruppi = useMemo(() => {
    const m = new Map();
    for (const r of elenco) {
      const dt = r.data ? new Date(r.data) : null;
      const key = dt ? `${dt.getFullYear()}-${String(dt.getMonth()).padStart(2,'0')}` : 'senza';
      if (!m.has(key)) m.set(key, { key, label: dt ? dt.toLocaleDateString('it-IT', { month:'long', year:'numeric' }) : 'Senza data', items: [], totale: 0 });
      const g = m.get(key); g.items.push(r); g.totale += r.importo;
    }
    return [...m.values()];
  }, [elenco]);
  // Andamento mensile dell'anno scelto (solo con un anno selezionato)
  const perMese = useMemo(() => {
    if (!annoFiltro) return null;
    const v = Array(12).fill(0);
    for (const r of righeAnno) { const d = r.data ? new Date(r.data) : null; if (d) v[d.getMonth()] += r.importo; }
    return v;
  }, [righeAnno, annoFiltro]);

  const pill = { fontFamily:"var(--font-ui)", fontSize:14, color:T.ink, background:'var(--glass-bg)', border:'1px solid var(--glass-edge)', borderRadius:99, padding:'8px 14px', cursor:'pointer', outline:'none', flexShrink:0 };
  const chip = ({ txt, col }) => <span style={{ fontSize:12, fontWeight:600, color: col, background:`color-mix(in srgb, ${col} 12%, transparent)`, borderRadius:99, padding:'3px 10px', whiteSpace:'nowrap' }}>{txt}</span>;
  const statoChip = (r) => {
    if (r.pagato) return { txt: r.data_pagamento ? `Pagata il ${new Date(r.data_pagamento).toLocaleDateString('it-IT', { day:'numeric', month:'short' })}` : 'Pagata', col: T.green };
    if (!r.scadenza) return { txt:'In attesa', col: T.muted };
    const o = new Date(); o.setHours(0,0,0,0); const x = new Date(r.scadenza); x.setHours(0,0,0,0); const g = Math.round((x - o) / 86400000);
    if (g < 0) return { txt:`Scaduta da ${-g} gg`, col: T.red };
    if (g <= 7) return { txt: g === 0 ? 'Scade oggi' : `Scade tra ${g} gg`, col:'#b45309' };
    return { txt:`Scade il ${x.toLocaleDateString('it-IT', { day:'numeric', month:'short' })}`, col: T.muted };
  };
  const azioniRiga = (r) => {
    if (r.kind === 'proforma') return [];
    const pag = r.kind === 'srl' ? handleSRLPagata : handleSegnaComePagata;
    const ann = r.kind === 'srl' ? handleSRLAnnulla : handleAnnullaPagamento;
    const del = r.kind === 'srl' ? handleSRLDelete : handleDelete;
    return [
      r.kind === 'fattura' && { l:'Modifica', f:() => openEdit(r.raw) },
      r.pagato ? { l:'Annulla pagamento', f:() => ann(r.raw) } : { l:'Segna pagata', f:() => pag(r.raw) },
      { l:'Elimina', f:() => del(r.id), red:true },
    ].filter(Boolean);
  };
  const MESI_BREVI = ['G','F','M','A','M','G','L','A','S','O','N','D'];

  const campoCerca = (
    <div style={{ position:'relative', flex: isMobile ? 1 : '0 1 260px', minWidth:120 }}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={T.muted} strokeWidth="2" strokeLinecap="round" style={{ position:'absolute', left:12, top:'50%', transform:'translateY(-50%)' }}><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
      <input type="text" placeholder="Cerca numero, commessa o cliente" value={cerca} onChange={e=>setCerca(e.target.value)} onKeyDown={e=>{ if(e.key==='Escape') setCerca(''); }}
        style={{ ...pill, width:'100%', boxSizing:'border-box', cursor:'text', padding:'9px 34px' }} />
      {cerca && <button type="button" aria-label="Cancella ricerca" onClick={()=>setCerca('')} style={{ position:'absolute', right:8, top:'50%', transform:'translateY(-50%)', width:22, height:22, borderRadius:99, border:'none', background:T.borderMd, color:T.surface, cursor:'pointer', fontSize:12, lineHeight:'22px', padding:0 }}>✕</button>}
    </div>
  );
  const selAnno = (
    <select className="asm-pill-select" value={annoFiltro} onChange={e=>{ setAnnoFiltro(Number(e.target.value)); setMeseSel(null); }} aria-label="Anno" style={{ ...pill, fontWeight:600, opacity: cerca ? 0.4 : 1 }}>
      <option value={0}>Tutti gli anni</option>
      {anniDisponibili.map(a=><option key={a} value={a}>{a}</option>)}
    </select>
  );
  const btnNuova = tipoFatturazione === 'fattura' && !isFatturaSRL && (
    <button onClick={openNew} style={{ display:'inline-flex', alignItems:'center', gap:6, flexShrink:0, whiteSpace:'nowrap', fontSize:14, fontWeight:600, color:'#fff', background:T.navy, border:'none', borderRadius:99, padding:'10px 18px', cursor:'pointer', fontFamily:"var(--font-ui)" }}>+ Nuova fattura</button>
  );
  const tabs = (cls) => conStato && (
    <div className={`smart-stack ${cls}`} style={{ overflowX:'auto' }}>
      <SlidingTabs tabs={[
        { key:'tutte', label:`Tutte · ${conteggi.tutte}` },
        { key:'aperte', label:`Da incassare · ${conteggi.aperte}` },
        { key:'scadute', label:`Scadute · ${conteggi.scadute}` },
        { key:'pagate', label:`Pagate · ${conteggi.pagate}` },
      ]} active={filtro} onChange={setFiltro} />
    </div>
  );
  const nome = modo === 'proforma' ? 'fatture emesse' : 'fatture';

  if (loading) return <div style={{display:'flex',alignItems:'center',justifyContent:'center',height:240,fontFamily:"var(--font-label)",fontSize:11,color:T.muted}}>Caricamento fatture...</div>;
  if (!permissions.canViewFinancials) return (
    <div style={{ border:`1px solid ${T.border}`, borderRadius: T.radiusSm, background:T.surface, padding:32, textAlign:'center', fontFamily:"var(--font-label)", fontSize:11, color:T.muted }}>Non hai i permessi per accedere a questa sezione.</div>
  );

  return (
    <div style={{display:'flex',flexDirection:'column',gap:16}}>
      <div style={{ display:'flex', alignItems: isMobile ? 'flex-end' : 'center', justifyContent:'space-between', gap:12 }}>
        <div style={{ minWidth:0 }}>
          <div style={{ fontSize: isMobile ? 26 : 30, fontWeight:700, letterSpacing:'-0.03em', color:T.ink, lineHeight:1.1 }}>Fatture</div>
          <div style={{ fontSize:14, color:T.muted, marginTop:6 }}>
            {cerca.trim() ? `${elenco.length} risultati per "${cerca.trim()}" in tutti gli anni` : `${righeAnno.length} ${nome}${annoFiltro ? ` nel ${annoFiltro}` : ''}${modo === 'proforma' ? ' (proforma pagate)' : ''}`}
          </div>
        </div>
        {isMobile ? btnNuova : <div style={{ display:'flex', alignItems:'center', gap:8, justifyContent:'flex-end', flex:1, minWidth:0 }}>{campoCerca}{selAnno}{btnNuova}</div>}
      </div>
      {isMobile && <div style={{ display:'flex', gap:8 }}>{campoCerca}{selAnno}</div>}

      {tabs('asm-split-solo-desk')}

      {loading ? (
        <div style={{ padding:'48px 0', textAlign:'center', fontSize:13, color:T.muted }}>Caricamento...</div>
      ) : (
      <div className="asm-split">
        <aside className="asm-split-aside" style={{ '--aside-offset': gruppi.length ? '31px' : '0px' }}>
          <div className="glass-card" style={{ padding: isMobile ? 18 : 20, display:'flex', flexDirection:'column', gap:14 }}>
            <div>
              <div style={{ fontSize:13, color:T.muted, marginBottom:6 }}>Totale emesso{annoFiltro ? ` nel ${annoFiltro}` : ''}</div>
              <div style={{ fontSize: isMobile ? 26 : 28, fontWeight:700, letterSpacing:'-0.03em', color:T.ink, lineHeight:1 }}>{currency(totaleEmesso)}</div>
              <div style={{ fontSize:13, color:T.muted, marginTop:8 }}>
                {righeAnno.length === 1 ? '1 fattura' : `${righeAnno.length} fatture`}
                {conStato && scadute > 0 && <span style={{ color:T.red, fontWeight:600 }}> · {scadute} scadute</span>}
              </div>
            </div>
            {conStato && (() => {
              const pct = totaleEmesso ? Math.round(totalePagato / totaleEmesso * 100) : 0;
              return (<>
                <div style={{ height:10, borderRadius:99, background:T.border, overflow:'hidden' }}><div style={{ height:'100%', width:`${pct}%`, background:T.green, borderRadius:99 }} /></div>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
                  <div><div style={{ fontSize:12, color:T.muted }}>Pagato</div><div style={{ fontSize:15, fontWeight:650, color:T.ink, marginTop:2 }}>{currency(totalePagato)}</div></div>
                  <div style={{ textAlign:'right' }}><div style={{ fontSize:12, color:T.muted }}>Da incassare</div><div style={{ fontSize:15, fontWeight:650, color: daIncassare > 0 ? T.red : T.ink, marginTop:2 }}>{currency(daIncassare)}</div></div>
                </div>
              </>);
            })()}
            {perMese && (() => {
              const max = Math.max(...perMese, 1); const meseOggi = new Date().getFullYear() === annoFiltro ? new Date().getMonth() : 11;
              const sel = meseSel ?? meseOggi;
              const MESI_LUNGHI = ['Gennaio','Febbraio','Marzo','Aprile','Maggio','Giugno','Luglio','Agosto','Settembre','Ottobre','Novembre','Dicembre'];
              return (
                <div>
                  <div style={{ display:'flex', alignItems:'baseline', justifyContent:'space-between', gap:8, marginBottom:8 }}>
                    <div style={{ fontSize:12, color:T.muted }}>Mese per mese</div>
                    <div key={sel} className="asm-fade-in" style={{ fontSize:13, color:T.ink, fontWeight:600, whiteSpace:'nowrap' }}>
                      <span style={{ color:T.muted, fontWeight:500 }}>{MESI_LUNGHI[sel]} </span>{currency(perMese[sel] || 0)}
                    </div>
                  </div>
                  <div style={{ display:'grid', gridTemplateColumns:'repeat(12, 1fr)', gap:4, alignItems:'end', height:64 }}>
                    {perMese.map((v, i) => (
                      <button key={i} type="button" aria-label={`${MESI_LUNGHI[i]}: ${currency(v)}`} aria-pressed={i === sel}
                        onClick={() => setMeseSel(i === meseSel ? null : i)}
                        style={{ height:'100%', padding:0, border:'none', background:'transparent', cursor:'pointer', display:'flex', alignItems:'flex-end' }}>
                        <span style={{ display:'block', width:'100%', height: v ? Math.max(4, v / max * 64) : 2, borderRadius:4, transition:'background .2s, transform .2s', transform: i === sel ? 'scaleY(1.04)' : 'none', transformOrigin:'bottom',
                          background: i === sel ? T.navy : i > meseOggi ? T.border : `color-mix(in srgb, ${T.navy} 40%, transparent)` }} />
                      </button>
                    ))}
                  </div>
                  <div style={{ display:'grid', gridTemplateColumns:'repeat(12, 1fr)', gap:4, marginTop:4 }}>
                    {MESI_BREVI.map((m, i) => <div key={i} style={{ fontSize:10, color: i === (meseSel ?? (new Date().getFullYear() === annoFiltro ? new Date().getMonth() : 11)) ? T.ink : T.muted, fontWeight: i === (meseSel ?? (new Date().getFullYear() === annoFiltro ? new Date().getMonth() : 11)) ? 700 : 400, textAlign:'center' }}>{m}</div>)}
                  </div>
                </div>
              );
            })()}
          </div>
        </aside>

        <div className="asm-split-main" style={{ display:'flex', flexDirection:'column', gap:14, minWidth:0 }}>
          {tabs('asm-split-solo-mob')}
          {elenco.length === 0 ? (
            <div className="glass-card" style={{ padding:'48px 32px', textAlign:'center' }}>
              <div style={{ fontSize:17, fontWeight:600, color:T.ink }}>{cerca ? `Nessun risultato per "${cerca}"` : 'Nessuna fattura'}</div>
              <div style={{ fontSize:14, color:T.muted, marginTop:8 }}>{modo === 'proforma' && !cerca ? 'Le proforma pagate compaiono qui come fatture emesse.' : 'Prova a cambiare anno o filtro.'}</div>
            </div>
          ) : (
            <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
              {gruppi.map(g => (
                <div key={g.key}>
                  <div style={{ display:'flex', alignItems:'baseline', justifyContent:'space-between', margin:'0 4px 8px' }}>
                    <div style={{ fontSize:15, fontWeight:650, color:T.ink, textTransform:'capitalize' }}>{g.label}</div>
                    <div style={{ fontSize:13, color:T.muted }}>{currency(g.totale)}</div>
                  </div>
                  <div className="glass-card" style={{ padding:'4px 0', overflow:'visible' }}>
                    {g.items.map((r, i) => {
                      const azioni = azioniRiga(r);
                      const dot = r.pagato ? T.green : isOverdue(r.scadenza, r.pagato) ? T.red : '#e0a030';
                      const meta = [r.numero && <span key="n" style={{ fontFamily:'var(--font-label)', fontSize:11 }}>{r.numero}</span>, commessaCliente(r.commessa_id) !== '—' && commessaCliente(r.commessa_id), r.fiscale && `fatt. ${r.fiscale}`].filter(Boolean);
                      return (
                        <div key={r.id} className="glass-row" role="button" tabIndex={0} onClick={() => r.commessa_id && navigate(`/commesse/${r.commessa_id}`)}
                          style={{ display:'grid', gridTemplateColumns: isMobile ? '10px minmax(0,1fr) auto' : `10px minmax(0,1fr) ${conStato ? '170px ' : ''}130px 32px`, alignItems:'center', columnGap: isMobile ? 12 : 16, rowGap:8, padding: isMobile ? '14px 16px' : '11px 16px', cursor: r.commessa_id ? 'pointer' : 'default', borderTop: i ? `0.5px solid ${T.border}` : 'none', position:'relative' }}>
                          <span style={{ width:10, height:10, borderRadius:99, background:dot }} />
                          <div style={{ minWidth:0 }}>
                            <div style={{ fontSize:15, fontWeight:600, color:T.ink, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{r.commessa_id ? commessaName(r.commessa_id) : 'Senza commessa'}</div>
                            <div style={{ fontSize:13, color:T.muted, marginTop:3, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                              {meta.map((m, k) => <span key={k}>{k ? ' · ' : ''}{m}</span>)}
                              {modo === 'proforma' && r.data_pagamento && ` · pagata il ${new Date(r.data_pagamento).toLocaleDateString('it-IT', { day:'numeric', month:'short' })}`}
                            </div>
                            {isMobile && conStato && <div style={{ marginTop:8 }}>{chip(statoChip(r))}</div>}
                          </div>
                          {!isMobile && conStato && <div>{chip(statoChip(r))}</div>}
                          <div style={{ fontSize:16, fontWeight:650, letterSpacing:'-0.01em', color:T.ink, textAlign:'right', whiteSpace:'nowrap' }}>{currency(r.importo)}</div>
                          {!isMobile && (
                            <div style={{ position:'relative' }} onClick={e => e.stopPropagation()}>
                              {azioni.length > 0 && <button aria-label="Altre azioni" onClick={() => setMenuId(menuId === r.id ? null : r.id)} style={{ width:32, height:32, borderRadius:99, border:'none', background: menuId === r.id ? T.navyLight : 'transparent', color:T.muted, cursor:'pointer', fontSize:16, lineHeight:1 }}>···</button>}
                              {menuId === r.id && (<>
                                <div onClick={() => setMenuId(null)} style={{ position:'fixed', inset:0, zIndex:29 }} />
                                <div className="asm-menu" style={{ position:'absolute', right:0, top:'calc(100% + 4px)', width:190, zIndex:30, background:T.glassBg, border:`1px solid ${T.glassBorder}`, borderRadius:14, boxShadow:T.shadowMd, padding:4 }}>
                                  {azioni.map(it => <button key={it.l} onClick={() => { setMenuId(null); it.f(); }} style={{ display:'block', width:'100%', textAlign:'left', padding:'9px 12px', border:'none', background:'none', borderRadius:10, cursor:'pointer', fontSize:14, color: it.red ? T.red : T.ink, fontFamily:'var(--font-ui)' }}>{it.l}</button>)}
                                </div>
                              </>)}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      )}

      {/* Modal nuova/modifica fattura */}
      {modalOpen && (
        <div className="asm-modal-bg" style={{position:'fixed',inset:0,zIndex:60,display:'flex',alignItems:'center',justifyContent:'center',padding:16}}>
          <div className="asm-modal-content" style={{width:'100%',maxWidth:560,background:T.glassBg,backdropFilter:T.blur,WebkitBackdropFilter:T.blur,border:`1px solid ${T.glassBorder}`,boxShadow:T.shadowLg,borderRadius:T.radiusLg,padding:28,maxHeight:'90vh',overflowY:'auto'}}>
            <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:24}}>
              <div style={{fontSize:16,fontWeight:600,color:T.ink}}>{editFattura?'Modifica fattura':'Nuova fattura'}</div>
              <button onClick={()=>setModalOpen(false)} style={{background:'none',border:'none',cursor:'pointer',color:T.muted,fontSize:20}}>×</button>
            </div>

            <form onSubmit={handleSave} style={{display:'flex',flexDirection:'column',gap:16}}>
              <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:16}}>
                <div>
                  <label style={lbSt}>N° Fattura *</label>
                  <input type="text" value={form.numero_fattura} onChange={e=>setForm(p=>({...p,numero_fattura:e.target.value}))} required autoFocus placeholder="Es. 001/2026" style={inputSt}/>
                </div>
                <div>
                  <label style={lbSt}>N° Fattura fiscale</label>
                  <input type="text" value={form.numero_fattura_fiscale} onChange={e=>setForm(p=>({...p,numero_fattura_fiscale:e.target.value}))} placeholder="Es. 2026/001" style={inputSt}/>
                </div>
                <div style={{gridColumn:'span 2'}}>
                  <label style={lbSt}>Commessa</label>
                  <select value={form.commessa_id} onChange={e=>setForm(p=>({...p,commessa_id:e.target.value}))} style={{...inputSt,cursor:'pointer'}}>
                    <option value="">— Nessuna commessa —</option>
                    {commesse.map(c=><option key={c.id} value={c.id}>{c.nome_commessa} — {c.cliente}</option>)}
                  </select>
                </div>
                <div>
                  <label style={lbSt}>Data emissione *</label>
                  <input type="date" value={form.data_emissione} onChange={e=>{ setForm(p=>({...p,data_emissione:e.target.value})); updateScadenza(e.target.value,form.termini_pagamento); }} required style={inputSt}/>
                </div>
                <div>
                  <label style={lbSt}>Termini pagamento (giorni)</label>
                  <input type="number" min={0} value={form.termini_pagamento} onChange={e=>{ setForm(p=>({...p,termini_pagamento:e.target.value})); updateScadenza(form.data_emissione,e.target.value); }} style={inputSt}/>
                </div>
                <div>
                  <label style={lbSt}>Data scadenza</label>
                  <input type="date" value={form.data_scadenza} onChange={e=>setForm(p=>({...p,data_scadenza:e.target.value}))} style={inputSt}/>
                  <div style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted,marginTop:4}}>Calcolata automaticamente da emissione + termini</div>
                </div>
                <div>
                  <label style={lbSt}>Importo totale (€)</label>
                  <input type="number" min={0} step={0.01} value={form.importo_totale} onChange={e=>setForm(p=>({...p,importo_totale:e.target.value}))} style={inputSt}/>
                </div>
                <div style={{gridColumn:'span 2'}}>
                  <label style={lbSt}>Note</label>
                  <input type="text" value={form.note} onChange={e=>setForm(p=>({...p,note:e.target.value}))} placeholder="Note aggiuntive..." style={inputSt}/>
                </div>
              </div>

              {formError && <div style={{fontFamily:"var(--font-label)",fontSize:11,color:T.red}}>{formError}</div>}

              <div style={{display:'flex',justifyContent:'flex-end',gap:10,paddingTop:16,borderTop:`0.5px solid ${T.border}`}}>
                <button type="button" onClick={()=>setModalOpen(false)} style={{border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm,background:'transparent',color:T.ink,fontFamily:"var(--font-label)",fontSize:11,letterSpacing:'0.08em',textTransform:'uppercase',padding:'8px 20px',cursor:'pointer'}}>Annulla</button>
                <button type="submit" disabled={saving} style={{background:T.navy,border:'none',color:T.bg,fontFamily:"var(--font-label)",fontSize:11,letterSpacing:'0.08em',textTransform:'uppercase',padding:'8px 20px',cursor:saving?'not-allowed':'pointer',opacity:saving?0.6:1}}>
                  <ProgressLabel busy={saving} busyLabel="Salvataggio">{editFattura?'Aggiorna':'Crea fattura'}</ProgressLabel>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
