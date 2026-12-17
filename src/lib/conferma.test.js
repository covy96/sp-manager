import { describe, it, expect } from "vitest";
import { etichettaDaMessaggio } from "./conferma";

describe("etichettaDaMessaggio", () => {
  it("ricava il verbo del pulsante dalla domanda", () => {
    expect(etichettaDaMessaggio("Eliminare questa nota? Verrà spostata nel cestino.")).toBe("Elimina");
    expect(etichettaDaMessaggio('Eliminare definitivamente "X"? Questa azione è irreversibile.')).toBe("Elimina per sempre");
    expect(etichettaDaMessaggio('Spostare "Offerta 12" nel cestino?')).toBe("Sposta nel cestino");
    expect(etichettaDaMessaggio("Rifiutare questa offerta?")).toBe("Rifiuta");
    expect(etichettaDaMessaggio("Archiviare questo progetto?")).toBe("Archivia");
    expect(etichettaDaMessaggio('Togliere "Rossi" dagli accettati?')).toBe("Togli");
    expect(etichettaDaMessaggio("Sei sicuro di voler eliminare questa registrazione?")).toBe("Elimina");
    expect(etichettaDaMessaggio("Qualcos'altro?")).toBe("Conferma");
  });
});
