import { useEffect, useRef, useState } from "react";
import ProgressLabel from "../components/ProgressLabel";
import Toggle from "../components/Toggle";
import { useNavigate, useParams, useLocation } from "react-router-dom";
import { usePageTitleOnMount } from "../hooks/usePageTitle";
import { useStudio } from "../hooks/useStudio";
import { useTheme } from "../contexts/ThemeContext";
import { supabase } from "../lib/supabase";
import { useEscKey } from "../hooks/useEscKey";
import { useToast } from "../contexts/ToastContext";
import { usePermissions } from "../hooks/usePermissions";
import OffertaDocumentPanel from "../components/OffertaDocumentPanel";
import { duplicaOfferta } from "../lib/offertaDuplica";
import { rateCommessaDaPagamento } from "../lib/offertaTemplate";
import { conferma } from "../lib/conferma";
import { useIsMobile } from "../hooks/useIsMobile";

function currency(v) {
  return new Intl.NumberFormat("it-IT", { style:"currency", currency:"EUR", maximumFractionDigits:2 }).format(Number(v)||0);
}

const STATI = {
  offerta:   { label:'Offerta',   color:'#854d0e', bg:'#fefce8' },
  accettata: { label:'Accettata', color:'#1a6b3c', bg:'#f0fdf4' },
  rifiutata: { label:'Rifiutata', color:'#b91c1c', bg:'#fef2f2' },
};

export default function OfferteDetailPage() {
  const { id } = useParams();
  const showToast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const { studioId, studio } = useStudio();
  const { T } = useTheme();
  const isMobile = useIsMobile();
  const [menuOpen, setMenuOpen] = useState(false);
  const perms = usePermissions();
  const canManage = !!perms.canManageOfferte;

  const [offerta, setOfferta]       = useState(null);
  const [progetti, setProgetti]     = useState([]);
  const [vociTemplates, setVociTemplates] = useState([]);
  const [loading, setLoading]       = useState(true);
  const [editing, setEditing]   = useState(false);
  const [saving, setSaving]     = useState(false);
  const [form, setForm]         = useState({});
  const [accettaModal, setAccettaModal] = useState(false);
  const [accettaForm, setAccettaForm]   = useState(null);
  const [allineaModal, setAllineaModal] = useState(false);
  const [docPanel, setDocPanel]         = useState(false);
  useEscKey(() => {
    if (allineaModal)  { setAllineaModal(false); return; }
    if (accettaModal)  { setAccettaModal(false); }
  }, allineaModal || accettaModal);

  usePageTitleOnMount("Dettaglio offerta");

  const loadData = async () => {
    const [{ data:off }, { data:proj }, { data:tmpl }] = await Promise.all([
      supabase.from("offerte").select("*").eq("id",id).single(),
      supabase.from("projects").select("id,name,client").eq("studio",studioId).eq("archived",false).order("name"),
      supabase.from("voci_offerta_template").select("*").eq("studio",studioId).order("order",{ascending:true}),
    ]);
    setOfferta(off);
    setProgetti(proj??[]);
    setVociTemplates(tmpl??[]);
    if (off) {
      const offSconto = Number(off.sconto)||0;
      const rawVoci = Array.isArray(off.voci) && off.voci.length > 0
        ? off.voci
        : [{ id:'legacy', nome: off.nome_offerta||'Prestazione', prezzo: Number(off.importo_offerta_base)||0, attiva:true }];
      // Se i prezzi sono già scontati (somma ≈ importo_offerta_base), risali agli originali
      const lordiSalvati = rawVoci.filter(v=>v.attiva!==false).reduce((s,v)=>s+Number(v.prezzo||0),0);
      const priceAlreadyScontato = offSconto > 0 && Math.abs(lordiSalvati - Number(off.importo_offerta_base)) < 0.5;
      const vociNorm = priceAlreadyScontato
        ? rawVoci.map(v => ({ ...v, prezzo: Math.round(Number(v.prezzo||0) / (1 - offSconto/100) * 100) / 100 }))
        : rawVoci;
      setForm({
        nome_offerta: off.nome_offerta,
        cliente: off.cliente,
        project_id: off.project_id||'',
        data_offerta: off.data_offerta||'',
        voci: vociNorm,
        sconto: offSconto||'',
        sconto_fisso: Number(off.sconto_fisso)||'',
        note: off.note||'',
        numero_offerta: off.numero_offerta,
      });
    }
    setLoading(false);
  };

  useEffect(()=>{ if(studioId) loadData(); },[id,studioId]);

  // Apre automaticamente il documento se si arriva dalla commessa con "Modifica",
  // o la modifica appena creata una copia con "Duplica".
  const openedDocRef = useRef(null);
  useEffect(() => {
    if (!offerta || offerta.id !== id || openedDocRef.current === id) return;
    if (location.state?.openDoc) {
      openedDocRef.current = id;
      setDocPanel(true);
    } else if (location.state?.duplicata) {
      openedDocRef.current = id;
      showToast("Offerta duplicata: modifica la copia", "success");
      if (offerta.documento?.sezioni) setDocPanel(true);
      else setEditing(true);
    }
  }, [location.state, offerta, id]);

  const [duplicando, setDuplicando] = useState(false);
  const handleDuplica = async () => {
    if (duplicando) return;
    setDuplicando(true);
    const { data, error } = await duplicaOfferta(offerta, studioId);
    setDuplicando(false);
    if (error) { showToast("Errore duplicazione: " + error, "error"); return; }
    setEditing(false);
    setDocPanel(false);
    setLoading(true);
    navigate(`/offerte/${data.id}`, { state: { duplicata: true } });
  };

  const handleSave = async () => {
    setSaving(true);
    const proj = progetti.find(p=>p.id===form.project_id);
    const sc = Number(form.sconto)||0;
    const scF = Number(form.sconto_fisso)||0;
    const lordo = (form.voci||[]).filter(v=>v.attiva!==false).reduce((s,v)=>s+Number(v.prezzo||0),0);
    const dopoPerc = sc > 0 ? lordo*(1-sc/100) : lordo;
    const totale = Math.max(0, Math.round((dopoPerc - scF)*100)/100);
    // Cambio nome cliente: se non coincide con un contatto già esistente è una
    // rinomina → propaga a Clienti (global_contacts) e a progetti/commesse/offerte
    // collegati per nome. Se coincide, l'offerta viene solo riassegnata.
    const oldCliente = (offerta?.cliente||'').trim();
    const newCliente = (form.cliente||'').trim();
    let rinomina = false;
    if (oldCliente && newCliente && oldCliente !== newCliente) {
      const { data: esistente } = await supabase.from("global_contacts").select("id")
        .eq("studio", studioId).is("deleted_at", null).ilike("full_name", newCliente).limit(1);
      const { data: daRinominare } = await supabase.from("global_contacts").select("id")
        .eq("studio", studioId).is("deleted_at", null).ilike("full_name", oldCliente).limit(1);
      if (!(esistente?.length) && daRinominare?.length) {
        rinomina = confirm(`Rinominare il cliente "${oldCliente}" in "${newCliente}" anche nella sezione Clienti e in tutti i progetti, commesse e offerte collegati?\n\nOK = rinomina ovunque\nAnnulla = cambia solo questa offerta`);
      }
    }
    if (rinomina) {
      const ops = await Promise.all([
        supabase.from("global_contacts").update({ full_name: newCliente }).eq("studio", studioId).ilike("full_name", oldCliente),
        supabase.from("projects").update({ client: newCliente }).eq("studio", studioId).ilike("client", oldCliente),
        supabase.from("commesse").update({ cliente: newCliente }).eq("studio", studioId).ilike("cliente", oldCliente),
        supabase.from("offerte").update({ cliente: newCliente }).eq("studio", studioId).ilike("cliente", oldCliente),
      ]);
      const failed = ops.find(r => r.error);
      if (failed) { setSaving(false); showToast("Errore rinomina cliente: " + failed.error.message); return; }
    }
    const { error: saveErr } = await supabase.from("offerte").update({
      nome_offerta: form.nome_offerta,
      cliente: newCliente || form.cliente,
      project_id: form.project_id||null,
      project_name: proj?.name||null,
      data_offerta: form.data_offerta||null,
      importo_offerta_base: totale,
      voci: form.voci||[],
      sconto: sc,
      sconto_fisso: scF||null,
      importo_totale: totale,
      note: form.note||null,
      numero_offerta: form.numero_offerta,
    }).eq("id",id);
    setSaving(false);
    if (saveErr) { showToast("Errore salvataggio: " + saveErr.message); return; }
    setEditing(false);
    await loadData();
  };

  const handleRifiuta = async () => {
    if (!(await conferma("Rifiutare questa offerta?"))) return;
    const { error } = await supabase.from("offerte").update({ stato:'rifiutata' }).eq("id",id);
    if (error) { showToast("Errore: " + error.message); return; }
    await loadData();
  };

  const handleRipristina = async () => {
    const { error } = await supabase.from("offerte").update({ stato:'offerta' }).eq("id",id);
    if (error) { showToast("Errore: " + error.message); return; }
    await loadData();
  };

  const handleElimina = async () => {
    if (!(await conferma(`Spostare "${offerta?.nome_offerta}" nel cestino?`))) return;
    const { error } = await supabase.rpc('elimina_offerta', { p_offerta_id: id });
    if (error) { showToast('Errore: ' + error.message); return; }
    navigate('/offerte');
  };

  const openAccetta = () => {
    const offSconto2 = Number(offerta.sconto)||0;
    const rawVoci2 = Array.isArray(offerta.voci) && offerta.voci.length > 0
      ? offerta.voci.map(v=>({...v, attiva: v.attiva!==false}))
      : [{ id:'legacy', nome: offerta.nome_offerta||'Prestazione', prezzo: Number(offerta.importo_offerta_base)||0, attiva:true }];
    const lordi2 = rawVoci2.filter(v=>v.attiva!==false).reduce((s,v)=>s+Number(v.prezzo||0),0);
    const alreadyScontato2 = offSconto2 > 0 && Math.abs(lordi2 - Number(offerta.importo_offerta_base)) < 0.5;
    const vociNorm2 = alreadyScontato2
      ? rawVoci2.map(v => ({ ...v, prezzo: Math.round(Number(v.prezzo||0) / (1 - offSconto2/100) * 100) / 100 }))
      : rawVoci2;
    setAccettaForm({
      nome_commessa: offerta.nome_offerta,
      cliente: offerta.cliente,
      project_id: offerta.project_id||'',
      data_commessa: new Date().toISOString().slice(0,10),
      voci: vociNorm2,
      sconto: offSconto2||'',
      sconto_fisso: Number(offerta.sconto_fisso)||'',
      numero_offerta: offerta.numero_offerta,
    });
    setAccettaModal(true);
  };

  // Esegue effettivamente la creazione della commessa
  const _doCreaNcommessa = async (aggiornaOfferta) => {
    setSaving(true);

    let projectId = accettaForm.project_id||null;
    let projectName = progetti.find(p=>p.id===accettaForm.project_id)?.name||null;

    if (!projectId && accettaForm.creaProgetto && accettaForm.nuovoProgettoNome?.trim()) {
      const { data:newProj, error:pErr } = await supabase.from('projects').insert({
        studio: studioId,
        name: accettaForm.nuovoProgettoNome.trim(),
        client: accettaForm.cliente,
        status: 'in_corso',
        gantt_enabled: false,
        archived: false,
        offerta_origine_id: id,
      }).select().single();
      if (pErr) { showToast('Errore creazione progetto: '+pErr.message); setSaving(false); return; }
      projectId = newProj.id;
      projectName = newProj.name;
      await supabase.from('offerte').update({ project_id:newProj.id, project_name:newProj.name }).eq('id', id);
    }

    const scAcc = Number(accettaForm.sconto)||0;
    const scAccF = Number(accettaForm.sconto_fisso)||0;
    const lordoAcc = (accettaForm.voci||[]).filter(v=>v.attiva!==false).reduce((s,v)=>s+Number(v.prezzo||0),0);
    const dopoPercAcc = scAcc > 0 ? lordoAcc*(1-scAcc/100) : lordoAcc;
    const totaleAccetta = Math.max(0, Math.round((dopoPercAcc - scAccF)*100)/100);
    const { data:commessa, error } = await supabase.from("commesse").insert({
      studio: studioId,
      numero_offerta: accettaForm.numero_offerta,
      nome_commessa: accettaForm.nome_commessa,
      cliente: accettaForm.cliente,
      project_id: projectId,
      project_name: projectName,
      data_commessa: accettaForm.data_commessa || new Date().toISOString().slice(0,10),
      importo_offerta_base: totaleAccetta,
      perc_iva1:60, perc_contributo1:5, perc_iva2:40, perc_contributo2:4, perc_iva_finale:22,
      importo_totale: totaleAccetta,
      stato_pagamento: 'non_iniziato',
    }).select().single();
    if (error) { showToast('Errore: '+error.message); setSaving(false); return; }

    // Genera la suddivisione pagamenti della commessa dalla modalità scelta nel
    // documento (Opzione C, oppure le % scritte nel testo dell'Opzione A/B).
    const rateRows = rateCommessaDaPagamento(offerta?.documento?.pagamento, totaleAccetta).map((r, i) => ({
      commessa_id: commessa.id, studio: studioId, numero_rata: i + 1,
      label: r.label, percentuale: r.percentuale, importo_fisso: r.importo ?? null, pagato: false,
    }));
    if (rateRows.length > 0) {
      const { error: rErr } = await supabase.from('suddivisione_pagamenti').insert(rateRows);
      if (rErr) showToast('Rate non generate: '+rErr.message, 'error');
    }

    // Aggiorna stato offerta (e valore se richiesto)
    // Salva sempre voci e sconti aggiornati nell'offerta; importo_offerta_base solo se richiesto
    const offerUpdate = {
      stato: 'accettata', commessa_id: commessa.id,
      voci: accettaForm.voci,
      sconto: scAcc,
      sconto_fisso: scAccF || null,
    };
    if (aggiornaOfferta) offerUpdate.importo_offerta_base = totaleAccetta;
    await supabase.from("offerte").update(offerUpdate).eq("id",id);

    setSaving(false);
    setAccettaModal(false);
    setAllineaModal(false);
    navigate(`/commesse/${commessa.id}`);
  };

  const handleConfermaAccetta = async () => {
    const valoreOriginale = Number(offerta.importo_offerta_base);
    const scAcc2 = Number(accettaForm.sconto)||0;
    const scAcc2F = Number(accettaForm.sconto_fisso)||0;
    const lordoAcc2 = (accettaForm.voci||[]).filter(v=>v.attiva!==false).reduce((s,v)=>s+Number(v.prezzo||0),0);
    const dopoPerc2 = scAcc2>0 ? lordoAcc2*(1-scAcc2/100) : lordoAcc2;
    const valoreNuovo = Math.max(0, Math.round((dopoPerc2 - scAcc2F)*100)/100);
    if (valoreNuovo !== valoreOriginale) {
      setAccettaModal(false);
      setAllineaModal(true);
      return;
    }
    await _doCreaNcommessa(false);
  };

  const mono = { fontFamily:"var(--font-ui)" };
  const inputSt = { width:'100%', padding:'8px 12px', boxSizing:'border-box', border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background:T.inputBg, color:T.inputText, fontSize:13, fontFamily:"var(--font-ui)", outline:'none' };
  const labelSt = { fontFamily:"var(--font-ui)", fontSize:13, color:T.muted, marginBottom:6, display:'block' };
  const btnSt = (k) => ({
    fontFamily:'var(--font-ui)', fontSize:14, fontWeight:600, whiteSpace:'nowrap', padding: isMobile ? '9px 13px' : '10px 18px', borderRadius:99, cursor:'pointer',
    ...(k === 'primary' ? { background:T.navy, color:'#fff', border:'none' }
      : k === 'green' ? { background:T.green, color:'#fff', border:'none' }
      : k === 'danger' ? { background:T.surface, color:T.red, border:`0.5px solid ${T.borderMd}` }
      : { background:T.surface, color:T.ink, border:`0.5px solid ${T.borderMd}` }),
  });
  const menuItemSt = (color) => ({ display:'block', width:'100%', padding:'11px 16px', textAlign:'left', background:'none', border:'none', cursor:'pointer', fontFamily:'var(--font-ui)', fontSize:14, color });

  if (loading) return <div style={{ display:'flex', alignItems:'center', justifyContent:'center', height:240, ...mono, fontSize:11, color:T.muted }}>Caricamento...</div>;
  if (!offerta) return <div style={{ ...mono, fontSize:11, color:T.red }}>Offerta non trovata</div>;

  const st = STATI[offerta.stato]||STATI.offerta;
  // Offerta "guidata dal documento": creata/gestita col configuratore. In tal
  // caso il documento è l'unica fonte delle voci → niente Modifica classica.
  const isDocDriven = !!(offerta?.documento && offerta.documento.sezioni);

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:16 }}>

      {docPanel && (
        <OffertaDocumentPanel
          offerta={offerta}
          studio={studio}
          canManage={canManage}
          onClose={()=>setDocPanel(false)}
          onSaved={(agg)=>setOfferta(agg)}
        />
      )}

      {/* Header (stile 2.0, come il dettaglio commessa) */}
      <div style={{ display:'flex', alignItems: isMobile ? 'flex-start' : 'flex-end', justifyContent:'space-between', flexWrap:'wrap', gap:12 }}>
        <div style={{ minWidth:0, flex:'1 1 320px' }}>
          <button onClick={()=>navigate('/offerte')} style={{ background:'none', border:'none', cursor:'pointer', color:T.navy, padding:0, fontFamily:'var(--font-ui)', fontSize:14, fontWeight:600, marginBottom:6 }}>‹ Offerte</button>
          <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
            <div style={{ fontSize: isMobile ? 26 : 30, fontWeight:700, color:T.ink, letterSpacing:'-0.025em', lineHeight:1.15, minWidth:0 }}>{offerta.nome_offerta || "Offerta senza nome"}</div>
            <span style={{ fontFamily:'var(--font-ui)', fontSize:13, fontWeight:600, color:st.color, background:st.bg, padding:'3px 10px', borderRadius:99, flexShrink:0 }}>{st.label}</span>
          </div>
          <div style={{ fontSize:15, color:T.muted, marginTop:4 }}>
            {[offerta.numero_offerta && `N° ${offerta.numero_offerta}`, offerta.cliente, offerta.data_offerta && new Date(offerta.data_offerta).toLocaleDateString('it-IT', { day:'numeric', month:'long', year:'numeric' })].filter(Boolean).join(' · ')}
          </div>
        </div>
        <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap: isMobile ? 'nowrap' : 'wrap' }}>
          <button onClick={()=>setDocPanel(true)} style={btnSt('primary')}>{isMobile ? 'Documento' : isDocDriven ? 'Documento e versioni' : 'Documento offerta'}</button>
          {offerta.stato==='offerta' && canManage && <>
            <button onClick={openAccetta} style={btnSt('green')}>Accetta</button>
            <button onClick={handleRifiuta} style={btnSt('danger')}>Rifiuta</button>
          </>}
          {offerta.stato==='accettata' && offerta.commessa_id && (
            <button onClick={()=>navigate(`/commesse/${offerta.commessa_id}`)} style={btnSt('ghost')}>Vai alla commessa</button>
          )}
          {offerta.stato==='rifiutata' && canManage && (
            <button onClick={handleRipristina} style={btnSt('ghost')}>Ripristina</button>
          )}
          {canManage && (
            <div style={{ position:'relative' }}>
              <button onClick={()=>setMenuOpen(o=>!o)} aria-label="Altre azioni" style={{ background:T.surface, border:`0.5px solid ${T.borderMd}`, borderRadius:'50%', cursor:'pointer', color:T.ink, width:40, height:40, fontSize:18, display:'flex', alignItems:'center', justifyContent:'center' }}>···</button>
              {menuOpen && <>
                <div onClick={()=>setMenuOpen(false)} style={{ position:'fixed', inset:0, zIndex:29 }}/>
                <div className="asm-menu asm-menu-tl" style={{ position:'absolute', right:0, top:'100%', marginTop:4, width:220, background:T.glassBg || T.surface, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`0.5px solid ${T.borderMd}`, borderRadius:14, overflow:'hidden', zIndex:30, boxShadow:T.shadowMd }}>
                  {offerta.stato==='offerta' && !editing && !isDocDriven && <button onClick={()=>{ setMenuOpen(false); setEditing(true); }} style={menuItemSt(T.ink)}>Modifica</button>}
                  <button onClick={()=>{ setMenuOpen(false); handleDuplica(); }} disabled={duplicando} style={menuItemSt(T.ink)}><ProgressLabel busy={duplicando} busyLabel="Duplico">Duplica offerta</ProgressLabel></button>
                  <button onClick={()=>{ setMenuOpen(false); handleElimina(); }} style={menuItemSt(T.red)}>Elimina</button>
                </div>
              </>}
            </div>
          )}
        </div>
      </div>

      {/* Dati offerta */}
      <div style={editing ? { background:T.surface, border:`1px solid ${T.border}`, borderRadius: T.radius, backdropFilter:T.blurSm, WebkitBackdropFilter:T.blurSm, boxShadow:T.shadow, padding: isMobile ? '18px 16px' : '24px 28px' } : undefined}>
        {editing ? (
          <div style={{ display:'flex', flexDirection:'column', gap:16 }}>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:16 }}>
              <div>
                <label style={labelSt}>N° Offerta</label>
                <input type="text" value={form.numero_offerta} onChange={e=>setForm(p=>({...p,numero_offerta:e.target.value}))} style={inputSt}/>
              </div>
              <div>
                <label style={labelSt}>Data offerta</label>
                <input type="date" value={form.data_offerta} onChange={e=>setForm(p=>({...p,data_offerta:e.target.value}))} style={inputSt}/>
              </div>
              <div style={{ gridColumn:'span 2' }}>
                <label style={labelSt}>Nome offerta</label>
                <input type="text" value={form.nome_offerta} onChange={e=>setForm(p=>({...p,nome_offerta:e.target.value}))} style={inputSt}/>
              </div>
              <div style={{ gridColumn:'span 2' }}>
                <label style={labelSt}>Cliente</label>
                <input type="text" value={form.cliente} onChange={e=>setForm(p=>({...p,cliente:e.target.value}))} style={inputSt}/>
              </div>
              <div style={{ gridColumn:'span 2' }}>
                <label style={labelSt}>Progetto</label>
                <select value={form.project_id} onChange={e=>setForm(p=>({...p,project_id:e.target.value}))} style={{...inputSt,cursor:'pointer'}}>
                  <option value="">— Nessun progetto —</option>
                  {progetti.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div style={{ gridColumn:'span 2' }}>
                <label style={labelSt}>Voci offerta</label>
                <div style={{ border:`1px solid ${T.border}`, borderRadius:T.radiusSm, overflow:'hidden', marginBottom:8 }}>
                  {(form.voci||[]).map((v,i)=>(
                    <div key={v.id||i} style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 10px', borderBottom:i<(form.voci||[]).length-1?`0.5px solid ${T.border}`:'none', background:v.attiva?'transparent':T.surface2 }}>
                      <Toggle size="sm" checked={v.attiva!==false} onChange={() => setForm(p=>({...p,voci:p.voci.map((x,j)=>j===i?{...x,attiva:!x.attiva}:x)}))} />
                      <input type="text" value={v.nome} onChange={e=>{const val=e.target.value;setForm(p=>({...p,voci:p.voci.map((x,j)=>j===i?{...x,nome:val}:x)}));}} style={{...inputSt,flex:1,padding:'4px 8px',fontSize:12,opacity:v.attiva!==false?1:0.5}}/>
                      <input type="number" value={v.prezzo} onChange={e=>{const val=e.target.value;setForm(p=>({...p,voci:p.voci.map((x,j)=>j===i?{...x,prezzo:val}:x)}));}} style={{...inputSt,width:110,padding:'4px 8px',fontSize:12,textAlign:'right',opacity:v.attiva!==false?1:0.5}} placeholder="€"/>
                      <button type="button" onClick={()=>setForm(p=>({...p,voci:p.voci.filter((_,j)=>j!==i)}))} style={{background:'none',border:'none',cursor:'pointer',color:T.red,fontSize:14,flexShrink:0,padding:'0 4px'}}>×</button>
                    </div>
                  ))}
                  {(form.voci||[]).length===0 && <div style={{padding:'16px',textAlign:'center',...mono,fontSize:10,color:T.muted}}>Nessuna voce</div>}
                </div>
                {/* Preset template non ancora aggiunti */}
                {vociTemplates.filter(t => !(form.voci||[]).some(v=>v.templateId===t.id)).length > 0 && (
                  <div style={{display:'flex',flexWrap:'wrap',gap:6,marginBottom:8}}>
                    {vociTemplates.filter(t => !(form.voci||[]).some(v=>v.templateId===t.id)).map(t=>(
                      <button type="button" key={t.id}
                        onClick={()=>setForm(p=>({...p,voci:[...(p.voci||[]),{id:`t${t.id}${Date.now()}`,templateId:t.id,nome:t.nome,prezzo:Number(t.prezzo_default)||0,attiva:true}]}))}
                        style={{border:`0.5px solid ${T.borderMd}`,borderRadius:T.radiusSm,background:T.bg,color:T.ink,...mono,fontSize:10,padding:'4px 12px',cursor:'pointer'}}>
                        + {t.nome}
                      </button>
                    ))}
                  </div>
                )}
                <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:8}}>
                  <button type="button" onClick={()=>setForm(p=>({...p,voci:[...(p.voci||[]),{id:`c${Date.now()}`,nome:'',prezzo:'',attiva:true}]}))}
                    style={{border:`0.5px solid ${T.borderMd}`,borderRadius:T.radiusSm,background:'transparent',color:T.muted,...mono,fontSize:10,padding:'6px 12px',cursor:'pointer'}}>
                    + Riga personalizzata
                  </button>
                </div>
                {(form.voci||[]).length>0 && (() => {
                  const lordo = (form.voci||[]).filter(v=>v.attiva!==false).reduce((s,v)=>s+Number(v.prezzo||0),0);
                  const sc = Number(form.sconto)||0;
                  const scF = Number(form.sconto_fisso)||0;
                  const dopoPerc = sc > 0 ? lordo*(1-sc/100) : lordo;
                  const netto = Math.max(0, dopoPerc - scF);
                  const totaleSc = lordo - netto;
                  return (
                    <div style={{paddingTop:8,borderTop:`0.5px solid ${T.border}`}}>
                      <div style={{display:'flex',alignItems:'center',justifyContent:'flex-end',gap:10,marginBottom:6}}>
                        <span style={{...mono,fontSize:10,color:T.muted}}>Sconto %</span>
                        <div style={{display:'flex',alignItems:'center',gap:4}}>
                          <input type="number" min={0} max={100} step={0.1} value={form.sconto} onChange={e=>setForm(p=>({...p,sconto:e.target.value}))}
                            placeholder="0" style={{...inputSt,width:70,padding:'4px 8px',fontSize:12,textAlign:'right'}}/>
                          <span style={{...mono,fontSize:12,color:T.muted}}>%</span>
                        </div>
                      </div>
                      <div style={{display:'flex',alignItems:'center',justifyContent:'flex-end',gap:10,marginBottom:8}}>
                        <span style={{...mono,fontSize:10,color:T.muted}}>Sconto €</span>
                        <div style={{display:'flex',alignItems:'center',gap:4}}>
                          <input type="number" min={0} step={0.01} value={form.sconto_fisso} onChange={e=>setForm(p=>({...p,sconto_fisso:e.target.value}))}
                            placeholder="0" style={{...inputSt,width:90,padding:'4px 8px',fontSize:12,textAlign:'right'}}/>
                          <span style={{...mono,fontSize:12,color:T.muted}}>€</span>
                        </div>
                      </div>
                      {totaleSc > 0 && (
                        <div style={{display:'flex',justifyContent:'flex-end',alignItems:'center',gap:12,marginBottom:6}}>
                          <span style={{...mono,fontSize:10,color:T.muted}}>Totale sconti</span>
                          <span style={{...mono,fontSize:12,color:T.red}}>−{currency(totaleSc)}</span>
                        </div>
                      )}
                      <div style={{display:'flex',justifyContent:'flex-end',alignItems:'center',gap:12}}>
                        <span style={{...mono,fontSize:10,color:T.muted}}>Totale</span>
                        <span style={{...mono,fontSize:14,fontWeight:700,color:T.navy}}>{currency(netto)}</span>
                      </div>
                    </div>
                  );
                })()}
              </div>
              <div style={{ gridColumn:'span 2' }}>
                <label style={labelSt}>Note</label>
                <input type="text" value={form.note} onChange={e=>setForm(p=>({...p,note:e.target.value}))} style={inputSt}/>
              </div>
            </div>
            <div style={{ display:'flex', justifyContent:'flex-end', gap:10, paddingTop:16, borderTop:`0.5px solid ${T.border}` }}>
              <button onClick={()=>setEditing(false)} style={{ border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background:'transparent', color:T.ink, fontFamily:'var(--font-ui)', fontSize:14, fontWeight:600, borderRadius:99, padding:'10px 20px', cursor:'pointer' }}>Annulla</button>
              <button onClick={handleSave} disabled={saving} style={{ background:T.navy, border:'none', color:'#EEF1F6', fontFamily:'var(--font-ui)', fontSize:14, fontWeight:600, borderRadius:99, padding:'10px 20px', cursor:'pointer', opacity:saving?0.6:1 }}>
                <ProgressLabel busy={saving} busyLabel="Salvataggio">Salva</ProgressLabel>
              </button>
            </div>
          </div>
        ) : (() => {
          const voci = Array.isArray(offerta.voci) && offerta.voci.length > 0 ? offerta.voci : [{ nome: offerta.nome_offerta||'Prestazione', prezzo: Number(offerta.importo_offerta_base)||0, attiva:true }];
          const lordo = voci.filter(v=>v.attiva!==false).reduce((s,v)=>s+Number(v.prezzo||0),0);
          const sc = Number(offerta.sconto)||0, scF = Number(offerta.sconto_fisso)||0;
          const haSconto = sc > 0 || scF > 0;
          const etichettaSconto = [sc > 0 ? `${sc}%` : null, scF > 0 ? `−${currency(scF)}` : null].filter(Boolean).join(' + ');
          const giorni = offerta.stato === 'offerta' && offerta.data_offerta ? Math.floor((Date.now() - new Date(offerta.data_offerta).getTime()) / 86400000) : null;
          const card = { background:T.surface, border:`1px solid ${T.border}`, borderRadius:T.radius, backdropFilter:T.blurSm, WebkitBackdropFilter:T.blurSm, boxShadow:T.shadow, overflow:'hidden' };
          const riga = (l, v, extra = {}) => (
            <div key={l} style={{ display:'flex', justifyContent:'space-between', alignItems:'baseline', gap:16, padding:'11px 0', borderTop:`0.5px solid ${T.border}` }}>
              <span style={{ fontSize:14, color:T.muted, flexShrink:0 }}>{l}</span>
              <span style={{ fontSize:14, fontWeight:600, color:T.ink, textAlign:'right', minWidth:0, overflowWrap:'anywhere', ...extra }}>{v}</span>
            </div>
          );
          return (
            <div className="asm-split">
              {/* Voci */}
              <div style={card}>
                <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'16px 20px 12px' }}>
                  <span style={{ fontSize:16, fontWeight:650, color:T.ink }}>Prestazioni</span>
                  <span style={{ fontSize:13, color:T.muted }}>{voci.filter(v=>v.attiva!==false).length} voci</span>
                </div>
                {voci.map((v,i) => (
                  <div key={i} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:16, padding:'12px 20px', borderTop:`0.5px solid ${T.border}`, opacity:v.attiva!==false?1:0.45 }}>
                    <span style={{ fontSize:14, color:T.ink, minWidth:0 }}>{v.nome}{v.attiva===false && <span style={{ color:T.muted }}> · esclusa</span>}</span>
                    <span style={{ fontSize:14, fontWeight:600, color:T.ink, whiteSpace:'nowrap' }}>{currency(v.prezzo)}</span>
                  </div>
                ))}
                {haSconto && (
                  <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'12px 20px', borderTop:`0.5px solid ${T.border}` }}>
                    <span style={{ fontSize:14, color:T.muted }}>Sconto {etichettaSconto}</span>
                    <span style={{ fontSize:14, fontWeight:600, color:T.red }}>−{currency(lordo - offerta.importo_offerta_base)}</span>
                  </div>
                )}
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'14px 20px', borderTop:`0.5px solid ${T.borderMd}`, background:T.surface2 }}>
                  <span style={{ fontSize:15, fontWeight:650, color:T.ink }}>Totale</span>
                  <span style={{ fontSize:18, fontWeight:700, color:T.navy }}>{currency(offerta.importo_offerta_base)}</span>
                </div>
              </div>

              {/* Riepilogo a destra */}
              <div className="asm-split-aside">
                <div style={{ ...card, padding:'18px 20px 8px' }}>
                  <div style={{ fontSize:13, color:T.muted }}>Valore offerta</div>
                  <div style={{ fontSize:28, fontWeight:700, color:T.ink, letterSpacing:'-0.02em', margin:'2px 0 12px' }}>{currency(offerta.importo_offerta_base)}</div>
                  {riga('N° offerta', offerta.numero_offerta || '—')}
                  {riga('Data', offerta.data_offerta ? new Date(offerta.data_offerta).toLocaleDateString('it-IT') : '—')}
                  {riga('Cliente', offerta.cliente || '—')}
                  {riga('Progetto', offerta.project_id
                    ? <button onClick={()=>navigate(`/progetti/${offerta.project_id}`)} style={{ background:'none', border:'none', padding:0, cursor:'pointer', color:T.navy, fontFamily:'var(--font-ui)', fontSize:14, fontWeight:600 }}>{offerta.project_name || 'Apri'} ›</button>
                    : '—')}
                  {giorni != null && riga('In attesa da', `${giorni} giorni`, { color: giorni >= 60 ? T.red : giorni >= 30 ? T.yellow : T.ink })}
                  {offerta.note && riga('Note', offerta.note, { fontWeight:400 })}
                </div>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Modal accettazione */}
      {accettaModal && accettaForm && (
        <div style={{ position:'fixed', inset:0, zIndex:70, display:'flex', alignItems:'center', justifyContent:'center', background:'rgba(0,0,0,0.5)', padding:16 }}>
          <div style={{ width:'100%', maxWidth:480, background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`1px solid ${T.glassBorder}`, borderRadius: T.radiusSm, padding:28, boxShadow:T.shadowLg }}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:20 }}>
              <div>
                <div style={{ fontSize:16, fontWeight:600, color:T.ink }}>Accetta offerta</div>
                <div style={{ ...mono, fontSize:10, color:T.muted, marginTop:2 }}>Verifica i dati prima di creare la commessa</div>
              </div>
              <button onClick={()=>setAccettaModal(false)} style={{ background:'none', border:'none', cursor:'pointer', color:T.muted, fontSize:20 }}>×</button>
            </div>
            <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
              <div>
                <label style={labelSt}>Nome commessa</label>
                <input type="text" value={accettaForm.nome_commessa} onChange={e=>setAccettaForm(p=>({...p,nome_commessa:e.target.value}))} style={inputSt}/>
              </div>
              <div>
                <label style={labelSt}>Cliente</label>
                <input type="text" value={accettaForm.cliente} onChange={e=>setAccettaForm(p=>({...p,cliente:e.target.value}))} style={inputSt}/>
              </div>
              <div>
                <label style={labelSt}>Progetto</label>
                <select value={accettaForm.project_id} onChange={e=>setAccettaForm(p=>({...p,project_id:e.target.value}))} style={{...inputSt,cursor:'pointer'}}>
                  <option value="">— Nessun progetto —</option>
                  {progetti.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              {!accettaForm.project_id && (
                <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
                  <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                    <Toggle size="sm" id="creaProgettoAccetta" checked={accettaForm.creaProgetto||false}
                      onChange={v=>setAccettaForm(p=>({...p,creaProgetto:v}))}/>
                    <label htmlFor="creaProgettoAccetta" style={{ ...mono, fontSize:11, color:T.ink, cursor:'pointer' }}>
                      Crea nuovo progetto per questa commessa
                    </label>
                  </div>
                  {accettaForm.creaProgetto && (
                    <div style={{ padding:'12px', background:T.surface2, border:`0.5px solid ${T.border}` }}>
                      <label style={labelSt}>Nome progetto *</label>
                      <input type="text" value={accettaForm.nuovoProgettoNome||''} onChange={e=>setAccettaForm(p=>({...p,nuovoProgettoNome:e.target.value}))} placeholder="Es. Ristrutturazione Villa Bianchi" style={inputSt}/>
                    </div>
                  )}
                </div>
              )}
              <div>
                <label style={labelSt}>Data commessa</label>
                <input type="date" value={accettaForm.data_commessa} onChange={e=>setAccettaForm(p=>({...p,data_commessa:e.target.value}))} style={inputSt}/>
              </div>
              <div>
                <label style={labelSt}>Voci da confermare</label>
                <div style={{border:`1px solid ${T.border}`,borderRadius:T.radiusSm,overflow:'hidden',marginBottom:8}}>
                  {(accettaForm.voci||[]).map((v,i)=>(
                    <div key={v.id||i} style={{display:'flex',alignItems:'center',gap:8,padding:'8px 10px',borderBottom:i<(accettaForm.voci||[]).length-1?`0.5px solid ${T.border}`:'none',background:v.attiva!==false?'transparent':T.surface2}}>
                      <Toggle size="sm" checked={v.attiva!==false} onChange={() => setAccettaForm(p=>({...p,voci:p.voci.map((x,j)=>j===i?{...x,attiva:!x.attiva}:x)}))} />
                      <span style={{flex:1,fontSize:12,color:v.attiva!==false?T.ink:T.muted,opacity:v.attiva!==false?1:0.5}}>{v.nome}</span>
                      <input type="number" value={v.prezzo} onChange={e=>{const val=e.target.value;setAccettaForm(p=>({...p,voci:p.voci.map((x,j)=>j===i?{...x,prezzo:val}:x)}));}} style={{...inputSt,width:110,padding:'4px 8px',fontSize:12,textAlign:'right',opacity:v.attiva!==false?1:0.5}} placeholder="€"/>
                    </div>
                  ))}
                </div>
                {(() => {
                  const lordo = (accettaForm.voci||[]).filter(v=>v.attiva!==false).reduce((s,v)=>s+Number(v.prezzo||0),0);
                  const sc = Number(accettaForm.sconto)||0;
                  const scF = Number(accettaForm.sconto_fisso)||0;
                  const dopoPerc = sc > 0 ? lordo*(1-sc/100) : lordo;
                  const netto = Math.max(0, dopoPerc - scF);
                  const totaleSc = lordo - netto;
                  return (
                    <div style={{paddingTop:8}}>
                      <div style={{display:'flex',alignItems:'center',justifyContent:'flex-end',gap:10,marginBottom:6}}>
                        <span style={{...mono,fontSize:10,color:T.muted}}>Sconto %</span>
                        <div style={{display:'flex',alignItems:'center',gap:4}}>
                          <input type="number" min={0} max={100} step={0.1} value={accettaForm.sconto||''} onChange={e=>setAccettaForm(p=>({...p,sconto:e.target.value}))}
                            placeholder="0" style={{...inputSt,width:70,padding:'4px 8px',fontSize:12,textAlign:'right'}}/>
                          <span style={{...mono,fontSize:12,color:T.muted}}>%</span>
                        </div>
                      </div>
                      <div style={{display:'flex',alignItems:'center',justifyContent:'flex-end',gap:10,marginBottom:8}}>
                        <span style={{...mono,fontSize:10,color:T.muted}}>Sconto €</span>
                        <div style={{display:'flex',alignItems:'center',gap:4}}>
                          <input type="number" min={0} step={0.01} value={accettaForm.sconto_fisso||''} onChange={e=>setAccettaForm(p=>({...p,sconto_fisso:e.target.value}))}
                            placeholder="0" style={{...inputSt,width:90,padding:'4px 8px',fontSize:12,textAlign:'right'}}/>
                          <span style={{...mono,fontSize:12,color:T.muted}}>€</span>
                        </div>
                      </div>
                      {totaleSc > 0 && (
                        <div style={{display:'flex',justifyContent:'flex-end',alignItems:'center',gap:12,marginBottom:6}}>
                          <span style={{...mono,fontSize:10,color:T.muted}}>Totale sconti</span>
                          <span style={{...mono,fontSize:12,color:T.red}}>−{currency(totaleSc)}</span>
                        </div>
                      )}
                      <div style={{display:'flex',justifyContent:'flex-end',alignItems:'center',gap:12}}>
                        <span style={{...mono,fontSize:10,color:T.muted}}>Totale commessa</span>
                        <span style={{...mono,fontSize:16,fontWeight:700,color:T.navy}}>{currency(netto)}</span>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
            <div style={{ display:'flex', justifyContent:'flex-end', gap:10, marginTop:20, paddingTop:16, borderTop:`0.5px solid ${T.border}` }}>
              <button onClick={()=>setAccettaModal(false)} style={{ border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background:'transparent', color:T.ink, fontFamily:'var(--font-ui)', fontSize:14, fontWeight:600, borderRadius:99, padding:'10px 20px', cursor:'pointer' }}>Annulla</button>
              <button onClick={handleConfermaAccetta} disabled={saving} style={{ background:T.green, border:'none', color:'#fff', fontFamily:'var(--font-ui)', fontSize:14, fontWeight:600, borderRadius:99, padding:'10px 20px', cursor:'pointer', opacity:saving?0.6:1 }}>
                <ProgressLabel busy={saving} busyLabel="Creazione">Crea commessa →</ProgressLabel>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Popup allineamento valore offerta ── */}
      {allineaModal && accettaForm && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.55)', zIndex:1000, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div style={{ background:T.surface, border:`0.5px solid ${T.border}`, borderRadius: T.radiusSm, padding:'28px 28px 24px', maxWidth:420, width:'100%', boxShadow:'0 24px 60px rgba(0,0,0,0.2)' }}>
            <div style={{ fontSize:15, fontWeight:600, color:T.ink, marginBottom:8 }}>
              Aggiornare anche l'offerta?
            </div>
            <div style={{ ...mono, fontSize:10, color:T.muted, marginBottom:20, lineHeight:1.7 }}>
              Hai modificato il valore rispetto all'offerta originale.<br/>
              Vuoi allineare anche il valore dell'offerta a quello della commessa?
            </div>

            {/* Confronto valori */}
            <div style={{ background:T.bg, border:`0.5px solid ${T.border}`, borderRadius: T.radiusSm, padding:'12px 16px', marginBottom:20, display:'flex', gap:20 }}>
              <div>
                <div style={{ ...mono, fontSize:10, color:T.muted, marginBottom:4,  }}>Valore offerta originale</div>
                <div style={{ fontSize:16, fontWeight:600, color:T.muted }}>
                  €{Number(offerta.importo_offerta_base).toLocaleString('it-IT', { minimumFractionDigits:2 })}
                </div>
              </div>
              <div style={{ borderLeft:`0.5px solid ${T.border}`, paddingLeft:20 }}>
                <div style={{ ...mono, fontSize:10, color:T.muted, marginBottom:4,  }}>Nuovo valore commessa</div>
                <div style={{ fontSize:16, fontWeight:600, color:T.navy }}>
                  {(() => {
                    const lordo = (accettaForm.voci||[]).filter(v=>v.attiva!==false).reduce((s,v)=>s+Number(v.prezzo||0),0);
                    const sc = Number(accettaForm.sconto)||0;
                    const scF = Number(accettaForm.sconto_fisso)||0;
                    const dopoPerc = sc > 0 ? lordo*(1-sc/100) : lordo;
                    return currency(Math.max(0, dopoPerc - scF));
                  })()}
                </div>
              </div>
            </div>

            <div style={{ display:'flex', gap:8 }}>
              <button onClick={() => _doCreaNcommessa(true)} disabled={saving}
                style={{ flex:1, background:T.navy, color:T.bg, border:'none', fontFamily:'var(--font-ui)', fontSize:14, fontWeight:600, borderRadius:99, padding:'10px 0', cursor:'pointer', opacity:saving?0.6:1 }}>
                <ProgressLabel busy={saving} busyLabel="Creazione">Sì, aggiorna offerta</ProgressLabel>
              </button>
              <button onClick={() => _doCreaNcommessa(false)} disabled={saving}
                style={{ flex:1, background:'transparent', color:T.ink, border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, fontFamily:'var(--font-ui)', fontSize:14, fontWeight:600, borderRadius:99, padding:'10px 0', cursor:'pointer', opacity:saving?0.6:1 }}>
                <ProgressLabel busy={saving}>No, mantieni offerta</ProgressLabel>
              </button>
            </div>
            <button onClick={() => { setAllineaModal(false); setAccettaModal(true); }} disabled={saving}
              style={{ marginTop:12, background:'none', border:'none', color:T.muted, ...mono, fontSize:10, cursor:'pointer', width:'100%', textAlign:'center' }}>
              ← Torna a modifica
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
