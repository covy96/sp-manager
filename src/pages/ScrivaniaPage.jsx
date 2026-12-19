import { useEffect, useMemo, useRef, useState } from "react";
import Toggle from "../components/Toggle";
import ProgressLabel from "../components/ProgressLabel";
import { useNavigate } from "react-router-dom";
import SlidingTabs from "../components/SlidingTabs";
import { useTheme } from '../contexts/ThemeContext';
import { useStudio } from "../hooks/useStudio";
import { getOrCreateTeamMember, supabase } from "../lib/supabase";
import { usePageTitleOnMount } from "../hooks/usePageTitle";
import { useIsMobile } from "../hooks/useIsMobile";
import { handleListKeyDown } from "../lib/listKeyDown";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import { useEscKey } from "../hooks/useEscKey";
import { useToast } from "../contexts/ToastContext";
import { notifyNotaCondivisa, notifyNotaAggiornata } from "../lib/notifications";
import { conferma } from "../lib/conferma";
import PostItBoard from "../components/PostItBoard";

const NOTE_COLORS = [
  '#FFF9C4','#F8BBD0','#C8E6C9','#BBDEFB','#E1BEE7','#FFE0B2','#FFFFFF',
];

function toDateOnly(v) {
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function isOverdue(v) {
  const p = toDateOnly(v);
  return p ? p < toDateOnly(new Date().toISOString()) : false;
}
function formatDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('it-IT', { day:'numeric', month:'short' });
}

// ── TASK ROW ─────────────────────────────────────────────────────
function scadenzaChip(task, T) {
  const d = toDateOnly(task.data_pianificata);
  if (!d) return null;
  const oggi = toDateOnly(new Date().toISOString());
  const diff = Math.round((d - oggi) / 86400000);
  if (diff < 0) return { label: diff === -1 ? 'Ieri' : `${-diff} gg fa`, color: T.red, bg: `color-mix(in srgb, ${T.red} 12%, transparent)` };
  if (diff === 0) return { label: 'Oggi', color: T.navy, bg: `color-mix(in srgb, ${T.navy} 12%, transparent)` };
  if (diff === 1) return { label: 'Domani', color: T.ink, bg: T.border };
  if (diff < 7) return { label: d.toLocaleDateString('it-IT', { weekday:'short' }).replace(/^./, c => c.toUpperCase()), color: T.muted, bg: 'transparent' };
  return { label: formatDate(task.data_pianificata), color: T.muted, bg: 'transparent' };
}

function TaskRow({ task, projectName, onToggle, updating, done, mostraProgetto = true, first = false }) {
  const { T } = useTheme();
  const navigate = useNavigate();
  const chip = done ? null : scadenzaChip(task, T);
  const overdue = !done && isOverdue(task.data_pianificata);
  const meta = [mostraProgetto && projectName && projectName !== '—' ? projectName : null, task.categoria].filter(Boolean).join(' · ');

  return (
    <div className="glass-row" style={{
        display:'flex', alignItems:'center', gap:12, padding:'11px 16px',
        borderTop: first ? 'none' : `0.5px solid ${T.border}`,
        opacity: updating ? 0.5 : 1, transition:'opacity .15s',
      }}>
      <button
        type="button"
        aria-label={done ? 'Riapri task' : 'Completa task'}
        onClick={e => { e.stopPropagation(); onToggle(task, done); }}
        disabled={updating}
        style={{
          width:22, height:22, borderRadius:'50%', flexShrink:0, padding:0,
          border:`1.5px solid ${done ? T.green : overdue ? T.red : T.borderMd}`,
          background: done ? T.green : 'transparent',
          display:'inline-flex', alignItems:'center', justifyContent:'center',
          cursor: updating ? 'not-allowed' : 'pointer', transition:'background .15s, border-color .15s',
        }}>
        {done && <svg width="11" height="8" viewBox="0 0 7 5" fill="none"><path d="M1 2.5L2.5 4L6 1" stroke="#fff" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/></svg>}
      </button>

      <div
        onClick={() => task.project_id && navigate(`/progetti/${task.project_id}`)}
        style={{ minWidth:0, flex:1, cursor: task.project_id ? 'pointer' : 'default' }}>
        <div style={{ fontSize:15, fontWeight:600, color: done ? T.muted : T.ink, textDecoration: done ? 'line-through' : 'none', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
          {task.title || "Task senza titolo"}
        </div>
        {meta && <div style={{ fontSize:13, color:T.muted, marginTop:2, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{meta}</div>}
      </div>

      {chip && (
        <span style={{ flexShrink:0, fontSize:12, fontWeight:600, color:chip.color, background:chip.bg, borderRadius:99, padding: chip.bg === 'transparent' ? '3px 0' : '3px 10px'}}>{chip.label}</span>
      )}
    </div>
  );
}

// ── NOTA CARD ─────────────────────────────────────────────────────
function NoteCard({ note, currentMemberId, teamMembers, studioId, onDelete, onUpdate, onRefresh, single = false }) {
  const { T, isDark } = useTheme();
  const [content, setContent]       = useState(note.content || '');
  const [color, setColor]           = useState(note.color || '#FFF9C4');
  const [isPrivate, setIsPrivate]   = useState(note.is_private !== false);
  const [sharedWith, setSharedWith] = useState(note.shared_with || []);
  const [showShare, setShowShare]   = useState(false);
  const [showMenu, setShowMenu]     = useState(false);
  const [saving, setSaving]         = useState(false);
  const saveTimer = useRef(null);
  const taRef = useRef(null);
  const isTyping = useRef(false); // true mentre l'utente sta digitando (debounce attivo)

  const isOwn = note.author_id === currentMemberId;
  const canEdit = isOwn || sharedWith.includes(currentMemberId);
  const authorName = teamMembers.find(m => m.id === note.author_id)?.user_name || 'Membro';

  // Sync contenuto da remoto: si applica solo se l'utente non sta digitando in questo momento
  useEffect(() => {
    if (!isTyping.current) {
      setContent(note.content || '');
    }
  }, [note.content, note.updated_at]);

  useEffect(() => {
    setSharedWith(note.shared_with || []);
    setIsPrivate(note.is_private !== false);
    setColor(note.color || '#FFF9C4');
  }, [note.shared_with, note.is_private, note.color]);

  const saveContent = (val) => {
    isTyping.current = true;
    clearTimeout(saveTimer.current);
    setSaving(true);
    saveTimer.current = setTimeout(async () => {
      const newUpdatedAt = new Date().toISOString();
      // Usa RPC SECURITY DEFINER per bypassare la RLS UPDATE che blocca i non-autori
      // (i membri in shared_with hanno diritto di scrivere ma non sono author_id)
      const { error } = await supabase.rpc('update_note_content', {
        p_note_id:    note.id,
        p_member_id:  currentMemberId,
        p_content:    val,
        p_updated_at: newUpdatedAt,
      });
      if (!error) {
        onUpdate(note.id, { content: val, updated_at: newUpdatedAt });
        // Notifica autore e membri condivisi (escluso chi sta scrivendo)
        if (studioId && sharedWith.length > 0) {
          const currentMember = teamMembers.find(m => m.id === currentMemberId);
          const editorName = currentMember?.user_name || 'Un collega';
          const toNotify = [...sharedWith, note.author_id].filter((id, i, arr) => id !== currentMemberId && arr.indexOf(id) === i);
          toNotify.forEach(mid => {
            const recipient = teamMembers.find(m => m.id === mid);
            if (recipient?.user_email) {
              notifyNotaAggiornata({ studioId, recipientEmail: recipient.user_email, editorName });
            }
          });
        }
      }
      isTyping.current = false;
      setSaving(false);
    }, 700);
  };

  const saveField = async (updates) => {
    await supabase.from('notes').update({ ...updates, updated_at: new Date().toISOString() }).eq('id', note.id);
    onUpdate(note.id, updates);
  };

  const handleColorChange = (c) => { setColor(c); saveField({ color: c }); };
  const handlePrivacyToggle = () => {
    const next = !isPrivate;
    setIsPrivate(next);
    const sw = next ? [] : sharedWith;
    setSharedWith(sw);
    saveField({ is_private: next, shared_with: sw });
    if (!next) setShowShare(true);
  };
  const handleSharedWith = (memberId) => {
    const wasShared = sharedWith.includes(memberId);
    const next = wasShared ? sharedWith.filter(id => id !== memberId) : [...sharedWith, memberId];
    setSharedWith(next);
    const updates = { shared_with: next };
    if (next.length > 0 && isPrivate) { setIsPrivate(false); updates.is_private = false; }
    saveField(updates);
    // Notifica solo quando si aggiunge (non quando si rimuove)
    if (!wasShared && studioId) {
      const recipient = teamMembers.find(m => m.id === memberId);
      const currentMember = teamMembers.find(m => m.id === currentMemberId);
      if (recipient?.user_email) {
        notifyNotaCondivisa({ studioId, recipientEmail: recipient.user_email, authorName: currentMember?.user_name || 'Un collega' });
      }
    }
  };

  // In dark mode: sfondo scuro con bordo sinistro colorato (i pastelli su nero sono illeggibili)
  const cardStyle = isDark
    ? { background: T.surface, border:`0.5px solid ${T.border}`, borderLeft:`4px solid ${color}`, display:'flex', flexDirection:'column', borderRadius:20, boxShadow:T.shadow, overflow:'hidden' }
    : { background: color, border:`0.5px solid ${T.border}`, display:'flex', flexDirection:'column', borderRadius:20, boxShadow:'0 1px 2px rgba(0,0,0,0.04), 0 8px 24px rgba(0,0,0,0.06)', overflow:'hidden' };

  return (
    <div style={cardStyle}>
      {/* Toolbar */}
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'10px 14px', borderBottom:`0.5px solid ${T.border}`, flexWrap:'wrap', gap:6 }}>
        <div style={{ display:'flex', alignItems:'center', gap:6, flexWrap:'wrap' }}>
          {NOTE_COLORS.map(c => (
            <button key={c} onClick={() => isOwn && handleColorChange(c)} style={{
              width:16, height:16, borderRadius:'50%', background:c,
              border:`1.5px solid ${color === c ? T.ink : T.border}`,
              cursor: isOwn ? 'pointer' : 'default', padding:0, flexShrink:0,
            }}/>
          ))}
          {isOwn && (
            <button onClick={handlePrivacyToggle} style={{
              background:'none', border:`0.5px solid ${isPrivate ? T.muted : T.navy}`, borderRadius: T.radiusSm,
              padding:'2px 10px', cursor:'pointer', marginLeft:4, borderRadius:99,
              fontFamily:"var(--font-ui)", fontSize:12, fontWeight:600,
              color: isPrivate ? T.muted : T.navy,
            }}>
              {isPrivate ? 'Privata' : 'Condivisa'}
            </button>
          )}
          {!isOwn && (
            <span style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.muted }}>
              {authorName}
            </span>
          )}
        </div>
        <div style={{ display:'flex', alignItems:'center', gap:6 }}>
          {saving && <span style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.muted }}>•</span>}
          {isOwn && (
            <div style={{ position:'relative' }}>
              <button onClick={() => setShowMenu(!showMenu)} aria-label="Altre azioni" style={{ background:'none', border:'none', cursor:'pointer', color:T.muted, fontSize:18, lineHeight:1, padding:'0 4px' }}>···</button>
              {showMenu && (
                <div className="asm-menu" style={{ position:'absolute', right:0, top:'100%', background: T.surface, border:`0.5px solid ${T.borderMd}`, width:160, zIndex:30, marginTop:2 }}>
                  <button onClick={() => { setShowShare(!showShare); setShowMenu(false); }}
                    style={{ display:'block', width:'100%', padding:'8px 12px', textAlign:'left', background:'none', border:'none', cursor:'pointer', fontFamily:"var(--font-ui)", fontSize:14, color:T.ink }}>
                    Condivisione
                  </button>
                  <button onClick={() => { onDelete(note.id); setShowMenu(false); }}
                    style={{ display:'block', width:'100%', padding:'8px 12px', textAlign:'left', background:'none', border:'none', cursor:'pointer', fontFamily:"var(--font-ui)", fontSize:14, color:T.red }}>
                    Elimina
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Titolo nota condivisa */}
      {sharedWith.length > 0 && (
        <div style={{
          padding:'6px 12px', borderBottom:`0.5px solid ${T.border}`,
          fontFamily:"var(--font-ui)", fontSize: 12, 
          color: isDark ? T.navy : '#1a3a5c',
          background: isDark ? 'transparent' : 'rgba(0,0,0,0.04)',
        }}>
          {isOwn
            ? `nota con ${sharedWith.map(id => teamMembers.find(m => m.id === id)?.user_name || 'Membro').join(', ')}`
            : `nota di ${authorName}`
          }
        </div>
      )}

      {/* Pannello condivisione */}
      {showShare && isOwn && (
        <div style={{ padding:'8px 12px', borderBottom:`0.5px solid ${T.border}`, background: isDark ? T.surface2 : 'rgba(255,255,255,0.4)' }}>
          <div style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.muted, marginBottom:6, }}>Condividi con:</div>
          {teamMembers.filter(m => m.id !== currentMemberId).map(m => (
            <label key={m.id} style={{ display:'flex', alignItems:'center', gap:8, cursor:'pointer', padding:'2px 0' }}>
              <Toggle size="sm" checked={sharedWith.includes(m.id)} onChange={() => handleSharedWith(m.id)} />
              <span style={{ fontSize:12, color:T.ink }}>{m.user_name || m.user_email}</span>
            </label>
          ))}
        </div>
      )}

      {/* Area testo */}
      <textarea
        ref={taRef}
        value={content}
        onFocus={() => { if (!isTyping.current && onRefresh) onRefresh(); }}
        onChange={e => { if (!canEdit) return; setContent(e.target.value); saveContent(e.target.value); }}
        onKeyDown={e => canEdit && handleListKeyDown(e, content, val => { setContent(val); saveContent(val); })}
        readOnly={!canEdit}
        placeholder={canEdit ? "Inizia a scrivere..." : ""}
        style={{
          flex:1, width:'100%',
          minHeight: single ? 200 : 120,
          maxHeight: single ? 'none' : undefined,
          padding:'12px 16px', boxSizing:'border-box',
          background:'transparent', border:'none', outline:'none',
          fontSize:15, fontFamily:"var(--font-ui)",
          color:T.ink, lineHeight:1.6,
          resize: single ? 'vertical' : 'none',
          cursor: canEdit ? 'text' : 'default',
          overflow: single ? 'auto' : 'hidden',
        }}
      />

      {/* Footer data */}
      <div style={{ padding:'8px 14px', fontFamily:"var(--font-ui)", fontSize:12, color:T.muted, borderTop:`0.5px solid ${T.border}` }}>
        {new Date(note.updated_at || note.created_at).toLocaleDateString('it-IT', { day:'numeric', month:'short' })}
        {sharedWith.length > 0 && ` · condivisa con ${sharedWith.length}`}
      </div>
    </div>
  );
}

// ── NOTA PREVIEW (card compatta per lista multi-nota) ────────────
function NoteCardPreview({ note, onClick, teamMembers, currentMemberId, postit = false }) {
  const { T, isDark } = useTheme();
  const color = note.color || '#FFF9C4';
  const righe = (note.content || '').split('\n').map(r => r.trim()).filter(Boolean);
  const titolo = righe[0] || '';
  const resto = righe.slice(1, 6).join('\n');
  const condivisa = (note.shared_with || []).length > 0;
  const autore = note.author_id !== currentMemberId ? teamMembers?.find(m => m.id === note.author_id)?.user_name : null;
  const cardStyle = {
    background: isDark ? T.surface : color, border:`0.5px solid ${T.border}`, borderRadius:18,
    boxShadow: isDark ? T.shadow : '0 1px 2px rgba(0,0,0,0.04), 0 6px 18px rgba(0,0,0,0.05)',
    cursor:'pointer', padding:'14px 16px', overflow:'hidden', textAlign:'left', width:'100%',
    display:'flex', flexDirection:'column', gap:6, minHeight:110, fontFamily:'var(--font-ui)',
    ...(isDark ? { borderLeft:`4px solid ${color}` } : {}),
    ...(postit ? { height:'100%', boxSizing:'border-box', borderRadius:6, cursor:'inherit', boxShadow: isDark ? T.shadow : '0 1px 1px rgba(0,0,0,0.06), 0 8px 16px rgba(0,0,0,0.08)' } : {}),
  };
  function contenutoNota() { return (<>
      <div style={{ fontSize:15, fontWeight:650, color:T.ink, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', width:'100%' }}>
        {titolo || <span style={{ color:T.muted, fontWeight:500, fontStyle:'italic' }}>Nota vuota</span>}
      </div>
      {resto && (
        <div style={{ fontSize:13, color:T.ink, opacity:0.75, lineHeight:1.5, whiteSpace:'pre-wrap', overflow:'hidden', display:'-webkit-box', WebkitLineClamp: postit ? 3 : 4, WebkitBoxOrient:'vertical' }}>{resto}</div>
      )}
      <div style={{ marginTop:'auto', display:'flex', alignItems:'center', gap:6, fontSize:12, color:T.muted }}>
        <span>{new Date(note.updated_at || note.created_at).toLocaleDateString('it-IT', { day:'numeric', month:'short' })}</span>
        {autore && <span>· di {autore}</span>}
        {condivisa && !autore && <span>· condivisa</span>}
      </div>
    </>); }
  if (postit) return <div style={cardStyle}>{contenutoNota()}</div>;
  return (
    <button type="button" style={cardStyle} onClick={onClick}>
      {contenutoNota()}
    </button>
  );
}

// ── NOTA MODAL (overlay per modifica) ────────────────────────────
function NoteModal({ note, currentMemberId, teamMembers, studioId, onDelete, onUpdate, onRefresh, onClose }) {
  const { T } = useTheme();
  useBodyScrollLock(true);
  useEscKey(onClose);
  return (
    <div onClick={onClose} style={{ position:'fixed', inset:0, zIndex:60, background:'rgba(14,14,13,0.55)', display:'flex', alignItems:'center', justifyContent:'center', padding:16 }}>
      <div onClick={e => e.stopPropagation()} style={{ width:'100%', maxWidth:540, maxHeight:'85vh', display:'flex', flexDirection:'column' }}>
        <NoteCard
          note={note} currentMemberId={currentMemberId} teamMembers={teamMembers} studioId={studioId}
          onDelete={(id) => { onDelete(id); onClose(); }} onUpdate={onUpdate} onRefresh={onRefresh}
          single={true}
        />
        <button onClick={onClose} style={{ marginTop:10, alignSelf:'flex-end', background:T.surface, border:`0.5px solid ${T.borderMd}`, borderRadius:99, color:T.ink, fontFamily:"var(--font-ui)", fontSize:14, fontWeight:600, padding:'8px 20px', cursor:'pointer' }}>
          Chiudi
        </button>
      </div>
    </div>
  );
}

// ── MAIN ─────────────────────────────────────────────────────────
export default function ScrivaniaPage() {
  const { T } = useTheme();
  const showToast = useToast();
  const isMobile = useIsMobile();
  usePageTitleOnMount("Scrivania");
  const { studioId } = useStudio();

  const [currentMemberId, setCurrentMemberId] = useState(null);
  const currentMemberIdRef = useRef(null); // ref per evitare stale closure nel real-time handler
  const [activeTasks, setActiveTasks]         = useState([]);
  const [completedToday, setCompletedToday]   = useState([]);
  const [projectsById, setProjectsById]       = useState({});
  const [notes, setNotes]                     = useState([]);
  const [teamMembers, setTeamMembers]         = useState([]);
  const [loading, setLoading]                 = useState(true);
  const [error, setError]                     = useState("");
  const [updatingTaskId, setUpdatingTaskId]   = useState(null);
  const [taskTab, setTaskTab]                 = useState("active");
  const [creatingNote, setCreatingNote]       = useState(false);
  const [collapsedProjects, setCollapsedProjectsRaw] = useState(() => { try { return new Set(JSON.parse(localStorage.getItem('asm_scrivania_chiusi') || '[]')); } catch { return new Set(); } });
  const setCollapsedProjects = (fn) => setCollapsedProjectsRaw(prev => { const n = typeof fn === 'function' ? fn(prev) : fn; try { localStorage.setItem('asm_scrivania_chiusi', JSON.stringify([...n])); } catch { /* ignore */ } return n; });
  const [expandedNoteId, setExpandedNoteId]   = useState(null);
  const [raggruppa, setRaggruppa] = useState(() => { try { return localStorage.getItem('asm_scrivania_raggruppa') || 'data'; } catch { return 'data'; } });
  const cambiaRaggruppa = (v) => { setRaggruppa(v); try { localStorage.setItem('asm_scrivania_raggruppa', v); } catch { /* ignore */ } };

  const loadData = async () => {
    setLoading(true); setError("");
    const today = new Date().toISOString().slice(0, 10);
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData?.user?.id) { setError("Utente non autenticato."); setLoading(false); return; }

    let tm;
    try { tm = await getOrCreateTeamMember(authData.user); }
    catch(e) { setError(e.message); setLoading(false); return; }
    setCurrentMemberId(tm.id);
    currentMemberIdRef.current = tm.id;

    const [tasksRes, membersRes, notesRes] = await Promise.all([
      supabase.from("tasks").select("*").eq("studio", studioId).eq("assigned_member", tm.id).is("deleted_at", null),
      supabase.from("team_members").select("id,user_name,user_email,color").eq("studio", studioId),
      supabase.rpc("get_notes_for_member", { p_studio_id: studioId, p_member_id: tm.id }),
    ]);

    const combined = tasksRes.data ?? [];
    setActiveTasks(combined.filter(t => t.status !== "completed").sort((a, b) => {
      if (!a.data_pianificata && !b.data_pianificata) return 0;
      if (!a.data_pianificata) return 1; if (!b.data_pianificata) return -1;
      return new Date(a.data_pianificata) - new Date(b.data_pianificata);
    }));
    setCompletedToday(combined.filter(t =>
      t.status === "completed" &&
      t.updated_at >= `${today}T00:00:00` && t.updated_at <= `${today}T23:59:59`
    ));

    const pIds = [...new Set(combined.map(t => t.project_id).filter(Boolean))];
    if (pIds.length > 0) {
      const { data: projs } = await supabase.from("projects").select("id,name").in("id", pIds);
      setProjectsById((projs ?? []).reduce((acc, p) => { acc[p.id] = p.name; return acc; }, {}));
    }
    setTeamMembers(membersRes.data ?? []);
    setNotes(notesRes.data ?? []);
    setLoading(false);
  };

  useEffect(() => { if (studioId) loadData(); }, [studioId]);

  // Real-time notes sync — usa RPC per bypassare RLS anche sui refresh real-time
  const reloadNotesRef = useRef(null);
  const reloadNotes = async (membId, stdId) => {
    const { data } = await supabase.rpc("get_notes_for_member", {
      p_studio_id: stdId ?? studioId,
      p_member_id: membId ?? currentMemberId,
    });
    if (data) setNotes(data);
  };
  // Mantieni sempre aggiornato il ref alla funzione per evitare stale closure nel canale RT
  reloadNotesRef.current = reloadNotes;

  useEffect(() => {
    if (!studioId) return;
    const channel = supabase.channel(`notes-rt-${studioId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notes', filter: `studio=eq.${studioId}` },
        ({ eventType, old: oldRow }) => {
          if (eventType === 'DELETE') {
            setNotes(p => p.filter(n => n.id !== oldRow.id));
          } else {
            // INSERT o UPDATE: usa ref per avere sempre la versione fresca di reloadNotes
            // e currentMemberIdRef per il memberId aggiornato (evita doppia stale closure)
            const mid = currentMemberIdRef.current;
            if (mid) reloadNotesRef.current(mid, studioId);
          }
        })
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [studioId]);

  // Polling di fallback ogni 8s per garantire sync delle note condivise
  // indipendentemente da eventuali problemi RLS con postgres_changes real-time
  useEffect(() => {
    if (!studioId) return;
    const interval = setInterval(() => {
      const mid = currentMemberIdRef.current;
      if (mid) reloadNotesRef.current(mid, studioId);
    }, 8000);
    return () => clearInterval(interval);
  }, [studioId]);

  const groupedActive = useMemo(() => activeTasks.reduce((acc, t) => {
    const key = t.project_id || "senza-progetto";
    if (!acc[key]) acc[key] = []; acc[key].push(t); return acc;
  }, {}), [activeTasks]);

  const toggleTask = async (task, fromDone = false) => {
    const nextStatus = task.status === "completed" ? "todo" : "completed";
    setUpdatingTaskId(task.id);
    if (fromDone) {
      setCompletedToday(p => p.filter(i => i.id !== task.id));
      if (nextStatus !== "completed") setActiveTasks(p => [{ ...task, status: nextStatus }, ...p]);
    } else {
      setActiveTasks(p => p.filter(i => i.id !== task.id));
      if (nextStatus === "completed") setCompletedToday(p => [{ ...task, status: "completed" }, ...p]);
    }
    // Completando o riaprendo un task padre, propaga lo stato alle subtask
    if (nextStatus === "completed") setActiveTasks(p => p.filter(i => i.parent_task_id !== task.id));
    await supabase.from("tasks").update({ status: nextStatus }).eq("parent_task_id", task.id);
    await supabase.from("tasks").update({ status: nextStatus }).eq("id", task.id);
    // Riaprendo un padre, riporta subito le sue subtask (proprie) nella lista attiva:
    // al completamento erano state nascoste, ora sono di nuovo "todo".
    if (nextStatus !== "completed") {
      const mid = currentMemberIdRef.current;
      const { data: subs } = await supabase.from("tasks").select("*")
        .eq("parent_task_id", task.id).eq("assigned_member", mid).is("deleted_at", null);
      if (subs?.length) {
        setActiveTasks(p => {
          const ids = new Set(p.map(i => i.id));
          const toAdd = subs.filter(s => !ids.has(s.id)).map(s => ({ ...s, status: "todo" }));
          return toAdd.length ? [...toAdd, ...p] : p;
        });
      }
    }
    setUpdatingTaskId(null);
  };

  const handleCreateNote = async () => {
    if (creatingNote || !currentMemberId || !studioId) return;
    setCreatingNote(true);
    const { data, error: err } = await supabase.from('notes').insert({
      content: '',
      color: '#FFF9C4',
      is_private: true,
      shared_with: [],
      studio: studioId,
      author_id: currentMemberId,
    }).select('*').single();
    if (!err && data) {
      setNotes(p => [data, ...p]);
      if (isMobile) setExpandedNoteId(data.id); // su mobile apri subito la nota
    }
    setCreatingNote(false);
  };

  const handleNoteUpdate = (id, updates) => setNotes(p => p.map(n => n.id === id ? { ...n, ...updates } : n));
  const handleNoteDelete = async (id) => {
    if (!(await conferma("Eliminare questa nota? Verrà spostata nel cestino."))) return;
    // Rimuovi subito dallo stato locale (ottimistico)
    setNotes(p => p.filter(n => n.id !== id));
    const { error } = await supabase.rpc('delete_note_by_member', {
      p_note_id:   id,
      p_member_id: currentMemberId,
    });
    if (error) {
      showToast('Errore: ' + error.message);
      // Ripristina ricaricando dal DB
      const mid = currentMemberIdRef.current;
      if (mid) reloadNotesRef.current(mid, studioId);
    }
  };

  // Gruppi per scadenza: in ritardo / oggi / questa settimana / più avanti / senza data
  const gruppiData = useMemo(() => {
    const oggi = toDateOnly(new Date().toISOString());
    const fineSett = new Date(oggi); fineSett.setDate(oggi.getDate() + (7 - ((oggi.getDay() + 6) % 7)));
    const g = { ritardo: [], oggi: [], settimana: [], dopo: [], senza: [] };
    for (const t of activeTasks) {
      const d = toDateOnly(t.data_pianificata);
      if (!d) g.senza.push(t);
      else if (d < oggi) g.ritardo.push(t);
      else if (d.getTime() === oggi.getTime()) g.oggi.push(t);
      else if (d < fineSett) g.settimana.push(t);
      else g.dopo.push(t);
    }
    return [
      { key:'ritardo',   label:'In ritardo',        color:T.red,  items:g.ritardo },
      { key:'oggi',      label:'Oggi',              color:T.navy, items:g.oggi },
      { key:'settimana', label:'Questa settimana',  color:T.ink,  items:g.settimana },
      { key:'dopo',      label:'Più avanti',        color:T.ink,  items:g.dopo },
      { key:'senza',     label:'Senza data',        color:T.muted, items:g.senza },
    ].filter(x => x.items.length);
  }, [activeTasks, T]);

  const nRitardo = gruppiData.find(g => g.key === 'ritardo')?.items.length || 0;
  const nOggi = gruppiData.find(g => g.key === 'oggi')?.items.length || 0;
  const frase = (() => {
    if (activeTasks.length === 0) return completedToday.length ? `Hai chiuso tutto: ${completedToday.length} task fatte oggi.` : 'Nessuna task aperta. Scrivania libera.';
    const parti = [];
    if (nOggi) parti.push(`${nOggi} task per oggi`);
    if (nRitardo) parti.push(nOggi ? `${nRitardo} in ritardo` : `${nRitardo} task in ritardo`);
    if (!parti.length) parti.push(`${activeTasks.length} task aperte, niente in scadenza oggi`);
    if (completedToday.length) parti.push(`${completedToday.length} già fatte`);
    return parti.join(', ').replace(/^./, c => c.toUpperCase()) + '.';
  })();

  if (loading) return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'center', height:240, fontSize:14, color:T.muted }}>
      Caricamento scrivania...
    </div>
  );

  const vuoto = (titolo, sotto) => (
    <div style={{ textAlign:'center', padding:'40px 16px' }}>
      <div style={{ width:48, height:48, borderRadius:99, margin:'0 auto 12px', background:`color-mix(in srgb, ${T.green} 14%, transparent)`, display:'flex', alignItems:'center', justifyContent:'center' }}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={T.green} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
      </div>
      <div style={{ fontSize:16, fontWeight:650, color:T.ink }}>{titolo}</div>
      {sotto && <div style={{ fontSize:13, color:T.muted, marginTop:4 }}>{sotto}</div>}
    </div>
  );

  const sezione = (key, titolo, colore, items, mostraProgetto, conteggio = true, collassabile = false) => {
    const chiusa = collassabile && collapsedProjects.has(key);
    const toggle = () => setCollapsedProjects(prev => { const n = new Set(prev); n.has(key) ? n.delete(key) : n.add(key); return n; });
    return (
      <div key={key}>
        <button type="button" onClick={collassabile ? toggle : undefined} style={{ display:'flex', alignItems:'center', gap:8, width:'100%', background:'none', border:'none', padding:'0 4px', margin:'0 0 8px', cursor: collassabile ? 'pointer' : 'default', fontFamily:'var(--font-ui)', textAlign:'left' }}>
          <span style={{ fontSize:15, fontWeight:650, color:colore, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{titolo}</span>
          {conteggio && <span style={{ fontSize:13, color:T.muted }}>{items.length}</span>}
          {collassabile && <svg style={{ marginLeft:'auto', transform: chiusa ? 'rotate(-90deg)' : 'none', transition:'transform .2s' }} width="12" height="12" viewBox="0 0 12 12" fill="none" stroke={T.muted} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 4.5l3 3 3-3"/></svg>}
        </button>
        {!chiusa && (
          <div className="glass-card" style={{ padding:'4px 0', overflow:'hidden' }}>
            {items.map((t, i) => (
              <TaskRow key={t.id} task={t} projectName={projectsById[t.project_id]||"—"} first={i === 0}
                mostraProgetto={mostraProgetto} onToggle={toggleTask} updating={updatingTaskId === t.id} done={taskTab === 'completed'}/>
            ))}
          </div>
        )}
      </div>
    );
  };

  const totOggi = completedToday.length + nOggi + nRitardo;
  const pctOggi = totOggi ? Math.round(completedToday.length / totOggi * 100) : 0;

  const pill = { height:40, borderRadius:99, border:`0.5px solid ${T.borderMd}`, background:T.surface, color:T.ink, fontFamily:'var(--font-ui)', fontSize:14, padding:'0 16px', cursor:'pointer' };

  return (
    <div style={{ display:'flex', flexDirection:'column', gap: isMobile ? 16 : 20 }}>

      {/* Header */}
      <div style={{ display:'flex', alignItems: isMobile ? 'flex-start' : 'flex-end', justifyContent:'space-between', flexWrap:'wrap', gap:12 }}>
        <div style={{ minWidth:0 }}>
          <div style={{ fontSize: isMobile ? 26 : 30, fontWeight: 700, letterSpacing: '-0.025em', color:T.ink }}>Scrivania</div>
          <div style={{ fontSize:15, color:T.muted, marginTop:4 }}>{frase}</div>
        </div>
        <button onClick={handleCreateNote} disabled={creatingNote} style={{ ...pill, background:T.navy, color:'#fff', border:'none', fontWeight:600, padding:'0 20px', opacity: creatingNote ? 0.6 : 1, flexShrink:0 }}>
          <ProgressLabel busy={creatingNote}>+ Nuova nota</ProgressLabel>
        </button>
      </div>

      <div style={{ display:'grid', gridTemplateColumns: isMobile ? '1fr' : 'minmax(0, 1fr) minmax(0, 1fr)', gap: 20, alignItems:'start' }}>

        {/* ── COLONNA TASK ── */}
        <div style={{ display:'flex', flexDirection:'column', gap:14, minWidth:0 }}>
          {/* Avanzamento di oggi */}
          {totOggi > 0 && (
            <div className="glass-card" style={{ padding:'14px 16px', display:'flex', alignItems:'center', gap:14 }}>
              <div style={{ position:'relative', width:44, height:44, flexShrink:0 }}>
                <svg width="44" height="44" viewBox="0 0 44 44"><circle cx="22" cy="22" r="18" fill="none" stroke={T.border} strokeWidth="5"/>
                  <circle cx="22" cy="22" r="18" fill="none" stroke={pctOggi === 100 ? T.green : T.navy} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${pctOggi * 1.131} 200`} transform="rotate(-90 22 22)" style={{ transition:'stroke-dasharray .5s' }}/></svg>
                <div style={{ position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center', fontSize:12, fontWeight:700, color:T.ink }}>{pctOggi}%</div>
              </div>
              <div style={{ minWidth:0 }}>
                <div style={{ fontSize:15, fontWeight:650, color:T.ink }}>{completedToday.length} di {totOggi} fatte oggi</div>
                <div style={{ fontSize:13, color:T.muted, marginTop:2 }}>{pctOggi === 100 ? 'Giornata chiusa, ottimo lavoro.' : nRitardo ? `Parti dalle ${nRitardo} in ritardo.` : `Ne mancano ${totOggi - completedToday.length}.`}</div>
              </div>
            </div>
          )}

          <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
            <div style={{ flex:1, minWidth:180 }}>
              <SlidingTabs fullWidth
                tabs={[
                  { key: "active",    label: `Da fare ${activeTasks.length}` },
                  { key: "completed", label: `Fatte oggi ${completedToday.length}` },
                ]}
                active={taskTab}
                onChange={setTaskTab}
              />
            </div>
            {taskTab === 'active' && activeTasks.length > 0 && (
              <select className="asm-pill-select" value={raggruppa} onChange={e => cambiaRaggruppa(e.target.value)} aria-label="Raggruppa" style={{ ...pill, fontWeight:600 }}>
                <option value="data">{isMobile ? 'Scadenza' : 'Per scadenza'}</option>
                <option value="progetto">{isMobile ? 'Progetto' : 'Per progetto'}</option>
              </select>
            )}
          </div>

          {taskTab === "active" && (
            activeTasks.length === 0 ? <div className="glass-card">{vuoto('Nessuna task aperta', 'Quando ti assegnano qualcosa lo trovi qui.')}</div>
            : raggruppa === 'data'
              ? gruppiData.map(g => sezione(g.key, g.label, g.color, g.items, true))
              : Object.entries(groupedActive).map(([pid, tasks]) => sezione(pid, projectsById[pid] || 'Senza progetto', T.ink, tasks, false, true, true))
          )}

          {taskTab === "completed" && (
            completedToday.length === 0
              ? <div className="glass-card">{vuoto('Ancora niente di chiuso oggi', 'Tocca il cerchio di una task per segnarla fatta.')}</div>
              : sezione('fatte', 'Fatte oggi', T.green, completedToday, true)
          )}
        </div>

        {/* ── COLONNA NOTE ── */}
        <div style={{ display:'flex', flexDirection:'column', gap:10, minWidth:0 }}>
          <div style={{ display: isMobile ? 'flex' : 'none', alignItems:'baseline', gap:8, margin:'0 4px' }}>
            <span style={{ fontSize:15, fontWeight:650, color:T.ink }}>Note</span>
            <span style={{ fontSize:13, color:T.muted }}>{notes.length}</span>
          </div>
          {notes.length === 0 ? (
            <button type="button" onClick={handleCreateNote} className="glass-card" style={{ padding:'40px 16px', textAlign:'center', border:`1.5px dashed ${T.borderMd}`, cursor:'pointer', fontFamily:'var(--font-ui)' }}>
              <div style={{ fontSize:16, fontWeight:650, color:T.ink }}>Nessuna nota</div>
              <div style={{ fontSize:13, color:T.muted, marginTop:4 }}>Tocca qui per scriverne una.</div>
            </button>
          ) : notes.length === 1 ? (
            <NoteCard
              key={notes[0].id} note={notes[0]}
              currentMemberId={currentMemberId} teamMembers={teamMembers} studioId={studioId}
              onDelete={handleNoteDelete} onUpdate={handleNoteUpdate}
              onRefresh={() => reloadNotesRef.current(currentMemberIdRef.current, studioId)}
              single={true}
            />
          ) : (
            isMobile ? (
              <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(180px, 1fr))', gap:10 }}>
                {notes.map(note => (
                  <NoteCardPreview key={note.id} note={note} teamMembers={teamMembers} currentMemberId={currentMemberId} onClick={() => setExpandedNoteId(note.id)} />
                ))}
              </div>
            ) : (
              <PostItBoard notes={notes} storageKey={`asm_postit_${currentMemberId || 'io'}`}
                onOpen={n => setExpandedNoteId(n.id)}
                renderNote={n => <NoteCardPreview postit note={n} teamMembers={teamMembers} currentMemberId={currentMemberId} />} />
            )
          )}
        </div>

        {expandedNoteId && (() => {
          const n = notes.find(x => x.id === expandedNoteId);
          if (!n) return null;
          return (
            <NoteModal
              note={n} currentMemberId={currentMemberId} teamMembers={teamMembers} studioId={studioId}
              onDelete={handleNoteDelete} onUpdate={handleNoteUpdate}
              onRefresh={() => reloadNotesRef.current(currentMemberIdRef.current, studioId)}
              onClose={() => setExpandedNoteId(null)}
            />
          );
        })()}

      </div>

      {error && <div style={{ fontSize:13, color:T.red }}>{error}</div>}
    </div>
  );
}
