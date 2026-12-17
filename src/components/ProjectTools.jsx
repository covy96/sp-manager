import { createContext, useCallback, useContext, useState } from "react";
import { createPortal } from "react-dom";
import BodyPortal from "./BodyPortal";
import { useTheme } from "../contexts/ThemeContext";

/**
 * Schermata progetto: gli strumenti (Pratiche, Documenti, Capitolato…) non
 * aprono più un popup ma si mostrano sotto le pill, al posto delle Attività.
 *
 * ProjectToolsProvider dice ai pannelli quale strumento è attivo e dove
 * disegnarsi (slot). Senza provider i pannelli tornano al vecchio modale.
 */
const ToolsCtx = createContext(null);

export const TOOL_ATTIVITA = "attivita";

export function ProjectToolsProvider({ active, setActive, slot, children }) {
  return <ToolsCtx.Provider value={{ active, setActive, slot }}>{children}</ToolsCtx.Provider>;
}

/**
 * Stato aperto/chiuso di uno strumento.
 * In linea: aperto = strumento attivo; chiudere = tornare alle Attività.
 */
export function useProjectTool(key) {
  const host = useContext(ToolsCtx);
  const [local, setLocal] = useState(false);
  const inline = !!host;
  const open = inline ? host.active === key : local;
  const setActive = host?.setActive;
  const setOpen = useCallback((v) => {
    if (!setActive) { setLocal(v); return; }
    setActive((cur) => {
      const isOpen = cur === key;
      const next = typeof v === "function" ? v(isOpen) : v;
      if (next) return key;
      return isOpen ? TOOL_ATTIVITA : cur;
    });
  }, [setActive, key]);
  return {
    key,
    inline,
    open,
    setOpen,
    slot: host?.slot ?? null,
    // da spargere sul pulsante-pill: GlidePills fa scivolare lo sfondo su quella attiva
    pillProps: inline ? { "data-glide-active": open ? "true" : "false", "aria-pressed": open } : {},
    // blocco scroll ed Esc servono solo al modale, non alla scheda in linea
    modal: !inline && open,
  };
}

/**
 * Contenitore dello strumento.
 * Modale: overlay fisso + card (stili originali del pannello).
 * In linea: la stessa card, a tutta larghezza, nello slot sotto le pill.
 * Niente backdrop-filter/transform sulla scheda: i sotto-modali fixed
 * dentro restano a schermo intero anche su iOS.
 */
export function ToolModal({ tool, overlayStyle, overlayProps, cardStyle, cardProps, inlineStyle, children }) {
  const { T } = useTheme();
  if (!tool.open) return null;
  if (tool.inline) {
    if (!tool.slot) return null;
    return createPortal(
      <div className="pd-tool-sheet" data-tool={tool.key} {...(cardProps || {})} onClick={undefined} style={{
        ...cardStyle,
        width: "100%", maxWidth: "none",
        height: "auto", maxHeight: "none", minHeight: 0,
        overflow: "visible",
        background: T.surface,
        backdropFilter: "none", WebkitBackdropFilter: "none",
        border: `1px solid ${T.border}`,
        borderRadius: T.radius,
        boxShadow: T.shadow,
        ...inlineStyle,
      }}>
        {children}
      </div>,
      tool.slot,
    );
  }
  return (
    <BodyPortal>
      <div style={overlayStyle} {...(overlayProps || {})}>
        <div style={cardStyle} {...(cardProps || {})}>{children}</div>
      </div>
    </BodyPortal>
  );
}

/** Segmento della barra strumenti (in linea): solo il nome, come in Analisi. */
export function ToolPill({ tool, label, onClick, title }) {
  return (
    <button type="button" role="tab" title={title} {...tool.pillProps} onClick={onClick ?? (() => tool.setOpen(true))}>
      {label}
    </button>
  );
}
