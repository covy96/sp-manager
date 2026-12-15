// Calcolo parametrico del compenso di Direzione Lavori e Project Management
// (D.M. Giustizia 17/06/2016), stesso schema del foglio "Integrazione compenso
// DL PM": CP = V · G · Q · P con P = 0,03 + 10 / V^0,4, calcolato separatamente
// per opere edili e impianti. Il PM non ha voce nel D.M.: è una percentuale
// dell'importo lavori. Lo sconto (affinità/contestualità) vale per entrambi.

export const COMPENSO_DEFAULT = {
  edili: "",
  impianti: "",
  settimane: "",
  gEdilizia: 0.95,  // tav. Z-1, edilizia media
  gImpianti: 0.85,  // IA.02 meccanici/clima (1,15 se elettrici)
  qDl: 0.32,        // tav. Z-2, QcI.01 Direzione Lavori
  aliquotaPm: 1.5,  // % dell'importo lavori (prassi 1–2%)
  sconto: 20,       // % (consigliato 15–25%)
};

const num = (v) => {
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const r2 = (n) => Math.round(n * 100) / 100;

// Parametro base P del D.M.; 0 se l'importo è nullo.
export function parametroP(v) {
  const V = num(v);
  return V > 0 ? 0.03 + 10 / Math.pow(V, 0.4) : 0;
}

// Compenso DL di una categoria: V · P · G · Q.
export function compensoCategoria(v, g, q) {
  const V = num(v);
  return V > 0 ? V * parametroP(V) * num(g) * num(q) : 0;
}

export function calcolaCompensoDlPm(input = {}) {
  const d = { ...COMPENSO_DEFAULT, ...input };
  const edili = Math.max(0, num(d.edili));
  const impianti = Math.max(0, num(d.impianti));
  const importo = edili + impianti;
  const sconto = Math.min(100, Math.max(0, num(d.sconto))) / 100;
  const settimane = Math.max(0, num(d.settimane));

  const dlEdili = compensoCategoria(edili, d.gEdilizia, d.qDl);
  const dlImpianti = compensoCategoria(impianti, d.gImpianti, d.qDl);
  const dlLordo = dlEdili + dlImpianti;
  const pmLordo = importo * num(d.aliquotaPm) / 100;

  const dl = r2(dlLordo * (1 - sconto));
  const pm = r2(pmLordo * (1 - sconto));
  const totale = r2(dl + pm);

  return {
    importo,
    pEdili: parametroP(edili),
    pImpianti: parametroP(impianti),
    dlEdili: r2(dlEdili),
    dlImpianti: r2(dlImpianti),
    dlLordo: r2(dlLordo),
    pmLordo: r2(pmLordo),
    scontoImporto: r2((dlLordo + pmLordo) * sconto),
    dl,
    pm,
    totale,
    settimanale: settimane > 0 ? r2(totale / settimane) : 0,
  };
}
