import { useEffect, useMemo, useState } from "react";
import ProgressLabel from "../components/ProgressLabel";
import Toggle from "../components/Toggle";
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

function KpiCard({ label, value, color, sub }) {
  const { T } = useTheme();
  return (
    <div style={{background:T.surface,border:`1px solid ${T.border}`,borderRadius: T.radius, backdropFilter: T.blurSm, WebkitBackdropFilter: T.blurSm, boxShadow: T.shadow, padding:'16px 20px', minWidth:0, overflow:'hidden'}}>
      <div style={{fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.25em',textTransform:'uppercase',color:T.muted,marginBottom:8}}>{label}</div>
      <div style={{fontSize:20,fontWeight:600,letterSpacing:'-0.03em',color:color||T.ink,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{value}</div>
      {sub&&<div style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted,marginTop:4}}>{sub}</div>}
    </div>
  );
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
  const [showPagate, setShowPagate]     = useState(true);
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

  const visibiliSRL = useMemo(() => showPagate ? proformeAnno : proformeAnno.filter(p=>!p.pagato), [proformeAnno, showPagate]);
  const visibili    = useMemo(() => showPagate ? fattureAnno : fattureAnno.filter(f=>!f.pagato), [fattureAnno, showPagate]);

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

  if (!permissions.canViewFinancials) return (
    <div style={{ border:`1px solid ${T.border}`, borderRadius: T.radiusSm, background:T.surface, padding:32, textAlign:'center', fontFamily:"var(--font-label)", fontSize:11, color:T.muted }}>Non hai i permessi per accedere a questa sezione.</div>
  );

  if (loading) return <div style={{display:'flex',alignItems:'center',justifyContent:'center',height:240,fontFamily:"var(--font-label)",fontSize:11,color:T.muted}}>Caricamento fatture...</div>;

  return (
    <div style={{display:'flex',flexDirection:'column',gap:16}}>

      {/* Header */}
      <div style={{display:'flex',alignItems:isMobile?'flex-start':'center',justifyContent:'space-between',flexWrap:'wrap',gap:10}}>
        <div>
          <div style={{fontSize: 26,fontWeight: 700,letterSpacing: '-0.025em',color:T.ink,marginBottom:4}}>Fatture</div>
          <div style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted}}>
            {isFatturaSRL
              ? `${proformeAnno.length} fatture emesse`
              : tipoFatturazione === 'proforma'
                ? `${pagateAnno.length} proforma pagate — fatture emesse`
                : `${fattureAnno.length} fatture emesse`
            }
          </div>
        </div>
        <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
          <select value={annoFiltro} onChange={e=>setAnnoFiltro(Number(e.target.value))}
            style={{ padding:'4px 8px', border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background:T.surface, color:T.ink, fontFamily:"var(--font-label)", fontSize:11, cursor:'pointer', outline:'none', appearance:'auto' }}>
            <option value={0}>Tutti gli anni</option>
            {anniDisponibili.map(a=><option key={a} value={a}>{a}</option>)}
          </select>
          {tipoFatturazione === 'fattura' && !isFatturaSRL && (
            <button onClick={openNew} style={{background:T.navy,color:T.bg,border:'none',fontFamily:"var(--font-label)",fontSize:11,letterSpacing:'0.08em',textTransform:'uppercase',padding:'10px 20px',cursor:'pointer'}}>
              + Nuova fattura
            </button>
          )}
        </div>
      </div>

      {/* KPI */}
      <div style={{display:'grid',gridTemplateColumns:isMobile ? '1fr 1fr' : 'repeat(4,1fr)',gap: 16,minWidth:0}}>
        <KpiCard label="Totale emesso"  value={currency(totaleEmesso)}  color={T.ink}
          sub={isFatturaSRL ? `${proformeAnno.length} fatture` : tipoFatturazione==='proforma' ? `${pagateAnno.length} proforma pagate` : `${fattureAnno.length} fatture`}/>
        <KpiCard label="Pagato"         value={currency(totalePagato)}  color={T.green}
          sub={isFatturaSRL ? `${proformeAnno.filter(p=>p.pagato).length} pagate` : tipoFatturazione==='proforma' ? 'tutte incassate' : `${fattureAnno.filter(f=>f.pagato).length} pagate`}/>
        <KpiCard label="Da incassare"   value={currency(daIncassare)}   color={daIncassare>0?T.red:T.muted}
          sub={isFatturaSRL ? `${proformeAnno.filter(p=>!p.pagato).length} aperte` : tipoFatturazione==='proforma' ? '—' : `${fattureAnno.filter(f=>!f.pagato).length} aperte`}/>
        <KpiCard label="Scadute"        value={scadute}                 color={scadute>0?T.red:T.muted} sub="non pagate"/>
      </div>

      {/* Tabella condizionale */}
      {isFatturaSRL ? (
        /* ── MODALITÀ SRL: mostra tutte le fatture (tabella proforma) ── */
        <div style={{background:T.surface,border:`1px solid ${T.border}`,borderRadius:T.radius,backdropFilter:T.blurSm,WebkitBackdropFilter:T.blurSm,boxShadow:T.shadow}}>
          <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'12px 16px',borderBottom:`0.5px solid ${T.border}`}}>
            <div style={{fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.2em',textTransform:'uppercase',color:T.muted}}>
              {visibiliSRL.length} fatture
            </div>
            <label style={{display:'flex',alignItems:'center',gap:8,cursor:'pointer'}}>
              <Toggle size="sm" checked={showPagate} onChange={v=>setShowPagate(v)}/>
              <span style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted}}>Mostra anche pagate</span>
            </label>
          </div>
          <div style={{overflowX:'auto'}}>
            <table style={{width:'100%',borderCollapse:'collapse'}}>
              <thead>
                <tr>
                  {[['numero_proforma','N° Fattura'],['commessa','Commessa'],['cliente','Cliente'],['data_creazione','Data emissione'],['data_scadenza','Scadenza'],['importo_totale','Importo'],['stato','Stato']].map(([col,lbl])=>(
                    <th key={col} style={{...thSt,cursor:'pointer',userSelect:'none'}} onClick={()=>handleSortF(col)}>
                      <span style={{display:'inline-flex',alignItems:'center',gap:4,color:sortColF===col?T.navy:T.muted}}>
                        {lbl}<span style={{fontSize:10,opacity:sortColF===col?1:0.3}}>{sortColF===col?(sortAscF?'↑':'↓'):'↕'}</span>
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibiliSRL.length===0 ? (
                  <tr><td colSpan={7} style={{...tdSt,textAlign:'center',color:T.muted,padding:'40px 0'}}>
                    <div style={{fontSize:24,opacity:0.2,marginBottom:8}}>🧾</div>
                    <div>Nessuna fattura</div>
                  </td></tr>
                ) : [...visibiliSRL].sort((a,b)=>{
                    const v = r => {
                      if(sortColF==='commessa') return (commessaName(r.commessa_id)||'').toLowerCase();
                      if(sortColF==='cliente') return (commessaCliente(r.commessa_id)||'').toLowerCase();
                      if(sortColF==='importo_totale') return Number(r.importo_totale)||0;
                      if(sortColF==='data_creazione'||sortColF==='data_scadenza') return r[sortColF]?new Date(r[sortColF]).getTime():0;
                      return (r[sortColF]||'').toString().toLowerCase();
                    };
                    const vA=v(a),vB=v(b);
                    return vA<vB?(sortAscF?-1:1):vA>vB?(sortAscF?1:-1):0;
                  }).map(p=>{
                  const overdue = isOverdue(p.data_scadenza, p.pagato);
                  return (
                    <tr key={p.id} onClick={()=>p.commessa_id&&navigate(`/commesse/${p.commessa_id}`)}
                      style={{cursor:p.commessa_id?'pointer':'default'}}>
                      <td style={{...tdSt,fontWeight:600}}>{p.numero_proforma}</td>
                      <td style={{...tdSt,color:T.navy}}>{p.commessa_id ? commessaName(p.commessa_id) : '—'}</td>
                      <td style={{...tdSt,color:T.muted}}>{p.commessa_id?commessaCliente(p.commessa_id):'—'}</td>
                      <td style={{...tdSt,fontFamily:"var(--font-label)",fontSize:11}}>{fmtDate(p.data_creazione)}</td>
                      <td style={{...tdSt,fontFamily:"var(--font-label)",fontSize:11,color:overdue?T.red:T.ink}}>{fmtDate(p.data_scadenza)}</td>
                      <td style={{...tdSt,fontFamily:"var(--font-label)",fontSize:12,color:T.navy,fontWeight:600}}>{currency(p.importo_totale)}</td>
                      <td style={tdSt}>
                        {p.pagato ? (
                          <div>
                            <span style={{fontFamily:"var(--font-label)",fontSize:10,color:T.green,letterSpacing:'0.05em'}}>✓ PAGATA</span>
                            <div style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted}}>{fmtDate(p.data_pagamento)}</div>
                          </div>
                        ) : (
                          <span style={{fontFamily:"var(--font-label)",fontSize:10,color:overdue?T.red:T.muted,letterSpacing:'0.05em'}}>
                            {overdue?'⚠ SCADUTA':'IN ATTESA'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : tipoFatturazione === 'proforma' ? (
        <div style={{background:T.surface,border:`1px solid ${T.border}`,borderRadius:T.radius,backdropFilter:T.blurSm,WebkitBackdropFilter:T.blurSm,boxShadow:T.shadow}}>
          <div style={{padding:'12px 16px',borderBottom:`0.5px solid ${T.border}`,fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.2em',textTransform:'uppercase',color:T.muted}}>
            {pagateAnno.length} proforma pagate
          </div>
          <div style={{overflowX:'auto'}}>
            <table style={{width:'100%',borderCollapse:'collapse'}}>
              <thead>
                <tr>
                  {[['numero_proforma','N° Proforma'],['commessa','Commessa'],['cliente','Cliente'],['data_pagamento','Data pagamento'],['importo_totale','Importo'],['numero_fattura','N° Fattura fiscale']].map(([col,lbl])=>(
                    <th key={col} style={{...thSt,cursor:'pointer',userSelect:'none'}} onClick={()=>handleSortP(col)}>
                      <span style={{display:'inline-flex',alignItems:'center',gap:4,color:sortCol===col?T.navy:T.muted}}>
                        {lbl}<span style={{fontSize:10,opacity:sortCol===col?1:0.3}}>{sortCol===col?(sortAsc?'↑':'↓'):'↕'}</span>
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pagateAnno.length === 0 ? (
                  <tr><td colSpan={6} style={{...tdSt,textAlign:'center',color:T.muted,padding:'32px 0'}}>
                    Nessuna proforma pagata ancora — le proforma pagate appaiono qui come fatture emesse.
                  </td></tr>
                ) : [...pagateAnno].sort((a,b)=>{
                    const v = r => {
                      if(sortCol==='commessa') return (commessaName(r.commessa_id)||'').toLowerCase();
                      if(sortCol==='cliente') return (commessaCliente(r.commessa_id)||'').toLowerCase();
                      if(sortCol==='importo_totale') return Number(r.importo_totale)||0;
                      if(sortCol==='data_pagamento') return r.data_pagamento?new Date(r.data_pagamento).getTime():0;
                      return (r[sortCol]||'').toString().toLowerCase();
                    };
                    const vA=v(a),vB=v(b);
                    return vA<vB?(sortAsc?-1:1):vA>vB?(sortAsc?1:-1):0;
                  }).map(p => (
                  <tr key={p.id} onClick={()=>p.commessa_id&&navigate(`/commesse/${p.commessa_id}`)}
                    style={{cursor:p.commessa_id?'pointer':'default'}}>
                    <td style={{...tdSt,fontWeight:600}}>{p.numero_proforma}</td>
                    <td style={{...tdSt,color:T.navy}}>{p.commessa_id ? commessaName(p.commessa_id) : '—'}</td>
                    <td style={{...tdSt,color:T.muted}}>{p.commessa_id ? commessaCliente(p.commessa_id) : '—'}</td>
                    <td style={{...tdSt,fontFamily:"var(--font-label)",fontSize:11}}>{fmtDate(p.data_pagamento)}</td>
                    <td style={{...tdSt,fontFamily:"var(--font-label)",fontSize:12,color:T.navy,fontWeight:600}}>{currency(p.importo_totale)}</td>
                    <td style={{...tdSt,fontFamily:"var(--font-label)",fontSize:11,color:T.muted}}>
                      {p.numero_fattura || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div style={{background:T.surface,border:`1px solid ${T.border}`,borderRadius:T.radius,backdropFilter:T.blurSm,WebkitBackdropFilter:T.blurSm,boxShadow:T.shadow}}>
          <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',padding:'12px 16px',borderBottom:`0.5px solid ${T.border}`}}>
            <div style={{fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.2em',textTransform:'uppercase',color:T.muted}}>
              {visibili.length} fatture
            </div>
            <label style={{display:'flex',alignItems:'center',gap:8,cursor:'pointer'}}>
              <Toggle size="sm" checked={showPagate} onChange={v=>setShowPagate(v)}/>
              <span style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted}}>Mostra anche pagate</span>
            </label>
          </div>
          <div style={{overflowX:'auto'}}>
            <table style={{width:'100%',borderCollapse:'collapse'}}>
              <thead>
                <tr>
                  {[['numero_fattura','N° Fattura'],['commessa','Commessa'],['cliente','Cliente'],['data_emissione','Data emissione'],['data_scadenza','Scadenza'],['importo','Importo'],['stato','Stato']].map(([col,lbl])=>(
                    <th key={col} style={{...thSt,cursor:'pointer',userSelect:'none'}} onClick={()=>handleSortF(col)}>
                      <span style={{display:'inline-flex',alignItems:'center',gap:4,color:sortColF===col?T.navy:T.muted}}>
                        {lbl}<span style={{fontSize:10,opacity:sortColF===col?1:0.3}}>{sortColF===col?(sortAscF?'↑':'↓'):'↕'}</span>
                      </span>
                    </th>
                  ))}
                  <th style={thSt}></th>
                </tr>
              </thead>
              <tbody>
                {visibili.length===0 ? (
                  <tr><td colSpan={8} style={{...tdSt,textAlign:'center',color:T.muted,padding:'40px 0'}}>
                    <div style={{fontSize:24,opacity:0.2,marginBottom:8}}>🧾</div>
                    <div>Nessuna fattura</div>
                  </td></tr>
                ) : [...visibili].sort((a,b)=>{
                    const v = r => {
                      if(sortColF==='commessa') return (r.commessa_nome||'').toLowerCase();
                      if(sortColF==='cliente') return (r.cliente||'').toLowerCase();
                      if(sortColF==='importo') return Number(r.importo)||0;
                      if(sortColF==='data_emissione'||sortColF==='data_scadenza') return r[sortColF]?new Date(r[sortColF]).getTime():0;
                      return (r[sortColF]||'').toString().toLowerCase();
                    };
                    const vA=v(a),vB=v(b);
                    return vA<vB?(sortAscF?-1:1):vA>vB?(sortAscF?1:-1):0;
                  }).map(f=>{
                  const overdue = isOverdue(f.data_scadenza, f.pagato);
                  return (
                    <tr key={f.id} onClick={()=>f.commessa_id&&navigate(`/commesse/${f.commessa_id}`)}
                      style={{cursor:f.commessa_id?'pointer':'default'}}>
                      <td style={{...tdSt,fontWeight:600}}>{f.numero_fattura}</td>
                      <td style={{...tdSt,color:T.navy}}>{f.commessa_id ? commessaName(f.commessa_id) : '—'}</td>
                      <td style={{...tdSt,color:T.muted}}>{f.commessa_id?commessaCliente(f.commessa_id):'—'}</td>
                      <td style={{...tdSt,fontFamily:"var(--font-label)",fontSize:11}}>{fmtDate(f.data_emissione)}</td>
                      <td style={{...tdSt,fontFamily:"var(--font-label)",fontSize:11,color:overdue?T.red:T.ink}}>
                        {fmtDate(f.data_scadenza)}
                        {f.termini_pagamento&&<div style={{fontSize:10,color:T.muted}}>({f.termini_pagamento}gg)</div>}
                      </td>
                      <td style={{...tdSt,fontFamily:"var(--font-label)",fontSize:12,color:T.navy,fontWeight:600}}>{currency(f.importo_totale)}</td>
                      <td style={tdSt}>
                        {f.pagato ? (
                          <div>
                            <span style={{fontFamily:"var(--font-label)",fontSize:10,color:T.green,letterSpacing:'0.05em'}}>✓ PAGATA</span>
                            <div style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted}}>{fmtDate(f.data_pagamento)}</div>
                          </div>
                        ) : (
                          <span style={{fontFamily:"var(--font-label)",fontSize:10,color:overdue?T.red:T.muted,letterSpacing:'0.05em'}}>
                            {overdue?'⚠ SCADUTA':'IN ATTESA'}
                          </span>
                        )}
                      </td>
                      <td style={{...tdSt,whiteSpace:'nowrap'}} onClick={e=>e.stopPropagation()}>
                        <div style={{display:'flex',gap:6}}>
                          {!f.pagato && (
                            <button onClick={()=>handleSRLPagata(f)} style={{background:T.green,border:'none',color:T.surface,fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.05em',padding:'4px 10px',cursor:'pointer'}}>
                              Segna pagata
                            </button>
                          )}
                          {f.pagato && (
                            <button onClick={()=>handleSRLAnnulla(f)} style={{background:'none',border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm,color:T.muted,fontFamily:"var(--font-label)",fontSize:10,padding:'4px 10px',cursor:'pointer'}}>
                              Annulla pag.
                            </button>
                          )}
                          <button onClick={()=>handleSRLDelete(f.id)} style={{background:'none',border:`0.5px solid ${T.red}`, borderRadius: T.radiusSm,color:T.red,fontFamily:"var(--font-label)",fontSize:10,padding:'4px 10px',cursor:'pointer'}}>×</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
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
