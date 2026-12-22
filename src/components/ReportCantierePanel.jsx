import { useEffect, useState, useCallback, useRef } from "react";
import GlidePills from "./GlidePills";
import Toggle from "./Toggle";
import ProgressLabel from "./ProgressLabel";
import { jsPDF } from "jspdf";
import { useProjectTool, ToolModal, ToolPill } from "./ProjectTools";
import autoTable from "jspdf-autotable";
import { supabase } from "../lib/supabase";
import { useTheme } from "../contexts/ThemeContext";
import { registerGroteskaFonts, GROTESKA_VARIANTS } from "../assets/fonts/groteskaFonts";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import { useEscKey } from "../hooks/useEscKey";
import { handleListKeyDown } from "../lib/listKeyDown";
import { useStudio } from "../hooks/useStudio";
import SlidingTabs from "./SlidingTabs";
import { FormRow, FormGroup, inputPiatto } from "./FormRows";
import { useIsMobile } from "../hooks/useIsMobile";
import { condividiFile, scaricaFile } from "../lib/condividiFile";
import { salvaInCoda, leggiDaCoda, elencoCoda, ascoltaCoda, erroreDiRete, sincronizzaCoda } from "../lib/offlineOutbox";
import BodyPortal from "./BodyPortal";

// Registra i font Groteska globalmente (una volta sola)
registerGroteskaFonts();

// ── helpers ──────────────────────────────────────────────────────────────────
const FL = ({ children, required }) => {
  const { T } = useTheme();
  return (
    <div style={{ fontFamily:"var(--font-ui)", fontSize: 13, color:T.muted, marginBottom:6 }}>
      {children}{required && <span style={{ color:'#ef4444', marginLeft:2 }}>*</span>}
    </div>
  );
};

const inputCss = (T) => ({
  width:'100%', padding:'9px 12px', boxSizing:'border-box',
  border:`1px solid ${T.border}`, borderRadius: 10, background:T.inputBg, color:T.ink,
  fontSize:14, fontFamily:"var(--font-ui)", outline:'none',
});

const Btn = ({ children, onClick, disabled, ghost, danger, style={} }) => {
  const { T } = useTheme();
  if (ghost) return (
    <button onClick={onClick} disabled={disabled} style={{
      background:'transparent', border:`1px solid ${danger ? '#ef4444' : T.border}`, borderRadius: 99,
      color: danger ? '#ef4444' : T.ink,
      fontFamily:"var(--font-ui)", fontSize: 14, padding:'9px 18px', cursor:disabled?'not-allowed':'pointer',
      opacity:disabled?0.5:1, ...style,
    }}>{children}</button>
  );
  return (
    <button onClick={onClick} disabled={disabled} style={{
      background:T.navy, color:'#fff', border:'none', borderRadius: 99, fontWeight: 600,
      fontFamily:"var(--font-ui)", fontSize: 14,
      padding:'9px 20px', cursor:disabled?'not-allowed':'pointer', opacity:disabled?0.6:1, ...style,
    }}>{children}</button>
  );
};

// Datetime helpers
const toInputDt = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = n => String(n).padStart(2,"0");
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromInputDt = (v) => v ? new Date(v).toISOString() : new Date().toISOString();
const formatDt = (iso) => {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("it-IT", { day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit" });
};

// Comprime un File immagine prima dell'upload (max 1800px, qualità 0.82)
async function compressImage(file, maxPx = 1800, quality = 0.82) {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { naturalWidth: w, naturalHeight: h } = img;
      if (w > maxPx || h > maxPx) {
        if (w > h) { h = Math.round(h * maxPx / w); w = maxPx; }
        else       { w = Math.round(w * maxPx / h); h = maxPx; }
      }
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      canvas.getContext("2d").drawImage(img, 0, 0, w, h);
      canvas.toBlob(blob => resolve(blob || file), "image/jpeg", quality);
    };
    img.onerror = () => resolve(file);
    img.src = url;
  });
}

// Carica un'immagine da URL come base64 (per jsPDF)
// Usa canvas per evitare problemi CORS con Supabase Storage
async function urlToBase64(url, { maxPx = 1200, quality = 0.78, format = "image/jpeg" } = {}) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        let w = img.naturalWidth  || img.width;
        let h = img.naturalHeight || img.height;
        if (w > maxPx || h > maxPx) {
          if (w > h) { h = Math.round(h * maxPx / w); w = maxPx; }
          else       { w = Math.round(w * maxPx / h); h = maxPx; }
        }
        const canvas = document.createElement("canvas");
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (format === "image/jpeg") {
          // sfondo bianco: il JPEG non supporta trasparenza
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, w, h);
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL(format, quality));
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    // Cache-bust per forzare il re-fetch con crossOrigin
    img.src = url.includes("?") ? url + "&_cb=" + Date.now() : url + "?_cb=" + Date.now();
  });
}

// ── PDF generator ─────────────────────────────────────────────────────────────
// Usa lo snapshot salvato nel report se disponibile, altrimenti le impostazioni correnti
async function generatePdf({ report, project, studio, fotos = [], modo = "download" }) {
  const s = report.header_snapshot ? { ...studio, ...report.header_snapshot } : studio;
  const doc = new jsPDF({ orientation:"portrait", unit:"mm", format:"a4" });
  const W = 210, ml = 20, mr = 20, cw = W - ml - mr;
  const PAGE_H = 297, FOOTER_H = 15;
  const maxY = PAGE_H - FOOTER_H - 10;
  let y = 18;

  // ── Font setup ───────────────────────────────────────────────────
  const footerFontKey  = s?.report_footer_font || "helvetica";
  const groteskaFooter = GROTESKA_VARIANTS.find(g => g.key === footerFontKey);
  const footerFont      = groteskaFooter ? groteskaFooter.family : footerFontKey;
  const footerFontStyle = groteskaFooter ? groteskaFooter.style  : "normal";

  // Header usa sempre Groteska se selezionato; body solo se switch attivo
  const headerEnabled = !!groteskaFooter;
  const bodyEnabled   = s?.report_body_font_enabled && groteskaFooter;
  // Mappa: peso → nome font Groteska
  const gBold    = "Groteska-Bold";
  const gRegular = "Groteska-Regular";
  const gBook    = "Groteska-Book";
  const gLight   = "Groteska-Light";
  // Helper: imposta font (usa Groteska se bodyEnabled, altrimenti helvetica)
  // setF(weight, zone) — zone: "header" usa sempre Groteska se selezionato
  //                                   "body" usa Groteska solo se switch attivo
  const setF = (weight, zone="body") => {
    const useG = zone === "header" ? headerEnabled : bodyEnabled;
    if (useG) {
      const fam = weight === "bold" ? gBold : weight === "regular" ? gRegular : weight === "book" ? gBook : gLight;
      doc.setFont(fam, "normal");
    } else {
      doc.setFont("helvetica", weight === "bold" ? "bold" : "normal");
    }
  };

  // ── Logo (destra) ─────────────────────────────────────────────────
  let logoBottomY = y;
  if (s?.report_logo_url) {
    const b64 = await urlToBase64(s.report_logo_url, { maxPx: 600, format: "image/png" });
    if (b64) {
      try {
        const imgEl = await new Promise(res => {
          const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null);
          i.src = b64;
        });
        if (imgEl) {
          // Dimensione logo in base all'impostazione (default: medio = 25mm)
          const logoSize = s?.report_logo_size || "medium";
          const maxW = logoSize === "small" ? 16 : logoSize === "large" ? 35 : 25;
          const maxH = logoSize === "small" ? 10 : logoSize === "large" ? 20 : 14;
          const ratio = imgEl.naturalWidth / imgEl.naturalHeight;
          let w = maxW, h = maxW / ratio;
          if (h > maxH) { h = maxH; w = maxH * ratio; }
          doc.addImage(b64, "PNG", W - mr - w, y - 2, w, h, undefined, "FAST");
          logoBottomY = y - 2 + h;
        }
      } catch {}
    }
  }

  // ── Nome studio + testo intestazione (sinistra) ──────────────────
  setF("bold","header"); doc.setFontSize(13); doc.setTextColor(19, 49, 92);
  const headerName = s?.report_header_name ?? "";
  if (headerName) { doc.text(headerName, ml, y); y += 5; }

  const headerText = s?.report_header_text?.trim() || "";
  if (headerText) {
    setF("light","header"); doc.setFontSize(8.5); doc.setTextColor(80, 80, 80);
    const maxTextW = s?.report_logo_url ? cw - 50 : cw;
    doc.splitTextToSize(headerText, maxTextW).forEach(line => { doc.text(line, ml, y); y += 4.5; });
  }

  // La linea scende sotto il punto più basso tra testo e logo
  y = Math.max(y + 3, logoBottomY + 4);
  doc.setDrawColor(19, 49, 92);
  doc.setLineWidth(0.5);
  doc.line(ml, y, W - mr, y);
  y += 10;

  // ── Titolo PDF ───────────────────────────────────────────────────
  const pdfTitle = (report.titolo || "Report di Cantiere").toUpperCase();
  setF("bold","header"); doc.setFontSize(15); doc.setTextColor(19, 49, 92);
  doc.text(pdfTitle, W / 2, y, { align:"center" });
  y += 12;

  // ── Metadati ─────────────────────────────────────────────────────
  const meta = [
    ["Progetto",       project?.name || "—"],
    ["Committente",    project?.client || "—"],
    ["Luogo",          report.luogo || project?.address || "—"],
    ["Data e ora",     formatDt(report.data_ora)],
    ["Sopralluogo N.", String(report.numero)],
  ];
  doc.setFontSize(9.5); doc.setTextColor(30, 30, 30);
  meta.forEach(([k, v]) => {
    setF("regular"); doc.text(`${k}:`, ml, y);
    setF("book");    doc.text(v, ml + 38, y);
    y += 6;
  });
  y += 4;

  // ── Tabella presenti — stile minimal ─────────────────────────────
  const presenti = Array.isArray(report.presenti) ? report.presenti : [];
  if (presenti.length > 0) {
    const tblFont  = bodyEnabled   ? gBook    : "helvetica";
    const tblLFont = headerEnabled ? gRegular : "helvetica"; // etichette colonna
    autoTable(doc, {
      startY: y,
      theme: "plain",
      margin: { left: ml, right: mr },
      head: [["FIGURA", "AZIENDA / REFERENTE", "EMAIL", "TELEFONO"]],
      body: presenti.map(p => [
        p.figura || "—",
        [p.azienda, p.referente].filter(Boolean).join(" / ") || "—",
        p.email || "—",
        p.telefono || "—",
      ]),
      headStyles: {
        font: tblLFont,
        fontStyle: "normal",
        fontSize: 9,
        textColor: [160, 160, 160],
        cellPadding: { top: 3, bottom: 5, left: 2, right: 2 },
        lineWidth: { bottom: 0.4 },
        lineColor: [200, 200, 200],
      },
      bodyStyles: {
        font: tblFont,
        fontStyle: "normal",
        fontSize: 10,
        textColor: [30, 30, 30],
        cellPadding: { top: 5, bottom: 5, left: 2, right: 2 },
        lineWidth: { bottom: 0.2 },
        lineColor: [230, 230, 230],
      },
      alternateRowStyles: {},   // nessun riempimento alternato
      tableLineWidth: 0,        // nessun bordo esterno
    });
    y = doc.lastAutoTable.finalY + 10;
  }

  // ── Contenuto ────────────────────────────────────────────────────
  const newPageIfNeeded = (neededH = 6) => {
    if (y + neededH > maxY) { doc.addPage(); y = 20; return true; }
    return false;
  };

  if (report.contenuto?.trim()) {
    newPageIfNeeded(14);
    setF("regular"); doc.setFontSize(9); doc.setTextColor(19, 49, 92);
    doc.text("REPORT", ml, y);
    y += 5;
    setF("book"); doc.setFontSize(9.5); doc.setTextColor(30, 30, 30);
    doc.splitTextToSize(report.contenuto, cw).forEach(line => {
      newPageIfNeeded(6);
      doc.text(line, ml, y); y += 5.5;
    });
  }

  // ── Foto ──────────────────────────────────────────────────────────
  // Pagine libere (nessun testo): orizzontali 2 per pagina affiancate,
  //   verticali 2 per riga e max 4 per pagina (2 righe).
  // Con testo: orizzontali larghezza piena, verticali 2 per riga.
  if (fotos.length > 0) {
    newPageIfNeeded(20);
    y += 6;
    setF("regular","header"); doc.setFontSize(9); doc.setTextColor(19, 49, 92);
    doc.text("FOTO", ml, y);
    y += 6;

    const loaded = await Promise.all(fotos.map(async f => {
      const b64 = await urlToBase64(f.url);
      if (!b64) return null;
      const dims = await new Promise(res => {
        const i = new Image();
        i.onload = () => res({ w: i.naturalWidth, h: i.naturalHeight });
        i.onerror = () => res(null);
        i.src = b64;
      });
      return { b64, dims };
    }));

    const gapX = 6;
    const items = loaded.filter(Boolean);
    const hasContent = !!report.contenuto?.trim();

    const renderOne = (b64, x, w, h) => {
      if (b64) { try { doc.addImage(b64, "JPEG", x, y, w, h, undefined, "FAST"); } catch {} }
      else { doc.setDrawColor(220,220,220); doc.setLineWidth(0.3); doc.rect(x, y, w, h); }
    };

    if (!hasContent) {
      // ── PAGINE LIBERE ──
      // Orizzontali: 2 affiancate per pagina
      // Verticali: 2 per riga, 4 per pagina (2 righe)
      let i = 0;
      let portraitRowsOnPage = 0;

      while (i < items.length) {
        const cur = items[i];
        const isLandscape = cur.dims.w >= cur.dims.h;

        if (isLandscape) {
          portraitRowsOnPage = 0;
          const next = items[i + 1];
          const nextIsLandscape = next && next.dims.w >= next.dims.h;

          if (nextIsLandscape) {
            // 2 orizzontali affiancate
            const w = (cw - gapX) / 2;
            const h1 = w * (cur.dims.h / cur.dims.w);
            const h2 = w * (next.dims.h / next.dims.w);
            const rowH = Math.max(h1, h2);
            newPageIfNeeded(rowH + 5);
            renderOne(cur.b64, ml, w, h1);
            renderOne(next.b64, ml + w + gapX, w, h2);
            y += rowH + 5;
            i += 2;
          } else {
            // Orizzontale sola: larghezza piena
            const h = cw * (cur.dims.h / cur.dims.w);
            newPageIfNeeded(h + 5);
            renderOne(cur.b64, ml, cw, h);
            y += h + 5;
            i++;
          }
        } else {
          // Verticale: 2 per riga, poi controlla limite pagina
          const next = items[i + 1];
          const nextIsPortrait = next && next.dims.w < next.dims.h;
          const w = (cw - gapX) / 2;

          if (nextIsPortrait) {
            const hL = w * (cur.dims.h / cur.dims.w);
            const hR = w * (next.dims.h / next.dims.w);
            const rowH = Math.max(hL, hR);
            newPageIfNeeded(rowH + 5);
            renderOne(cur.b64, ml, w, hL);
            renderOne(next.b64, ml + w + gapX, w, hR);
            y += rowH + 5;
            i += 2;
          } else {
            // Verticale sola (ultima o seguita da orizzontale)
            const h = w * (cur.dims.h / cur.dims.w);
            newPageIfNeeded(h + 5);
            renderOne(cur.b64, ml, w, h);
            y += h + 5;
            i++;
          }
          portraitRowsOnPage++;
          // Dopo 2 righe di verticali (4 foto), nuova pagina
          if (portraitRowsOnPage >= 2 && i < items.length) {
            doc.addPage(); y = 20;
            portraitRowsOnPage = 0;
          }
        }
      }
    } else {
      // ── CON TESTO ──
      // Orizzontali: larghezza piena (1 per riga)
      // Verticali: 2 per riga
      let pendingPortrait = null;

      const flushPending = () => {
        if (!pendingPortrait) return;
        const w = (cw - gapX) / 2;
        const h = w * (pendingPortrait.dims.h / pendingPortrait.dims.w);
        newPageIfNeeded(h + 5);
        renderOne(pendingPortrait.b64, ml, w, h);
        y += h + 5;
        pendingPortrait = null;
      };

      for (const { b64, dims } of items) {
        const isLandscape = dims.w >= dims.h;
        if (isLandscape) {
          flushPending();
          const h = cw * (dims.h / dims.w);
          newPageIfNeeded(h + 5);
          renderOne(b64, ml, cw, h);
          y += h + 5;
        } else {
          if (pendingPortrait) {
            const w = (cw - gapX) / 2;
            const hL = w * (pendingPortrait.dims.h / pendingPortrait.dims.w);
            const hR = w * (dims.h / dims.w);
            const rowH = Math.max(hL, hR);
            newPageIfNeeded(rowH + 5);
            renderOne(pendingPortrait.b64, ml, w, hL);
            renderOne(b64, ml + w + gapX, w, hR);
            y += rowH + 5;
            pendingPortrait = null;
          } else {
            pendingPortrait = { b64, dims };
          }
        }
      }
      flushPending();
    }
  }

  // ── Footer personalizzato su ogni pagina ──────────────────────────
  const fLeft   = s?.report_footer_left   || "";
  const fCenter = s?.report_footer_center || "";
  const fRight  = s?.report_footer_right  || "";
  const tot = doc.getNumberOfPages();

  for (let i = 1; i <= tot; i++) {
    doc.setPage(i);
    const fy = PAGE_H - FOOTER_H;
    doc.setDrawColor(200,200,200); doc.setLineWidth(0.3);
    doc.line(ml, fy, W - mr, fy);
    doc.setFont(footerFont, footerFontStyle); doc.setFontSize(7.5); doc.setTextColor(140,140,140);

    // Sostituisce {pagina} e {totale} e gestisce i ritorni a capo
    const replace = (str) => str.replace(/\{pagina\}/g, i).replace(/\{totale\}/g, tot);
    const drawFooterLines = (text, x, align) => {
      const lines = replace(text).split("\n");
      lines.forEach((line, li) => doc.text(line, x, fy + 5 + li * 4, { align }));
    };

    if (fLeft)   drawFooterLines(fLeft,   ml,      "left");
    if (fCenter) drawFooterLines(fCenter, W / 2,   "center");
    if (fRight)  drawFooterLines(fRight,  W - mr,  "right");

    // Fallback se tutti e tre vuoti
    if (!fLeft && !fCenter && !fRight) {
      const fn = s?.report_header_name ?? s?.name ?? "";
      doc.text(`${fn}${fn ? " — " : ""}Report di Cantiere`, ml, fy + 5);
      doc.text(`Pagina ${i} di ${tot}`, W - mr, fy + 5, { align:"right" });
    }
  }

  const safeTitle = (report.titolo || "report").replace(/[^a-zA-Z0-9_\-\. ]/g,"").trim() || "report";
  // modo "file": ritorna il PDF come File (per la condivisione dal telefono)
  if (modo === "file") return new File([doc.output("blob")], `${safeTitle}.pdf`, { type: "application/pdf" });
  doc.save(`${safeTitle}.pdf`);
}

const IconaCondividi = ({ size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12"/><polyline points="8 7 12 3 16 7"/><path d="M8 11H6a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-2"/></svg>
);

// ── MAIN COMPONENT ────────────────────────────────────────────────────────────
const emptyForm = (address = "") => ({
  nome_interno: "",
  titolo: "",
  luogo: address,
  data_ora: new Date().toISOString(),
  contenuto: "",
  presenti: [],
});

export default function ReportCantierePanel({ projectId, studioId, canManage = false, openSignal, newSignal }) {
  const isMobile = useIsMobile();
  const { T, isDark } = useTheme();
  const inputSt = inputCss(T);
  const fileRef = useRef(null);
  const { teamMember } = useStudio();

  const tool = useProjectTool("report");
  const { open, setOpen } = tool;
  useBodyScrollLock(tool.modal);
  // apertura esterna (dal Centro documenti)
  useEffect(() => { if (openSignal) setOpen(true); }, [openSignal]);
  // "list" | "form" | "header" | "preview"
  const [view, setView]           = useState("list");
  const viewRef = useRef("list");
  const setViewTracked = (v) => { viewRef.current = v; setView(v); };
  useEscKey(() => {
    if (viewRef.current !== "list") {
      setViewTracked("list"); setEditingId(null); setPreviewReport(null);
    } else if (tool.modal) {
      setOpen(false); setViewTracked("list"); setEditingId(null); setPreviewReport(null);
    }
  }, open);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [project, setProject] = useState(null);
  const [studio, setStudio]   = useState(null);
  const [contacts, setContacts] = useState([]);
  const [editingId, setEditingId] = useState(null);
  const [menuReport, setMenuReport] = useState(null);
  // Condividi PDF: id del report in preparazione + file pronto se Safari chiede un nuovo tocco
  const [shareBusy, setShareBusy] = useState(null);
  const [shareReady, setShareReady] = useState(null);
  const [shareMsg, setShareMsg] = useState("");
  const shareReport = async (r) => {
    if (shareBusy) return;
    setShareBusy(r.id); setShareMsg("");
    try {
      const { data:rf } = await supabase.from("report_cantiere_foto").select("*").eq("report_id",r.id).order("ordine",{ascending:true});
      const file = await generatePdf({ report:r, project, studio, fotos:rf||[], modo:"file" });
      const d = r.data_ora ? new Date(r.data_ora).toLocaleDateString("it-IT") : "";
      const info = { title: r.titolo || "Report di cantiere", text: `Report di cantiere${project?.name ? ` · ${project.name}` : ""}${d ? ` · ${d}` : ""}` };
      const esito = await condividiFile(file, info);
      if (esito === "serve-tocco") setShareReady({ file, ...info });
      else if (esito === "non-supportato") { scaricaFile(file); setShareMsg("Questo browser non permette di condividere: ho scaricato il PDF."); }
    } catch (e) {
      setShareMsg("Non sono riuscito a preparare il PDF: " + (e?.message || e));
    } finally { setShareBusy(null); }
  };
  const [previewReport, setPreviewReport] = useState(null); // report selezionato per anteprima
  const [previewFotos, setPreviewFotos]   = useState([]);
  const [form, setForm]           = useState(emptyForm());
  const [saving, setSaving]       = useState(false);
  const [saveError, setSaveError] = useState("");
  const [saveOk, setSaveOk]       = useState(false);
  const [confirmDel, setConfirmDel] = useState(null);

  // Header + footer settings
  const [headerForm, setHeaderForm]   = useState({
    report_header_name:"",
    report_header_text:"", report_logo_url:"", report_logo_size:"medium",
    report_footer_left:"", report_footer_center:"", report_footer_right:"",
    report_footer_font:"helvetica",
    report_body_font_enabled: false,
  });
  const [savingHeader, setSavingHeader] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [headerMsg, setHeaderMsg]     = useState("");
  const [confirmUpdateAll, setConfirmUpdateAll] = useState(false);

  // ── Foto ─────────────────────────────────────────────────────────
  const [fotos, setFotos]           = useState([]);   // { id, url, ordine }
  const [uploadingFoto, setUploadingFoto] = useState(false);
  const fotoInputRef = useRef(null);
  const [teamMembers, setTeamMembers] = useState([]);
  const [teamDropOpen, setTeamDropOpen] = useState(false);

  // ── load ─────────────────────────────────────────────────────────
  const load = useCallback(async () => {
    if (!projectId || !studioId) return;
    setLoading(true);
    const [{ data:reps }, { data:proj }, { data:st }, { data:ctc }, { data:members }] = await Promise.all([
      supabase.from("report_cantiere").select("*").eq("project_id", projectId).is("deleted_at",null).order("numero",{ascending:false}),
      supabase.from("projects").select("id,name,client,address").eq("id",projectId).single(),
      supabase.from("studios").select("name,indirizzo,città,cap,piva,report_header_name,report_header_text,report_logo_url,report_logo_size,report_footer_left,report_footer_center,report_footer_right,report_footer_font,report_body_font_enabled").eq("id",studioId).single(),
      supabase.from("project_contacts").select("*, global_contacts(*)").eq("project_id",projectId),
      supabase.from("team_members").select("id,user_name,user_email,role_internal").eq("studio",studioId).order("user_name",{ascending:true}),
    ]);
    setTeamMembers(members || []);
    setReports(reps || []);
    setProject(proj);
    setStudio(st);
    setContacts(ctc || []);
    setHeaderForm({
      report_header_name:   st?.report_header_name   ?? "",
      report_header_text:   st?.report_header_text   || "",
      report_logo_url:      st?.report_logo_url      || "",
      report_logo_size:     st?.report_logo_size     || "medium",
      report_footer_left:   st?.report_footer_left   || "",
      report_footer_center: st?.report_footer_center || "",
      report_footer_right:  st?.report_footer_right  || "",
      report_footer_font:        st?.report_footer_font        || "helvetica",
      report_body_font_enabled:  st?.report_body_font_enabled  ?? false,
    });
    setLoading(false);
  }, [projectId, studioId]);

  // Carica il conteggio subito (per mostrare badge nel pulsante)
  useEffect(() => {
    if (!projectId || !studioId) return;
    supabase.from("report_cantiere").select("id", { count:"exact", head:true }).eq("project_id", projectId).is("deleted_at", null)
      .then(({ count }) => { if (count != null) setReports(Array(count).fill({})); });
  }, [projectId, studioId]);

  // Carica tutto quando si apre il modal
  useEffect(() => { if (open) load(); }, [open, load]);

  // ── offline: report salvati sul telefono in attesa di connessione ──
  const [coda, setCoda] = useState([]);
  const isLocale = (id) => String(id || "").startsWith("local-");
  const caricaCoda = useCallback(async () => {
    const tutti = await elencoCoda();
    setCoda(tutti.filter(x => x.tipo === "report" && x.projectId === projectId));
  }, [projectId]);
  useEffect(() => {
    caricaCoda();
    const stop = ascoltaCoda(caricaCoda);
    const inviati = () => { caricaCoda(); if (open) load(); };
    window.addEventListener("asm-outbox-inviati", inviati);
    return () => { stop(); window.removeEventListener("asm-outbox-inviati", inviati); };
  }, [caricaCoda, open, load]);
  // foto in coda mostrate con URL locali
  const fotoLocali = (el) => (el?.foto || []).map((b, i) => ({ id: `lf-${el.id}-${i}`, url: URL.createObjectURL(b), locale: true, idx: i }));

  const loadFotos = async (reportId) => {
    if (isLocale(reportId)) { setFotos(fotoLocali(await leggiDaCoda(reportId))); return; }
    const { data } = await supabase.from("report_cantiere_foto")
      .select("*").eq("report_id", reportId).order("ordine", { ascending:true });
    // foto scattate offline per un report già esistente, non ancora inviate
    const inAttesa = coda.find(x => x.reportId === reportId);
    setFotos([...(data || []), ...fotoLocali(inAttesa)]);
  };

  const openLocale = async (el) => {
    const p = el.payload || {};
    setForm({
      nome_interno: p.nome_interno || "", titolo: p.titolo || "", luogo: p.luogo || "",
      data_ora: p.data_ora, contenuto: p.contenuto, presenti: Array.isArray(p.presenti) ? p.presenti : [], _numero: p.numero,
    });
    setEditingId(el.id); setSaveError(""); setSaveOk(false); setViewTracked("form");
    setFotos(fotoLocali(el));
  };

  // ── anteprima report ─────────────────────────────────────────────
  const openPreview = async (r) => {
    setPreviewReport(r);
    const { data } = await supabase.from("report_cantiere_foto")
      .select("*").eq("report_id", r.id).order("ordine", { ascending:true });
    setPreviewFotos(data || []);
    setViewTracked("preview");
  };

  // ── nuovo report ─────────────────────────────────────────────────
  // "+ rapido" del telefono: apre direttamente il form del nuovo report
  const newHandled = useRef(0);
  useEffect(() => {
    if (!newSignal || newHandled.current === newSignal || loading || !project || !canManage) return;
    newHandled.current = newSignal;
    setOpen(true); openNew();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newSignal, loading, project, canManage]);

  const openNew = () => {
    const nextNum = (reports[0]?.numero ?? 0) + 1;
    const base = emptyForm(project?.address || "");

    // Voce DL: sempre il membro che sta aprendo il report, con dati dello studio
    const dlEntry = {
      figura:    "Direttore Lavori",
      azienda:   studio?.report_header_name || studio?.name || "",
      referente: teamMember?.user_name || teamMember?.user_email || "",
      email:     teamMember?.user_email || "",
      telefono:  "",
    };

    // Contatti anagrafica correnti → mappa per confronto
    const anagraficaPresenti = contacts.map(pc => {
      const gc = pc.global_contacts || {};
      return { figura: pc.professional_role || "—", azienda: gc.company || "", referente: gc.full_name || "", email: gc.email || "", telefono: gc.phone || "" };
    });

    if (reports.length > 0) {
      // Report successivi: riprendi i presenti dall'ultimo report
      const lastPresenti = Array.isArray(reports[0]?.presenti) ? reports[0].presenti : [];
      // Aggiorna (o aggiungi) la voce DL in cima
      const withoutDL = lastPresenti.filter(p =>
        !(p.figura === "Direttore Lavori" && (p.azienda === dlEntry.azienda || p.referente === dlEntry.referente))
      );
      // Aggiungi contatti anagrafica che non sono già presenti (confronto per nome referente)
      const existingNames = new Set(withoutDL.map(p => (p.referente || "").toLowerCase().trim()));
      const nuovi = anagraficaPresenti.filter(p => !existingNames.has((p.referente || "").toLowerCase().trim()));
      base.presenti = [dlEntry, ...withoutDL, ...nuovi];
    } else {
      // Primo report: DL + contatti progetto
      base.presenti = [dlEntry, ...anagraficaPresenti];
    }

    setForm({ ...base, _numero:nextNum });
    setEditingId(null); setSaveError(""); setSaveOk(false); setFotos([]); setViewTracked("form");
  };

  const openEdit = (r) => {
    setForm({
      nome_interno: r.nome_interno || "",
      titolo:       r.titolo,
      luogo:        r.luogo,
      data_ora:     r.data_ora,
      contenuto:    r.contenuto,
      presenti:     Array.isArray(r.presenti) ? r.presenti : [],
      _numero:      r.numero,
    });
    setEditingId(r.id); setSaveError(""); setViewTracked("form");
    loadFotos(r.id);
  };

  // ── salva report ─────────────────────────────────────────────────
  const handleSave = async () => {
    if (!form.nome_interno.trim() && !form.titolo.trim()) return;
    setSaving(true); setSaveError("");
    const payload = {
      studio:       studioId,
      project_id:   projectId,
      numero:       form._numero || 1,
      nome_interno:    form.nome_interno.trim() || form.titolo.trim(),
      titolo:          form.titolo.trim() || form.nome_interno.trim(),
      luogo:           form.luogo.trim(),
      data_ora:        form.data_ora || new Date().toISOString(),
      contenuto:       form.contenuto,
      presenti:        form.presenti,
      updated_at:      new Date().toISOString(),
      // Snapshot intestazione al momento della creazione (non sovrascrivere se modifica)
      ...(editingId ? {} : { header_snapshot: {
        report_header_name:   studio?.report_header_name   ?? null,
        report_header_text:   studio?.report_header_text   ?? null,
        report_logo_url:      studio?.report_logo_url      ?? null,
        report_footer_left:   studio?.report_footer_left   ?? null,
        report_footer_center: studio?.report_footer_center ?? null,
        report_footer_right:  studio?.report_footer_right  ?? null,
        report_footer_font:   studio?.report_footer_font   ?? "helvetica",
      }}),
    };
    let err, newId = editingId;
    // Report ancora sul telefono: aggiorna solo la copia in coda
    if (isLocale(editingId)) {
      const el = await leggiDaCoda(editingId);
      await salvaInCoda({ ...(el || {}), id: editingId, tipo: "report", studioId, projectId, payload: { ...(el?.payload || {}), ...payload, header_snapshot: el?.payload?.header_snapshot ?? payload.header_snapshot } });
      setSaving(false);
      setViewTracked("list"); setEditingId(null); setFotos([]); setSaveOk(false);
      sincronizzaCoda();
      return;
    }
    const salvaOffline = async () => {
      const el = await salvaInCoda({ tipo: "report", studioId, projectId, reportId: editingId || null, payload, foto: [] });
      setSaving(false);
      if (!editingId) {
        // resta nel form: si possono aggiungere le foto, partiranno col report
        setEditingId(el.id); setFotos([]);
        setSaveError(""); setSaveOk("offline");
        setTimeout(() => setSaveOk(false), 6000);
      } else {
        setViewTracked("list"); setEditingId(null); setFotos([]); setSaveOk(false);
      }
    };
    if (typeof navigator !== "undefined" && navigator.onLine === false) { await salvaOffline(); return; }
    if (editingId) {
      ({ error:err } = await supabase.from("report_cantiere").update(payload).eq("id",editingId));
    } else {
      const { data:ins, error:insErr } = await supabase.from("report_cantiere").insert(payload).select("id").single();
      err = insErr; newId = ins?.id;
    }
    if (err && erroreDiRete(err)) { await salvaOffline(); return; }
    setSaving(false);
    if (err) { setSaveError(err.message); return; }

    if (!editingId && newId) {
      // Nuovo report salvato: rimani nel form in edit mode per aggiungere foto
      setEditingId(newId);
      await loadFotos(newId);
      setSaveError(""); setSaveOk(true);
      setTimeout(() => setSaveOk(false), 4000);
      load();
    } else {
      setViewTracked("list"); setEditingId(null); setFotos([]); setSaveOk(false); load();
    }
  };

  // ── sposta il report nel cestino ────────────────────────────────
  // Le foto restano (su Storage e in report_cantiere_foto) così il report si
  // può ripristinare completo; i file vengono rimossi solo quando il report è
  // eliminato definitivamente (vedi pulisciFotoOrfane in Cestino).
  const handleDelete = async (id) => {
    const { error: delErr } = await supabase.rpc("elimina_report_cantiere", { p_id: id });
    if (delErr) { showToast("Errore eliminazione report: " + delErr.message); return; }
    setConfirmDel(null); load();
  };

  // ── upload foto ──────────────────────────────────────────────────
  const handleFotoUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length || !editingId) return;
    setUploadingFoto(true);
    // Offline (o report ancora sul telefono): le foto restano in coda col report
    if (isLocale(editingId) || (typeof navigator !== "undefined" && navigator.onLine === false)) {
      const blobs = [];
      for (const file of files) blobs.push(await compressImage(file));
      const idCoda = isLocale(editingId) ? editingId : (coda.find(x => x.reportId === editingId)?.id);
      const el = idCoda ? await leggiDaCoda(idCoda) : null;
      const nuovo = await salvaInCoda(el
        ? { ...el, foto: [...(el.foto || []), ...blobs] }
        : { tipo: "report", studioId, projectId, reportId: editingId, payload: null, foto: blobs, ordineBase: fotos.filter(f => !f.locale).length });
      if (isLocale(editingId)) setFotos(fotoLocali(nuovo));
      else setFotos(f => [...f.filter(x => !x.locale), ...fotoLocali(nuovo)]);
      setUploadingFoto(false);
      if (fotoInputRef.current) fotoInputRef.current.value = "";
      return;
    }
    for (const file of files) {
      // Comprimi prima dell'upload (max 1800px, ~300-500KB)
      const compressed = await compressImage(file);
      const path = `${studioId}/${editingId}/${Date.now()}_${Math.random().toString(36).slice(2)}.jpg`;
      const { error: upErr } = await supabase.storage.from("report-foto").upload(path, compressed, { contentType:"image/jpeg", upsert:false });
      if (upErr) continue;
      const { data:{ publicUrl } } = supabase.storage.from("report-foto").getPublicUrl(path);
      const { error: insErr } = await supabase.from("report_cantiere_foto").insert({
        studio: studioId, report_id: editingId,
        url: publicUrl, ordine: fotos.length,
      });
      if (insErr) showToast("Errore salvataggio foto: " + insErr.message);
    }
    await loadFotos(editingId);
    setUploadingFoto(false);
    if (fotoInputRef.current) fotoInputRef.current.value = "";
  };

  const handleFotoDelete = async (foto) => {
    if (foto.locale) {
      const idCoda = isLocale(editingId) ? editingId : coda.find(x => x.reportId === editingId)?.id;
      const el = idCoda && await leggiDaCoda(idCoda);
      if (el) {
        const nuovo = await salvaInCoda({ ...el, foto: (el.foto || []).filter((_, i) => i !== foto.idx) });
        if (isLocale(editingId)) setFotos(fotoLocali(nuovo));
        else setFotos(f => [...f.filter(x => !x.locale), ...fotoLocali(nuovo)]);
      }
      return;
    }
    const { error: delErr } = await supabase.from("report_cantiere_foto").delete().eq("id", foto.id);
    if (delErr) { showToast("Errore eliminazione foto: " + delErr.message); return; }
    const path = foto.url.split("/report-foto/")[1]?.split("?")[0];
    if (path) await supabase.storage.from("report-foto").remove([path]);
    setFotos(f => f.filter(x => x.id !== foto.id));
  };

  // ── salva intestazione ───────────────────────────────────────────
  const doSaveHeader = async (updateExisting) => {
    setSavingHeader(true); setHeaderMsg(""); setConfirmUpdateAll(false);
    const snapshot = {
      report_header_name:   headerForm.report_header_name   || null,
      report_header_text:   headerForm.report_header_text   || null,
      report_logo_url:      headerForm.report_logo_url      || null,
      report_logo_size:     headerForm.report_logo_size     || "medium",
      report_footer_left:   headerForm.report_footer_left   || null,
      report_footer_center: headerForm.report_footer_center || null,
      report_footer_right:  headerForm.report_footer_right  || null,
      report_footer_font:        headerForm.report_footer_font        || "helvetica",
      report_body_font_enabled:  headerForm.report_body_font_enabled  ?? false,
    };
    const { error } = await supabase.from("studios").update(snapshot).eq("id", studioId);
    if (error) { setSavingHeader(false); setHeaderMsg("Errore: " + error.message); return; }

    if (updateExisting) {
      // Aggiorna lo snapshot di tutti i report esistenti di questo studio
      await supabase.from("report_cantiere")
        .update({ header_snapshot: snapshot })
        .eq("studio", studioId)
        .is("deleted_at", null);
    }
    setSavingHeader(false);
    setHeaderMsg(updateExisting ? "Salvato e aggiornato su tutti i report!" : "Salvato!");
    await load();
    setTimeout(() => setHeaderMsg(""), 3000);
  };

  const handleSaveHeader = () => {
    // Se ci sono report esistenti, chiedi se aggiornarli
    if (reports.length > 0) {
      setConfirmUpdateAll(true);
    } else {
      doSaveHeader(false);
    }
  };

  // ── upload logo + auto-save ──────────────────────────────────────
  const handleLogoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingLogo(true); setHeaderMsg("");
    const ext  = file.name.split(".").pop();
    const path = `${studioId}/logo.${ext}`;
    const { error: upErr } = await supabase.storage.from("report-logos").upload(path, file, { upsert:true });
    if (upErr) { setHeaderMsg("Errore upload: " + upErr.message); setUploadingLogo(false); return; }
    const { data:{ publicUrl } } = supabase.storage.from("report-logos").getPublicUrl(path);
    const newUrl = publicUrl + "?t=" + Date.now();
    setHeaderForm(h => ({ ...h, report_logo_url: newUrl }));
    // Auto-save logo su studios
    const { error: saveErr } = await supabase.from("studios").update({ report_logo_url: newUrl }).eq("id", studioId);
    if (saveErr) { setHeaderMsg("Upload OK ma salvataggio fallito: " + saveErr.message); setUploadingLogo(false); return; }

    // Aggiorna anche gli snapshot di tutti i report esistenti (solo il logo)
    const { data: existingReports } = await supabase
      .from("report_cantiere").select("id, header_snapshot")
      .eq("studio", studioId).is("deleted_at", null);

    if (existingReports?.length) {
      await Promise.all(existingReports.map(r =>
        supabase.from("report_cantiere").update({
          header_snapshot: { ...(r.header_snapshot || {}), report_logo_url: newUrl }
        }).eq("id", r.id)
      ));
    }

    setStudio(s => ({ ...s, report_logo_url: newUrl }));
    setHeaderMsg("Logo salvato e aggiornato su tutti i report!");
    setTimeout(()=>setHeaderMsg(""), 3000);
    setUploadingLogo(false);
  };

  // ── presenti helpers ─────────────────────────────────────────────
  const updateP = (i, k, v) => setForm(f => { const a=[...f.presenti]; a[i]={...a[i],[k]:v}; return {...f,presenti:a}; });
  const addP    = ()        => setForm(f => ({ ...f, presenti:[...f.presenti, {figura:"",azienda:"",referente:"",email:"",telefono:""}] }));
  const removeP = (i)       => setForm(f => ({ ...f, presenti:f.presenti.filter((_,j)=>j!==i) }));
  // Riordino presenti: sposta la riga `from` nella posizione `to` (frecce ↑↓ o trascinamento)
  const moveP   = (from, to) => setForm(f => {
    if (to < 0 || to >= f.presenti.length || from === to) return f;
    const a = [...f.presenti]; const [row] = a.splice(from, 1); a.splice(to, 0, row);
    return { ...f, presenti:a };
  });
  const [dragP, setDragP] = useState(null);   // indice riga trascinata
  const [overP, setOverP] = useState(null);   // indice riga sotto il cursore
  const addFromTeam = (member) => {
    setTeamDropOpen(false);
    const entry = {
      figura:    "Direttore Lavori",
      azienda:   studio?.report_header_name || studio?.name || "",
      referente: member.user_name || member.user_email || "",
      email:     member.user_email || "",
      telefono:  "",
    };
    setForm(f => ({ ...f, presenti: [...f.presenti, entry] }));
  };

  // ── WIDGET ────────────────────────────────────────────────────────
  const widget = (<>
    {tool.inline ? <ToolPill tool={tool} label="Report" /> : (
    <button {...tool.pillProps} onClick={()=>setOpen(true)} style={{
      display:'flex', alignItems:'center', gap:8,
      border:`0.5px solid ${reports.length > 0 ? T.navy : T.borderMd}`, borderRadius: T.radiusSm,
      background: reports.length > 0 ? T.navyLight : 'transparent',
      padding:'6px 12px', cursor:'pointer',
    }}>
      <span style={{ fontFamily:"var(--font-ui)", fontSize: 12,  color:reports.length>0?T.navy:T.muted, fontWeight:600 }}>Report</span>
      {reports.length > 0
        ? <span style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.navy, border:`0.5px solid ${T.navy}`, borderRadius: T.radiusSm, padding:'1px 6px' }}>{reports.length}</span>
        : <span style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.muted }}>+ Crea</span>}
    </button>
    )}
  </>);

  // ── MODAL ─────────────────────────────────────────────────────────
  const modal = (
    <ToolModal tool={tool}
      overlayStyle={{ position:'fixed', inset:0, zIndex:60, display:'flex', alignItems:'center', justifyContent:'center', background:'rgba(14,14,13,0.55)', padding:16 }}
      cardStyle={{ width:'100%', maxWidth:800, background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`1px solid ${T.glassBorder}`, borderRadius:T.radiusLg, maxHeight:'92vh', overflowY:'auto', display:'flex', flexDirection:'column', boxShadow:T.shadowLg }}>

        {/* ── Header modal ── */}
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding: isMobile ? '14px 16px 12px' : '20px 24px 16px', borderBottom:`1px solid ${T.border}`, borderRadius:`${T.radiusLg} ${T.radiusLg} 0 0`, ...(tool.inline ? {} : { position:'sticky', top:0, background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, zIndex:1 }) }}>
          <div style={{ display:'flex', alignItems:'center', gap:10 }}>
            {view !== "list" && (
              <button onClick={()=>{ setViewTracked("list"); setEditingId(null); setPreviewReport(null); }} style={{ background:'none', border:'none', cursor:'pointer', color:T.muted, fontSize:18, padding:0 }}>←</button>
            )}
            <div>
              <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                <span style={{ fontSize:15, fontWeight:600, color:T.ink, letterSpacing:'-0.02em' }}>
                  {view==="list" ? "Report di Cantiere" : view==="header" ? "Intestazione PDF" : view==="preview" ? (previewReport?.nome_interno || previewReport?.titolo || "Report") : editingId ? "Modifica Report" : "Nuovo Report"}
                </span>
              </div>
              <div style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.muted, marginTop:2 }}>
                {project?.name}{project?.client?` · ${project.client}`:""}
              </div>
            </div>
          </div>
          <div style={{ display:'flex', alignItems:'center', gap:8 }}>
            {/* Pulsante impostazioni intestazione */}
            {!tool.inline && <button onClick={()=>{ setOpen(false); setViewTracked("list"); setEditingId(null); }}
              style={{ background:'none', border:'none', cursor:'pointer', color:T.muted, fontSize:22, lineHeight:1 }}>×</button>}
          </div>
        </div>

        <div style={{ padding: isMobile ? '14px 10px' : '20px 24px', flex:1 }}>

          {/* ══════════════ LISTA REPORT ══════════════ */}
          {view === "list" && (
            <>
              {coda.length > 0 && (
                <div style={{ background:T.yellowLight, border:`0.5px solid ${T.yellow}`, borderRadius:16, overflow:'hidden', marginBottom:14 }}>
                  <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:10, padding:'10px 16px' }}>
                    <div style={{ fontFamily:"var(--font-ui)", fontSize:13, fontWeight:600, color:T.ink }}>Da inviare · {coda.length}</div>
                    <button onClick={()=>sincronizzaCoda()} style={{ border:`0.5px solid ${T.borderMd}`, background:'transparent', color:T.navy, borderRadius:99, padding:'5px 12px', fontFamily:"var(--font-ui)", fontSize:12, fontWeight:600, cursor:'pointer' }}>Invia ora</button>
                  </div>
                  {coda.map(el => {
                    const titolo = el.payload?.titolo || el.payload?.nome_interno || reports.find(r => r.id === el.reportId)?.titolo || "Report";
                    const nFoto = (el.foto || []).length;
                    return (
                      <button key={el.id} onClick={()=> isLocale(el.reportId) || !el.reportId ? openLocale(el) : openEdit(reports.find(r => r.id === el.reportId) || {})}
                        style={{ display:'flex', alignItems:'center', gap:10, width:'100%', textAlign:'left', padding:'10px 16px', border:'none', borderTop:`0.5px solid ${T.border}`, background:'transparent', cursor:'pointer', fontFamily:"var(--font-ui)" }}>
                        <span style={{ fontSize:15 }}>⏳</span>
                        <span style={{ flex:1, minWidth:0 }}>
                          <span style={{ display:'block', fontSize:14, fontWeight:600, color:T.ink, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{titolo}</span>
                          <span style={{ display:'block', fontSize:12, color:T.muted }}>{el.reportId && !isLocale(el.reportId) ? (el.payload ? "modifiche" : "foto aggiunte") : "nuovo report"}{nFoto ? ` · ${nFoto} foto` : ""} · in attesa di connessione</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              {loading ? (
                <div style={{ fontFamily:"var(--font-ui)", fontSize: 13, color:T.muted, textAlign:'center', padding:'40px 0' }}>Caricamento...</div>
              ) : reports.length === 0 ? (
                <div style={{ textAlign:'center', padding:'40px 0' }}>
                  <div style={{ fontSize:32, marginBottom:12 }}>📋</div>
                  <div style={{ fontFamily:"var(--font-ui)", fontSize: 13, color:T.muted, marginBottom:20 }}>Nessun report ancora</div>
                  {canManage && <Btn onClick={openNew}>+ Crea primo report</Btn>}
                </div>
              ) : (
                <>
                  <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, marginBottom:14 }}>
                    <div style={{ fontSize:14, color:T.muted, paddingLeft: isMobile ? 4 : 0 }}>{reports.length} {reports.length === 1 ? 'report' : 'report'}{reports[0] ? `, l'ultimo il ${new Date(reports[0].data_ora).toLocaleDateString('it-IT', { day:'numeric', month:'long' })}` : ''}</div>
                    {canManage && <Btn onClick={openNew} style={{ flexShrink:0 }}>+ Nuovo report</Btn>}
                  </div>
                  <div style={{ background:T.inputBg, border:`1px solid ${T.border}`, borderRadius:16, overflow:'hidden' }}>
                    {reports.map((r, ri) => {
                      const isDel = confirmDel === r.id;
                      const d = r.data_ora ? new Date(r.data_ora) : null;
                      const nPres = Array.isArray(r.presenti) ? r.presenti.length : 0;
                      const icona = { width:36, height:36, display:'flex', alignItems:'center', justifyContent:'center', border:'none', borderRadius:'50%', background:'transparent', cursor:'pointer', flexShrink:0 };
                      const azioni = canManage && isDel ? (
                        <div style={{ display:'flex', gap:6, alignItems:'center' }}>
                          <span style={{ fontSize:13, color:T.muted }}>Eliminare?</span>
                          <button onClick={()=>handleDelete(r.id)} style={{ border:'none', borderRadius:99, background:'#ef4444', color:'#fff', fontFamily:"var(--font-ui)", fontSize:13, fontWeight:600, padding:'6px 12px', cursor:'pointer' }}>Sì</button>
                          <button onClick={()=>setConfirmDel(null)} style={{ border:`1px solid ${T.border}`, borderRadius:99, background:'transparent', color:T.ink, fontFamily:"var(--font-ui)", fontSize:13, padding:'6px 12px', cursor:'pointer' }}>No</button>
                        </div>
                      ) : (
                        <div style={{ display:'flex', gap:2, alignItems:'center' }}>
                          <button aria-label="Scarica PDF" title="Scarica PDF" onClick={async ()=>{
                            const { data:rf } = await supabase.from("report_cantiere_foto").select("*").eq("report_id",r.id).order("ordine",{ascending:true});
                            generatePdf({report:r,project,studio,fotos:rf||[]});
                          }} style={{ ...icona, color:T.navy }}>
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                          </button>
                          <button aria-label="Condividi PDF" title="Condividi (WhatsApp, Mail…)" onClick={()=>shareReport(r)} disabled={shareBusy===r.id}
                            style={{ ...icona, color:T.navy, opacity: shareBusy===r.id ? 0.4 : 1 }}>
                            {shareBusy===r.id ? <span className="asm-spin" style={{ width:14, height:14 }}/> : <IconaCondividi />}
                          </button>
                          {canManage && isMobile && (
                            <div style={{ position:'relative' }}>
                              <button aria-label="Altre azioni" onClick={()=>setMenuReport(m => m === r.id ? null : r.id)} style={{ ...icona, color:T.muted, fontSize:18, fontWeight:700 }}>···</button>
                              {menuReport === r.id && (
                                <>
                                  <div onClick={()=>setMenuReport(null)} style={{ position:'fixed', inset:0, zIndex:199 }}/>
                                  <div className="asm-menu" style={{ position:'absolute', right:0, top:'100%', marginTop:4, zIndex:200, background:isDark?'#1c1c1e':'#ffffff', border:`0.5px solid ${T.borderMd}`, borderRadius:12, padding:4, boxShadow:T.shadowMd, minWidth:170 }}>
                                    <button onClick={()=>{ setMenuReport(null); openEdit(r); }} style={{ display:'block', width:'100%', textAlign:'left', border:'none', background:'transparent', padding:'10px 12px', borderRadius:8, fontFamily:"var(--font-ui)", fontSize:15, color:T.ink, cursor:'pointer' }}>Modifica</button>
                                    <button onClick={()=>{ setMenuReport(null); setConfirmDel(r.id); }} style={{ display:'block', width:'100%', textAlign:'left', border:'none', background:'transparent', padding:'10px 12px', borderRadius:8, fontFamily:"var(--font-ui)", fontSize:15, color:'#ef4444', cursor:'pointer' }}>Elimina</button>
                                  </div>
                                </>
                              )}
                            </div>
                          )}
                          {canManage && !isMobile && (
                            <button aria-label="Modifica" title="Modifica" onClick={()=>openEdit(r)} style={{ ...icona, color:T.muted }}>
                              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>
                            </button>
                          )}
                          {canManage && !isMobile && (
                            <button aria-label="Elimina" title="Elimina" onClick={()=>setConfirmDel(r.id)} style={{ ...icona, color:'#ef4444' }}>
                              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>
                            </button>
                          )}
                        </div>
                      );
                      return (
                        <div key={r.id} role="button" tabIndex={0}
                          onClick={(e)=>{ if(!e.target.closest('button')) openPreview(r); }}
                          style={{ display:'flex', alignItems:'center', gap: isMobile ? 12 : 14, padding: isMobile ? '12px 10px 12px 12px' : '14px 16px', borderTop: ri ? `0.5px solid ${T.border}` : 'none', cursor:'pointer' }}>
                          {/* Data come calendario */}
                          <div style={{ width: isMobile ? 44 : 48, flexShrink:0, textAlign:'center', borderRadius:12, background:T.navyLight, padding:'6px 0' }}>
                            <div style={{ fontSize:20, fontWeight:700, color:T.navy, lineHeight:1.1 }}>{d ? d.getDate() : '–'}</div>
                            <div style={{ fontSize:11, fontWeight:600, color:T.navy, textTransform:'capitalize' }}>{d ? d.toLocaleDateString('it-IT', { month:'short' }).replace('.', '') : ''}</div>
                          </div>
                          <div style={{ flex:1, minWidth:0 }}>
                            <div style={{ fontSize:15, fontWeight:600, color:T.ink, lineHeight:1.3, overflow:'hidden', display:'-webkit-box', WebkitLineClamp:2, WebkitBoxOrient:'vertical', wordBreak:'break-word' }}>
                              {r.nome_interno || r.titolo || "Senza nome"}
                            </div>
                            <div style={{ fontSize:13, color:T.muted, marginTop:3, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                              {[r.numero != null && `#${r.numero}`, d && d.toLocaleTimeString('it-IT', { hour:'2-digit', minute:'2-digit' }), d && d.getFullYear() !== new Date().getFullYear() && d.getFullYear(), nPres && (isMobile ? `${nPres} pres.` : `${nPres} presenti`)].filter(Boolean).join(' · ')}
                            </div>
                            {r.titolo && r.titolo !== r.nome_interno && (
                              <div style={{ fontSize:13, color:T.navy, marginTop:2, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>PDF: {r.titolo}</div>
                            )}
                            {isMobile && isDel && <div style={{ marginTop:8 }}>{azioni}</div>}
                          </div>
                          {!(isMobile && isDel) && azioni}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </>
          )}

          {/* ══════════════ INTESTAZIONE PDF ══════════════ */}
          {view === "header" && (
            <div style={{ display:'flex', flexDirection:'column', gap:20 }}>

              {/* ── Riga 1: Logo (sx) + Font/Switch (dx) ── */}
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:20, alignItems:'start' }}>

                {/* Logo */}
                <div>
                  <FL>Logo studio</FL>
                  <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
                    {headerForm.report_logo_url && (
                      <img src={headerForm.report_logo_url} alt="logo" style={{ height:44, maxWidth:140, objectFit:'contain', border:`0.5px solid ${T.border}`, borderRadius: T.radiusSm, padding:4, background:'#fff' }}/>
                    )}
                    <input ref={fileRef} type="file" accept="image/*" onChange={handleLogoUpload} style={{ display:'none' }}/>
                    <button onClick={()=>fileRef.current?.click()} disabled={uploadingLogo}
                      style={{ border:`0.5px solid ${T.borderMd}`, borderRadius: T.radiusSm, background:'transparent', color:T.ink, fontFamily:"var(--font-ui)", fontSize: 12,  padding:'6px 12px', cursor:'pointer' }}>
                      <ProgressLabel busy={uploadingLogo}>{headerForm.report_logo_url ? "Cambia" : "Carica logo"}</ProgressLabel>
                    </button>
                    {headerForm.report_logo_url && (
                      <button onClick={()=>setHeaderForm(h=>({...h,report_logo_url:""}))}
                        style={{ border:`0.5px solid #ef4444`, background:'transparent', color:'#ef4444', fontFamily:"var(--font-ui)", fontSize: 12, padding:'6px 10px', cursor:'pointer' }}>
                        Rimuovi
                      </button>
                    )}
                  </div>
                  {headerForm.report_logo_url && (
                    <div style={{ display:'flex', gap:8, marginTop:8, alignItems:"center" }}>
                      <SlidingTabs
                        tabs={[{ key:"small", label:"S" }, { key:"medium", label:"M" }, { key:"large", label:"L" }]}
                        active={headerForm.report_logo_size || "medium"}
                        onChange={val=>setHeaderForm(h=>({...h,report_logo_size:val}))}
                      />
                      <span style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.muted, alignSelf:'center', marginLeft:4 }}>dimensione logo</span>
                    </div>
                  )}
                  <div style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.muted, marginTop:6 }}>PNG consigliato · appare in alto a destra</div>
                </div>

                {/* Font + Switch */}
                <div>
                  <FL>Font documento</FL>
                  {/* Selettore compatto: standard + Groteska come gruppo */}
                  <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
                    {/* Standard */}
                    <GlidePills style={{ display:'flex', gap:6 }} pillStyle={{ background:T.navyLight, boxShadow:`inset 0 0 0 0.5px ${T.navy}`, borderRadius:T.radiusSm }}>
                      {[
                        { val:"helvetica", label:"Helvetica" },
                        { val:"times",     label:"Times"     },
                        { val:"courier",   label:"Courier"   },
                      ].map(({val,label})=>{
                        const sel = headerForm.report_footer_font === val;
                        return (
                          <button key={val} data-glide-active={sel} onClick={()=>setHeaderForm(h=>({...h,report_footer_font:val,report_body_font_enabled:false}))}
                            style={{ padding:'6px 12px', border:`0.5px solid ${sel?'transparent':T.borderMd}`, borderRadius: T.radiusSm, background:'transparent', transition:'color 200ms ease, border-color 200ms ease', color:sel?T.navy:T.ink, cursor:'pointer', fontSize:11 }}>
                            {label}
                          </button>
                        );
                      })}
                    </GlidePills>
                    {/* Groteska gruppo */}
                    <div>
                      <div style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.muted, marginBottom:4, }}>GROTESKA</div>
                      <GlidePills style={{ display:'flex', gap:6, flexWrap:'wrap' }} pillStyle={{ background:T.navyLight, boxShadow:`inset 0 0 0 0.5px ${T.navy}`, borderRadius:T.radiusSm }}>
                        {GROTESKA_VARIANTS.map(g=>{
                          const sel = headerForm.report_footer_font === g.key;
                          return (
                            <button key={g.key} data-glide-active={sel} onClick={()=>setHeaderForm(h=>({...h,report_footer_font:g.key}))}
                              style={{ padding:'6px 12px', border:`0.5px solid ${sel?'transparent':T.borderMd}`, borderRadius: T.radiusSm, background:'transparent', transition:'color 200ms ease, border-color 200ms ease', color:sel?T.navy:T.ink, cursor:'pointer', fontSize:11, fontFamily:"var(--font-ui)" }}>
                              {g.label}
                            </button>
                          );
                        })}
                      </GlidePills>
                    </div>
                    {/* Switch applica a tutto */}
                    {GROTESKA_VARIANTS.find(g=>g.key===headerForm.report_footer_font) && (
                      <div style={{ display:'flex', alignItems:'center', gap:10, marginTop:4, padding:'8px 10px', background:T.bg, border:`0.5px solid ${T.border}` }}>
                        <Toggle size="sm" checked={!!(headerForm.report_body_font_enabled)} onChange={()=>setHeaderForm(h=>({...h,report_body_font_enabled:!h.report_body_font_enabled}))} />
                        <div>
                          <div style={{ fontSize:12, color:T.ink, fontWeight:500 }}>Applica a tutto il documento</div>
                          <div style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.muted, marginTop:1 }}>
                            Titolo → Bold · Etichette → Regular · Testo → Book
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* ── Nome studio + Testo sotto ── */}
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:16 }}>
                <div>
                  <FL>Nome studio nel PDF</FL>
                  <input type="text" value={headerForm.report_header_name}
                    onChange={e=>setHeaderForm(h=>({...h,report_header_name:e.target.value}))}
                    placeholder="Es. Studio Prini" style={inputSt}/>
                </div>
                <div>
                  <FL>Testo sotto il nome</FL>
                  <textarea value={headerForm.report_header_text}
                    onChange={e=>setHeaderForm(h=>({...h,report_header_text:e.target.value}))}
                    rows={3} style={{ ...inputSt, resize:'vertical', lineHeight:1.5 }}
                    placeholder="Via, telefono, email, P.IVA..."/>
                </div>
              </div>

              {/* Anteprima intestazione */}
              <div style={{ background:T.bg, border:`0.5px solid ${T.border}`, borderRadius: T.radiusSm, padding:'16px 20px' }}>
                <div style={{ fontFamily:"var(--font-ui)", fontSize: 12,  color:T.muted, marginBottom:10 }}>Anteprima intestazione</div>
                <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start' }}>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ fontSize:14, fontWeight:700, color:T.navy, minHeight:20 }}>{headerForm.report_header_name||""}</div>
                    <div style={{ fontSize:10, color:T.muted, marginTop:4, whiteSpace:'pre-line', lineHeight:1.7 }}>{headerForm.report_header_text||""}</div>
                  </div>
                  {headerForm.report_logo_url && (
                    <img src={headerForm.report_logo_url} alt="logo" style={{ height:36, maxWidth:110, objectFit:'contain', marginLeft:12 }}/>
                  )}
                </div>
                <div style={{ borderTop:`0.5px solid ${T.navy}`, marginTop:10, paddingTop:8 }}>
                  <div style={{ fontSize:12, fontWeight:700, color:T.navy, textAlign:'center', textTransform:'uppercase', letterSpacing:'0.05em' }}>Titolo del report PDF</div>
                </div>
              </div>

              {/* ── Sezione Footer ── */}
              <div style={{ borderTop:`0.5px solid ${T.border}`, paddingTop:16 }}>
                <div style={{ fontFamily:"var(--font-ui)", fontSize: 12,  color:T.muted, marginBottom:16 }}>Piè di pagina (footer)</div>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:10 }}>
                  {[["report_footer_left","Sinistra"],["report_footer_center","Centro"],["report_footer_right","Destra"]].map(([field,label])=>(
                    <div key={field}>
                      <FL>{label}</FL>
                      <textarea value={headerForm[field]} onChange={e=>setHeaderForm(h=>({...h,[field]:e.target.value}))}
                        rows={3} wrap="off" placeholder=""
                        style={{ ...inputSt, resize:'vertical', lineHeight:1.6, overflowX:'auto', whiteSpace:'pre' }}/>
                    </div>
                  ))}
                </div>
                <div style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.muted, marginTop:6 }}>
                  Usa <strong style={{color:T.ink}}>{"{pagina}"}</strong> e <strong style={{color:T.ink}}>{"{totale}"}</strong> per la numerazione automatica.
                </div>
                {/* Anteprima footer */}
                <div style={{ marginTop:12 }}>
                  <div style={{ fontFamily:"var(--font-ui)", fontSize: 12,  color:T.muted, marginBottom:6 }}>Anteprima footer</div>
                  <div style={{ background:T.bg, border:`0.5px solid ${T.border}`, borderRadius: T.radiusSm, padding:'10px 16px' }}>
                    <div style={{ height:1, background:'rgba(150,150,150,0.4)', marginBottom:8 }}/>
                    <div style={{ display:'flex', gap:8, alignItems:'flex-start', fontSize:10, color:T.muted,
                      fontFamily: headerForm.report_footer_font==='times'?'Georgia, serif':headerForm.report_footer_font==='courier'?"'Courier New', monospace":'Arial, sans-serif' }}>
                      {[["report_footer_left","SINISTRA","left"],["report_footer_center","CENTRO","center"],["report_footer_right","DESTRA","right"]].map(([field,lbl,align])=>(
                        <div key={field} style={{ flex:1, borderLeft:`2px solid ${T.border}`, paddingLeft:6, textAlign:align }}>
                          <div style={{ fontFamily:"var(--font-ui)", fontSize: 11, color:T.muted, marginBottom:4, opacity:0.6 }}>{lbl}</div>
                          {(headerForm[field]||"").split("\n").map((line,i)=>(
                            <div key={i} style={{ minHeight:13 }}>{line?(line.replace(/\{pagina\}/g,"1").replace(/\{totale\}/g,"3")):(<span style={{opacity:0.25}}>—</span>)}</div>
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {headerMsg && (
                <div style={{ fontFamily:"var(--font-ui)", fontSize: 13, color: headerMsg.startsWith("Errore") ? '#ef4444' : '#16a34a', padding:'8px 12px', background: headerMsg.startsWith("Errore") ? '#fef2f2' : '#f0fdf4', border:`0.5px solid ${headerMsg.startsWith("Errore") ? '#fca5a5' : '#86efac'}` }}>
                  {headerMsg}
                </div>
              )}

              {/* Popup conferma aggiornamento report esistenti */}
              {confirmUpdateAll && (
                <div style={{ background: T.navyLight, border:`1px solid ${T.navy}`, padding:'16px 20px', borderRadius:4 }}>
                  <div style={{ fontSize:14, fontWeight:600, color:T.ink, marginBottom:6 }}>
                    Aggiornare anche i report esistenti?
                  </div>
                  <div style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.muted, marginBottom:16 }}>
                    Hai {reports.length} report salvati. Vuoi applicare la nuova intestazione anche a quelli già creati?
                  </div>
                  <div style={{ display:'flex', gap:10 }}>
                    <Btn onClick={()=>doSaveHeader(true)} disabled={savingHeader} style={{ flex:1 }}>
                      <ProgressLabel busy={savingHeader}>Sì, aggiorna tutti</ProgressLabel>
                    </Btn>
                    <Btn ghost onClick={()=>doSaveHeader(false)} disabled={savingHeader} style={{ flex:1 }}>
                      <ProgressLabel busy={savingHeader}>No, solo i nuovi</ProgressLabel>
                    </Btn>
                    <Btn ghost onClick={()=>setConfirmUpdateAll(false)} disabled={savingHeader}>
                      Annulla
                    </Btn>
                  </div>
                </div>
              )}

              {!confirmUpdateAll && (
                <div style={{ display:'flex', justifyContent:'flex-end', gap:10, paddingTop:10, borderTop:`0.5px solid ${T.border}` }}>
                  <Btn ghost onClick={()=>setViewTracked("list")}>← Indietro</Btn>
                  <Btn onClick={handleSaveHeader} disabled={savingHeader}>
                    <ProgressLabel busy={savingHeader} busyLabel="Salvataggio">Salva intestazione</ProgressLabel>
                  </Btn>
                </div>
              )}
            </div>
          )}

          {/* ══════════════ ANTEPRIMA REPORT ══════════════ */}
          {view === "preview" && previewReport && (
            <div style={{ display:'flex', flexDirection:'column', gap:20 }}>

              {/* Badge numero + metadati */}
              <div style={{ display:'flex', alignItems:'center', gap:16 }}>
                <div style={{ width:44, height:44, background:T.navyLight, border:`0.5px solid ${T.navy}`, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                  <span style={{ fontFamily:"var(--font-ui)", fontSize: 13, fontWeight:700, color:T.navy }}>#{previewReport.numero}</span>
                </div>
                <div>
                  <div style={{ fontSize:16, fontWeight:600, color:T.ink }}>{previewReport.nome_interno || previewReport.titolo || "Report"}</div>
                  {previewReport.titolo && previewReport.titolo !== previewReport.nome_interno && (
                    <div style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.navy, marginTop:2 }}>PDF: {previewReport.titolo}</div>
                  )}
                </div>
              </div>

              {/* Info */}
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8 }}>
                {[
                  ["Data e ora", formatDt(previewReport.data_ora)],
                  ["Luogo", previewReport.luogo || "—"],
                ].map(([k,v])=>(
                  <div key={k} style={{ padding:'10px 16px', background:T.bg, border:`0.5px solid ${T.border}` }}>
                    <div style={{ fontFamily:"var(--font-ui)", fontSize: 12,  color:T.muted, marginBottom:4 }}>{k}</div>
                    <div style={{ fontSize:13, color:T.ink }}>{v}</div>
                  </div>
                ))}
              </div>

              {/* Presenti */}
              {Array.isArray(previewReport.presenti) && previewReport.presenti.length > 0 && (
                <div>
                  <div style={{ fontFamily:"var(--font-ui)", fontSize: 12,  color:T.muted, marginBottom:8 }}>Presenti</div>
                  <div style={{ overflowX:'auto' }}>
                    <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12 }}>
                      <thead>
                        <tr>
                          {["Figura","Azienda","Referente","Email","Telefono"].map(h=>(
                            <th key={h} style={{ fontFamily:"var(--font-ui)", fontSize: 11,  color:T.muted, padding:'4px 8px', textAlign:'left', borderBottom:`0.5px solid ${T.border}` }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {previewReport.presenti.map((p,i)=>(
                          <tr key={i} style={{ borderBottom:`0.5px solid ${T.border}` }}>
                            {["figura","azienda","referente","email","telefono"].map(f=>(
                              <td key={f} style={{ padding:'6px 8px', color:T.ink, fontSize:12 }}>{p[f]||"—"}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Contenuto */}
              {previewReport.contenuto?.trim() && (
                <div>
                  <div style={{ fontFamily:"var(--font-ui)", fontSize: 12,  color:T.muted, marginBottom:8 }}>Report</div>
                  <div style={{ fontSize:13, color:T.ink, lineHeight:1.7, whiteSpace:'pre-wrap', padding:'16px 16px', background:T.bg, border:`0.5px solid ${T.border}` }}>
                    {previewReport.contenuto}
                  </div>
                </div>
              )}

              {/* Foto */}
              {previewFotos.length > 0 && (
                <div>
                  <div style={{ fontFamily:"var(--font-ui)", fontSize: 12,  color:T.muted, marginBottom:8 }}>Foto ({previewFotos.length})</div>
                  <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(100px, 1fr))', gap:8 }}>
                    {previewFotos.map(f=>(
                      <img key={f.id} src={f.url} alt="" style={{ width:'100%', height:120, objectFit:'cover', border:`0.5px solid ${T.border}` }}/>
                    ))}
                  </div>
                </div>
              )}

              {/* Azioni */}
              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', paddingTop:10, borderTop:`0.5px solid ${T.border}` }}>
                <Btn ghost onClick={()=>{ setViewTracked("list"); setPreviewReport(null); }}>← Lista</Btn>
                <div style={{ display:'flex', gap:10 }}>
                  <Btn ghost onClick={async ()=>{
                    const { data:rf } = await supabase.from("report_cantiere_foto").select("*").eq("report_id",previewReport.id).order("ordine",{ascending:true});
                    generatePdf({ report:previewReport, project, studio, fotos:rf||[] });
                  }}>↓ PDF</Btn>
                  <Btn ghost onClick={()=>shareReport(previewReport)} disabled={shareBusy===previewReport.id}>
                    <span style={{ display:'inline-flex', alignItems:'center', gap:6 }}><IconaCondividi size={15}/>{shareBusy===previewReport.id ? "Preparo…" : "Condividi"}</span>
                  </Btn>
                  {canManage && <Btn onClick={()=>{ openEdit(previewReport); }}>Modifica</Btn>}
                </div>
              </div>
            </div>
          )}

          {/* ══════════════ FORM REPORT ══════════════ */}
          {view === "form" && (
            <div style={{ display:'flex', flexDirection:'column', gap:20 }}>

              {/* Nome + dati principali in stile Calendar */}
              <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
                <input type="text" value={form.nome_interno} onChange={e=>setForm(f=>({...f,nome_interno:e.target.value}))}
                  placeholder="Nome del report (es. Sopralluogo cucina)" aria-label="Nome nell'app"
                  style={inputPiatto(T, { fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', padding: '2px 2px' })}/>
                <FormGroup>
                  <FormRow icon="doc">
                    <input type="text" value={form.titolo} onChange={e=>setForm(f=>({...f,titolo:e.target.value}))}
                      placeholder="Titolo nel PDF (es. Verifica tramezzature interne)" aria-label="Titolo PDF" style={inputPiatto(T)}/>
                  </FormRow>
                  <FormRow icon="indirizzo">
                    <input type="text" value={form.luogo} onChange={e=>setForm(f=>({...f,luogo:e.target.value}))}
                      placeholder="Luogo del cantiere" aria-label="Luogo" style={inputPiatto(T)}/>
                  </FormRow>
                  <FormRow icon="data" last>
                    <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:12 }}>
                      <span style={{ fontSize:15, color:T.ink }}>Data e ora</span>
                      <input type="datetime-local" value={toInputDt(form.data_ora)} onChange={e=>setForm(f=>({...f,data_ora:fromInputDt(e.target.value)}))}
                        aria-label="Data e ora" style={inputPiatto(T, { width: 210, textAlign:'right' })}/>
                    </div>
                  </FormRow>
                </FormGroup>
              </div>

              {/* Tabella presenti */}
              <div>
                <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:8 }}>
                  <div style={{ fontSize:15, fontWeight:650, color:T.ink }}>Presenti{form.presenti.length ? ` · ${form.presenti.length}` : ''}</div>
                  <div style={{ display:'flex', gap:6, alignItems:'center' }}>
                    {/* Dropdown team */}
                    {teamMembers.length > 0 && (
                      <div style={{ position:'relative' }}>
                        <button
                          onClick={e => {
                            const r = e.currentTarget.getBoundingClientRect();
                            setTeamDropOpen(p => !p);
                            // salva posizione per dropdown fixed
                            e.currentTarget._rect = r;
                          }}
                          style={{ background:'none', border:`1px solid ${T.border}`, borderRadius: 99, color:T.ink, fontFamily:"var(--font-ui)", fontSize: 13, padding:'6px 12px', cursor:'pointer' }}>
                          + Dal team
                        </button>
                        {teamDropOpen && (() => {
                          const btn = document.activeElement?.closest?.('button') || null;
                          return (
                            <div className="asm-menu" style={{ position:'absolute', right:0, top:'100%', marginTop:4, zIndex:200, background:T.glassBg, backdropFilter:T.blur, WebkitBackdropFilter:T.blur, border:`1px solid ${T.glassBorder}`, borderRadius:12, padding:4, boxShadow:T.shadowMd, minWidth:220, maxHeight:260, overflowY:'auto' }}>
                              {teamMembers.map(m => (
                                <button key={m.id} onClick={() => addFromTeam(m)}
                                  style={{ display:'block', width:'100%', padding:'8px 12px', textAlign:'left', background:'none', border:'none', borderRadius:8, cursor:'pointer', fontFamily:"var(--font-ui)", fontSize:14, color:T.ink }}>
                                  <div style={{ fontWeight:600 }}>{m.user_name || m.user_email}</div>
                                  <div style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.muted, marginTop:2 }}>{m.role_internal || ""}</div>
                                </button>
                              ))}
                            </div>
                          );
                        })()}
                      </div>
                    )}
                    <button onClick={addP} style={{ background:'none', border:`1px solid ${T.border}`, borderRadius: 99, color:T.navy, fontWeight:600, fontFamily:"var(--font-ui)", fontSize: 13, padding:'6px 12px', cursor:'pointer' }}>
                      + Aggiungi persona
                    </button>
                  </div>
                </div>
                {form.presenti.length === 0 ? (
                  <div style={{ fontSize: 14, color:T.muted, padding:'18px 16px', textAlign:'center', border:`1px dashed ${T.border}`, borderRadius:16 }}>
                    Nessun presente: aggiungi le persone o compila l'Anagrafica del progetto
                  </div>
                ) : (
                  <div style={{ overflowX:'auto', background:T.inputBg, border:`1px solid ${T.border}`, borderRadius:16 }}>
                    <table style={{ width:'100%', borderCollapse:'collapse', fontSize:13 }}>
                      <thead>
                        <tr>
                          {["","Figura","Azienda","Referente","Email","Telefono",""].map((h,hi)=>(
                            <th key={hi} style={{ fontFamily:"var(--font-ui)", fontSize: 12, fontWeight:500, color:T.muted, padding:'10px 8px 6px', textAlign:'left', borderBottom:`0.5px solid ${T.border}`, whiteSpace:'nowrap' }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {form.presenti.map((p,i)=>(
                          <tr key={i}
                            onDragOver={e=>{ if (dragP===null) return; e.preventDefault(); e.dataTransfer.dropEffect='move'; if (overP!==i) setOverP(i); }}
                            onDrop={e=>{ e.preventDefault(); if (dragP!==null) moveP(dragP,i); setDragP(null); setOverP(null); }}
                            style={{ borderBottom:`0.5px solid ${T.border}`, opacity: dragP===i ? 0.4 : 1,
                              boxShadow: dragP!==null && overP===i && dragP!==i ? `inset 0 ${dragP<i?-2:2}px 0 ${T.navy}` : 'none' }}>
                            <td style={{ padding:'4px 2px', whiteSpace:'nowrap', width:1 }}>
                              <div style={{ display:'flex', alignItems:'center', gap:2 }}>
                                <span draggable title="Trascina per riordinare"
                                  onDragStart={e=>{ setDragP(i); e.dataTransfer.effectAllowed='move'; try { e.dataTransfer.setData('text/plain', String(i)); } catch {} const tr=e.currentTarget.closest('tr'); if (tr) e.dataTransfer.setDragImage(tr, 12, 16); }}
                                  onDragEnd={()=>{ setDragP(null); setOverP(null); }}
                                  style={{ cursor:'grab', color:T.muted, fontSize:13, padding:'0 3px', userSelect:'none', lineHeight:1 }}>⋮⋮</span>
                                <div style={{ display:'flex', flexDirection:'column' }}>
                                  <button type="button" onClick={()=>moveP(i,i-1)} disabled={i===0} title="Sposta su"
                                    style={{ background:'none', border:'none', padding:'0 4px', fontSize:10, lineHeight:'13px', color: i===0 ? T.border : T.muted, cursor: i===0 ? 'default' : 'pointer' }}>▲</button>
                                  <button type="button" onClick={()=>moveP(i,i+1)} disabled={i===form.presenti.length-1} title="Sposta giù"
                                    style={{ background:'none', border:'none', padding:'0 4px', fontSize:10, lineHeight:'13px', color: i===form.presenti.length-1 ? T.border : T.muted, cursor: i===form.presenti.length-1 ? 'default' : 'pointer' }}>▼</button>
                                </div>
                              </div>
                            </td>
                            {["figura","azienda","referente","email","telefono"].map(field=>(
                              <td key={field} style={{ padding:'4px 4px' }}>
                                <input type="text" value={p[field]||""} onChange={e=>updateP(i,field,e.target.value)}
                                  placeholder={field[0].toUpperCase()+field.slice(1)}
                                  style={inputPiatto(T, { fontSize:14, padding:'6px 4px', minWidth: field === 'email' ? 150 : 90 })}/>
                              </td>
                            ))}
                            <td style={{ padding:'4px 4px' }}>
                              <button onClick={()=>removeP(i)} style={{ background:'none', border:'none', color:'#ef4444', cursor:'pointer', fontSize:14 }}>✕</button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Contenuto */}
              <div>
                <div style={{ fontSize:15, fontWeight:650, color:T.ink, marginBottom:8 }}>Contenuto</div>
                <textarea value={form.contenuto} onChange={e=>setForm(f=>({...f,contenuto:e.target.value}))} onKeyDown={e=>handleListKeyDown(e,form.contenuto,val=>setForm(f=>({...f,contenuto:val})))}
                  placeholder="Descrivi cosa è stato verificato, le prescrizioni operative, l'esito del sopralluogo..."
                  rows={10} style={{ ...inputSt, resize:'vertical', minHeight:200, lineHeight:1.6, fontSize:15, padding:'14px 16px', borderRadius:16 }}/>
              </div>

              {/* ── Foto ── */}
              <div>
                <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:10 }}>
                  <div style={{ fontSize:15, fontWeight:650, color:T.ink }}>Foto{fotos.length ? ` · ${fotos.length}` : ''}</div>
                  <div style={{ display:'flex', gap:8, alignItems:'center' }}>
                    {!editingId && (
                      <span style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.muted }}>
                        Salva il report per aggiungere foto
                      </span>
                    )}
                    {editingId && (
                      <>
                        <input ref={fotoInputRef} type="file" accept="image/*" multiple onChange={handleFotoUpload} style={{ display:'none' }}/>
                        <button onClick={()=>fotoInputRef.current?.click()} disabled={uploadingFoto}
                          style={{ border:`1px solid ${T.border}`, borderRadius: 99, background:'transparent', color:T.navy, fontWeight:600, fontFamily:"var(--font-ui)", fontSize: 13, padding:'6px 12px', cursor:'pointer' }}>
                          <ProgressLabel busy={uploadingFoto} busyLabel="Caricamento">+ Aggiungi foto</ProgressLabel>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {fotos.length === 0 ? (
                  <div style={{ fontFamily:"var(--font-ui)", fontSize: 12, color:T.muted, padding:'12px 0' }}>
                    {editingId ? "Nessuna foto ancora — clicca \"+ Aggiungi foto\"" : ""}
                  </div>
                ) : (
                  <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(100px, 1fr))', gap:10 }}>
                    {fotos.map(foto => (
                      <div key={foto.id} style={{ position:'relative', aspect:'square' }}>
                        <img src={foto.url} alt="" style={{ width:'100%', height:120, objectFit:'cover', display:'block', borderRadius:12, border:`1px solid ${T.border}` }}/>
                        <button onClick={()=>handleFotoDelete(foto)}
                          style={{ position:'absolute', top:4, right:4, width:22, height:22, borderRadius:'50%', background:'rgba(0,0,0,0.6)', border:'none', color:'#fff', fontSize:12, cursor:'pointer', display:'flex', alignItems:'center', justifyContent:'center', lineHeight:1 }}>
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {saveOk && (
                <div style={{ background:'#f0fdf4', border:'1px solid #86efac', borderRadius:12, padding:'10px 16px', fontFamily:"var(--font-ui)", fontSize: 13, color:'#16a34a' }}>
                  {saveOk === "offline"
                    ? "✓ Salvato sul telefono: niente campo, lo invio appena torna la connessione. Puoi aggiungere le foto qui sotto."
                    : "✓ Report salvato — ora puoi aggiungere le foto qui sotto"}
                </div>
              )}
              {saveError && (
                <div style={{ background:'#fef2f2', border:'1px solid #fca5a5', borderRadius:12, padding:'10px 16px', fontFamily:"var(--font-ui)", fontSize: 13, color:'#b91c1c' }}>
                  ⚠ Errore: {saveError}
                </div>
              )}

              <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', paddingTop:10, borderTop:`0.5px solid ${T.border}` }}>
                <Btn ghost onClick={()=>{ setViewTracked("list"); setEditingId(null); setFotos([]); }}>← Indietro</Btn>
                <Btn onClick={handleSave} disabled={saving || (!form.nome_interno.trim() && !form.titolo.trim())}>
                  <ProgressLabel busy={saving} busyLabel="Salvataggio">{editingId ? "Aggiorna" : "Salva report"}</ProgressLabel>
                </Btn>
              </div>
            </div>
          )}

        </div>
    </ToolModal>
  );

  // Foglio "PDF pronto": Safari vuole un tocco nuovo per aprire la condivisione
  const sheetShare = (shareReady || shareMsg) && (
    <BodyPortal>
      <div onClick={()=>{ setShareReady(null); setShareMsg(""); }} style={{ position:'fixed', inset:0, zIndex:400, background:'rgba(0,0,0,0.25)', display:'flex', alignItems:'flex-end', justifyContent:'center', padding:16 }}>
        <div onClick={e=>e.stopPropagation()} className="asm-menu" style={{ width:'100%', maxWidth:420, background:isDark?'#1c1c1e':'#ffffff', borderRadius:16, padding:16, boxShadow:T.shadowMd, display:'flex', flexDirection:'column', gap:12, marginBottom:'env(safe-area-inset-bottom)' }}>
          <div style={{ fontFamily:"var(--font-ui)", fontSize:15, fontWeight:600, color:T.ink }}>{shareReady ? "PDF pronto" : "Condivisione"}</div>
          <div style={{ fontFamily:"var(--font-ui)", fontSize:13, color:T.muted }}>{shareReady ? shareReady.file.name : shareMsg}</div>
          <div style={{ display:'flex', gap:10, justifyContent:'flex-end' }}>
            <Btn ghost onClick={()=>{ setShareReady(null); setShareMsg(""); }}>{shareReady ? "Annulla" : "Chiudi"}</Btn>
            {shareReady && <Btn onClick={async ()=>{
              const r = shareReady; setShareReady(null);
              const esito = await condividiFile(r.file, { title:r.title, text:r.text });
              if (esito === "non-supportato" || esito === "serve-tocco") scaricaFile(r.file);
            }}><span style={{ display:'inline-flex', alignItems:'center', gap:6 }}><IconaCondividi size={15}/>Condividi</span></Btn>}
          </div>
        </div>
      </div>
    </BodyPortal>
  );

  return <>{widget}{modal}{sheetShare}</>;
}
