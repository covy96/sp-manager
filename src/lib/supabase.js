import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.warn(
    "Supabase env vars missing: set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY",
  );
}

// Avvio senza rete con il token scaduto: supabase-js bloccherebbe ogni lettura
// per ~30 s provando a rinnovarlo. Offline lo consideriamo ancora valido (le
// letture arrivano comunque dalla copia offline) e lo rinnoviamo appena torna la rete.
let tokenProrogato = false;
try {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    const ora = Math.floor(Date.now() / 1000);
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!/^sb-.+-auth-token$/.test(k)) continue;
      const v = JSON.parse(localStorage.getItem(k) || "null");
      if (v?.access_token && v.refresh_token && (v.expires_at ?? 0) < ora + 120) {
        localStorage.setItem(k, JSON.stringify({ ...v, expires_at: ora + 3600 }));
        tokenProrogato = true;
      }
    }
  }
} catch { /* storage non disponibile */ }

// Senza rete supabase-js riprova ogni lettura fallita 3 volte (1+2+4 s): le
// pagine restavano ~7 s su "Caricamento". Offline l'errore torna subito (il
// codice ABORT_ERR dice a supabase-js di non riprovare); i dati salvati per
// l'offline arrivano comunque dal service worker prima di arrivare qui.
async function fetchSenzaRiprovareOffline(...args) {
  try {
    return await fetch(...args);
  } catch (err) {
    if (typeof navigator !== "undefined" && navigator.onLine === false && err && typeof err === "object") {
      try { err.code = "ABORT_ERR"; } catch { /* errore non modificabile */ }
    }
    throw err;
  }
}

export const supabase = createClient(supabaseUrl ?? "", supabaseAnonKey ?? "", {
  global: { fetch: fetchSenzaRiprovareOffline },
});

// getUser chiede sempre al server: senza rete fallisce e le pagine dicevano
// "Utente non autenticato". Offline rispondiamo con l'utente della sessione salvata.
{
  const getUserOriginale = supabase.auth.getUser.bind(supabase.auth);
  supabase.auth.getUser = async (...args) => {
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    if (!offline) {
      const res = await getUserOriginale(...args);
      const msg = String(res?.error?.message || "");
      if (!res?.error || !/fetch|network|load failed/i.test(msg)) return res;
    }
    const { data } = await supabase.auth.getSession();
    const user = data?.session?.user ?? null;
    return user ? { data: { user }, error: null } : getUserOriginale(...args);
  };
}

if (tokenProrogato && typeof window !== "undefined") {
  window.addEventListener("online", () => { supabase.auth.refreshSession().catch(() => {}); }, { once: true });
}

const DEFAULT_SERVICE_TEMPLATES = [
  { service_name: "DIREZIONE LAVORI", order: 1 },
  { service_name: "PROJECT MANAGEMENT", order: 2 },
  { service_name: "INSEGNE", order: 3 },
  { service_name: "OSAP", order: 4 },
  { service_name: "SCIA COMMERCIALE", order: 5 },
  { service_name: "PRATICA EDILIZIA", order: 6 },
  { service_name: "CATASTO", order: 7 },
  { service_name: "PROGETTO ARCHITETTONICO", order: 8 },
  { service_name: "GESTIONE FORNITURE", order: 8 },
];

export async function seedServiceTaskTemplates(studioId) {
  if (!studioId) return;
  const rows = DEFAULT_SERVICE_TEMPLATES.map(t => ({ ...t, studio: studioId }));
  const { error } = await supabase
    .from("service_task_templates")
    .upsert(rows, { onConflict: "studio,service_name" });

  if (error) {
    console.error("Errore seed service_task_templates:", error.message);
  }
}

export async function getOrCreateTeamMember(user) {
  if (!user?.id) throw new Error("User non valido.");

  const { data: members, error: findError } = await supabase
    .from("team_members")
    .select("*")
    .eq("user_account", user.id)
    .order("created_at", { ascending: true });

  if (findError) throw new Error(findError.message);

  if (members && members.length > 0) {
    const savedStudioId = localStorage.getItem("asm-active-studio");
    if (savedStudioId) {
      const match = members.find(m => m.studio === savedStudioId);
      if (match) return match;
    }
    return members[0];
  }

  const { data: created, error: createError } = await supabase
    .from("team_members")
    .insert({ user_account: user.id, user_email: user.email ?? null, user_name: user.email ?? "Utente", active: true })
    .select("*")
    .single();

  if (createError) throw new Error(createError.message);
  return created;
}

export async function getUserStudios(userId) {
  const { data: members } = await supabase
    .from("team_members")
    .select("id, studio, role_internal, studios(id, name)")
    .eq("user_account", userId)
    .not("studio", "is", null);
  return members ?? [];
}

// Sessione salvata sul dispositivo (chiave sb-<progetto>-auth-token di supabase-js).
function sessioneSalvata() {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (/^sb-.+-auth-token$/.test(k)) {
        const v = JSON.parse(localStorage.getItem(k) || "null");
        const s = v?.currentSession ?? v;
        if (s?.user?.id && s?.access_token) return s;
      }
    }
  } catch { /* storage non disponibile */ }
  return null;
}

// getSession che non resta appeso senza rete: con il token scaduto supabase-js
// prova a rinnovarlo e, offline, riprova per decine di secondi (schermata
// "Caricamento..." ferma) o restituisce null (sembra un'uscita). Offline usiamo
// la sessione salvata: i dati arrivano comunque dalla copia offline.
export async function getSessionAncheOffline() {
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;
  const salvata = sessioneSalvata();
  if (!offline || !salvata) {
    const { data } = await supabase.auth.getSession();
    return data.session;
  }
  const timeout = new Promise((r) => setTimeout(() => r("timeout"), 1500));
  const res = await Promise.race([supabase.auth.getSession().then((x) => x.data.session).catch(() => null), timeout]);
  return res && res !== "timeout" ? res : salvata;
}
