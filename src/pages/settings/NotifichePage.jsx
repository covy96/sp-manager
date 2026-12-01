import { useEffect, useState } from "react";
import { usePageTitleOnMount } from "../../hooks/usePageTitle";
import { useStudio } from "../../hooks/useStudio";
import { supabase } from "../../lib/supabase";
import { useTheme } from "../../contexts/ThemeContext";
import { useToast } from "../../contexts/ToastContext";
import { createNotification } from "../../lib/notifications";
import { enablePush, disablePush, isPushActive } from "../../lib/webPush";

const DEFAULT_PREFS = {
  task_assegnata: true, task_scadenza_oggi: true, task_scaduta: true, task_promemoria: true,
  nuovo_membro: true, proforma_in_scadenza: true, commessa_residuo_60gg: true,
  nota_condivisa: true, nota_aggiornata: true,
  offerta_attesa_30: true, offerta_attesa_60: true,
  ore_da_compilare: true,
};
const ORE_ORARIO_DEFAULT = "18:00";
const TASK_ORARI_DEFAULT = ["08:00"];
const MAX_TASK_ORARI = 6;
const hmToMin = hm => { const [h, m] = String(hm).split(":").map(Number); return (h || 0) * 60 + (m || 0); };
const ordinaOrari = list => [...new Set(list.filter(t => /^\d{1,2}:\d{2}$/.test(t)))].sort((a, b) => hmToMin(a) - hmToMin(b));

const NOTIF_ITEMS = [
  { key: "task_assegnata",        emoji: "🔔", label: "Task assegnata a me" },
  { key: "task_promemoria",       emoji: "⏰", label: "Promemoria task all'ora impostata" },
  { key: "ore_da_compilare",      emoji: "🕒", label: "Promemoria compila le ore (lun–ven)", hasTime: true },
  { key: "task_scadenza_oggi",    emoji: "📅", label: "Task con scadenza oggi" },
  { key: "task_scaduta",          emoji: "⚠️", label: "Task scaduta non completata" },
  { key: "task_orari",            emoji: "🕗", label: "Orari degli avvisi task", isOrari: true },
  { key: "nuovo_membro",          emoji: "👤", label: "Nuovo membro aggiunto allo studio" },
  { key: "proforma_in_scadenza",  emoji: "📄", label: "Proforma in scadenza", hasDays: true },
  { key: "commessa_residuo_60gg", emoji: "💰", label: "Commessa con residuo da +60 giorni" },
  { key: "offerta_attesa_30",     emoji: "⏳", label: "Offerta in attesa da 30 giorni", soloAlertOfferte: true },
  { key: "offerta_attesa_60",     emoji: "⌛", label: "Offerta in attesa da 60 giorni", soloAlertOfferte: true },
  { key: "nota_condivisa",        emoji: "📝", label: "Nota della scrivania condivisa con me" },
  { key: "nota_aggiornata",       emoji: "✏️", label: "Nota condivisa modificata da un collega" },
];

const DAYS = ["Dom", "Lun", "Mar", "Mer", "Gio", "Ven", "Sab"];
const DEFAULT_QUIET = { enabled: false, startDay: 5, startTime: "19:00", endDay: 1, endTime: "09:00" };

function Toggle({ checked, onChange, disabled = false }) {
  const { T } = useTheme();
  return (
    <button type="button" role="switch" aria-checked={checked} disabled={disabled} onClick={() => !disabled && onChange(!checked)}
      style={{
        position: 'relative', width: 44, height: 26, borderRadius: 13,
        background: checked ? T.navy : T.muted,
        border: 'none', cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.4 : 1, transition: 'background 0.2s', flexShrink: 0,
      }}>
      <span style={{
        position: 'absolute', top: 3, left: checked ? 21 : 3,
        width: 20, height: 20, borderRadius: '50%', background: T.surface,
        transition: 'left 0.2s', boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
      }} />
    </button>
  );
}

// Campo orario con bozza locale: salva solo all'uscita dal campo (o Invio).
// Salvare a ogni tasto ri-ordinava la lista e ricreava l'input mentre era in
// modifica, e Safari andava in crash ("Si è verificato ripetutamente un errore").
function TaskOrarioInput({ value, label, onCommit }) {
  const { T } = useTheme();
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value]);
  const commit = () => {
    if (/^\d{1,2}:\d{2}$/.test(draft) && draft !== value) onCommit(draft);
    else setDraft(value);
  };
  return (
    <input type="time" value={draft} aria-label={label}
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
      style={{ border: 'none', background: 'transparent', color: T.ink, fontSize: 12, fontFamily: "var(--font-label)", outline: 'none', padding: '3px 0' }} />
  );
}

export default function NotifichePage() {
  const { T } = useTheme();
  const showToast = useToast();
  usePageTitleOnMount("Notifiche");
  const { teamMember } = useStudio();

  const [pushEnabled, setPushEnabled]   = useState(false);
  const [pushLoading, setPushLoading]   = useState(false);
  const [pushError, setPushError]       = useState("");
  const [prefs, setPrefs]               = useState(DEFAULT_PREFS);
  const [proformaDays, setProformaDays] = useState(3);
  const [prefsLoading, setPrefsLoading] = useState(true);
  const [savingKey, setSavingKey]       = useState(null);

  useEffect(() => {
    isPushActive().then(setPushEnabled);
  }, []);

  useEffect(() => {
    if (!teamMember?.id) return;
    const load = async () => {
      setPrefsLoading(true);
      const { data } = await supabase.from("team_members").select("notification_preferences,fcm_token").eq("id", teamMember.id).single();
      if (data) {
        setPrefs({ ...DEFAULT_PREFS, ...(data.notification_preferences ?? {}) });
        if (data.notification_preferences?.proforma_days) setProformaDays(data.notification_preferences.proforma_days);
      }
      setPrefsLoading(false);
    };
    load();
  }, [teamMember?.id]);

  const handleEnablePush = async () => {
    setPushLoading(true); setPushError("");
    const err = await enablePush(teamMember?.id);
    if (err) setPushError(err); else setPushEnabled(true);
    setPushLoading(false);
  };

  const handleDisablePush = async () => {
    setPushLoading(true); setPushError("");
    await disablePush(teamMember?.id);
    setPushEnabled(false); setPushLoading(false);
  };

  const [testSending, setTestSending] = useState(false);
  const handleTestPush = async () => {
    if (!teamMember?.user_email || !teamMember?.studio) return;
    setTestSending(true);
    try {
      await createNotification({
        studioId: teamMember.studio, userEmail: teamMember.user_email,
        type: "prova", title: "Notifica di prova",
        message: "Se la vedi, le notifiche di ASM funzionano su questo dispositivo.",
        link: "/impostazioni/notifiche",
      });
      showToast("Notifica di prova inviata: dovrebbe arrivare in pochi secondi.", "success");
    } catch (e) { showToast("Errore: " + e.message); }
    finally { setTestSending(false); }
  };

  const handleTogglePref = async (key, value) => {
    if (!teamMember?.id) return; setSavingKey(key);
    const newPrefs = { ...prefs, [key]: value }; setPrefs(newPrefs);
    await supabase.from("team_members").update({ notification_preferences: newPrefs }).eq("id", teamMember.id);
    setSavingKey(null);
  };

  const handleProformaDays = async days => {
    if (!teamMember?.id) return;
    const parsed = Math.max(1, Math.min(30, Number(days) || 3)); setProformaDays(parsed);
    const newPrefs = { ...prefs, proforma_days: parsed }; setPrefs(newPrefs);
    await supabase.from("team_members").update({ notification_preferences: newPrefs }).eq("id", teamMember.id);
  };

  const handleOreOrario = async value => {
    if (!teamMember?.id) return;
    const newPrefs = { ...prefs, ore_orario: value }; setPrefs(newPrefs);
    await supabase.from("team_members").update({ notification_preferences: newPrefs }).eq("id", teamMember.id);
  };

  // Orari degli avvisi "task in scadenza oggi" / "task scadute" (anche più di uno al giorno)
  const taskOrari = ordinaOrari(Array.isArray(prefs.task_orari) && prefs.task_orari.length ? prefs.task_orari : TASK_ORARI_DEFAULT);
  const saveTaskOrari = async list => {
    if (!teamMember?.id) return;
    const next = ordinaOrari(list);
    if (!next.length) return;
    const newPrefs = { ...prefs, task_orari: next }; setPrefs(newPrefs);
    await supabase.from("team_members").update({ notification_preferences: newPrefs }).eq("id", teamMember.id);
  };
  const aggiungiTaskOrario = () => {
    const ultimo = hmToMin(taskOrari[taskOrari.length - 1] || "08:00");
    const m = Math.min(ultimo + 4 * 60, 23 * 60);
    const nuovo = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    saveTaskOrari([...taskOrari, taskOrari.includes(nuovo) ? "12:00" : nuovo]);
  };

  // Silenzio programmato (fascia ricorrente settimanale)
  const quiet = { ...DEFAULT_QUIET, ...(prefs.quiet_hours ?? {}) };
  const saveQuiet = async patch => {
    if (!teamMember?.id) return;
    const nextQuiet = { ...quiet, ...patch };
    const newPrefs = { ...prefs, quiet_hours: nextQuiet }; setPrefs(newPrefs);
    await supabase.from("team_members").update({ notification_preferences: newPrefs }).eq("id", teamMember.id);
  };

  const supportsNotifications = 'Notification' in window && 'serviceWorker' in navigator;

  return (
    <div style={{ maxWidth: 560, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <div style={{ fontSize: 26, fontWeight: 700, color: T.ink, letterSpacing: '-0.025em', marginBottom: 4 }}>Notifiche</div>
        <div style={{ fontFamily: "var(--font-label)", fontSize: 10, color: T.muted }}>Gestisci le notifiche push per questo dispositivo</div>
      </div>

      {!supportsNotifications && (
        <div style={{ background: T.surface, border: `1px solid ${T.border}`, borderRadius: T.radius, backdropFilter: T.blurSm, WebkitBackdropFilter: T.blurSm, boxShadow: T.shadow, padding: '20px 24px' }}>
          <div style={{ fontFamily: "var(--font-label)", fontSize: 11, color: T.muted, lineHeight: 1.7 }}>
            Le notifiche push non sono supportate su questo browser.<br/>
            Su iPhone, aggiungi l'app alla schermata home e aprila da lì.
          </div>
        </div>
      )}

      {supportsNotifications && (
      <>
      {/* Toggle principale */}
      <div style={{ background: T.surface, border: `1px solid ${T.border}`, borderRadius: T.radius, backdropFilter: T.blurSm, WebkitBackdropFilter: T.blurSm, boxShadow: T.shadow, padding: '20px 20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: T.ink, marginBottom: 4 }}>Notifiche push</div>
            <div style={{ fontFamily: "var(--font-label)", fontSize: 10, color: T.muted }}>
              {pushEnabled ? "Attive su questo dispositivo" : "Disattivate su questo dispositivo"}
            </div>
          </div>
          <Toggle checked={pushEnabled} disabled={pushLoading} onChange={v => v ? handleEnablePush() : handleDisablePush()} />
        </div>
        {pushLoading && <div style={{ fontFamily: "var(--font-label)", fontSize: 10, color: T.muted, marginTop: 10 }}>{pushEnabled ? "Disattivazione..." : "Attivazione..."}</div>}
        {pushError && <div style={{ fontFamily: "var(--font-label)", fontSize: 11, color: T.red, marginTop: 10 }}>{pushError}</div>}
        {pushEnabled && (
          <button type="button" onClick={handleTestPush} disabled={testSending}
            style={{ marginTop: 14, background: 'transparent', color: T.navy, border: `1px solid ${T.navy}`, borderRadius: T.radiusSm, fontFamily: "var(--font-label)", fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase', padding: '8px 14px', cursor: testSending ? 'default' : 'pointer', opacity: testSending ? 0.6 : 1 }}>
            {testSending ? "Invio..." : "Invia notifica di prova"}
          </button>
        )}
      </div>

      {/* Lista preferenze */}
      <div style={{ background: T.surface, border: `1px solid ${T.border}`, borderRadius: T.radius, backdropFilter: T.blurSm, WebkitBackdropFilter: T.blurSm, boxShadow: T.shadow,  opacity: pushEnabled ? 1 : 0.4, pointerEvents: pushEnabled ? 'auto' : 'none' }}>
        <div style={{ fontFamily: "var(--font-label)", fontSize: 10, letterSpacing: '0.2em', textTransform: 'uppercase', color: T.muted, padding: '10px 20px', borderBottom: `0.5px solid ${T.border}` }}>Tipo di notifica</div>
        {prefsLoading ? (
          <div style={{ padding: '24px 0', textAlign: 'center', fontFamily: "var(--font-label)", fontSize: 11, color: T.muted }}>Caricamento...</div>
        ) : NOTIF_ITEMS.filter(item => !item.soloAlertOfferte || teamMember?.alert_offerte === true).map(item => item.isOrari ? (
          (prefs.task_scadenza_oggi || prefs.task_scaduta) && (
          <div key={item.key} style={{ display: 'flex', alignItems: 'flex-start', gap: 16, padding: '16px 20px', borderBottom: `0.5px solid ${T.border}` }}>
            <span style={{ fontSize: 18, flexShrink: 0 }}>{item.emoji}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, color: T.ink, marginBottom: 4 }}>{item.label}</div>
              <div style={{ fontFamily: "var(--font-label)", fontSize: 10, color: T.muted, marginBottom: 10, lineHeight: 1.5 }}>
                Quando ricevere il riepilogo delle task in scadenza oggi e scadute. Puoi aggiungere più orari.
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {taskOrari.map((t, i) => (
                  <div key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 2, background: T.surface, border: `1px solid ${T.borderMd}`, borderRadius: 999, padding: '2px 4px 2px 10px' }}>
                    <TaskOrarioInput value={t} label={`Orario avviso ${i + 1}`}
                      onCommit={v => saveTaskOrari(taskOrari.map((x, j) => j === i ? v : x))} />
                    {taskOrari.length > 1 ? (
                      <button type="button" aria-label={`Togli ${t}`} onClick={() => saveTaskOrari(taskOrari.filter((_, j) => j !== i))}
                        style={{ width: 22, height: 22, borderRadius: '50%', border: 'none', background: 'transparent', color: T.muted, cursor: 'pointer', fontSize: 14, lineHeight: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>×</button>
                    ) : <span style={{ width: 6 }} />}
                  </div>
                ))}
                {taskOrari.length < MAX_TASK_ORARI && (
                  <button type="button" onClick={aggiungiTaskOrario}
                    style={{ background: 'transparent', color: T.navy, border: `1px dashed ${T.navy}`, borderRadius: 999, fontFamily: "var(--font-label)", fontSize: 11, padding: '6px 12px', cursor: 'pointer' }}>
                    + Aggiungi orario
                  </button>
                )}
              </div>
            </div>
          </div>
          )
        ) : (
          <div key={item.key} style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '16px 20px', borderBottom: `0.5px solid ${T.border}` }}>
            <span style={{ fontSize: 18, flexShrink: 0 }}>{item.emoji}</span>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 13, color: T.ink, marginBottom: (item.hasDays || item.hasTime) && prefs[item.key] ? 8 : 0 }}>{item.label}</div>
              {item.hasTime && prefs[item.key] && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontFamily: "var(--font-label)", fontSize: 10, color: T.muted }}>Alle</span>
                  <input type="time" value={prefs.ore_orario || ORE_ORARIO_DEFAULT} onChange={e => e.target.value && handleOreOrario(e.target.value)}
                    style={{ padding: '4px 8px', border: `1px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: T.surface, color: T.ink, fontSize: 12, fontFamily: "var(--font-label)", outline: 'none' }} />
                  <span style={{ fontFamily: "var(--font-label)", fontSize: 10, color: T.muted }}>se oggi non hai ancora inserito ore</span>
                </div>
              )}
              {item.hasDays && prefs[item.key] && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontFamily: "var(--font-label)", fontSize: 10, color: T.muted }}>Avvisami</span>
                  <input type="number" min={1} max={30} value={proformaDays} onChange={e => handleProformaDays(e.target.value)}
                    style={{ width: 48, padding: '4px 8px', border: `1px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: T.surface, color: T.ink, fontSize: 12, fontFamily: "var(--font-label)", outline: 'none', textAlign: 'center' }} />
                  <span style={{ fontFamily: "var(--font-label)", fontSize: 10, color: T.muted }}>giorni prima</span>
                </div>
              )}
            </div>
            <div style={{ flexShrink: 0 }}>
              {savingKey === item.key
                ? <span style={{ fontFamily: "var(--font-label)", fontSize: 10, color: T.muted }}>...</span>
                : <Toggle checked={!!prefs[item.key]} disabled={!pushEnabled} onChange={v => handleTogglePref(item.key, v)} />
              }
            </div>
          </div>
        ))}
      </div>

      {/* Silenzio programmato — fascia ricorrente settimanale */}
      <div style={{ background: T.surface, border: `1px solid ${T.border}`, borderRadius: T.radius, backdropFilter: T.blurSm, WebkitBackdropFilter: T.blurSm, boxShadow: T.shadow, padding: '20px 20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: T.ink, marginBottom: 4 }}>🌙 Silenzio programmato</div>
            <div style={{ fontFamily: "var(--font-label)", fontSize: 10, color: T.muted, lineHeight: 1.5 }}>
              Silenzia in automatico ogni settimana in una fascia ricorrente.<br/>Le notifiche restano nello storico, non arriva la push.
            </div>
          </div>
          <Toggle checked={!!quiet.enabled} onChange={v => saveQuiet({ enabled: v })} />
        </div>

        {quiet.enabled && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 16, paddingTop: 16, borderTop: `0.5px solid ${T.border}` }}>
            {[
              { label: 'Dal', day: quiet.startDay, time: quiet.startTime, dayKey: 'startDay', timeKey: 'startTime' },
              { label: 'Al',  day: quiet.endDay,   time: quiet.endTime,   dayKey: 'endDay',   timeKey: 'endTime'   },
            ].map(row => (
              <div key={row.label} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ width: 28, fontFamily: "var(--font-label)", fontSize: 11, color: T.muted }}>{row.label}</span>
                <select value={row.day} onChange={e => saveQuiet({ [row.dayKey]: Number(e.target.value) })}
                  style={{ flex: 1, padding: '8px 10px', border: `1px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: T.surface, color: T.ink, fontSize: 12, fontFamily: "var(--font-label)", outline: 'none', cursor: 'pointer' }}>
                  {DAYS.map((d, i) => <option key={i} value={i}>{d}</option>)}
                </select>
                <input type="time" value={row.time} onChange={e => saveQuiet({ [row.timeKey]: e.target.value })}
                  style={{ padding: '6px 10px', border: `1px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: T.surface, color: T.ink, fontSize: 12, fontFamily: "var(--font-label)", outline: 'none' }} />
              </div>
            ))}
            <div style={{ fontFamily: "var(--font-label)", fontSize: 10, color: T.muted, lineHeight: 1.5 }}>
              Es. da <b>Ven 19:00</b> a <b>Lun 09:00</b> = silenzio per tutto il weekend. Orari riferiti all'Italia (Europe/Rome).
            </div>
          </div>
        )}
      </div>
      </>
      )}
    </div>
  );
}
