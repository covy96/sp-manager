// Test unitari della duplicazione offerta (funzioni pure, niente rete).
import { describe, it, expect } from "vitest";
import { prossimoNumeroOfferta, datiDuplicaOfferta, ordinaOfferte, normalizzaDocumento as _norm } from "./offertaModel";
import { testoVoce, voceModificata } from "./offertaTemplate";

describe("prossimoNumeroOfferta", () => {
  it("incrementa mantenendo gli zeri", () => {
    expect(prossimoNumeroOfferta("2026/014")).toBe("2026/015");
    expect(prossimoNumeroOfferta("OFF.009")).toBe("OFF.010");
  });
  it("non incrementa l'anno", () => {
    expect(prossimoNumeroOfferta("15/2026")).toBe("16/2026");
    expect(prossimoNumeroOfferta("OFF-2026")).toBe("OFF-2027");
  });
  it("salta i numeri già usati", () => {
    expect(prossimoNumeroOfferta("2026/014", ["2026/015", "2026/016"])).toBe("2026/017");
  });
  it("anno a 2 cifre in fondo: non tocca l'anno, prende il prossimo progressivo dell'anno", () => {
    expect(prossimoNumeroOfferta("197-26", [], 2026)).toBe("198-26");
    expect(prossimoNumeroOfferta("197-26", ["197-26", "210-26", "300-25"], 2026)).toBe("211-26");
    expect(prossimoNumeroOfferta("005-26", ["005-26", "007-26"], 2026)).toBe("008-26");
  });
  it("duplicando un'offerta dell'anno scorso usa l'anno di oggi", () => {
    expect(prossimoNumeroOfferta("197-25", ["197-25", "12-26", "3-26"], 2026)).toBe("13-26");
    expect(prossimoNumeroOfferta("2025/090", ["2026/004"], 2026)).toBe("2026/005");
    expect(prossimoNumeroOfferta("197-25", [], 2026)).toBe("1-26");
  });
  it("senza cifre aggiunge un suffisso", () => {
    expect(prossimoNumeroOfferta("ABC", ["ABC-2"])).toBe("ABC-3");
  });
});

describe("datiDuplicaOfferta", () => {
  const originale = {
    id: "x", created_at: "2026-01-01", commessa_id: "c1", deleted_at: null,
    studio: "s", numero_offerta: "2026/003", nome_offerta: "Villa Rossi", cliente: "Rossi",
    project_id: "p1", stato: "accettata", data_offerta: "2026-01-01",
    voci: [{ id: "v1", nome: "Progetto", prezzo: 1000, attiva: true }], sconto: 10,
    documento: { data: "2026-01-01", sezioni: { a: { attiva: true } } },
    documento_versioni: [{ n: 3 }, { n: 2 }, { n: 1 }],
  };
  const copia = datiDuplicaOfferta(originale, ["2026/003"], "2026-10-20");

  it("toglie identità ed esito", () => {
    expect(copia.id).toBeUndefined();
    expect(copia.created_at).toBeUndefined();
    expect(copia.commessa_id).toBeUndefined();
    expect(copia.stato).toBe("offerta");
  });
  it("copia voci e documento come oggetti nuovi", () => {
    expect(copia.voci).toEqual(originale.voci);
    expect(copia.voci[0]).not.toBe(originale.voci[0]);
    expect(copia.documento.sezioni).toEqual(originale.documento.sezioni);
    expect(copia.documento.data).toBe("2026-10-20");
    expect(originale.documento.data).toBe("2026-01-01");
    expect(copia.documento_versioni).toHaveLength(1);
  });
  it("nuovo numero, nome e data", () => {
    expect(copia.numero_offerta).toBe("2026/004");
    expect(copia.nome_offerta).toBe("Villa Rossi (copia)");
    expect(copia.data_offerta).toBe("2026-10-20");
    expect(copia.cliente).toBe("Rossi");
    expect(copia.sconto).toBe(10);
  });
});

describe("ordinaOfferte", () => {
  const lista = [
    { id: "a", numero_offerta: "2026/002", created_at: "2026-03-01T10:00:00Z" },
    { id: "b", numero_offerta: "2026/010", created_at: "2026-01-01T10:00:00Z" },
    { id: "c", numero_offerta: "2025/099", created_at: "2026-05-01T10:00:00Z" },
  ];
  it("per creazione: più recenti prima", () => {
    expect(ordinaOfferte(lista, "creazione").map((o) => o.id)).toEqual(["c", "a", "b"]);
  });
  it("per numero: anno poi progressivo, più alti prima", () => {
    expect(ordinaOfferte(lista, "numero").map((o) => o.id)).toEqual(["b", "a", "c"]);
    expect(ordinaOfferte(lista, "numero", "asc").map((o) => o.id)).toEqual(["c", "a", "b"]);
  });
  it("numeri con anno in fondo o prefisso", () => {
    const l = [{ id: "x", numero_offerta: "9/2026" }, { id: "y", numero_offerta: "12/2026" }, { id: "z", numero_offerta: "30/2025" }];
    expect(ordinaOfferte(l, "numero").map((o) => o.id)).toEqual(["y", "x", "z"]);
    const q = [{ id: "a", numero_offerta: "9-26" }, { id: "b", numero_offerta: "197-25" }, { id: "c", numero_offerta: "12-26" }];
    expect(ordinaOfferte(q, "numero").map((o) => o.id)).toEqual(["c", "a", "b"]);
    const p = [{ id: "1", numero_offerta: "OFF.9" }, { id: "2", numero_offerta: "OFF.10" }];
    expect(ordinaOfferte(p, "numero").map((o) => o.id)).toEqual(["2", "1"]);
  });
  it("non modifica la lista originale", () => {
    ordinaOfferte(lista, "numero");
    expect(lista[0].id).toBe("a");
  });
});

// ── Testo voce modificato per singola offerta ───────────────────────────────

describe("testoVoce", () => {
  const v = { id: "x", testo: "Presentazione di n° «_» pratiche." };
  it("usa il testo standard con i campi compilati se non modificato", () => {
    expect(testoVoce(v, { campi: { f0: "2" } })).toBe("Presentazione di n° 2 pratiche.");
    expect(voceModificata({ campi: {} })).toBe(false);
  });
  it("usa il testo riscritto per l'offerta, con gli a capo", () => {
    const vc = { campi: { f0: "2" }, testoLibero: "Testo mio\nseconda riga" };
    expect(testoVoce(v, vc)).toBe("Testo mio\nseconda riga");
    expect(voceModificata(vc)).toBe(true);
  });
  it("testo riscritto vuoto torna al testo standard", () => {
    expect(testoVoce(v, { campi: {}, testoLibero: "   " })).toBe("Presentazione di n° _ pratiche.");
  });
  it("il testo riscritto sopravvive alla normalizzazione del documento", () => {
    const base = _norm(null, {});
    const sid = Object.keys(base.sezioni)[0];
    const vid = Object.keys(base.sezioni[sid].voci)[0];
    const salvato = { ...base, sezioni: { ...base.sezioni, [sid]: { ...base.sezioni[sid], voci: { ...base.sezioni[sid].voci, [vid]: { ...base.sezioni[sid].voci[vid], testoLibero: "Solo qui" } } } } };
    expect(_norm(JSON.parse(JSON.stringify(salvato)), {}).sezioni[sid].voci[vid].testoLibero).toBe("Solo qui");
  });
});

describe("descrizione sezioni PM / DL e voce sconto", async () => {
  const { resolveTemplate, etichettaSconto } = await import("./offertaTemplate");
  it("descrizione solo per Project Management e Direzione Lavori", () => {
    const tpl = resolveTemplate({ offerta_template: { sezioni: {
      project_management: { descrizione: "  Valore PM  " },
      direzione_lavori: { descrizione: "Valore DL" },
      progettazione: { descrizione: "ignorata" },
    } } });
    const by = Object.fromEntries(tpl.SEZIONI.map(s => [s.id, s]));
    expect(by.project_management.descrizione).toBe("Valore PM");
    expect(by.direzione_lavori.descrizione).toBe("Valore DL");
    expect(by.progettazione.descrizione).toBe("");
    expect(resolveTemplate(null).SEZIONI.every(s => s.descrizione === "")).toBe(true);
  });
  it("etichetta sconto", () => {
    const f = (v) => `€ ${v}`;
    expect(etichettaSconto(10, 0, f)).toBe("Sconto per prestazioni affini e contestuali svolte all'interno dello stesso incarico (10%)");
    expect(etichettaSconto(10, 500, f)).toMatch(/\(10% \+ € 500\)$/);
  });
});

import { numeroNuovaOfferta } from "./offertaModel";
describe("numeroNuovaOfferta", () => {
  it("successivo all'offerta più recente, nell'anno corrente", () => {
    const righe = [
      { numero_offerta: "209-26", created_at: "2026-12-01T10:00:00Z" },
      { numero_offerta: "210-26", created_at: "2026-12-10T10:00:00Z" },
      { numero_offerta: "150-25", created_at: "2025-06-01T10:00:00Z" },
    ];
    expect(numeroNuovaOfferta(righe, 2026)).toBe("211-26");
  });
  it("salta i numeri già usati anche se più alti di quello recente", () => {
    const righe = [
      { numero_offerta: "215-26", created_at: "2026-11-01T10:00:00Z" },
      { numero_offerta: "210-26", created_at: "2026-12-10T10:00:00Z" },
    ];
    expect(numeroNuovaOfferta(righe, 2026)).toBe("216-26");
  });
  it("anno nuovo riparte da 1", () => {
    expect(numeroNuovaOfferta([{ numero_offerta: "230-26", created_at: "2026-12-20T10:00:00Z" }], 2027)).toBe("1-27");
  });
  it("ignora i numeri di ripiego e restituisce vuoto senza offerte", () => {
    expect(numeroNuovaOfferta([], 2026)).toBe("");
    expect(numeroNuovaOfferta([
      { numero_offerta: "OFF.1734567890123", created_at: "2026-12-12T10:00:00Z" },
      { numero_offerta: "12-26", created_at: "2026-12-01T10:00:00Z" },
    ], 2026)).toBe("13-26");
  });
});
