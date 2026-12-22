import "./lib/numberGrouping";
import "./lib/escChiudePopup";
import { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import "./index.css";
import { supabase, getSessionAncheOffline } from "./lib/supabase";
import { initTheme } from "./contexts/ThemeContext";
import { upsertSavedAccount } from "./lib/accounts";
import { initSentry } from "./lib/sentry";
import { avviaSincronizzazione } from "./lib/offlineOutbox";

initSentry();
initTheme();
avviaSincronizzazione();

// Service worker (notifiche + offline): registrato sempre, poi a riposo chiede di
// salvare sul dispositivo i file della versione attuale per aprire l'app senza campo.
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register("/firebase-messaging-sw.js").then(() => navigator.serviceWorker.ready).then((reg) => {
    setTimeout(() => reg.active?.postMessage({ type: "precache" }), 3000);
  }).catch(() => {});
}
// Cambio utente o uscita: via i dati salvati per l'offline (non devono restare a un altro account)
const svuotaDatiOffline = () => {
  try { navigator.serviceWorker?.controller?.postMessage({ type: "svuota-dati" }); } catch { /* niente */ }
  try { window.caches?.delete("asm-dati-v1"); } catch { /* niente */ }
};

function Root() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const getSession = async () => {
      const sessione = await getSessionAncheOffline();
      setSession(sessione);
      setLoading(false);
    };

    getSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      // Offline il rinnovo del token fallisce: non è un'uscita, teniamo la sessione salvata
      if (!nextSession && _event !== "SIGNED_OUT" && navigator.onLine === false) return;
      setSession(nextSession);
      // dati offline legati all'utente: si svuotano all'uscita o se entra un altro account
      try {
        const prev = localStorage.getItem("asm-offline-user");
        const cur = nextSession?.user?.id || null;
        if (_event === "SIGNED_OUT" || (cur && prev && prev !== cur)) svuotaDatiOffline();
        if (cur) localStorage.setItem("asm-offline-user", cur);
      } catch { /* storage non disponibile */ }
      // Salva il refresh token ogni volta che la sessione cambia
      if (nextSession?.user?.id) {
        upsertSavedAccount({
          userId:       nextSession.user.id,
          email:        nextSession.user.email,
          refreshToken: nextSession.refresh_token,
          studioId:     localStorage.getItem('asm-active-studio') || null,
        });
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 text-slate-600">
        Caricamento...
      </div>
    );
  }

  return (
    <BrowserRouter>
      <App session={session} />
    </BrowserRouter>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(<Root />);
