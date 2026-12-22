// supabase/functions/check-scadenze/index.ts
// Cron giornaliero (es. ogni giorno alle 08:00 Europe/Rome)
// Controlla: proforma in scadenza, commesse con residuo >60gg,
// offerte ancora "In attesa" dopo 30 e 60 giorni,
// pratiche edilizie con scadenza vicina o passata, rate da fatturare oggi

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// CRON_SECRET opzionale — se non impostato accetta qualsiasi chiamata POST
const CRON_SECRET = Deno.env.get("CRON_SECRET") ?? "";

const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const todayISO = new Date().toISOString().slice(0, 10);

// ── Helpers ───────────────────────────────────────────────────────────────────

function addDays(dateStr: string, n: number): string {
  const d = new Date(dateStr);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

// ── "Non disturbare" — stesso comportamento del client (src/lib/notifications.js) ──
const ROME_TZ = "Europe/Rome";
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

/** Crea notifica in DB + invia push. Gestisce preferenze e dedup (non duplica se già inviata oggi;
 *  con onlyOnce non la ripete mai per lo stesso tipo + link). */
async function notify({
  studioId, userEmail, type, title, message, link, taskId, onlyOnce,
}: {
  studioId: string; userEmail: string; type: string;
  title: string; message: string; link?: string; taskId?: string; onlyOnce?: boolean;
}) {
  // Leggi preferenze e token del destinatario
  const { data: member } = await db
    .from("team_members")
    .select("notification_preferences, fcm_token, fcm_tokens, web_push_subscription")
    .eq("user_email", userEmail)
    .eq("studio", studioId)
    .single();

  if (!member) return;
  if (member.notification_preferences?.[type] === false) return;

  // Dedup: non inviare più di una volta lo stesso tipo per lo stesso utente oggi
  let dedupQ = db
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("studio", studioId)
    .eq("user_email", userEmail)
    .eq("type", type);
  if (!onlyOnce) dedupQ = dedupQ.gte("created_at", todayISO);

  if (taskId) {
    dedupQ = dedupQ.eq("task_id", taskId);
  } else if (link) {
    dedupQ = dedupQ.eq("link", link);
  }

  const { count } = await dedupQ;
  if ((count ?? 0) > 0) return;

  const { data: notif, error } = await db
    .from("notifications")
    .insert({
      studio: studioId, user_email: userEmail, type,
      title, message, link: link ?? null,
      task_id: taskId ?? null, read: false,
    })
    .select("id")
    .single();

  if (error) { console.error(`[notify] ${type}:`, error.message); return; }

  // "Non disturbare": la notifica resta nello storico, ma non parte alcuna push.
  if (isMuted(member.notification_preferences)) return;

  // Push su tutti i dispositivi
  await db.functions.invoke("send-push-notification", {
    body: { user_email: userEmail, studio: studioId, title, message, link: link ?? "/", notification_id: notif.id },
  }).catch((e: Error) => console.warn("[push]", e.message));

}

// ── 1. Task in scadenza oggi / scadute ───────────────────────────────────────
// Spostati in check-promemoria (ogni 5 minuti): partono agli orari che ogni
// utente sceglie in Impostazioni → Notifiche (notification_preferences.task_orari).

// ── 2. Proforma in scadenza ───────────────────────────────────────────────────

async function checkProformaScadenze() {
  // Carica proforma non pagate con data_scadenza impostata
  const { data: proformas, error } = await db
    .from("proforma")
    .select("id, numero_proforma, studio, commessa_id, data_scadenza")
    .eq("pagato", false)
    .is("deleted_at", null)
    .not("data_scadenza", "is", null);

  if (error) { console.error("[proforma]", error.message); return; }
  if (!proformas?.length) return;

  // Per ogni studio, carica gli owner e le loro preferenze proforma_days
  const studioIds = [...new Set(proformas.map((p) => p.studio))];
  const { data: owners } = await db
    .from("team_members")
    .select("studio, user_email, notification_preferences")
    .in("studio", studioIds)
    .eq("role_internal", "Owner")
    .eq("active", true);

  // Mappa studioId → lista owner
  const ownersByStudio: Record<string, { user_email: string; proforma_days: number }[]> = {};
  for (const o of (owners ?? [])) {
    const days = Number(o.notification_preferences?.proforma_days ?? 3);
    if (!ownersByStudio[o.studio]) ownersByStudio[o.studio] = [];
    ownersByStudio[o.studio].push({ user_email: o.user_email, proforma_days: days });
  }

  // Carica nome commesse
  const commessaIds = [...new Set(proformas.map((p) => p.commessa_id).filter(Boolean))];
  let commessaNomeById: Record<string, string> = {};
  if (commessaIds.length) {
    const { data: commesse } = await db
      .from("commesse")
      .select("id, nome_commessa")
      .in("id", commessaIds);
    (commesse ?? []).forEach((c) => { commessaNomeById[c.id] = c.nome_commessa; });
  }

  for (const proforma of proformas) {
    const studioOwners = ownersByStudio[proforma.studio] ?? [];
    for (const owner of studioOwners) {
      const targetDate = addDays(todayISO, owner.proforma_days);
      if (proforma.data_scadenza !== targetDate) continue;

      const commessaNome = commessaNomeById[proforma.commessa_id] ?? "";
      const daysLeft = owner.proforma_days;
      const message = `La proforma ${proforma.numero_proforma ?? ""}${commessaNome ? ` (${commessaNome})` : ""} scade tra ${daysLeft} giorn${daysLeft === 1 ? "o" : "i"}`;
      const link = proforma.commessa_id ? `/commesse/${proforma.commessa_id}` : "/proforma";

      await notify({
        studioId: proforma.studio, userEmail: owner.user_email,
        type: "proforma_in_scadenza",
        title: "Proforma in scadenza",
        message, link,
      });
    }
  }
}

// ── 3. Commesse con residuo da +60 giorni ────────────────────────────────────

async function checkCommesseResiduo() {
  const sixtyDaysAgo = addDays(todayISO, -60);

  // Commesse create da più di 60 giorni, non eliminate
  const { data: commesse, error } = await db
    .from("commesse")
    .select("id, studio, nome_commessa, importo_offerta_base, data_commessa")
    .lte("data_commessa", sixtyDaysAgo)
    .is("deleted_at", null);

  if (error) { console.error("[commesse]", error.message); return; }
  if (!commesse?.length) return;

  // Calcola pagato per ogni commessa (rate pagate)
  const ids = commesse.map((c) => c.id);
  const { data: ratePagate } = await db
    .from("suddivisione_pagamenti")
    .select("commessa_id, percentuale, importo_fisso")
    .in("commessa_id", ids)
    .eq("pagato", true)
    .is("deleted_at", null);

  const baseById: Record<string, number> = {};
  commesse.forEach((c) => { baseById[c.id] = Number(c.importo_offerta_base) || 0; });

  const incassatoById: Record<string, number> = {};
  for (const r of (ratePagate ?? [])) {
    const base = baseById[r.commessa_id] || 0;
    const importoRata = Number(r.importo_fisso) || (base * (Number(r.percentuale) || 0) / 100);
    incassatoById[r.commessa_id] = (incassatoById[r.commessa_id] || 0) + importoRata;
  }

  // Filtra commesse con residuo > 0
  const conResiduo = commesse.filter((c) => {
    const residuo = baseById[c.id] - (incassatoById[c.id] || 0);
    return residuo > 0.01;
  });

  if (!conResiduo.length) return;

  const studioIds = [...new Set(conResiduo.map((c) => c.studio))];
  const { data: owners } = await db
    .from("team_members")
    .select("studio, user_email")
    .in("studio", studioIds)
    .eq("role_internal", "Owner")
    .eq("active", true);

  const ownersByStudio: Record<string, string[]> = {};
  (owners ?? []).forEach((o) => {
    if (!ownersByStudio[o.studio]) ownersByStudio[o.studio] = [];
    ownersByStudio[o.studio].push(o.user_email);
  });

  for (const c of conResiduo) {
    const residuo = baseById[c.id] - (incassatoById[c.id] || 0);
    const studioOwners = ownersByStudio[c.studio] ?? [];
    for (const userEmail of studioOwners) {
      const giorni = Math.floor((Date.now() - new Date(c.data_commessa).getTime()) / 86400000);
      const message = `La commessa "${c.nome_commessa}" ha un residuo non incassato da ${giorni} giorni (€${Math.round(residuo).toLocaleString("it-IT")})`;

      await notify({
        studioId: c.studio, userEmail,
        type: "commessa_residuo_60gg",
        title: "Residuo commessa in sospeso",
        message, link: `/commesse/${c.id}`,
      });
    }
  }
}

// ── 4. Offerte ancora "In attesa" dopo 30 e 60 giorni ───────────────────────
// Destinatari: membri con team_members.alert_offerte = true (scelti in Team).
// Un solo avviso per offerta e per soglia; la finestra di 7 giorni evita di
// mandare in blocco gli avvisi di offerte vecchie alla prima attivazione.

const SOGLIE_OFFERTE = [60, 30];
const FINESTRA_GIORNI = 7;

function giorniDa(dateStr: string): number {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  const [ty, tm, td] = todayISO.split("-").map(Number);
  return Math.floor((Date.UTC(ty, tm - 1, td) - Date.UTC(y, m - 1, d)) / 86400000);
}

async function checkOfferteInAttesa() {
  const { data: destinatari, error: errDest } = await db
    .from("team_members")
    .select("studio, user_email")
    .eq("alert_offerte", true)
    .eq("active", true);
  if (errDest) { console.error("[offerte] destinatari:", errDest.message); return; }
  if (!destinatari?.length) return;

  const perStudio: Record<string, string[]> = {};
  for (const d of destinatari) {
    if (!d.studio || !d.user_email) continue;
    (perStudio[d.studio] ??= []).push(d.user_email);
  }
  const studioIds = Object.keys(perStudio);
  if (!studioIds.length) return;

  const { data: offerte, error } = await db
    .from("offerte")
    .select("id, studio, numero_offerta, nome_offerta, cliente, data_offerta, created_at")
    .in("studio", studioIds)
    .eq("stato", "offerta")
    .eq("archived", false)
    .is("deleted_at", null);
  if (error) { console.error("[offerte]", error.message); return; }

  for (const o of (offerte ?? [])) {
    const inizio = o.data_offerta || o.created_at;
    if (!inizio) continue;
    const giorni = giorniDa(String(inizio));
    const soglia = SOGLIE_OFFERTE.find((s) => giorni >= s && giorni < s + FINESTRA_GIORNI);
    if (!soglia) continue;

    const nome = o.nome_offerta || "Offerta";
    const num = o.numero_offerta ? ` n. ${o.numero_offerta}` : "";
    const cliente = o.cliente ? ` (${o.cliente})` : "";
    for (const userEmail of perStudio[o.studio] ?? []) {
      await notify({
        studioId: o.studio, userEmail,
        type: `offerta_attesa_${soglia}`,
        title: `Offerta in attesa da ${soglia} giorni`,
        message: `"${nome}"${num}${cliente} non è ancora stata accettata o rifiutata`,
        link: `/offerte/${o.id}`,
        onlyOnce: true,
      });
    }
  }
}

// ── 5. Pratiche edilizie in scadenza ────────────────────────────────────────
// La scadenza sta nel JSON di pratiche_edilizie.note ({ scadenza, stato, ... }).
// Avvisi agli Owner: 7 giorni prima, il giorno stesso e il giorno dopo (scaduta).
// Una sola volta per pratica e per tipo (onlyOnce sul link con la data).

function scadenzaPratica(note: string | null): { scadenza: string | null; stato: string } {
  if (!note) return { scadenza: null, stato: "in_istruttoria" };
  try {
    const p = JSON.parse(note);
    if (p && typeof p === "object") return { scadenza: p.scadenza || null, stato: p.stato || "in_istruttoria" };
  } catch { /* nota in testo libero */ }
  return { scadenza: null, stato: "in_istruttoria" };
}

const STATI_PRATICA_CHIUSI = ["respinta", "ritirata"];

async function checkPraticheScadenze() {
  const { data: pratiche, error } = await db
    .from("pratiche_edilizie")
    .select("id, studio, project_id, tipo_pratica, protocollo, note")
    .not("note", "is", null);
  if (error) { console.error("[pratiche]", error.message); return; }

  const inScadenza: { p: any; scadenza: string; giorni: number }[] = [];
  for (const p of (pratiche ?? [])) {
    const { scadenza, stato } = scadenzaPratica(p.note);
    if (!scadenza || STATI_PRATICA_CHIUSI.includes(stato)) continue;
    const giorni = -giorniDa(String(scadenza)); // giorni mancanti
    if (giorni === 7 || giorni === 0 || giorni === -1) inScadenza.push({ p, scadenza: String(scadenza).slice(0, 10), giorni });
  }
  if (!inScadenza.length) return;

  const studioIds = [...new Set(inScadenza.map((x) => x.p.studio).filter(Boolean))];
  const projectIds = [...new Set(inScadenza.map((x) => x.p.project_id).filter(Boolean))];
  const [{ data: owners }, { data: progetti }] = await Promise.all([
    db.from("team_members").select("studio, user_email")
      .in("studio", studioIds).eq("role_internal", "Owner").eq("active", true),
    projectIds.length
      ? db.from("projects").select("id, name, deleted_at, archived").in("id", projectIds)
      : Promise.resolve({ data: [] as any[] }),
  ]);
  const progettoById: Record<string, any> = {};
  (progetti ?? []).forEach((pr: any) => { progettoById[pr.id] = pr; });

  for (const { p, scadenza, giorni } of inScadenza) {
    const pr = progettoById[p.project_id];
    if (pr?.deleted_at || pr?.archived) continue;
    const nome = `${p.tipo_pratica || "Pratica"}${p.protocollo ? ` prot. ${p.protocollo}` : ""}`;
    const dove = pr?.name ? ` (${pr.name})` : "";
    const [y, m, d] = scadenza.split("-");
    const data = `${d}/${m}/${y}`;
    const type = giorni < 0 ? "pratica_scaduta" : "pratica_in_scadenza";
    const title = giorni < 0 ? "Pratica scaduta" : giorni === 0 ? "Pratica in scadenza oggi" : "Pratica in scadenza";
    const message = giorni < 0
      ? `${nome}${dove} è scaduta il ${data}`
      : giorni === 0 ? `${nome}${dove} scade oggi` : `${nome}${dove} scade tra ${giorni} giorni (${data})`;
    for (const o of (owners ?? []).filter((o: any) => o.studio === p.studio)) {
      await notify({
        studioId: p.studio, userEmail: o.user_email,
        type, title, message,
        link: `/progetti/${p.project_id}?pratica=${p.id}&scad=${scadenza}&g=${giorni}`,
        onlyOnce: true,
      });
    }
  }
}

// ── 6. Rate da fatturare (data d'incasso prevista = oggi) ───────────────────
// suddivisione_pagamenti.data_prevista (database/rate_data_prevista.sql). Se la
// colonna non esiste ancora la query fallisce e il controllo viene saltato.

async function checkRateDaFatturare() {
  const { data: rate, error } = await db
    .from("suddivisione_pagamenti")
    .select("id, studio, commessa_id, numero_rata, label, percentuale, importo_fisso, data_prevista")
    .eq("data_prevista", todayISO)
    .eq("pagato", false)
    .is("deleted_at", null);
  if (error) { console.warn("[rate] saltato:", error.message); return; }
  if (!rate?.length) return;

  const commessaIds = [...new Set(rate.map((r) => r.commessa_id).filter(Boolean))];
  const [{ data: commesse }, { data: proforme }] = await Promise.all([
    db.from("commesse").select("id, studio, nome_commessa, cliente, importo_offerta_base, archived, deleted_at").in("id", commessaIds),
    db.from("proforma").select("suddivisione_pagamento_ids").is("deleted_at", null).not("suddivisione_pagamento_ids", "is", null),
  ]);
  const inProforma = new Set<string>();
  (proforme ?? []).forEach((p: any) => (p.suddivisione_pagamento_ids ?? []).forEach((id: string) => inProforma.add(String(id))));
  const commById: Record<string, any> = {};
  (commesse ?? []).forEach((c: any) => { commById[c.id] = c; });

  const studioIds = [...new Set((commesse ?? []).map((c: any) => c.studio).filter(Boolean))];
  if (!studioIds.length) return;
  const { data: owners } = await db.from("team_members").select("studio, user_email")
    .in("studio", studioIds).eq("role_internal", "Owner").eq("active", true);

  for (const r of rate) {
    if (inProforma.has(String(r.id))) continue;
    const c = commById[r.commessa_id];
    if (!c || c.archived || c.deleted_at) continue;
    const importo = Number(r.importo_fisso) || (Number(c.importo_offerta_base) || 0) * (Number(r.percentuale) || 0) / 100;
    const nomeRata = r.label && !/^rata\s*\d+$/i.test(String(r.label).trim()) ? r.label : `Rata ${r.numero_rata ?? ""}`.trim();
    const message = `${nomeRata} di "${c.nome_commessa}"${c.cliente ? ` (${c.cliente})` : ""}: oggi è la data prevista d'incasso${importo > 0 ? ` (€${Math.round(importo).toLocaleString("it-IT")})` : ""}. Puoi emettere la proforma.`;
    for (const o of (owners ?? []).filter((o: any) => o.studio === c.studio)) {
      await notify({
        studioId: c.studio, userEmail: o.user_email,
        type: "rata_da_fatturare",
        title: "Rata da fatturare",
        message,
        link: `/commesse/${c.id}?rata=${r.id}`,
      });
    }
  }
}

// ── Entry point ───────────────────────────────────────────────────────────────

serve(async (req) => {
  // Health-check pubblico
  if (req.method === "GET") {
    return new Response("check-scadenze OK", { status: 200 });
  }

  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  // Autorizzazione: se CRON_SECRET è impostato, richiedilo nell'header Authorization.
  // (Se non impostato, l'endpoint resta aperto — imposta il secret per chiuderlo.)
  if (CRON_SECRET) {
    const auth = req.headers.get("Authorization") ?? "";
    if (auth.replace("Bearer ", "") !== CRON_SECRET) {
      return new Response(JSON.stringify({ error: "Non autorizzato" }), { status: 401 });
    }
  }

  try {
    console.log(`[check-scadenze] avvio per data ${todayISO}`);
    await Promise.all([
      checkProformaScadenze(),
      checkCommesseResiduo(),
      checkOfferteInAttesa(),
      checkPraticheScadenze(),
      checkRateDaFatturare(),
    ]);
    console.log(`[check-scadenze] completato`);
    return new Response(JSON.stringify({ success: true, date: todayISO }), {
      headers: { "Content-Type": "application/json" },
    });
  } catch (err: any) {
    console.error("[check-scadenze] errore:", err);
    return new Response(JSON.stringify({ error: err.message }), { status: 500 });
  }
});
