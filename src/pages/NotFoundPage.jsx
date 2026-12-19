import { Link } from "react-router-dom";

// Pagina 404: indirizzo inesistente. Prima rimandava al login senza spiegazioni.
export default function NotFoundPage({ session }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0E0E0D] p-6" style={{ background: "radial-gradient(ellipse at 50% 35%, #13315C 0%, #0E0E0D 70%)" }}>
      <div className="w-full max-w-md text-center">
        <div style={{ fontFamily: "var(--font-label)", fontSize: 11, letterSpacing: "0.3em", textTransform: "uppercase", color: "rgba(217,201,138,0.7)" }}>
          Errore 404
        </div>
        <h1 className="mt-4 text-[34px] font-semibold leading-tight tracking-[-0.03em] text-[#EEF1F6]">
          Questa pagina non esiste
        </h1>
        <p className="mx-auto mt-3 max-w-sm text-[14px] leading-relaxed text-[rgba(238,241,246,0.55)]">
          Il link potrebbe essere sbagliato o la pagina è stata spostata.
        </p>
        <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
          {session ? (
            <Link to="/dashboard" className="w-full rounded-[10px] bg-[#D9C98A] px-6 py-3 text-[14px] font-semibold text-[#0E0E0D] sm:w-auto">
              Torna alla dashboard
            </Link>
          ) : (
            <>
              <Link to="/login" className="w-full rounded-[10px] bg-[#D9C98A] px-6 py-3 text-[14px] font-semibold text-[#0E0E0D] sm:w-auto">
                Accedi
              </Link>
              <Link to="/landing" className="w-full rounded-[10px] border border-[rgba(238,241,246,0.25)] px-6 py-3 text-[14px] text-[rgba(238,241,246,0.8)] sm:w-auto">
                Vai al sito
              </Link>
            </>
          )}
        </div>
        <p className="mt-10 text-[12px] text-[rgba(238,241,246,0.35)]">
          Serve aiuto? <a href="mailto:info@asmstudio.it" className="underline">info@asmstudio.it</a>
        </p>
      </div>
    </main>
  );
}
