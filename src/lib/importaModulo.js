// Import dinamico robusto per i moduli caricati solo al bisogno (es. exceljs).
// Dopo un nuovo deploy una scheda rimasta aperta punta a chunk con hash vecchi che
// non esistono più: l'import fallisce oppure (col vite:preloadError gestito in
// App.jsx) si risolve a undefined. In quel caso ricarichiamo la pagina così
// l'utente riprova con la versione nuova, invece di un generico "Errore".
export class VersioneVecchiaError extends Error {
  constructor() { super("Nuova versione dell'app: ricarico la pagina"); this.name = "VersioneVecchiaError"; }
}

export async function importaModulo(importFn) {
  let mod;
  try { mod = await importFn(); }
  catch (e) { mod = null; console.error("import dinamico fallito", e); }
  if (mod) return mod;
  if (typeof window !== "undefined") setTimeout(() => window.location.reload(), 1200);
  throw new VersioneVecchiaError();
}
