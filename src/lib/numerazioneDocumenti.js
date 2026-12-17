import { prossimoNumeroOfferta } from "./offertaModel";

// Numerazione automatica di proforma e fatture nel formato dello studio:
// "PF.196-26" / "FATT.215-26" = prefisso + progressivo + separatore + anno a
// 2 cifre. Il progressivo è il successivo al più alto già usato con lo stesso
// prefisso nell'anno del documento; al primo documento di un anno nuovo
// riparte da 01 ("PF.01-27"). Il numero resta sempre modificabile nel form.

// Scompone "PF.196-26" → { prefisso: "PF.", prog: 196, cifre: 3, sep: "-", anno: 2026, annoCifre: 2 }.
export function scomponiNumeroDocumento(numero) {
  const m = String(numero ?? "").trim().match(/^(.*?)(\d+)(\D+)(\d{2}|\d{4})$/);
  if (!m) return null;
  const [, prefisso, prog, sep, yy] = m;
  return {
    prefisso, prog: Number(prog), cifre: prog.length, sep,
    anno: yy.length === 2 ? 2000 + Number(yy) : Number(yy), annoCifre: yy.length,
  };
}

const tempo = (v) => {
  const t = v ? new Date(v).getTime() : 0;
  return Number.isFinite(t) ? t : 0;
};
const norm = (s) => String(s ?? "").trim().toLowerCase();

// modelli: [{ numero, created_at }] dei documenti di questo tipo (da cui si
// prende il formato: il prefisso più usato, a parità il più recente).
// tutti: tutti i numeri dello studio (anche dell'altro tipo e nel cestino),
// per trovare il progressivo più alto e non riproporre numeri già presi.
// anno: anno della data del documento. Senza documenti restituisce "".
export function numeroDocumento(modelli = [], tutti = [], anno = new Date().getFullYear()) {
  const validi = (modelli || []).filter((r) => String(r?.numero ?? "").trim());
  if (validi.length === 0) return "";
  const parsati = validi.map((r) => ({ r, k: scomponiNumeroDocumento(r.numero) })).filter((x) => x.k);
  const usati = new Set([...(tutti || []), ...validi.map((r) => r.numero)].map(norm).filter(Boolean));
  if (parsati.length === 0) {
    // Formato senza anno finale: incrementa l'ultimo creato.
    const recente = validi.reduce((a, b) => (tempo(b.created_at) > tempo(a.created_at) ? b : a));
    return prossimoNumeroOfferta(recente.numero, [...usati], anno);
  }
  // Formato: prefisso più frequente (a parità, quello del documento più recente).
  const conta = new Map();
  parsati.forEach(({ r, k }) => {
    const c = conta.get(norm(k.prefisso)) || { n: 0, t: 0, k };
    c.n += 1;
    if (tempo(r.created_at) >= c.t) { c.t = tempo(r.created_at); c.k = k; }
    conta.set(norm(k.prefisso), c);
  });
  const { k: modello } = [...conta.values()].sort((a, b) => b.n - a.n || b.t - a.t)[0];
  const pref = norm(modello.prefisso);
  let n = 0;
  [...usati].forEach((num) => {
    const k = scomponiNumeroDocumento(num);
    if (k && norm(k.prefisso) === pref && k.anno === anno) n = Math.max(n, k.prog);
  });
  const yy = modello.annoCifre === 2 ? String(anno % 100).padStart(2, "0") : String(anno);
  let cand;
  do {
    n += 1;
    cand = `${modello.prefisso}${String(n).padStart(2, "0")}${modello.sep}${yy}`;
  } while (usati.has(norm(cand)));
  return cand;
}

const annoDi = (data) => {
  const y = Number(String(data || "").slice(0, 4));
  return y > 1900 ? y : new Date().getFullYear();
};

// Tutti i numeri dello studio: proforma, fatture registrate sulle proforma e
// tabella fatture (così un "FATT.215-26" scritto come proforma conta lo stesso).
const tuttiINumeri = (proforme = [], fatture = []) => [
  ...(proforme || []).flatMap((p) => [p.numero_proforma, p.numero_fattura]),
  ...(fatture || []).flatMap((f) => [f.numero_fattura, f.numero_fattura_fiscale]),
].filter(Boolean);

// N° della nuova proforma (o fattura per gli studi in modalità fattura, che
// usano la stessa tabella). data = data creazione del documento (vuota = oggi).
export const numeroNuovaProforma = (proforme = [], fatture = [], data) =>
  numeroDocumento(
    (proforme || []).map((p) => ({ numero: p.numero_proforma, created_at: p.created_at })),
    tuttiINumeri(proforme, fatture),
    annoDi(data),
  );

// N° fattura da proporre quando si segna pagata una proforma (o nella pagina
// Fatture). data = data pagamento / emissione (vuota = oggi).
export const numeroNuovaFattura = (proforme = [], fatture = [], data) =>
  numeroDocumento(
    [
      ...(proforme || []).map((p) => ({ numero: p.numero_fattura, created_at: p.data_pagamento || p.created_at })),
      ...(fatture || []).map((f) => ({ numero: f.numero_fattura, created_at: f.data_emissione || f.created_at })),
    ],
    tuttiINumeri(proforme, fatture),
    annoDi(data),
  );
