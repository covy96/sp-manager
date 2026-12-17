import { describe, it, expect } from "vitest";
import { numeroNuovaProforma, numeroNuovaFattura, scomponiNumeroDocumento } from "./numerazioneDocumenti";

const pf = (numero_proforma, extra = {}) => ({ numero_proforma, created_at: "2026-12-01", ...extra });

describe("scomponiNumeroDocumento", () => {
  it("formato dello studio", () => {
    expect(scomponiNumeroDocumento("PF.196-26")).toMatchObject({ prefisso: "PF.", prog: 196, sep: "-", anno: 2026 });
    expect(scomponiNumeroDocumento("FATT.215-26")).toMatchObject({ prefisso: "FATT.", prog: 215, anno: 2026 });
  });
});

describe("numeroNuovaProforma", () => {
  it("vuoto senza proforma", () => {
    expect(numeroNuovaProforma([], [], "2026-12-17")).toBe("");
  });
  it("successivo al più alto dell'anno, anche se non è l'ultimo creato", () => {
    const righe = [pf("PF.186-26", { created_at: "2026-12-10" }), pf("PF.196-26", { created_at: "2026-11-01" }), pf("PF.163-26")];
    expect(numeroNuovaProforma(righe, [], "2026-12-17")).toBe("PF.197-26");
  });
  it("ignora le FATT. nella tabella proforma per il progressivo PF", () => {
    const righe = [pf("PF.196-26"), pf("FATT.215-26", { created_at: "2026-12-15" }), pf("PF.189-26")];
    expect(numeroNuovaProforma(righe, [], "2026-12-17")).toBe("PF.197-26");
  });
  it("con data 2027 riparte da 01-27", () => {
    expect(numeroNuovaProforma([pf("PF.196-26")], [], "2027-01-08")).toBe("PF.01-27");
    expect(numeroNuovaProforma([pf("PF.196-26"), pf("PF.01-27")], [], "2027-01-20")).toBe("PF.02-27");
  });
  it("data vuota = anno di oggi", () => {
    const y = new Date().getFullYear() % 100;
    expect(numeroNuovaProforma([pf("PF.196-26")], [], "")).toMatch(new RegExp(`-${y}$`));
  });
});

describe("numeroNuovaFattura", () => {
  it("successivo alla FATT più alta dell'anno, contando anche quelle scritte come proforma", () => {
    const proforme = [
      { numero_proforma: "PF.190-26", numero_fattura: "FATT.210-26", data_pagamento: "2026-12-01" },
      { numero_proforma: "FATT.215-26", created_at: "2026-12-05" },
      { numero_proforma: "PF.196-26", numero_fattura: null },
    ];
    expect(numeroNuovaFattura(proforme, [], "2026-12-17")).toBe("FATT.216-26");
  });
  it("con data pagamento 2027 riparte da 01-27", () => {
    expect(numeroNuovaFattura([{ numero_fattura: "FATT.215-26" }], [], "2027-01-03")).toBe("FATT.01-27");
  });
  it("vuoto se nessuna fattura", () => {
    expect(numeroNuovaFattura([{ numero_proforma: "PF.1-26" }], [], "2026-12-17")).toBe("");
  });
});
