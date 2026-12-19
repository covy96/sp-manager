import { useTheme } from "../contexts/ThemeContext";

// Righe di form in stile "nuovo evento" di Google Calendar: icona + campo senza bordo, raggruppate in un riquadro.
export const FORM_ICONS = {
  cliente: "M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z",
  indirizzo: "M12 21s-7-6.2-7-11a7 7 0 1114 0c0 4.8-7 11-7 11z M12 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z",
  data: "M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z",
  gantt: "M4 6h16M4 10h10M4 14h12M4 18h8",
  team: "M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z",
  numero: "M7 20l2-16M15 20l2-16M4 9h16M3 15h16",
  note: "M4 6h16M4 12h16M4 18h10",
  euro: "M17 6.5A6.5 6.5 0 1017 17.5M4 10h9M4 14h9",
  progetto: "M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z",
  edificio: "M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6M9 10h.01M15 10h.01",
  impianti: "M13 2L4 14h7l-1 8 9-12h-7l1-8z",
  percento: "M19 5L5 19M7.5 9a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM16.5 18a1.5 1.5 0 100-3 1.5 1.5 0 000 3z",
  telefono: "M3 5a2 2 0 012-2h3.28a1 1 0 01.95.68l1.5 4.49a1 1 0 01-.5 1.21l-2.26 1.13a11 11 0 005.52 5.52l1.13-2.26a1 1 0 011.21-.5l4.49 1.5a1 1 0 01.68.95V19a2 2 0 01-2 2h-1C9.72 21 3 14.28 3 6V5z",
  email: "M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z",
  ruolo: "M10 6H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V8a2 2 0 00-2-2h-5m-4 0V5a2 2 0 114 0v1m-4 0a2 2 0 104 0",
  doc: "M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z",
  stato: "M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z",
  servizi: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2",
};
export function FormRow({ icon, children, last, alignTop }) {
  const { T } = useTheme();
  return (
    <div style={{ display: 'flex', alignItems: alignTop ? 'flex-start' : 'center', gap: 14, padding: '12px 16px', borderBottom: last ? 'none' : `0.5px solid ${T.border}`, position: 'relative' }}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke={T.muted} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: alignTop ? 2 : 0 }}><path d={FORM_ICONS[icon]} /></svg>
      <div style={{ flex: 1, minWidth: 0 }}>{children}</div>
    </div>
  );
}
export function FormGroup({ children }) {
  const { T } = useTheme();
  return <div style={{ background: T.inputBg, border: `1px solid ${T.border}`, borderRadius: 16, overflow: 'visible' }}>{children}</div>;
}
export const inputPiatto = (T, extra = {}) => ({ width: '100%', boxSizing: 'border-box', border: 'none', background: 'transparent', outline: 'none', fontSize: 15, color: T.ink, padding: '2px 0', ...extra });

