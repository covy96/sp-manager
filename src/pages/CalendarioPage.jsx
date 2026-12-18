import { useEffect, useMemo, useRef, useState } from "react";
import { usePageTitleOnMount } from "../hooks/usePageTitle";
import { useStudio } from "../hooks/useStudio";
import { getOrCreateTeamMember, supabase } from "../lib/supabase";
import { useTheme } from "../contexts/ThemeContext";
import { useIsMobile } from "../hooks/useIsMobile";
import SlidingTabs from "../components/SlidingTabs";
import GlidePills from "../components/GlidePills";
import Toggle from "../components/Toggle";

const MONTHS   = ["Gennaio","Febbraio","Marzo","Aprile","Maggio","Giugno","Luglio","Agosto","Settembre","Ottobre","Novembre","Dicembre"];
const WEEKDAYS = ["Lun","Mar","Mer","Gio","Ven","Sab","Dom"];

// ── HELPERS DATE ──────────────────────────────────────────────────
function toISO(date) {
  const y=date.getFullYear(), m=String(date.getMonth()+1).padStart(2,"0"), d=String(date.getDate()).padStart(2,"0");
  return `${y}-${m}-${d}`;
}
function getMondayOf(date) {
  const d=new Date(date);
  const day=d.getDay();
  const diff=day===0?-6:1-day;
  d.setDate(d.getDate()+diff); d.setHours(0,0,0,0);
  return d;
}
function addDays(date,n) { const d=new Date(date); d.setDate(d.getDate()+n); return d; }
function addWeeks(date,n) { return addDays(date,n*7); }
function addMonths(date,n) { return new Date(date.getFullYear(), date.getMonth()+n, 1); }

function getMonthRange(year,month) {
  return { start:toISO(new Date(year,month,1)), end:toISO(new Date(year,month+1,0)) };
}
function getWeekDays(monday, count=7) {
  return Array.from({length:count},(_,i)=>addDays(monday,i));
}
function getMonthDays(year,month) {
  const first=new Date(year,month,1);
  const last=new Date(year,month+1,0);
  const firstWd=(first.getDay()+6)%7;
  const total=Math.ceil((firstWd+last.getDate())/7)*7;
  return Array.from({length:total},(_,i)=>{
    const date=new Date(year,month,i-firstWd+1);
    return { date, iso:toISO(date), isCurrentMonth:date.getMonth()===month };
  });
}
function fmtDay(date) { return date.toLocaleDateString('it-IT',{day:'numeric',month:'short'}); }
function fmtDayNum(date) { return String(date.getDate()); }

function getTaskBg(task,today,T) {
  if (task.status==="completed") return { bg:T.surface2, color:T.muted };
  if (task.data_pianificata<today) return { bg:T.redLight, color:T.red };
  return { bg:T.navyLight, color:T.navy };
}

// ── AVATAR ────────────────────────────────────────────────────────
const AVATAR_COLORS=["#13315C","#1a6b3c","#7c3aed","#b45309","#be185d","#0e7490"];
function avatarColor(seed="") {
  let h=0; for(let i=0;i<seed.length;i++) h=seed.charCodeAt(i)+((h<<5)-h);
  return AVATAR_COLORS[Math.abs(h)%AVATAR_COLORS.length];
}
function getInitials(name="") {
  return name.trim().split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0].toUpperCase()).join("");
}

// ── TASK PILL ─────────────────────────────────────────────────────
function TaskPill({ task, today, onClick }) {
  const { T } = useTheme();
  const { bg, color } = getTaskBg(task, today, T);
  return (
    <div onClick={e=>{ if(onClick){ e.stopPropagation(); onClick(task); } }} style={{
      background:bg, color, fontFamily:"var(--font-ui)", fontSize:12, fontWeight:600,
      padding:'3px 8px', borderRadius:6, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap',
      cursor:'pointer', marginBottom:3, textDecoration: task.status==="completed" ? 'line-through' : 'none',
    }}>
      {task.title||"Task"}
    </div>
  );
}

// ── TASK DETAIL — sidebar desktop / bottom sheet mobile ───────────
function TaskSidebar({ tasks, date, projectsById, membersById, onClose, today, isMobile }) {
  const { T } = useTheme();

  const d = date ? new Date(date) : null;
  const isToday = date === today;
  const aperte = tasks.filter(t => t.status !== "completed").length;
  const content = (
    <>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', gap:8, marginBottom:12 }}>
        <div style={{ minWidth:0 }}>
          <div style={{ fontSize:13, color: isToday ? T.navy : T.muted, fontWeight: isToday ? 650 : 500, textTransform:'capitalize' }}>
            {isToday ? 'Oggi' : d ? d.toLocaleDateString('it-IT',{ weekday:'long' }) : ''}
          </div>
          <div style={{ fontSize:22, fontWeight:700, letterSpacing:'-0.02em', color:T.ink, marginTop:2 }}>
            {d ? d.toLocaleDateString('it-IT',{ day:'numeric', month:'long' }) : 'Seleziona un giorno'}
          </div>
          <div style={{ fontSize:13, color:T.muted, marginTop:2 }}>
            {tasks.length === 0 ? 'Giornata libera' : aperte === 0 ? `${tasks.length} task, tutte fatte` : `${aperte} da fare${tasks.length - aperte ? `, ${tasks.length - aperte} fatte` : ''}`}
          </div>
        </div>
        {onClose && <button onClick={onClose} aria-label="Chiudi" style={{ background:'none', border:`0.5px solid ${T.borderMd}`, borderRadius:99, cursor:'pointer', fontSize:16, color:T.muted, width:32, height:32, lineHeight:1, flexShrink:0 }}>×</button>}
      </div>
      {tasks.length===0 ? (
        <div style={{ textAlign:'center', padding:'24px 0 8px' }}>
          <div style={{ width:44, height:44, borderRadius:99, margin:'0 auto 10px', background:`color-mix(in srgb, ${T.green} 14%, transparent)`, display:'flex', alignItems:'center', justifyContent:'center' }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={T.green} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>
          </div>
          <div style={{ fontSize:14, color:T.muted }}>Nessuna task pianificata.</div>
        </div>
      ) : (
        <div>
          {tasks.map((task, i)=>{
            const {color}=getTaskBg(task,today,T);
            const fatta = task.status==="completed";
            return (
              <div key={task.id} style={{ display:'flex', gap:10, padding:'10px 0', borderTop: i ? `0.5px solid ${T.border}` : 'none' }}>
                <span style={{ width:4, borderRadius:99, background:color, flexShrink:0 }}/>
                <div style={{ minWidth:0, flex:1 }}>
                  <div style={{ fontSize:14, fontWeight:600, color: fatta ? T.muted : T.ink, textDecoration: fatta ? 'line-through' : 'none', lineHeight:1.3 }}>{task.title||"Task"}</div>
                  <div style={{ fontSize:12, color:T.muted, marginTop:3 }}>
                    {[projectsById[task.project_id], membersById[task.assigned_member], task.categoria].filter(Boolean).join(' · ') || '—'}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );

  if (isMobile) {
    return (
      <>
        {/* Backdrop */}
        <div onClick={onClose} style={{ position:'fixed', inset:0, zIndex:48, background:'rgba(0,0,0,0.3)', animation:'asm-backdrop-in 200ms ease both' }}/>
        {/* Bottom sheet */}
        <div style={{
          position:'fixed', bottom:64, left:0, right:0, zIndex:49,
          background:T.surface, borderRadius:'16px 16px 0 0',
          padding:'16px 20px 24px',
          maxHeight:'55vh', overflowY:'auto',
          boxShadow:'0 -4px 24px rgba(0,0,0,0.18)',
          animation:'asm-sheet-up 320ms var(--ease-spring) both',
        }}>
          {/* Handle */}
          <div style={{ width:36, height:4, borderRadius:2, background:T.ink20, margin:'0 auto 16px' }}/>
          {content}
        </div>
      </>
    );
  }

  return (
    <div key={date} className="glass-card asm-fade-in" style={{ padding:'18px 20px' }}>
      {content}
    </div>
  );
}

// ── MAIN ─────────────────────────────────────────────────────────
export default function CalendarioPage() {
  const { T } = useTheme();
  usePageTitleOnMount("Calendario");
  const isMobile = useIsMobile();
  const { studioId } = useStudio();
  const now = new Date();
  const todayISO = toISO(now);

  // Vista — su mobile default "3days", su desktop "month"
  const [viewMode, setViewMode] = useState(() => window.innerWidth < 768 ? "3days" : "month");

  const [refDate, setRefDate] = useState(new Date(now));
  const [tasks, setTasks]             = useState([]);
  const [projectsById, setProjectsById] = useState({});
  const [membersById, setMembersById] = useState({});
  const [teamMembers, setTeamMembers] = useState([]);
  const [currentMemberId, setCurrentMemberId] = useState(null);
  const [loading, setLoading]         = useState(true);
  const [error, setError]             = useState("");
  const [selectedMembers, setSelectedMembers] = useState([]);
  const [showMemberFilter, setShowMemberFilter] = useState(false);
  const filterRef = useRef(null);
  const [selectedDay, setSelectedDay] = useState(null);
  // direzione dell'ultimo cambio periodo: il calendario entra da destra (avanti) o da sinistra (indietro)
  const [navDir, setNavDir] = useState(0);

  const loadRange = useMemo(() => {
    if (viewMode==="month") {
      return getMonthRange(refDate.getFullYear(), refDate.getMonth());
    }
    if (viewMode==="week") {
      const mon=getMondayOf(refDate);
      return { start:toISO(mon), end:toISO(addDays(mon,6)) };
    }
    if (viewMode==="3days") {
      return { start:toISO(refDate), end:toISO(addDays(refDate,2)) };
    }
    return { start:todayISO, end:todayISO };
  }, [viewMode, refDate]);

  useEffect(() => {
    if (!studioId||studioId==="null") return;
    const load = async () => {
      setLoading(true); setError("");
      const { data:authData, error:authError } = await supabase.auth.getUser();
      if (authError||!authData?.user?.id) { setError("Utente non autenticato."); setLoading(false); return; }
      let tm;
      try { tm=await getOrCreateTeamMember(authData.user); }
      catch(e) { setError(e.message); setLoading(false); return; }
      setCurrentMemberId(tm.id);

      const [tasksRes, membersRes] = await Promise.all([
        supabase.from("tasks").select("*").eq("studio",studioId).gte("data_pianificata",loadRange.start).lte("data_pianificata",loadRange.end).is("deleted_at",null),
        supabase.from("team_members").select("id,user_name,user_email,color").eq("studio",studioId),
      ]);
      if (tasksRes.error) { setError(tasksRes.error.message); setLoading(false); return; }

      const loaded=tasksRes.data??[];
      const pIds=[...new Set(loaded.map(t=>t.project_id).filter(Boolean))];
      const mIds=[...new Set(loaded.map(t=>t.assigned_member).filter(Boolean))];
      const [pRes,mRes]=await Promise.all([
        pIds.length>0?supabase.from("projects").select("id,name").in("id",pIds):Promise.resolve({data:[]}),
        mIds.length>0?supabase.from("team_members").select("id,user_name,user_email").in("id",mIds):Promise.resolve({data:[]}),
      ]);
      setTasks(loaded);
      setProjectsById((pRes.data??[]).reduce((acc,p)=>({...acc,[p.id]:p.name||"Progetto"}),{}));
      setMembersById((mRes.data??[]).reduce((acc,m)=>({...acc,[m.id]:m.user_name||m.user_email||"Membro"}),{}));
      setTeamMembers(membersRes.data??[]);
      setSelectedDay(null);
      setLoading(false);
    };
    load();
  }, [studioId, loadRange]);

  useEffect(() => {
    function h(e) { if(filterRef.current&&!filterRef.current.contains(e.target)) setShowMemberFilter(false); }
    document.addEventListener("mousedown",h);
    return ()=>document.removeEventListener("mousedown",h);
  }, []);

  const visibleTasks = useMemo(() => {
    const filtered = selectedMembers.length>0
      ? tasks.filter(t=>selectedMembers.includes(t.assigned_member))
      : tasks;
    return [...filtered].sort((a,b)=>{
      if(a.status===b.status) return (a.title||"").localeCompare(b.title||"","it");
      return a.status==="completed"?1:-1;
    });
  }, [tasks, selectedMembers]);

  const tasksByDay = useMemo(() => visibleTasks.reduce((acc,t)=>{
    if(!t.data_pianificata) return acc;
    if(!acc[t.data_pianificata]) acc[t.data_pianificata]=[];
    acc[t.data_pianificata].push(t);
    return acc;
  },{}), [visibleTasks]);

  const selectedDayTasks = selectedDay ? (tasksByDay[selectedDay]??[]) : [];

  const goBack = () => {
    setNavDir(-1);
    if(viewMode==="month") setRefDate(d=>addMonths(d,-1));
    else if(viewMode==="week") setRefDate(d=>addWeeks(d,-1));
    else if(viewMode==="3days") setRefDate(d=>addDays(d,-3));
    else setRefDate(d=>addDays(d,-1));
  };
  const goNext = () => {
    setNavDir(1);
    if(viewMode==="month") setRefDate(d=>addMonths(d,1));
    else if(viewMode==="week") setRefDate(d=>addWeeks(d,1));
    else if(viewMode==="3days") setRefDate(d=>addDays(d,3));
    else setRefDate(d=>addDays(d,1));
  };
  const goToday = () => { setNavDir(refDate > now ? -1 : 1); setRefDate(new Date(now)); };

  const periodLabel = useMemo(() => {
    if(viewMode==="month") return `${MONTHS[refDate.getMonth()]} ${refDate.getFullYear()}`;
    if(viewMode==="week") {
      const mon=getMondayOf(refDate);
      const sun=addDays(mon,6);
      return `${fmtDay(mon)} – ${fmtDay(sun)}`;
    }
    if(viewMode==="3days") return `${fmtDay(refDate)} – ${fmtDay(addDays(refDate,2))}`;
    return fmtDay(now);
  }, [viewMode, refDate]);

  const toggleMember = id => setSelectedMembers(p=>p.includes(id)?p.filter(x=>x!==id):[...p,id]);

  const monthDays = useMemo(()=>getMonthDays(refDate.getFullYear(),refDate.getMonth()),[refDate]);

  // ── VISTA MESE ────────────────────────────────────────────────
  const renderMonth = () => {
    if (isMobile) {
      // Versione mobile: celle compatte con pallini colorati
      return (
        <div className="glass-card" style={{ overflow:'hidden', padding:0 }}>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(7,minmax(0,1fr))', borderBottom:`0.5px solid ${T.ink10}` }}>
            {WEEKDAYS.map(d=>(
              <div key={d} style={{ fontSize:12, fontWeight:600, color:T.muted, padding:'10px 0 8px', textAlign:'center' }}>{d}</div>
            ))}
          </div>
          <GlidePills style={{ display:'grid', gridTemplateColumns:'repeat(7,minmax(0,1fr))' }} pillStyle={{ zIndex:2, background:T.navyLight, boxShadow:`inset 0 0 0 1px ${T.navy}33`, borderRadius:10 }}>
            {monthDays.map(day=>{
              const dayTasks=tasksByDay[day.iso]??[];
              const isToday=day.iso===todayISO;
              const isSel=day.iso===selectedDay;
              // Raggruppa task per colore (completate=grigio, scadute=rosso, attive=navy)
              const dots = [];
              const active = dayTasks.filter(t=>t.status!=="completed"&&t.data_pianificata>=todayISO);
              const overdue = dayTasks.filter(t=>t.status!=="completed"&&t.data_pianificata<todayISO);
              const done = dayTasks.filter(t=>t.status==="completed");
              if(overdue.length>0) dots.push(T.red);
              if(active.length>0) dots.push(T.navy);
              if(done.length>0) dots.push(T.muted);
              return (
                <button key={day.iso} data-glide-active={isSel} onClick={()=>setSelectedDay(isSel?null:day.iso)} style={{
                  minHeight:52,
                  padding:'4px 2px', textAlign:'center', cursor:'pointer',
                  background:'transparent', fontFamily:'var(--font-ui)',
                  display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'space-between',
                  border:'none', borderBottom:`0.5px solid ${T.ink10}`, borderRight:`0.5px solid ${T.ink10}`,
                }}>
                  <div style={{ width:28, height:28, borderRadius:99, display:'flex', alignItems:'center', justifyContent:'center', fontSize:14, background: isToday ? T.navy : 'transparent', color: isToday ? '#fff' : day.isCurrentMonth ? T.ink : T.ink20, fontWeight: isToday ? 700 : 500 }}>
                    {day.date.getDate()}
                  </div>
                  {dots.length>0 && (
                    <div style={{ display:'flex', gap:2, justifyContent:'center', paddingBottom:2 }}>
                      {dots.slice(0,3).map((c,i)=>(
                        <div key={i} style={{ width:5, height:5, borderRadius:'50%', background:c }}/>
                      ))}
                    </div>
                  )}
                </button>
              );
            })}
          </GlidePills>
        </div>
      );
    }

    // Desktop: versione originale con scroll
    return (
      <div style={{ overflowX:'auto' }}>
        <div className="glass-card" style={{ overflow:'hidden', minWidth:560, padding:0 }}>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(7,minmax(0,1fr))', borderBottom:`0.5px solid ${T.ink10}` }}>
            {WEEKDAYS.map((d,i)=>(
              <div key={d} style={{ fontSize:13, fontWeight:600, color: i>4 ? T.muted : T.ink, padding:'12px 0 10px', textAlign:'center' }}>{d}</div>
            ))}
          </div>
          <GlidePills style={{ display:'grid', gridTemplateColumns:'repeat(7,minmax(0,1fr))' }} pillStyle={{ zIndex:2, background:T.navyLight, boxShadow:`inset 0 0 0 1px ${T.navy}33`, borderRadius:10 }}>
            {monthDays.map(day=>{
              const dayTasks=tasksByDay[day.iso]??[];
              const visible=dayTasks.slice(0,3);
              const hidden=Math.max(dayTasks.length-3,0);
              const isToday=day.iso===todayISO;
              const isSel=day.iso===selectedDay;
              return (
                <button key={day.iso} data-glide-active={isSel} onClick={()=>setSelectedDay(isSel?null:day.iso)} style={{
                  minHeight:104, verticalAlign:'top',
                  padding:'6px 6px', textAlign:'left', cursor:'pointer', display:'flex', flexDirection:'column', alignItems:'stretch', minWidth:0,
                  background: day.isCurrentMonth ? 'transparent' : 'rgba(0,0,0,0.025)',
                  border:'none', borderBottom:`0.5px solid ${T.ink10}`, borderRight:`0.5px solid ${T.ink10}`, fontFamily:'var(--font-ui)',
                }}>
                  <div style={{ width:26, height:26, borderRadius:99, display:'flex', alignItems:'center', justifyContent:'center', fontSize:13, background: isToday ? T.navy : 'transparent', color: isToday ? '#fff' : day.isCurrentMonth ? T.ink : T.muted, fontWeight: isToday ? 700 : 500, marginBottom:4, opacity: day.isCurrentMonth ? 1 : 0.6 }}>
                    {day.date.getDate()}
                  </div>
                  {visible.map(t=><TaskPill key={t.id} task={t} today={todayISO}/>)}
                  {hidden>0&&<div style={{ fontSize:12, fontWeight:600, color:T.muted, paddingLeft:4 }}>altre {hidden}</div>}
                </button>
              );
            })}
          </GlidePills>
        </div>
      </div>
    );
  };

  // ── VISTA SETTIMANA / 3 GIORNI ────────────────────────────────
  const renderMultiDay = (count) => {
    const startDate = count===7 ? getMondayOf(refDate) : new Date(refDate);
    const days = getWeekDays(startDate, count);
    const minW = count === 7 ? 560 : 320;
    return (
      <div style={{ overflowX: (!isMobile || count===7) && count!==3 ? 'auto' : 'visible' }}>
        <div className="glass-card" style={{ overflow:'hidden', padding:0, minWidth: isMobile && count<=3 ? undefined : minW }}>
          {/* Header giorni */}
          <div style={{ display:'grid', gridTemplateColumns:`repeat(${count},minmax(0,1fr))`, borderBottom:`0.5px solid ${T.ink10}` }}>
            {days.map((d,i)=>{
              const iso=toISO(d);
              const isToday=iso===todayISO;
              return (
                <div key={i} style={{ padding: isMobile ? '8px 4px' : '10px 8px', textAlign:'center', borderRight:i<count-1?`0.5px solid ${T.ink10}`:'none' }}>
                  <div style={{ fontSize:12, fontWeight:600, color:isToday?T.navy:T.muted, marginBottom:4 }}>
                    {WEEKDAYS[(i + (count===7 ? 0 : new Date(startDate).getDay() === 0 ? 6 : new Date(startDate).getDay() - 1)) % 7]}
                  </div>
                  <div style={{ fontFamily:"var(--font-ui)", fontSize:20, fontWeight:650, color:isToday?'#fff':T.ink, width:38, height:38, borderRadius:'50%', background:isToday?T.navy:'transparent', display:'flex', alignItems:'center', justifyContent:'center', margin:'0 auto' }}>
                    {fmtDayNum(d)}
                  </div>
                  
                </div>
              );
            })}
          </div>
          {/* Colonne task */}
          <GlidePills style={{ display:'grid', gridTemplateColumns:`repeat(${count},minmax(0,1fr))`, minHeight: isMobile ? 200 : 300 }} pillStyle={{ zIndex:2, background:T.navyLight, boxShadow:`inset 0 0 0 1px ${T.navy}33`, borderRadius:10 }}>
            {days.map((d,i)=>{
              const iso=toISO(d);
              const dayTasks=tasksByDay[iso]??[];
              const isToday=iso===todayISO;
              const isSel=iso===selectedDay;
              return (
                <div key={i} data-glide-active={isSel} onClick={()=>setSelectedDay(isSel?null:iso)} style={{
                  padding: isMobile ? '6px 4px' : '8px 6px',
                  borderRight:i<count-1?`0.5px solid ${T.ink10}`:'none',
                  background:isToday?`color-mix(in srgb, ${T.navy} 4%, transparent)`:'transparent',
                  cursor:'pointer', minHeight: isMobile ? 120 : 200,
                }}>
                  {dayTasks.length===0 ? (
                    <div style={{ fontSize:12, color:T.ink20, padding:'8px 0', textAlign:'center' }}>—</div>
                  ) : dayTasks.map(t=>(
                    <TaskPill key={t.id} task={t} today={todayISO} onClick={()=>setSelectedDay(iso)}/>
                  ))}
                </div>
              );
            })}
          </GlidePills>
        </div>
      </div>
    );
  };

  // ── VISTA OGGI ────────────────────────────────────────────────
  const renderToday = () => (
    <TaskSidebar tasks={tasksByDay[todayISO]??[]} date={todayISO} projectsById={projectsById} membersById={membersById} today={todayISO} isMobile={false}/>
  );

  if (loading) return (
    <div style={{ display:'flex', alignItems:'center', justifyContent:'center', height:240, fontFamily:"var(--font-label)", fontSize:11, color:T.muted }}>
      Caricamento calendario...
    </div>
  );
  if (error) return (
    <div style={{ border:`0.5px solid ${T.ink10}`, borderRadius: T.radiusSm, background:T.surface, padding:32, color:T.red, fontSize:13 }}>Errore: {error}</div>
  );

  // Viste disponibili
  const TABS_DESKTOP = [
    { key:'month',  label:'Mese'      },
    { key:'week',   label:'Settimana' },
    { key:'3days',  label:'3 Giorni'  },
    { key:'today',  label:'Oggi'      },
  ];
  const TABS_MOBILE = [
    { key:'3days',  label:'3 Giorni'  },
    { key:'month',  label:'Mese'      },
    { key:'today',  label:'Oggi'      },
  ];
  const tabs = isMobile ? TABS_MOBILE : TABS_DESKTOP;

  const showSidebar = viewMode==="month" || viewMode==="week" || viewMode==="3days";
  // Pannello a destra: giorno scelto, altrimenti oggi (se nel periodo) o il primo giorno del periodo
  const giornoDefault = todayISO >= loadRange.start && todayISO <= loadRange.end ? todayISO : loadRange.start;
  const giornoPannello = selectedDay || giornoDefault;

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:16 }}>

      {/* ── HEADER ── */}
      <div style={{ minWidth:0 }}>
        <div style={{ fontSize: isMobile ? 26 : 30, fontWeight:700, letterSpacing:'-0.025em', color:T.ink }}>Calendario</div>
        <div style={{ fontSize:15, color:T.muted, marginTop:4 }}>
          {(() => {
            const aperte = visibleTasks.filter(t => t.status !== 'completed');
            const ritardo = aperte.filter(t => t.data_pianificata < todayISO).length;
            const oggi = (tasksByDay[todayISO] ?? []).filter(t => t.status !== 'completed').length;
            if (!visibleTasks.length) return 'Nessuna task pianificata in questo periodo.';
            const parti = [`${visibleTasks.length} task nel periodo`];
            if (oggi) parti.push(`${oggi} oggi`);
            if (ritardo) parti.push(`${ritardo} in ritardo`);
            return parti.join(', ') + '.';
          })()}
        </div>
      </div>

      {/* ── TOOLBAR — riga unica ── */}
      <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>

        <SlidingTabs
          tabs={tabs}
          active={viewMode}
          onChange={key => { setNavDir(0); setViewMode(key); if (key==="today") setRefDate(new Date(now)); }}
          style={{ flexShrink:0 }}
        />

        {viewMode!=="today" && (<>
          <div style={{ display:'inline-flex', alignItems:'center', height:40, borderRadius:99, border:`0.5px solid ${T.borderMd}`, background:T.surface, overflow:'hidden', ...(isMobile ? { order:3, flex:'1 1 100%', justifyContent:'space-between' } : {}) }}>
            <button onClick={goBack} aria-label="Periodo precedente" style={{ background:'none', border:'none', cursor:'pointer', color:T.ink, padding:'0 14px', height:'100%', fontSize:16 }}>‹</button>
            <span style={{ fontSize:14, fontWeight:600, color:T.ink, minWidth:150, textAlign:'center', whiteSpace:'nowrap' }}>{periodLabel}</span>
            <button onClick={goNext} aria-label="Periodo successivo" style={{ background:'none', border:'none', cursor:'pointer', color:T.ink, padding:'0 14px', height:'100%', fontSize:16 }}>›</button>
          </div>
          {!isMobile && <button onClick={goToday} style={{ height:40, borderRadius:99, border:`0.5px solid ${T.borderMd}`, background:T.surface, color:T.muted, fontFamily:'var(--font-ui)', fontSize:14, padding:'0 16px', cursor:'pointer' }}>Oggi</button>}
        </>)}

        {/* Filtro utenti */}
        <div ref={filterRef} style={{ position:'relative', flexShrink:0, marginLeft:'auto' }}>
          <button onClick={()=>setShowMemberFilter(!showMemberFilter)} style={{
            display:'flex', alignItems:'center', gap:6, height:40,
            border:`0.5px solid ${selectedMembers.length>0 ? T.navy : T.borderMd}`,
            borderRadius:99,
            background: selectedMembers.length>0 ? T.navyLight : T.surface,
            padding:'0 16px', cursor:'pointer',
            fontFamily:"var(--font-ui)", fontSize:14, fontWeight:600,
            color: selectedMembers.length>0 ? T.navy : T.ink,
          }}>
            {selectedMembers.length>0 ? `Persone · ${selectedMembers.length}` : `Tutte le persone`}
          </button>

          {showMemberFilter && (
            <div className="asm-menu" style={{ position:'absolute', right:0, top:'100%', marginTop:4, width:240, background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`0.5px solid ${T.borderMd}`, borderRadius:T.radiusSm, boxShadow:T.shadowLg, overflow:'hidden', zIndex:30 }}>
              <div style={{ padding:8, maxHeight:240, overflowY:'auto' }}>
                {teamMembers.map(m=>(
                  <label key={m.id} style={{ display:'flex', alignItems:'center', gap:8, padding:'6px 0', cursor:'pointer' }}>
                    <div style={{ width:22,height:22,borderRadius:'50%',background:m.color||avatarColor(m.user_name||m.user_email||""),display:'flex',alignItems:'center',justifyContent:'center',fontSize:10,fontWeight:600,color:'#fff',flexShrink:0 }}>
                      {getInitials(m.user_name||m.user_email)}
                    </div>
                    <span style={{ fontSize:14, color:T.ink, flex:1, minWidth:0, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{m.user_name||m.user_email}</span>
                    <Toggle size="sm" checked={selectedMembers.includes(m.id)} onChange={()=>toggleMember(m.id)} label={m.user_name||m.user_email}/>
                  </label>
                ))}
              </div>
              {selectedMembers.length>0 && (
                <div style={{ padding:'8px 12px', borderTop:`0.5px solid ${T.border}` }}>
                  <button onClick={()=>setSelectedMembers([])} style={{ background:'none', border:'none', cursor:'pointer', fontFamily:"var(--font-ui)", fontSize:14, color:T.red }}>
                    Mostra tutti
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── CONTENUTO ── */}
      {viewMode==="today" ? (
        renderToday()
      ) : (
        <>
          {/* Desktop: griglia con sidebar laterale */}
          {!isMobile ? (
            <div className="asm-split">
              <div className="asm-split-main" key={`${viewMode}-${periodLabel}`} style={{ minWidth:0, animation: navDir ? `${navDir > 0 ? 'asm-cal-in-next' : 'asm-cal-in-prev'} 300ms var(--ease-spring) both` : 'asm-backdrop-in 200ms ease both' }}>
                {viewMode==="month" && renderMonth()}
                {viewMode==="week"  && renderMultiDay(7)}
                {viewMode==="3days" && renderMultiDay(3)}
              </div>
              {showSidebar && (
                <aside className="asm-split-aside">
                  <TaskSidebar tasks={tasksByDay[giornoPannello] ?? []} date={giornoPannello} projectsById={projectsById} membersById={membersById} onClose={selectedDay && selectedDay !== giornoDefault ? ()=>setSelectedDay(null) : undefined} today={todayISO} isMobile={false}/>
                </aside>
              )}
            </div>
          ) : (
            // Mobile: calendario fullwidth + bottom sheet
            <div>
              <div key={`${viewMode}-${periodLabel}`} style={{ animation: navDir ? `${navDir > 0 ? 'asm-cal-in-next' : 'asm-cal-in-prev'} 300ms var(--ease-spring) both` : 'asm-backdrop-in 200ms ease both' }}>
              {viewMode==="month" && renderMonth()}
              {viewMode==="week"  && renderMultiDay(7)}
              {viewMode==="3days" && renderMultiDay(3)}
              </div>
              {selectedDay && (
                <TaskSidebar tasks={selectedDayTasks} date={selectedDay} projectsById={projectsById} membersById={membersById} onClose={()=>setSelectedDay(null)} today={todayISO} isMobile={true}/>
              )}
            </div>
          )}
        </>
      )}

    </div>
  );
}
