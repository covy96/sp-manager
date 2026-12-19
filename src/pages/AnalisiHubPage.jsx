/**
 * AnalisiHubPage — BETA
 * Unifica Analisi Offerte, Monitoraggio Commesse e Analisi Economica
 * in un'unica pagina con SlidingTabs.
 */
import { useEffect, useMemo, useState } from "react";
import ProgressLabel from "../components/ProgressLabel";
import { useNavigate } from "react-router-dom";
import {
  PieChart, Pie, Cell, Tooltip, ResponsiveContainer,
  LineChart, Line, XAxis, YAxis, CartesianGrid,
} from "recharts";
import { usePageTitleOnMount } from "../hooks/usePageTitle";
import { useStudio } from "../hooks/useStudio";
import { useTheme } from "../contexts/ThemeContext";
import { usePermissions } from "../hooks/usePermissions";
import { usePlan } from "../hooks/usePlan";
import { useIsMobile } from "../hooks/useIsMobile";
import { supabase } from "../lib/supabase";
import { calcolaIncassato } from "../lib/utils";
import SlidingTabs from "../components/SlidingTabs";
import { StatCommesseIncassi, StatOre, StatCantieri } from "../components/StatisticheSezioni";

// ── helpers ──────────────────────────────────────────────────────
function currency(v, decimals = 0) {
  return new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: decimals }).format(Number(v) || 0);
}
function pct(a, b) { return b > 0 ? Math.round((a / b) * 100) : 0; }
function fmtOre(h) {
  const tot = Math.round(h * 60);
  return `${Math.floor(tot / 60)}:${String(tot % 60).padStart(2, "0")}`;
}
function getReferenceDate(c) { return c.data_commessa || c.created_at || null; }
function getDaysOpen(d) {
  if (!d) return 0;
  const s = new Date(d);
  return isNaN(s.getTime()) ? 0 : Math.max(0, Math.floor((Date.now() - s.getTime()) / 86400000));
}
function parseOffertaSortValue(n) {
  if (!n) return Number.NEGATIVE_INFINITY;
  const m = String(n).match(/(\d+)\D+(\d{2,4})/);
  if (!m) return Number.NEGATIVE_INFINITY;
  const y = Number(m[2]) < 100 ? 2000 + Number(m[2]) : Number(m[2]);
  return y * 10000 + Number(m[1]);
}

const MONTHS = ["Gen","Feb","Mar","Apr","Mag","Giu","Lug","Ago","Set","Ott","Nov","Dic"];

const PALETTE = [
  "#1e3a5f","#2d5a8e","#4a7cb5","#6d9fd4","#9ec2e8",
  "#1a6b3c","#2d9c5e","#56c98a","#a8e6c3",
  "#7c3aed","#a78bfa","#854d0e","#f59e0b",
];

const OFFERTA_TABS = [
  { key: "tutte",     label: "Tutte"     },
  { key: "offerta",   label: "In attesa" },
  { key: "accettata", label: "Accettate" },
  { key: "rifiutata", label: "Rifiutate" },
];

const STATI = {
  offerta:   { label: "In attesa", color: "#854d0e", bg: "rgba(253,230,138,0.25)" },
  accettata: { label: "Accettata", color: "#1a6b3c", bg: "rgba(134,239,172,0.20)" },
  rifiutata: { label: "Rifiutata", color: "#b91c1c", bg: "rgba(252,165,165,0.20)" },
};

// ── Shared UI ─────────────────────────────────────────────────────
function KpiCard({ label, value, color, T, active, onClick }) {
  return (
    <div
      onClick={onClick}
      className={active ? undefined : "glass-card"}
      style={{
        background: active ? T.navy : undefined,
        border: active ? `1px solid ${T.navy}` : undefined,
        borderRadius: 20,
        boxShadow: active ? T.shadowMd : T.shadow,
        padding: "16px 20px",
        cursor: onClick ? "pointer" : "default",
        transition: "background 180ms, box-shadow 180ms, transform 150ms",
        transform: active ? "translateY(-1px)" : "none",
      }}
      onMouseEnter={e => { if (onClick && !active) e.currentTarget.style.boxShadow = T.shadowMd; }}
      onMouseLeave={e => { if (onClick && !active) e.currentTarget.style.boxShadow = T.shadow; }}
    >
      <div style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: active ? "rgba(255,255,255,0.65)" : T.muted, marginBottom: 8 }}>{label}</div>
      <div style={{ fontFamily: "var(--font-ui)", fontSize: 24, fontWeight: 700, letterSpacing: "-0.03em", color: active ? "#fff" : (color || T.ink), lineHeight: 1 }}>{value}</div>
    </div>
  );
}

function Panel({ title, children, T, style = {} }) {
  return (
    <div className="glass-card" style={{ overflow: "hidden", padding: 0, ...style }}>
      {title && (
        <div style={{ padding: "16px 20px", borderBottom: `0.5px solid ${T.border}` }}>
          <div style={{ fontFamily: "var(--font-ui)", fontSize: 15, fontWeight: 650, color: T.ink }}>{title}</div>
        </div>
      )}
      {children}
    </div>
  );
}


function PillSelect({ T, value, onChange, options, ariaLabel }) {
  return (
    <select className="asm-pill-select" aria-label={ariaLabel || "Ordina"} value={value} onChange={e => onChange(e.target.value)}
      style={{ height: 36, minHeight: 36, padding: "0 14px", border: `0.5px solid ${T.borderMd}`, borderRadius: 99, background: T.surface, color: T.ink, fontSize: 14, fontWeight: 600, fontFamily: "var(--font-ui)", outline: "none", cursor: "pointer" }}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );
}

function Anello({ T, perc, color, label, size = 64 }) {
  const r = (size - 8) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, perc));
  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={T.border} strokeWidth={7} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={7} strokeLinecap="round" strokeDasharray={`${(p / 100) * c} ${c}`} />
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 700, color: T.ink }}>{label}</div>
    </div>
  );
}

// ── TAB 1: Analisi Offerte ────────────────────────────────────────
function TabOfferte({ offerte, commessaByNumero, vociTemplate, T, navigate, anno, isMobile }) {
  const [ofTab, setOfTab]           = useState("tutte");
  const [hoveredVoce, setHoveredVoce] = useState(null);
  const [pieModal, setPieModal]     = useState(false);
  const [voceModal, setVoceModal]   = useState(null); // { nome, color, offerte[] }
  const [sortBy, setSortBy]         = useState("data");
  const [sortDir, setSortDir]       = useState("desc");

  const handleSort = col => {
    if (sortBy === col) setSortDir(p => p === "asc" ? "desc" : "asc");
    else { setSortBy(col); setSortDir("desc"); }
  };
  const SortBtn = ({ col, label, align = "left" }) => (
    <button onClick={() => handleSort(col)} style={{ background: "none", border: "none", cursor: "pointer", padding: 0, fontFamily: "var(--font-ui)", fontSize: 12, color: sortBy === col ? T.navy : T.muted, display: "inline-flex", alignItems: "center", gap: 4, width: "100%", justifyContent: align === "right" ? "flex-end" : "flex-start" }}>
      {label} <span style={{ fontSize: 10 }}>{sortBy === col ? (sortDir === "asc" ? "▲" : "▼") : "⇅"}</span>
    </button>
  );

  const offerteFiltrate = useMemo(() => {
    let r = anno === 0 ? offerte : offerte.filter(o => new Date(o.data_offerta || o.created_at).getFullYear() === anno);
    if (ofTab !== "tutte") r = r.filter(o => o.stato === ofTab);
    return r;
  }, [offerte, anno, ofTab]);

  const righeVoci = useMemo(() => {
    const map = {};
    for (const t of vociTemplate) {
      map[t.nome.trim().toLowerCase()] = { nome: t.nome, order: t.order ?? 0, isTemplate: true, totale: 0, count: 0 };
    }
    for (const off of offerteFiltrate) {
      const sconto = Number(off.sconto) || 0;
      const voci = Array.isArray(off.voci) && off.voci.length > 0
        ? off.voci : [{ nome: off.nome_offerta || "Prestazione", prezzo: Number(off.importo_offerta_base) || 0, attiva: true }];
      const lordi = voci.filter(v => v.attiva !== false).reduce((s, v) => s + Number(v.prezzo || 0), 0);
      const alreadyDisc = sconto > 0 && Math.abs(lordi - Number(off.importo_offerta_base)) < 0.5;
      const norm = alreadyDisc ? voci.map(v => ({ ...v, prezzo: Math.round(Number(v.prezzo || 0) / (1 - sconto / 100) * 100) / 100 })) : voci;
      for (const v of norm) {
        if (v.attiva === false) continue;
        const k = (v.nome || "—").trim().toLowerCase();
        if (!map[k]) map[k] = { nome: (v.nome || "—").trim(), order: 9999, isTemplate: false, totale: 0, count: 0 };
        map[k].totale += Number(v.prezzo || 0);
        map[k].count++;
      }
    }
    return Object.values(map).filter(r => r.isTemplate).sort((a, b) => b.totale - a.totale || a.order - b.order);
  }, [offerteFiltrate, vociTemplate]);

  const totalTemplate = useMemo(() => righeVoci.reduce((s, r) => s + r.totale, 0), [righeVoci]);

  // mappa voce_key → lista offerte che la contengono
  const voceOfferteMap = useMemo(() => {
    const map = {};
    for (const off of offerteFiltrate) {
      const sconto = Number(off.sconto) || 0;
      const voci = Array.isArray(off.voci) && off.voci.length > 0
        ? off.voci : [{ nome: off.nome_offerta || "Prestazione", prezzo: Number(off.importo_offerta_base) || 0, attiva: true }];
      const lordi = voci.filter(v => v.attiva !== false).reduce((s, v) => s + Number(v.prezzo || 0), 0);
      const alreadyDisc = sconto > 0 && Math.abs(lordi - Number(off.importo_offerta_base)) < 0.5;
      const norm = alreadyDisc ? voci.map(v => ({ ...v, prezzo: Math.round(Number(v.prezzo || 0) / (1 - sconto / 100) * 100) / 100 })) : voci;
      for (const v of norm) {
        if (v.attiva === false) continue;
        const k = (v.nome || "—").trim().toLowerCase();
        if (!map[k]) map[k] = [];
        map[k].push({ offerta: off, prezzoVoce: Number(v.prezzo || 0) });
      }
    }
    return map;
  }, [offerteFiltrate]);
  const pieData = useMemo(() =>
    righeVoci.filter(r => r.totale > 0).map((r, i) => ({ name: r.nome, value: r.totale, color: PALETTE[i % PALETTE.length] })),
  [righeVoci]);

  // calcoli su TUTTE le offerte dell'anno (non filtrate per stato) per i contatori
  const offerteTutte = useMemo(() => anno === 0 ? offerte : offerte.filter(o => new Date(o.data_offerta || o.created_at).getFullYear() === anno), [offerte, anno]);
  const nTot   = offerteTutte.length;
  const nAcc   = offerteTutte.filter(o => o.stato === "accettata").length;
  const nRif   = offerteTutte.filter(o => o.stato === "rifiutata").length;
  const nCorso = offerteTutte.filter(o => o.stato === "offerta").length;
  const totVal = offerteFiltrate.reduce((s, o) => s + (Number(o.importo_offerta_base) || 0), 0);

  const thSt = { fontFamily: "var(--font-ui)", fontSize: 12, color: T.muted, padding: "10px 16px", borderBottom: `1px solid ${T.border}`, textAlign: "left", whiteSpace: "nowrap" };
  const tdSt = { fontFamily: "var(--font-ui)", fontSize: 13, color: T.ink, padding: "10px 16px", borderBottom: `0.5px solid ${T.border}` };

  const ORDINI_OFF = [["data", "Data"], ["numero", "N° offerta"], ["importo", "Importo"], ["cliente", "Cliente"], ["stato", "Stato"]];
  // Stesso calcolo di Statistiche → Offerte: accettate sul totale delle offerte del periodo
  const conv = pct(nAcc, nTot);
  const convRisposta = pct(nAcc, nAcc + nRif);
  const offerteOrdinate = [...offerteFiltrate].sort((a, b) => {
    const m = sortDir === "asc" ? 1 : -1;
    if (sortBy === "numero")   return (parseOffertaSortValue(a.numero_offerta) - parseOffertaSortValue(b.numero_offerta)) * m;
    if (sortBy === "cliente")  return (a.cliente || "").localeCompare(b.cliente || "", "it") * m;
    if (sortBy === "data")     return (new Date(a.data_offerta || a.created_at) - new Date(b.data_offerta || b.created_at)) * m;
    if (sortBy === "importo")  return ((Number(a.importo_offerta_base) || 0) - (Number(b.importo_offerta_base) || 0)) * m;
    if (sortBy === "stato")    return (a.stato || "").localeCompare(b.stato || "", "it") * m;
    return 0;
  });
  const maxVoce = Math.max(1, ...righeVoci.map(r => r.totale));

  return (
    <div>
      <div className="asm-split">
        <div className="asm-split-main" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Voci offerta come barre */}
          <div className="glass-card" style={{ padding: 0, overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: 8, padding: "14px 20px", borderBottom: `0.5px solid ${T.border}` }}>
              <div style={{ fontSize: 15, fontWeight: 650, color: T.ink }}>Cosa offri di più</div>
              <div style={{ fontSize: 13, color: T.muted }}>valore per voce{ofTab !== "tutte" ? ` · solo ${OFFERTA_TABS.find(t => t.key === ofTab)?.label?.toLowerCase()}` : ""}</div>
              {totalTemplate > 0 && <div style={{ marginLeft: "auto", fontSize: 15, fontWeight: 700, color: T.ink }}>{currency(totalTemplate)}</div>}
            </div>
            {righeVoci.length === 0
              ? <div style={{ fontSize: 15, color: T.muted, padding: 32, textAlign: "center" }}>Nessuna voce configurata</div>
              : righeVoci.map((r, i) => {
                  const hasVal = r.totale > 0;
                  const k = r.nome.trim().toLowerCase();
                  const colore = PALETTE[i % PALETTE.length];
                  return (
                    <div key={r.nome} className={hasVal ? "glass-row" : undefined}
                      onClick={() => hasVal && setVoceModal({ nome: r.nome, color: colore, offerte: voceOfferteMap[k] || [] })}
                      style={{ display: "grid", gridTemplateColumns: isMobile ? "minmax(0,1fr) auto" : "minmax(0,220px) minmax(0,1fr) 48px 96px", alignItems: "center", gap: isMobile ? 10 : 16, padding: "11px 20px", borderBottom: i < righeVoci.length - 1 ? `0.5px solid ${T.border}` : "none", cursor: hasVal ? "pointer" : "default" }}>
                      <div style={{ fontSize: 15, color: hasVal ? T.ink : T.muted, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.nome}</div>
                      {!isMobile && (
                        <div style={{ height: 8, borderRadius: 99, background: T.border, overflow: "hidden" }}>
                          <div style={{ width: `${(r.totale / maxVoce) * 100}%`, height: "100%", background: T.navy, opacity: 1 - Math.min(i, 5) * 0.12 }} />
                        </div>
                      )}
                      {!isMobile && <div style={{ fontSize: 13, color: T.muted, textAlign: "right" }}>{hasVal ? `${pct(r.totale, totalTemplate)}%` : ""}</div>}
                      <div style={{ fontSize: 15, fontWeight: hasVal ? 650 : 400, color: hasVal ? T.ink : T.muted, textAlign: "right", whiteSpace: "nowrap" }}>{hasVal ? currency(r.totale) : "—"}</div>
                    </div>
                  );
                })}
          </div>

          {/* Elenco offerte */}
          <div className="glass-card" style={{ padding: 0, overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "12px 20px", borderBottom: `0.5px solid ${T.border}` }}>
              <div className="smart-stack" style={{ maxWidth: "100%", overflowX: "auto" }}><SlidingTabs tabs={[
                { key: "tutte", label: `Tutte ${nTot}` },
                { key: "accettata", label: `Accettate ${nAcc}` },
                { key: "offerta", label: `In attesa ${nCorso}` },
                { key: "rifiutata", label: `Rifiutate ${nRif}` },
              ]} active={ofTab} onChange={setOfTab} /></div>
              <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
                <PillSelect T={T} value={sortBy} onChange={v => { setSortBy(v); setSortDir(v === "cliente" ? "asc" : "desc"); }} options={ORDINI_OFF} />
                <button onClick={() => setSortDir(d => d === "asc" ? "desc" : "asc")} title={sortDir === "asc" ? "Crescente" : "Decrescente"}
                  style={{ width: 36, height: 36, border: `0.5px solid ${T.borderMd}`, background: T.surface, color: T.ink, cursor: "pointer", fontSize: 15 }}>{sortDir === "asc" ? "↑" : "↓"}</button>
              </div>
            </div>
            {offerteOrdinate.length === 0 && <div style={{ fontSize: 15, color: T.muted, textAlign: "center", padding: "48px 0" }}>Nessuna offerta</div>}
            {offerteOrdinate.map(o => {
              const stato = STATI[o.stato] ?? { label: o.stato, color: T.muted, bg: "transparent" };
              const valComm = commessaByNumero[o.numero_offerta];
              return (
                <div key={o.id} className="glass-row" onClick={() => navigate(`/offerte/${o.id}`)}
                  style={{ display: "grid", gridTemplateColumns: isMobile ? "minmax(0,1fr) auto" : "minmax(0,1fr) 96px 110px 14px", alignItems: "center", gap: isMobile ? 10 : 16, padding: "12px 20px", borderBottom: `0.5px solid ${T.border}`, cursor: "pointer" }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 600, color: T.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{o.nome_offerta || "—"}</div>
                    <div style={{ fontSize: 13, color: T.muted, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                      {[o.numero_offerta, o.cliente, o.data_offerta ? new Date(o.data_offerta).toLocaleDateString("it-IT", { day: "numeric", month: "short" }) : null].filter(Boolean).join(" · ")}
                      {valComm ? <span> · commessa {currency(valComm)}</span> : null}
                    </div>
                  </div>
                  {!isMobile && <span style={{ justifySelf: "start", fontSize: 13, fontWeight: 600, color: stato.color, background: stato.bg, padding: "4px 10px", borderRadius: 99, whiteSpace: "nowrap" }}>{stato.label}</span>}
                  <div style={{ textAlign: "right" }}>
                    <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: "-0.02em", color: T.ink, whiteSpace: "nowrap" }}>{currency(o.importo_offerta_base)}</div>
                    {isMobile && <div style={{ fontSize: 12, fontWeight: 600, color: stato.color }}>{stato.label}</div>}
                  </div>
                  {!isMobile && <span style={{ color: T.muted, fontSize: 18 }}>›</span>}
                </div>
              );
            })}
          </div>
        </div>

        <div className="asm-split-aside">
          <div className="glass-card" style={{ padding: 20 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              <Anello T={T} perc={conv} color={T.green} label={`${conv}%`} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, color: T.muted }}>Accettate sul totale</div>
                <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-0.03em", color: T.ink }}>{nAcc} su {nTot}</div>
                {nCorso > 0 && nAcc + nRif > 0 && <div style={{ fontSize: 12, color: T.muted, marginTop: 2 }}>{convRisposta}% se escludi le {nCorso} ancora in attesa</div>}
              </div>
            </div>
            <div style={{ marginTop: 16 }}>
              {[
                ["tutte", "Offerte fatte", nTot, T.ink],
                ["accettata", "Accettate", nAcc, T.green],
                ["offerta", "In attesa", nCorso, "#b45309"],
                ["rifiutata", "Rifiutate", nRif, T.red],
              ].map(([key, l, v, col]) => (
                <button key={key} onClick={() => setOfTab(key)}
                  style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", background: "none", border: "none", borderTop: `0.5px solid ${T.border}`, cursor: "pointer", fontFamily: "var(--font-ui)", fontSize: 15 }}>
                  <span style={{ color: T.ink, fontWeight: ofTab === key ? 650 : 400 }}>{l}</span>
                  <span style={{ fontWeight: 650, color: col }}>{v}</span>
                </button>
              ))}
              <div style={{ display: "flex", justifyContent: "space-between", padding: "10px 0 0", borderTop: `0.5px solid ${T.border}`, fontSize: 15 }}>
                <span style={{ color: T.ink }}>Valore{ofTab !== "tutte" ? " (filtro)" : ""}</span>
                <span style={{ fontWeight: 700, color: T.ink }}>{currency(totVal)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Modal offerte per voce */}
      {voceModal && (
        <div onClick={() => setVoceModal(null)}
          style={{ position: "fixed", inset: 0, zIndex: 90, background: "rgba(0,0,0,0.45)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <div onClick={e => e.stopPropagation()}
            style={{ background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.glassBorder}`, borderRadius: T.radiusLg, boxShadow: T.shadowLg, width: "100%", maxWidth: 680, maxHeight: "80vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
            {/* header */}
            <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "20px 24px", borderBottom: `1px solid ${T.border}` }}>
              <div style={{ width: 11, height: 11, borderRadius: "50%", background: voceModal.color, flexShrink: 0 }} />
              <div style={{ flex: 1 }}>
                <div style={{ fontFamily: "var(--font-ui)", fontSize: 15, fontWeight: 600, color: T.ink }}>{voceModal.nome}</div>
                <div style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: T.muted, marginTop: 2 }}>{voceModal.offerte.length} offert{voceModal.offerte.length === 1 ? "a" : "e"}</div>
              </div>
              <button onClick={() => setVoceModal(null)} style={{ background: "rgba(128,128,128,0.12)", border: "none", cursor: "pointer", color: T.muted, width: 28, height: 28, borderRadius: "50%", fontSize: 16, display: "flex", alignItems: "center", justifyContent: "center" }}>×</button>
            </div>
            {/* lista offerte */}
            <div style={{ overflowY: "auto", flex: 1 }}>
              {voceModal.offerte.length === 0
                ? <div style={{ padding: "40px 0", textAlign: "center", fontFamily: "var(--font-ui)", fontSize: 13, color: T.muted }}>Nessuna offerta trovata</div>
                : voceModal.offerte.map(({ offerta: o, prezzoVoce }, i) => {
                    const stato = STATI[o.stato] ?? { label: o.stato, color: T.muted, bg: "transparent" };
                    return (
                      <div key={o.id} onClick={() => { setVoceModal(null); navigate(`/offerte/${o.id}`); }}
                        style={{ display: "flex", alignItems: "center", gap: 16, padding: "12px 24px", borderBottom: i < voceModal.offerte.length - 1 ? `0.5px solid ${T.border}` : "none", cursor: "pointer", transition: "background 120ms" }}
                        onMouseEnter={e => e.currentTarget.style.background = T.glassSheen}
                        onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                        {/* numero */}
                        <div style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: T.muted, minWidth: 60 }}>{o.numero_offerta || "—"}</div>
                        {/* nome + cliente */}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontFamily: "var(--font-ui)", fontSize: 13, fontWeight: 600, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{o.nome_offerta || "—"}</div>
                          {o.cliente && <div style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: T.muted, marginTop: 2 }}>{o.cliente}</div>}
                        </div>
                        {/* stato */}
                        <span style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: stato.color, background: stato.bg, padding: "4px 10px", borderRadius: 99, flexShrink: 0 }}>{stato.label}</span>
                        {/* importo voce */}
                        <div style={{ fontFamily: "var(--font-ui)", fontSize: 14, fontWeight: 600, color: T.ink, minWidth: 90, textAlign: "right" }}>{currency(prezzoVoce)}</div>
                        <div style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: T.muted }}>→</div>
                      </div>
                    );
                  })
              }
            </div>
            {/* footer totale */}
            {voceModal.offerte.length > 0 && (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 24px", borderTop: `1px solid ${T.border}`, background: T.surface2 }}>
                <div style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: T.muted, letterSpacing: "0.15em" }}>Totale voce</div>
                <div style={{ fontFamily: "var(--font-ui)", fontSize: 16, fontWeight: 700, color: T.ink }}>{currency(voceModal.offerte.reduce((s, x) => s + x.prezzoVoce, 0))}</div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal torta */}
      {pieModal && (
        <div onClick={() => setPieModal(false)}
          style={{ position: "fixed", inset: 0, zIndex: 80, background: "rgba(0,0,0,0.45)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <div onClick={e => e.stopPropagation()}
            style={{ background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.glassBorder}`, borderRadius: T.radiusLg, boxShadow: T.shadowLg, width: "100%", maxWidth: 800, maxHeight: "88vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "20px 28px", borderBottom: `1px solid ${T.border}` }}>
              <div style={{ fontFamily: "var(--font-ui)", fontSize: 15, fontWeight: 600, color: T.ink }}>Distribuzione voci offerta</div>
              <button onClick={() => setPieModal(false)} style={{ background: "rgba(128,128,128,0.12)", border: "none", cursor: "pointer", color: T.muted, width: 28, height: 28, borderRadius: "50%", fontSize: 16 }}>×</button>
            </div>
            <div style={{ display: "flex", overflow: "hidden", flex: 1 }}>
              <div style={{ flex: "0 0 400px", padding: "28px 12px", borderRight: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
                <ResponsiveContainer width="100%" height={340}>
                  <PieChart>
                    <Pie data={pieData} cx="50%" cy="50%" innerRadius={80} outerRadius={148} paddingAngle={2} dataKey="value"
                      onMouseEnter={(_, i) => setHoveredVoce(pieData[i]?.name ?? null)} onMouseLeave={() => setHoveredVoce(null)}>
                      {pieData.map(e => <Cell key={e.name} fill={e.color} stroke="none" opacity={hoveredVoce === null || hoveredVoce === e.name ? 1 : 0.2} />)}
                    </Pie>
                    <Tooltip contentStyle={{ background: T.glassBg, border: `1px solid ${T.glassBorder}`, borderRadius: T.radiusSm, fontFamily: "var(--font-ui)", fontSize: 13 }} formatter={(v, n) => [currency(v), n]} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div style={{ flex: 1, overflowY: "auto", padding: "8px 0" }}>
                {pieData.map((d, i) => (
                  <div key={d.name} onMouseEnter={() => setHoveredVoce(d.name)} onMouseLeave={() => setHoveredVoce(null)}
                    style={{ display: "flex", alignItems: "center", gap: 16, padding: "12px 28px", borderBottom: i < pieData.length - 1 ? `0.5px solid ${T.border}` : "none", background: hoveredVoce === d.name ? T.glassSheen : "transparent", opacity: hoveredVoce === null || hoveredVoce === d.name ? 1 : 0.35, transition: "all 120ms" }}>
                    <div style={{ width: 11, height: 11, borderRadius: "50%", background: d.color, flexShrink: 0 }} />
                    <div style={{ fontFamily: "var(--font-ui)", fontSize: 13, color: T.ink, flex: 1 }}>{d.name}</div>
                    <div style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: T.muted }}>{pct(d.value, totalTemplate)}%</div>
                    <div style={{ fontFamily: "var(--font-ui)", fontSize: 14, fontWeight: 700, color: T.ink, minWidth: 110, textAlign: "right" }}>{currency(d.value)}</div>
                  </div>
                ))}
                <div style={{ display: "flex", alignItems: "center", gap: 16, padding: "16px 28px", borderTop: `1px solid ${T.border}`, background: T.surface2, position: "sticky", bottom: 0 }}>
                  <div style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: T.muted, flex: 1 }}>Totale</div>
                  <div style={{ fontFamily: "var(--font-ui)", fontSize: 16, fontWeight: 700, color: T.ink }}>{currency(totalTemplate)}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── TAB 2: Monitoraggio Commesse ──────────────────────────────────
function TabCommesse({ commesse, incassatoPerCommessa, permissions, T, navigate, isMobile }) {
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [sortBy, setSortBy]             = useState("offerta");
  const [sortDir, setSortDir]           = useState("desc");

  const rows = useMemo(() => commesse.map(c => ({
    ...c,
    valoreContratto: Number(c.importo_offerta_base) || 0,
    incassato: incassatoPerCommessa[c.id] || 0,
    giorniApertura: getDaysOpen(getReferenceDate(c)),
    offertaSortValue: parseOffertaSortValue(c.numero_offerta),
    nomeOfferta: `${c.numero_offerta || "—"} — ${c.nome_commessa || ""}`.trim(),
  })), [commesse, incassatoPerCommessa]);

  const availableYears = useMemo(() => {
    const ys = [...new Set(rows.map(r => { const d = getReferenceDate(r); return d ? new Date(d).getFullYear() : null; }).filter(Boolean))];
    return ys.sort((a, b) => b - a);
  }, [rows]);

  const filtered = useMemo(() => {
    if (!selectedYear) return rows;
    return rows.filter(r => { const d = getReferenceDate(r); return d && new Date(d).getFullYear() === selectedYear; });
  }, [rows, selectedYear]);

  const totals = useMemo(() => filtered.reduce((a, r) => ({ val: a.val + r.valoreContratto, inc: a.inc + r.incassato }), { val: 0, inc: 0 }), [filtered]);

  const chartData = useMemo(() => {
    // "Tutti gli anni": andamento aggregato per anno
    if (!selectedYear) {
      const perYear = new Map();
      rows.forEach(r => {
        const d = getReferenceDate(r); if (!d) return;
        const y = new Date(d).getFullYear();
        perYear.set(y, (perYear.get(y) || 0) + r.valoreContratto);
      });
      return [...perYear.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([y, valore]) => ({ label: String(y), valore }));
    }
    // Anno selezionato: andamento mensile
    const monthly = Array.from({ length: 12 }, (_, i) => ({ label: MONTHS[i], valore: 0 }));
    rows.forEach(r => {
      const d = getReferenceDate(r); if (!d) return;
      const dt = new Date(d); if (dt.getFullYear() !== selectedYear) return;
      monthly[dt.getMonth()].valore += r.valoreContratto;
    });
    return monthly;
  }, [rows, selectedYear]);

  const sorted = useMemo(() => {
    const m = sortDir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortBy === "offerta") return (a.offertaSortValue - b.offertaSortValue) * m;
      if (sortBy === "cliente") return (a.cliente || "").localeCompare(b.cliente || "", "it") * m;
      if (sortBy === "valore")    return (a.valoreContratto - b.valoreContratto) * m;
      if (sortBy === "incassato") return (a.incassato - b.incassato) * m;
      if (sortBy === "residuo")   return ((a.valoreContratto - a.incassato) - (b.valoreContratto - b.incassato)) * m;
      if (sortBy === "giorni")    return (a.giorniApertura - b.giorniApertura) * m;
      return 0;
    });
  }, [filtered, sortBy, sortDir]);

  const handleSort = col => { if (sortBy === col) setSortDir(p => p === "asc" ? "desc" : "asc"); else { setSortBy(col); setSortDir("asc"); } };
  const SortBtn = ({ col, label }) => (
    <button onClick={() => handleSort(col)} style={{ background: "none", border: "none", cursor: "pointer", padding: 0, fontFamily: "var(--font-ui)", fontSize: 12, color: sortBy === col ? T.navy : T.muted, display: "inline-flex", alignItems: "center", gap: 4 }}>
      {label} <span style={{ fontSize: 10 }}>{sortBy === col ? (sortDir === "asc" ? "▲" : "▼") : "⇅"}</span>
    </button>
  );

  const thSt = { fontFamily: "var(--font-ui)", fontSize: 12, color: T.muted, padding: "8px 16px", borderBottom: `0.5px solid ${T.border}`, textAlign: "left", whiteSpace: "nowrap" };
  const tdSt = { padding: "10px 16px", borderBottom: `0.5px solid ${T.border}`, fontSize: 12, color: T.ink, fontFamily: "var(--font-ui)", verticalAlign: "middle" };
  const monoSt = { fontFamily: "var(--font-ui)", fontSize: 13 };
  const daIncassare = totals.val - totals.inc;
  const percInc = totals.val > 0 ? (totals.inc / totals.val) * 100 : 0;
  const fin = permissions.canViewFinancials;
  const inRitardo = fin ? filtered.filter(r => r.valoreContratto - r.incassato > 0 && r.giorniApertura > 60).length : 0;
  const ORDINI = [["offerta", "N° offerta"], ["cliente", "Cliente"], ["valore", "Valore"], ...(fin ? [["incassato", "Incassato"], ["residuo", "Da incassare"]] : []), ["giorni", "Giorni"]];

  return (
    <div className="asm-split">
      <div className="asm-split-main">
        <div className="glass-card" style={{ padding: 0, overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "14px 20px", borderBottom: `0.5px solid ${T.border}` }}>
            <div style={{ fontSize: 15, fontWeight: 650, color: T.ink, marginRight: "auto" }}>{sorted.length} {sorted.length === 1 ? "commessa" : "commesse"}{inRitardo > 0 && <span style={{ fontWeight: 500, color: T.red }}> · {inRitardo} da sollecitare</span>}</div>
            <PillSelect T={T} ariaLabel="Anno" value={selectedYear ?? "all"} onChange={v => setSelectedYear(v === "all" ? null : Number(v))}
              options={[["all", "Tutti gli anni"], ...availableYears.map(y => [y, String(y)])]} />
            <PillSelect T={T} value={sortBy} onChange={v => { setSortBy(v); setSortDir(v === "cliente" ? "asc" : "desc"); }} options={ORDINI} />
            <button onClick={() => setSortDir(d => d === "asc" ? "desc" : "asc")} title={sortDir === "asc" ? "Crescente" : "Decrescente"}
              style={{ width: 36, height: 36, border: `0.5px solid ${T.borderMd}`, background: T.surface, color: T.ink, cursor: "pointer", fontSize: 15 }}>{sortDir === "asc" ? "↑" : "↓"}</button>
          </div>
          {sorted.length === 0 && <div style={{ padding: "48px 20px", textAlign: "center", color: T.muted, fontSize: 15 }}>Nessuna commessa in questo periodo</div>}
          {sorted.map(r => {
            const residuo = r.valoreContratto - r.incassato;
            const delayed = fin && residuo > 0 && r.giorniApertura > 60;
            const p = r.valoreContratto > 0 ? Math.min(100, (r.incassato / r.valoreContratto) * 100) : 0;
            return (
              <div key={r.id} className="glass-row" onClick={() => navigate(`/commesse/${r.id}`)}
                style={{ display: "grid", gridTemplateColumns: isMobile ? "minmax(0,1fr) auto" : (fin ? "minmax(0,1fr) minmax(0,0.9fr) 120px 14px" : "minmax(0,1fr) 120px 14px"), alignItems: "center", gap: isMobile ? 10 : 20, padding: "14px 20px", borderBottom: `0.5px solid ${T.border}`, cursor: "pointer" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 600, color: T.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{r.nome_commessa || "—"}</div>
                  <div style={{ fontSize: 13, color: T.muted, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {[r.numero_offerta, r.cliente].filter(Boolean).join(" · ") || "—"}
                    <span style={{ color: delayed ? T.red : T.muted }}> · {r.giorniApertura} gg</span>
                  </div>
                </div>
                {fin && !isMobile && (
                  <div style={{ minWidth: 0 }}>
                    <div style={{ height: 8, borderRadius: 99, background: T.border, overflow: "hidden" }}>
                      <div style={{ width: `${p}%`, height: "100%", background: T.green }} />
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 6, fontSize: 13, color: T.muted, whiteSpace: "nowrap" }}>
                      <span style={{ color: T.green }}>{currency(r.incassato)}</span>
                      <span style={{ color: residuo > 0 ? (delayed ? T.red : T.muted) : T.green }}>{residuo > 0 ? `mancano ${currency(residuo)}` : "saldata"}</span>
                    </div>
                  </div>
                )}
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 17, fontWeight: 700, letterSpacing: "-0.02em", color: T.ink, whiteSpace: "nowrap" }}>{currency(r.valoreContratto)}</div>
                  {fin && <div style={{ fontSize: 13, fontWeight: 600, color: p >= 100 ? T.green : T.muted, marginTop: 2 }}>{p.toFixed(0)}% incassato</div>}
                </div>
                {!isMobile && <span style={{ color: T.muted, fontSize: 18 }}>›</span>}
              </div>
            );
          })}
        </div>
      </div>

      <div className="asm-split-aside">
        <div className="glass-card" style={{ padding: 20 }}>
          {fin ? (
            <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              <Anello T={T} perc={percInc} color={T.green} label={`${percInc.toFixed(0)}%`} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13, color: T.muted }}>Valore contratti {selectedYear || "totale"}</div>
                <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-0.03em", color: T.ink }}>{currency(totals.val)}</div>
              </div>
            </div>
          ) : (
            <>
              <div style={{ fontSize: 13, color: T.muted }}>Valore contratti {selectedYear || "totale"}</div>
              <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-0.03em", color: T.ink }}>{currency(totals.val)}</div>
            </>
          )}
          {fin && (
            <div style={{ marginTop: 16 }}>
              {[["Incassato", currency(totals.inc), T.green], ["Da incassare", currency(daIncassare), daIncassare > 0 ? T.red : T.green], ["Commesse", String(filtered.length), T.ink]].map(([l, v, col]) => (
                <div key={l} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderTop: `0.5px solid ${T.border}`, fontSize: 15 }}>
                  <span style={{ color: T.ink }}>{l}</span><span style={{ fontWeight: 650, color: col }}>{v}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="glass-card" style={{ padding: 20 }}>
          <div style={{ fontSize: 15, fontWeight: 650, color: T.ink }}>Valore per {selectedYear ? "mese" : "anno"}</div>
          <div style={{ height: 170, marginTop: 10 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ left: -18, right: 6, top: 6, bottom: 0 }}>
                <CartesianGrid stroke={T.border} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: T.muted, fontSize: 11, fontFamily: "var(--font-ui)" }} axisLine={false} tickLine={false} interval={selectedYear ? 2 : 0} />
                <YAxis tick={{ fill: T.muted, fontSize: 11, fontFamily: "var(--font-ui)" }} axisLine={false} tickLine={false} tickFormatter={v => `${Math.round(v / 1000)}k`} />
                <Tooltip contentStyle={{ background: T.surface, border: `1px solid ${T.borderMd}`, borderRadius: 12, fontFamily: "var(--font-ui)", fontSize: 13 }} formatter={v => currency(v)} />
                <Line type="monotone" dataKey="valore" stroke={T.navy} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── TAB 3: Analisi Economica ─────────────────────────────────────
function TabEconomica({ T, studioId, navigate, anno: annoFiltro, setAnno: setAnnoFiltro, search, setSearch, onAnniReady, costiPanel, setCostiPanel, isMobile }) {
  const mono  = { fontFamily: "var(--font-ui)" };
  const lbl   = { ...mono, fontSize: 12, color: T.muted };
  const thSt  = { ...mono, fontSize: 12, color: T.muted, padding: "8px 16px", borderBottom: `0.5px solid ${T.border}`, textAlign: "left", whiteSpace: "nowrap" };
  const tdSt  = { padding: "10px 16px", borderBottom: `0.5px solid ${T.border}`, fontSize: 12, color: T.ink };

  const [members, setMembers]           = useState([]);
  const [timesheet, setTimesheet]       = useState([]);
  const [commesse, setCommesse]         = useState([]);
  const [costiExtra, setCostiExtra]     = useState([]);
  const [collab, setCollab]             = useState([]);
  const [ratePagate, setRatePagate]     = useState([]);
  const [costiInterni, setCostiInterni] = useState([]);
  const [loading, setLoading]           = useState(true);
  const [selectedCommessa, setSelectedCommessa] = useState(null);
  const [editCosti, setEditCosti]               = useState({});
  const [savingCosti, setSavingCosti]           = useState(false);
  const [sortCol, setSortCol]                   = useState("margine");
  const [sortAsc, setSortAsc]                   = useState(false);
  const handleSortCol = col => { if (sortCol === col) setSortAsc(p => !p); else { setSortCol(col); setSortAsc(false); } };

  useEffect(() => {
    if (!studioId) return;
    const load = async () => {
      const [{ data: mem }, { data: comm }, { data: ce }, { data: co }, { data: rp }, { data: ci }] = await Promise.all([
        supabase.from("team_members").select("id,user_name,user_email,color,costo_orario").eq("studio", studioId).eq("active", true),
        supabase.from("commesse").select("id,project_id,nome_commessa,cliente,numero_offerta,importo_offerta_base,importo_totale,data_commessa,created_at,archived").eq("studio", studioId).is("deleted_at", null),
        supabase.from("costi_extra").select("commessa_id,importo").eq("studio", studioId).is("deleted_at", null),
        supabase.from("collaboratori_esterni").select("commessa_id,importo").eq("studio", studioId),
        supabase.from("suddivisione_pagamenti").select("commessa_id,percentuale,importo_fisso").eq("pagato", true).is("deleted_at", null),
        supabase.from("costi_interni").select("*").eq("studio", studioId).is("deleted_at", null),
      ]);
      // Ore conteggiate per progetto (come nel dettaglio progetto/OrePanel), non per
      // studio: righe timesheet legacy con studio NULL verrebbero escluse. Paginazione
      // per non incappare nel limite max righe di PostgREST su studi con molte voci.
      const projectIds = [...new Set((comm ?? []).map(c => c.project_id).filter(Boolean))];
      const ts = [];
      if (projectIds.length) {
        const PAGE = 1000;
        for (let from = 0; ; from += PAGE) {
          const { data: page, error } = await supabase
            .from("timesheet")
            .select("project_id,hours,team_member")
            .in("project_id", projectIds)
            .is("deleted_at", null)
            .order("id", { ascending: true })
            .range(from, from + PAGE - 1);
          if (error) break;
          ts.push(...(page ?? []));
          if (!page || page.length < PAGE) break;
        }
      }
      setMembers(mem ?? []); setTimesheet(ts ?? []); setCommesse(comm ?? []);
      setCostiExtra(ce ?? []); setCollab(co ?? []); setRatePagate(rp ?? []); setCostiInterni(ci ?? []);
      const map = {};
      (mem ?? []).forEach(m => { map[m.id] = m.costo_orario || 0; });
      setEditCosti(map);
      setLoading(false);
    };
    load();
  }, [studioId]);

  const anniDisponibili = useMemo(() => {
    const s = new Set([new Date().getFullYear()]);
    commesse.forEach(c => { const d = c.data_commessa || c.created_at; if (d) s.add(new Date(d).getFullYear()); });
    return Array.from(s).sort((a, b) => b - a);
  }, [commesse]);

  useEffect(() => { onAnniReady?.([0, ...anniDisponibili]); }, [anniDisponibili]);

  const commesseFiltrate = useMemo(() => {
    if (annoFiltro === 0) return commesse;
    return commesse.filter(c => { const d = c.data_commessa || c.created_at; return d && new Date(d).getFullYear() === annoFiltro; });
  }, [commesse, annoFiltro]);

  const commessaStats = useMemo(() => commesseFiltrate.map(c => {
    const tsProj = c.project_id ? timesheet.filter(t => t.project_id === c.project_id) : [];
    const orePerMembro = {};
    tsProj.forEach(t => { orePerMembro[t.team_member] = (orePerMembro[t.team_member] || 0) + Number(t.hours || 0); });
    const oreTotali = Object.values(orePerMembro).reduce((s, v) => s + v, 0);
    let costoOre = 0;
    const membroBreakdown = members.map(m => {
      const ore   = orePerMembro[m.id] || 0;
      const costo = ore * Number(editCosti[m.id] || m.costo_orario || 0);
      costoOre += costo;
      return { ...m, ore, costo };
    }).filter(m => m.ore > 0);
    const valoreBase   = Number(c.importo_offerta_base) || 0;
    // Valore contratto = offerta accettata (importo_offerta_base). importo_totale
    // può restare stale se la base viene modificata → solo fallback legacy.
    const valoreTotale = valoreBase || Number(c.importo_totale) || 0;
    const costExtra    = costiExtra.filter(x => x.commessa_id === c.id).reduce((s, x) => s + Number(x.importo || 0), 0);
    const costCollab   = collab.filter(x => x.commessa_id === c.id).reduce((s, x) => s + Number(x.importo || 0), 0);
    const costoEsterni = costExtra + costCollab;
    const costoInterno = costiInterni.filter(x => x.commessa_id === c.id).reduce((s, x) => s + Number(x.importo || 0), 0);
    const paid         = ratePagate.filter(r => r.commessa_id === c.id);
    const incassato    = paid.reduce((rs, r) => rs + (Number(r.importo_fisso) || (valoreBase * (Number(r.percentuale) || 0) / 100)), 0);
    const costoTotale  = costoOre + costoEsterni + costoInterno;
    const margine      = valoreBase - costoTotale;
    const marginePerc  = valoreBase > 0 ? (margine / valoreBase) * 100 : null;
    return { commessa: c, oreTotali, costoOre, costoEsterni, costoInterno, costoTotale, valoreBase, valoreTotale, incassato, margine, marginePerc, membroBreakdown };
  }), [commesseFiltrate, timesheet, members, costiExtra, collab, ratePagate, costiInterni, editCosti]);

  const handleSaveCosti = async () => {
    setSavingCosti(true);
    await Promise.all(members.map(m => supabase.from("team_members").update({ costo_orario: Number(editCosti[m.id]) || 0 }).eq("id", m.id)));
    setSavingCosti(false);
    setCostiPanel(false);
  };

  if (loading) return <div style={{ ...mono, fontSize: 13, color: T.muted, textAlign: "center", padding: 40 }}>Caricamento...</div>;

  // ── DETTAGLIO COMMESSA ────────────────────────────────────────────
  if (selectedCommessa) {
    const stat = commessaStats.find(s => s.commessa.id === selectedCommessa.id);
    if (!stat) return null;
    const c = stat.commessa;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button onClick={() => setSelectedCommessa(null)} style={{ background: "none", border: `0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, cursor: "pointer", color: T.muted, padding: "6px 12px", ...mono, fontSize: 12, textTransform: "uppercase" }}>← Analisi</button>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ fontSize: 18, fontWeight: 600, color: T.ink, letterSpacing: "-0.02em" }}>{c.nome_commessa}</div>
              {c.numero_offerta && <span style={{ ...mono, fontSize: 12, color: T.muted, border: `1px solid ${T.border}`, borderRadius: T.radiusSm, padding: "2px 6px" }}>{c.numero_offerta}</span>}
              {c.archived && <span style={{ ...mono, fontSize: 12, color: "#854d0e", background: "#fefce8", padding: "2px 8px", borderRadius: 2 }}>ARCHIVIATA</span>}
            </div>
            <div style={{ ...mono, fontSize: 12, color: T.muted, marginTop: 2 }}>{c.cliente || "—"}</div>
          </div>
        </div>

        {/* KPI riga 1 */}
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(3,1fr)", gap: 10 }}>
          {[
            { l: "Valore base offerta",    v: stat.valoreBase,   color: T.ink,   sub: "senza IVA / contributi" },
            ...(stat.valoreTotale !== stat.valoreBase ? [{ l: "Valore con IVA/contributi", v: stat.valoreTotale, color: T.ink }] : []),
            { l: "Incassato", v: stat.incassato, color: T.green, sub: stat.valoreBase > 0 ? `${((stat.incassato / stat.valoreBase) * 100).toFixed(0)}% del valore base` : undefined },
          ].map(k => (
            <div key={k.l} style={{ background: T.surface, border: `1px solid ${T.border}`, padding: "16px 20px", borderRadius: T.radius, backdropFilter: T.blurSm, WebkitBackdropFilter: T.blurSm, boxShadow: T.shadow }}>
              <div style={{ ...lbl, marginBottom: 8 }}>{k.l}</div>
              <div style={{ fontSize: 22, fontWeight: 600, letterSpacing: "-0.03em", color: k.color }}>{currency(k.v, 2)}</div>
              {k.sub && <div style={{ ...mono, fontSize: 12, color: T.muted, marginTop: 4 }}>{k.sub}</div>}
            </div>
          ))}
        </div>
        {/* KPI riga 2 */}
        <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(3,1fr)", gap: 10 }}>
          {[
            { l: "Costo ore interne", v: stat.costoOre,     color: T.navy },
            { l: "Costi esterni",     v: stat.costoEsterni, color: T.muted },
            { l: "Margine stimato",   v: stat.margine,      color: stat.margine >= 0 ? T.green : T.red, sub: stat.marginePerc != null ? `${stat.marginePerc.toFixed(1)}%` : undefined },
          ].map(k => (
            <div key={k.l} style={{ background: T.surface, border: `1px solid ${T.border}`, padding: "16px 20px", borderRadius: T.radius, backdropFilter: T.blurSm, WebkitBackdropFilter: T.blurSm, boxShadow: T.shadow }}>
              <div style={{ ...lbl, marginBottom: 8 }}>{k.l}</div>
              <div style={{ fontSize: 20, fontWeight: 600, letterSpacing: "-0.03em", color: k.color }}>{currency(k.v, 2)}</div>
              {k.sub && <div style={{ ...mono, fontSize: 12, color: T.muted, marginTop: 4 }}>{k.sub}</div>}
            </div>
          ))}
        </div>

        {/* Costo ore interne */}
        <div style={{ background: T.surface, border: `1px solid ${T.border}`, borderRadius: T.radius, backdropFilter: T.blurSm, WebkitBackdropFilter: T.blurSm, boxShadow: T.shadow }}>
          <div style={{ padding: "16px 20px", borderBottom: `0.5px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: T.ink }}>Costo ore interne</div>
            <div style={{ ...mono, fontSize: 12, color: T.muted }}>{fmtOre(stat.oreTotali)} ore totali{!c.project_id && <span style={{ marginLeft: 8 }}>(nessun progetto collegato)</span>}</div>
          </div>
          {stat.membroBreakdown.length === 0
            ? <div style={{ padding: "32px 0", textAlign: "center", ...mono, fontSize: 13, color: T.muted }}>Nessuna ora registrata</div>
            : <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr>
                  {["Membro","Ore","Costo/ora","Costo totale","% del costo"].map(h => <th key={h} style={thSt}>{h}</th>)}
                </tr></thead>
                <tbody>
                  {stat.membroBreakdown.map(m => (
                    <tr key={m.id}>
                      <td style={tdSt}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <div style={{ width: 24, height: 24, borderRadius: "50%", background: m.color || T.navy, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 600, color: "#fff", flexShrink: 0 }}>{(m.user_name || "?").slice(0, 2).toUpperCase()}</div>
                          <div style={{ fontSize: 13, fontWeight: 600, color: T.ink }}>{m.user_name || m.user_email}</div>
                        </div>
                      </td>
                      <td style={{ ...tdSt, ...mono, fontSize: 12 }}>{fmtOre(m.ore)}</td>
                      <td style={{ ...tdSt, ...mono, fontSize: 12, color: T.muted }}>{Number(editCosti[m.id] || m.costo_orario || 0) > 0 ? currency(Number(editCosti[m.id] || m.costo_orario), 2) + "/h" : <span style={{ color: T.muted, fontSize: 12 }}>non impostato</span>}</td>
                      <td style={{ ...tdSt, ...mono, fontSize: 13, fontWeight: 600, color: T.navy }}>{currency(m.costo, 2)}</td>
                      <td style={tdSt}>
                        {stat.costoOre > 0
                          ? <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <div style={{ flex: 1, height: 4, background: T.border, maxWidth: 80 }}><div style={{ height: 4, background: T.navy, width: `${(m.costo / stat.costoOre) * 100}%` }} /></div>
                              <span style={{ ...mono, fontSize: 12, color: T.muted }}>{((m.costo / stat.costoOre) * 100).toFixed(0)}%</span>
                            </div>
                          : "—"}
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td colSpan={3} style={{ ...tdSt, fontWeight: 600, color: T.ink }}>Totale ore interne</td>
                    <td style={{ ...tdSt, ...mono, fontSize: 14, fontWeight: 600, color: T.navy }}>{currency(stat.costoOre, 2)}</td>
                    <td style={tdSt} />
                  </tr>
                </tbody>
              </table>
          }
        </div>

        {/* Costi esterni */}
        {stat.costoEsterni > 0 && (() => {
          const ceRows = costiExtra.filter(x => x.commessa_id === c.id);
          const coRows = collab.filter(x => x.commessa_id === c.id);
          return (
            <div style={{ background: T.surface, border: `1px solid ${T.border}`, borderRadius: T.radius, backdropFilter: T.blurSm, WebkitBackdropFilter: T.blurSm, boxShadow: T.shadow }}>
              <div style={{ padding: "16px 20px", borderBottom: `0.5px solid ${T.border}` }}><div style={{ fontSize: 14, fontWeight: 600, color: T.ink }}>Costi esterni</div></div>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr>{["Tipo","Importo"].map(h => <th key={h} style={thSt}>{h}</th>)}</tr></thead>
                <tbody>
                  {ceRows.map((x, i) => <tr key={`ce-${i}`}><td style={tdSt}>Costo extra</td><td style={{ ...tdSt, ...mono, fontSize: 12, color: T.red }}>{currency(x.importo, 2)}</td></tr>)}
                  {coRows.map((x, i) => <tr key={`co-${i}`}><td style={tdSt}>Collaboratore esterno</td><td style={{ ...tdSt, ...mono, fontSize: 12, color: T.red }}>{currency(x.importo, 2)}</td></tr>)}
                  <tr><td style={{ ...tdSt, fontWeight: 600 }}>Totale esterni</td><td style={{ ...tdSt, ...mono, fontSize: 14, fontWeight: 600, color: T.red }}>{currency(stat.costoEsterni, 2)}</td></tr>
                </tbody>
              </table>
            </div>
          );
        })()}

        {/* Costi interni */}
        {costiInterni.filter(x => x.commessa_id === c.id).length > 0 && (
          <div style={{ background: T.surface, border: `1px solid ${T.border}`, borderRadius: T.radius, backdropFilter: T.blurSm, WebkitBackdropFilter: T.blurSm, boxShadow: T.shadow }}>
            <div style={{ padding: "16px 20px", borderBottom: `0.5px solid ${T.border}` }}><div style={{ fontSize: 14, fontWeight: 600, color: T.ink }}>Costi interni</div></div>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr>{["Membro","Descrizione","Data","Importo"].map(h => <th key={h} style={thSt}>{h}</th>)}</tr></thead>
              <tbody>
                {costiInterni.filter(x => x.commessa_id === c.id).map(x => (
                  <tr key={x.id}>
                    <td style={tdSt}>{x.nome_membro || "—"}</td>
                    <td style={tdSt}>{x.descrizione}</td>
                    <td style={{ ...tdSt, ...mono, fontSize: 13, color: T.muted }}>{x.data ? new Date(x.data).toLocaleDateString("it-IT") : "—"}</td>
                    <td style={{ ...tdSt, ...mono, fontSize: 12, fontWeight: 600, color: T.red }}>{currency(x.importo, 2)}</td>
                  </tr>
                ))}
                <tr><td colSpan={3} style={{ ...tdSt, fontWeight: 600 }}>Totale costi interni</td><td style={{ ...tdSt, ...mono, fontSize: 14, fontWeight: 600, color: T.red }}>{currency(stat.costoInterno, 2)}</td></tr>
              </tbody>
            </table>
          </div>
        )}

        {/* Riepilogo */}
        <div style={{ background: T.surface, border: `1px solid ${T.border}`, borderRadius: T.radiusSm, padding: "20px 24px" }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: T.ink, marginBottom: 16 }}>Riepilogo economico</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, maxWidth: 400 }}>
            {[
              ["Valore base offerta", currency(stat.valoreBase, 2), T.ink],
              ...(stat.valoreTotale !== stat.valoreBase ? [["  + IVA / contributi", currency(stat.valoreTotale, 2), T.muted]] : []),
              ["Incassato",           currency(stat.incassato, 2),    T.green],
              ["− Costo ore interne", currency(stat.costoOre, 2),     T.navy],
              ["− Costi esterni",     currency(stat.costoEsterni, 2), T.muted],
              ["− Costi interni",     currency(stat.costoInterno, 2), T.muted],
            ].map(([l, v, col]) => (
              <div key={l} style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", borderBottom: `0.5px solid ${T.border}` }}>
                <span style={{ ...mono, fontSize: 13, color: T.muted }}>{l}</span>
                <span style={{ ...mono, fontSize: 12, fontWeight: 600, color: col }}>{v}</span>
              </div>
            ))}
            <div style={{ display: "flex", justifyContent: "space-between", padding: "10px 0", marginTop: 4 }}>
              <span style={{ fontSize: 14, fontWeight: 600, color: T.ink }}>Margine stimato</span>
              <div style={{ textAlign: "right" }}>
                <span style={{ fontSize: 18, fontWeight: 600, color: stat.margine >= 0 ? T.green : T.red }}>{currency(stat.margine, 2)}</span>
                {stat.marginePerc != null && <div style={{ ...mono, fontSize: 12, color: T.muted }}>{stat.marginePerc.toFixed(1)}%</div>}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── LISTA COMMESSE ────────────────────────────────────────────────
  const q        = search.trim().toLowerCase();
  const filtered = commessaStats.filter(({ commessa: c }) => !q || (c.nome_commessa || "").toLowerCase().includes(q) || (c.cliente || "").toLowerCase().includes(q) || (c.numero_offerta || "").toLowerCase().includes(q));
  const sorted   = [...filtered].sort((a, b) => {
    const getVal = row => sortCol === "nome" ? (row.commessa.nome_commessa || "").toLowerCase() : Number(row[sortCol]) || 0;
    const vA = getVal(a), vB = getVal(b);
    return vA < vB ? (sortAsc ? -1 : 1) : vA > vB ? (sortAsc ? 1 : -1) : 0;
  });

  const totOre       = commessaStats.reduce((s, p) => s + p.oreTotali, 0);
  const totCosto     = commessaStats.reduce((s, p) => s + p.costoTotale, 0);
  const totValore    = commessaStats.reduce((s, p) => s + p.valoreBase, 0);
  const totIncassato = commessaStats.reduce((s, p) => s + p.incassato, 0);
  const totMargine   = totValore - totCosto;

  const marginePercTot = totValore > 0 ? (totMargine / totValore) * 100 : null;
  const totCostoOre = commessaStats.reduce((s, p) => s + p.costoOre, 0);
  const totEsterni  = commessaStats.reduce((s, p) => s + p.costoEsterni, 0);
  const totInterni  = commessaStats.reduce((s, p) => s + p.costoInterno, 0);
  const daGuardare  = commessaStats.filter(s => s.valoreBase > 0 && (s.marginePerc ?? 0) < 20).sort((a, b) => (a.marginePerc ?? 0) - (b.marginePerc ?? 0));
  const ORDINI = [["margine", "Margine"], ["marginePerc", "Margine %"], ["valoreBase", "Valore"], ["costoTotale", "Costo"], ["oreTotali", "Ore"], ["nome", "Nome"]];

  return (
    <div className="asm-split">
      <div className="asm-split-main">
        {isMobile && (
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Cerca commessa…"
            style={{ fontFamily: "var(--font-ui)", fontSize: 15, height: 40, padding: "0 14px", border: `0.5px solid ${T.borderMd}`, background: T.surface, color: T.ink, outline: "none", borderRadius: 12, width: "100%", marginBottom: 12, boxSizing: "border-box" }} />
        )}
        <div className="glass-card" style={{ padding: 0, overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 20px", borderBottom: `0.5px solid ${T.border}` }}>
            <div style={{ fontSize: 15, fontWeight: 650, color: T.ink, whiteSpace: "nowrap" }}>{sorted.length} {sorted.length === 1 ? "commessa" : "commesse"}</div>
            <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8 }}>
              {!isMobile && <span style={{ fontSize: 13, color: T.muted }}>Ordina per</span>}
              <PillSelect T={T} value={sortCol} onChange={v => { setSortCol(v); setSortAsc(v === "nome"); }} options={ORDINI} />
              <button onClick={() => setSortAsc(p => !p)} title={sortAsc ? "Crescente" : "Decrescente"}
                style={{ width: 36, height: 36, border: `0.5px solid ${T.borderMd}`, background: T.surface, color: T.ink, cursor: "pointer", fontSize: 15 }}>{sortAsc ? "↑" : "↓"}</button>
            </div>
          </div>
          {sorted.length === 0
            ? <div style={{ padding: "48px 20px", textAlign: "center", color: T.muted, fontSize: 15 }}>{q ? `Nessun risultato per "${search}"` : "Nessuna commessa in questo periodo"}</div>
            : sorted.map(({ commessa: c, oreTotali, costoTotale, valoreBase, incassato, margine, marginePerc }) => {
                const base = Math.max(valoreBase, costoTotale, 1);
                const wCosto = Math.min(costoTotale, valoreBase) / base * 100;
                const wMarg  = Math.max(valoreBase - costoTotale, 0) / base * 100;
                const wOver  = Math.max(costoTotale - valoreBase, 0) / base * 100;
                const colM = marginePerc == null ? T.muted : marginePerc < 0 ? T.red : marginePerc < 20 ? "#b45309" : T.green;
                return (
                  <div key={c.id} className="glass-row" onClick={() => setSelectedCommessa(c)}
                    style={{ display: "grid", gridTemplateColumns: isMobile ? "minmax(0,1fr) auto" : "minmax(0,1fr) minmax(0,1.1fr) 130px 14px", alignItems: "center", gap: isMobile ? 10 : 20, padding: "14px 20px", borderBottom: `0.5px solid ${T.border}`, cursor: "pointer" }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 15, fontWeight: 600, color: T.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.nome_commessa || "—"}</div>
                      <div style={{ fontSize: 13, color: T.muted, marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {[c.cliente, c.numero_offerta, c.archived ? "archiviata" : null].filter(Boolean).join(" · ") || "—"}
                      </div>
                    </div>
                    {!isMobile && (
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: "flex", height: 8, borderRadius: 99, overflow: "hidden", background: T.border }}>
                          <div style={{ width: `${wCosto}%`, background: T.navy }} />
                          <div style={{ width: `${wMarg}%`, background: T.green, opacity: 0.85 }} />
                          <div style={{ width: `${wOver}%`, background: T.red }} />
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 6, fontSize: 13, color: T.muted, whiteSpace: "nowrap" }}>
                          <span>Costo {currency(costoTotale)} · {fmtOre(oreTotali)} h</span>
                          <span>su {currency(valoreBase)}</span>
                        </div>
                      </div>
                    )}
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: 17, fontWeight: 700, letterSpacing: "-0.02em", color: margine >= 0 ? T.ink : T.red, whiteSpace: "nowrap" }}>{currency(margine)}</div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: colM, marginTop: 2 }}>{marginePerc != null ? `${marginePerc.toFixed(0)}% margine` : "senza valore"}</div>
                    </div>
                    {!isMobile && <span style={{ color: T.muted, fontSize: 18 }}>›</span>}
                  </div>
                );
              })}
        </div>
        <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginTop: 10, padding: "0 4px", fontSize: 13, color: T.muted }}>
          <span><span style={{ display: "inline-block", width: 10, height: 10, borderRadius: "50%", background: T.navy, marginRight: 6 }} />Costi (ore + esterni + interni)</span>
          <span><span style={{ display: "inline-block", width: 10, height: 10, borderRadius: "50%", background: T.green, marginRight: 6 }} />Margine</span>
          <span><span style={{ display: "inline-block", width: 10, height: 10, borderRadius: "50%", background: T.red, marginRight: 6 }} />Sforato</span>
        </div>
      </div>

      <div className="asm-split-aside">
        <div className="glass-card" style={{ padding: 20 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            <Anello T={T} perc={marginePercTot ?? 0} color={totMargine >= 0 ? T.green : T.red} label={marginePercTot != null ? `${marginePercTot.toFixed(0)}%` : "—"} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 13, color: T.muted }}>Margine complessivo</div>
              <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-0.03em", color: totMargine >= 0 ? T.ink : T.red }}>{currency(totMargine)}</div>
            </div>
          </div>
          <div style={{ marginTop: 16, display: "flex", flexDirection: "column" }}>
            {[
              ["Valore commesse", currency(totValore), T.ink, true],
              ["Costo ore", currency(totCostoOre), T.muted],
              ["Costi esterni", currency(totEsterni), T.muted],
              ["Costi interni", currency(totInterni), T.muted],
              ["Costo totale", currency(totCosto), T.navy, true],
              ["Incassato", currency(totIncassato), T.green, true],
              ["Ore lavorate", `${fmtOre(totOre)} h`, T.ink, true],
            ].map(([l, v, col, forte]) => (
              <div key={l} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderTop: `0.5px solid ${T.border}`, fontSize: forte ? 15 : 14 }}>
                <span style={{ color: forte ? T.ink : T.muted, paddingLeft: forte ? 0 : 12 }}>{l}</span>
                <span style={{ fontWeight: forte ? 650 : 500, color: col }}>{v}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="glass-card" style={{ padding: 20 }}>
          <div style={{ fontSize: 15, fontWeight: 650, color: T.ink, marginBottom: 4 }}>{daGuardare.length ? "Da tenere d'occhio" : "Tutto in salute"}</div>
          <div style={{ fontSize: 13, color: T.muted, marginBottom: daGuardare.length ? 10 : 0 }}>
            {daGuardare.length ? "Commesse con margine sotto il 20%." : "Nessuna commessa sotto il 20% di margine."}
          </div>
          {daGuardare.slice(0, 5).map(s => (
            <button key={s.commessa.id} onClick={() => setSelectedCommessa(s.commessa)}
              style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "8px 0", background: "none", border: "none", borderTop: `0.5px solid ${T.border}`, cursor: "pointer", fontFamily: "var(--font-ui)", textAlign: "left" }}>
              <span style={{ fontSize: 14, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.commessa.nome_commessa}</span>
              <span style={{ fontSize: 14, fontWeight: 650, color: (s.marginePerc ?? 0) < 0 ? T.red : "#b45309", flexShrink: 0 }}>{(s.marginePerc ?? 0).toFixed(0)}%</span>
            </button>
          ))}
        </div>
      </div>

      {/* Panel costi orari */}
      {costiPanel && (
        <div style={{ position: "fixed", inset: 0, zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 16, background: "rgba(14,14,13,0.5)" }}>
          <div style={{ width: "100%", maxWidth: 480, background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.glassBorder}`, boxShadow: T.shadowLg, borderRadius: T.radiusLg, padding: 28, maxHeight: "85vh", overflowY: "auto" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 20 }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 600, color: T.ink }}>Costi orari del team</div>
                <div style={{ ...mono, fontSize: 12, color: T.muted, marginTop: 2 }}>Imposta il costo orario per ogni membro</div>
              </div>
              <button onClick={() => setCostiPanel(false)} style={{ background: "none", border: "none", cursor: "pointer", color: T.muted, fontSize: 20 }}>×</button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 24 }}>
              {members.map(m => (
                <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", background: T.surface2, border: `1px solid ${T.border}` }}>
                  <div style={{ width: 32, height: 32, borderRadius: "50%", background: m.color || T.navy, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 600, color: "#fff", flexShrink: 0 }}>{(m.user_name || "?").slice(0, 2).toUpperCase()}</div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: T.ink }}>{m.user_name || m.user_email}</div>
                    <div style={{ ...mono, fontSize: 12, color: T.muted }}>{m.user_email}</div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span style={{ ...mono, fontSize: 13, color: T.muted }}>€</span>
                    <input type="number" min={0} step={0.5} value={editCosti[m.id] ?? 0} onChange={e => setEditCosti(p => ({ ...p, [m.id]: e.target.value }))}
                      style={{ width: 70, padding: "6px 8px", border: `0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: T.inputBg, color: T.inputText, fontSize: 13, ...mono, outline: "none", textAlign: "right" }} />
                    <span style={{ ...mono, fontSize: 13, color: T.muted }}>/h</span>
                  </div>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, paddingTop: 16, borderTop: `0.5px solid ${T.border}` }}>
              <button onClick={() => setCostiPanel(false)} style={{ border: `0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: "transparent", color: T.ink, ...mono, fontSize: 13, padding: "8px 20px", cursor: "pointer" }}>Annulla</button>
              <button onClick={handleSaveCosti} disabled={savingCosti} style={{ background: T.navy, border: "none", color: T.bg, ...mono, fontSize: 13, padding: "8px 20px", cursor: savingCosti ? "not-allowed" : "pointer", opacity: savingCosti ? 0.6 : 1, borderRadius: T.radiusSm }}>
                <ProgressLabel busy={savingCosti} busyLabel="Salvataggio">Salva costi</ProgressLabel>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── TAB 4: Statistiche offerte ────────────────────────────────────
// Analisi aggregata sulle offerte: medie per stato, conversione, sconto,
// tempo medio di accettazione (proxy: data_commessa − data_offerta, solo
// accettate, perché non esiste una data di esito salvata) e viste per
// mese e per cliente.
function StatOfferte({ offerte, commesse, vociTemplate, incassatoPerCommessa, studioId, isOwner, T, anno, isMobile }) {
  const mono = { fontFamily: "var(--font-ui)" };
  const media = arr => (arr.length ? arr.reduce((s, x) => s + x, 0) / arr.length : 0);
  const imp   = o => Number(o.importo_offerta_base) || 0;
  const gg    = " gg";

  // Voci attive di un'offerta con prezzo normalizzato (annulla lo sconto se già
  // applicato ai prezzi), come nella tab Offerte: serve per la conversione/valore
  // per prestazione.
  const normVoci = (o) => {
    const sconto = Number(o.sconto) || 0;
    const voci = Array.isArray(o.voci) && o.voci.length > 0
      ? o.voci : [{ nome: o.nome_offerta || "Prestazione", prezzo: Number(o.importo_offerta_base) || 0, attiva: true }];
    const attive = voci.filter(v => v.attiva !== false);
    const lordi = attive.reduce((s, v) => s + Number(v.prezzo || 0), 0);
    const alreadyDisc = sconto > 0 && Math.abs(lordi - Number(o.importo_offerta_base)) < 0.5;
    return attive.map(v => ({
      nome: (v.nome || "—").trim(),
      prezzo: alreadyDisc ? Math.round(Number(v.prezzo || 0) / (1 - sconto / 100) * 100) / 100 : Number(v.prezzo || 0),
    }));
  };

  // data_commessa per id commessa: serve per il tempo di accettazione (proxy)
  const commessaDataById = useMemo(() => {
    const m = {};
    for (const c of commesse) m[c.id] = c.data_commessa || c.created_at || null;
    return m;
  }, [commesse]);

  // Valore contratto per id commessa: è la FONTE DI VERITÀ del valore accettato
  // (l'offerta può avere importo_offerta_base stale se accettata a prezzo
  // negoziato senza "aggiorna offerta"). Coerente con le tab Commesse/Economica.
  const commessaValById = useMemo(() => {
    const m = {};
    for (const c of commesse) m[c.id] = Number(c.importo_offerta_base) || Number(c.importo_totale) || 0;
    return m;
  }, [commesse]);
  // Valore di un'offerta accettata: quello della commessa collegata se esiste,
  // altrimenti il campo dell'offerta.
  const valAccettata = (o) => (o.commessa_id && commessaValById[o.commessa_id] != null ? commessaValById[o.commessa_id] : imp(o));

  const off = useMemo(
    () => (anno === 0 ? offerte : offerte.filter(o => new Date(o.data_offerta || o.created_at).getFullYear() === anno)),
    [offerte, anno]
  );

  const accettate = useMemo(() => off.filter(o => o.stato === "accettata"), [off]);
  const rifiutate = useMemo(() => off.filter(o => o.stato === "rifiutata"), [off]);
  const inCorso   = useMemo(() => off.filter(o => o.stato === "offerta"), [off]);

  const stats = useMemo(() => {
    const impTutte = off.map(imp).filter(x => x > 0);
    const impAcc   = accettate.map(valAccettata).filter(x => x > 0);
    const impRif   = rifiutate.map(imp).filter(x => x > 0);

    // tempo di accettazione (giorni): data_commessa − data_offerta
    const giorni = [];
    for (const o of accettate) {
      const dc = o.commessa_id ? commessaDataById[o.commessa_id] : null;
      if (!o.data_offerta || !dc) continue;
      const d1 = new Date(o.data_offerta), d2 = new Date(dc);
      if (isNaN(d1) || isNaN(d2)) continue;
      const d = Math.round((d2 - d1) / 86400000);
      if (d >= 0) giorni.push(d);
    }
    giorni.sort((a, b) => a - b);
    const tempoMedio   = giorni.length ? Math.round(media(giorni)) : null;
    const tempoMediano = giorni.length ? giorni[Math.floor((giorni.length - 1) / 2)] : null;

    const scontoDi = arr => (arr.length ? media(arr.map(o => Number(o.sconto) || 0)) : 0);

    return {
      nTot: off.length, nAcc: accettate.length, nRif: rifiutate.length, nCorso: inCorso.length,
      mediaTutte: media(impTutte), mediaAcc: media(impAcc), mediaRif: media(impRif),
      valTot: off.reduce((s, o) => s + (o.stato === "accettata" ? valAccettata(o) : imp(o)), 0),
      valAcc: accettate.reduce((s, o) => s + valAccettata(o), 0),
      valRif: rifiutate.reduce((s, o) => s + imp(o), 0),
      valCorso: inCorso.reduce((s, o) => s + imp(o), 0),
      conversione: off.length > 0 ? Math.round((accettate.length / off.length) * 100) : null,
      tempoMedio, tempoMediano, nConTempo: giorni.length,
      scontoMedio: scontoDi(off), scontoAcc: scontoDi(accettate), scontoRif: scontoDi(rifiutate),
    };
  }, [off, accettate, rifiutate, inCorso, commessaDataById, commessaValById]);

  // andamento: per mese (anno scelto) o per anno (tutti gli anni)
  const trend = useMemo(() => {
    if (anno === 0) {
      const perY = new Map();
      for (const o of off) {
        const y = new Date(o.data_offerta || o.created_at).getFullYear();
        if (!y) continue;
        if (!perY.has(y)) perY.set(y, { label: String(y), offerte: 0, accettate: 0 });
        const e = perY.get(y); e.offerte++; if (o.stato === "accettata") e.accettate++;
      }
      return [...perY.values()].sort((a, b) => Number(a.label) - Number(b.label));
    }
    const m = MONTHS.map(x => ({ label: x, offerte: 0, accettate: 0 }));
    for (const o of off) {
      const d = new Date(o.data_offerta || o.created_at);
      if (isNaN(d)) continue;
      m[d.getMonth()].offerte++; if (o.stato === "accettata") m[d.getMonth()].accettate++;
    }
    return m;
  }, [off, anno]);

  // riepilogo per cliente (ordinato per valore accettato)
  const perCliente = useMemo(() => {
    const map = {};
    for (const o of off) {
      const k = (o.cliente || "—").trim() || "—";
      if (!map[k]) map[k] = { cliente: k, n: 0, acc: 0, rif: 0, valAcc: 0 };
      const e = map[k]; e.n++;
      if (o.stato === "accettata") { e.acc++; e.valAcc += valAccettata(o); }
      else if (o.stato === "rifiutata") e.rif++;
    }
    return Object.values(map)
      .map(e => ({ ...e, tasso: e.n > 0 ? Math.round((e.acc / e.n) * 100) : null }))
      .sort((a, b) => b.valAcc - a.valAcc || b.n - a.n);
  }, [off, commessaValById]);

  // Incassato sulle accettate: offerta accettata → commessa collegata → incassato
  // (incrocia offerte, commesse e pagamenti già calcolati a monte).
  const incassato = useMemo(() => {
    const map = incassatoPerCommessa || {};
    return accettate.reduce((s, o) => s + (o.commessa_id ? (Number(map[o.commessa_id]) || 0) : 0), 0);
  }, [accettate, incassatoPerCommessa]);

  // Conversione e valore per prestazione (voce del template): incrocia le voci
  // dentro le offerte con lo stato. Ogni voce conta una volta per offerta.
  const perVoce = useMemo(() => {
    const map = {};
    for (const t of (vociTemplate || [])) map[t.nome.trim().toLowerCase()] = { nome: t.nome, order: t.order ?? 0, n: 0, acc: 0, valOff: 0, valAcc: 0 };
    for (const o of off) {
      // aggrega il prezzo per prestazione DENTRO l'offerta, così ogni voce conta
      // una sola volta per offerta anche se comparisse duplicata.
      const perNome = {};
      for (const v of normVoci(o)) {
        const k = v.nome.toLowerCase();
        if (!map[k]) continue; // solo voci del template (coerente con la tab Offerte)
        perNome[k] = (perNome[k] || 0) + v.prezzo;
      }
      for (const k of Object.keys(perNome)) {
        const e = map[k];
        e.n++; e.valOff += perNome[k];
        if (o.stato === "accettata") { e.acc++; e.valAcc += perNome[k]; }
      }
    }
    return Object.values(map)
      .filter(e => e.n > 0)
      .map(e => ({
        ...e,
        tasso: e.n > 0 ? Math.round((e.acc / e.n) * 100) : null,
        mediaOff: e.n > 0 ? e.valOff / e.n : 0,
        mediaAcc: e.acc > 0 ? e.valAcc / e.acc : 0,
      }))
      .sort((a, b) => (b.tasso ?? -1) - (a.tasso ?? -1) || b.n - a.n);
  }, [off, vociTemplate]);

  // Conversione per fascia di importo: incrocia il valore con lo stato.
  const perFascia = useMemo(() => {
    const FASCE = [
      { label: "< 5k",    min: 0,     max: 5000 },
      { label: "5–15k",   min: 5000,  max: 15000 },
      { label: "15–30k",  min: 15000, max: 30000 },
      { label: "30–50k",  min: 30000, max: 50000 },
      { label: "> 50k",   min: 50000, max: Infinity },
    ];
    return FASCE.map(f => {
      const inF = off.filter(o => { const v = imp(o); return v >= f.min && v < f.max; });
      const acc = inF.filter(o => o.stato === "accettata").length;
      return { label: f.label, n: inF.length, acc, tasso: inF.length > 0 ? Math.round((acc / inF.length) * 100) : null };
    }).filter(f => f.n > 0);
  }, [off]);

  const pctIncassato = stats.valAcc > 0 ? Math.round((incassato / stats.valAcc) * 100) : null;

  // ── Margine sulle offerte accettate (solo owner) ────────────────────────────
  // Incrocia offerta accettata → commessa → costi reali (ore×costo_orario +
  // costi esterni/interni), come la tab Economica. Dati caricati a parte perché
  // sensibili e non necessari alle altre statistiche.
  const [eco, setEco] = useState(null);
  useEffect(() => {
    if (!isOwner || !studioId) return;
    let alive = true;
    (async () => {
      const [{ data: mem }, { data: ce }, { data: co }, { data: ci }] = await Promise.all([
        supabase.from("team_members").select("id,costo_orario").eq("studio", studioId).eq("active", true),
        supabase.from("costi_extra").select("commessa_id,importo").eq("studio", studioId).is("deleted_at", null),
        supabase.from("collaboratori_esterni").select("commessa_id,importo").eq("studio", studioId),
        supabase.from("costi_interni").select("commessa_id,importo").eq("studio", studioId).is("deleted_at", null),
      ]);
      const projectIds = [...new Set(commesse.map(c => c.project_id).filter(Boolean))];
      const ts = [];
      if (projectIds.length) {
        const PAGE = 1000;
        for (let from = 0; ; from += PAGE) {
          const { data: page, error } = await supabase.from("timesheet")
            .select("project_id,hours,team_member").in("project_id", projectIds)
            .is("deleted_at", null).order("id", { ascending: true }).range(from, from + PAGE - 1);
          if (error) break;
          ts.push(...(page ?? []));
          if (!page || page.length < PAGE) break;
        }
      }
      if (alive) setEco({ members: mem ?? [], timesheet: ts, costiExtra: ce ?? [], collab: co ?? [], costiInterni: ci ?? [] });
    })();
    return () => { alive = false; };
  }, [isOwner, studioId, commesse]);

  const margineStats = useMemo(() => {
    if (!eco) return null;
    const rateById = {}; eco.members.forEach(m => { rateById[m.id] = Number(m.costo_orario) || 0; });
    const costoOreByProject = {};
    eco.timesheet.forEach(t => { costoOreByProject[t.project_id] = (costoOreByProject[t.project_id] || 0) + Number(t.hours || 0) * (rateById[t.team_member] || 0); });
    const sumBy = (arr, id) => arr.filter(x => x.commessa_id === id).reduce((s, x) => s + Number(x.importo || 0), 0);
    const commById = {}; commesse.forEach(c => { commById[c.id] = c; });
    const perc = [];
    let margineTot = 0, valoreTot = 0;
    for (const o of accettate) {
      const c = o.commessa_id ? commById[o.commessa_id] : null;
      if (!c) continue;
      const valoreBase = Number(c.importo_offerta_base) || imp(o) || 0;
      if (valoreBase <= 0) continue;
      const costo = (c.project_id ? (costoOreByProject[c.project_id] || 0) : 0) + sumBy(eco.costiExtra, c.id) + sumBy(eco.collab, c.id) + sumBy(eco.costiInterni, c.id);
      const margine = valoreBase - costo;
      perc.push((margine / valoreBase) * 100);
      margineTot += margine; valoreTot += valoreBase;
    }
    return { n: perc.length, margineMedioPerc: perc.length ? media(perc) : null, margineTot, valoreTot };
  }, [eco, accettate, commesse]);

  // ── Stagionalità della conversione (tasso accettazione per mese/anno) ────────
  const stagionalita = useMemo(() => {
    // Conversione = accettate / totale offerte del periodo (coerente con il resto).
    const toRow = (label, acc, tot) => ({ label, conv: tot > 0 ? Math.round((acc / tot) * 100) : null });
    if (anno === 0) {
      const perY = new Map();
      for (const o of offerte) {
        const y = new Date(o.data_offerta || o.created_at).getFullYear(); if (!y) continue;
        if (!perY.has(y)) perY.set(y, { acc: 0, tot: 0, label: String(y) });
        const e = perY.get(y); e.tot++; if (o.stato === "accettata") e.acc++;
      }
      return [...perY.values()].sort((a, b) => Number(a.label) - Number(b.label)).map(e => toRow(e.label, e.acc, e.tot));
    }
    const m = MONTHS.map(x => ({ label: x, acc: 0, tot: 0 }));
    for (const o of off) {
      const d = new Date(o.data_offerta || o.created_at); if (isNaN(d)) continue;
      m[d.getMonth()].tot++; if (o.stato === "accettata") m[d.getMonth()].acc++;
    }
    return m.map(e => toRow(e.label, e.acc, e.tot));
  }, [off, offerte, anno]);

  // ── Confronto anno su anno (ignora il filtro anno) ──────────────────────────
  const perAnno = useMemo(() => {
    const map = {};
    for (const o of offerte) {
      const y = new Date(o.data_offerta || o.created_at).getFullYear(); if (!y) continue;
      if (!map[y]) map[y] = { anno: y, n: 0, acc: 0, rif: 0, valAcc: 0, impAcc: [], giorni: [] };
      const e = map[y]; e.n++;
      if (o.stato === "accettata") {
        e.acc++; const v = valAccettata(o); e.valAcc += v; if (v > 0) e.impAcc.push(v);
        const dc = o.commessa_id ? commessaDataById[o.commessa_id] : null;
        if (o.data_offerta && dc) {
          const d1 = new Date(o.data_offerta), d2 = new Date(dc);
          if (!isNaN(d1) && !isNaN(d2)) { const d = Math.round((d2 - d1) / 86400000); if (d >= 0) e.giorni.push(d); }
        }
      } else if (o.stato === "rifiutata") e.rif++;
    }
    return Object.values(map).map(e => ({
      anno: e.anno, n: e.n, acc: e.acc,
      conversione: e.n > 0 ? Math.round((e.acc / e.n) * 100) : null,
      mediaAcc: e.impAcc.length ? media(e.impAcc) : 0,
      valAcc: e.valAcc,
      tempoMedio: e.giorni.length ? Math.round(media(e.giorni)) : null,
    })).sort((a, b) => b.anno - a.anno);
  }, [offerte, commessaDataById, commessaValById]);

  const thSt = { ...mono, fontSize: 12, color: T.muted, padding: "10px 16px", borderBottom: `0.5px solid ${T.border}`, textAlign: "left", whiteSpace: "nowrap" };
  const tdSt = { ...mono, fontSize: 13, color: T.ink, padding: "10px 16px", borderBottom: `0.5px solid ${T.border}` };

  if (off.length === 0) return (
    <div style={{ ...mono, fontSize: 13, color: T.muted, textAlign: "center", padding: 48 }}>
      Nessuna offerta{anno !== 0 ? ` per il ${anno}` : ""}.
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>

      {/* Sottotitolo con i conteggi */}
      <div style={{ ...mono, fontSize: 12, color: T.muted }}>
        {stats.nTot} offerte · <span style={{ color: STATI.accettata.color }}>{stats.nAcc} accettate</span> · <span style={{ color: STATI.rifiutata.color }}>{stats.nRif} rifiutate</span> · <span style={{ color: STATI.offerta.color }}>{stats.nCorso} in attesa</span>
      </div>

      {/* KPI medie e tassi */}
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(auto-fit, minmax(150px, 1fr))", gap: isMobile ? 8 : 12 }}>
        <KpiCard label="Offerta media"   value={currency(stats.mediaTutte)} T={T} />
        <KpiCard label="Media accettate" value={currency(stats.mediaAcc)} color={STATI.accettata.color} T={T} />
        <KpiCard label="Media rifiutate" value={currency(stats.mediaRif)} color={STATI.rifiutata.color} T={T} />
        <KpiCard label="Accettate sul totale" value={stats.conversione == null ? "—" : `${stats.conversione}%`} T={T} />
        <KpiCard label="Tempo medio accett." value={stats.tempoMedio == null ? "—" : `${stats.tempoMedio}${gg}`} T={T} />
        <KpiCard label="Sconto medio"    value={`${stats.scontoMedio.toFixed(1)}%`} T={T} />
      </div>

      {/* Margine sulle offerte accettate (solo owner) */}
      {isOwner && (
        <Panel title="Margine sulle offerte accettate" T={T}>
          {eco == null
            ? <div style={{ ...mono, fontSize: 13, color: T.muted, textAlign: "center", padding: 24 }}>Carico i costi…</div>
            : !margineStats || margineStats.n === 0
              ? <div style={{ ...mono, fontSize: 13, color: T.muted, textAlign: "center", padding: 24 }}>Nessuna commessa con costi collegata alle accettate.</div>
              : (
                <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "repeat(4, 1fr)", gap: 1, background: T.border }}>
                  {[
                    ["Margine medio", margineStats.margineMedioPerc == null ? "—" : `${margineStats.margineMedioPerc.toFixed(1)}%`, margineStats.margineMedioPerc == null ? T.ink : margineStats.margineMedioPerc >= 0 ? T.green : T.red],
                    ["Margine totale", currency(margineStats.margineTot), margineStats.margineTot >= 0 ? T.green : T.red],
                    ["Valore accettato (con costi)", currency(margineStats.valoreTot), T.ink],
                    ["Commesse valutate", String(margineStats.n), T.ink],
                  ].map(([lab, val, col]) => (
                    <div key={lab} style={{ background: T.surface, padding: "16px 20px" }}>
                      <div style={{ ...mono, fontSize: 12, color: T.muted, marginBottom: 8 }}>{lab}</div>
                      <div style={{ fontFamily: "var(--font-ui)", fontSize: 22, fontWeight: 700, letterSpacing: "-0.03em", color: col, lineHeight: 1 }}>{val}</div>
                    </div>
                  ))}
                </div>
              )}
          <div style={{ ...mono, fontSize: 12, color: T.muted, padding: "10px 20px", borderTop: `1px solid ${T.border}`, background: T.surface2 }}>
            Margine = valore contratto − (ore × costo orario + costi esterni + costi interni). Stessa base della tab Economica.
          </div>
        </Panel>
      )}

      {/* Valori per stato + dettaglio tempo/sconto */}
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1fr", gap: 16, alignItems: isMobile ? "start" : "stretch" }}>
        <Panel title="Valore per stato" T={T}>
          {[
            ["Offerto (totale)", stats.valTot, stats.nTot, T.ink],
            ["Accettato",        stats.valAcc, stats.nAcc, STATI.accettata.color],
            ["Perso (rifiutate)", stats.valRif, stats.nRif, STATI.rifiutata.color],
            ["In attesa",        stats.valCorso, stats.nCorso, STATI.offerta.color],
          ].map(([lab, val, n, col], i) => (
            <div key={lab} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 20px", borderBottom: i < 3 ? `0.5px solid ${T.border}` : "none" }}>
              <div style={{ width: 9, height: 9, borderRadius: "50%", background: col, flexShrink: 0 }} />
              <div style={{ fontFamily: "var(--font-ui)", fontSize: 13, color: T.ink, flex: 1 }}>{lab}</div>
              <div style={{ ...mono, fontSize: 12, color: T.muted }}>{n} off.</div>
              <div style={{ fontFamily: "var(--font-ui)", fontSize: 14, fontWeight: 600, color: col, minWidth: 110, textAlign: "right" }}>{currency(val)}</div>
            </div>
          ))}
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 20px", borderTop: `1px solid ${T.border}`, background: T.surface2 }}>
            <div style={{ ...mono, fontSize: 12, color: T.muted, flex: 1 }}>Incassato sulle accettate</div>
            {pctIncassato != null && <div style={{ ...mono, fontSize: 12, color: T.muted }}>{pctIncassato}%</div>}
            <div style={{ fontFamily: "var(--font-ui)", fontSize: 14, fontWeight: 700, color: T.green, minWidth: 110, textAlign: "right" }}>{currency(incassato)}</div>
          </div>
        </Panel>

        <Panel title="Tempi e sconti" T={T}>
          {[
            ["Tempo medio di accettazione", stats.tempoMedio == null ? "—" : `${stats.tempoMedio} giorni`],
            ["Tempo mediano di accettazione", stats.tempoMediano == null ? "—" : `${stats.tempoMediano} giorni`],
            ["Sconto medio (accettate)", `${stats.scontoAcc.toFixed(1)}%`],
            ["Sconto medio (rifiutate)", `${stats.scontoRif.toFixed(1)}%`],
          ].map(([lab, val], i) => (
            <div key={lab} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 20px", borderBottom: i < 3 ? `0.5px solid ${T.border}` : "none" }}>
              <div style={{ fontFamily: "var(--font-ui)", fontSize: 13, color: T.ink, flex: 1 }}>{lab}</div>
              <div style={{ ...mono, fontSize: 13, fontWeight: 600, color: T.ink }}>{val}</div>
            </div>
          ))}
          <div style={{ ...mono, fontSize: 12, color: T.muted, padding: "10px 20px", borderTop: `1px solid ${T.border}`, background: T.surface2 }}>
            Tempo su {stats.nConTempo} offert{stats.nConTempo === 1 ? "a" : "e"} accettat{stats.nConTempo === 1 ? "a" : "e"} con data disponibile.
          </div>
        </Panel>
      </div>

      {/* Andamento */}
      <Panel T={T}>
        <div style={{ padding: "16px 20px" }}>
          <div style={{ ...mono, fontSize: 12, color: T.muted, marginBottom: 16 }}>
            Offerte emesse e accettate — {anno === 0 ? "tutti gli anni" : anno}
          </div>
          <div style={{ height: 240 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trend}>
                <CartesianGrid stroke={T.border} strokeDasharray="3 3" />
                <XAxis dataKey="label" tick={{ fill: T.muted, fontSize: 12, fontFamily: "var(--font-ui)" }} axisLine={{ stroke: T.border }} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: T.muted, fontSize: 12, fontFamily: "var(--font-ui)" }} axisLine={false} tickLine={false} />
                <Tooltip itemSorter={item => (item.dataKey === "offerte" ? 0 : 1)} contentStyle={{ background: T.surface, border: `1px solid ${T.borderMd}`, borderRadius: 0, fontFamily: "var(--font-ui)", fontSize: 13 }} />
                <Line type="monotone" dataKey="offerte" name="Emesse" stroke={T.navy} strokeWidth={2} dot={{ r: 3, fill: T.navy, strokeWidth: 0 }} activeDot={{ r: 4 }} />
                <Line type="monotone" dataKey="accettate" name="Accettate" stroke={STATI.accettata.color} strokeWidth={2} dot={{ r: 3, fill: STATI.accettata.color, strokeWidth: 0 }} activeDot={{ r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div style={{ display: "flex", gap: 20, marginTop: 10 }}>
            <span style={{ ...mono, fontSize: 12, color: T.muted, display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 2, background: T.navy, display: "inline-block" }} /> Emesse</span>
            <span style={{ ...mono, fontSize: 12, color: T.muted, display: "inline-flex", alignItems: "center", gap: 6 }}><span style={{ width: 10, height: 2, background: STATI.accettata.color, display: "inline-block" }} /> Accettate</span>
          </div>
        </div>
      </Panel>

      {/* Stagionalità: tasso di conversione nel tempo */}
      <Panel T={T}>
        <div style={{ padding: "16px 20px" }}>
          <div style={{ ...mono, fontSize: 12, color: T.muted, marginBottom: 16 }}>
            Tasso di conversione — {anno === 0 ? "per anno" : `per mese, ${anno}`}
          </div>
          <div style={{ height: 220 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={stagionalita}>
                <CartesianGrid stroke={T.border} strokeDasharray="3 3" />
                <XAxis dataKey="label" tick={{ fill: T.muted, fontSize: 12, fontFamily: "var(--font-ui)" }} axisLine={{ stroke: T.border }} tickLine={false} />
                <YAxis domain={[0, 100]} tick={{ fill: T.muted, fontSize: 12, fontFamily: "var(--font-ui)" }} axisLine={false} tickLine={false} tickFormatter={v => `${v}%`} />
                <Tooltip contentStyle={{ background: T.surface, border: `1px solid ${T.borderMd}`, borderRadius: 0, fontFamily: "var(--font-ui)", fontSize: 13 }} formatter={v => [`${v}%`, "Conversione"]} />
                <Line type="monotone" dataKey="conv" name="Conversione" stroke={T.navy} strokeWidth={2} connectNulls dot={{ r: 3, fill: T.navy, strokeWidth: 0 }} activeDot={{ r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div style={{ ...mono, fontSize: 12, color: T.muted, marginTop: 8 }}>Conversione = accettate / offerte totali del periodo (incluse quelle in attesa). I periodi senza offerte non compaiono.</div>
        </div>
      </Panel>

      {/* Confronto anno su anno */}
      {perAnno.length > 1 && (
        <Panel title="Confronto per anno" T={T} style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 560 }}>
            <thead>
              <tr>
                <th style={thSt}>Anno</th>
                <th style={{ ...thSt, textAlign: "right" }}>Offerte</th>
                <th style={{ ...thSt, textAlign: "right" }}>Accettate</th>
                <th style={{ ...thSt, textAlign: "right" }}>Conversione</th>
                <th style={{ ...thSt, textAlign: "right" }}>Offerta media (acc.)</th>
                <th style={{ ...thSt, textAlign: "right" }}>Valore accettato</th>
                <th style={{ ...thSt, textAlign: "right" }}>Tempo medio</th>
              </tr>
            </thead>
            <tbody>
              {perAnno.map(r => (
                <tr key={r.anno}>
                  <td style={{ ...tdSt, fontFamily: "var(--font-ui)", fontSize: 13, fontWeight: 700 }}>{r.anno}</td>
                  <td style={{ ...tdSt, textAlign: "right", color: T.muted }}>{r.n}</td>
                  <td style={{ ...tdSt, textAlign: "right", color: STATI.accettata.color }}>{r.acc}</td>
                  <td style={{ ...tdSt, textAlign: "right", fontWeight: 600 }}>{r.conversione == null ? "—" : `${r.conversione}%`}</td>
                  <td style={{ ...tdSt, textAlign: "right" }}>{currency(r.mediaAcc)}</td>
                  <td style={{ ...tdSt, textAlign: "right", fontWeight: 600 }}>{currency(r.valAcc)}</td>
                  <td style={{ ...tdSt, textAlign: "right", color: T.muted }}>{r.tempoMedio == null ? "—" : `${r.tempoMedio}${gg}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}

      {/* Conversione per prestazione (larghezza piena) */}
      <Panel title="Conversione e valore per prestazione" T={T} style={{ overflowX: "auto" }}>
        {perVoce.length === 0
          ? <div style={{ ...mono, fontSize: 13, color: T.muted, textAlign: "center", padding: 28 }}>Nessuna voce nelle offerte</div>
          : <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 720 }}>
              <thead>
                <tr>
                  <th style={thSt}>Prestazione</th>
                  <th style={{ ...thSt, textAlign: "right" }}>Offerte</th>
                  <th style={{ ...thSt, textAlign: "right" }}>Accett.</th>
                  <th style={{ ...thSt, textAlign: "right" }}>Conv.</th>
                  <th style={{ ...thSt, textAlign: "right" }}>Val. medio offerta</th>
                  <th style={{ ...thSt, textAlign: "right" }}>Val. medio accett.</th>
                  <th style={{ ...thSt, textAlign: "right" }}>Valore accett. tot.</th>
                </tr>
              </thead>
              <tbody>
                {perVoce.map(r => {
                  const delta = r.acc > 0 && r.mediaOff > 0 ? Math.round((r.mediaAcc / r.mediaOff - 1) * 100) : null;
                  return (
                    <tr key={r.nome}>
                      <td style={{ ...tdSt, fontFamily: "var(--font-ui)", fontSize: 13, fontWeight: 600 }}>{r.nome}</td>
                      <td style={{ ...tdSt, textAlign: "right", color: T.muted }}>{r.n}</td>
                      <td style={{ ...tdSt, textAlign: "right", color: STATI.accettata.color }}>{r.acc}</td>
                      <td style={{ ...tdSt, textAlign: "right", fontWeight: 600, color: r.tasso == null ? T.muted : r.tasso >= 50 ? STATI.accettata.color : T.ink }}>{r.tasso == null ? "—" : `${r.tasso}%`}</td>
                      <td style={{ ...tdSt, textAlign: "right" }}>{r.n > 0 ? currency(r.mediaOff) : "—"}</td>
                      <td style={{ ...tdSt, textAlign: "right" }}>
                        {r.acc > 0 ? currency(r.mediaAcc) : "—"}
                        {delta != null && delta !== 0 && <span style={{ ...mono, fontSize: 12, marginLeft: 6, color: delta > 0 ? STATI.accettata.color : STATI.rifiutata.color }}>{delta > 0 ? "+" : ""}{delta}%</span>}
                      </td>
                      <td style={{ ...tdSt, textAlign: "right", fontWeight: 600 }}>{currency(r.valAcc)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
        }
        <div style={{ ...mono, fontSize: 12, color: T.muted, padding: "10px 16px", borderTop: `1px solid ${T.border}`, background: T.surface2 }}>
          Val. medio offerta = media della prestazione su tutte le offerte che la contengono · Val. medio accett. = media sulle sole accettate (con scostamento % rispetto all'offerta).
        </div>
      </Panel>

      {/* Per fascia di importo + per cliente */}
      <div style={{ display: "grid", gridTemplateColumns: isMobile ? "1fr" : "1fr 1.3fr", gap: 16, alignItems: "start" }}>
        <Panel title="Conversione per fascia di importo" T={T} style={{ overflowX: "auto" }}>
          {perFascia.length === 0
            ? <div style={{ ...mono, fontSize: 13, color: T.muted, textAlign: "center", padding: 28 }}>Nessun dato</div>
            : <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 260 }}>
                <thead>
                  <tr>
                    <th style={thSt}>Fascia</th>
                    <th style={{ ...thSt, textAlign: "right" }}>Offerte</th>
                    <th style={{ ...thSt, textAlign: "right" }}>Accett.</th>
                    <th style={{ ...thSt, textAlign: "right" }}>Conv.</th>
                  </tr>
                </thead>
                <tbody>
                  {perFascia.map(r => (
                    <tr key={r.label}>
                      <td style={{ ...tdSt, fontFamily: "var(--font-ui)", fontSize: 13, fontWeight: 600 }}>{r.label}</td>
                      <td style={{ ...tdSt, textAlign: "right", color: T.muted }}>{r.n}</td>
                      <td style={{ ...tdSt, textAlign: "right", color: STATI.accettata.color }}>{r.acc}</td>
                      <td style={{ ...tdSt, textAlign: "right", fontWeight: 600, color: r.tasso == null ? T.muted : r.tasso >= 50 ? STATI.accettata.color : T.ink }}>{r.tasso == null ? "—" : `${r.tasso}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
          }
        </Panel>

        <Panel title="Per cliente" T={T} style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 420 }}>
            <thead>
              <tr>
                <th style={thSt}>Cliente</th>
                <th style={{ ...thSt, textAlign: "right" }}>Offerte</th>
                <th style={{ ...thSt, textAlign: "right" }}>Accettate</th>
                <th style={{ ...thSt, textAlign: "right" }}>Conversione</th>
                <th style={{ ...thSt, textAlign: "right" }}>Valore accettato</th>
              </tr>
            </thead>
            <tbody>
              {perCliente.slice(0, 12).map(r => (
                <tr key={r.cliente}>
                  <td style={{ ...tdSt, fontFamily: "var(--font-ui)", fontSize: 13, fontWeight: 600 }}>{r.cliente}</td>
                  <td style={{ ...tdSt, textAlign: "right", color: T.muted }}>{r.n}</td>
                  <td style={{ ...tdSt, textAlign: "right", color: STATI.accettata.color }}>{r.acc}</td>
                  <td style={{ ...tdSt, textAlign: "right", color: r.tasso == null ? T.muted : T.ink }}>{r.tasso == null ? "—" : `${r.tasso}%`}</td>
                  <td style={{ ...tdSt, textAlign: "right", fontWeight: 600 }}>{currency(r.valAcc)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
    </div>
  );
}

// ── TAB 4: Statistiche (sezioni) ──────────────────────────────────
const STAT_SEZIONI = [
  { key: "offerte",  label: "Offerte" },
  { key: "incassi",  label: "Commesse e incassi" },
  { key: "ore",      label: "Ore" },
  { key: "cantieri", label: "Cantieri" },
];
function TabStatistiche({ sezione, setSezione, ...props }) {
  const { T, studioId, commesse, offerte, anno, isMobile } = props;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <div style={isMobile ? { overflowX: "auto", margin: "0 -16px", padding: "0 16px", scrollbarWidth: "none" } : undefined}>
        <SlidingTabs tabs={STAT_SEZIONI} active={sezione} onChange={setSezione} style={isMobile ? { minWidth: "max-content" } : undefined} />
      </div>
      {sezione === "offerte"  && <StatOfferte {...props} />}
      {sezione === "incassi"  && <StatCommesseIncassi T={T} studioId={studioId} commesse={commesse} offerte={offerte} anno={anno} isMobile={isMobile} />}
      {sezione === "ore"      && <StatOre T={T} studioId={studioId} commesse={commesse} isMobile={isMobile} />}
      {sezione === "cantieri" && <StatCantieri T={T} studioId={studioId} isMobile={isMobile} />}
    </div>
  );
}

// ── MAIN PAGE ─────────────────────────────────────────────────────
const HUB_TABS = [
  { key: "offerte",     label: "Offerte"      },
  { key: "statistiche", label: "Statistiche"  },
  { key: "commesse",    label: "Commesse"     },
  { key: "economica",   label: "Economica"    },
];

export default function AnalisiHubPage() {
  usePageTitleOnMount("Analisi");
  const navigate = useNavigate();
  const { T } = useTheme();
  const { studioId, loading: studioLoading } = useStudio();
  const permissions = usePermissions();
  const { plan } = usePlan();
  const isMobile = useIsMobile();

  const [activeTab, setActiveTab] = useState("offerte");
  const [offerte, setOfferte]           = useState([]);
  const [commesse, setCommesse]         = useState([]);
  const [vociTemplate, setVociTemplate] = useState([]);
  const [incassatoPerCommessa, setIncassatoPerCommessa] = useState({});
  const [loading, setLoading]           = useState(true);
  const [annoOfferte, setAnnoOfferte]   = useState(new Date().getFullYear());
  const [annoEco, setAnnoEco]           = useState(0);
  const [searchEco, setSearchEco]       = useState("");
  const [anniEco, setAnniEco]           = useState([0]);
  const [costiEcoPanel, setCostiEcoPanel] = useState(false);
  const [statSezione, setStatSezioneState] = useState(() => { try { return localStorage.getItem("asm_stat_sezione") || "offerte"; } catch { return "offerte"; } });
  const setStatSezione = k => { setStatSezioneState(k); try { localStorage.setItem("asm_stat_sezione", k); } catch { /* storage non disponibile */ } };

  useEffect(() => {
    if (studioLoading || !studioId) return;
    const load = async () => {
      const [{ data: off }, { data: comm }, { data: tmpl }] = await Promise.all([
        supabase.from("offerte").select("*").eq("studio", studioId).eq("archived", false).is("deleted_at", null),
        supabase.from("commesse").select("*").eq("studio", studioId).is("deleted_at", null),
        supabase.from("voci_offerta_template").select("*").eq("studio", studioId).order("order", { ascending: true }),
      ]);
      setOfferte(off ?? []);
      setCommesse(comm ?? []);
      setVociTemplate(tmpl ?? []);
      const loaded = comm ?? [];
      if (loaded.length > 0) {
        const map = await calcolaIncassato(loaded.map(c => c.id), studioId, supabase);
        setIncassatoPerCommessa(map);
      }
      setLoading(false);
    };
    load();
  }, [studioId, studioLoading]);

  const commessaByNumero = useMemo(() => {
    const m = {};
    for (const c of commesse) {
      if (c.numero_offerta) m[c.numero_offerta] = (m[c.numero_offerta] || 0) + (Number(c.importo_offerta_base) || Number(c.importo_totale) || 0);
    }
    return m;
  }, [commesse]);

  const anniOfferte = useMemo(() => {
    const s = new Set([new Date().getFullYear()]);
    offerte.forEach(o => { const y = new Date(o.data_offerta || o.created_at).getFullYear(); if (y) s.add(y); });
    return [...s].sort((a, b) => b - a);
  }, [offerte]);

  // ── guards ───────────────────────────────────────────────────────
  if (!permissions.isProjectManager) return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 300, fontFamily: "var(--font-ui)", fontSize: 13, color: T.muted }}>
      Sezione riservata al project manager.
    </div>
  );
  if (plan.id !== "pro") return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: 300, gap: 16 }}>
      <div style={{ fontSize: 32 }}>🔒</div>
      <div style={{ fontFamily: "var(--font-ui)", fontSize: 18, fontWeight: 600, color: T.ink }}>Funzionalità Pro</div>
      <div style={{ fontFamily: "var(--font-ui)", fontSize: 13, color: T.muted, textAlign: "center", maxWidth: 360 }}>Disponibile solo per il piano Pro.</div>
      <button onClick={() => navigate("/impostazioni/piano")} style={{ background: T.navy, color: T.bg, border: "none", fontFamily: "var(--font-ui)", fontSize: 13, padding: "10px 24px", cursor: "pointer", borderRadius: T.radiusSm }}>Vedi piani →</button>
    </div>
  );
  if (loading) return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: 240, fontFamily: "var(--font-ui)", fontSize: 13, color: T.muted }}>Caricamento...</div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20, paddingBottom: 56 }}>

      {/* Titolo */}
      <div>
        <div style={{ fontSize: isMobile ? 26 : 30, fontWeight: 700, letterSpacing: "-0.025em", color: T.ink }}>Analisi</div>
        <div style={{ fontSize: 15, color: T.muted, marginTop: 4 }}>
          {activeTab === "offerte" && (() => {
            const inAnno = offerte.filter(o => !annoOfferte || new Date(o.data_offerta || o.created_at).getFullYear() === annoOfferte);
            const acc = inAnno.filter(o => o.stato === "accettata").length;
            return inAnno.length ? `${inAnno.length} offerte ${annoOfferte ? `nel ${annoOfferte}` : "in totale"}, ${acc} accettate (${Math.round(acc / inAnno.length * 100)}%).` : "Nessuna offerta nel periodo.";
          })()}
          {activeTab === "statistiche" && "Andamento di offerte, incassi, ore e cantieri."}
          {activeTab === "commesse" && `${commesse.filter(c => !c.archived).length} commesse attive.`}
          {activeTab === "economica" && "Ore, costi e margine di ogni commessa."}
        </div>
      </div>

      {/* Tabs + filtri */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <SlidingTabs tabs={permissions.isOwner ? HUB_TABS : HUB_TABS.filter(t => t.key !== "economica")} active={activeTab} onChange={setActiveTab} />
        {(activeTab === "offerte" || (activeTab === "statistiche" && (statSezione === "offerte" || statSezione === "incassi"))) && (
          <select className="asm-pill-select" value={annoOfferte} onChange={e => setAnnoOfferte(Number(e.target.value))} aria-label="Anno"
            style={{ marginLeft: isMobile ? 0 : "auto", height: 40, borderRadius: 99, fontFamily: "var(--font-ui)", fontSize: 14, fontWeight: 600, padding: "0 16px", border: `0.5px solid ${T.borderMd}`, background: T.surface, color: T.ink, cursor: "pointer", outline: "none" }}>
            <option value={0}>Tutti gli anni</option>
            {anniOfferte.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        )}
        {activeTab === "economica" && permissions.isOwner && (
          <div style={{ marginLeft: isMobile ? 0 : "auto", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            {!isMobile && (
              <input value={searchEco} onChange={e => setSearchEco(e.target.value)} placeholder="Cerca commessa" aria-label="Cerca commessa"
                style={{ height: 40, borderRadius: 99, fontFamily: "var(--font-ui)", fontSize: 14, padding: "0 16px", border: `0.5px solid ${T.borderMd}`, background: T.surface, color: T.ink, outline: "none", width: 200 }} />
            )}
            <select className="asm-pill-select" value={annoEco} onChange={e => setAnnoEco(Number(e.target.value))} aria-label="Anno"
              style={{ height: 40, borderRadius: 99, fontFamily: "var(--font-ui)", fontSize: 14, fontWeight: 600, padding: "0 16px", border: `0.5px solid ${T.borderMd}`, background: T.surface, color: T.ink, cursor: "pointer", outline: "none" }}>
              {anniEco.map(a => <option key={a} value={a}>{a === 0 ? "Tutti gli anni" : a}</option>)}
            </select>
            <button onClick={() => setCostiEcoPanel(true)}
              style={{ height: 40, borderRadius: 99, background: T.surface, color: T.ink, border: `0.5px solid ${T.borderMd}`, fontFamily: "var(--font-ui)", fontSize: 14, fontWeight: 600, padding: "0 16px", cursor: "pointer", whiteSpace: "nowrap" }}>
              Costi orari
            </button>
          </div>
        )}
      </div>

      {/* Contenuto tab */}
      {activeTab === "offerte" && (
        <TabOfferte offerte={offerte} commessaByNumero={commessaByNumero} vociTemplate={vociTemplate} T={T} navigate={navigate} anno={annoOfferte} isMobile={isMobile} />
      )}
      {activeTab === "statistiche" && (
        <TabStatistiche sezione={statSezione} setSezione={setStatSezione} offerte={offerte} commesse={commesse} vociTemplate={vociTemplate} incassatoPerCommessa={incassatoPerCommessa} studioId={studioId} isOwner={permissions.isOwner} T={T} anno={annoOfferte} isMobile={isMobile} />
      )}
      {activeTab === "commesse" && (
        <TabCommesse commesse={commesse} incassatoPerCommessa={incassatoPerCommessa} permissions={permissions} T={T} navigate={navigate} isMobile={isMobile} />
      )}
      {activeTab === "economica" && permissions.isOwner && (
        <TabEconomica T={T} studioId={studioId} navigate={navigate} anno={annoEco} setAnno={setAnnoEco} search={searchEco} setSearch={setSearchEco} onAnniReady={setAnniEco} costiPanel={costiEcoPanel} setCostiPanel={setCostiEcoPanel} isMobile={isMobile} />
      )}

      <style>{`
        @keyframes fadeUp {
          from { opacity: 0; transform: translateY(14px) scale(0.98); }
          to   { opacity: 1; transform: none; }
        }
      `}</style>
    </div>
  );
}
