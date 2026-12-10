// Test unitari della logica di calcolo del capitolato (funzioni pure, niente rete).
// Lancia con: npm test
import { describe, it, expect, vi } from "vitest";

// capitolatoModel importa ./supabase, che crea il client all'import (e lancia se
// mancano le env). Le funzioni testate sono pure e non usano il client: lo stubbiamo
// così i test non dipendono da env né rete. (vi.mock è hoistato sopra gli import.)
vi.mock("./supabase", () => ({ supabase: {} }));

import {
  fmtNum, parseNum, parseMisura, qtaMisurazione, totaleRiga, totaleRigaEff,
  rigaFromVoce, defaultSommanoLabels, componiGruppi, ALFABETO_IT,
  assistenzaPerc, assistenzaLabel, applicaLayout, spostaVoce, scambiaCodici, prossimoCodice, ordinaLibreria, componiLibreria, codiceDuplicato,
  ordineSezioni, inserisciSezione, rimuoviSezione, spostaSezione, sezioniCustomEffettive, snapshotCapitolato,
  parteSommano, partiMancantiSommano, togliEtichettaSommano, ripristinaEtichettaSommano,
} from "./capitolatoModel";

describe("fmtNum", () => {
  it("formatta in stile italiano a 2 decimali", () => {
    expect(fmtNum(15)).toBe("15,00");
    expect(fmtNum(2.13)).toBe("2,13");
  });
  it("aggiunge il separatore delle migliaia", () => {
    expect(fmtNum(1234.5)).toBe("1.234,50");
    expect(fmtNum(1000000)).toBe("1.000.000,00");
  });
  it("gestisce i negativi e i decimali richiesti", () => {
    expect(fmtNum(-3.5)).toBe("-3,50");
    expect(fmtNum(3, 0)).toBe("3");
  });
  it("ritorna stringa vuota per valori non numerici", () => {
    expect(fmtNum("")).toBe("");
    expect(fmtNum(NaN)).toBe("");
    expect(fmtNum(undefined)).toBe("");
  });
});

describe("parseNum", () => {
  it("accetta la virgola italiana e il punto", () => {
    expect(parseNum("2,13")).toBe(2.13);
    expect(parseNum("2.13")).toBe(2.13);
    expect(parseNum(5)).toBe(5);
  });
  it("ritorna NaN per vuoto/null", () => {
    expect(parseNum("")).toBeNaN();
    expect(parseNum(null)).toBeNaN();
    expect(parseNum(undefined)).toBeNaN();
  });
});

describe("parseMisura (espressioni nei campi misura)", () => {
  it("valuta somme, con o senza '=' e con virgola o punto", () => {
    expect(parseMisura("=3,45+2,4")).toBeCloseTo(5.85);
    expect(parseMisura("3.45+2.4")).toBeCloseTo(5.85);
    expect(parseMisura("=1+2+3+4")).toBe(10);
  });
  it("supporta -, *, / e le parentesi (precedenza corretta)", () => {
    expect(parseMisura("10-2,5")).toBe(7.5);
    expect(parseMisura("2+3*4")).toBe(14);
    expect(parseMisura("(2+3)*4")).toBe(20);
    expect(parseMisura("6/2")).toBe(3);
  });
  it("resta compatibile col numero singolo", () => {
    expect(parseMisura("2,13")).toBe(2.13);
    expect(parseMisura(5)).toBe(5);
    expect(parseMisura("")).toBeNaN();
  });
  it("su input non valido non lancia (ricade su parseNum)", () => {
    expect(parseMisura("ciao")).toBeNaN();
    expect(parseMisura("2++")).toBeNaN();
  });
});

describe("qtaMisurazione con espressioni", () => {
  it("somma nella dimensione: =3,45+2,4 come Lung.", () => {
    expect(qtaMisurazione({ lung: "=3,45+2,4" })).toBeCloseTo(5.85);
  });
  it("moltiplica dimensioni-espressione: (2+1) x 0,5", () => {
    expect(qtaMisurazione({ lung: "2+1", larg: "0,5" })).toBe(1.5);
  });
  it("espressione nella quantità manuale", () => {
    expect(qtaMisurazione({ qta: "=10+5" })).toBe(15);
  });
});

describe("assistenzaPerc / assistenzaLabel (% per impianto)", () => {
  it("legge la % del singolo impianto da percs", () => {
    const a = { basi: ["F", "G"], percs: { F: 10, G: 5 } };
    expect(assistenzaPerc(a, "F")).toBe(10);
    expect(assistenzaPerc(a, "G")).toBe(5);
  });
  it("ricade sul vecchio perc unico (retrocompatibile)", () => {
    const a = { basi: ["F", "G"], perc: 8 };
    expect(assistenzaPerc(a, "F")).toBe(8);
    expect(assistenzaPerc(a, "G")).toBe(8);
  });
  it("% vuota quando non impostata", () => {
    expect(assistenzaPerc({ basi: ["F"], percs: {} }, "F")).toBe("");
    expect(assistenzaPerc({ basi: ["F"], percs: { F: "" } }, "F")).toBe("");
  });
  it("l'etichetta mostra la % di ciascun impianto", () => {
    const a = { basi: ["F", "G"], percs: { F: 10, G: 5 } };
    expect(assistenzaLabel(a)).toBe("Assistenza muraria — Impianto elettrico 10%, Impianto meccanico 5%");
  });
});

describe("qtaMisurazione", () => {
  it("moltiplica le dimensioni compilate (Lung x Larg x H)", () => {
    expect(qtaMisurazione({ lung: "2", larg: "3", hpeso: "" })).toBe(6);
    expect(qtaMisurazione({ lung: "2", larg: "3", hpeso: "4" })).toBe(24);
  });
  it("accetta la virgola italiana nelle dimensioni", () => {
    expect(qtaMisurazione({ lung: "2,5", larg: "2", hpeso: "" })).toBe(5);
  });
  it("usa la quantità manuale se non ci sono dimensioni", () => {
    expect(qtaMisurazione({ qta: "4" })).toBe(4);
    expect(qtaMisurazione({ qta: "2,5" })).toBe(2.5);
  });
  it("ritorna 0 se non c'è nulla di valido", () => {
    expect(qtaMisurazione({})).toBe(0);
    expect(qtaMisurazione({ qta: "" })).toBe(0);
  });
});

describe("totaleRiga / totaleRigaEff", () => {
  const riga = { misurazioni: [{ lung: "1", larg: "2,5" }, { qta: "6" }] };
  it("somma le quantità di tutte le misurazioni", () => {
    expect(totaleRiga(riga)).toBe(8.5);
  });
  it("una voce 'a corpo' vale sempre almeno 1", () => {
    expect(totaleRigaEff({ unita: "a corpo", misurazioni: [] })).toBe(1);
    expect(totaleRigaEff({ unita: "A CORPO", misurazioni: [{ qta: "" }] })).toBe(1);
  });
  it("una voce 'a corpo' con misure reali usa il totale calcolato", () => {
    expect(totaleRigaEff({ unita: "a corpo", misurazioni: [{ qta: "3" }] })).toBe(3);
  });
  it("una voce non 'a corpo' resta 0 se vuota", () => {
    expect(totaleRigaEff({ unita: "mq", misurazioni: [] })).toBe(0);
  });
});

describe("rigaFromVoce", () => {
  it("prefilla qta=1 per le voci 'a corpo'", () => {
    const r = rigaFromVoce({ id: "v1", unita: "a corpo", categoria_code: "A" });
    expect(r.misurazioni[0].qta).toBe("1");
    expect(totaleRigaEff(r)).toBe(1);
  });
  it("non prefilla la qta per le altre unità", () => {
    const r = rigaFromVoce({ id: "v2", unita: "mq", categoria_code: "B" });
    expect(r.misurazioni[0].qta).toBe("");
  });
});

describe("defaultSommanoLabels", () => {
  it("voce singola: una sola etichetta SOMMANO", () => {
    expect(defaultSommanoLabels("mq", "singolo")).toEqual(["SOMMANO mq"]);
  });
  it("fornitura+posa: due etichette", () => {
    expect(defaultSommanoLabels("cad", "fornitura_posa"))
      .toEqual(["FORNITURA - sommano cad", "POSA - sommano cad"]);
  });
});

describe("componiGruppi (re-letterazione)", () => {
  it("riassegna le lettere in sequenza saltando le categorie mancanti", () => {
    // Uso categorie non contigue: A e C -> devono diventare A e B.
    const righe = [
      { categoria_code: "A", titolo: "x" },
      { categoria_code: "C", titolo: "y" },
      { categoria_code: "C", titolo: "z" },
    ];
    const g = componiGruppi(righe);
    expect(g.map((x) => x.code)).toEqual(["A", "B"]);
    expect(g[0].items[0]._code).toBe("A01");
    expect(g[1].items[0]._code).toBe("B01");
    expect(g[1].items[1]._code).toBe("B02");
  });
  it("conserva la categoria di origine", () => {
    const g = componiGruppi([{ categoria_code: "C", titolo: "y" }]);
    expect(g[0].originalCode).toBe("C");
    expect(g[0].code).toBe("A"); // prima categoria usata -> lettera A
  });
});

describe("macrovoci personalizzate", () => {
  const righe = [
    { categoria_code: "A", titolo: "a" },
    { categoria_code: "C", titolo: "c" },
    { categoria_code: "X-GIA", categoria_nome: "Giardino", titolo: "g" },
  ];
  it("in fondo prende la lettera successiva", () => {
    const g = componiGruppi(righe, [{ code: "X-GIA", nome: "Giardino", dopo: null }]);
    expect(g.map((x) => x.titoloPagina)).toEqual(["A) OPERE PROVVISIONALI", "B) OPERE DI COSTRUZIONE", "C) GIARDINO"]);
    expect(g[2].items[0]._code).toBe("C01");
    expect(g[2].custom).toBe(true);
  });
  it("in mezzo rinumera le sezioni che seguono", () => {
    const g = componiGruppi(righe, [{ code: "X-GIA", nome: "Giardino", dopo: "A" }]);
    expect(g.map((x) => x.code + ":" + x.originalCode)).toEqual(["A:A", "B:X-GIA", "C:C"]);
    expect(g[2].items[0]._code).toBe("C01");
  });
  it("all'inizio diventa A", () => {
    const g = componiGruppi(righe, [{ code: "X-GIA", nome: "Giardino", dopo: "" }]);
    expect(g[0].originalCode).toBe("X-GIA");
    expect(g[0].code).toBe("A");
  });
  it("vuota compare solo nell'editor", () => {
    const sez = [{ code: "X-NEW", nome: "Nuova", dopo: null }];
    expect(componiGruppi(righe.slice(0, 2), sez).length).toBe(2);
    expect(componiGruppi(righe.slice(0, 2), sez, { includiVuote: true }).map((x) => x.code)).toEqual(["A", "B", "C"]);
  });
  it("righe con macrovoce non salvata non spariscono (in fondo col loro nome)", () => {
    const eff = sezioniCustomEffettive([], righe);
    expect(eff).toEqual([{ code: "X-GIA", nome: "Giardino", dopo: null }]);
    expect(componiGruppi(righe).at(-1).titoloPagina).toBe("C) GIARDINO");
  });
  it("inserire sulla stessa posizione mette la nuova subito dopo l'ancora", () => {
    let s = inserisciSezione([], { code: "X-1", nome: "uno", dopo: "A" });
    s = inserisciSezione(s, { code: "X-2", nome: "due", dopo: "A" });
    const o = ordineSezioni(s);
    expect(o.slice(0, 4)).toEqual(["A", "X-2", "X-1", "B"]);
  });
  it("spostare e rimuovere riagganciano le altre", () => {
    let s = inserisciSezione([], { code: "X-1", nome: "uno", dopo: "A" });
    s = inserisciSezione(s, { code: "X-2", nome: "due", dopo: "X-1" });
    expect(ordineSezioni(s).slice(0, 4)).toEqual(["A", "X-1", "X-2", "B"]);
    const r = rimuoviSezione(s, "X-1");
    expect(ordineSezioni(r).slice(0, 3)).toEqual(["A", "X-2", "B"]);
    const m = spostaSezione(s, "X-1", null);
    expect(ordineSezioni(m).slice(0, 3)).toEqual(["A", "X-2", "B"]);
    expect(ordineSezioni(m).at(-1)).toBe("X-1");
  });
  it("lo snapshot non cambia per i capitolati senza macrovoci", () => {
    expect(snapshotCapitolato({ nome: "x", sezioni_custom: [] }, [])).not.toHaveProperty("sezioni_custom");
    expect(snapshotCapitolato({ nome: "x", sezioni_custom: [{ code: "X-1" }] }, []).sezioni_custom).toHaveLength(1);
  });
});

describe("ALFABETO_IT", () => {
  it("salta J, K, W, X, Y", () => {
    expect(ALFABETO_IT.includes("J")).toBe(false);
    expect(ALFABETO_IT.includes("K")).toBe(false);
    expect(ALFABETO_IT.join("")).toBe("ABCDEFGHILMNOPQRSTUVZ");
  });
});

describe("disposizione libreria (riordino e spostamento tra sezioni)", () => {
  const v = (id, cat, ordine, extra = {}) => ({ id, categoria_code: cat, categoria_nome: cat, codice: id, ordine, _layoutKey: `k:${cat}||${id}`, ...extra });
  const base = [v("A01", "A", 1), v("A02", "A", 2), v("A03", "A", 3), v("B01", "B", 1), v("B02", "B", 2)];
  const ids = (l, cat) => l.filter((x) => x.categoria_code === cat).map((x) => x.id);

  it("senza layout lascia l'ordine base", () => {
    expect(applicaLayout(base, []).map((x) => x.id)).toEqual(["A01", "A02", "A03", "B01", "B02"]);
  });
  it("applica la sezione del layout (l'ordine segue il codice) conservando gli originali in _orig", () => {
    const out = applicaLayout(base, [{ voce_key: "k:A||A01", categoria_code: "C", ordine: 0 }, { voce_key: "k:A||A03", categoria_code: "A", ordine: -1 }]);
    expect(ids(out, "A")).toEqual(["A02", "A03"]);
    const a01 = out.find((x) => x.id === "A01");
    expect(a01.categoria_code).toBe("C");
    expect(a01.categoria_nome).toBe("Costruzioni");
    expect(a01._orig).toEqual({ categoria_code: "A", categoria_nome: "A", ordine: 1 });
  });
  it("ordina per codice in ordine naturale, anche dopo una modifica", () => {
    const l = [v("G10", "G", 0), v("G02", "G", 5), v("G1", "G", 9), { ...v("X", "G", 0), codice: "G03" }];
    expect(ordinaLibreria(l).map((x) => x.codice)).toEqual(["G1", "G02", "G03", "G10"]);
  });
  it("prossimoCodice dà il primo numero libero della sezione", () => {
    expect(prossimoCodice(base, "A")).toBe("A04");
    expect(prossimoCodice(base, "G")).toBe("G01");
    expect(prossimoCodice([...base, { ...v("p", "A", 0), codice: "PERS-X1" }, v("A12", "A", 0)], "A")).toBe("A13");
  });
  it("↑↓ scambiano il codice con la voce vicina", () => {
    const [a, b] = scambiaCodici(base, "A03", -1);
    expect([a.id, a.codice]).toEqual(["A03", "A02"]);
    expect([b.id, b.codice]).toEqual(["A02", "A03"]);
    expect(scambiaCodici(base, "A01", -1)).toBeNull();
    expect(scambiaCodici(base, "B02", 1)).toBeNull();
  });
  it("sposta in fondo a un'altra sezione col primo codice libero", () => {
    const res = spostaVoce(base, "A02", { cat: "B" });
    expect(ids(res.voci, "A")).toEqual(["A01", "A03"]);
    expect(ids(res.voci, "B")).toEqual(["B01", "B02", "A02"]);
    expect(res.voce.codice).toBe("B03");
    expect(res.voce._orig.categoria_code).toBe("A");
    expect(res.voce.categoria_nome).toBe("Demolizioni");
    expect(res.layout.map((l) => [l.voce_key, l.categoria_code, l.ordine])).toEqual([
      ["k:B||B01", "B", 0], ["k:B||B02", "B", 1], ["k:A||A02", "B", 2],
    ]);
  });
  it("ignora lo spostamento nella stessa sezione o di voci inesistenti", () => {
    expect(spostaVoce(base, "A01", { cat: "A" })).toBeNull();
    expect(spostaVoce(base, "ZZ", { cat: "B" })).toBeNull();
  });
});

describe("identità delle voci di libreria (niente voci che spariscono)", () => {
  const g = (id, cat, codice) => ({ id, studio: null, categoria_code: cat, codice });
  const st = (id, cat, codice, extra = {}) => ({ id, studio: "S", categoria_code: cat, codice, ...extra });
  const codici = (l) => l.map((v) => `${v.id}:${v.codice}`);

  it("una voce dello studio con lo stesso codice di una globale non la nasconde", () => {
    const out = componiLibreria([g("g1", "C", "C02"), g("g2", "C", "C05"), st("s1", "C", "C02")]);
    expect(codici(out)).toEqual(["g1:C02", "s1:C02", "g2:C05"]);
    expect(out.find((v) => v.id === "s1")._layoutKey).toBe("id:s1");
  });
  it("l'override (override_of) sostituisce la sua globale anche se ha cambiato codice", () => {
    const out = componiLibreria([g("g1", "C", "C02"), g("g2", "C", "C05"), st("o2", "C", "C02", { override_of: "C||C05" })]);
    expect(codici(out)).toEqual(["g1:C02", "o2:C02"]);
    expect(out.find((v) => v.id === "o2")._layoutKey).toBe("k:C||C05");
  });
  it("una globale spostata lascia libero il suo codice per una voce nuova", () => {
    const out = componiLibreria([g("g5", "A", "A05"), st("o5", "A", "B03", { override_of: "A||A05" }), st("n1", "A", "A05")]);
    expect(out.map((v) => v.id).sort()).toEqual(["n1", "o5"]);
  });
  it("con più override della stessa globale vince il più recente", () => {
    const out = componiLibreria([g("g1", "A", "A01"),
      st("vecchio", "A", "A01", { override_of: "A||A01", updated_at: "2026-10-14T08:00:00Z" }),
      st("nuovo", "A", "A01", { override_of: "A||A01", updated_at: "2026-10-14T09:00:00Z" })]);
    expect(out.map((v) => v.id)).toEqual(["nuovo"]);
  });
  it("override di una globale non più esistente resta come voce dello studio", () => {
    const out = componiLibreria([st("o", "A", "A09", { override_of: "A||A99" })]);
    expect(out[0]._layoutKey).toBe("id:o");
  });
  it("codiceDuplicato controlla la stessa sezione, esclusa la voce stessa", () => {
    const voci = [{ id: "a", categoria_code: "G", codice: "G01" }, { id: "b", categoria_code: "G", codice: "G02" }];
    expect(codiceDuplicato(voci, { id: "b", categoria_code: "G", codice: "g01 " })).toBe(true);
    expect(codiceDuplicato(voci, { id: "a", categoria_code: "G", codice: "G01" })).toBe(false);
    expect(codiceDuplicato(voci, { id: "x", categoria_code: "H", codice: "G01" })).toBe(false);
  });
});

describe("voci eliminate (override disattivati)", () => {
  it("un override disattivato continua a nascondere la globale", () => {
    const out = componiLibreria([
      { id: "g", studio: null, categoria_code: "A", codice: "A01", attiva: true },
      { id: "o", studio: "S", categoria_code: "A", codice: "A01", override_of: "A||A01", attiva: false },
    ]);
    expect(out.map((v) => v.id)).toEqual(["o"]);
    expect(out.filter((v) => v.attiva !== false)).toEqual([]);
  });
});

describe("stessa voce aggiunta più volte", () => {
  it("ogni copia è una riga a sé con codice proprio e misure indipendenti", () => {
    const voce = { id: "v1", categoria_code: "D", codice: "D01", titolo: "Serramento", unita: "mq" };
    const a = rigaFromVoce(voce);
    const b = rigaFromVoce(voce);
    expect(a._key).not.toBe(b._key);
    a.misurazioni[0].lung = "1.2";
    expect(b.misurazioni[0].lung).not.toBe("1.2");
    const [g] = componiGruppi([a, b]);
    expect(g.items.map((r) => r._code)).toEqual(["A01", "A02"]);
  });
});

describe("fornitura + posa: togli / rimetti", () => {
  const fp = ["FORNITURA - sommano mq", "POSA - sommano mq"];
  it("toglie una riga ma ne lascia sempre una", () => {
    expect(togliEtichettaSommano(fp, 0)).toEqual(["POSA - sommano mq"]);
    expect(togliEtichettaSommano(["POSA - sommano mq"], 0)).toEqual(["POSA - sommano mq"]);
  });
  it("trova la parte mancante e la rimette in ordine", () => {
    const r = { tipo: "fornitura_posa", unita: "mq", sommano_labels: ["POSA - sommano mq"] };
    expect(parteSommano("POSA - sommano mq")).toBe("posa");
    expect(partiMancantiSommano(r)).toEqual(["FORNITURA - sommano mq"]);
    expect(ripristinaEtichettaSommano(r, "FORNITURA - sommano mq")).toEqual(fp);
    expect(partiMancantiSommano({ ...r, sommano_labels: fp })).toEqual([]);
    expect(partiMancantiSommano({ tipo: "singolo", unita: "mq", sommano_labels: ["SOMMANO mq"] })).toEqual([]);
  });
});

describe("componiGruppi: indice e titoli pagina coincidono", () => {
  it("per ogni sezione (anche L Controsoffitti e le macrovoci) il titolo pagina è il nome dell'indice", () => {
    const codes = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "L", "M", "N", "O", "P", "Q", "R", "S"];
    const righe = codes.map((c) => ({ categoria_code: c, titolo: "voce " + c }));
    righe.push({ categoria_code: "X-1", categoria_nome: "Giardino", titolo: "prato" });
    const g = componiGruppi(righe, [{ code: "X-1", nome: "Giardino", dopo: "L" }]);
    for (const x of g) expect(x.titoloPagina).toBe(`${x.code}) ${x.nomeIndice.toUpperCase()}`);
    expect(g.find((x) => x.originalCode === "L").titoloPagina).toBe("L) CONTROSOFFITTI");
  });
});
