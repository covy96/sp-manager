import { useEffect, useState, useMemo } from "react";
import { supabase } from "../lib/supabase";
import { useProjectTool, ToolModal, ToolPill } from "./ProjectTools";
import { useTheme } from "../contexts/ThemeContext";
import { formatOre } from "../lib/utils";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import { useEscKey } from "../hooks/useEscKey";
import SlidingTabs from "./SlidingTabs";
import { useIsMobile } from "../hooks/useIsMobile";

function avatarColor(name = "") {
  const colors = ["#13315C","#1a6b3c","#7c3aed","#b45309","#be185d","#0e7490"];
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (name.charCodeAt(i) + ((h << 5) - h)) | 0;
  return colors[Math.abs(h) % colors.length];
}

function Avatar({ name, size = 22 }) {
  const initials = (name || "?").trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || "").join("");
  return (
    <div style={{
      width: size, height: size, borderRadius: "50%",
      background: avatarColor(name), flexShrink: 0,
      display: "flex", alignItems: "center", justifyContent: "center",
      fontSize: size * 0.38, fontWeight: 700, color: "#fff", letterSpacing: "-0.02em",
    }}>
      {initials || "?"}
    </div>
  );
}

function getMonday(d) {
  const dt = new Date(d);
  const day = dt.getDay();
  const diff = (day === 0 ? -6 : 1 - day);
  dt.setDate(dt.getDate() + diff);
  dt.setHours(0, 0, 0, 0);
  return dt;
}

function weekLabel(monday) {
  const end = new Date(monday);
  end.setDate(end.getDate() + 6);
  const fmt = (d) => d.toLocaleDateString("it-IT", { day: "numeric", month: "short" });
  return `${fmt(monday)} – ${fmt(end)}`;
}

function exportOrePDF(entries, memberMap, projectName) {
  const resolveName = (e) => {
    if (e.user_name && e.user_name.trim()) return e.user_name.trim();
    if (e.team_member && memberMap[e.team_member]) return memberMap[e.team_member];
    return null;
  };

  // Raggruppa per giorno → per persona, con note
  const byDay = {};
  for (const e of entries) {
    if (!e.date) continue;
    const name = resolveName(e);
    if (!name) continue;
    if (!byDay[e.date]) byDay[e.date] = {};
    if (!byDay[e.date][name]) byDay[e.date][name] = { ore: 0, notes: [] };
    byDay[e.date][name].ore += (Number(e.hours) || 0);
    if (e.notes?.trim()) byDay[e.date][name].notes.push(e.notes.trim());
  }

  const days = Object.keys(byDay).sort((a, b) => a.localeCompare(b));
  if (days.length === 0) return;

  const fmtH = (h) => {
    const tot = Math.round(h * 2) / 2;
    const w = Math.floor(tot); const m = tot % 1 === 0.5 ? 30 : 0;
    return `${w}:${String(m).padStart(2,"0")}`;
  };

  const fmtDate = (d) => new Date(d).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  let rows = "";
  for (const day of days) {
    const members = Object.entries(byDay[day]).sort((a,b) => b[1].ore - a[1].ore);
    const dayTotal = members.reduce((s,[,v]) => s + v.ore, 0);
    rows += `
      <tr class="day-row">
        <td colspan="2" style="padding:10px 16px 4px; font-weight:700; font-size:11px; color:#13315C; text-transform:capitalize; border-top:2px solid #e0e4ec;">
          ${fmtDate(day)}
        </td>
        <td style="padding:10px 16px 4px; font-weight:700; font-size:11px; color:#13315C; text-align:right; border-top:2px solid #e0e4ec;">
          ${fmtH(dayTotal)} h
        </td>
      </tr>`;
    for (const [name, { ore, notes }] of members) {
      rows += `
        <tr>
          <td style="padding:4px 16px 4px 32px; font-size:10px; color:#555; width:24px;">·</td>
          <td style="padding:4px 8px; font-size:11px; color:#1a1a1e;">
            ${name}
            ${notes.length > 0 ? `<div style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:#888;margin-top:1px">${notes.join(' · ')}</div>` : ''}
          </td>
          <td style="padding:4px 16px; font-size:11px; color:#555; text-align:right; vertical-align:top;">${fmtH(ore)} h</td>
        </tr>`;
    }
  }

  const totalOre = entries.reduce((s,e) => s+(Number(e.hours)||0), 0);

  const html = `<!DOCTYPE html><html><head><meta charset="UTF-8">
  <title>Ore — ${projectName || 'Progetto'}</title>
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Space+Grotesk:wght@400;600;700&display=swap" rel="stylesheet">
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:'Space Grotesk',sans-serif;font-size:12px;padding:24px 32px;color:#0E0E0D;background:#fff}
    @page{size:A4 portrait;margin:16mm}
    @media print{body{padding:0};-webkit-print-color-adjust:exact;print-color-adjust:exact}
    table{width:100%;border-collapse:collapse}
    tr:hover{background:#f5f7fa}
  </style></head><body>
  <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:16px;border-bottom:2px solid #13315C;padding-bottom:10px">
    <div style="font-size:20px;font-weight:700;letter-spacing:-0.02em;color:#0E0E0D;font-family:'Space Grotesk',sans-serif">Ore lavorate — ${projectName || 'Progetto'}</div>
    <div style="display:flex;flex-direction:column;align-items:flex-end;gap:2px">
      <div style="font-size:20px;font-weight:700;color:#13315C;font-family:'Space Grotesk',sans-serif">${fmtH(totalOre)} h</div>
      <div style="font-family:'IBM Plex Mono',monospace;font-size:9px;color:#999">Esportato il ${new Date().toLocaleDateString('it-IT')}</div>
    </div>
  </div>
  <table><tbody>${rows}</tbody></table>
  <script>window.onload=()=>{window.print()}</script>
  </body></html>`;

  const win = window.open('','_blank');
  win.document.write(html);
  win.document.close();
}

export default function OrePanel({ projectId, studioId, projectName }) {
  const { T, isDark } = useTheme();
  const mono = { fontFamily: "var(--font-ui)" };
  const isMobile = useIsMobile();

  const tool = useProjectTool("ore");
  const { open, setOpen } = tool;
  useBodyScrollLock(tool.modal);
  useEscKey(() => setOpen(false), tool.modal);
  const [entries, setEntries]     = useState([]);
  const [memberMap, setMemberMap] = useState({}); // team_member id → user_name
  const [loading, setLoading]     = useState(false);
  const [view, setView]           = useState("mese");
  const [expanded, setExpanded]   = useState({}); // key → bool

  useEffect(() => {
    if (!projectId || !studioId) return;
    loadEntries();
  }, [projectId, studioId]);

  const loadEntries = async () => {
    setLoading(true);
    // Carica timesheet + team_members in parallelo
    const [{ data: ts }, { data: tm }] = await Promise.all([
      supabase
        .from("timesheet")
        .select("id, date, hours, notes, user_name, team_member")
        .eq("project_id", projectId)
        .is("deleted_at", null)
        .order("date", { ascending: false }),
      supabase
        .from("team_members")
        .select("id, user_name, user_email")
        .eq("studio", studioId),
    ]);
    // Mappa id → nome per risolvere record senza user_name
    const map = {};
    for (const m of (tm || [])) {
      map[m.id] = m.user_name || m.user_email || "Utente";
    }
    setMemberMap(map);
    setEntries(ts || []);
    setLoading(false);
  };

  // Risolve il nome: prima user_name salvato, poi lookup via team_member id.
  // Ritorna null se il record è storico senza identità risolvibile (viene escluso dalla lista).
  const resolveName = (e) => {
    if (e.user_name && e.user_name.trim()) return e.user_name.trim();
    if (e.team_member && memberMap[e.team_member]) return memberMap[e.team_member];
    return null; // record storico non identificabile — contato nel totale ma non mostrato
  };

  const totalOre = useMemo(() => entries.reduce((s, e) => s + (Number(e.hours) || 0), 0), [entries]);

  const buildGroups = (keyFn, labelFn) => {
    const map = {};
    for (const e of entries) {
      const key = keyFn(e.date);
      const label = labelFn(e.date);
      if (!map[key]) map[key] = { key, label, total: 0, members: {} };
      map[key].total += Number(e.hours) || 0;
      const name = resolveName(e);
      if (name) map[key].members[name] = (map[key].members[name] || 0) + (Number(e.hours) || 0);
      // se name è null: ore storiche non identificabili — sommate al totale ma non mostrate per membro
    }
    return Object.values(map).sort((a, b) => b.key.localeCompare(a.key));
  };

  const byMonth = useMemo(() => buildGroups(
    (d) => { const dt = new Date(d); return `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,"0")}`; },
    (d) => new Date(d).toLocaleDateString("it-IT", { month: "long", year: "numeric" }),
  ), [entries, memberMap]);

  const byWeek = useMemo(() => buildGroups(
    (d) => getMonday(d).toISOString().slice(0, 10),
    (d) => weekLabel(getMonday(d)),
  ), [entries, memberMap]);

  const groups = view === "mese" ? byMonth : byWeek;
  // Totali per persona su tutto il progetto (colonna destra)
  const perPersona = useMemo(() => {
    const m = {};
    for (const e of entries) { const n = resolveName(e); if (n) m[n] = (m[n] || 0) + (Number(e.hours) || 0); }
    return Object.entries(m).sort((a, b) => b[1] - a[1]);
  }, [entries, memberMap]);

  // Primo rendering: espandi solo il periodo più recente
  useEffect(() => {
    if (groups.length > 0 && Object.keys(expanded).length === 0) {
      setExpanded({ [groups[0].key]: true });
    }
  }, [groups]);

  const toggleExpand = (key) => setExpanded(p => ({ ...p, [key]: !p[key] }));

  const btnBase = {
    ...mono, fontSize: 12, 
    padding: "4px 10px", cursor: "pointer", border: `1px solid ${T.borderMd}`,
  };

  return (
    <>
      {/* Trigger */}
      {tool.inline ? <ToolPill tool={tool} label="Ore" onClick={() => { if (!open) loadEntries(); setOpen(true); }} /> : (
      <button
        {...tool.pillProps}
        onClick={() => { if (!open) loadEntries(); setOpen(true); }}
        style={{
          display: "flex", alignItems: "center", gap: 6,
          padding: "8px 12px", border: `1px solid ${T.borderMd}`, borderRadius: T.radiusSm,
          background: "transparent", color: T.ink, cursor: "pointer",
          ...mono, fontSize: 13, 
          whiteSpace: "nowrap",
        }}
      >
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>
        </svg>
        {loading ? "…" : `${formatOre(totalOre)} h`}
      </button>
      )}
      <ToolModal tool={tool}
          overlayProps={{ onClick: () => setOpen(false) }}
          overlayStyle={{
            position: "fixed", inset: 0, zIndex: 60,
            background: "rgba(0,0,0,0.45)",
            display: "flex", alignItems: "center", justifyContent: "center", padding: 16,
          }}
          cardProps={{ onClick: e => e.stopPropagation() }}
          cardStyle={{
              width: "100%", maxWidth: 540,
              background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.glassBorder}`, borderRadius: T.radiusLg,
              maxHeight: "80vh", display: "flex", flexDirection: "column",
              boxShadow: `0 8px 32px rgba(0,0,0,${isDark ? "0.5" : "0.14"})`,
          }}
      >
            {/* Header: titolo + frase sul contenuto */}
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap", padding: isMobile ? "18px 18px 14px" : "24px 28px 18px" }}>
              <div>
                <div style={{ fontSize: 22, fontWeight: 700, color: T.ink, letterSpacing: "-0.02em" }}>Ore</div>
                <div style={{ fontSize: 14, color: T.muted, marginTop: 4 }}>
                  {loading ? "Caricamento…" : entries.length === 0 ? "Nessuna ora registrata ancora su questo progetto."
                    : `${formatOre(totalOre)} h lavorate da ${perPersona.length} ${perPersona.length === 1 ? "persona" : "persone"}${perPersona[0] ? `, la maggior parte da ${perPersona[0][0]}` : ""}.`}
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <SlidingTabs tabs={[{ key: "mese", label: "Mese" }, { key: "settimana", label: "Settimana" }]} active={view} onChange={setView} />
                <button onClick={() => exportOrePDF(entries, memberMap, projectName)} title="Scarica PDF"
                  style={{ background: "none", border: `1px solid ${T.border}`, borderRadius: 99, cursor: "pointer", color: T.ink, padding: "7px 14px", fontFamily: "var(--font-ui)", fontSize: 14, display: "flex", alignItems: "center", gap: 6 }}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                  PDF
                </button>
                {!tool.inline && <button onClick={() => setOpen(false)} style={{ background: "none", border: "none", cursor: "pointer", color: T.muted, fontSize: 22, lineHeight: 1, padding: "0 4px" }}>×</button>}
              </div>
            </div>

            <div style={{ flex: 1, overflowY: tool.inline ? "visible" : "auto", padding: isMobile ? "0 18px 18px" : "0 28px 28px" }}>
              {loading ? null : groups.length === 0 ? (
                <div style={{ fontSize: 14, color: T.muted, padding: "32px 0", textAlign: "center" }}>Le ore compilate nel Timesheet su questo progetto compariranno qui.</div>
              ) : (
                <div style={{ display: "grid", gridTemplateColumns: isMobile || !tool.inline ? "1fr" : "minmax(0,1fr) 320px", gap: 20, alignItems: "start" }}>
                  {/* Periodi */}
                  <div style={{ background: T.inputBg, border: `1px solid ${T.border}`, borderRadius: 16, overflow: "hidden" }}>
                    {groups.map((g, gi) => {
                      const isOpen = !!expanded[g.key];
                      const memberRows = Object.entries(g.members).sort((a, b) => b[1] - a[1]);
                      const max = Math.max(...groups.map(x => x.total), 1);
                      return (
                        <div key={g.key} style={{ borderTop: gi ? `0.5px solid ${T.border}` : "none" }}>
                          <button onClick={() => toggleExpand(g.key)}
                            style={{ width: "100%", display: "grid", gridTemplateColumns: "16px minmax(0,1fr) minmax(80px,160px) 72px", alignItems: "center", gap: 12, padding: "12px 16px", background: "transparent", border: "none", cursor: "pointer", textAlign: "left", fontFamily: "var(--font-ui)" }}>
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={T.muted} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ transition: "transform 0.15s", transform: isOpen ? "rotate(90deg)" : "none" }}><polyline points="9 18 15 12 9 6"/></svg>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: 15, fontWeight: 600, color: T.ink, textTransform: "capitalize", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{g.label}</div>
                              <div style={{ fontSize: 12, color: T.muted, marginTop: 2 }}>{memberRows.length} {memberRows.length === 1 ? "persona" : "persone"}</div>
                            </div>
                            <div style={{ height: 6, borderRadius: 99, background: T.border, overflow: "hidden" }}>
                              <div style={{ height: "100%", width: `${Math.max(3, g.total / max * 100)}%`, background: T.navy, borderRadius: 99 }} />
                            </div>
                            <span style={{ fontSize: 15, color: T.ink, fontWeight: 650, textAlign: "right" }}>{formatOre(g.total)} h</span>
                          </button>
                          {isOpen && (
                            <div style={{ padding: "0 16px 10px 44px", display: "flex", flexDirection: "column", gap: 8 }}>
                              {memberRows.map(([name, ore]) => (
                                <div key={name} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                                  <Avatar name={name} size={24} />
                                  <span style={{ flex: 1, minWidth: 0, fontSize: 14, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</span>
                                  <span style={{ fontSize: 14, color: T.muted, fontWeight: 600 }}>{formatOre(ore)} h</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {/* Chi ha lavorato */}
                  {perPersona.length > 0 && (
                    <div style={{ background: T.inputBg, border: `1px solid ${T.border}`, borderRadius: 16, padding: 16 }}>
                      <div style={{ fontSize: 15, fontWeight: 650, color: T.ink, marginBottom: 12 }}>Chi ha lavorato</div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                        {perPersona.map(([name, ore]) => (
                          <div key={name}>
                            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                              <Avatar name={name} size={22} />
                              <span style={{ flex: 1, minWidth: 0, fontSize: 14, color: T.ink, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</span>
                              <span style={{ fontSize: 13, color: T.muted }}>{formatOre(ore)} h · {totalOre ? Math.round(ore / totalOre * 100) : 0}%</span>
                            </div>
                            <div style={{ height: 5, borderRadius: 99, background: T.border, overflow: "hidden" }}>
                              <div style={{ height: "100%", width: `${totalOre ? ore / totalOre * 100 : 0}%`, background: T.navy, borderRadius: 99 }} />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
      </ToolModal>
    </>
  );
}
