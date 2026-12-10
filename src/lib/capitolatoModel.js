// ─────────────────────────────────────────────────────────────────────────────
// Modello dati del capitolato (computo metrico non estimativo): calcolo delle
// quantità dalle misurazioni, formattazione e I/O su Supabase.
// Condiviso da CapitolatoPanel, capitolatoPdf e capitolatoXlsx.
// ─────────────────────────────────────────────────────────────────────────────
import { supabase } from "./supabase";
import { CAPITOLATO_CATEGORIE, CAPITOLATO_CATEGORIE_TUTTE, CAPITOLATO_CATEGORIE_RIMOSSE } from "./capitolatoTemplate";

// Alfabeto italiano (senza J, K, W, X, Y): la numerazione di categoria salta
// quelle lettere, come nel file base (… H, I, L, M …).
export const ALFABETO_IT = "ABCDEFGHILMNOPQRSTUVZ".split("");

// ── Formattazione numeri (it-IT, virgola decimale, sempre 2 decimali) ─────────
// Es. 15 → "15,00", 2.13 → "2,13", vuoto/NaN → "".
export function fmtNum(v, dec = 2) {
  if (v === null || v === undefined || v === "") return ""; // vuoto → "" (lo 0 numerico resta "0,00")
  const n = Number(v);
  if (!Number.isFinite(n)) return "";
  const [intero, frac = ""] = Math.abs(n).toFixed(dec).split(".");
  const conMigliaia = intero.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return (n < 0 ? "-" : "") + conMigliaia + (dec > 0 ? "," + frac : "");
}

// Accetta "2,13" o "2.13"; ritorna Number o NaN.
export function parseNum(x) {
  if (x === null || x === undefined || x === "") return NaN;
  if (typeof x === "number") return x;
  return Number(String(x).replace(",", "."));
}

// ── Espressioni nei campi misura ("=3,45+2,40" → 5,85) ────────────────────────
// I campi delle misurazioni (Lung./Larg./H/Quantità) accettano piccole espressioni
// aritmetiche in stile foglio di calcolo: si può scrivere "=3,45+2,4" o "3.45+2.4"
// e ottenere la somma, oltre a "-", "*", "/" e le parentesi. Virgola o punto come
// separatore decimale. Non è mai un eval: un parser dedicato consuma SOLO numeri e
// operatori, e su input non valido ricade su parseNum (numero singolo).
function evalExpr(src) {
  const s = src;
  let i = 0;
  const skip = () => { while (i < s.length && (s[i] === " " || s[i] === "\t")) i++; };
  function expr() {
    let v = term(); skip();
    while (s[i] === "+" || s[i] === "-") { const op = s[i++]; const rhs = term(); v = op === "+" ? v + rhs : v - rhs; skip(); }
    return v;
  }
  function term() {
    let v = factor(); skip();
    while (s[i] === "*" || s[i] === "/") { const op = s[i++]; const rhs = factor(); v = op === "*" ? v * rhs : v / rhs; skip(); }
    return v;
  }
  function factor() {
    skip();
    if (s[i] === "+") { i++; return factor(); }
    if (s[i] === "-") { i++; return -factor(); }
    if (s[i] === "(") { i++; const v = expr(); skip(); if (s[i] === ")") i++; else throw new Error("paren"); return v; }
    const start = i;
    while (i < s.length && ((s[i] >= "0" && s[i] <= "9") || s[i] === ".")) i++;
    const num = s.slice(start, i);
    if (num === "" || num === ".") throw new Error("num");
    return Number(num);
  }
  const v = expr(); skip();
  if (i < s.length) throw new Error("trailing"); // caratteri non consumati → input non valido
  return v;
}

export function parseMisura(x) {
  if (x === null || x === undefined || x === "") return NaN;
  if (typeof x === "number") return x;
  let s = String(x).trim();
  if (s === "") return NaN;
  if (s[0] === "=") s = s.slice(1);      // stile foglio di calcolo: "=..."
  s = s.replace(/,/g, ".");              // virgola decimale → punto
  if (!/^[0-9.+\-*/()\s]+$/.test(s)) return parseNum(x); // caratteri non ammessi → numero singolo
  try {
    const v = evalExpr(s);
    return Number.isFinite(v) ? v : parseNum(x);
  } catch { return parseNum(x); }
}

// ── Misurazioni ──────────────────────────────────────────────────────────────
export function emptyMisurazione() {
  return { descrizione: "", lung: "", larg: "", hpeso: "", qta: "" };
}

// Quantità di una riga di misurazione: prodotto delle dimensioni compilate
// (Lung × Larg × H/peso). Se nessuna dimensione è compilata, usa la quantità
// digitata a mano nel campo `qta`.
export function qtaMisurazione(m) {
  const fattori = ["lung", "larg", "hpeso"]
    .map((k) => parseMisura(m?.[k]))
    .filter((n) => Number.isFinite(n));
  if (fattori.length > 0) return fattori.reduce((a, b) => a * b, 1);
  const q = parseMisura(m?.qta);
  return Number.isFinite(q) ? q : 0;
}

// Totale (SOMMANO) di una voce = somma delle quantità delle misurazioni.
export function totaleRiga(riga) {
  return (riga?.misurazioni || []).reduce((s, m) => s + qtaMisurazione(m), 0);
}

// Totale effettivo per l'output: le voci "a corpo" valgono sempre almeno 1
// (mai 0 o vuoto).
export function totaleRigaEff(riga) {
  const t = totaleRiga(riga);
  if (t) return t;
  return String(riga?.unita || "").toLowerCase() === "a corpo" ? 1 : t;
}

// ── Macrovoci personalizzate ─────────────────────────────────────────────────
// Oltre alle sezioni standard, ogni capitolato può avere macrovoci create a mano
// (capitolati.sezioni_custom): [{ code: "X-AB12C", nome: "Opere da giardiniere",
// dopo: "C" | "" | null }]. `dopo` è la sezione dopo cui va (codice standard o di
// un'altra macrovoce), "" = all'inizio, null = in fondo. Le righe della macrovoce
// hanno categoria_code = code e categoria_nome = nome.
export const PREFISSO_SEZIONE_CUSTOM = "X-";
export const isSezioneCustom = (code) => String(code || "").startsWith(PREFISSO_SEZIONE_CUSTOM);
export function nuovoCodiceSezione(esistenti = []) {
  const usati = new Set(esistenti.map((s) => s.code));
  let code;
  do code = PREFISSO_SEZIONE_CUSTOM + Math.random().toString(36).slice(2, 7).toUpperCase();
  while (usati.has(code));
  return code;
}

const CODICI_STANDARD = new Set(CAPITOLATO_CATEGORIE_TUTTE.map((c) => c.code));

// Macrovoci effettive: quelle salvate + quelle che compaiono solo nelle righe
// (import da un altro progetto, colonna sezioni_custom non ancora creata…), che
// vanno in fondo col nome salvato sulla riga. Così una riga non sparisce mai.
export function sezioniCustomEffettive(sezioni, righe = []) {
  const out = (Array.isArray(sezioni) ? sezioni : [])
    .filter((s) => s && s.code)
    .map((s) => ({ code: s.code, nome: s.nome || "", dopo: s.dopo === undefined ? null : s.dopo }));
  const note = new Set(out.map((s) => s.code));
  for (const r of righe || []) {
    const c = r?.categoria_code;
    if (!c || CODICI_STANDARD.has(c) || note.has(c)) continue;
    note.add(c);
    out.push({ code: c, nome: r.categoria_nome || c, dopo: null });
  }
  return out;
}

// Ordine di tutte le sezioni (standard + macrovoci), come lista di codici.
export function ordineSezioni(sezioni) {
  const lista = CAPITOLATO_CATEGORIE_TUTTE.map((c) => c.code);
  const inizio = [];
  const fine = [];
  const ancorate = [];
  for (const s of sezioni || []) {
    if (s.dopo === "") inizio.push(s.code);
    else if (s.dopo == null) fine.push(s.code);
    else ancorate.push(s);
  }
  lista.unshift(...inizio);
  // una macrovoce può essere ancorata a un'altra: si ripete finché si sistemano tutte
  let resto = ancorate;
  for (let giro = 0; resto.length && giro <= ancorate.length; giro++) {
    const nonPiazzate = [];
    for (const s of resto) {
      const i = lista.indexOf(s.dopo);
      if (i < 0) { nonPiazzate.push(s); continue; }
      // dopo l'ancora e dopo le macrovoci già messe sulla stessa ancora
      let j = i + 1;
      while (j < lista.length && resto.some((x) => x.code === lista[j] && x.dopo === s.dopo)) j++;
      lista.splice(j, 0, s.code);
    }
    resto = nonPiazzate;
  }
  lista.push(...resto.map((s) => s.code), ...fine); // ancora sparita → in fondo
  return lista;
}

// Inserisce/sposta/toglie una macrovoce. Chi era "subito dopo" la stessa posizione
// viene riagganciato, così la macrovoce va esattamente dove l'utente l'ha messa.
export function inserisciSezione(sezioni, sez) {
  const lista = (sezioni || []).map((s) => (s.dopo != null && s.dopo === sez.dopo ? { ...s, dopo: sez.code } : s));
  return [...lista, sez];
}
export function rimuoviSezione(sezioni, code) {
  const tolta = (sezioni || []).find((s) => s.code === code);
  return (sezioni || []).filter((s) => s.code !== code)
    .map((s) => (s.dopo === code ? { ...s, dopo: tolta ? tolta.dopo : null } : s));
}
export function spostaSezione(sezioni, code, dopo) {
  const sez = (sezioni || []).find((s) => s.code === code);
  if (!sez || dopo === code) return sezioni;
  return inserisciSezione(rimuoviSezione(sezioni, code), { ...sez, dopo });
}

// ── Composizione documento: categorie usate + re-letterazione ─────────────────
// Raggruppa le righe nelle categorie usate (ordine ufficiale, con le macrovoci
// personalizzate al loro posto) e riassegna le lettere in sequenza (A, B, C…)
// saltando eventuali categorie mancanti; le voci prendono un codice progressivo
// <lettera><nn>. Usato da UI, PDF ed Excel. Con includiVuote le macrovoci
// personalizzate ancora senza voci compaiono lo stesso (solo nell'editor).
export function componiGruppi(righe, sezioni = [], { includiVuote = false } = {}) {
  const custom = sezioniCustomEffettive(sezioni, righe);
  const customByCode = new Map(custom.map((s) => [s.code, s]));
  // anche le sezioni tolte dalla libreria: i capitolati vecchi che le usano le stampano ancora
  const stdByCode = new Map(CAPITOLATO_CATEGORIE_TUTTE.map((c) => [c.code, c]));
  const presenti = ordineSezioni(custom)
    .map((code) => {
      const cs = customByCode.get(code);
      const cat = cs
        ? { code, nomeIndice: cs.nome || "Nuova macrovoce", titoloPagina: `X) ${(cs.nome || "Nuova macrovoce").toUpperCase()}`, custom: true }
        : stdByCode.get(code);
      return { cat, items: righe.filter((r) => r.categoria_code === code) };
    })
    .filter((g) => g.cat && (g.items.length > 0 || (includiVuote && g.cat.custom)));
  return presenti.map((g, gi) => {
    const letter = ALFABETO_IT[gi] || g.cat.code;
    // titolo di pagina = nome dell'indice in maiuscolo (un solo nome per sezione,
    // così indice, titolo pagina, totali e riepilogo coincidono sempre)
    const namePart = (g.cat.nomeIndice || g.cat.nome || "").toUpperCase();
    return {
      code: letter,
      nomeIndice: g.cat.nomeIndice,
      titoloPagina: `${letter}) ${namePart}`,
      originalCode: g.cat.code,
      custom: !!g.cat.custom,
      items: g.items.map((r, ri) => ({ ...r, _code: `${letter}${String(ri + 1).padStart(2, "0")}` })),
    };
  });
}

// ── Costruzione riga da voce di libreria ──────────────────────────────────────
export function rigaFromVoce(voce) {
  // le voci "a corpo" partono sempre da quantità 1
  const mis0 = emptyMisurazione();
  if ((voce.unita || "").toLowerCase() === "a corpo") mis0.qta = "1";
  return {
    _key: (typeof crypto !== "undefined" && crypto.randomUUID) ? crypto.randomUUID() : String(Math.random()),
    voce_id: voce.id,
    categoria_code: voce.categoria_code,
    categoria_nome: voce.categoria_nome || "",
    codice: voce.codice || "",
    titolo: voce.titolo || "",
    descrizione: voce.descrizione || "",
    unita: voce.unita || "",
    tipo: voce.tipo || "singolo",
    sommano_labels: Array.isArray(voce.sommano_labels) ? voce.sommano_labels : [],
    misurazioni: [mis0],
    note: "",
    assistenza: voce.assistenza || null,
  };
}

// Etichette SOMMANO di default a partire da unità e tipo.
export function defaultSommanoLabels(unita, tipo) {
  const u = (unita || "").trim();
  if (tipo === "fornitura_posa") {
    return [`FORNITURA - sommano ${u}`.trim(), `POSA - sommano ${u}`.trim()];
  }
  return [`SOMMANO ${u}`.trim()];
}

// ── Fornitura + Posa: togliere una delle due righe ────────────────────────────
// Per le voci "fornitura_posa" si può togliere la riga FORNITURA o la riga POSA
// (es. impresa che fa solo la posa). Si salva semplicemente togliendo
// l'etichetta da sommano_labels, così Excel e PDF la ignorano già.
export function parteSommano(label) {
  const t = String(label || "").trim().toUpperCase();
  if (t.startsWith("FORNITURA")) return "fornitura";
  if (t.startsWith("POSA")) return "posa";
  return null;
}
// Etichette di default che mancano (da poter ripristinare), nell'ordine standard.
export function partiMancantiSommano(r) {
  if (!r || r.tipo !== "fornitura_posa") return [];
  const presenti = new Set((r.sommano_labels || []).map(parteSommano).filter(Boolean));
  return defaultSommanoLabels(r.unita, r.tipo).filter((l) => !presenti.has(parteSommano(l)));
}
// Nuove etichette dopo aver tolto quella in posizione idx (ne resta sempre almeno una).
export function togliEtichettaSommano(labels, idx) {
  const arr = Array.isArray(labels) ? labels : [];
  if (arr.length <= 1) return arr;
  return arr.filter((_, i) => i !== idx);
}
// Nuove etichette dopo aver rimesso la parte mancante (FORNITURA prima di POSA).
export function ripristinaEtichettaSommano(r, label) {
  const ordine = { fornitura: 0, posa: 1 };
  const arr = [...(r.sommano_labels || []), label];
  return arr.sort((a, b) => (ordine[parteSommano(a)] ?? 9) - (ordine[parteSommano(b)] ?? 9));
}

// ── Assistenze murarie a percentuale ──────────────────────────────────────────
// Voce speciale: nessuna misurazione, ma una % applicata al TOTALE di uno o più
// impianti (E idrico, F elettrico, G meccanico). Nell'Excel diventa una formula
// viva (% × somma totali impianti); nel PDF è testo. La percentuale può restare
// vuota: la sceglie l'impresa nell'Excel. { basi: ["E","F"], perc: "" }
// Retrocompatibile con il vecchio { base: "F", perc: 10 }.
export const IMPIANTI_ASSISTENZA = [
  { code: "E", nome: "Impianto idrico-sanitario" },
  { code: "F", nome: "Impianto elettrico" },
  { code: "G", nome: "Impianto meccanico" },
];
export function assistenzaBasi(a) {
  if (!a) return [];
  if (Array.isArray(a.basi)) return a.basi.filter(Boolean);
  return a.base ? [a.base] : [];
}
// Percentuale di UN impianto. Ogni impianto può avere la sua % (a.percs[code]);
// in mancanza ricade sul vecchio valore unico a.perc (retrocompatibile) e infine
// su "" (vuota = la mette l'impresa nell'Excel).
export function assistenzaPerc(a, code) {
  if (!a) return "";
  if (a.percs && Object.prototype.hasOwnProperty.call(a.percs, code)) {
    const v = a.percs[code];
    return v == null ? "" : v;
  }
  return a.perc == null ? "" : a.perc;
}
export function assistenzaLabel(a) {
  if (!a) return "";
  const basi = assistenzaBasi(a);
  if (!basi.length) return "Assistenza muraria — impianti";
  const parts = basi.map((c) => {
    const nome = IMPIANTI_ASSISTENZA.find((x) => x.code === c)?.nome || c;
    const p = assistenzaPerc(a, c);
    const ptxt = (p === "" || p == null) ? "" : ` ${String(p).replace(".", ",")}%`;
    return `${nome}${ptxt}`;
  });
  return `Assistenza muraria — ${parts.join(", ")}`;
}

// ── I/O Supabase ───────────────────────────────────────────────────────────────
// Libreria voci: template globale (studio null) + voci custom dello studio.
// Una voce dello studio con override_of = "<categoria>||<codice>" di una globale la
// "oscura" (pattern override: lo studio personalizza il testo base senza toccare il
// template) e può cambiarne codice e sezione. Le altre voci dello studio hanno
// identità propria (l'id): anche se usano un codice uguale a quello di una globale
// non la nascondono, e due voci non si "mangiano" a vicenda.
export async function loadLibreria(studioId, { includiInattive = false } = {}) {
  let q = supabase
    .from("capitolato_voci")
    .select("*")
    .order("categoria_code", { ascending: true })
    .order("ordine", { ascending: true });
  if (studioId) q = q.or(`studio.is.null,studio.eq.${studioId}`);
  else q = q.is("studio", null);
  const { data, error } = await q;
  if (error) throw error;
  // le inattive si filtrano DOPO la composizione: un override disattivato
  // (voce del template eliminata dallo studio) deve continuare a nascondere la globale
  const voci = componiLibreria(data || []).filter((v) => includiInattive || v.attiva !== false);
  return applicaLayout(voci, studioId ? await loadLayout(studioId) : [])
    .filter((v) => !CAPITOLATO_CATEGORIE_RIMOSSE.includes(v.categoria_code)); // sezioni tolte (M, O)
}

// Righe di capitolato_voci → voci della libreria, ognuna con la sua _layoutKey
// ("k:<chiave globale>" per globali e loro override, "id:<uuid>" per le voci dello
// studio). Se più override puntano alla stessa globale vince il più recente.
export function componiLibreria(rows) {
  const globali = new Map();
  for (const v of rows) if (!v.studio) globali.set(`${v.categoria_code}||${v.codice}`, v);
  const override = new Map();
  const proprie = [];
  const piuRecente = (a, b) => String(a.updated_at || a.created_at || "") >= String(b.updated_at || b.created_at || "");
  for (const v of rows) {
    if (!v.studio) continue;
    if (v.override_of && globali.has(v.override_of)) {
      const ex = override.get(v.override_of);
      if (!ex || piuRecente(v, ex)) override.set(v.override_of, v);
    } else proprie.push({ ...v, _layoutKey: `id:${v.id}` });
  }
  const voci = [...globali.entries()].map(([key, g]) => ({ ...(override.get(key) || g), _layoutKey: `k:${key}` }));
  return ordinaLibreria([...voci, ...proprie]);
}

// Il codice è già usato da un'altra voce della stessa sezione?
export function codiceDuplicato(voci, { id, categoria_code, codice }) {
  const c = String(codice || "").trim().toLowerCase();
  return !!c && voci.some((v) => v.id !== id && v.categoria_code === categoria_code && String(v.codice || "").trim().toLowerCase() === c);
}

// ── Disposizione della libreria (ordine + sezione per studio) ─────────────────
// Tabella capitolato_voci_layout: lo studio riordina le voci e le sposta tra le
// sezioni senza toccarne i testi (le globali restano in sola lettura). Le voci
// ricevono categoria/ordine EFFETTIVI; quelli salvati sulla riga restano in _orig,
// così modificare il testo di una voce spostata non ne cambia l'identità.
async function loadLayout(studioId) {
  const { data, error } = await supabase
    .from("capitolato_voci_layout")
    .select("voce_key, categoria_code, ordine")
    .eq("studio", studioId);
  if (error) { console.warn("capitolato_voci_layout non disponibile:", error.message); return []; } // migration mancante → ordine base
  return data || [];
}

// Ordine: sezione, poi codice in ordine naturale (G2 < G10), poi ordine salvato.
const cmpCodice = (a, b) => String(a || "").localeCompare(String(b || ""), "it", { numeric: true, sensitivity: "base" });
export function ordinaLibreria(voci) {
  return [...voci].sort((a, b) =>
    a.categoria_code.localeCompare(b.categoria_code) || cmpCodice(a.codice, b.codice) || (a.ordine || 0) - (b.ordine || 0));
}

// Primo codice libero di una sezione: <lettera><nn> dopo il numero più alto usato.
export function prossimoCodice(voci, cat) {
  const re = new RegExp(`^${cat}(\\d+)$`, "i");
  const max = voci.filter((v) => v.categoria_code === cat)
    .reduce((m, v) => { const x = re.exec(String(v.codice || "").trim()); return x ? Math.max(m, Number(x[1])) : m; }, 0);
  return `${cat}${String(max + 1).padStart(2, "0")}`;
}

// Le frecce ↑↓ scambiano il codice con la voce vicina (l'ordine segue il codice).
// Ritorna le due voci con il codice nuovo, o null se non c'è una vicina.
export function scambiaCodici(voci, id, dir) {
  const voce = voci.find((v) => v.id === id);
  if (!voce) return null;
  const sezione = ordinaLibreria(voci.filter((v) => v.categoria_code === voce.categoria_code));
  const pos = sezione.findIndex((v) => v.id === id);
  const altra = sezione[pos + dir];
  if (!altra || cmpCodice(voce.codice, altra.codice) === 0) return null;
  return [{ ...voce, codice: altra.codice }, { ...altra, codice: voce.codice }];
}

export function applicaLayout(voci, layout) {
  const byKey = new Map((layout || []).map((l) => [l.voce_key, l]));
  return ordinaLibreria(voci.map((v) => {
    const l = byKey.get(v._layoutKey);
    if (!l) return v;
    const cat = CAPITOLATO_CATEGORIE.find((c) => c.code === l.categoria_code);
    return {
      ...v,
      _orig: { categoria_code: v.categoria_code, categoria_nome: v.categoria_nome, ordine: v.ordine },
      categoria_code: l.categoria_code,
      categoria_nome: cat?.nome || v.categoria_nome,
      ordine: l.ordine,
    };
  }));
}

// Sposta una voce in fondo a un'altra sezione (cat = codice categoria) dandole il
// primo codice libero di quella sezione. Ritorna la libreria aggiornata, la voce
// spostata (col codice nuovo, da salvare) e le righe di layout da salvare (tutta la
// sezione di destinazione, rinumerata 0..n-1), oppure null se non è possibile.
export function spostaVoce(voci, id, { cat }) {
  const voce = voci.find((v) => v.id === id);
  if (!voce || !cat || cat === voce.categoria_code) return null;
  const sezione = ordinaLibreria(voci.filter((v) => v.categoria_code === cat && v.id !== id));
  sezione.push({ ...voce, codice: prossimoCodice(voci, cat) });
  const dest = cat;
  const nome = CAPITOLATO_CATEGORIE.find((c) => c.code === dest)?.nome;
  const aggiornate = new Map(sezione.map((v, i) => [v.id, {
    ...v,
    _orig: v._orig || { categoria_code: v.categoria_code, categoria_nome: v.categoria_nome, ordine: v.ordine },
    categoria_code: dest,
    categoria_nome: nome || v.categoria_nome,
    ordine: i,
  }]));
  return {
    voci: ordinaLibreria(voci.map((v) => aggiornate.get(v.id) || v)),
    voce: aggiornate.get(id),
    layout: sezione.map((v, i) => ({ voce_key: v._layoutKey, categoria_code: dest, ordine: i })),
  };
}

export async function saveLayout(studioId, righe) {
  if (!righe.length) return;
  const now = new Date().toISOString();
  const { error } = await supabase.from("capitolato_voci_layout")
    .upsert(righe.map((r) => ({ ...r, studio: studioId, updated_at: now })), { onConflict: "studio,voce_key" });
  if (error) throw error;
}

// Salva una voce nella libreria: se è già dello studio la aggiorna, altrimenti
// (voce globale o nuova) crea/aggiorna un override dello studio.
export async function saveVoceLibreria(voce, studioId) {
  const base = voce._orig || voce; // sezione/ordine salvati sulla riga, non quelli del layout
  const payload = {
    studio: studioId,
    categoria_code: base.categoria_code,
    categoria_nome: base.categoria_nome || "",
    codice: voce.codice || "",
    titolo: voce.titolo || "",
    descrizione: voce.descrizione || "",
    unita: voce.unita || "",
    tipo: voce.tipo || "singolo",
    sommano_labels: (voce.sommano_labels && voce.sommano_labels.length)
      ? voce.sommano_labels : defaultSommanoLabels(voce.unita, voce.tipo),
    ordine: base.ordine || 0,
    attiva: voce.attiva !== false,
  };
  let res;
  if (voce.id && voce.studio === studioId) {
    res = await supabase.from("capitolato_voci")
      .update(payload).eq("id", voce.id).select("*").single();
  } else {
    // override di una globale: ricorda quale, così può cambiare codice senza
    // far ricomparire l'originale
    if (voce._layoutKey?.startsWith("k:")) payload.override_of = voce._layoutKey.slice(2);
    res = await supabase.from("capitolato_voci")
      .insert(payload).select("*").single();
    // colonna override_of non ancora creata (migration mancante): reinserisci senza
    if (res.error && payload.override_of && (res.error.code === "42703" || /override_of/i.test(res.error.message || ""))) {
      const { override_of, ...senza } = payload; // eslint-disable-line no-unused-vars
      res = await supabase.from("capitolato_voci").insert(senza).select("*").single();
    }
  }
  if (res.error) {
    // con la RLS un update/insert non permesso non scrive nulla: .single() lo segnala così
    if (res.error.code === "PGRST116") throw new Error("la voce non è stata scritta (permessi sullo studio?)");
    throw res.error;
  }
  const data = res.data;
  if (!voce._layoutKey) return data;
  // riporta la disposizione effettiva (la voce resta dove l'utente l'ha messa)
  const out = { ...data, _layoutKey: voce._layoutKey };
  if (!voce._orig) return out;
  return {
    ...out,
    _orig: { categoria_code: data.categoria_code, categoria_nome: data.categoria_nome, ordine: data.ordine },
    categoria_code: voce.categoria_code, categoria_nome: voce.categoria_nome, ordine: voce.ordine,
  };
}

// Elimina una voce dalla libreria dello studio. Le voci legate al template (globali
// e loro override) non si cancellano: si disattivano con un override attiva=false,
// così la globale resta nascosta e si possono ripristinare. Le voci create dallo
// studio si cancellano davvero. Verifica che qualcosa sia stato scritto: con la RLS
// un'operazione non permessa non dà errore ma tocca 0 righe.
export async function deleteVoceLibreria(voce, studioId) {
  if (voce.studio == null || voce._layoutKey?.startsWith("k:")) {
    return saveVoceLibreria({ ...voce, attiva: false }, studioId);
  }
  const { data, error } = await supabase.from("capitolato_voci").delete().eq("id", voce.id).select("id");
  if (error) throw error;
  if (!data || data.length === 0) throw new Error("la voce non è stata eliminata (permessi sullo studio?)");
  return null;
}

// Capitolato del progetto (il più recente non cancellato) + righe.
export async function loadCapitolato(projectId) {
  const { data: caps, error } = await supabase
    .from("capitolati")
    .select("*")
    .eq("project_id", projectId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw error;
  const cap = caps?.[0];
  if (!cap) return null;
  const { data: righe, error: e2 } = await supabase
    .from("capitolato_righe")
    .select("*")
    .eq("capitolato_id", cap.id)
    .order("ordine", { ascending: true });
  if (e2) throw e2;
  return {
    capitolato: cap,
    righe: (righe || []).map((r) => ({
      ...r,
      _key: r.id,
      misurazioni: Array.isArray(r.misurazioni) && r.misurazioni.length ? r.misurazioni : [emptyMisurazione()],
      sommano_labels: Array.isArray(r.sommano_labels) ? r.sommano_labels : [],
    })),
  };
}

// ── Import "usa come base" ────────────────────────────────────────────────────
// Elenco dei capitolati importabili: uno per progetto (il più recente), dello
// stesso studio, escluso il progetto corrente. Per il selettore "Importa da progetto".
export async function loadCapitolatiImportabili(studioId, exceptProjectId) {
  if (!studioId) return [];
  const { data, error } = await supabase
    .from("capitolati")
    .select("id, project_id, nome, updated_at, created_at, righe:capitolato_righe(count), projects!inner(name, studio)")
    .is("deleted_at", null)
    .eq("projects.studio", studioId)
    .neq("project_id", exceptProjectId)
    .order("updated_at", { ascending: false, nullsFirst: false });
  if (error) throw error;
  const perProgetto = new Map(); // un solo capitolato per progetto: il più recente
  for (const c of data || []) {
    if (perProgetto.has(c.project_id)) continue;
    perProgetto.set(c.project_id, {
      capitolato_id: c.id,
      project_id: c.project_id,
      project_name: c.projects?.name || "Progetto",
      nVoci: c.righe?.[0]?.count ?? 0,
      aggiornato: c.updated_at || c.created_at || null,
    });
  }
  return [...perProgetto.values()].filter((x) => x.nVoci > 0);
}

// Carica le righe di un capitolato come nuove righe (chiavi effimere fresche, senza
// id), pronte per essere aggiunte al capitolato corrente.
export async function loadRigheImport(capitolatoId) {
  const { data, error } = await supabase
    .from("capitolato_righe")
    .select("*")
    .eq("capitolato_id", capitolatoId)
    .order("ordine", { ascending: true });
  if (error) throw error;
  return (data || []).map((r) => ({
    _key: (typeof crypto !== "undefined" && crypto.randomUUID) ? crypto.randomUUID() : String(Math.random()),
    voce_id: r.voce_id || null,
    categoria_code: r.categoria_code,
    categoria_nome: r.categoria_nome || "",
    codice: r.codice || "",
    titolo: r.titolo || "",
    descrizione: r.descrizione || "",
    unita: r.unita || "",
    tipo: r.tipo || "singolo",
    sommano_labels: Array.isArray(r.sommano_labels) ? r.sommano_labels : [],
    misurazioni: Array.isArray(r.misurazioni) && r.misurazioni.length ? r.misurazioni : [emptyMisurazione()],
    note: r.note || "",
  }));
}

// Snapshot canonico (per confronto/versioni): meta + righe senza chiavi effimere.
export function snapshotCapitolato(meta, righe) {
  return {
    nome: meta?.nome || "", committente: meta?.committente || "", localita: meta?.localita || "",
    data: meta?.data || null, revisione: meta?.revisione || "",
    righe: (righe || []).map((r) => ({
      voce_id: r.voce_id || null, categoria_code: r.categoria_code, categoria_nome: r.categoria_nome || "",
      codice: r.codice || "", titolo: r.titolo || "", descrizione: r.descrizione || "", unita: r.unita || "",
      tipo: r.tipo || "singolo", sommano_labels: r.sommano_labels || [], misurazioni: r.misurazioni || [], note: r.note || null,
      assistenza: r.assistenza || null,
    })),
    // solo se presenti: così le versioni salvate prima restano identiche allo stato attuale
    ...(Array.isArray(meta?.sezioni_custom) && meta.sezioni_custom.length ? { sezioni_custom: meta.sezioni_custom } : {}),
  };
}

// Aggiorna solo lo storico versioni del capitolato.
export async function saveVersioni(capitolatoId, versioni) {
  const { error } = await supabase.from("capitolati")
    .update({ versioni, updated_at: new Date().toISOString() }).eq("id", capitolatoId);
  if (error) throw error;
}

// Elimina (soft-delete) l'intero capitolato: valorizza deleted_at così che il
// prossimo loadCapitolato ritorni null e il progetto riparta da zero.
export async function deleteCapitolato(capitolatoId) {
  const { error } = await supabase.from("capitolati")
    .update({ deleted_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", capitolatoId);
  if (error) throw error;
}

const senzaSezioni = ({ sezioni_custom, ...m }) => m; // eslint-disable-line no-unused-vars

export async function createCapitolato(projectId, meta = {}) {
  const { data, error } = await supabase
    .from("capitolati")
    .insert({ project_id: projectId, ...senzaSezioni(meta) }) // le macrovoci le scrive saveCapitolato (con fallback)
    .select("*")
    .single();
  if (error) throw error;
  return data;
}

// Salva meta + righe. Le righe vengono riscritte: prima si inseriscono le nuove,
// poi si cancellano le vecchie, così se l'inserimento fallisce il capitolato
// salvato resta intatto (prima si cancellava per primo e un errore lo svuotava).
export async function saveCapitolato(capitolatoId, meta, righe, versioni) {
  const patch = { ...meta, updated_at: new Date().toISOString() };
  if (versioni !== undefined) patch.versioni = versioni;
  let { error: eMeta } = await supabase
    .from("capitolati")
    .update(patch)
    .eq("id", capitolatoId);
  // colonna 'sezioni_custom' non ancora creata (migration mancante): salva senza.
  // Le righe tengono comunque il nome della macrovoce (categoria_nome).
  if (eMeta && "sezioni_custom" in patch && (eMeta.code === "42703" || eMeta.code === "PGRST204" || /sezioni_custom/i.test(eMeta.message || ""))) {
    const { sezioni_custom, ...senza } = patch; // eslint-disable-line no-unused-vars
    ({ error: eMeta } = await supabase.from("capitolati").update(senza).eq("id", capitolatoId));
    if (!eMeta) console.warn("capitolati.sezioni_custom mancante: esegui database/capitolato_macrovoci.sql");
  }
  if (eMeta) throw eMeta;

  const { data: vecchie, error: eOld } = await supabase
    .from("capitolato_righe")
    .select("id")
    .eq("capitolato_id", capitolatoId);
  if (eOld) throw eOld;

  if (righe.length) {
    // voce_id è solo il collegamento alla libreria: se la voce è stata eliminata
    // dalla libreria nel frattempo, la riga resta (è uno snapshot) ma scollegata,
    // altrimenti la foreign key capitolato_righe_voce_id_fkey blocca il salvataggio
    const esistenti = await vociEsistenti(righe.map((r) => r.voce_id).filter(Boolean));
    const payload = righe.map((r, i) => ({
      capitolato_id: capitolatoId,
      voce_id: r.voce_id && esistenti.has(r.voce_id) ? r.voce_id : null,
      categoria_code: r.categoria_code,
      categoria_nome: r.categoria_nome || "",
      codice: r.codice || "",
      titolo: r.titolo || "",
      descrizione: r.descrizione || "",
      unita: r.unita || "",
      tipo: r.tipo || "singolo",
      sommano_labels: r.sommano_labels || [],
      misurazioni: r.misurazioni || [],
      note: r.note || null,
      assistenza: r.assistenza || null,
      ordine: i,
    }));
    let { error: eIns } = await supabase.from("capitolato_righe").insert(payload);
    // colonna 'assistenza' non ancora creata (migration mancante): reinserisci senza
    if (eIns && (eIns.code === "42703" || /assistenza/i.test(eIns.message || ""))) {
      const senza = payload.map(({ assistenza, ...rest }) => rest); // eslint-disable-line no-unused-vars
      ({ error: eIns } = await supabase.from("capitolato_righe").insert(senza));
    }
    if (eIns) throw eIns;
  }

  const ids = (vecchie || []).map((r) => r.id);
  if (ids.length) {
    const { error: eDel } = await supabase.from("capitolato_righe").delete().in("id", ids);
    if (eDel) throw eDel;
  }
}

// Quali di questi id esistono ancora in capitolato_voci.
async function vociEsistenti(ids) {
  const unici = [...new Set(ids)];
  if (!unici.length) return new Set();
  const { data, error } = await supabase.from("capitolato_voci").select("id").in("id", unici);
  if (error) throw error;
  return new Set((data || []).map((v) => v.id));
}
