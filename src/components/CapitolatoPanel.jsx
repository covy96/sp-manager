import { useEffect, useMemo, useRef, useState } from "react";
import ProgressLabel from "./ProgressLabel";
import GlidePills from "./GlidePills";
import Toggle from "./Toggle";
import { supabase } from "../lib/supabase";
import BodyPortal from "./BodyPortal";
import { useProjectTool, ToolModal, ToolPill } from "./ProjectTools";
import RichTextEditor, { RichText } from "./RichTextEditor";
import { richToPlain } from "../lib/richText";
import { useTheme } from "../contexts/ThemeContext";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import { useEscKey } from "../hooks/useEscKey";
import { useIsMobile } from "../hooks/useIsMobile";
import { useToast } from "../contexts/ToastContext";
import { CAPITOLATO_CATEGORIE, codiceVisibile, letteraCategoria } from "../lib/capitolatoTemplate";
import {
  loadLibreria, loadCapitolato, createCapitolato, saveCapitolato,
  rigaFromVoce, emptyMisurazione, qtaMisurazione, totaleRigaEff, fmtNum, componiGruppi,
  snapshotCapitolato, saveVersioni, deleteCapitolato, loadCapitolatiImportabili, loadRigheImport,
  defaultSommanoLabels, partiMancantiSommano, togliEtichettaSommano, ripristinaEtichettaSommano, saveVoceLibreria, IMPIANTI_ASSISTENZA, assistenzaLabel, assistenzaBasi, assistenzaPerc,
  sezioniCustomEffettive, isSezioneCustom, nuovoCodiceSezione, inserisciSezione, rimuoviSezione, spostaSezione,
} from "../lib/capitolatoModel";
import { generaCapitolatoPdf } from "../lib/capitolatoPdf";
import { importaModulo, VersioneVecchiaError } from "../lib/importaModulo";
import { Sentry } from "../lib/sentry";
import { conferma } from "../lib/conferma";

const STUDIO_FIELDS =
  "name,indirizzo,città,cap,piva,report_header_name,report_header_text,report_logo_url,report_logo_size,report_footer_left,report_footer_center,report_footer_right,report_footer_font,report_body_font_enabled";

const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const oggi = () => new Date().toISOString().slice(0, 10);

// Preset di "sommano" scegliibili per ogni voce dentro il capitolato.
// Un'unità (tipo singolo) oppure Fornitura + Posa (tipo fornitura_posa, mantiene
// l'unità corrente). Cambiare preset rigenera anche le etichette SOMMANO.
const SOMMANO_PRESETS = [
  { key: "mq", label: "Sommano mq", unita: "mq", tipo: "singolo" },
  { key: "ml", label: "Sommano ml", unita: "ml", tipo: "singolo" },
  { key: "mc", label: "Sommano mc", unita: "mc", tipo: "singolo" },
  { key: "kg", label: "Sommano kg", unita: "kg", tipo: "singolo" },
  { key: "cad", label: "Sommano cad", unita: "cad", tipo: "singolo" },
  { key: "corpo", label: "Sommano a corpo", unita: "a corpo", tipo: "singolo" },
  { key: "fp", label: "Fornitura + Posa", unita: null, tipo: "fornitura_posa" },
  { key: "assist", label: "Assistenza muraria %", unita: "%", tipo: "assistenza" },
];
// Chiave del preset attivo per una riga (per posizionare la select).
const presetKeyOf = (r) => {
  if (r.assistenza) return "assist";
  if (r.tipo === "fornitura_posa") return "fp";
  const u = String(r.unita || "").toLowerCase();
  return SOMMANO_PRESETS.find((p) => p.key !== "fp" && p.key !== "assist" && p.unita === u)?.key || "";
};
// Patch da applicare quando si sceglie un preset per la riga r.
const presetPatch = (r, key) => {
  const p = SOMMANO_PRESETS.find((x) => x.key === key);
  if (!p) return null;
  if (p.key === "assist") {
    // diventa assistenza a %: default = tutti gli impianti tranne la categoria
    // della voce (anti-circolare); percentuale vuota (la mette l'impresa).
    const basi = IMPIANTI_ASSISTENZA.map((x) => x.code).filter((c) => c !== r.categoria_code);
    return { unita: "%", tipo: "assistenza", sommano_labels: [], assistenza: r.assistenza || { basi, percs: {}, perc: "" } };
  }
  const unita = p.tipo === "fornitura_posa" ? (r.unita || "mq") : p.unita;
  return { unita, tipo: p.tipo, sommano_labels: defaultSommanoLabels(unita, p.tipo), assistenza: null };
};
// Nome visibile di una versione: nome personalizzato se presente, altrimenti "Versione N".
const nomeVersione = (v) => (v?.nome && String(v.nome).trim()) || `Versione ${v?.n}`;

const formattaData = (iso) => {
  const d = new Date(iso);
  if (isNaN(d)) return "";
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

export default function CapitolatoPanel({ projectId, studioId, project, openSignal }) {
  const { T } = useTheme();
  const showToast = useToast();
  const isMobile = useIsMobile();

  const tool = useProjectTool("capitolato");
  const { open, setOpen } = tool;
  useBodyScrollLock(tool.modal);
  // Esc durante la rinomina di una versione annulla solo la rinomina, non chiude il pannello.
  useEscKey(() => { if (renVerRef.current != null) { setRenVer(null); return; } if (tool.modal) setOpen(false); }, open);
  // apertura esterna (dal Centro documenti)
  useEffect(() => { if (openSignal) setOpen(true); }, [openSignal]);

  const [loading, setLoading] = useState(false);
  const [libreria, setLibreria] = useState([]);
  const [studio, setStudio] = useState(null);
  const [meta, setMeta] = useState({ id: null, nome: "Capitolato", committente: "", localita: "", data: oggi(), revisione: "" });
  const [righe, setRighe] = useState([]);
  // macrovoci personalizzate del capitolato: [{ code, nome, dopo }]
  const [sezioni, setSezioni] = useState([]);
  const [sezModal, setSezModal] = useState(null); // { code|null, nome, pos } form macrovoce
  const [dest, setDest] = useState(""); // macrovoce in cui finiscono le voci aggiunte ("" = sezione naturale)
  const [metaAperta, setMetaAperta] = useState(false); // su telefono i dati copertina stanno chiusi
  const scrollSez = useRef(null); // macrovoce da portare in vista dopo la creazione
  const [query, setQuery] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [versioni, setVersioni] = useState([]);
  const [versioneAttiva, setVersioneAttiva] = useState(null);
  const [menuVer, setMenuVer] = useState(null);
  const [renVer, setRenVer] = useState(null); // n della versione in rinomina
  const [renTesto, setRenTesto] = useState("");
  const renVerRef = useRef(null);
  renVerRef.current = renVer;
  const [xlsxMenu, setXlsxMenu] = useState(false); // scelta Excel protetto / modificabile
  const [xlsxPwd, setXlsxPwd] = useState(""); // password per togliere la protezione (non salvata)
  const [view, setView] = useState("versioni"); // versioni | recap | edit
  // In modifica il capitolato si apre in una scheda a parte, a tutto schermo
  useBodyScrollLock(tool.inline && open && view === "edit");
  useEscKey(() => setView("recap"), tool.inline && open && view === "edit");
  const [importOpen, setImportOpen] = useState(false);
  const [importList, setImportList] = useState([]);
  const [importLoading, setImportLoading] = useState(false);
  const [versCount, setVersCount] = useState(0); // badge sul pulsante: n. versioni salvate
  const [nuovaOpen, setNuovaOpen] = useState(false); // form "nuova voce" (non in libreria)
  const [nuova, setNuova] = useState({ titolo: "", descrizione: "", categoria_code: "", unita: "mq", tipo: "singolo", salvaLibreria: true });
  const [autoState, setAutoState] = useState("idle"); // idle | saving | saved (auto-save bozza)

  // Ref per l'auto-save bozza (debounce + guardie anti-doppioni).
  const autosaveTimer = useRef(null);
  const skipAutosave = useRef(true); // salta il primo run dopo un caricamento/reset
  const creatingRow = useRef(false);  // evita create concorrenti della riga capitolato
  const capIdRef = useRef(null);      // id riga capitolato, aggiornato subito dopo la create

  // ── caricamento all'apertura ────────────────────────────────────────────────
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setView("versioni"); setMenuVer(null);
    setAutoState("idle");
    skipAutosave.current = true; // il set di stato del caricamento non deve auto-salvare
    (async () => {
      setLoading(true);
      try {
        const [lib, existing, stu] = await Promise.all([
          loadLibreria(studioId),
          loadCapitolato(projectId),
          studioId ? supabase.from("studios").select(STUDIO_FIELDS).eq("id", studioId).single() : Promise.resolve({ data: null }),
        ]);
        if (!alive) return;
        setLibreria(lib);
        setStudio(stu?.data || null);
        if (existing) {
          const c = existing.capitolato;
          const m = { id: c.id, nome: c.nome || "Capitolato", committente: c.committente || "", localita: c.localita || "", data: c.data || oggi(), revisione: c.revisione || "" };
          capIdRef.current = c.id;
          setMeta(m);
          setRighe(existing.righe);
          const sez = sezioniCustomEffettive(c.sezioni_custom, existing.righe);
          setSezioni(sez);
          setDest("");
          const vers = Array.isArray(c.versioni) ? c.versioni : [];
          setVersioni(vers);
          const snap = JSON.stringify(snapshotCapitolato({ ...m, sezioni_custom: sez }, existing.righe));
          setVersioneAttiva(vers.find((v) => JSON.stringify(v.snapshot) === snap)?.n ?? null);
        } else {
          capIdRef.current = null;
          setMeta({ id: null, nome: "Capitolato", committente: project?.committente || project?.cliente || "", localita: "", data: oggi(), revisione: "" });
          setRighe([]);
          setSezioni([]);
          setDest("");
          setVersioni([]);
          setVersioneAttiva(null);
        }
        setDirty(false);
      } catch (e) {
        console.error(e);
        showToast?.("Errore nel caricamento del capitolato", "error");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [open, projectId, studioId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Conteggio versioni per il badge sul pulsante: caricato all'avvio e ad ogni
  // chiusura del pannello (così riflette salvataggi/eliminazioni appena fatti).
  useEffect(() => {
    if (open) return;
    let alive = true;
    (async () => {
      const { data } = await supabase.from("capitolati")
        .select("versioni").eq("project_id", projectId).is("deleted_at", null)
        .order("created_at", { ascending: false }).limit(1);
      const v = data?.[0]?.versioni; // colonna assente → data null → resta 0
      if (alive) setVersCount(Array.isArray(v) ? v.length : 0);
    })();
    return () => { alive = false; };
  }, [open, projectId]);

  // ── ricerca voci ─────────────────────────────────────────────────────────────
  const risultati = useMemo(() => {
    const q = norm(query.trim());
    // quante volte ogni voce di libreria è già nel capitolato (la si può
    // aggiungere più volte, es. stessa voce con dimensioni diverse)
    const usate = new Map();
    righe.forEach((r) => { if (r.voce_id) usate.set(r.voce_id, (usate.get(r.voce_id) || 0) + 1); });
    let list = libreria;
    if (catFilter) list = list.filter((v) => v.categoria_code === catFilter);
    if (q) list = list.filter((v) => norm(v.codice).includes(q) || norm(codiceVisibile(v.codice, v.categoria_code)).includes(q) || norm(v.titolo).includes(q) || norm(richToPlain(v.descrizione)).includes(q));
    return list.slice(0, 80).map((v) => ({ ...v, _added: usate.get(v.id) || 0 }));
  }, [libreria, query, catFilter, righe]);

  const catConVoci = useMemo(() => {
    const s = new Set(libreria.map((v) => v.categoria_code));
    return CAPITOLATO_CATEGORIE.filter((c) => s.has(c.code));
  }, [libreria]);

  // righe raggruppate per categoria, con lettere/codici re-assegnati (come nell'export)
  const sezioniEff = useMemo(() => sezioniCustomEffettive(sezioni, righe), [sezioni, righe]);
  const gruppi = useMemo(() => componiGruppi(righe, sezioniEff), [righe, sezioniEff]);
  // nell'editor compaiono anche le macrovoci ancora vuote (per riempirle)
  const gruppiEdit = useMemo(() => componiGruppi(righe, sezioniEff, { includiVuote: true }), [righe, sezioniEff]);
  const macrovoci = useMemo(() => gruppiEdit.filter((g) => g.custom).map((g) => ({ code: g.originalCode, lettera: g.code, nome: g.nomeIndice })), [gruppiEdit]);
  const destGruppo = dest ? gruppiEdit.find((g) => g.originalCode === dest) : null;
  useEffect(() => { if (dest && !sezioniEff.some((x) => x.code === dest)) setDest(""); }, [dest, sezioniEff]);
  useEffect(() => {
    if (!scrollSez.current) return;
    const el = document.getElementById(`cap-sez-${scrollSez.current}`);
    scrollSez.current = null;
    el?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [gruppiEdit]);

  // ── mutazioni righe ──────────────────────────────────────────────────────────
  const touch = () => setDirty(true);
  // La voce aggiunta finisce nella SUA macro-categoria naturale (demolizioni,
  // costruzioni…): non si sceglie l'elenco ogni volta. Con il menu ⋮ della riga
  // la si può eventualmente spostare in un'altra mega-voce.
  // La stessa voce si può aggiungere più volte: ogni copia è una riga a sé
  // (misure, quantità e note proprie).
  const addVoce = (voce) => {
    // macrovoce di destinazione scelta: la voce entra lì, in fondo
    if (dest) {
      const sez = sezioniEff.find((x) => x.code === dest);
      setRighe((p) => [...p, { ...rigaFromVoce(voce), categoria_code: dest, categoria_nome: sez?.nome || "" }]);
      touch();
      return;
    }
    const gia = righe.some((r) => r.voce_id && r.voce_id === voce.id);
    // se la voce c'è già, la nuova copia va subito sotto l'ultima copia esistente
    setRighe((p) => {
      let last = -1;
      p.forEach((r, i) => { if (r.voce_id && r.voce_id === voce.id) last = i; });
      const nuova = rigaFromVoce(voce);
      if (last < 0) return [...p, nuova];
      nuova.categoria_code = p[last].categoria_code;
      nuova.categoria_nome = p[last].categoria_nome;
      const next = [...p];
      next.splice(last + 1, 0, nuova);
      return next;
    });
    touch();
    if (gia) showToast?.("Voce aggiunta di nuovo: inserisci le misure della nuova copia", "success");
  };
  // Duplica una riga del capitolato subito sotto, con le stesse misure (copia indipendente).
  const duplicaRiga = (key) => setRighe((p) => {
    const idx = p.findIndex((r) => r._key === key);
    if (idx < 0) return p;
    const src = p[idx];
    const copia = {
      ...JSON.parse(JSON.stringify(src)),
      id: undefined,
      _key: (typeof crypto !== "undefined" && crypto.randomUUID) ? crypto.randomUUID() : String(Math.random()),
    };
    delete copia.id;
    const next = [...p];
    next.splice(idx + 1, 0, copia);
    touch();
    return next;
  });
  // Sposta una riga in un'altra macro-categoria (dal menu ⋮ della voce).
  const moveRigaCat = (key, code) => {
    const nome = isSezioneCustom(code)
      ? sezioniEff.find((x) => x.code === code)?.nome
      : CAPITOLATO_CATEGORIE.find((c) => c.code === code)?.nome;
    patchRiga(key, { categoria_code: code, categoria_nome: nome || "" });
  };

  // ── Macrovoci personalizzate ────────────────────────────────────────────────
  // Posizione nel form: "__fine" (in fondo), "__inizio", oppure il codice della
  // sezione dopo cui metterla (tra quelle visibili nel capitolato).
  const posAttuale = (code) => {
    const sez = sezioniEff.find((x) => x.code === code);
    if (!sez || sez.dopo == null) return "__fine";
    const i = gruppiEdit.findIndex((g) => g.originalCode === code);
    return i <= 0 ? "__inizio" : gruppiEdit[i - 1].originalCode;
  };
  const apriNuovaMacrovoce = () => setSezModal({ code: null, nome: "", pos: "__fine" });
  const apriModificaMacrovoce = (code) => {
    const sez = sezioniEff.find((x) => x.code === code);
    if (sez) setSezModal({ code, nome: sez.nome, pos: posAttuale(code), pos0: posAttuale(code) });
  };
  const dopoDaPos = (pos) => (pos === "__fine" ? null : pos === "__inizio" ? "" : pos);
  const confermaMacrovoce = () => {
    const nome = sezModal.nome.trim();
    if (!nome) { showToast?.("Dai un nome alla macrovoce", "error"); return; }
    if (!sezModal.code) {
      const code = nuovoCodiceSezione(sezioniEff);
      setSezioni(inserisciSezione(sezioniEff, { code, nome, dopo: dopoDaPos(sezModal.pos) }));
      setDest(code); // le prossime voci aggiunte vanno nella nuova macrovoce
      scrollSez.current = code;
      showToast?.(`Macrovoce "${nome}" aggiunta: ora scegli le voci da inserire`, "success");
    } else {
      const code = sezModal.code;
      let next = sezioniEff.map((x) => (x.code === code ? { ...x, nome } : x));
      if (sezModal.pos !== sezModal.pos0) next = spostaSezione(next, code, dopoDaPos(sezModal.pos));
      setSezioni(next);
      setRighe((p) => p.map((r) => (r.categoria_code === code ? { ...r, categoria_nome: nome } : r)));
    }
    touch();
    setSezModal(null);
  };
  const eliminaMacrovoce = async (code) => {
    const sez = sezioniEff.find((x) => x.code === code);
    const n = righe.filter((r) => r.categoria_code === code).length;
    if (n > 0 && !(await conferma(`Eliminare la macrovoce "${sez?.nome || ""}" e ${n === 1 ? "la sua voce" : `le sue ${n} voci`}?`))) return;
    setSezioni(rimuoviSezione(sezioniEff, code));
    setRighe((p) => p.filter((r) => r.categoria_code !== code));
    if (dest === code) setDest("");
    touch();
    setSezModal(null);
  };
  const removeRiga = (key) => { setRighe((p) => p.filter((r) => r._key !== key)); touch(); };
  const patchRiga = (key, patch) => { setRighe((p) => p.map((r) => (r._key === key ? { ...r, ...patch } : r))); touch(); };
  const addMisura = (key) => setRighe((p) => { touch(); return p.map((r) => (r._key === key ? { ...r, misurazioni: [...r.misurazioni, emptyMisurazione()] } : r)); });
  const patchMisura = (key, idx, patch) => setRighe((p) => { touch(); return p.map((r) => r._key === key ? { ...r, misurazioni: r.misurazioni.map((m, i) => (i === idx ? { ...m, ...patch } : m)) } : r); });
  const removeMisura = (key, idx) => setRighe((p) => { touch(); return p.map((r) => r._key === key ? { ...r, misurazioni: r.misurazioni.filter((_, i) => i !== idx) || [emptyMisurazione()] } : r); });

  // sposta una riga su/giù all'interno della stessa categoria
  const moveRiga = (key, dir) => setRighe((p) => {
    const idx = p.findIndex((r) => r._key === key);
    if (idx < 0) return p;
    const cat = p[idx].categoria_code;
    const sameCat = p.map((r, i) => ({ r, i })).filter((x) => x.r.categoria_code === cat);
    const pos = sameCat.findIndex((x) => x.i === idx);
    const target = sameCat[pos + dir];
    if (!target) return p;
    const next = [...p];
    [next[idx], next[target.i]] = [next[target.i], next[idx]];
    return next;
  });

  // ── salvataggio ed export ─────────────────────────────────────────────────────
  const metaDb = () => ({ nome: meta.nome || "Capitolato", committente: meta.committente || null, localita: meta.localita || null, data: meta.data || null, revisione: meta.revisione || null, sezioni_custom: sezioniEff });

  // ── Nuova voce (non in libreria) ─────────────────────────────────────────────
  // Apre il form precompilando il titolo dalla ricerca; la categoria si sceglie
  // nel form (la voce personalizzata non ne ha una naturale).
  const openNuovaVoce = () => {
    setNuova({ titolo: query.trim(), descrizione: "", categoria_code: dest || "", unita: "mq", tipo: "singolo", salvaLibreria: !dest });
    setNuovaOpen(true);
  };
  const confermaNuovaVoce = async () => {
    const titolo = nuova.titolo.trim();
    if (!titolo) { showToast?.("Inserisci un titolo per la voce", "error"); return; }
    if (!nuova.categoria_code) { showToast?.("Scegli la categoria (mega voce)", "error"); return; }
    setBusy(true);
    try {
      const inMacrovoce = isSezioneCustom(nuova.categoria_code);
      const cat = inMacrovoce
        ? { nome: sezioniEff.find((x) => x.code === nuova.categoria_code)?.nome }
        : CAPITOLATO_CATEGORIE.find((c) => c.code === nuova.categoria_code);
      let voce = {
        id: null, categoria_code: nuova.categoria_code, categoria_nome: cat?.nome || "",
        codice: "", titolo, descrizione: nuova.descrizione.trim(), unita: nuova.unita, tipo: nuova.tipo,
        sommano_labels: defaultSommanoLabels(nuova.unita, nuova.tipo),
      };
      // Salvataggio in libreria (opzionale): dà un id per collegare la riga e la
      // rende ricercabile nei prossimi capitolati. Codice univoco per non collidere
      // con altre voci custom nella stessa categoria (dedup per categoria+codice).
      // (le macrovoci personalizzate esistono solo in questo capitolato: niente libreria)
      if (nuova.salvaLibreria && studioId && !inMacrovoce) {
        try {
          voce = { ...voce, codice: "PERS-" + Math.random().toString(36).slice(2, 7).toUpperCase() };
          const saved = await saveVoceLibreria(voce, studioId);
          voce = { ...voce, id: saved.id };
          setLibreria((p) => [...p.filter((v) => v.id !== saved.id), saved]);
        } catch (e) { console.error(e); showToast?.("Voce aggiunta al capitolato, ma non salvata in libreria", "warning"); }
      }
      // Aggiunge la riga al capitolato nella categoria scelta.
      const riga = { ...rigaFromVoce(voce), categoria_code: nuova.categoria_code, categoria_nome: cat?.nome || "" };
      setRighe((p) => [...p, riga]); touch();
      setNuovaOpen(false); setView("edit");
      showToast?.("Voce aggiunta al capitolato", "success");
    } finally { setBusy(false); }
  };

  // ── Auto-save bozza ──────────────────────────────────────────────────────────
  // Ogni modifica alle righe/meta persiste la bozza nel DB (senza creare versioni);
  // il tasto "Salva" resta per lo snapshot di versione. Debounce per non salvare
  // ad ogni tasto. Al primo inserimento crea la riga capitolato.
  useEffect(() => {
    if (!open || loading) return;
    if (skipAutosave.current) { skipAutosave.current = false; return; }
    if (!capIdRef.current && righe.length === 0 && sezioni.length === 0) return; // niente da persistere, niente righe fantasma
    setAutoState("saving");
    clearTimeout(autosaveTimer.current);
    const run = async () => {
      if (creatingRow.current) { autosaveTimer.current = setTimeout(run, 200); return; } // create in corso: riprova
      try {
        let id = capIdRef.current;
        if (!id) {
          creatingRow.current = true;
          const c = await createCapitolato(projectId, metaDb());
          id = c.id;
          capIdRef.current = id;
          setMeta((m) => ({ ...m, id }));
          creatingRow.current = false;
        }
        await saveCapitolato(id, metaDb(), righe); // solo bozza, nessuna versione
        setAutoState("saved");
      } catch (e) {
        creatingRow.current = false;
        console.error("auto-save capitolato", e);
        setAutoState("idle");
      }
    };
    autosaveTimer.current = setTimeout(run, 900);
    return () => clearTimeout(autosaveTimer.current);
    // deps: le righe e i campi meta (non meta.id, per non ri-scattare dopo la create)
  }, [righe, sezioni, meta.nome, meta.committente, meta.localita, meta.data, meta.revisione]); // eslint-disable-line react-hooks/exhaustive-deps

  // Alla chiusura del pannello annulla eventuali auto-save ancora in coda.
  useEffect(() => { if (!open) clearTimeout(autosaveTimer.current); }, [open]);

  const handleSave = async () => {
    setSaving(true);
    let ok = true;
    try {
      let id = meta.id || capIdRef.current;
      if (!id) { const c = await createCapitolato(projectId, metaDb()); id = c.id; capIdRef.current = id; setMeta((m) => ({ ...m, id })); }
      // storico versioni: se lo stato coincide con una versione esistente la si rende
      // attiva, altrimenti se ne registra una nuova (più recente in cima, max 30).
      const snap = snapshotCapitolato(metaDb(), righe);
      const snapStr = JSON.stringify(snap);
      const esistente = versioni.find((v) => JSON.stringify(v.snapshot) === snapStr);
      let nuove = versioni, attivaN;
      if (esistente) { attivaN = esistente.n; }
      else {
        const nPrec = versioni.reduce((mx, v) => Math.max(mx, Number(v.n) || 0), 0);
        const nv = { n: nPrec + 1, ts: new Date().toISOString(), snapshot: snap };
        nuove = [nv, ...versioni].slice(0, 30);
        attivaN = nv.n;
      }
      try {
        await saveCapitolato(id, metaDb(), righe, nuove);
        setVersioni(nuove); setVersioneAttiva(attivaN); setDirty(false);
        showToast?.(esistente ? `Versione ${attivaN} resa principale` : `Versione ${attivaN} salvata`, "success");
      } catch (e) {
        // colonna 'versioni' non ancora creata sul DB (migration mancante): salva comunque
        const missing = e?.code === "42703" || /versioni/i.test(e?.message || "") && /(does not exist|column)/i.test(e?.message || "");
        if (missing) {
          await saveCapitolato(id, metaDb(), righe); // senza versioni
          setDirty(false);
          showToast?.("Capitolato salvato. Per lo storico versioni esegui la migration DB (capitolato_versioni.sql): non è ancora applicata.", "warning");
        } else { throw e; }
      }
    } catch (e) {
      ok = false;
      console.error(e); showToast?.("Errore nel salvataggio: " + (e?.message || e?.details || e?.hint || ""), "error");
    } finally { setSaving(false); }
    return ok;
  };

  // "Salva ed esci": crea/aggiorna la VERSIONE e chiude il pannello. La versione
  // si crea solo qui (non durante la compilazione, che usa l'auto-save bozza),
  // così non si accumulano decine di versioni in pochi minuti.
  const handleSaveExit = async () => {
    clearTimeout(autosaveTimer.current); // annulla un eventuale auto-save in coda
    const ok = await handleSave();
    if (ok) setOpen(false);
  };

  // Apre una versione: ne carica lo snapshot in stato e va al recap.
  const apriVersione = (v) => {
    const s = v.snapshot || {};
    setMeta((m) => ({ ...m, nome: s.nome || "Capitolato", committente: s.committente || "", localita: s.localita || "", data: s.data || oggi(), revisione: s.revisione || "" }));
    setRighe((s.righe || []).map((r) => ({
      ...r,
      _key: (typeof crypto !== "undefined" && crypto.randomUUID) ? crypto.randomUUID() : String(Math.random()),
      misurazioni: Array.isArray(r.misurazioni) && r.misurazioni.length ? r.misurazioni : [emptyMisurazione()],
      sommano_labels: Array.isArray(r.sommano_labels) ? r.sommano_labels : [],
    })));
    setSezioni(Array.isArray(s.sezioni_custom) ? s.sezioni_custom : []);
    setDest("");
    setVersioneAttiva(v.n); setDirty(false); setMenuVer(null); setView("recap");
  };

  // Azzera lo stato in memoria a "capitolato nuovo, vuoto" (dopo un'eliminazione).
  const resetCapitolatoLocale = () => {
    skipAutosave.current = true; // il reset non deve ri-creare una riga vuota
    clearTimeout(autosaveTimer.current);
    capIdRef.current = null;
    setMeta({ id: null, nome: "Capitolato", committente: project?.committente || project?.cliente || "", localita: "", data: oggi(), revisione: "" });
    setRighe([]);
    setSezioni([]); setDest("");
    setVersioni([]);
    setVersioneAttiva(null);
    setAutoState("idle");
    setDirty(false);
    setView("versioni");
  };

  // "+ Nuovo capitolato": riparte da una bozza vuota mantenendo lo storico
  // versioni; al "Salva ed esci" diventa la versione successiva.
  const nuovoCapitolato = () => {
    setMenuVer(null);
    setRighe([]);
    setSezioni([]); setDest("");
    setMeta((m) => ({ ...m, revisione: "", data: oggi() }));
    setVersioneAttiva(null);
    setCatFilter(""); setQuery("");
    setDirty(true);
    setView("edit");
  };

  // Rinomina una versione: il nome vive dentro l'elemento dell'array JSONB
  // capitolati.versioni (campo `nome`), quindi nessuna migration. Nome vuoto →
  // torna a "Versione N".
  const avviaRinomina = (v) => { setMenuVer(null); setRenVer(v.n); setRenTesto(v.nome || ""); };
  const annullaRinomina = () => { setRenVer(null); setRenTesto(""); };
  const confermaRinomina = async () => {
    const n = renVer;
    if (n == null) return;
    const v = versioni.find((x) => x.n === n);
    const nome = renTesto.trim().slice(0, 80);
    setRenVer(null);
    if (!v || (v.nome || "") === nome) return;
    const nuove = versioni.map((x) => {
      if (x.n !== n) return x;
      const { nome: _old, ...resto } = x; // eslint-disable-line no-unused-vars
      return nome ? { ...resto, nome } : resto;
    });
    const prima = versioni;
    setVersioni(nuove);
    try {
      if (meta.id) await saveVersioni(meta.id, nuove);
      showToast?.(nome ? `Versione ${n} rinominata` : `Nome della Versione ${n} rimosso`, "success");
    } catch (e) { console.error(e); setVersioni(prima); showToast?.("Errore nel rinominare la versione", "error"); }
  };

  const eliminaVersione = async (v) => {
    setMenuVer(null);
    const nuove = versioni.filter((x) => x.n !== v.n);
    const ultima = nuove.length === 0; // era l'unica versione rimasta
    const msg = ultima
      ? `Eliminare "${nomeVersione(v)}"? È l'unica versione: verrà eliminato l'intero capitolato e si ripartirà da zero.`
      : `Eliminare "${nomeVersione(v)}"? L'operazione non è reversibile.`;
    if (!(await conferma(msg))) return;
    try {
      if (ultima) {
        // Ultima versione → elimina l'intero capitolato e azzera lo stato, così
        // il prossimo capitolato del progetto parte davvero da zero.
        if (meta.id) await deleteCapitolato(meta.id);
        resetCapitolatoLocale();
        showToast?.("Capitolato eliminato", "success");
        return;
      }
      if (meta.id) await saveVersioni(meta.id, nuove);
      setVersioni(nuove);
      if (versioneAttiva === v.n) setVersioneAttiva(null);
      showToast?.(`${nomeVersione(v)} eliminata`, "success");
    } catch (e) { console.error(e); showToast?.("Errore eliminazione versione", "error"); }
  };

  // Elimina l'intero capitolato (righe + versioni), anche quando non ci sono
  // versioni salvate: rimuove la bozza residua nel DB e riparte da zero.
  const eliminaCapitolato = async () => {
    if (!(await conferma("Eliminare l'intero capitolato? Tutte le voci verranno rimosse e si ripartirà da zero. L'operazione non è reversibile."))) return;
    try {
      if (meta.id) await deleteCapitolato(meta.id);
      resetCapitolatoLocale();
      showToast?.("Capitolato eliminato", "success");
    } catch (e) { console.error(e); showToast?.("Errore eliminazione capitolato", "error"); }
  };

  // ── Importa "usa come base" da un altro progetto ─────────────────────────────
  const openImport = async () => {
    setImportOpen(true); setImportLoading(true);
    try { setImportList(await loadCapitolatiImportabili(studioId, projectId)); }
    catch (e) { console.error(e); showToast?.("Errore nel caricamento dei progetti", "error"); }
    finally { setImportLoading(false); }
  };
  const doImport = async (item) => {
    setBusy(true);
    try {
      const nuove = await loadRigheImport(item.capitolato_id);
      setRighe((p) => [...p, ...nuove]); touch();
      setImportOpen(false); setView("edit");
      showToast?.(`Importate ${nuove.length} ${nuove.length === 1 ? "voce" : "voci"} da ${item.project_name}`, "success");
    } catch (e) { console.error(e); showToast?.("Errore nell'import", "error"); }
    finally { setBusy(false); }
  };

  const exportSnapshot = () => ({ capitolato: metaDb(), righe, project, studio });

  const handlePdf = async () => {
    if (!righe.length) { showToast?.("Aggiungi almeno una voce", "error"); return; }
    setBusy(true);
    try { await generaCapitolatoPdf(exportSnapshot()); }
    catch (e) { console.error(e); Sentry.captureException(e); showToast?.("Errore nella generazione del PDF", "error"); }
    finally { setBusy(false); }
  };
  const handleXlsx = async (protetto, password = "") => {
    setXlsxMenu(false);
    if (!righe.length) { showToast?.("Aggiungi almeno una voce", "error"); return; }
    setBusy(true);
    try {
      // exceljs (~1 MB) caricato solo quando serve: prima finiva nel chunk della
      // pagina progetto, scaricato in prefetch a ogni apertura dell'app.
      const { generaCapitolatoXlsx } = await importaModulo(() => import("../lib/capitolatoXlsx"));
      await generaCapitolatoXlsx({ ...exportSnapshot(), protetto, password }); }
    catch (e) {
      console.error(e);
      if (e instanceof VersioneVecchiaError) { showToast?.("È uscita una nuova versione: ricarico la pagina, poi riprova l'export", "warning"); return; }
      Sentry.captureException(e); // la causa vera arriva a Sentry, non solo il testo del toast
      showToast?.("Errore nell'export Excel", "error");
    }
    finally { setBusy(false); }
  };

  const nVoci = righe.length;

  // ── stili ──────────────────────────────────────────────────────────────────
  const mono = "var(--font-ui)";
  const inputSt = { padding: "6px 10px", boxSizing: "border-box", border: `1px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: T.surface, color: T.ink, fontSize: 12, fontFamily: "var(--font-ui)", outline: "none" };
  const miniInput = { ...inputSt, padding: "4px 6px", fontSize: 13, fontFamily: mono, textAlign: "right", width: "100%" };
  const labelSt = { fontFamily: mono, fontSize: 12,  color: T.muted, marginBottom: 4 };
  const btnGhost = { border: `0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: "transparent", color: T.ink, fontFamily: mono, fontSize: isMobile ? 10 : 11,  padding: isMobile ? "8px 10px" : "8px 16px", cursor: "pointer" };
  const btnPrimary = { ...btnGhost, border: "none", background: T.navy, color: T.bg };

  return (
    <>
      {tool.inline ? <ToolPill tool={tool} label="Capitolato" /> : (
      <button {...tool.pillProps} onClick={() => setOpen(true)} style={{
        display: "flex", alignItems: "center", gap: 8, height: 34, padding: "0 16px",
        border: `0.5px solid ${versCount > 0 ? T.navy : T.borderMd}`, borderRadius: T.radiusSm,
        background: versCount > 0 ? T.navyLight : "transparent",
        cursor: "pointer", fontFamily: mono, fontSize: 12, 
      }}>
        <span style={{ color: versCount > 0 ? T.navy : T.ink, fontWeight: versCount > 0 ? 600 : 400 }}>▤ Capitolato</span>
        {versCount > 0
          ? <span style={{ fontFamily: mono, fontSize: 12, color: T.navy, border: `0.5px solid ${T.navy}`, borderRadius: T.radiusSm, padding: "1px 6px" }}>{versCount}</span>
          : <span style={{ fontFamily: mono, fontSize: 12, color: T.muted }}>+ Apri</span>}
      </button>
      )}
      <BodyPortal>

      <ToolModal tool={tool} fullscreen={view === "edit"}
          overlayStyle={{ position: "fixed", inset: 0, zIndex: 70, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.62)", padding: 12 }}
          cardStyle={{ width: "100%", maxWidth: 1180, height: "92vh", display: "flex", flexDirection: "column", background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.glassBorder}`, borderRadius: T.radiusLg, overflow: "hidden", boxShadow: "0 24px 80px rgba(0,0,0,0.35)" }}
          inlineStyle={view === "edit" ? (isMobile ? { height: "calc(100dvh - 150px)", minHeight: 520, overflow: "hidden" } : { flex: "1 1 0", height: 0, minHeight: 420, overflow: "hidden" }) : undefined}>

            {/* Intestazione */}
            <div style={{ padding: "16px 20px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexShrink: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flex: 1, minWidth: 0 }}>
                {!loading && view !== "versioni" && (
                  <button onClick={() => setView(view === "edit" ? "recap" : "versioni")} title="Indietro" style={{ ...iconBtn(T), width: 30, height: 30, fontSize: 16 }}>←</button>
                )}
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 16, fontWeight: 600, color: T.ink }}>
                    Capitolato · {view === "versioni" ? "Versioni" : view === "recap" ? "Recap" : "Modifica"}
                  </div>
                  <div style={{ fontFamily: mono, fontSize: 12, color: T.muted, marginTop: 2 }}>
                    {project?.name || "Progetto"}
                    {view === "versioni"
                      ? ` · ${versioni.length} ${versioni.length === 1 ? "versione" : "versioni"}`
                      : ` · ${nVoci} ${nVoci === 1 ? "voce" : "voci"}${versioneAttiva ? ` · ${versioni.find((x) => x.n === versioneAttiva)?.nome || `v${versioneAttiva}`}` : ""}${autoState === "saving" ? " · salvataggio…" : autoState === "saved" ? " · bozza salvata" : ""}`}
                  </div>
                </div>
              </div>
              {!tool.inline && <button onClick={() => setOpen(false)} style={{ background: "none", border: "none", cursor: "pointer", color: T.muted, fontSize: 22, lineHeight: 1 }}>×</button>}
            </div>

            {loading ? (
              <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: T.muted, fontFamily: mono, fontSize: 12 }}>Carico…</div>
            ) : view === "versioni" ? (
              <div style={{ flex: 1, overflowY: "auto", padding: 20, minHeight: 0 }}>
                {versioni.length === 0 ? (
                  <div style={{ textAlign: "center", marginTop: 40, color: T.muted, fontFamily: mono, fontSize: 12 }}>
                    <div style={{ marginBottom: 16 }}>
                      {nVoci > 0
                        ? `Nessuna versione salvata · bozza con ${nVoci} ${nVoci === 1 ? "voce" : "voci"}`
                        : "Nessuna versione salvata."}
                    </div>
                    <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
                      {nVoci > 0
                        ? <button onClick={() => setView("recap")} style={btnPrimary}>Apri capitolato</button>
                        : <button onClick={() => setView("edit")} style={btnPrimary}>+ Aggiungi voce</button>}
                      <button onClick={openImport} style={btnGhost}>Importa da un altro progetto</button>
                      {(meta.id || nVoci > 0) && (
                        <button onClick={eliminaCapitolato} style={{ ...btnGhost, color: T.red, borderColor: T.red }}>Elimina capitolato</button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, maxWidth: tool.inline ? "none" : 720, margin: "0 auto" }}>
                    <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 4 }}>
                      <button onClick={nuovoCapitolato} style={btnPrimary} title="Parti da zero: lo storico versioni resta, al salvataggio diventa una nuova versione">+ Nuovo capitolato</button>
                    </div>
                    {versioni.map((v) => {
                      const nv = (v.snapshot?.righe || []).length;
                      const rev = v.snapshot?.revisione;
                      const att = versioneAttiva === v.n;
                      return (
                        <div key={v.n} style={{ position: "relative", display: "flex", alignItems: "center", gap: 12, padding: "16px 16px", border: `0.5px solid ${att ? T.navy : T.border}`, borderRadius: T.radiusSm, background: T.surface }}>
                          {renVer === v.n ? (
                            <form onSubmit={(e) => { e.preventDefault(); confermaRinomina(); }} style={{ flex: 1, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", minWidth: 0 }}>
                              <input
                                autoFocus
                                value={renTesto}
                                onChange={(e) => setRenTesto(e.target.value)}
                                onFocus={(e) => e.target.select()}
                                placeholder={`Versione ${v.n}`}
                                maxLength={80}
                                aria-label="Nome versione"
                                style={{ flex: "1 1 180px", minWidth: 0, fontSize: 16, fontWeight: 600, color: T.ink, background: T.bg || T.surface, border: `1px solid ${T.navy}`, borderRadius: 8, padding: "7px 10px", outline: "none", fontFamily: "inherit" }}
                              />
                              <div style={{ display: "flex", gap: 6 }}>
                                <button type="button" onClick={annullaRinomina} style={{ background: "none", border: `0.5px solid ${T.border}`, borderRadius: 8, cursor: "pointer", color: T.muted, fontFamily: mono, fontSize: 13, padding: "8px 12px" }}>Annulla</button>
                                <button type="submit" style={{ background: T.navy, border: "none", borderRadius: 8, cursor: "pointer", color: "#fff", fontFamily: mono, fontSize: 13, padding: "8px 12px" }}>Salva</button>
                              </div>
                            </form>
                          ) : (
                          <button onClick={() => apriVersione(v)} style={{ flex: 1, display: "flex", alignItems: "center", gap: 12, columnGap: 12, rowGap: 4, flexWrap: "wrap", background: "none", border: "none", cursor: "pointer", textAlign: "left", padding: 0, minWidth: 0 }}>
                            <span style={{ display: "flex", flexDirection: "column", gap: 3, minWidth: 0 }}>
                              <span style={{ fontSize: 14, fontWeight: 700, color: att ? T.navy : T.ink, overflowWrap: "anywhere" }}>{nomeVersione(v)}</span>
                              {v.nome ? <span style={{ fontFamily: mono, fontSize: 12, color: T.muted }}>Versione {v.n} · {formattaData(v.ts)} · {nv} {nv === 1 ? "voce" : "voci"}</span> : null}
                            </span>
                            {rev ? <span style={{ fontFamily: mono, fontSize: 12, color: T.muted, border: `0.5px solid ${T.border}`, borderRadius: 3, padding: "1px 6px" }}>rev {rev}</span> : null}
                            <span style={{ fontFamily: mono, fontSize: 12, color: T.muted, flex: 1 }}>{v.nome ? "" : <>{formattaData(v.ts)} · {nv} {nv === 1 ? "voce" : "voci"}</>}</span>
                            {att ? <span style={{ fontFamily: mono, fontSize: 12, color: T.navy }}>attiva</span> : null}
                            <span style={{ fontFamily: mono, fontSize: 12,  color: T.navy }}>Apri →</span>
                          </button>
                          )}
                          {renVer !== v.n && <button onClick={() => setMenuVer(menuVer === v.n ? null : v.n)} title="Altre azioni" style={{ background: "none", border: "none", cursor: "pointer", color: T.muted, fontSize: 16, lineHeight: 1, padding: "2px 4px" }}>⋮</button>}
                          {menuVer === v.n && (
                            <div className="asm-menu" style={{ position: "absolute", right: 6, top: "100%", marginTop: 2, zIndex: 10, background: T.bg, border: `1px solid ${T.borderMd}`, borderRadius: T.radiusSm, overflow: "hidden", minWidth: 170, boxShadow: "0 8px 24px rgba(0,0,0,0.12)" }}>
                              <button onClick={() => avviaRinomina(v)} style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: "none", borderBottom: `0.5px solid ${T.border}`, cursor: "pointer", color: T.ink, fontFamily: mono, fontSize: 13, padding: "10px 12px" }}>Rinomina versione</button>
                              <button onClick={() => eliminaVersione(v)} style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: "none", cursor: "pointer", color: T.red, fontFamily: mono, fontSize: 13, padding: "10px 12px" }}>Elimina versione</button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : view === "recap" ? (
              <div style={{ flex: 1, overflowY: "auto", padding: 20, minHeight: 0 }}>
                <div style={{ maxWidth: tool.inline ? "none" : 820, margin: "0 auto" }}>
                  <div style={{ fontFamily: mono, fontSize: 12, color: T.muted, marginBottom: 16 }}>
                    {[meta.committente && `Committente: ${meta.committente}`, meta.localita && `Località: ${meta.localita}`, meta.revisione && `Rev ${meta.revisione}`, versioneAttiva && nomeVersione(versioni.find((x) => x.n === versioneAttiva) || { n: versioneAttiva })].filter(Boolean).join("  ·  ") || "—"}
                  </div>
                  {gruppi.length === 0 ? (
                    <div style={{ textAlign: "center", marginTop: 32, color: T.muted, fontFamily: mono, fontSize: 12 }}>
                      <div style={{ marginBottom: 16 }}>Capitolato vuoto.</div>
                      <button onClick={() => setView("edit")} style={btnPrimary}>+ Aggiungi voce</button>
                    </div>
                  ) : gruppi.map((g) => (
                    <button key={g.originalCode} onClick={() => setView("edit")} style={{ display: "block", width: "100%", textAlign: "left", marginBottom: 10, padding: 0, background: "none", border: "none", cursor: "pointer" }}>
                      <div style={{ border: `0.5px solid ${T.border}`, borderRadius: T.radiusSm, overflow: "hidden", background: T.surface }}>
                        <div style={{ background: T.navy, color: "#fff", padding: "8px 12px", fontFamily: mono, fontSize: 13, fontWeight: 700, display: "flex", justifyContent: "space-between" }}>
                          <span>{g.titoloPagina}</span>
                          <span style={{ opacity: 0.85 }}>{g.items.length} {g.items.length === 1 ? "voce" : "voci"}</span>
                        </div>
                        <div style={{ padding: "8px 12px" }}>
                          {g.items.map((r) => (
                            <div key={r._key} style={{ display: "flex", alignItems: "baseline", gap: 8, padding: "4px 0", fontSize: 12 }}>
                              <span style={{ fontFamily: mono, fontSize: 12, color: T.navy, fontWeight: 600, width: 34, flexShrink: 0 }}>{r._code}</span>
                              <span style={{ color: T.ink, flex: 1 }}>{r.titolo}</span>
                              <span style={{ fontFamily: mono, fontSize: 12, color: T.muted }}>{r.assistenza ? (assistenzaBasi(r.assistenza).map((c) => { const p = assistenzaPerc(r.assistenza, c); return `${c}${p === "" || p == null ? "" : " " + p + "%"}`; }).join(" · ") || "—") : `${fmtNum(totaleRigaEff(r))} ${r.unita}`}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {/* Meta copertina (su telefono richiudibile, per lasciare spazio alle voci) */}
                {isMobile && (
                  <button onClick={() => setMetaAperta((v) => !v)} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 12px", background: "none", border: "none", borderBottom: `1px solid ${T.border}`, cursor: "pointer", fontFamily: mono, fontSize: 12,  color: T.muted, flexShrink: 0 }}>
                    <span>Dati copertina{!metaAperta && meta.nome ? ` · ${meta.nome}` : ""}</span><span>{metaAperta ? "▴" : "▾"}</span>
                  </button>
                )}
                {(!isMobile || metaAperta) && (
                <div style={{ padding: isMobile ? "10px 12px" : "12px 20px", borderBottom: `1px solid ${T.border}`, display: "grid", gridTemplateColumns: isMobile ? "1fr 1fr" : "2fr 2fr 1.4fr 1fr", gap: 10, flexShrink: 0 }}>
                  {[
                    ["Nome / Locale", "nome"],
                    ["Committente", "committente"],
                    ["Località", "localita"],
                    ["Revisione", "revisione"],
                  ].map(([lab, key]) => (
                    <div key={key}>
                      <div style={labelSt}>{lab}</div>
                      <input style={{ ...inputSt, width: "100%" }} value={meta[key]} onChange={(e) => { setMeta((m) => ({ ...m, [key]: e.target.value })); touch(); }} />
                    </div>
                  ))}
                </div>
                )}
                <div style={{ flex: 1, display: "flex", flexDirection: isMobile ? "column" : "row", minHeight: 0 }}>
                {/* Colonna ricerca (su telefono sopra, ad altezza ridotta) */}
                <div style={isMobile
                  ? { height: "42%", flexShrink: 0, borderBottom: `1px solid ${T.border}`, display: "flex", flexDirection: "column", minHeight: 0 }
                  : { width: 340, borderRight: `1px solid ${T.border}`, display: "flex", flexDirection: "column", minHeight: 0 }}>
                  {/* Le voci finiscono da sole nella loro mega-voce; con ⋮ si spostano */}
                  <div style={{ padding: "10px 16px", borderBottom: `1px solid ${T.border}`, display: isMobile ? "none" : "block" }}>
                    <div style={{ fontFamily: mono, fontSize: 12, color: T.muted, lineHeight: 1.4 }}>
                      Ogni voce entra nella sua mega-voce (demolizioni, costruzioni…). Usa ⋮ sulla voce per spostarla.
                    </div>
                  </div>
                  <div style={{ padding: "12px 16px", borderBottom: `1px solid ${T.border}` }}>
                    <input autoFocus placeholder="Cerca voci (es. cartongessi)…" value={query} onChange={(e) => setQuery(e.target.value)} style={{ ...inputSt, width: "100%" }} />
                    <GlidePills style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 8 }} pillStyle={{ background: T.navy, borderRadius: T.radiusSm }}>
                      <button data-glide-active={catFilter === ""} onClick={() => setCatFilter("")} style={{ ...chip(T, catFilter === "") }}>Tutte</button>
                      {catConVoci.map((c) => (
                        <button key={c.code} data-glide-active={catFilter === c.code} onClick={() => setCatFilter(catFilter === c.code ? "" : c.code)} title={c.nome} style={{ ...chip(T, catFilter === c.code) }}>{c.lettera}</button>
                      ))}
                    </GlidePills>
                    <button onClick={openNuovaVoce} style={{ ...btnGhost, width: "100%", marginTop: 8, padding: "8px 10px", borderStyle: "dashed" }}>+ Nuova voce (non in libreria)</button>
                    {destGruppo && (
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8, padding: "8px 10px", borderRadius: T.radiusSm, background: T.navyLight, border: `0.5px solid ${T.navy}` }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontFamily: mono, fontSize: 11,  color: T.muted }}>Le voci vanno in</div>
                          <div style={{ fontFamily: mono, fontSize: 13, fontWeight: 700, color: T.navy, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{destGruppo.titoloPagina}</div>
                        </div>
                        <button onClick={() => setDest("")} title="Torna alla sezione naturale di ogni voce" style={{ ...iconBtn(T), width: "auto", padding: "0 8px", fontFamily: mono, fontSize: 12 }}>Fine ✕</button>
                      </div>
                    )}
                  </div>
                  <div style={{ flex: 1, overflowY: "auto", padding: 8 }}>
                    {risultati.length === 0 ? (
                      <div style={{ color: T.muted, fontFamily: mono, fontSize: 13, padding: 12, textAlign: "center" }}>
                        <div style={{ marginBottom: 10 }}>Nessuna voce{query.trim() ? ` per "${query.trim()}"` : ""}</div>
                        <button onClick={openNuovaVoce} style={{ ...btnGhost, padding: "6px 12px" }}>+ Crea nuova voce</button>
                      </div>
                    ) : risultati.map((v) => (
                      <button key={v.id} onClick={() => addVoce(v)} title={v._added ? "Già nel capitolato: clicca per aggiungerla un'altra volta" : "Aggiungi al capitolato"}
                        style={{ display: "block", width: "100%", textAlign: "left", padding: "8px 10px", marginBottom: 6, background: v._added ? T.surface2 : "transparent", border: `0.5px solid ${T.border}`, borderRadius: T.radiusSm, cursor: "pointer" }}
                        onMouseEnter={(e) => { e.currentTarget.style.borderColor = T.navy; }}
                        onMouseLeave={(e) => { e.currentTarget.style.borderColor = T.border; }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                          <span style={{ fontFamily: mono, fontSize: 12, color: T.navy, fontWeight: 600 }}>{codiceVisibile(v.codice, v.categoria_code)}</span>
                          <span style={{ fontFamily: mono, fontSize: 12, color: T.muted }}>{letteraCategoria(v.categoria_code)}{v.unita ? " · " + v.unita : ""}{v._added ? <span style={{ marginLeft: 6, padding: "1px 6px", borderRadius: 999, background: T.navyLight, color: T.navy, fontWeight: 700 }}>✓ ×{v._added}</span> : null}</span>
                        </div>
                        <div style={{ fontSize: 11.5, fontWeight: 600, color: T.ink, marginTop: 2 }}>{v.titolo}</div>
                        <RichText value={v.descrizione} style={{ fontSize: 10, color: T.muted, marginTop: 2, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", whiteSpace: "normal" }} />
                      </button>
                    ))}
                  </div>
                </div>

                {/* Colonna capitolato composto */}
                <div style={{ flex: 1, overflowY: "auto", padding: isMobile ? 10 : 16, minHeight: 0 }}>
                  {gruppiEdit.length === 0 ? (
                    <div style={{ color: T.muted, fontFamily: mono, fontSize: 12, textAlign: "center", marginTop: 40 }}>
                      Cerca una voce a sinistra e aggiungila al capitolato.
                    </div>
                  ) : gruppiEdit.map((g) => (
                    <div key={g.originalCode} id={`cap-sez-${g.originalCode}`} style={{ marginBottom: 24, scrollMarginTop: 8 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, minHeight: 26 }}>
                        <div style={{ fontFamily: mono, fontSize: 13, fontWeight: 700, color: T.navy,  flex: 1, minWidth: 0 }}>
                          {g.titoloPagina}
                        </div>
                        {g.custom && (
                          <>
                            <button onClick={() => setDest(dest === g.originalCode ? "" : g.originalCode)}
                              title="Le voci che scegli a sinistra entrano in questa macrovoce"
                              style={{ ...btnGhost, padding: "4px 10px", fontSize: 10, borderRadius: 999, ...(dest === g.originalCode ? { background: T.navy, color: T.bg, border: `0.5px solid ${T.navy}` } : { color: T.navy, borderColor: T.navy }) }}>
                              {dest === g.originalCode ? "✓ Aggiungi qui" : "+ Voci qui"}
                            </button>
                            <button onClick={() => apriModificaMacrovoce(g.originalCode)} title="Rinomina, sposta o elimina la macrovoce" style={iconBtn(T)}>✎</button>
                          </>
                        )}
                      </div>
                      {g.custom && g.items.length === 0 && (
                        <div style={{ border: `1px dashed ${T.borderMd}`, borderRadius: T.radiusSm, padding: "14px 12px", marginBottom: 8, color: T.muted, fontFamily: mono, fontSize: 13, textAlign: "center", lineHeight: 1.5 }}>
                          Macrovoce vuota. {dest === g.originalCode ? "Scegli le voci dalla libreria a sinistra (o crea una nuova voce): entrano qui." : "Premi “+ Voci qui” e scegli le voci dalla libreria."}
                        </div>
                      )}
                      {g.items.map((r) => (
                        <RigaEditor key={r._key} r={r} T={T} mono={mono} miniInput={miniInput}
                          onPatch={(patch) => patchRiga(r._key, patch)}
                          onRemove={() => removeRiga(r._key)}
                          onDuplica={() => duplicaRiga(r._key)}
                          onMove={(d) => moveRiga(r._key, d)}
                          onMoveCat={(code) => moveRigaCat(r._key, code)}
                          macrovoci={macrovoci}
                          onAddMisura={() => addMisura(r._key)}
                          onPatchMisura={(i, p) => patchMisura(r._key, i, p)}
                          onRemoveMisura={(i) => removeMisura(r._key, i)} />
                      ))}
                    </div>
                  ))}
                  <button onClick={apriNuovaMacrovoce} style={{ ...btnGhost, width: "100%", padding: "12px 10px", borderStyle: "dashed", color: T.navy, borderColor: T.navy, marginTop: gruppiEdit.length ? 0 : 16 }}>+ Aggiungi macrovoce</button>
                </div>
              </div>
              </>
            )}

            {/* Footer azioni — per vista */}
            {!loading && view !== "versioni" && (
              <div style={{ padding: isMobile ? "10px 12px" : "12px 20px", borderTop: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between", gap: isMobile ? 8 : 12, flexWrap: isMobile ? "wrap" : "nowrap", flexShrink: 0 }}>
                <div style={{ display: isMobile ? "none" : "flex", alignItems: "center", gap: 12 }}>
                  <div style={{ fontFamily: mono, fontSize: 12, color: T.muted }}>
                    {nVoci} voci in {gruppi.length} {gruppi.length === 1 ? "categoria" : "categorie"}
                  </div>
                  <button onClick={openImport} disabled={busy} style={{ ...btnGhost, padding: "6px 12px", opacity: busy ? 0.5 : 1 }}><ProgressLabel busy={busy}>⤵ Importa da progetto</ProgressLabel></button>
                </div>
                <div style={{ display: "flex", gap: isMobile ? 6 : 8, flexWrap: isMobile ? "wrap" : "nowrap", width: isMobile ? "100%" : "auto", justifyContent: "flex-end" }}>
                  <div style={{ position: "relative" }}>
                    <button onClick={() => setXlsxMenu(m => !m)} disabled={busy || !nVoci} style={{ ...btnGhost, opacity: busy || !nVoci ? 0.5 : 1 }}><ProgressLabel busy={busy}>Export Excel ▾</ProgressLabel></button>
                    {xlsxMenu && (
                      <div className="asm-menu asm-menu-br" style={{ position: "absolute", right: 0, bottom: "100%", marginBottom: 4, zIndex: 10, background: T.surface, border: `1px solid ${T.borderMd}`, borderRadius: T.radiusSm, overflow: "hidden", minWidth: 300 }}>
                        <div style={{ padding: "10px 12px", borderBottom: `0.5px solid ${T.border}` }}>
                          <div style={{ fontFamily: mono, fontSize: 13, color: T.ink }}>Per l'impresa (protetto)</div>
                          <div style={{ fontSize: 11, color: T.muted, marginTop: 2, lineHeight: 1.35 }}>Modificabili solo i prezzi. La password serve per Revisione › Rimuovi protezione foglio.</div>
                          <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                            <input type="password" value={xlsxPwd} onChange={e => setXlsxPwd(e.target.value)} onKeyDown={e => { if (e.key === "Enter") handleXlsx(true, xlsxPwd); }} placeholder="Password (facoltativa)" autoComplete="new-password"
                              style={{ flex: 1, minWidth: 0, border: `0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: "transparent", color: T.ink, fontSize: 12, padding: "6px 8px" }} />
                            <button onClick={() => handleXlsx(true, xlsxPwd)} style={{ ...btnGhost, padding: "6px 10px" }}>Scarica</button>
                          </div>
                        </div>
                        <button onClick={() => handleXlsx(false)} style={{ display: "block", width: "100%", textAlign: "left", background: "none", border: "none", cursor: "pointer", padding: "10px 12px" }}>
                          <div style={{ fontFamily: mono, fontSize: 13, color: T.ink }}>Modificabile</div>
                          <div style={{ fontSize: 11, color: T.muted, marginTop: 2, lineHeight: 1.35 }}>Nessun blocco: tutte le celle sono libere.</div>
                        </button>
                      </div>
                    )}
                  </div>
                  <button onClick={handlePdf} disabled={busy || !nVoci} style={{ ...btnGhost, opacity: busy || !nVoci ? 0.5 : 1 }}><ProgressLabel busy={busy}>Stampa PDF</ProgressLabel></button>
                  {view === "recap"
                    ? <button onClick={() => setView("edit")} style={btnPrimary}>Modifica</button>
                    : <button onClick={handleSaveExit} disabled={saving || !nVoci} style={{ ...btnPrimary, opacity: saving || !nVoci ? 0.6 : 1 }} title="Salva una versione (snapshot) e chiudi. Durante la compilazione la bozza si salva da sola."><ProgressLabel busy={saving} busyLabel="Salvo">Salva ed esci</ProgressLabel></button>}
                </div>
              </div>
            )}
      </ToolModal>

      {/* Selettore "Importa da un altro progetto" */}
      {importOpen && (
        <div style={{ position: "fixed", inset: 0, zIndex: 80, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.55)", padding: 16 }}
          onClick={() => setImportOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 520, maxHeight: "80vh", display: "flex", flexDirection: "column", background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.glassBorder}`, borderRadius: T.radiusLg, overflow: "hidden", boxShadow: "0 24px 80px rgba(0,0,0,0.35)" }}>
            <div style={{ padding: "16px 20px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 600, color: T.ink }}>Importa da un altro progetto</div>
                <div style={{ fontFamily: mono, fontSize: 12, color: T.muted, marginTop: 2 }}>Le voci vengono aggiunte al capitolato corrente</div>
              </div>
              <button onClick={() => setImportOpen(false)} style={{ background: "none", border: "none", cursor: "pointer", color: T.muted, fontSize: 20, lineHeight: 1 }}>×</button>
            </div>
            <div style={{ flex: 1, overflowY: "auto", padding: 12, minHeight: 0 }}>
              {importLoading ? (
                <div style={{ textAlign: "center", padding: 32, color: T.muted, fontFamily: mono, fontSize: 12 }}>Carico…</div>
              ) : importList.length === 0 ? (
                <div style={{ textAlign: "center", padding: 32, color: T.muted, fontFamily: mono, fontSize: 12 }}>Nessun altro progetto con un capitolato.</div>
              ) : importList.map((it) => (
                <button key={it.capitolato_id} onClick={() => doImport(it)} disabled={busy}
                  style={{ display: "flex", width: "100%", alignItems: "center", justifyContent: "space-between", gap: 12, textAlign: "left", padding: "12px 12px", marginBottom: 6, background: T.surface, border: `0.5px solid ${T.border}`, borderRadius: T.radiusSm, cursor: busy ? "default" : "pointer", opacity: busy ? 0.6 : 1 }}
                  onMouseEnter={(e) => { if (!busy) e.currentTarget.style.borderColor = T.navy; }}
                  onMouseLeave={(e) => { e.currentTarget.style.borderColor = T.border; }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600, color: T.ink, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{it.project_name}</div>
                    <div style={{ fontFamily: mono, fontSize: 12, color: T.muted, marginTop: 2 }}>
                      {it.nVoci} {it.nVoci === 1 ? "voce" : "voci"}{it.aggiornato ? ` · ${formattaData(it.aggiornato)}` : ""}
                    </div>
                  </div>
                  <span style={{ fontFamily: mono, fontSize: 12,  color: T.navy, flexShrink: 0 }}>Importa →</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Form "Nuova voce" (non presente in libreria) */}
      {nuovaOpen && (
        <div style={{ position: "fixed", inset: 0, zIndex: 85, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.55)", padding: 16 }}
          onClick={() => setNuovaOpen(false)}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 520, maxHeight: "88vh", display: "flex", flexDirection: "column", background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.glassBorder}`, borderRadius: T.radiusLg, overflow: "hidden", boxShadow: "0 24px 80px rgba(0,0,0,0.35)" }}>
            <div style={{ padding: "16px 20px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div style={{ fontSize: 14, fontWeight: 600, color: T.ink }}>Nuova voce</div>
                <div style={{ fontFamily: mono, fontSize: 12, color: T.muted, marginTop: 2 }}>Voce personalizzata, aggiunta al capitolato corrente</div>
              </div>
              <button onClick={() => setNuovaOpen(false)} style={{ background: "none", border: "none", cursor: "pointer", color: T.muted, fontSize: 20, lineHeight: 1 }}>×</button>
            </div>
            <div style={{ flex: 1, overflowY: "auto", padding: 16, minHeight: 0, display: "flex", flexDirection: "column", gap: 12 }}>
              <div>
                <div style={labelSt}>Titolo *</div>
                <input autoFocus value={nuova.titolo} onChange={(e) => setNuova((n) => ({ ...n, titolo: e.target.value }))} placeholder="es. Rasatura pareti esistenti" style={{ ...inputSt, width: "100%" }} />
              </div>
              <div>
                <div style={labelSt}>Descrizione</div>
                <RichTextEditor T={T} value={nuova.descrizione} onChange={(v) => setNuova((n) => ({ ...n, descrizione: v }))} minRows={3}
                  style={{ ...inputSt, width: "100%", lineHeight: 1.35 }} />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <div>
                  <div style={labelSt}>Categoria (mega voce) *</div>
                  <select value={nuova.categoria_code} onChange={(e) => setNuova((n) => ({ ...n, categoria_code: e.target.value }))} style={{ ...inputSt, width: "100%", cursor: "pointer" }}>
                    <option value="">— scegli —</option>
                    {CAPITOLATO_CATEGORIE.map((c) => <option key={c.code} value={c.code}>{c.lettera}) {c.nomeIndice || c.nome}</option>)}
                    {macrovoci.length > 0 && (
                      <optgroup label="Macrovoci di questo capitolato">
                        {macrovoci.map((m) => <option key={m.code} value={m.code}>{m.lettera}) {m.nome}</option>)}
                      </optgroup>
                    )}
                  </select>
                </div>
                <div>
                  <div style={labelSt}>Tipo di sommano</div>
                  <select value={nuova.tipo === "fornitura_posa" ? "fp" : (SOMMANO_PRESETS.find((p) => p.key !== "fp" && p.unita === nuova.unita)?.key || "mq")}
                    onChange={(e) => { const p = SOMMANO_PRESETS.find((x) => x.key === e.target.value); if (p) setNuova((n) => ({ ...n, tipo: p.tipo, unita: p.tipo === "fornitura_posa" ? (n.unita || "mq") : p.unita })); }}
                    style={{ ...inputSt, width: "100%", cursor: "pointer" }}>
                    {SOMMANO_PRESETS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                  </select>
                </div>
              </div>
              {isSezioneCustom(nuova.categoria_code) ? (
                <div style={{ fontFamily: mono, fontSize: 12, color: T.muted, lineHeight: 1.4 }}>
                  La voce resta solo in questo capitolato (le macrovoci personalizzate non sono in libreria).
                </div>
              ) : (
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: mono, fontSize: 13, color: T.ink, cursor: studioId ? "pointer" : "not-allowed", opacity: studioId ? 1 : 0.5 }}>
                  <Toggle size="sm" checked={nuova.salvaLibreria && !!studioId} disabled={!studioId} onChange={(v) => setNuova((n) => ({ ...n, salvaLibreria: v }))} />
                  Salva anche in libreria (riutilizzabile nei prossimi capitolati)
                </label>
              )}
            </div>
            <div style={{ padding: "12px 16px", borderTop: `1px solid ${T.border}`, display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button onClick={() => setNuovaOpen(false)} style={btnGhost}>Annulla</button>
              <button onClick={confermaNuovaVoce} disabled={busy || !nuova.titolo.trim() || !nuova.categoria_code} style={{ ...btnPrimary, opacity: busy || !nuova.titolo.trim() || !nuova.categoria_code ? 0.5 : 1 }}><ProgressLabel busy={busy}>Aggiungi al capitolato</ProgressLabel></button>
            </div>
          </div>
        </div>
      )}

      {/* Form macrovoce personalizzata: nome libero + posizione */}
      {sezModal && (() => {
        const altri = gruppiEdit.filter((g) => g.originalCode !== sezModal.code);
        // anteprima della lettera che prenderà nella posizione scelta
        const idx = sezModal.pos === "__inizio" ? 0
          : sezModal.pos === "__fine" ? altri.length
          : altri.findIndex((g) => g.originalCode === sezModal.pos) + 1;
        const lettera = "ABCDEFGHILMNOPQRSTUVZ"[idx] || "?";
        const scalano = altri.slice(idx).filter((g) => g.items.length > 0 || g.custom);
        return (
          <div style={{ position: "fixed", inset: 0, zIndex: 85, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.55)", padding: 16 }}
            onClick={() => setSezModal(null)}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: 460, maxHeight: "88vh", display: "flex", flexDirection: "column", background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.glassBorder}`, borderRadius: T.radiusLg, overflow: "hidden", boxShadow: "0 24px 80px rgba(0,0,0,0.35)" }}>
              <div style={{ padding: "16px 20px", borderBottom: `1px solid ${T.border}`, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600, color: T.ink }}>{sezModal.code ? "Modifica macrovoce" : "Nuova macrovoce"}</div>
                  <div style={{ fontFamily: mono, fontSize: 12, color: T.muted, marginTop: 2 }}>Sezione personalizzata di questo capitolato</div>
                </div>
                <button onClick={() => setSezModal(null)} style={{ background: "none", border: "none", cursor: "pointer", color: T.muted, fontSize: 20, lineHeight: 1 }}>×</button>
              </div>
              <div style={{ flex: 1, overflowY: "auto", padding: 16, minHeight: 0, display: "flex", flexDirection: "column", gap: 12 }}>
                <div>
                  <div style={labelSt}>Nome *</div>
                  <input autoFocus value={sezModal.nome} onChange={(e) => setSezModal((m) => ({ ...m, nome: e.target.value }))}
                    onKeyDown={(e) => { if (e.key === "Enter") confermaMacrovoce(); }}
                    placeholder="es. Opere da giardiniere" style={{ ...inputSt, width: "100%", fontSize: 14 }} />
                </div>
                <div>
                  <div style={labelSt}>Posizione</div>
                  <select value={sezModal.pos} onChange={(e) => setSezModal((m) => ({ ...m, pos: e.target.value }))} style={{ ...inputSt, width: "100%", cursor: "pointer", fontSize: 13 }}>
                    <option value="__fine">In fondo</option>
                    <option value="__inizio">All'inizio</option>
                    {altri.map((g) => <option key={g.originalCode} value={g.originalCode}>Dopo {g.titoloPagina}</option>)}
                  </select>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", borderRadius: T.radiusSm, background: T.navyLight }}>
                  <span style={{ width: 34, height: 34, borderRadius: 10, background: T.navy, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: mono, fontSize: 16, fontWeight: 700, flexShrink: 0 }}>{lettera}</span>
                  <div style={{ fontSize: 12, color: T.ink, lineHeight: 1.4 }}>
                    <div style={{ fontWeight: 600 }}>{lettera}) {(sezModal.nome.trim() || "Nuova macrovoce").toUpperCase()}</div>
                    <div style={{ fontFamily: mono, fontSize: 12, color: T.muted, marginTop: 2 }}>
                      {scalano.length ? `Le sezioni successive scalano di una lettera (${scalano[0].titoloPagina.split(")")[0]} → ${"ABCDEFGHILMNOPQRSTUVZ"[idx + 1] || "?"}…)` : "Ultima sezione del capitolato"}
                    </div>
                  </div>
                </div>
              </div>
              <div style={{ padding: "12px 16px", borderTop: `1px solid ${T.border}`, display: "flex", alignItems: "center", gap: 8 }}>
                {sezModal.code && (
                  <button onClick={() => eliminaMacrovoce(sezModal.code)} style={{ ...btnGhost, color: T.red, borderColor: T.red }}>Elimina</button>
                )}
                <div style={{ flex: 1 }} />
                <button onClick={() => setSezModal(null)} style={btnGhost}>Annulla</button>
                <button onClick={confermaMacrovoce} disabled={!sezModal.nome.trim()} style={{ ...btnPrimary, opacity: sezModal.nome.trim() ? 1 : 0.5 }}>{sezModal.code ? "Salva" : "Aggiungi"}</button>
              </div>
            </div>
          </div>
        );
      })()}
      </BodyPortal>
    </>
  );
}

function chip(T, active) {
  return {
    fontFamily: "var(--font-ui)", fontSize: 12, padding: "4px 8px", cursor: "pointer",
    border: `0.5px solid ${active ? T.navy : T.border}`, borderRadius: T.radiusSm,
    // lo sfondo dell'attivo è la pillola che scivola (GlidePills)
    background: "transparent", color: active ? T.bg : T.muted,
    transition: "color 200ms ease, border-color 200ms ease",
  };
}

// ── Editor di una singola voce (riga) ──────────────────────────────────────────
function RigaEditor({ r, T, mono, miniInput, onPatch, onRemove, onDuplica, onMove, onMoveCat, macrovoci = [], onAddMisura, onPatchMisura, onRemoveMisura }) {
  const [catMenu, setCatMenu] = useState(false); // menu ⋮ "sposta in un'altra mega-voce"
  const tot = totaleRigaEff(r);
  const labels = (r.sommano_labels && r.sommano_labels.length) ? r.sommano_labels : [`SOMMANO ${r.unita || ""}`.trim()];
  const cellHead = { fontFamily: mono, fontSize: 12, color: T.muted, textAlign: "center", paddingBottom: 2 };
  const grid = "1fr 52px 52px 52px 60px 24px"; // descrizione, lung, larg, hpeso, qta, x

  return (
    <div style={{ border: `0.5px solid ${T.border}`, borderRadius: T.radiusSm, padding: "10px 12px", marginBottom: 8, background: T.surface }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontFamily: mono, fontSize: 12, fontWeight: 700, color: T.navy, flexShrink: 0 }}>{r._code || r.codice}</span>
            <input value={r.titolo} onChange={(e) => onPatch({ titolo: e.target.value })}
              style={{ flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: 700, color: T.ink, background: "transparent", border: "none", borderBottom: `1px dashed transparent`, outline: "none", fontFamily: "var(--font-ui)", padding: "1px 0" }}
              onFocus={(e) => (e.target.style.borderBottomColor = T.borderMd)}
              onBlur={(e) => (e.target.style.borderBottomColor = "transparent")} />
            {/* Selettore "sommano": unità o Fornitura + Posa */}
            <select value={presetKeyOf(r)} title="Tipo di sommano"
              onChange={(e) => { const p = presetPatch(r, e.target.value); if (p) onPatch(p); }}
              style={{ flexShrink: 0, fontFamily: mono, fontSize: 12, color: r.tipo === "fornitura_posa" ? "#b45309" : T.navy, background: T.surface, border: `0.5px solid ${T.borderMd}`, borderRadius: 3, padding: "2px 4px", cursor: "pointer", outline: "none" }}>
              {presetKeyOf(r) === "" && <option value="">{r.unita || "unità…"}</option>}
              {SOMMANO_PRESETS.map((p) => <option key={p.key} value={p.key}>{p.key === "fp" && r.tipo === "fornitura_posa" && labels.length === 1 ? `Solo ${labels[0].split(" - ")[0].toLowerCase()}` : p.label}</option>)}
            </select>
          </div>
          <RichTextEditor T={T} compact minRows={1} value={r.descrizione} onChange={(v) => onPatch({ descrizione: v })}
            style={{ width: "100%", boxSizing: "border-box", fontSize: 10.5, color: T.muted, marginTop: 4, background: "transparent", border: `1px solid transparent`, borderRadius: T.radiusSm, outline: "none", fontFamily: "var(--font-ui)", lineHeight: 1.35, padding: "2px 4px" }} focusStyle={{ borderColor: T.borderMd }} />
        </div>
        <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
          <button title="Su" onClick={() => onMove(-1)} style={iconBtn(T)}>↑</button>
          <button title="Giù" onClick={() => onMove(1)} style={iconBtn(T)}>↓</button>
          <button title="Duplica voce (copia con misure proprie, subito sotto)" onClick={onDuplica} style={iconBtn(T)}>⧉</button>
          <div style={{ position: "relative" }}>
            <button title="Sposta in un'altra mega-voce" onClick={() => setCatMenu((v) => !v)} style={iconBtn(T)}>⋮</button>
            {catMenu && (
              <>
                <div onClick={() => setCatMenu(false)} style={{ position: "fixed", inset: 0, zIndex: 9 }} />
                <div className="asm-menu" style={{ position: "absolute", right: 0, top: "100%", marginTop: 2, zIndex: 10, background: T.surface, border: `1px solid ${T.borderMd}`, borderRadius: T.radiusSm, overflow: "hidden", minWidth: 220, maxHeight: 280, overflowY: "auto", boxShadow: "0 12px 40px rgba(0,0,0,0.28)" }}>
                  <div style={{ padding: "8px 12px", fontFamily: mono, fontSize: 12,  color: T.muted, borderBottom: `0.5px solid ${T.border}` }}>Sposta in</div>
                  {CAPITOLATO_CATEGORIE.map((c) => {
                    const cur = c.code === r.categoria_code;
                    return (
                      <button key={c.code} onClick={() => { if (!cur) onMoveCat(c.code); setCatMenu(false); }}
                        style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left", background: cur ? T.navyLight : "none", border: "none", cursor: cur ? "default" : "pointer", fontFamily: mono, fontSize: 13, color: cur ? T.navy : T.ink, padding: "8px 12px" }}>
                        <span style={{ fontWeight: 700, width: 18, flexShrink: 0 }}>{c.lettera}</span>
                        <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.nomeIndice || c.nome}</span>
                        {cur ? <span style={{ marginLeft: "auto", fontSize: 10 }}>✓</span> : null}
                      </button>
                    );
                  })}
                  {macrovoci.length > 0 && (
                    <div style={{ padding: "8px 12px", fontFamily: mono, fontSize: 12,  color: T.muted, borderTop: `0.5px solid ${T.border}`, borderBottom: `0.5px solid ${T.border}` }}>Macrovoci personalizzate</div>
                  )}
                  {macrovoci.map((m) => {
                    const cur = m.code === r.categoria_code;
                    return (
                      <button key={m.code} onClick={() => { if (!cur) onMoveCat(m.code); setCatMenu(false); }}
                        style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", textAlign: "left", background: cur ? T.navyLight : "none", border: "none", cursor: cur ? "default" : "pointer", fontFamily: mono, fontSize: 13, color: cur ? T.navy : T.ink, padding: "8px 12px" }}>
                        <span style={{ fontWeight: 700, width: 18, flexShrink: 0 }}>{m.lettera}</span>
                        <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.nome}</span>
                        {cur ? <span style={{ marginLeft: "auto", fontSize: 10 }}>✓</span> : null}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
          <button title="Rimuovi" onClick={onRemove} style={{ ...iconBtn(T), color: T.red }}>×</button>
        </div>
      </div>

      {r.assistenza ? (
        <AssistenzaEditor r={r} T={T} mono={mono} onPatch={onPatch} />
      ) : (<>
      {/* Misurazioni */}
      <div style={{ marginTop: 8 }}>
        <div style={{ display: "grid", gridTemplateColumns: grid, gap: 6, alignItems: "center" }}>
          <div style={{ ...cellHead, textAlign: "left" }}>MISURAZIONI</div>
          <div style={cellHead}>Lung.</div><div style={cellHead}>Larg.</div><div style={cellHead}>H/peso</div>
          <div style={cellHead}>Quantità</div><div />
        </div>
        {r.misurazioni.map((m, i) => {
          const auto = ["lung", "larg", "hpeso"].some((k) => String(m[k] ?? "") !== "");
          const q = qtaMisurazione(m);
          return (
            <div key={i} style={{ display: "grid", gridTemplateColumns: grid, gap: 6, alignItems: "center", marginBottom: 4 }}>
              <input placeholder="descrizione misura" value={m.descrizione} onChange={(e) => onPatchMisura(i, { descrizione: e.target.value })}
                style={{ ...miniInput, textAlign: "left", fontFamily: "var(--font-ui)" }} />
              <input value={m.lung} onChange={(e) => onPatchMisura(i, { lung: e.target.value })} style={miniInput} />
              <input value={m.larg} onChange={(e) => onPatchMisura(i, { larg: e.target.value })} style={miniInput} />
              <input value={m.hpeso} onChange={(e) => onPatchMisura(i, { hpeso: e.target.value })} style={miniInput} />
              {auto ? (
                <div style={{ fontFamily: mono, fontSize: 13, textAlign: "right", color: T.ink, padding: "4px 6px" }}>{fmtNum(q)}</div>
              ) : (
                <input value={m.qta} onChange={(e) => onPatchMisura(i, { qta: e.target.value })} style={miniInput} />
              )}
              <button onClick={() => onRemoveMisura(i)} style={{ ...iconBtn(T), color: T.muted }}>–</button>
            </div>
          );
        })}
        <button onClick={onAddMisura} style={{ fontFamily: mono, fontSize: 12, color: T.navy, background: "none", border: "none", cursor: "pointer", padding: "2px 0", }}>+ aggiungi misura</button>
      </div>

      {/* SOMMANO */}
      <div style={{ marginTop: 6, paddingTop: 6, borderTop: `0.5px dashed ${T.border}` }}>
        {labels.map((lab, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, fontFamily: mono, fontSize: 12.5, fontWeight: 700, color: T.ink, minHeight: 20 }}>
            <span style={{ flex: 1, minWidth: 0 }}>{lab}</span><span>{fmtNum(tot)}</span>
            {r.tipo === "fornitura_posa" && (
              labels.length > 1 ? (
                <button title={`Togli la riga ${lab.split(" - ")[0]}`} aria-label={`Togli ${lab}`}
                  onClick={() => onPatch({ sommano_labels: togliEtichettaSommano(labels, i) })}
                  style={{ width: 18, height: 18, flexShrink: 0, borderRadius: "50%", border: "none", background: T.border, color: T.muted, cursor: "pointer", fontSize: 12, lineHeight: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: 0 }}>×</button>
              ) : <span style={{ width: 18, flexShrink: 0 }} />
            )}
          </div>
        ))}
        {r.tipo === "fornitura_posa" && partiMancantiSommano({ ...r, sommano_labels: labels }).map((lab) => (
          <button key={lab} title="Rimetti questa riga" onClick={() => onPatch({ sommano_labels: ripristinaEtichettaSommano({ ...r, sommano_labels: labels }, lab) })}
            style={{ marginTop: 4, fontFamily: mono, fontSize: 12, color: T.navy, background: "none", border: `0.5px dashed ${T.borderMd}`, borderRadius: 999, cursor: "pointer", padding: "2px 10px", }}>
            + rimetti {lab.split(" - ")[0].toLowerCase()}
          </button>
        ))}
      </div>
      </>)}

      {/* Nota */}
      <input placeholder="NOTE (opzionale)" value={r.note || ""} onChange={(e) => onPatch({ note: e.target.value })}
        style={{ marginTop: 6, width: "100%", boxSizing: "border-box", padding: "4px 8px", border: `1px solid ${T.border}`, borderRadius: T.radiusSm, background: "transparent", color: T.muted, fontSize: 10.5, fontFamily: "var(--font-ui)", outline: "none" }} />
    </div>
  );
}

function iconBtn(T) {
  return { width: 24, height: 24, borderRadius: T.radiusSm, border: `0.5px solid ${T.border}`, background: "transparent", color: T.ink, cursor: "pointer", fontSize: 13, lineHeight: 1, display: "flex", alignItems: "center", justifyContent: "center" };
}

// ── Editor assistenza muraria a % ───────────────────────────────────────────────
// La voce non ha misurazioni: si scelgono uno o più impianti base (E/F/G) e,
// facoltativa, la percentuale (di norma la mette l'impresa nell'Excel). Nell'Excel
// l'importo = % × somma dei TOTALI degli impianti scelti (formula viva).
function AssistenzaEditor({ r, T, mono, onPatch }) {
  const a = r.assistenza || { basi: [], percs: {}, perc: "" };
  const basi = assistenzaBasi(a);
  const percs = a.percs || {};
  const patchA = (patch) => onPatch({ assistenza: { ...a, basi, percs, ...patch } });
  const toggle = (code) => patchA({ basi: basi.includes(code) ? basi.filter((c) => c !== code) : [...basi, code] });
  const setPerc = (code, val) => patchA({ percs: { ...percs, [code]: val === "" ? "" : Number(val) } });
  const inSt = { padding: "6px 8px", boxSizing: "border-box", border: `1px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: T.surface, color: T.ink, fontSize: 12, fontFamily: mono, outline: "none" };
  const lab = { fontFamily: mono, fontSize: 12,  color: T.muted, marginBottom: 4 };
  return (
    <div style={{ marginTop: 8, padding: "10px 12px", border: `0.5px solid ${T.navy}`, borderRadius: T.radiusSm, background: T.navyLight }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 130px", gap: 8, alignItems: "center", marginBottom: 4 }}>
        <div style={lab}>Impianti base (% sul totale)</div>
        <div style={{ ...lab, textAlign: "right", marginBottom: 4 }}>Percentuale</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {IMPIANTI_ASSISTENZA.map((imp) => {
          const self = imp.code === r.categoria_code; // evita riferimento circolare
          const on = basi.includes(imp.code) && !self;
          const pv = assistenzaPerc(a, imp.code);
          return (
            <div key={imp.code} style={{ display: "grid", gridTemplateColumns: "1fr 130px", gap: 8, alignItems: "center" }}>
              <label title={self ? "Stessa categoria della voce: non selezionabile" : ""}
                style={{ display: "flex", alignItems: "center", gap: 8, fontFamily: mono, fontSize: 13, color: self ? T.muted : T.ink, cursor: self ? "not-allowed" : "pointer", opacity: self ? 0.5 : 1, minWidth: 0 }}>
                <Toggle size="sm" checked={on} disabled={self} onChange={() => toggle(imp.code)} />
                <span style={{ color: on ? T.navy : "inherit", fontWeight: on ? 700 : 400, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{imp.code}) {imp.nome}</span>
              </label>
              <div style={{ display: "flex", alignItems: "center", gap: 4, justifyContent: "flex-end", opacity: on ? 1 : 0.35 }}>
                <input type="number" min="0" step="0.5" value={pv === "" || pv == null ? "" : pv} placeholder="—" disabled={!on}
                  onChange={(e) => setPerc(imp.code, e.target.value)}
                  style={{ ...inSt, width: 78, textAlign: "right", cursor: on ? "text" : "not-allowed" }} />
                <span style={{ fontFamily: mono, fontSize: 12, color: T.navy }}>%</span>
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ fontFamily: mono, fontSize: 12, color: T.muted, marginTop: 6, textAlign: "right" }}>vuota = la mette l'impresa</div>
      <div style={{ marginTop: 8, fontFamily: mono, fontSize: 12, color: T.navy, fontWeight: 700 }}>{assistenzaLabel(a)}</div>
      <div style={{ marginTop: 2, fontFamily: mono, fontSize: 12, color: T.muted }}>
        {basi.length === 0
          ? "Seleziona almeno un impianto."
          : `L'importo si calcola nell'Excel: per ogni impianto, la sua % × il totale di quell'impianto (si aggiorna quando l'impresa compila i prezzi). Lascia la % vuota per farla mettere all'impresa.`}
      </div>
    </div>
  );
}
