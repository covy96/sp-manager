// Titolo della scheda del browser per ogni pagina (es. "Offerte · ASM").
// La voce più specifica vince: si cerca il prefisso più lungo che combacia.
const TITOLI = {
  "/": "ASM · Gestionale per studi di architettura",
  "/landing": "ASM · Gestionale per studi di architettura",
  "/login": "Accedi",
  "/register": "Registrati",
  "/crea-studio": "Crea il tuo studio",
  "/unisciti": "Entra in uno studio",
  "/reset-password": "Reimposta password",
  "/onboarding": "Benvenuto",
  "/dashboard": "Dashboard",
  "/scrivania": "Scrivania",
  "/timesheet": "Timesheet",
  "/progetti": "Progetti",
  "/offerte": "Offerte",
  "/commesse": "Commesse",
  "/proforma": "Proforma",
  "/fatture": "Fatture",
  "/clienti": "Clienti",
  "/team": "Team",
  "/report": "Report",
  "/calendario": "Calendario",
  "/gantt-progetti": "Gantt",
  "/analisi-hub": "Analisi",
  "/impostazioni": "Impostazioni",
  "/impostazioni/profilo": "Profilo",
  "/impostazioni/profilo-studio": "Profilo studio",
  "/impostazioni/aspetto": "Aspetto",
  "/impostazioni/notifiche": "Notifiche",
  "/impostazioni/piano": "Piano",
  "/impostazioni/servizi": "Servizi",
  "/impostazioni/clienti": "Clienti",
  "/impostazioni/voci-offerta": "Voci offerta",
  "/impostazioni/regolazione-offerta": "Regolazione offerta",
  "/impostazioni/regolazione-capitolato": "Regolazione capitolato",
  "/impostazioni/report": "Impostazioni report",
  "/impostazioni/esporta": "Esporta dati",
  "/impostazioni/cestino": "Cestino",
  "/impostazioni/progetti-archiviati": "Progetti archiviati",
  "/impostazioni/commesse-archiviate": "Commesse archiviate",
  "/privacy": "Privacy policy",
  "/termini": "Termini di servizio",
  "/cookie-policy": "Cookie policy",
  "/dpa": "Accordo trattamento dati",
  "/info": "Info",
};

const PERCORSI = Object.keys(TITOLI).sort((a, b) => b.length - a.length);

export function titoloPagina(pathname) {
  const p = (pathname || "/").replace(/\/+$/, "") || "/";
  if (p === "/") return TITOLI["/"];
  const chiave = PERCORSI.find((k) => k !== "/" && (p === k || p.startsWith(k + "/")));
  if (!chiave) return "Pagina non trovata · ASM";
  const t = TITOLI[chiave];
  return t.startsWith("ASM") ? t : `${t} · ASM`;
}
