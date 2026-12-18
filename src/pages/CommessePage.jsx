import { useEffect, useMemo, useRef, useState } from "react";
import GlidePills from "../components/GlidePills";
import SlidingTabs from "../components/SlidingTabs";
import { FormRow, FormGroup, inputPiatto } from "../components/FormRows";
import HoldButton from "../components/HoldButton";
import Toggle from "../components/Toggle";
import ProgressLabel from "../components/ProgressLabel";
import { useNavigate } from "react-router-dom";
import { usePageTitleOnMount } from "../hooks/usePageTitle";
import { usePermissions } from "../hooks/usePermissions";
import { usePlan } from "../hooks/usePlan";
import { useStudio } from "../hooks/useStudio";
import { supabase } from "../lib/supabase";
import { calcolaIncassato } from "../lib/utils";
import { useTheme } from '../contexts/ThemeContext';
import { useIsMobile } from "../hooks/useIsMobile";
import { useEscKey } from "../hooks/useEscKey";
import { useToast } from "../contexts/ToastContext";
import { conferma } from "../lib/conferma";

function currency(v) {
  return new Intl.NumberFormat("it-IT",{style:"currency",currency:"EUR",maximumFractionDigits:2}).format(Number(v)||0);
}

// ── UI PRIMITIVI ─────────────────────────────────────────────────
function BtnPrimary({ children, onClick, disabled, type="button", style={} }) {
  const { T } = useTheme();
  return (
    <button type={type} onClick={onClick} disabled={disabled} className="asm-btn" style={{
      background:T.navy,color:T.bg,border:'none',
      fontFamily:"var(--font-label)",fontSize:11,letterSpacing:'0.08em',textTransform:'uppercase',
      padding:'8px 20px',cursor:disabled?'not-allowed':'pointer',opacity:disabled?0.6:1,borderRadius:T.radiusSm,...style,
    }}>{children}</button>
  );
}
function BtnGhost({ children, onClick, disabled, danger, style={} }) {
  const { T } = useTheme();
  return (
    <button type="button" onClick={onClick} disabled={disabled} style={{
      background:'transparent',border:`0.5px solid ${danger?T.red:T.borderMd}`, borderRadius: T.radiusSm,color:danger?T.red:T.ink,
      fontFamily:"var(--font-label)",fontSize:11,letterSpacing:'0.08em',textTransform:'uppercase',
      padding:'8px 20px',cursor:disabled?'not-allowed':'pointer',opacity:disabled?0.5:1,...style,
    }}>{children}</button>
  );
}
function FieldLabel({ children }) {
  const { T } = useTheme();
  return <div style={{fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.2em',textTransform:'uppercase',color:T.muted,marginBottom:6}}>{children}</div>;
}
function Input({ value, onChange, type="text", placeholder, required, style={} }) {
  const { T } = useTheme();
  const [focus, setFocus] = useState(false);
  return (
    <input type={type} value={value} onChange={onChange} placeholder={placeholder} required={required}
      onFocus={()=>setFocus(true)} onBlur={()=>setFocus(false)}
      style={{width:'100%',padding:'8px 12px',boxSizing:'border-box',border:`0.5px solid ${focus?T.navy:T.border}`,background:T.surface,color:T.ink,fontSize:13,fontFamily:"var(--font-ui)",outline:'none',borderRadius:T.radiusSm,...style}}/>
  );
}
function Divider() {
  const { T } = useTheme();
  return <div style={{height:'0.5px',background:T.border,margin:'16px 0'}}/>;
}
function ScrollBox({ children, maxHeight=150 }) {
  const { T } = useTheme();
  return <div style={{border:`1px solid ${T.border}`, borderRadius: T.radiusSm,background:T.bg,padding:'8px 12px',maxHeight,overflowY:'auto'}}>{children}</div>;
}
function CheckRow({ checked, onChange, label }) {
  const { T } = useTheme();
  return (
    <label style={{display:'flex',alignItems:'center',gap:8,padding:'6px 0',cursor:'pointer'}}>
      <Toggle size="sm" checked={checked} onChange={__on => onChange({ target: { checked: __on } })} />
      <span style={{fontSize:12,color:T.ink,fontFamily:"var(--font-ui)"}}>{label}</span>
    </label>
  );
}

// ── COMMESSA CARD ─────────────────────────────────────────────────
function CommessaRiga({ commessa, incassato, onClick, onArchive, onDelete, first }) {
  const { T } = useTheme();
  const isMobile = useIsMobile();
  const base=Number(commessa.importo_offerta_base)||0, pagato=incassato||0, residuo=Math.max(0, base-pagato);
  const pct=base>0?Math.min(100,Math.round((pagato/base)*100)):0;
  const saldata = base > 0 && residuo <= 0;
  const [menuOpen,setMenuOpen]=useState(false);
  const data = commessa.data_commessa ? new Date(commessa.data_commessa).toLocaleDateString('it-IT',{day:'numeric',month:'short',year:'numeric'}) : null;
  const barra = (
    <div style={{minWidth:0}}>
      <div style={{height:6,borderRadius:99,background:T.border,overflow:'hidden'}}>
        <div style={{height:'100%',borderRadius:99,background:saldata?T.green:T.navy,width:`${pct}%`,transition:'width 0.4s'}}/>
      </div>
      <div style={{fontSize:12,color:T.muted,marginTop:6,whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>
        <b style={{color:T.ink,fontWeight:600}}>{pct}%</b> · {currency(pagato)} di {currency(base)}
      </div>
    </div>
  );
  const residuoEl = saldata
    ? <span style={{fontSize:12,fontWeight:600,color:T.green,background:`color-mix(in srgb, ${T.green} 12%, transparent)`,borderRadius:99,padding:'3px 10px',whiteSpace:'nowrap'}}>Saldata</span>
    : <div style={{textAlign:'right'}}>
        <div style={{fontSize:16,fontWeight:650,letterSpacing:'-0.01em',color:T.ink,whiteSpace:'nowrap'}}>{currency(residuo)}</div>
        <div style={{fontSize:12,color:T.muted,marginTop:2}}>da incassare</div>
      </div>;
  const menu = (
    <div style={{position:'relative'}} onClick={e=>e.stopPropagation()}>
      <button aria-label="Altre azioni" onClick={()=>setMenuOpen(p=>!p)}
        style={{width:32,height:32,borderRadius:99,border:'none',background:menuOpen?T.navyLight:'transparent',color:T.muted,cursor:'pointer',fontSize:16,lineHeight:1}}>···</button>
      {menuOpen&&(<>
        <div onClick={()=>setMenuOpen(false)} style={{position:'fixed',inset:0,zIndex:29}}/>
        <div className="asm-menu" style={{position:'absolute',right:0,top:'calc(100% + 4px)',zIndex:30,background:T.glassBg,backdropFilter:T.blur,WebkitBackdropFilter:T.blur,border:`1px solid ${T.glassBorder}`,width:170,boxShadow:T.shadowMd,borderRadius:14,padding:4}}>
          <button onClick={async()=>{setMenuOpen(false);if(!(await conferma('Archiviare questa commessa?', { tieni: false })))return;await onArchive(commessa.id);}} style={{display:'block',width:'100%',padding:'9px 12px',background:'none',border:'none',borderRadius:10,cursor:'pointer',color:T.ink,fontFamily:"var(--font-ui)",fontSize:14,textAlign:'left'}}>Archivia</button>
          <button onClick={async()=>{setMenuOpen(false);if(!(await conferma('Eliminare questa commessa? Verrà spostata nel cestino.')))return;await onDelete(commessa.id);}} style={{display:'block',width:'100%',padding:'9px 12px',background:'none',border:'none',borderRadius:10,cursor:'pointer',color:T.red,fontFamily:"var(--font-ui)",fontSize:14,textAlign:'left'}}>Elimina</button>
        </div>
      </>)}
    </div>
  );
  const titolo = (
    <div style={{minWidth:0}}>
      <div style={{fontSize:15,fontWeight:600,color:T.ink,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{commessa.nome_commessa||"Commessa senza nome"}</div>
      <div style={{fontSize:13,color:T.muted,marginTop:3,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>
        {commessa.numero_offerta && <span style={{fontFamily:"var(--font-label)",fontSize:11}}>{commessa.numero_offerta}</span>}
        {commessa.cliente && `${commessa.numero_offerta?' · ':''}${commessa.cliente}`}
        {data && ` · ${data}`}
      </div>
    </div>
  );
  const rowBase = {cursor:'pointer',borderTop:first?'none':`0.5px solid ${T.border}`,position:'relative'};
  if (isMobile) return (
    <div className="glass-row" role="button" tabIndex={0} onClick={onClick} style={{...rowBase,padding:'14px 16px',display:'flex',flexDirection:'column',gap:10}}>
      <div style={{display:'flex',alignItems:'flex-start',gap:10}}><div style={{flex:1,minWidth:0}}>{titolo}</div>{residuoEl}</div>
      <div style={{display:'flex',alignItems:'center',gap:8}}><div style={{flex:1,minWidth:0}}>{barra}</div>{menu}</div>
    </div>
  );
  return (
    <div className="glass-row" role="button" tabIndex={0} onClick={onClick} onKeyDown={e=>{if(e.key==='Enter')onClick();}}
      style={{...rowBase,display:'grid',gridTemplateColumns:'minmax(0,1fr) minmax(150px,210px) 130px 32px',alignItems:'center',columnGap:20,padding:'12px 16px'}}>
      {titolo}{barra}<div style={{display:'flex',justifyContent:'flex-end'}}>{residuoEl}</div>{menu}
    </div>
  );
}

// ── MAIN ─────────────────────────────────────────────────────────
export default function CommessePage() {
  const { T, isDark } = useTheme();
  const showToast = useToast();
  usePageTitleOnMount("Commesse");
  const navigate = useNavigate();
  const { studioId, studioLoading, teamMember } = useStudio();
  const permissions = usePermissions();
  const { plan, canAddCommessa } = usePlan();

  const [commesse, setCommesse]         = useState([]);
  const [commesseTutte, setCommesseTutte] = useState([]);
  const [incassatoMap, setIncassatoMap] = useState({});
  const [annoFiltro, setAnnoFiltro]     = useState(new Date().getFullYear());
  const [searchQuery, setSearchQuery]   = useState("");
  const [filtroSaldo, setFiltroSaldo]   = useState("tutte");
  const isMobile = useIsMobile();
  const [loading, setLoading]           = useState(true);
  const [error, setError]               = useState("");

  // Modal state
  const [modalOpen, setModalOpen]       = useState(false);
  useEscKey(() => setModalOpen(false), modalOpen);
  const [step, setStep]                 = useState(1); // 1=commessa, 2=progetto
  const [saving, setSaving]             = useState(false);
  const [formError, setFormError]       = useState("");

  // Step 1 — dati commessa
  const [clientInput, setClientInput]   = useState("");
  const [clientSugg, setClientSugg]     = useState([]);
  const [globalContacts, setGlobalContacts] = useState([]);
  const [formData, setFormData]         = useState({
    numero_offerta:"", nome_commessa:"", data_commessa:"", importo_offerta_base:"", note_amministrative:"",
  });

  // Step 2 — progetto
  const [projectMode, setProjectMode]   = useState("none"); // "none" | "existing" | "new"
  const [freeProjects, setFreeProjects] = useState([]); // senza commessa
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [serviceTemplates, setServiceTemplates]   = useState([]);
  const [teamMembers, setTeamMembers]   = useState([]);
  const [deleteModal, setDeleteModal]   = useState(null); // { id, nome, numero_offerta, studio }
  const [deletingSaving, setDeletingSaving] = useState(false);
  const [newProjectData, setNewProjectData] = useState({
    name:"", address:"", startDate:"", selectedServices:[], selectedMembers:[],
  });

  const loadData = async () => {
    if (!studioId) return;
    setLoading(true); setError("");
    try {
      // Tutte le commesse (anche archiviate) servono al riepilogo dell'anno;
      // l'elenco mostra solo quelle attive.
      const { data, error:dErr } = await supabase.from("commesse").select("*").eq("studio",studioId).is("deleted_at",null).order("created_at",{ascending:false}).range(0, 4999);
      if (dErr) throw dErr;
      const tutte = data ?? [];
      setCommesseTutte(tutte);
      setCommesse(tutte.filter(c => !c.archived));
      const ids = tutte.map(c=>c.id);
      const map = {};
      for (let i = 0; i < ids.length; i += 80) Object.assign(map, await calcolaIncassato(ids.slice(i, i + 80), studioId, supabase));
      setIncassatoMap(map);
    } catch(e) { setError(e.message); }
    finally { setLoading(false); }
  };

  const loadContacts = async () => {
    if (!studioId) return;
    const { data } = await supabase.from("global_contacts").select("id,full_name").eq("studio",studioId).order("full_name",{ascending:true});
    setGlobalContacts(data??[]);
  };

  // Carica progetti SENZA commessa già collegata
  const loadFreeProjects = async () => {
    if (!studioId) return;
    const { data } = await supabase.from("projects").select("id,name,client,commessa_id")
      .eq("studio",studioId).eq("archived",false).is("commessa_id",null).order("name",{ascending:true});
    setFreeProjects(data??[]);
  };

  const loadTemplatesAndMembers = async () => {
    if (!studioId) return;
    const [{ data:svc }, { data:mbr }] = await Promise.all([
      supabase.from("service_task_templates").select("*").eq("studio",studioId).order("order",{ascending:true}),
      supabase.from("team_members").select("id,user_name,user_email,color").eq("studio",studioId).order("user_name",{ascending:true}),
    ]);
    setServiceTemplates(svc??[]);
    setTeamMembers(mbr??[]);
    // Pre-seleziona se stesso
    if (teamMember?.id) setNewProjectData(p=>({...p, selectedMembers:[teamMember.id]}));
  };

  useEffect(() => {
    if (studioId) { loadData(); loadContacts(); loadFreeProjects(); loadTemplatesAndMembers(); }
  }, [studioId]);

  const handleClientInput = e => {
    const val=e.target.value; setClientInput(val);
    const q=val.trim().toLowerCase();
    setClientSugg(q.length>=2?globalContacts.filter(c=>(c.full_name||"").toLowerCase().includes(q)).slice(0,6):[]);
  };

  const handleChange = field => e => setFormData(p=>({...p,[field]:e.target.value}));

  const upsertContact = async (fullName) => {
    if (!fullName?.trim()) return;
    const exists=globalContacts.some(c=>(c.full_name||"").toLowerCase()===fullName.trim().toLowerCase());
    if (!exists) {
      const { data } = await supabase.from("global_contacts").insert({full_name:fullName.trim(),studio:studioId,company:''}).select("id,full_name").single();
      if (data) setGlobalContacts(prev=>[...prev,data].sort((a,b)=>a.full_name.localeCompare(b.full_name)));
    }
  };

  const goStep2 = e => {
    e.preventDefault();
    const cliente=clientInput.trim();
    if (!formData.nome_commessa||!cliente) { setFormError("Nome commessa e cliente sono obbligatori."); return; }
    setFormError(""); setStep(2);
  };

  const handleSave = async e => {
    e.preventDefault(); setFormError(""); setSaving(true);
    if (!canAddCommessa(commesse.length)) {
      setFormError(`Piano ${plan.name}: hai raggiunto il limite di ${plan.maxCommesse} commesse attive. Archivia le commesse completate o fai l'upgrade.`);
      setSaving(false);
      return;
    }
    // Aggancia alla grafia di un contatto esistente (no nuove varianti di case)
    const _ct=clientInput.trim();
    const _match=globalContacts.find(c=>(c.full_name||"").trim().toLowerCase()===_ct.toLowerCase());
    const cliente=_match?_match.full_name:_ct;

    // 1. Crea commessa
    const payload = {
      numero_offerta:formData.numero_offerta.trim()||null,
      nome_commessa:formData.nome_commessa.trim(),
      cliente,
      data_commessa:formData.data_commessa||null,
      importo_offerta_base:Number(formData.importo_offerta_base)||0,
      note_amministrative:formData.note_amministrative.trim()||null,
      studio:studioId,
    };
    await upsertContact(cliente);
    const { data:newC, error:iErr } = await supabase.from("commesse").insert(payload).select("*").single();
    if (iErr) { setFormError(iErr.message); setSaving(false); return; }

    // 2. Gestisci progetto
    if (projectMode==="existing" && selectedProjectId) {
      const { error: linkErr } = await supabase.from("commesse").update({project_id:selectedProjectId}).eq("id",newC.id);
      if (!linkErr) await supabase.from("projects").update({commessa_id:newC.id}).eq("id",selectedProjectId);

    } else if (projectMode==="new") {
      if (!newProjectData.name.trim()) { setFormError("Il nome del progetto è obbligatorio."); setSaving(false); return; }
      const assignedUsers=newProjectData.selectedMembers.length>0?newProjectData.selectedMembers:(teamMember?.id?[teamMember.id]:[]);
      const projectPayload = {
        name:newProjectData.name.trim(),
        client:cliente,
        address:newProjectData.address.trim()||null,
        start_date:newProjectData.startDate||null,
        status:"planning", total_hours:0,
        servizi_selezionati:newProjectData.selectedServices,
        assigned_users:assignedUsers,
        studio:studioId,
        commessa_id:newC.id,
      };
      const { data:newP, error:pErr } = await supabase.from("projects").insert(projectPayload).select("*").single();
      if (pErr) { setFormError("Commessa creata, ma errore nel progetto: "+pErr.message); setSaving(false); return; }
      const { error: linkErr2 } = await supabase.from("commesse").update({project_id:newP.id}).eq("id",newC.id);
      if (linkErr2) showToast("Commessa creata, ma errore nel collegamento progetto: " + linkErr2.message);

      // Crea task predefinite
      const taskInserts=[];
      for (const svcName of newProjectData.selectedServices) {
        const svc=serviceTemplates.find(s=>s.service_name===svcName);
        if (svc?.task_templates?.length>0) {
          svc.task_templates.forEach(title=>{
            taskInserts.push({project_id:newP.id,title,categoria:svcName,status:'todo',studio:studioId});
          });
        }
      }
      if (taskInserts.length>0) await supabase.from("tasks").insert(taskInserts);
    }

    // Reset
    resetModal();
    showToast("Commessa creata", "success");
    await loadData();
    await loadFreeProjects();
    setSaving(false);
    navigate(`/commesse/${newC.id}`);
  };

  const resetModal = () => {
    setModalOpen(false); setStep(1); setFormError("");
    setClientInput(""); setClientSugg([]);
    setFormData({numero_offerta:"",nome_commessa:"",data_commessa:"",importo_offerta_base:"",note_amministrative:""});
    setProjectMode("none"); setSelectedProjectId("");
    setNewProjectData({name:"",address:"",startDate:"",selectedServices:[],selectedMembers:teamMember?.id?[teamMember.id]:[]});
  };

  const toggleService = name => setNewProjectData(p=>({...p,selectedServices:p.selectedServices.includes(name)?p.selectedServices.filter(s=>s!==name):[...p.selectedServices,name]}));
  const toggleMember  = id   => {
    if (id===teamMember?.id) return; // non deselezionabile se stessi
    setNewProjectData(p=>({...p,selectedMembers:p.selectedMembers.includes(id)?p.selectedMembers.filter(x=>x!==id):[...p.selectedMembers,id]}));
  };

  const selectSt={width:'100%',padding:'8px 12px',border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm,background:T.surface,color:T.ink,fontSize:13,fontFamily:"var(--font-ui)",outline:'none'};
  const radioBtnSt=(active)=>({
    display:'flex',alignItems:'center',gap:10,padding:'10px 16px',
    border:`0.5px solid ${active?T.navy:T.border}`, borderRadius: T.radiusSm,
    background:active?T.navyLight:T.surface,cursor:'pointer',marginBottom:6,width:'100%',textAlign:'left',
  });

  if (studioLoading||!studioId) return (
    <div style={{display:'flex',alignItems:'center',justifyContent:'center',height:240,fontFamily:"var(--font-label)",fontSize:11,color:T.muted}}>Caricamento...</div>
  );

  return (
    <div>
      {/* Header */}
      {/* Anno filtro + header */}
      {(() => {
        const anniDisponibili = Array.from(new Set([
          new Date().getFullYear(),
          ...commesse.map(c => c.data_commessa || c.created_at).filter(Boolean).map(d => new Date(d).getFullYear())
        ])).sort((a,b) => b-a);

        const q = searchQuery.trim().toLowerCase();
        const commesseFiltrate = q
          ? commesse.filter(c =>
              (c.nome_commessa || "").toLowerCase().includes(q) ||
              (c.cliente || "").toLowerCase().includes(q) ||
              (c.numero_offerta || "").toLowerCase().includes(q)
            )
          : annoFiltro === 0
            ? commesse
            : commesse.filter(c => {
                const d = c.data_commessa || c.created_at;
                return d && new Date(d).getFullYear() === annoFiltro;
              });

        const residuoDi = c => Math.max(0, (Number(c.importo_offerta_base)||0) - (incassatoMap[c.id]||0));
        const isSaldata = c => (Number(c.importo_offerta_base)||0) > 0 && residuoDi(c) <= 0;
        const nSaldate = commesseFiltrate.filter(isSaldata).length;
        const nAperte = commesseFiltrate.length - nSaldate;
        const elenco = filtroSaldo === 'aperte' ? commesseFiltrate.filter(c => !isSaldata(c)) : filtroSaldo === 'saldate' ? commesseFiltrate.filter(isSaldata) : commesseFiltrate;
        // Riepilogo: tutte le commesse accettate dell'anno scelto (anche archiviate)
        const commesseAnno = annoFiltro === 0 ? commesseTutte : commesseTutte.filter(c => { const d = c.data_commessa || c.created_at; return d && new Date(d).getFullYear() === annoFiltro; });
        const nArchiviate = commesseAnno.filter(c => c.archived).length;
        const totBase = commesseAnno.reduce((t,c)=>t+(Number(c.importo_offerta_base)||0),0);
        const totIncassato = commesseAnno.reduce((t,c)=>t+Math.min(incassatoMap[c.id]||0, Number(c.importo_offerta_base)||0),0);
        // Da incassare: solo le commesse attive (le archiviate sono chiuse)
        const totResiduo = commesseAnno.filter(c => !c.archived).reduce((t,c)=>t+residuoDi(c),0);
        const pctTot = totBase > 0 ? Math.round(totIncassato / totBase * 100) : 0;
        const daIncassare = commesseFiltrate.filter(c => residuoDi(c) > 0).sort((x,y) => residuoDi(y) - residuoDi(x));
        const pill = { fontFamily:"var(--font-ui)", fontSize:14, color:T.ink, background:'var(--glass-bg)', border:'1px solid var(--glass-edge)', borderRadius:99, padding:'8px 14px', cursor:'pointer', outline:'none', flexShrink:0 };
        const pillPrimary = { display:'inline-flex', alignItems:'center', gap:6, flexShrink:0, whiteSpace:'nowrap', fontSize:14, fontWeight:600, color:'#fff', background:T.navy, border:'none', borderRadius:99, padding:'10px 18px', cursor:'pointer', boxShadow:'0 4px 14px rgba(19,49,92,0.25)', fontFamily:"var(--font-ui)" };
        const campoCerca = (
          <div style={{ position:'relative', flex: isMobile ? 'none' : '0 1 260px', minWidth:120 }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={T.muted} strokeWidth="2" strokeLinecap="round" style={{ position:'absolute', left:12, top:'50%', transform:'translateY(-50%)' }}><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
            <input type="text" placeholder="Cerca commessa o cliente" value={searchQuery} onChange={e=>setSearchQuery(e.target.value)} onKeyDown={e=>{ if(e.key==='Escape') setSearchQuery(''); }}
              style={{ ...pill, width:'100%', boxSizing:'border-box', cursor:'text', padding:'9px 34px' }} />
            {searchQuery && <button type="button" aria-label="Cancella ricerca" onClick={()=>setSearchQuery('')} style={{ position:'absolute', right:8, top:'50%', transform:'translateY(-50%)', width:22, height:22, borderRadius:99, border:'none', background:T.borderMd, color:T.surface, cursor:'pointer', fontSize:12, lineHeight:'22px', padding:0 }}>✕</button>}
          </div>
        );
        const selAnno = (
          <select className="asm-pill-select" value={annoFiltro} onChange={e=>setAnnoFiltro(Number(e.target.value))} aria-label="Anno" style={{ ...pill, fontWeight:600, opacity:searchQuery?0.4:1 }}>
            <option value={0}>Tutti gli anni</option>
            {anniDisponibili.map(a=><option key={a} value={a}>{a}</option>)}
          </select>
        );
        const btnNuova = permissions.canManageCommesse && <button onClick={()=>setModalOpen(true)} style={pillPrimary}><span style={{ fontSize:18, lineHeight:1, marginTop:-1 }}>+</span> Nuova commessa</button>;

        return (<div style={{ display:'flex', flexDirection:'column', gap:16 }}>
      <div style={{ display:'flex', alignItems: isMobile ? 'flex-end' : 'center', justifyContent:'space-between', gap:12 }}>
        <div style={{ minWidth:0 }}>
          <div style={{ fontSize: isMobile ? 26 : 30, fontWeight:700, letterSpacing:'-0.03em', color:T.ink, lineHeight:1.1 }}>Commesse</div>
          <div style={{ fontSize:14, color:T.muted, marginTop:6 }}>
            {searchQuery.trim() ? `${commesseFiltrate.length} risultati per "${searchQuery.trim()}"` : `${commesseFiltrate.length} attive${nAperte ? ` · ${nAperte} da incassare` : ''}`}
          </div>
        </div>
        {isMobile ? btnNuova : (
          <div style={{ display:'flex', alignItems:'center', gap:8, justifyContent:'flex-end', flex:1, minWidth:0 }}>{campoCerca}{selAnno}{btnNuova}</div>
        )}
      </div>
      {isMobile && <div style={{ display:'flex', gap:8 }}><div style={{ flex:1 }}>{campoCerca}</div>{selAnno}</div>}

      {loading ? (
        <div style={{textAlign:'center',padding:64,fontSize:13,color:T.muted}}>Caricamento...</div>
      ) : error ? (
        <div className="glass-card" style={{padding:32,color:T.red,fontSize:14}}>Errore: {error}</div>
      ) : (<>
          <div className="smart-stack asm-split-solo-desk" style={{ overflowX:'auto' }}>
            <SlidingTabs tabs={[
              { key:'tutte', label:`Tutte · ${commesseFiltrate.length}` },
              { key:'aperte', label:`Da incassare · ${nAperte}` },
              { key:'saldate', label:`Saldate · ${nSaldate}` },
            ]} active={filtroSaldo} onChange={setFiltroSaldo} />
          </div>
      <div className="asm-split">
        <aside className="asm-split-aside">
          <div className="glass-card" style={{ padding: isMobile ? 18 : 20, display:'flex', flexDirection:'column', gap:14 }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', gap:12 }}>
              <div>
                <div style={{ fontSize:13, color:T.muted, marginBottom:6 }}>Da incassare</div>
                <div style={{ fontSize: isMobile ? 26 : 28, fontWeight:700, letterSpacing:'-0.03em', color:T.ink, lineHeight:1 }}>{currency(totResiduo)}</div>
              </div>
              <div style={{ textAlign:'right' }}>
                <div style={{ fontSize:26, fontWeight:700, letterSpacing:'-0.03em', color: pctTot >= 100 ? T.green : T.navy, lineHeight:1 }}>{pctTot}%</div>
                <div style={{ fontSize:12, color:T.muted, marginTop:6 }}>incassato</div>
              </div>
            </div>
            <div style={{ height:10, borderRadius:99, background:T.border, overflow:'hidden' }}>
              <div style={{ height:'100%', width:`${pctTot}%`, background:T.green, borderRadius:99 }} />
            </div>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
              <div><div style={{ fontSize:12, color:T.muted }}>Incassato</div><div style={{ fontSize:15, fontWeight:650, color:T.ink, marginTop:2 }}>{currency(totIncassato)}</div></div>
              <div style={{ textAlign:'right' }}><div style={{ fontSize:12, color:T.muted }}>Valore commesse {annoFiltro || 'totale'}</div><div style={{ fontSize:15, fontWeight:650, color:T.ink, marginTop:2 }}>{currency(totBase)}</div></div>
            </div>
            <div style={{ fontSize:12, color:T.muted, marginTop:-4 }}>{commesseAnno.length} commesse {annoFiltro ? `del ${annoFiltro}` : 'in tutti gli anni'}{nArchiviate ? `, di cui ${nArchiviate} archiviate` : ''}</div>
          </div>
          <div className="glass-card asm-split-solo-desk" style={{ padding: isMobile ? 18 : 20 }}>
            <div style={{ fontSize:15, fontWeight:650, color:T.ink, marginBottom: daIncassare.length ? 10 : 6 }}>Più da incassare</div>
            {daIncassare.length === 0 ? (
              <div style={{ fontSize:13, color:T.muted }}>{commesseFiltrate.length ? 'Tutte le commesse sono saldate.' : 'Nessuna commessa in questo periodo.'}</div>
            ) : (
              <div style={{ display:'flex', flexDirection:'column', margin:'0 -8px' }}>
                {daIncassare.slice(0,4).map(c => {
                  const base = Number(c.importo_offerta_base)||0; const pc = base ? Math.round((incassatoMap[c.id]||0)/base*100) : 0;
                  return (
                    <button key={c.id} type="button" className="glass-row" onClick={()=>navigate(`/commesse/${c.id}`)}
                      style={{ display:'flex', alignItems:'center', gap:10, padding:8, border:'none', background:'transparent', borderRadius:10, cursor:'pointer', textAlign:'left', fontFamily:'var(--font-ui)' }}>
                      <svg width="30" height="30" viewBox="0 0 36 36" style={{ flexShrink:0 }}><circle cx="18" cy="18" r="14" fill="none" stroke={T.border} strokeWidth="4"/><circle cx="18" cy="18" r="14" fill="none" stroke={T.navy} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${Math.min(100,pc)*0.88} 88`} transform="rotate(-90 18 18)"/></svg>
                      <div style={{ flex:1, minWidth:0 }}>
                        <div style={{ fontSize:14, fontWeight:600, color:T.ink, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{c.nome_commessa}</div>
                        <div style={{ fontSize:12, color:T.muted, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{c.cliente}</div>
                      </div>
                      <div style={{ fontSize:14, fontWeight:650, color:T.ink, whiteSpace:'nowrap' }}>{currency(residuoDi(c))}</div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </aside>

        <div className="asm-split-main" style={{ display:'flex', flexDirection:'column', gap:14, minWidth:0 }}>
          <div className="smart-stack asm-split-solo-mob" style={{ overflowX:'auto' }}>
            <SlidingTabs tabs={[
              { key:'tutte', label:`Tutte · ${commesseFiltrate.length}` },
              { key:'aperte', label:`Da incassare · ${nAperte}` },
              { key:'saldate', label:`Saldate · ${nSaldate}` },
            ]} active={filtroSaldo} onChange={setFiltroSaldo} />
          </div>
          {elenco.length === 0 ? (
            <div className="glass-card" style={{ padding:'48px 32px', textAlign:'center', display:'flex', flexDirection:'column', alignItems:'center', gap:10 }}>
              <div style={{ fontSize:17, fontWeight:600, color:T.ink }}>{searchQuery ? `Nessun risultato per "${searchQuery}"` : filtroSaldo === 'saldate' ? 'Nessuna commessa saldata' : filtroSaldo === 'aperte' ? 'Tutto incassato' : 'Nessuna commessa'}</div>
              <div style={{ fontSize:14, color:T.muted }}>{filtroSaldo === 'aperte' && !searchQuery ? 'Non ci sono commesse con importi da incassare.' : 'Prova a cambiare anno o filtro.'}</div>
              {!searchQuery && filtroSaldo === 'tutte' && btnNuova}
            </div>
          ) : (
            <div className="glass-card asm-fade-in" style={{ padding:'4px 0', overflow:'visible' }}>
              {elenco.map((c, i) => (
                <CommessaRiga key={c.id} first={i === 0} commessa={c} incassato={incassatoMap[c.id]||0} onClick={()=>navigate(`/commesse/${c.id}`)}
                  onArchive={async(id)=>{ await supabase.from('commesse').update({archived:true}).eq('id',id); await loadData(); }}
                  onDelete={(id)=>{ const x=commesseFiltrate.find(y=>y.id===id); setDeleteModal({ id, nome: x?.nome_commessa, numero_offerta: x?.numero_offerta, studio: x?.studio }); }}/>
              ))}
            </div>
          )}
        </div>
      </div>
      </>)}
        </div>);
      })()}

      {/* ── MODAL NUOVA COMMESSA ── */}
      {modalOpen && (
        <div className="asm-modal-bg" style={{position:'fixed',inset:0,zIndex:50,display:'flex',alignItems:'center',justifyContent:'center',padding:16}}>
          <div className="asm-modal-content" style={{width:'100%',maxWidth:540,background:isDark?T.glassBg:'#F2F3F7',backdropFilter:T.blur,WebkitBackdropFilter:T.blur,border:`1px solid ${T.glassBorder}`,boxShadow:T.shadowLg,borderRadius:T.radiusLg,padding:28,maxHeight:'90vh',overflowY:'auto'}}>

            {/* Header modal */}
            <div style={{display:'flex',alignItems:'flex-start',justifyContent:'space-between',marginBottom:20}}>
              <div>
                <div style={{fontSize:13,fontWeight:600,color:T.muted}}>
                  Nuova commessa · {step===1?"1 di 2":"2 di 2, progetto collegato"}
                </div>
              </div>
              <button onClick={()=>{if(!saving)resetModal();}} style={{background:'none',border:'none',cursor:'pointer',color:T.muted,fontSize:20,lineHeight:1,padding:0}}>×</button>
            </div>

            {/* ── STEP 1: Dati commessa ── */}
            {step===1 && (
              <form onSubmit={goStep2} style={{display:'flex',flexDirection:'column',gap:16}}>
                <input value={formData.nome_commessa} onChange={handleChange('nome_commessa')} required autoFocus placeholder="Nome della commessa" aria-label="Nome commessa"
                  style={inputPiatto(T, { fontSize:24, fontWeight:700, letterSpacing:'-0.02em', padding:'4px 4px' })} />
                <FormGroup>
                  <FormRow icon="cliente">
                    <input value={clientInput} onChange={handleClientInput} required autoComplete="off" placeholder="Cliente" aria-label="Cliente" style={inputPiatto(T)} />
                    {clientSugg.length>0 && (
                      <div className="asm-menu asm-menu-t" style={{position:'absolute',left:48,right:12,top:'100%',background:T.glassBg,backdropFilter:T.blur,WebkitBackdropFilter:T.blur,border:`1px solid ${T.glassBorder}`,borderRadius:12,boxShadow:T.shadowMd,zIndex:40,maxHeight:180,overflowY:'auto'}}>
                        {clientSugg.map(c=>(
                          <button key={c.id} type="button" onMouseDown={()=>{setClientInput(c.full_name);setClientSugg([]);}}
                            style={{display:'block',width:'100%',padding:'10px 14px',textAlign:'left',background:'none',border:'none',cursor:'pointer',fontSize:14,color:T.ink,fontFamily:"var(--font-ui)"}}>{c.full_name}</button>
                        ))}
                      </div>
                    )}
                  </FormRow>
                  <FormRow icon="euro">
                    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12}}>
                      <span style={{fontSize:15,color:T.ink}}>Importo</span>
                      <input type="number" value={formData.importo_offerta_base} onChange={handleChange('importo_offerta_base')} placeholder="0,00 €" aria-label="Importo offerta base" style={inputPiatto(T,{width:160,textAlign:'right',fontWeight:600})}/>
                    </div>
                  </FormRow>
                  <FormRow icon="numero">
                    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12}}>
                      <span style={{fontSize:15,color:T.ink}}>N° offerta</span>
                      <input value={formData.numero_offerta} onChange={handleChange('numero_offerta')} placeholder="Es. 01-26" aria-label="Numero offerta" style={inputPiatto(T,{width:160,textAlign:'right',fontFamily:'var(--font-label)',fontSize:14})}/>
                    </div>
                  </FormRow>
                  <FormRow icon="data">
                    <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12}}>
                      <span style={{fontSize:15,color:T.ink}}>Data commessa</span>
                      <input type="date" value={formData.data_commessa} onChange={handleChange('data_commessa')} aria-label="Data commessa" style={inputPiatto(T,{width:'auto',textAlign:'right'})}/>
                    </div>
                  </FormRow>
                  <FormRow icon="note" last alignTop>
                    <textarea value={formData.note_amministrative} onChange={handleChange('note_amministrative')} rows={2} placeholder="Note amministrative" aria-label="Note amministrative"
                      style={inputPiatto(T,{resize:'vertical',fontFamily:'var(--font-ui)'})}/>
                  </FormRow>
                </FormGroup>

                {formError && <div style={{fontFamily:"var(--font-label)",fontSize:11,color:T.red}}>{formError}</div>}
                <Divider/>
                <div style={{display:'flex',justifyContent:'flex-end',gap:10}}>
                  <BtnGhost onClick={resetModal} disabled={saving}>Annulla</BtnGhost>
                  <BtnPrimary type="submit">Avanti →</BtnPrimary>
                </div>
              </form>
            )}

            {/* ── STEP 2: Progetto ── */}
            {step===2 && (
              <form onSubmit={handleSave} style={{display:'flex',flexDirection:'column',gap:16}}>

                {/* Riepilogo commessa */}
                <div style={{background:T.bg,border:`1px solid ${T.border}`, borderRadius: T.radiusSm,padding:'10px 16px'}}>
                  <div style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted,letterSpacing:'0.15em',marginBottom:4}}>COMMESSA</div>
                  <div style={{fontSize:13,fontWeight:600,color:T.ink}}>{formData.nome_commessa}</div>
                  <div style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted}}>{clientInput} · {currency(Number(formData.importo_offerta_base)||0)}</div>
                </div>

                {/* Scelta modalità progetto */}
                <div>
                  <FieldLabel>Progetto collegato</FieldLabel>
                  <GlidePills style={{display:'flex',flexDirection:'column',gap:6}} pillStyle={{ zIndex: 2, background: T.navyLight, boxShadow: `inset 0 0 0 1px ${T.navy}`, borderRadius: T.radiusSm }}>
                    {[
                      {val:"none",     label:"Nessun progetto",          desc:"Crea solo la commessa"},
                      {val:"existing", label:"Collega progetto esistente", desc:`${freeProjects.length} disponibili`},
                      {val:"new",      label:"Crea nuovo progetto",       desc:"Crea e collega automaticamente"},
                    ].map(opt=>(
                      <button key={opt.val} type="button" data-glide-active={projectMode===opt.val} onClick={()=>setProjectMode(opt.val)} style={{...radioBtnSt(false), marginBottom:0}}>
                        <div style={{width:14,height:14,borderRadius:'50%',border:`1.5px solid ${projectMode===opt.val?T.navy:T.borderMd}`,background:projectMode===opt.val?T.navy:'transparent',flexShrink:0,display:'flex',alignItems:'center',justifyContent:'center'}}>
                          {projectMode===opt.val && <div style={{width:6,height:6,borderRadius:'50%',background:T.bg}}/>}
                        </div>
                        <div>
                          <div style={{fontSize:13,fontWeight:600,color:projectMode===opt.val?T.navy:T.ink}}>{opt.label}</div>
                          <div style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted,marginTop:2}}>{opt.desc}</div>
                        </div>
                      </button>
                    ))}
                  </GlidePills>
                </div>

                {/* Collega esistente */}
                {projectMode==="existing" && (
                  <div>
                    <FieldLabel>Seleziona progetto</FieldLabel>
                    {freeProjects.length===0 ? (
                      <div style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted,padding:'8px 0'}}>
                        Nessun progetto disponibile — tutti i progetti hanno già una commessa.
                      </div>
                    ) : (
                      <select value={selectedProjectId} onChange={e=>setSelectedProjectId(e.target.value)} style={selectSt}>
                        <option value="">— Scegli un progetto —</option>
                        {freeProjects.map(p=>(
                          <option key={p.id} value={p.id}>{p.name}{p.client?` — ${p.client}`:""}</option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                {/* Crea nuovo progetto */}
                {projectMode==="new" && (
                  <div style={{background:T.bg,border:`1px solid ${T.border}`, borderRadius: T.radiusSm,padding:'16px 16px',display:'flex',flexDirection:'column',gap:12}}>
                    <div style={{fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.2em',textTransform:'uppercase',color:T.muted}}>Dati del nuovo progetto</div>
                    <div>
                      <FieldLabel>Nome progetto *</FieldLabel>
                      <Input value={newProjectData.name} onChange={e=>setNewProjectData(p=>({...p,name:e.target.value}))} placeholder={formData.nome_commessa||"Nome progetto"}/>
                    </div>
                    <div>
                      <FieldLabel>Indirizzo</FieldLabel>
                      <Input value={newProjectData.address} onChange={e=>setNewProjectData(p=>({...p,address:e.target.value}))} placeholder="Via, città..."/>
                    </div>
                    <div>
                      <FieldLabel>Data inizio</FieldLabel>
                      <Input type="date" value={newProjectData.startDate} onChange={e=>setNewProjectData(p=>({...p,startDate:e.target.value}))}/>
                    </div>
                    {serviceTemplates.length>0 && (
                      <div>
                        <FieldLabel>Servizi</FieldLabel>
                        <ScrollBox>
                          {serviceTemplates.map(s=>(
                            <CheckRow key={s.id} checked={newProjectData.selectedServices.includes(s.service_name)} onChange={()=>toggleService(s.service_name)} label={s.service_name}/>
                          ))}
                        </ScrollBox>
                        {newProjectData.selectedServices.length>0 && (
                          <div style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted,marginTop:6}}>
                            {newProjectData.selectedServices.reduce((tot,sn)=>{const s=serviceTemplates.find(x=>x.service_name===sn);return tot+(s?.task_templates?.length||0);},0)} task predefinite verranno create
                          </div>
                        )}
                      </div>
                    )}
                    {teamMembers.length>0 && (
                      <div>
                        <FieldLabel>Membri del team</FieldLabel>
                        <ScrollBox maxHeight={120}>
                          {teamMembers.map(m=>{
                            const isMe=m.id===teamMember?.id;
                            return (
                              <CheckRow key={m.id}
                                checked={newProjectData.selectedMembers.includes(m.id)}
                                onChange={()=>!isMe&&toggleMember(m.id)}
                                label={`${m.user_name||m.user_email}${isMe?' (tu)':''}`}
                              />
                            );
                          })}
                        </ScrollBox>
                      </div>
                    )}
                  </div>
                )}

                {formError && <div style={{fontFamily:"var(--font-label)",fontSize:11,color:T.red}}>{formError}</div>}
                <Divider/>
                <div style={{display:'flex',justifyContent:'space-between',gap:10}}>
                  <BtnGhost onClick={()=>{setStep(1);setFormError("");}}>← Indietro</BtnGhost>
                  <div style={{display:'flex',gap:10}}>
                    <BtnGhost onClick={resetModal} disabled={saving}>Annulla</BtnGhost>
                    <BtnPrimary type="submit" disabled={saving||(projectMode==="existing"&&freeProjects.length>0&&!selectedProjectId)||(projectMode==="new"&&!newProjectData.name.trim())}>
                      <ProgressLabel busy={saving} busyLabel="Salvataggio">Salva commessa</ProgressLabel>
                    </BtnPrimary>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* ── MODAL ELIMINA COMMESSA ───────────────────────────────── */}
      {deleteModal && (
        <div onClick={()=>{ if(!deletingSaving) setDeleteModal(null); }} style={{ position:'fixed', inset:0, zIndex:80, background:'rgba(0,0,0,0.45)', display:'flex', alignItems:'center', justifyContent:'center', padding:24 }}>
          <div onClick={e=>e.stopPropagation()} style={{ background:T.surface, border:`1px solid ${T.border}`, width:'100%', maxWidth:420, padding:28, display:'flex', flexDirection:'column', gap:16 }}>
            {/* Header */}
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
              <div style={{ fontFamily:"var(--font-label)", fontSize:13, fontWeight:600, color:T.ink }}>Elimina commessa</div>
              <button onClick={()=>setDeleteModal(null)} disabled={deletingSaving} style={{ background:'none', border:'none', cursor:'pointer', color:T.muted, fontSize:20, lineHeight:1 }}>×</button>
            </div>
            <div style={{ fontFamily:"var(--font-label)", fontSize:11, color:T.ink, lineHeight:1.6 }}>
              Sei sicuro di voler eliminare la commessa <strong>{deleteModal.nome}</strong>?
            </div>
            {deleteModal.numero_offerta && (
              <div style={{ background:T.surface2, border:`1px solid ${T.border}`, padding:'12px 16px' }}>
                <div style={{ fontFamily:"var(--font-label)", fontSize:10, color:T.muted, textTransform:'uppercase', letterSpacing:'0.1em', marginBottom:4 }}>Offerta collegata — N° {deleteModal.numero_offerta}</div>
                <div style={{ fontFamily:"var(--font-label)", fontSize:11, color:T.muted }}>Vuoi eliminare anche l'offerta collegata?</div>
              </div>
            )}
            {deleteModal.numero_offerta ? (
              <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
                <div style={{ display:'flex', gap:8 }}>
                  <HoldButton busy={deletingSaving} onConfirm={async()=>{
                      setDeletingSaving(true);
                      const {error}=await supabase.rpc('elimina_commessa',{p_commessa_id:deleteModal.id});
                      if(error){showToast('Errore: '+error.message);setDeletingSaving(false);return;}
                      await supabase.from('offerte').update({deleted_at:new Date().toISOString()}).eq('studio',deleteModal.studio).eq('numero_offerta',deleteModal.numero_offerta).is('deleted_at',null);
                      setDeleteModal(null);setDeletingSaving(false);await loadData();
                    }} style={{ flex: 1, fontSize: 10 }}>Sì, elimina entrambe</HoldButton>
                  <HoldButton busy={deletingSaving} onConfirm={async()=>{
                      setDeletingSaving(true);
                      const {error}=await supabase.rpc('elimina_commessa',{p_commessa_id:deleteModal.id});
                      if(error){showToast('Errore: '+error.message);setDeletingSaving(false);return;}
                      setDeleteModal(null);setDeletingSaving(false);await loadData();
                    }} style={{ flex: 1, fontSize: 10 }}>No, solo la commessa</HoldButton>
                </div>
                <div style={{ display:'flex', justifyContent:'flex-end' }}>
                  <BtnGhost onClick={()=>setDeleteModal(null)} disabled={deletingSaving}>Annulla</BtnGhost>
                </div>
              </div>
            ) : (
              <div style={{ display:'flex', justifyContent:'flex-end', gap:10 }}>
                <BtnGhost onClick={()=>setDeleteModal(null)} disabled={deletingSaving}>Annulla</BtnGhost>
                <HoldButton busy={deletingSaving} onConfirm={async()=>{
                    setDeletingSaving(true);
                    const {error}=await supabase.rpc('elimina_commessa',{p_commessa_id:deleteModal.id});
                    if(error){showToast('Errore: '+error.message);setDeletingSaving(false);return;}
                    setDeleteModal(null);setDeletingSaving(false);await loadData();
                  }} style={{ fontSize: 10 }}>Elimina</HoldButton>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
