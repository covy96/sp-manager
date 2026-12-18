import { useEffect, useMemo, useState } from "react";
import SlidingTabs from "../components/SlidingTabs";
import { usePageTitleOnMount } from "../hooks/usePageTitle";
import { useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";
import { useStudio } from "../hooks/useStudio";
import { useTheme } from '../contexts/ThemeContext';
import { useIsMobile } from "../hooks/useIsMobile";
import { usePermissions } from "../hooks/usePermissions";
import { annoProforma, annoIncasso } from "../lib/statisticheModel";

function currency(v) {
  return new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 2 }).format(Number(v) || 0);
}
function isScaduta(dataScadenza, pagato) {
  if (!dataScadenza || pagato) return false;
  const oggi = new Date(); oggi.setHours(0,0,0,0);
  const scad = new Date(dataScadenza); scad.setHours(0,0,0,0);
  return scad < oggi;
}
function getStato(p, T) {
  if (p.pagato) return { label: "Pagata", color: T.green };
  if (isScaduta(p.data_scadenza, p.pagato)) return { label: "Scaduta", color: '#b45309' };
  return { label: "In attesa", color: T.muted };
}

export default function ProformaPage() {
  const { T } = useTheme();
  usePageTitleOnMount("Proforma");
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const { studioId } = useStudio();
  const permissions = usePermissions();

  const [proformaList, setProformaList] = useState([]);
  const [commesseMap, setCommesseMap]   = useState({});
  const [loading, setLoading]           = useState(true);
  const [error, setError]               = useState("");
  const [filtro, setFiltro]             = useState("aperte"); // aperte | scadute | pagate | tutte
  const [cerca, setCerca]               = useState("");
  const [annoFiltro, setAnnoFiltro]     = useState(new Date().getFullYear());
  const [ordine, setOrdine]             = useState("recenti"); // recenti | scadenza | importo

  useEffect(() => {
    const loadData = async () => {
      if (!studioId) return;
      setLoading(true); setError("");
      try {
        const { data: proforma, error: pErr } = await supabase
          .from("proforma").select("*").eq("studio", studioId).is("deleted_at", null)
          .order("data_creazione", { ascending: false });
        if (pErr) { setError(pErr.message); setLoading(false); return; }
        const pData = proforma || [];
        setProformaList(pData);
        const ids = [...new Set(pData.map(p => p.commessa_id).filter(Boolean))];
        if (ids.length > 0) {
          const { data: commesse } = await supabase.from("commesse").select("id,nome_commessa,cliente").in("id", ids).eq("studio", studioId);
          setCommesseMap(Object.fromEntries((commesse || []).map(c => [c.id, c])));
        }
      } catch (e) { setError(e.message); }
      finally { setLoading(false); }
    };
    loadData();
  }, [studioId]);

  const anniDisponibili = useMemo(() => {
    const anni = new Set();
    anni.add(new Date().getFullYear());
    proformaList.forEach(p => {
      const y = annoProforma(p);
      if (y && y >= 2000 && y <= 2100) anni.add(y);
    });
    return Array.from(anni).sort((a,b)=>b-a);
  }, [proformaList]);

  const giorniA = (d) => { if (!d) return null; const o = new Date(); o.setHours(0,0,0,0); const x = new Date(d); x.setHours(0,0,0,0); return Math.round((x - o) / 86400000); };
  const norm = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  const dellAnno = useMemo(() => annoFiltro === 0 ? proformaList : proformaList.filter(p => annoProforma(p) === annoFiltro), [proformaList, annoFiltro]);
  const conteggi = useMemo(() => ({
    aperte: dellAnno.filter(p => !p.pagato).length,
    scadute: dellAnno.filter(p => isScaduta(p.data_scadenza, p.pagato)).length,
    pagate: dellAnno.filter(p => p.pagato).length,
    tutte: dellAnno.length,
  }), [dellAnno]);

  const filteredProforma = useMemo(() => {
    const q = norm(cerca.trim());
    let list = q ? proformaList : dellAnno; // la ricerca guarda in tutti gli anni
    if (filtro === "aperte") list = list.filter(p => !p.pagato);
    if (filtro === "scadute") list = list.filter(p => isScaduta(p.data_scadenza, p.pagato));
    if (filtro === "pagate") list = list.filter(p => p.pagato);
    if (q) list = list.filter(p => [p.numero_proforma, commesseMap[p.commessa_id]?.nome_commessa, commesseMap[p.commessa_id]?.cliente].some(v => norm(v).includes(q)));
    const t = d => d ? new Date(d).getTime() : 0;
    return [...list].sort((a, b) => {
      if (ordine === "importo") return (Number(b.importo_totale)||0) - (Number(a.importo_totale)||0);
      if (ordine === "scadenza") return (t(a.data_scadenza) || Infinity) - (t(b.data_scadenza) || Infinity);
      return t(b.data_creazione || b.created_at) - t(a.data_creazione || a.created_at);
    });
  }, [proformaList, dellAnno, filtro, cerca, ordine, commesseMap]);

  const stats = useMemo(() => {
    // Totale e aperte: proforma dell'anno (data creazione). Pagate: incassate
    // nell'anno (data pagamento), così coincide con "Totale emesso" in Fatture.
    const pagate = proformaList.filter(p => p.pagato && (annoFiltro === 0 || annoIncasso(p) === annoFiltro));
    const aperte = dellAnno.filter(p => !p.pagato);
    const scadute = aperte.filter(p => isScaduta(p.data_scadenza, p.pagato));
    const somma = l => l.reduce((s, p) => s + (Number(p.importo_totale)||0), 0);
    return { totale: somma(dellAnno), pagato: somma(pagate), daIncassare: somma(aperte), scaduto: somma(scadute), count: dellAnno.length, countPagate: pagate.length, countAperte: aperte.length, countScadute: scadute.length };
  }, [proformaList, dellAnno, annoFiltro]);

  // Prossime da incassare: scadute prima, poi per scadenza
  const daSeguire = useMemo(() => dellAnno.filter(p => !p.pagato)
    .sort((a, b) => (a.data_scadenza ? new Date(a.data_scadenza) : Infinity) - (b.data_scadenza ? new Date(b.data_scadenza) : Infinity)), [dellAnno]);

  const pill = { fontFamily:"var(--font-ui)", fontSize:14, color:T.ink, background:'var(--glass-bg)', border:'1px solid var(--glass-edge)', borderRadius:99, padding:'8px 14px', cursor:'pointer', outline:'none', flexShrink:0 };
  const chipScadenza = (p) => {
    if (p.pagato) return { txt: p.data_pagamento ? `Pagata il ${new Date(p.data_pagamento).toLocaleDateString('it-IT', { day:'numeric', month:'short' })}` : 'Pagata', col: T.green };
    const g = giorniA(p.data_scadenza);
    if (g === null) return { txt: 'Senza scadenza', col: T.muted };
    if (g < 0) return { txt: `Scaduta da ${-g} gg`, col: T.red };
    if (g === 0) return { txt: 'Scade oggi', col: '#b45309' };
    if (g <= 7) return { txt: `Scade tra ${g} gg`, col: '#b45309' };
    return { txt: `Scade il ${new Date(p.data_scadenza).toLocaleDateString('it-IT', { day:'numeric', month:'short' })}`, col: T.muted };
  };
  const chip = ({ txt, col }) => <span style={{ fontSize:12, fontWeight:600, color: col, background:`color-mix(in srgb, ${col} 12%, transparent)`, borderRadius:99, padding:'3px 10px', whiteSpace:'nowrap' }}>{txt}</span>;

  const campoCerca = (
    <div style={{ position:'relative', flex: isMobile ? 1 : '0 1 260px', minWidth:120 }}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={T.muted} strokeWidth="2" strokeLinecap="round" style={{ position:'absolute', left:12, top:'50%', transform:'translateY(-50%)' }}><circle cx="11" cy="11" r="7" /><path d="M21 21l-4.3-4.3" /></svg>
      <input type="text" placeholder="Cerca numero, commessa o cliente" value={cerca} onChange={e=>setCerca(e.target.value)} onKeyDown={e=>{ if(e.key==='Escape') setCerca(''); }}
        style={{ ...pill, width:'100%', boxSizing:'border-box', cursor:'text', padding:'9px 34px' }} />
      {cerca && <button type="button" aria-label="Cancella ricerca" onClick={()=>setCerca('')} style={{ position:'absolute', right:8, top:'50%', transform:'translateY(-50%)', width:22, height:22, borderRadius:99, border:'none', background:T.borderMd, color:T.surface, cursor:'pointer', fontSize:12, lineHeight:'22px', padding:0 }}>✕</button>}
    </div>
  );
  const selAnno = (
    <select className="asm-pill-select" value={annoFiltro} onChange={e=>setAnnoFiltro(Number(e.target.value))} aria-label="Anno" style={{ ...pill, fontWeight:600, opacity: cerca ? 0.4 : 1 }}>
      <option value={0}>Tutti gli anni</option>
      {anniDisponibili.map(a=><option key={a} value={a}>{a}</option>)}
    </select>
  );
  const selOrdine = (
    <select className="asm-pill-select" value={ordine} onChange={e=>setOrdine(e.target.value)} aria-label="Ordina" style={pill}>
      <option value="recenti">Più recenti</option>
      <option value="scadenza">Per scadenza</option>
      <option value="importo">Per importo</option>
    </select>
  );
  const tabs = (cls) => (
    <div className={`smart-stack ${cls}`} style={{ overflowX:'auto' }}>
      <SlidingTabs tabs={[
        { key:'aperte', label:`Da incassare · ${conteggi.aperte}` },
        { key:'scadute', label:`Scadute · ${conteggi.scadute}` },
        { key:'pagate', label:`Pagate · ${conteggi.pagate}` },
        { key:'tutte', label:`Tutte · ${conteggi.tutte}` },
      ]} active={filtro} onChange={setFiltro} />
    </div>
  );

  if (!permissions.canViewFinancials) return (
    <div style={{ border:`1px solid ${T.border}`, borderRadius: T.radiusSm, background:T.surface, padding:32, textAlign:'center', fontFamily:"var(--font-ui)", fontSize: 13, color:T.muted }}>Non hai i permessi per accedere a questa sezione.</div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display:'flex', alignItems: isMobile ? 'flex-end' : 'center', justifyContent:'space-between', gap:12 }}>
        <div style={{ minWidth:0 }}>
          <div style={{ fontSize: isMobile ? 26 : 30, fontWeight:700, letterSpacing:'-0.03em', color:T.ink, lineHeight:1.1 }}>Proforma</div>
          <div style={{ fontSize:14, color:T.muted, marginTop:6 }}>
            {cerca.trim() ? `${filteredProforma.length} risultati per "${cerca.trim()}" in tutti gli anni` : `${stats.count} proforma${annoFiltro ? ` nel ${annoFiltro}` : ''}${stats.countAperte ? ` · ${stats.countAperte} da incassare` : ''}`}
          </div>
        </div>
        {!isMobile && <div style={{ display:'flex', alignItems:'center', gap:8, justifyContent:'flex-end', flex:1, minWidth:0 }}>{campoCerca}{selAnno}{selOrdine}</div>}
      </div>
      {isMobile && <div style={{ display:'flex', flexDirection:'column', gap:10 }}>{campoCerca}<div className="asm-sel-grid" style={{ display:'grid', gridTemplateColumns:'repeat(2, minmax(0,1fr))', gap:8 }}>{selAnno}{selOrdine}</div></div>}

      {tabs('asm-split-solo-desk')}

      {loading ? (
        <div style={{ padding:'48px 0', textAlign:'center', fontSize:13, color:T.muted }}>Caricamento...</div>
      ) : error ? (
        <div className="glass-card" style={{ padding:24, color:T.red, fontSize:14 }}>{error}</div>
      ) : (
      <div className="asm-split">
        <aside className="asm-split-aside">
          <div className="glass-card" style={{ padding: isMobile ? 18 : 20, display:'flex', flexDirection:'column', gap:14 }}>
            <div>
              <div style={{ fontSize:13, color:T.muted, marginBottom:6 }}>Da incassare</div>
              <div style={{ fontSize: isMobile ? 26 : 28, fontWeight:700, letterSpacing:'-0.03em', color:T.ink, lineHeight:1 }}>{currency(stats.daIncassare)}</div>
              <div style={{ fontSize:13, color:T.muted, marginTop:8 }}>
                {stats.countAperte === 0 ? 'Nessuna proforma aperta' : stats.countAperte === 1 ? '1 proforma aperta' : `${stats.countAperte} proforma aperte`}
                {stats.countScadute > 0 && <span style={{ color:T.red, fontWeight:600 }}> · {currency(stats.scaduto)} scaduti</span>}
              </div>
            </div>
            {(() => {
              const tot = stats.pagato + stats.daIncassare; const pct = tot ? Math.round(stats.pagato / tot * 100) : 0;
              return (<>
                <div style={{ height:10, borderRadius:99, background:T.border, overflow:'hidden' }}><div style={{ height:'100%', width:`${pct}%`, background:T.green, borderRadius:99 }} /></div>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
                  <div><div style={{ fontSize:12, color:T.muted }}>Pagate {annoFiltro || ''}</div><div style={{ fontSize:15, fontWeight:650, color:T.ink, marginTop:2 }}>{currency(stats.pagato)}</div><div style={{ fontSize:12, color:T.muted }}>{stats.countPagate} proforma</div></div>
                  <div style={{ textAlign:'right' }}><div style={{ fontSize:12, color:T.muted }}>Emesse {annoFiltro || ''}</div><div style={{ fontSize:15, fontWeight:650, color:T.ink, marginTop:2 }}>{currency(stats.totale)}</div><div style={{ fontSize:12, color:T.muted }}>{stats.count} proforma</div></div>
                </div>
              </>);
            })()}
          </div>
          <div className="glass-card asm-split-solo-desk" style={{ padding:20 }}>
            <div style={{ fontSize:15, fontWeight:650, color:T.ink, marginBottom: daSeguire.length ? 10 : 6 }}>Da seguire</div>
            {daSeguire.length === 0 ? (
              <div style={{ fontSize:13, color:T.muted }}>Tutte le proforma sono state pagate.</div>
            ) : (
              <div style={{ display:'flex', flexDirection:'column', margin:'0 -8px' }}>
                {daSeguire.slice(0, 4).map(p => (
                  <button key={p.id} type="button" className="glass-row" onClick={() => navigate(`/commesse/${p.commessa_id}`)}
                    style={{ display:'flex', alignItems:'center', gap:10, padding:8, border:'none', background:'transparent', borderRadius:10, cursor:'pointer', textAlign:'left', fontFamily:'var(--font-ui)' }}>
                    <div style={{ flex:1, minWidth:0 }}>
                      <div style={{ fontSize:14, fontWeight:600, color:T.ink, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{commesseMap[p.commessa_id]?.nome_commessa || p.numero_proforma}</div>
                      <div style={{ fontSize:12, color:T.muted, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{p.numero_proforma} · {currency(p.importo_totale)}</div>
                    </div>
                    {chip(chipScadenza(p))}
                  </button>
                ))}
              </div>
            )}
          </div>
        </aside>

        <div className="asm-split-main" style={{ display:'flex', flexDirection:'column', gap:14, minWidth:0 }}>
          {tabs('asm-split-solo-mob')}
          {filteredProforma.length === 0 ? (
            <div className="glass-card" style={{ padding:'48px 32px', textAlign:'center' }}>
              <div style={{ fontSize:17, fontWeight:600, color:T.ink }}>{cerca ? `Nessun risultato per "${cerca}"` : filtro === 'aperte' ? 'Tutto incassato' : filtro === 'scadute' ? 'Nessuna proforma scaduta' : 'Nessuna proforma'}</div>
              <div style={{ fontSize:14, color:T.muted, marginTop:8 }}>{filtro === 'aperte' && !cerca ? 'Non ci sono proforma da incassare in questo periodo.' : 'Prova a cambiare anno o filtro.'}</div>
            </div>
          ) : (
            <div className="glass-card asm-fade-in" style={{ padding:'4px 0' }}>
              {filteredProforma.map((p, i) => {
                const commessa = commesseMap[p.commessa_id];
                const stato = getStato(p, T);
                const dotCol = p.pagato ? T.green : isScaduta(p.data_scadenza, p.pagato) ? T.red : '#e0a030';
                return (
                  <div key={p.id} className="glass-row" role="button" tabIndex={0} onClick={() => navigate(`/commesse/${p.commessa_id}`)} onKeyDown={e => { if (e.key === 'Enter') navigate(`/commesse/${p.commessa_id}`); }}
                    style={isMobile
                      ? { display:'flex', flexDirection:'column', gap:8, padding:'14px 16px', cursor:'pointer', borderTop: i ? `0.5px solid ${T.border}` : 'none' }
                      : { display:'grid', gridTemplateColumns:'10px minmax(0,1fr) 170px 130px', alignItems:'center', columnGap:16, padding:'12px 16px', cursor:'pointer', borderTop: i ? `0.5px solid ${T.border}` : 'none' }}>
                    {!isMobile && <span title={stato.label} style={{ width:10, height:10, borderRadius:99, background:dotCol }} />}
                    <div style={{ minWidth:0, display: isMobile ? 'flex' : 'block', justifyContent:'space-between', gap:10 }}>
                      <div style={{ minWidth:0 }}>
                        <div style={{ fontSize:15, fontWeight:600, color:T.ink, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{commessa?.nome_commessa || 'Commessa'}</div>
                        <div style={{ fontSize:13, color:T.muted, marginTop:3, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                          <span style={{ fontFamily:'var(--font-ui)', fontSize: 13 }}>{p.numero_proforma}</span>
                          {commessa?.cliente && ` · ${commessa.cliente}`}
                          {p.data_creazione && ` · ${new Date(p.data_creazione).toLocaleDateString('it-IT', { day:'numeric', month:'short', year:'numeric' })}`}
                        </div>
                      </div>
                      {isMobile && <div style={{ fontSize:16, fontWeight:650, color:T.ink, whiteSpace:'nowrap' }}>{currency(p.importo_totale)}</div>}
                    </div>
                    <div>{chip(chipScadenza(p))}</div>
                    {!isMobile && <div style={{ fontSize:16, fontWeight:650, letterSpacing:'-0.01em', color:T.ink, textAlign:'right', whiteSpace:'nowrap' }}>{currency(p.importo_totale)}</div>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
}
