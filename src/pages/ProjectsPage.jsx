import { useEffect, useMemo, useRef, useState } from "react";
import { FormRow, FormGroup, inputPiatto } from "../components/FormRows";
import ProgressLabel from "../components/ProgressLabel";
import Toggle from "../components/Toggle";
import { useNavigate } from "react-router-dom";
import { useTheme } from '../contexts/ThemeContext';
import { usePageTitleOnMount } from "../hooks/usePageTitle";
import { usePermissions } from "../hooks/usePermissions";
import { usePlan } from "../hooks/usePlan";
import { useStudio } from "../hooks/useStudio";
import { useIsMobile } from "../hooks/useIsMobile";
import { supabase } from "../lib/supabase";
import { formatOre } from "../lib/utils";
import { useEscKey } from "../hooks/useEscKey";
import LinkedCommesseField from "../components/LinkedCommesseField";
import { conferma } from "../lib/conferma";
import SlidingTabs from "../components/SlidingTabs";

// ── HELPERS ──────────────────────────────────────────────────────
function getInitials(name) {
  const s = name ?? "";
  return String(s).trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("");
}
const AVATAR_COLORS = ["#13315C", "#1a6b3c", "#7c3aed", "#b45309", "#be185d", "#0e7490"];
function avatarColor(member) {
  if (member?.color) return member.color;
  const seed = member?.user_name || member?.user_email || "";
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = seed.charCodeAt(i) + ((h << 5) - h);
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length];
}
function getProgress(completed, total) {
  const t = Number(total) || 0, c = Number(completed) || 0;
  return t > 0 ? Math.min(100, Math.round((c / t) * 100)) : 0;
}

// ── SHARED UI ────────────────────────────────────────────────────
function BtnPrimary({ children, onClick, disabled, type = "button", style = {} }) {
  const { T } = useTheme();
  return (
    <button type={type} onClick={onClick} disabled={disabled} style={{
      background: T.navy, color: T.bg, border: 'none', borderRadius: T.radiusSm,
      fontFamily: "var(--font-ui)", fontSize: 13,  whiteSpace: 'nowrap',
      padding: '8px 20px', cursor: disabled ? 'not-allowed' : 'pointer',
      opacity: disabled ? 0.6 : 1, ...style,
    }}>{children}</button>
  );
}
function BtnGhost({ children, onClick, disabled, danger, style = {} }) {
  const { T } = useTheme();
  return (
    <button type="button" onClick={onClick} disabled={disabled} style={{
      background: 'transparent', border: `1px solid ${danger ? T.red : T.borderMd}`, borderRadius: T.radiusSm,
      color: danger ? T.red : T.ink,
      fontFamily: "var(--font-ui)", fontSize: 13,  whiteSpace: 'nowrap',
      padding: '8px 20px', cursor: disabled ? 'not-allowed' : 'pointer',
      opacity: disabled ? 0.5 : 1, ...style,
    }}>{children}</button>
  );
}

function FieldLabel({ children }) {
  const { T } = useTheme();
  return (
    <div style={{
      fontFamily: "var(--font-ui)", fontSize: 12, 
      color: T.muted, marginBottom: 6,
    }}>{children}</div>
  );
}

function Input({ value, onChange, type = "text", placeholder, required, autoComplete, onBlur }) {
  const { T } = useTheme();
  const [focus, setFocus] = useState(false);
  return (
    <input
      type={type} value={value} onChange={onChange} placeholder={placeholder}
      required={required} autoComplete={autoComplete} onBlur={e => { setFocus(false); onBlur?.(e); }}
      onFocus={() => setFocus(true)}
      style={{
        width: '100%', padding: '8px 12px', boxSizing: 'border-box',
        border: `1px solid ${focus ? T.navy : T.borderMd}`, borderRadius: T.radiusSm,
        background: T.surface, color: T.ink, fontSize: 13,
        fontFamily: "var(--font-ui)", outline: 'none',
      }}
    />
  );
}

function CheckRow({ checked, onChange, disabled, label, avatar, dim }) {
  const { T } = useTheme();
  return (
    <label style={{
      display: 'flex', alignItems: 'center', gap: 10,
      padding: '6px 0', cursor: disabled ? 'default' : 'pointer',
      opacity: dim ? 0.5 : 1,
    }}>
      <Toggle size="sm" checked={checked} disabled={disabled} onChange={__on => onChange({ target: { checked: __on } })} />
      {avatar && (
        <span style={{
          width: 22, height: 22, borderRadius: '50%', background: avatar.bg,
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 10, fontWeight: 600, color: T.surface, flexShrink: 0,
        }}>{avatar.initials}</span>
      )}
      <span style={{ fontSize: 12, color: T.ink, fontFamily: "var(--font-ui)" }}>{label}</span>
    </label>
  );
}

// ── MODAL WRAPPER ────────────────────────────────────────────────
function Modal({ open, onClose, title, subtitle, children, width = 520 }) {
  const { T, isDark } = useTheme();
  if (!open) return null;
  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 50,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: `rgba(14,14,13,0.5)`, padding: 16,
    }}>
      <div style={{
        width: '100%', maxWidth: width,
        background: isDark ? T.glassBg : '#F2F3F7', backdropFilter: T.blur, WebkitBackdropFilter: T.blur,
        border: `1px solid ${T.glassBorder}`, borderRadius: 24, padding: 24,
        maxHeight: '90vh', overflowY: 'auto', boxShadow: T.shadowLg,
      }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 20 }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 600, color: T.ink, letterSpacing: '-0.02em' }}>{title}</div>
            {subtitle && <div style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: T.muted, marginTop: 4, }}>{subtitle}</div>}
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: T.muted, fontSize: 18, lineHeight: 1, padding: 0 }}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Divider() {
  const { T } = useTheme();
  return <div style={{ height: '0.5px', background: T.border, margin: '16px 0' }} />;
}

function ScrollBox({ children, maxHeight = 160 }) {
  const { T } = useTheme();
  return (
    <div style={{
      border: `1px solid ${T.border}`, borderRadius: T.radiusSm, background: T.bg,
      padding: '8px 12px', maxHeight, overflowY: 'auto',
    }}>{children}</div>
  );
}

// ── PROJECT CARD ─────────────────────────────────────────────────
// Stato di avanzamento ricavato dalle task (content-aware: guida filtri e riepilogo)
function statoProgetto(t) {
  if (!t || !t.total) return 'da_iniziare';
  if (t.completed >= t.total) return 'completati';
  if (t.completed === 0) return 'da_iniziare';
  return t.completed / t.total >= 0.8 ? 'quasi' : 'in_corso';
}

function ProjectCard({ project, timesheetByProject, tasksByProject, teamMembers, onEdit, onArchive, onDelete, navigate, draggable, isDragging, isDragOver, onDragStart, onDragOver, onDrop, onDragEnd, first, isMobile }) {
  const { T } = useTheme();
  const hours = timesheetByProject[project.id] || 0;
  const tasks = tasksByProject[project.id] || { total: 0, completed: 0 };
  const progress = getProgress(tasks.completed, tasks.total);
  const assignedMembers = (project.assigned_users || []).map(id => teamMembers.find(m => m.id === id)).filter(Boolean);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    function handler(e) { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false); }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const voceMenu = { display: 'block', width: '100%', padding: '9px 12px', textAlign: 'left', background: 'none', border: 'none', borderRadius: 10, cursor: 'pointer', fontFamily: "var(--font-ui)", fontSize: 14 };
  const menu = (
    <div ref={menuRef} style={{ position: 'relative', flexShrink: 0 }} onClick={e => e.stopPropagation()}>
      <button type="button" aria-label="Azioni progetto" onClick={() => setMenuOpen(!menuOpen)} style={{
        width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: menuOpen ? T.surface2 : 'none', border: 'none', cursor: 'pointer', color: T.muted, fontSize: 18, lineHeight: 1,
      }}>···</button>
      {menuOpen && (
        <div className="asm-menu" style={{
          position: 'absolute', right: 0, top: '100%', background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur,
          border: `1px solid ${T.glassBorder}`, borderRadius: 14, width: 170, zIndex: 20, marginTop: 4, padding: 4, boxShadow: T.shadowMd,
        }}>
          <button onClick={() => { setMenuOpen(false); onEdit(project); }} style={{ ...voceMenu, color: T.ink }}>Modifica</button>
          <button onClick={e => { setMenuOpen(false); onArchive(project, e); }} style={{ ...voceMenu, color: '#b45309' }}>Archivia</button>
          <button onClick={() => { setMenuOpen(false); onDelete(project); }} style={{ ...voceMenu, color: T.red }}>Elimina</button>
        </div>
      )}
    </div>
  );

  const titolo = (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 15, fontWeight: 600, color: T.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{project.name || "Progetto senza nome"}</div>
      <div style={{ fontSize: 13, color: T.muted, marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {[project.client, project.address].filter(Boolean).join(' · ') || '—'}
      </div>
    </div>
  );
  const fatto = progress === 100;
  const barra = (
    <div style={{ minWidth: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: T.muted, marginBottom: 6 }}>
        <span>{tasks.total ? `${tasks.completed} di ${tasks.total} task` : 'Nessuna task'}</span>
        <span style={{ fontWeight: 600, color: fatto ? T.green : T.ink }}>{progress}%</span>
      </div>
      <div style={{ height: 6, background: T.border, borderRadius: 99, overflow: 'hidden' }}>
        <div style={{ height: '100%', background: fatto ? T.green : T.navy, width: `${progress}%`, borderRadius: 99, transition: 'width 0.3s' }} />
      </div>
    </div>
  );
  const avatar = (
    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
      {assignedMembers.slice(0, 4).map((m, i) => (
        <div key={m.id} title={m.user_name || m.user_email} style={{
          width: 26, height: 26, borderRadius: '50%', background: avatarColor(m), border: `1.5px solid ${T.surface}`,
          marginLeft: i > 0 ? -8 : 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 600, color: '#fff',
        }}>{getInitials(m.user_name || m.user_email)}</div>
      ))}
      {assignedMembers.length > 4 && (
        <div style={{ width: 26, height: 26, borderRadius: '50%', background: T.muted, border: `1.5px solid ${T.surface}`, marginLeft: -8, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, color: '#fff' }}>+{assignedMembers.length - 4}</div>
      )}
    </div>
  );
  const ore = <div style={{ fontSize: 14, fontWeight: 600, color: T.ink, textAlign: 'right', whiteSpace: 'nowrap' }}>{formatOre(hours)} h</div>;

  const vai = () => navigate(`/progetti/${project.id}`);
  const base = {
    cursor: draggable ? 'grab' : 'pointer', position: 'relative',
    borderTop: first ? 'none' : `0.5px solid ${T.border}`,
    opacity: isDragging ? 0.35 : 1,
    outline: isDragOver ? `2px dashed ${T.navy}` : 'none', outlineOffset: -2,
  };
  const drag = draggable ? {
    draggable: true,
    onDragStart: e => { e.dataTransfer.effectAllowed = "move"; onDragStart(); },
    onDragOver: e => { e.preventDefault(); onDragOver(); },
    onDrop: e => { e.preventDefault(); onDrop(); },
    onDragEnd,
  } : {};

  if (isMobile) return (
    <div className="glass-row" role="button" tabIndex={0} onClick={vai} {...drag} style={{ ...base, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}><div style={{ flex: 1, minWidth: 0 }}>{titolo}</div>{ore}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><div style={{ flex: 1, minWidth: 0 }}>{barra}</div>{avatar}{menu}</div>
    </div>
  );
  return (
    <div className="glass-row" role="button" tabIndex={0} onClick={vai} onKeyDown={e => { if (e.key === 'Enter') vai(); }} {...drag}
      style={{ ...base, display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(130px,180px) 78px 64px 32px', alignItems: 'center', columnGap: 20, padding: '12px 16px' }}>
      {titolo}{barra}{ore}{avatar}{menu}
    </div>
  );
}

// ── FORM PROGETTO (riutilizzato per nuovo e modifica) ─────────────
// Riga del modulo stile "nuovo evento" di Calendar: icona a sinistra, contenuto a destra
export function ProjectForm({ data, onChange, teamMembers, serviceTemplates, globalContacts, currentMemberId, isEdit = false, onToggleMember, onToggleService, clientSuggestions, onSelectClient, onGanttChange }) {
  const { T } = useTheme();
  const { isPro, isStudio } = usePlan();
  const sezione = (txt) => <div style={{ fontSize: 13, fontWeight: 600, color: T.muted, margin: '4px 4px 8px' }}>{txt}</div>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Nome grande in cima, come il titolo dell'evento */}
      <input value={data.name} onChange={onChange('name')} required placeholder="Nome del progetto" aria-label="Nome progetto"
        style={inputPiatto(T, { fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em', padding: '4px 4px' })} />

      <FormGroup>
        <FormRow icon="cliente">
          <input value={data.client} onChange={onChange('client')} required autoComplete="off" placeholder="Cliente" aria-label="Cliente" style={inputPiatto(T)} />
          {clientSuggestions?.length > 0 && (
            <div className="asm-menu asm-menu-t" style={{ position: 'absolute', left: 48, right: 12, top: '100%', background: T.glassBg, border: `1px solid ${T.glassBorder}`, borderRadius: 12, boxShadow: T.shadowMd, zIndex: 40, overflow: 'hidden' }}>
              {clientSuggestions.map(c => (
                <button key={c.id} type="button" onMouseDown={() => onSelectClient(c.full_name)} style={{ display: 'block', width: '100%', padding: '10px 14px', textAlign: 'left', background: 'none', border: 'none', cursor: 'pointer', fontSize: 14, color: T.ink }}>{c.full_name}</button>
              ))}
            </div>
          )}
        </FormRow>
        <FormRow icon="indirizzo">
          <input value={data.address} onChange={onChange('address')} placeholder="Aggiungi indirizzo" aria-label="Indirizzo" style={inputPiatto(T)} />
        </FormRow>
        <FormRow icon="data" last={!(isPro || isStudio)}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ fontSize: 15, color: T.ink }}>Data inizio</span>
            <input type="date" value={data.startDate || data.start_date || ''} onChange={onChange(isEdit ? 'start_date' : 'startDate')} aria-label="Data inizio"
              style={{ border: 'none', background: T.surface2, borderRadius: 8, padding: '6px 10px', fontSize: 14, color: T.ink, outline: 'none' }} />
          </div>
        </FormRow>
        {(isPro || isStudio) && (
          <FormRow icon="gantt" last>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <label htmlFor="gantt_enabled" style={{ fontSize: 15, color: T.ink, cursor: 'pointer' }}>Gantt del progetto</label>
              <Toggle id="gantt_enabled" checked={!!data.gantt_enabled} onChange={v => onGanttChange({ target: { checked: v } })} />
            </div>
          </FormRow>
        )}
      </FormGroup>

      {/* Team: chip con avatar, come gli invitati */}
      <div>
        {sezione("Team")}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {teamMembers.length === 0 && <span style={{ fontSize: 13, color: T.muted }}>Nessun membro disponibile</span>}
          {teamMembers.map(m => {
            const on = (data.selectedMembers || []).includes(m.id);
            const isMe = m.id === currentMemberId;
            return (
              <button key={m.id} type="button" onClick={() => onToggleMember(m.id)} aria-pressed={on}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '4px 12px 4px 4px', borderRadius: 99, cursor: 'pointer', fontSize: 14, fontWeight: on ? 600 : 500, color: on ? T.ink : T.muted, background: on ? T.navyLight : 'transparent', border: `1px solid ${on ? 'transparent' : T.border}`, opacity: on ? 1 : 0.85, transition: 'background .2s, color .2s' }}>
                <span style={{ width: 26, height: 26, borderRadius: 99, background: avatarColor(m), color: '#fff', fontSize: 10, fontWeight: 600, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', filter: on ? 'none' : 'grayscale(0.6)', opacity: on ? 1 : 0.6 }}>{getInitials(m.user_name || m.user_email)}</span>
                {isMe ? "Tu" : (m.user_name || m.user_email || "").split(/\s+/)[0]}
                {on && <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={T.navy} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>}
              </button>
            );
          })}
        </div>
      </div>

      {/* Servizi: pillole con pallino, come i calendari */}
      <div>
        {sezione("Servizi")}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {serviceTemplates.length === 0 && <span style={{ fontSize: 13, color: T.muted }}>Nessun servizio disponibile</span>}
          {serviceTemplates.map(sv => {
            const label = sv.service_name ?? "Servizio";
            const on = (data.selectedServices || []).includes(label);
            return (
              <button key={sv.id ?? label} type="button" onClick={() => onToggleService(label)} aria-pressed={on}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '7px 14px', borderRadius: 99, cursor: 'pointer', fontSize: 14, fontWeight: on ? 600 : 500, color: on ? T.navy : T.ink, background: on ? T.navyLight : T.inputBg, border: `1px solid ${on ? 'transparent' : T.border}`, transition: 'background .2s, color .2s' }}>
                <span style={{ width: 8, height: 8, borderRadius: 99, background: on ? T.navy : T.borderMd }} />
                {label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// ── MAIN COMPONENT ────────────────────────────────────────────────
export default function ProjectsPage() {
  const { T, isDark } = useTheme();
  const isMobile = useIsMobile();
  usePageTitleOnMount("Progetti");
  const navigate = useNavigate();
  const { teamMember, studioId, studioLoading } = useStudio();
  const permissions = usePermissions();
  const { plan, canAddProject } = usePlan();

  const [projects, setProjects]                 = useState([]);
  const [teamMembers, setTeamMembers]           = useState([]);
  const [serviceTemplates, setServiceTemplates] = useState([]);
  const [globalContacts, setGlobalContacts]     = useState([]);
  const [timesheetByProject, setTimesheetByProject] = useState({});
  const [tasksByProject, setTasksByProject]     = useState({});
  const [loading, setLoading]                   = useState(true);
  const [error, setError]                       = useState("");

  const [selectedUserIds, setSelectedUserIds]   = useState([]);
  const [filterOpen, setFilterOpen]             = useState(false);
  const filterRef                               = useRef(null);
  const [searchQuery, setSearchQuery]           = useState("");
  const [cercaAperto, setCercaAperto]           = useState(false);
  const [userFilterReady, setUserFilterReady]   = useState(false);
  const [clientFilter, setClientFilter]         = useState("");
  const [sortBy, setSortBy]                     = useState("recenti");
  const [statoFiltro, setStatoFiltro]           = useState("tutti");
  const [customOrder, setCustomOrder]           = useState([]);
  const [dragId, setDragId]                     = useState(null);
  const [dragOverId, setDragOverId]             = useState(null);

  const [isModalOpen, setIsModalOpen]           = useState(false);
  const [modalStep, setModalStep]               = useState(1);
  const [saveLoading, setSaveLoading]           = useState(false);
  const [formError, setFormError]               = useState("");
  const [clientSuggestions, setClientSuggestions] = useState([]);
  const [formData, setFormData] = useState({
    name: "", client: "", address: "", startDate: "",
    selectedServices: [], selectedMembers: [],
    createInlineCommessa: false, numero_offerta: "", importo_offerta_base: "",
    selectedCommessaId: "", gantt_enabled: false,
  });

  const [editModalOpen, setEditModalOpen]       = useState(false);
  const [editProject, setEditProject]           = useState(null);
  const [editFormData, setEditFormData]         = useState({});
  const [editLoading, setEditLoading]           = useState(false);

  const [archiveModalOpen, setArchiveModalOpen] = useState(false);
  const [projectToArchive, setProjectToArchive] = useState(null);
  const [archiveLoading, setArchiveLoading]     = useState(false);
  const [commessaArchiveModal, setCommessaArchiveModal] = useState(null); // { commessa, residuo, canArchive }
  const [commessaArchiving, setCommessaArchiving]       = useState(false);

  useEscKey(() => {
    if (commessaArchiveModal) { setCommessaArchiveModal(null); return; }
    if (archiveModalOpen)     { setArchiveModalOpen(false); return; }
    if (editModalOpen)        { setEditModalOpen(false); return; }
    if (isModalOpen)          { setIsModalOpen(false); return; }
    if (filterOpen)           { setFilterOpen(false); return; }
  }, commessaArchiveModal || archiveModalOpen || editModalOpen || isModalOpen || filterOpen);

  const [commesseList, setCommesseList]         = useState([]);
  const [toast, setToast]                       = useState("");
  const [annoFiltro, setAnnoFiltro]             = useState(new Date().getFullYear());

  const showToast = msg => { setToast(msg); setTimeout(() => setToast(""), 3500); };

  useEffect(() => {
    function handler(e) { if (filterRef.current && !filterRef.current.contains(e.target)) setFilterOpen(false); }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // Imposta filtro utente corrente al primo caricamento
  useEffect(() => {
    if (teamMember?.id && !userFilterReady) {
      setSelectedUserIds([teamMember.id]);
      setUserFilterReady(true);
    }
  }, [teamMember?.id]);

  // Carica ordine personalizzato dal localStorage (per-utente)
  useEffect(() => {
    if (!studioId || !teamMember?.id) return;
    try {
      const saved = JSON.parse(localStorage.getItem(`sp_proj_order_${studioId}_${teamMember.id}`) || "[]");
      if (Array.isArray(saved)) setCustomOrder(saved);
    } catch {}
  }, [studioId, teamMember?.id]);

  const saveCustomOrder = (order) => {
    if (!studioId || !teamMember?.id) return;
    localStorage.setItem(`sp_proj_order_${studioId}_${teamMember.id}`, JSON.stringify(order));
    setCustomOrder(order);
  };

  const handleDragStart = (projectId) => setDragId(projectId);
  const handleDragOver  = (projectId) => { if (projectId !== dragId) setDragOverId(projectId); };
  const handleDrop      = (targetId) => {
    if (!dragId || dragId === targetId) { setDragId(null); setDragOverId(null); return; }
    // Ottieni l'ordine corrente visibile (ids dei progetti filtrati)
    const ids = filteredProjectsOrdered.map(p => p.id);
    const from = ids.indexOf(dragId);
    const to   = ids.indexOf(targetId);
    if (from === -1 || to === -1) { setDragId(null); setDragOverId(null); return; }
    const next = [...ids];
    next.splice(from, 1);
    next.splice(to, 0, dragId);
    // Salva l'ordine completo: unisci con progetti non visibili attualmente
    const allIds = projects.map(p => p.id);
    const unseen = allIds.filter(id => !next.includes(id));
    saveCustomOrder([...next, ...unseen]);
    setDragId(null); setDragOverId(null);
  };
  const handleDragEnd = () => { setDragId(null); setDragOverId(null); };

  const loadCommesseList = async () => {
    if (!studioId) return;
    const { data } = await supabase.from("commesse").select("id,nome_commessa,numero_offerta").eq("studio", studioId).is("deleted_at", null).order("created_at", { ascending: false });
    setCommesseList(data ?? []);
  };

  const loadData = async () => {
    if (!studioId) return;
    setLoading(true); setError("");
    try {
      const { data: projectsData, error: pErr } = await supabase.from("projects").select("*").eq("studio", studioId).eq("archived", false).is("deleted_at", null).order("created_at", { ascending: false });
      if (pErr) throw pErr;
      setProjects(projectsData ?? []);

      const { data: tsData } = await supabase.from("timesheet").select("project_id, hours").eq("studio", studioId).is("deleted_at", null);
      setTimesheetByProject((tsData || []).reduce((acc, t) => ({ ...acc, [t.project_id]: (acc[t.project_id] || 0) + (Number(t.hours) || 0) }), {}));

      const { data: taskData } = await supabase.from("tasks").select("project_id, status, parent_task_id").eq("studio", studioId).is("parent_task_id", null);
      setTasksByProject((taskData || []).reduce((acc, t) => {
        if (!acc[t.project_id]) acc[t.project_id] = { total: 0, completed: 0 };
        acc[t.project_id].total += 1;
        if (t.status === "completed") acc[t.project_id].completed += 1;
        return acc;
      }, {}));

    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  };

  useEffect(() => {
    if (!studioId) return;
    loadData(); loadCommesseList();
    supabase.from("service_task_templates").select("*").eq("studio", studioId).order("order", { ascending: true }).then(({ data }) => setServiceTemplates(data ?? []));
    supabase.from("global_contacts").select("id,full_name").eq("studio", studioId).order("full_name", { ascending: true }).then(({ data }) => setGlobalContacts(data ?? []));
    supabase.from("team_members").select("id,user_name,user_email,color").eq("studio", studioId).order("user_name", { ascending: true }).then(({ data }) => setTeamMembers(data ?? []));
  }, [studioId]);

  const clientiDisponibili = useMemo(() => {
    // Dedup case-insensitive: "Mario" e "mario" sono lo stesso cliente
    const map = new Map();
    projects.forEach(p => {
      const c = typeof p.client === "string" ? p.client.trim() : "";
      if (!c) return;
      const k = c.toLowerCase();
      if (!map.has(k)) map.set(k, c);
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, "it", { sensitivity: "base" }));
  }, [projects]);

  const filteredProjectsOrdered = useMemo(() => {
    let result = projects;
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      result = result.filter(p =>
        (p.name || "").toLowerCase().includes(q) ||
        (p.client || "").toLowerCase().includes(q)
      );
    } else {
      result = result.filter(p => {
        const dateStr = p.start_date || p.created_at;
        const year = dateStr ? new Date(dateStr).getFullYear() : null;
        return year === annoFiltro;
      });
      if (selectedUserIds.length > 0) {
        result = result.filter(p => Array.isArray(p.assigned_users) && p.assigned_users.some(id => selectedUserIds.includes(id)));
      }
    }
    // Filtro cliente
    if (clientFilter) {
      const cf = clientFilter.trim().toLowerCase();
      result = result.filter(p => (p.client || "").trim().toLowerCase() === cf);
    }
    // Ordinamento
    if (sortBy === "nome") {
      result = [...result].sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    } else if (sortBy === "completamento") {
      result = [...result].sort((a, b) => {
        const ta = tasksByProject[a.id] ?? { total:0, completed:0 };
        const tb = tasksByProject[b.id] ?? { total:0, completed:0 };
        const pa = ta.total > 0 ? ta.completed / ta.total : 0;
        const pb = tb.total > 0 ? tb.completed / tb.total : 0;
        return pb - pa;
      });
    } else if (sortBy === "recenti" && customOrder.length > 0) {
      // Applica ordine personalizzato dell'utente
      result = [...result].sort((a, b) => {
        const ai = customOrder.indexOf(a.id);
        const bi = customOrder.indexOf(b.id);
        if (ai === -1 && bi === -1) return 0;
        if (ai === -1) return 1;
        if (bi === -1) return -1;
        return ai - bi;
      });
    }
    return result;
  }, [projects, selectedUserIds, annoFiltro, searchQuery, clientFilter, sortBy, tasksByProject, customOrder]);

  const anniDisponibili = useMemo(() => {
    const anni = new Set(projects.map(p => {
      const d = p.start_date || p.created_at;
      return d ? new Date(d).getFullYear() : null;
    }).filter(Boolean));
    const currentYear = new Date().getFullYear();
    for (let i = 0; i < 5; i++) anni.add(currentYear - i);
    return Array.from(anni).sort((a, b) => b - a);
  }, [projects]);

  // Stato di avanzamento per filtri e riepilogo (calcolato sui progetti già filtrati per anno/cliente/persone)
  const perStato = useMemo(() => {
    const g = { da_iniziare: [], in_corso: [], quasi: [], completati: [] };
    filteredProjectsOrdered.forEach(p => g[statoProgetto(tasksByProject[p.id])].push(p));
    return g;
  }, [filteredProjectsOrdered, tasksByProject]);
  const elencoProgetti = statoFiltro === 'tutti' ? filteredProjectsOrdered : (perStato[statoFiltro] || []);
  const riepilogo = useMemo(() => {
    let ore = 0, tot = 0, fatte = 0;
    filteredProjectsOrdered.forEach(p => {
      ore += Number(timesheetByProject[p.id]) || 0;
      const t = tasksByProject[p.id]; if (t) { tot += t.total; fatte += t.completed; }
    });
    const piuOre = [...filteredProjectsOrdered].filter(p => (timesheetByProject[p.id] || 0) > 0)
      .sort((a, b) => (timesheetByProject[b.id] || 0) - (timesheetByProject[a.id] || 0)).slice(0, 4);
    return { ore, tot, fatte, pct: tot ? Math.round(fatte / tot * 100) : 0, piuOre };
  }, [filteredProjectsOrdered, timesheetByProject, tasksByProject]);

  const resetForm = () => {
    setFormData({ name: "", client: "", address: "", startDate: "", selectedServices: [], selectedMembers: teamMember?.id ? [teamMember.id] : [], createInlineCommessa: false, numero_offerta: "", importo_offerta_base: "", selectedCommessaId: "" });
    setFormError(""); setModalStep(1);
  };

  const handleChange = (field, isEdit = false) => e => {
    const value = e.target.value;
    if (isEdit) { setEditFormData(p => ({ ...p, [field]: value })); }
    else {
      setFormData(p => ({ ...p, [field]: value }));
      if (field === "client") {
        const q = value.trim().toLowerCase();
        setClientSuggestions(q.length >= 2 ? globalContacts.filter(c => (c.full_name ?? "").toLowerCase().includes(q)).slice(0, 8) : []);
      }
    }
  };

  const upsertContact = async (name) => {
    if (!name?.trim() || !studioId) return;
    const exists = globalContacts.some(
      c => (c.full_name || '').toLowerCase() === name.trim().toLowerCase()
    );
    if (!exists) {
      const { data } = await supabase
        .from('global_contacts')
        .insert({ full_name: name.trim(), studio: studioId, company: '' })
        .select('id,full_name')
        .single();
      if (data) setGlobalContacts(prev =>
        [...prev, data].sort((a, b) => a.full_name.localeCompare(b.full_name))
      );
    }
  };

  const toggleMember = (id, isEdit = false) => {
    if (!isEdit && id === teamMember?.id) return;
    const setter = isEdit ? setEditFormData : setFormData;
    setter(p => {
      const list = p.selectedMembers || [];
      return { ...p, selectedMembers: list.includes(id) ? list.filter(x => x !== id) : [...list, id] };
    });
  };

  const toggleService = (name, isEdit = false) => {
    const setter = isEdit ? setEditFormData : setFormData;
    setter(p => {
      const list = p.selectedServices || [];
      return { ...p, selectedServices: list.includes(name) ? list.filter(x => x !== name) : [...list, name] };
    });
  };

  const goToStep2 = e => {
    e.preventDefault();
    if (!formData.name.trim() || !formData.client.trim()) { setFormError("Nome progetto e cliente sono obbligatori."); return; }
    setFormError(""); setModalStep(2);
  };

  const handleSaveProject = async e => {
    e.preventDefault(); setFormError(""); setSaveLoading(true);
    if (!canAddProject(projects.length)) {
      setFormError(`Piano ${plan.name}: hai raggiunto il limite di ${plan.maxProjects} progetti attivi. Archivia i progetti completati o fai l'upgrade.`);
      setSaveLoading(false);
      return;
    }
    const assignedUsers = formData.selectedMembers.length > 0 ? formData.selectedMembers : (teamMember?.id ? [teamMember.id] : []);
    // Aggancia alla grafia di un contatto esistente (no nuove varianti di case)
    const _ct = formData.client.trim();
    const _match = globalContacts.find(c => (c.full_name || "").trim().toLowerCase() === _ct.toLowerCase());
    const clientCanon = _match ? _match.full_name : _ct;
    const payload = { name: formData.name.trim(), client: clientCanon, address: formData.address.trim() || null, start_date: formData.startDate || null, status: "planning", total_hours: 0, servizi_selezionati: formData.selectedServices, assigned_users: assignedUsers, studio: studioId, gantt_enabled: !!formData.gantt_enabled };
    await upsertContact(clientCanon);
    const { data: newProject, error: insertError } = await supabase.from("projects").insert(payload).select("*").single();
    if (insertError) { setFormError(insertError.message); setSaveLoading(false); return; }
    if (formData.selectedCommessaId) {
      await supabase.from("commesse").update({ project_id: newProject.id }).eq("id", formData.selectedCommessaId);
      await supabase.from("projects").update({ commessa_id: formData.selectedCommessaId }).eq("id", newProject.id);
    }
    if (formData.createInlineCommessa && formData.numero_offerta.trim() && formData.importo_offerta_base) {
      const { data: nc, error: ce } = await supabase.from("commesse").insert({ nome_commessa: formData.name.trim(), cliente: formData.client.trim(), numero_offerta: formData.numero_offerta.trim(), importo_offerta_base: Number(formData.importo_offerta_base), project_id: newProject.id, studio: studioId }).select("*").single();
      if (!ce && nc) { await supabase.from("projects").update({ commessa_id: nc.id }).eq("id", newProject.id); showToast("Progetto e commessa creati e collegati correttamente"); }
    }
    // Crea task predefinite per ogni servizio selezionato
    if (formData.selectedServices.length > 0) {
      const taskRows = [];
      for (const serviceName of formData.selectedServices) {
        const template = serviceTemplates.find(t => t.service_name === serviceName);
        const taskList = Array.isArray(template?.task_templates) ? template.task_templates : [];
        for (const taskName of taskList) {
          taskRows.push({ project_id: newProject.id, title: taskName, categoria: serviceName, status: "todo", studio: studioId });
        }
      }
      if (taskRows.length > 0) await supabase.from("tasks").insert(taskRows);
    }
    setIsModalOpen(false); resetForm(); await loadData(); setSaveLoading(false);
  };

  const openEditModal = async project => {
    setEditProject(project);
    await loadCommesseList();
    const { data: linked } = await supabase.from("commesse").select("id").eq("project_id", project.id);
    const linkedIds = (linked ?? []).map(c => c.id);
    setEditFormData({ name: project.name || "", client: project.client || "", address: project.address || "", start_date: project.start_date || "", selectedServices: project.servizi_selezionati || [], selectedMembers: project.assigned_users || [], selectedCommessaIds: linkedIds, originalCommessaIds: linkedIds, gantt_enabled: !!project.gantt_enabled });
    setEditModalOpen(true);
  };

  const handleEditProject = async e => {
    e.preventDefault(); if (!editProject) return; setEditLoading(true);
    const _ect = editFormData.client.trim();
    const _ematch = globalContacts.find(c => (c.full_name || "").trim().toLowerCase() === _ect.toLowerCase());
    const editClientCanon = _ematch ? _ematch.full_name : _ect;
    const payload = { name: editFormData.name.trim(), client: editClientCanon, address: editFormData.address?.trim() || null, start_date: editFormData.start_date || null, servizi_selezionati: editFormData.selectedServices, assigned_users: editFormData.selectedMembers, gantt_enabled: !!editFormData.gantt_enabled };
    await upsertContact(editClientCanon);
    const { error: uErr } = await supabase.from("projects").update(payload).eq("id", editProject.id);
    if (!uErr) {
      const origIds = editFormData.originalCommessaIds || [];
      const newIds = editFormData.selectedCommessaIds || [];
      const removed = origIds.filter(id => !newIds.includes(id));
      const added = newIds.filter(id => !origIds.includes(id));
      if (removed.length) await supabase.from("commesse").update({ project_id: null }).in("id", removed);
      if (added.length) await supabase.from("commesse").update({ project_id: editProject.id }).in("id", added);
      await supabase.from("projects").update({ commessa_id: newIds[0] || null }).eq("id", editProject.id);
      setEditModalOpen(false); setEditProject(null); await loadData();
    }
    setEditLoading(false);
  };

  const openArchiveModal = (project, e) => { e.stopPropagation(); setProjectToArchive(project); setArchiveModalOpen(true); };

  const handleDeleteProject = async (project) => {
    if (!(await conferma(`Eliminare il progetto "${project.name}"? Verrà spostato nel cestino.`))) return;
    const { error } = await supabase.rpc('elimina_progetto', { p_project_id: project.id });
    if (error) { showToast('Errore: ' + error.message); return; }
    setProjects(prev => prev.filter(p => p.id !== project.id));
    showToast("Progetto eliminato", "success");
  };
  const handleArchiveProject = async () => {
    if (!projectToArchive) return;
    setArchiveLoading(true);

    // Cattura i dati necessari PRIMA degli await per evitare stale closure
    const projectId    = projectToArchive.id;
    const projectName  = projectToArchive.name;
    let   commessaId   = projectToArchive.commessa_id;

    // Se commessa_id non è sul progetto, cerca tramite project_id sulla commessa
    if (!commessaId) {
      const { data: linked } = await supabase
        .from("commesse").select("id").eq("project_id", projectId).eq("archived", false).maybeSingle();
      commessaId = linked?.id || null;
    }

    const { error } = await supabase.from("projects").update({ archived: true }).eq("id", projectId);
    if (error) { setArchiveLoading(false); return; }

    setArchiveModalOpen(false);
    setProjectToArchive(null);
    setArchiveLoading(false);
    showToast("Progetto archiviato", "success");
    await loadData();

    // Controlla commessa collegata
    if (commessaId) {
      const { data: commessa } = await supabase
        .from("commesse").select("id, nome_commessa, importo_offerta_base, archived")
        .eq("id", commessaId).single();
      if (commessa && !commessa.archived) {
        const importoBase = Number(commessa.importo_offerta_base) || 0;
        const { data: ratePagate } = await supabase
          .from("suddivisione_pagamenti")
          .select("percentuale, importo_fisso")
          .eq("commessa_id", commessa.id)
          .eq("pagato", true);
        const incassato = (ratePagate || []).reduce((s, r) =>
          s + (Number(r.importo_fisso) || (importoBase * (Number(r.percentuale) || 0) / 100)), 0);
        const residuo = importoBase - incassato;
        setCommessaArchiveModal({ commessa, residuo, canArchive: Math.abs(residuo) < 0.01 });
      }
    }
  };

  const handleArchiveCommessa = async () => {
    if (!commessaArchiveModal?.commessa) return;
    setCommessaArchiving(true);
    await supabase.from("commesse").update({ archived: true }).eq("id", commessaArchiveModal.commessa.id);
    setCommessaArchiving(false);
    setCommessaArchiveModal(null);
  };

  if (studioLoading || !studioId) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 240, fontFamily: "var(--font-ui)", fontSize: 13, color: T.muted }}>
      Caricamento...
    </div>
  );

  return (
    <div>
      {/* Header */}
      <div style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', alignItems: isMobile ? 'flex-end' : 'center', justifyContent: 'space-between', gap: 12, flexWrap: isMobile ? 'wrap' : 'nowrap' }}>
          <div style={{ minWidth: 0, flex: isMobile ? undefined : '0 1 300px' }}>
            <div style={{ fontSize: isMobile ? 26 : 30, fontWeight: 700, letterSpacing: '-0.03em', color: T.ink, lineHeight: 1.1 }}>Progetti</div>
            <div style={{ fontSize: 14, color: T.muted, marginTop: 6 }}>
              {loading ? "Caricamento…" : filteredProjectsOrdered.length === 0 ? "Nessun progetto attivo con questi filtri." : `${filteredProjectsOrdered.length === 1 ? "1 progetto attivo" : `${filteredProjectsOrdered.length} progetti attivi`}${perStato.in_corso.length + perStato.quasi.length ? `, ${perStato.in_corso.length + perStato.quasi.length} in lavorazione` : ""}${perStato.quasi.length ? ` e ${perStato.quasi.length} quasi finiti` : ""}.`}
            </div>
          </div>
          {isMobile ? null : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'nowrap', justifyContent: 'flex-end', minWidth: 0, flex: 1 }}>
              {!isMobile && (
              <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 130, maxWidth: 260 }}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={T.muted} strokeWidth="2" strokeLinecap="round" style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }}><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
                <input type="text" placeholder="Cerca progetto o cliente" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box', fontSize: 14, color: T.ink, background: 'var(--glass-bg)', border: '1px solid var(--glass-edge)', borderRadius: 99, padding: '9px 14px 9px 34px', outline: 'none' }} />
              </div>
              )}
              <select className="asm-pill-select" value={annoFiltro} onChange={e => setAnnoFiltro(Number(e.target.value))} aria-label="Anno"
                style={{ flexShrink: 0, fontSize: 14, fontWeight: 600, color: T.ink, background: 'var(--glass-bg)', border: '1px solid var(--glass-edge)', borderRadius: 99, padding: '8px 14px', cursor: 'pointer', outline: 'none', opacity: searchQuery ? 0.4 : 1 }}>
                {anniDisponibili.map(a => <option key={a} value={a}>{a}</option>)}
              </select>
              {clientiDisponibili.length > 0 && (
                <select className="asm-pill-select" value={clientFilter} onChange={e => setClientFilter(e.target.value)} aria-label="Cliente"
                  style={{ flexShrink: 0, fontSize: 14, color: clientFilter ? T.navy : T.ink, fontWeight: clientFilter ? 600 : 500, background: clientFilter ? T.navyLight : 'var(--glass-bg)', border: '1px solid var(--glass-edge)', borderRadius: 99, padding: '8px 14px', cursor: 'pointer', outline: 'none', maxWidth: 170 }}>
                  <option value="">Tutti i clienti</option>
                  {clientiDisponibili.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              )}
              <div ref={filterRef} style={{ position: 'relative', flexShrink: 0 }}>
                <button type="button" onClick={() => setFilterOpen(!filterOpen)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 14, color: selectedUserIds.length ? T.navy : T.ink, fontWeight: selectedUserIds.length ? 600 : 500, background: selectedUserIds.length ? T.navyLight : 'var(--glass-bg)', border: '1px solid var(--glass-edge)', borderRadius: 99, padding: '5px 14px 5px 6px', cursor: 'pointer' }}>
                  <span style={{ display: 'inline-flex' }}>
                    {(selectedUserIds.length ? teamMembers.filter(m => selectedUserIds.includes(m.id)) : teamMembers).slice(0, 3).map((m, i) => (
                      <span key={m.id} style={{ width: 24, height: 24, borderRadius: 99, background: avatarColor(m), color: '#fff', fontSize: 9, fontWeight: 600, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginLeft: i ? -7 : 0, border: `1.5px solid ${T.surface}` }}>{getInitials(m.user_name || m.user_email)}</span>
                    ))}
                  </span>
                  {selectedUserIds.length ? `${selectedUserIds.length} ${selectedUserIds.length === 1 ? 'persona' : 'persone'}` : 'Tutti'}
                </button>
                {filterOpen && (
                  <div className={`asm-menu ${isMobile ? 'asm-menu-tl' : ''}`} style={{ position: isMobile ? 'fixed' : 'absolute', left: isMobile ? 16 : 'auto', right: isMobile ? 16 : 0, top: isMobile ? 'auto' : '100%', marginTop: 6, width: isMobile ? 'auto' : 240, background: T.glassBg, border: `1px solid ${T.glassBorder}`, borderRadius: 14, zIndex: 20, boxShadow: T.shadowMd }}>
                    <div style={{ padding: 8, maxHeight: 260, overflowY: 'auto' }}>
                      {teamMembers.map(m => (
                        <CheckRow key={m.id} checked={selectedUserIds.includes(m.id)}
                          onChange={() => setSelectedUserIds(prev => prev.includes(m.id) ? prev.filter(id => id !== m.id) : [...prev, m.id])}
                          label={`${m.user_name || m.user_email}${m.id === teamMember?.id ? ' (io)' : ''}`}
                          avatar={{ bg: avatarColor(m), initials: getInitials(m.user_name || m.user_email) }}
                        />
                      ))}
                    </div>
                    <div style={{ borderTop: `0.5px solid ${T.border}`, padding: 8 }}>
                      <button onClick={() => { setSelectedUserIds([]); setClientFilter(""); }} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 13, color: T.red }}>Rimuovi tutti i filtri</button>
                    </div>
                  </div>
                )}
              </div>
              {permissions.canCreateProjects && (
                <button type="button" onClick={() => { resetForm(); setIsModalOpen(true); }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0, whiteSpace: 'nowrap', fontSize: 14, fontWeight: 600, color: '#fff', background: T.navy, border: 'none', borderRadius: 99, padding: '10px 18px', cursor: 'pointer', boxShadow: '0 4px 14px rgba(19,49,92,0.25)' }}>
                  <span style={{ fontSize: 18, lineHeight: 1, marginTop: -1 }}>+</span> Nuovo progetto
                </button>
              )}
            </div>
          )}
        </div>
        {isMobile && (() => {
          const nFiltri = (annoFiltro !== new Date().getFullYear() ? 1 : 0) + (clientFilter ? 1 : 0) + (sortBy !== 'recenti' ? 1 : 0) + (selectedUserIds.length ? 1 : 0);
          const cerchio = { width: 42, height: 42, flexShrink: 0, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'var(--glass-bg)', border: '1px solid var(--glass-edge)', cursor: 'pointer', color: T.ink, padding: 0 };
          const cercaVisibile = cercaAperto || !!searchQuery;
          const rigaMenu = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '10px 12px', fontSize: 15, color: T.ink };
          const selMenu = { fontSize: 15, fontWeight: 600, color: T.navy, background: 'transparent', border: 'none', outline: 'none', textAlign: 'right', maxWidth: 170, cursor: 'pointer', fontFamily: 'var(--font-ui)' };
          return (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 16 }}>
              {permissions.canCreateProjects && (
                <button type="button" aria-label="Nuovo progetto" onClick={() => { resetForm(); setIsModalOpen(true); }}
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, flex: cercaVisibile ? '0 0 42px' : '1 1 auto', height: 42, minWidth: 42, whiteSpace: 'nowrap', overflow: 'hidden', fontSize: 15, fontWeight: 600, color: '#fff', background: T.navy, border: 'none', borderRadius: cercaVisibile ? '50%' : 99, padding: cercaVisibile ? 0 : '0 18px', cursor: 'pointer', boxShadow: '0 4px 14px rgba(19,49,92,0.25)', transition: 'flex-basis 260ms var(--ease-spring), padding 260ms' }}>
                  <span style={{ fontSize: 20, lineHeight: 1, marginTop: -2 }}>+</span>{!cercaVisibile && ' Nuovo progetto'}
                </button>
              )}
              {cercaVisibile ? (
                <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={T.muted} strokeWidth="2" strokeLinecap="round" style={{ position: 'absolute', left: 13, top: '50%', transform: 'translateY(-50%)' }}><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
                  <input type="search" autoFocus placeholder="Cerca progetto o cliente" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                    onBlur={() => { if (!searchQuery.trim()) setCercaAperto(false); }}
                    style={{ width: '100%', height: 42, boxSizing: 'border-box', fontSize: 16, color: T.ink, background: 'var(--glass-bg)', border: '1px solid var(--glass-edge)', borderRadius: 99, padding: '0 38px 0 36px', outline: 'none' }} />
                  <button type="button" aria-label="Chiudi ricerca" onMouseDown={e => e.preventDefault()} onClick={() => { setSearchQuery(''); setCercaAperto(false); }}
                    style={{ position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', width: 30, height: 30, borderRadius: 99, border: 'none', background: 'transparent', color: T.muted, fontSize: 18, cursor: 'pointer' }}>×</button>
                </div>
              ) : (
                <button type="button" aria-label="Cerca" onClick={() => setCercaAperto(true)} style={{ ...cerchio, marginLeft: permissions.canCreateProjects ? 0 : 'auto' }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
                </button>
              )}
              <div ref={filterRef} style={{ position: 'relative', flexShrink: 0 }}>
                <button type="button" aria-label="Filtri" onClick={() => setFilterOpen(!filterOpen)}
                  style={{ ...cerchio, ...(nFiltri ? { background: T.navyLight, color: T.navy, borderColor: T.navyLight } : {}) }}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
                  {nFiltri > 0 && <span style={{ position: 'absolute', top: -3, right: -3, minWidth: 18, height: 18, borderRadius: 99, background: T.navy, color: '#fff', fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '0 4px', boxSizing: 'border-box' }}>{nFiltri}</span>}
                </button>
                {filterOpen && (
                  <div className="asm-menu" style={{ position: 'absolute', right: 0, top: '100%', marginTop: 8, width: 'min(320px, calc(100vw - 32px))', background: isDark ? '#1c1c1e' : '#ffffff', border: `0.5px solid ${T.borderMd}`, borderRadius: 16, zIndex: 30, boxShadow: T.shadowMd, overflow: 'hidden' }}>
                    <div style={{ padding: 4 }}>
                      <label style={rigaMenu}><span>Anno</span>
                        <select value={annoFiltro} onChange={e => setAnnoFiltro(Number(e.target.value))} style={selMenu}>
                          {anniDisponibili.map(a => <option key={a} value={a}>{a}</option>)}
                        </select>
                      </label>
                      {clientiDisponibili.length > 0 && (
                        <label style={{ ...rigaMenu, borderTop: `0.5px solid ${T.border}` }}><span>Cliente</span>
                          <select value={clientFilter} onChange={e => setClientFilter(e.target.value)} style={selMenu}>
                            <option value="">Tutti</option>
                            {clientiDisponibili.map(c => <option key={c} value={c}>{c}</option>)}
                          </select>
                        </label>
                      )}
                      <label style={{ ...rigaMenu, borderTop: `0.5px solid ${T.border}` }}><span>Ordina</span>
                        <select value={sortBy} onChange={e => setSortBy(e.target.value)} style={selMenu}>
                          <option value="recenti">Più recenti</option>
                          <option value="nome">Nome A–Z</option>
                          <option value="completamento">% Completamento</option>
                        </select>
                      </label>
                    </div>
                    <div style={{ borderTop: `0.5px solid ${T.border}`, padding: '10px 16px 2px', fontSize: 13, color: T.muted }}>Persone</div>
                    <div style={{ padding: '0 8px 8px', maxHeight: 240, overflowY: 'auto' }}>
                      {teamMembers.map(m => (
                        <CheckRow key={m.id} checked={selectedUserIds.includes(m.id)}
                          onChange={() => setSelectedUserIds(prev => prev.includes(m.id) ? prev.filter(id => id !== m.id) : [...prev, m.id])}
                          label={`${m.user_name || m.user_email}${m.id === teamMember?.id ? ' (io)' : ''}`}
                          avatar={{ bg: avatarColor(m), initials: getInitials(m.user_name || m.user_email) }}
                        />
                      ))}
                    </div>
                    {nFiltri > 0 && (
                      <div style={{ borderTop: `0.5px solid ${T.border}`, padding: 8 }}>
                        <button onClick={() => { setSelectedUserIds([]); setClientFilter(""); setSortBy("recenti"); setAnnoFiltro(new Date().getFullYear()); }} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 14, color: T.red, padding: '6px 8px', fontFamily: 'var(--font-ui)' }}>Rimuovi tutti i filtri</button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })()}
        {permissions.canCreateProjects && !canAddProject(projects.length) && (
          <div style={{ fontFamily:"var(--font-ui)", fontSize: 12, color: T.red, marginTop:8 }}>
            Limite {plan.maxProjects} progetti attivi raggiunto — archivia i completati o <button onClick={() => navigate('/impostazioni/piano')} style={{ background:'none', border:'none', cursor:'pointer', color: T.navy, fontFamily:"var(--font-ui)", fontSize: 12, textDecoration:'underline' }}>fai l'upgrade</button>
          </div>
        )}
      </div>

      {/* Grid */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: 64, fontFamily: "var(--font-ui)", fontSize: 13, color: T.muted }}>Caricamento...</div>
      ) : error ? (
        <div style={{ border: `1px solid ${T.border}`, borderRadius: T.radiusSm, background: T.surface, padding: 32, textAlign: 'center', color: T.red, fontSize: 13 }}>Errore: {error}</div>
      ) : filteredProjectsOrdered.length === 0 ? (
        <div style={{ border: `1px solid ${T.border}`, borderRadius: T.radiusSm, background: T.surface, padding: 48, textAlign: 'center', fontFamily: "var(--font-ui)", fontSize: 13, color: T.muted }}>
          {searchQuery ? `Nessun progetto trovato per "${searchQuery}".` : selectedUserIds.length > 0 ? "Nessun progetto per gli utenti selezionati." : "Nessun progetto disponibile."}
        </div>
      ) : (
        <>
          <div className="asm-split" style={{ '--aside-offset': '58px' }}>
            <aside className="asm-split-aside">
              <div className="glass-card" style={{ padding: isMobile ? 18 : 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                  <svg width="76" height="76" viewBox="0 0 36 36" style={{ flexShrink: 0 }}>
                    <circle cx="18" cy="18" r="15" fill="none" stroke={T.border} strokeWidth="3.5" />
                    <circle cx="18" cy="18" r="15" fill="none" stroke={riepilogo.pct >= 100 ? T.green : T.navy} strokeWidth="3.5" strokeLinecap="round" strokeDasharray={`${riepilogo.pct * 0.9425} 94.25`} transform="rotate(-90 18 18)" />
                    <text x="18" y="20.5" textAnchor="middle" style={{ fontSize: 8, fontWeight: 700, fill: T.ink, fontFamily: 'var(--font-ui)' }}>{riepilogo.pct}%</text>
                  </svg>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, color: T.muted }}>Task completate</div>
                    <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', color: T.ink, marginTop: 2 }}>{riepilogo.fatte} <span style={{ color: T.muted, fontWeight: 500, fontSize: 16 }}>/ {riepilogo.tot}</span></div>
                    <div style={{ fontSize: 13, color: T.muted, marginTop: 2 }}>{formatOre(riepilogo.ore)} h lavorate in totale</div>
                  </div>
                </div>
                {!isMobile && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
                  {[['da_iniziare', 'Da iniziare', T.muted], ['in_corso', 'In corso', T.navy], ['quasi', 'Quasi finiti', '#b45309'], ['completati', 'Finiti', T.green]].map(([k, l, c]) => (
                    <button key={k} type="button" onClick={() => setStatoFiltro(statoFiltro === k ? 'tutti' : k)}
                      style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2, padding: '8px 10px', borderRadius: 12, cursor: 'pointer', fontFamily: 'var(--font-ui)', textAlign: 'left',
                        border: `1px solid ${statoFiltro === k ? c : T.border}`, background: statoFiltro === k ? T.surface2 : 'transparent' }}>
                      <span style={{ fontSize: 20, fontWeight: 700, color: c, lineHeight: 1.1 }}>{perStato[k].length}</span>
                      <span style={{ fontSize: 11, color: T.muted, whiteSpace: 'nowrap' }}>{l}</span>
                    </button>
                  ))}
                </div>}
              </div>
              {riepilogo.piuOre.length > 0 && (
                <div className="glass-card asm-split-solo-desk" style={{ padding: 20 }}>
                  <div style={{ fontSize: 15, fontWeight: 650, color: T.ink, marginBottom: 10 }}>Dove vanno le ore</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {riepilogo.piuOre.map(p => {
                      const h = timesheetByProject[p.id] || 0; const max = timesheetByProject[riepilogo.piuOre[0].id] || 1;
                      return (
                        <button key={p.id} type="button" onClick={() => navigate(`/progetti/${p.id}`)}
                          style={{ display: 'block', width: '100%', padding: 0, border: 'none', background: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: 'var(--font-ui)' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 13, marginBottom: 5 }}>
                            <span style={{ color: T.ink, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
                            <span style={{ color: T.muted, whiteSpace: 'nowrap' }}>{formatOre(h)} h</span>
                          </div>
                          <div style={{ height: 5, borderRadius: 99, background: T.border, overflow: 'hidden' }}>
                            <div style={{ height: '100%', width: `${Math.max(4, h / max * 100)}%`, background: T.navy, borderRadius: 99 }} />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </aside>

            <div className="asm-split-main" style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, height: 44 }}>
              <div className="smart-stack" style={{ overflowX: 'auto', flex: 1, minWidth: 0 }}>
                <SlidingTabs tabs={[
                  { key: 'tutti', label: `Tutti · ${filteredProjectsOrdered.length}` },
                  { key: 'da_iniziare', label: `Da iniziare · ${perStato.da_iniziare.length}` },
                  { key: 'in_corso', label: `In corso · ${perStato.in_corso.length}` },
                  { key: 'quasi', label: `Quasi finiti · ${perStato.quasi.length}` },
                  { key: 'completati', label: `Finiti · ${perStato.completati.length}` },
                ]} active={statoFiltro} onChange={setStatoFiltro} />
              </div>
              {!isMobile && (
                <select className="asm-pill-select" value={sortBy} onChange={e => setSortBy(e.target.value)} aria-label="Ordina"
                  style={{ flexShrink: 0, fontSize: 14, color: T.ink, background: 'var(--glass-bg)', border: '1px solid var(--glass-edge)', borderRadius: 99, padding: '7px 14px', cursor: 'pointer', outline: 'none' }}>
                  <option value="recenti">Ordine mio</option>
                  <option value="nome">Nome A–Z</option>
                  <option value="completamento">% Completamento</option>
                </select>
              )}
              </div>
              {elencoProgetti.length === 0 ? (
                <div className="glass-card" style={{ padding: '40px 32px', textAlign: 'center', fontSize: 14, color: T.muted }}>Nessun progetto in questo gruppo.</div>
              ) : (
                <div className="glass-card asm-list asm-fade-in" style={{ padding: '4px 0', overflow: 'visible' }}>
                  {elencoProgetti.map((project, i) => (
                    <ProjectCard
                      key={project.id} project={project} first={i === 0} isMobile={isMobile}
                      timesheetByProject={timesheetByProject} tasksByProject={tasksByProject}
                      teamMembers={teamMembers} onEdit={openEditModal}
                      onArchive={openArchiveModal} onDelete={handleDeleteProject} navigate={navigate}
                      draggable={sortBy === "recenti" && !isMobile && statoFiltro === 'tutti'}
                      isDragging={dragId === project.id}
                      isDragOver={dragOverId === project.id}
                      onDragStart={() => handleDragStart(project.id)}
                      onDragOver={() => handleDragOver(project.id)}
                      onDrop={() => handleDrop(project.id)}
                      onDragEnd={handleDragEnd}
                    />
                  ))}
                </div>
              )}
              {sortBy === "recenti" && !isMobile && statoFiltro === 'tutti' && elencoProgetti.length > 1 && (
                <div style={{ fontSize: 12, color: T.muted, textAlign: 'center' }}>Trascina le righe per riordinare</div>
              )}
            </div>
          </div>
        </>
      )}

      {/* Toast */}
      {toast && (
        <div style={{
          position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)',
          background: T.navy, color: T.bg, padding: '10px 20px',
          fontFamily: "var(--font-ui)", fontSize: 13,  zIndex: 100,
        }}>✓ {toast}</div>
      )}

      {/* MODAL: NUOVO PROGETTO */}
      <Modal open={isModalOpen} onClose={() => { if (!saveLoading) { setIsModalOpen(false); setFormError(""); setModalStep(1); } }}
        title="Nuovo Progetto"
        subtitle={`Step ${modalStep} di 2 — ${modalStep === 1 ? "Dati principali" : "Commessa collegata"}`}
      >
        <form onSubmit={modalStep === 1 ? goToStep2 : handleSaveProject}>
          {modalStep === 1 && (
            <ProjectForm
              data={formData} onChange={handleChange}
              teamMembers={teamMembers} serviceTemplates={serviceTemplates}
              globalContacts={globalContacts} currentMemberId={teamMember?.id}
              onToggleMember={id => toggleMember(id, false)}
              onToggleService={name => toggleService(name, false)}
              clientSuggestions={clientSuggestions}
              onSelectClient={name => { setFormData(p => ({ ...p, client: name })); setClientSuggestions([]); }}
              onGanttChange={e => setFormData(p => ({ ...p, gantt_enabled: e.target.checked }))}
            />
          )}

          {modalStep === 2 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', padding: '10px 16px', border: `1px solid ${T.border}`, borderRadius: T.radiusSm, background: T.bg }}>
                <Toggle size="sm" checked={formData.createInlineCommessa} onChange={v => setFormData(p => ({ ...p, createInlineCommessa: v }))} />
                <span style={{ fontFamily: "var(--font-ui)", fontSize: 13, color: T.ink, }}>Crea anche la commessa per questo progetto</span>
              </label>

              {formData.createInlineCommessa && (
                <>
                  <div>
                    <FieldLabel>Numero offerta *</FieldLabel>
                    <Input value={formData.numero_offerta} onChange={e => setFormData(p => ({ ...p, numero_offerta: e.target.value }))} placeholder="Es. 01/2026" />
                  </div>
                  <div>
                    <FieldLabel>Importo offerta base *</FieldLabel>
                    <Input type="number" value={formData.importo_offerta_base} onChange={e => setFormData(p => ({ ...p, importo_offerta_base: e.target.value }))} placeholder="0" />
                  </div>
                </>
              )}
            </div>
          )}

          {formError && <div style={{ fontFamily: "var(--font-ui)", fontSize: 13, color: T.red, marginTop: 12 }}>{formError}</div>}

          <Divider />
          <div style={{ display: 'flex', justifyContent: modalStep === 2 ? 'space-between' : 'flex-end', gap: 10 }}>
            {modalStep === 2 && <BtnGhost onClick={() => { setModalStep(1); setFormError(""); }}>← Indietro</BtnGhost>}
            <div style={{ display: 'flex', gap: 10 }}>
              <BtnGhost onClick={() => { setIsModalOpen(false); setFormError(""); setModalStep(1); }}>Annulla</BtnGhost>
              <BtnPrimary type="submit" disabled={saveLoading}>
                <ProgressLabel busy={saveLoading} busyLabel="Salvataggio">{modalStep === 1 ? "Avanti →" : "Salva"}</ProgressLabel>
              </BtnPrimary>
            </div>
          </div>
        </form>
      </Modal>

      {/* MODAL: MODIFICA PROGETTO */}
      <Modal open={editModalOpen && !!editProject} onClose={() => { if (!editLoading) setEditModalOpen(false); }} title="Modifica Progetto" subtitle="Aggiorna i dati del progetto">
        <form onSubmit={handleEditProject}>
          <ProjectForm
            data={editFormData} onChange={f => handleChange(f, true)}
            teamMembers={teamMembers} serviceTemplates={serviceTemplates}
            globalContacts={globalContacts} currentMemberId={null}
            onToggleMember={id => toggleMember(id, true)}
            onToggleService={name => toggleService(name, true)}
            onGanttChange={e => setEditFormData(p => ({ ...p, gantt_enabled: e.target.checked }))}
            isEdit
          />
          <div style={{ marginTop: 16 }}>
            <FieldLabel>Commesse collegate</FieldLabel>
            <LinkedCommesseField
              selectedIds={editFormData.selectedCommessaIds}
              commesseList={commesseList}
              onChange={ids => setEditFormData(p => ({ ...p, selectedCommessaIds: ids }))}
            />
          </div>
          <Divider />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <BtnGhost onClick={() => setEditModalOpen(false)} disabled={editLoading}>Annulla</BtnGhost>
            <BtnPrimary type="submit" disabled={editLoading}><ProgressLabel busy={editLoading} busyLabel="Salvataggio">Salva</ProgressLabel></BtnPrimary>
          </div>
        </form>
      </Modal>

      {/* MODAL: ARCHIVIA PROGETTO */}
      <Modal open={archiveModalOpen && !!projectToArchive} onClose={() => { if (!archiveLoading) setArchiveModalOpen(false); }} title="Archivia progetto?" width={420}>
        <p style={{ fontFamily: "var(--font-ui)", fontSize: 13, color: T.muted, lineHeight: 1.7, marginBottom: 20 }}>
          Il progetto <strong style={{ color: T.ink }}>{projectToArchive?.name}</strong> non sarà più visibile nella lista principale.
        </p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <BtnGhost onClick={() => setArchiveModalOpen(false)} disabled={archiveLoading}>Annulla</BtnGhost>
          <BtnGhost danger onClick={handleArchiveProject} disabled={archiveLoading}><ProgressLabel busy={archiveLoading} busyLabel="Archiviazione">Archivia</ProgressLabel></BtnGhost>
        </div>
      </Modal>

      {/* MODAL: ARCHIVIA ANCHE COMMESSA? */}
      {commessaArchiveModal && (
        <Modal open={true} onClose={() => setCommessaArchiveModal(null)} title={commessaArchiveModal.canArchive ? "Archiviare anche la commessa?" : "Commessa con saldo in sospeso"} width={440}>
          {commessaArchiveModal.canArchive ? (
            <>
              <p style={{ fontFamily: "var(--font-ui)", fontSize: 13, color: T.muted, lineHeight: 1.7, marginBottom: 8 }}>
                La commessa collegata <strong style={{ color: T.ink }}>{commessaArchiveModal.commessa.nome_commessa}</strong> ha saldo a zero.
              </p>
              <p style={{ fontFamily: "var(--font-ui)", fontSize: 13, color: T.muted, lineHeight: 1.7, marginBottom: 20 }}>
                Vuoi archiviarla insieme al progetto?
              </p>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <BtnGhost onClick={() => setCommessaArchiveModal(null)} disabled={commessaArchiving}>No, lascia attiva</BtnGhost>
                <BtnPrimary onClick={handleArchiveCommessa} disabled={commessaArchiving}><ProgressLabel busy={commessaArchiving} busyLabel="Archiviazione">Sì, archivia commessa</ProgressLabel></BtnPrimary>
              </div>
            </>
          ) : (
            <>
              <div style={{ background: '#fefce8', border: '0.5px solid #fbbf24', padding: '12px 16px', marginBottom: 20 }}>
                <div style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: '#92400e', lineHeight: 1.7 }}>
                  La commessa <strong>{commessaArchiveModal.commessa.nome_commessa}</strong> ha ancora{' '}
                  <strong>{new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(Math.abs(commessaArchiveModal.residuo))}</strong>{' '}
                  di residuo non incassato e non verrà archiviata.
                </div>
              </div>
              <p style={{ fontFamily: "var(--font-ui)", fontSize: 13, color: T.muted, lineHeight: 1.7, marginBottom: 20 }}>
                Il progetto è stato archiviato. Puoi archiviare la commessa manualmente una volta saldato il pagamento.
              </p>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <BtnPrimary onClick={() => setCommessaArchiveModal(null)}>Ok, capito</BtnPrimary>
              </div>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
