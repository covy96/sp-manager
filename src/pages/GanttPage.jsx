import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import ProgressLabel from "../components/ProgressLabel";
import SlidingTabs from "../components/SlidingTabs";
import { usePageTitleOnMount } from "../hooks/usePageTitle";
import { useIsMobile } from "../hooks/useIsMobile";
import { useStudio } from "../hooks/useStudio";
import { useTheme } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { supabase } from "../lib/supabase";
import * as XLSX from "xlsx";
import GanttRegistroModal from "../components/GanttRegistroModal";
import BodyPortal from "../components/BodyPortal";
import { conferma } from "../lib/conferma";

// Riposiziona le lavorazioni indicate in base alla data di inizio: ognuna va
// subito prima della prima voce che inizia dopo di lei. Le altre restano
// nell'ordine attuale (così il riordino manuale tra voci non toccate resta).
function placeByDate(list, movedIds) {
  const moved = new Set(movedIds);
  const rest = list.filter(l => !moved.has(l.id));
  const toPlace = list.filter(l => moved.has(l.id))
    .sort((a, b) => (a.data_inizio || '9999').localeCompare(b.data_inizio || '9999'));
  for (const m of toPlace) {
    let idx = m.data_inizio ? rest.findIndex(l => l.data_inizio && l.data_inizio > m.data_inizio) : -1;
    if (idx < 0) idx = rest.length;
    rest.splice(idx, 0, m);
  }
  return rest.map((l, i) => ({ ...l, order: i }));
}

// Id della lavorazione e di tutte quelle che ne dipendono (anche indirettamente)
function withDependents(id, list) {
  const out = [id];
  for (let k = 0; k < out.length; k++) {
    list.forEach(l => { if (l.dipendenza_id === out[k] && !out.includes(l.id)) out.push(l.id); });
  }
  return out;
}

const ROW_H       = 44;
const COL = { drag:20, attivita:160, impresa:90, dipende:90, inizio:95, fine:95, durata:55, del:30 };
const LEFT_W = Object.values(COL).reduce((s,v)=>s+v, 0); // = 635
const DAY_W_WEEK  = 28;
const DAY_W_MONTH = 12;
const HDR_H = 72; // altezza header calendario: mesi 26 + n° settimana 20 + giorni 26

// Colori per impresa — assegnati automaticamente
const IMPRESA_COLORS = [
  '#13315C','#1a6b3c','#7c3aed','#b45309',
  '#be185d','#0e7490','#9f1239','#065f46',
  '#92400e','#1e40af','#6b21a8','#0f766e',
];

const impKey = v => (v || '').trim();

// Mappa impresa → colore, stabile: parte dai colori già salvati sulle
// lavorazioni (il più usato per ogni impresa) e assegna alle imprese
// nuove il primo colore della palette non ancora usato.
function buildImpresaColorMap(lavorazioni) {
  const order = [];
  const counts = {};
  (lavorazioni || []).forEach(l => {
    const k = impKey(l.operatore);
    if (!k) return;
    if (!counts[k]) { counts[k] = {}; order.push(k); }
    if (l.colore) counts[k][l.colore] = (counts[k][l.colore] || 0) + 1;
  });
  const map = {};
  const used = new Set();
  // 1) colori salvati: ogni impresa tiene il suo, senza doppioni tra imprese
  order.forEach(k => {
    const ranked = Object.entries(counts[k]).sort((a, b) => b[1] - a[1]).map(e => e[0]);
    const c = ranked.find(col => !used.has(col));
    if (c) { map[k] = c; used.add(c); }
  });
  // 2) imprese senza colore salvato (o in conflitto): primo colore libero
  order.forEach(k => { if (!map[k]) colorForImpresa(k, map); });
  return map;
}

function colorForImpresa(impresa, map, fallback) {
  const k = impKey(impresa);
  if (!k) return fallback || '#13315C';
  if (map[k]) return map[k];
  const used = new Set(Object.values(map));
  const free = IMPRESA_COLORS.find(c => !used.has(c));
  map[k] = free || IMPRESA_COLORS[Object.keys(map).length % IMPRESA_COLORS.length];
  return map[k];
}

// Colore da mostrare per una lavorazione: sempre quello della sua impresa
function lavColor(lav, map, fallback) {
  const k = impKey(lav.operatore);
  if (k && map[k]) return map[k];
  return lav.colore || fallback || '#13315C';
}

// ── DATE HELPERS ──────────────────────────────────────────────────
function toISO(d) {
  if (!d) return '';
  const date = d instanceof Date ? d : new Date(d);
  const y   = date.getFullYear();
  const m   = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
function parseDate(s) {
  if (!s) return null;
  const [y, m, d] = s.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d); // ora locale, non UTC
}
function addDays(date, n) {
  const d = new Date(date); d.setDate(d.getDate()+n); return d;
}
function diffDays(a, b) {
  const da = a instanceof Date ? a : parseDate(a);
  const db = b instanceof Date ? b : parseDate(b);
  return Math.round((db - da) / 86400000);
}
function fmtDate(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('it-IT',{day:'numeric',month:'short'});
}
// Numero settimana ISO 8601 (lunedì primo giorno, settimana 1 = quella con il primo giovedì)
function getISOWeek(d) {
  const date = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  date.setDate(date.getDate() + 3 - ((date.getDay() + 6) % 7)); // giovedì della stessa settimana
  const jan4 = new Date(date.getFullYear(), 0, 4);
  return 1 + Math.round(((date - jan4) / 86400000 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
}
function getMondayOf(d) {
  const date = d instanceof Date ? new Date(d.getFullYear(), d.getMonth(), d.getDate()) : new Date(d);
  const day = date.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diff);
  return date;
}

// Prossimo giorno lavorativo dopo una data (salta solo domenica)
function nextWorkingDay(dateStr) {
  let d = addDays(parseDate(dateStr), 1);
  while (d.getDay() === 0) d = addDays(d, 1);
  return toISO(d);
}

// Ricalcola le date di tutte le lavorazioni dipendenti (ricorsivo)
function ricalcolaDipendenti(lavId, lavorazioni, updates = {}) {
  const dipendenti = lavorazioni.filter(l => l.dipendenza_id === lavId);
  dipendenti.forEach(dep => {
    const parent = updates[lavId] || lavorazioni.find(l => l.id === lavId);
    if (!parent?.data_fine) return;
    const newStart = nextWorkingDay(parent.data_fine);
    const newEnd   = toISO(addDays(parseDate(newStart), Number(dep.durata_giorni)-1));
    updates[dep.id] = { ...dep, data_inizio: newStart, data_fine: newEnd };
    ricalcolaDipendenti(dep.id, lavorazioni, updates);
  });
  return updates;
}

// Raccoglie una lavorazione e tutti i suoi dipendenti (transitivi), in ordine originale
function getDependentGroup(rootId, lavorazioni) {
  const result = [];
  const visited = new Set();
  function collect(id) {
    if (visited.has(id)) return;
    visited.add(id);
    const row = lavorazioni.find(l => l.id === id);
    if (row) result.push(row);
    lavorazioni.filter(l => l.dipendenza_id === id).forEach(dep => collect(dep.id));
  }
  collect(rootId);
  result.sort((a, b) => lavorazioni.indexOf(a) - lavorazioni.indexOf(b));
  return result;
}

function buildTimeHeaders(startDate, totalDays, dayW) {
  const months=[], weeks=[];
  let curMonth=null, curMonthStart=0;
  let curWeek=null, curWeekStart=0;
  for (let i=0; i<totalDays; i++) {
    const d = addDays(startDate, i);
    const mKey = `${d.getFullYear()}-${d.getMonth()}`;
    const wKey = toISO(getMondayOf(d));
    if (mKey!==curMonth) {
      if (curMonth!==null) months.push({label:curMonth, width:(i-curMonthStart)*dayW});
      curMonth=mKey; curMonthStart=i;
    }
    if (wKey!==curWeek) {
      if (curWeek!==null) { const wd=addDays(startDate,curWeekStart); weeks.push({label:curWeek, width:(i-curWeekStart)*dayW, date:wd, num:getISOWeek(wd)}); }
      curWeek=wKey; curWeekStart=i;
    }
  }
  months.push({label:curMonth, width:(totalDays-curMonthStart)*dayW});
  { const wd=addDays(startDate,curWeekStart); weeks.push({label:curWeek, width:(totalDays-curWeekStart)*dayW, date:wd, num:getISOWeek(wd)}); }
  return {months, weeks};
}

// ── EXPORT EXCEL ──────────────────────────────────────────────────
function exportExcel(lavorazioni, projectName) {
  const data = [
    ['Attività', 'Impresa', 'Data inizio', 'Data fine', 'Durata (gg)', '% Completamento'],
    ...lavorazioni.map(l => [
      l.descrizione || '',
      l.operatore || '',
      l.data_inizio || '',
      l.data_fine || '',
      Number(l.durata_giorni) || 0,
      Number(l.percentuale_completamento) || 0,
    ]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(data);
  // Larghezze colonne
  ws['!cols'] = [{ wch: 35 }, { wch: 20 }, { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 18 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Gantt');
  XLSX.writeFile(wb, `gantt-${projectName.replace(/\s+/g, '-')}.xlsx`);
}

// ── EXPORT PDF ────────────────────────────────────────────────────
// Un'unica tabella HTML: le colonne attività e le colonne giorno stanno nella
// stessa riga, quindi la barra resta sempre allineata al nome dell'attività
// anche quando il nome va a capo. Nessun testo dentro le barre.
function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
}
function fmtPdfDate(iso) {
  const d = parseDate(iso);
  if (!d) return '—';
  return `${String(d.getDate()).padStart(2,'0')}/${String(d.getMonth()+1).padStart(2,'0')}/${String(d.getFullYear()).slice(2)}`;
}

// Prima data del Gantt (inizio della prima lavorazione), proposta come
// prima data visibile nell'export PDF.
function ganttFirstDate(lavorazioni) {
  const starts = lavorazioni.filter(l => l.data_inizio && l.data_fine).map(l => l.data_inizio);
  return starts.length ? starts.reduce((a, b) => a < b ? a : b) : toISO(new Date());
}

// fromISO: prima data visibile scelta all'export. Le lavorazioni finite prima
// non compaiono; quelle a cavallo partono dal bordo sinistro.
function exportPDF(lavorazioni, projectName, fromISO = null) {
  const cutISO = fromISO && parseDate(fromISO) ? fromISO : null;
  const valid = lavorazioni.filter(l => l.data_inizio && l.data_fine && (!cutISO || l.data_fine >= cutISO));

  // Range date
  const allISO = valid.flatMap(l => [l.data_inizio, l.data_fine]);
  const minISO = allISO.length ? allISO.reduce((a, b) => a < b ? a : b) : toISO(new Date());
  const maxISO = allISO.length ? allISO.reduce((a, b) => a > b ? a : b) : toISO(addDays(new Date(), 60));
  // Il calendario parte dal lunedì e finisce la domenica: settimane sempre intere.
  // Con una prima data scelta si parte esattamente da quel giorno.
  const chartStart = cutISO ? parseDate(cutISO) : getMondayOf(addDays(parseDate(minISO), -1));
  const lastDay    = addDays(parseDate(maxISO), 2);
  const chartEnd   = addDays(lastDay, (7 - lastDay.getDay()) % 7);
  const totalDays  = diffDays(chartStart, chartEnd) + 1;
  const todayISO   = toISO(new Date());
  const days = Array.from({ length: totalDays }, (_, i) => addDays(chartStart, i));

  // Larghezze — A3 orizzontale meno margini ≈ 1490px
  const COLS = [
    { label: 'Attività', w: 200 },
    { label: 'Impresa',  w: 120 },
    { label: 'Inizio',   w: 66 },
    { label: 'Fine',     w: 66 },
    { label: 'Dur.',     w: 40 },
  ];
  const LEFT_W = COLS.reduce((s, c) => s + c.w, 0);
  const PAGE_W = 1490;
  // Ogni giorno ha almeno lo spazio per il suo numero scritto in orizzontale;
  // se il calendario non ci sta, l'intera tabella viene rimpicciolita per
  // stare nella larghezza della pagina.
  const dayW   = Math.max(13, (PAGE_W - LEFT_W) / totalDays);
  const TABLE_W = LEFT_W + totalDays * dayW;
  const zoom   = Math.min(1, PAGE_W / TABLE_W);
  const showWeekday = dayW >= 20;     // giorni larghi: anche L M M G V S D
  const WD = ['D','L','M','M','G','V','S'];
  const MONTHS = ['Gennaio','Febbraio','Marzo','Aprile','Maggio','Giugno','Luglio','Agosto','Settembre','Ottobre','Novembre','Dicembre'];

  // Colori calcolati su tutto il Gantt, così restano gli stessi anche
  // quando la prima data visibile esclude alcune lavorazioni
  const cMap = buildImpresaColorMap(lavorazioni.filter(l => l.data_inizio && l.data_fine));
  const getColor = l => lavColor(l, cMap, '#13315C');
  const uniqueImprese = Object.keys(cMap).filter(imp => valid.some(l => impKey(l.operatore) === imp));

  const dayCls = (d, i) => {
    const c = [];
    if (d.getDay() === 0 || d.getDay() === 6) c.push('we');
    if (toISO(d) === todayISO) c.push('today');
    if (d.getDate() === 1 && i > 0) c.push('mstart');
    else if (d.getDay() === 1 && i > 0) c.push('wstart');
    return c.join(' ');
  };

  // ── INTESTAZIONE: mesi / settimane / giorni ──
  const segments = keyOf => {
    const out = [];
    days.forEach((d, i) => {
      const k = keyOf(d);
      if (!out.length || out[out.length - 1].k !== k) out.push({ k, d, i, n: 1 });
      else out[out.length - 1].n++;
    });
    return out;
  };
  const leftHead = COLS.map(c => `<th class="lh" rowspan="3">${c.label}</th>`).join('');
  const monthRow = segments(d => `${d.getFullYear()}-${d.getMonth()}`).map(s => {
    const label = s.n * dayW >= 90 ? `${MONTHS[s.d.getMonth()]} ${s.d.getFullYear()}` : s.n * dayW >= 40 ? `${MONTHS[s.d.getMonth()].slice(0,3)} ${String(s.d.getFullYear()).slice(2)}` : '';
    return `<th class="mh${s.i > 0 ? ' mstart' : ''}" colspan="${s.n}">${label}</th>`;
  }).join('');
  const weekRow = segments(d => toISO(getMondayOf(d))).map(s => {
    const num = getISOWeek(s.d);
    const label = s.n * dayW >= 60 ? `Sett. ${num}` : `S${num}`;
    const cls = s.i > 0 ? (s.d.getDate() === 1 ? ' mstart' : ' wstart') : '';
    return `<th class="wh${cls}" colspan="${s.n}">${label}</th>`;
  }).join('');
  const dayRow = days.map((d, i) => {
    const num = d.getDate();
    const inner = `${showWeekday ? `<span class="wd">${WD[d.getDay()]}</span>` : ''}${num}`;
    return `<th class="dh ${dayCls(d, i)}">${inner}</th>`;
  }).join('');

  // ── RIGHE ──
  const bodyRows = valid.map((lav, r) => {
    const color = getColor(lav);
    const rawStart = diffDays(chartStart, parseDate(lav.data_inizio));
    const dur   = Math.max(1, Number(lav.durata_giorni) || 1);
    const start = Math.min(totalDays - 1, Math.max(0, rawStart));
    const end   = Math.min(totalDays, Math.max(start + 1, rawStart + dur));
    let cells = '';
    // Una cella per giorno (così le linee dei giorni restano visibili per
    // tutta la riga); la barra parte dalla prima cella e si allunga sopra le altre.
    for (let i = 0; i < totalDays; i++) {
      const bar = i === start
        ? `<div class="bar" data-id="${escHtml(lav.id)}" style="background:${color}; width:${(end - start) * dayW - 2}px"></div>`
        : '';
      cells += `<td class="dc${bar ? ' bar-cell' : ''} ${dayCls(days[i], i)}">${bar}</td>`;
    }
    return `<tr class="${r % 2 ? 'odd' : ''}">
      <td class="lc name"><div class="nm"><span class="dot" style="background:${color}"></span><span>${escHtml(lav.descrizione) || '—'}</span></div></td>
      <td class="lc mono">${escHtml(lav.operatore) || '—'}</td>
      <td class="lc mono">${fmtPdfDate(lav.data_inizio)}</td>
      <td class="lc mono">${fmtPdfDate(lav.data_fine)}</td>
      <td class="lc mono c last">${lav.durata_giorni || '—'}gg</td>
      ${cells}
    </tr>`;
  }).join('');

  // Dipendenze tracciate dopo l'impaginazione (posizioni reali delle barre)
  const deps = valid
    .filter(l => l.dipendenza_id && valid.some(d => d.id === l.dipendenza_id))
    .map(l => [String(l.dipendenza_id), String(l.id)]);

  const legendHtml = uniqueImprese.length ? `
    <div class="legend">
      <span class="lg-title">Imprese</span>
      ${uniqueImprese.map(imp => `<span class="lg-item"><span class="lg-sw" style="background:${cMap[imp] || '#13315C'}"></span>${escHtml(imp)}</span>`).join('')}
    </div>` : '';

  const colgroup = `<colgroup>${COLS.map(c => `<col style="width:${c.w}px">`).join('')}${days.map(() => `<col style="width:${dayW}px">`).join('')}</colgroup>`;

  const win = window.open('', '_blank');
  if (!win) return;
  win.document.write(`<!doctype html>
    <html><head><meta charset="utf-8"><title>Gantt — ${escHtml(projectName)}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Space+Grotesk:wght@400;600;700&display=swap" rel="stylesheet">
    <style>
      * { box-sizing: border-box; margin: 0; padding: 0; }
      html, body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      body { font-family: 'Space Grotesk', sans-serif; font-size: 11px; padding: 18px; color: #0E0E0D; background: white; }
      @page { size: A3 landscape; margin: 12mm; }
      @media print { body { padding: 0; } }
      .top { display:flex; justify-content:space-between; align-items:baseline; margin-bottom:12px; border-bottom:2px solid #13315C; padding-bottom:8px; }
      .top h1 { font-size:20px; font-weight:700; letter-spacing:-0.02em; }
      .top .exp { font-family:'IBM Plex Mono', monospace; font-size:9px; color:#999; }
      .legend { display:flex; flex-wrap:wrap; gap:6px 16px; align-items:center; margin-bottom:12px; padding:8px 14px; background:#f8f8f8; border:1px solid #eee; }
      .lg-title { font-size:8px; letter-spacing:0.15em; text-transform:uppercase; color:#888; font-family:'IBM Plex Mono', monospace; }
      .lg-item { display:inline-flex; align-items:center; gap:6px; font-size:11px; font-weight:600; color:#333; }
      .lg-sw { display:inline-block; width:12px; height:12px; border-radius:2px; }
      .wrap { position:relative; width:${TABLE_W}px; zoom:${zoom}; }
      table { border-collapse:collapse; table-layout:fixed; width:${TABLE_W}px; border:1px solid #ccc; }
      thead { display:table-header-group; }
      tr { page-break-inside:avoid; break-inside:avoid; }
      th { background:#EEF1F6; color:#13315C; font-weight:700; overflow:hidden; white-space:nowrap; }
      .lh { padding:0 8px; font-size:8px; letter-spacing:0.12em; text-transform:uppercase; color:#555; text-align:left; font-family:'IBM Plex Mono', monospace; vertical-align:bottom; padding-bottom:6px; border-bottom:2px solid #ccc; }
      .lh:nth-child(5) { border-right:2px solid #ccc; }
      .mh { height:20px; font-size:10px; text-transform:uppercase; letter-spacing:0.04em; text-align:left; padding:0 6px; border-bottom:1px solid #d6dbe4; }
      .wh { height:18px; font-size:9px; font-family:'IBM Plex Mono', monospace; text-align:left; padding:0 4px; background:#F5F7FA; border-bottom:1px solid #d6dbe4; }
      .dh { height:${showWeekday ? 30 : 20}px; font-size:${dayW < 16 ? 8 : 9}px; letter-spacing:${dayW < 16 ? '-0.04em' : '0'}; font-family:'IBM Plex Mono', monospace; font-weight:500; color:#333; background:white; text-align:center; padding:0; border-bottom:2px solid #ccc; line-height:1.1; }
      .dh .wd { display:block; font-size:7px; color:#999; font-weight:400; }
      .dh.we { background:#f0f0f0; color:#999; }
      .dh.today { background:#13315C; color:white; }
      td { padding:0; }
      .lc { padding:5px 8px; min-height:26px; font-size:9px; border-bottom:1px solid #eee; vertical-align:middle; font-family:'IBM Plex Mono', monospace; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .lc.c { text-align:center; }
      .lc.last { border-right:2px solid #ccc; }
      .lc.name { white-space:normal; word-break:break-word; font-family:'Space Grotesk', sans-serif; font-size:10px; font-weight:600; }
      .lc.name .nm { display:flex; align-items:center; gap:6px; }
      .lc.name .dot { flex:none; width:8px; height:8px; border-radius:50%; }
      tr.odd .lc { background:#fafafa; }
      .dc { height:26px; border-bottom:1px solid #eee; border-left:1px solid #ececec; }
      .dh { border-left:1px solid #e2e2e2; }
      tr.odd .dc { background:#fcfcfc; }
      .we, tr.odd .we { background:#f3f3f3; }
      .today, tr.odd .today { background:rgba(19,49,92,0.10); }
      .wstart { border-left:1px solid #dcdcdc; }
      .mstart { border-left:1px solid #9aa3b2; }
      .bar-cell { position:relative; }
      .bar-cell .bar { position:absolute; left:1px; top:50%; transform:translateY(-50%); z-index:1; margin:0; }
      .bar { height:14px; border-radius:3px; margin:0 1px; }
      svg.deps { position:absolute; left:0; top:0; pointer-events:none; overflow:visible; }
    </style></head>
    <body>
      <div class="top"><h1>Gantt — ${escHtml(projectName)}</h1><div class="exp">${cutISO ? `Dal ${fmtPdfDate(cutISO)} · ` : ''}Esportato il ${new Date().toLocaleDateString('it-IT')}</div></div>
      ${legendHtml}
      <div class="wrap">
        <table>
          ${colgroup}
          <thead>
            <tr>${leftHead}${monthRow}</tr>
            <tr>${weekRow}</tr>
            <tr>${dayRow}</tr>
          </thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>
    </body></html>`);
  win.document.close();

  const doc = win.document;
  const drawDeps = () => {
    if (!deps.length) return;
    const wrap = doc.querySelector('.wrap');
    // Con zoom le misure arrivano già rimpicciolite: si riportano in scala 1
    const z = wrap.getBoundingClientRect().width / wrap.offsetWidth || 1;
    const sc = r => ({ left: r.left / z, right: r.right / z, top: r.top / z, height: r.height / z, width: r.width / z });
    const base = sc(wrap.getBoundingClientRect());
    const bars = {};
    doc.querySelectorAll('.bar').forEach(b => { bars[b.dataset.id] = sc(b.getBoundingClientRect()); });
    let paths = '';
    deps.forEach(([from, to]) => {
      const a = bars[from], b = bars[to];
      if (!a || !b) return;
      const x1 = a.right - base.left, y1 = a.top + a.height / 2 - base.top;
      const x2 = b.left - base.left,  y2 = b.top + b.height / 2 - base.top;
      paths += `<path d="M${x1} ${y1} C${x1 + 14} ${y1} ${x2 - 14} ${y2} ${x2} ${y2}" fill="none" stroke="#aaa" stroke-width="1" stroke-dasharray="3,2" marker-end="url(#arr)"/>`;
    });
    wrap.insertAdjacentHTML('beforeend', `<svg class="deps" width="${base.width}" height="${base.height}"><defs><marker id="arr" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 Z" fill="#aaa"/></marker></defs>${paths}</svg>`);
  };
  let printed = false;
  const go = () => {
    if (printed) return;
    printed = true;
    try { drawDeps(); } catch { /* le frecce sono facoltative */ }
    win.focus();
    win.print();
  };
  // Aspetta i font: l'altezza delle righe dipende dal testo che va a capo
  Promise.race([
    doc.fonts?.ready ?? Promise.resolve(),
    new Promise(r => setTimeout(r, 1500)),
  ]).then(go, go);
}

// ── VERSIONI GANTT ────────────────────────────────────────────────
function GanttVersionsList({ project, studioId, onSelectVersion, onBack }) {
  const { T } = useTheme();
  const [versions, setVersions]     = useState([]);
  const [loading, setLoading]       = useState(true);
  const [creating, setCreating]     = useState(false);
  const [contextMenu, setContextMenu] = useState(null); // { id, x, y }
  const [renamingId, setRenamingId]   = useState(null);
  const [renamingName, setRenamingName] = useState('');

  const mono = { fontFamily:"var(--font-label)" };

  const loadVersions = useCallback(async () => {
    setLoading(true);
    const { data } = await supabase
      .from('gantt_versions')
      .select('*, lavorazioni_gantt(count)')
      .eq('studio', studioId)
      .eq('project_id', project.id)
      .is('deleted_at', null)
      .order('created_at', { ascending: true });
    setVersions(data ?? []);

    // Auto-migrazione: se esistono lavorazioni senza version_id, le raccoglie in "Versione 1"
    if ((data ?? []).length === 0) {
      const { data: orphans } = await supabase
        .from('lavorazioni_gantt')
        .select('id')
        .eq('studio', studioId)
        .eq('project_id', project.id)
        .is('version_id', null)
        .is('deleted_at', null)
        .limit(1);
      if ((orphans ?? []).length > 0) {
        const { data: v1 } = await supabase
          .from('gantt_versions')
          .insert({ studio: studioId, project_id: project.id, name: 'Versione 1' })
          .select().single();
        if (v1) {
          await supabase.from('lavorazioni_gantt')
            .update({ version_id: v1.id })
            .eq('studio', studioId).eq('project_id', project.id).is('version_id', null);
          setVersions([v1]);
        }
      }
    }
    setLoading(false);
  }, [studioId, project.id]);

  useEffect(() => { loadVersions(); }, [loadVersions]);

  const handleNewVersion = async () => {
    setCreating(true);
    const n = versions.length + 1;
    const { data: v } = await supabase
      .from('gantt_versions')
      .insert({ studio: studioId, project_id: project.id, name: `Versione ${n}` })
      .select().single();
    setCreating(false);
    if (v) onSelectVersion(v);
  };

  const handleCopyLast = async () => {
    if (!versions.length) return;
    setCreating(true);
    const last = versions[versions.length - 1];
    const n    = versions.length + 1;

    // Crea nuova versione
    const { data: newV } = await supabase
      .from('gantt_versions')
      .insert({ studio: studioId, project_id: project.id, name: `Versione ${n}` })
      .select().single();
    if (!newV) { setCreating(false); return; }

    // Copia lavorazioni dalla versione precedente
    const { data: rows } = await supabase
      .from('lavorazioni_gantt')
      .select('*')
      .eq('version_id', last.id)
      .is('deleted_at', null)
      .order('order', { ascending: true });

    if (rows?.length) {
      // Remap IDs per mantenere dipendenze coerenti
      const idMap = {};
      const newRows = rows.map(r => {
        const { id, created_at, ...rest } = r;
        const newId = crypto.randomUUID();
        idMap[id] = newId;
        return { ...rest, id: newId, version_id: newV.id, deleted_at: null };
      });
      // Aggiorna dipendenza_id con nuovi ID
      newRows.forEach(r => {
        if (r.dipendenza_id) r.dipendenza_id = idMap[r.dipendenza_id] ?? null;
      });
      await supabase.from('lavorazioni_gantt').insert(newRows);
    }

    setCreating(false);
    await loadVersions();
    onSelectVersion(newV);
  };

  const handleDeleteVersion = async (v) => {
    if (!(await conferma(`Eliminare "${v.name}"? Le lavorazioni associate saranno rimosse.`))) return;
    await supabase.from('gantt_versions').update({ deleted_at: new Date().toISOString() }).eq('id', v.id);
    await loadVersions();
  };

  const handleContextMenu = (e, v) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ id: v.id, x: e.clientX, y: e.clientY });
  };

  const handleRenameStart = (v) => {
    setRenamingId(v.id);
    setRenamingName(v.name);
    setContextMenu(null);
  };

  const handleRenameSave = async (v) => {
    const trimmed = renamingName.trim();
    setRenamingId(null);
    if (!trimmed || trimmed === v.name) return;
    await supabase.from('gantt_versions').update({ name: trimmed }).eq('id', v.id);
    setVersions(prev => prev.map(ver => ver.id === v.id ? { ...ver, name: trimmed } : ver));
  };

  // Chiude il context menu al click fuori
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [contextMenu]);

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:0, minHeight:'calc(100vh - 120px)' }}>

      {/* Toolbar */}
      <div style={{ display:'flex', alignItems:'flex-end', justifyContent:'space-between', gap:12, flexWrap:'wrap', flexShrink:0 }}>
        <div style={{ minWidth:0 }}>
          <button onClick={onBack} style={{ background:'none', border:'none', cursor:'pointer', color:T.navy, padding:0, fontFamily:'var(--font-ui)', fontSize:14, fontWeight:600, marginBottom:6 }}>‹ Tutti i Gantt</button>
          <div style={{ fontSize:30, fontWeight:700, color:T.ink, letterSpacing:'-0.025em' }}>{project.name}</div>
          <div style={{ fontSize:15, color:T.muted, marginTop:4 }}>
            {[project.client, loading ? null : versions.length === 0 ? 'nessuna versione' : `${versions.length} ${versions.length === 1 ? 'versione' : 'versioni'}`].filter(Boolean).join(' · ')}
          </div>
        </div>
        <div style={{ display:'flex', gap:8 }}>
          {versions.length > 0 && (
            <button onClick={handleCopyLast} disabled={creating}
              style={{ height:40, borderRadius:99, background:T.surface, border:`0.5px solid ${T.borderMd}`, cursor:'pointer', color:T.ink, padding:'0 16px', fontFamily:'var(--font-ui)', fontSize:14, fontWeight:600, opacity: creating ? 0.5 : 1 }}>
              <ProgressLabel busy={creating}>Copia l'ultima</ProgressLabel>
            </button>
          )}
          <button onClick={handleNewVersion} disabled={creating}
            style={{ height:40, borderRadius:99, background:T.navy, border:'none', cursor:'pointer', color:'#fff', padding:'0 20px', fontFamily:'var(--font-ui)', fontSize:14, fontWeight:600, opacity: creating ? 0.5 : 1 }}>
            <ProgressLabel busy={creating}>+ Nuova versione</ProgressLabel>
          </button>
        </div>
      </div>

      {/* Contenuto */}
      <div style={{ padding:'20px 0' }}>
        {loading ? (
          <div style={{ fontSize:14, color:T.muted }}>Caricamento...</div>
        ) : versions.length === 0 ? (
          <div className="glass-card" style={{ padding:'48px 32px', textAlign:'center' }}>
            <div style={{ fontSize:17, fontWeight:600, color:T.ink }}>Nessuna versione salvata</div>
            <div style={{ fontSize:14, color:T.muted, marginTop:8 }}>Crea la prima versione per iniziare a pianificare le lavorazioni.</div>
          </div>
        ) : (
          <div className="glass-card" style={{ padding:'4px 0', overflow:'hidden' }}>
            {[...versions].reverse().map((v, idx) => {
              const count = v.lavorazioni_gantt?.[0]?.count ?? 0;
              const isLatest = idx === 0;
              const isRenaming = renamingId === v.id;
              return (
                <div key={v.id} className="glass-row"
                  style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, padding:'14px 16px', borderTop: idx ? `0.5px solid ${T.border}` : 'none', cursor: isRenaming ? 'default' : 'pointer' }}
                  onClick={() => { if (!isRenaming) onSelectVersion(v); }}
                  onContextMenu={e => handleContextMenu(e, v)}
                >
                  <div style={{ display:'flex', alignItems:'center', gap:14, minWidth:0 }}>
                    <div style={{ width:40, height:40, borderRadius:12, background: isLatest ? T.navy : `color-mix(in srgb, ${T.navy} 10%, transparent)`, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={isLatest ? '#fff' : T.navy} strokeWidth="2" strokeLinecap="round"><path d="M4 6h9M7 12h11M10 18h7"/></svg>
                    </div>
                    <div>
                      <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:3 }}>
                        {isRenaming ? (
                          <input
                            autoFocus
                            value={renamingName}
                            onChange={e => setRenamingName(e.target.value)}
                            onBlur={() => handleRenameSave(v)}
                            onKeyDown={e => {
                              if (e.key === 'Enter') { e.preventDefault(); handleRenameSave(v); }
                              if (e.key === 'Escape') { setRenamingId(null); }
                            }}
                            onClick={e => e.stopPropagation()}
                            style={{ fontSize:14, fontWeight:600, color:T.ink, background:T.surface2, border:`1px solid ${T.navy}`, padding:'2px 8px', outline:'none', fontFamily:"var(--font-ui)", borderRadius:2, minWidth:160 }}
                          />
                        ) : (
                          <span style={{ fontSize:15, fontWeight:650, color:T.ink }}>{v.name}</span>
                        )}
                        {isLatest && <span style={{ fontSize:12, fontWeight:600, color:T.navy, background:`color-mix(in srgb, ${T.navy} 12%, transparent)`, borderRadius:99, padding:'2px 10px' }}>Ultima</span>}
                      </div>
                      <div style={{ fontSize:13, color:T.muted }}>
                        {new Date(v.created_at).toLocaleDateString('it-IT',{day:'numeric',month:'long',year:'numeric'})}
                        {' · '}
                        {count} {count === 1 ? 'lavorazione' : 'lavorazioni'}
                      </div>
                    </div>
                  </div>
                  <div style={{ display:'flex', alignItems:'center', gap:10 }}>
                    <button
                      onClick={e => { e.stopPropagation(); handleContextMenu(e, v); }}
                      style={{ background:'none', border:'none', borderRadius:99, cursor:'pointer', color:T.muted, width:32, height:32, fontSize:18, lineHeight:1 }}
                      title="Altre azioni" aria-label="Altre azioni"
                    >···</button>
                    <span style={{ color:T.muted, fontSize:18 }}>›</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Context menu tasto destro */}
      {contextMenu && (() => {
        const ver = versions.find(v => v.id === contextMenu.id);
        return (
          <div className="asm-menu asm-menu-tl"
            onClick={e => e.stopPropagation()}
            style={{ position:'fixed', left:contextMenu.x, top:contextMenu.y, zIndex:9999, background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`1px solid ${T.glassBorder}`, boxShadow:T.shadowMd, borderRadius:12, minWidth:160 }}
          >
            <button
              onClick={() => handleRenameStart(ver)}
              style={{ width:'100%', padding:'10px 16px', background:'none', border:'none', cursor:'pointer', textAlign:'left', color:T.ink, fontFamily:'var(--font-ui)', fontSize:14, display:'flex', alignItems:'center', gap:10 }}
              onMouseEnter={e => e.currentTarget.style.background = T.surface2}
              onMouseLeave={e => e.currentTarget.style.background = 'none'}
            >
              Rinomina
            </button>
            <div style={{ height:'0.5px', background:T.border }}/>
            <button
              onClick={() => { setContextMenu(null); handleDeleteVersion(ver); }}
              style={{ width:'100%', padding:'10px 16px', background:'none', border:'none', cursor:'pointer', textAlign:'left', color:'#c0392b', fontFamily:'var(--font-ui)', fontSize:14, display:'flex', alignItems:'center', gap:10 }}
              onMouseEnter={e => e.currentTarget.style.background = T.surface2}
              onMouseLeave={e => e.currentTarget.style.background = 'none'}
            >
              Elimina
            </button>
          </div>
        );
      })()}
    </div>
  );
}

// ── PROJECT GANTT ─────────────────────────────────────────────────
function ProjectGantt({ project, studioId, onBack, version }) {
  const { T } = useTheme();
  const isMobile = useIsMobile();
  const showToast = useToast();
  const [lavorazioni, setLavorazioni] = useState([]);
  const [loading, setLoading]         = useState(true);
  const [viewMode, setViewMode]       = useState('week');
  const [newRow, setNewRow]           = useState({
    descrizione:'', operatore:'',
    data_inizio: toISO(new Date()),
    data_fine: toISO(addDays(new Date(), 6)),
    durata_giorni: 7,
    dipendenza_id: '',
  });
  const [savingNew, setSavingNew] = useState(false);
  // Su mobile parte in vista Grafico (la "visualizzazione"); su desktop mostra la tabella
  const [onlyChart, setOnlyChart] = useState(() => window.innerWidth < 768);
  const [rowDragState, setRowDragState] = useState(null);
  const [impresaSuggest, setImpresaSuggest] = useState(null); // { rowId: string|'new' }
  // Registro voci: lavorazioni salvate dallo studio, riusabili in tutti i Gantt
  const [registro, setRegistro] = useState([]);
  const [registroError, setRegistroError] = useState(false);
  const [showRegistro, setShowRegistro] = useState(false);
  const [pdfFrom, setPdfFrom] = useState(null); // null = finestra export PDF chiusa
  const [voceSuggest, setVoceSuggest] = useState(false);
  const chartRef     = useRef(null);
  // Scorrimento verticale sincronizzato: si scorre sia dall'elenco sia dal grafico
  const syncScroll = (from, to) => {
    if (from && to && Math.abs(to.scrollTop - from.scrollTop) > 1) to.scrollTop = from.scrollTop;
  };
  const leftRef      = useRef(null);
  const rowDivsRef   = useRef([]);
  const [measuredHeights, setMeasuredHeights] = useState([]);

  const dayW = viewMode==='week' ? DAY_W_WEEK : DAY_W_MONTH;

  // Mappa impresa → colore (calcolata dai dati)
  const impresaColorMap = useMemo(() => {
    return buildImpresaColorMap(lavorazioni);
  }, [lavorazioni]);

  // Altezze cumulative righe per allineamento chart
  const rowTops = useMemo(() => {
    const tops = [];
    let y = 0;
    lavorazioni.forEach((_, i) => { tops.push(y); y += measuredHeights[i] ?? ROW_H; });
    return tops;
  }, [measuredHeights, lavorazioni.length]);

  const newRowTop = useMemo(() =>
    lavorazioni.reduce((s, _, i) => s + (measuredHeights[i] ?? ROW_H), 0),
  [measuredHeights, lavorazioni.length]);

  const getRowTop = useCallback((i) => rowTops[i] ?? i * ROW_H, [rowTops]);
  const getRowH   = useCallback((i) => measuredHeights[i] ?? ROW_H, [measuredHeights]);

  const updateNewRow = (field, value) => {
    setNewRow(prev => {
      const next = {...prev, [field]: value};
      if (field === 'dipendenza_id' && value) {
        const parent = lavorazioni.find(l => l.id === value);
        if (parent?.data_fine) {
          next.data_inizio = nextWorkingDay(parent.data_fine);
          next.data_fine = toISO(addDays(parseDate(next.data_inizio), Number(next.durata_giorni)-1));
        }
      }
      if (field === 'data_inizio' && next.durata_giorni) {
        next.data_fine = toISO(addDays(parseDate(value), Number(next.durata_giorni)-1));
      }
      if (field === 'durata_giorni' && next.data_inizio) {
        next.data_fine = toISO(addDays(parseDate(next.data_inizio), Number(value)-1));
      }
      if (field === 'data_fine' && next.data_inizio) {
        const d = diffDays(next.data_inizio, value) + 1;
        if (d > 0) next.durata_giorni = d;
      }
      return next;
    });
  };

  const loadData = useCallback(async (reposition) => {
    const q = supabase.from("lavorazioni_gantt").select("*")
      .eq("studio", studioId).eq("project_id", project.id)
      .is("deleted_at", null);
    if (version?.id) q.eq("version_id", version.id);
    const { data } = await q.order("order", {ascending:true});
    let list = data ?? [];
    // Le voci con date nuove/cambiate si spostano da sole nella posizione giusta
    const ids = (typeof reposition === 'function' ? reposition(list) : reposition) || [];
    if (ids.length) {
      const sorted = placeByDate(list, ids);
      const prevOrder = Object.fromEntries(list.map(l => [l.id, l.order]));
      const changed = sorted.filter(l => prevOrder[l.id] !== l.order);
      list = sorted;
      if (changed.length) {
        await Promise.all(changed.map(l =>
          supabase.from('lavorazioni_gantt').update({ order: l.order }).eq('id', l.id)
        ));
      }
    }
    setLavorazioni(list);
    setLoading(false);
  }, [studioId, project.id, version?.id]);

  useEffect(()=>{ loadData(); }, [loadData]);

  // Tooltip delle barre: al passaggio del mouse (desktop) o al tocco (mobile)
  const [barTip, setBarTip] = useState(null); // { id, x, y, pinned }
  const tipRef = useRef(null);
  const tipPos = (x, y) => {
    const w = 260, vw = window.innerWidth;
    const left = Math.max(8, Math.min(x + 14, vw - w - 8));
    const top = y > 140 ? y - 12 : y + 24;
    return { left, top, transform: y > 140 ? 'translateY(-100%)' : 'none' };
  };
  // Segue il mouse senza ri-renderizzare tutto il grafico
  const placeTip = (x, y) => {
    const el = tipRef.current; if (!el) return;
    const p = tipPos(x, y);
    el.style.left = p.left + 'px'; el.style.top = p.top + 'px'; el.style.transform = p.transform;
  };
  useEffect(() => {
    if (!barTip?.pinned) return;
    const t = setTimeout(() => setBarTip(null), 4000);
    const close = () => setBarTip(null);
    document.addEventListener('pointerdown', close);
    window.addEventListener('scroll', close, true);
    return () => { clearTimeout(t); document.removeEventListener('pointerdown', close); window.removeEventListener('scroll', close, true); };
  }, [barTip?.pinned, barTip?.id, barTip?.x]);

  const loadRegistro = useCallback(async () => {
    const { data, error } = await supabase.from("gantt_voci_registro").select("*")
      .eq("studio", studioId).order("descrizione", { ascending: true });
    setRegistroError(!!error);
    setRegistro(error ? [] : (data ?? []));
  }, [studioId]);

  useEffect(()=>{ loadRegistro(); }, [loadRegistro]);

  // Voci del registro che corrispondono a quanto si sta scrivendo nella nuova riga
  const voceOptions = useMemo(() => {
    const q = newRow.descrizione.trim().toLowerCase();
    if (!q) return [];
    return registro.filter(v => (v.descrizione||'').toLowerCase().includes(q) && (v.descrizione||'').toLowerCase() !== q).slice(0, 8);
  }, [registro, newRow.descrizione]);

  const pickVoce = (v) => {
    setNewRow(p => {
      const durata = Number(v.durata_giorni) || 7;
      return { ...p, descrizione: v.descrizione, operatore: v.operatore || p.operatore,
        durata_giorni: durata, data_fine: toISO(addDays(parseDate(p.data_inizio), durata - 1)) };
    });
    setVoceSuggest(false);
  };

  // Aggiunge al Gantt le voci scelte dal registro
  const handleAddFromRegistro = async (voci, { startDate, inSequenza }) => {
    const map = {...impresaColorMap};
    let start = startDate || toISO(new Date());
    let prevId = null;
    let order = lavorazioni.length;
    const addedIds = [];
    for (const v of voci) {
      const durata = Math.max(1, Number(v.durata_giorni) || 7);
      const fine = toISO(addDays(parseDate(start), durata - 1));
      const payload = {
        studio: studioId,
        project_id: project.id,
        version_id: version?.id || null,
        descrizione: v.descrizione,
        operatore: v.operatore || null,
        data_inizio: start,
        data_fine: fine,
        durata_giorni: durata,
        colore: v.operatore ? colorForImpresa(v.operatore, map, T.navy) : T.navy,
        order: order++,
        percentuale_completamento: 0,
        dipendenza_id: inSequenza ? prevId : null,
      };
      const { data, error } = await supabase.from("lavorazioni_gantt").insert(payload).select().single();
      if (error) {
        showToast("Errore nell'aggiunta di \"" + v.descrizione + "\": " + error.message, "error");
        await loadData();
        return false;
      }
      prevId = data?.id ?? null;
      if (prevId) addedIds.push(prevId);
      if (inSequenza) start = nextWorkingDay(fine);
    }
    showToast(voci.length === 1 ? "Lavorazione aggiunta" : `${voci.length} lavorazioni aggiunte`, "success");
    await loadData(addedIds);
    return true;
  };

  const pdfModal = pdfFrom !== null && (() => {
    const first = ganttFirstDate(lavorazioni);
    const fromOk = !!parseDate(pdfFrom);
    const hidden = fromOk ? lavorazioni.filter(l => l.data_inizio && l.data_fine && l.data_fine < pdfFrom).length : 0;
    const lbl = { fontFamily:"var(--font-label)", fontSize:10, letterSpacing:'0.08em', textTransform:'uppercase', color:T.muted };
    return (
      <BodyPortal>
        <div onClick={() => setPdfFrom(null)} style={{ position:'fixed', inset:0, zIndex:200, background:'rgba(10,16,30,0.35)', backdropFilter:'blur(4px)', WebkitBackdropFilter:'blur(4px)', display:'flex', alignItems: isMobile ? 'flex-end' : 'center', justifyContent:'center', padding: isMobile ? 0 : 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ width:'100%', maxWidth:380, background:T.glassBg, border:`1px solid ${T.glassBorder}`, boxShadow:T.shadowLg, borderRadius: isMobile ? `${T.radiusLg} ${T.radiusLg} 0 0` : T.radiusLg, padding:'20px 20px', paddingBottom: isMobile ? 'calc(20px + env(safe-area-inset-bottom))' : 20 }}>
            <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', gap:12 }}>
              <div style={{ fontFamily:"var(--font-ui)", fontSize:17, fontWeight:700, letterSpacing:'-0.02em', color:T.ink }}>Esporta PDF</div>
              <button onClick={() => setPdfFrom(null)} aria-label="Chiudi" style={{ background:T.navyLight, border:'none', borderRadius:'50%', width:28, height:28, cursor:'pointer', color:T.navy, fontSize:16, lineHeight:1, flexShrink:0 }}>×</button>
            </div>
            <label style={{ display:'block', marginTop:16 }}>
              <div style={lbl}>Prima data visibile</div>
              <input type="date" value={pdfFrom} onChange={e => setPdfFrom(e.target.value)}
                style={{ marginTop:6, width:'100%', boxSizing:'border-box', padding:'9px 10px', border:`0.5px solid ${T.borderMd}`, borderRadius:T.radiusSm, background:T.surface, color:T.ink, fontFamily:"var(--font-ui)", fontSize:15 }}/>
            </label>
            <div style={{ fontFamily:"var(--font-label)", fontSize:10, color:T.muted, marginTop:8, lineHeight:1.5, minHeight:15 }}>
              {pdfFrom !== first
                ? <>{hidden > 0 ? `${hidden} ${hidden === 1 ? 'lavorazione finita prima non verrà mostrata' : 'lavorazioni finite prima non verranno mostrate'}. ` : ''}<button onClick={() => setPdfFrom(first)} style={{ background:'none', border:'none', padding:0, cursor:'pointer', color:T.navy, fontFamily:'inherit', fontSize:'inherit', textDecoration:'underline' }}>Dall'inizio del Gantt</button></>
                : 'Inizio del Gantt'}
            </div>
            <div style={{ display:'flex', justifyContent:'flex-end', gap:8, marginTop:18 }}>
              <button onClick={() => setPdfFrom(null)} style={{ background:'none', border:`0.5px solid ${T.borderMd}`, borderRadius:T.radiusSm, cursor:'pointer', color:T.muted, padding:'8px 14px', fontFamily:"var(--font-label)", fontSize:10, letterSpacing:'0.08em', textTransform:'uppercase' }}>Annulla</button>
              <button disabled={!fromOk} onClick={() => { exportPDF(lavorazioni, project.name, pdfFrom); setPdfFrom(null); }}
                style={{ background:T.navy, border:'none', borderRadius:T.radiusSm, cursor: fromOk ? 'pointer' : 'default', opacity: fromOk ? 1 : 0.5, color:'#fff', padding:'8px 16px', fontFamily:"var(--font-label)", fontSize:10, letterSpacing:'0.08em', textTransform:'uppercase' }}>Esporta</button>
            </div>
          </div>
        </div>
      </BodyPortal>
    );
  })();

  const registroModal = showRegistro && (
    <GanttRegistroModal
      studioId={studioId}
      registro={registro}
      registroError={registroError}
      reloadRegistro={loadRegistro}
      lavorazioni={lavorazioni}
      onAdd={handleAddFromRegistro}
      onClose={() => setShowRegistro(false)}
    />
  );

  // Misura l'altezza reale di ogni riga dopo il render (per allineamento chart).
  // Le voci lunghe vanno a capo: la riga cresce e la barra resta allineata.
  const measureRows = useCallback(() => {
    rowDivsRef.current.forEach(div => {
      if (!div) return;
      const ta = div.querySelector('textarea.desc-ta');
      if (!ta) return;
      ta.style.height = '0';
      ta.style.height = ta.scrollHeight + 'px';
    });
    const heights = lavorazioni.map((_, i) => {
      const div = rowDivsRef.current[i];
      return div ? Math.max(ROW_H, Math.round(div.getBoundingClientRect().height)) : ROW_H;
    });
    setMeasuredHeights(prev =>
      prev.length === heights.length && heights.every((h, i) => h === prev[i]) ? prev : heights
    );
  }, [lavorazioni]);

  useEffect(() => {
    measureRows();
    // Rimisura quando cambia la larghezza o finiscono di caricare i font
    let raf = 0;
    const again = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(measureRows); };
    document.fonts?.ready?.then(again);
    window.addEventListener('resize', again);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', again); };
  }, [measureRows, onlyChart, isMobile]);

  // Range: la settimana prima della lavorazione più antica (o 2 settimane fa se non ci sono dati)
  const startDate = useMemo(() => {
    const defaultStart = getMondayOf(addDays(new Date(), -14));
    const dates = lavorazioni.map(l => l.data_inizio).filter(Boolean);
    if (!dates.length) return defaultStart;
    const earliest = new Date(dates.reduce((min, d) => d < min ? d : min));
    const weekBeforeEarliest = getMondayOf(addDays(earliest, -7));
    return weekBeforeEarliest < defaultStart ? weekBeforeEarliest : defaultStart;
  }, [lavorazioni]);
  const totalDays = useMemo(() => {
    const defaultDays = 393; // ~13 mesi
    const dates = lavorazioni.map(l => l.data_fine).filter(Boolean);
    if (!dates.length) return defaultDays;
    const latest = new Date(dates.reduce((max, d) => d > max ? d : max));
    const daysNeeded = diffDays(startDate, addDays(latest, 30)) + 1;
    return Math.max(defaultDays, daysNeeded);
  }, [lavorazioni, startDate]);
  const totalW    = totalDays * dayW;
  const todayX    = diffDays(startDate, new Date()) * dayW;
  const timeHeaders = useMemo(()=>buildTimeHeaders(startDate, totalDays, dayW), [startDate, totalDays, dayW]);

  const dateToX = useCallback((dateStr) => {
    if (!dateStr) return 0;
    const d = parseDate(dateStr);
    if (!d) return 0;
    return diffDays(startDate, d) * dayW;
  }, [startDate, dayW]);

  // ── SALVA NUOVA RIGA ─────────────────────────────────────────────
  const handleSaveNew = async () => {
    if (!newRow.descrizione.trim()) return;
    setSavingNew(true);
    const map = {...impresaColorMap};
    const colore = newRow.operatore ? colorForImpresa(newRow.operatore, map, T.navy) : T.navy;
    let dataInizio = newRow.data_inizio;
    if (newRow.dipendenza_id) {
      const parent = lavorazioni.find(l => l.id === newRow.dipendenza_id);
      if (parent?.data_fine) {
        dataInizio = nextWorkingDay(parent.data_fine);
      }
    }
    const payload = {
      studio: studioId,
      project_id: project.id,
      version_id: version?.id || null,
      descrizione: newRow.descrizione.trim(),
      operatore: impKey(newRow.operatore) || null,
      data_inizio: dataInizio || null,
      data_fine: newRow.data_fine || null,
      durata_giorni: Number(newRow.durata_giorni) || 7,
      colore,
      order: lavorazioni.length,
      percentuale_completamento: 0,
      dipendenza_id: newRow.dipendenza_id || null,
    };
    const { data: inserted, error } = await supabase.from("lavorazioni_gantt").insert(payload).select().single();
    if (error) {
      showToast("Errore nel salvataggio della lavorazione: " + error.message, "error");
    } else {
      setNewRow({ descrizione:'', operatore:'', dipendenza_id:'', data_inizio: toISO(new Date()), data_fine: toISO(addDays(new Date(), 6)), durata_giorni:7 });
      await loadData(inserted?.id ? [inserted.id] : []);
    }
    setSavingNew(false);
  };

  // ── INLINE EDIT ───────────────────────────────────────────────────
  const handleInlineEdit = async (lav, field, value) => {
    const updated = {...lav, [field]: value};

    if (field === 'durata_giorni') {
      updated.data_fine = toISO(addDays(parseDate(lav.data_inizio), Number(value) - 1));
    }
    if (field === 'data_inizio') {
      updated.data_fine = toISO(addDays(parseDate(value), Number(lav.durata_giorni) - 1));
    }
    if (field === 'data_fine') {
      updated.durata_giorni = diffDays(lav.data_inizio, value) + 1;
    }
    if (field === 'operatore') {
      value = impKey(value);
      updated.operatore = value || null;
      const map = {...impresaColorMap};
      updated.colore = value ? colorForImpresa(value, map, T.navy) : T.navy;
    }

    const { error: updateErr } = await supabase.from('lavorazioni_gantt').update(updated).eq('id', lav.id);
    if (updateErr) { showToast("Errore salvataggio: " + updateErr.message, "error"); return; }

    // Propaga SEMPRE a tutte le dipendenti — non solo se delta != 0
    if (['data_inizio', 'data_fine', 'durata_giorni'].includes(field)) {
      const propagate = async (parentId, parentDataFine) => {
        const q2 = supabase.from('lavorazioni_gantt')
          .select('*').eq('studio', studioId).eq('project_id', project.id).is('deleted_at', null);
        if (version?.id) q2.eq('version_id', version.id);
        const { data: allLav } = await q2;
        const deps = (allLav ?? []).filter(l => l.dipendenza_id === parentId);
        for (const dep of deps) {
          // Il figlio parte SEMPRE il giorno lavorativo dopo la fine del parent
          const newStart = nextWorkingDay(parentDataFine);
          const newEnd   = toISO(addDays(parseDate(newStart), Number(dep.durata_giorni) - 1));
          await supabase.from('lavorazioni_gantt').update({
            data_inizio: newStart,
            data_fine:   newEnd,
            durata_giorni: dep.durata_giorni,
          }).eq('id', dep.id);
          // Propaga ai figli del figlio
          await propagate(dep.id, newEnd);
        }
      };
      await propagate(lav.id, updated.data_fine);
      // Riposiziona per data la voce (se è cambiato l'inizio) e le sue dipendenti
      await loadData(list => {
        const ids = withDependents(lav.id, list);
        return field === 'data_inizio' ? ids : ids.slice(1);
      });
      return;
    }

    await loadData();
  };

  const handleDelete = async (id) => {
    if (!(await conferma("Eliminare questa lavorazione?"))) return;
    await supabase.from("lavorazioni_gantt").update({ deleted_at: new Date().toISOString() }).eq("id", id);
    loadData();
  };

  // ── RIORDINO CON FRECCE (mobile) ──────────────────────────────────
  const moveRow = async (index, dir) => {
    const target = index + dir;
    if (target < 0 || target >= lavorazioni.length) return;
    const reordered = [...lavorazioni];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    const withOrder = reordered.map((l, i) => ({ ...l, order: i }));
    setLavorazioni(withOrder);
    await Promise.all(withOrder.map(l =>
      supabase.from('lavorazioni_gantt').update({ order: l.order }).eq('id', l.id)
    ));
  };

  // ── DRAG ROW (riordino righe) ─────────────────────────────────────
  const onRowDragStart = useCallback((e, lav, lavIdx) => {
    e.preventDefault();
    e.stopPropagation();
    const dragId = lav.id;
    const group = getDependentGroup(dragId, lavorazioni);
    const groupIds = new Set(group.map(l => l.id));
    let dragOverIdx = lavIdx;

    setRowDragState({ dragId, dragOverIdx, groupIds });
    document.body.style.cursor = 'grabbing';

    const onMove = (ev) => {
      if (!leftRef.current) return;
      const rect = leftRef.current.getBoundingClientRect();
      const relY = ev.clientY - rect.top + leftRef.current.scrollTop;
      // Trova l'insertion point in base alle altezze reali
      let targetIdx = 0;
      for (let k = 0; k < rowTops.length; k++) {
        const midY = rowTops[k] + (measuredHeights[k] ?? ROW_H) / 2;
        if (relY > midY) targetIdx = k + 1;
      }
      targetIdx = Math.max(0, Math.min(lavorazioni.length, targetIdx));
      dragOverIdx = targetIdx;
      setRowDragState({ dragId, dragOverIdx: targetIdx, groupIds });
    };

    const onUp = async () => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      document.body.style.cursor = '';
      setRowDragState(null);

      const groupIdxs = group.map(l => lavorazioni.indexOf(l));
      const minG = Math.min(...groupIdxs);
      const maxG = Math.max(...groupIdxs);
      if (dragOverIdx >= minG && dragOverIdx <= maxG + 1) return;

      const without = lavorazioni.filter(l => !groupIds.has(l.id));
      const cutpoint = lavorazioni.slice(0, dragOverIdx).filter(l => !groupIds.has(l.id)).length;
      const newList = [
        ...without.slice(0, cutpoint),
        ...group,
        ...without.slice(cutpoint),
      ];
      const withOrder = newList.map((l, i) => ({ ...l, order: i }));
      setLavorazioni(withOrder);
      await Promise.all(withOrder.map(l =>
        supabase.from('lavorazioni_gantt').update({ order: l.order }).eq('id', l.id)
      ));
    };

    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
  }, [lavorazioni, rowTops, measuredHeights]);

  // ── DRAG BAR ──────────────────────────────────────────────────────
  const onBarMouseDown = useCallback((e, lav) => {
    e.preventDefault(); e.stopPropagation();
    const startX = e.clientX;
    const origDate = lav.data_inizio;
    const onMove = (ev) => {
      const delta = Math.round((ev.clientX-startX)/dayW);
      if (!delta) return;
      const newStart = toISO(addDays(parseDate(origDate), delta));
      setLavorazioni(prev=>prev.map(l=>l.id===lav.id?{...l,data_inizio:newStart,data_fine:toISO(addDays(parseDate(newStart),Number(l.durata_giorni)-1))}:l));
    };
    const onUp = async (ev) => {
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      const delta = Math.round((ev.clientX - startX) / dayW);
      if (delta) {
        const newStart = toISO(addDays(parseDate(origDate), delta));
        const newEnd   = toISO(addDays(parseDate(newStart), Number(lav.durata_giorni) - 1));
        await supabase.from('lavorazioni_gantt').update({data_inizio: newStart, data_fine: newEnd}).eq('id', lav.id);

        // Propaga alle dipendenti
        const propagate = async (parentId, deltaGiorni) => {
          const q3 = supabase.from('lavorazioni_gantt').select('*').eq('studio', studioId).eq('project_id', project.id).is('deleted_at', null);
          if (version?.id) q3.eq('version_id', version.id);
          const res = await q3;
          const deps = (res.data ?? []).filter(l => l.dipendenza_id === parentId);
          for (const dep of deps) {
            const ns = toISO(addDays(parseDate(dep.data_inizio), deltaGiorni));
            const ne = toISO(addDays(parseDate(dep.data_fine),   deltaGiorni));
            await supabase.from('lavorazioni_gantt').update({data_inizio: ns, data_fine: ne}).eq('id', dep.id);
            await propagate(dep.id, deltaGiorni);
          }
        };
        await propagate(lav.id, delta);
        setBarTip(null);
        loadData(list => withDependents(lav.id, list));
      } else if (Math.abs(ev.clientX - startX) < 6) {
        // Tocco senza trascinare: mostra che voce è
        setBarTip({ id: lav.id, x: ev.clientX, y: ev.clientY, pinned: ev.pointerType !== 'mouse' });
      }
    };
    document.addEventListener("pointermove",onMove);
    document.addEventListener("pointerup",onUp);
  }, [dayW, loadData, studioId, project]);

  // ── RESIZE BAR ────────────────────────────────────────────────────
  const onResizeMouseDown = useCallback((e, lav) => {
    e.preventDefault(); e.stopPropagation();
    const startX = e.clientX;
    const origDurata = Number(lav.durata_giorni);
    const onMove = (ev) => {
      const newDurata = Math.max(1, origDurata+Math.round((ev.clientX-startX)/dayW));
      setLavorazioni(prev=>prev.map(l=>l.id===lav.id?{...l,durata_giorni:newDurata,data_fine:toISO(addDays(parseDate(l.data_inizio),newDurata-1))}:l));
    };
    const onUp = async (ev) => {
      document.removeEventListener("pointermove",onMove);
      document.removeEventListener("pointerup",onUp);
      const newDurata = Math.max(1, origDurata+Math.round((ev.clientX-startX)/dayW));
      const newEnd = toISO(addDays(parseDate(lav.data_inizio), newDurata-1));
      await supabase.from("lavorazioni_gantt").update({durata_giorni:newDurata, data_fine:newEnd}).eq("id", lav.id);

      // Ricalcola dipendenti
      const updatedLav = {...lav, durata_giorni:newDurata, data_fine:newEnd};
      const allLav = lavorazioni.map(l => l.id===lav.id ? updatedLav : l);
      const updates = ricalcolaDipendenti(lav.id, allLav);
      if (Object.keys(updates).length > 0) {
        setLavorazioni(prev => prev.map(l => updates[l.id] ? {...l,...updates[l.id]} : l));
        await Promise.all(Object.values(updates).map(u =>
          supabase.from("lavorazioni_gantt").update({data_inizio:u.data_inizio, data_fine:u.data_fine}).eq("id", u.id)
        ));
      }
      loadData(Object.keys(updates));
    };
    document.addEventListener("pointermove",onMove);
    document.addEventListener("pointerup",onUp);
  }, [dayW, loadData]);

  const inputSt = {padding:'2px 4px', border:'none', background:'transparent', color:T.ink, fontSize:10, fontFamily:"var(--font-label)", outline:'none', width:'100%', boxSizing:'border-box'};

  if (loading) return (
    <div style={{display:'flex',alignItems:'center',justifyContent:'center',height:200,fontFamily:"var(--font-label)",fontSize:11,color:T.muted}}>Caricamento...</div>
  );

  const totalH = Math.max(newRowTop + ROW_H, window.innerHeight);

  // ── CORPO CHART (condiviso desktop + mobile) ──────────────────────
  const chartBody = (
    <div style={{width:totalW,minWidth:'100%',position:'relative'}}>

      {/* Header temporale sticky */}
      <div style={{height:HDR_H,position:'sticky',top:0,zIndex:10,background:T.bg,borderBottom:`0.5px solid ${T.border}`}}>
        {/* Mesi */}
        <div style={{height:26,display:'flex',borderBottom:`0.5px solid ${T.border}`}}>
          {timeHeaders.months.map((m,i)=>{
            const [year,month]=m.label.split('-');
            const label=new Date(Number(year),Number(month),1).toLocaleDateString('it-IT',{month:'long',year:'numeric'});
            return (
              <div key={i} style={{width:m.width,flexShrink:0,padding:'0 8px',display:'flex',alignItems:'center',borderRight:`0.5px solid ${T.border}`,overflow:'hidden',background:T.bg}}>
                <span style={{fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.1em',textTransform:'uppercase',color:T.ink,whiteSpace:'nowrap'}}>{label}</span>
              </div>
            );
          })}
        </div>
        {/* Numero settimana (ISO) */}
        <div style={{height:20,display:'flex',borderBottom:`0.5px solid ${T.border}`}}>
          {timeHeaders.weeks.map((w,i)=>(
            <div key={i} title={`Settimana ${w.num}`} style={{width:w.width,flexShrink:0,display:'flex',alignItems:'center',justifyContent:'center',borderRight:`0.5px solid ${T.border}`,overflow:'hidden',background:T.bg}}>
              {w.width>=18 && (
                <span style={{fontFamily:"var(--font-label)",fontSize:9,fontWeight:600,letterSpacing:'0.04em',color:T.ink,whiteSpace:'nowrap'}}>
                  {w.width>=40?`SETT. ${w.num}`:w.num}
                </span>
              )}
            </div>
          ))}
        </div>
        {/* Settimane */}
        <div style={{height:26,display:'flex'}}>
          {viewMode==='week' ? timeHeaders.weeks.map((w,i)=>(
            <div key={i} style={{width:w.width,flexShrink:0,padding:'0 6px',display:'flex',alignItems:'center',borderRight:`0.5px solid ${T.border}`,overflow:'hidden',background:T.bg}}>
              <span style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted,whiteSpace:'nowrap'}}>
                {w.date?w.date.toLocaleDateString('it-IT',{day:'numeric',month:'short'}):''}
              </span>
            </div>
          )) : Array.from({length:Math.ceil(totalDays/5)},(_,i)=>{
            const d=addDays(startDate,i*5);
            return (
              <div key={i} style={{width:dayW*5,flexShrink:0,padding:'0 4px',display:'flex',alignItems:'center',borderRight:`0.5px solid ${T.border}`,background:T.bg}}>
                <span style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted}}>{d.getDate()}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Grid corpo */}
      <div style={{position:'relative',height:totalH}}>

        {/* ── SFONDO COLORATO — tutto il calendario ── */}
        {Array.from({length:totalDays},(_,i)=>{
          const d = addDays(startDate, i);
          const isWeekend = d.getDay()===0||d.getDay()===6;
          const isMonday  = d.getDay()===1;
          const weekNum   = Math.floor(i/7);
          const isOdd     = weekNum%2===1;
          const isToday   = toISO(d)===toISO(new Date());
          return (
            <div key={i} style={{
              position:'absolute', left:i*dayW, top:0, width:dayW, height:totalH,
              background: isToday
                ? 'rgba(19,49,92,0.10)'
                : isWeekend
                ? T.border
                : isOdd
                ? 'rgba(19,49,92,0.03)'
                : `${T.bg}80`,
              borderRight:`0.5px solid ${isMonday?T.borderMd:T.border}`,
              pointerEvents:'none',
            }}/>
          );
        })}

        {/* Linea oggi */}
        <div style={{position:'absolute',left:todayX,top:0,width:2,height:totalH,background:T.navy,opacity:0.8,pointerEvents:'none',zIndex:5}}/>

        {/* Linee orizzontali righe */}
        {lavorazioni.map((_,i)=>(
          <div key={i} style={{position:'absolute',left:0,top:getRowTop(i),right:0,height:getRowH(i),borderBottom:`0.5px solid ${T.border}`,background:i%2===0?'transparent':'rgba(14,14,13,0.01)',pointerEvents:'none'}}/>
        ))}
        <div style={{position:'absolute',left:0,top:newRowTop,right:0,height:ROW_H,borderBottom:`0.5px solid ${T.border}`,pointerEvents:'none'}}/>

        {/* SVG dipendenze */}
        <svg style={{position:'absolute',top:0,left:0,width:totalW,height:totalH,pointerEvents:'none',overflow:'visible',zIndex:3}}>
          <defs>
            <marker id="arr" markerWidth="6" markerHeight="6" refX="6" refY="3" orient="auto">
              <path d="M0,0 L6,3 L0,6 Z" fill={T.muted}/>
            </marker>
          </defs>
          {lavorazioni.filter(l=>l.dipendenza_id).map((lav)=>{
            const dep=lavorazioni.find(d=>d.id===lav.dipendenza_id);
            if (!dep||!dep.data_inizio||!lav.data_inizio) return null;
            const di=lavorazioni.indexOf(dep); const li=lavorazioni.indexOf(lav);
            const x1=dateToX(dep.data_inizio)+Number(dep.durata_giorni||1)*dayW;
            const y1=getRowTop(di)+getRowH(di)/2;
            const x2=dateToX(lav.data_inizio);
            const y2=getRowTop(li)+getRowH(li)/2;
            return (
              <path key={lav.id} d={`M${x1} ${y1} C${x1+30} ${y1} ${x2-30} ${y2} ${x2} ${y2}`}
                fill="none" stroke={T.muted} strokeWidth={1.5} strokeDasharray="4,3" markerEnd="url(#arr)"/>
            );
          })}
        </svg>

        {/* Barre lavorazioni */}
        {lavorazioni.map((lav,i)=>{
          const rH  = getRowH(i);
          const rTop = getRowTop(i);
          if (!lav.data_inizio) return (
            <div key={lav.id} style={{position:'absolute',top:rTop,left:0,right:0,height:rH}}/>
          );
          const barX  = dateToX(lav.data_inizio);
          const barW  = Math.max(Number(lav.durata_giorni||1)*dayW, 8);
          const pct   = Number(lav.percentuale_completamento)||0;
          const color = lavColor(lav, impresaColorMap, T.navy);
          return (
            <div key={lav.id} style={{position:'absolute',top:rTop,left:0,right:0,height:rH,zIndex:4}}>
              <div
                onPointerDown={e=>onBarMouseDown(e,lav)}
                onPointerEnter={e=>{ if(e.pointerType==='mouse') setBarTip({id:lav.id,x:e.clientX,y:e.clientY}); }}
                onPointerMove={e=>{ if(e.pointerType==='mouse') placeTip(e.clientX,e.clientY); }}
                onPointerLeave={e=>{ if(e.pointerType==='mouse') setBarTip(t=>t&&t.id===lav.id&&!t.pinned?null:t); }}
                style={{
                  position:'absolute', left:barX, top:rH*0.18, height:rH*0.64,
                  width:barW, background:color, cursor:'grab', borderRadius:4,
                  overflow:'hidden', userSelect:'none', touchAction:'none',
                  boxShadow:'0 2px 6px rgba(0,0,0,0.18)',
                }}
              >
                {/* Progress */}
                <div style={{position:'absolute',left:0,top:0,height:'100%',width:`${pct}%`,background:'rgba(255,255,255,0.3)',pointerEvents:'none'}}/>
                {/* Date sotto la barra */}
                <div style={{position:'absolute',top:'100%',left:0,marginTop:2,fontFamily:"var(--font-label)",fontSize:10,color:T.muted,whiteSpace:'nowrap',pointerEvents:'none'}}>
                  {fmtDate(lav.data_inizio)} → {fmtDate(lav.data_fine)}
                </div>
                {/* Resize handle */}
                <div onPointerDown={e=>onResizeMouseDown(e,lav)} style={{position:'absolute',right:0,top:0,width:isMobile?16:8,height:'100%',cursor:'ew-resize',background:'rgba(0,0,0,0.15)',zIndex:6,touchAction:'none'}}/>
              </div>
            </div>
          );
        })}

        {/* Tooltip barra: che voce è */}
        {barTip && (()=>{
          const lav = lavorazioni.find(l=>l.id===barTip.id);
          if (!lav) return null;
          const color = lavColor(lav, impresaColorMap, T.navy);
          const pct = Number(lav.percentuale_completamento)||0;
          return (
            <BodyPortal>
              <div ref={tipRef} className="asm-menu asm-menu-t" style={{position:'fixed',...tipPos(barTip.x,barTip.y),zIndex:3000,width:'max-content',maxWidth:260,pointerEvents:'none',
                background:T.glassBg,border:`0.5px solid ${T.borderMd}`,borderRadius:10,boxShadow:'0 8px 24px rgba(0,0,0,0.18)',padding:'9px 11px',fontFamily:"var(--font-ui)"}}>
                <div style={{display:'flex',gap:7,alignItems:'flex-start'}}>
                  <span style={{width:8,height:8,borderRadius:'50%',background:color,flexShrink:0,marginTop:5}}/>
                  <span style={{fontSize:13,fontWeight:600,color:T.ink,lineHeight:1.35,whiteSpace:'normal',overflowWrap:'anywhere'}}>{lav.descrizione||'—'}</span>
                </div>
                <div style={{marginTop:4,paddingLeft:15,fontFamily:"var(--font-label)",fontSize:10,color:T.muted,lineHeight:1.5}}>
                  {lav.operatore&&<div>{lav.operatore}</div>}
                  <div>{fmtDate(lav.data_inizio)} → {fmtDate(lav.data_fine)} · {lav.durata_giorni} gg{pct?` · ${pct}%`:''}</div>
                </div>
              </div>
            </BodyPortal>
          );
        })()}

        {/* Riga nuova — preview barra */}
        <div style={{position:'absolute',top:newRowTop,left:0,right:0,height:ROW_H,background:`${T.navyLight}cc`}}>
          {newRow.data_inizio&&(
            <div style={{position:'absolute',left:dateToX(newRow.data_inizio),top:ROW_H*0.18,height:ROW_H*0.64,width:Math.max(Number(newRow.durata_giorni||7)*dayW,8),background:T.navy,opacity:0.25,borderRadius:4}}/>
          )}
        </div>

      </div>
    </div>
  );

  // ══════════════════════════════════════════════════════════════════
  // LAYOUT MOBILE — toolbar compatta + toggle Grafico / Tabella
  // ══════════════════════════════════════════════════════════════════
  if (isMobile) {
    const NAME_W = 132;
    const mBtn = {background:'none',border:`0.5px solid ${T.borderMd}`,borderRadius:T.radiusSm,cursor:'pointer',color:T.muted,padding:'7px 12px',fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.06em',textTransform:'uppercase',minHeight:36,whiteSpace:'nowrap'};
    const mLabel = {fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.12em',textTransform:'uppercase',color:T.muted,marginBottom:4,display:'block'};
    const mInput = {width:'100%',boxSizing:'border-box',padding:'9px 10px',border:`1px solid ${T.border}`,borderRadius:8,background:T.surface2,color:T.ink,fontSize:13,fontFamily:"var(--font-label)",outline:'none'};
    const impresaOptions = Object.keys(impresaColorMap);

    return (
      <div style={{display:'flex',flexDirection:'column',gap:12}}>

        {/* Toolbar */}
        <div style={{background:T.surface,border:`1px solid ${T.border}`,borderRadius:T.radius,boxShadow:T.shadow,padding:'10px 12px',display:'flex',flexDirection:'column',gap:10}}>
          <div style={{display:'flex',alignItems:'center',gap:10}}>
            <button onClick={onBack} style={mBtn}>←</button>
            <div style={{flex:1,minWidth:0}}>
              <div style={{fontSize:15,fontWeight:600,color:T.ink,letterSpacing:'-0.02em',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{project.name}</div>
              <div style={{display:'flex',gap:8,marginTop:2,flexWrap:'wrap'}}>
                {version&&<span style={{fontFamily:"var(--font-label)",fontSize:10,color:T.navy}}>{version.name}</span>}
                {project.client&&<span style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted}}>{project.client}</span>}
              </div>
            </div>
          </div>
          <div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'}}>
            <button onClick={()=>setOnlyChart(p=>!p)} style={{...mBtn,background:onlyChart?T.navy:'transparent',border:`0.5px solid ${onlyChart?T.navy:T.borderMd}`,color:onlyChart?T.bg:T.muted}}>
              {onlyChart ? '⊞ Tabella' : '▦ Grafico'}
            </button>
            <SlidingTabs
              tabs={[{ key:"week", label:"Sett." }, { key:"month", label:"Mesi" }]}
              active={viewMode}
              onChange={setViewMode}
            />
            <button onClick={()=>exportExcel(lavorazioni,project.name)} style={mBtn}>Excel</button>
            <button onClick={()=>setPdfFrom(ganttFirstDate(lavorazioni))} style={mBtn}>PDF</button>
            <button onClick={()=>setShowRegistro(true)} style={{...mBtn,color:T.navy}}>Registro voci</button>
          </div>
        </div>
        {registroModal}
        {pdfModal}

        {onlyChart ? (
          /* ── VISTA GRAFICO — colonna nomi sticky + chart scrollabile ── */
          <div style={{display:'flex',border:`1px solid ${T.border}`,borderRadius:T.radiusSm,background:T.surface,height:'70vh',minHeight:360,overflow:'hidden'}}>
            {/* Colonna nomi (sincronizzata) */}
            <div ref={leftRef} className="no-scrollbar" onScroll={e=>syncScroll(e.currentTarget, chartRef.current)} style={{width:NAME_W,flexShrink:0,overflowY:'auto',overflowX:'hidden',borderRight:`0.5px solid ${T.border}`,position:'relative',overscrollBehavior:'contain'}}>
              <div style={{height:HDR_H,position:'sticky',top:0,zIndex:11,background:T.bg,borderBottom:`0.5px solid ${T.border}`,display:'flex',alignItems:'flex-end',padding:'0 8px 6px',boxSizing:'border-box'}}>
                <span style={{fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.12em',textTransform:'uppercase',color:T.muted}}>Lavorazione</span>
              </div>
              {lavorazioni.map((lav,i)=>{
                const color = lavColor(lav, impresaColorMap, T.navy);
                return (
                  <div key={lav.id} ref={el => { rowDivsRef.current[i] = el; }}
                    style={{minHeight:ROW_H,display:'flex',alignItems:'center',gap:6,padding:'6px 8px',borderBottom:`0.5px solid ${T.border}`,background:i%2===0?T.surface:T.surface2,boxSizing:'border-box'}}>
                    <span style={{width:7,height:7,borderRadius:'50%',background:color,flexShrink:0}}/>
                    <span style={{fontSize:11,fontWeight:600,color:T.ink,lineHeight:1.3,whiteSpace:'normal',overflowWrap:'anywhere',fontFamily:"var(--font-ui)"}}>{lav.descrizione||'—'}</span>
                  </div>
                );
              })}
              <div style={{height:ROW_H,borderBottom:`0.5px solid ${T.border}`,background:T.navyLight}}/>
              <div style={{height:Math.max(0,totalH-newRowTop-ROW_H)+8}}/>
            </div>
            {/* Chart */}
            <div ref={chartRef}
              onScroll={e=>syncScroll(e.currentTarget, leftRef.current)}
              style={{flex:1,minWidth:0,overflowX:'auto',overflowY:'auto',position:'relative'}}>
              {chartBody}
            </div>
          </div>
        ) : (
          /* ── VISTA TABELLA — card editabili ── */
          <div style={{display:'flex',flexDirection:'column',gap:10}}>
            {lavorazioni.map((lav,i)=>{
              const color = lavColor(lav, impresaColorMap, T.navy);
              return (
                <div key={lav.id} style={{background:T.surface,border:`1px solid ${T.border}`,borderRadius:T.radius,boxShadow:T.shadow,padding:12,display:'flex',flexDirection:'column',gap:10}}>
                  {/* Riga titolo */}
                  <div style={{display:'flex',alignItems:'flex-start',gap:8}}>
                    <span style={{width:10,height:10,borderRadius:'50%',background:color,flexShrink:0,marginTop:6}}/>
                    <textarea
                      ref={el=>{ if(el){ el.style.height='auto'; el.style.height=el.scrollHeight+'px'; } }}
                      value={lav.descrizione||''}
                      onChange={e=>{ e.target.style.height='auto'; e.target.style.height=e.target.scrollHeight+'px'; setLavorazioni(p=>p.map(l=>l.id===lav.id?{...l,descrizione:e.target.value}:l)); }}
                      onBlur={e=>handleInlineEdit(lav,'descrizione',e.target.value)}
                      rows={1}
                      placeholder="Descrizione..."
                      style={{flex:1,minWidth:0,border:'none',background:'transparent',color:T.ink,fontSize:15,fontWeight:600,fontFamily:"var(--font-ui)",resize:'none',overflow:'hidden',outline:'none',lineHeight:1.35,padding:0}}/>
                    <div style={{display:'flex',flexDirection:'column',gap:2,flexShrink:0}}>
                      <button onClick={()=>moveRow(i,-1)} disabled={i===0} style={{background:'none',border:`0.5px solid ${T.border}`,borderRadius:6,cursor:'pointer',color:T.muted,width:30,height:26,fontSize:12,opacity:i===0?0.3:1}}>↑</button>
                      <button onClick={()=>moveRow(i,1)} disabled={i===lavorazioni.length-1} style={{background:'none',border:`0.5px solid ${T.border}`,borderRadius:6,cursor:'pointer',color:T.muted,width:30,height:26,fontSize:12,opacity:i===lavorazioni.length-1?0.3:1}}>↓</button>
                    </div>
                    <button onClick={()=>handleDelete(lav.id)} style={{background:'none',border:`0.5px solid ${T.border}`,borderRadius:6,cursor:'pointer',color:T.red,width:30,height:30,fontSize:18,lineHeight:1,flexShrink:0}}>×</button>
                  </div>
                  {/* Campi */}
                  <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8}}>
                    <div style={{position:'relative'}}>
                      <label style={mLabel}>Impresa</label>
                      <input value={lav.operatore||''}
                        onChange={e=>{setLavorazioni(p=>p.map(l=>l.id===lav.id?{...l,operatore:e.target.value}:l));setImpresaSuggest({rowId:lav.id});}}
                        onFocus={()=>setImpresaSuggest({rowId:lav.id})}
                        onBlur={e=>{handleInlineEdit(lav,'operatore',e.target.value);setTimeout(()=>setImpresaSuggest(null),150);}}
                        placeholder="—" style={mInput}/>
                      {impresaSuggest?.rowId===lav.id && impresaOptions.filter(o=>!lav.operatore||o.toLowerCase().includes(lav.operatore.toLowerCase())).length>0 && (
                        <div className="asm-menu asm-menu-t" style={{position:'absolute',top:'100%',left:0,right:0,zIndex:1000,marginTop:2,background:T.surface,border:`0.5px solid ${T.borderMd}`,borderRadius:8,boxShadow:'0 4px 12px rgba(0,0,0,0.12)',maxHeight:160,overflowY:'auto'}}>
                          {impresaOptions.filter(o=>!lav.operatore||o.toLowerCase().includes(lav.operatore.toLowerCase())).map(opt=>(
                            <div key={opt} onMouseDown={()=>{handleInlineEdit(lav,'operatore',opt);setImpresaSuggest(null);}}
                              style={{padding:'9px 10px',cursor:'pointer',color:T.ink,fontFamily:"var(--font-label)",fontSize:12,display:'flex',alignItems:'center',gap:8}}>
                              <span style={{width:8,height:8,borderRadius:'50%',background:impresaColorMap[opt]||T.navy,flexShrink:0}}/>
                              {opt}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div>
                      <label style={mLabel}>Dipende da</label>
                      <select value={lav.dipendenza_id||''}
                        onChange={e=>handleInlineEdit(lav,'dipendenza_id',e.target.value||null)}
                        style={{...mInput,cursor:'pointer'}}>
                        <option value=''>—</option>
                        {lavorazioni.filter(l=>l.id!==lav.id).map(l=>(
                          <option key={l.id} value={l.id}>{l.descrizione||'—'}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label style={mLabel}>Inizio</label>
                      <input type="date" value={lav.data_inizio||''}
                        onChange={e=>handleInlineEdit(lav,'data_inizio',e.target.value)} style={mInput}/>
                    </div>
                    <div>
                      <label style={mLabel}>Fine</label>
                      <input type="date" value={lav.data_fine||''}
                        onChange={e=>handleInlineEdit(lav,'data_fine',e.target.value)} style={mInput}/>
                    </div>
                    <div>
                      <label style={mLabel}>Durata (gg)</label>
                      <input type="number" min={1} value={lav.durata_giorni||''}
                        onChange={e=>setLavorazioni(p=>p.map(l=>l.id===lav.id?{...l,durata_giorni:e.target.value}:l))}
                        onBlur={e=>handleInlineEdit(lav,'durata_giorni',e.target.value)} style={mInput}/>
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Card nuova lavorazione */}
            <div style={{background:T.navyLight,border:`1px dashed ${T.borderMd}`,borderRadius:T.radius,padding:12,display:'flex',flexDirection:'column',gap:10}}>
              <div style={{display:'flex',alignItems:'center',gap:8,position:'relative'}}>
                <span style={{width:10,height:10,borderRadius:'50%',background:T.muted,flexShrink:0}}/>
                <input value={newRow.descrizione}
                  onChange={e=>{setNewRow(p=>({...p,descrizione:e.target.value}));setVoceSuggest(true);}}
                  onFocus={()=>setVoceSuggest(true)}
                  onBlur={()=>setTimeout(()=>setVoceSuggest(false),150)}
                  placeholder="+ Nuova lavorazione..."
                  style={{flex:1,minWidth:0,border:'none',background:'transparent',color:T.ink,fontSize:15,fontWeight:600,fontFamily:"var(--font-ui)",outline:'none',padding:0}}/>
                {voceSuggest && voceOptions.length>0 && (
                  <div className="asm-menu asm-menu-t" style={{position:'absolute',top:'100%',left:0,right:0,zIndex:1000,marginTop:2,background:T.glassBg,border:`0.5px solid ${T.borderMd}`,borderRadius:8,boxShadow:'0 4px 12px rgba(0,0,0,0.12)',minWidth:220,maxHeight:220,overflowY:'auto'}}>
                    <div style={{padding:'6px 10px 2px',fontFamily:"var(--font-label)",fontSize:9,letterSpacing:'0.12em',textTransform:'uppercase',color:T.muted}}>Dal registro</div>
                    {voceOptions.map(v=>(
                      <div key={v.id} onMouseDown={e=>{e.preventDefault();pickVoce(v);}}
                        style={{padding:'10px 12px',cursor:'pointer',color:T.ink,fontFamily:"var(--font-ui)",fontSize:13,display:'flex',justifyContent:'space-between',gap:8}}
                        onMouseEnter={e=>e.currentTarget.style.background=T.surface2}
                        onMouseLeave={e=>e.currentTarget.style.background='none'}>
                        <span style={{fontWeight:600,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{v.descrizione}</span>
                        <span style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted,whiteSpace:'nowrap'}}>{[v.operatore,`${v.durata_giorni||7} gg`].filter(Boolean).join(' · ')}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:8}}>
                <div style={{position:'relative'}}>
                  <label style={mLabel}>Impresa</label>
                  <input value={newRow.operatore}
                    onChange={e=>{updateNewRow('operatore',e.target.value);setImpresaSuggest({rowId:'new'});}}
                    onFocus={()=>setImpresaSuggest({rowId:'new'})}
                    onBlur={()=>setTimeout(()=>setImpresaSuggest(null),150)}
                    placeholder="—" style={mInput}/>
                  {impresaSuggest?.rowId==='new' && impresaOptions.filter(o=>!newRow.operatore||o.toLowerCase().includes(newRow.operatore.toLowerCase())).length>0 && (
                    <div className="asm-menu asm-menu-t" style={{position:'absolute',top:'100%',left:0,right:0,zIndex:1000,marginTop:2,background:T.surface,border:`0.5px solid ${T.borderMd}`,borderRadius:8,boxShadow:'0 4px 12px rgba(0,0,0,0.12)',maxHeight:160,overflowY:'auto'}}>
                      {impresaOptions.filter(o=>!newRow.operatore||o.toLowerCase().includes(newRow.operatore.toLowerCase())).map(opt=>(
                        <div key={opt} onMouseDown={()=>{updateNewRow('operatore',opt);setImpresaSuggest(null);}}
                          style={{padding:'9px 10px',cursor:'pointer',color:T.ink,fontFamily:"var(--font-label)",fontSize:12,display:'flex',alignItems:'center',gap:8}}>
                          <span style={{width:8,height:8,borderRadius:'50%',background:impresaColorMap[opt]||T.navy,flexShrink:0}}/>
                          {opt}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <label style={mLabel}>Dipende da</label>
                  <select value={newRow.dipendenza_id}
                    onChange={e=>updateNewRow('dipendenza_id',e.target.value)}
                    style={{...mInput,cursor:'pointer'}}>
                    <option value=''>—</option>
                    {lavorazioni.map(l=>(
                      <option key={l.id} value={l.id}>{l.descrizione||'—'}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={mLabel}>Inizio</label>
                  <input type="date" value={newRow.data_inizio}
                    onChange={e=>updateNewRow('data_inizio',e.target.value)} style={mInput}/>
                </div>
                <div>
                  <label style={mLabel}>Fine</label>
                  <input type="date" value={newRow.data_fine}
                    onChange={e=>updateNewRow('data_fine',e.target.value)} style={mInput}/>
                </div>
                <div>
                  <label style={mLabel}>Durata (gg)</label>
                  <input type="number" min={1} value={newRow.durata_giorni}
                    onChange={e=>updateNewRow('durata_giorni',e.target.value)} style={mInput}/>
                </div>
              </div>
              <button onClick={handleSaveNew} disabled={savingNew||!newRow.descrizione.trim()}
                style={{background:T.navy,border:'none',cursor:'pointer',color:T.bg,padding:'11px',borderRadius:8,fontFamily:"var(--font-label)",fontSize:11,letterSpacing:'0.08em',textTransform:'uppercase',opacity:savingNew||!newRow.descrizione.trim()?0.4:1}}>
                <ProgressLabel busy={savingNew}>+ Aggiungi lavorazione</ProgressLabel>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div style={{display:'flex',flexDirection:'column',gap:0,height:'calc(100vh - 120px)'}}>
      {registroModal}
      {pdfModal}

      {/* Toolbar */}
      <div style={{background:T.surface,border:`1px solid ${T.border}`,borderRadius: T.radius, backdropFilter: T.blurSm, WebkitBackdropFilter: T.blurSm, boxShadow: T.shadow, padding:'10px 16px',display:'flex',alignItems:'center',justifyContent:'space-between',flexShrink:0}}>
        <div style={{display:'flex',alignItems:'center',gap:12}}>
          <button onClick={onBack} style={{background:'none',border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm,cursor:'pointer',color:T.muted,padding:'5px 12px',fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.08em',textTransform:'uppercase'}}>← Versioni</button>
          <div style={{fontSize:16,fontWeight:600,color:T.ink,letterSpacing:'-0.02em'}}>{project.name}</div>
          {version&&<div style={{fontFamily:"var(--font-label)",fontSize:10,color:T.navy,border:`0.5px solid ${T.navy}`, borderRadius: T.radiusSm,padding:'2px 8px'}}>{version.name}</div>}
          {project.client&&<div style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted}}>{project.client}</div>}
        </div>
        <div style={{display:'flex',alignItems:'center',gap:8}}>
          {/* Registro voci */}
          <button onClick={()=>setShowRegistro(true)} style={{background:'none',border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm,cursor:'pointer',color:T.navy,padding:'5px 12px',fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.08em',textTransform:'uppercase'}}>
            Registro voci
          </button>
          {/* Export */}
          <button onClick={()=>exportExcel(lavorazioni,project.name)} style={{background:'none',border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm,cursor:'pointer',color:T.muted,padding:'5px 12px',fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.08em',textTransform:'uppercase'}}>
            Excel
          </button>
          <button onClick={()=>setPdfFrom(ganttFirstDate(lavorazioni))} style={{background:'none',border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm,cursor:'pointer',color:T.muted,padding:'5px 12px',fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.08em',textTransform:'uppercase'}}>
            PDF
          </button>
          {/* Solo grafico */}
          <button onClick={()=>setOnlyChart(p=>!p)} style={{background:onlyChart?T.navy:'transparent',border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm,color:onlyChart?T.bg:T.muted,padding:'6px 14px',cursor:'pointer',fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.08em',textTransform:'uppercase'}}>
            {onlyChart ? '⊞ Tabella' : '▦ Solo grafico'}
          </button>
          {/* Vista */}
          <SlidingTabs
            tabs={[{ key:"week", label:"Settimane" }, { key:"month", label:"Mesi" }]}
            active={viewMode}
            onChange={setViewMode}
          />
        </div>
      </div>

      {/* Body */}
      <div style={{flex:1,display:'flex',overflow:'hidden',border:`1px solid ${T.border}`, borderRadius: T.radiusSm,borderTop:'none',background:T.surface}}>

        {/* LEFT */}
        {!onlyChart && (
        <div style={{width:LEFT_W,flexShrink:0,borderRight:`0.5px solid ${T.border}`,display:'flex',flexDirection:'column'}}>
          {/* Header colonne */}
          <div style={{height:HDR_H,borderBottom:`0.5px solid ${T.border}`,display:'grid',gridTemplateColumns:`${COL.drag}px ${COL.attivita}px ${COL.impresa}px ${COL.dipende}px ${COL.inizio}px ${COL.fine}px ${COL.durata}px ${COL.del}px`,background:T.bg,flexShrink:0}}>
            {['','Attività','Impresa','Dipende da','Inizio','Fine','Durata',''].map((h,i)=>(
              <div key={i} style={{padding:'0 10px',display:'flex',alignItems:'center',fontFamily:"var(--font-label)",fontSize:10,letterSpacing:'0.2em',textTransform:'uppercase',color:T.muted,borderRight:i<7?`0.5px solid ${T.border}`:'none'}}>{h}</div>
            ))}
          </div>
          {/* Righe */}
          <div ref={leftRef} className="no-scrollbar" onScroll={e=>syncScroll(e.currentTarget, chartRef.current)} style={{flex:1,overflowY:'auto',overflowX:'hidden',position:'relative',overscrollBehavior:'contain'}}>
            {/* Linea di inserimento durante il drag */}
            {rowDragState && (
              <div style={{position:'absolute',left:0,right:0,top:(rowDragState.dragOverIdx < lavorazioni.length ? getRowTop(rowDragState.dragOverIdx) : newRowTop)-1,height:2,background:T.navy,zIndex:20,pointerEvents:'none',borderRadius:1}}/>
            )}
            {lavorazioni.map((lav,i)=>{
              const color = lavColor(lav, impresaColorMap, T.navy);
              const isDragging = rowDragState?.groupIds?.has(lav.id);
              return (
                <div key={lav.id}
                  ref={el => { rowDivsRef.current[i] = el; }}
                  style={{minHeight:ROW_H,display:'grid',gridTemplateColumns:`${COL.drag}px ${COL.attivita}px ${COL.impresa}px ${COL.dipende}px ${COL.inizio}px ${COL.fine}px ${COL.durata}px ${COL.del}px`,borderBottom:`0.5px solid ${T.border}`,background:i%2===0?T.surface:T.surface2,opacity:isDragging?0.35:1,transition:'opacity 0.1s'}}>
                  {/* Drag handle */}
                  <div onPointerDown={e=>onRowDragStart(e,lav,i)} style={{display:'flex',alignItems:'center',justifyContent:'center',cursor:'grab',borderRight:`0.5px solid ${T.border}`,color:T.muted,fontSize:11,userSelect:'none',flexShrink:0,touchAction:'none'}}>⠿</div>
                  {/* Nome — textarea auto-height */}
                  <div style={{padding:'4px 8px',display:'flex',alignItems:'flex-start',gap:6,borderRight:`0.5px solid ${T.border}`}}>
                    <div style={{width:8,height:8,borderRadius:'50%',background:color,flexShrink:0,marginTop:5}}/>
                    <textarea className="desc-ta"
                      value={lav.descrizione||''}
                      onChange={e=>{
                        e.target.style.height='0';
                        e.target.style.height=e.target.scrollHeight+'px';
                        setLavorazioni(p=>p.map(l=>l.id===lav.id?{...l,descrizione:e.target.value}:l));
                      }}
                      onBlur={e=>handleInlineEdit(lav,'descrizione',e.target.value)}
                      onKeyDown={e=>{ if(e.key==='Enter'){e.preventDefault();e.target.blur();} }}
                      rows={1}
                      style={{...inputSt,fontWeight:600,fontSize:12,fontFamily:"var(--font-ui)",resize:'none',overflow:'hidden',lineHeight:'1.4',padding:'0',height:'auto'}}/>
                  </div>
                  {/* Impresa — autocomplete custom */}
                  <div style={{padding:'0 6px',display:'flex',alignItems:'center',borderRight:`0.5px solid ${T.border}`,position:'relative'}}>
                    <input value={lav.operatore||''}
                      onChange={e=>{setLavorazioni(p=>p.map(l=>l.id===lav.id?{...l,operatore:e.target.value}:l));setImpresaSuggest({rowId:lav.id});}}
                      onFocus={()=>setImpresaSuggest({rowId:lav.id})}
                      onBlur={e=>{handleInlineEdit(lav,'operatore',e.target.value);setTimeout(()=>setImpresaSuggest(null),150);}}
                      onKeyDown={e=>{ if(e.key==='Enter') e.target.blur(); }}
                      style={{...inputSt,fontSize:10}}/>
                    {impresaSuggest?.rowId===lav.id && Object.keys(impresaColorMap).filter(o=>!lav.operatore||o.toLowerCase().includes(lav.operatore.toLowerCase())).length>0 && (
                      <div className="asm-menu asm-menu-tl" style={{position:'absolute',top:'100%',left:0,zIndex:1000,background:T.surface,border:`0.5px solid ${T.borderMd}`,borderRadius: T.radius, backdropFilter: T.blurSm, WebkitBackdropFilter: T.blurSm, boxShadow:'0 4px 12px rgba(0,0,0,0.12)',minWidth:130,maxHeight:160,overflowY:'auto'}}>
                        {Object.keys(impresaColorMap).filter(o=>!lav.operatore||o.toLowerCase().includes(lav.operatore.toLowerCase())).map(opt=>(
                          <div key={opt} onMouseDown={()=>{handleInlineEdit(lav,'operatore',opt);setImpresaSuggest(null);}}
                            style={{padding:'7px 10px',cursor:'pointer',color:T.ink,fontFamily:"var(--font-label)",fontSize:10,display:'flex',alignItems:'center',gap:8}}
                            onMouseEnter={e=>e.currentTarget.style.background=T.surface2}
                            onMouseLeave={e=>e.currentTarget.style.background='none'}>
                            <span style={{width:7,height:7,borderRadius:'50%',background:impresaColorMap[opt]||T.navy,flexShrink:0,display:'inline-block'}}/>
                            {opt}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  {/* Dipende da */}
                  <div style={{padding:'0 6px',display:'flex',alignItems:'center',borderRight:`0.5px solid ${T.border}`}}>
                    <select value={lav.dipendenza_id||''}
                      onChange={e=>handleInlineEdit(lav,'dipendenza_id',e.target.value||null)}
                      style={{...inputSt,fontSize:10,cursor:'pointer'}}>
                      <option value=''>—</option>
                      {lavorazioni.filter(l=>l.id!==lav.id).map(l=>(
                        <option key={l.id} value={l.id}>{l.descrizione||'—'}</option>
                      ))}
                    </select>
                  </div>
                  {/* Data inizio */}
                  <div style={{padding:'0 4px',display:'flex',alignItems:'center',borderRight:`0.5px solid ${T.border}`}}>
                    <input type="date" value={lav.data_inizio||''}
                      onChange={e=>handleInlineEdit(lav,'data_inizio',e.target.value)}
                      style={{...inputSt,fontSize:10,padding:'2px 4px'}}/>
                  </div>
                  {/* Data fine */}
                  <div style={{padding:'0 4px',display:'flex',alignItems:'center',borderRight:`0.5px solid ${T.border}`}}>
                    <input type="date" value={lav.data_fine||''}
                      onChange={e=>handleInlineEdit(lav,'data_fine',e.target.value)}
                      style={{...inputSt,fontSize:10,padding:'2px 4px'}}/>
                  </div>
                  {/* Durata */}
                  <div style={{padding:'0 6px',display:'flex',alignItems:'center',borderRight:`0.5px solid ${T.border}`}}>
                    <input type="number" min={1} value={lav.durata_giorni||''}
                      onChange={e=>setLavorazioni(p=>p.map(l=>l.id===lav.id?{...l,durata_giorni:e.target.value}:l))}
                      onBlur={e=>handleInlineEdit(lav,'durata_giorni',e.target.value)}
                      onKeyDown={e=>{ if(e.key==='Enter') e.target.blur(); }}
                      style={{...inputSt,width:'100%'}}/>
                  </div>
                  {/* Elimina */}
                  <div style={{display:'flex',alignItems:'center',justifyContent:'center'}}>
                    <button onClick={()=>handleDelete(lav.id)} style={{background:'none',border:'none',cursor:'pointer',color:T.muted,fontSize:16,lineHeight:1,padding:'0 4px'}}>×</button>
                  </div>
                </div>
              );
            })}

            {/* Riga nuova lavorazione */}
            <div style={{height:ROW_H,display:'grid',gridTemplateColumns:`${COL.drag}px ${COL.attivita}px ${COL.impresa}px ${COL.dipende}px ${COL.inizio}px ${COL.fine}px ${COL.durata}px ${COL.del}px`,borderBottom:`0.5px solid ${T.border}`,background:T.navyLight}}>
              {/* Drag handle vuoto */}
              <div style={{borderRight:`0.5px solid ${T.border}`}}/>
              {/* Descrizione */}
              <div style={{padding:'0 8px',display:'flex',alignItems:'center',gap:6,borderRight:`0.5px solid ${T.border}`,position:'relative'}}>
                <div style={{width:8,height:8,borderRadius:'50%',background:T.muted,flexShrink:0}}/>
                <input value={newRow.descrizione}
                  onChange={e=>{setNewRow(p=>({...p,descrizione:e.target.value}));setVoceSuggest(true);}}
                  onFocus={()=>setVoceSuggest(true)}
                  onBlur={()=>setTimeout(()=>setVoceSuggest(false),150)}
                  onKeyDown={e=>{ if(e.key==='Enter'){ e.preventDefault(); e.stopPropagation(); setVoceSuggest(false); handleSaveNew(); } }}
                  placeholder="+ Nuova lavorazione..."
                  style={{...inputSt,fontSize:12,fontFamily:"var(--font-ui)",color:T.muted}}/>
                {voceSuggest && voceOptions.length>0 && (
                  <div className="asm-menu asm-menu-t" style={{position:'absolute',top:'100%',left:0,right:0,zIndex:1000,marginTop:2,background:T.glassBg,border:`0.5px solid ${T.borderMd}`,borderRadius:8,boxShadow:'0 4px 12px rgba(0,0,0,0.12)',minWidth:220,maxHeight:220,overflowY:'auto'}}>
                    <div style={{padding:'6px 10px 2px',fontFamily:"var(--font-label)",fontSize:9,letterSpacing:'0.12em',textTransform:'uppercase',color:T.muted}}>Dal registro</div>
                    {voceOptions.map(v=>(
                      <div key={v.id} onMouseDown={e=>{e.preventDefault();pickVoce(v);}}
                        style={{padding:'7px 10px',cursor:'pointer',color:T.ink,fontFamily:"var(--font-ui)",fontSize:11,display:'flex',justifyContent:'space-between',gap:8}}
                        onMouseEnter={e=>e.currentTarget.style.background=T.surface2}
                        onMouseLeave={e=>e.currentTarget.style.background='none'}>
                        <span style={{fontWeight:600,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{v.descrizione}</span>
                        <span style={{fontFamily:"var(--font-label)",fontSize:10,color:T.muted,whiteSpace:'nowrap'}}>{[v.operatore,`${v.durata_giorni||7} gg`].filter(Boolean).join(' · ')}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {/* Impresa nuova riga — autocomplete custom */}
              <div style={{padding:'0 6px',display:'flex',alignItems:'center',borderRight:`0.5px solid ${T.border}`,position:'relative'}}>
                <input value={newRow.operatore}
                  onChange={e=>{updateNewRow('operatore',e.target.value);setImpresaSuggest({rowId:'new'});}}
                  onFocus={()=>setImpresaSuggest({rowId:'new'})}
                  onBlur={()=>setTimeout(()=>setImpresaSuggest(null),150)}
                  onKeyDown={e=>{ if(e.key==='Enter') handleSaveNew(); }}
                  placeholder="Impresa..."
                  style={{...inputSt,fontSize:10,color:T.muted}}/>
                {impresaSuggest?.rowId==='new' && Object.keys(impresaColorMap).filter(o=>!newRow.operatore||o.toLowerCase().includes(newRow.operatore.toLowerCase())).length>0 && (
                  <div className="asm-menu asm-menu-tl" style={{position:'absolute',top:'100%',left:0,zIndex:1000,background:T.surface,border:`0.5px solid ${T.borderMd}`,borderRadius: T.radius, backdropFilter: T.blurSm, WebkitBackdropFilter: T.blurSm, boxShadow:'0 4px 12px rgba(0,0,0,0.12)',minWidth:130,maxHeight:160,overflowY:'auto'}}>
                    {Object.keys(impresaColorMap).filter(o=>!newRow.operatore||o.toLowerCase().includes(newRow.operatore.toLowerCase())).map(opt=>(
                      <div key={opt} onMouseDown={()=>{updateNewRow('operatore',opt);setImpresaSuggest(null);}}
                        style={{padding:'7px 10px',cursor:'pointer',color:T.ink,fontFamily:"var(--font-label)",fontSize:10,display:'flex',alignItems:'center',gap:8}}
                        onMouseEnter={e=>e.currentTarget.style.background=T.surface2}
                        onMouseLeave={e=>e.currentTarget.style.background='none'}>
                        <span style={{width:7,height:7,borderRadius:'50%',background:impresaColorMap[opt]||T.navy,flexShrink:0,display:'inline-block'}}/>
                        {opt}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {/* Dipende da */}
              <div style={{padding:'0 6px',display:'flex',alignItems:'center',borderRight:`0.5px solid ${T.border}`}}>
                <select value={newRow.dipendenza_id}
                  onChange={e=>updateNewRow('dipendenza_id',e.target.value)}
                  style={{...inputSt,fontSize:10,cursor:'pointer'}}>
                  <option value=''>—</option>
                  {lavorazioni.map(l=>(
                    <option key={l.id} value={l.id}>{l.descrizione||'—'}</option>
                  ))}
                </select>
              </div>
              {/* Data inizio */}
              <div style={{padding:'0 4px',display:'flex',alignItems:'center',borderRight:`0.5px solid ${T.border}`}}>
                <input type="date" value={newRow.data_inizio}
                  onChange={e=>updateNewRow('data_inizio',e.target.value)}
                  style={{...inputSt,fontSize:10,padding:'2px 4px'}}/>
              </div>
              {/* Data fine */}
              <div style={{padding:'0 4px',display:'flex',alignItems:'center',borderRight:`0.5px solid ${T.border}`}}>
                <input type="date" value={newRow.data_fine}
                  onChange={e=>updateNewRow('data_fine',e.target.value)}
                  style={{...inputSt,fontSize:10,padding:'2px 4px'}}/>
              </div>
              {/* Durata */}
              <div style={{padding:'0 6px',display:'flex',alignItems:'center',borderRight:`0.5px solid ${T.border}`}}>
                <input type="number" min={1} value={newRow.durata_giorni}
                  onChange={e=>updateNewRow('durata_giorni',e.target.value)}
                  onKeyDown={e=>{ if(e.key==='Enter') handleSaveNew(); }}
                  style={{...inputSt,width:'100%'}}/>
              </div>
              {/* Salva */}
              <div style={{display:'flex',alignItems:'center',justifyContent:'center'}}>
                <button onClick={handleSaveNew} disabled={savingNew||!newRow.descrizione.trim()}
                  style={{background:T.navy,border:'none',cursor:'pointer',color:T.bg,width:22,height:22,fontSize:16,display:'flex',alignItems:'center',justifyContent:'center',borderRadius:2,opacity:savingNew||!newRow.descrizione.trim()?0.4:1}}><ProgressLabel busy={savingNew}>+</ProgressLabel></button>
              </div>
            </div>
            {/* Spazio in fondo: l'elenco può scorrere quanto il grafico */}
            <div style={{height:Math.max(0,totalH-newRowTop-ROW_H)+12}}/>
          </div>
        </div>
        )}

        {/* RIGHT — chart */}
        <div ref={chartRef}
          onScroll={e=>syncScroll(e.currentTarget, leftRef.current)}
          style={{flex:1,overflowX:'auto',overflowY:'auto',position:'relative'}}>
          {chartBody}
        </div>
      </div>

    </div>
  );
}

// ── LISTA PROGETTI ────────────────────────────────────────────────
export default function GanttPage() {
  const { T } = useTheme();
  usePageTitleOnMount("Gantt");
  const { studioId } = useStudio();
  const isMobile = useIsMobile();
  const [projects, setProjects]               = useState([]);
  const [selectedProject, setSelectedProject] = useState(null);
  const [selectedVersion, setSelectedVersion] = useState(null);
  const [loading, setLoading]                 = useState(true);
  const [riepilogo, setRiepilogo]             = useState({}); // project_id → { inizio, fine, n, versioni }
  const [cerca, setCerca]                     = useState("");

  useEffect(()=>{
    if (!studioId) return;
    supabase.from("projects")
      .select("id,name,client,status,gantt_enabled")
      .eq("studio", studioId).eq("archived", false).eq("gantt_enabled", true)
      .order("name")
      .then(async ({data})=>{
        const list = data ?? [];
        setProjects(list); setLoading(false);
        if (!list.length) return;
        // Riepilogo per la card: date della versione più recente di ogni progetto
        const ids = list.map(p => p.id);
        const { data: vers } = await supabase.from("gantt_versions").select("id,project_id,created_at")
          .eq("studio", studioId).in("project_id", ids).is("deleted_at", null);
        const ultima = {}; const nVers = {};
        (vers ?? []).forEach(v => {
          nVers[v.project_id] = (nVers[v.project_id] || 0) + 1;
          if (!ultima[v.project_id] || v.created_at > ultima[v.project_id].created_at) ultima[v.project_id] = v;
        });
        const vIds = Object.values(ultima).map(v => v.id);
        const r = {};
        Object.entries(nVers).forEach(([pid, n]) => { r[pid] = { versioni: n, n: 0, inizio: null, fine: null }; });
        if (vIds.length) {
          const { data: lav } = await supabase.from("lavorazioni_gantt").select("version_id,data_inizio,data_fine")
            .in("version_id", vIds).is("deleted_at", null).range(0, 4999);
          const perVers = Object.fromEntries(Object.values(ultima).map(v => [v.id, v.project_id]));
          (lav ?? []).forEach(l => {
            const pid = perVers[l.version_id]; if (!pid) return;
            const x = r[pid];
            x.n += 1;
            if (l.data_inizio && (!x.inizio || l.data_inizio < x.inizio)) x.inizio = l.data_inizio;
            if (l.data_fine && (!x.fine || l.data_fine > x.fine)) x.fine = l.data_fine;
          });
        }
        setRiepilogo(r);
      });
  }, [studioId]);

  // Sincronizza la browser history con la navigazione interna del Gantt
  // così il tasto ← del browser funziona correttamente
  useEffect(() => {
    if (selectedProject && selectedVersion) {
      window.history.pushState({ gantt: 'editor' }, '');
    } else if (selectedProject) {
      window.history.pushState({ gantt: 'versions' }, '');
    }
  }, [!!selectedProject, !!selectedVersion]);

  useEffect(() => {
    const handlePop = () => {
      if (selectedVersion) { setSelectedVersion(null); return; }
      if (selectedProject) { setSelectedProject(null); return; }
    };
    window.addEventListener('popstate', handlePop);
    return () => window.removeEventListener('popstate', handlePop);
  }, [selectedVersion, selectedProject]);

  // Progetto + Versione → Gantt editor
  if (selectedProject && selectedVersion) return (
    <ProjectGantt
      project={selectedProject}
      studioId={studioId}
      version={selectedVersion}
      onBack={() => setSelectedVersion(null)}
    />
  );

  // Progetto senza versione → lista versioni
  if (selectedProject) return (
    <GanttVersionsList
      project={selectedProject}
      studioId={studioId}
      onSelectVersion={v => setSelectedVersion(v)}
      onBack={() => setSelectedProject(null)}
    />
  );

  if (loading) return (
    <div style={{display:'flex',alignItems:'center',justifyContent:'center',height:240,fontFamily:"var(--font-label)",fontSize:11,color:T.muted}}>
      Caricamento...
    </div>
  );

  const oggiISO = toISO(new Date());
  const statoDi = (r) => {
    if (!r || !r.n || !r.inizio || !r.fine) return { key:'vuoto', label:'Da pianificare', color:T.muted };
    if (oggiISO < r.inizio) return { key:'futuro', label:'Da iniziare', color:T.navy };
    if (oggiISO > r.fine) return { key:'finito', label:'Concluso', color:T.green };
    return { key:'corso', label:'In corso', color:'#b45309' };
  };
  const visibili = projects.filter(p => !cerca.trim() || `${p.name} ${p.client || ''}`.toLowerCase().includes(cerca.trim().toLowerCase()));
  const ordine = { corso:0, futuro:1, vuoto:2, finito:3 };
  const ordinati = [...visibili].sort((a, b) => (ordine[statoDi(riepilogo[a.id]).key] - ordine[statoDi(riepilogo[b.id]).key]) || a.name.localeCompare(b.name, 'it'));
  const nCorso = projects.filter(p => statoDi(riepilogo[p.id]).key === 'corso').length;
  const fmt = iso => iso ? new Date(iso + 'T00:00:00').toLocaleDateString('it-IT', { day:'numeric', month:'short' }) : '';

  return (
    <div style={{display:'flex',flexDirection:'column',gap:20}}>
      <div style={{ display:'flex', alignItems:'flex-end', justifyContent:'space-between', flexWrap:'wrap', gap:12 }}>
        <div style={{ minWidth:0 }}>
          <div style={{fontSize:30,fontWeight:700,letterSpacing:'-0.025em',color:T.ink}}>Gantt</div>
          <div style={{fontSize:15,color:T.muted,marginTop:4}}>
            {projects.length === 0 ? 'Nessun progetto con Gantt attivo.' : `${projects.length} ${projects.length===1?'progetto':'progetti'} con Gantt${nCorso ? `, ${nCorso} in corso adesso` : ''}.`}
          </div>
        </div>
        {projects.length > 6 && (
          <input value={cerca} onChange={e=>setCerca(e.target.value)} placeholder="Cerca progetto o cliente" aria-label="Cerca"
            style={{ height:40, borderRadius:99, border:`0.5px solid ${T.borderMd}`, background:T.surface, color:T.ink, fontFamily:'var(--font-ui)', fontSize:14, padding:'0 16px', minWidth: isMobile ? 0 : 240, width: isMobile ? '100%' : undefined, boxSizing:'border-box', outline:'none' }} />
        )}
      </div>

      {projects.length===0 ? (
        <div className="glass-card" style={{padding:'48px 32px',textAlign:'center'}}>
          <div style={{fontSize:17,fontWeight:600,color:T.ink}}>Nessun progetto con Gantt attivo</div>
          <div style={{fontSize:14,color:T.muted,marginTop:8}}>Attiva il Gantt dalla scheda di un progetto (Modifica progetto → Gantt).</div>
        </div>
      ) : (
        <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(300px,1fr))',gap:16}}>
          {ordinati.map(p=>{
            const r = riepilogo[p.id];
            const st = statoDi(r);
            let pct = 0;
            if (st.key === 'corso') { const tot = diffDays(parseDate(r.inizio), parseDate(r.fine)) || 1; pct = Math.min(100, Math.max(0, diffDays(parseDate(r.inizio), parseDate(oggiISO)) / tot * 100)); }
            if (st.key === 'finito') pct = 100;
            return (
              <button key={p.id} onClick={()=>setSelectedProject(p)} className="glass-card glass-lift"
                style={{padding:'18px 20px',textAlign:'left',cursor:'pointer',fontFamily:'var(--font-ui)',display:'flex',flexDirection:'column',gap:12,border:'none'}}>
                <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', gap:10 }}>
                  <div style={{ minWidth:0 }}>
                    <div style={{fontSize:16,fontWeight:650,color:T.ink,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{p.name}</div>
                    {p.client && <div style={{fontSize:13,color:T.muted,marginTop:2,overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{p.client}</div>}
                  </div>
                  <span style={{ flexShrink:0, fontSize:12, fontWeight:600, color:st.color, background:`color-mix(in srgb, ${st.color} 12%, transparent)`, borderRadius:99, padding:'3px 10px', whiteSpace:'nowrap' }}>{st.label}</span>
                </div>
                {r && r.n > 0 && r.inizio && r.fine ? (<>
                  <div style={{ position:'relative', height:8, borderRadius:99, background:T.border, overflow:'hidden' }}>
                    <div style={{ position:'absolute', inset:0, width:`${pct}%`, background: st.key === 'finito' ? T.green : T.navy, borderRadius:99 }} />
                  </div>
                  <div style={{ display:'flex', justifyContent:'space-between', fontSize:13, color:T.muted }}>
                    <span>{fmt(r.inizio)} → {fmt(r.fine)}</span>
                    <span>{r.n} {r.n === 1 ? 'lavorazione' : 'lavorazioni'}{r.versioni > 1 ? ` · ${r.versioni} versioni` : ''}</span>
                  </div>
                </>) : (
                  <div style={{ fontSize:13, color:T.muted }}>{r?.versioni ? 'Versione vuota: aggiungi le lavorazioni.' : 'Nessuna versione: aprilo per crearne una.'}</div>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
