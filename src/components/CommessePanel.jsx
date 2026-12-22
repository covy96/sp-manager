import { lazy, Suspense, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useProjectTool, ToolModal, ToolPill } from "./ProjectTools";
import { useTheme } from '../contexts/ThemeContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { useEscKey } from '../hooks/useEscKey';

// La pagina commessa completa, mostrata qui dentro il progetto (costi, rate, proforma…)
const CommessaDetailPage = lazy(() => import('../pages/CommessaDetailPage'));

function currency(v) {
  return new Intl.NumberFormat('it-IT',{style:'currency',currency:'EUR',maximumFractionDigits:2}).format(Number(v)||0);
}

export default function CommessePanel({ commesse = [], onChanged, onNuovaPratica }) {
  const { T } = useTheme();
  const navigate = useNavigate();
  const tool = useProjectTool("commesse");
  const { open: modalOpen, setOpen: setModalOpen } = tool;
  useBodyScrollLock(tool.modal);
  useEscKey(() => setModalOpen(false), tool.modal);
  // Commessa aperta dentro il progetto. Con una sola commessa attiva si apre subito.
  const [scelta, setScelta] = useState(null);

  if (commesse.length === 0) return null;

  const unica = commesse.length === 1 ? commesse[0] : null;
  const apertaId = tool.inline ? (scelta ?? unica?.id ?? null) : null;
  const aperta = apertaId ? commesse.find(c => c.id === apertaId) : null;

  const incOf        = (c) => Number(c._incassato ?? c.importo_incassato ?? 0);
  const totale       = commesse.reduce((s,c)=>s+Number(c.importo_offerta_base||0),0);
  const incassato    = commesse.reduce((s,c)=>s+incOf(c),0);
  const senzaImporto = commesse.filter(c => !c.importo_offerta_base || Number(c.importo_offerta_base) === 0);

  return (
    <>
      {tool.inline ? <ToolPill tool={tool} label="Commesse" /> : (
      <button {...tool.pillProps} onClick={()=>setModalOpen(true)} style={{
        display:'flex', alignItems:'center', gap:8, height:34, padding:'0 16px',
        border:`0.5px solid ${senzaImporto.length > 0 ? '#b45309' : T.borderMd}`,
        borderRadius: T.radiusSm, background:'transparent',
        cursor:'pointer', color:T.ink,
        fontFamily:"var(--font-ui)", fontSize: 12, 
      }}>
        € Commesse
        <span style={{ background:T.navy, color:T.bg, borderRadius:10, padding:'1px 8px', fontSize:10, fontWeight:600 }}>
          {commesse.length}
        </span>
        {senzaImporto.length > 0 && (
          <span title={`${senzaImporto.length} commessa senza importo`} style={{ color:'#b45309', fontSize:12, lineHeight:1 }}>⚠</span>
        )}
      </button>
      )}
      {aperta ? (
      <ToolModal tool={tool} inlineStyle={{ background:'transparent', border:'none', boxShadow:'none', padding:0, borderRadius:0 }}>
        <Suspense fallback={<div style={{ padding:24, fontFamily:"var(--font-ui)", fontSize:13, color:T.muted }}>Caricamento commessa...</div>}>
          <CommessaDetailPage key={aperta.id} embedded commessaId={aperta.id}
            onBack={commesse.length > 1 ? () => setScelta(null) : undefined}
            onChanged={onChanged} onNuovaPratica={onNuovaPratica} />
        </Suspense>
      </ToolModal>
      ) : (
      <ToolModal tool={tool}
          overlayStyle={{ position:'fixed', inset:0, zIndex:60, display:'flex', alignItems:'center', justifyContent:'center', background:'rgba(0,0,0,0.5)', padding:16 }}
          cardStyle={{ width:'100%', maxWidth:560, background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`1px solid ${T.glassBorder}`, borderRadius:T.radiusLg, padding:24, maxHeight:'85vh', overflowY:'auto' }}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:20 }}>
              <div>
                <div style={{ fontSize:16, fontWeight:600, color:T.ink }}>Commesse collegate</div>
                <div style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.muted, marginTop:2 }}>
                  {commesse.length} commesse · {currency(totale)} totale · {currency(incassato)} incassato
                </div>
              </div>
              {!tool.inline && <button onClick={()=>setModalOpen(false)} style={{ background:'none', border:'none', cursor:'pointer', color:T.muted, fontSize:20 }}>×</button>}
            </div>
            <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
              {commesse.map(c => {
                const val  = Number(c.importo_offerta_base||0);
                const inc  = incOf(c);
                const perc = val > 0 ? (inc/val)*100 : 0;
                return (
                  <button key={c.id}
                    onClick={()=>{ if (tool.inline) { setScelta(c.id); return; } setModalOpen(false); navigate(`/commesse/${c.id}`); }}
                    style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'16px 16px', background:T.surface2, border:`0.5px solid ${T.border}`, cursor:'pointer', textAlign:'left', width:'100%' }}
                    onMouseEnter={e=>e.currentTarget.style.borderColor=T.navy}
                    onMouseLeave={e=>e.currentTarget.style.borderColor=T.border}
                  >
                    <div>
                      <div style={{ fontSize:13, fontWeight:600, color:T.ink }}>{c.nome_commessa}</div>
                      <div style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.muted, marginTop:2 }}>{c.cliente}</div>
                    </div>
                    <div style={{ textAlign:'right' }}>
                      {val === 0 ? (
                        <div style={{ fontFamily:"var(--font-ui)", fontSize: 13, fontWeight:600, color:'#b45309' }}>⚠ Importo mancante</div>
                      ) : (
                        <div style={{ fontFamily:"var(--font-ui)", fontSize: 13, fontWeight:600, color:T.navy }}>{currency(val)}</div>
                      )}
                      {val > 0 && (perc > 0
                        ? <div style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.green, marginTop:2 }}>{perc.toFixed(0)}% incassato</div>
                        : <div style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.muted, marginTop:2 }}>non incassato</div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
            {!tool.inline && <div style={{ marginTop:16, paddingTop:16, borderTop:`0.5px solid ${T.border}`, display:'flex', justifyContent:'flex-end' }}>
              <button onClick={()=>setModalOpen(false)} style={{ border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background:'transparent', color:T.ink, fontFamily:"var(--font-ui)", fontSize: 13,  padding:'8px 20px', cursor:'pointer' }}>
                Chiudi
              </button>
            </div>}
      </ToolModal>
      )}
    </>
  );
}
