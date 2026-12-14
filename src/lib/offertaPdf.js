// ─────────────────────────────────────────────────────────────────────────────
// Generatore PDF dell'offerta di prestazioni professionali.
// Ricalca il modello "OFFERTA TIPO.docx"; intestazione, piè di pagina e font
// arrivano dalle impostazioni Report dello studio (studios.report_*).
// ─────────────────────────────────────────────────────────────────────────────
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { registerGroteskaFonts } from "../assets/fonts/groteskaFonts";
import { FIRMA_STUDIO_PNG, FIRMA_STUDIO_RATIO } from "../assets/firmaStudio";
import { buildFontSetter, urlToBase64, imageSize, drawFooters, NAVY } from "./pdfCommon";
import {
  resolveTemplate, PAGAMENTO_CHIUSURA,
  TESTI, STUDIO_NOME, compilaTesto, segmentaGrassetto, righeOpzionePagamento, testoVoce, etichettaSconto,
} from "./offertaTemplate";
import {
  sezioniAttive, vociAttive, importoSezione, importoVoce, calcolaTotali,
  euroSimbolo, numero2, importoInLettere, dataEstesa,
} from "./offertaModel";

registerGroteskaFonts();

const W = 210, H = 297, ML = 15, MR = 15, CW = W - ML - MR;
const FOOTER_H = 15;
const MAX_Y = H - FOOTER_H - 8;

export async function generaOffertaPdf({ offerta, studio, documento, modo = "salva" }) {
  const s = studio || {};
  const cfg = documento;
  const tpl = resolveTemplate(studio);
  const { BLOCCHI_FISSI, INQUADRAMENTO, MODALITA_PAGAMENTO } = tpl;
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const { setF, footerFont, footerFontStyle } = buildFontSetter(pdf, s);

  // ── Asset caricati una volta sola ──────────────────────────────────────────
  let logo = null;
  if (s.report_logo_url) {
    const b64 = await urlToBase64(s.report_logo_url, { maxPx: 600, format: "image/png" });
    if (b64) {
      const dim = await imageSize(b64);
      if (dim) logo = { b64, ratio: dim.w / dim.h };
    }
  }
  // Logo dedicato alla copertina (se impostato per lo studio); altrimenti il logo report.
  let coverLogo = logo;
  if (s.offerta_logo_url && s.offerta_logo_url !== s.report_logo_url) {
    const b64c = await urlToBase64(s.offerta_logo_url, { maxPx: 900, format: "image/png" });
    if (b64c) {
      const dimc = await imageSize(b64c);
      if (dimc) coverLogo = { b64: b64c, ratio: dimc.w / dimc.h };
    }
  }
  const logoSize = s.report_logo_size || "medium";
  const LOGO_MAX_W = logoSize === "small" ? 16 : logoSize === "large" ? 35 : 25;
  const LOGO_MAX_H = logoSize === "small" ? 10 : logoSize === "large" ? 20 : 14;

  const putLogo = (x2, y, maxW, maxH) => {
    if (!logo) return y;
    let w = maxW, h = maxW / logo.ratio;
    if (h > maxH) { h = maxH; w = maxH * logo.ratio; }
    try { pdf.addImage(logo.b64, "PNG", x2 - w, y, w, h, undefined, "FAST"); } catch { return y; }
    return y + h;
  };

  // ── Cursore di pagina ──────────────────────────────────────────────────────
  let y = 0;

  const testataPagina = () => {
    const bottom = putLogo(W - MR, 10, LOGO_MAX_W, LOGO_MAX_H);
    y = Math.max(bottom + 3, 18);
  };

  const nuovaPagina = () => { pdf.addPage(); testataPagina(); };

  const ensure = (h = 6) => { if (y + h > MAX_Y) nuovaPagina(); };

  // ── Primitive di testo ─────────────────────────────────────────────────────
  const paragrafo = (testo, {
    size = 9.5, weight = "book", zone = "body", color = [30, 30, 30],
    align = "justify", lineH = 5, spaceAfter = 0, maxW = CW, x = ML, keepTogether = false,
  } = {}) => {
    if (!testo) return;
    setF(weight, zone); pdf.setFontSize(size); pdf.setTextColor(...color);
    const lines = pdf.splitTextToSize(String(testo), maxW);
    // Tiene il paragrafo unito: se non entra nello spazio residuo, va a pagina nuova.
    if (keepTogether) ensure(lines.length * lineH);
    lines.forEach((line, idx) => {
      ensure(lineH);
      const isLast = idx === lines.length - 1;
      // Giustificato: distribuisce lo spazio extra tra le parole (non sull'ultima riga).
      if (align === "justify" && !isLast && /\s/.test(line.trim())) {
        const words = line.trim().split(/\s+/);
        const wordsW = words.reduce((a, w) => a + pdf.getTextWidth(w), 0);
        const gaps = words.length - 1;
        const extra = gaps > 0 ? Math.max(0, (maxW - wordsW) / gaps) : 0;
        let cx = x;
        words.forEach((w) => { pdf.text(w, cx, y); cx += pdf.getTextWidth(w) + extra; });
      } else {
        const al = align === "justify" ? "left" : align;
        const px = al === "center" ? x + maxW / 2 : al === "right" ? x + maxW : x;
        pdf.text(line, px, y, { align: al });
      }
      y += lineH;
    });
    y += spaceAfter;
  };

  // Testo con porzioni in grassetto (**…**), a capo automatico e giustificato.
  const paragrafoRicco = (testo, { size = 9.5, x = ML, maxW = CW, lineH = 5, color = [30, 30, 30], spaceAfter = 0, justify = true } = {}) => {
    const segs = segmentaGrassetto(testo);
    pdf.setFontSize(size); pdf.setTextColor(...color);

    // 1) Tokenizza mantenendo stile (bold) e larghezza di ogni token.
    const tokens = [];
    segs.forEach((seg) => {
      setF(seg.bold ? "bold" : "book");
      // "\n" = a capo scritto dall'utente: diventa un token di interruzione riga.
      seg.text.replace(/\r\n?/g, "\n").split(/(\n|[^\S\n]+)/).filter(t => t !== "").forEach((t) => {
        if (t === "\n") { tokens.push({ brk: true }); return; }
        tokens.push({ text: t, bold: seg.bold, space: /^\s+$/.test(t), w: pdf.getTextWidth(t) });
      });
    });

    // 2) Raggruppa i token in righe che stanno entro maxW.
    const lines = [];
    let cur = [], curW = 0;
    const trimTrailing = () => { while (cur.length && cur[cur.length - 1].space) { curW -= cur[cur.length - 1].w; cur.pop(); } };
    tokens.forEach((tok) => {
      if (tok.brk) { trimTrailing(); lines.push({ toks: cur, w: curW, hard: true }); cur = []; curW = 0; return; }
      if (tok.space) { if (cur.length) { cur.push(tok); curW += tok.w; } return; }
      if (curW + tok.w > maxW && cur.length) { trimTrailing(); lines.push({ toks: cur, w: curW }); cur = [tok]; curW = tok.w; }
      else { cur.push(tok); curW += tok.w; }
    });
    if (cur.length) { trimTrailing(); lines.push({ toks: cur, w: curW }); }

    // 3) Rende ogni riga; giustifica tutte tranne l'ultima.
    lines.forEach((ln, idx) => {
      ensure(lineH);
      const isLast = idx === lines.length - 1 || ln.hard; // riga chiusa da un a capo: non giustificata
      const spaces = ln.toks.filter(t => t.space).length;
      const extra = (justify && !isLast && spaces > 0) ? Math.max(0, (maxW - ln.w) / spaces) : 0;
      let cx = x;
      ln.toks.forEach((tok) => {
        if (tok.space) { cx += tok.w + extra; return; }
        setF(tok.bold ? "bold" : "book");
        pdf.text(tok.text, cx, y);
        cx += tok.w;
      });
      y += lineH;
    });
    y += spaceAfter;
  };

  // Pallino pieno disegnato: indipendente dai glifi disponibili nel font
  const pallino = (x, yy) => {
    pdf.setFillColor(30, 30, 30);
    pdf.circle(x, yy - 1.1, 0.7, "F");
  };

  const elenco = (voci, { size = 9.5, indent = 6, spaceBetween = 1.5 } = {}) => {
    voci.forEach((v) => {
      setF("book"); pdf.setFontSize(size);
      const righe = pdf.splitTextToSize(String(v).replace(/\*\*/g, ""), CW - indent).length;
      ensure(righe * 5 + 2);
      pdf.setTextColor(30, 30, 30);
      pallino(ML + 2, y);
      paragrafoRicco(v, { x: ML + indent, maxW: CW - indent, size });
      y += spaceBetween;
    });
  };

  const titoloCentrato = (testo, { size = 14, spaceBefore = 6, spaceAfter = 6 } = {}) => {
    ensure(spaceBefore + 16);
    y += spaceBefore;
    setF("book", "header"); pdf.setFontSize(size); pdf.setTextColor(30, 30, 30);
    pdf.text(testo, W / 2, y, { align: "center" });
    y += 4;
    pdf.setDrawColor(60, 60, 60); pdf.setLineWidth(0.4);
    pdf.line(ML, y, W - MR, y);
    y += spaceAfter;
  };

  const sottolinea = (testo, x, size, weight = "bold") => {
    setF(weight, "header"); pdf.setFontSize(size); pdf.setTextColor(30, 30, 30);
    pdf.text(testo, x, y);
    const w = pdf.getTextWidth(testo);
    pdf.setDrawColor(30, 30, 30); pdf.setLineWidth(0.3);
    pdf.line(x, y + 1, x + w, y + 1);
  };

  // ── PAGINA DI COPERTINA ────────────────────────────────────────────────────
  if (cfg.copertina) {
    let cy = 62;
    if (coverLogo) {
      const maxW = 110, maxH = 50;
      let w = maxW, h = maxW / coverLogo.ratio;
      if (h > maxH) { h = maxH; w = maxH * coverLogo.ratio; }
      try { pdf.addImage(coverLogo.b64, "PNG", (W - w) / 2, cy, w, h, undefined, "FAST"); } catch {}
      cy += h + 12;
    }
    const dest = cfg.destinatario || {};
    // In copertina il nome è sempre la società del cliente (campo Cliente).
    const coverNome = offerta?.cliente || dest.nome;
    setF("book", "header"); pdf.setFontSize(13); pdf.setTextColor(30, 30, 30);
    if (coverNome)      { pdf.text(coverNome, W / 2, cy, { align: "center" }); cy += 7; }
    if (dest.indirizzo) { pdf.text(dest.indirizzo, W / 2, cy, { align: "center" }); cy += 7; }
    cy += 2;
    pdf.setDrawColor(30, 30, 30); pdf.setLineWidth(0.4);
    pdf.line(W / 2 - 65, cy, W / 2 + 65, cy);
    cy += 10;
    pdf.text(offerta?.numero_offerta || "", W / 2, cy, { align: "center" }); cy += 7;
    pdf.text(TESTI.copertinaSottotitolo, W / 2, cy, { align: "center" });
    nuovaPagina();
  } else {
    testataPagina();
  }

  // ── LETTERA DI ACCOMPAGNAMENTO ─────────────────────────────────────────────
  y = Math.max(y, 40);
  paragrafo(`${cfg.luogo || "Milano"} lì, ${dataEstesa(cfg.data)}`, { align: "right", size: 10, weight: "book" });
  y += 6;

  const oggettoRiga = `${offerta?.numero_offerta || "OFF."} PRESTAZIONI PROFESSIONALI PER ${(cfg.oggettoIncarico || "").toUpperCase()}`;
  paragrafo(oggettoRiga, { size: 10.5, weight: "book", zone: "header", spaceAfter: 3 });
  pdf.setDrawColor(60, 60, 60); pdf.setLineWidth(0.4);
  pdf.line(ML, y, W - MR, y);
  y += 7;

  paragrafo(TESTI.oggetto, { spaceAfter: 6 });

  const dest = cfg.destinatario || {};
  paragrafo(`${dest.appellativo || "Spettabile"} ${dest.nome || ""},`, { spaceAfter: 6 });

  const _cf = (dest.cf || "").trim(), _piva = (dest.piva || "").trim();
  const _cfPivaUguali = _cf && _piva && _cf === _piva;
  const dettagli = [
    dest.sede  ? `con sede in ${dest.sede}` : null,
    _cfPivaUguali ? `C.F. e P.IVA ${_cf}` : (_cf ? `C.F. ${_cf}` : null),
    _cfPivaUguali ? null : (_piva ? `P.IVA ${_piva}` : null),
  ].filter(Boolean).join(", ");
  paragrafo(
    `circa la manifestata necessità ${cfg.necessita || ""}${dettagli ? ", " + dettagli : ""}, si inoltra nostra miglior offerta per le competenze richieste.`,
    { spaceAfter: 6 }
  );
  paragrafo(TESTI.saluti, { spaceAfter: 6 });
  paragrafo(STUDIO_NOME, { spaceAfter: 2 });

  if (cfg.firma) {
    ensure(24);
    const fw = 40, fh = fw / FIRMA_STUDIO_RATIO;
    try { pdf.addImage(FIRMA_STUDIO_PNG, "PNG", ML, y, fw, fh, undefined, "FAST"); } catch {}
    y += fh + 4;
  }

  // ── STRUTTURA DELL'OFFERTA ─────────────────────────────────────────────────
  nuovaPagina();
  setF("book", "header"); pdf.setFontSize(16); pdf.setTextColor(30, 30, 30);
  pdf.text(TESTI.strutturaTitolo, W / 2, y + 4, { align: "center" });
  y += 8;
  pdf.setDrawColor(60, 60, 60); pdf.setLineWidth(0.4);
  pdf.line(ML, y, W - MR, y);
  y += 10;

  if (cfg.inquadramento?.attivo) {
    sottolinea(INQUADRAMENTO.titolo, ML, 11);
    y += 7;
    paragrafo((cfg.inquadramento.testoLibero || "").trim() || compilaTesto(INQUADRAMENTO.testo, cfg.inquadramento.campi), { spaceAfter: 6 });
  }

  const attive = sezioniAttive(cfg, tpl);

  attive.forEach((sez) => {
    ensure(30);   // il titolo non resta orfano in fondo alla pagina
    y += 3;
    sottolinea(`(${sez.lettera}) ${sez.titolo}`, ML, 10.5);
    y += 7;

    // Descrizione della sezione (PM / DL): paragrafo senza pallino, allineato
    // al testo delle voci.
    if (sez.descrizione) {
      paragrafoRicco(sez.descrizione, { x: ML + 10, maxW: CW - 10 });
      y += 4;
    }

    vociAttive(sez, cfg).forEach((gruppo) => {
      if (gruppo.label) {
        ensure(8);
        sottolinea(gruppo.label, ML + 4, 9.5, "regular");
        y += 6;
      }
      gruppo.voci.forEach((v) => {
        const vc = cfg.sezioni[sez.id].voci[v.id] || {};
        const testo = testoVoce(v, vc);
        const conPrezzo = sez.modoPrezzo === "voci" && v.prezzo;

        // Riserva lo spazio per testo + eventuale riga prezzo: evita che
        // l'importo finisca da solo in cima alla pagina successiva.
        setF("book"); pdf.setFontSize(9.5);
        const righe = pdf.splitTextToSize(testo.replace(/\*\*/g, ""), CW - 10).length;
        ensure(righe * 5 + (conPrezzo ? 7 : 0) + 2);

        pdf.setTextColor(30, 30, 30);
        pallino(ML + 5, y);
        paragrafoRicco(testo, { x: ML + 10, maxW: CW - 10 });

        if (conPrezzo) {
          // Per le voci "cad." si moltiplica unitario × quantità e si mostra solo
          // il costo finale (senza "Cad."). Le altre voci valgono il loro importo.
          setF("bold"); pdf.setFontSize(9.5); pdf.setTextColor(30, 30, 30);
          pdf.text(`€ ${numero2(importoVoce(v, vc))}`, W - MR, y, { align: "right" });
          y += 5;
        }
        y += 2;
      });
      y += 2;
    });
  });

  // ── BLOCCHI DI TESTO FISSO (su nuovo foglio) ───────────────────────────────
  const blocchiAttivi = BLOCCHI_FISSI.filter(b => cfg.blocchi?.[b.id]);
  if (blocchiAttivi.length > 0) {
    nuovaPagina();
    blocchiAttivi.forEach((b, bi) => {
      // Misura l'altezza dell'intero blocco (titolo + paragrafi + elenco) per
      // non spezzarlo su due pagine: se non entra nello spazio residuo e la
      // pagina ha già del contenuto, si va a pagina nuova con tutto il blocco.
      setF("book", "body"); pdf.setFontSize(9.5);
      let corpoH = 0;
      (b.paragrafi || []).forEach(p => {
        corpoH += pdf.splitTextToSize(String(p), CW).length * 5 + 1;
      });
      if (b.elenco?.length) {
        corpoH += 1;
        b.elenco.forEach(v => {
          corpoH += pdf.splitTextToSize(String(v).replace(/\*\*/g, ""), CW - 6).length * 5 + 1.5;
        });
      }
      const titoloH = 15;              // titolo centrato + riga + spazi
      let spBefore = bi === 0 ? 2 : 10;
      if (titoloH + corpoH + spBefore > MAX_Y - y && y > 40) { nuovaPagina(); spBefore = 2; }
      titoloCentrato(b.titolo, { spaceBefore: spBefore, spaceAfter: 7 });
      // Paragrafi interni senza spazio tra loro: leggono come un testo unico.
      b.paragrafi.forEach(p => paragrafo(p, { spaceAfter: 0, keepTogether: true }));
      if (b.elenco?.length) { y += 1; elenco(b.elenco); }
    });
  }

  // ── COMPENSI E ONERI (su nuovo foglio) ─────────────────────────────────────
  const tot = calcolaTotali(cfg, tpl);
  nuovaPagina();
  titoloCentrato(TESTI.compensiTitolo, { spaceBefore: 2, spaceAfter: 8 });

  // Font della tabella: coerente con la zona body del report (tutta non in grassetto)
  setF("book"); const tblBook = pdf.getFont().fontName;

  autoTable(pdf, {
    startY: y,
    theme: "plain",
    margin: { left: ML, right: MR },
    body: [
      ...tot.righe.map(r => [`(${r.lettera})`, r.titolo, euroSimbolo(r.importo)]),
      ["", TESTI.totaleLabel, euroSimbolo(tot.lordo)],
      ...(tot.scontato ? [
        ["", etichettaSconto(tot.sconto, tot.scontoFisso, euroSimbolo), `- ${euroSimbolo(Math.round((tot.lordo - tot.totale) * 100) / 100)}`],
        ["", `${TESTI.totaleLabel} SCONTATO`, euroSimbolo(tot.totale)],
      ] : []),
    ],
    columnStyles: {
      0: { cellWidth: 14, halign: "left" },
      1: { cellWidth: "auto" },
      2: { cellWidth: 34, halign: "right" },
    },
    bodyStyles: {
      font: tblBook,
      fontStyle: "normal",
      fontSize: 9.5,
      textColor: [30, 30, 30],
      cellPadding: { top: 3.5, bottom: 3.5, left: 1, right: 1 },
      lineWidth: { bottom: 0.2 },
      lineColor: [210, 210, 210],
    },
    didParseCell: (data) => {
      // Righe di totale (lordo e, se c'è lo sconto, totale scontato): riga sopra.
      const ultima = data.row.index === tot.righe.length || (tot.scontato && data.row.index === tot.righe.length + 2);
      if (data.column.index === 0) data.cell.styles.fontSize = 8;
      if (ultima) data.cell.styles.lineWidth = { top: 0.5, bottom: 0 };
    },
    tableLineWidth: 0,
  });
  y = pdf.lastAutoTable.finalY + 9;

  paragrafo(
    `In base alle prestazioni professionali descritte ed elencate è calcolata una parcella di euro ${numero2(tot.lordo)} (${importoInLettere(tot.lordo)}).`,
    { spaceAfter: 3 }
  );
  paragrafo(TESTI.chiusuraNonConvenuto, { spaceAfter: 7 });

  let etichettaTotale = TESTI.totaleLabel;
  if (tot.scontato) etichettaTotale += ` a seguito di ${TESTI.scontoVoce}`;

  ensure(12);
  paragrafoRicco(
    `**${etichettaTotale}: ${euroSimbolo(tot.totale)} (${importoInLettere(tot.totale)}) esclusi oneri fiscali e contributi integrativi.**`,
    { size: 10.5, spaceAfter: 4 }
  );

  // ── MODALITÀ E SCADENZE DI PAGAMENTO ───────────────────────────────────────
  const opzioni = MODALITA_PAGAMENTO.filter(o => (cfg.pagamento?.opzioni || []).includes(o.id));
  if (opzioni.length > 0 || cfg.pagamento?.testoLibero) {
    titoloCentrato(TESTI.pagamentiTitolo, { spaceBefore: 8, spaceAfter: 7 });
    // Opzione a rate (C): una riga per ogni rata; le altre opzioni una voce ciascuna.
    if (opzioni.length > 0) elenco(opzioni.flatMap(o => righeOpzionePagamento(o, cfg.pagamento)));
    if (cfg.pagamento?.testoLibero) { y += 2; paragrafo(cfg.pagamento.testoLibero, { spaceAfter: 2 }); }
    y += 4;
    paragrafo(PAGAMENTO_CHIUSURA, { spaceAfter: 8 });
  }

  // ── ACCETTAZIONE ───────────────────────────────────────────────────────────
  ensure(34);
  paragrafo(TESTI.accettazione, { weight: "bold", zone: "header", size: 10, spaceAfter: 5 });
  setF("book"); pdf.setFontSize(9.5); pdf.setTextColor(30, 30, 30);
  pdf.text(TESTI.accettazioneSx, ML, y);
  pdf.text(TESTI.accettazioneDx, W / 2 + 15, y);
  y += 4;
  if (cfg.firma) {
    const fw = 40, fh = fw / FIRMA_STUDIO_RATIO;
    try { pdf.addImage(FIRMA_STUDIO_PNG, "PNG", W / 2 + 15, y, fw, fh, undefined, "FAST"); } catch {}
    y += fh;
  }

  // ── Piè di pagina su tutte le pagine ───────────────────────────────────────
  drawFooters(pdf, s, {
    ml: ML, mr: MR, W, pageH: H, footerH: FOOTER_H,
    footerFont, footerFontStyle,
    fallbackTitle: "Offerta di prestazioni professionali",
    line: false,
  });

  const nomeFile = `${(offerta?.numero_offerta || "offerta").replace(/[^a-zA-Z0-9_\-. ]/g, "")} - ${(offerta?.nome_offerta || "").replace(/[^a-zA-Z0-9_\-. ]/g, "")}`.trim() || "offerta";
  if (modo === "anteprima") return pdf.output("bloburl");
  pdf.save(`${nomeFile}.pdf`);
  return null;
}
