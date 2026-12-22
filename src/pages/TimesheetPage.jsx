import { useEffect, useMemo, useState, useRef, useCallback } from "react";
import ProgressLabel from "../components/ProgressLabel";
import { usePageTitleOnMount } from "../hooks/usePageTitle";
import { useStudio } from "../hooks/useStudio";
import { supabase } from "../lib/supabase";
import { formatOre } from "../lib/utils";
import { useTheme } from "../contexts/ThemeContext";
import SlidingTabs from "../components/SlidingTabs";
import { useToast } from "../contexts/ToastContext";
import { conferma } from "../lib/conferma";
import { useLocation } from "react-router-dom";
import { salvaInCoda, erroreDiRete } from "../lib/offlineOutbox";

function getTodayDate() { return new Date().toISOString().slice(0, 10); }
function formatDateDisplay(dateStr) {
  const date = new Date(dateStr);
  const today = new Date();
  const isToday = date.toDateString() === today.toDateString();
  const formatted = date.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" });
  return isToday ? `${formatted} (Oggi)` : formatted;
}
function getInitials(text) {
  if (!text) return "?";
  const parts = text.trim().split(/\s+/);
  return parts.length >= 2 ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase() : text.slice(0, 2).toUpperCase();
}

const HOURS_OPTIONS = [];
for (let h = 0.25; h <= 12; h += 0.25) HOURS_OPTIONS.push({ value: h, label: formatOre(h) });

const AVATAR_COLORS = ["#13315C","#1a6b3c","#7c3aed","#b45309","#be185d","#0e7490"];
function avatarColor(seed = "") {
  let h = 0; for (let i = 0; i < seed.length; i++) h = seed.charCodeAt(i) + ((h << 5) - h);
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length];
}

// ── SHARED UI ────────────────────────────────────────────────────
function FieldLabel({ children }) {
  const { T } = useTheme();
  return <div style={{ fontFamily: "var(--font-ui)", fontSize: 13, fontWeight: 600, color: T.muted, marginBottom: 6 }}>{children}</div>;
}
function Input({ value, onChange, type = "text", placeholder, style = {} }) {
  const { T } = useTheme();
  const [focus, setFocus] = useState(false);
  return (
    <input type={type} value={value} onChange={onChange} placeholder={placeholder}
      onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
      style={{ width: '100%', padding: '8px 12px', boxSizing: 'border-box', border: `1px solid ${focus ? T.navy : T.ink20}`, borderRadius: T.radiusSm, background: T.surface, color: T.ink, fontSize: 12, fontFamily: "var(--font-ui)", outline: 'none', ...style }} />
  );
}
function BtnPrimary({ children, onClick, disabled, type = "button", style = {} }) {
  const { T } = useTheme();
  return (
    <button type={type} onClick={onClick} disabled={disabled} style={{
      background: T.navy, color: '#fff', border: 'none', borderRadius: 99,
      fontFamily: "var(--font-ui)", fontSize: 14, fontWeight: 600,
      padding: '9px 18px', cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.6 : 1, ...style,
    }}>{children}</button>
  );
}
function BtnGhost({ children, onClick, disabled, danger, style = {} }) {
  const { T } = useTheme();
  return (
    <button type="button" onClick={onClick} disabled={disabled} style={{
      background: 'transparent', border: `1px solid ${danger ? T.red : T.ink20}`, borderRadius: 99,
      color: danger ? T.red : T.ink, fontFamily: "var(--font-ui)", fontSize: 14, fontWeight: 600,
      padding: '9px 18px',
      cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.5 : 1, ...style,
    }}>{children}</button>
  );
}
function Modal({ open, onClose, title, children, width = 480 }) {
  const { T } = useTheme();
  if (!open) return null;
  return (
    <div className="asm-modal-bg" style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div className="asm-modal-content" style={{ width: '100%', maxWidth: width, background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.glassBorder}`, boxShadow: T.shadowLg, borderRadius: 24, padding: 24, maxHeight: '90vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <div style={{ fontSize: 20, fontWeight: 700, color: T.ink, letterSpacing: '-0.02em' }}>{title}</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: T.muted, fontSize: 20, lineHeight: 1 }}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}
function Divider() { const { T } = useTheme(); return <div style={{ height: '0.5px', background: T.ink10, margin: '16px 0' }} />; }

// ── HELPERS DATE ─────────────────────────────────────────────────
function getMonday(d) {
  const day = new Date(d); const dow = day.getDay();
  day.setDate(day.getDate() - (dow === 0 ? 6 : dow - 1));
  return day.toISOString().slice(0, 10);
}
function addDays(dateStr, n) {
  const d = new Date(dateStr); d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}
function addWeeks(dateStr, n) { return addDays(dateStr, n * 7); }
function addMonths(dateStr, n) {
  const d = new Date(dateStr); d.setMonth(d.getMonth() + n);
  return d.toISOString().slice(0, 10);
}
function getMonthStart(dateStr) {
  const d = new Date(dateStr); d.setDate(1);
  return d.toISOString().slice(0, 10);
}
function getMonthEnd(dateStr) {
  const d = new Date(dateStr); d.setMonth(d.getMonth() + 1); d.setDate(0);
  return d.toISOString().slice(0, 10);
}
function formatWeekLabel(monday) {
  const sun = addDays(monday, 6);
  const mDate = new Date(monday); const sDate = new Date(sun);
  const mStr = mDate.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
  const sStr = sDate.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
  return `${mStr} – ${sStr}`;
}
function formatMonthLabel(dateStr) {
  return new Date(dateStr).toLocaleDateString('it-IT', { month: 'long', year: 'numeric' });
}
const IT_DAYS_SHORT = ['Lun','Mar','Mer','Gio','Ven','Sab','Dom'];

// ── VISTA PERSONALE ───────────────────────────────────────────────
function VistaTeam({ studioId, projects, currentMemberId, refreshKey = 0 }) {
  const { T } = useTheme();
  const isMobile = window.innerWidth < 768;

  const [mode, setMode]             = useState('settimana');
  const [weekStart, setWeekStart]   = useState(() => getMonday(new Date().toISOString().slice(0,10)));
  const [monthStart, setMonthStart] = useState(() => getMonthStart(new Date().toISOString().slice(0,10)));
  const [entries, setEntries]       = useState([]);
  const [loading, setLoading]       = useState(false);

  const { dateFrom, dateTo, days, label } = useMemo(() => {
    if (mode === 'settimana') {
      const monday = weekStart;
      const daysArr = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
      return { dateFrom: monday, dateTo: addDays(monday, 6), days: daysArr, label: formatWeekLabel(monday) };
    } else {
      const ms = monthStart;
      const me = getMonthEnd(ms);
      const daysArr = [];
      let cur = ms;
      while (cur <= me) { daysArr.push(cur); cur = addDays(cur, 1); }
      return { dateFrom: ms, dateTo: me, days: daysArr, label: formatMonthLabel(ms) };
    }
  }, [mode, weekStart, monthStart]);

  const load = useCallback(async () => {
    if (!studioId || !currentMemberId) return;
    setLoading(true);
    const { data } = await supabase.from('timesheet').select('*')
      .eq('studio', studioId)
      .eq('team_member', currentMemberId)
      .gte('date', dateFrom)
      .lte('date', dateTo)
      .is('deleted_at', null);
    setEntries(data ?? []);
    setLoading(false);
  }, [studioId, currentMemberId, dateFrom, dateTo]);

  useEffect(() => { load(); }, [load, refreshKey]);

  const navigate = dir => {
    if (mode === 'settimana') setWeekStart(p => addWeeks(p, dir));
    else setMonthStart(p => addMonths(p, dir));
  };

  // righe = progetti, colonne = giorni
  const tableData = useMemo(() => {
    const projectIds = [...new Set(entries.map(e => e.project_id).filter(Boolean))];
    return projectIds.map(pid => {
      const proj = projects.find(p => p.id === pid);
      const projEntries = entries.filter(e => e.project_id === pid);
      const byDay = {};
      days.forEach(d => {
        const hrs = projEntries.filter(e => e.date === d).reduce((s, e) => s + (Number(e.hours) || 0), 0);
        byDay[d] = hrs;
      });
      const total = Object.values(byDay).reduce((s, v) => s + v, 0);
      return { id: pid, label: proj?.name || entries.find(e => e.project_id === pid)?.project_name || '—', byDay, total };
    }).sort((a, b) => b.total - a.total);
  }, [entries, projects, days]);

  // Colonne da mostrare (solo quelle con dati, in mese collassa a settimane)
  const columns = useMemo(() => {
    if (mode === 'mese') {
      // raggruppa per settimana (lun-dom)
      const weeks = [];
      let i = 0;
      while (i < days.length) {
        const dayOfWeek = new Date(days[i]).getDay();
        const daysToSun = dayOfWeek === 0 ? 0 : 7 - dayOfWeek;
        const end = Math.min(i + daysToSun, days.length - 1);
        const wDays = days.slice(i, end + 1);
        weeks.push({ key: days[i], label: `${new Date(days[i]).getDate()}/${new Date(days[i]).getMonth()+1}`, days: wDays });
        i = end + 1;
      }
      return weeks.map(w => ({
        key: w.key,
        label: w.label,
        getVal: (byDay) => w.days.reduce((s, d) => s + (byDay[d] || 0), 0),
      }));
    } else {
      const today = new Date().toISOString().slice(0, 10);
      return days.map((d, i) => ({
        key: d,
        label: IT_DAYS_SHORT[i] || IT_DAYS_SHORT[new Date(d).getDay() === 0 ? 6 : new Date(d).getDay() - 1],
        sub: new Date(d).getDate(),
        isToday: d === today,
        isWeekend: new Date(d).getDay() === 0 || new Date(d).getDay() === 6,
        getVal: (byDay) => byDay[d] || 0,
      }));
    }
  }, [days, mode]);

  const totalByCol = useMemo(() =>
    columns.map(col => tableData.reduce((s, row) => s + col.getVal(row.byDay), 0)),
    [columns, tableData]
  );

  const mono = { fontFamily: "var(--font-ui)" };

  return (
    <div className="glass-card" style={{ display: 'flex', flexDirection: 'column', padding: 0, height: '100%', boxSizing: 'border-box', overflow: 'hidden' }}>
      {/* controlli */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '14px 16px 10px' }}>
        <SlidingTabs
          tabs={[{ key: 'settimana', label: 'Sett.' }, { key: 'mese', label: 'Mese' }]}
          active={mode}
          onChange={setMode}
        />
        <div style={{ display: 'flex', alignItems: 'center', gap: 0, border: '1px solid var(--glass-edge)', background: 'var(--glass-bg)', borderRadius: 99, overflow: 'hidden' }}>
          <button onClick={() => navigate(-1)} style={{ background: 'none', border: 'none', borderRight: `0.5px solid ${T.borderMd}`, cursor: 'pointer', color: T.ink, padding: '6px 10px', fontSize: 13, lineHeight: 1 }}>←</button>
          <span style={{ ...mono, fontSize: 12, color: T.ink, whiteSpace: 'nowrap', padding: '0 12px', minWidth: 100, textAlign: 'center' }}>{label}</span>
          <button onClick={() => navigate(1)} style={{ background: 'none', border: 'none', borderLeft: `0.5px solid ${T.borderMd}`, cursor: 'pointer', color: T.ink, padding: '6px 10px', fontSize: 13, lineHeight: 1 }}>→</button>
        </div>
        {loading && <span style={{ ...mono, fontSize: 12, color: T.muted }}>...</span>}
      </div>

      {/* telefono: una riga per progetto con le ore giorno per giorno sotto */}
      {isMobile ? (
        <div style={{ borderTop: `0.5px solid ${T.ink10}` }}>
          {tableData.length === 0 && !loading && (
            <div style={{ padding: '32px 16px', textAlign: 'center', fontSize: 14, color: T.muted }}>Nessuna registrazione in questo periodo.</div>
          )}
          {[...tableData, ...(tableData.length > 1 ? [{ id: '__tot', label: 'Totale', total: tableData.reduce((s, r) => s + r.total, 0), tot: true }] : [])].map(row => (
            <div key={row.id} style={{ padding: '12px 16px', borderBottom: `0.5px solid ${T.ink10}`, background: row.tot ? T.bg : 'transparent' }}>
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ fontSize: 15, fontWeight: row.tot ? 700 : 600, color: T.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.label}</span>
                <span style={{ fontSize: 15, fontWeight: 700, color: T.navy, flexShrink: 0 }}>{formatOre(row.total)} h</span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: `repeat(${columns.length}, minmax(0,1fr))`, gap: 4, marginTop: 8 }}>
                {columns.map((col, ci) => {
                  const val = row.tot ? totalByCol[ci] : col.getVal(row.byDay);
                  return (
                    <div key={col.key} style={{ textAlign: 'center', borderRadius: 8, padding: '4px 0', background: val > 0 ? `${row.tot ? T.navy : (row.color || T.navy)}1c` : "transparent" }}>
                      <div style={{ fontSize: 10.5, color: col.isToday ? T.navy : T.muted, fontWeight: col.isToday ? 700 : 400, whiteSpace: 'nowrap' }}>{col.label}{col.sub !== undefined ? ` ${col.sub}` : ''}</div>
                      <div style={{ fontSize: 12.5, fontWeight: 700, color: val > 0 ? (row.tot ? T.navy : (row.color || T.navy)) : T.ink10, marginTop: 1 }}>{val > 0 ? formatOre(val) : '–'}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
      <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch', flex: 1 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: mode === 'settimana' ? 500 : 400 }}>
          <thead>
            <tr style={{ borderBottom: `1px solid ${T.ink10}` }}>
              <th style={{ padding: '10px 16px', textAlign: 'left', ...mono, fontSize: 13,  color: T.muted, fontWeight: 400, width: isMobile ? 90 : 120 }}>
                Progetto
              </th>
              {columns.map((col, ci) => (
                <th key={col.key} style={{ padding: '10px 4px', textAlign: 'center', ...mono, fontSize: 13, color: col.isToday ? T.navy : col.isWeekend ? T.muted : T.ink, fontWeight: col.isToday ? 700 : 400, background: col.isWeekend ? T.bg : 'transparent', minWidth: 38 }}>
                  <div>{col.label}</div>
                  {col.sub !== undefined && <div style={{ fontSize: 10, color: col.isToday ? T.navy : T.muted, marginTop: 1 }}>{col.sub}</div>}
                </th>
              ))}
              <th style={{ padding: '10px 12px', textAlign: 'right', ...mono, fontSize: 13,  color: T.navy, fontWeight: 700, minWidth: 52 }}>Tot</th>
            </tr>
          </thead>
          <tbody>
            {tableData.length === 0 && !loading ? (
              <tr>
                <td colSpan={columns.length + 2} style={{ padding: '32px 16px', textAlign: 'center', ...mono, fontSize: 13, color: T.muted }}>
                  Nessuna registrazione in questo periodo.
                </td>
              </tr>
            ) : tableData.map((row, ri) => (
              <tr key={row.id} style={{ borderBottom: ri < tableData.length - 1 ? `0.5px solid ${T.ink10}` : 'none', transition: 'background 0.1s' }}
                onMouseEnter={e => e.currentTarget.style.background = T.bg}
                onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
              >
                {/* label */}
                <td style={{ padding: '10px 16px' }}>
                  <span style={{ fontSize: isMobile ? 12 : 13, fontWeight: 600, color: T.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: isMobile ? 80 : 140, display: 'block' }}>{row.label}</span>
                </td>
                {/* celle ore */}
                {columns.map(col => {
                  const val = col.getVal(row.byDay);
                  return (
                    <td key={col.key} style={{ padding: '10px 4px', textAlign: 'center', background: col.isWeekend ? T.bg : 'transparent' }}>
                      {val > 0
                        ? <span style={{ display: 'inline-flex', minWidth: 32, height: 22, background: `${row.color}20`, borderRadius: 5, ...mono, fontSize: 12, color: row.color, fontWeight: 700, alignItems: 'center', justifyContent: 'center', padding: '0 6px' }}>{formatOre(val)}h</span>
                        : <span style={{ ...mono, fontSize: 12, color: 'rgba(14,14,13,0.18)' }}>—</span>
                      }
                    </td>
                  );
                })}
                {/* totale riga */}
                <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                  <span style={{ ...mono, fontSize: 13, fontWeight: 700, color: T.navy }}>{formatOre(row.total)}h</span>
                </td>
              </tr>
            ))}
          </tbody>
          {/* footer totali colonne */}
          {tableData.length > 0 && (
            <tfoot>
              <tr style={{ borderTop: `1px solid ${T.ink10}`, background: T.bg }}>
                <td style={{ padding: '8px 16px', ...mono, fontSize: 13,  color: T.muted }}>Totale</td>
                {totalByCol.map((tot, ci) => (
                  <td key={columns[ci].key} style={{ padding: '8px 4px', textAlign: 'center', background: columns[ci].isWeekend ? T.bg : 'transparent' }}>
                    {tot > 0
                      ? <span style={{ ...mono, fontSize: 12, fontWeight: 700, color: T.navy }}>{formatOre(tot)}h</span>
                      : <span style={{ ...mono, fontSize: 12, color: 'rgba(14,14,13,0.18)' }}>—</span>
                    }
                  </td>
                ))}
                <td style={{ padding: '8px 12px', textAlign: 'right', ...mono, fontSize: 13, fontWeight: 700, color: T.navy }}>
                  {formatOre(tableData.reduce((s, r) => s + r.total, 0))}h
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      )}
    </div>
  );
}

// ── MAIN ─────────────────────────────────────────────────────────
export default function TimesheetPage() {
  const { T } = useTheme();
  const showToast = useToast();
  usePageTitleOnMount("Timesheet");
  const { studioId, teamMember: currentMember } = useStudio();

  const [selectedDate, setSelectedDate] = useState(getTodayDate());
  const [entries, setEntries]           = useState([]);
  const [projects, setProjects]         = useState([]);
  const [teamMembers, setTeamMembers]   = useState([]);
  const [loading, setLoading]           = useState(true);
  const [error, setError]               = useState("");
  const [teamRefreshKey, setTeamRefreshKey] = useState(0);
  const [oreSettimana, setOreSettimana]     = useState({}); // data → ore (utente corrente)

  const [projectSearch, setProjectSearch]   = useState("");
  const [selectedProject, setSelectedProject] = useState(null);
  const [showDrop, setShowDrop]             = useState(false);
  const [hours, setHours]                   = useState(1);
  const [notes, setNotes]                   = useState("");
  const [adding, setAdding]                 = useState(false);

  const [editingEntry, setEditingEntry]     = useState(null);
  const [editHours, setEditHours]           = useState(1);
  const [editNotes, setEditNotes]           = useState("");
  const [savingEdit, setSavingEdit]         = useState(false);

  const searchRef = useRef(null);
  const projectInputRef = useRef(null);
  // arrivo dal "+" rapido del telefono: cursore subito su "Su quale progetto…"
  const location = useLocation();
  const quickN = location.state?.quick === "ore" ? location.state.n : 0;
  useEffect(() => {
    if (!quickN) return;
    const t = setTimeout(() => { const el = projectInputRef.current; if (!el) return; el.scrollIntoView({ block: "center", behavior: "smooth" }); el.focus(); }, 150);
    return () => clearTimeout(t);
  }, [quickN]);

  const loadEntries = async (date) => {
    if (!studioId || !currentMember?.id) return;
    setLoading(true); setError("");
    const { data, error: qErr } = await supabase
      .from("timesheet").select("*")
      .eq("studio", studioId)
      .eq("date", date)
      .eq("team_member", currentMember.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false });
    if (qErr) { setError(qErr.message); setEntries([]); } else setEntries(data ?? []);
    setLoading(false);
  };

  useEffect(() => {
    if (!studioId) return;
    supabase.from("projects").select("id,name,client,archived").eq("studio", studioId).eq("nascosto_offerta", false).order("name", { ascending: true }).then(({ data }) => setProjects(data ?? []));
    supabase.from("team_members").select("id,user_name,user_email,color").eq("studio", studioId).then(({ data }) => setTeamMembers(data ?? []));
  }, [studioId]);

  useEffect(() => { if (studioId && currentMember?.id) loadEntries(selectedDate); }, [selectedDate, studioId, currentMember?.id]);
  // ore salvate offline appena inviate: ricarica il giorno
  useEffect(() => {
    const h = () => { if (studioId && currentMember?.id) loadEntries(selectedDate); };
    window.addEventListener("asm-outbox-inviati", h);
    return () => window.removeEventListener("asm-outbox-inviati", h);
  });

  // Ore della settimana del giorno scelto, per la striscia dei giorni
  const lunediSel = getMonday(selectedDate);
  useEffect(() => {
    if (!studioId || !currentMember?.id) return;
    supabase.from("timesheet").select("date,hours").eq("studio", studioId).eq("team_member", currentMember.id)
      .gte("date", lunediSel).lte("date", addDays(lunediSel, 6)).is("deleted_at", null)
      .then(({ data }) => { const m = {}; (data || []).forEach(r => { m[r.date] = (m[r.date] || 0) + (Number(r.hours) || 0); }); setOreSettimana(m); });
  }, [studioId, currentMember?.id, lunediSel, teamRefreshKey]);

  useEffect(() => {
    function handler(e) { if (searchRef.current && !searchRef.current.contains(e.target)) setShowDrop(false); }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const navigateDate = dir => {
    const d = new Date(selectedDate); d.setDate(d.getDate() + dir);
    setSelectedDate(d.toISOString().slice(0, 10));
  };

  const filteredProjects = useMemo(() => {
    const s = projectSearch.trim().toLowerCase();
    const all = s
      ? projects.filter(p => p.name?.toLowerCase().includes(s) || p.client?.toLowerCase().includes(s))
      : projects;
    const active   = all.filter(p => !p.archived).slice(0, s ? 20 : 10);
    const archived = all.filter(p =>  p.archived).slice(0, s ? 20 : 5);
    return { active, archived, isEmpty: all.length === 0 && s.length > 0 };
  }, [projectSearch, projects]);

  const handleSelectProject = p => { setSelectedProject(p); setProjectSearch(p.name); setShowDrop(false); };
  const handleClearProject = () => { setSelectedProject(null); setProjectSearch(""); setShowDrop(false); };

  const handleAddEntry = async e => {
    e.preventDefault();
    if (!selectedProject) { setError("Seleziona un progetto"); return; }
    if (!hours || hours <= 0) { setError("Inserisci un numero di ore valido"); return; }
    setAdding(true); setError("");

    const nuovaRiga = {
      project_id: selectedProject.id, project_name: selectedProject.name,
      date: selectedDate, hours, notes: notes.trim() || null,
      team_member: currentMember?.id,
      user_name: currentMember?.user_name || currentMember?.user_email || "Utente",
      studio: studioId,
    };
    // Senza campo: le ore restano sul telefono e partono da sole appena torna la rete
    const salvaOffline = async () => {
      const el = await salvaInCoda({ tipo: "insert", table: "timesheet", row: nuovaRiga, studioId });
      setEntries(p => [{ ...nuovaRiga, id: el.id, _offline: true }, ...p]);
      setSelectedProject(null); setProjectSearch(""); setHours(1); setNotes("");
      showToast("Niente connessione: ore salvate sul telefono, le invio appena torna la rete", "success");
      setAdding(false);
    };
    if (typeof navigator !== "undefined" && navigator.onLine === false) { await salvaOffline(); return; }

    // Se esiste già una voce per lo stesso progetto in questa data, somma le ore
    const existing = entries.find(en => en.project_id === selectedProject.id && en.date === selectedDate && !en._offline);
    if (existing) {
      const newHours = (Number(existing.hours) || 0) + Number(hours);
      const mergedNotes = [existing.notes, notes.trim()].filter(Boolean).join(" — ") || null;
      const { data, error: uErr } = await supabase.from("timesheet")
        .update({ hours: newHours, notes: mergedNotes })
        .eq("id", existing.id)
        .select("*").single();
      if (uErr && erroreDiRete(uErr)) { await salvaOffline(); return; }
      if (uErr) { setError(uErr.message); }
      else { setEntries(p => p.map(en => en.id === data.id ? data : en)); setSelectedProject(null); setProjectSearch(""); setHours(1); setNotes(""); setTeamRefreshKey(k => k + 1); }
    } else {
      const { data, error: iErr } = await supabase.from("timesheet").insert(nuovaRiga).select("*").single();
      if (iErr && erroreDiRete(iErr)) { await salvaOffline(); return; }
      if (iErr) { setError(iErr.message); }
      else { setEntries(p => [data, ...p]); setSelectedProject(null); setProjectSearch(""); setHours(1); setNotes(""); setTeamRefreshKey(k => k + 1); }
    }
    setAdding(false);
  };

  const handleSaveEdit = async e => {
    e.preventDefault(); if (!editingEntry) return; setSavingEdit(true);
    const { data, error: uErr } = await supabase.from("timesheet").update({ hours: editHours, notes: editNotes.trim() || null }).eq("id", editingEntry.id).select("*").single();
    if (uErr) showToast("Errore: " + uErr.message);
    else { setEntries(p => p.map(en => en.id === data.id ? data : en)); setEditingEntry(null); setTeamRefreshKey(k => k + 1); }
    setSavingEdit(false);
  };

  const handleDeleteEntry = async () => {
    if (!editingEntry || !(await conferma("Sei sicuro di voler eliminare questa registrazione?"))) return;
    const { error: dErr } = await supabase.rpc('elimina_timesheet', { p_id: editingEntry.id });
    if (dErr) { showToast("Errore: " + dErr.message); return; }
    setEntries(p => p.filter(en => en.id !== editingEntry.id)); setEditingEntry(null); setTeamRefreshKey(k => k + 1);
  };

  const totalHours = useMemo(() => entries.reduce((s, en) => s + (Number(en.hours) || 0), 0), [entries]);

  const getMemberColor = id => { const m = teamMembers.find(m => m.id === id); return m?.color || avatarColor(m?.user_name || m?.user_email || ""); };
  const getProjectName = pid => projects.find(p => p.id === pid)?.name || null;
  const getClientName  = pid => projects.find(p => p.id === pid)?.client || null;

  const selectSt = { width: '100%', padding: '8px 12px', border: `1px solid ${T.ink20}`, borderRadius: T.radiusSm, background: T.surface, color: T.ink, fontSize: 12, fontFamily: "var(--font-ui)", outline: 'none', appearance: 'none' };

  if (!studioId) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: 240, fontFamily: "var(--font-ui)", fontSize: 13, color: T.muted }}>Caricamento...</div>
  );

  const isMobile = window.innerWidth < 768;

  const OBIETTIVO = 8;
  const oggiISO = getTodayDate();
  const giorniSett = Array.from({ length: 7 }, (_, i) => addDays(lunediSel, i));
  const totSett = giorniSett.reduce((t, d) => t + (d === selectedDate ? totalHours : (oreSettimana[d] || 0)), 0);
  const mancano = Math.max(0, OBIETTIVO - totalHours);
  const pctGiorno = Math.min(100, totalHours / OBIETTIVO * 100);
  const pill = { fontFamily: "var(--font-ui)", fontSize: 14, color: T.ink, background: 'var(--glass-bg)', border: '1px solid var(--glass-edge)', borderRadius: 99, padding: '9px 14px', outline: 'none', boxSizing: 'border-box' };
  const ORE_RAPIDE = [0.5, 1, 2, 4, 8];
  const frase = totalHours === 0
    ? (selectedDate > oggiISO ? 'Giorno futuro: puoi già segnare le ore.' : selectedDate === oggiISO ? 'Non hai ancora segnato ore oggi.' : 'Nessuna ora segnata in questo giorno.')
    : totalHours >= OBIETTIVO ? 'Giornata completa.' : `Mancano ${formatOre(mancano)} h per arrivare a ${OBIETTIVO} h.`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

      {/* Header: titolo + navigazione giorno */}
      <div style={{ display: 'flex', alignItems: isMobile ? 'flex-start' : 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ fontSize: isMobile ? 26 : 30, fontWeight: 700, letterSpacing: '-0.03em', color: T.ink, lineHeight: 1.1 }}>Timesheet</div>
          <div style={{ fontSize: 14, color: T.muted, marginTop: 6, textTransform: 'capitalize' }}>{formatDateDisplay(selectedDate)}</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {selectedDate !== oggiISO && <button onClick={() => setSelectedDate(oggiISO)} style={{ ...pill, cursor: 'pointer', fontWeight: 600 }}>Oggi</button>}
          <div style={{ display: 'flex', alignItems: 'center', ...pill, padding: '4px 6px' }}>
            <button onClick={() => navigateDate(-1)} aria-label="Giorno precedente" style={{ background: 'none', border: 'none', cursor: 'pointer', color: T.muted, fontSize: 18, padding: '2px 8px' }}>‹</button>
            <input type="date" value={selectedDate} onChange={e => e.target.value && setSelectedDate(e.target.value)}
              style={{ background: 'transparent', border: 'none', color: T.ink, fontSize: 14, fontFamily: "var(--font-ui)", outline: 'none', cursor: 'pointer' }} />
            <button onClick={() => navigateDate(1)} aria-label="Giorno successivo" style={{ background: 'none', border: 'none', cursor: 'pointer', color: T.muted, fontSize: 18, padding: '2px 8px' }}>›</button>
          </div>
        </div>
      </div>

      {/* Striscia della settimana: un tocco per cambiare giorno */}
      <div className="glass-card" style={{ padding: isMobile ? 12 : '14px 18px', display: 'flex', alignItems: 'center', gap: isMobile ? 6 : 16 }}>
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: isMobile ? 4 : 8 }}>
          {giorniSett.map((d, i) => {
            const ore = d === selectedDate ? totalHours : (oreSettimana[d] || 0);
            const sel = d === selectedDate; const weekend = i >= 5; const oggi = d === oggiISO;
            return (
              <button key={d} type="button" onClick={() => setSelectedDate(d)}
                style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: isMobile ? '8px 2px' : '10px 4px', borderRadius: 14, border: 'none', cursor: 'pointer', fontFamily: 'var(--font-ui)', background: sel ? T.navy : 'transparent', color: sel ? '#fff' : weekend ? T.muted : T.ink, transition: 'background .2s' }}>
                <span style={{ fontSize: 12, opacity: sel ? 0.8 : 1 }}>{IT_DAYS_SHORT[i]}</span>
                <span style={{ fontSize: isMobile ? 16 : 18, fontWeight: 700, lineHeight: 1 }}>{new Date(d).getDate()}{oggi && !sel && <span style={{ display: 'block', width: 4, height: 4, borderRadius: 99, background: T.navy, margin: '3px auto 0' }} />}</span>
                <span style={{ width: '70%', height: 4, borderRadius: 99, background: sel ? 'rgba(255,255,255,0.25)' : T.border, overflow: 'hidden' }}>
                  <span style={{ display: 'block', height: '100%', width: `${Math.min(100, ore / OBIETTIVO * 100)}%`, background: sel ? '#fff' : ore >= OBIETTIVO ? T.green : T.navy, borderRadius: 99 }} />
                </span>
                <span style={{ fontSize: 11, opacity: ore ? 1 : 0.5 }}>{ore ? `${formatOre(ore)}h` : '—'}</span>
              </button>
            );
          })}
        </div>
        {!isMobile && (
          <div style={{ textAlign: 'right', paddingLeft: 16, borderLeft: `0.5px solid ${T.border}`, minWidth: 110 }}>
            <div style={{ fontSize: 12, color: T.muted }}>Settimana</div>
            <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', color: T.ink }}>{formatOre(totSett)} h</div>
            <div style={{ fontSize: 12, color: T.muted }}>di {OBIETTIVO * 5} h</div>
          </div>
        )}
      </div>

      {/* Layout a due colonne */}
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'minmax(0,0.85fr) minmax(0,1.15fr)', gap: 16, alignItems: isMobile ? 'start' : 'stretch' }}>

        {/* ── COLONNA SINISTRA: il giorno scelto ── */}
        <div className="glass-card" style={{ padding: isMobile ? 16 : 20, display: 'flex', flexDirection: 'column', gap: 16, overflow: 'visible' }}>
          {/* Riepilogo del giorno: cambia in base alle ore segnate */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <svg width="52" height="52" viewBox="0 0 36 36" style={{ flexShrink: 0 }}>
              <circle cx="18" cy="18" r="15" fill="none" stroke={T.border} strokeWidth="3.5" />
              <circle cx="18" cy="18" r="15" fill="none" stroke={totalHours >= OBIETTIVO ? T.green : T.navy} strokeWidth="3.5" strokeLinecap="round" strokeDasharray={`${pctGiorno * 0.9425} 94.25`} transform="rotate(-90 18 18)" style={{ transition: 'stroke-dasharray .4s' }} />
              {totalHours >= OBIETTIVO && <path d="M12 18.5l4 4 8-9" fill="none" stroke={T.green} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
            </svg>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', color: T.ink }}>{formatOre(totalHours)} h <span style={{ fontSize: 14, fontWeight: 500, color: T.muted }}>di {OBIETTIVO} h</span></div>
              <div style={{ fontSize: 13, color: totalHours >= OBIETTIVO ? T.green : T.muted, marginTop: 2 }}>{frase}</div>
            </div>
          </div>

          {/* Aggiungi ore */}
          <form onSubmit={handleAddEntry} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div ref={searchRef} style={{ position: 'relative' }}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={T.muted} strokeWidth="2" strokeLinecap="round" style={{ position: 'absolute', left: 13, top: 13 }}><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
              <input ref={projectInputRef} type="text" value={projectSearch}
                onChange={e => { setProjectSearch(e.target.value); setShowDrop(true); if (selectedProject && e.target.value !== selectedProject.name) setSelectedProject(null); }}
                onFocus={() => setShowDrop(true)}
                placeholder="Su quale progetto hai lavorato?"
                style={{ ...pill, width: '100%', paddingLeft: 36, paddingRight: selectedProject ? 34 : 14, fontWeight: selectedProject ? 600 : 400 }} />
              {selectedProject && (
                <button type="button" onClick={handleClearProject} aria-label="Togli progetto"
                  style={{ position: 'absolute', right: 8, top: 9, width: 22, height: 22, borderRadius: 99, border: 'none', background: T.borderMd, color: T.surface, cursor: 'pointer', fontSize: 12, lineHeight: '22px', padding: 0 }}>✕</button>
              )}
              {selectedProject?.archived && <div style={{ marginTop: 6, fontSize: 12, fontWeight: 600, color: '#b45309' }}>Progetto archiviato</div>}
              {showDrop && filteredProjects.isEmpty && (
                <div className="asm-menu asm-menu-t" style={{ position: 'absolute', left: 0, right: 0, top: '100%', zIndex: 20, background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.glassBorder}`, borderRadius: 14, boxShadow: T.shadowMd, padding: '12px 16px', marginTop: 4, fontSize: 13, color: T.muted }}>Nessun progetto trovato</div>
              )}
              {showDrop && !filteredProjects.isEmpty && (filteredProjects.active.length > 0 || filteredProjects.archived.length > 0) && (
                <div className="asm-menu asm-menu-t" style={{ position: 'absolute', left: 0, right: 0, top: '100%', zIndex: 20, background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.glassBorder}`, borderRadius: 14, boxShadow: T.shadowMd, maxHeight: 260, overflowY: 'auto', marginTop: 4, padding: 4 }}>
                  {[...filteredProjects.active.map(p => [p, false]), ...filteredProjects.archived.map(p => [p, true])].map(([p, arch], k) => (
                    <div key={p.id}>
                      {arch && k === filteredProjects.active.length && <div style={{ padding: '8px 12px 4px', fontSize: 12, fontWeight: 600, color: T.muted }}>Archiviati</div>}
                      <button type="button" onClick={() => handleSelectProject(p)}
                        style={{ display: 'block', width: '100%', padding: '8px 12px', textAlign: 'left', background: 'none', border: 'none', borderRadius: 10, cursor: 'pointer', fontFamily: 'var(--font-ui)' }}
                        onMouseEnter={e => e.currentTarget.style.background = T.navyLight}
                        onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                        <div style={{ fontSize: 14, fontWeight: 600, color: arch ? T.muted : T.ink }}>{p.name}</div>
                        {p.client && <div style={{ fontSize: 12, color: T.muted }}>{p.client}</div>}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div style={isMobile ? { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 6 } : { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {ORE_RAPIDE.map(h => (
                <button key={h} type="button" onClick={() => setHours(h)}
                  style={{ ...pill, padding: '7px 12px', cursor: 'pointer', fontWeight: 600, fontSize: 13, background: hours === h ? T.navy : pill.background, color: hours === h ? '#fff' : T.ink, border: hours === h ? '1px solid transparent' : pill.border }}>{formatOre(h)} h</button>
              ))}
              <select className="asm-pill-select" value={hours} onChange={e => setHours(Number(e.target.value))} aria-label="Ore" style={{ ...pill, minWidth: 0, fontSize: 13, fontWeight: ORE_RAPIDE.includes(hours) ? 400 : 600 }}>
                {!ORE_RAPIDE.includes(hours) ? null : <option value={hours} hidden>Altro…</option>}
                {HOURS_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label} h</option>)}
              </select>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input type="text" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Cosa hai fatto? (facoltativo)" style={{ ...pill, flex: 1, minWidth: 0 }} />
              <button type="submit" disabled={adding || !selectedProject}
                style={{ flexShrink: 0, fontFamily: 'var(--font-ui)', fontSize: 14, fontWeight: 600, color: '#fff', background: T.navy, border: 'none', borderRadius: 99, padding: '10px 18px', cursor: adding || !selectedProject ? 'default' : 'pointer', opacity: adding || !selectedProject ? 0.45 : 1 }}>
                <ProgressLabel busy={adding}>Aggiungi</ProgressLabel>
              </button>
            </div>
            {error && <div style={{ fontSize: 13, color: T.red }}>{error}</div>}
          </form>

          {/* Ore registrate nel giorno */}
          {loading ? (
            <div style={{ textAlign: 'center', padding: '24px 0', fontSize: 13, color: T.muted }}>Caricamento...</div>
          ) : entries.length > 0 && (
            <div style={{ margin: '0 -8px' }}>
              {entries.map((en, i) => (
                <button key={en.id} className="glass-row" onClick={() => { if (en._offline) return; setEditingEntry(en); setEditHours(en.hours); setEditNotes(en.notes || ""); }}
                  style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 8px', background: 'none', border: 'none', borderTop: i ? `0.5px solid ${T.border}` : 'none', borderRadius: 10, cursor: 'pointer', textAlign: 'left', width: '100%', fontFamily: 'var(--font-ui)' }}>
                  <span style={{ width: 4, alignSelf: 'stretch', borderRadius: 99, background: T.navy, opacity: 0.6 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 600, color: T.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{getProjectName(en.project_id) || en.project_name || '—'}</div>
                    <div style={{ fontSize: 12, color: T.muted, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[en._offline ? '⏳ da inviare' : null, getClientName(en.project_id), en.notes].filter(Boolean).join(' · ') || 'Nessuna nota'}</div>
                  </div>
                  <div style={{ fontSize: 16, fontWeight: 700, color: T.ink, letterSpacing: '-0.01em', flexShrink: 0 }}>{formatOre(en.hours)} h</div>
                </button>
              ))}
            </div>
          )}
        </div>{/* fine colonna sinistra */}

        {/* ── COLONNA DESTRA: visualizza ore ── */}
        <div style={{ minWidth: 0 }}>
          <VistaTeam studioId={studioId} projects={projects} currentMemberId={currentMember?.id} refreshKey={teamRefreshKey} />
        </div>

      </div>{/* fine grid */}

      {/* Edit Modal */}
      <Modal open={!!editingEntry} onClose={() => setEditingEntry(null)} title="Modifica registrazione">
        <form onSubmit={handleSaveEdit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <FieldLabel>Progetto</FieldLabel>
            <div style={{ padding: '8px 12px', border: `1px solid ${T.ink10}`, borderRadius: T.radiusSm, background: T.bg, fontSize: 12, color: T.muted, fontFamily: "var(--font-ui)" }}>
              {editingEntry?.project_name}
              {getClientName(editingEntry?.project_id) && <span style={{ marginLeft: 8 }}>· {getClientName(editingEntry?.project_id)}</span>}
            </div>
          </div>
          <div>
            <FieldLabel>Ore</FieldLabel>
            <select value={editHours} onChange={e => setEditHours(Number(e.target.value))} style={selectSt}>
              {HOURS_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </div>
          <div>
            <FieldLabel>Note</FieldLabel>
            <textarea value={editNotes} onChange={e => setEditNotes(e.target.value)} rows={3} placeholder="Descrizione attività..."
              style={{ width: '100%', padding: '8px 12px', boxSizing: 'border-box', border: `1px solid ${T.ink20}`, borderRadius: T.radiusSm, background: T.surface, color: T.ink, fontSize: 12, fontFamily: "var(--font-ui)", outline: 'none', resize: 'vertical' }} />
          </div>
          <Divider />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <BtnGhost danger onClick={handleDeleteEntry}>Elimina</BtnGhost>
            <div style={{ display: 'flex', gap: 10 }}>
              <BtnGhost onClick={() => setEditingEntry(null)} disabled={savingEdit}>Annulla</BtnGhost>
              <BtnPrimary type="submit" disabled={savingEdit}><ProgressLabel busy={savingEdit} busyLabel="Salvataggio">Salva</ProgressLabel></BtnPrimary>
            </div>
          </div>
        </form>
      </Modal>

    </div>
  );
}
