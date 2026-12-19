import "./lib/numberGrouping";
import "./lib/escChiudePopup";
import { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import "./index.css";
import { supabase } from "./lib/supabase";
import { initTheme } from "./contexts/ThemeContext";
import { upsertSavedAccount } from "./lib/accounts";
import { initSentry } from "./lib/sentry";

initSentry();
initTheme();

function Root() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const getSession = async () => {
      const { data } = await supabase.auth.getSession();
      setSession(data.session);
      setLoading(false);
    };

    getSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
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
