/**
 * Condivisione di un file con il foglio nativo del telefono (WhatsApp, Mail,
 * AirDrop…) tramite Web Share API.
 *
 * Esiti:
 *  - "condiviso"      l'utente ha scelto un'app
 *  - "annullato"      l'utente ha chiuso il foglio
 *  - "serve-tocco"    il browser (Safari) vuole un tocco "fresco": il file è
 *                     pronto, va richiamata condividiFile da un nuovo click
 *  - "non-supportato" niente Web Share con file (es. Firefox desktop):
 *                     il chiamante scarica il file
 */
export function puoCondividereFile(file) {
  try {
    return typeof navigator !== "undefined" && !!navigator.canShare && navigator.canShare({ files: [file] });
  } catch { return false; }
}

export async function condividiFile(file, { title, text } = {}) {
  if (!puoCondividereFile(file)) return "non-supportato";
  try {
    await navigator.share({ files: [file], title, text });
    return "condiviso";
  } catch (e) {
    if (e?.name === "AbortError") return "annullato";
    if (e?.name === "NotAllowedError") return "serve-tocco";
    return "non-supportato";
  }
}

/** Scarica un File/Blob con il suo nome (fallback quando non si può condividere). */
export function scaricaFile(file, nome = file?.name || "file") {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
