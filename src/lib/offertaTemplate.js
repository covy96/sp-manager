// ─────────────────────────────────────────────────────────────────────────────
// Catalogo prestazioni e testi fissi dell'offerta di prestazioni professionali.
// Ricalca il modello "OFFERTA TIPO.docx" dello Studio Prini.
//
// Convenzioni nei testi:
//   **grassetto**  → porzione in grassetto
//   «etichetta»    → campo compilabile: genera un input nel pannello e viene
//                    sostituito nel documento con il valore inserito.
// ─────────────────────────────────────────────────────────────────────────────

export const STUDIO_NOME = "Studio Prini";

// Estrae i campi «...» da un testo, nell'ordine in cui compaiono.
export function estraiCampi(testo) {
  const out = [];
  const re = /«([^»]*)»/g;
  let m, i = 0;
  while ((m = re.exec(testo)) !== null) out.push({ key: `f${i++}`, label: m[1] });
  return out;
}

// Sostituisce i «...» con i valori forniti (fallback: il placeholder stesso).
export function compilaTesto(testo, valori = {}) {
  let i = 0;
  return testo.replace(/«([^»]*)»/g, (_, label) => {
    const v = valori[`f${i++}`];
    return v !== undefined && String(v).trim() !== "" ? String(v).trim() : label;
  });
}

// Testo di una voce nel documento di una singola offerta: se nella
// compilazione l'utente ha riscritto la voce (vc.testoLibero) usa quel testo,
// altrimenti il testo standard del template con i campi «…» compilati.
// Il template dello studio resta invariato: la modifica vale solo per l'offerta.
export function testoVoce(v, vc) {
  const t = vc?.testoLibero;
  if (typeof t === "string" && t.trim()) return t;
  return compilaTesto(v?.testo || "", vc?.campi);
}

// Vero se la voce ha un testo riscritto per questa offerta.
export const voceModificata = (vc) => typeof vc?.testoLibero === "string" && vc.testoLibero.trim() !== "";

// Spezza un testo in segmenti { text, bold } interpretando **…**
export function segmentaGrassetto(testo) {
  const parts = String(testo).split(/\*\*/);
  return parts
    .map((text, i) => ({ text, bold: i % 2 === 1 }))
    .filter(p => p.text !== "");
}

// ── Sezione opzionale di inquadramento ───────────────────────────────────────
export const INQUADRAMENTO = {
  id: "inquadramento",
  titolo: "INQUADRAMENTO DEL PROGETTO",
  testo:
    "Il progetto prevede la ristrutturazione di «descrizione locali» situati in «indirizzo» a Milano. " +
    "Gli spazi sono composti da «composizione» per un totale di circa «__» mq. " +
    "Il progetto prevede «tipo di attività / intervento». Secondo la nostra stima preliminare la durata " +
    "stimata del cantiere è di «__» settimane, per un importo delle opere stimato di € «______».",
};

// ── Sezioni prestazione (lettere A, B, C… assegnate automaticamente) ─────────
// modoPrezzo: "forfait" → un solo importo per la sezione
//             "voci"    → ogni voce ha il suo importo, il totale è la somma
export const SEZIONI = [
  {
    id: "progettazione",
    titolo: "PROGETTAZIONE ARCHITETTONICA",
    titoloTabella: "PROGETTAZIONE ARCHITETTONICA",
    modoPrezzo: "forfait",
    gruppi: [
      {
        label: "FASE 1",
        voci: [
          { id: "pa1", testo: "Studio di fattibilità progettuale attraverso l'acquisizione della documentazione fornita dalla Committente e analisi della documentazione raccolta;" },
          { id: "pa2", testo: "Rilievo geometrico e restituzione grafica dell'unità immobiliare restituito in planimetrie, prospetti e sezioni;" },
          { id: "pa3", testo: "Verifica della normativa vigente, P.G.T., Regolamento Edilizio, N.T.A., regolamenti di igiene;" },
          { id: "pa4", testo: "Consegna di progetto preliminare architettonico (schema layout distributivo) e mood board materico;" },
          { id: "pa5", testo: "Riunione tecnica progettuale con la Committente per approvazione layout di progetto." },
        ],
      },
      {
        label: "FASE 2",
        voci: [
          { id: "pa6", testo: "Redazione del progetto architettonico definitivo restituito in pianta, prospetto, sezione, modellazione 3D e realizzazione di rendering in numero e formato adeguato alla definitiva approvazione del Committente;" },
          { id: "pa7", testo: "Scelta dei materiali e delle finiture in coordinamento con la Committente;" },
          { id: "pa8", testo: "Coordinamento alla progettazione delle strutture e dell'impianto elettrico, termico e idrosanitario;" },
          { id: "pa9", testo: "Redazione di progetto definitivo della disposizione degli arredi interni e degli allestimenti;" },
          { id: "pa10", testo: "Redazione di progetto architettonico elettrico (planimetrie e prospetti);" },
          { id: "pa11", testo: "Redazione di progetto architettonico idrico sanitario (planimetrie e prospetti);" },
          { id: "pa12", testo: "Redazione di progetto architettonico degli impianti di riscaldamento e raffrescamento (planimetrie e prospetti)." },
        ],
      },
    ],
  },
  {
    id: "urbanistiche",
    titolo: "PRATICHE URBANISTICHE CATASTALI",
    titoloTabella: "PRATICHE URBANISTICHE CATASTALI",
    modoPrezzo: "voci",
    gruppi: [
      {
        label: null,
        voci: [
          { id: "pu0", testo: "Acquisizione della documentazione, verifica completezza documentazione in relazione alle esigenze del Committente, analisi ambiti normativi di attuazione dell'intervento, pianificazione lavoro, incontri e sopralluoghi con uffici di competenza.", prezzo: false },
          { id: "pu1", testo: "Redazione e presentazione della pratica edilizia per l'ottenimento del titolo edilizio ad eseguire i lavori, a discrezione del professionista con CILA ai sensi dell'art. 6bis, d.P.R. 6 giugno 2001, n. 380.", prezzo: true },
          { id: "pu2", testo: "Redazione e presentazione della pratica edilizia con SCIA ai sensi dell'art. 22, d.P.R. 380/2001. Comunicazione di fine lavori e successiva presentazione della Segnalazione Certificata di Agibilità ai sensi dell'art. 24, d.P.R. 380/2001.", prezzo: true },
          { id: "pu3", testo: "Redazione e presentazione della pratica edilizia con SCIA alternativa al P.d.C. ai sensi dell'art. 23, d.P.R. 380/2001, e successiva Segnalazione Certificata di Agibilità ai sensi dell'art. 24.", prezzo: true },
          { id: "pu4", testo: "Redazione e presentazione della pratica edilizia in variante alla SCIA PG «___» del «gg/mm/aaaa», a discrezione del professionista ai sensi del d.P.R. 380/2001.", prezzo: true },
          { id: "pu5", testo: "Redazione e presentazione di n° «_» aggiornamento catastale, nuovo Docfa e planimetria «[ridisegno Elaborato Planimetrico parti comuni]», invio telematico con firma digitale forte agli uffici di competenza dell'Agenzia del Territorio.", prezzo: true, prezzoLabel: "Cad. €" },
        ],
      },
    ],
  },
  {
    id: "commerciali",
    titolo: "PRATICHE COMMERCIALI SANITARIE",
    titoloTabella: "PRATICHE COMMERCIALI SANITARIE",
    modoPrezzo: "voci",
    gruppi: [
      {
        label: null,
        voci: [
          { id: "pc1", testo: "Sopralluoghi, redazione di planimetria asseverata, redazione ed invio telematico di n° 1 SCIA Commerciale attività di vendita con firma digitale forte. Assistenza post-presentazione in caso di sopralluoghi con eventuali integrazioni. Apertura unità locale presso la Camera di Commercio.", prezzo: true },
          { id: "pc2", testo: "Redazione ed invio telematico di n° 1 SCIA Commerciale per attività di somministrazione (per modifiche strutturali e acustiche) con firma digitale forte. Assistenza post-presentazione con eventuali integrazioni. Apertura unità locale presso la Camera di Commercio.", prezzo: true },
          { id: "pc3", testo: "Redazione ed invio telematico di n° «_» SCIA Commerciale per subentro in attività di somministrazione. Nuova dichiarazione TARI. Presentazione telematica con firma digitale forte. Assistenza post-presentazione con eventuali integrazioni.", prezzo: true, prezzoLabel: "Cad. €" },
          { id: "pc4", testo: "Redazione ed invio telematico di SCIA per cambio requisiti acustici, con firma digitale forte.", prezzo: true },
          { id: "pc5", testo: "Rilievi metrici e fotografici, acquisizione documentazione specifica, redazione e presentazione di procedura / SCIA per esposizione insegne e mezzi pubblicitari (ed eventuale cessazione dei precedenti mezzi pubblicitari).", prezzo: true },
          { id: "pc6", testo: "Redazione e presentazione di richiesta di autorizzazione / modifica / voltura occupazione suolo pubblico (OSAP).", prezzo: true },
        ],
      },
    ],
  },
  {
    id: "project_management",
    titolo: "PROJECT MANAGEMENT",
    titoloTabella: "PROJECT MANAGEMENT",
    modoPrezzo: "forfait",
    conDescrizione: true,
    gruppi: [
      {
        label: null,
        voci: [
          { id: "pm1", testo: "Affidamento incarico project manager alla figura dell'arch. Matteo Citelli (iscrizione ordine degli architetti, pianificatori, paesaggisti e conservatori n° 23405);" },
          { id: "pm2", testo: "Organizzazione delle fasi del progetto;" },
          { id: "pm3", testo: "Redazione di computo metrico per la preventivazione e la definizione delle imprese incaricate per OPERE EDILI, IMPIANTISTICHE, ALLESTIMENTI, ARREDI;" },
          { id: "pm4", testo: "Assistenza alla gestione capitolati, contratti d'appalto e documentazione delle imprese in coordinamento con la Committenza per OPERE EDILI, IMPIANTISTICHE, ALLESTIMENTI, ARREDI;" },
          { id: "pm5", testo: "Redazione e aggiornamento di cronoprogramma delle opere in coordinamento con le imprese appaltatrici;" },
          { id: "pm6", testo: "Redazione di fascicolo di progetto, completo degli elaborati grafici e delle indicazioni per il corretto sviluppo delle lavorazioni edili, impiantistiche e di arredo;" },
          { id: "pm7", testo: "Coordinamento effettuato tramite riunioni in presenza e/o online con progettisti impianti, fornitori, locatari e tecnici terzi e Committenza, con cadenza prevista settimanale." },
        ],
      },
    ],
  },
  {
    id: "direzione_lavori",
    titolo: "DIREZIONE LAVORI",
    titoloTabella: "DIREZIONE LAVORI",
    modoPrezzo: "forfait",
    conDescrizione: true,
    gruppi: [
      {
        label: null,
        voci: [
          { id: "dl1", testo: "Assunzione responsabilità direttore lavori identificato nella figura dell'arch. Matteo Citelli (iscrizione ordine degli architetti, pianificatori, paesaggisti e conservatori n° 23405);" },
          { id: "dl2", testo: "Coordinamento con i tecnici incaricati e imprese esecutrici in cantiere (previsionale n° «_» visite in cantiere per una durata dei lavori prevista di «_» settimane);" },
          { id: "dl3", testo: "Assistenza ai lavori edili per verificare la corretta esecuzione nel rispetto della pratica edilizia e del progetto architettonico;" },
          { id: "dl4", testo: "Assistenza ai lavori di allestimento in cantiere e presso i laboratori incaricati all'esecuzione delle opere;" },
          { id: "dl5", testo: "Redazione verbali di sopralluogo in cantiere settimanali;" },
          { id: "dl6", testo: "Supervisione per lavori impiantistici con elaborati grafici forniti da terzi." },
        ],
      },
    ],
  },
  {
    id: "sicurezza",
    titolo: "COORDINATORE DELLA SICUREZZA",
    titoloTabella: "COORDINATORE DELLA SICUREZZA",
    modoPrezzo: "forfait",
    gruppi: [
      {
        label: null,
        voci: [
          { id: "cs1", testo: "Assunzione responsabilità Coordinatore della Sicurezza D.lgs. 81/08 da parte del Geometra Sandro Gusella (iscrizione albo dei Geometri e dei Geometri laureati di Padova n° 3347);" },
          { id: "cs2", testo: "Redazione del PSC per la fase preliminare di progettazione;" },
          { id: "cs3", testo: "Invio notifica preliminare del cantiere agli Enti territorialmente competenti previa delega del Committente;" },
          { id: "cs4", testo: "Riunione di coordinamento alla presenza della Committenza, dell'Impresa Affidataria e Sub affidatarie e del Direttore Lavori, redazione verbale da inviare ai soggetti partecipanti;" },
          { id: "cs5", testo: "Redazione e aggiornamento PSC e TAVOLE LAYOUT;" },
          { id: "cs6", testo: "Analisi e verifica accettazione dei POS delle imprese coinvolte;" },
          { id: "cs7", testo: "Verifica idoneità tecnico professionale delle maestranze operanti in cantiere allo scopo di autorizzarne l'ingresso nello stesso;" },
          { id: "cs8", testo: "Sopralluoghi (n. 1 alla settimana o più se ritenuto necessario) e redazione verbali degli interventi in corso d'opera;" },
          { id: "cs9", testo: "Verbale Fine Lavori." },
        ],
      },
    ],
  },
  {
    id: "responsabile_lavori",
    titolo: "RESPONSABILE DEI LAVORI",
    titoloTabella: "RESPONSABILE DEI LAVORI",
    modoPrezzo: "forfait",
    gruppi: [
      {
        label: null,
        voci: [
          { id: "rl1", testo: "Assunzione ruolo Responsabile dei Lavori D.lgs. 81/08 da parte del Geometra Sandro Gusella (iscrizione albo dei Geometri e dei Geometri laureati di Padova n° 3347);" },
          { id: "rl2", testo: "Redazione ed invio della Notifica Preliminare su portale On Line GeCa Cantieri Regione Lombardia;" },
          { id: "rl3", testo: "Verifica documentale attinente alle imprese o lavoratori autonomi selezionati;" },
          { id: "rl4", testo: "Redazione della Check-List di verifica e nulla Osta all'ingresso in cantiere." },
        ],
      },
    ],
  },
  {
    id: "strutture",
    titolo: "PROGETTAZIONE E DIREZIONE LAVORI OPERE STRUTTURALI",
    titoloTabella: "PROGETTAZIONE E D.L. OPERE STRUTTURALI",
    modoPrezzo: "forfait",
    gruppi: [
      {
        label: null,
        voci: [
          { id: "st1", testo: "Sopralluogo per assaggi e verifiche stato di fatto delle strutture;" },
          { id: "st2", testo: "Incarico di ingegnere strutturale affidato all'ing. Diego Riboni (iscrizione albo degli ingegneri di Como n° 2123);" },
          { id: "st3", testo: "Redazione di pratica strutturale 'allegato F' da depositare in allegato alla SCIA edilizia;" },
          { id: "st4", testo: "Verifiche di esecuzione con rilascio di dichiarazione di regolare esecuzione delle opere strutturali da allegare alla fine lavori di SCIA edilizia;" },
          { id: "st5", testo: "Progetto opere strutturali;" },
          { id: "st6", testo: "Deposito sismico completo su portale strutture del Comune di Milano;" },
          { id: "st7", testo: "Direzione lavori strutture;" },
          { id: "st8", testo: "Raccolta documenti sui materiali impiegati;" },
          { id: "st9", testo: "Deposito relazione a struttura ultimata;" },
          { id: "st10", testo: "Collaudo statico finale." },
        ],
      },
    ],
  },
];

// ── Blocchi di testo fisso di coda ───────────────────────────────────────────
// Ognuno è attivabile/disattivabile dal pannello.
export const BLOCCHI_FISSI = [
  {
    id: "tariffe",
    titolo: "TARIFFE PROFESSIONALI",
    paragrafi: [
      `Per tutte le attività richieste, non descritte nella precedente offerta e non stimate con costo forfettario, lo ${STUDIO_NOME} si riserva il diritto di esporre i seguenti costi orari previa la comunicazione al Committente:`,
    ],
    elenco: [
      "Partner / senior architect: 200,00 € / h (duecento/00) esclusi oneri fiscali e contributi integrativi;",
      "Collaboratore / junior architect: 100,00 € / h (cento/00) esclusi oneri fiscali e contributi integrativi.",
    ],
  },
  {
    id: "esclusioni",
    titolo: "ESCLUSIONI",
    paragrafi: [
      "Sono da considerarsi escluse dalla presente offerta i seguenti costi da versare al momento della richiesta agli enti interessati:",
    ],
    elenco: [
      "marche da bollo;",
      "diritti di segreteria comunale;",
      "oneri comunali;",
      "diritti catastali;",
      "presentazioni di varianti di progetto;",
      "costi di trasferta quali vitto, alloggio, trasporto e spese accessorie, che verranno accordati preventivamente con il Committente;",
      "tutto quanto non esplicitamente citato nella seguente offerta.",
    ],
  },
  {
    id: "diritti_autore",
    titolo: "DIRITTI D'AUTORE",
    paragrafi: [
      `La proprietà intellettuale ed i relativi diritti d'autore del progetto e di quanto altro rappresenta oggetto del presente contratto sono riservati allo ${STUDIO_NOME}, malgrado l'avvenuto pagamento del relativo compenso da parte del committente, a norma degli artt. 2575, 2576, 2577, 2578 del Codice civile, della legge 633/41 "protezione dei diritti d'autore e di altri diritti connessi al suo esercizio" e successive modifiche ed integrazioni.`,
      `Lo ${STUDIO_NOME} ha diritto di pubblicare tipi e fotografie dell'opera di cui è autore; il committente, per sé, eredi ed aventi causa, rilascia fin da ora il proprio consenso alla pubblicazione, rinunciando ad ogni corrispettivo e/o indennità, fermo restando in ogni caso il dovere dello ${STUDIO_NOME} di garantire al committente l'assoluta riservatezza dei dati relativi alla proprietà e alla ubicazione dell'intervento, che non saranno in alcun modo resi noti, fatta salva esplicita autorizzazione del committente.`,
      `Il committente che intendesse rendere pubblica l'opera progettata dall'architetto è tenuto a citare lo ${STUDIO_NOME}, salvo diversa disposizione dello stesso.`,
    ],
    elenco: [],
  },
  {
    id: "privacy",
    titolo: "PRIVACY",
    paragrafi: [
      `Ai sensi e per gli effetti dell'art. 13 del D.lgs. n. 196/2003 (Codice in materia di protezione dei dati personali), lo ${STUDIO_NOME} informa il Committente che il trattamento dei dati che Lo riguardano sarà improntato ai principi di correttezza, liceità e trasparenza e di tutela della Sua riservatezza e dei suoi diritti.`,
      "Il Professionista dichiara inoltre di essere stato informato dei soggetti, delle modalità e finalità di trattamento dei propri dati da parte del Committente e di essere a conoscenza dei diritti di cui all'art. 7 del medesimo D.lgs.",
      `Con la sottoscrizione del presente contratto, lo ${STUDIO_NOME} esprime il consenso affinché il Committente raccolga, conservi, utilizzi i dati di cui verrà in possesso ai fini contabili e fiscali connessi con l'adempimento del presente contratto.`,
      "Autorizza altresì il Committente a trasmettere tali dati a terzi qualificati, per adempimenti di legge e contrattuali.",
      `Lo ${STUDIO_NOME} si riserva di demandare, in funzione di supporto alla normale attività di elaborazione, lo svolgimento di particolari e/o specifiche operazioni a soggetti esterni che acquisiranno e/o elaboreranno dati esclusivamente per le finalità connesse alla costituzione, gestione ed esecuzione dei lavori di cui all'incarico conferito.`,
    ],
    elenco: [],
  },
  {
    id: "riservatezza",
    titolo: "RISERVATEZZA",
    paragrafi: [
      `Lo ${STUDIO_NOME} si impegna ad osservare, e a fare osservare ai suoi dipendenti e collaboratori, il massimo segreto su tutti i dati forniti dal Committente.`,
      `Lo ${STUDIO_NOME}, in particolare, dovrà mantenere la segretezza relativamente a disegni, specifiche e qualunque altro documento consegnatogli per l'esecuzione dei Servizi; tutta la documentazione fornita sarà conservata con riservatezza ed al termine dei Servizi sarà restituita al Committente.`,
      "Tutta la documentazione e le informazioni tecniche e commerciali fornite dal Committente dovranno essere considerate di carattere strettamente riservato.",
      "Esse non potranno quindi essere utilizzate per scopi diversi da quelli per i quali sono state fornite, salvo diversa esplicita autorizzazione scritta da parte del Committente a terzi per l'esecuzione del presente Contratto.",
    ],
    elenco: [],
  },
  {
    id: "scadenza",
    titolo: "TERMINI DI SCADENZA",
    paragrafi: [
      "La seguente offerta ha una validità di 60 giorni dalla data di emissione della presente comunicazione. Passata tale scadenza, l'offerta perderà la sua validità e potrà essere soggetta a riformulazione.",
    ],
    elenco: [],
  },
  {
    id: "assicurazione",
    titolo: "ASSICURAZIONE PROFESSIONALE",
    paragrafi: [
      `Sotto la propria responsabilità lo ${STUDIO_NOME} dichiara di essere in possesso della polizza assicurativa professionale con la compagnia Generali Italia Spa, numero polizza 430030781, massimale di euro 1.500.000,00.`,
    ],
    elenco: [],
  },
];

// ── Modalità di pagamento ────────────────────────────────────────────────────
// Rate di default dell'Opzione C (pagamento a stato avanzamento). Percentuali e
// descrizioni sono modificabili dal pannello e, all'accettazione dell'offerta,
// generano la suddivisione pagamenti (rate) della commessa.
export const RATE_C_DEFAULT = [
  { percentuale: 30, descrizione: "accettazione offerta" },
  { percentuale: 40, descrizione: "inizio lavori" },
  { percentuale: 30, descrizione: "presentazione SCIA commerciale e comunicazione fine lavori" },
];

// Costruisce il testo dell'Opzione C dalle rate: "30% accettazione offerta; …".
export function testoRateC(rate) {
  const list = Array.isArray(rate) && rate.length ? rate : RATE_C_DEFAULT;
  return list
    .map(r => `${Number(r.percentuale) || 0}% ${(r.descrizione || "").trim()}`.trim())
    .join("; ") + ".";
}

// Rate dell'Opzione C come righe separate, una per rata: ["30% accettazione", …].
// Usato dai generatori per andare a capo su ogni rata quando ci sono più opzioni.
export function righeRateC(rate) {
  const list = Array.isArray(rate) && rate.length ? rate : RATE_C_DEFAULT;
  return list.map(r => `${Number(r.percentuale) || 0}% ${(r.descrizione || "").trim()}`.trim());
}

// Opzione D (pagamento a importi fissi): importi in euro scelti nella singola
// offerta, senza percentuali. Nel documento il testo dell'opzione (modificabile
// come A/B) è seguito da una riga per importo: "€ 5.000,00 accettazione offerta".
export const RATE_D_DEFAULT = [
  { importo: "", descrizione: "accettazione offerta" },
  { importo: "", descrizione: "fine lavori" },
];

// Importo it-IT deterministico ("€ 18.400,00"), come euroSimbolo in offertaModel.
const _euroD = (v) => {
  const n = Number(v) || 0;
  const [intero, dec] = Math.abs(n).toFixed(2).split(".");
  return `€ ${n < 0 ? "-" : ""}${intero.replace(/\B(?=(\d{3})+(?!\d))/g, ".")},${dec}`;
};

// Converte quanto scritto nel campo importo ("5.000", "5000,50", 5000) in numero.
export function numeroImporto(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  let t = String(v ?? "").replace(/[€\s]/g, "");
  if (!t) return 0;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) ? n : 0;
}

// Importi dell'Opzione D validi (> 0), con importo numerico.
export function importiD(rate) {
  return (Array.isArray(rate) ? rate : [])
    .map(r => ({ importo: numeroImporto(r?.importo), descrizione: (r?.descrizione || "").trim() }))
    .filter(r => r.importo > 0);
}

// Righe dell'Opzione D per Word/PDF: ["€ 5.000,00 accettazione offerta", …].
export function righeRateD(rate) {
  return importiD(rate).map(r => `${_euroD(r.importo)} ${r.descrizione}`.trim());
}

export const MODALITA_PAGAMENTO = [
  { id: "A", testo: "SALDO alla presentazione." },
  { id: "B", testo: "Saldo all'accettazione dell'offerta." },
  { id: "C", testo: testoRateC(RATE_C_DEFAULT), rate: true },
  { id: "D", testo: "Pagamento a importi fissi:", importi: true },
];

// Righe di un'opzione nel documento (Word/PDF): C → una per rata; D → testo
// dell'opzione (se non vuoto) seguito da una riga per importo; A/B → il testo.
export function righeOpzionePagamento(o, pagamento) {
  if (o.rate) return righeRateC(pagamento?.rateC);
  if (o.importi) {
    const t = pagamento?.testi?.[o.id];
    const testo = typeof t === "string" ? t.trim() : o.testo;
    return [...(testo ? [testo] : []), ...righeRateD(pagamento?.rateD)];
  }
  return [testoOpzionePagamento(o, pagamento)];
}

// Testo di un'opzione di pagamento (A/B) nel documento: usa il testo scritto
// nella compilazione dell'offerta (pagamento.testi[id]) se presente, altrimenti
// quello di base del template.
export function testoOpzionePagamento(o, pagamento) {
  const t = pagamento?.testi?.[o.id];
  return (typeof t === "string" && t.trim()) ? t : o.testo;
}

// Legge le rate scritte a mano nel testo di un'opzione di pagamento, una per
// riga (o separate da ";"): "50% accettazione offerta" → { percentuale: 50,
// descrizione: "accettazione offerta" }. Le righe senza "%" vengono ignorate.
export function rateDaTesto(testo) {
  if (typeof testo !== "string") return [];
  const out = [];
  for (const riga of testo.split(/\r?\n|;/)) {
    const m = riga.trim().match(/^[-•*\s]*(\d+(?:[.,]\d+)?)\s*%\s*[-–—:]?\s*(.*)$/);
    if (!m) continue;
    const percentuale = Number(m[1].replace(",", "."));
    if (!(percentuale > 0)) continue;
    const descrizione = m[2].trim().replace(/[.;,]+$/, "").trim();
    out.push({ percentuale, descrizione });
  }
  return out;
}

// Rate della commessa dalla modalità di pagamento del documento:
//  - Opzione C → una rata per ogni percentuale personalizzata;
//  - Opzione A/B → se nel testo dell'opzione ci sono righe con "%" (es.
//    "50% accettazione offerta"), una rata per riga (con un saldo se la
//    somma non arriva al 100%); altrimenti una rata unica al 100%.
//  - Opzione D → una rata a importo fisso per ogni importo (con un saldo se,
//    passato il totale della commessa, gli importi non lo coprono tutto).
// Ritorna [{ label, percentuale, importo }] (importo null per le rate a
// percentuale, percentuale null per quelle a importo); vuoto se non è scelta
// nessuna opzione.
export function rateCommessaDaPagamento(pagamento, totale) {
  const opz = pagamento?.opzioni || [];
  const maiusc = t => t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
  if (opz.includes("C") && Array.isArray(pagamento?.rateC) && pagamento.rateC.length > 0) {
    return pagamento.rateC.map((r, i) => ({
      label: (r.descrizione || "").trim() || `Rata ${i + 1}`,
      percentuale: Number(r.percentuale) || 0,
      importo: null,
    }));
  }
  if (opz.includes("D")) {
    const imp = importiD(pagamento?.rateD);
    if (imp.length > 0) {
      const rate = imp.map((r, i) => ({ label: maiusc(r.descrizione) || `Rata ${i + 1}`, percentuale: null, importo: Math.round(r.importo * 100) / 100 }));
      const somma = rate.reduce((s, r) => s + r.importo, 0);
      const tot = Number(totale) || 0;
      if (tot > 0 && tot - somma > 0.005) rate.push({ label: "Saldo", percentuale: null, importo: Math.round((tot - somma) * 100) / 100 });
      return rate;
    }
  }
  const id = ["A", "B"].find(x => opz.includes(x));
  if (!id) return [];
  const opzione = MODALITA_PAGAMENTO.find(o => o.id === id);
  const lette = rateDaTesto(testoOpzionePagamento(opzione, pagamento));
  if (lette.length > 0) {
    const rate = lette.map((r, i) => ({ label: maiusc(r.descrizione) || `Rata ${i + 1}`, percentuale: r.percentuale, importo: null }));
    const somma = rate.reduce((s, r) => s + r.percentuale, 0);
    if (somma < 99.995) rate.push({ label: "Saldo", percentuale: Math.round((100 - somma) * 100) / 100, importo: null });
    return rate;
  }
  return [{ label: id === "A" ? "Saldo alla presentazione" : "Saldo all'accettazione", percentuale: 100, importo: null }];
}

export const PAGAMENTO_CHIUSURA = "Pagamenti per rimessa diretta a mezzo di bonifico bancario o assegno bancario.";

// ── Testi di contorno ────────────────────────────────────────────────────────
export const TESTI = {
  copertinaSottotitolo: "Offerta di prestazioni professionali",
  oggetto: "OGGETTO: Offerta di prestazioni professionali.",
  saluti: "In attesa di un vostro cordiale riscontro porgiamo i nostri migliori saluti.",
  strutturaTitolo: "STRUTTURA DELL'OFFERTA",
  compensiTitolo: "COMPENSI E ONERI",
  totaleLabel: "TOTALE PARCELLA",
  pagamentiTitolo: "MODALITÀ E SCADENZE DI PAGAMENTO",
  accettazione: "LE PARTI PER ACCETTAZIONE:",
  accettazioneSx: "Il Committente",
  accettazioneDx: STUDIO_NOME,
  scontoVoce: "sconto per prestazioni affini e contestuali svolte all'interno dello stesso incarico",
  chiusuraNonConvenuto: "Per quanto non espressamente convenuto nella presente offerta sarà predisposto nuovo preventivo per accettazione da parte del Committente.",
};

// Sezioni con descrizione: breve paragrafo SENZA pallino sotto il titolo,
// prima delle voci (solo Project Management e Direzione Lavori). Il testo si
// scrive in Regolazione offerta (offerta_template.sezioni[id].descrizione).
export const descrizioneSuggerita = (titolo) =>
  `Il valore economico della prestazione di seguito descritta e denominata come ${titolo} è calcolata utilizzando i seguenti parametri:\nD.M. Giustizia 17/06/2016, Art. 2233 c.c. e Art. 9, c. 4, D.L. 1/2012`;

// Sconto nel documento: "Sconto per prestazioni affini … (10% + € 500,00)".
export function etichettaSconto(sconto, scontoFisso, euroFmt) {
  const parti = [];
  if (Number(sconto) > 0) parti.push(`${sconto}%`);
  if (Number(scontoFisso) > 0) parti.push(euroFmt(Number(scontoFisso)));
  const t = TESTI.scontoVoce.charAt(0).toUpperCase() + TESTI.scontoVoce.slice(1);
  return parti.length ? `${t} (${parti.join(" + ")})` : t;
}

// Lettera dell'indice: 0 → A, 1 → B, …
export const lettera = (i) => String.fromCharCode(65 + i);

// ─────────────────────────────────────────────────────────────────────────────
// Template risolto per studio: applica gli override salvati in
// studio.offerta_template al default hardcoded qui sopra e ritorna la struttura
// completa usata da modello, pannello e generatori. Gli override contengono solo
// diff/aggiunte, così i default nuovi continuano a propagarsi.
// ─────────────────────────────────────────────────────────────────────────────
const _clone = (x) => JSON.parse(JSON.stringify(x));
const BLOCCHI_IDS_DEFAULT = BLOCCHI_FISSI.map(b => b.id);

export const DEFAULTS_BASE = {
  copertina: true,
  firma: true,
  luogo: "Milano",
  inquadramentoAttivo: false,
  opzioniPagamento: [],
  sezioniAttive: [],
  blocchiAttivi: BLOCCHI_IDS_DEFAULT,
};

// Sezioni create dallo studio in Regolazione offerta (ov.sezioniCustom): partono
// vuote e le loro voci sono vociExtra, come per le sezioni di default.
export function sezioniCustom(ov) {
  const arr = Array.isArray(ov?.sezioniCustom) ? ov.sezioniCustom : [];
  return arr.filter(c => c && c.id).map(c => {
    const titolo = (c.titolo || "").trim() || "NUOVA SEZIONE";
    return { id: c.id, titolo, titoloTabella: titolo, modoPrezzo: c.modoPrezzo === "voci" ? "voci" : "forfait", custom: true, gruppi: [] };
  });
}
export const sezioniBase = (ov) => [...SEZIONI, ...sezioniCustom(ov)];

export function resolveTemplate(studio) {
  const ov = (studio && typeof studio.offerta_template === "object" && studio.offerta_template) || {};
  const ovSez = ov.sezioni || {};
  const ovBloc = ov.blocchi || {};

  // Sezioni: override testo/label + prezzoDefault, filtro voci nascoste, vociExtra in coda
  const SEZ = sezioniBase(ov).map(s => {
    const o = ovSez[s.id] || {};
    const oVoci = o.voci || {};
    let gruppi = s.gruppi.map(g => ({
      label: g.label,
      voci: g.voci
        .filter(v => !oVoci[v.id]?.nascosta)
        .map(v => {
          const vo = oVoci[v.id] || {};
          return {
            ...v,
            testo: (vo.testo != null && vo.testo !== "") ? vo.testo : v.testo,
            // Nome breve solo per l'app (ricerca/etichetta): mai nel PDF/Word.
            nomeApp: (vo.nomeApp != null && vo.nomeApp !== "") ? vo.nomeApp : (v.nomeApp || undefined),
            prezzoLabel: vo.prezzoLabel !== undefined ? (vo.prezzoLabel || undefined) : v.prezzoLabel,
            prezzoDefault: vo.prezzoDefault != null ? vo.prezzoDefault : v.prezzoDefault,
          };
        }),
    }));
    const extra = Array.isArray(o.vociExtra) ? o.vociExtra.filter(v => v && v.id && v.testo) : [];
    if (extra.length > 0) {
      gruppi.push({
        label: null,
        voci: extra.map(v => ({
          id: v.id,
          testo: v.testo,
          nomeApp: v.nomeApp || undefined,
          prezzo: v.prezzo !== false,
          prezzoLabel: v.prezzoLabel || undefined,
          prezzoDefault: v.prezzoDefault != null ? v.prezzoDefault : undefined,
        })),
      });
    }
    // Riordino personalizzato delle voci della sezione (flat).
    const ordine = Array.isArray(o.ordine) ? o.ordine : null;
    if (ordine) {
      const flat = gruppi.flatMap(g => g.voci);
      const byId = Object.fromEntries(flat.map(v => [v.id, v]));
      const ordered = [];
      const added = new Set();
      ordine.forEach(id => { if (byId[id]) { ordered.push(byId[id]); added.add(id); } });
      flat.forEach(v => { if (!added.has(v.id)) ordered.push(v); });
      gruppi = [{ label: null, voci: ordered }];
    }
    const descrizione = s.conDescrizione && typeof o.descrizione === "string" ? o.descrizione.trim() : "";
    return { ...s, prezzoDefault: o.prezzoDefault != null ? o.prezzoDefault : undefined, descrizione, gruppi };
  });

  // Blocchi fissi: override titolo/paragrafi/elenco
  const BLOC = BLOCCHI_FISSI.map(b => {
    const o = ovBloc[b.id] || {};
    return {
      ...b,
      titolo: (o.titolo != null && o.titolo !== "") ? o.titolo : b.titolo,
      paragrafi: Array.isArray(o.paragrafi) ? o.paragrafi : b.paragrafi,
      elenco: Array.isArray(o.elenco) ? o.elenco : b.elenco,
    };
  });

  const INQ = { ...INQUADRAMENTO, testo: (ov.inquadramento?.testo != null && ov.inquadramento.testo !== "") ? ov.inquadramento.testo : INQUADRAMENTO.testo };

  const rateC = Array.isArray(ov.pagamento?.rateCDefault) && ov.pagamento.rateCDefault.length
    ? _clone(ov.pagamento.rateCDefault)
    : _clone(RATE_C_DEFAULT);

  const MOD = MODALITA_PAGAMENTO.map(o => o.rate ? { ...o, testo: testoRateC(rateC) } : { ...o });

  const DEFAULTS = { ...DEFAULTS_BASE, ...(ov.defaults || {}) };
  if (!Array.isArray(DEFAULTS.blocchiAttivi)) DEFAULTS.blocchiAttivi = BLOCCHI_IDS_DEFAULT;
  if (!Array.isArray(DEFAULTS.sezioniAttive)) DEFAULTS.sezioniAttive = [];
  if (!Array.isArray(DEFAULTS.opzioniPagamento)) DEFAULTS.opzioniPagamento = [];

  return { SEZIONI: SEZ, BLOCCHI_FISSI: BLOC, INQUADRAMENTO: INQ, MODALITA_PAGAMENTO: MOD, RATE_C_DEFAULT: rateC, DEFAULTS };
}

// Template di default (nessuno studio) — fallback per le funzioni del modello.
export const DEFAULT_TEMPLATE = resolveTemplate(null);
