import { describe, it, expect } from "vitest";
import { numeroNuovaProforma, numeroNuovaFattura } from "./numerazioneDocumenti";

describe("numeroNuovaProforma", () => {
  it("vuoto senza proforma", () => {
    expect(numeroNuovaProforma([], 2026)).toBe("");
  });
  it("successivo all'ultima creata, stesso formato", () => {
    const righe = [
      { numero_proforma: "2026/014", created_at: "2026-11-01" },
      { numero_proforma: "2026/015", created_at: "2026-12-01" },
    ];
    expect(numeroNuovaProforma(righe, 2026)).toBe("2026/016");
  });
  it("numero semplice senza anno", () => {
    expect(numeroNuovaProforma([{ numero_proforma: "41", created_at: "2026-12-01" }], 2026)).toBe("42");
  });
  it("a gennaio riparte dall'anno nuovo", () => {
    expect(numeroNuovaProforma([{ numero_proforma: "12/2026", created_at: "2026-12-20" }], 2027)).toBe("1/2027");
  });
  it("non ripropone numeri già presi, anche nel cestino", () => {
    const righe = [
      { numero_proforma: "PF 7", created_at: "2026-12-01" },
      { numero_proforma: "PF 8", created_at: "2026-12-02", deleted_at: "2026-12-03" },
    ];
    expect(numeroNuovaProforma(righe, 2026)).toBe("PF 9");
  });
});

describe("numeroNuovaFattura", () => {
  it("successivo all'ultima fattura per data pagamento", () => {
    const proforme = [
      { numero_fattura: "5/2026", data_pagamento: "2026-12-10", created_at: "2026-10-01" },
      { numero_fattura: "4/2026", data_pagamento: "2026-11-10", created_at: "2026-12-01" },
      { numero_fattura: null, created_at: "2026-12-15" },
    ];
    expect(numeroNuovaFattura(proforme, [], 2026)).toBe("6/2026");
  });
  it("vuoto se nessuna fattura", () => {
    expect(numeroNuovaFattura([{ numero_fattura: "" }], [], 2026)).toBe("");
  });
  it("considera anche la tabella fatture", () => {
    expect(numeroNuovaFattura([], [{ numero_fattura: "FT-009", data_emissione: "2026-12-01" }], 2026)).toBe("FT-010");
  });
});
