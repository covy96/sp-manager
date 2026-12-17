import { useState } from "react";
import { useTheme } from "../contexts/ThemeContext";

/**
 * Interruttore stile iOS con effetto "squash": mentre lo tieni premuto il
 * pollice si allunga verso il lato opposto, poi scivola e torna tondo.
 *
 * Props:
 *   checked, onChange(nuovoValore), disabled, busy (attesa salvataggio)
 *   size: "md" (44×26, default) | "sm" (34×20, per righe compatte)
 *   label: testo accessibile (aria-label) se non c'è un <label> accanto
 *   id: per collegarlo a un <label htmlFor>
 */
export default function Toggle({ checked, onChange, disabled = false, busy = false, size = "md", label, id, style = {} }) {
  const { T, isDark } = useTheme();
  const [pressed, setPressed] = useState(false);
  const sm = size === "sm";
  const W = sm ? 34 : 44;
  const H = sm ? 20 : 26;
  const P = sm ? 2 : 3;
  const K = H - P * 2;              // diametro pollice
  const stretch = pressed && !disabled && !busy ? (sm ? 5 : 7) : 0;
  const kw = K + stretch;
  const left = checked ? W - P - kw : P;
  const inattivo = disabled || busy;

  const release = () => setPressed(false);

  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={!!checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => { if (!inattivo) onChange?.(!checked); }}
      onPointerDown={() => !inattivo && setPressed(true)}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onKeyDown={e => { if ((e.key === " " || e.key === "Enter") && !e.repeat) setPressed(true); }}
      onKeyUp={release}
      onBlur={release}
      className="asm-toggle"
      style={{
        position: "relative", width: W, height: H, borderRadius: H / 2, flexShrink: 0,
        border: "none", padding: 0,
        background: checked ? T.navy : (isDark ? "rgba(120,120,128,0.36)" : "rgba(120,120,128,0.20)"),
        cursor: disabled ? "not-allowed" : busy ? "wait" : "pointer",
        opacity: disabled ? 0.4 : busy ? 0.7 : 1,
        transition: "background 240ms var(--ease-smooth), opacity 150ms ease",
        WebkitTapHighlightColor: "transparent",
        ...style,
      }}
    >
      <span
        aria-hidden
        style={{
          position: "absolute", top: P, left, width: kw, height: K, borderRadius: K / 2,
          background: "#fff",
          boxShadow: "0 3px 8px rgba(0,0,0,0.15), 0 1px 1px rgba(0,0,0,0.16), 0 0 0 0.5px rgba(0,0,0,0.04)",
          // Molla senza rimbalzo, come il resto dell'app
          transition: "left 300ms var(--ease-spring), width 220ms var(--ease-spring)",
        }}
      />
    </button>
  );
}
