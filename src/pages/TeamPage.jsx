import { useEffect, useMemo, useState } from "react";
import GlidePills from "../components/GlidePills";
import HoldButton from "../components/HoldButton";
import ProgressLabel from "../components/ProgressLabel";
import { usePageTitleOnMount } from "../hooks/usePageTitle";
import { usePermissions } from "../hooks/usePermissions";
import { usePlan } from "../hooks/usePlan";
import { useStudio } from "../hooks/useStudio";
import { getOrCreateTeamMember, supabase } from "../lib/supabase";
import { formatOre } from "../lib/utils";
import { ROLE_OPTIONS, ROLE_LABELS, ROLE_DESCRIPTIONS, PERMISSION_SECTIONS } from "../hooks/usePermissions";
import { useTheme } from "../contexts/ThemeContext";
import { useIsMobile } from "../hooks/useIsMobile";
import { useEscKey } from "../hooks/useEscKey";
import SlidingTabs from "../components/SlidingTabs";
import { useToast } from "../contexts/ToastContext";
import Toggle from "../components/Toggle";

// ── COLORI / HELPERS ─────────────────────────────────────────────
const PREDEFINED_COLORS = ["#13315C","#1a6b3c","#7c3aed","#b45309","#be185d","#0e7490","#0a84ff","#30d158","#ff9f0a","#ff453a","#bf5af2","#64d2ff"];

const PERM_SUMMARY = {
  "Owner":                 ["Tutto — gestione completa"],
  "Partner":               ["Tutto — stesso del Titolare"],
  "Project Manager":       ["Progetti e commesse", "Finanziari e report", "Timesheet team"],
  "Architetto":            ["Progetti (lettura)", "Task e timesheet propri"],
  "Ingegnere":             ["Progetti (lettura)", "Task e timesheet propri"],
  "Collaboratore Interno": ["Task assegnate", "Timesheet proprio"],
  "Collaboratore Esterno": ["Task assegnate", "Timesheet proprio"],
};

const ROLE_BASE_PERMS = {
  "Owner":                 { canViewProjects:true, canCreateProjects:true, canEditProjects:true, canArchiveProjects:true, canViewCommesse:true, canManageCommesse:true, canViewFinancials:true, canViewReport:true, canViewMonitoraggio:true, canCompleteOwnTask:true, canViewAllTimesheets:true, canEditTask:true, canAssignTasks:true, canManageUsers:true, canManageSettings:true, canDeleteAnything:true, canViewReportCantiere:true, canManageReportCantiere:true, canViewOfferte:true, canManageOfferte:true },
  "Partner":               { canViewProjects:true, canCreateProjects:true, canEditProjects:true, canArchiveProjects:true, canViewCommesse:true, canManageCommesse:true, canViewFinancials:true, canViewReport:true, canViewMonitoraggio:true, canCompleteOwnTask:true, canViewAllTimesheets:true, canEditTask:true, canAssignTasks:true, canManageUsers:true, canManageSettings:true, canDeleteAnything:true, canViewReportCantiere:true, canManageReportCantiere:true, canViewOfferte:true, canManageOfferte:true },
  "Project Manager":       { canViewProjects:true, canCreateProjects:true, canEditProjects:true, canArchiveProjects:false, canViewCommesse:true, canManageCommesse:true, canViewFinancials:true, canViewReport:true, canViewMonitoraggio:true, canCompleteOwnTask:true, canViewAllTimesheets:true, canEditTask:true, canAssignTasks:true, canManageUsers:false, canManageSettings:false, canDeleteAnything:false, canViewReportCantiere:true, canManageReportCantiere:true, canViewOfferte:true, canManageOfferte:true },
  "Architetto":            { canViewProjects:true, canCreateProjects:false, canEditProjects:false, canArchiveProjects:false, canViewCommesse:false, canManageCommesse:false, canViewFinancials:false, canViewReport:false, canViewMonitoraggio:false, canCompleteOwnTask:true, canViewAllTimesheets:false, canEditTask:true, canAssignTasks:false, canManageUsers:false, canManageSettings:false, canDeleteAnything:false, canViewReportCantiere:true, canManageReportCantiere:false, canViewOfferte:true, canManageOfferte:false },
  "Ingegnere":             { canViewProjects:true, canCreateProjects:false, canEditProjects:false, canArchiveProjects:false, canViewCommesse:false, canManageCommesse:false, canViewFinancials:false, canViewReport:false, canViewMonitoraggio:false, canCompleteOwnTask:true, canViewAllTimesheets:false, canEditTask:true, canAssignTasks:false, canManageUsers:false, canManageSettings:false, canDeleteAnything:false, canViewReportCantiere:true, canManageReportCantiere:false, canViewOfferte:true, canManageOfferte:false },
  "Collaboratore Interno": { canViewProjects:true, canCreateProjects:false, canEditProjects:false, canArchiveProjects:false, canViewCommesse:false, canManageCommesse:false, canViewFinancials:false, canViewReport:false, canViewMonitoraggio:false, canCompleteOwnTask:true, canViewAllTimesheets:false, canEditTask:true, canAssignTasks:false, canManageUsers:false, canManageSettings:false, canDeleteAnything:false, canViewReportCantiere:true, canManageReportCantiere:false, canViewOfferte:true, canManageOfferte:false },
  "Collaboratore Esterno": { canViewProjects:false, canCreateProjects:false, canEditProjects:false, canArchiveProjects:false, canViewCommesse:false, canManageCommesse:false, canViewFinancials:false, canViewReport:false, canViewMonitoraggio:false, canCompleteOwnTask:true, canViewAllTimesheets:false, canEditTask:true, canAssignTasks:false, canManageUsers:false, canManageSettings:false, canDeleteAnything:false, canViewReportCantiere:true, canManageReportCantiere:false, canViewOfferte:true, canManageOfferte:false },
};

function getInitials(name) {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

const AVATAR_COLORS = ["#13315C","#1a6b3c","#7c3aed","#b45309","#be185d","#0e7490"];
function avatarColor(seed = "") {
  let h = 0; for (let i = 0; i < seed.length; i++) h = seed.charCodeAt(i) + ((h << 5) - h);
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length];
}

function getMondayISODate() {
  const now = new Date(); const day = now.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  now.setDate(now.getDate() + diff); now.setHours(0,0,0,0);
  return now.toISOString().slice(0, 10);
}

// ── UI ATOMS ─────────────────────────────────────────────────────
function FieldLabel({ children }) {
  const { T } = useTheme();
  return <div style={{ fontSize:13, fontWeight:600, color:T.muted, marginBottom:6 }}>{children}</div>;
}
function Input({ value, onChange, type = "text", required, placeholder }) {
  const { T } = useTheme();
  const [focus, setFocus] = useState(false);
  return (
    <input type={type} value={value} onChange={onChange} required={required} placeholder={placeholder}
      onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
      style={{ width:'100%', padding:'10px 14px', boxSizing:'border-box', border:`0.5px solid ${focus ? T.navy : T.borderMd}`, borderRadius:12, background:T.surface, color:T.ink, fontSize:15, fontFamily:"var(--font-ui)", outline:'none' }} />
  );
}
function BtnPrimary({ children, onClick, disabled, type = "button" }) {
  const { T } = useTheme();
  return (
    <button type={type} onClick={onClick} disabled={disabled} style={{ background:T.navy, color:'#fff', border:'none', borderRadius:99, fontFamily:"var(--font-ui)", fontSize:14, fontWeight:600, height:40, padding:'0 20px', cursor:disabled ? 'not-allowed' : 'pointer', opacity:disabled ? 0.6 : 1, whiteSpace:'nowrap' }}>
      {children}
    </button>
  );
}
function BtnGhost({ children, onClick, disabled }) {
  const { T } = useTheme();
  return (
    <button type="button" onClick={onClick} disabled={disabled} style={{ background:'transparent', border:`0.5px solid ${T.borderMd}`, borderRadius:99, color:T.ink, fontFamily:"var(--font-ui)", fontSize:14, fontWeight:600, height:40, padding:'0 20px', cursor:disabled ? 'not-allowed' : 'pointer', opacity:disabled ? 0.5 : 1 }}>
      {children}
    </button>
  );
}

function RoleBadge({ role }) {
  const { T } = useTheme();
  const isTop = role === "Owner" || role === "Partner";
  const isPM  = role === "Project Manager";
  const c = isTop ? T.navy : isPM ? '#7c3aed' : T.muted;
  return (
    <span style={{ fontSize:12, fontWeight:600, padding:'2px 10px', borderRadius:99, color:c, background:`color-mix(in srgb, ${c} 12%, transparent)`, display:'inline-block', whiteSpace:'nowrap', flexShrink:0 }}>
      {ROLE_LABELS[role] || role}
    </span>
  );
}

// ── MAIN COMPONENT ───────────────────────────────────────────────
export default function TeamPage() {
  usePageTitleOnMount("Team");
  const { T } = useTheme();
  const showToast = useToast();
  const isMobile = useIsMobile();
  const { studioId, loading: studioLoading, teamMember: currentMember } = useStudio();
  const permissions = usePermissions();
  const { plan, canAddUser } = usePlan();

  // ── dati ────────────────────────────────────────────────────────
  const [members, setMembers]             = useState([]);
  const [statsByMember, setStatsByMember] = useState({});
  const [loading, setLoading]             = useState(true);
  const [error, setError]                 = useState("");
  const [annoFiltro, setAnnoFiltro]       = useState(new Date().getFullYear());

  // ── selezione/editing ────────────────────────────────────────────
  const [selectedMember, setSelectedMember] = useState(null);
  const [editRole, setEditRole]             = useState("");
  const [editColor, setEditColor]           = useState("");
  const [editPerms, setEditPerms]           = useState({});
  const [activeTab, setActiveTab]           = useState("role");
  // profilo
  const [editTelefono, setEditTelefono]             = useState("");
  const [editSpecializzazione, setEditSpecializzazione] = useState("");
  const [editAvatarUrl, setEditAvatarUrl]           = useState("");
  const [saving, setSaving]                 = useState(false);
  const [confirmRemove, setConfirmRemove]   = useState(false);
  const [removing, setRemoving]             = useState(false);

  // ── modale aggiungi ──────────────────────────────────────────────
  const [modalOpen, setModalOpen] = useState(false);
  useEscKey(() => setModalOpen(false), modalOpen);
  const [formError, setFormError] = useState("");
  const [formData, setFormData]   = useState({ user_name:"", user_email:"", role_internal:"Architetto" });
  const [studioInviteCode, setStudioInviteCode] = useState("");

  // ── load ─────────────────────────────────────────────────────────
  const loadData = async (anno) => {
    if (!studioId) return;
    setLoading(true); setError("");
    const currentAnno = anno ?? annoFiltro;
    const monday = getMondayISODate();
    const sundayDate = new Date(monday); sundayDate.setDate(sundayDate.getDate() + 6);
    const sunday = sundayDate.toISOString().slice(0, 10);

    const [{ data: authData, error: authError }, membersR, weekTsR, tasksR] = await Promise.all([
      supabase.auth.getUser(),
      supabase.from("team_members").select("*").eq("studio", studioId).order("user_name", { ascending: true }),
      supabase.from("timesheet").select("team_member,hours").is("deleted_at", null).gte("date", monday).lte("date", sunday),
      supabase.from("tasks").select("assigned_member,status,project_id").eq("studio", studioId).is("deleted_at", null),
    ]);

    if (authError || !authData?.user?.id) { setError(authError?.message || "Utente non autenticato."); setLoading(false); return; }
    if (membersR.error) { setError(membersR.error.message); setLoading(false); return; }

    const loadedMembers = membersR.data ?? [];
    const stats = {};
    loadedMembers.forEach(m => { stats[m.id] = { weeklyHours:0, activeTasks:0, totalTasks:0, completedTasks:0, projectsSet:new Set() }; });
    (weekTsR.data ?? []).forEach(e => { if (stats[e.team_member]) stats[e.team_member].weeklyHours += Number(e.hours) || 0; });
    (tasksR.data ?? []).forEach(t => {
      if (!stats[t.assigned_member]) return;
      stats[t.assigned_member].totalTasks += 1;
      if (t.status === "completed") stats[t.assigned_member].completedTasks += 1;
      else stats[t.assigned_member].activeTasks += 1;
      if (t.project_id) stats[t.assigned_member].projectsSet.add(t.project_id);
    });
    const normalized = {};
    Object.entries(stats).forEach(([id, v]) => {
      normalized[id] = { weeklyHours:v.weeklyHours, activeTasks:v.activeTasks, totalTasks:v.totalTasks, completedTasks:v.completedTasks, projects:v.projectsSet.size };
    });

    let current = loadedMembers.find(m => m.user_account === authData.user.id);
    if (!current) {
      try { current = await getOrCreateTeamMember(authData.user); loadedMembers.push(current); }
      catch (e) { setError(e.message); setLoading(false); return; }
    }
    setMembers(loadedMembers);
    setStatsByMember(normalized);
    // aggiorna anche il pannello di dettaglio se aperto
    setSelectedMember(prev => prev ? loadedMembers.find(m => m.id === prev.id) || null : null);
    setLoading(false);
  };

  useEffect(() => { if (studioId) loadData(annoFiltro); }, [studioId, annoFiltro]);
  useEffect(() => {
    if (!studioId) return;
    supabase.from("studios").select("invite_code").eq("id", studioId).maybeSingle()
      .then(({ data }) => setStudioInviteCode(data?.invite_code ?? ""));
  }, [studioId]);

  const cards = useMemo(() => members.map(m => {
    const s = statsByMember[m.id] ?? { weeklyHours:0, activeTasks:0, projects:0, completedTasks:0, totalTasks:0 };
    const progress = s.totalTasks > 0 ? Math.round((s.completedTasks / s.totalTasks) * 100) : 0;
    return { member:m, stats:s, progress };
  }), [members, statsByMember]);

  // Ore attese a oggi: 8 h per giorno lavorativo già iniziato (lun-ven)
  const attese = (() => { const g = new Date().getDay(); return (g === 0 || g === 6 ? 5 : g) * 8; })();
  const oreTeam = useMemo(() => cards.reduce((t, c) => t + (c.stats.weeklyHours || 0), 0), [cards]);
  const indietro = useMemo(() => cards.filter(c => c.stats.weeklyHours < attese).sort((x, y) => x.stats.weeklyHours - y.stats.weeklyHours), [cards, attese]);

  // ── apertura pannello ─────────────────────────────────────────────
  const openMember = (m) => {
    setSelectedMember(m);
    setEditRole(m.role_internal || "Architetto");
    setEditColor(m.color || PREDEFINED_COLORS[0]);
    setEditPerms(m.custom_permissions || {});
    setEditTelefono(m.telefono || "");
    setEditSpecializzazione(m.specializzazione || "");
    setEditAvatarUrl(m.avatar_url || "");
    setActiveTab("role");
    setConfirmRemove(false);
  };

  // ── salvataggio ruolo ─────────────────────────────────────────────
  const handleSaveRole = async () => {
    if (!selectedMember || selectedMember.id === currentMember?.id) return;
    setSaving(true);
    const { error: e } = await supabase.from("team_members").update({ role_internal:editRole, custom_permissions:null }).eq("id", selectedMember.id);
    if (e) { showToast("Errore: " + e.message); setSaving(false); return; }
    setMembers(p => p.map(m => m.id === selectedMember.id ? { ...m, role_internal:editRole, custom_permissions:null } : m));
    setSelectedMember(p => ({ ...p, role_internal:editRole, custom_permissions:null }));
    setEditPerms({});
    setSaving(false);
    showToast("Ruolo aggiornato", "success");
  };

  // ── salvataggio permessi ──────────────────────────────────────────
  const handleSavePerms = async () => {
    if (!selectedMember || selectedMember.id === currentMember?.id) return;
    setSaving(true);
    const base = ROLE_BASE_PERMS[editRole] || ROLE_BASE_PERMS["Collaboratore Interno"];
    const overrides = {};
    for (const [k, v] of Object.entries(editPerms)) {
      if (base[k] !== undefined && base[k] !== v) overrides[k] = v;
    }
    const toSave = Object.keys(overrides).length > 0 ? overrides : null;
    const { error: e } = await supabase.from("team_members").update({ custom_permissions:toSave }).eq("id", selectedMember.id);
    if (e) { showToast("Errore: " + e.message); setSaving(false); return; }
    setMembers(p => p.map(m => m.id === selectedMember.id ? { ...m, custom_permissions:toSave } : m));
    setSelectedMember(p => ({ ...p, custom_permissions:toSave }));
    setSaving(false);
    showToast("Permessi salvati", "success");
  };

  // ── salvataggio colore ────────────────────────────────────────────
  const handleSaveColor = async () => {
    if (!selectedMember) return;
    setSaving(true);
    const { error: e } = await supabase.from("team_members").update({ color:editColor }).eq("id", selectedMember.id);
    if (e) { showToast("Errore: " + e.message); setSaving(false); return; }
    setMembers(p => p.map(m => m.id === selectedMember.id ? { ...m, color:editColor } : m));
    setSelectedMember(p => ({ ...p, color:editColor }));
    setSaving(false);
    showToast("Colore aggiornato", "success");
  };

  // ── salvataggio profilo ────────────────────────────────────────────
  const handleSaveProfilo = async () => {
    if (!selectedMember) return;
    setSaving(true);
    const payload = { telefono: editTelefono||null, specializzazione: editSpecializzazione||null, avatar_url: editAvatarUrl||null };
    const { error: e } = await supabase.from("team_members").update(payload).eq("id", selectedMember.id);
    if (e) { showToast("Errore: " + e.message); setSaving(false); return; }
    setMembers(p => p.map(m => m.id === selectedMember.id ? { ...m, ...payload } : m));
    setSelectedMember(p => ({ ...p, ...payload }));
    setSaving(false);
    showToast("Profilo aggiornato", "success");
  };

  // ── rimozione utente ──────────────────────────────────────────────
  const handleRemoveUser = async () => {
    if (!selectedMember) return;
    setRemoving(true);
    const { error: e } = await supabase.from("team_members").delete().eq("id", selectedMember.id);
    if (e) { showToast("Errore: " + e.message); setRemoving(false); return; }
    setMembers(p => p.filter(m => m.id !== selectedMember.id));
    setSelectedMember(null);
    setConfirmRemove(false);
    showToast("Membro rimosso", "success");
    setRemoving(false);
  };

  // ── aggiungi membro ───────────────────────────────────────────────
  const handleSaveMember = async (e) => {
    e.preventDefault(); setFormError("");
    if (!formData.user_name.trim() || !formData.user_email.trim() || !formData.role_internal) { setFormError("Compila tutti i campi."); return; }
    if (!canAddUser(members.length)) {
      setFormError(`Piano ${plan.name}: hai raggiunto il limite di ${plan.maxUsers} utenti.`);
      return;
    }
    setSaving(true);
    const { data, error: iErr } = await supabase.from("team_members").insert({ user_name:formData.user_name.trim(), user_email:formData.user_email.trim(), role_internal:formData.role_internal, studio:studioId }).select("*").single();
    if (iErr) { setFormError(iErr.message); setSaving(false); return; }
    setMembers(p => [...p, data].sort((a, b) => a.user_name.localeCompare(b.user_name, "it")));
    setStatsByMember(p => ({ ...p, [data.id]:{ weeklyHours:0, activeTasks:0, totalTasks:0, completedTasks:0, projects:0 } }));

    setSaving(false); setModalOpen(false);
    showToast("Membro aggiunto — comunicagli il codice studio per registrarsi", "success");
  };

  const canEditRoles = currentMember?.role_internal === "Owner" || currentMember?.role_internal === "Partner";
  const isOwnProfile = selectedMember?.id === currentMember?.id;

  // ── avvisi offerte in attesa (30/60 giorni): chi li riceve ─────────
  const [savingAlert, setSavingAlert] = useState(null);
  // Solo il Titolare decide chi riceve gli avvisi
  const canSetAlertOfferte = currentMember?.role_internal === "Owner";
  const toggleAlertOfferte = async (m) => {
    if (!canSetAlertOfferte || savingAlert) return;
    const next = !(m.alert_offerte === true);
    setSavingAlert(m.id);
    const { error: e } = await supabase.from("team_members").update({ alert_offerte: next }).eq("id", m.id);
    setSavingAlert(null);
    if (e) {
      const manca = /alert_offerte/.test(e.message || "");
      showToast(manca ? "Manca la colonna alert_offerte: esegui lo script SQL in Supabase." : "Errore: " + e.message);
      return;
    }
    setMembers(p => p.map(x => x.id === m.id ? { ...x, alert_offerte: next } : x));
    setSelectedMember(p => p && p.id === m.id ? { ...p, alert_offerte: next } : p);
    // allinea il membro corrente nel contesto condiviso (la Dashboard lo legge da lì)
    if (m.id === currentMember?.id && currentMember) currentMember.alert_offerte = next;
  };

  // ── stili comuni ──────────────────────────────────────────────────
  const statSt  = { background:T.bg, border:`0.5px solid ${T.border}`, padding:'12px 14px', borderRadius:14 };
  const statLbl = { fontSize:12, color:T.muted, marginBottom:4 };
  const statVal = { fontSize:20, fontWeight:700, color:T.ink, letterSpacing:'-0.02em', fontFamily:"var(--font-ui)" };
  const tabBtn  = (active) => ({ padding:'8px 16px', border:'none', background:'transparent', cursor:'pointer', fontFamily:"var(--font-label)", fontSize:10, letterSpacing:'0.15em', textTransform:'uppercase', color:active ? T.navy : T.muted, borderBottom:`1.5px solid ${active ? T.navy : 'transparent'}`, marginBottom:-0.5 });

  if (studioLoading || !studioId || loading) return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'center', height:240, fontFamily:"var(--font-label)", fontSize:11, color:T.muted }}>Caricamento team...</div>
  );
  if (error) return (
    <div style={{ border:`0.5px solid ${T.border}`, borderRadius: T.radiusSm, background:T.surface, padding:32, color:T.red, fontSize:13 }}>Errore: {error}</div>
  );

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:16 }}>

      {/* ── HEADER ── */}
      <div style={{ display:'flex', alignItems: isMobile ? 'flex-start' : 'flex-end', justifyContent:'space-between', flexWrap:'wrap', gap:12 }}>
        <div style={{ minWidth:0 }}>
          <div style={{ fontSize: isMobile ? 26 : 30, fontWeight: 700, letterSpacing: '-0.025em', color:T.ink }}>Team</div>
          <div style={{ fontSize:15, color:T.muted, marginTop:4 }}>
            {members.length} {members.length === 1 ? 'persona' : 'persone'} · {formatOre(oreTeam)} segnate questa settimana
          </div>
        </div>
        <div style={{ display:'flex', alignItems:'center', gap:10 }}>
          {selectedMember && (
            <BtnGhost onClick={() => setSelectedMember(null)}>‹ Tutto il team</BtnGhost>
          )}
          {permissions.canManageUsers && (
            <BtnPrimary onClick={() => { setFormError(""); setFormData({ user_name:"", user_email:"", role_internal:"Architetto" }); setModalOpen(true); }}>
              + Aggiungi membro
            </BtnPrimary>
          )}
        </div>
      </div>

      {/* ── BODY: elenco (nessuna selezione) o split view ── */}
      {!selectedMember ? (
        <div className="asm-split asm-fade-in" style={{ "--aside-offset": "0px" }}>

          <div className="asm-split-main" style={{ minWidth:0 }}>
            {cards.length === 0 ? (
              <div className="glass-card" style={{ padding:'48px 32px', textAlign:'center' }}>
                <div style={{ fontSize:17, fontWeight:600, color:T.ink }}>Nessun membro</div>
                <div style={{ fontSize:14, color:T.muted, marginTop:8 }}>Aggiungi i colleghi per assegnare task e vedere le ore.</div>
              </div>
            ) : (
              <div className="glass-card" style={{ padding:'4px 0', overflow:'hidden' }}>
                {!isMobile && (
                  <div style={{ display:'grid', gridTemplateColumns:'minmax(0,1fr) 200px 90px 20px', columnGap:16, padding:'10px 16px 6px', fontSize:12, color:T.muted }}>
                    <span>Persona</span><span>Ore questa settimana</span><span style={{ textAlign:'right' }}>Task aperte</span><span />
                  </div>
                )}
                {cards.map(({ member:m, stats:st }, i) => {
                  const pct = Math.min(100, st.weeklyHours / 40 * 100);
                  const sotto = st.weeklyHours < attese;
                  return (
                    <div key={m.id} className="glass-row" role={canEditRoles ? 'button' : undefined} tabIndex={canEditRoles ? 0 : undefined}
                      onClick={() => canEditRoles && openMember(m)}
                      onKeyDown={e => { if (canEditRoles && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openMember(m); } }}
                      style={{ display:'grid', gridTemplateColumns: isMobile ? 'minmax(0,1fr) auto' : 'minmax(0,1fr) 200px 90px 20px', alignItems:'center', columnGap:16, rowGap:10, padding: isMobile ? '14px 16px' : '12px 16px', borderTop: (i || !isMobile) ? `0.5px solid ${T.border}` : 'none', cursor: canEditRoles ? 'pointer' : 'default' }}>
                      <div style={{ display:'flex', alignItems:'center', gap:12, minWidth:0 }}>
                        <div style={{ width:40, height:40, borderRadius:'50%', background:m.color || avatarColor(m.user_name || m.user_email || ""), flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center', fontSize:14, fontWeight:600, color:'#fff' }}>
                          {getInitials(m.user_name || m.user_email)}
                        </div>
                        <div style={{ minWidth:0 }}>
                          <div style={{ fontSize:15, fontWeight:600, color:T.ink, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                            {m.user_name || "—"}
                            {m.id === currentMember?.id && <span style={{ fontSize:13, fontWeight:500, color:T.muted, marginLeft:6 }}>tu</span>}
                          </div>
                          <div style={{ display:'flex', alignItems:'center', gap:8, marginTop:3, minWidth:0 }}>
                            <RoleBadge role={m.role_internal} />
                            {!isMobile && <span style={{ fontSize:13, color:T.muted, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{st.projects === 1 ? '1 progetto' : `${st.projects} progetti`}</span>}
                          </div>
                        </div>
                      </div>
                      {isMobile ? (
                        <div style={{ textAlign:'right' }}>
                          <div style={{ fontSize:15, fontWeight:650, color: sotto ? T.muted : T.ink }}>{formatOre(st.weeklyHours)}</div>
                          <div style={{ fontSize:12, color:T.muted }}>{st.activeTasks} task</div>
                        </div>
                      ) : (<>
                        <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                          <div style={{ flex:1, height:8, borderRadius:99, background:T.border, overflow:'hidden' }}>
                            <div style={{ height:'100%', width:`${pct}%`, borderRadius:99, background: pct >= 100 ? T.green : T.navy, transition:'width .4s' }} />
                          </div>
                          <span style={{ width:58, textAlign:'right', fontSize:14, fontWeight:600, color: st.weeklyHours === 0 ? T.red : T.ink }}>{formatOre(st.weeklyHours)}</span>
                        </div>
                        <div style={{ textAlign:'right', fontSize:15, fontWeight:600, color:T.ink }}>{st.activeTasks}</div>
                        <span style={{ color:T.muted, fontSize:18, visibility: canEditRoles ? 'visible' : 'hidden' }}>›</span>
                      </>)}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <aside className="asm-split-aside" style={{ display:'flex', flexDirection:'column', gap:14 }}>
            <div className="glass-card" style={{ padding:'18px 20px', display:'flex', flexDirection:'column', gap:12 }}>
              <div>
                <div style={{ fontSize:13, color:T.muted }}>Ore del team questa settimana</div>
                <div style={{ fontSize:30, fontWeight:700, letterSpacing:'-0.02em', color:T.ink, marginTop:2 }}>{formatOre(oreTeam)}</div>
                <div style={{ fontSize:13, color:T.muted, marginTop:2 }}>
                  su {formatOre(attese * members.length)} attese a oggi{members.length ? ` · media ${formatOre(oreTeam / members.length)} a testa` : ''}
                </div>
              </div>
              <div style={{ height:10, borderRadius:99, background:T.border, overflow:'hidden' }}>
                <div style={{ height:'100%', width:`${Math.min(100, attese * members.length ? oreTeam / (attese * members.length) * 100 : 0)}%`, background:T.navy, borderRadius:99, transition:'width .4s' }} />
              </div>
              <div style={{ display:'flex', justifyContent:'space-between', fontSize:13, color:T.muted }}>
                <span>Posti del piano</span>
                <span style={{ color: members.length >= plan.maxUsers && plan.maxUsers !== Infinity ? T.red : T.ink, fontWeight:600 }}>
                  {members.length} di {plan.maxUsers === Infinity ? '∞' : plan.maxUsers}
                </span>
              </div>
            </div>

            <div className="glass-card" style={{ padding:'16px 20px' }}>
              {indietro.length === 0 ? (
                <div style={{ display:'flex', alignItems:'center', gap:12 }}>
                  <div style={{ width:36, height:36, borderRadius:99, background:`color-mix(in srgb, ${T.green} 14%, transparent)`, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={T.green} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
                  </div>
                  <div>
                    <div style={{ fontSize:15, fontWeight:650, color:T.ink }}>Tutti in pari con le ore</div>
                    <div style={{ fontSize:13, color:T.muted, marginTop:2 }}>Nessuno è sotto le ore attese a oggi.</div>
                  </div>
                </div>
              ) : (<>
                <div style={{ fontSize:15, fontWeight:650, color:T.ink }}>Indietro con le ore</div>
                <div style={{ fontSize:13, color:T.muted, marginTop:2, marginBottom:8 }}>Sotto le {formatOre(attese)} attese a oggi</div>
                {indietro.slice(0, 5).map(({ member:m, stats:st }) => (
                  <div key={m.id} style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 0', borderTop:`0.5px solid ${T.border}` }}>
                    <div style={{ width:28, height:28, borderRadius:'50%', background:m.color || avatarColor(m.user_name || ""), flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center', fontSize:11, fontWeight:600, color:'#fff' }}>{getInitials(m.user_name || m.user_email)}</div>
                    <span style={{ flex:1, minWidth:0, fontSize:14, color:T.ink, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{m.user_name || m.user_email}</span>
                    <span style={{ fontSize:13, fontWeight:600, color: st.weeklyHours === 0 ? T.red : T.muted }}>{st.weeklyHours === 0 ? 'nessuna ora' : `manca ${formatOre(attese - st.weeklyHours)}`}</span>
                  </div>
                ))}
              </>)}
            </div>
          </aside>
        </div>

      ) : (

        /* ── SPLIT VIEW: lista compatta + pannello dettaglio ── */
        <div style={{ display:'grid', gridTemplateColumns:isMobile ? '1fr' : '280px 1fr', gap:10, alignItems:'start' }}>

          {/* Lista compatta */}
          <div style={{ display:'flex', flexDirection:'column', gap:6 }}>
            {members.map(m => {
              const isSel = selectedMember?.id === m.id;
              return (
                <button key={m.id} onClick={() => isSel ? setSelectedMember(null) : openMember(m)}
                  style={{ display:'flex', alignItems:'center', gap:10, background:isSel ? T.navyLight : T.surface, border:`0.5px solid ${isSel ? T.navy : T.border}`, borderRadius:14, padding:'10px 12px', cursor:'pointer', textAlign:'left', transition:'all 0.1s', fontFamily:'var(--font-ui)' }}
                  onMouseEnter={e => { if (!isSel) e.currentTarget.style.background = T.bg; }}
                  onMouseLeave={e => { e.currentTarget.style.background = isSel ? T.navyLight : T.surface; }}
                >
                  <div style={{ width:34, height:34, borderRadius:'50%', background:m.color || avatarColor(m.user_name || ""), flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center', fontSize:11, fontWeight:600, color:'#fff' }}>
                    {getInitials(m.user_name || m.user_email)}
                  </div>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontSize:14, fontWeight:600, color:T.ink, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                      {m.user_name || "Utente"}
                      {m.id === currentMember?.id && <span style={{ fontFamily:"var(--font-label)", fontSize:10, color:T.muted, marginLeft:6 }}>(tu)</span>}
                    </div>
                    <div style={{ marginTop:4 }}><RoleBadge role={m.role_internal} /></div>
                  </div>
                  {statsByMember[m.id]?.weeklyHours > 0 && (
                    <div style={{ textAlign:'right', flexShrink:0 }}>
                      <div style={{ fontSize:13, color:T.navy, fontWeight:650 }}>
                        {formatOre(statsByMember[m.id].weeklyHours)}
                      </div>
                      <div style={{ fontSize:11, color:T.muted }}>sett.</div>
                    </div>
                  )}
                  <span style={{ color:T.muted, fontSize:14 }}>{isSel ? '×' : '›'}</span>
                </button>
              );
            })}
          </div>

          {/* Pannello dettaglio */}
          {(() => {
            const s = statsByMember[selectedMember.id] ?? { weeklyHours:0, activeTasks:0, projects:0, completedTasks:0, totalTasks:0 };
            const progress = s.totalTasks > 0 ? Math.round((s.completedTasks / s.totalTasks) * 100) : 0;
            const base = ROLE_BASE_PERMS[editRole] || ROLE_BASE_PERMS["Collaboratore Interno"];
            const effective = { ...base, ...editPerms };
            const hasCustom = selectedMember?.custom_permissions && Object.keys(selectedMember.custom_permissions).length > 0;

            return (
              <div className="glass-card" style={{ padding:'20px 24px' }}>

                {/* Header membro */}
                <div style={{ display:'flex', alignItems:'center', gap:16, marginBottom:20, paddingBottom:16, borderBottom:`0.5px solid ${T.border}` }}>
                  <div style={{ width:48, height:48, borderRadius:'50%', background:editColor, flexShrink:0, display:'flex', alignItems:'center', justifyContent:'center', fontSize:15, fontWeight:600, color:'#fff' }}>
                    {getInitials(selectedMember.user_name || selectedMember.user_email)}
                  </div>
                  <div>
                    <div style={{ fontSize:20, fontWeight:700, color:T.ink, letterSpacing:'-0.01em' }}>{selectedMember.user_name || "Utente"}</div>
                    <div style={{ fontSize:13, color:T.muted, marginTop:2 }}>{selectedMember.user_email}</div>
                  </div>
                </div>

                {/* Stats mini */}
                <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(90px, 1fr))', gap:8, marginBottom:8 }}>
                  <div style={statSt}><div style={statLbl}>Ore sett.</div><div style={statVal}>{formatOre(s.weeklyHours)}</div></div>
                  <div style={statSt}><div style={statLbl}>Task attivi</div><div style={statVal}>{s.activeTasks}</div></div>
                  <div style={statSt}><div style={statLbl}>Progetti</div><div style={statVal}>{s.projects}</div></div>
                </div>
                <div style={{ marginBottom:20 }}>
                  <div style={{ display:'flex', justifyContent:'space-between', fontSize:13, color:T.muted, marginBottom:6 }}>
                    <span>Task completate</span><span>{s.completedTasks} di {s.totalTasks}</span>
                  </div>
                  <div style={{ height:8, borderRadius:99, background:T.border, overflow:'hidden' }}>
                    <div style={{ height:'100%', borderRadius:99, background:T.navy, width:`${progress}%`, transition:'width 0.3s' }}/>
                  </div>
                </div>

                {/* Avvisi offerte in attesa — lo decide solo il Titolare */}
                {canSetAlertOfferte && (() => {
                  const on = selectedMember.alert_offerte === true;
                  return (
                    <div style={{ display:'flex', alignItems:'center', gap:14, padding:'14px 16px', marginBottom:20, background:T.bg, border:`0.5px solid ${T.border}`, borderRadius:14 }}>
                      <div style={{ flex:1, minWidth:0 }}>
                        <div style={{ fontSize:15, fontWeight:600, color:T.ink }}>Avvisi offerte in attesa</div>
                        <div style={{ fontSize:13, color:T.muted, marginTop:3, lineHeight:1.5 }}>
                          Riceve un avviso quando un'offerta è ancora in attesa dopo 30 e 60 giorni, e la vede in Dashboard.
                        </div>
                      </div>
                      <Toggle checked={on} label="Avvisi offerte in attesa" busy={!!savingAlert} onChange={() => toggleAlertOfferte(selectedMember)} />
                    </div>
                  );
                })()}

                {/* Tabs gestione */}
                <div style={{ borderTop:`0.5px solid ${T.border}`, paddingTop:16 }}>
                  <div style={{ marginBottom:20 }}>
                    <SlidingTabs
                      tabs={[
                        { key:"role",    label:"Ruolo" },
                        { key:"perms",   label:"Permessi" },
                        { key:"color",   label:"Colore" },
                        { key:"profilo", label:"Profilo" },
                      ]}
                      active={activeTab}
                      onChange={setActiveTab}
                    />
                  </div>

                  {/* ── TAB: Ruolo ── */}
                  {activeTab === "role" && (
                    <div>
                      {!canEditRoles && (
                        <div style={{ fontSize:13, color:T.muted, padding:'10px 14px', background:T.bg, border:`0.5px solid ${T.border}`, borderRadius:12, marginBottom:16 }}>
                          Solo il Titolare o un Partner possono modificare i ruoli.
                        </div>
                      )}
                      {isOwnProfile && (
                        <div style={{ fontSize:13, color:T.muted, padding:'10px 14px', background:T.bg, border:`0.5px solid ${T.border}`, borderRadius:12, marginBottom:16 }}>
                          Non puoi modificare il tuo stesso ruolo.
                        </div>
                      )}
                      <GlidePills style={{ display:'flex', flexDirection:'column', gap:6 }} pillStyle={{ zIndex: 2, background: T.navyLight, boxShadow: `inset 0 0 0 1.5px ${T.navy}`, borderRadius: 14 }}>
                        {ROLE_OPTIONS.map(role => {
                          const isSel = editRole === role;
                          const canClick = canEditRoles && !isOwnProfile;
                          const perms = PERM_SUMMARY[role] || [];
                          return (
                            <button key={role} data-glide-active={isSel} onClick={() => canClick && setEditRole(role)}
                              style={{ padding:'12px 14px', border:`0.5px solid ${T.border}`, borderRadius:14, background:T.surface, cursor:canClick ? 'pointer' : 'not-allowed', textAlign:'left', opacity:canEditRoles ? 1 : 0.6, fontFamily:'var(--font-ui)' }}>
                              <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:4 }}>
                                <span style={{ fontSize:15, fontWeight:650, color:isSel ? T.navy : T.ink }}>{ROLE_LABELS[role]}</span>
                                {isSel && <span style={{ color:T.navy, fontSize:12 }}>✓</span>}
                              </div>
                              <div style={{ fontSize:13, color:T.muted, marginBottom:8 }}>{ROLE_DESCRIPTIONS[role]}</div>
                              <div style={{ display:'flex', flexWrap:'wrap', gap:4 }}>
                                {perms.map(p => (
                                  <span key={p} style={{ fontSize:12, color:isSel ? T.navy : T.muted, background:isSel ? `color-mix(in srgb, ${T.navy} 10%, transparent)` : T.bg, padding:'2px 8px', borderRadius:99 }}>{p}</span>
                                ))}
                              </div>
                            </button>
                          );
                        })}
                      </GlidePills>
                      {canEditRoles && !isOwnProfile && (
                        <div style={{ marginTop:16, display:'flex', justifyContent:'space-between', alignItems:'center', gap:8 }}>
                          {!confirmRemove ? (
                            <button onClick={() => setConfirmRemove(true)}
                              style={{ background:'transparent', color:'#ff453a', border:'0.5px solid #ff453a', fontFamily:"var(--font-ui)", fontSize:14, fontWeight:600, borderRadius:99, padding:'10px 16px', cursor:'pointer' }}>
                              Elimina utente
                            </button>
                          ) : (
                            <div style={{ background:'rgba(255,69,58,0.08)', border:'0.5px solid rgba(255,69,58,0.4)', padding:'10px 16px', flex:1 }}>
                              <div style={{ fontFamily:"var(--font-label)", fontSize:10, color:'#ff453a', marginBottom:8, fontWeight:600 }}>
                                Eliminare {selectedMember.user_name || selectedMember.user_email}?
                              </div>
                              <div style={{ fontFamily:"var(--font-label)", fontSize:10, color:T.muted, marginBottom:10, lineHeight:1.6 }}>
                                Le ore, task e dati inseriti rimarranno. L'account verrà disattivato.
                              </div>
                              <div style={{ display:'flex', gap:6 }}>
                                <HoldButton busy={removing} onConfirm={handleRemoveUser} style={{ fontSize: 10 }}>Sì, elimina</HoldButton>
                                <button onClick={() => setConfirmRemove(false)}
                                  style={{ background:'transparent', color:T.muted, border:`0.5px solid ${T.border}`, borderRadius: T.radiusSm, fontFamily:"var(--font-ui)", fontSize:14, fontWeight:600, borderRadius:99, padding:'10px 16px', cursor:'pointer' }}>
                                  Annulla
                                </button>
                              </div>
                            </div>
                          )}
                          {!confirmRemove && (
                            <button onClick={handleSaveRole} disabled={saving || editRole === selectedMember.role_internal}
                              style={{ background:T.navy, color:T.bg, border:'none', fontFamily:"var(--font-ui)", fontSize:14, fontWeight:600, borderRadius:99, padding:'10px 20px', cursor:saving || editRole === selectedMember.role_internal ? 'not-allowed' : 'pointer', opacity:saving || editRole === selectedMember.role_internal ? 0.5 : 1 }}>
                              <ProgressLabel busy={saving} busyLabel="Salvataggio">Salva ruolo</ProgressLabel>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* ── TAB: Permessi ── */}
                  {activeTab === "perms" && (
                    <div>
                      {(!canEditRoles || isOwnProfile) && (
                        <div style={{ fontSize:13, color:T.muted, padding:'10px 14px', background:T.bg, border:`0.5px solid ${T.border}`, borderRadius:12, marginBottom:16 }}>
                          {!canEditRoles ? "Solo il Titolare o un Partner possono modificare i permessi." : "Non puoi modificare i tuoi stessi permessi."}
                        </div>
                      )}
                      <div style={{ fontSize:13, color:T.muted, marginBottom:16, padding:'10px 14px', background:T.bg, border:`0.5px solid ${T.border}`, borderRadius:12, lineHeight:1.6 }}>
                        Base: <span style={{ color:T.navy, fontWeight:600 }}>{ROLE_LABELS[editRole]}</span>
                        {hasCustom && <span style={{ marginLeft:8, color:'#b45309' }}>· permessi personalizzati attivi</span>}
                        <br/>Le modifiche sovrascrivono i permessi del ruolo.
                      </div>
                      <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
                        {PERMISSION_SECTIONS.map(section => (
                          <div key={section.label} style={{ border:`0.5px solid ${T.border}`, borderRadius:14, background:T.bg, overflow:'hidden' }}>
                            <div style={{ padding:'10px 14px', borderBottom:`0.5px solid ${T.border}`, fontSize:13, fontWeight:650, color:T.ink }}>
                              {section.label}
                            </div>
                            {section.perms.map((perm, i) => {
                              const val = effective[perm.key] ?? false;
                              const isOverride = editPerms[perm.key] !== undefined && editPerms[perm.key] !== base[perm.key];
                              const canEdit = canEditRoles && !isOwnProfile;
                              return (
                                <div key={perm.key} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'10px 14px', borderTop:i > 0 ? `0.5px solid ${T.border}` : 'none', background:isOverride ? (val ? 'rgba(16,185,129,0.04)' : 'rgba(255,69,58,0.04)') : 'transparent' }}>
                                  <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                                    <span style={{ fontSize:14, color:T.ink }}>{perm.label}</span>
                                    {isOverride && <span style={{ fontFamily:"var(--font-label)", fontSize:10, color:'#b45309', letterSpacing:'0.1em', textTransform:'uppercase' }}>modificato</span>}
                                  </div>
                                  <button onClick={() => { if (!canEdit) return; setEditPerms(prev => ({ ...prev, [perm.key]:!effective[perm.key] })); }}
                                    disabled={!canEdit}
                                    style={{ width:40, height:22, borderRadius:11, background:val ? '#10b981' : T.border, border:'none', cursor:canEdit ? 'pointer' : 'not-allowed', position:'relative', transition:'background 0.15s', flexShrink:0 }}>
                                    <span style={{ position:'absolute', top:3, left:val ? 21 : 3, width:16, height:16, borderRadius:'50%', background:'#fff', transition:'left 0.15s', boxShadow:'0 1px 3px rgba(0,0,0,0.2)' }}/>
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                      {canEditRoles && !isOwnProfile && (
                        <div style={{ marginTop:16, display:'flex', justifyContent:'space-between', alignItems:'center', gap:8 }}>
                          {hasCustom && (
                            <button onClick={async () => {
                              setSaving(true);
                              await supabase.from("team_members").update({ custom_permissions:null }).eq("id", selectedMember.id);
                              setMembers(p => p.map(m => m.id === selectedMember.id ? { ...m, custom_permissions:null } : m));
                              setSelectedMember(p => ({ ...p, custom_permissions:null }));
                              setEditPerms({});
                              setSaving(false);
                            }} style={{ background:'transparent', color:T.muted, border:`0.5px solid ${T.border}`, borderRadius: T.radiusSm, fontFamily:"var(--font-ui)", fontSize:14, fontWeight:600, borderRadius:99, padding:'10px 16px', cursor:'pointer' }}>
                              Ripristina defaults
                            </button>
                          )}
                          <button onClick={handleSavePerms} disabled={saving}
                            style={{ marginLeft:'auto', background:T.navy, color:T.bg, border:'none', fontFamily:"var(--font-ui)", fontSize:14, fontWeight:600, borderRadius:99, padding:'10px 20px', cursor:saving ? 'not-allowed' : 'pointer', opacity:saving ? 0.5 : 1 }}>
                            <ProgressLabel busy={saving} busyLabel="Salvataggio">Salva permessi</ProgressLabel>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* ── TAB: Profilo ── */}
                  {activeTab === "profilo" && (
                    <div style={{ display:'flex', flexDirection:'column', gap:16 }}>
                      <div>
                        <FieldLabel>Telefono</FieldLabel>
                        <Input value={editTelefono} onChange={e => setEditTelefono(e.target.value)} placeholder="+39 333 1234567"/>
                      </div>
                      <div>
                        <FieldLabel>Specializzazione</FieldLabel>
                        <Input value={editSpecializzazione} onChange={e => setEditSpecializzazione(e.target.value)} placeholder="Es. Progettazione residenziale, BIM..."/>
                      </div>
                      <div>
                        <FieldLabel>URL Avatar</FieldLabel>
                        <Input value={editAvatarUrl} onChange={e => setEditAvatarUrl(e.target.value)} placeholder="https://..."/>
                        {editAvatarUrl && (
                          <div style={{ marginTop:10, display:'flex', alignItems:'center', gap:12 }}>
                            <img src={editAvatarUrl} alt="avatar" onError={e => e.target.style.display='none'}
                              style={{ width:44, height:44, borderRadius:'50%', objectFit:'cover', border:`0.5px solid ${T.borderMd}` }}/>
                            <span style={{ fontFamily:"var(--font-label)", fontSize:10, color:T.muted }}>Anteprima</span>
                          </div>
                        )}
                      </div>
                      <div style={{ display:'flex', justifyContent:'flex-end', paddingTop:4 }}>
                        <button onClick={handleSaveProfilo} disabled={saving}
                          style={{ background:T.navy, color:T.bg, border:'none', fontFamily:"var(--font-ui)", fontSize:14, fontWeight:600, borderRadius:99, padding:'10px 20px', cursor:saving ? 'not-allowed' : 'pointer', opacity:saving ? 0.5 : 1, borderRadius:T.radiusSm }}>
                          <ProgressLabel busy={saving} busyLabel="Salvataggio">Salva profilo</ProgressLabel>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* ── TAB: Colore ── */}
                  {activeTab === "color" && (
                    <div>
                      <div style={{ display:'grid', gridTemplateColumns:'repeat(6, 1fr)', gap:8, marginBottom:16 }}>
                        {PREDEFINED_COLORS.map(c => (
                          <button key={c} onClick={() => setEditColor(c)} style={{ width:34, height:34, borderRadius:'50%', background:c, border:'none', outline:editColor === c ? `2px solid ${T.ink}` : 'none', outlineOffset:2, cursor:'pointer' }}/>
                        ))}
                      </div>
                      <div style={{ marginBottom:16 }}>
                        <div style={{ fontFamily:"var(--font-label)", fontSize:10, letterSpacing:'0.2em', textTransform:'uppercase', color:T.muted, marginBottom:8 }}>Personalizzato</div>
                        <div style={{ display:'flex', gap:8 }}>
                          <input type="color" value={editColor} onChange={e => setEditColor(e.target.value)} style={{ width:38, height:34, border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, cursor:'pointer', padding:2 }}/>
                          <input type="text" value={editColor} onChange={e => setEditColor(e.target.value)} style={{ flex:1, padding:'6px 10px', border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background:T.surface, color:T.ink, fontSize:12, fontFamily:"var(--font-label)", outline:'none' }}/>
                        </div>
                      </div>
                      <div style={{ display:'flex', alignItems:'center', gap:12, padding:'10px 12px', background:T.bg, border:`0.5px solid ${T.border}`, marginBottom:16 }}>
                        <span style={{ fontFamily:"var(--font-label)", fontSize:10, color:T.muted }}>Anteprima</span>
                        <div style={{ width:38, height:38, borderRadius:'50%', background:editColor, display:'flex', alignItems:'center', justifyContent:'center', fontSize:13, fontWeight:600, color:'#fff' }}>
                          {getInitials(selectedMember.user_name || selectedMember.user_email)}
                        </div>
                      </div>
                      <div style={{ display:'flex', justifyContent:'flex-end' }}>
                        <button onClick={handleSaveColor} disabled={saving || editColor === selectedMember.color}
                          style={{ background:T.navy, color:T.bg, border:'none', fontFamily:"var(--font-ui)", fontSize:14, fontWeight:600, borderRadius:99, padding:'10px 20px', cursor:saving || editColor === selectedMember.color ? 'not-allowed' : 'pointer', opacity:saving || editColor === selectedMember.color ? 0.5 : 1 }}>
                          <ProgressLabel busy={saving} busyLabel="Salvataggio">Salva colore</ProgressLabel>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* ── MODALE AGGIUNGI MEMBRO ── */}
      {modalOpen && (
        <div className="asm-modal-bg" style={{ position:'fixed', inset:0, zIndex:50, display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
          <div className="asm-modal-content" style={{ width:'100%', maxWidth:480, background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`1px solid ${T.glassBorder}`, boxShadow:T.shadowLg, borderRadius:T.radiusLg, padding:28 }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:20 }}>
              <div style={{ fontSize:16, fontWeight:600, color:T.ink }}>Aggiungi Membro</div>
              <button onClick={() => { if (!saving) setModalOpen(false); }} style={{ background:'none', border:'none', cursor:'pointer', color:T.muted, fontSize:20, lineHeight:1 }}>×</button>
            </div>
            <form onSubmit={handleSaveMember} style={{ display:'flex', flexDirection:'column', gap:12 }}>
              <div><FieldLabel>Nome *</FieldLabel><Input value={formData.user_name} onChange={e => setFormData(p => ({ ...p, user_name:e.target.value }))} required placeholder="Mario Rossi"/></div>
              <div><FieldLabel>Email *</FieldLabel><Input type="email" value={formData.user_email} onChange={e => setFormData(p => ({ ...p, user_email:e.target.value }))} required placeholder="mario@studio.it"/></div>
              <div>
                <FieldLabel>Ruolo *</FieldLabel>
                <select value={formData.role_internal} onChange={e => setFormData(p => ({ ...p, role_internal:e.target.value }))} required
                  style={{ width:'100%', padding:'8px 12px', border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background:T.surface, color:T.ink, fontSize:13, fontFamily:"var(--font-ui)", outline:'none' }}>
                  {ROLE_OPTIONS.filter(r => r !== "Owner").map(r => (
                    <option key={r} value={r}>{ROLE_LABELS[r]}</option>
                  ))}
                </select>
              </div>
              {/* Come accede il nuovo membro */}
              <div style={{ padding:'10px 12px', background:T.bg, border:`0.5px solid ${T.border}`, borderRadius:T.radiusSm }}>
                <div style={{ fontSize:12, fontWeight:600, color:T.ink }}>Come accede</div>
                <div style={{ fontFamily:"var(--font-label)", fontSize:10, color:T.muted, marginTop:4, lineHeight:1.5 }}>
                  Dalla home → "Unisciti", con questo codice studio e la stessa email inserita sopra:
                </div>
                <div style={{ fontFamily:"var(--font-label)", fontSize:16, fontWeight:700, letterSpacing:'0.2em', color:T.navy, marginTop:6 }}>{studioInviteCode || "…"}</div>
                <div style={{ fontFamily:"var(--font-label)", fontSize:10, color:T.muted, marginTop:4 }}>{window.location.origin}/unisciti</div>
              </div>
              {formError && <div style={{ fontFamily:"var(--font-label)", fontSize:11, color:T.red }}>{formError}</div>}
              <div style={{ height:'0.5px', background:T.border, margin:'4px 0' }}/>
              <div style={{ display:'flex', justifyContent:'flex-end', gap:10 }}>
                <BtnGhost onClick={() => setModalOpen(false)} disabled={saving}>Annulla</BtnGhost>
                <BtnPrimary type="submit" disabled={saving}><ProgressLabel busy={saving} busyLabel="Salvataggio">Salva</ProgressLabel></BtnPrimary>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
