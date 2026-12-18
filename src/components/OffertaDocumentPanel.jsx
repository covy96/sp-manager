import { useEffect, useMemo, useRef, useState } from "react";
import Toggle from "./Toggle";
import ProgressLabel from "./ProgressLabel";
import { supabase } from "../lib/supabase";
import { useTheme } from "../contexts/ThemeContext";
import { FormRow, FormGroup, inputPiatto } from "./FormRows";
import { useToast } from "../contexts/ToastContext";
import { useEscKey } from "../hooks/useEscKey";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import {
  resolveTemplate, estraiCampi, compilaTesto, testoOpzionePagamento, testoVoce,
  rateCommessaDaPagamento, importiD, RATE_D_DEFAULT, etichettaSconto,
} from "../lib/offertaTemplate";
import {
  normalizzaDocumento, calcolaTotali, importoSezione, euro, quantitaVoce,
} from "../lib/offertaModel";
import { generaOffertaPdf } from "../lib/offertaPdf";
import { generaOffertaDocx } from "../lib/offertaDocx";
import CalcoloCompensoModal from "./CalcoloCompensoModal";
import { useIsMobile } from "../hooks/useIsMobile";
import { conferma } from "../lib/conferma";

const mono = { fontFamily: "var(--font-label)" };

// Testo senza i marcatori **…**, per l'anteprima nel pannello
const pulisci = (t) => String(t).replace(/\*\*/g, "");

// Data/ora leggibile per l'etichetta delle versioni.
const formattaData = (ts) => {
  try {
    return new Date(ts).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch { return ""; }
};

// Importo di una rata: importo_fisso (se ≠0) oppure percentuale × base. Stessa
// formula del trigger DB (database/incassato_trigger.sql).
const importoRata = (r, base) => {
  const f = Number(r?.importo_fisso);
  return (f && f !== 0) ? f : (Number(base) || 0) * (Number(r?.percentuale) || 0) / 100;
};
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Campi «…» di un testo → input compilabili. Definito FUORI dal componente:
// se stesse dentro verrebbe ricreato ad ogni render e gli input perderebbero
// il focus dopo un solo carattere.
function CampiTesto({ testo, valori, onChange, inputSt }) {
  const campi = estraiCampi(testo);
  if (campi.length === 0) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
      {campi.map(c => (
        <div key={c.key} style={{ flex: "0 1 auto" }}>
          <input
            value={valori?.[c.key] || ""}
            onChange={e => onChange(c.key, e.target.value)}
            placeholder={c.label}
            style={{ ...inputSt, width: Math.max(90, Math.min(240, c.label.length * 7 + 30)), padding: "4px 8px", fontSize: 11 }}
          />
        </div>
      ))}
    </div>
  );
}

// Campo rosso "in linea" che va a capo insieme al testo (contentEditable):
// la larghezza resta quella della riga e il testo lungo continua sotto,
// con il punto finale subito dopo l'ultima parola.
function CampoInlineMultiriga({ value, onChange, placeholder = "", color, style }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (el && el.innerText !== (value || "")) el.innerText = value || "";
  }, [value]);
  const leggi = e => onChange(e.currentTarget.innerText.replace(/\s*\n\s*/g, " "));
  return (
    <span
      ref={ref}
      className="asm-campo-multiriga"
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      data-placeholder={placeholder}
      onInput={leggi}
      onKeyDown={e => { if (e.key === "Enter") e.preventDefault(); }}
      onPaste={e => {
        e.preventDefault();
        const t = (e.clipboardData.getData("text/plain") || "").replace(/\s*\n\s*/g, " ");
        document.execCommand("insertText", false, t);
      }}
      style={{
        color, fontWeight: 600, outline: "none", padding: "0 4px",
        borderBottom: `1px dashed ${color}`, wordBreak: "break-word", overflowWrap: "anywhere",
        WebkitBoxDecorationBreak: "clone", boxDecorationBreak: "clone", cursor: "text",
        ...style,
      }}
    />
  );
}

export default function OffertaDocumentPanel({
  offerta, studio, onClose, onSaved,
  mode = "edit",
  numeroIniziale = "",
  progetti = [], globalContacts: globalContactsProp = [], serviceTemplates = [], teamMembers = [],
  onCreate, canManage = true,
}) {
  const { T, isDark } = useTheme();
  const showToast = useToast();
  const isCreate = mode === "create";
  // Popup "Calcola compenso" PM + DL: con il popup aperto Esc chiude solo quello.
  const [calcoloAperto, setCalcoloAperto] = useState(false);
  const isMobile = useIsMobile();
  const chiudiCalcolo = useMemo(() => () => setCalcoloAperto(false), []);
  useEscKey(calcoloAperto ? chiudiCalcolo : onClose, true);
  useBodyScrollLock(true);

  // Template del documento risolto per lo studio (default + override salvati).
  const tpl = useMemo(() => resolveTemplate(studio), [studio]);
  const { SEZIONI, BLOCCHI_FISSI, INQUADRAMENTO, MODALITA_PAGAMENTO } = tpl;

  const [doc, setDoc]         = useState(() => normalizzaDocumento(offerta?.documento, offerta, tpl));
  const [saving, setSaving]   = useState(false);
  const [busy, setBusy]       = useState("");
  const [aperte, setAperte]   = useState({});
  const [ricerca, setRicerca] = useState("");   // ricerca voci per nome app / testo

  // Storico versioni: ogni salvataggio aggiunge uno snapshot in cima.
  const [versioni, setVersioni] = useState(() => Array.isArray(offerta?.documento_versioni) ? offerta.documento_versioni : []);
  const [versioneAttiva, setVersioneAttiva] = useState(() => (Array.isArray(offerta?.documento_versioni) && offerta.documento_versioni[0]?.n) || null);
  const [versioniAperte, setVersioniAperte] = useState(false);
  const [menuVer, setMenuVer] = useState(null); // n della versione col menu ⋮ aperto

  // Sincronizzazione commessa quando si modifica un'offerta accettata.
  const [syncModal, setSyncModal] = useState(null); // dati per il modal "Aggiorna commessa"
  const [syncStep, setSyncStep]   = useState("scelta"); // 'scelta' | 'tieni'
  const [syncSaving, setSyncSaving] = useState(false);

  // ── Anagrafica offerta (solo in modalità create) ────────────────────────────
  const [ana, setAna] = useState({
    numero_offerta: "", data_offerta: new Date().toISOString().slice(0, 10),
    nome_offerta: "", cliente: "", note: "",
  });
  // Numero proposto (successivo all'offerta più recente): arriva anche dopo
  // l'apertura, si applica solo se il campo è ancora vuoto.
  useEffect(() => {
    if (mode === "create" && numeroIniziale) setAna((p) => (p.numero_offerta ? p : { ...p, numero_offerta: numeroIniziale }));
  }, [mode, numeroIniziale]);
  const [clientSuggestions, setClientSuggestions] = useState([]);
  const [createError, setCreateError] = useState("");

  // Nome e numero offerta modificabili in modifica (in creazione si usa `ana.*`).
  const [nomeEdit, setNomeEdit] = useState(() => offerta?.nome_offerta || "");
  const [numeroEdit, setNumeroEdit] = useState(() => offerta?.numero_offerta || "");
  const [clienteEdit, setClienteEdit] = useState(() => offerta?.cliente || "");
  const [clienteSugg, setClienteSugg] = useState([]);
  // I genitori in modifica non passano i contatti: li carico qui se mancano.
  const [contattiCaricati, setContattiCaricati] = useState([]);
  useEffect(() => {
    if (globalContactsProp.length > 0 || !offerta?.studio) return;
    supabase.from("global_contacts").select("id,full_name").eq("studio", offerta.studio).is("deleted_at", null)
      .then(({ data }) => setContattiCaricati(data || []));
  }, [offerta?.studio, globalContactsProp.length]);
  const globalContacts = globalContactsProp.length > 0 ? globalContactsProp : contattiCaricati;

  useEffect(() => {
    setNomeEdit(offerta?.nome_offerta || "");
    setNumeroEdit(offerta?.numero_offerta || "");
    const nd = normalizzaDocumento(offerta?.documento, offerta, tpl);
    setDoc(nd);
    const vs = Array.isArray(offerta?.documento_versioni) ? offerta.documento_versioni : [];
    setVersioni(vs);
    // Versione attiva = quella che coincide col documento corrente dell'offerta.
    const ndStr = JSON.stringify(nd);
    const match = vs.find(v => JSON.stringify(normalizzaDocumento(v.doc, offerta, tpl)) === ndStr);
    setVersioneAttiva(match?.n ?? vs[0]?.n ?? null);
  }, [offerta?.id]);

  const tot = useMemo(() => calcolaTotali(doc, tpl), [doc, tpl]);

  // Indice piatto delle voci per la casella di ricerca (nome app + testo).
  const indiceVoci = useMemo(() => {
    const out = [];
    SEZIONI.forEach(sez => sez.gruppi.forEach(g => g.voci.forEach(v => {
      out.push({ sezId: sez.id, sezTitolo: sez.titolo, voceId: v.id, nomeApp: v.nomeApp || "", testo: pulisci(v.testo) });
    })));
    return out;
  }, [SEZIONI]);

  const risultatiRicerca = useMemo(() => {
    const q = ricerca.trim().toLowerCase();
    if (q.length < 2) return [];
    return indiceVoci
      .filter(x => x.nomeApp.toLowerCase().includes(q) || x.testo.toLowerCase().includes(q))
      .sort((a, b) => {
        // Priorità ai match sul nome app.
        const an = a.nomeApp.toLowerCase().includes(q) ? 0 : 1;
        const bn = b.nomeApp.toLowerCase().includes(q) ? 0 : 1;
        return an - bn;
      })
      .slice(0, 12);
  }, [ricerca, indiceVoci]);

  // Flag da ricerca: attiva voce + sezione (e apre la sezione), o disattiva la voce.
  const toggleDaRicerca = (r) => {
    const attiva = !!doc.sezioni?.[r.sezId]?.voci?.[r.voceId]?.attiva;
    if (attiva) {
      setVoce(r.sezId, r.voceId, { attiva: false });
    } else {
      setSez(r.sezId, { attiva: true });
      setVoce(r.sezId, r.voceId, { attiva: true });
      setAperte(a => ({ ...a, [r.sezId]: true }));
    }
  };

  // Oggetto offerta minimo per i generatori (numero/nome) in modalità create.
  const offGen = isCreate
    ? { numero_offerta: ana.numero_offerta, nome_offerta: ana.nome_offerta, cliente: ana.cliente }
    : { ...offerta, nome_offerta: nomeEdit.trim() || offerta?.nome_offerta, numero_offerta: numeroEdit.trim() || offerta?.numero_offerta, cliente: clienteEdit.trim() || offerta?.cliente };

  // Cliente → committente: rispecchia il valore, ma non sovrascrive un
  // committente già modificato a mano.
  const onClienteChange = (val) => {
    setDoc(d => ({
      ...d,
      destinatario: {
        ...d.destinatario,
        nome: (!d.destinatario.nome || d.destinatario.nome === ana.cliente) ? val : d.destinatario.nome,
      },
    }));
    setAna(p => ({ ...p, cliente: val }));
    const q = val.trim().toLowerCase();
    setClientSuggestions(q.length >= 2
      ? globalContacts.filter(c => (c.full_name || "").toLowerCase().includes(q)).slice(0, 8)
      : []);
  };

  // ── stili ──────────────────────────────────────────────────────────────────
  const inputSt = {
    width: "100%", padding: "8px 10px", boxSizing: "border-box",
    border: `0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm,
    background: T.surface, color: T.ink, fontSize: 12,
    fontFamily: "var(--font-ui)", outline: "none",
  };
  const labelSt = { fontFamily: "var(--font-ui)", fontSize: 13, fontWeight: 600, color: T.muted, marginBottom: 8 };
  const cardSt = { background: T.inputBg, border: `1px solid ${T.border}`, borderRadius: 16, padding: "16px 18px", marginBottom: 14 };
  const btn = (primary, extra = {}) => ({
    background: primary ? T.navy : "transparent",
    color: primary ? T.bg : T.ink,
    border: primary ? "none" : `0.5px solid ${T.borderMd}`,
    borderRadius: 99, fontFamily: "var(--font-ui)", fontSize: 14, fontWeight: 600,
    padding: "10px 18px", cursor: "pointer", whiteSpace: "nowrap",
    boxShadow: primary ? "0 4px 14px rgba(19,49,92,0.25)" : "none", ...extra,
  });

  // ── mutatori ───────────────────────────────────────────────────────────────
  const set = (patch) => setDoc(d => ({ ...d, ...patch }));
  const setDest = (k, v) => setDoc(d => ({ ...d, destinatario: { ...d.destinatario, [k]: v } }));
  const setSez = (sid, patch) => setDoc(d => ({ ...d, sezioni: { ...d.sezioni, [sid]: { ...d.sezioni[sid], ...patch } } }));
  // Sezioni con il pulsante "Calcola" (stesso popup per entrambe).
  const SEZ_CALCOLO = { project_management: "pm", direzione_lavori: "dl" };
  // Salva dal popup: PM e DL entrano come prezzo forfettario (sezioni attivate),
  // i dati inseriti restano nel documento per riaprire il calcolo.
  const salvaCalcolo = ({ pm, dl, dati }) => {
    setDoc(d => {
      const sezioni = { ...d.sezioni };
      [["project_management", pm], ["direzione_lavori", dl]].forEach(([sid, val]) => {
        if (sezioni[sid]) sezioni[sid] = { ...sezioni[sid], attiva: true, prezzo: String(val) };
      });
      return { ...d, sezioni, calcoloCompenso: dati };
    });
    setCalcoloAperto(false);
    showToast?.("Compensi PM e DL inseriti nell'offerta", "success");
  };
  const setVoce = (sid, vid, patch) => setDoc(d => ({
    ...d,
    sezioni: { ...d.sezioni, [sid]: { ...d.sezioni[sid], voci: { ...d.sezioni[sid].voci, [vid]: { ...d.sezioni[sid].voci[vid], ...patch } } } },
  }));
  const setCampoVoce = (sid, vid, key, val) => setDoc(d => {
    const v = d.sezioni[sid].voci[vid];
    return { ...d, sezioni: { ...d.sezioni, [sid]: { ...d.sezioni[sid], voci: { ...d.sezioni[sid].voci, [vid]: { ...v, campi: { ...v.campi, [key]: val } } } } } };
  });
  const setCampoInq = (key, val) => setDoc(d => ({ ...d, inquadramento: { ...d.inquadramento, campi: { ...d.inquadramento.campi, [key]: val } } }));
  const setInq = (patch) => setDoc(d => ({ ...d, inquadramento: { ...d.inquadramento, ...patch } }));
  const toggleBlocco = (bid) => setDoc(d => ({ ...d, blocchi: { ...d.blocchi, [bid]: !d.blocchi[bid] } }));
  const togglePagamento = (oid) => setDoc(d => {
    const cur = d.pagamento.opzioni || [];
    return { ...d, pagamento: { ...d.pagamento, opzioni: cur.includes(oid) ? cur.filter(x => x !== oid) : [...cur, oid] } };
  });
  // Testo modificato di un'opzione A/B: salvato in pagamento.testi[id]; se
  // torna uguale al testo di base viene rimosso (così segue i default).
  const setTestoOpzione = (oid, testo, base) => setDoc(d => {
    const testi = { ...(d.pagamento.testi || {}) };
    if (testo === base) delete testi[oid]; else testi[oid] = testo;
    return { ...d, pagamento: { ...d.pagamento, testi } };
  });
  const setRateC = (idx, patch) => setDoc(d => ({ ...d, pagamento: { ...d.pagamento, rateC: (d.pagamento.rateC || []).map((r, i) => i === idx ? { ...r, ...patch } : r) } }));
  const addRateC = () => setDoc(d => ({ ...d, pagamento: { ...d.pagamento, rateC: [...(d.pagamento.rateC || []), { percentuale: 0, descrizione: "" }] } }));
  // Opzione D: importi in euro (stringhe come digitate, convertite in numero
  // solo per totali, documento e rate della commessa).
  const rateDCorr = (d) => Array.isArray(d.pagamento.rateD) ? d.pagamento.rateD : RATE_D_DEFAULT.map(r => ({ ...r }));
  const setRateD = (idx, patch) => setDoc(d => ({ ...d, pagamento: { ...d.pagamento, rateD: rateDCorr(d).map((r, i) => i === idx ? { ...r, ...patch } : r) } }));
  const addRateD = () => setDoc(d => ({ ...d, pagamento: { ...d.pagamento, rateD: [...rateDCorr(d), { importo: "", descrizione: "" }] } }));
  const removeRateD = (idx) => setDoc(d => ({ ...d, pagamento: { ...d.pagamento, rateD: rateDCorr(d).filter((_, i) => i !== idx) } }));
  const removeRateC = (idx) => setDoc(d => ({ ...d, pagamento: { ...d.pagamento, rateC: (d.pagamento.rateC || []).filter((_, i) => i !== idx) } }));

  // ── azioni ─────────────────────────────────────────────────────────────────
  const salva = async () => {
    setSaving(true);
    const stamp = Date.now();
    const docStr = JSON.stringify(doc);
    // Se il documento coincide con una versione già in storico non ne creo una
    // nuova: la promuovo a principale. Altrimenti registro una nuova versione.
    const esistente = versioni.find(v => JSON.stringify(normalizzaDocumento(v.doc, offerta, tpl)) === docStr);
    let nuoveVersioni = versioni;
    let attivaN;
    if (esistente) {
      attivaN = esistente.n;
    } else {
      const nPrec = versioni.reduce((mx, v) => Math.max(mx, Number(v.n) || 0), 0);
      const nuova = { n: nPrec + 1, ts: new Date().toISOString(), doc };
      nuoveVersioni = [nuova, ...versioni].slice(0, 30);
      attivaN = nuova.n;
    }

    // Il recap dell'offerta segue sempre la versione salvata: le sezioni attive
    // diventano le voci, con sconti e totale allineati. Se il documento non ha
    // prestazioni attive le voci esistenti non vengono toccate.
    const patch = { documento: doc, documento_versioni: nuoveVersioni };
    // Nome e numero offerta editati nel pannello (salvati solo se non svuotati).
    if (nomeEdit.trim() && nomeEdit.trim() !== offerta.nome_offerta) patch.nome_offerta = nomeEdit.trim();
    if (numeroEdit.trim() && numeroEdit.trim() !== offerta.numero_offerta) patch.numero_offerta = numeroEdit.trim();
    // Cliente: se il nuovo nome non è un contatto esistente può essere una rinomina
    // → propaga a Clienti e a progetti/commesse/offerte collegati per nome.
    const oldCliente = (offerta.cliente || "").trim();
    const newCliente = clienteEdit.trim();
    if (newCliente && newCliente !== oldCliente) {
      patch.cliente = newCliente;
      const low = (x) => (x || "").trim().toLowerCase();
      const esiste = globalContacts.some(c => low(c.full_name) === low(newCliente));
      const daRinominare = globalContacts.some(c => low(c.full_name) === low(oldCliente));
      if (!esiste && daRinominare && window.confirm(
        `Rinominare il cliente "${oldCliente}" in "${newCliente}" anche nella sezione Clienti e in tutti i progetti, commesse e offerte collegati?\n\nOK = rinomina ovunque\nAnnulla = cambia solo questa offerta`)) {
        const ops = await Promise.all([
          supabase.from("global_contacts").update({ full_name: newCliente }).eq("studio", offerta.studio).ilike("full_name", oldCliente),
          supabase.from("projects").update({ client: newCliente }).eq("studio", offerta.studio).ilike("client", oldCliente),
          supabase.from("commesse").update({ cliente: newCliente }).eq("studio", offerta.studio).ilike("cliente", oldCliente),
          supabase.from("offerte").update({ cliente: newCliente }).eq("studio", offerta.studio).ilike("cliente", oldCliente),
        ]);
        const failed = ops.find(r => r.error);
        if (failed) { setSaving(false); showToast("Errore rinomina cliente: " + failed.error.message, "error"); return false; }
      }
    }
    if (tot.righe.length > 0) {
      patch.voci = tot.righe.map((r, i) => ({ id: `sez${i}_${stamp}`, nome: r.titolo, prezzo: r.importo, attiva: true }));
      patch.sconto = Number(doc.sconto) || 0;
      patch.sconto_fisso = Number(doc.scontoFisso) || null;
      patch.importo_offerta_base = tot.totale;
      patch.importo_totale = tot.totale;
    }

    const { error } = await supabase.from("offerte").update(patch).eq("id", offerta.id);
    setSaving(false);
    if (error) { showToast(`Errore salvataggio: ${error.message}`, "error"); return false; }
    setVersioni(nuoveVersioni);
    setVersioneAttiva(attivaN);
    showToast(esistente ? `Versione ${attivaN} resa principale` : `Versione ${attivaN} salvata`, "success");
    onSaved?.({ ...offerta, ...patch });
    // Offerta già accettata: propone di aggiornare la commessa collegata.
    if (offerta.stato === "accettata" && offerta.commessa_id) {
      await checkCommessaSync(tot.totale);
    }
    return true;
  };

  const eliminaVersione = async (v) => {
    setMenuVer(null);
    if (!(await conferma(`Eliminare la Versione ${v.n}? L'operazione non è reversibile.`))) return;
    const nuove = versioni.filter(x => x.n !== v.n);
    const { error } = await supabase.from("offerte").update({ documento_versioni: nuove }).eq("id", offerta.id);
    if (error) { showToast("Errore eliminazione: " + error.message, "error"); return; }
    setVersioni(nuove);
    // Ricalcola la versione attiva rispetto al documento corrente.
    const docStr = JSON.stringify(doc);
    const match = nuove.find(x => JSON.stringify(normalizzaDocumento(x.doc, offerta, tpl)) === docStr);
    setVersioneAttiva(match?.n ?? null);
    showToast(`Versione ${v.n} eliminata`, "success");
    onSaved?.({ ...offerta, documento_versioni: nuove });
  };

  const caricaVersione = (v) => {
    setDoc(normalizzaDocumento(v.doc, offerta, tpl));
    setVersioneAttiva(v.n);
    setVersioniAperte(false);
    showToast(`Versione ${v.n} caricata — premi Salva per renderla principale`, "success");
  };

  // Righe rata dal documento (Opzione C, oppure % scritte nell'Opzione A/B).
  const buildRateRows = (commessaId, pagamento, totale) =>
    rateCommessaDaPagamento(pagamento, totale).map((r, i) => ({
      commessa_id: commessaId, studio: offerta.studio, numero_rata: i + 1,
      label: r.label, percentuale: r.percentuale, importo_fisso: r.importo ?? null, pagato: false,
    }));

  // Dopo aver salvato un'offerta accettata: se il totale cambia, propone di
  // aggiornare la commessa e ricalibrare le rate.
  const checkCommessaSync = async (newTotal) => {
    const { data: comm } = await supabase.from("commesse").select("id, importo_offerta_base").eq("id", offerta.commessa_id).single();
    if (!comm) return;
    const oldBase = Number(comm.importo_offerta_base) || 0;
    if (Math.abs(round2(newTotal) - round2(oldBase)) < 0.005) return; // nessuna differenza
    const { data: rate } = await supabase.from("suddivisione_pagamenti").select("*").eq("commessa_id", comm.id).is("deleted_at", null).order("numero_rata", { ascending: true });
    const rateAll = rate || [];
    const pagate = rateAll.filter(r => r.pagato);
    const nonPagate = rateAll.filter(r => !r.pagato);
    const sommaPagate = round2(pagate.reduce((s, r) => s + importoRata(r, oldBase), 0));
    const residuo = round2(Math.max(0, newTotal - sommaPagate));
    // Precompila le non pagate proporzionalmente alle quote attuali.
    const pesoTot = nonPagate.reduce((s, r) => s + importoRata(r, oldBase), 0);
    const editRate = nonPagate.map(r => {
      const peso = pesoTot > 0 ? importoRata(r, oldBase) / pesoTot : 1 / (nonPagate.length || 1);
      return { id: r.id, label: r.label, numero_rata: r.numero_rata, importo: round2(residuo * peso) };
    });
    if (editRate.length > 0) {
      const somma = editRate.reduce((s, e) => s + e.importo, 0);
      editRate[editRate.length - 1].importo = round2(editRate[editRate.length - 1].importo + (residuo - somma));
    }
    const nuovaRata = (nonPagate.length === 0 && residuo > 0) ? { importo: residuo } : null;
    const maxN = rateAll.reduce((mx, r) => Math.max(mx, Number(r.numero_rata) || 0), 0);
    setSyncStep("scelta");
    setSyncModal({ commessaId: comm.id, oldBase, newTotal, pagate, nonPagate, sommaPagate, residuo, editRate, nuovaRata, maxN });
  };

  // Riallinea gli importi dei proforma della commessa alla somma delle rate/costi
  // collegati sul nuovo importo base (i proforma memorizzano importo_totale).
  const ricalcolaProforme = async (commessaId, base) => {
    const [{ data: rateNow }, { data: costiNow }, { data: prof }] = await Promise.all([
      supabase.from("suddivisione_pagamenti").select("id, percentuale, importo_fisso").eq("commessa_id", commessaId).is("deleted_at", null),
      supabase.from("costi_extra").select("id, importo").eq("commessa_id", commessaId).is("deleted_at", null),
      supabase.from("proforma").select("id, suddivisione_pagamento_ids, costo_extra_ids").eq("commessa_id", commessaId),
    ]);
    const rateMap = Object.fromEntries((rateNow || []).map(r => [r.id, r]));
    const costiMap = Object.fromEntries((costiNow || []).map(c => [c.id, Number(c.importo) || 0]));
    for (const p of (prof || [])) {
      const fromRate = (p.suddivisione_pagamento_ids || []).reduce((s, id) => s + (rateMap[id] ? importoRata(rateMap[id], base) : 0), 0);
      const fromCosti = (p.costo_extra_ids || []).reduce((s, id) => s + (costiMap[id] || 0), 0);
      await supabase.from("proforma").update({ importo_totale: round2(fromRate + fromCosti) }).eq("id", p.id);
    }
  };

  const applicaSync = async (scelta) => {
    const sm = syncModal;
    if (!sm) return;
    setSyncSaving(true);
    try {
      if (scelta === "ricalibra") {
        // Nessun pagamento: se il nuovo documento definisce una modalità di
        // pagamento, rigenera le rate; altrimenti mantiene le rate (%) esistenti.
        const nuove = buildRateRows(sm.commessaId, doc.pagamento, sm.newTotal);
        if (nuove.length > 0) {
          const ids = [...sm.pagate, ...sm.nonPagate].map(r => r.id);
          if (ids.length) await supabase.from("suddivisione_pagamenti").update({ deleted_at: new Date().toISOString() }).in("id", ids);
          await supabase.from("suddivisione_pagamenti").insert(nuove);
        }
        await supabase.from("commesse").update({ importo_offerta_base: sm.newTotal, importo_totale: sm.newTotal }).eq("id", sm.commessaId);
      } else if (scelta === "aggiornaTutto") {
        await supabase.from("commesse").update({ importo_offerta_base: sm.newTotal, importo_totale: sm.newTotal }).eq("id", sm.commessaId);
      } else if (scelta === "tieni") {
        // Congela le pagate al loro importo attuale.
        for (const r of sm.pagate) {
          await supabase.from("suddivisione_pagamenti").update({ importo_fisso: importoRata(r, sm.oldBase), percentuale: null }).eq("id", r.id);
        }
        // Applica gli importi (editati) alle rate non pagate.
        for (const e of sm.editRate) {
          await supabase.from("suddivisione_pagamenti").update({ importo_fisso: round2(e.importo), percentuale: null }).eq("id", e.id);
        }
        // Eventuale nuova rata col saldo rimanente.
        if (sm.nuovaRata && round2(sm.nuovaRata.importo) > 0) {
          await supabase.from("suddivisione_pagamenti").insert({ commessa_id: sm.commessaId, studio: offerta.studio, numero_rata: sm.maxN + 1, label: "Saldo rimanente", percentuale: null, importo_fisso: round2(sm.nuovaRata.importo), pagato: false });
        }
        await supabase.from("commesse").update({ importo_offerta_base: sm.newTotal, importo_totale: sm.newTotal }).eq("id", sm.commessaId);
      }
      // Ricalcola gli importi dei proforma collegati alle rate/costi aggiornati.
      await ricalcolaProforme(sm.commessaId, sm.newTotal);
      showToast("Commessa aggiornata", "success");
    } catch (e) {
      showToast("Errore aggiornamento commessa: " + (e?.message || e), "error");
    }
    setSyncSaving(false);
    setSyncModal(null);
  };

  const generaPdf = async () => {
    setBusy("pdf");
    try { await generaOffertaPdf({ offerta: offGen, studio, documento: doc }); }
    catch (e) { showToast(`Errore PDF: ${e.message}`, "error"); }
    setBusy("");
  };

  const generaWord = async () => {
    setBusy("docx");
    try { await generaOffertaDocx({ offerta: offGen, studio, documento: doc }); }
    catch (e) { showToast(`Errore Word: ${e.message}`, "error"); }
    setBusy("");
  };

  // Crea una nuova offerta a partire dal documento: le sezioni attive diventano
  // le voci dell'offerta (una voce per sezione) e la config documento è salvata.
  const crea = async () => {
    if (!ana.nome_offerta.trim() || !ana.cliente.trim()) {
      setCreateError("Compila nome offerta e cliente");
      return;
    }
    setCreateError("");
    setSaving(true);
    const stamp = Date.now();
    const voci = tot.righe.map((r, i) => ({
      id: `sez${i}_${stamp}`, nome: r.titolo, prezzo: r.importo, attiva: true,
    }));
    await onCreate?.({
      numero_offerta: ana.numero_offerta,
      nome_offerta: ana.nome_offerta,
      cliente: ana.cliente,
      data_offerta: ana.data_offerta,
      note: ana.note,
      voci,
      sconto: doc.sconto,
      sconto_fisso: doc.scontoFisso,
      documento: doc,
    });
    setSaving(false);
    // onCreate gestisce la chiusura in caso di successo.
  };

  const Check = ({ checked, onChange }) => (
    <Toggle size="sm" checked={!!checked} onChange={__on => onChange({ target: { checked: __on } })} />
  );

  // Campo modificabile "in linea" nel fac-simile della lettera: testo rosso,
  // larghezza automatica. È una funzione che ritorna un <input> (non un
  // componente): reconciliato per posizione, non perde il focus.
  const campoInline = (value, onChange, placeholder = "", extra = {}) => {
    const len = String(value || placeholder || "").length;
    return (
      <input value={value || ""} onChange={e => onChange(e.target.value)} placeholder={placeholder}
        style={{ display: "inline-block", verticalAlign: "baseline", border: "none", borderBottom: `1px dashed ${T.red}`, background: "transparent", color: T.red, fontWeight: 600, fontFamily: "inherit", fontSize: "inherit", lineHeight: "inherit", padding: "0 4px", outline: "none", width: `${Math.max(len + 1, 4)}ch`, maxWidth: "100%", ...extra }} />
    );
  };

  return (
    <>
    <div className="asm-modal-bg" style={{ position: "fixed", inset: 0, zIndex: 70, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div className="asm-modal-content" style={{
        width: "100%", maxWidth: 860, maxHeight: "92vh", display: "flex", flexDirection: "column",
        background: isDark ? T.glassBg : "#F2F3F7", backdropFilter: T.blur, WebkitBackdropFilter: T.blur,
        border: `1px solid ${T.glassBorder}`, boxShadow: T.shadowLg, borderRadius: 24, overflow: "hidden",
      }}>
        {/* Testata */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "20px 28px 16px", borderBottom: `0.5px solid ${T.border}` }}>
          <div style={{ minWidth: 0 }}>
            {!isCreate && <div style={{ ...mono, fontSize: 10, letterSpacing: "0.2em", textTransform: "uppercase", color: T.muted, marginBottom: 4 }}>Documento offerta</div>}
            <div style={{ fontSize: 16, fontWeight: 600, color: T.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {isCreate
                ? <span style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-0.02em" }}>Nuova offerta</span>
                : `${numeroEdit.trim() || offerta?.numero_offerta} — ${nomeEdit.trim() || offerta?.nome_offerta}`}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 16, flexShrink: 0 }}>
            {!isCreate && versioneAttiva != null && (
              <span style={{ ...mono, fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", fontWeight: 600, color: T.navy, background: T.navyLight || T.surface2, border: `1px solid ${T.navy}`, borderRadius: 999, padding: "6px 12px", whiteSpace: "nowrap" }}>
                Versione {versioneAttiva}
              </span>
            )}
            <button onClick={onClose} style={{ background: "none", border: "none", cursor: "pointer", color: T.muted, fontSize: 22, lineHeight: 1 }}>×</button>
          </div>
        </div>

        {/* Corpo scrollabile */}
        <div style={{ flex: 1, overflowY: "auto", padding: "20px 28px" }}>

          {/* Anagrafica offerta — solo in creazione, stile "nuovo evento" */}
          {isCreate && (
            <div style={{ display: "flex", flexDirection: "column", gap: 14, marginBottom: 20 }}>
              <input value={ana.nome_offerta} onChange={e => setAna(p => ({ ...p, nome_offerta: e.target.value }))} autoFocus
                placeholder="Nome dell'offerta" aria-label="Nome offerta"
                style={inputPiatto(T, { fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em", padding: "4px 4px" })} />
              <FormGroup>
                <FormRow icon="cliente">
                  <input value={ana.cliente} autoComplete="off" placeholder="Cliente" aria-label="Cliente" style={inputPiatto(T)}
                    onChange={e => onClienteChange(e.target.value)}
                    onBlur={() => setTimeout(() => setClientSuggestions([]), 150)} />
                  {clientSuggestions.length > 0 && (
                    <div className="asm-menu asm-menu-t" style={{ position: "absolute", left: 48, right: 12, top: "100%", background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.glassBorder}`, borderRadius: 12, boxShadow: T.shadowMd, zIndex: 50, maxHeight: 200, overflowY: "auto" }}>
                      {clientSuggestions.map(c => (
                        <button key={c.id} type="button" onMouseDown={() => { onClienteChange(c.full_name); setClientSuggestions([]); }}
                          style={{ display: "block", width: "100%", padding: "10px 14px", textAlign: "left", background: "none", border: "none", cursor: "pointer", fontSize: 14, color: T.ink, fontFamily: "var(--font-ui)" }}>
                          {c.full_name}
                        </button>
                      ))}
                    </div>
                  )}
                </FormRow>
                <FormRow icon="numero">
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <span style={{ fontSize: 15, color: T.ink }}>N° offerta</span>
                    <input value={ana.numero_offerta} onChange={e => setAna(p => ({ ...p, numero_offerta: e.target.value }))} placeholder="OFF.001" aria-label="Numero offerta"
                      style={inputPiatto(T, { width: 160, textAlign: "right", fontFamily: "var(--font-label)", fontSize: 14 })} />
                  </div>
                </FormRow>
                <FormRow icon="data">
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <span style={{ fontSize: 15, color: T.ink }}>Data offerta</span>
                    <input type="date" value={ana.data_offerta} onChange={e => setAna(p => ({ ...p, data_offerta: e.target.value }))} aria-label="Data offerta"
                      style={inputPiatto(T, { width: "auto", textAlign: "right" })} />
                  </div>
                </FormRow>
                <FormRow icon="note" last>
                  <input value={ana.note} onChange={e => setAna(p => ({ ...p, note: e.target.value }))} placeholder="Aggiungi una nota" aria-label="Note" style={inputPiatto(T)} />
                </FormRow>
              </FormGroup>
              <div style={{ fontSize: 13, color: T.muted, lineHeight: 1.5, margin: "0 4px" }}>
                Qui sotto scegli le prestazioni e compili prezzi e testi. Poi premi <b>Crea offerta</b>; il progetto si collega dopo.
              </div>
            </div>
          )}

          {/* Storico versioni — solo in modifica */}
          {!isCreate && versioni.length > 0 && (
            <div style={cardSt}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", cursor: "pointer" }} onClick={() => setVersioniAperte(x => !x)}>
                <div style={{ ...labelSt, marginBottom: 0 }}>Versioni salvate ({versioni.length}){versioneAttiva ? ` · in modifica: v${versioneAttiva}` : ""}</div>
                <span style={{ color: T.muted, fontSize: 11 }}>{versioniAperte ? "▲" : "▼"}</span>
              </div>
              {versioniAperte && (
                <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                  {versioni.map(v => {
                    const totV = calcolaTotali(normalizzaDocumento(v.doc, offerta, tpl), tpl).totale;
                    return (
                    <div key={v.n} style={{ position: "relative", display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", border: `0.5px solid ${T.border}`, borderRadius: T.radiusSm, background: versioneAttiva === v.n ? T.surface2 : "transparent" }}>
                      <span style={{ ...mono, fontSize: 11, fontWeight: 600, color: versioneAttiva === v.n ? T.navy : T.ink }}>Versione {v.n}</span>
                      <span style={{ ...mono, fontSize: 10, color: T.muted, flex: 1 }}>{formattaData(v.ts)}</span>
                      <span style={{ ...mono, fontSize: 11, fontWeight: 600, color: versioneAttiva === v.n ? T.navy : T.ink }}>{euro(totV)}</span>
                      <button type="button" onClick={() => caricaVersione(v)}
                        style={{ ...mono, fontSize: 10, letterSpacing: "0.06em", textTransform: "uppercase", border: `0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: "transparent", color: T.navy, padding: "6px 12px", cursor: "pointer" }}>
                        Carica
                      </button>
                      <button type="button" onClick={() => setMenuVer(menuVer === v.n ? null : v.n)} title="Altre azioni"
                        style={{ background: "none", border: "none", cursor: "pointer", color: T.muted, fontSize: 16, lineHeight: 1, padding: "2px 4px", flexShrink: 0 }}>⋮</button>
                      {menuVer === v.n && (
                        <div className="asm-menu" style={{ position: "absolute", right: 6, top: "100%", marginTop: 2, zIndex: 10, background: T.surface, border: `1px solid ${T.borderMd}`, borderRadius: T.radiusSm, boxShadow: T.shadowMd, overflow: "hidden", minWidth: 150 }}>
                          <button type="button" onClick={() => eliminaVersione(v)}
                            style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: "none", cursor: "pointer", color: T.red, ...mono, fontSize: 11, padding: "10px 12px" }}>
                            Elimina versione
                          </button>
                        </div>
                      )}
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Numero e nome offerta — modificabili in modifica */}
          {!isCreate && (
            <div style={cardSt}>
              <div style={{ display: "grid", gridTemplateColumns: "160px 1fr", gap: 12 }}>
                <div>
                  <div style={labelSt}>N° Offerta</div>
                  <input value={numeroEdit} onChange={e => setNumeroEdit(e.target.value)}
                    placeholder="OFF.001" style={inputSt} />
                </div>
                <div>
                  <div style={labelSt}>Nome offerta</div>
                  <input value={nomeEdit} onChange={e => setNomeEdit(e.target.value)}
                    placeholder="Es. Ristrutturazione appartamento" style={inputSt} />
                </div>
              </div>
              <div style={{ marginTop: 12, position: "relative" }}>
                <div style={labelSt}>Cliente</div>
                <input value={clienteEdit} autoComplete="off" style={inputSt}
                  onChange={e => {
                    const val = e.target.value;
                    setClienteEdit(val);
                    const q = val.trim().toLowerCase();
                    setClienteSugg(q.length >= 2
                      ? globalContacts.filter(c => (c.full_name || "").toLowerCase().includes(q) && c.full_name !== val).slice(0, 8)
                      : []);
                  }}
                  onBlur={() => setTimeout(() => setClienteSugg([]), 150)} />
                {clienteSugg.length > 0 && (
                  <div className="asm-menu asm-menu-t" style={{ position: "absolute", left: 0, right: 0, top: "100%", zIndex: 20, background: T.surface, border: `1px solid ${T.border}`, borderRadius: T.radiusSm, boxShadow: "0 4px 12px rgba(0,0,0,0.12)" }}>
                    {clienteSugg.map(c => (
                      <button key={c.id} type="button" onMouseDown={() => { setClienteEdit(c.full_name); setClienteSugg([]); }}
                        style={{ display: "block", width: "100%", textAlign: "left", padding: "8px 12px", background: "none", border: "none", cursor: "pointer", fontSize: 13, color: T.ink }}>
                        {c.full_name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div style={{ ...mono, fontSize: 9.5, color: T.muted, marginTop: 6 }}>
                Numero, nome e cliente vengono salvati premendo <b>Salva</b> e usati nel file Word/PDF.
              </div>
            </div>
          )}

          {/* Intestazione — fac-simile della lettera, parti in rosso editabili */}
          <div style={cardSt}>
            <div style={{ ...labelSt, marginBottom: 4 }}>Intestazione — lettera</div>
            <div style={{ ...mono, fontSize: 9.5, color: T.muted, marginBottom: 16 }}>
              Le parti in <span style={{ color: T.red, fontWeight: 600 }}>rosso</span> sono modificabili: clicca e scrivi. È l'anteprima della pagina dopo la copertina.
            </div>

            <div style={{ background: T.bg, border: `1px solid ${T.border}`, borderRadius: T.radiusSm, padding: "20px 24px", fontFamily: "var(--font-ui)", fontSize: 13, lineHeight: 2, color: T.ink }}>
              <div style={{ textAlign: "right", marginBottom: 12 }}>
                {campoInline(doc.luogo, v => set({ luogo: v }), "Milano")} lì,{" "}
                <input type="date" value={doc.data} onChange={e => set({ data: e.target.value })}
                  style={{ display: "inline-block", border: "none", borderBottom: `1px dashed ${T.red}`, background: "transparent", color: T.red, fontWeight: 600, fontFamily: "inherit", fontSize: "inherit", padding: "0 4px", outline: "none" }} />
              </div>
              <div style={{ fontWeight: 600, marginBottom: 2 }}>
                {numeroEdit.trim() || offerta?.numero_offerta || "OFF."} PRESTAZIONI PROFESSIONALI PER <CampoInlineMultiriga value={doc.oggettoIncarico} onChange={v => set({ oggettoIncarico: v })} placeholder="oggetto dell'incarico" color={T.red} style={{ textTransform: "uppercase" }} />.
              </div>
              <div style={{ borderTop: `1px solid ${T.borderMd}`, margin: "8px 0 16px" }} />
              <div style={{ marginBottom: 12 }}>OGGETTO: Offerta di prestazioni professionali.</div>
              <div style={{ marginBottom: 12 }}>
                <select value={doc.destinatario.appellativo || "Spettabile"} onChange={e => setDest("appellativo", e.target.value)}
                  style={{ border: "none", borderBottom: `1px dashed ${T.red}`, background: "transparent", color: T.red, fontWeight: 600, fontFamily: "inherit", fontSize: "inherit", padding: "0 4px", outline: "none", cursor: "pointer" }}>
                  <option value="Spettabile">Spettabile</option>
                  <option value="Egregio">Egregio</option>
                  <option value="Gentile">Gentile</option>
                </select>{" "}{campoInline(doc.destinatario.nome, v => setDest("nome", v), "Committente")},
              </div>
              <div style={{ marginBottom: 12 }}>
                circa la manifestata necessità {campoInline(doc.necessita, v => set({ necessita: v }), "della sua attività")}, con sede in {campoInline(doc.destinatario.sede, v => setDest("sede", v), "sede legale")}, C.F. {campoInline(doc.destinatario.cf, v => setDest("cf", v), "—")} P.IVA {campoInline(doc.destinatario.piva, v => setDest("piva", v), "—")}, si inoltra nostra miglior offerta per le competenze richieste.
              </div>
              <div>In attesa di un vostro cordiale riscontro porgiamo i nostri migliori saluti.</div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 16, marginTop: 16, alignItems: "end" }}>
              <div>
                <div style={labelSt}>Indirizzo in copertina</div>
                <input value={doc.destinatario.indirizzo} onChange={e => setDest("indirizzo", e.target.value)} placeholder="Via Gaudenzio Ferrari, Milano" style={inputSt} />
              </div>
              <div style={{ display: "flex", gap: 20, flexWrap: "wrap", paddingBottom: 8 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", ...mono, fontSize: 11, color: T.ink }}>
                  <Check checked={doc.copertina} onChange={() => set({ copertina: !doc.copertina })} /> Copertina
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", ...mono, fontSize: 11, color: T.ink }}>
                  <Check checked={doc.firma} onChange={() => set({ firma: !doc.firma })} /> Firma
                </label>
              </div>
            </div>
          </div>

          {/* Inquadramento */}
          <div style={cardSt}>
            <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", marginBottom: doc.inquadramento.attivo ? 10 : 0 }}>
              <Check checked={doc.inquadramento.attivo}
                onChange={() => setDoc(d => ({ ...d, inquadramento: { ...d.inquadramento, attivo: !d.inquadramento.attivo } }))} />
              <span style={{ fontSize: 13, fontWeight: 600, color: T.ink }}>{INQUADRAMENTO.titolo}</span>
            </label>
            {doc.inquadramento.attivo && (
              <>
                {(doc.inquadramento.testoLibero || "").trim() ? (
                  <textarea value={doc.inquadramento.testoLibero} onChange={e => setInq({ testoLibero: e.target.value })} rows={5}
                    style={{ ...inputSt, resize: "vertical", fontSize: 12.5, lineHeight: 1.6 }} />
                ) : (
                  <div style={{ fontSize: 12.5, lineHeight: 2, color: T.ink }}>
                    {(() => {
                      let fi = 0;
                      return INQUADRAMENTO.testo.split(/«([^»]*)»/).map((part, i) => {
                        if (i % 2 === 0) return <span key={i}>{part}</span>;
                        const key = `f${fi++}`;
                        const val = doc.inquadramento.campi?.[key] || "";
                        const len = String(val || part || "").length;
                        return (
                          <input key={i} value={val} onChange={e => setCampoInq(key, e.target.value)} placeholder={part}
                            style={{ display: "inline-block", verticalAlign: "baseline", border: "none", borderBottom: `1px dashed ${T.red}`, background: "transparent", color: T.red, fontWeight: 600, fontFamily: "inherit", fontSize: "inherit", lineHeight: "inherit", padding: "0 4px", outline: "none", width: `${Math.max(len + 1, 4)}ch`, maxWidth: "100%" }} />
                        );
                      });
                    })()}
                  </div>
                )}
                <div style={{ ...mono, fontSize: 9.5, color: T.muted, marginTop: 10, display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
                  {(doc.inquadramento.testoLibero || "").trim() ? (
                    <>
                      <span>Stai modificando tutto il testo liberamente.</span>
                      <button type="button" onClick={() => setInq({ testoLibero: "" })} style={{ ...mono, fontSize: 9.5, background: "none", border: "none", color: T.navy, cursor: "pointer", padding: 0 }}>← Torna ai campi guidati</button>
                    </>
                  ) : (
                    <>
                      <span>Le parti in <span style={{ color: T.red, fontWeight: 600 }}>rosso</span> sono da adattare al progetto.</span>
                      <button type="button" onClick={() => setInq({ testoLibero: compilaTesto(INQUADRAMENTO.testo, doc.inquadramento.campi) })} style={{ ...mono, fontSize: 9.5, background: "none", border: "none", color: T.navy, cursor: "pointer", padding: 0 }}>✎ Modifica tutto il testo</button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Sezioni prestazione */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 20, marginBottom: 8 }}>
            <div style={{ ...labelSt, marginBottom: 0 }}>Prestazioni</div>
            <div style={{ position: "relative", width: 230, maxWidth: "55%" }}>
              <input value={ricerca} onChange={e => setRicerca(e.target.value)} placeholder="Cerca voce (es. CILA)…"
                style={{ ...inputSt, height: 30, padding: "6px 10px", fontSize: 11.5 }} />
              {ricerca.trim().length >= 2 && (
                <div className="asm-menu asm-menu-t" style={{ position: "absolute", left: 0, right: 0, top: "100%", marginTop: 4, zIndex: 40, background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.glassBorder}`, borderRadius: 12, boxShadow: T.shadowMd, maxHeight: 300, overflowY: "auto" }}>
                  {risultatiRicerca.length === 0 ? (
                    <div style={{ ...mono, fontSize: 10, color: T.muted, padding: "10px 12px" }}>Nessuna voce trovata</div>
                  ) : risultatiRicerca.map(r => {
                    const attiva = !!doc.sezioni?.[r.sezId]?.voci?.[r.voceId]?.attiva;
                    return (
                      <button key={r.sezId + r.voceId} type="button" onClick={() => toggleDaRicerca(r)}
                        style={{ display: "flex", alignItems: "flex-start", gap: 8, width: "100%", textAlign: "left", background: "none", border: "none", borderBottom: `0.5px solid ${T.border}`, cursor: "pointer", padding: "10px 12px" }}>
                        <span style={{ marginTop: 1, color: attiva ? T.green : T.muted, fontSize: 13, lineHeight: 1 }}>{attiva ? "☑" : "☐"}</span>
                        <span style={{ minWidth: 0, flex: 1 }}>
                          {r.nomeApp && <span style={{ ...mono, fontSize: 9.5, fontWeight: 700, color: T.navy, letterSpacing: "0.06em" }}>{r.nomeApp}</span>}
                          <span style={{ display: "block", ...mono, fontSize: 8.5, color: T.muted, marginTop: 1 }}>{r.sezTitolo}</span>
                          <span style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", fontSize: 11, color: T.ink, marginTop: 2, lineHeight: 1.4 }}>{r.testo}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          <div style={{ background: T.inputBg, border: `1px solid ${T.border}`, borderRadius: 16, overflow: "hidden", marginBottom: 14 }}>
          {SEZIONI.map((sez, iSez) => {
            const cfgS = doc.sezioni[sez.id];
            const aperta = aperte[sez.id] ?? false;
            const imp = importoSezione(sez, doc);
            return (
              <div key={sez.id} style={{ padding: "12px 16px", borderTop: iSez ? `0.5px solid ${T.border}` : "none", background: cfgS.attiva ? "transparent" : "color-mix(in srgb, " + T.border + " 25%, transparent)" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <Check checked={cfgS.attiva} onChange={() => { setSez(sez.id, { attiva: !cfgS.attiva }); setAperte(a => ({ ...a, [sez.id]: !cfgS.attiva })); }} />
                  <div style={{ flex: 1, minWidth: 0, cursor: "pointer" }} onClick={() => setAperte(a => ({ ...a, [sez.id]: !aperta }))}>
                    <div style={{ fontSize: 14, fontWeight: 600, color: cfgS.attiva ? T.ink : T.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sez.titolo}</div>
                    <div style={{ fontSize: 12, color: T.muted, marginTop: 2 }}>
                      {sez.modoPrezzo === "voci" ? "prezzo per voce" : "prezzo forfettario"}
                    </div>
                  </div>
                  {SEZ_CALCOLO[sez.id] && (
                    <button type="button" onClick={() => setCalcoloAperto(true)} title="Calcola compenso PM e DL (D.M. 17/06/2016)" aria-label="Calcola compenso PM e DL"
                      style={{ fontFamily: "var(--font-ui)", fontSize: 13, fontWeight: 600, color: T.navy, background: T.navyLight || T.surface2, border: "none", borderRadius: 999, padding: isMobile ? 0 : "6px 12px", width: isMobile ? 30 : "auto", height: isMobile ? 30 : "auto", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 5, cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0 }}>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <rect x="4" y="2" width="16" height="20" rx="2" /><line x1="8" y1="6" x2="16" y2="6" /><line x1="8" y1="11" x2="8" y2="11.01" /><line x1="12" y1="11" x2="12" y2="11.01" /><line x1="16" y1="11" x2="16" y2="11.01" /><line x1="8" y1="15" x2="8" y2="15.01" /><line x1="12" y1="15" x2="12" y2="15.01" /><line x1="16" y1="15" x2="16" y2="18" /><line x1="8" y1="18" x2="12" y2="18" />
                      </svg>
                      {!isMobile && "Calcola"}
                    </button>
                  )}
                  {sez.modoPrezzo === "forfait" ? (
                    <input type="number" value={cfgS.prezzo} onChange={e => setSez(sez.id, { prezzo: e.target.value })}
                      disabled={!cfgS.attiva} placeholder="€"
                      className="asm-no-spin" style={{ ...inputSt, width: 120, padding: "7px 10px", fontSize: 14, fontWeight: 600, textAlign: "right", borderRadius: 10 }} />
                  ) : (
                    <div style={{ fontSize: 14, color: T.ink, fontWeight: 600, width: 120, textAlign: "right" }}>{euro(imp)}</div>
                  )}
                  <button onClick={() => setAperte(a => ({ ...a, [sez.id]: !aperta }))}
                    style={{ background: "none", border: "none", cursor: "pointer", color: T.muted, fontSize: 14, padding: "2px 4px" }}>
                    <span style={{ display: "inline-block", transform: aperta ? "rotate(180deg)" : "none", transition: "transform .2s" }}>▾</span>
                  </button>
                </div>

                {aperta && (
                  <div style={{ marginTop: 12, paddingTop: 12, borderTop: `0.5px solid ${T.border}` }}>
                    {sez.descrizione && (
                      <div style={{ fontSize: 11.5, color: T.muted, lineHeight: 1.5, whiteSpace: "pre-line", padding: "0 0 8px 24px", borderBottom: `0.5px solid ${T.border}` }}>
                        {sez.descrizione.replace(/\*\*/g, "")}
                      </div>
                    )}
                    {sez.gruppi.map((g, gi) => (
                      <div key={gi} style={{ marginBottom: 10 }}>
                        {g.label && <div style={{ ...mono, fontSize: 9.5, letterSpacing: "0.14em", color: T.muted, marginBottom: 8 }}>{g.label}</div>}
                        {g.voci.map(v => {
                          const vc = cfgS.voci[v.id];
                          // Testo riscritto solo per questa offerta (il template resta invariato).
                          const inModifica = typeof vc.testoLibero === "string";
                          return (
                            <div key={v.id} style={{ display: "flex", gap: 10, padding: "8px 0", borderBottom: `0.5px solid ${T.border}`, opacity: vc.attiva ? 1 : 0.5 }}>
                              <div style={{ paddingTop: 2 }}>
                                <Check checked={vc.attiva} onChange={() => setVoce(sez.id, v.id, { attiva: !vc.attiva })} />
                              </div>
                              <div style={{ flex: 1, minWidth: 0 }}>
                                {v.nomeApp && (
                                  <span style={{ display: "inline-block", ...mono, fontSize: 8.5, fontWeight: 700, letterSpacing: "0.08em", color: T.navy, background: T.navyLight || T.surface2, border: `1px solid ${T.navy}`, borderRadius: 5, padding: "1px 6px", marginBottom: 4 }}>{v.nomeApp}</span>
                                )}
                                {inModifica ? (
                                  <textarea value={vc.testoLibero} autoFocus={!vc.testoLibero}
                                    onChange={e => setVoce(sez.id, v.id, { testoLibero: e.target.value })}
                                    rows={Math.min(12, Math.max(4, Math.ceil(vc.testoLibero.length / 45) + vc.testoLibero.split("\n").length - 1))}
                                    placeholder={pulisci(compilaTesto(v.testo, vc.campi))}
                                    style={{ ...inputSt, display: "block", width: "100%", boxSizing: "border-box", fontSize: 11.5, lineHeight: 1.5, padding: "8px 10px", resize: "vertical", borderColor: T.navy }} />
                                ) : (
                                  <div style={{ fontSize: 11.5, color: T.ink, lineHeight: 1.5, whiteSpace: "pre-line" }}>
                                    {pulisci(testoVoce(v, vc))}
                                  </div>
                                )}
                                {vc.attiva && !inModifica && <CampiTesto testo={v.testo} valori={vc.campi} onChange={(k, val) => setCampoVoce(sez.id, v.id, k, val)} inputSt={inputSt} />}
                                {vc.attiva && (
                                  <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", marginTop: 6 }}>
                                    {inModifica ? (
                                      <>
                                        <span style={{ ...mono, fontSize: 9, fontWeight: 700, letterSpacing: "0.06em", color: T.navy, background: T.navyLight || T.surface2, borderRadius: 999, padding: "2px 8px", whiteSpace: "nowrap" }}>SOLO QUESTA OFFERTA</span>
                                        <button type="button" onClick={() => setVoce(sez.id, v.id, { testoLibero: undefined })}
                                          style={{ ...mono, fontSize: 9.5, background: "none", border: "none", color: T.navy, cursor: "pointer", padding: 0, whiteSpace: "nowrap" }}>↺ Ripristina testo standard</button>
                                      </>
                                    ) : (
                                      <button type="button" onClick={() => setVoce(sez.id, v.id, { testoLibero: compilaTesto(v.testo, vc.campi) })}
                                        style={{ ...mono, fontSize: 9.5, background: "none", border: "none", color: T.navy, cursor: "pointer", padding: 0 }}>✎ Modifica testo</button>
                                    )}
                                  </div>
                                )}
                              </div>
                              {sez.modoPrezzo === "voci" && v.prezzo && (() => {
                                const isCad = /cad/i.test(v.prezzoLabel || "");
                                const q = isCad ? quantitaVoce(v, vc) : 1;
                                const unit = Number(vc.prezzo) || 0;
                                return (
                                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4, flexShrink: 0 }}>
                                    <input type="number" value={vc.prezzo} onChange={e => setVoce(sez.id, v.id, { prezzo: e.target.value })}
                                      disabled={!vc.attiva} placeholder={v.prezzoLabel || "€"}
                                      style={{ ...inputSt, width: 100, height: 30, padding: "4px 8px", fontSize: 11.5, textAlign: "right" }} />
                                    {isCad && vc.attiva && q > 1 && unit > 0 && (
                                      <span style={{ ...mono, fontSize: 9.5, color: T.navy }}>× {q} = {euro(unit * q)}</span>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          </div>

          {/* Testi fissi */}
          <div style={{ ...labelSt, marginTop: 20, marginBottom: 8 }}>Testi fissi</div>
          <div style={cardSt}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px 24px" }}>
              {BLOCCHI_FISSI.map(b => (
                <label key={b.id} style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontFamily: "var(--font-ui)", fontSize: 14, color: T.ink }}>
                  <Check checked={doc.blocchi[b.id]} onChange={() => toggleBlocco(b.id)} /> {b.titolo}
                </label>
              ))}
            </div>
          </div>

          {/* Pagamento */}
          <div style={{ ...labelSt, marginTop: 20, marginBottom: 8 }}>Modalità di pagamento</div>
          <div style={cardSt}>
            {MODALITA_PAGAMENTO.map(o => {
              const selected = (doc.pagamento.opzioni || []).includes(o.id);
              return (
                <div key={o.id} style={{ padding: "6px 0" }}>
                  <label style={{ display: "flex", alignItems: "flex-start", gap: 8, cursor: "pointer" }}>
                    <div style={{ paddingTop: 2 }}><Check checked={selected} onChange={() => togglePagamento(o.id)} /></div>
                    <span style={{ fontSize: 11.5, color: T.ink, lineHeight: 1.5 }}>
                      <b>Opzione {o.id} —</b> {o.rate ? "pagamento a stato avanzamento (percentuali personalizzabili)." : o.importi ? (selected ? "importi fissi in euro, testo modificabile:" : "pagamento a importi fissi (in euro, senza percentuali).") : selected ? "testo modificabile:" : testoOpzionePagamento(o, doc.pagamento)}
                    </span>
                  </label>
                  {!o.rate && selected && (() => {
                    const val = doc.pagamento.testi?.[o.id] ?? o.testo;
                    const modificato = testoOpzionePagamento(o, doc.pagamento) !== o.testo;
                    return (
                      <div style={{ marginTop: 8, marginLeft: 28, display: "flex", flexDirection: "column", gap: 4 }}>
                        <textarea value={val} onChange={e => setTestoOpzione(o.id, e.target.value, o.testo)}
                          rows={Math.min(6, Math.max(2, val.split("\n").length))}
                          placeholder={o.testo}
                          style={{ ...inputSt, fontSize: 11.5, padding: "6px 8px", resize: "vertical" }} />
                        {modificato && (
                          <button type="button" onClick={() => setTestoOpzione(o.id, o.testo, o.testo)}
                            style={{ ...mono, alignSelf: "flex-start", fontSize: 9.5, background: "none", border: "none", color: T.navy, cursor: "pointer", padding: 0 }}>
                            ↺ Ripristina testo di base
                          </button>
                        )}
                      </div>
                    );
                  })()}
                  {o.importi && selected && (() => {
                    const righe = Array.isArray(doc.pagamento.rateD) ? doc.pagamento.rateD : RATE_D_DEFAULT;
                    const somma = importiD(righe).reduce((acc, r) => acc + r.importo, 0);
                    const diff = round2(tot.totale - somma);
                    const ok = tot.totale > 0 && Math.abs(diff) < 0.005;
                    const nota = tot.totale <= 0 ? ""
                      : ok ? " — pari al totale offerta"
                      : diff > 0 ? ` — mancano ${euro(diff)} (diventano una rata «Saldo»)`
                      : ` — superano il totale di ${euro(-diff)}`;
                    return (
                      <div style={{ marginTop: 8, marginLeft: 28, display: "flex", flexDirection: "column", gap: 6 }}>
                        {righe.map((r, i) => (
                          <div key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span style={{ ...mono, fontSize: 11, color: T.muted }}>€</span>
                            <input inputMode="decimal" value={r.importo ?? ""} placeholder="0,00"
                              onChange={e => setRateD(i, { importo: e.target.value })}
                              style={{ ...inputSt, width: 84, flexShrink: 0, padding: "4px 8px", fontSize: 11.5, textAlign: "right" }} />
                            <input value={r.descrizione} onChange={e => setRateD(i, { descrizione: e.target.value })}
                              placeholder="descrizione (es. inizio lavori)"
                              style={{ ...inputSt, flex: 1, minWidth: 0, padding: "4px 8px", fontSize: 11.5 }} />
                            <button type="button" onClick={() => removeRateD(i)} aria-label="Rimuovi importo"
                              style={{ background: "none", border: "none", cursor: "pointer", color: T.red, fontSize: 15, lineHeight: 1, padding: "0 4px", flexShrink: 0 }}>×</button>
                          </div>
                        ))}
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                          <button type="button" onClick={addRateD}
                            style={{ ...mono, fontSize: 10, letterSpacing: "0.06em", border: `0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: "transparent", color: T.muted, padding: "6px 12px", cursor: "pointer" }}>
                            + Aggiungi importo
                          </button>
                          <span style={{ ...mono, fontSize: 10, color: tot.totale <= 0 ? T.muted : ok ? T.green : diff > 0 ? T.navy : T.red }}>
                            Totale {euro(somma)}{nota}
                          </span>
                        </div>
                        <div style={{ ...mono, fontSize: 9.5, color: T.muted, lineHeight: 1.5 }}>
                          Nel documento ogni importo va su una riga sotto il testo. All'accettazione dell'offerta diventano le rate (a importo fisso) della commessa.
                        </div>
                      </div>
                    );
                  })()}
                  {o.rate && selected && (
                    <div style={{ marginTop: 8, marginLeft: 28, display: "flex", flexDirection: "column", gap: 6 }}>
                      {(doc.pagamento.rateC || []).map((r, i) => (
                        <div key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <input type="number" min={0} max={100} value={r.percentuale}
                            onChange={e => setRateC(i, { percentuale: e.target.value })}
                            style={{ ...inputSt, width: 68, padding: "4px 8px", fontSize: 11.5, textAlign: "right" }} />
                          <span style={{ ...mono, fontSize: 11, color: T.muted }}>%</span>
                          <input value={r.descrizione} onChange={e => setRateC(i, { descrizione: e.target.value })}
                            placeholder="descrizione rata (es. inizio lavori)"
                            style={{ ...inputSt, flex: 1, padding: "4px 8px", fontSize: 11.5 }} />
                          <button type="button" onClick={() => removeRateC(i)}
                            style={{ background: "none", border: "none", cursor: "pointer", color: T.red, fontSize: 15, lineHeight: 1, padding: "0 4px", flexShrink: 0 }}>×</button>
                        </div>
                      ))}
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                        <button type="button" onClick={addRateC}
                          style={{ ...mono, fontSize: 10, letterSpacing: "0.06em", border: `0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: "transparent", color: T.muted, padding: "6px 12px", cursor: "pointer" }}>
                          + Aggiungi rata
                        </button>
                        {(() => {
                          const totPerc = (doc.pagamento.rateC || []).reduce((s, r) => s + (Number(r.percentuale) || 0), 0);
                          return <span style={{ ...mono, fontSize: 10, color: totPerc === 100 ? T.green : T.red }}>Totale {totPerc}%{totPerc !== 100 ? " — dev'essere 100%" : ""}</span>;
                        })()}
                      </div>
                      <div style={{ ...mono, fontSize: 9.5, color: T.muted, lineHeight: 1.5 }}>
                        All'accettazione dell'offerta questa suddivisione genera automaticamente le rate della commessa.
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            <div style={{ marginTop: 10 }}>
              <div style={labelSt}>Testo libero aggiuntivo</div>
              <textarea value={doc.pagamento.testoLibero} onChange={e => setDoc(d => ({ ...d, pagamento: { ...d.pagamento, testoLibero: e.target.value } }))}
                rows={2} style={{ ...inputSt, resize: "vertical" }} />
            </div>
          </div>

          {/* Riepilogo economico */}
          <div style={{ ...labelSt, marginTop: 20, marginBottom: 8 }}>Compensi e oneri</div>
          <div style={cardSt}>
            {tot.righe.length === 0 && (
              <div style={{ fontSize: 14, color: T.muted, textAlign: "center", padding: "10px 0" }}>Accendi una prestazione qui sopra per vedere i compensi.</div>
            )}
            {tot.righe.map(r => (
              <div key={r.lettera} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderBottom: `0.5px solid ${T.border}` }}>
                <span style={{ fontSize: 12, color: T.muted, width: 24 }}>({r.lettera})</span>
                <span style={{ flex: 1, fontSize: 14, fontWeight: 500, color: T.ink }}>{r.titolo}</span>
                <span style={{ fontSize: 14, fontWeight: 600, color: T.ink }}>{euro(r.importo)}</span>
              </div>
            ))}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 12, paddingTop: 10 }}>
              <span style={{ fontSize: 13, color: T.muted }}>Imponibile</span>
              <span style={{ fontSize: 14, fontWeight: 600, color: T.ink }}>{euro(tot.lordo)}</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 10, marginTop: 8 }}>
              <span style={{ fontSize: 13, color: T.muted }}>Sconto %</span>
              <input type="number" min={0} max={100} step={0.1} value={doc.sconto} onChange={e => set({ sconto: e.target.value })}
                style={{ ...inputSt, width: 90, padding: "4px 8px", fontSize: 11.5, textAlign: "right" }} />
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 10, marginTop: 6 }}>
              <span style={{ fontSize: 13, color: T.muted }}>Sconto €</span>
              <input type="number" min={0} step={0.01} value={doc.scontoFisso} onChange={e => set({ scontoFisso: e.target.value })}
                style={{ ...inputSt, width: 90, padding: "4px 8px", fontSize: 11.5, textAlign: "right" }} />
            </div>
            {tot.scontato && (
              <div style={{ fontSize: 10.5, color: T.muted, textAlign: "right", marginTop: 6 }}>
                Nel documento: {etichettaSconto(tot.sconto, tot.scontoFisso, euro)} − {euro(Math.round((tot.lordo - tot.totale) * 100) / 100)}
              </div>
            )}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 12, marginTop: 12, paddingTop: 10, borderTop: `0.5px solid ${T.borderMd}` }}>
              <span style={{ fontSize: 14, fontWeight: 600, color: T.ink }}>Totale parcella</span>
              <span style={{ fontSize: 18, fontWeight: 700, color: T.ink }}>{euro(tot.totale)}</span>
            </div>
          </div>
        </div>

        {/* Barra azioni */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "16px 28px", borderTop: `0.5px solid ${T.border}`, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", minWidth: 0 }}>
            <div>
              <div style={{ fontSize: 12, color: T.muted }}>Totale parcella</div>
              <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-0.02em", color: T.ink, lineHeight: 1.15 }}>{euro(tot.totale)}</div>
            </div>
            {createError && <span style={{ fontSize: 13, color: T.red }}>{createError}</span>}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button onClick={onClose} style={btn(false, { border: "none", color: T.muted })}>Annulla</button>
            <button onClick={generaWord} disabled={!!busy} style={btn(false, { borderColor: T.navy, color: T.navy, opacity: busy ? 0.6 : 1 })}>
              <ProgressLabel busy={busy === "docx"} busyLabel="Genero">Genera Word</ProgressLabel>
            </button>
            <button onClick={generaPdf} disabled={!!busy} style={btn(false, { borderColor: T.navy, color: T.navy, opacity: busy ? 0.6 : 1 })}>
              <ProgressLabel busy={busy === "pdf"} busyLabel="Genero">Genera PDF</ProgressLabel>
            </button>
            {isCreate ? (
              canManage && <button onClick={crea} disabled={saving} style={btn(true, { opacity: saving ? 0.6 : 1 })}>
                <ProgressLabel busy={saving} busyLabel="Creo">Crea offerta</ProgressLabel>
              </button>
            ) : (
              canManage && <button onClick={salva} disabled={saving} style={btn(true, { opacity: saving ? 0.6 : 1 })}>
                <ProgressLabel busy={saving} busyLabel="Salvo">Salva configurazione</ProgressLabel>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>

    {calcoloAperto && (
      <CalcoloCompensoModal iniziale={doc.calcoloCompenso} onClose={chiudiCalcolo} onSave={salvaCalcolo} />
    )}

    {/* Modal: aggiorna la commessa collegata dopo modifica offerta accettata */}
    {syncModal && (
      <div className="asm-modal-bg" style={{ position: "fixed", inset: 0, zIndex: 80, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
        <div className="asm-modal-content" style={{ width: "100%", maxWidth: 520, background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.glassBorder}`, boxShadow: T.shadowLg, borderRadius: T.radiusLg, padding: 28, maxHeight: "90vh", overflowY: "auto" }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 6 }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 600, color: T.ink }}>Aggiorna commessa</div>
              <div style={{ ...mono, fontSize: 10, color: T.muted, marginTop: 4 }}>Il totale dell'offerta è cambiato.</div>
            </div>
            <button onClick={() => setSyncModal(null)} style={{ background: "none", border: "none", cursor: "pointer", color: T.muted, fontSize: 20 }}>×</button>
          </div>

          <div style={{ display: "flex", gap: 16, margin: "16px 0", padding: "12px 16px", background: T.bg, border: `1px solid ${T.border}`, borderRadius: T.radiusSm }}>
            <div>
              <div style={{ ...labelSt, marginBottom: 4 }}>Totale attuale</div>
              <div style={{ ...mono, fontSize: 14, color: T.muted }}>{euro(syncModal.oldBase)}</div>
            </div>
            <div style={{ borderLeft: `0.5px solid ${T.border}`, paddingLeft: 16 }}>
              <div style={{ ...labelSt, marginBottom: 4 }}>Nuovo totale</div>
              <div style={{ ...mono, fontSize: 14, fontWeight: 700, color: T.navy }}>{euro(syncModal.newTotal)}</div>
            </div>
          </div>

          {syncModal.pagate.length === 0 ? (
            <>
              <div style={{ fontSize: 12, color: T.ink, lineHeight: 1.6, marginBottom: 16 }}>
                Nessuna rata risulta pagata: le rate della commessa verranno ricalibrate in base alla nuova versione del documento.
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
                <button onClick={() => setSyncModal(null)} style={btn(false)}>Annulla</button>
                <button onClick={() => applicaSync("ricalibra")} disabled={syncSaving} style={btn(true, { opacity: syncSaving ? 0.6 : 1 })}><ProgressLabel busy={syncSaving} busyLabel="Aggiorno">Aggiorna commessa</ProgressLabel></button>
              </div>
            </>
          ) : syncStep === "scelta" ? (
            <>
              <div style={{ ...mono, fontSize: 10, color: T.muted, marginBottom: 10 }}>Ci sono {syncModal.pagate.length} rate già pagate ({euro(syncModal.sommaPagate)}). Come procedo?</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <button onClick={() => applicaSync("aggiornaTutto")} disabled={syncSaving} className="asm-card" style={{ textAlign: "left", padding: "16px", background: T.surface, border: `1px solid ${T.border}`, borderRadius: T.radius, cursor: "pointer" }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: T.ink }}>Aggiorna tutto alla nuova versione</div>
                  <div style={{ ...mono, fontSize: 9.5, color: T.muted, marginTop: 4, lineHeight: 1.5 }}>Tutte le rate (comprese le pagate) vengono ricalcolate sul nuovo totale.</div>
                </button>
                <button onClick={() => setSyncStep("tieni")} disabled={syncSaving} className="asm-card" style={{ textAlign: "left", padding: "16px", background: T.surface, border: `1px solid ${T.navy}`, borderRadius: T.radius, cursor: "pointer" }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: T.navy }}>Tieni i pagamenti e ridistribuisci il resto</div>
                  <div style={{ ...mono, fontSize: 9.5, color: T.muted, marginTop: 4, lineHeight: 1.5 }}>Le rate pagate restano invariate; il residuo di {euro(syncModal.residuo)} viene ripartito sulle rate successive (modificabili).</div>
                </button>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 16 }}>
                <button onClick={() => setSyncModal(null)} style={btn(false)}>Annulla</button>
              </div>
            </>
          ) : (
            <>
              <div style={{ ...mono, fontSize: 10, color: T.muted, marginBottom: 8 }}>Pagate (invariate): {euro(syncModal.sommaPagate)} · Residuo da coprire: {euro(syncModal.residuo)}</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 10 }}>
                {syncModal.editRate.map((e, i) => (
                  <div key={e.id} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span style={{ flex: 1, fontSize: 12, color: T.ink }}>{e.label || `Rata ${e.numero_rata}`}</span>
                    <input type="number" value={e.importo} onChange={ev => setSyncModal(s => ({ ...s, editRate: s.editRate.map((x, j) => j === i ? { ...x, importo: ev.target.value } : x) }))} style={{ ...inputSt, width: 120, textAlign: "right" }} />
                    <span style={{ ...mono, fontSize: 11, color: T.muted }}>€</span>
                  </div>
                ))}
                {syncModal.nuovaRata && (
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span style={{ flex: 1, fontSize: 12, color: T.navy }}>Saldo rimanente (nuova rata)</span>
                    <input type="number" value={syncModal.nuovaRata.importo} onChange={ev => setSyncModal(s => ({ ...s, nuovaRata: { importo: ev.target.value } }))} style={{ ...inputSt, width: 120, textAlign: "right" }} />
                    <span style={{ ...mono, fontSize: 11, color: T.muted }}>€</span>
                  </div>
                )}
              </div>
              {(() => {
                const somma = round2(syncModal.editRate.reduce((s, e) => s + (Number(e.importo) || 0), 0) + (syncModal.nuovaRata ? Number(syncModal.nuovaRata.importo) || 0 : 0));
                const ok = Math.abs(somma - syncModal.residuo) < 0.005;
                return <div style={{ ...mono, fontSize: 10, color: ok ? T.green : T.red, marginBottom: 12 }}>Somma rate successive: {euro(somma)} {ok ? "= residuo ✓" : `(residuo ${euro(syncModal.residuo)})`}</div>;
              })()}
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                <button onClick={() => setSyncStep("scelta")} style={btn(false)}>← Indietro</button>
                <button onClick={() => applicaSync("tieni")} disabled={syncSaving} style={btn(true, { opacity: syncSaving ? 0.6 : 1 })}><ProgressLabel busy={syncSaving} busyLabel="Aggiorno">Conferma</ProgressLabel></button>
              </div>
            </>
          )}
        </div>
      </div>
    )}
    </>
  );
}
