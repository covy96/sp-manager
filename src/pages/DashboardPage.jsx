import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePageTitleOnMount } from "../hooks/usePageTitle";
import { useTheme } from '../contexts/ThemeContext';
import { useStudio } from "../hooks/useStudio";
import { usePermissions } from "../hooks/usePermissions";
import { useIsMobile } from "../hooks/useIsMobile";
import { supabase } from "../lib/supabase";
import { calcolaIncassato, formatOre } from "../lib/utils";
import SlidingTabs from "../components/SlidingTabs";
import SmartStack from "../components/SmartStack";
import { offerteDaSollecitare } from "../lib/offerteAttesa";

const AMBER = "#b45309";

// ── HELPERS ──────────────────────────────────────────────────────
function currency(value) {
  return new Intl.NumberFormat("it-IT", {
    style: "currency", currency: "EUR", maximumFractionDigits: 2,
  }).format(Number(value) || 0);
}

function formatDateIt(date) {
  return new Intl.DateTimeFormat("it-IT", {
    weekday: "long", year: "numeric", month: "long", day: "numeric",
  }).format(date);
}

function getMonday(d) {
  d = new Date(d);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  return new Date(d.setDate(diff));
}

// Restituisce il prossimo giorno lavorativo:
// venerdì/sabato/domenica → lunedì prossimo, altrimenti domani
function getNextWorkday() {
  const today = new Date();
  const day = today.getDay(); // 0=dom, 1=lun...5=ven, 6=sab
  let daysToAdd = 1;
  if (day === 5) daysToAdd = 3; // ven → lun
  if (day === 6) daysToAdd = 2; // sab → lun
  if (day === 0) daysToAdd = 1; // dom → lun
  const next = new Date(today);
  next.setDate(today.getDate() + daysToAdd);
  return next;
}

// ── SUB-COMPONENTS ────────────────────────────────────────────────

// Icone stile lucide (tratto 2px), inline per non aggiungere dipendenze
const ICONS = {
  folder: <path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z" />,
  clock: <><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></>,
  check: <><path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></>,
  euro: <><path d="M4 10h12" /><path d="M4 14h9" /><path d="M19 6a7.7 7.7 0 0 0-5.2-2A7.9 7.9 0 0 0 6 12c0 4.4 3.5 8 7.8 8 2 0 3.8-.8 5.2-2" /></>,
  calendar: <><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" /></>,
  arrow: <path d="M5 12h14M12 5l7 7-7 7" />,
  alert: <><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4M12 17h.01" /></>,
};

function Icon({ name, size = 16, color }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color || "currentColor"}
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

function IconChip({ name, color }) {
  return (
    <span className="glass-chip" style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, color }}>
      <Icon name={name} size={16} />
    </span>
  );
}

function TaskRow({ task, onToggle, overdue }) {
  const { T } = useTheme();
  const done = task.status === 'completed';
  const [hover, setHover] = useState(false);

  return (
    <div
      style={{
        display: 'flex', alignItems: 'center', gap: 10,
        padding: '10px 0',
      }}
      className="glass-row"
    >
      {/* Toggle button */}
      <button
        onClick={() => onToggle(task)}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        style={{
          width: 16, height: 16, borderRadius: '50%', flexShrink: 0,
          border: `1px solid ${done ? T.navy : overdue ? T.red : hover ? T.navy : T.borderMd}`,
          background: done ? T.navy : 'transparent',
          cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
          padding: 0,
        }}
      >
        {done && (
          <svg width="8" height="6" viewBox="0 0 8 6" fill="none">
            <path d="M1 3L3 5L7 1" stroke={T.bg} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
        {overdue && !done && (
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: T.red, display: 'block' }} />
        )}
      </button>

      {/* Content */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{
          fontSize: 12, fontWeight: 600,
          color: done ? T.muted : T.ink,
          textDecoration: done ? 'line-through' : 'none',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          fontFamily: "var(--font-ui)",
        }}>{task.title}</div>
        <div style={{
          fontFamily: "var(--font-ui)",
          fontSize: 12, color: T.muted, marginTop: 2,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {task.projects?.name}{task.category ? ` · ${task.category}` : ''}
        </div>
      </div>

      {/* Date (overdue only) */}
      {overdue && (
        <span style={{
          fontFamily: "var(--font-ui)",
          fontSize: 12, color: T.red, flexShrink: 0,
        }}>
          {new Date(task.data_pianificata).toLocaleDateString("it-IT", { day: "numeric", month: "short" })}
        </span>
      )}
    </div>
  );
}

// ── MAIN COMPONENT ────────────────────────────────────────────────
export default function DashboardPage() {
  const { T } = useTheme();
  usePageTitleOnMount("Dashboard");
  const navigate = useNavigate();
  const { user: studioUser, teamMember: studioMember, studioId, loading: studioLoading } = useStudio();
  const permissions = usePermissions();
  const isMobile = useIsMobile();

  const [user, setUser]               = useState(null);
  const [teamMember, setTeamMember]   = useState(null);
  const [loading, setLoading]         = useState(true);

  // "mine" = solo l'utente corrente, "all" = tutto lo studio (solo owner)
  const [scope, setScope] = useState("mine");
  const [vistaElenco, setVistaElenco] = useState(false);

  const [activeProjects, setActiveProjects]   = useState(0);
  const [openTasks, setOpenTasks]             = useState(0);
  const [weekHours, setWeekHours]             = useState(0);
  const [creditToCollect, setCreditToCollect] = useState(0);
  const [incassatoPct, setIncassatoPct]       = useState(null);

  const [todayTasks, setTodayTasks]       = useState([]);
  const [overdueTasks, setOverdueTasks]   = useState([]);
  const [tomorrowTasks, setTomorrowTasks] = useState([]);
  const [scadenzePratiche, setScadenzePratiche] = useState([]);
  // Offerte "In attesa" da 30/60+ giorni — solo per chi è scelto in Team
  const [offerteAttesa, setOfferteAttesa] = useState([]);
  const riceveAlertOfferte = studioMember?.alert_offerte === true;
  // Filtro della card: tutte / solo 60+ / solo 30–59 / nessuna (ricordato sul dispositivo)
  const [filtroAttesa, setFiltroAttesa] = useState(() => {
    try { const v = localStorage.getItem("asm_dash_offerte_attesa"); return v === "60" || v === "30" ? v : "tutte"; } catch { return "tutte"; }
  });
  const cambiaFiltroAttesa = (v) => {
    setFiltroAttesa(v);
    try { localStorage.setItem("asm_dash_offerte_attesa", v); } catch { /* storage non disponibile */ }
  };
  const greeting    = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return "Buongiorno";
    if (h < 18) return "Buon pomeriggio";
    return "Buonasera";
  }, []);
  const todayStr    = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const nextWorkday      = useMemo(() => getNextWorkday(), [todayStr]);
  const isWeekend        = useMemo(() => { const d = new Date().getDay(); return d === 5 || d === 6 || d === 0; }, [todayStr]);
  const nextWorkdayLabel = useMemo(() => {
    if (isWeekend) return "Lunedì";
    return nextWorkday.toLocaleDateString("it-IT", { weekday: "long" });
  }, [isWeekend, nextWorkday]);

  useEffect(() => {
    if (studioLoading || !studioId) return;
    const init = async () => {
      try { await initDati(); }
      catch (err) { console.error("Dashboard:", err); }
      finally { setLoading(false); }
    };
    const initDati = async () => {
      setLoading(true);
      setUser(studioUser);
      setTeamMember(studioMember);

      if (studioUser?.id && studioId) {
        const memberId = studioMember?.id;
        const isAll = scope === "all";

        // Le query sono indipendenti: partono tutte insieme invece che una
        // dopo l'altra (prima erano ~10 round-trip in fila prima di mostrare la pagina).
        const today = new Date().toISOString().split("T")[0];
        // allSettled: offline una sola lettura fallita non deve lasciare la pagina in caricamento
        await Promise.allSettled([
          // 1. Progetti attivi — filtrati per utente se scope=mine
          (async () => {
            let projQ = supabase.from("projects").select("*", { count: "exact", head: true })
              .eq("studio", studioId).eq("archived", false);
            if (!isAll && memberId) projQ = projQ.contains("assigned_users", [memberId]);
            const { count: projCount } = await projQ;
            setActiveProjects(projCount || 0);
          })(),

          // 2. Task aperti — filtrati per utente se scope=mine
          (async () => {
            let taskQ = supabase.from("tasks").select("*", { count: "exact", head: true })
              .eq("studio", studioId).neq("status", "completed").is("parent_task_id", null).is("deleted_at", null);
            if (!isAll && memberId) taskQ = taskQ.eq("assigned_member", memberId);
            const { count: taskCount } = await taskQ;
            setOpenTasks(taskCount || 0);
          })(),

          // 3. Ore settimana (sempre personali)
          (async () => {
            if (!memberId) return;
            const mondayStr = getMonday(new Date()).toISOString().slice(0, 10);
            const { data: times } = await supabase
              .from("timesheet").select("hours")
              .eq("team_member", memberId).is("deleted_at", null).gte("date", mondayStr);
            setWeekHours((times || []).reduce((s, t) => s + (Number(t.hours) || 0), 0));
          })(),

          // 4. Credito da incassare (sempre tutto lo studio): stesso valore di
          // "Da incassare" in Statistiche › Commesse, anno corrente
          (async () => {
            const { data: tutte } = await supabase
              .from("commesse").select("id, importo_offerta_base, data_commessa, created_at").eq("studio", studioId).is("deleted_at", null);
            const annoCorrente = new Date().getFullYear();
            const commesse = (tutte || []).filter(c => {
              const d = c.data_commessa || c.created_at;
              return d && new Date(d).getFullYear() === annoCorrente;
            });
            const totalCommesse = (commesse || []).reduce((s, c) => s + (Number(c.importo_offerta_base) || 0), 0);
            const commessaIds = (commesse || []).map(c => c.id);
            const incassatoMap = await calcolaIncassato(commessaIds, studioId, supabase);
            const totalIncassato = Object.values(incassatoMap).reduce((s, v) => s + v, 0);
            setCreditToCollect(totalCommesse - totalIncassato);
            setIncassatoPct(totalCommesse > 0 ? (totalIncassato / totalCommesse) * 100 : null);
          })(),

          // 5. Task di oggi (sempre personali)
          (async () => {
            if (!memberId) return;
            const { data: allTodayTasks } = await supabase
              .from("tasks").select("*, projects(name)")
              .eq("studio", studioId).eq("assigned_member", memberId)
              .eq("data_pianificata", today)
              .neq("status", "completed")
              .is("parent_task_id", null).is("deleted_at", null)
              .order("created_at", { ascending: true });
            setTodayTasks(allTodayTasks || []);
          })(),

          // 5b. Task scadute (sempre personali)
          (async () => {
            if (!memberId) return;
            const { data: overdue } = await supabase
              .from("tasks").select("*, projects(name)")
              .eq("assigned_member", memberId).eq("studio", studioId)
              .neq("status", "completed").lt("data_pianificata", today)
              .is("parent_task_id", null).is("deleted_at", null).order("data_pianificata", { ascending: true });
            setOverdueTasks(overdue || []);
          })(),

          // 6b. Scadenze pratiche — prossimi 30 giorni
          // Carica pratiche con scadenza manuale impostata dall'utente (campo scadenza nel JSON note)
          (async () => {
            const { data: pratiche } = await supabase
              .from("pratiche_edilizie")
              .select("id, tipo_pratica, protocollo, note, project_id, projects(name)")
              .eq("studio", studioId)
              .not("note", "is", null);

            const parseNoteLocal = (raw) => {
              if (!raw) return null;
              try { const p = JSON.parse(raw); return p?.scadenza || null; } catch { return null; }
            };

            const cutoff14 = new Date(); cutoff14.setDate(cutoff14.getDate() - 14);
            const cutoff14Str = cutoff14.toISOString().slice(0,10);

            const eventi = [];
            for (const p of (pratiche || [])) {
              const scadenza = parseNoteLocal(p.note);
              if (!scadenza?.data) continue;
              if (scadenza.data < cutoff14Str) continue; // più vecchia di 14gg: ignora
              eventi.push({
                ...p,
                eventLabel: scadenza.label || `Scadenza ${p.tipo_pratica}`,
                eventDate: scadenza.data,
                expired: scadenza.data < today,
              });
            }
            eventi.sort((a, b) => a.eventDate.localeCompare(b.eventDate));
            setScadenzePratiche(eventi);
          })(),

          // 7. Offerte in attesa da 30/60+ giorni (destinatari scelti in Team)
          (async () => {
            if (!riceveAlertOfferte) { setOfferteAttesa([]); return; }
            const { data: off } = await supabase
              .from("offerte")
              .select("id, numero_offerta, nome_offerta, cliente, project_name, data_offerta, created_at, stato, importo_totale, importo_offerta_base, archived, deleted_at")
              .eq("studio", studioId).eq("stato", "offerta")
              .eq("archived", false).is("deleted_at", null);
            setOfferteAttesa(offerteDaSollecitare(off || []));
          })(),

          // 6. Task di domani (o lunedì se weekend) — sempre personali
          (async () => {
            if (!memberId) return;
            const nwDay = getNextWorkday().toISOString().slice(0, 10);
            const { data: tmTasks } = await supabase
              .from("tasks").select("*, projects(name)")
              .eq("studio", studioId).eq("assigned_member", memberId)
              .eq("data_pianificata", nwDay)
              .neq("status", "completed")
              .is("parent_task_id", null).is("deleted_at", null)
              .order("created_at", { ascending: true });
            setTomorrowTasks(tmTasks || []);
          })(),
        ]);
      }
      setLoading(false);
    };
    init();
  }, [todayStr, studioId, studioLoading, studioUser, studioMember, scope, riceveAlertOfferte]);

  const toggleTaskStatus = async (task) => {
    const newStatus = task.status === "completed" ? "open" : "completed";
    const { error } = await supabase.from("tasks").update({ status: newStatus }).eq("id", task.id);
    if (!error) {
      // Completando o riaprendo un task padre, propaga lo stato alle subtask
      await supabase.from("tasks").update({ status: newStatus === "completed" ? "completed" : "todo" }).eq("parent_task_id", task.id);
      setTodayTasks(prev => prev.map(t => t.id === task.id ? { ...t, status: newStatus } : t));
      setOverdueTasks(prev =>
        prev.map(t => t.id === task.id ? { ...t, status: newStatus } : t)
            .filter(t => t.status !== "completed")
      );
      setTomorrowTasks(prev => prev.filter(t => t.id !== task.id));
    }
  };

  if (loading) {
    return (
      <div className="glass-dash" style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        height: 240, fontFamily: "var(--font-ui)",
        fontSize: 13, color: T.muted, 
      }}>
        Caricamento dashboard...
      </div>
    );
  }

  // ── Dati per i box ──────────────────────────────────────────────
  const giorniFa = (d) => Math.max(1, Math.round((new Date(todayStr) - new Date(d)) / 86400000));
  const oggiItems = [
    ...overdueTasks.map(t => ({ ...t, _overdue: true })),
    ...todayTasks.filter(t => t.status !== "completed").map(t => ({ ...t, _overdue: false })),
  ];
  const scadenzeVicine = scadenzePratiche.filter(ev => ev.expired || (new Date(ev.eventDate) - new Date(todayStr)) / 86400000 <= 30);
  const offerteOrdinate = [...offerteAttesa].sort((a, b) => (b.giorni || 0) - (a.giorni || 0));
  const offerteFiltrate = offerteOrdinate.filter(o => filtroAttesa === "60" ? o.soglia >= 60 : filtroAttesa === "30" ? o.soglia === 30 : true);
  const nome = teamMember?.user_name ? teamMember.user_name.trim().split(/\s+/)[0] : "";

  // Frase riassuntiva in alto: cosa c'è oggi, in parole semplici
  const riassunto = (() => {
    const parti = [];
    if (todayTasks.length === 0 && overdueTasks.length === 0) parti.push("oggi non hai task in programma");
    else if (todayTasks.length > 0) parti.push(`oggi hai ${todayTasks.length === 1 ? "1 task" : `${todayTasks.length} task`}`);
    if (overdueTasks.length > 0) parti.push(`${overdueTasks.length === 1 ? "1 è rimasto indietro" : `${overdueTasks.length} sono rimasti indietro`}`);
    const urg = scadenzePratiche.filter(ev => !ev.expired && (new Date(ev.eventDate) - new Date(todayStr)) / 86400000 <= 7).length;
    if (urg > 0) parti.push(`${urg === 1 ? "una pratica scade" : `${urg} pratiche scadono`} entro 7 giorni`);
    if (parti.length === 0) return "";
    const s = parti.length > 1 ? parti.slice(0, -1).join(", ") + " e " + parti[parti.length - 1] : parti[0];
    return s.charAt(0).toUpperCase() + s.slice(1) + ".";
  })();

  const pad = isMobile ? 16 : 22;
  const gap = isMobile ? 12 : 16;

  return (
    <div className="glass-dash" style={{ display: 'flex', flexDirection: 'column', gap }}>

      {/* Header: saluto + frase che riassume la giornata */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ minWidth: 0, flex: '1 1 320px' }}>
          <p style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: T.muted,  marginBottom: 6 }}>
            {formatDateIt(new Date())}
          </p>
          <h1 style={{ fontSize: isMobile ? 24 : 30, fontWeight: 700, letterSpacing: '-0.03em', color: T.ink, fontFamily: "var(--font-ui)", margin: 0, lineHeight: 1.1 }}>
            {greeting}{nome ? `, ${nome}` : ""}
          </h1>
          {riassunto && (
            <p style={{ fontSize: isMobile ? 14 : 15, color: T.muted, marginTop: 8, lineHeight: 1.45, maxWidth: 620 }}>{riassunto}</p>
          )}
        </div>
        {permissions.isOwner && (
          <SlidingTabs
            tabs={[{ key: "mine", label: "Solo miei" }, { key: "all", label: "Tutto lo studio" }]}
            active={scope} onChange={setScope}
            style={{ alignSelf: 'flex-start', marginTop: isMobile ? 0 : 18 }}
          />
        )}
      </div>

      {/* Riga principale: box "Oggi" (grande) + numeri */}
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'minmax(0, 1.35fr) minmax(0, 1fr)', gap }}>

        {/* ── OGGI: cambia in base a quanti task ci sono ── */}
        <div className="glass-card" style={{ padding: pad, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <IconChip name="sun" color="var(--glass-accent-2)" />
            <div style={{ flex: 1, fontSize: 16, fontWeight: 600, color: T.ink, letterSpacing: '-0.01em' }}>Oggi</div>
            {oggiItems.length > 1 && (
              <button type="button" onClick={() => setVistaElenco(v => !v)}
                style={{ fontSize: 12, color: T.navy, background: 'none', border: 'none', cursor: 'pointer', padding: '4px 0', fontWeight: 600 }}>
                {vistaElenco ? "Una alla volta" : `Vedi tutti (${oggiItems.length})`}
              </button>
            )}
          </div>

          {vistaElenco && oggiItems.length > 1 ? (
            <div>{oggiItems.map(t => <TaskRow key={t.id} task={t} onToggle={toggleTaskStatus} overdue={t._overdue} />)}</div>
          ) : (
            <SmartStack
              items={oggiItems}
              minHeight={isMobile ? 170 : 200}
              empty={
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'center', minHeight: isMobile ? 170 : 200, gap: 10 }}>
                  <span style={{ width: 44, height: 44, borderRadius: 99, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: `color-mix(in srgb, ${T.green} 14%, transparent)`, color: T.green }}>
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                  </span>
                  <div style={{ fontSize: isMobile ? 22 : 26, fontWeight: 700, color: T.ink, letterSpacing: '-0.02em' }}>Giornata libera</div>
                  <div style={{ fontSize: 14, color: T.muted, lineHeight: 1.45 }}>
                    Nessun task pianificato per oggi.
                    {tomorrowTasks.length > 0 && <> {nextWorkdayLabel} ne hai {tomorrowTasks.length === 1 ? "uno" : tomorrowTasks.length}.</>}
                  </div>
                  <button type="button" onClick={() => navigate("/scrivania")}
                    style={{ marginTop: 4, fontSize: 13, fontWeight: 600, color: T.navy, background: T.navyLight, border: 'none', borderRadius: 99, padding: '8px 14px', cursor: 'pointer' }}>
                    Apri la scrivania →
                  </button>
                </div>
              }
              renderItem={(t, i) => (
                <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', minHeight: isMobile ? 170 : 200, paddingRight: 4 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                      <span style={{
                        fontFamily: "var(--font-ui)", fontSize: 12, fontWeight: 600, 
                        color: t._overdue ? T.red : T.navy,
                        background: `color-mix(in srgb, ${t._overdue ? T.red : T.navy} 12%, transparent)`,
                        borderRadius: 99, padding: '3px 9px', 
                      }}>{t._overdue ? `In ritardo di ${giorniFa(t.data_pianificata)} gg` : "Da fare oggi"}</span>
                      {oggiItems.length > 1 && <span style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: T.muted }}>{i + 1} di {oggiItems.length}</span>}
                    </div>
                    <div style={{ fontSize: isMobile ? 22 : 28, fontWeight: 700, color: T.ink, letterSpacing: '-0.025em', lineHeight: 1.15, overflowWrap: 'anywhere' }}>{t.title}</div>
                    {t.projects?.name && (
                      <div style={{ fontSize: 14, color: T.muted, marginTop: 6 }}>{t.projects.name}{t.category ? ` · ${t.category}` : ''}</div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 8, marginTop: 18, flexWrap: 'wrap' }}>
                    <button type="button" onClick={() => toggleTaskStatus(t)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14, fontWeight: 600, color: '#fff', background: T.navy, border: 'none', borderRadius: 99, padding: '10px 18px', cursor: 'pointer' }}>
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                      Fatto
                    </button>
                    {t.project_id && (
                      <button type="button" onClick={() => navigate(`/progetti/${t.project_id}`)}
                        style={{ fontSize: 14, fontWeight: 600, color: T.ink, background: 'var(--glass-bg)', border: '1px solid var(--glass-edge)', borderRadius: 99, padding: '10px 16px', cursor: 'pointer' }}>
                        Apri progetto
                      </button>
                    )}
                  </div>
                </div>
              )}
            />
          )}
        </div>

        {/* ── Numeri: 2×2 piccoli widget ── */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap, alignContent: 'stretch' }}>
          <MiniWidget label="Ore settimana" value={`${formatOre(weekHours)} h`} onClick={() => navigate("/timesheet")}
            bar={Math.min(100, (weekHours / 40) * 100)} barColor="var(--glass-accent-2)" note="su 40 h" isMobile={isMobile} />
          <MiniWidget label={scope === "all" ? "Task aperti studio" : "Task aperti"} value={openTasks} onClick={() => navigate("/scrivania")}
            note={overdueTasks.length > 0 ? `${overdueTasks.length} in ritardo` : "tutto in orario"} noteColor={overdueTasks.length > 0 ? T.red : T.green} isMobile={isMobile} />
          <MiniWidget label={scope === "all" ? "Progetti attivi" : "Miei progetti"} value={activeProjects} onClick={() => navigate("/progetti")}
            note="in corso" isMobile={isMobile} />
          {permissions.canViewFinancials ? (
            <MiniWidget label="Da incassare" value={currency(creditToCollect)} onClick={() => navigate("/proforma")}
              valueColor={T.green} bar={incassatoPct} barColor={T.green}
              note={incassatoPct != null ? `incassato ${Math.round(incassatoPct)}%` : "anno in corso"} isMobile={isMobile} small />
          ) : (
            <MiniWidget label={nextWorkdayLabel} value={tomorrowTasks.length} note="task in programma" isMobile={isMobile} />
          )}
        </div>
      </div>

      {/* Riga dei box che scorrono da soli */}
      <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : 'repeat(auto-fit, minmax(260px, 1fr))', gap }}>

        {/* Prossimo giorno lavorativo */}
        <StackCard title={nextWorkdayLabel.charAt(0).toUpperCase() + nextWorkdayLabel.slice(1)} icon="calendar" accent={T.navy} count={tomorrowTasks.length} isMobile={isMobile} storeKey="domani">
          <SmartStack items={tomorrowTasks} auto={5000} minHeight={92}
            empty={<VuotoBox testo={`Niente in programma per ${nextWorkdayLabel.toLowerCase()}`} />}
            renderItem={t => (
              <SlideRiga titolo={t.title} sotto={t.projects?.name} onClick={() => t.project_id && navigate(`/progetti/${t.project_id}`)} />
            )} />
        </StackCard>

        {/* Scadenze pratiche */}
        <StackCard title="Scadenze pratiche" icon="alert" accent={scadenzeVicine.some(e => e.expired) ? T.red : AMBER} count={scadenzeVicine.length} isMobile={isMobile} storeKey="scadenze">
          <SmartStack items={scadenzeVicine} auto={6000} minHeight={92} keyOf={(ev) => `${ev.id}-${ev.eventLabel}`}
            empty={<VuotoBox testo="Nessuna scadenza nei prossimi 30 giorni" ok />}
            renderItem={ev => {
              const dl = Math.round((new Date(ev.eventDate) - new Date(todayStr)) / 86400000);
              const c = ev.expired || dl <= 7 ? T.red : dl <= 14 ? AMBER : T.navy;
              return (
                <SlideRiga
                  badge={ev.expired ? "Scaduta" : dl === 0 ? "Oggi" : `Tra ${dl} gg`} badgeColor={c}
                  titolo={ev.tipo_pratica} sotto={[ev.projects?.name, ev.eventLabel].filter(Boolean).join(' · ')}
                  onClick={() => ev.project_id && navigate(`/progetti/${ev.project_id}`)} />
              );
            }} />
        </StackCard>

        {/* Offerte in attesa di risposta */}
        {riceveAlertOfferte && (
          <StackCard title="Offerte senza risposta" icon="euro" accent={AMBER} count={offerteFiltrate.length} isMobile={isMobile} storeKey="offerte"
            onOpen={() => navigate('/offerte?stato=offerta')}
            action={offerteAttesa.length > 0 && (
              <div role="group" aria-label="Filtra offerte in attesa" style={{ display: 'flex', gap: 6 }}>
                {[["tutte", `Tutte ${offerteAttesa.length}`], ["60", `60+ gg ${offerteAttesa.filter(o => o.soglia >= 60).length}`], ["30", `30–59 gg ${offerteAttesa.filter(o => o.soglia === 30).length}`]].map(([v, l]) => (
                  <button key={v} type="button" onClick={() => cambiaFiltroAttesa(v)} aria-pressed={filtroAttesa === v}
                    style={{ height: 28, padding: '0 10px', border: `0.5px solid ${filtroAttesa === v ? T.navy : T.borderMd}`, background: filtroAttesa === v ? T.navy : 'transparent', color: filtroAttesa === v ? '#fff' : T.ink, fontSize: 12.5, fontWeight: 600, fontFamily: 'var(--font-ui)', cursor: 'pointer', whiteSpace: 'nowrap' }}>{l}</button>
                ))}
              </div>
            )}>
            <SmartStack items={offerteFiltrate} auto={7000} minHeight={92}
              empty={<VuotoBox testo={offerteAttesa.length ? "Nessuna offerta con questo filtro" : "Nessuna offerta in attesa da più di 30 giorni"} ok />}
              renderItem={o => {
                const imp = Number(o.importo_totale || o.importo_offerta_base || 0);
                return (
                  <SlideRiga
                    badge={`${o.giorni} giorni`} badgeColor={o.soglia >= 60 ? T.red : AMBER}
                    titolo={o.nome_offerta || "Offerta"}
                    sotto={[o.cliente || o.project_name, imp > 0 ? currency(imp) : null].filter(Boolean).join(" · ")}
                    onClick={() => navigate(`/offerte/${o.id}`)} />
                );
              }} />
          </StackCard>
        )}
      </div>
    </div>
  );
}

// ── Componenti della nuova dashboard ─────────────────────────────
function MiniWidget({ label, value, note, noteColor, valueColor, onClick, bar, barColor, isMobile, small }) {
  const { T } = useTheme();
  return (
    <div className="glass-card glass-lift" role="button" tabIndex={0} onClick={onClick}
      onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick?.(); } }}
      style={{ padding: isMobile ? 14 : 18, minWidth: 0, cursor: 'pointer', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 10, borderRadius: 20 }}>
      <div style={{ fontSize: 12.5, color: T.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</div>
      <div>
        <div style={{ fontSize: small ? (isMobile ? 18 : 22) : (isMobile ? 24 : 30), fontWeight: 700, letterSpacing: '-0.03em', lineHeight: 1, color: valueColor || T.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value}</div>
        {bar != null && (
          <div style={{ height: 5, borderRadius: 99, background: T.border, marginTop: 10, overflow: 'hidden' }}>
            <div style={{ height: '100%', width: `${Math.max(2, Math.min(100, bar))}%`, background: barColor || T.navy, borderRadius: 99, transition: 'width .8s var(--ease-spring)' }} />
          </div>
        )}
        {note && <div style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: noteColor || T.muted, marginTop: 8, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{note}</div>}
      </div>
    </div>
  );
}

function StackCard({ title, icon, accent, count, children, isMobile, action, storeKey, onOpen }) {
  const { T } = useTheme();
  const k = storeKey ? `asm_dash_box_chiuso_${storeKey}` : null;
  const [chiuso, setChiuso] = useState(() => {
    if (!k) return false;
    try { return localStorage.getItem(k) === "1"; } catch { return false; }
  });
  const toggle = () => setChiuso(prev => {
    const v = !prev;
    if (k) { try { localStorage.setItem(k, v ? "1" : "0"); } catch { /* storage non disponibile */ } }
    return v;
  });
  return (
    <div className="glass-card" style={{ padding: isMobile ? 16 : 20, minWidth: 0, alignSelf: chiuso ? 'start' : 'stretch' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: chiuso ? 0 : 12 }}>
        <div role="button" tabIndex={0} aria-expanded={onOpen ? undefined : !chiuso} onClick={onOpen || toggle}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); (onOpen || toggle)(); } }}
          title={onOpen ? 'Apri la pagina' : chiuso ? 'Apri' : 'Chiudi'}
          style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
          <IconChip name={icon} color={accent} />
          <div style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 600, color: T.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div>
          {count > 0 && <span style={{ fontSize: 12, fontWeight: 600, color: T.muted, background: 'var(--glass-bg)', border: '1px solid var(--glass-edge)', borderRadius: 99, padding: '2px 9px' }}>{count}</span>}
        </div>
        <button type="button" onClick={toggle} aria-label={chiuso ? 'Apri' : 'Chiudi'}
          style={{ width: 28, height: 28, padding: 0, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', border: 'none', color: T.muted, cursor: 'pointer' }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
            style={{ transform: chiuso ? 'rotate(-90deg)' : 'none', transition: 'transform .2s' }}><path d="M6 9l6 6 6-6" /></svg>
        </button>
      </div>
      {!chiuso && action && <div style={{ marginBottom: 6 }}>{action}</div>}
      {!chiuso && children}
    </div>
  );
}

function SlideRiga({ badge, badgeColor, titolo, sotto, onClick }) {
  const { T } = useTheme();
  return (
    <div role="button" tabIndex={0} onClick={onClick}
      onKeyDown={e => { if (e.key === "Enter") onClick?.(); }}
      style={{ minHeight: 92, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 6, cursor: onClick ? 'pointer' : 'default', paddingRight: 4 }}>
      {badge && (
        <span style={{ alignSelf: 'flex-start', fontFamily: "var(--font-ui)", fontSize: 12, fontWeight: 600, color: badgeColor, background: `color-mix(in srgb, ${badgeColor} 13%, transparent)`, borderRadius: 99, padding: '2px 8px' }}>{badge}</span>
      )}
      <div style={{ fontSize: 17, fontWeight: 650, color: T.ink, letterSpacing: '-0.015em', lineHeight: 1.2, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{titolo}</div>
      {sotto && <div style={{ fontSize: 13, color: T.muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sotto}</div>}
    </div>
  );
}

function VuotoBox({ testo, ok }) {
  const { T } = useTheme();
  return (
    <div style={{ minHeight: 92, display: 'flex', alignItems: 'center', gap: 10, color: T.muted, fontSize: 14 }}>
      <span style={{ width: 28, height: 28, borderRadius: 99, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: ok ? `color-mix(in srgb, ${T.green} 12%, transparent)` : T.navyLight, color: ok ? T.green : T.navy }}>
        {ok
          ? <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          : <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M5 12h14" /></svg>}
      </span>
      {testo}
    </div>
  );
}
