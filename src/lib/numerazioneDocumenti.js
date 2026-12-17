import { prossimoNumeroOfferta } from "./offertaModel";

// Numerazione automatica di proforma e fatture: si parte dal numero del
// documento creato più di recente e si propone il successivo, con le stesse
// regole delle offerte (stesso formato, anno aggiornato a quello di oggi e
// progressivo che riparte a gennaio, zeri iniziali mantenuti, mai un numero
// già usato). Il numero resta sempre modificabile nel form.

const tempo = (v) => {
  if (!v) return 0;
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : 0;
};

// righe: documenti dello studio. campo: colonna del numero. dateDi(r): elenco
// di date in ordine di priorità per capire quale è il più recente (la prima
// presente vince). Le righe nel cestino (deleted_at) non fanno da base ma i
// loro numeri non vengono riproposti. Senza documenti restituisce "".
export function numeroSuccessivo(righe = [], campo, dateDi = (r) => [r.created_at], annoOggi = new Date().getFullYear()) {
  const tutte = (righe || []).filter((r) => String(r?.[campo] ?? "").trim());
  const attive = tutte.filter((r) => !r.deleted_at);
  const base = attive.length ? attive : tutte;
  if (base.length === 0) return "";
  const quando = (r) => {
    const d = (dateDi(r) || []).find(Boolean);
    return [tempo(d), tempo(r.created_at)];
  };
  const recente = base.reduce((a, b) => {
    const [da, ca] = quando(a), [db, cb] = quando(b);
    return db > da || (db === da && cb > ca) ? b : a;
  });
  return prossimoNumeroOfferta(recente[campo], tutte.map((r) => r[campo]), annoOggi);
}

// N° della nuova proforma (o fattura per gli studi in modalità fattura, che
// usano la stessa tabella): successivo a quella creata più di recente.
export const numeroNuovaProforma = (righe, annoOggi) =>
  numeroSuccessivo(righe, "numero_proforma", (r) => [r.created_at], annoOggi);

// N° fattura da proporre quando si segna pagata una proforma: successivo
// all'ultima fattura registrata (data pagamento, poi data creazione).
// Considera anche la tabella fatture, se usata.
export const numeroNuovaFattura = (proforme = [], fatture = [], annoOggi) =>
  numeroSuccessivo(
    [
      ...(proforme || []).map((p) => ({ numero: p.numero_fattura, quando: p.data_pagamento, created_at: p.created_at, deleted_at: p.deleted_at })),
      ...(fatture || []).map((f) => ({ numero: f.numero_fattura, quando: f.data_emissione, created_at: f.created_at, deleted_at: f.deleted_at })),
    ],
    "numero",
    (r) => [r.quando, r.created_at],
    annoOggi,
  );
