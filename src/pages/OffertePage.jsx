import { useEffect, useMemo, useState } from "react";
import ProgressLabel from "../components/ProgressLabel";
import Toggle from "../components/Toggle";
import { useNavigate } from "react-router-dom";
import { usePageTitleOnMount } from "../hooks/usePageTitle";
import { useStudio } from "../hooks/useStudio";
import { useTheme } from "../contexts/ThemeContext";
import { useIsMobile } from "../hooks/useIsMobile";
import { supabase } from "../lib/supabase";
import { useEscKey } from "../hooks/useEscKey";
import { useToast } from "../contexts/ToastContext";
import { usePermissions } from "../hooks/usePermissions";
import OffertaDocumentPanel from "../components/OffertaDocumentPanel";
import { duplicaOfferta, proponiNumeroNuovaOfferta } from "../lib/offertaDuplica";
import { rateCommessaDaPagamento } from "../lib/offertaTemplate";
import { ordinaOfferte } from "../lib/offertaModel";
import SlidingTabs from "../components/SlidingTabs";
import { conferma } from "../lib/conferma";

const ORDINE_KEY = "asm_offerte_ordine";
function leggiOrdine() {
  try {
    const v = JSON.parse(localStorage.getItem(ORDINE_KEY) || "null");
    if (v && ["creazione","numero"].includes(v.criterio) && ["asc","desc"].includes(v.verso)) return v;
  } catch { /* storage non disponibile */ }
  return { criterio: "creazione", verso: "desc" };
}

function currency(v) {
  return new Intl.NumberFormat("it-IT", { style:"currency", currency:"EUR", maximumFractionDigits:2 }).format(Number(v)||0);
}

const STATI = {
  offerta:   { label:'Offerta',   color:'#854d0e', bg:'#fefce8' },
  accettata: { label:'Accettata', color:'#1a6b3c', bg:'#f0fdf4' },
  rifiutata: { label:'Rifiutata', color:'#b91c1c', bg:'#fef2f2' },
};

export default function OffertePage() {
  usePageTitleOnMount("Offerte");
  const navigate  = useNavigate();
  const showToast = useToast();
  const { studioId, studio } = useStudio();
  const { T } = useTheme();
  const isMobile = useIsMobile();
  const perms = usePermissions();
  const canManage = !!perms.canManageOfferte;

  const [offerte, setOfferte]           = useState([]);
  const [docOfferta, setDocOfferta]     = useState(null);   // offerta di cui generare il documento
  const [progetti, setProgetti]         = useState([]);
  const [serviceTemplates, setServiceTemplates] = useState([]);
  const [globalContacts, setGlobalContacts]     = useState([]);
  const [vociTemplates, setVociTemplates]       = useState([]);
  const [teamMembers, setTeamMembers]           = useState([]);
  const [clientSuggestions, setClientSuggestions] = useState([]);
  const [loading, setLoading]           = useState(true);
  const [filtroStato, setFiltroStato] = useState('tutti');
  const [annoFiltro, setAnnoFiltro]   = useState(new Date().getFullYear());
  const [searchQuery, setSearchQuery] = useState('');
  const [ordine, setOrdine] = useState(leggiOrdine);   // { criterio: 'creazione'|'numero', verso: 'desc'|'asc' }
  useEffect(() => { try { localStorage.setItem(ORDINE_KEY, JSON.stringify(ordine)); } catch { /* ignora */ } }, [ordine]);
  const [choiceOpen, setChoiceOpen]     = useState(false);  // popup scelta tipo creazione
  const [docCreateOpen, setDocCreateOpen] = useState(false); // pannello documento in create
  // Popup "collega progetto" post-creazione offerta
  const [linkProg, setLinkProg]   = useState(null);   // { offerta, cliente, indirizzo, nomeDefault }
  const [linkMode, setLinkMode]   = useState(null);   // 'esistente' | 'nuovo' | null
  const [linkForm, setLinkForm]   = useState({ project_id: "", nome: "", indirizzo: "", servizi: [], membri: [] });
  const [linkSaving, setLinkSaving] = useState(false);
  const [modalOpen, setModalOpen]     = useState(false);
  const [saving, setSaving]           = useState(false);
  const [formError, setFormError]     = useState('');
  const [accettaModal, setAccettaModal] = useState(false);
  const [accettaForm, setAccettaForm]   = useState(null);
  const [accettaId, setAccettaId]       = useState(null);
  const [allineaModal, setAllineaModal] = useState(false);
  useEscKey(() => {
    if (linkProg)      { setLinkProg(null); return; }
    if (choiceOpen)    { setChoiceOpen(false); return; }
    if (allineaModal)  { setAllineaModal(false); return; }
    if (accettaModal)  { setAccettaModal(false); return; }
    if (modalOpen)     { setModalOpen(false); }
  }, linkProg || choiceOpen || allineaModal || accettaModal || modalOpen);
  const [offertaOriginale, setOffertaOriginale] = useState(null);

  const [form, setForm] = useState({
    numero_offerta:'', nome_offerta:'', cliente:'',
    project_id:'', data_offerta:'',
    voci: [], sconto: '', sconto_fisso: '',
    note:'',
  });

  const loadData = async () => {
    if (!studioId) return;
    const [{ data:off }, { data:proj }, { data:svc }, { data:contacts }, { data:voci }, { data:members }] = await Promise.all([
      supabase.from("offerte").select("*").eq("studio",studioId).eq("archived",false).is("deleted_at",null).order("created_at",{ascending:false}),
      supabase.from("projects").select("id,name,client").eq("studio",studioId).eq("archived",false).order("name"),
      supabase.from("service_task_templates").select("*").eq("studio",studioId).order("order",{ascending:true}),
      supabase.from("global_contacts").select("id,full_name").eq("studio",studioId).order("full_name",{ascending:true}),
      supabase.from("voci_offerta_template").select("*").eq("studio",studioId).order("order",{ascending:true}),
      supabase.from("team_members").select("id,user_name,user_email").eq("studio",studioId).order("user_name",{ascending:true}),
    ]);
    setOfferte(off??[]);
    setProgetti(proj??[]);
    setServiceTemplates(svc??[]);
    setGlobalContacts(contacts??[]);
    setVociTemplates(voci??[]);
    setTeamMembers(members??[]);
    setLoading(false);
  };

  useEffect(()=>{ loadData(); },[studioId]);

  // Inserimento offerta condiviso: usato sia dal form rapido sia dalla
  // creazione via documento (OffertaDocumentPanel in modalità create).
  // Ritorna { data } in caso di successo o { error } (stringa) in caso di errore.
  const createOfferta = async (payload) => {
    const sconto = Number(payload.sconto)||0;
    const scontoFisso = Number(payload.sconto_fisso)||0;
    const lordo = (payload.voci||[]).filter(v=>v.attiva!==false).reduce((s,v)=>s+Number(v.prezzo||0),0);
    const dopoPerc = sconto > 0 ? lordo * (1 - sconto/100) : lordo;
    const importoCalcolato = Math.max(0, Math.round((dopoPerc - scontoFisso) * 100) / 100);

    let projectId = payload.project_id||null;
    let projectName = progetti.find(p=>p.id===payload.project_id)?.name||null;
    let createdProjectId = null; // progetto creato contestualmente all'offerta

    if (payload.creaProgetto && payload.nuovoProgettoNome?.trim()) {
      const serviziScelti = payload.nuovoProgettoServizi || [];
      const { data:newProj, error:pErr } = await supabase.from('projects').insert({
        studio: studioId,
        name: payload.nuovoProgettoNome.trim(),
        client: (payload.cliente||'').trim(),
        address: payload.nuovoProgettoIndirizzo||null,
        status: 'in_corso',
        gantt_enabled: false,
        archived: false,
        servizi_selezionati: serviziScelti,
        assigned_users: payload.nuovoProgettoMembri || [],
      }).select().single();
      if (pErr) return { error: 'Errore creazione progetto: '+pErr.message };
      projectId = newProj.id;
      projectName = newProj.name;
      createdProjectId = newProj.id;
      // Crea task predefinite per i servizi selezionati
      if (serviziScelti.length > 0) {
        const taskRows = [];
        for (const serviceName of serviziScelti) {
          const template = serviceTemplates.find(t => t.service_name === serviceName);
          const taskList = Array.isArray(template?.task_templates) ? template.task_templates : [];
          for (const taskName of taskList) {
            taskRows.push({ project_id: newProj.id, title: taskName, categoria: serviceName, status: 'todo', studio: studioId });
          }
        }
        if (taskRows.length > 0) await supabase.from('tasks').insert(taskRows);
      }
    }

    // Aggancia alla grafia di un contatto esistente (no nuove varianti di case)
    const _ct = (payload.cliente||'').trim();
    const _match = globalContacts.find(c => (c.full_name||"").trim().toLowerCase() === _ct.toLowerCase());
    const clienteCanonico = _match ? _match.full_name : _ct;

    const insertObj = {
      studio: studioId,
      numero_offerta: payload.numero_offerta||`OFF.${Date.now()}`,
      nome_offerta: (payload.nome_offerta||'').trim(),
      cliente: clienteCanonico,
      project_id: projectId,
      project_name: projectName,
      data_offerta: payload.data_offerta||null,
      importo_offerta_base: importoCalcolato,
      voci: payload.voci||[],
      sconto: sconto,
      sconto_fisso: scontoFisso||null,
      perc_iva1: 60, perc_contributo1: 5,
      perc_iva2: 40, perc_contributo2: 4,
      perc_iva_finale: 22,
      importo_totale: importoCalcolato,
      note: payload.note||null,
      stato: 'offerta',
    };
    if (payload.documento) {
      insertObj.documento = payload.documento;
      insertObj.documento_versioni = [{ n: 1, ts: new Date().toISOString(), doc: payload.documento }];
    }

    const { data:nuovaOfferta, error } = await supabase.from("offerte").insert(insertObj).select().single();
    if (error) return { error: error.message };
    // Lega il progetto creato contestualmente all'offerta: così se l'offerta
    // viene rifiutata il progetto si nasconde (trigger sync_progetto_offerta_rifiutata)
    if (createdProjectId && nuovaOfferta?.id) {
      await supabase.from('projects').update({ offerta_origine_id: nuovaOfferta.id }).eq('id', createdProjectId);
    }
    return { data: nuovaOfferta };
  };

  const handleSave = async e => {
    e.preventDefault();
    if (!form.nome_offerta.trim()||!form.cliente.trim()) {
      setFormError('Compila tutti i campi obbligatori'); return;
    }
    setSaving(true); setFormError('');
    const { error } = await createOfferta(form);
    if (error) { setFormError(error); setSaving(false); return; }
    setModalOpen(false);
    setForm({ numero_offerta:'', nome_offerta:'', cliente:'', project_id:'', data_offerta:'', voci:[], sconto:'', sconto_fisso:'', note:'' });
    showToast("Offerta creata", "success");
    await loadData();
    setSaving(false);
  };

  // Creazione via documento: le sezioni attive sono già state trasformate in
  // voci dal pannello. Qui si esegue l'inserimento e si chiude.
  const handleCreateFromDoc = async (payload) => {
    const { data, error } = await createOfferta(payload);
    if (error) { showToast('Errore: '+error, 'error'); return false; }
    setDocCreateOpen(false);
    showToast("Offerta creata", "success");
    await loadData();
    // Popup successivo: collega/crea un progetto, precompilato dai dati offerta.
    const indirizzo = payload.documento?.destinatario?.indirizzo || "";
    setLinkMode(null);
    setLinkForm({ project_id: "", nome: payload.nome_offerta || "", indirizzo, servizi: [], membri: [] });
    setLinkProg({ offerta: data, cliente: payload.cliente || "", indirizzo, nomeDefault: payload.nome_offerta || "" });
    return true;
  };

  const collegaProgetto = async () => {
    if (!linkProg || !linkMode) { setLinkProg(null); return; }
    const offId = linkProg.offerta?.id;
    if (!offId) { setLinkProg(null); return; }
    setLinkSaving(true);
    if (linkMode === 'esistente') {
      if (!linkForm.project_id) { showToast('Seleziona un progetto', 'error'); setLinkSaving(false); return; }
      const proj = progetti.find(p => p.id === linkForm.project_id);
      await supabase.from('offerte').update({ project_id: proj.id, project_name: proj.name }).eq('id', offId);
    } else if (linkMode === 'nuovo') {
      if (!linkForm.nome.trim()) { showToast('Nome progetto obbligatorio', 'error'); setLinkSaving(false); return; }
      const { data: newProj, error: pErr } = await supabase.from('projects').insert({
        studio: studioId, name: linkForm.nome.trim(), client: (linkProg.cliente || '').trim() || null,
        address: linkForm.indirizzo || null, status: 'in_corso', gantt_enabled: false, archived: false,
        servizi_selezionati: linkForm.servizi || [], assigned_users: linkForm.membri || [],
        offerta_origine_id: offId,
      }).select().single();
      if (pErr) { showToast('Errore progetto: ' + pErr.message, 'error'); setLinkSaving(false); return; }
      const serviziScelti = linkForm.servizi || [];
      if (serviziScelti.length > 0) {
        const taskRows = [];
        for (const serviceName of serviziScelti) {
          const template = serviceTemplates.find(t => t.service_name === serviceName);
          const taskList = Array.isArray(template?.task_templates) ? template.task_templates : [];
          for (const taskName of taskList) taskRows.push({ project_id: newProj.id, title: taskName, categoria: serviceName, status: 'todo', studio: studioId });
        }
        if (taskRows.length > 0) await supabase.from('tasks').insert(taskRows);
      }
      await supabase.from('offerte').update({ project_id: newProj.id, project_name: newProj.name }).eq('id', offId);
    }
    setLinkSaving(false);
    setLinkProg(null);
    showToast('Progetto collegato', 'success');
    await loadData();
  };

  const openAccetta = (o) => {
    setAccettaId(o.id);
    setOffertaOriginale(o);
    const oSconto = Number(o.sconto)||0;
    const rawV = Array.isArray(o.voci) && o.voci.length > 0
      ? o.voci.map(v => ({ ...v, attiva: v.attiva !== false }))
      : [{ id: 'legacy', nome: o.nome_offerta||'Prestazione', prezzo: Number(o.importo_offerta_base)||0, attiva: true }];
    const lordiV = rawV.filter(v=>v.attiva!==false).reduce((s,v)=>s+Number(v.prezzo||0),0);
    const alreadyDisc = oSconto > 0 && Math.abs(lordiV - Number(o.importo_offerta_base)) < 0.5;
    const vociNorm = alreadyDisc
      ? rawV.map(v => ({ ...v, prezzo: Math.round(Number(v.prezzo||0) / (1 - oSconto/100) * 100) / 100 }))
      : rawV;
    setAccettaForm({
      nome_commessa: o.nome_offerta,
      cliente: o.cliente,
      project_id: o.project_id||'',
      data_commessa: new Date().toISOString().slice(0,10),
      voci: vociNorm,
      sconto: oSconto||'',
      sconto_fisso: Number(o.sconto_fisso)||'',
      numero_offerta: o.numero_offerta,
      note: o.note||'',
    });
    setAccettaModal(true);
  };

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
        offerta_origine_id: accettaId,
        assigned_users: accettaForm.nuovoProgettoMembri || [],
      }).select().single();
      if (pErr) { showToast('Errore creazione progetto: '+pErr.message); setSaving(false); return; }
      projectId = newProj.id;
      projectName = newProj.name;
      await supabase.from('offerte').update({ project_id:newProj.id, project_name:newProj.name }).eq('id', accettaId);
    }

    const scAcc = Number(accettaForm.sconto)||0;
    const scAccFisso = Number(accettaForm.sconto_fisso)||0;
    const lordoAcc = (accettaForm.voci||[]).filter(v=>v.attiva!==false).reduce((s,v)=>s+Number(v.prezzo||0),0);
    const dopoPercAcc = scAcc > 0 ? lordoAcc * (1 - scAcc/100) : lordoAcc;
    const totaleAccetta = Math.max(0, Math.round((dopoPercAcc - scAccFisso) * 100) / 100);
    const { data:commessa, error:cErr } = await supabase.from('commesse').insert({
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
    if (cErr) { showToast('Errore: '+cErr.message); setSaving(false); return; }

    // Genera automaticamente la suddivisione pagamenti della commessa in base
    // alla modalità di pagamento scelta nel documento dell'offerta (Opzione C,
    // oppure le % scritte nel testo dell'Opzione A/B; altrimenti rata unica).
    // Le rate sono a percentuale, quindi si scalano sul totale della commessa.
    const rateRows = rateCommessaDaPagamento(offertaOriginale?.documento?.pagamento, totaleAccetta).map((r, i) => ({
      commessa_id: commessa.id, studio: studioId, numero_rata: i + 1,
      label: r.label, percentuale: r.percentuale, importo_fisso: r.importo ?? null, pagato: false,
    }));
    if (rateRows.length > 0) {
      const { error: rErr } = await supabase.from('suddivisione_pagamenti').insert(rateRows);
      if (rErr) showToast('Rate non generate: '+rErr.message, 'error');
    }

    const offerUpdate = {
      stato: 'accettata', commessa_id: commessa.id,
      voci: accettaForm.voci,
      sconto: scAcc,
      sconto_fisso: scAccFisso || null,
    };
    if (aggiornaOfferta) offerUpdate.importo_offerta_base = totaleAccetta;
    await supabase.from('offerte').update(offerUpdate).eq('id', accettaId);

    setSaving(false);
    setAccettaModal(false);
    setAllineaModal(false);
    showToast("Offerta accettata — commessa creata", "success");
    await loadData();
    navigate(`/commesse/${commessa.id}`);
  };

  const handleConfermaAccetta = async () => {
    const valoreOriginale = Number(offertaOriginale?.importo_offerta_base);
    const scAcc2 = Number(accettaForm.sconto)||0;
    const scAcc2Fisso = Number(accettaForm.sconto_fisso)||0;
    const lordoAcc2 = (accettaForm.voci||[]).filter(v=>v.attiva!==false).reduce((s,v)=>s+Number(v.prezzo||0),0);
    const dopoPerc2 = scAcc2>0 ? lordoAcc2*(1-scAcc2/100) : lordoAcc2;
    const valoreNuovo = Math.max(0, Math.round((dopoPerc2 - scAcc2Fisso)*100)/100);
    if (valoreNuovo !== valoreOriginale) {
      setAccettaModal(false);
      setAllineaModal(true);
      return;
    }
    await _doCreaNcommessa(false);
  };

  const handleRifiuta = async (offerta) => {
    if (!(await conferma(`Rifiutare l'offerta "${offerta.nome_offerta}"?`))) return;
    await supabase.from("offerte").update({ stato:'rifiutata' }).eq("id",offerta.id);
    showToast("Offerta rifiutata", "success");
    await loadData();
  };

  const handleRipristina = async (offerta) => {
    await supabase.from("offerte").update({ stato:'offerta' }).eq("id",offerta.id);
    await loadData();
  };

  // Numero proposto per la nuova offerta (successivo all'offerta più recente),
  // calcolato all'apertura della scelta e modificabile nei form.
  const [numeroProposto, setNumeroProposto] = useState("");
  const apriNuovaOfferta = () => {
    setChoiceOpen(true);
    proponiNumeroNuovaOfferta(studioId).then((n) => {
      setNumeroProposto(n);
      // Aggiorna il form rapido se vuoto o con la proposta precedente (non tocca un numero scritto a mano).
      if (n) setForm((p) => (!p.numero_offerta || p.numero_offerta === numeroProposto ? { ...p, numero_offerta: n } : p));
    });
  };

  const [duplicandoId, setDuplicandoId] = useState(null);
  const handleDuplica = async (offerta) => {
    if (duplicandoId) return;
    setDuplicandoId(offerta.id);
    const { data, error } = await duplicaOfferta(offerta, studioId);
    setDuplicandoId(null);
    if (error) { showToast('Errore duplicazione: ' + error, 'error'); return; }
    navigate(`/offerte/${data.id}`, { state: { duplicata: true } });
  };

  const handleElimina = async (offerta) => {
    if (!(await conferma(`Spostare "${offerta.nome_offerta}" nel cestino?`))) return;
    const { error } = await supabase.rpc('elimina_offerta', { p_offerta_id: offerta.id });
    if (error) { showToast('Errore: ' + error.message); return; }
    showToast("Offerta eliminata", "success");
    await loadData();
  };

  const anniDisponibili = useMemo(() => {
    const anni = new Set();
    anni.add(new Date().getFullYear());
    offerte.forEach(o => {
      const d = o.data_offerta || o.created_at;
      if (d) anni.add(new Date(d).getFullYear());
    });
    return Array.from(anni).sort((a,b)=>b-a);
  }, [offerte]);

  const visibili = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      return ordinaOfferte(offerte.filter(o =>
        (o.nome_offerta || "").toLowerCase().includes(q) ||
        (o.cliente || "").toLowerCase().includes(q) ||
        (o.numero_offerta || "").toLowerCase().includes(q) ||
        (o.project_name || "").toLowerCase().includes(q)
      ), ordine.criterio, ordine.verso);
    }
    let list = filtroStato === 'tutti' ? offerte : offerte.filter(o=>o.stato===filtroStato);
    if (annoFiltro !== 0) {
      list = list.filter(o => {
        const d = o.data_offerta || o.created_at;
        return d && new Date(d).getFullYear() === annoFiltro;
      });
    }
    return ordinaOfferte(list, ordine.criterio, ordine.verso);
  }, [offerte, filtroStato, annoFiltro, searchQuery, ordine]);

  // KPI — filtrati per anno selezionato
  const offerteAnno = annoFiltro === 0 ? offerte : offerte.filter(o => {
    const d = o.data_offerta || o.created_at;
    return d && new Date(d).getFullYear() === annoFiltro;
  });
  const nOfferte    = offerteAnno.filter(o=>o.stato==='offerta').length;
  const nAccettate  = offerteAnno.filter(o=>o.stato==='accettata').length;
  const nRifiutate  = offerteAnno.filter(o=>o.stato==='rifiutata').length;
  const valOfferte   = offerteAnno.filter(o=>o.stato==='offerta').reduce((s,o)=>s+Number(o.importo_totale||o.importo_offerta_base||0),0);
  const valAccettate = offerteAnno.filter(o=>o.stato==='accettata').reduce((s,o)=>s+Number(o.importo_totale||o.importo_offerta_base||0),0);
  const valRifiutate = offerteAnno.filter(o=>o.stato==='rifiutata').reduce((s,o)=>s+Number(o.importo_totale||o.importo_offerta_base||0),0);
  const valTotale    = offerteAnno.reduce((s,o)=>s+Number(o.importo_totale||o.importo_offerta_base||0),0);
  const totaleAnno   = offerteAnno.length;

  const mono = { fontFamily:"var(--font-label)" };
  const inputSt = { width:'100%', padding:'8px 12px', boxSizing:'border-box', border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background:T.inputBg, color:T.inputText, fontSize:13, fontFamily:"var(--font-ui)", outline:'none' };
  const labelSt = { ...mono, fontSize:10, letterSpacing:'0.2em', textTransform:'uppercase', color:T.muted, marginBottom:6, display:'block' };

  if (loading) return <div style={{ display:'flex', alignItems:'center', justifyContent:'center', height:240, ...mono, fontSize:11, color:T.muted }}>Caricamento...</div>;

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:16 }}>

      {/* Header */}
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:12 }}>
        <div>
          <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.025em', color:T.ink, marginBottom:4 }}>Offerte</div>
          <div style={{ ...mono, fontSize:10, color:T.muted }}>{offerte.length} offerte totali</div>
        </div>
        <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
          <div style={{ display:'flex', alignItems:'center', gap:6 }}>
            <SlidingTabs
              tabs={[{ key:'creazione', label:'Creazione' }, { key:'numero', label:'Numero' }]}
              active={ordine.criterio}
              onChange={k => setOrdine(p => ({ ...p, criterio:k }))}
            />
            <button
              type="button"
              onClick={() => setOrdine(p => ({ ...p, verso: p.verso === 'desc' ? 'asc' : 'desc' }))}
              title={ordine.criterio === 'numero'
                ? (ordine.verso === 'desc' ? 'Dal numero più alto' : 'Dal numero più basso')
                : (ordine.verso === 'desc' ? 'Dalla più recente' : 'Dalla più vecchia')}
              aria-label="Inverti ordine"
              style={{ display:'flex', alignItems:'center', gap:4, padding:'7px 10px', border:`1px solid ${T.borderMd}`, borderRadius:T.radiusSm, background:T.surface, color:T.navy, fontFamily:"var(--font-ui)", fontSize:12, fontWeight:600, lineHeight:'18px', cursor:'pointer', whiteSpace:'nowrap', backdropFilter:T.blurSm, WebkitBackdropFilter:T.blurSm }}>
              {ordine.criterio !== 'numero' && <span aria-hidden style={{ fontSize:13 }}>{ordine.verso === 'desc' ? '↓' : '↑'}</span>}
              {ordine.criterio === 'numero'
                ? (ordine.verso === 'desc' ? '9→1' : '1→9')
                : (ordine.verso === 'desc' ? 'Recenti' : 'Vecchie')}
            </button>
          </div>
          <input
            type="text"
            placeholder="Cerca offerta, cliente..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            style={{ padding:'8px 12px', border:`1px solid ${T.borderMd}`, borderRadius: T.radiusSm, background:T.surface, color:T.ink, fontFamily:"var(--font-label)", fontSize:11, outline:'none', width:200 }}
          />
          <select value={annoFiltro} onChange={e=>setAnnoFiltro(Number(e.target.value))}
            style={{ padding:'8px 10px', border:`1px solid ${T.borderMd}`, borderRadius: T.radiusSm, background:T.surface, color:T.ink, fontFamily:"var(--font-label)", fontSize:11, cursor:'pointer', outline:'none', appearance:'auto', opacity:searchQuery?0.4:1 }}>
            <option value={0}>Tutti gli anni</option>
            {anniDisponibili.map(a=><option key={a} value={a}>{a}</option>)}
          </select>
          {canManage && <button onClick={apriNuovaOfferta} style={{ background:T.navy, color:'#EEF1F6', border:'none', borderRadius:T.radiusSm, ...mono, fontSize:11, letterSpacing:'0.08em', textTransform:'uppercase', padding:'10px 20px', cursor:'pointer', whiteSpace:'nowrap' }}>
            + Nuova offerta
          </button>}
        </div>
      </div>

      {/* KPI — cliccabili come filtri */}
      <div style={{ display:'grid', gridTemplateColumns:isMobile ? '1fr 1fr' : 'repeat(5,1fr)', gap: 16 }}>
        {[
          { label:'Totale',      value:totaleAnno,  sub:currency(valTotale),    color:T.ink,   filtro:'tutti'     },
          { label:'In attesa',   value:nOfferte,    sub:currency(valOfferte),   color:T.ink,   filtro:'offerta'   },
          { label:'Accettate',   value:nAccettate,  sub:currency(valAccettate), color:T.green, filtro:'accettata' },
          { label:'Rifiutate',   value:nRifiutate,  sub:currency(valRifiutate), color:T.muted, filtro:'rifiutata' },
          { label:'Tasso accettazione', value: totaleAnno>0?`${Math.round((nAccettate/totaleAnno)*100)}%`:'—', sub:'', color:T.navy, filtro:null },
        ].map((k,i)=>{
          const isActive = k.filtro && filtroStato === k.filtro;
          return (
            <div key={i}
              onClick={() => k.filtro && setFiltroStato(k.filtro)}
              className={k.filtro ? 'asm-card' : ''}
              style={{
                background: isActive ? T.navyLight : T.surface,
                border: `${isActive ? '2px' : '1px'} solid ${isActive ? T.navy : T.border}`,
                padding:'16px 20px', borderRadius:T.radius,
                backdropFilter:T.blurSm, WebkitBackdropFilter:T.blurSm,
                boxShadow: isActive ? T.shadowMd : T.shadow,
                cursor: k.filtro ? 'pointer' : 'default',
                transition:'all 0.18s',
              }}>
              <div style={{ ...mono, fontSize:10, letterSpacing:'0.2em', textTransform:'uppercase', color: isActive ? T.navy : T.muted, marginBottom:8 }}>{k.label}</div>
              <div style={{ fontSize:24, fontWeight:600, letterSpacing:'-0.03em', color: isActive ? T.navy : k.color }}>{k.value}</div>
              {k.sub && <div style={{ ...mono, fontSize:10, color: isActive ? T.navy : T.muted, marginTop:4 }}>{k.sub}</div>}
            </div>
          );
        })}
      </div>

      {/* Lista offerte */}
      <div className="asm-list asm-fade-in" style={{ display:'grid', gridTemplateColumns:isMobile ? '1fr' : 'repeat(auto-fill,minmax(320px,1fr))', gap: 16 }}>
        {visibili.length === 0 ? (
          <div style={{ background:T.surface, border:`1px solid ${T.border}`, padding:'56px 32px', textAlign:'center', gridColumn:'1/-1', borderRadius:T.radius, display:'flex', flexDirection:'column', alignItems:'center', gap:12 }}>
            <div style={{ fontSize:32, opacity:0.25 }}>📄</div>
            <div style={{ ...mono, fontSize:11, color:T.muted }}>{searchQuery ? `Nessuna offerta trovata per "${searchQuery}".` : 'Nessuna offerta trovata'}</div>
            {!searchQuery && canManage && <button onClick={apriNuovaOfferta} style={{ marginTop:4, background:T.navy, color:T.bg, border:'none', borderRadius:T.radiusSm, fontFamily:"var(--font-label)", fontSize:10, letterSpacing:'0.08em', textTransform:'uppercase', padding:'8px 16px', cursor:'pointer' }}>+ Nuova offerta</button>}
          </div>
        ) : visibili.map(o => {
          const st = STATI[o.stato]||STATI.offerta;
          const valore = Number(o.importo_totale||o.importo_offerta_base||0);
          return (
            <div key={o.id} className="asm-card" onClick={() => navigate(`/offerte/${o.id}`)} style={{ background:T.surface, border:`1px solid ${T.border}`, padding:'20px 20px', display:'flex', flexDirection:'column', gap:10, height:'100%', borderRadius:T.radius, backdropFilter:T.blurSm, WebkitBackdropFilter:T.blurSm, boxShadow:T.shadow, cursor:'pointer' }}>
              {/* Header card */}
              <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', gap:8 }}>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ ...mono, fontSize:10, color:T.muted, marginBottom:4 }}>{o.numero_offerta}</div>
                  <div style={{ fontSize:14, fontWeight:600, color:T.ink, marginBottom:2 }}>{o.nome_offerta}</div>
                  <div style={{ ...mono, fontSize:10, color:T.muted }}>{o.cliente}</div>
                </div>
                <span style={{ ...mono, fontSize:10, letterSpacing:'0.1em', textTransform:'uppercase', color:st.color, background:st.bg, padding:'4px 8px', flexShrink:0, borderRadius:2 }}>
                  {st.label}
                </span>
              </div>

              {/* Progetto */}
              {o.project_name && (
                <div style={{ ...mono, fontSize:10, color:T.muted }}>↳ {o.project_name}</div>
              )}

              {/* Valore */}
              <div style={{ fontSize:20, fontWeight:600, letterSpacing:'-0.02em', color:T.navy }}>{currency(valore)}</div>

              {/* Data */}
              {o.data_offerta && (
                <div style={{ ...mono, fontSize:10, color:T.muted }}>
                  Data: {new Date(o.data_offerta).toLocaleDateString('it-IT')}
                </div>
              )}

              {/* Azioni */}
              <div onClick={e => e.stopPropagation()} style={{ display:'flex', flexWrap:'nowrap', alignItems:'center', gap:6, marginTop:'auto', paddingTop:10, borderTop:`0.5px solid ${T.border}` }}>
                <button onClick={()=>setDocOfferta(o)} title="Genera documento offerta" style={{ flexShrink:0, padding:'8px 10px', border:`1px solid ${T.navy}`, background:'transparent', color:T.navy, borderRadius:T.radiusSm, ...mono, fontSize:10, letterSpacing:'0.05em', textTransform:'uppercase', cursor:'pointer', lineHeight:1 }}>
                  Doc
                </button>
                {canManage && (
                  <button onClick={()=>handleDuplica(o)} disabled={!!duplicandoId} title="Duplica offerta: crea una copia modificabile con le stesse voci" style={{ flexShrink:0, padding:'8px 10px', border:`1px solid ${T.borderMd}`, background:'transparent', color:T.ink, borderRadius:T.radiusSm, ...mono, fontSize:10, letterSpacing:'0.05em', textTransform:'uppercase', cursor:duplicandoId?'wait':'pointer', lineHeight:1, opacity:duplicandoId===o.id?0.5:1 }}>
                    <ProgressLabel busy={duplicandoId===o.id}>Duplica</ProgressLabel>
                  </button>
                )}
                {o.stato==='offerta' && canManage && <>
                  <button onClick={()=>openAccetta(o)} style={{ flex:1, minWidth:0, padding:'8px 6px', border:'none', background:T.green, color:'#fff', borderRadius:T.radiusSm, ...mono, fontSize:10, letterSpacing:'0.05em', textTransform:'uppercase', cursor:'pointer', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                    Accetta
                  </button>
                  <button onClick={()=>handleRifiuta(o)} style={{ flex:1, minWidth:0, padding:'8px 6px', border:`1px solid ${T.red}`, background:'transparent', color:T.red, borderRadius:T.radiusSm, ...mono, fontSize:10, letterSpacing:'0.05em', textTransform:'uppercase', cursor:'pointer', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                    Rifiuta
                  </button>
                </>}
                {o.stato==='accettata' && o.commessa_id && (
                  <button onClick={e => { e.stopPropagation(); navigate(`/commesse/${o.commessa_id}`); }} style={{ flex:1, minWidth:0, padding:'8px 6px', border:`1px solid ${T.navy}`, background:'transparent', color:T.navy, borderRadius:T.radiusSm, ...mono, fontSize:10, letterSpacing:'0.05em', textTransform:'uppercase', cursor:'pointer', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                    Vai a commessa
                  </button>
                )}
                {o.stato==='rifiutata' && canManage && (
                  <button onClick={()=>handleRipristina(o)} style={{ flex:1, minWidth:0, padding:'8px 6px', border:`1px solid ${T.borderMd}`, background:'transparent', color:T.muted, borderRadius:T.radiusSm, ...mono, fontSize:10, letterSpacing:'0.05em', textTransform:'uppercase', cursor:'pointer', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                    Ripristina
                  </button>
                )}
                {canManage && <button onClick={()=>handleElimina(o)} style={{ flexShrink:0, padding:'8px 10px', border:`1px solid ${T.border}`, background:'transparent', color:T.muted, borderRadius:T.radiusSm, ...mono, fontSize:10, cursor:'pointer', lineHeight:1 }}>
                  🗑
                </button>}
              </div>
            </div>
          );
        })}
      </div>

      {/* Pannello documento offerta */}
      {docOfferta && (
        <OffertaDocumentPanel
          offerta={docOfferta}
          studio={studio}
          canManage={canManage}
          onClose={()=>setDocOfferta(null)}
          onSaved={(agg)=>{ setOfferte(prev=>prev.map(x=>x.id===agg.id?agg:x)); setDocOfferta(agg); }}
        />
      )}

      {/* Pannello documento — modalità creazione nuova offerta */}
      {docCreateOpen && (
        <OffertaDocumentPanel
          mode="create"
          numeroIniziale={numeroProposto}
          studio={studio}
          progetti={progetti}
          globalContacts={globalContacts}
          serviceTemplates={serviceTemplates}
          teamMembers={teamMembers}
          onCreate={handleCreateFromDoc}
          onClose={()=>setDocCreateOpen(false)}
        />
      )}

      {/* Popup scelta tipo creazione */}
      {choiceOpen && (
        <div className="asm-modal-bg" style={{ position:'fixed', inset:0, zIndex:65, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div className="asm-modal-content" style={{ width:'100%', maxWidth:540, background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`1px solid ${T.glassBorder}`, boxShadow:T.shadowLg, borderRadius:T.radiusLg, padding:28 }}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:8 }}>
              <div style={{ fontSize:16, fontWeight:600, color:T.ink }}>Nuova offerta</div>
              <button onClick={()=>setChoiceOpen(false)} style={{ background:'none', border:'none', cursor:'pointer', color:T.muted, fontSize:20 }}>×</button>
            </div>
            <div style={{ ...mono, fontSize:10, color:T.muted, marginBottom:20 }}>Come vuoi procedere?</div>
            <div style={{ display:'grid', gridTemplateColumns:isMobile?'1fr':'1fr 1fr', gap:12 }}>
              {/* Opzione 1: crea dal documento */}
              <button onClick={()=>{ setChoiceOpen(false); setDocCreateOpen(true); }} className="asm-card"
                style={{ textAlign:'left', display:'flex', flexDirection:'column', gap:8, padding:'20px 20px', background:T.surface, border:`1px solid ${T.navy}`, borderRadius:T.radius, cursor:'pointer' }}>
                <div style={{ fontSize:22 }}>📄</div>
                <div style={{ fontSize:14, fontWeight:600, color:T.navy }}>Crea offerta</div>
                <div style={{ ...mono, fontSize:10, color:T.muted, lineHeight:1.6 }}>
                  Compila il documento completo (sezioni, prezzi, testi). Le sezioni diventano le voci dell'offerta e puoi generare PDF/Word.
                </div>
              </button>
              {/* Opzione 2: inserimento rapido */}
              <button onClick={()=>{ setChoiceOpen(false); setModalOpen(true); }} className="asm-card"
                style={{ textAlign:'left', display:'flex', flexDirection:'column', gap:8, padding:'20px 20px', background:T.surface, border:`1px solid ${T.border}`, borderRadius:T.radius, cursor:'pointer' }}>
                <div style={{ fontSize:22 }}>⚡</div>
                <div style={{ fontSize:14, fontWeight:600, color:T.ink }}>Inserisci offerta</div>
                <div style={{ ...mono, fontSize:10, color:T.muted, lineHeight:1.6 }}>
                  Inserimento rapido: nome, cliente, voci e prezzi a mano. Come oggi.
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Popup collega progetto (dopo creazione offerta da documento) */}
      {linkProg && (
        <div className="asm-modal-bg" style={{ position:'fixed', inset:0, zIndex:66, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div className="asm-modal-content" style={{ width:'100%', maxWidth:520, background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`1px solid ${T.glassBorder}`, boxShadow:T.shadowLg, borderRadius:T.radiusLg, padding:28, maxHeight:'90vh', overflowY:'auto' }}>
            <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', marginBottom:6 }}>
              <div>
                <div style={{ fontSize:16, fontWeight:600, color:T.ink }}>Collega un progetto</div>
                <div style={{ ...mono, fontSize:10, color:T.muted, marginTop:4 }}>Offerta creata. Vuoi collegarla a un progetto?</div>
              </div>
              <button onClick={()=>setLinkProg(null)} style={{ background:'none', border:'none', cursor:'pointer', color:T.muted, fontSize:20 }}>×</button>
            </div>

            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:10, margin:'16px 0' }}>
              <button onClick={()=>setLinkMode('esistente')} className="asm-card"
                style={{ textAlign:'left', padding:'16px', background:T.surface, border:`1px solid ${linkMode==='esistente'?T.navy:T.border}`, borderRadius:T.radius, cursor:'pointer' }}>
                <div style={{ fontSize:20 }}>🔗</div>
                <div style={{ fontSize:13, fontWeight:600, color:linkMode==='esistente'?T.navy:T.ink, marginTop:6 }}>Progetto esistente</div>
                <div style={{ ...mono, fontSize:9.5, color:T.muted, marginTop:4 }}>Collega a un progetto già presente.</div>
              </button>
              <button onClick={()=>setLinkMode('nuovo')} className="asm-card"
                style={{ textAlign:'left', padding:'16px', background:T.surface, border:`1px solid ${linkMode==='nuovo'?T.navy:T.border}`, borderRadius:T.radius, cursor:'pointer' }}>
                <div style={{ fontSize:20 }}>✨</div>
                <div style={{ fontSize:13, fontWeight:600, color:linkMode==='nuovo'?T.navy:T.ink, marginTop:6 }}>Nuovo progetto</div>
                <div style={{ ...mono, fontSize:9.5, color:T.muted, marginTop:4 }}>Crea un progetto precompilato dai dati offerta.</div>
              </button>
            </div>

            {linkMode==='esistente' && (
              <div style={{ marginBottom:8 }}>
                <label style={labelSt}>Progetto</label>
                <select value={linkForm.project_id} onChange={e=>setLinkForm(p=>({...p,project_id:e.target.value}))} style={{...inputSt,cursor:'pointer'}}>
                  <option value="">— Seleziona —</option>
                  {progetti.map(p=><option key={p.id} value={p.id}>{p.name} — {p.client}</option>)}
                </select>
              </div>
            )}

            {linkMode==='nuovo' && (
              <div style={{ display:'flex', flexDirection:'column', gap:12, padding:'16px', background:T.surface2, border:`1px solid ${T.border}`, borderRadius:T.radiusSm }}>
                <div>
                  <label style={labelSt}>Nome progetto *</label>
                  <input type="text" value={linkForm.nome} onChange={e=>setLinkForm(p=>({...p,nome:e.target.value}))} placeholder="Es. Ristrutturazione Villa Bianchi" style={inputSt}/>
                </div>
                <div>
                  <label style={labelSt}>Indirizzo</label>
                  <input type="text" value={linkForm.indirizzo} onChange={e=>setLinkForm(p=>({...p,indirizzo:e.target.value}))} placeholder="Via Roma 1, Milano" style={inputSt}/>
                </div>
                <div style={{ ...mono, fontSize:9.5, color:T.muted }}>Cliente: <b>{linkProg.cliente || '—'}</b></div>
                {serviceTemplates.length > 0 && (
                  <div>
                    <label style={labelSt}>Servizi</label>
                    <div style={{ border:`1px solid ${T.border}`, borderRadius: T.radiusSm, background:T.bg, padding:'8px 12px', maxHeight:130, overflowY:'auto', display:'flex', flexDirection:'column', gap:4 }}>
                      {serviceTemplates.map(s => {
                        const selected = (linkForm.servizi||[]).includes(s.service_name);
                        return (
                          <label key={s.id} style={{ display:'flex', alignItems:'center', gap:8, cursor:'pointer', padding:'4px 0' }}>
                            <input type="checkbox" checked={selected}
                              onChange={() => setLinkForm(p => ({ ...p, servizi: selected ? p.servizi.filter(x=>x!==s.service_name) : [...(p.servizi||[]), s.service_name] }))}
                              style={{ accentColor:T.navy, width:13, height:13 }}/>
                            <span style={{ fontSize:12, color:T.ink, fontFamily:"var(--font-ui)" }}>{s.service_name}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
                {teamMembers.length > 0 && (
                  <div>
                    <label style={labelSt}>Assegna a</label>
                    <div style={{ border:`1px solid ${T.border}`, borderRadius: T.radiusSm, background:T.bg, padding:'8px 12px', maxHeight:130, overflowY:'auto', display:'flex', flexDirection:'column', gap:4 }}>
                      {teamMembers.map(m => {
                        const selected = (linkForm.membri||[]).includes(m.id);
                        return (
                          <label key={m.id} style={{ display:'flex', alignItems:'center', gap:8, cursor:'pointer', padding:'4px 0' }}>
                            <input type="checkbox" checked={selected}
                              onChange={() => setLinkForm(p => ({ ...p, membri: selected ? p.membri.filter(x=>x!==m.id) : [...(p.membri||[]), m.id] }))}
                              style={{ accentColor:T.navy, width:13, height:13 }}/>
                            <span style={{ fontSize:12, color:T.ink, fontFamily:"var(--font-ui)" }}>{m.user_name || m.user_email}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div style={{ display:'flex', justifyContent:'flex-end', gap:10, marginTop:20, paddingTop:16, borderTop:`0.5px solid ${T.border}` }}>
              <button onClick={()=>setLinkProg(null)} style={{ border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background:'transparent', color:T.ink, ...mono, fontSize:11, letterSpacing:'0.08em', textTransform:'uppercase', padding:'8px 20px', cursor:'pointer' }}>Salta</button>
              <button onClick={collegaProgetto} disabled={!linkMode || linkSaving} style={{ background:T.navy, border:'none', color:'#EEF1F6', ...mono, fontSize:11, letterSpacing:'0.08em', textTransform:'uppercase', padding:'8px 20px', cursor:(!linkMode||linkSaving)?'not-allowed':'pointer', opacity:(!linkMode||linkSaving)?0.5:1 }}>
                <ProgressLabel busy={linkSaving} busyLabel="Collego">Collega progetto</ProgressLabel>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal nuova offerta */}
      {modalOpen && (
        <div className="asm-modal-bg" style={{ position:'fixed', inset:0, zIndex:60, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div className="asm-modal-content" style={{ width:'100%', maxWidth:560, background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`1px solid ${T.glassBorder}`, boxShadow:T.shadowLg, borderRadius:T.radiusLg, padding:28, maxHeight:'90vh', overflowY:'auto' }}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:24 }}>
              <div style={{ fontSize:16, fontWeight:600, color:T.ink }}>Nuova offerta</div>
              <button onClick={()=>setModalOpen(false)} style={{ background:'none', border:'none', cursor:'pointer', color:T.muted, fontSize:20 }}>×</button>
            </div>

            <form onSubmit={handleSave} style={{ display:'flex', flexDirection:'column', gap:16 }}>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:16 }}>
                <div>
                  <label style={labelSt}>N° Offerta</label>
                  <input type="text" value={form.numero_offerta} onChange={e=>setForm(p=>({...p,numero_offerta:e.target.value}))} placeholder="OFF.001" style={inputSt}/>
                </div>
                <div>
                  <label style={labelSt}>Data offerta</label>
                  <input type="date" value={form.data_offerta} onChange={e=>setForm(p=>({...p,data_offerta:e.target.value}))} style={inputSt}/>
                </div>
                <div style={{ gridColumn:'span 2' }}>
                  <label style={labelSt}>Nome offerta *</label>
                  <input type="text" value={form.nome_offerta} onChange={e=>setForm(p=>({...p,nome_offerta:e.target.value}))} required autoFocus placeholder="Es. Ristrutturazione appartamento" style={inputSt}/>
                </div>
                <div style={{ gridColumn:'span 2', position:'relative' }}>
                  <label style={labelSt}>Cliente *</label>
                  <input type="text" value={form.cliente} autoComplete="off" required style={inputSt}
                    onChange={e => {
                      const val = e.target.value;
                      setForm(p=>({...p, cliente: val}));
                      const q = val.trim().toLowerCase();
                      setClientSuggestions(q.length >= 2
                        ? globalContacts.filter(c=>(c.full_name||'').toLowerCase().includes(q)).slice(0,8)
                        : []);
                    }}
                    onBlur={() => setTimeout(()=>setClientSuggestions([]), 150)}
                  />
                  {clientSuggestions.length > 0 && (
                    <div className="asm-menu asm-menu-t" style={{ position:'absolute', left:0, right:0, top:'100%', background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`1px solid ${T.glassBorder}`, borderRadius:12, boxShadow:T.shadowMd, zIndex:50, maxHeight:200, overflowY:'auto' }}>
                      {clientSuggestions.map(c => (
                        <button key={c.id} type="button" onMouseDown={() => { setForm(p=>({...p,cliente:c.full_name})); setClientSuggestions([]); }}
                          style={{ display:'block', width:'100%', padding:'10px 12px', textAlign:'left', background:'none', border:'none', cursor:'pointer', fontSize:13, color:T.ink, fontFamily:"var(--font-ui)" }}>
                          {c.full_name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div style={{ gridColumn:'span 2' }}>
                  <label style={labelSt}>Progetto</label>
                  <select value={form.project_id} onChange={e=>setForm(p=>({...p,project_id:e.target.value}))} style={{...inputSt,cursor:'pointer'}}>
                    <option value="">— Nessun progetto —</option>
                    {progetti.map(p=><option key={p.id} value={p.id}>{p.name} — {p.client}</option>)}
                  </select>
                </div>
                {/* Toggle crea progetto */}
                <div style={{ gridColumn:'span 2', display:'flex', alignItems:'center', gap:10 }}>
                  <Toggle size="sm" id="creaProgetto" checked={form.creaProgetto||false}
                    onChange={v=>setForm(p=>({...p,creaProgetto:v, project_id:''}))}/>
                  <label htmlFor="creaProgetto" style={{ ...mono, fontSize:11, color:T.ink, cursor:'pointer' }}>
                    Crea nuovo progetto per questa offerta
                  </label>
                </div>
                {form.creaProgetto && (
                  <div style={{ gridColumn:'span 2', display:'flex', flexDirection:'column', gap:10, padding:'16px', background:T.surface2, border:`1px solid ${T.border}` }}>
                    <div style={{ ...mono, fontSize:10, letterSpacing:'0.2em', textTransform:'uppercase', color:T.muted, marginBottom:4 }}>Nuovo progetto</div>
                    <div>
                      <label style={labelSt}>Nome progetto *</label>
                      <input type="text" value={form.nuovoProgettoNome||''} onChange={e=>setForm(p=>({...p,nuovoProgettoNome:e.target.value}))} placeholder="Es. Ristrutturazione Villa Bianchi" style={inputSt}/>
                    </div>
                    <div>
                      <label style={labelSt}>Indirizzo</label>
                      <input type="text" value={form.nuovoProgettoIndirizzo||''} onChange={e=>setForm(p=>({...p,nuovoProgettoIndirizzo:e.target.value}))} placeholder="Via Roma 1, Milano" style={inputSt}/>
                    </div>
                    {serviceTemplates.length > 0 && (
                      <div>
                        <label style={labelSt}>Servizi</label>
                        <div style={{ border:`1px solid ${T.border}`, borderRadius: T.radiusSm, background:T.bg, padding:'8px 12px', maxHeight:140, overflowY:'auto', display:'flex', flexDirection:'column', gap:4 }}>
                          {serviceTemplates.map(s => {
                            const selected = (form.nuovoProgettoServizi||[]).includes(s.service_name);
                            return (
                              <label key={s.id} style={{ display:'flex', alignItems:'center', gap:8, cursor:'pointer', padding:'4px 0' }}>
                                <input type="checkbox" checked={selected}
                                  onChange={() => setForm(p => {
                                    const list = p.nuovoProgettoServizi || [];
                                    return { ...p, nuovoProgettoServizi: selected ? list.filter(x=>x!==s.service_name) : [...list, s.service_name] };
                                  })}
                                  style={{ accentColor:T.navy, width:13, height:13 }}/>
                                <span style={{ fontSize:12, color:T.ink, fontFamily:"var(--font-ui)" }}>{s.service_name}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    {teamMembers.length > 0 && (
                      <div>
                        <label style={labelSt}>Assegna a</label>
                        <div style={{ border:`1px solid ${T.border}`, borderRadius: T.radiusSm, background:T.bg, padding:'8px 12px', maxHeight:140, overflowY:'auto', display:'flex', flexDirection:'column', gap:4 }}>
                          {teamMembers.map(m => {
                            const selected = (form.nuovoProgettoMembri||[]).includes(m.id);
                            return (
                              <label key={m.id} style={{ display:'flex', alignItems:'center', gap:8, cursor:'pointer', padding:'4px 0' }}>
                                <input type="checkbox" checked={selected}
                                  onChange={() => setForm(p => {
                                    const list = p.nuovoProgettoMembri || [];
                                    return { ...p, nuovoProgettoMembri: selected ? list.filter(x=>x!==m.id) : [...list, m.id] };
                                  })}
                                  style={{ accentColor:T.navy, width:13, height:13 }}/>
                                <span style={{ fontSize:12, color:T.ink, fontFamily:"var(--font-ui)" }}>{m.user_name || m.user_email}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                <div style={{ gridColumn:'span 2' }}>
                  <label style={labelSt}>Voci offerta</label>
                  {/* Carica preset se voci è vuoto e si apre il modal */}
                  <div style={{ border:`1px solid ${T.border}`, borderRadius:T.radiusSm, overflow:'hidden', marginBottom:8 }}>
                    {(form.voci||[]).map((v,i) => (
                      <div key={v.id||i} style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 10px', borderBottom:i<(form.voci||[]).length-1?`0.5px solid ${T.border}`:'none', background:v.attiva?'transparent':T.surface2 }}>
                        <input type="checkbox" checked={v.attiva} onChange={()=>setForm(p=>({...p,voci:p.voci.map((x,j)=>j===i?{...x,attiva:!x.attiva}:x)}))} style={{accentColor:T.navy,width:13,height:13,flexShrink:0}}/>
                        <input type="text" value={v.nome} onChange={e=>{const val=e.target.value;setForm(p=>({...p,voci:p.voci.map((x,j)=>j===i?{...x,nome:val}:x)}));}} style={{...inputSt,flex:1,padding:'4px 8px',fontSize:12,opacity:v.attiva?1:0.5}}/>
                        <input type="number" value={v.prezzo} onChange={e=>{const val=e.target.value;setForm(p=>({...p,voci:p.voci.map((x,j)=>j===i?{...x,prezzo:val}:x)}));}} style={{...inputSt,width:110,padding:'4px 8px',fontSize:12,textAlign:'right',opacity:v.attiva?1:0.5}} placeholder="€"/>
                        <button type="button" onClick={()=>setForm(p=>({...p,voci:p.voci.filter((_,j)=>j!==i)}))} style={{background:'none',border:'none',cursor:'pointer',color:T.red,fontSize:14,lineHeight:1,flexShrink:0,padding:'0 4px'}}>×</button>
                      </div>
                    ))}
                    {(form.voci||[]).length===0 && (
                      <div style={{padding:'16px',textAlign:'center',fontFamily:"var(--font-label)",fontSize:10,color:T.muted}}>Nessuna voce — aggiungi dal preset o crea una riga</div>
                    )}
                  </div>
                  {/* Preset template */}
                  {vociTemplates.length>0 && (
                    <div style={{marginBottom:8,display:'flex',flexWrap:'wrap',gap:4}}>
                      {vociTemplates.filter(t=>!(form.voci||[]).some(v=>v.templateId===t.id)).map(t=>(
                        <button type="button" key={t.id} onClick={()=>setForm(p=>({...p,voci:[...(p.voci||[]),{id:`t${t.id}${Date.now()}`,templateId:t.id,nome:t.nome,prezzo:Number(t.prezzo_default)||0,attiva:true}]}))}
                          style={{border:`0.5px solid ${T.borderMd}`,borderRadius:T.radiusSm,background:T.bg,color:T.ink,fontFamily:"var(--font-label)",fontSize:10,padding:'4px 10px',cursor:'pointer'}}>
                          + {t.nome}
                        </button>
                      ))}
                    </div>
                  )}
                  <button type="button" onClick={()=>setForm(p=>({...p,voci:[...(p.voci||[]),{id:`c${Date.now()}`,nome:'',prezzo:'',attiva:true}]}))}
                    style={{border:`0.5px solid ${T.borderMd}`,borderRadius:T.radiusSm,background:'transparent',color:T.muted,fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.06em',padding:'6px 12px',cursor:'pointer'}}>
                    + Aggiungi riga
                  </button>
                  {/* Sconto + Totale */}
                  {(form.voci||[]).length>0 && (() => {
                    const lordo = (form.voci||[]).filter(v=>v.attiva!==false).reduce((s,v)=>s+Number(v.prezzo||0),0);
                    const sc = Number(form.sconto)||0;
                    const scF = Number(form.sconto_fisso)||0;
                    const dopoPerc = sc > 0 ? lordo * (1 - sc/100) : lordo;
                    const netto = Math.max(0, dopoPerc - scF);
                    const totaleSc = lordo - netto;
                    return (
                      <div style={{marginTop:10,paddingTop:8,borderTop:`0.5px solid ${T.border}`}}>
                        {/* Riga sconto % */}
                        <div style={{display:'flex',alignItems:'center',justifyContent:'flex-end',gap:10,marginBottom:6}}>
                          <span style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted}}>SCONTO %</span>
                          <div style={{display:'flex',alignItems:'center',gap:4}}>
                            <input type="number" min={0} max={100} step={0.1} value={form.sconto} onChange={e=>setForm(p=>({...p,sconto:e.target.value}))}
                              placeholder="0" style={{...inputSt,width:70,padding:'4px 8px',fontSize:12,textAlign:'right'}}/>
                            <span style={{fontFamily:"var(--font-label)",fontSize:12,color:T.muted}}>%</span>
                          </div>
                        </div>
                        {/* Riga sconto fisso € */}
                        <div style={{display:'flex',alignItems:'center',justifyContent:'flex-end',gap:10,marginBottom:8}}>
                          <span style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted}}>SCONTO €</span>
                          <div style={{display:'flex',alignItems:'center',gap:4}}>
                            <input type="number" min={0} step={0.01} value={form.sconto_fisso} onChange={e=>setForm(p=>({...p,sconto_fisso:e.target.value}))}
                              placeholder="0" style={{...inputSt,width:90,padding:'4px 8px',fontSize:12,textAlign:'right'}}/>
                            <span style={{fontFamily:"var(--font-label)",fontSize:12,color:T.muted}}>€</span>
                          </div>
                        </div>
                        {totaleSc > 0 && (
                          <div style={{display:'flex',justifyContent:'flex-end',alignItems:'center',gap:12,marginBottom:6}}>
                            <span style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted}}>TOTALE SCONTI</span>
                            <span style={{fontFamily:"var(--font-label)",fontSize:12,color:T.red}}>−{currency(totaleSc)}</span>
                          </div>
                        )}
                        {/* Totale */}
                        <div style={{display:'flex',justifyContent:'flex-end',alignItems:'center',gap:12}}>
                          <span style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted}}>TOTALE OFFERTA</span>
                          <span style={{fontFamily:"var(--font-label)",fontSize:16,fontWeight:700,color:T.navy}}>{currency(netto)}</span>
                        </div>
                      </div>
                    );
                  })()}
                </div>
                <div style={{ gridColumn:'span 2' }}>
                  <label style={labelSt}>Note</label>
                  <input type="text" value={form.note} onChange={e=>setForm(p=>({...p,note:e.target.value}))} placeholder="Note aggiuntive..." style={inputSt}/>
                </div>
              </div>

              {formError && <div style={{ ...mono, fontSize:11, color:T.red }}>{formError}</div>}

              <div style={{ display:'flex', justifyContent:'flex-end', gap:10, paddingTop:16, borderTop:`0.5px solid ${T.border}` }}>
                <button type="button" onClick={()=>setModalOpen(false)} style={{ border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background:'transparent', color:T.ink, ...mono, fontSize:11, letterSpacing:'0.08em', textTransform:'uppercase', padding:'8px 20px', cursor:'pointer' }}>Annulla</button>
                <button type="submit" disabled={saving} style={{ background:T.navy, border:'none', color:'#EEF1F6', ...mono, fontSize:11, letterSpacing:'0.08em', textTransform:'uppercase', padding:'8px 20px', cursor:saving?'not-allowed':'pointer', opacity:saving?0.6:1 }}>
                  <ProgressLabel busy={saving} busyLabel="Salvataggio">Crea offerta</ProgressLabel>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal allineamento valore */}
      {allineaModal && accettaForm && offertaOriginale && (
        <div className="asm-modal-bg" style={{ position:'fixed', inset:0, zIndex:80, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div className="asm-modal-content" style={{ background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`1px solid ${T.glassBorder}`, boxShadow:T.shadowLg, borderRadius:T.radiusLg, padding:'28px 28px 24px', maxWidth:420, width:'100%' }}>
            <div style={{ fontSize:15, fontWeight:600, color:T.ink, marginBottom:8 }}>
              Aggiornare anche l'offerta?
            </div>
            <div style={{ ...mono, fontSize:10, color:T.muted, marginBottom:20, lineHeight:1.7 }}>
              Hai modificato il valore rispetto all'offerta originale.<br/>
              Vuoi allineare anche il valore dell'offerta a quello della commessa?
            </div>
            <div style={{ background:T.bg, border:`1px solid ${T.border}`, borderRadius: T.radiusSm, padding:'12px 16px', marginBottom:20, display:'flex', gap:20 }}>
              <div>
                <div style={{ ...mono, fontSize:10, color:T.muted, marginBottom:4, letterSpacing:'0.15em', textTransform:'uppercase' }}>Valore offerta originale</div>
                <div style={{ fontSize:16, fontWeight:600, color:T.muted }}>
                  {currency(offertaOriginale.importo_offerta_base)}
                </div>
              </div>
              <div style={{ borderLeft:`0.5px solid ${T.border}`, paddingLeft:20 }}>
                <div style={{ ...mono, fontSize:10, color:T.muted, marginBottom:4, letterSpacing:'0.15em', textTransform:'uppercase' }}>Nuovo valore commessa</div>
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
                style={{ flex:1, background:T.navy, color:T.bg, border:'none', ...mono, fontSize:11, letterSpacing:'0.08em', textTransform:'uppercase', padding:'10px 0', cursor:'pointer', opacity:saving?0.6:1 }}>
                <ProgressLabel busy={saving} busyLabel="Creazione">Sì, aggiorna offerta</ProgressLabel>
              </button>
              <button onClick={() => _doCreaNcommessa(false)} disabled={saving}
                style={{ flex:1, background:'transparent', color:T.ink, border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, ...mono, fontSize:11, letterSpacing:'0.08em', textTransform:'uppercase', padding:'10px 0', cursor:'pointer', opacity:saving?0.6:1 }}>
                No, mantieni offerta
              </button>
            </div>
            <button onClick={() => { setAllineaModal(false); setAccettaModal(true); }} disabled={saving}
              style={{ marginTop:12, background:'none', border:'none', color:T.muted, ...mono, fontSize:10, cursor:'pointer', width:'100%', textAlign:'center' }}>
              ← Torna a modifica
            </button>
          </div>
        </div>
      )}

      {/* Modal accettazione */}
      {accettaModal && accettaForm && (
        <div className="asm-modal-bg" style={{ position:'fixed', inset:0, zIndex:70, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div className="asm-modal-content" style={{ width:'100%', maxWidth:480, background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`1px solid ${T.glassBorder}`, boxShadow:T.shadowLg, borderRadius:T.radiusLg, display:'flex', flexDirection:'column', maxHeight:'90vh', overflow:'hidden' }}>
            {/* Header fisso */}
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'24px 28px 16px', borderBottom:`0.5px solid ${T.border}`, flexShrink:0 }}>
              <div>
                <div style={{ fontSize:16, fontWeight:600, color:T.ink }}>Accetta offerta</div>
                <div style={{ ...mono, fontSize:10, color:T.muted, marginTop:2 }}>Verifica i dati prima di creare la commessa</div>
              </div>
              <button onClick={()=>setAccettaModal(false)} style={{ background:'none', border:'none', cursor:'pointer', color:T.muted, fontSize:20 }}>×</button>
            </div>
            {/* Corpo scrollabile */}
            <div style={{ display:'flex', flexDirection:'column', gap:12, overflowY:'auto', padding:'20px 28px', flex:1 }}>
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
                    <div style={{ padding:'12px', background:T.surface2, border:`1px solid ${T.border}`, display:'flex', flexDirection:'column', gap:10 }}>
                      <div>
                        <label style={labelSt}>Nome progetto *</label>
                        <input type="text" value={accettaForm.nuovoProgettoNome||''} onChange={e=>setAccettaForm(p=>({...p,nuovoProgettoNome:e.target.value}))} placeholder="Es. Ristrutturazione Villa Bianchi" style={inputSt}/>
                      </div>
                      {teamMembers.length > 0 && (
                        <div>
                          <label style={labelSt}>Assegna a</label>
                          <div style={{ border:`1px solid ${T.border}`, borderRadius: T.radiusSm, background:T.bg, padding:'8px 12px', maxHeight:140, overflowY:'auto', display:'flex', flexDirection:'column', gap:4 }}>
                            {teamMembers.map(m => {
                              const selected = (accettaForm.nuovoProgettoMembri||[]).includes(m.id);
                              return (
                                <label key={m.id} style={{ display:'flex', alignItems:'center', gap:8, cursor:'pointer', padding:'4px 0' }}>
                                  <input type="checkbox" checked={selected}
                                    onChange={() => setAccettaForm(p => {
                                      const list = p.nuovoProgettoMembri || [];
                                      return { ...p, nuovoProgettoMembri: selected ? list.filter(x=>x!==m.id) : [...list, m.id] };
                                    })}
                                    style={{ accentColor:T.navy, width:13, height:13 }}/>
                                  <span style={{ fontSize:12, color:T.ink, fontFamily:"var(--font-ui)" }}>{m.user_name || m.user_email}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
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
                    <div key={v.id||i} style={{display:'flex',alignItems:'center',gap:8,padding:'8px 10px',borderBottom:i<(accettaForm.voci||[]).length-1?`0.5px solid ${T.border}`:'none',background:v.attiva?'transparent':T.surface2}}>
                      <input type="checkbox" checked={v.attiva} onChange={()=>setAccettaForm(p=>({...p,voci:p.voci.map((x,j)=>j===i?{...x,attiva:!x.attiva}:x)}))} style={{accentColor:T.navy,width:13,height:13,flexShrink:0}}/>
                      <span style={{flex:1,fontSize:12,color:v.attiva?T.ink:T.muted,fontFamily:"var(--font-ui)",opacity:v.attiva?1:0.5}}>{v.nome}</span>
                      <input type="number" value={v.prezzo} onChange={e=>{const val=e.target.value;setAccettaForm(p=>({...p,voci:p.voci.map((x,j)=>j===i?{...x,prezzo:val}:x)}));}} style={{...inputSt,width:110,padding:'4px 8px',fontSize:12,textAlign:'right',opacity:v.attiva?1:0.5}} placeholder="€"/>
                    </div>
                  ))}
                </div>
                {/* Sconto + totale */}
                {(() => {
                  const lordo = (accettaForm.voci||[]).filter(v=>v.attiva!==false).reduce((s,v)=>s+Number(v.prezzo||0),0);
                  const sc = Number(accettaForm.sconto)||0;
                  const scF = Number(accettaForm.sconto_fisso)||0;
                  const dopoPerc = sc > 0 ? lordo * (1 - sc/100) : lordo;
                  const netto = Math.max(0, dopoPerc - scF);
                  const totaleSc = lordo - netto;
                  return (
                    <div style={{paddingTop:8}}>
                      <div style={{display:'flex',alignItems:'center',justifyContent:'flex-end',gap:10,marginBottom:6}}>
                        <span style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted}}>SCONTO %</span>
                        <div style={{display:'flex',alignItems:'center',gap:4}}>
                          <input type="number" min={0} max={100} step={0.1} value={accettaForm.sconto||''} onChange={e=>setAccettaForm(p=>({...p,sconto:e.target.value}))}
                            placeholder="0" style={{...inputSt,width:70,padding:'4px 8px',fontSize:12,textAlign:'right'}}/>
                          <span style={{fontFamily:"var(--font-label)",fontSize:12,color:T.muted}}>%</span>
                        </div>
                      </div>
                      <div style={{display:'flex',alignItems:'center',justifyContent:'flex-end',gap:10,marginBottom:8}}>
                        <span style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted}}>SCONTO €</span>
                        <div style={{display:'flex',alignItems:'center',gap:4}}>
                          <input type="number" min={0} step={0.01} value={accettaForm.sconto_fisso||''} onChange={e=>setAccettaForm(p=>({...p,sconto_fisso:e.target.value}))}
                            placeholder="0" style={{...inputSt,width:90,padding:'4px 8px',fontSize:12,textAlign:'right'}}/>
                          <span style={{fontFamily:"var(--font-label)",fontSize:12,color:T.muted}}>€</span>
                        </div>
                      </div>
                      {totaleSc > 0 && (
                        <div style={{display:'flex',justifyContent:'flex-end',alignItems:'center',gap:12,marginBottom:6}}>
                          <span style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted}}>TOTALE SCONTI</span>
                          <span style={{fontFamily:"var(--font-label)",fontSize:12,color:T.red}}>−{currency(totaleSc)}</span>
                        </div>
                      )}
                      <div style={{display:'flex',justifyContent:'flex-end',alignItems:'center',gap:12}}>
                        <span style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted}}>TOTALE COMMESSA</span>
                        <span style={{fontFamily:"var(--font-label)",fontSize:16,fontWeight:700,color:T.navy}}>{currency(netto)}</span>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
            {/* Footer fisso */}
            <div style={{ display:'flex', justifyContent:'flex-end', gap:10, padding:'16px 28px', borderTop:`0.5px solid ${T.border}`, flexShrink:0 }}>
              <button onClick={()=>setAccettaModal(false)} style={{ border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background:'transparent', color:T.ink, ...mono, fontSize:11, letterSpacing:'0.08em', textTransform:'uppercase', padding:'8px 20px', cursor:'pointer' }}>Annulla</button>
              <button onClick={handleConfermaAccetta} disabled={saving} style={{ background:T.green, border:'none', color:'#fff', ...mono, fontSize:11, letterSpacing:'0.08em', textTransform:'uppercase', padding:'8px 20px', cursor:'pointer', opacity:saving?0.6:1 }}>
                <ProgressLabel busy={saving} busyLabel="Creazione">Crea commessa →</ProgressLabel>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
