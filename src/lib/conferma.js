// Conferma "tieni premuto" al posto di window.confirm.
//
//   if (!(await conferma("Eliminare questa nota?"))) return;
//
// Il dialogo è disegnato da <ConfermaHost/> (montato una volta in App).
// Per le azioni distruttive (default) il pulsante va tenuto premuto ~1 s;
// con { tieni: false } basta un tocco (es. "Ripristinare…?").
// Opzioni: { titolo, etichetta, tieni, pericolo }

let host = null;

export function registraConfermaHost(fn) {
  host = fn;
  return () => { if (host === fn) host = null; };
}

// Etichetta del pulsante ricavata dal verbo della domanda.
const VERBI = [
  [/^eliminare definitivamente/i, "Elimina per sempre"],
  [/^spostare .* nel cestino/i, "Sposta nel cestino"],
  [/^eliminare/i, "Elimina"],
  [/^rimuovere/i, "Rimuovi"],
  [/^rifiutare/i, "Rifiuta"],
  [/^archiviare/i, "Archivia"],
  [/^togliere/i, "Togli"],
  [/^ripristinare/i, "Ripristina"],
  [/^sei sicuro di voler eliminare/i, "Elimina"],
];

export function etichettaDaMessaggio(msg) {
  const s = String(msg || "").trim();
  for (const [re, l] of VERBI) if (re.test(s)) return l;
  return "Conferma";
}

export function conferma(messaggio, opzioni = {}) {
  if (!host) return Promise.resolve(window.confirm(messaggio));
  return new Promise(resolve => {
    host({
      messaggio,
      etichetta: opzioni.etichetta || etichettaDaMessaggio(messaggio),
      titolo: opzioni.titolo,
      tieni: opzioni.tieni !== false,
      pericolo: opzioni.pericolo ?? opzioni.tieni !== false,
      resolve,
    });
  });
}
