import { describe, it, expect } from "vitest";
import { titoloPagina } from "./titoliPagine";

describe("titoloPagina", () => {
  it("home e landing", () => {
    expect(titoloPagina("/")).toBe("ASM · Gestionale per studi di architettura");
    expect(titoloPagina("/landing")).toBe("ASM · Gestionale per studi di architettura");
  });
  it("pagine e dettagli", () => {
    expect(titoloPagina("/offerte")).toBe("Offerte · ASM");
    expect(titoloPagina("/offerte/123")).toBe("Offerte · ASM");
    expect(titoloPagina("/progetti/")).toBe("Progetti · ASM");
  });
  it("prefisso più lungo vince", () => {
    expect(titoloPagina("/impostazioni/profilo-studio")).toBe("Profilo studio · ASM");
    expect(titoloPagina("/impostazioni/profilo")).toBe("Profilo · ASM");
    expect(titoloPagina("/impostazioni/progetti-archiviati/9")).toBe("Progetti archiviati · ASM");
  });
  it("non combacia per metà parola", () => {
    expect(titoloPagina("/offertexyz")).toBe("Pagina non trovata · ASM");
  });
});
