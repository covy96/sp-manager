import { useLocation, useNavigate } from "react-router-dom";
import { useTheme } from "../contexts/ThemeContext";
import { useStudio } from "../hooks/useStudio";
import { useIsMobile } from "../hooks/useIsMobile";

// Impostazioni in stile "Impostazioni di sistema": menu delle sezioni a
// sinistra (solo desktop), pagina a destra. Su mobile mostra solo la pagina.

const P = {
  profilo:   "M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z",
  notifiche: "M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9",
  aspetto:   "M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z",
  piano:     "M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z",
  studio:    "M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4",
  servizi:   "M4 6h16M4 12h16M4 18h10",
  clienti:   "M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z",
  doc:       "M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z",
  archivio:  "M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4",
  cartella:  "M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z",
  esporta:   "M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4",
  cestino:   "M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16",
};

export const SEZIONI_IMPOSTAZIONI = [
  { gruppo: "Account", voci: [
    { label: "Profilo",   path: "/impostazioni/profilo",   icon: "profilo" },
    { label: "Notifiche", path: "/impostazioni/notifiche", icon: "notifiche" },
    { label: "Aspetto",   path: "/impostazioni/aspetto",   icon: "aspetto" },
    { label: "Piano",     path: "/impostazioni/piano",     icon: "piano", soloTitolari: true },
  ]},
  { gruppo: "Studio", voci: [
    { label: "Profilo studio", path: "/impostazioni/profilo-studio", icon: "studio" },
    { label: "Servizi",        path: "/impostazioni/servizi",        icon: "servizi" },
    { label: "Clienti",        path: "/impostazioni/clienti",        icon: "clienti" },
  ]},
  { gruppo: "Documenti", voci: [
    { label: "Regolazione offerta",    path: "/impostazioni/regolazione-offerta",    icon: "doc" },
    { label: "Regolazione capitolato", path: "/impostazioni/regolazione-capitolato", icon: "doc" },
    { label: "Report di cantiere",     path: "/impostazioni/report",                 icon: "doc" },
  ]},
  { gruppo: "Archivio", voci: [
    { label: "Progetti archiviati", path: "/impostazioni/progetti-archiviati", icon: "archivio" },
    { label: "Commesse archiviate", path: "/impostazioni/commesse-archiviate", icon: "cartella" },
    { label: "Esporta dati",        path: "/impostazioni/esporta",             icon: "esporta" },
    { label: "Cestino",             path: "/impostazioni/cestino",             icon: "cestino" },
  ]},
];

function Icona({ d, color }) {
  return (
    <svg width="17" height="17" fill="none" viewBox="0 0 24 24" stroke={color} strokeWidth={1.6} style={{ flexShrink: 0 }}>
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  );
}

export default function SettingsShell({ children }) {
  const { T, isDark } = useTheme();
  const isMobile = useIsMobile();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { teamMember } = useStudio();
  const titolare = ["Owner", "Partner"].includes(teamMember?.role_internal);

  if (isMobile) return children;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 232px", gap: 28, alignItems: "start" }}>
      <nav className="glass-card" aria-label="Impostazioni" style={{ gridColumn: 2, gridRow: 1, position: "sticky", top: 16, padding: "18px 10px 12px", borderRadius: 20 }}>
        <div style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-0.02em", color: T.ink, padding: "0 10px 10px" }}>Impostazioni</div>
        {SEZIONI_IMPOSTAZIONI.map((g) => (
          <div key={g.gruppo} style={{ marginTop: 8 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: T.muted, padding: "6px 10px 4px" }}>{g.gruppo}</div>
            {g.voci.filter((v) => !v.soloTitolari || titolare).map((v) => {
              const attiva = pathname === v.path || pathname.startsWith(v.path + "/");
              return (
                <button key={v.path} onClick={() => navigate(v.path)} aria-current={attiva ? "page" : undefined}
                  style={{
                    width: "100%", display: "flex", alignItems: "center", gap: 10, height: 36, padding: "0 10px",
                    background: attiva ? T.navy : "transparent", color: attiva ? "#fff" : T.ink,
                    border: "none", cursor: "pointer", textAlign: "left",
                    fontFamily: "var(--font-ui)", fontSize: 14, fontWeight: attiva ? 600 : 500,
                    transition: "background .15s",
                  }}
                  onMouseEnter={(e) => { if (!attiva) e.currentTarget.style.background = isDark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.05)"; }}
                  onMouseLeave={(e) => { if (!attiva) e.currentTarget.style.background = "transparent"; }}>
                  <Icona d={P[v.icon]} color={attiva ? "#fff" : T.muted} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{v.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>
      <div style={{ minWidth: 0, gridColumn: 1, gridRow: 1 }}>{children}</div>
    </div>
  );
}
