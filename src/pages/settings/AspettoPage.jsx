import { usePageTitleOnMount } from '../../hooks/usePageTitle';
import GlidePills from "../../components/GlidePills";
import { useTheme, DESIGNS } from '../../contexts/ThemeContext';

const THEMES = [
  { id:'light',  emoji:'☀️', label:'Chiaro',  desc:'Sempre tema chiaro' },
  { id:'dark',   emoji:'🌙', label:'Scuro',   desc:'Sempre tema scuro'  },
  { id:'system', emoji:'💻', label:'Sistema', desc:'Segue le impostazioni del dispositivo' },
];

export default function AspettoPage() {
  usePageTitleOnMount('Aspetto');
  const { T, theme, setTheme, design, setDesign } = useTheme();

  return (
    <div style={{ maxWidth:560 }}>
      <div style={{ marginBottom:24 }}>
        <div style={{ fontSize: 26, fontWeight: 700, color:T.ink, letterSpacing: '-0.025em', marginBottom:4 }}>Aspetto</div>
        <div style={{ fontFamily:"var(--font-label)", fontSize:10, color:T.muted }}>Scegli il tema dell'applicazione</div>
      </div>

      <GlidePills style={{ display:'flex', flexDirection:'column', gap:8 }} pillStyle={{ zIndex: 2, background: T.navyLight, boxShadow: `inset 0 0 0 1px ${T.navy}`, borderRadius: 0 }}>
        {THEMES.map(t => {
          const active = theme === t.id;
          return (
            <button key={t.id} data-glide-active={active} onClick={() => setTheme(t.id)} style={{
              display:'flex', alignItems:'center', gap:16,
              padding:'16px 20px',
              background: T.surface,
              border:`0.5px solid ${T.border}`,
              cursor:'pointer', textAlign:'left', width:'100%',
              transition:'all 0.15s',
            }}>
              <span style={{ fontSize:22, flexShrink:0 }}>{t.emoji}</span>
              <div style={{ flex:1 }}>
                <div style={{ fontSize:14, fontWeight:600, color:T.ink, marginBottom:2 }}>{t.label}</div>
                <div style={{ fontFamily:"var(--font-label)", fontSize:10, color:T.muted }}>{t.desc}</div>
              </div>
              <div style={{ width:18, height:18, borderRadius:'50%', border:`1.5px solid ${active ? T.navy : T.borderMd}`, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                {active && <div style={{ width:10, height:10, borderRadius:'50%', background:T.navy }}/>}
              </div>
            </button>
          );
        })}
      </GlidePills>

      <div style={{ margin:'32px 0 12px' }}>
        <div style={{ fontSize:17, fontWeight:700, color:T.ink, letterSpacing:'-0.015em', marginBottom:4 }}>Stile <span style={{ fontFamily:"var(--font-label)", fontSize:10, fontWeight:500, color:T.navy, background:T.navyLight, padding:'2px 6px', borderRadius:6, marginLeft:6, verticalAlign:'middle' }}>IN PROVA</span></div>
        <div style={{ fontFamily:"var(--font-label)", fontSize:10, color:T.muted }}>Cambia l'aspetto di tutta l'app. Vale solo su questo dispositivo.</div>
      </div>
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(160px, 1fr))', gap:12 }}>
        {DESIGNS.map(d => {
          const active = design === d.id;
          const prev = {
            attuale: { side:'#0E0E0D', bg:'linear-gradient(135deg,#c9d8f0,#e6ebf3 60%,#cfdcf2)', card:'rgba(255,255,255,0.6)' },
            chiaro:  { side:'#FFFFFF', bg:'#F4F5F7', card:'#FFFFFF' },
            navy:    { side:'linear-gradient(180deg,#17396A,#0F2647)', bg:'#EEF1F6', card:'#FFFFFF' },
          }[d.id];
          return (
            <button key={d.id} onClick={() => setDesign(d.id)} style={{
              padding:0, textAlign:'left', cursor:'pointer', background:T.surface,
              border:`1.5px solid ${active ? T.navy : T.border}`, borderRadius:14, overflow:'hidden',
              boxShadow: active ? `0 0 0 3px ${T.navyLight}` : 'none', transition:'box-shadow 0.2s, border-color 0.2s',
            }}>
              <div style={{ display:'flex', height:86, background:prev.bg, borderBottom:`0.5px solid ${T.border}` }}>
                <div style={{ width:34, background:prev.side, borderRight:'0.5px solid rgba(0,0,0,0.08)', display:'flex', flexDirection:'column', gap:5, padding:'12px 8px' }}>
                  {[0,1,2,3].map(i => <div key={i} style={{ height:4, borderRadius:2, background: d.id==='chiaro' ? (i===1?'#13315C':'rgba(0,0,0,0.15)') : (i===1?'#D9C98A':'rgba(255,255,255,0.3)') }}/>)}
                </div>
                <div style={{ flex:1, padding:10, display:'grid', gridTemplateColumns:'1fr 1fr', gap:6 }}>
                  {[0,1,2,3].map(i => <div key={i} style={{ background:prev.card, borderRadius:6, boxShadow:'0 1px 3px rgba(16,24,40,0.08)' }}/>)}
                </div>
              </div>
              <div style={{ padding:'10px 12px' }}>
                <div style={{ fontSize:14, fontWeight:600, color:T.ink, marginBottom:2 }}>{d.label}{active && <span style={{ color:T.navy }}> ✓</span>}</div>
                <div style={{ fontFamily:"var(--font-label)", fontSize:10, color:T.muted, lineHeight:1.4 }}>{d.desc}</div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
