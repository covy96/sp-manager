// supabase/functions/check-promemoria/index.ts
// Cron ad alta frequenza (ogni 5 minuti) — invia il promemoria PUNTUALE delle task
// che hanno un orario preciso impostato (tasks.ora_pianificata = "HH:MM").
//
// A differenza di check-scadenze (giornaliero, raggruppa le scadenze del giorno),
// qui si notifica al minuto: quando l'ora impostata (Europe/Rome) è arrivata.
// La deduplica del tipo notifica + task_id evita invii ripetuti nei run successivi.
//
// Qui c'è anche il promemoria "compila le ore": dal lunedì al venerdì, all'orario
// scelto in Impostazioni → Notifiche (default 18:00), avvisa chi oggi non ha ancora
// inserito ore nel timesheet. Solo per chi ha usato il timesheet negli ultimi 30 giorni.
//
// E gli avvisi riepilogo "task in scadenza oggi" / "task scadute": partono agli orari
// che ogni utente sceglie in Impostazioni → Notifiche (notification_preferences.task_orari,
// es. ["08:00","14:00"]; default 08:00). Prima partivano da check-scadenze alle 8 per tutti.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";

const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const ROME_TZ = "Europe/Rome";

// ── "Non disturbare" — stesso comportamento del client (src/lib/notifications.js) ──
const _romeFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: ROME_TZ, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false,
});
const _dayIdx: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function _hmToMin(hm: string): number {
  const [h, m] = String(hm ?? "").split(":").map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

function _romeWeekMinutes(now: Date): number {
  const parts = _romeFmt.formatToParts(now);
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "Sun";
  const hh = Number(parts.find((p) => p.type === "hour")?.value) % 24;
  const mm = Number(parts.find((p) => p.type === "minute")?.value);
  return (_dayIdx[wd] ?? 0) * 1440 + hh * 60 + mm;
}

function isMuted(prefs: any, now: Date = new Date()): boolean {
  if (!prefs) return false;
  const m = prefs.mute_until;
  if (m === "indefinite") return true;
  if (m && !Number.isNaN(Date.parse(m)) && now < new Date(m)) return true;
  const q = prefs.quiet_hours;
  if (q?.enabled) {
    const cur = _romeWeekMinutes(now);
    const s = (q.startDay ?? 0) * 1440 + _hmToMin(q.startTime);
    const e = (q.endDay ?? 0) * 1440 + _hmToMin(q.endTime);
    if (s === e) return false;
    return s < e ? (cur >= s && cur < e) : (cur >= s || cur < e);
  }
  return false;
}

// Data (YYYY-MM-DD) e minuti-del-giorno correnti nel fuso Europe/Rome
function romeNow(): { dateISO: string; minutes: number } {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: ROME_TZ, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const dateISO = `${get("year")}-${get("month")}-${get("day")}`;
  const minutes = (Number(get("hour")) % 24) * 60 + Number(get("minute"));
  return { dateISO, minutes };
}

/** Crea notifica in DB + invia push. Gestisce preferenze e dedup (non duplica se già inviata oggi;
 *  con `since` non duplica se già inviata dopo quell'istante). */
async function notify({
  studioId, userEmail, type, title, message, link, taskId, todayISO, since,
}: {
  studioId: string; userEmail: string; type: string;
  title: string; message: string; link?: string; taskId?: string; todayISO: string; since?: string;
}) {
  const { data: member } = await db
    .from("team_members")
    .select("notification_preferences, fcm_token, fcm_tokens, web_push_subscription")
    .eq("user_email", userEmail)
    .eq("studio", studioId)
    .single();

  if (!member) return;
  if (member.notification_preferences?.[type] === false) return;

  // Dedup: non più di una notifica dello stesso tipo per la stessa task oggi
  let dedupQ = db
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("studio", studioId)
    .eq("user_email", userEmail)
    .eq("type", type)
    .gte("created_at", since ?? todayISO);
  if (taskId) dedupQ = dedupQ.eq("task_id", taskId);
  const { count } = await dedupQ;
  if ((count ?? 0) > 0) return;

  const { data: notif, error } = await db
    .from("notifications")
    .insert({
      studio: studioId, user_email: userEmail, type,
      title, message, link: link ?? null, task_id: taskId ?? null, read: false,
    })
    .select("id")
    .single();

  if (error) { console.error(`[notify] ${type}:`, error.message); return; }

  if (isMuted(member.notification_preferences)) return;

  await db.functions.invoke("send-push-notification", {
    body: { user_email: userEmail, studio: studioId, title, message, link: link ?? "/", notification_id: notif.id },
  }).catch((e: Error) => console.warn("[push]", e.message));

}

// ── Promemoria puntuale delle task con orario ────────────────────────────────
async function checkTaskPromemoria() {
  const { dateISO, minutes: nowMin } = romeNow();

  // Task di oggi (Rome) con orario impostato, non completate, assegnate
  const { data: tasks, error } = await db
    .from("tasks")
    .select("id, title, studio, project_id, assigned_member, data_pianificata, ora_pianificata, status")
    .eq("data_pianificata", dateISO)
    .not("ora_pianificata", "is", null)
    .neq("status", "completed")
    .is("deleted_at", null)
    .not("assigned_member", "is", null);

  if (error) { console.error("[promemoria]", error.message); return; }
  if (!tasks?.length) return;

  // Solo quelle il cui orario è già arrivato (entro la giornata di oggi)
  const due = tasks.filter((t) => _hmToMin(t.ora_pianificata) <= nowMin);
  if (!due.length) return;

  const memberIds = [...new Set(due.map((t) => t.assigned_member))];
  const { data: members } = await db
    .from("team_members")
    .select("id, user_email")
    .in("id", memberIds);

  const emailByMemberId: Record<string, string> = {};
  (members ?? []).forEach((m) => { emailByMemberId[m.id] = m.user_email; });

  for (const task of due) {
    const userEmail = emailByMemberId[task.assigned_member];
    if (!userEmail) continue;
    const ora = String(task.ora_pianificata).slice(0, 5);
    await notify({
      studioId: task.studio,
      userEmail,
      type: "task_promemoria",
      title: "Promemoria task",
      message: `La task "${task.title}" è pianificata per le ${ora}`,
      link: task.project_id ? `/progetti/${task.project_id}` : "/scrivania",
      taskId: task.id,
      todayISO: dateISO,
    });
  }
}

// ── Avvisi riepilogo task (in scadenza oggi / scadute) agli orari scelti ─────
const TASK_ORARI_DEFAULT = ["08:00"];

/** Orari validi scelti dall'utente ("HH:MM"), ordinati; default 08:00. */
function taskOrari(prefs: any): string[] {
  const raw = Array.isArray(prefs?.task_orari) ? prefs.task_orari : [];
  const ok = [...new Set(raw.filter((t: any) => /^\d{1,2}:\d{2}$/.test(String(t))))] as string[];
  return (ok.length ? ok : TASK_ORARI_DEFAULT).sort((a, b) => _hmToMin(a) - _hmToMin(b));
}

async function checkTaskScadenze() {
  const { dateISO, minutes: nowMin } = romeNow();

  const { data: tasks, error } = await db
    .from("tasks")
    .select("id, title, studio, project_id, assigned_member, data_pianificata, status")
    .lte("data_pianificata", dateISO)
    .neq("status", "completed")
    .is("deleted_at", null)
    .not("assigned_member", "is", null)
    .not("data_pianificata", "is", null);

  if (error) { console.error("[task scadenze]", error.message); return; }
  if (!tasks?.length) return;

  const memberIds = [...new Set(tasks.map((t) => t.assigned_member))];
  const { data: members } = await db
    .from("team_members")
    .select("id, user_email, notification_preferences")
    .in("id", memberIds);

  // Ultimo orario già arrivato oggi per ogni membro → istante (UTC) da cui deduplicare
  const nowMs = Date.now();
  const memberInfo: Record<string, { email: string; since: string }> = {};
  for (const m of (members ?? [])) {
    if (!m.user_email) continue;
    const passati = taskOrari(m.notification_preferences).filter((t) => _hmToMin(t) <= nowMin);
    if (!passati.length) continue; // nessun orario ancora arrivato oggi
    const slotMin = _hmToMin(passati[passati.length - 1]);
    const slotMs = Math.floor((nowMs - (nowMin - slotMin) * 60000) / 60000) * 60000;
    memberInfo[m.id] = { email: m.user_email, since: new Date(slotMs).toISOString() };
  }

  type TaskGroup = { studioId: string; userEmail: string; type: string; since: string; tasks: typeof tasks };
  const groups: Record<string, TaskGroup> = {};
  for (const task of tasks) {
    const info = memberInfo[task.assigned_member];
    if (!info) continue;
    const type = String(task.data_pianificata).slice(0, 10) === dateISO ? "task_scadenza_oggi" : "task_scaduta";
    const key = `${task.studio}|${info.email}|${type}`;
    if (!groups[key]) groups[key] = { studioId: task.studio, userEmail: info.email, type, since: info.since, tasks: [] };
    groups[key].tasks.push(task);
  }

  for (const g of Object.values(groups)) {
    const isToday = g.type === "task_scadenza_oggi";
    const n = g.tasks.length;
    const titoli = g.tasks.map((t) => `"${t.title}"`).join(", ");
    const title = isToday
      ? `${n} task in scadenza oggi`
      : `${n} task scadut${n === 1 ? "a" : "e"}`;
    const message = isToday
      ? `${n === 1 ? "La task" : "Le task"} ${titoli} ${n === 1 ? "scade" : "scadono"} oggi`
      : `${n === 1 ? "La task" : "Le task"} ${titoli} ${n === 1 ? "è scaduta" : "sono scadute"} e non ancora completate`;
    const link = g.tasks[0].project_id ? `/progetti/${g.tasks[0].project_id}` : "/scrivania";
    await notify({
      studioId: g.studioId, userEmail: g.userEmail, type: g.type,
      title, message, link, todayISO: dateISO, since: g.since,
    });
  }
}

// ── Promemoria "compila le ore" ──────────────────────────────────────────────
const ORE_ORARIO_DEFAULT = "18:00";
const ORE_GIORNI_ATTIVITA = 30;

function romeWeekday(): number {
  const wd = new Intl.DateTimeFormat("en-GB", { timeZone: ROME_TZ, weekday: "short" }).format(new Date());
  return _dayIdx[wd] ?? 0;
}

function isoMenoGiorni(dateISO: string, n: number): string {
  const [y, m, d] = dateISO.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10);
}

async function checkOreDaCompilare() {
  const wd = romeWeekday();
  if (wd === 0 || wd === 6) return; // solo lun–ven
  const { dateISO, minutes: nowMin } = romeNow();

  // Chi ha usato il timesheet di recente (evita di avvisare chi non lo usa)
  const { data: recenti, error } = await db
    .from("timesheet")
    .select("team_member, date")
    .gte("date", isoMenoGiorni(dateISO, ORE_GIORNI_ATTIVITA))
    .lte("date", dateISO)
    .is("deleted_at", null)
    .not("team_member", "is", null)
    .limit(10000);
  if (error) { console.error("[ore]", error.message); return; }
  if (!recenti?.length) return;

  const conOreOggi = new Set<string>();
  const attivi = new Set<string>();
  for (const r of recenti) {
    attivi.add(r.team_member);
    if (String(r.date).slice(0, 10) === dateISO) conOreOggi.add(r.team_member);
  }
  const daAvvisare = [...attivi].filter((id) => !conOreOggi.has(id));
  if (!daAvvisare.length) return;

  const { data: members } = await db
    .from("team_members")
    .select("id, user_email, studio, active, notification_preferences")
    .in("id", daAvvisare);

  for (const m of (members ?? [])) {
    if (!m.user_email || !m.studio || m.active === false) continue;
    const prefs = m.notification_preferences ?? {};
    if (prefs.ore_da_compilare === false) continue;
    const orario = /^\d{1,2}:\d{2}$/.test(prefs.ore_orario ?? "") ? prefs.ore_orario : ORE_ORARIO_DEFAULT;
    if (nowMin < _hmToMin(orario)) continue;
    await notify({
      studioId: m.studio,
      userEmail: m.user_email,
      type: "ore_da_compilare",
      title: "Compila le ore",
      message: "Oggi non hai ancora inserito ore nel timesheet.",
      link: "/timesheet",
      todayISO: dateISO,
    });
  }
}

// ── Entry point ───────────────────────────────────────────────────────────────
serve(async (req) => {
  if (req.method === "GET") return new Response("check-promemoria OK", { status: 200 });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  if (CRON_SECRET) {
    const auth = req.headers.get("Authorization") ?? "";
    if (auth.replace("Bearer ", "") !== CRON_SECRET) {
      return new Response(JSON.stringify({ error: "Non autorizzato" }), { status: 401 });
    }
  }

  try {
    await checkTaskPromemoria();
    await checkTaskScadenze();
    await checkOreDaCompilare();
    return new Response(JSON.stringify({ success: true }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("[check-promemoria] errore:", err);
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
});
