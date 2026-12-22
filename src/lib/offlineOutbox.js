/**
 * Coda offline: quando non c'è campo (cantiere, garage…) i report di cantiere,
 * le loro foto e le ore del timesheet si salvano sul telefono (IndexedDB) e
 * partono da soli appena torna la connessione.
 *
 * Elemento in coda: { id, tipo: "report" | "insert", creato, studioId, ... }
 *  - "report": { payload, reportId|null, foto: [Blob] } → insert/update report
 *    poi upload foto in report-foto + righe report_cantiere_foto
 *  - "insert": { table, row } → insert semplice (es. timesheet)
 */
import { supabase } from "./supabase";

const DB_NAME = "asm-offline";
const STORE = "outbox";
const EVENTO = "asm-outbox";

function apriDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(STORE, { keyPath: "id" }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function tx(mode, fn) {
  const db = await apriDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(out?.result ?? out);
    t.onerror = () => reject(t.error);
  });
}

const avvisa = () => { try { window.dispatchEvent(new Event(EVENTO)); } catch { /* ssr */ } };
export const idLocale = () => `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export async function elencoCoda() {
  try { return (await tx("readonly", s => s.getAll())) || []; } catch { return []; }
}
export async function salvaInCoda(item) {
  const el = { creato: new Date().toISOString(), ...item, id: item.id || idLocale() };
  await tx("readwrite", s => s.put(el));
  avvisa();
  return el;
}
export async function leggiDaCoda(id) {
  try { return await tx("readonly", s => s.get(id)); } catch { return null; }
}
async function togliDaCoda(id) { await tx("readwrite", s => s.delete(id)); avvisa(); }

/** Ascolta i cambi della coda (per badge "da inviare"). Ritorna la funzione per smettere. */
export function ascoltaCoda(cb) {
  const h = () => cb();
  window.addEventListener(EVENTO, h);
  return () => window.removeEventListener(EVENTO, h);
}

/** true se l'errore di Supabase/fetch è dovuto alla rete (non a un rifiuto del server). */
export function erroreDiRete(err) {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  const m = String(err?.message || err || "");
  return /Failed to fetch|NetworkError|Load failed|network|ERR_INTERNET|TypeError: fetch/i.test(m);
}

async function inviaReport(elIn) {
  let el = elIn;
  let reportId = el.reportId && !String(el.reportId).startsWith("local-") ? el.reportId : null;
  if (reportId) {
    // payload null = solo foto aggiunte offline a un report già online
    if (el.payload && !el.payloadInviato) {
      const { error } = await supabase.from("report_cantiere").update(el.payload).eq("id", reportId);
      if (error) throw error;
    }
  } else {
    const { data, error } = await supabase.from("report_cantiere").insert(el.payload).select("id").single();
    if (error) throw error;
    reportId = data.id;
    // se l'invio si interrompe dopo, non ricreiamo il report una seconda volta
    await tx("readwrite", s => s.put({ ...el, reportId, payloadInviato: true }));
    el = { ...el, reportId, payloadInviato: true };
  }
  const foto = el.foto || [];
  let ordine = el.ordineBase || 0;
  for (let i = 0; i < foto.length; i++) {
    const blob = foto[i];
    const path = `${el.studioId}/${reportId}/${Date.now()}_${Math.random().toString(36).slice(2)}.jpg`;
    const { error: upErr } = await supabase.storage.from("report-foto").upload(path, blob, { contentType: "image/jpeg", upsert: false });
    if (upErr) throw upErr;
    const { data: { publicUrl } } = supabase.storage.from("report-foto").getPublicUrl(path);
    const { error: insErr } = await supabase.from("report_cantiere_foto").insert({ studio: el.studioId, report_id: reportId, url: publicUrl, ordine: ordine++ });
    if (insErr) throw insErr;
    // foto inviata: toglila dalla coda subito (niente doppioni se si interrompe)
    const resto = foto.slice(i + 1);
    await tx("readwrite", s => s.put({ ...el, reportId, payloadInviato: true, foto: resto, ordineBase: ordine }));
  }
}

let inCorso = null;
/** Invia tutto ciò che è in coda. Ritorna { inviati, errori }. */
export function sincronizzaCoda() {
  if (inCorso) return inCorso;
  inCorso = (async () => {
    let inviati = 0, errori = 0;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return { inviati, errori };
    for (const base of await elencoCoda()) {
      const el = (await leggiDaCoda(base.id)) || base;
      try {
        if (el.tipo === "report") await inviaReport(el);
        else if (el.tipo === "insert") {
          const { error } = await supabase.from(el.table).insert(el.row);
          if (error) throw error;
        }
        await togliDaCoda(el.id);
        inviati++;
      } catch (e) {
        errori++;
        if (erroreDiRete(e)) break; // ancora offline: riprova dopo
        console.warn("[offline] invio non riuscito", e);
      }
    }
    if (inviati) try { window.dispatchEvent(new CustomEvent("asm-outbox-inviati", { detail: { inviati } })); } catch { /* niente */ }
    return { inviati, errori };
  })().finally(() => { inCorso = null; });
  return inCorso;
}

/** Avvio: prova a inviare all'apertura, al ritorno della rete e ogni 2 minuti. */
export function avviaSincronizzazione() {
  if (typeof window === "undefined" || !("indexedDB" in window)) return;
  const go = () => { sincronizzaCoda().catch(() => {}); };
  window.addEventListener("online", go);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") go(); });
  setInterval(go, 120000);
  setTimeout(go, 3000);
}
