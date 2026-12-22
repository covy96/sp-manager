import { useEffect, useState } from "react";
import ClientiLista from "../../components/ClientiLista";
import ProgressLabel from "../../components/ProgressLabel";
import { useNavigate } from "react-router-dom";
import { usePageTitleOnMount } from "../../hooks/usePageTitle";
import { useStudio } from "../../hooks/useStudio";
import { supabase } from "../../lib/supabase";
import { backfillContacts } from "../../utils/backfillContacts";
import { useTheme } from '../../contexts/ThemeContext';
import { useIsMobile } from "../../hooks/useIsMobile";
import { useEscKey } from "../../hooks/useEscKey";
import { useToast } from "../../contexts/ToastContext";
import { conferma } from "../../lib/conferma";

function currency(v) {
  return new Intl.NumberFormat("it-IT",{style:"currency",currency:"EUR",maximumFractionDigits:0}).format(Number(v)||0);
}
function BtnPrimary({ children, onClick, disabled, type="button" }) {
  const { T } = useTheme();
  return (
    <button type={type} onClick={onClick} disabled={disabled} style={{ background:T.navy, color:T.bg, border:'none', fontFamily:"var(--font-ui)", fontSize: 13,  padding:'8px 16px', cursor:disabled?'not-allowed':'pointer', opacity:disabled?0.6:1 }}>
      {children}
    </button>
  );
}
function BtnGhost({ children, onClick, disabled, danger }) {
  const { T } = useTheme();
  return (
    <button type="button" onClick={onClick} disabled={disabled} style={{ border:`0.5px solid ${danger?T.red:T.borderMd}`, borderRadius: T.radiusSm, background:'transparent', color:danger?T.red:T.ink, fontFamily:"var(--font-ui)", fontSize: 13,  padding:'8px 16px', cursor:disabled?'not-allowed':'pointer', opacity:disabled?0.5:1 }}>
      {children}
    </button>
  );
}
function FieldLabel({ children }) {
  const { T } = useTheme();
  return <div style={{ fontFamily:"var(--font-ui)", fontSize: 12,  color:T.muted, marginBottom:6 }}>{children}</div>;
}

export default function ClientiPage() {
  const { T } = useTheme();
  const showToast = useToast();
  const isMobile = useIsMobile();
  usePageTitleOnMount("Clienti");
  const { studioId } = useStudio();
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

  useEffect(() => {
    if (!studioId) return;
    backfillContacts(studioId).then(() => loadAll());
  }, [studioId]);

  const loadAll = async () => {
    setLoading(true); setError("");
    try {
      const [{ data:cts, error:cErr }, { data:projs }, { data:comms }, { data:pcLinks }] = await Promise.all([
        supabase.from("global_contacts").select("*").eq("studio",studioId).order("full_name",{ascending:true}),
        supabase.from("projects").select("id,name,client,status,archived").eq("studio",studioId).eq("archived",false),
        supabase.from("commesse").select("id,nome_commessa,cliente,importo_offerta_base,numero_offerta").eq("studio",studioId).is("deleted_at",null),
        // ID dei global_contacts usati come anagrafica di progetto — vanno esclusi dalla scheda clienti
        supabase.from("project_contacts").select("global_contact_id").not("global_contact_id","is",null),
      ]);
      if (cErr) throw cErr;
      // Escludi i contatti che sono anagrafica di un progetto specifico
      const projectContactIds = new Set((pcLinks||[]).map(r => r.global_contact_id));
      setContacts((cts||[]).filter(c => !projectContactIds.has(c.id)));

      // Raggruppa per nome cliente (case-insensitive)
      const pMap = {};
      (projs||[]).forEach(p => {
        const key=(p.client||"").toLowerCase().trim();
        if (key) { if (!pMap[key]) pMap[key]=[]; pMap[key].push(p); }
      });
      setProjectsByClient(pMap);

      const cMap = {};
      (comms||[]).forEach(c => {
        const key=(c.cliente||"").toLowerCase().trim();
        if (key) { if (!cMap[key]) cMap[key]=[]; cMap[key].push(c); }
      });
      setCommesseByClient(cMap);

    } catch(e) { setError(e.message); }
    finally { setLoading(false); }
  };

  const getProjects = (c) => projectsByClient[(c.full_name||"").toLowerCase().trim()] || [];
  const getCommesse = (c) => commesseByClient[(c.full_name||"").toLowerCase().trim()] || [];

  const handleAdd = async e => {
    e.preventDefault(); setFormError(""); if (!newContact.full_name.trim()) return; setSaving(true);
    const dup = contacts.some(c=>(c.full_name||"").toLowerCase()===newContact.full_name.trim().toLowerCase());
    if (dup) { setFormError("Cliente già presente."); setSaving(false); return; }
    const { data, error:iErr } = await supabase.from("global_contacts").insert({
      full_name:newContact.full_name.trim(), company:newContact.company.trim()||null, studio:studioId,
    }).select("*").single();
    if (iErr) { setFormError(iErr.message); setSaving(false); return; }
    setAddModalOpen(false); setNewContact({full_name:"",company:""}); setSaving(false);
    await loadAll();
  };

  const handleDelete = async id => {
    if (!(await conferma("Eliminare questo cliente?"))) return;
    const { error:dErr } = await supabase.from("global_contacts").delete().eq("id",id);
    if (dErr) showToast("Errore: "+dErr.message);
    else { setContacts(p=>p.filter(c=>c.id!==id)); if (expandedId===id) setExpandedId(null); }
  };

  const inputSt = { width:'100%', padding:'8px 12px', boxSizing:'border-box', border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background:T.surface, color:T.ink, fontSize:13, fontFamily:"var(--font-ui)", outline:'none' };

  if (loading) return (
    <div style={{display:'flex',alignItems:'center',justifyContent:'center',height:200,fontFamily:"var(--font-ui)",fontSize: 13,color:T.muted}}>Caricamento...</div>
  );

  const filtered = searchQuery.trim()
    ? contacts.filter(c => {
        const q = (searchQuery).toLowerCase().trim();
        return (c.full_name||"").toLowerCase().includes(q) || (c.company||"").toLowerCase().includes(q);
      })
    : contacts;

  return (
    <div>

      {/* Header */}
      <div style={{marginBottom:16}}>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,marginBottom:10}}>
          <div>
            <div style={{fontSize: 30,fontWeight: 700,color:T.ink,letterSpacing: '-0.025em',marginBottom:4}}>Clienti</div>
            <div style={{fontFamily:"var(--font-ui)",fontSize: 15,color:T.muted}}>
              {filtered.length !== contacts.length ? `${filtered.length} di ${contacts.length} clienti` : `${contacts.length} clienti`}
            </div>
          </div>
          <BtnPrimary onClick={()=>{ setFormError(""); setAddModalOpen(true); }}>+ Aggiungi</BtnPrimary>
        </div>
        {/* Search — full width su mobile */}
        <div style={{position:'relative'}}>
          <svg style={{position:'absolute',left:9,top:'50%',transform:'translateY(-50%)',width:13,height:13,color:T.muted,pointerEvents:'none'}} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/>
          </svg>
          <input
            type="text" placeholder="Cerca cliente..."
            value={searchQuery} onChange={e=>setSearchQuery(e.target.value)}
            style={{width:'100%',boxSizing:'border-box',padding:'8px 28px 8px 28px',border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm,background:T.surface,color:T.ink,fontSize: 14,fontFamily:"var(--font-ui)",outline:'none'}}
          />
          {searchQuery && (
            <button onClick={()=>setSearchQuery("")} style={{position:'absolute',right:8,top:'50%',transform:'translateY(-50%)',background:'none',border:'none',cursor:'pointer',color:T.muted,fontSize:15,lineHeight:1,padding:0}}>×</button>
          )}
        </div>
      </div>

      {error && <div style={{fontFamily:"var(--font-ui)",fontSize: 13,color:T.red,marginBottom:16}}>{error}</div>}

      {contacts.length===0 ? (
        <div style={{background:T.surface,border:`1px solid ${T.border}`,borderRadius: T.radius, backdropFilter: T.blurSm, WebkitBackdropFilter: T.blurSm, boxShadow: T.shadow, padding:'48px 0',textAlign:'center'}}>
          <div style={{fontFamily:"var(--font-ui)",fontSize: 13,color:T.muted,lineHeight:1.8}}>
            Nessun cliente ancora.<br/>
            I clienti vengono salvati automaticamente quando crei un progetto o una commessa.
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div style={{background:T.surface,border:`1px solid ${T.border}`,borderRadius: T.radius, backdropFilter: T.blurSm, WebkitBackdropFilter: T.blurSm, boxShadow: T.shadow, padding:'32px 0',textAlign:'center',fontFamily:"var(--font-ui)",fontSize: 13,color:T.muted}}>
          Nessun cliente trovato per "{searchQuery}"
        </div>
      ) : (
        <ClientiLista clienti={filtered} getProjects={getProjects} getCommesse={getCommesse}
          expandedId={expandedId} setExpandedId={setExpandedId} onDelete={handleDelete} navigate={navigate} isMobile={isMobile} />
      )}

      {/* Modal aggiungi cliente */}

      {addModalOpen && (
        <div style={{position:'fixed',inset:0,zIndex:50,display:'flex',alignItems:'center',justifyContent:'center',background:'rgba(14,14,13,0.5)',padding:16}}>
          <div style={{width:'100%',maxWidth:400,background:T.glassBg,backdropFilter:T.blur,WebkitBackdropFilter:T.blur,border:`1px solid ${T.glassBorder}`,borderRadius: T.radius, boxShadow: T.shadowLg, padding:28}}>
            <div style={{fontSize:15,fontWeight:600,color:T.ink,marginBottom:4}}>Aggiungi Cliente</div>
            <div style={{fontFamily:"var(--font-ui)",fontSize: 12,color:T.muted,marginBottom:20}}>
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
              {formError && <div style={{fontFamily:"var(--font-ui)",fontSize: 13,color:T.red}}>{formError}</div>}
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
