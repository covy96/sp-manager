import { useEffect, useState } from "react";
import ClientiLista from "../components/ClientiLista";
import ProgressLabel from "../components/ProgressLabel";
import { useNavigate } from "react-router-dom";
import { usePageTitleOnMount } from "../hooks/usePageTitle";
import { useStudio } from "../hooks/useStudio";
import { useTheme } from '../contexts/ThemeContext';
import { supabase } from "../lib/supabase";
import { useEscKey } from "../hooks/useEscKey";
import { useIsMobile } from "../hooks/useIsMobile";
import { useToast } from "../contexts/ToastContext";
import { conferma } from "../lib/conferma";

// Normalizzazione robusta: lowercase, trim, rimuove accenti, collassa spazi
function nk(s) {
  return (s||"").toLowerCase().trim()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ");
}

function currency(v) {
  return new Intl.NumberFormat("it-IT",{style:"currency",currency:"EUR",maximumFractionDigits:0}).format(Number(v)||0);
}
function BtnPrimary({ children, onClick, disabled, type="button" }) {
  const { T } = useTheme();
  return (
    <button type={type} onClick={onClick} disabled={disabled} style={{ background:T.navy, color:'#fff', border:'none', borderRadius:99, fontFamily:"var(--font-ui)", fontSize:14, fontWeight:600, whiteSpace:'nowrap', padding:'10px 18px', cursor:disabled?'not-allowed':'pointer', opacity:disabled?0.6:1 }}>
      {children}
    </button>
  );
}
function BtnGhost({ children, onClick, disabled, danger }) {
  const { T } = useTheme();
  return (
    <button type="button" onClick={onClick} disabled={disabled} style={{ border:`0.5px solid ${danger?T.red:T.borderMd}`, borderRadius:99, background:T.surface, color:danger?T.red:T.ink, fontFamily:"var(--font-ui)", fontSize:14, fontWeight:600, padding:'10px 18px', cursor:disabled?'not-allowed':'pointer', opacity:disabled?0.5:1 }}>
      {children}
    </button>
  );
}
function FieldLabel({ children }) {
  const { T } = useTheme();
  return <div style={{ fontFamily:"var(--font-ui)", fontSize:13, color:T.muted, marginBottom:6 }}>{children}</div>;
}

export default function ClientiPage() {
  const { T } = useTheme();
  const showToast = useToast();
  usePageTitleOnMount("Clienti");
  const { studioId } = useStudio();
  const isMobile = useIsMobile();
  const navigate = useNavigate();

  const [contacts, setContacts]           = useState([]);
  const [projectsByClient, setProjectsByClient] = useState({});
  const [commesseByClient, setCommesseByClient] = useState({});
  const [loading, setLoading]             = useState(true);
  const [error, setError]                 = useState("");
  const [saving, setSaving]               = useState(false);
  const [addModalOpen, setAddModalOpen]   = useState(false);
  useEscKey(() => setAddModalOpen(false), addModalOpen);
  const [newContact, setNewContact]       = useState({ full_name:"", company:"" });
  const [expandedId, setExpandedId]       = useState(null);
  const [formError, setFormError]         = useState("");
  const [searchQuery, setSearchQuery]     = useState("");

  useEffect(() => { if (studioId) loadAll(); }, [studioId]);

  const loadAll = async () => {
    setLoading(true); setError("");
    try {
      const [{ data:cts, error:cErr }, { data:projs }, { data:comms }] = await Promise.all([
        supabase.from("global_contacts").select("*").eq("studio",studioId).is("deleted_at",null).order("full_name",{ascending:true}),
        supabase.from("projects").select("id,name,client,status,archived").eq("studio",studioId).eq("nascosto_offerta", false),
        supabase.from("commesse").select("id,nome_commessa,cliente,importo_offerta_base,numero_offerta").eq("studio",studioId).is("deleted_at",null),
      ]);
      if (cErr) throw cErr;
      setContacts(cts||[]);

      // Raggruppa per nome cliente (normalizzato)
      const pMap = {};
      (projs||[]).forEach(p => {
        const key = nk(p.client);
        if (key) { if (!pMap[key]) pMap[key]=[]; pMap[key].push(p); }
      });
      setProjectsByClient(pMap);

      const cMap = {};
      (comms||[]).forEach(c => {
        const key = nk(c.cliente);
        if (key) { if (!cMap[key]) cMap[key]=[]; cMap[key].push(c); }
      });
      setCommesseByClient(cMap);

    } catch(e) { setError(e.message); }
    finally { setLoading(false); }
  };

  const getProjects = (c) => {
    const byName    = projectsByClient[nk(c.full_name)] || [];
    const byCompany = c.company ? (projectsByClient[nk(c.company)] || []) : [];
    const seen = new Set();
    return [...byName, ...byCompany].filter(p => { if (seen.has(p.id)) return false; seen.add(p.id); return true; });
  };
  const getCommesse = (c) => {
    const byName    = commesseByClient[nk(c.full_name)] || [];
    const byCompany = c.company ? (commesseByClient[nk(c.company)] || []) : [];
    const seen = new Set();
    return [...byName, ...byCompany].filter(com => { if (seen.has(com.id)) return false; seen.add(com.id); return true; });
  };

  const handleAdd = async e => {
    e.preventDefault(); setFormError(""); if (!newContact.full_name.trim()) return; setSaving(true);
    const dup = contacts.some(c => nk(c.full_name) === nk(newContact.full_name));
    if (dup) { setFormError("Cliente già presente."); setSaving(false); return; }
    const { data, error:iErr } = await supabase.from("global_contacts").insert({
      full_name:newContact.full_name.trim(), company:newContact.company.trim()||null, studio:studioId,
    }).select("*").single();
    if (iErr) { setFormError(iErr.message); setSaving(false); return; }
    setContacts(p=>[...p,data].sort((a,b)=>a.full_name.localeCompare(b.full_name)));
    setAddModalOpen(false); setNewContact({full_name:"",company:""}); setSaving(false);
  };

  const handleDelete = async id => {
    if (!(await conferma("Eliminare questo cliente? Verrà spostato nel cestino."))) return;
    const { error:dErr } = await supabase.rpc('elimina_contatto', { p_id: id });
    if (dErr) { showToast("Errore: "+dErr.message); return; }
    setContacts(p=>p.filter(c=>c.id!==id)); if (expandedId===id) setExpandedId(null);
  };

  const inputSt = { width:'100%', padding:'8px 12px', boxSizing:'border-box', border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background:T.surface, color:T.ink, fontSize:13, fontFamily:"var(--font-ui)", outline:'none' };

  if (loading) return (
    <div style={{display:'flex',alignItems:'center',justifyContent:'center',height:200,fontFamily:"var(--font-ui)",fontSize:13,color:T.muted}}>Caricamento...</div>
  );


  const filtered = searchQuery.trim()
    ? contacts.filter(c => { const q=nk(searchQuery); return nk(c.full_name).includes(q)||nk(c.company||"").includes(q); })
    : contacts;

  return (
    <div>

      {/* Header */}
      <div style={{marginBottom:16}}>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,marginBottom:10}}>
          <div>
            <div style={{fontSize: isMobile ? 26 : 30,fontWeight: 700,color:T.ink,letterSpacing: '-0.025em',marginBottom:4}}>Clienti</div>
            <div style={{fontFamily:"var(--font-ui)",fontSize: 15,color:T.muted}}>
              {filtered.length !== contacts.length ? `${filtered.length} di ${contacts.length} clienti` : `${contacts.length} clienti`}
            </div>
          </div>
          <BtnPrimary onClick={()=>{ setFormError(""); setAddModalOpen(true); }}>+ Aggiungi</BtnPrimary>
        </div>
        <div style={{position:'relative'}}>
          <svg style={{position:'absolute',left:12,top:'50%',transform:'translateY(-50%)',width:14,height:14,color:T.muted,pointerEvents:'none'}} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>
          </svg>
          <input type="text" placeholder="Cerca cliente o azienda" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
            style={{width:'100%',boxSizing:'border-box',padding:'10px 32px 10px 34px',border:`0.5px solid ${T.borderMd}`, borderRadius: 12,background:T.surface,color:T.ink,fontSize: 15,fontFamily:"var(--font-ui)",outline:'none'}} />
          {searchQuery && (
            <button onClick={()=>setSearchQuery("")} aria-label="Cancella ricerca" style={{position:'absolute',right:10,top:'50%',transform:'translateY(-50%)',background:'none',border:'none',cursor:'pointer',color:T.muted,fontSize:16,lineHeight:1,padding:0}}>×</button>
          )}
        </div>
      </div>

      {error && <div style={{fontFamily:"var(--font-ui)",fontSize:13,color:T.red,marginBottom:16}}>{error}</div>}

      {/* Lista vuota */}
      {contacts.length===0 ? (
        <div style={{background:T.surface,border:`1px solid ${T.border}`,borderRadius: T.radius, backdropFilter: T.blurSm, WebkitBackdropFilter: T.blurSm, boxShadow: T.shadow, padding:'48px 0',textAlign:'center'}}>
          <div style={{fontFamily:"var(--font-ui)",fontSize:13,color:T.muted,lineHeight:1.8}}>
            Nessun cliente ancora.<br/>
            I clienti vengono salvati automaticamente quando crei un progetto o una commessa.
          </div>
        </div>
      ) : (
        <ClientiLista clienti={filtered} getProjects={getProjects} getCommesse={getCommesse}
          expandedId={expandedId} setExpandedId={setExpandedId} onDelete={handleDelete} navigate={navigate} isMobile={isMobile} />
      )}

      {/* Modal aggiungi cliente */}
      {addModalOpen && (
        <div className="asm-modal-bg" style={{position:'fixed',inset:0,zIndex:50,display:'flex',alignItems:'center',justifyContent:'center',padding:16}}>
          <div className="asm-modal-content" style={{width:'100%',maxWidth:400,background:T.glassBg,backdropFilter:T.blur,WebkitBackdropFilter:T.blur,border:`1px solid ${T.glassBorder}`,boxShadow:T.shadowLg,borderRadius:T.radiusLg,padding:28}}>
            <div style={{fontSize:15,fontWeight:600,color:T.ink,marginBottom:4}}>Aggiungi Cliente</div>
            <div style={{fontFamily:"var(--font-ui)",fontSize:13,color:T.muted,marginBottom:20}}>
              I clienti si aggiungono anche automaticamente dai progetti e commesse
            </div>
            <form onSubmit={handleAdd} style={{display:'flex',flexDirection:'column',gap:12}}>
              <div>
                <FieldLabel>Nome *</FieldLabel>
                <input type="text" placeholder="Nome cliente o azienda" value={newContact.full_name}
                  onChange={e=>setNewContact({...newContact,full_name:e.target.value})}
                  required autoFocus style={inputSt}/>
              </div>
              <div>
                <FieldLabel>Ragione sociale / Azienda</FieldLabel>
                <input type="text" placeholder="Opzionale" value={newContact.company}
                  onChange={e=>setNewContact({...newContact,company:e.target.value})}
                  style={inputSt}/>
              </div>
              {formError && <div style={{fontFamily:"var(--font-ui)",fontSize:13,color:T.red}}>{formError}</div>}
              <div style={{height:'0.5px',background:T.border,margin:'4px 0'}}/>
              <div style={{display:'flex',justifyContent:'flex-end',gap:10}}>
                <BtnGhost onClick={()=>{ setAddModalOpen(false); setNewContact({full_name:"",company:""}); setFormError(""); }} disabled={saving}>Annulla</BtnGhost>
                <BtnPrimary type="submit" disabled={saving||!newContact.full_name.trim()}><ProgressLabel busy={saving} busyLabel="Salvataggio">Aggiungi</ProgressLabel></BtnPrimary>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
