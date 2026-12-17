import { useEffect, useState } from "react";
import ProgressLabel from "./ProgressLabel";
import { useNavigate } from "react-router-dom";
import BodyPortal from "./BodyPortal";
import { useProjectTool, ToolModal, ToolPill } from "./ProjectTools";
import { supabase } from "../lib/supabase";
import { useTheme } from "../contexts/ThemeContext";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import { useEscKey } from "../hooks/useEscKey";
import { useToast } from "../contexts/ToastContext";
import { conferma } from "../lib/conferma";

// ── TIPI E CATEGORIE ──────────────────────────────────────────────
const CATEGORIE = [
  { id:"edilizia",     label:"Edilizia",                icon:"🏗️" },
  { id:"osap",         label:"OSAP",                    icon:"🚧" },
  { id:"insegne",      label:"Insegne",                 icon:"🪧" },
  { id:"scia_comm",    label:"SCIA Commerciale",        icon:"🏪" },
  { id:"catasto",      label:"Catasto",                 icon:"📐" },
  { id:"paesaggistica",label:"Paesaggistica",           icon:"🌄" },
  { id:"monumentale",  label:"Monumentale",             icon:"🏛️" },
];

const TIPO_PAESAGGISTICA = "Autorizzazione paesaggistica";
const TIPO_MONUMENTALE    = "Autorizzazione monumentale";

const TIPI_EDILIZIA = ["CILA","SCIA art. 22","SCIA art. 23","Permesso a Costruire"];
const TIPI_CATASTO  = ["Variazione catastale","Aggiornamento planimetria","Fusione / Frazionamento","Altro"];
const TIPI_VARIANTE = ["Variante essenziale","Variante non essenziale","Variante in corso d'opera","Variante in sanatoria"];
const SAME_DATE     = ["CILA","SCIA art. 22"];

function catFromTipo(tipo) {
  if (TIPI_EDILIZIA.includes(tipo))   return "edilizia";
  if (tipo === "OSAP")                return "osap";
  if (tipo === "Insegna")             return "insegne";
  if (tipo === "SCIA Commerciale")    return "scia_comm";
  if (TIPI_CATASTO.includes(tipo))    return "catasto";
  if (tipo === TIPO_PAESAGGISTICA)    return "paesaggistica";
  if (tipo === TIPO_MONUMENTALE)      return "monumentale";
  return "edilizia";
}

// ── STATI PRATICA ─────────────────────────────────────────────────
const STATI_PRATICA = [
  { id:"in_istruttoria", label:"In istruttoria", color:"#13315C" },
  { id:"approvata",      label:"Approvata",       color:"#16a34a" },
  { id:"sospesa",        label:"Sospesa",          color:"#b45309" },
  { id:"respinta",       label:"Respinta",         color:"#dc2626" },
  { id:"ritirata",       label:"Ritirata",         color:"#6b7280" },
];
const DEFAULT_STATO = STATI_PRATICA[0];
function getStato(id) { return STATI_PRATICA.find(s => s.id === id) || DEFAULT_STATO; }

// note field serializzato come JSON: { note, varianti, fl_protocollo, scadenza, stato }
function parseNote(raw) {
  if (!raw) return { nota:"", varianti:[], flProtocollo:"", scadenza:null, stato:"in_istruttoria" };
  try {
    const p = JSON.parse(raw);
    if (p && typeof p === "object") return {
      nota: p.note||"",
      varianti: p.varianti||[],
      flProtocollo: p.fl_protocollo||"",
      scadenza: p.scadenza||null,
      stato: p.stato||"in_istruttoria",
    };
  } catch {}
  return { nota: raw, varianti:[], flProtocollo:"", scadenza:null, stato:"in_istruttoria" };
}
function serializeNote(nota, varianti, flProtocollo, scadenza, stato) {
  if (!varianti?.length && !flProtocollo && !scadenza && (!stato || stato === "in_istruttoria")) return nota||null;
  const obj = { note: nota||"", varianti: varianti||[], fl_protocollo: flProtocollo||"" };
  if (scadenza) obj.scadenza = scadenza;
  if (stato && stato !== "in_istruttoria") obj.stato = stato;
  return JSON.stringify(obj);
}

const EMPTY_FORM = {
  categoria:"", tipo_pratica:"", protocollo:"",
  data_presentazione:"", data_protocollazione:"",
  nota:"", varianti:[], stato:"in_istruttoria",
};

function fmtDate(d) {
  if (!d) return null;
  return new Date(d).toLocaleDateString("it-IT", { day:"numeric", month:"short", year:"numeric" });
}

// ── FIELD LABEL ───────────────────────────────────────────────────
function FieldLabel({ children, required, T }) {
  return (
    <div style={{ fontFamily:"var(--font-label)", fontSize:10, letterSpacing:"0.2em", textTransform:"uppercase", color:T.muted, marginBottom:6 }}>
      {children}{required && <span style={{ color:T.red, marginLeft:2 }}>*</span>}
    </div>
  );
}

// ── MODAL FINE LAVORI ─────────────────────────────────────────────
function FineLavoriModal({ pratica, onClose, onSaved }) {
  const { T } = useTheme();
  const showToast = useToast();
  const mono = { fontFamily:"var(--font-label)" };
  const inputSt = {
    width:"100%", padding:"8px 10px", boxSizing:"border-box",
    border:`0.5px solid ${T.borderMd}`, borderRadius:T.radiusSm,
    background:T.surface, color:T.ink, fontSize:12,
    fontFamily:"var(--font-ui)", outline:"none",
  };

  const { varianti: existingV, flProtocollo: existingFlProt, nota: existingNota, scadenza: existingScad, stato: existingStato } = parseNote(pratica.note);
  const [data, setData]             = useState(pratica.data_fine_lavori||"");
  const [protocollo, setProtocollo] = useState(existingFlProt);
  const [saving, setSaving]         = useState(false);

  useBodyScrollLock(true);
  useEscKey(() => onClose(), true);

  const handleSave = async () => {
    setSaving(true);
    const newNote = serializeNote(existingNota, existingV, protocollo, existingScad, existingStato);
    const { error } = await supabase.from("pratiche_edilizie")
      .update({ data_fine_lavori: data||null, note: newNote, updated_at: new Date().toISOString() })
      .eq("id", pratica.id);
    setSaving(false);
    if (error) { showToast("Errore: "+error.message); return; }
    showToast("Fine lavori salvata", "success");
    onSaved();
    onClose();
  };

  const handleRemove = async () => {
    if (!(await conferma("Rimuovere la data di fine lavori?"))) return;
    setSaving(true);
    const clearNote = serializeNote(existingNota, existingV, "", existingScad, existingStato);
    await supabase.from("pratiche_edilizie").update({ data_fine_lavori: null, note: clearNote }).eq("id", pratica.id);
    setSaving(false);
    showToast("Fine lavori rimossa", "success");
    onSaved();
    onClose();
  };

  return (
    <div style={{ position:"fixed", inset:0, zIndex:80, display:"flex", alignItems:"center", justifyContent:"center", background:"rgba(14,14,13,0.6)", padding:16 }}>
      <div style={{ width:"100%", maxWidth:440, background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`1px solid ${T.glassBorder}`, borderRadius:T.radiusLg, padding:28 }}>

        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:24 }}>
          <div>
            <div style={{ fontSize:15, fontWeight:600, color:T.ink }}>Fine lavori</div>
            <div style={{ ...mono, fontSize:10, color:T.muted, marginTop:4 }}>
              {pratica.tipo_pratica}{pratica.protocollo ? ` · ${pratica.protocollo}` : ""}
            </div>
          </div>
          <button onClick={onClose} style={{ background:"none", border:"none", cursor:"pointer", color:T.muted, fontSize:20, lineHeight:1 }}>×</button>
        </div>

        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12, marginBottom:16 }}>
          <div>
            <FieldLabel T={T} required>Data fine lavori</FieldLabel>
            <input type="date" value={data} onChange={e => setData(e.target.value)}
              style={{ ...inputSt, ...mono, fontSize:11 }}/>
          </div>
          <div>
            <FieldLabel T={T}>N° Protocollo</FieldLabel>
            <input type="text" value={protocollo} onChange={e => setProtocollo(e.target.value)}
              placeholder="Es. PG. 12345" style={inputSt}/>
          </div>
        </div>

        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", paddingTop:16, borderTop:`0.5px solid ${T.border}`, gap:8 }}>
          {pratica.data_fine_lavori ? (
            <button onClick={handleRemove} style={{ ...mono, fontSize:10, letterSpacing:"0.06em", textTransform:"uppercase", padding:"8px 16px", border:`0.5px solid ${T.red}`, borderRadius:T.radiusSm, background:"transparent", color:T.red, cursor:"pointer" }}>
              Rimuovi
            </button>
          ) : <div/>}
          <div style={{ display:"flex", gap:8 }}>
            <button onClick={onClose} style={{ ...mono, fontSize:11, letterSpacing:"0.08em", textTransform:"uppercase", padding:"8px 20px", border:`0.5px solid ${T.borderMd}`, borderRadius:T.radiusSm, background:"transparent", color:T.ink, cursor:"pointer" }}>
              Annulla
            </button>
            <button onClick={handleSave} disabled={saving || !data}
              style={{ ...mono, fontSize:11, letterSpacing:"0.08em", textTransform:"uppercase", padding:"8px 20px", background:T.navy, color:T.bg, border:"none", borderRadius:T.radiusSm, cursor: saving||!data ? "not-allowed" : "pointer", opacity: saving||!data ? 0.6 : 1 }}>
              <ProgressLabel busy={saving} busyLabel="Salvataggio">Salva</ProgressLabel>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── MODAL VARIANTI ────────────────────────────────────────────────
function VariantiModal({ pratica, onClose, onSaved, onVarianteAdded }) {
  const { T } = useTheme();
  const showToast = useToast();
  const mono = { fontFamily:"var(--font-label)" };
  const inputSt = {
    width:"100%", padding:"8px 10px", boxSizing:"border-box",
    border:`0.5px solid ${T.borderMd}`, borderRadius:T.radiusSm,
    background:T.surface, color:T.ink, fontSize:12,
    fontFamily:"var(--font-ui)", outline:"none",
  };

  const { varianti: initial } = parseNote(pratica.note);
  const [localV, setLocalV]   = useState(initial);
  const [newV, setNewV]       = useState({ tipo:"", data:"", protocollo:"", nota:"" });
  const [saving, setSaving]   = useState(false);

  useBodyScrollLock(true);
  useEscKey(() => onClose(), true);

  const addVariante = () => {
    if (!newV.tipo) return;
    setLocalV(p => [...p, { ...newV, id: crypto.randomUUID() }]);
    setNewV({ tipo:"", data:"", protocollo:"", nota:"" });
  };
  const removeVariante = (id) => setLocalV(p => p.filter(v => v.id !== id));

  const saveAll = async () => {
    setSaving(true);
    const { nota, flProtocollo, scadenza, stato } = parseNote(pratica.note);
    const noteStr  = serializeNote(nota, localV, flProtocollo, scadenza, stato);
    const { error } = await supabase.from("pratiche_edilizie").update({ note: noteStr }).eq("id", pratica.id);
    setSaving(false);
    if (error) { showToast("Errore: "+error.message); return; }
    showToast("Varianti aggiornate", "success");
    const varianteAggiunta = localV.length > initial.length;
    onSaved();
    onClose();
    if (varianteAggiunta) onVarianteAdded?.();
  };

  return (
    <div style={{ position:"fixed", inset:0, zIndex:80, display:"flex", alignItems:"center", justifyContent:"center", background:"rgba(14,14,13,0.6)", padding:16 }}>
      <div style={{ width:"100%", maxWidth:580, background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`1px solid ${T.glassBorder}`, borderRadius:T.radiusLg, padding:"clamp(18px, 5vw, 28px)", maxHeight:"88vh", overflowY:"auto" }}>

        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:20 }}>
          <div>
            <div style={{ fontSize:15, fontWeight:600, color:T.ink }}>Varianti edilizie</div>
            <div style={{ ...mono, fontSize:10, color:T.muted, marginTop:4 }}>
              {pratica.tipo_pratica}{pratica.protocollo ? ` · ${pratica.protocollo}` : ""}
            </div>
          </div>
          <button onClick={onClose} style={{ background:"none", border:"none", cursor:"pointer", color:T.muted, fontSize:20, lineHeight:1 }}>×</button>
        </div>

        {localV.length > 0 && (
          <div style={{ marginBottom:16, display:"flex", flexDirection:"column", gap:6 }}>
            {localV.map(v => (
              <div key={v.id} style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 12px", background:T.surface, border:`0.5px solid ${T.border}`, borderRadius:T.radiusSm }}>
                <span style={{ ...mono, fontSize:10, color:T.navy, border:`0.5px solid ${T.navy}`, borderRadius:T.radiusSm, padding:"1px 6px", flexShrink:0 }}>{v.tipo}</span>
                <div style={{ flex:1, minWidth:0 }}>
                  {v.protocollo && <span style={{ ...mono, fontSize:10, color:T.ink }}>{v.protocollo}</span>}
                  {v.data && <span style={{ ...mono, fontSize:10, color:T.muted, marginLeft: v.protocollo?8:0 }}>{fmtDate(v.data)}</span>}
                  {v.nota && <span style={{ fontSize:11, color:T.muted, marginLeft:8 }}>{v.nota}</span>}
                </div>
                <button onClick={() => removeVariante(v.id)} style={{ background:"none", border:"none", cursor:"pointer", color:T.muted, fontSize:15, lineHeight:1 }}>×</button>
              </div>
            ))}
          </div>
        )}

        {localV.length === 0 && (
          <div style={{ textAlign:"center", padding:"20px 0 16px", display:"flex", flexDirection:"column", alignItems:"center", gap:8 }}>
            <div style={{ fontSize:24, opacity:0.2 }}>🔀</div>
            <div style={{ ...mono, fontSize:10, color:T.muted }}>Nessuna variante inserita</div>
          </div>
        )}

        {/* Form nuova variante */}
        <div style={{ padding:16, background:T.bg, border:`0.5px solid ${T.border}`, borderRadius:T.radiusSm, marginBottom:16 }}>
          <div style={{ ...mono, fontSize:10, letterSpacing:"0.18em", textTransform:"uppercase", color:T.muted, marginBottom:10 }}>Nuova variante</div>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
            <div style={{ gridColumn:"span 2" }}>
              <FieldLabel T={T} required>Tipo variante</FieldLabel>
              <select value={newV.tipo} onChange={e => setNewV(p => ({ ...p, tipo:e.target.value }))} style={{ ...inputSt, cursor:"pointer" }}>
                <option value="">— Seleziona —</option>
                {TIPI_VARIANTE.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div>
              <FieldLabel T={T}>N° Protocollo</FieldLabel>
              <input type="text" value={newV.protocollo} onChange={e => setNewV(p => ({ ...p, protocollo:e.target.value }))} placeholder="Es. PG. 12345" style={inputSt}/>
            </div>
            <div>
              <FieldLabel T={T}>Data</FieldLabel>
              <input type="date" value={newV.data} onChange={e => setNewV(p => ({ ...p, data:e.target.value }))} style={{ ...inputSt, fontFamily:"var(--font-label)", fontSize:11 }}/>
            </div>
            <div style={{ gridColumn:"span 2" }}>
              <FieldLabel T={T}>Note</FieldLabel>
              <input type="text" value={newV.nota} onChange={e => setNewV(p => ({ ...p, nota:e.target.value }))} placeholder="Note sulla variante..." style={inputSt}/>
            </div>
          </div>
          <div style={{ display:"flex", justifyContent:"flex-end", marginTop:10 }}>
            <button onClick={addVariante} disabled={!newV.tipo} style={{ ...mono, fontSize:10, letterSpacing:"0.08em", textTransform:"uppercase", padding:"6px 16px", background:T.navy, color:T.bg, border:"none", borderRadius:T.radiusSm, cursor:newV.tipo?"pointer":"not-allowed", opacity:newV.tipo?1:0.5 }}>
              + Aggiungi
            </button>
          </div>
        </div>

        <div style={{ display:"flex", justifyContent:"flex-end", gap:10, paddingTop:16, borderTop:`0.5px solid ${T.border}` }}>
          <button onClick={onClose} style={{ ...mono, fontSize:11, letterSpacing:"0.08em", textTransform:"uppercase", padding:"8px 20px", border:`0.5px solid ${T.borderMd}`, borderRadius:T.radiusSm, background:"transparent", color:T.ink, cursor:"pointer" }}>
            Annulla
          </button>
          <button onClick={saveAll} disabled={saving} style={{ ...mono, fontSize:11, letterSpacing:"0.08em", textTransform:"uppercase", padding:"8px 20px", background:T.navy, color:T.bg, border:"none", borderRadius:T.radiusSm, cursor:saving?"not-allowed":"pointer", opacity:saving?0.6:1 }}>
            <ProgressLabel busy={saving} busyLabel="Salvataggio">Salva varianti</ProgressLabel>
          </button>
        </div>
      </div>
    </div>
  );
}

// ── MODAL SCADENZA ────────────────────────────────────────────────
function ScadenzaModal({ praticaId, tipoPratica, onClose, onSaved }) {
  const { T } = useTheme();
  const showToast = useToast();
  const mono = { fontFamily:"var(--font-label)" };
  const inputSt = {
    width:"100%", padding:"8px 10px", boxSizing:"border-box",
    border:`0.5px solid ${T.borderMd}`, borderRadius:T.radiusSm,
    background:T.surface, color:T.ink, fontSize:12,
    fontFamily:"var(--font-ui)", outline:"none",
  };

  const [giorni, setGiorni]         = useState("");
  const [label, setLabel]           = useState("");
  const [saving, setSaving]         = useState(false);
  const [existing, setExisting]     = useState(null); // scadenza esistente

  useBodyScrollLock(true);
  useEscKey(() => onClose(), true);

  // Carica scadenza esistente
  useEffect(() => {
    supabase.from("pratiche_edilizie").select("note").eq("id", praticaId).single()
      .then(({ data }) => {
        const sc = parseNote(data?.note).scadenza;
        if (sc) { setExisting(sc); setLabel(sc.label||""); setGiorni(sc.giorni ? String(sc.giorni) : ""); }
      });
  }, [praticaId]);

  const presets = [30, 60, 90, 180];

  const dataCalcolata = giorni && !isNaN(parseInt(giorni)) ? (() => {
    const d = new Date();
    d.setDate(d.getDate() + parseInt(giorni));
    return d.toISOString().slice(0,10);
  })() : null;

  const persistScadenza = async (scadenza) => {
    const { data: rows } = await supabase.from("pratiche_edilizie").select("note").eq("id", praticaId).single();
    const { nota, varianti, flProtocollo, stato } = parseNote(rows?.note);
    const newNote = serializeNote(nota, varianti, flProtocollo, scadenza, stato);
    return supabase.from("pratiche_edilizie").update({ note: newNote }).eq("id", praticaId);
  };

  const handleSave = async () => {
    if (!dataCalcolata) return;
    setSaving(true);
    const scadenza = { data: dataCalcolata, label: label || `Scadenza ${tipoPratica}`, giorni: parseInt(giorni) };
    const { error } = await persistScadenza(scadenza);
    setSaving(false);
    if (error) { showToast("Errore: "+error.message); return; }
    showToast("Scadenza impostata ✓", "success");
    onSaved();
    onClose();
  };

  const handleRemove = async () => {
    if (!(await conferma("Rimuovere la scadenza?"))) return;
    setSaving(true);
    const { error } = await persistScadenza(null);
    setSaving(false);
    if (error) { showToast("Errore: "+error.message); return; }
    showToast("Scadenza rimossa", "success");
    onSaved();
    onClose();
  };

  return (
    <div style={{ position:"fixed", inset:0, zIndex:90, display:"flex", alignItems:"center", justifyContent:"center", background:"rgba(14,14,13,0.65)", padding:16 }}>
      <div style={{ width:"100%", maxWidth:400, background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`1px solid ${T.glassBorder}`, borderRadius:T.radiusLg, padding:28 }}>

        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:20 }}>
          <div>
            <div style={{ fontSize:15, fontWeight:600, color:T.ink }}>{existing ? "Modifica scadenza" : "Imposta scadenza"}</div>
            <div style={{ ...mono, fontSize:10, color:T.muted, marginTop:4 }}>{tipoPratica}</div>
          </div>
          <button onClick={onClose} style={{ background:"none", border:"none", cursor:"pointer", color:T.muted, fontSize:20, lineHeight:1 }}>×</button>
        </div>

        {existing && (
          <div style={{ ...mono, fontSize:10, color:T.muted, background:T.surface, border:`0.5px solid ${T.border}`, borderRadius:T.radiusSm, padding:"8px 10px", marginBottom:16 }}>
            Scadenza attuale: <span style={{ color:T.ink }}>{fmtDate(existing.data)}</span>
          </div>
        )}

        {/* Preset giorni */}
        <div style={{ marginBottom:12 }}>
          <FieldLabel T={T} required>Tra quanti giorni?</FieldLabel>
          <div style={{ display:"flex", gap:6, marginBottom:8 }}>
            {presets.map(g => (
              <button key={g} onClick={() => setGiorni(String(g))}
                style={{ ...mono, fontSize:10, padding:"4px 10px",
                  border:`0.5px solid ${giorni===String(g) ? T.navy : T.border}`,
                  borderRadius:T.radiusSm,
                  background: giorni===String(g) ? (T.navyLight||"rgba(19,49,92,0.07)") : "transparent",
                  color: giorni===String(g) ? T.navy : T.muted,
                  cursor:"pointer" }}>
                {g}gg
              </button>
            ))}
          </div>
          <input type="number" min="1" max="1825" value={giorni}
            onChange={e => setGiorni(e.target.value)}
            placeholder="oppure inserisci numero..."
            style={{ ...inputSt, ...mono, fontSize:11 }}/>
          {dataCalcolata && (
            <div style={{ ...mono, fontSize:10, color:T.navy, marginTop:6 }}>
              → Scade il {fmtDate(dataCalcolata)}
            </div>
          )}
        </div>

        {/* Label opzionale */}
        <div style={{ marginBottom:20 }}>
          <FieldLabel T={T}>Etichetta (opzionale)</FieldLabel>
          <input type="text" value={label} onChange={e => setLabel(e.target.value)}
            placeholder={`Es. Scadenza ${tipoPratica}`}
            style={inputSt}/>
        </div>

        <div style={{ display:"flex", justifyContent:"space-between", gap:8, paddingTop:16, borderTop:`0.5px solid ${T.border}` }}>
          {existing ? (
            <button onClick={handleRemove} style={{ ...mono, fontSize:10, letterSpacing:"0.06em", textTransform:"uppercase", padding:"8px 16px", border:`0.5px solid ${T.red}`, borderRadius:T.radiusSm, background:"transparent", color:T.red, cursor:"pointer" }}>
              Rimuovi
            </button>
          ) : (
            <button onClick={onClose} style={{ ...mono, fontSize:11, letterSpacing:"0.08em", textTransform:"uppercase", padding:"8px 20px", border:`0.5px solid ${T.borderMd}`, borderRadius:T.radiusSm, background:"transparent", color:T.muted, cursor:"pointer" }}>
              Salta
            </button>
          )}
          <button onClick={handleSave} disabled={saving || !dataCalcolata}
            style={{ ...mono, fontSize:11, letterSpacing:"0.08em", textTransform:"uppercase", padding:"8px 24px", background:T.navy, color:T.bg, border:"none", borderRadius:T.radiusSm, cursor: saving||!dataCalcolata?"not-allowed":"pointer", opacity: saving||!dataCalcolata?0.6:1 }}>
            <ProgressLabel busy={saving} busyLabel="Salvataggio">Imposta scadenza</ProgressLabel>
          </button>
        </div>
      </div>
    </div>
  );
}

// ── COMPONENTE PRINCIPALE ─────────────────────────────────────────
export default function PraticaEdiliziaPanel({ projectId, studioId, commesse = [], autoOpenForm = false, openSignal }) {
  const { T } = useTheme();
  const showToast = useToast();
  const navigate = useNavigate();

  const mono = { fontFamily:"var(--font-label)" };
  const inputSt = {
    width:"100%", padding:"8px 10px", boxSizing:"border-box",
    border:`0.5px solid ${T.borderMd}`, borderRadius:T.radiusSm,
    background:T.surface, color:T.ink, fontSize:12,
    fontFamily:"var(--font-ui)", outline:"none",
  };

  const [pratiche, setPratiche]   = useState([]);
  const [loading, setLoading]     = useState(true);
  const [saving, setSaving]       = useState(false);

  const tool = useProjectTool("pratiche");
  const { open: listOpen, setOpen: setListOpen } = tool;
  const [formOpen, setFormOpen]   = useState(false);
  // apertura esterna (dal Centro documenti)
  useEffect(() => { if (openSignal) setListOpen(true); }, [openSignal]);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm]           = useState(EMPTY_FORM);

  const [variantiOpen, setVariantiOpen]           = useState(false);
  const [variantePraticaId, setVariantePraticaId] = useState(null);

  const [fineLavoriOpen, setFineLavoriOpen]           = useState(false);
  const [fineLavoriPraticaId, setFineLavoriPraticaId] = useState(null);

  // scadenza: aperto dopo salvataggio pratica
  const [scadenzaOpen, setScadenzaOpen]         = useState(false);
  const [scadenzaPraticaId, setScadenzaPraticaId] = useState(null);
  const [scadenzaTipo, setScadenzaTipo]           = useState("");

  // avviso "vuoi inserire i diritti?" → porta al popup Costi Extra della commessa
  const [dirittiPrompt, setDirittiPrompt]       = useState(false);
  const [pendingDiritti, setPendingDiritti]     = useState(false); // in attesa che si chiuda la scadenza
  const [chosenCommessaId, setChosenCommessaId] = useState("");

  const anySubModal = variantiOpen || fineLavoriOpen || scadenzaOpen;
  useBodyScrollLock(tool.modal && !anySubModal);
  useBodyScrollLock(formOpen && !anySubModal);
  useEscKey(() => {
    if (anySubModal) return;
    if (formOpen)  { setFormOpen(false);  return; }
    if (tool.modal) { setListOpen(false);  }
  }, (tool.modal || formOpen) && !anySubModal);

  // ── LOAD ────────────────────────────────────────────────────────
  useEffect(() => {
    if (!projectId || !studioId) return;
    load();
  }, [projectId, studioId]);

  const load = async () => {
    setLoading(true);
    const { data } = await supabase
      .from("pratiche_edilizie").select("*")
      .eq("project_id", projectId).order("created_at", { ascending:true });
    setPratiche(data || []);
    setLoading(false);
  };

  // ── APRI FORM ────────────────────────────────────────────────────
  const openNew = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormOpen(true);
  };

  // Arrivo da una commessa ("vuoi inserire una pratica?") → apri subito il form
  useEffect(() => {
    if (autoOpenForm) openNew();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── PROPONI DIRITTI (COSTI) SULLA COMMESSA ───────────────────────
  const proposeDiritti = () => {
    if (!commesse || commesse.length === 0) return; // nessuna commessa → niente da fare
    setChosenCommessaId(commesse.length === 1 ? commesse[0].id : "");
    setDirittiPrompt(true);
  };
  const goToDiritti = () => {
    const targetId = commesse.length === 1 ? commesse[0].id : chosenCommessaId;
    if (!targetId) return;
    setDirittiPrompt(false);
    navigate(`/commesse/${targetId}`, { state: { openCostoDiritti: true } });
  };

  const openEdit = (p) => {
    const { nota, varianti, stato } = parseNote(p.note);
    setEditingId(p.id);
    setForm({
      categoria:            catFromTipo(p.tipo_pratica),
      tipo_pratica:         p.tipo_pratica||"",
      protocollo:           p.protocollo||"",
      data_presentazione:   p.data_presentazione||"",
      data_protocollazione: p.data_protocollazione||"",
      nota,
      varianti,
      stato: stato||"in_istruttoria",
    });
    setFormOpen(true);
  };

  // ── SALVA ────────────────────────────────────────────────────────
  const handleSave = async () => {
    if (!form.tipo_pratica) return;
    setSaving(true);
    // Recupera scadenza esistente se modifica (per non perderla)
    let existingScadenza = null;
    if (editingId) {
      const { data: existing } = await supabase.from("pratiche_edilizie").select("note").eq("id", editingId).single();
      existingScadenza = parseNote(existing?.note).scadenza;
    }
    const payload = {
      project_id:           projectId,
      studio:               studioId,
      tipo_pratica:         form.tipo_pratica,
      protocollo:           form.protocollo||null,
      data_presentazione:   form.data_presentazione||null,
      data_protocollazione: form.data_protocollazione||null,
      note:                 serializeNote(form.nota, form.varianti, "", existingScadenza, form.stato),
      updated_at:           new Date().toISOString(),
    };
    let savedId = editingId;
    if (editingId) {
      const { error } = await supabase.from("pratiche_edilizie").update(payload).eq("id", editingId);
      if (error) { showToast("Errore: "+error.message); setSaving(false); return; }
    } else {
      const { data: inserted, error } = await supabase.from("pratiche_edilizie").insert(payload).select("id").single();
      if (error) { showToast("Errore: "+error.message); setSaving(false); return; }
      savedId = inserted?.id;
    }
    showToast(editingId ? "Pratica aggiornata" : "Pratica aggiunta", "success");
    setSaving(false);
    setFormOpen(false);
    load();
    // Proponi scadenza solo su nuova pratica (o se non ne ha già una)
    if (!existingScadenza && savedId) {
      setScadenzaPraticaId(savedId);
      setScadenzaTipo(form.tipo_pratica);
      setScadenzaOpen(true);
      // Solo per una pratica NUOVA: dopo la scadenza, proponi i diritti sulla commessa
      if (!editingId) setPendingDiritti(true);
    }
  };

  // ── ELIMINA ──────────────────────────────────────────────────────
  const handleDelete = async (id) => {
    if (!(await conferma("Eliminare questa pratica?"))) return;
    const pratica = pratiche.find(p => p.id === id);
    const { error } = await supabase.from("pratiche_edilizie").delete().eq("id", id);
    if (error) { showToast("Errore: "+error.message); return; }
    showToast("Pratica eliminata", "success");
    load();
  };

  // ── CAMBIO STATO INLINE ──────────────────────────────────────────
  const handleChangeStato = async (pratica, newStato) => {
    const parsed = parseNote(pratica.note);
    const newNote = serializeNote(parsed.nota, parsed.varianti, parsed.flProtocollo, parsed.scadenza, newStato);
    const { error } = await supabase.from("pratiche_edilizie").update({ note: newNote }).eq("id", pratica.id);
    if (error) { showToast("Errore: "+error.message); return; }
    // aggiorna localmente senza reload completo
    setPratiche(prev => prev.map(p => p.id === pratica.id ? { ...p, note: newNote } : p));
    showToast(`Stato: ${getStato(newStato).label}`, "success", 1500);
  };

  // ── AGGIORNAMENTO FORM ────────────────────────────────────────────
  const setField = (k, v) => setForm(p => {
    const n = { ...p, [k]:v };
    if (k==="tipo_pratica") n.categoria = catFromTipo(v);
    if (k==="data_presentazione" && SAME_DATE.includes(n.tipo_pratica)) n.data_protocollazione = v;
    if (k==="data_protocollazione" && SAME_DATE.includes(n.tipo_pratica)) n.data_presentazione = v;
    if (k==="tipo_pratica" && SAME_DATE.includes(v)) {
      if (n.data_presentazione) n.data_protocollazione = n.data_presentazione;
      else if (n.data_protocollazione) n.data_presentazione = n.data_protocollazione;
    }
    return n;
  });

  const variantePratica   = variantePraticaId   ? pratiche.find(p => p.id === variantePraticaId)   : null;
  const fineLavoriPratica = fineLavoriPraticaId  ? pratiche.find(p => p.id === fineLavoriPraticaId) : null;

  if (loading) return null;

  const totale     = pratiche.length;
  const isSameDate = SAME_DATE.includes(form.tipo_pratica);

  // Bottone azione inline
  const ActionBtn = ({ onClick, active, color, children }) => {
    const c = color || T.navy;
    return (
      <button onClick={onClick} style={{
        ...mono, fontSize:10, whiteSpace:"nowrap",
        color: active ? c : T.muted,
        background: active ? `color-mix(in srgb, ${c} 10%, transparent)` : "transparent",
        border:`0.5px solid ${active ? "transparent" : T.borderMd}`,
        borderRadius:999, padding:"4px 10px", cursor:"pointer", flexShrink:0,
        fontWeight: active ? 600 : 400,
      }}>
        {children}
      </button>
    );
  };

  // Bottone icona (modifica / elimina)
  const IconBtn = ({ onClick, title, danger, children }) => (
    <button onClick={onClick} title={title} aria-label={title} style={{
      width:28, height:28, flexShrink:0, display:"flex", alignItems:"center", justifyContent:"center",
      background:"transparent", border:"none", borderRadius:999, cursor:"pointer",
      color: danger ? T.red : T.muted, opacity: danger ? 0.75 : 1,
    }}>
      {children}
    </button>
  );

  return (
    <>
      {/* ── WIDGET ─────────────────────────────────────────────── */}
      {tool.inline ? <ToolPill tool={tool} label="Pratiche" /> : (
      <button {...tool.pillProps} onClick={() => setListOpen(true)} style={{
        display:"flex", alignItems:"center", gap:8,
        border:`0.5px solid ${T.navy}`, borderRadius:T.radiusSm,
        background: totale > 0 ? (T.navyLight||"rgba(19,49,92,0.07)") : "transparent",
        height:34, padding:"0 12px", cursor:"pointer",
      }}>
        <span style={{ ...mono, fontSize:10, letterSpacing:"0.15em", textTransform:"uppercase", color:T.navy, fontWeight:600 }}>
          Pratiche
        </span>
        {totale > 0
          ? <span style={{ ...mono, fontSize:10, color:T.navy, border:`0.5px solid ${T.navy}`, borderRadius:T.radiusSm, padding:"1px 6px" }}>{totale}</span>
          : <span style={{ ...mono, fontSize:10, color:T.muted }}>+ Aggiungi</span>
        }
      </button>
      )}
      <BodyPortal>

      {/* ── MODAL LISTA ────────────────────────────────────────── */}
      <ToolModal tool={tool}
          overlayStyle={{ position:"fixed", inset:0, zIndex:60, display:"flex", alignItems:"center", justifyContent:"center", background:"rgba(14,14,13,0.5)", padding:16 }}
          cardStyle={{ width:"100%", maxWidth:680, background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`1px solid ${T.glassBorder}`, borderRadius:T.radiusLg, padding:28, maxHeight:"88vh", overflowY:"auto" }}
          inlineStyle={typeof window !== "undefined" && window.innerWidth < 768 ? { padding: 18 } : undefined}>

            {/* Header */}
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:20 }}>
              <div>
                <div style={{ fontSize:16, fontWeight:600, color:T.ink, letterSpacing:"-0.02em" }}>Pratiche</div>
                <div style={{ ...mono, fontSize:10, color:T.muted, marginTop:4 }}>Autorizzazioni e pratiche collegate al progetto</div>
              </div>
              {!tool.inline && <button onClick={() => setListOpen(false)} style={{ background:"none", border:"none", cursor:"pointer", color:T.muted, fontSize:20, lineHeight:1 }}>×</button>}
            </div>

            {/* Lista */}
            {pratiche.length === 0 ? (
              <div style={{ textAlign:"center", padding:"40px 0", display:"flex", flexDirection:"column", alignItems:"center", gap:10 }}>
                <div style={{ fontSize:28, opacity:0.2 }}>📋</div>
                <div style={{ ...mono, fontSize:11, color:T.muted }}>Nessuna pratica inserita</div>
              </div>
            ) : (
              <div style={{ display:"flex", flexDirection:"column", gap:8, marginBottom:16 }}>
                {CATEGORIE.map(cat => {
                  const items = pratiche.filter(p => catFromTipo(p.tipo_pratica) === cat.id);
                  if (!items.length) return null;
                  return (
                    <div key={cat.id}>
                      <div style={{ ...mono, fontSize:10, letterSpacing:"0.2em", textTransform:"uppercase", color:T.muted, marginBottom:6, marginTop:4 }}>
                        {cat.icon} {cat.label}
                      </div>
                      {items.map(p => {
                        const { varianti, scadenza, stato: statoId } = parseNote(p.note);
                        const statoObj   = getStato(statoId);
                        const statoColor = statoObj.id === "in_istruttoria" ? T.navy : statoObj.color; // navy leggibile anche in dark
                        const isEdilizia = cat.id === "edilizia";
                        const hasFl = !!p.data_fine_lavori;
                        const today = new Date().toISOString().slice(0,10);
                        const scadExpired = scadenza?.data && scadenza.data < today;
                        const scadSoon   = scadenza?.data && !scadExpired && Math.round((new Date(scadenza.data) - new Date(today)) / 86400000) <= 7;
                        const scadColor  = scadExpired ? T.red : scadSoon ? "#b45309" : T.navy;
                        return (
                          <div key={p.id} style={{ background:T.surface, border:`0.5px solid ${scadExpired ? T.red : T.border}`, borderRadius:T.radiusSm, padding:"12px 14px", marginBottom:8 }}>
                            {/* Riga 1: tipo + azioni */}
                            <div style={{ display:"flex", alignItems:"center", gap:6 }}>
                              <div style={{ flex:1, minWidth:0, fontSize:14, fontWeight:600, color:T.ink, letterSpacing:"-0.01em", lineHeight:1.3 }}>
                                {p.tipo_pratica}
                              </div>
                              <IconBtn title="Modifica" onClick={() => openEdit(p)}>
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
                              </IconBtn>
                              <IconBtn title="Elimina" danger onClick={() => handleDelete(p.id)}>
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>
                              </IconBtn>
                            </div>
                            {/* Riga meta: stato + protocollo + presentazione */}
                            <div style={{ display:"flex", alignItems:"center", flexWrap:"wrap", columnGap:12, rowGap:6, marginTop:6 }}>
                              <div style={{ position:"relative", flexShrink:0 }}>
                                <select
                                  value={statoId || "in_istruttoria"}
                                  onChange={e => { e.stopPropagation(); handleChangeStato(p, e.target.value); }}
                                  onClick={e => e.stopPropagation()}
                                  title="Cambia stato"
                                  style={{ ...mono, fontSize:10, fontWeight:600, color:statoColor, background:`color-mix(in srgb, ${statoColor} 12%, transparent)`, border:"none", borderRadius:999, padding:"4px 22px 4px 10px", cursor:"pointer", outline:"none", appearance:"none", WebkitAppearance:"none", whiteSpace:"nowrap" }}>
                                  {STATI_PRATICA.map(s => (
                                    <option key={s.id} value={s.id}>{s.label}</option>
                                  ))}
                                </select>
                                <span aria-hidden style={{ position:"absolute", right:9, top:"50%", transform:"translateY(-50%)", fontSize:7, color:statoColor, pointerEvents:"none" }}>▼</span>
                              </div>
                              {p.protocollo && <span style={{ ...mono, fontSize:10, color:T.muted, whiteSpace:"nowrap" }}>Prot. <span style={{ color:T.ink }}>{p.protocollo}</span></span>}
                              {p.data_presentazione && <span style={{ ...mono, fontSize:10, color:T.muted, whiteSpace:"nowrap" }}>pres. {fmtDate(p.data_presentazione)}</span>}
                            </div>
                            {/* Riga 2: chip azioni */}
                            <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginTop:10, paddingTop:10, borderTop:`0.5px solid ${T.border}` }}>
                              {isEdilizia && <>
                                <ActionBtn
                                  active={hasFl}
                                  onClick={() => { setFineLavoriPraticaId(p.id); setFineLavoriOpen(true); }}>
                                  {hasFl ? `Fine lavori · ${fmtDate(p.data_fine_lavori)}` : "+ Fine lavori"}
                                </ActionBtn>
                                <ActionBtn
                                  active={varianti.length > 0}
                                  onClick={() => { setVariantePraticaId(p.id); setVariantiOpen(true); }}>
                                  {varianti.length > 0 ? `Varianti (${varianti.length})` : "+ Variante"}
                                </ActionBtn>
                              </>}
                              {/* Scadenza — visibile per tutte le categorie, colorata se vicina/scaduta */}
                              <ActionBtn
                                active={!!scadenza?.data}
                                color={scadenza?.data ? scadColor : undefined}
                                onClick={() => { setScadenzaPraticaId(p.id); setScadenzaTipo(p.tipo_pratica); setScadenzaOpen(true); }}>
                                {scadenza?.data
                                  ? `${scadExpired ? "Scaduta" : "Scadenza"} · ${fmtDate(scadenza.data)}`
                                  : "+ Scadenza"}
                              </ActionBtn>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Footer lista */}
            <div style={{ borderTop:`0.5px solid ${T.border}`, paddingTop:16, display:"flex", justifyContent: tool.inline ? "flex-end" : "space-between", alignItems:"center" }}>
              {!tool.inline && <button onClick={() => setListOpen(false)} style={{ ...mono, fontSize:11, letterSpacing:"0.08em", textTransform:"uppercase", padding:"8px 20px", border:`0.5px solid ${T.borderMd}`, borderRadius:T.radiusSm, background:"transparent", color:T.ink, cursor:"pointer" }}>
                Chiudi
              </button>}
              <button onClick={openNew} style={{ ...mono, fontSize:11, letterSpacing:"0.08em", textTransform:"uppercase", padding:"8px 20px", background:T.navy, color:T.bg, border:"none", borderRadius:T.radiusSm, cursor:"pointer" }}>
                + Aggiungi pratica
              </button>
            </div>
      </ToolModal>

      {/* ── MODAL FORM AGGIUNGI / MODIFICA ─────────────────────── */}
      {formOpen && (
        <div style={{ position:"fixed", inset:0, zIndex:70, display:"flex", alignItems:"center", justifyContent:"center", background:"rgba(14,14,13,0.55)", padding:16 }}>
          <div style={{ width:"100%", maxWidth:620, background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`1px solid ${T.glassBorder}`, borderRadius:T.radiusLg, padding:28, maxHeight:"90vh", overflowY:"auto" }}>

            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom:24 }}>
              <div style={{ fontSize:15, fontWeight:600, color:T.ink, letterSpacing:"-0.02em" }}>
                {editingId ? "Modifica pratica" : "Nuova pratica"}
              </div>
              <button onClick={() => setFormOpen(false)} style={{ background:"none", border:"none", cursor:"pointer", color:T.muted, fontSize:20, lineHeight:1 }}>×</button>
            </div>

            {/* Selezione categoria */}
            <div style={{ marginBottom:20 }}>
              <FieldLabel T={T} required>Categoria</FieldLabel>
              <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
                {CATEGORIE.map(cat => (
                  <button key={cat.id}
                    onClick={() => {
                      const defaultTipo = cat.id==="osap" ? "OSAP" : cat.id==="insegne" ? "Insegna" : cat.id==="scia_comm" ? "SCIA Commerciale" : cat.id==="paesaggistica" ? TIPO_PAESAGGISTICA : cat.id==="monumentale" ? TIPO_MONUMENTALE : "";
                      setForm(p => ({ ...p, categoria:cat.id, tipo_pratica:defaultTipo }));
                    }}
                    style={{
                      ...mono, fontSize:10, letterSpacing:"0.06em", padding:"6px 12px",
                      border:`0.5px solid ${form.categoria===cat.id ? T.navy : T.border}`,
                      borderRadius:T.radiusSm,
                      background: form.categoria===cat.id ? (T.navyLight||"rgba(19,49,92,0.07)") : T.surface,
                      color: form.categoria===cat.id ? T.navy : T.ink,
                      cursor:"pointer",
                    }}>
                    {cat.icon} {cat.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Campi per categoria */}
            {form.categoria && (
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:16 }}>

                {/* EDILIZIA */}
                {form.categoria === "edilizia" && <>
                  <div>
                    <FieldLabel T={T} required>Tipo pratica</FieldLabel>
                    <select value={form.tipo_pratica} onChange={e => setField("tipo_pratica", e.target.value)} style={{ ...inputSt, cursor:"pointer" }}>
                      <option value="">— Seleziona —</option>
                      {TIPI_EDILIZIA.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </div>
                  <div>
                    <FieldLabel T={T}>N° Protocollo</FieldLabel>
                    <input type="text" value={form.protocollo} onChange={e => setField("protocollo", e.target.value)} placeholder="Es. PG. 12345" style={inputSt}/>
                  </div>
                  <div>
                    <FieldLabel T={T}>{isSameDate ? "Data pres. / protocollazione" : "Data presentazione"}</FieldLabel>
                    <input type="date" value={form.data_presentazione} onChange={e => setField("data_presentazione", e.target.value)} style={{ ...inputSt, ...mono, fontSize:11 }}/>
                    {isSameDate && form.tipo_pratica && (
                      <div style={{ ...mono, fontSize:10, color:T.muted, marginTop:4 }}>Coincide con protocollazione per {form.tipo_pratica}</div>
                    )}
                  </div>
                  {!isSameDate && (
                    <div>
                      <FieldLabel T={T}>Data protocollazione</FieldLabel>
                      <input type="date" value={form.data_protocollazione} onChange={e => setField("data_protocollazione", e.target.value)} style={{ ...inputSt, ...mono, fontSize:11 }}/>
                    </div>
                  )}
                  <div style={{ gridColumn:"span 2" }}>
                    <FieldLabel T={T}>Note</FieldLabel>
                    <input type="text" value={form.nota} onChange={e => setField("nota", e.target.value)} placeholder="Note aggiuntive..." style={inputSt}/>
                  </div>
                </>}

                {/* OSAP */}
                {form.categoria === "osap" && <>
                  <div style={{ gridColumn:"span 2" }}>
                    <FieldLabel T={T}>N° Protocollo / Autorizzazione</FieldLabel>
                    <input type="text" value={form.protocollo} onChange={e => setField("protocollo", e.target.value)} placeholder="Es. OSP-2024-001" style={inputSt}/>
                  </div>
                  <div>
                    <FieldLabel T={T}>Data presentazione</FieldLabel>
                    <input type="date" value={form.data_presentazione} onChange={e => setField("data_presentazione", e.target.value)} style={{ ...inputSt, ...mono, fontSize:11 }}/>
                  </div>
                  <div>
                    <FieldLabel T={T}>Data di rilascio autorizzazione</FieldLabel>
                    <input type="date" value={form.data_protocollazione} onChange={e => setField("data_protocollazione", e.target.value)} style={{ ...inputSt, ...mono, fontSize:11 }}/>
                  </div>
                  <div style={{ gridColumn:"span 2" }}>
                    <FieldLabel T={T}>Note</FieldLabel>
                    <input type="text" value={form.nota} onChange={e => setField("nota", e.target.value)} placeholder="Note aggiuntive..." style={inputSt}/>
                  </div>
                </>}

                {/* INSEGNE */}
                {form.categoria === "insegne" && <>
                  <div>
                    <FieldLabel T={T}>N° Protocollo</FieldLabel>
                    <input type="text" value={form.protocollo} onChange={e => setField("protocollo", e.target.value)} placeholder="Es. PG. 12345" style={inputSt}/>
                  </div>
                  <div>
                    <FieldLabel T={T}>Data presentazione</FieldLabel>
                    <input type="date" value={form.data_presentazione} onChange={e => setField("data_presentazione", e.target.value)} style={{ ...inputSt, ...mono, fontSize:11 }}/>
                  </div>
                  <div style={{ gridColumn:"span 2" }}>
                    <FieldLabel T={T}>Note</FieldLabel>
                    <input type="text" value={form.nota} onChange={e => setField("nota", e.target.value)} placeholder="Tipo insegna, dimensioni..." style={inputSt}/>
                  </div>
                </>}

                {/* SCIA COMMERCIALE */}
                {form.categoria === "scia_comm" && <>
                  <div>
                    <FieldLabel T={T}>N° Protocollo</FieldLabel>
                    <input type="text" value={form.protocollo} onChange={e => setField("protocollo", e.target.value)} placeholder="Es. PG. 12345" style={inputSt}/>
                  </div>
                  <div>
                    <FieldLabel T={T}>Data presentazione</FieldLabel>
                    <input type="date" value={form.data_presentazione} onChange={e => setField("data_presentazione", e.target.value)} style={{ ...inputSt, ...mono, fontSize:11 }}/>
                  </div>
                  <div style={{ gridColumn:"span 2" }}>
                    <FieldLabel T={T}>Note</FieldLabel>
                    <input type="text" value={form.nota} onChange={e => setField("nota", e.target.value)} placeholder="Attività, metratura..." style={inputSt}/>
                  </div>
                </>}

                {/* CATASTO */}
                {form.categoria === "catasto" && <>
                  <div style={{ gridColumn:"span 2" }}>
                    <FieldLabel T={T} required>Tipo pratica catastale</FieldLabel>
                    <select value={form.tipo_pratica} onChange={e => setField("tipo_pratica", e.target.value)} style={{ ...inputSt, cursor:"pointer" }}>
                      <option value="">— Seleziona —</option>
                      {TIPI_CATASTO.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </div>
                  <div>
                    <FieldLabel T={T}>N° Pratica</FieldLabel>
                    <input type="text" value={form.protocollo} onChange={e => setField("protocollo", e.target.value)} placeholder="Es. CAT-2024-001" style={inputSt}/>
                  </div>
                  <div>
                    <FieldLabel T={T}>Data presentazione</FieldLabel>
                    <input type="date" value={form.data_presentazione} onChange={e => setField("data_presentazione", e.target.value)} style={{ ...inputSt, ...mono, fontSize:11 }}/>
                  </div>
                  <div style={{ gridColumn:"span 2" }}>
                    <FieldLabel T={T}>Note</FieldLabel>
                    <input type="text" value={form.nota} onChange={e => setField("nota", e.target.value)} placeholder="Note aggiuntive..." style={inputSt}/>
                  </div>
                </>}

                {/* PAESAGGISTICA */}
                {form.categoria === "paesaggistica" && <>
                  <div>
                    <FieldLabel T={T}>Data presentazione</FieldLabel>
                    <input type="date" value={form.data_presentazione} onChange={e => setField("data_presentazione", e.target.value)} style={{ ...inputSt, ...mono, fontSize:11 }}/>
                  </div>
                  <div>
                    <FieldLabel T={T}>Data rilascio autorizzazione</FieldLabel>
                    <input type="date" value={form.data_protocollazione} onChange={e => setField("data_protocollazione", e.target.value)} style={{ ...inputSt, ...mono, fontSize:11 }}/>
                  </div>
                  <div style={{ gridColumn:"span 2" }}>
                    <FieldLabel T={T}>N° Protocollo / Autorizzazione</FieldLabel>
                    <input type="text" value={form.protocollo} onChange={e => setField("protocollo", e.target.value)} placeholder="Es. Aut. paes. 2024-001" style={inputSt}/>
                    <div style={{ ...mono, fontSize:10, color:T.muted, marginTop:4 }}>Il protocollo arriva con il rilascio dell'autorizzazione</div>
                  </div>
                  <div style={{ gridColumn:"span 2" }}>
                    <FieldLabel T={T}>Note</FieldLabel>
                    <input type="text" value={form.nota} onChange={e => setField("nota", e.target.value)} placeholder="Note aggiuntive..." style={inputSt}/>
                  </div>
                </>}

                {/* MONUMENTALE */}
                {form.categoria === "monumentale" && <>
                  <div>
                    <FieldLabel T={T}>Data presentazione</FieldLabel>
                    <input type="date" value={form.data_presentazione} onChange={e => setField("data_presentazione", e.target.value)} style={{ ...inputSt, ...mono, fontSize:11 }}/>
                  </div>
                  <div>
                    <FieldLabel T={T}>Data rilascio autorizzazione</FieldLabel>
                    <input type="date" value={form.data_protocollazione} onChange={e => setField("data_protocollazione", e.target.value)} style={{ ...inputSt, ...mono, fontSize:11 }}/>
                  </div>
                  <div style={{ gridColumn:"span 2" }}>
                    <FieldLabel T={T}>N° Protocollo / Autorizzazione</FieldLabel>
                    <input type="text" value={form.protocollo} onChange={e => setField("protocollo", e.target.value)} placeholder="Es. Aut. mon. 2024-001" style={inputSt}/>
                    <div style={{ ...mono, fontSize:10, color:T.muted, marginTop:4 }}>Il protocollo arriva con il rilascio dell'autorizzazione</div>
                  </div>
                  <div style={{ gridColumn:"span 2" }}>
                    <FieldLabel T={T}>Note</FieldLabel>
                    <input type="text" value={form.nota} onChange={e => setField("nota", e.target.value)} placeholder="Note aggiuntive..." style={inputSt}/>
                  </div>
                </>}

              </div>
            )}

            {/* Stato pratica — sempre visibile se categoria selezionata */}
            {form.categoria && (
              <div style={{ marginTop:16 }}>
                <FieldLabel T={T}>Stato pratica</FieldLabel>
                <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
                  {STATI_PRATICA.map(s => (
                    <button key={s.id} onClick={() => setField("stato", s.id)}
                      style={{ ...mono, fontSize:10, letterSpacing:"0.06em", padding:"6px 12px",
                        border:`0.5px solid ${form.stato===s.id ? s.color : T.border}`,
                        borderRadius:T.radiusSm,
                        background: form.stato===s.id ? s.color+"22" : "transparent",
                        color: form.stato===s.id ? s.color : T.muted,
                        cursor:"pointer" }}>
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Footer form */}
            <div style={{ display:"flex", justifyContent:"flex-end", gap:10, marginTop:24, paddingTop:16, borderTop:`0.5px solid ${T.border}` }}>
              <button onClick={() => setFormOpen(false)} style={{ ...mono, fontSize:11, letterSpacing:"0.08em", textTransform:"uppercase", padding:"8px 20px", border:`0.5px solid ${T.borderMd}`, borderRadius:T.radiusSm, background:"transparent", color:T.ink, cursor:"pointer" }}>
                Annulla
              </button>
              <button onClick={handleSave} disabled={saving || !form.tipo_pratica}
                style={{ ...mono, fontSize:11, letterSpacing:"0.08em", textTransform:"uppercase", padding:"8px 20px", background:T.navy, color:T.bg, border:"none", borderRadius:T.radiusSm, cursor: saving||!form.tipo_pratica ? "not-allowed" : "pointer", opacity: saving||!form.tipo_pratica ? 0.6 : 1 }}>
                <ProgressLabel busy={saving} busyLabel="Salvataggio">{editingId ? "Aggiorna" : "Salva pratica"}</ProgressLabel>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL FINE LAVORI ──────────────────────────────────── */}
      {fineLavoriOpen && fineLavoriPratica && (
        <FineLavoriModal
          pratica={fineLavoriPratica}
          onClose={() => setFineLavoriOpen(false)}
          onSaved={load}
        />
      )}

      {/* ── MODAL VARIANTI ─────────────────────────────────────── */}
      {variantiOpen && variantePratica && (
        <VariantiModal
          pratica={variantePratica}
          onClose={() => setVariantiOpen(false)}
          onSaved={load}
          onVarianteAdded={proposeDiritti}
        />
      )}

      {/* ── MODAL SCADENZA ─────────────────────────────────────── */}
      {scadenzaOpen && scadenzaPraticaId && (
        <ScadenzaModal
          praticaId={scadenzaPraticaId}
          tipoPratica={scadenzaTipo}
          onClose={() => {
            setScadenzaOpen(false); setScadenzaPraticaId(null);
            if (pendingDiritti) { setPendingDiritti(false); proposeDiritti(); }
          }}
          onSaved={load}
        />
      )}

      {/* ── AVVISO: VUOI INSERIRE I DIRITTI? ───────────────────── */}
      {dirittiPrompt && (
        <div style={{ position:"fixed", inset:0, zIndex:95, display:"flex", alignItems:"center", justifyContent:"center", background:"rgba(14,14,13,0.65)", padding:16 }}>
          <div style={{ width:"100%", maxWidth:420, background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`1px solid ${T.glassBorder}`, borderRadius:T.radiusLg, padding:28 }}>
            <div style={{ fontSize:15, fontWeight:600, color:T.ink, marginBottom:8 }}>Inserire i diritti?</div>
            <div style={{ fontSize:13, color:T.ink, lineHeight:1.5, marginBottom:16 }}>
              Vuoi inserire i diritti (costi) di questa pratica nella commessa?
            </div>

            {commesse.length > 1 && (
              <div style={{ marginBottom:20 }}>
                <FieldLabel T={T} required>Commessa</FieldLabel>
                <select value={chosenCommessaId} onChange={e => setChosenCommessaId(e.target.value)}
                  style={{ ...inputSt, cursor:"pointer" }}>
                  <option value="">— Seleziona commessa —</option>
                  {commesse.map(c => <option key={c.id} value={c.id}>{c.nome_commessa || "Commessa"}</option>)}
                </select>
              </div>
            )}

            <div style={{ display:"flex", justifyContent:"flex-end", gap:10, paddingTop:16, borderTop:`0.5px solid ${T.border}` }}>
              <button onClick={() => setDirittiPrompt(false)} style={{ ...mono, fontSize:11, letterSpacing:"0.08em", textTransform:"uppercase", padding:"8px 20px", border:`0.5px solid ${T.borderMd}`, borderRadius:T.radiusSm, background:"transparent", color:T.ink, cursor:"pointer" }}>
                Non ora
              </button>
              <button onClick={goToDiritti} disabled={commesse.length > 1 && !chosenCommessaId}
                style={{ ...mono, fontSize:11, letterSpacing:"0.08em", textTransform:"uppercase", padding:"8px 20px", background:T.navy, color:T.bg, border:"none", borderRadius:T.radiusSm, cursor:(commesse.length > 1 && !chosenCommessaId)?"not-allowed":"pointer", opacity:(commesse.length > 1 && !chosenCommessaId)?0.6:1 }}>
                Sì, inserisci
              </button>
            </div>
          </div>
        </div>
      )}
      </BodyPortal>
    </>
  );
}
