import { useEffect, useMemo, useState } from "react";
import SlidingTabs from "../components/SlidingTabs";
import { usePageTitleOnMount } from "../hooks/usePageTitle";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { usePermissions } from "../hooks/usePermissions";
import { useStudio } from "../hooks/useStudio";
import { usePlan } from "../hooks/usePlan";
import { useTheme } from '../contexts/ThemeContext';
import { useIsMobile } from "../hooks/useIsMobile";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { formatOre } from "../lib/utils";
import { ExportCsvModal, ReportFatturaModal, toLocalISO } from "../components/ReportExportModals";

const MONTHS = ["Gennaio","Febbraio","Marzo","Aprile","Maggio","Giugno","Luglio","Agosto","Settembre","Ottobre","Novembre","Dicembre"];
const DAYS   = ["Dom","Lun","Mar","Mer","Gio","Ven","Sab"];

// ── HELPERS DATE ─────────────────────────────────────────────────
// Data locale: toISOString (UTC) in Italia spostava il range di un giorno
// (ottobre diventava 30/09 – 30/10)
function toISO(d) { return toLocalISO(d); }

function getMonthRange(year, month) {
  return { start: toISO(new Date(year,month,1)), end: toISO(new Date(year,month+1,0)) };
}

function getWeekRange(refDate) {
  const d = new Date(refDate);
  const day = d.getDay(); // 0=dom
  const diff = day === 0 ? -6 : 1 - day; // lunedì
  const mon = new Date(d); mon.setDate(d.getDate()+diff);
  const sun = new Date(mon); sun.setDate(mon.getDate()+6);
  return { start: toISO(mon), end: toISO(sun), monday: mon };
}

function addWeeks(date, n) {
  const d = new Date(date); d.setDate(d.getDate()+n*7); return d;
}

function formatWeekLabel(monday) {
  const sun = new Date(monday); sun.setDate(monday.getDate()+6);
  const fmtShort = d => d.toLocaleDateString('it-IT',{day:'numeric',month:'short'});
  return `${fmtShort(monday)} – ${fmtShort(sun)}`;
}

// ── UI ────────────────────────────────────────────────────────────


// ── MAIN ─────────────────────────────────────────────────────────
export default function ReportPage() {
  const { T } = useTheme();
  usePageTitleOnMount("Report");
  const tooltipSt = { cursor:{ fill:'rgba(19,49,92,0.06)' }, contentStyle:{ background:T.surface, border:`0.5px solid ${T.borderMd}`, borderRadius:12, fontFamily:"var(--font-ui)", fontSize:13, color:T.ink, boxShadow:'0 6px 20px rgba(0,0,0,0.08)' }, formatter: v => [formatOre(v) + ' h', 'Ore'] };
  const axisSt = { tick:{ fill:T.muted, fontSize:12, fontFamily:"var(--font-ui)" }, axisLine:false, tickLine:false };
  const { studioId, teamMember, loading:studioLoading } = useStudio();
  const permissions = usePermissions();
  const { plan } = usePlan();
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const now = new Date();

  // Periodo
  const [mode, setMode]                 = useState("month"); // "month" | "week"
  const [selectedYear, setSelectedYear] = useState(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(now.getMonth());
  const [weekRef, setWeekRef]           = useState(now); // data di riferimento per la settimana

  // Vista
  const [view, setView] = useState("progetto"); // "progetto" | "cliente" | "utente"

  // Modali export
  const [showExport, setShowExport]   = useState(false);
  const [showFattura, setShowFattura] = useState(false);

  // Popup barra trend
  const [barPopup, setBarPopup] = useState(null); // { label, users:[{name,hours}], x, y }

  // Dati
  const [rows, setRows]         = useState([]);
  const [allRows, setAllRows]   = useState([]); // per confronto anno/totale
  const [projects, setProjects] = useState([]);
  const [projectMap, setProjectMap] = useState({}); // id → {name, client}
  const [memberMap, setMemberMap]   = useState({}); // id → user_name
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState("");

  // Range corrente
  const range = useMemo(() => {
    if (mode === "month") return getMonthRange(selectedYear, selectedMonth);
    return getWeekRange(weekRef);
  }, [mode, selectedYear, selectedMonth, weekRef]);

  const periodLabel = useMemo(() => {
    if (mode === "month") return `${MONTHS[selectedMonth]} ${selectedYear}`;
    return formatWeekLabel(getWeekRange(weekRef).monday);
  }, [mode, selectedYear, selectedMonth, weekRef]);

  // Navigazione
  const goBack = () => {
    if (mode === "month") {
      const d = new Date(selectedYear, selectedMonth-1, 1);
      setSelectedYear(d.getFullYear()); setSelectedMonth(d.getMonth());
    } else setWeekRef(w => addWeeks(w, -1));
  };
  const goNext = () => {
    if (mode === "month") {
      const d = new Date(selectedYear, selectedMonth+1, 1);
      setSelectedYear(d.getFullYear()); setSelectedMonth(d.getMonth());
    } else setWeekRef(w => addWeeks(w, 1));
  };
  const goToday = () => {
    setSelectedYear(now.getFullYear()); setSelectedMonth(now.getMonth());
    setWeekRef(now);
  };

  const loadData = async () => {
    if (!studioId) return;
    setLoading(true); setError("");
    try {
      const [tsRes, pRes, allRes, mRes] = await Promise.all([
        supabase.from("timesheet").select("*").eq("studio",studioId).is("deleted_at",null).gte("date",range.start).lte("date",range.end).order("date",{ascending:true}),
        supabase.from("projects").select("id,name,client").eq("studio",studioId),
        supabase.from("timesheet").select("*").eq("studio",studioId).is("deleted_at",null).gte("date",`${selectedYear}-01-01`).lte("date",`${selectedYear}-12-31`),
        supabase.from("team_members").select("id,user_name").eq("studio",studioId),
      ]);
      if (tsRes.error) throw tsRes.error;
      const projList = pRes.data ?? [];
      const memberList = mRes.data ?? [];
      // Mappe id → metadati per join client-side
      const pMap = {};
      projList.forEach(p => { pMap[p.id] = { name: p.name, client: p.client }; });
      const mMap = {};
      memberList.forEach(m => { mMap[m.id] = m.user_name; });
      setRows(tsRes.data ?? []);
      setProjects(projList);
      setProjectMap(pMap);
      setMemberMap(mMap);
      setAllRows(allRes.data ?? []);
    } catch(e) { setError(e.message); }
    finally { setLoading(false); }
  };

  useEffect(() => { if (studioId) loadData(); }, [studioId, range]);

  // ── KPI ──────────────────────────────────────────────────────
  const oreTotali = useMemo(() => rows.reduce((s,r)=>s+(Number(r.hours)||0),0), [rows]);
  const oreAnno   = useMemo(() => allRows.reduce((s,r)=>s+(Number(r.hours)||0),0), [allRows]);

  // Helper per risolvere nomi da UUID (join client-side)
  const projName   = r => projectMap[r.project_id]?.name   || r.project_name || "Senza progetto";
  const projClient = r => projectMap[r.project_id]?.client || r.project_client || "—";
  const userName   = r => memberMap[r.team_member]          || r.user_name     || "—";

  // ── DATI GRAFICO / TABELLA per vista ─────────────────────────
  const byProgetto = useMemo(() => {
    const g={};
    rows.forEach(r => { const n=projName(r); g[n]=(g[n]||0)+(Number(r.hours)||0); });
    return Object.entries(g).map(([name,hours])=>({name,hours})).sort((a,b)=>b.hours-a.hours);
  }, [rows, projectMap]);

  const byCliente = useMemo(() => {
    const g={};
    rows.forEach(r => {
      const c = projClient(r) !== "—" ? projClient(r) : projName(r);
      g[c]=(g[c]||0)+(Number(r.hours)||0);
    });
    return Object.entries(g).map(([name,hours])=>({name,hours})).sort((a,b)=>b.hours-a.hours);
  }, [rows, projectMap]);

  const byUtente = useMemo(() => {
    const g={};
    rows.forEach(r => { const n=userName(r); g[n]=(g[n]||0)+(Number(r.hours)||0); });
    return Object.entries(g).map(([name,hours])=>({name,hours})).sort((a,b)=>b.hours-a.hours);
  }, [rows, memberMap]);

  // Dati tabella dettaglio per utente (con confronto anno)
  const tableByUtente = useMemo(() => {
    const g={};
    rows.forEach(r=>{ const n=userName(r); if(!g[n]) g[n]={name:n,period:0,year:0}; g[n].period+=Number(r.hours)||0; });
    allRows.forEach(r=>{ const n=userName(r); if(!g[n]) g[n]={name:n,period:0,year:0}; g[n].year+=Number(r.hours)||0; });
    return Object.values(g).filter(r => r.name && r.name !== "—").sort((a,b)=>b.period-a.period);
  }, [rows, allRows, memberMap]);

  // Dati grafico corrente
  const chartData = view==="progetto" ? byProgetto : view==="cliente" ? byCliente : byUtente;

  // Dati per grafico temporale (andamento settimana/mese)
  const trendData = useMemo(() => {
    if (mode === "week") {
      // 7 giorni
      const days = Array.from({length:7},(_,i)=>{
        const d = new Date(getWeekRange(weekRef).monday);
        d.setDate(d.getDate()+i);
        return { date: toISO(d), label: `${DAYS[d.getDay()]} ${d.getDate()}`, hours:0 };
      });
      rows.forEach(r=>{ const d=days.find(x=>x.date===r.date); if(d) d.hours+=Number(r.hours)||0; });
      return days;
    } else {
      // Raggruppato per settimana del mese: tutte le settimane, anche quelle vuote
      const giorni = new Date(selectedYear, selectedMonth + 1, 0).getDate();
      const weeks = Array.from({ length: Math.ceil(giorni / 7) }, (_, i) => ({ label: `Sett. ${i + 1}`, hours: 0 }));
      rows.forEach(r=>{
        const wk=Math.ceil(new Date(r.date).getDate()/7);
        if (weeks[wk-1]) weeks[wk-1].hours+=Number(r.hours)||0;
      });
      return weeks;
    }
  }, [rows, mode, weekRef, selectedYear, selectedMonth]);

  // ── CLICK BARRA TREND ────────────────────────────────────────
  const handleBarClick = (data, _index, event) => {
    let periodRows;
    if (mode === "week") {
      periodRows = rows.filter(r => r.date === data.date);
    } else {
      const wk = parseInt((data.label || "").replace("Sett. ", "")) || 0;
      periodRows = rows.filter(r => Math.ceil(new Date(r.date).getDate() / 7) === wk);
    }
    const g = {};
    periodRows.forEach(r => { const n = userName(r); g[n] = (g[n] || 0) + (Number(r.hours) || 0); });
    const users = Object.entries(g).map(([name, hours]) => ({ name, hours })).sort((a, b) => b.hours - a.hours);
    const rect = event?.target?.closest("svg")?.getBoundingClientRect();
    const cx = rect ? rect.left + rect.width / 2 : (event?.clientX ?? 0);
    const cy = rect ? rect.top : (event?.clientY ?? 0);
    setBarPopup({ label: data.label, users, x: cx, y: cy });
  };

  if (!studioLoading && !permissions.canViewReport) return (
    <div style={{ border:`1px solid ${T.border}`, borderRadius: T.radiusSm, background:T.surface, padding:32, textAlign:'center', fontFamily:"var(--font-ui)", fontSize: 13, color:T.muted }}>Non hai i permessi per accedere a questa sezione.</div>
  );

  if (plan.id !== 'pro') return (
    <div style={{ display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', height:300, gap:16 }}>
      <div style={{ fontSize:32 }}>🔒</div>
      <div style={{ fontSize:16, fontWeight:600, color:T.ink }}>Funzionalità Pro</div>
      <div style={{ fontFamily:"var(--font-ui)", fontSize: 13, color:T.muted, textAlign:'center', maxWidth:360 }}>
        Il Report è disponibile solo per il piano Pro.<br/>Fai l'upgrade per accedere ai report avanzati.
      </div>
      <button onClick={()=>navigate('/impostazioni/piano')} style={{ background:T.navy, color:T.bg, border:'none', fontFamily:"var(--font-ui)", fontSize: 13,  padding:'10px 24px', cursor:'pointer' }}>
        Vedi piani →
      </button>
    </div>
  );

  const pill = { height:40, borderRadius:99, border:`0.5px solid ${T.borderMd}`, background:T.surface, color:T.ink, fontFamily:'var(--font-ui)', fontSize:14, fontWeight:600, padding:'0 16px', cursor:'pointer', whiteSpace:'nowrap', display:'inline-flex', alignItems:'center', gap:6 };
  const nProgetti = new Set(rows.map(r=>projName(r)).filter(n=>n!=="Senza progetto")).size;
  const nPersone = new Set(rows.map(r=>userName(r)).filter(n=>n!=="—")).size;
  const clienteDi = (nome) => projects.find(p=>p.name===nome)?.client || projectMap[Object.keys(projectMap).find(id=>projectMap[id]?.name===nome)]?.client || null;
  const maxChart = Math.max(...chartData.map(d => d.hours), 1);
  const picco = trendData.reduce((m, d) => d.hours > (m?.hours || 0) ? d : m, null);

  return (
    <div style={{ display:'flex', flexDirection:'column', gap: isMobile ? 16 : 20 }}>

      {/* ── HEADER ── */}
      <div style={{ display:'flex', alignItems: isMobile ? 'flex-start' : 'flex-end', justifyContent:'space-between', flexWrap:'wrap', gap:12 }}>
        <div style={{ minWidth:0 }}>
          <div style={{ fontSize: isMobile ? 26 : 30, fontWeight:700, letterSpacing:'-0.025em', color:T.ink }}>Report</div>
          <div style={{ fontSize:15, color:T.muted, marginTop:4 }}>
            {oreTotali > 0
              ? `${formatOre(oreTotali)} h su ${nProgetti} ${nProgetti === 1 ? 'progetto' : 'progetti'}, ${nPersone} ${nPersone === 1 ? 'persona' : 'persone'}`
              : `Nessuna ora segnata ${mode === 'week' ? 'in questa settimana' : 'in questo mese'}`}
          </div>
        </div>
        <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
          <button onClick={()=>setShowFattura(true)} style={pill}>Report per fattura</button>
          <button onClick={()=>setShowExport(true)} style={{ ...pill, background:T.navy, color:'#fff', border:'none' }}>Esporta CSV</button>
        </div>
      </div>

      {/* ── PERIODO ── */}
      <div style={{ display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
        <SlidingTabs
          tabs={[{ key:"month", label:"Mese" }, { key:"week", label:"Settimana" }]}
          active={mode}
          onChange={setMode}
        />
        <div style={{ display:'inline-flex', alignItems:'center', height:40, borderRadius:99, border:`0.5px solid ${T.borderMd}`, background:T.surface, overflow:'hidden' }}>
          <button onClick={goBack} aria-label="Periodo precedente" style={{ background:'none', border:'none', cursor:'pointer', color:T.ink, padding:'0 14px', height:'100%', fontSize:16 }}>‹</button>
          <span style={{ fontSize:14, fontWeight:600, color:T.ink, minWidth: isMobile ? 120 : 150, textAlign:'center', textTransform:'capitalize' }}>{periodLabel}</span>
          <button onClick={goNext} aria-label="Periodo successivo" style={{ background:'none', border:'none', cursor:'pointer', color:T.ink, padding:'0 14px', height:'100%', fontSize:16 }}>›</button>
        </div>
        {!isMobile && <button onClick={goToday} style={{ ...pill, fontWeight:500, color:T.muted }}>Oggi</button>}
      </div>

      <div className="asm-split">
        <div className="asm-split-main" style={{ display:'flex', flexDirection:'column', gap:16, minWidth:0 }}>

          {/* Andamento */}
          <div className="glass-card" style={{ padding:'18px 20px' }}>
            <div style={{ display:'flex', alignItems:'baseline', justifyContent:'space-between', gap:8, flexWrap:'wrap', marginBottom:12 }}>
              <div style={{ fontSize:15, fontWeight:650, color:T.ink }}>Andamento {mode==="week" ? "giorno per giorno" : "settimana per settimana"}</div>
              <div style={{ fontSize:13, color:T.muted }}>{picco && picco.hours > 0 ? `Picco: ${picco.label}, ${formatOre(picco.hours)} h · tocca una barra` : 'Tocca una barra per il dettaglio'}</div>
            </div>
            <div style={{ height: isMobile ? 180 : 220 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trendData} style={{ cursor:'pointer' }} margin={{ top:4, right:4, left:-12, bottom:0 }}>
                  <CartesianGrid stroke={T.border} vertical={false}/>
                  <XAxis dataKey="label" {...axisSt} stroke="transparent" interval={0} tickFormatter={l => mode === "week" && isMobile ? String(l).replace(/^(\w)\w+ /, "$1 ") : l}/>
                  <YAxis {...axisSt} stroke="transparent" tickFormatter={v=>formatOre(v)}/>
                  <Tooltip {...tooltipSt}/>
                  <Bar dataKey="hours" fill={T.navy} radius={[6,6,0,0]} maxBarSize={44} onClick={handleBarClick} isAnimationActive={false}/>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Dove sono andate le ore */}
          <div className="glass-card" style={{ padding:'18px 20px' }}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, flexWrap:'wrap', marginBottom:12 }}>
              <div style={{ fontSize:15, fontWeight:650, color:T.ink }}>Dove sono andate le ore</div>
              <SlidingTabs
                tabs={[
                  { key:"progetto", label:"Progetti" },
                  { key:"cliente",  label:"Clienti" },
                  { key:"utente",   label:"Persone" },
                ]}
                active={view}
                onChange={setView}
              />
            </div>
            {chartData.length === 0 ? (
              <div style={{ padding:'32px 0', textAlign:'center', fontSize:14, color:T.muted }}>Nessuna ora nel periodo.</div>
            ) : (
              <div>
                {chartData.map((d, i) => {
                  const pct = oreTotali ? Math.round(d.hours / oreTotali * 100) : 0;
                  const cliente = view === 'progetto' ? clienteDi(d.name) : null;
                  return (
                    <div key={d.name} style={{ display:'grid', gridTemplateColumns: isMobile ? 'minmax(0,1fr) auto' : 'minmax(0, 1fr) minmax(120px, 1.1fr) 70px 44px', alignItems:'center', columnGap:14, rowGap:6, padding:'10px 0', borderTop: i ? `0.5px solid ${T.border}` : 'none' }}>
                      <div style={{ minWidth:0 }}>
                        <div style={{ fontSize:14, fontWeight:600, color:T.ink, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{d.name}</div>
                        {cliente && <div style={{ fontSize:12, color:T.muted, marginTop:1, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{cliente}</div>}
                      </div>
                      {isMobile ? (
                        <div style={{ fontSize:14, fontWeight:650, color:T.ink, textAlign:'right' }}>{formatOre(d.hours)} h <span style={{ fontSize:12, fontWeight:500, color:T.muted }}>{pct}%</span></div>
                      ) : (<>
                        <div style={{ height:8, borderRadius:99, background:T.border, overflow:'hidden' }}>
                          <div style={{ height:'100%', width:`${d.hours / maxChart * 100}%`, borderRadius:99, background: i === 0 ? T.navy : `color-mix(in srgb, ${T.navy} 55%, transparent)`, transition:'width .4s' }} />
                        </div>
                        <div style={{ fontSize:14, fontWeight:650, color:T.ink, textAlign:'right' }}>{formatOre(d.hours)} h</div>
                        <div style={{ fontSize:13, color:T.muted, textAlign:'right' }}>{pct}%</div>
                      </>)}
                      {isMobile && (
                        <div style={{ gridColumn:'1 / -1', height:6, borderRadius:99, background:T.border, overflow:'hidden' }}>
                          <div style={{ height:'100%', width:`${d.hours / maxChart * 100}%`, borderRadius:99, background:T.navy }} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <aside className="asm-split-aside" style={{ display:'flex', flexDirection:'column', gap:14 }}>
          <div className="glass-card" style={{ padding:'18px 20px' }}>
            <div style={{ fontSize:13, color:T.muted }}>{mode==="week" ? "Ore della settimana" : "Ore del mese"}</div>
            <div style={{ fontSize:30, fontWeight:700, letterSpacing:'-0.02em', color:T.ink, marginTop:2 }}>{formatOre(oreTotali)} h</div>
            <div style={{ fontSize:13, color:T.muted, marginTop:2 }}>{oreTotali > 0 ? `circa ${(oreTotali / 8).toFixed(1).replace(".",",")} giornate di lavoro` : 'Nessuna ora nel periodo'}</div>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12, marginTop:14, paddingTop:14, borderTop:`0.5px solid ${T.border}` }}>
              <div><div style={{ fontSize:12, color:T.muted }}>Anno {selectedYear}</div><div style={{ fontSize:16, fontWeight:650, color:T.ink, marginTop:2 }}>{formatOre(oreAnno)} h</div></div>
              <div style={{ textAlign:'right' }}><div style={{ fontSize:12, color:T.muted }}>Progetti</div><div style={{ fontSize:16, fontWeight:650, color:T.ink, marginTop:2 }}>{nProgetti}</div></div>
            </div>
          </div>

          <div className="glass-card" style={{ padding:'16px 20px' }}>
            <div style={{ fontSize:15, fontWeight:650, color:T.ink, marginBottom:6 }}>Persone</div>
            {tableByUtente.length === 0 ? (
              <div style={{ fontSize:13, color:T.muted, padding:'8px 0' }}>Nessun dato.</div>
            ) : (<>
              <div style={{ display:'grid', gridTemplateColumns:'minmax(0,1fr) 64px 64px', gap:8, fontSize:12, color:T.muted, padding:'4px 0' }}>
                <span /><span style={{ textAlign:'right' }}>{mode==="week" ? "Sett." : "Mese"}</span><span style={{ textAlign:'right' }}>Anno</span>
              </div>
              {tableByUtente.map(r => (
                <div key={r.name} style={{ display:'grid', gridTemplateColumns:'minmax(0,1fr) 64px 64px', gap:8, alignItems:'center', padding:'8px 0', borderTop:`0.5px solid ${T.border}` }}>
                  <span style={{ fontSize:14, color:T.ink, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{r.name}</span>
                  <span style={{ fontSize:14, fontWeight:650, color: r.period ? T.navy : T.muted, textAlign:'right' }}>{formatOre(r.period)}</span>
                  <span style={{ fontSize:13, color:T.muted, textAlign:'right' }}>{formatOre(r.year)}</span>
                </div>
              ))}
            </>)}
          </div>
        </aside>
      </div>

      {/* Loading overlay */}
      {loading && (
        <div style={{ position:'fixed', bottom:24, right:24, background:T.navy, color:'#fff', padding:'10px 18px', borderRadius:99, fontSize:13, fontWeight:600, boxShadow:'0 6px 20px rgba(0,0,0,0.15)' }}>
          Caricamento...
        </div>
      )}

      {error && (
        <div style={{ border:`1px solid ${T.border}`, borderRadius: T.radiusSm, background:T.surface, padding:16, color:T.red, fontFamily:"var(--font-ui)", fontSize: 13 }}>
          {error}
        </div>
      )}

      {showFattura && (
        <ReportFatturaModal studioId={studioId} teamMember={teamMember} projectMap={projectMap} onClose={()=>setShowFattura(false)}/>
      )}
      {showExport && (
        <ExportCsvModal
          studioId={studioId}
          projectMap={projectMap}
          memberMap={memberMap}
          initial={{ kind: mode, weekRef, year: selectedYear, month: selectedMonth }}
          onClose={()=>setShowExport(false)}
        />
      )}

      {/* ── POPUP DETTAGLIO BARRA ── */}
      {barPopup && (
        <div
          onClick={() => setBarPopup(null)}
          style={{ position:'fixed', inset:0, zIndex:60 }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              position:'fixed',
              left: Math.min(barPopup.x - 120, window.innerWidth - 280),
              top:  Math.max(barPopup.y - 20, 80),
              width: 260,
              background: T.surface,
              border: `0.5px solid ${T.borderMd}`, borderRadius: 16, overflow:'hidden', backdropFilter: T.blurSm, WebkitBackdropFilter: T.blurSm,
              boxShadow: `0 12px 32px rgba(0,0,0,0.14)`,
              zIndex: 61,
            }}
          >
            {/* Header */}
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'10px 16px', borderBottom:`0.5px solid ${T.border}` }}>
              <div style={{ fontSize:14, fontWeight:650, color:T.ink }}>
                {barPopup.label} · per persona
              </div>
              <button onClick={() => setBarPopup(null)} style={{ background:'none', border:'none', cursor:'pointer', color:T.muted, fontSize:16, lineHeight:1, padding:0 }}>×</button>
            </div>
            {/* Righe utenti */}
            {barPopup.users.length === 0 ? (
              <div style={{ padding:'16px 16px', fontFamily:"var(--font-ui)", fontSize: 13, color:T.muted }}>Nessun dato</div>
            ) : (
              <div>
                {barPopup.users.map((u, i) => (
                  <div key={u.name} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'10px 16px', borderTop: i > 0 ? `0.5px solid ${T.border}` : 'none' }}>
                    <span style={{ fontSize:14, color:T.ink, fontWeight: i === 0 ? 600 : 400 }}>{u.name}</span>
                    <span style={{ fontSize:14, color: i === 0 ? T.navy : T.muted, fontWeight: i === 0 ? 650 : 500 }}>{formatOre(u.hours)} h</span>
                  </div>
                ))}
                <div style={{ padding:'8px 16px', borderTop:`0.5px solid ${T.border}`, display:'flex', justifyContent:'space-between', background:T.bg }}>
                  <span style={{ fontSize:13, color:T.muted }}>Totale</span>
                  <span style={{ fontSize:14, fontWeight:650, color:T.navy }}>
                    {formatOre(barPopup.users.reduce((s, u) => s + u.hours, 0))}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  );
}
