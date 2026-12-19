import { useEffect, useState } from "react";
import ProgressLabel from "./ProgressLabel";
import { supabase } from "../lib/supabase";
import BodyPortal from "./BodyPortal";
import { useProjectTool, ToolModal, ToolPill } from "./ProjectTools";
import { useTheme } from "../contexts/ThemeContext";
import { useBodyScrollLock } from "../hooks/useBodyScrollLock";
import { useEscKey } from "../hooks/useEscKey";
import { useToast } from "../contexts/ToastContext";
import { FormRow, FormGroup, inputPiatto } from "./FormRows";
import { useIsMobile } from "../hooks/useIsMobile";

const FIGURE_PROFESSIONALI = [
  "Committente",
  "Progettista",
  "Direttore Lavori",
  "Coordinatore della Sicurezza",
  "Strutturista",
  "Impresa",
  "Fornitore",
  "Geometra",
  "Ingegnere",
  "Architetto",
  "Avvocato",
  "Amministratore",
  "Contatto",
];

function FieldLabel({ children, required }) {
  const { T } = useTheme();
  return (
    <div style={{ fontFamily: "var(--font-ui)", fontSize: 12,  color: T.muted, marginBottom: 6 }}>
      {children}{required && <span style={{ color: T.red, marginLeft: 2 }}>*</span>}
    </div>
  );
}

function Avatar({ name, size = 28 }) {
  const { T } = useTheme();
  const initials = (name || "?").trim().split(/\s+/).slice(0, 2).map(w => w[0]?.toUpperCase() || "").join("");
  const colors = ["#13315C", "#1a6b3c", "#7c3aed", "#b45309", "#be185d", "#0e7490"];
  let h = 0;
  for (let i = 0; i < (name || "").length; i++) h = (name.charCodeAt(i) + ((h << 5) - h)) | 0;
  const bg = colors[Math.abs(h) % colors.length];
  return (
    <div style={{ width: size, height: size, borderRadius: '50%', background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: size * 0.36, fontWeight: 600, color: '#fff', flexShrink: 0, letterSpacing: '-0.02em' }}>
      {initials || "?"}
    </div>
  );
}

const EMPTY_FORM = { professional_role: "Contatto", full_name: "", company: "", email: "", phone: "" };

export default function AnagraficaPanel({ projectId, studioId }) {
  const isMobile = useIsMobile();
  const { T } = useTheme();
  const showToast = useToast();

  const inputSt = {
    width: '100%', padding: '8px 10px', boxSizing: 'border-box',
    border: `1px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: T.surface, color: T.ink,
    fontSize: 12, fontFamily: "var(--font-ui)", outline: 'none',
  };

  const [contacts, setContacts] = useState([]);
  const [loading, setLoading]   = useState(true);
  const tool = useProjectTool("anagrafica");
  const { open: modalOpen, setOpen: setModalOpen } = tool;
  useBodyScrollLock(tool.modal);
  useEscKey(() => setModalOpen(false), tool.modal);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);

  // ── Copia da progetto ────────────────────────────────────────────
  const [copyModal, setCopyModal]       = useState(false);
  const [projects, setProjects]         = useState([]);
  const [projectSearch, setProjectSearch] = useState("");
  const [selectedSource, setSelectedSource] = useState(null);
  const [sourceContacts, setSourceContacts] = useState([]);
  const [selectedIds, setSelectedIds]       = useState(new Set()); // IDs selezionati per import
  const [loadingSource, setLoadingSource]   = useState(false);
  const [copying, setCopying]               = useState(false);

  const openCopyModal = async () => {
    setCopyModal(true); setSelectedSource(null); setSourceContacts([]); setProjectSearch(""); setSelectedIds(new Set());
    const { data } = await supabase.from("projects").select("id,name,client").eq("studio", studioId).eq("archived", false).neq("id", projectId).order("name", { ascending: true });
    setProjects(data || []);
  };

  const loadSourceContacts = async (proj) => {
    setSelectedSource(proj); setLoadingSource(true);
    const { data } = await supabase.from("project_contacts").select("*, global_contacts(*)").eq("project_id", proj.id).not("global_contact_id", "is", null);
    setSourceContacts(data || []);
    setSelectedIds(new Set((data || []).map(pc => pc.id)));
    setLoadingSource(false);
  };

  const toggleSelect = (id) => setSelectedIds(prev => {
    const next = new Set(prev);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

  const toggleAll = () => {
    if (selectedIds.size === sourceContacts.length) setSelectedIds(new Set());
    else setSelectedIds(new Set(sourceContacts.map(pc => pc.id)));
  };

  const handleCopy = async () => {
    const toImport = sourceContacts.filter(pc => selectedIds.has(pc.id));
    if (!toImport.length) return;
    setCopying(true);
    for (const pc of toImport) {
      const gc = pc.global_contacts || {};
      const newId = crypto.randomUUID();
      const { error: gcErr } = await supabase.from("global_contacts").insert({
        id: newId, full_name: gc.full_name || "", company: gc.company || "",
        email: gc.email || null, phone: gc.phone || null, studio: studioId,
      });
      if (!gcErr) {
        const { error: pcErr } = await supabase.from("project_contacts").insert({
          project_id: projectId, global_contact_id: newId,
          professional_role: pc.professional_role,
        });
        if (pcErr) showToast("Errore copia contatto: " + pcErr.message);
      }
    }
    setCopying(false); setCopyModal(false); loadContacts();
  };

  useEffect(() => {
    if (!projectId || !studioId) return;
    loadContacts();
  }, [projectId, studioId]);

  const loadContacts = async () => {
    setLoading(true);
    const { data } = await supabase
      .from("project_contacts")
      .select("*, global_contacts(*)")
      .eq("project_id", projectId)
      .not("global_contact_id", "is", null)
      .order("created_at", { ascending: true });
    setContacts(data || []);
    setLoading(false);
  };

  const openAdd = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };

  const openEdit = (pc) => {
    const gc = pc.global_contacts || {};
    setEditingId(pc.id);
    setForm({
      professional_role: pc.professional_role || "Contatto",
      full_name: gc.full_name || "",
      company: gc.company || "",
      email: gc.email || "",
      phone: gc.phone || "",
    });
    setModalOpen(true);
  };

  const handleSave = async () => {
    if (!form.full_name.trim()) return;
    setSaving(true);

    if (editingId) {
      // Update existing
      const pc = contacts.find(c => c.id === editingId);
      const [roleRes, gcRes] = await Promise.all([
        supabase.from("project_contacts").update({ professional_role: form.professional_role }).eq("id", editingId),
        supabase.from("global_contacts").update({
          full_name: form.full_name.trim(),
          company: form.company.trim() || "",
          email: form.email.trim() || null,
          phone: form.phone.trim() || null,
        }).eq("id", pc.global_contact_id),
      ]);
      if (roleRes.error || gcRes.error) {
        showToast("Errore aggiornamento contatto: " + (roleRes.error?.message || gcRes.error?.message));
        setSaving(false);
        return;
      }
    } else {
      // Genera ID client-side per evitare dipendenza dal SELECT post-insert (RLS)
      const newGcId = crypto.randomUUID();
      const { error: gcErr } = await supabase.from("global_contacts").insert({
        id: newGcId,
        full_name: form.full_name.trim(),
        company: form.company.trim() || "",
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        studio: studioId,
      });

      if (!gcErr) {
        await supabase.from("project_contacts").insert({
          project_id: projectId,
          global_contact_id: newGcId,
          professional_role: form.professional_role,
        });
      } else {
        showToast("Errore salvataggio contatto: " + gcErr.message);
        setSaving(false);
        return;
      }
    }

    setSaving(false);
    if (tool.inline) { setEditingId(null); setForm(EMPTY_FORM); }
    else setModalOpen(false);
    loadContacts();
  };

  const handleDelete = async (pc) => {
    setDeleting(true);
    const { error: pcErr } = await supabase.from("project_contacts").delete().eq("id", pc.id);
    if (pcErr) { showToast("Errore eliminazione: " + pcErr.message); setDeleting(false); return; }
    if (pc.global_contact_id) {
      await supabase.from("global_contacts").delete().eq("id", pc.global_contact_id);
    }
    setDeleting(false);
    setConfirmDelete(null);
    loadContacts();
  };

  // ── WIDGET COMPATTO ──────────────────────────────────────────────
  const widget = (<>
    {tool.inline ? <ToolPill tool={tool} label="Anagrafica" onClick={() => { if (!modalOpen) { setEditingId(null); setForm(EMPTY_FORM); setConfirmDelete(null); } setModalOpen(true); }} /> : (
    <button {...tool.pillProps} onClick={() => { if (!modalOpen) { setEditingId(null); setForm(EMPTY_FORM); setConfirmDelete(null); } setModalOpen(true); }} style={{
      display: 'flex', alignItems: 'center', gap: 8,
      border: `1px solid ${contacts.length > 0 ? T.navy : T.borderMd}`, borderRadius: T.radiusSm,
      background: contacts.length > 0 ? T.navyLight : 'transparent',
      height: 34, padding: '0 12px', cursor: 'pointer',
    }}>
      <span style={{ fontFamily: "var(--font-ui)", fontSize: 12,  color: contacts.length > 0 ? T.navy : T.muted, fontWeight: 600 }}>
        Anagrafica
      </span>
      {contacts.length > 0 ? (
        <span style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: T.navy, border: `1px solid ${T.navy}`, borderRadius: T.radiusSm, padding: '1px 6px' }}>
          {contacts.length} {contacts.length === 1 ? "contatto" : "contatti"}
        </span>
      ) : (
        <span style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: T.muted }}>
          + Aggiungi
        </span>
      )}
    </button>
    )}
  </>);

  // ── MODAL ────────────────────────────────────────────────────────
  const modal = (
    <ToolModal tool={tool}
      overlayStyle={{ position: 'fixed', inset: 0, zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(14,14,13,0.5)', padding: 16 }}
      cardStyle={{ width: '100%', maxWidth: 680, background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.borderMd}`, borderRadius: T.radiusLg, padding: 28, maxHeight: '90vh', overflowY: 'auto' }}
      inlineStyle={typeof window !== "undefined" && window.innerWidth < 768 ? { padding: 18 } : undefined}>

        {/* Header: titolo + frase che cambia con il contenuto */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 20 }}>
          <div>
            <div style={{ fontSize: 22, fontWeight: 700, color: T.ink, letterSpacing: '-0.02em' }}>Anagrafica</div>
            <div style={{ fontSize: 14, color: T.muted, marginTop: 4 }}>
              {contacts.length === 0 ? "Nessun contatto ancora: aggiungi committente, impresa e le altre figure del progetto."
                : `${contacts.length} ${contacts.length === 1 ? "contatto collegato" : "contatti collegati"} a questo progetto.`}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexShrink: 0 }}>
            {!editingId && (
              <button onClick={openCopyModal} style={{ border: `1px solid ${T.border}`, borderRadius: 99, background: 'transparent', color: T.ink, fontFamily: "var(--font-ui)", fontSize: 14, padding: '7px 14px', cursor: 'pointer' }}>
                Copia da progetto
              </button>
            )}
            {!tool.inline && <button onClick={() => { setModalOpen(false); setEditingId(null); setConfirmDelete(null); }}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: T.muted, fontSize: 22, lineHeight: 1 }}>×</button>}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: isMobile || contacts.length === 0 ? '1fr' : 'minmax(0,1fr) 340px', gap: 20, alignItems: 'start' }}>
          {/* Elenco contatti */}
          {contacts.length > 0 && (
            <div style={{ background: T.inputBg, border: `1px solid ${T.border}`, borderRadius: 16, overflow: 'hidden' }}>
              {contacts.map((pc, i) => {
                const gc = pc.global_contacts || {};
                const isDeleting = confirmDelete === pc.id;
                const inModifica = editingId === pc.id;
                const link = { display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 13, color: T.muted, textDecoration: 'none', whiteSpace: 'nowrap' };
                return (
                  <div key={pc.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', borderTop: i ? `0.5px solid ${T.border}` : 'none', background: inModifica ? T.navyLight : 'transparent' }}>
                    <Avatar name={gc.full_name} size={38} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 15, fontWeight: 600, color: T.ink }}>{gc.full_name || "—"}</span>
                        <span style={{ fontSize: 12, fontWeight: 600, color: T.navy, background: T.navyLight, borderRadius: 99, padding: '2px 9px' }}>{pc.professional_role}</span>
                      </div>
                      <div style={{ display: 'flex', gap: 14, marginTop: 4, flexWrap: 'wrap' }}>
                        {gc.company && <span style={link}>{gc.company}</span>}
                        {gc.phone && <a href={`tel:${gc.phone}`} style={link}>{gc.phone}</a>}
                        {gc.email && <a href={`mailto:${gc.email}`} style={{ ...link, overflow: 'hidden', textOverflow: 'ellipsis' }}>{gc.email}</a>}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexShrink: 0, alignItems: 'center' }}>
                      {isDeleting ? (
                        <>
                          <span style={{ fontSize: 13, color: T.muted }}>Eliminare?</span>
                          <button onClick={() => handleDelete(pc)} disabled={deleting}
                            style={{ border: 'none', borderRadius: 99, background: T.red, color: '#fff', fontFamily: "var(--font-ui)", fontSize: 13, fontWeight: 600, padding: '6px 12px', cursor: 'pointer' }}>
                            <ProgressLabel busy={deleting}>Sì</ProgressLabel>
                          </button>
                          <button onClick={() => setConfirmDelete(null)}
                            style={{ border: `1px solid ${T.border}`, borderRadius: 99, background: 'transparent', color: T.ink, fontFamily: "var(--font-ui)", fontSize: 13, padding: '6px 12px', cursor: 'pointer' }}>No</button>
                        </>
                      ) : (
                        <>
                          <button onClick={() => openEdit(pc)} aria-label="Modifica" title="Modifica"
                            style={{ width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', border: 'none', background: 'transparent', color: T.muted, cursor: 'pointer' }}>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>
                          </button>
                          <button onClick={() => setConfirmDelete(pc.id)} aria-label="Elimina" title="Elimina"
                            style={{ width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', border: 'none', background: 'transparent', color: T.red, cursor: 'pointer' }}>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Form nuovo/modifica in stile Calendar */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: contacts.length === 0 && !isMobile ? 560 : undefined, background: T.inputBg, border: `1px solid ${T.border}`, borderRadius: 16, padding: 16 }}>
            <div style={{ fontSize: 15, fontWeight: 650, color: T.ink }}>{editingId ? "Modifica contatto" : "Nuovo contatto"}</div>
            <input type="text" value={form.full_name} onChange={e => setForm(p => ({ ...p, full_name: e.target.value }))}
              placeholder="Nome e cognome" aria-label="Nome e cognome"
              style={inputPiatto(T, { fontSize: 20, fontWeight: 700, letterSpacing: '-0.02em', padding: '2px 2px' })} />
            <FormGroup>
              <FormRow icon="ruolo">
                <input type="text" value={form.professional_role}
                  onChange={e => setForm(p => ({ ...p, professional_role: e.target.value }))}
                  onFocus={() => setForm(p => ({ ...p, _roleFocus: true }))}
                  onBlur={() => setTimeout(() => setForm(p => ({ ...p, _roleFocus: false })), 150)}
                  placeholder="Figura (Committente, Impresa…)" aria-label="Figura professionale" autoComplete="off" style={inputPiatto(T)} />
                {form._roleFocus && (() => {
                  const q = (form.professional_role || '').toLowerCase();
                  const matches = FIGURE_PROFESSIONALI.filter(f => f.toLowerCase().includes(q));
                  if (matches.length === 0) return null;
                  return (
                    <div className="asm-menu asm-menu-t" style={{ position: 'absolute', left: 40, right: 8, top: '100%', marginTop: 4, zIndex: 200, background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.glassBorder}`, borderRadius: 12, boxShadow: T.shadowMd, padding: 4, maxHeight: 240, overflowY: 'auto' }}>
                      {matches.map(f => (
                        <button key={f} type="button" onMouseDown={() => setForm(p => ({ ...p, professional_role: f, _roleFocus: false }))}
                          style={{ display: 'block', width: '100%', padding: '9px 12px', textAlign: 'left', background: 'none', border: 'none', borderRadius: 8, cursor: 'pointer', fontSize: 14, color: T.ink, fontFamily: "var(--font-ui)" }}
                          onMouseEnter={e => e.currentTarget.style.background = T.surface2}
                          onMouseLeave={e => e.currentTarget.style.background = 'none'}>{f}</button>
                      ))}
                    </div>
                  );
                })()}
              </FormRow>
              <FormRow icon="edificio">
                <input type="text" value={form.company} onChange={e => setForm(p => ({ ...p, company: e.target.value }))} placeholder="Azienda" aria-label="Azienda" style={inputPiatto(T)} />
              </FormRow>
              <FormRow icon="telefono">
                <input type="tel" value={form.phone} onChange={e => setForm(p => ({ ...p, phone: e.target.value }))} placeholder="Telefono" aria-label="Telefono" style={inputPiatto(T)} />
              </FormRow>
              <FormRow icon="email" last>
                <input type="email" value={form.email} onChange={e => setForm(p => ({ ...p, email: e.target.value }))} placeholder="Email" aria-label="Email" style={inputPiatto(T)} />
              </FormRow>
            </FormGroup>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              {(!tool.inline || editingId) && <button onClick={() => { if (tool.inline) { setEditingId(null); setForm(EMPTY_FORM); } else setModalOpen(false); setEditingId(null); setConfirmDelete(null); }}
                style={{ border: `1px solid ${T.border}`, borderRadius: 99, background: 'transparent', color: T.ink, fontFamily: "var(--font-ui)", fontSize: 14, padding: '9px 18px', cursor: 'pointer' }}>
                {tool.inline ? "Annulla" : "Chiudi"}
              </button>}
              <button onClick={handleSave} disabled={saving || !form.full_name.trim()}
                style={{ background: T.navy, color: '#fff', border: 'none', fontFamily: "var(--font-ui)", fontSize: 14, fontWeight: 600, padding: '9px 20px', borderRadius: 99, cursor: saving || !form.full_name.trim() ? 'not-allowed' : 'pointer', opacity: saving || !form.full_name.trim() ? 0.5 : 1 }}>
                <ProgressLabel busy={saving} busyLabel="Salvataggio">{editingId ? "Salva modifiche" : "Aggiungi contatto"}</ProgressLabel>
              </button>
            </div>
          </div>
        </div>
    </ToolModal>
  );

  // ── Modal copia da progetto ──────────────────────────────────────
  const copyModalEl = copyModal && (
    <div style={{ position: 'fixed', inset: 0, zIndex: 70, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(14,14,13,0.55)', padding: 16 }}>
      <div style={{ width: '100%', maxWidth: 560, background: T.glassBg, backdropFilter: T.blur, WebkitBackdropFilter: T.blur, border: `1px solid ${T.borderMd}`, borderRadius: T.radiusSm, boxShadow: '0 24px 64px rgba(0,0,0,0.18)', display: 'flex', flexDirection: 'column', maxHeight: '80vh', overflow: 'hidden' }}>

        {/* Header */}
        <div style={{ padding: '20px 24px 16px', borderBottom: `0.5px solid ${T.border}` }}>
          <div style={{ fontSize: 15, fontWeight: 600, color: T.ink, letterSpacing: '-0.02em' }}>Copia anagrafica da progetto</div>
          <div style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: T.muted, marginTop: 4 }}>Seleziona un progetto per importarne i contatti</div>
        </div>

        <div style={{ display: 'flex', flex: 1, overflow: 'hidden' }}>
          {/* Lista progetti */}
          <div style={{ width: 220, borderRight: `0.5px solid ${T.border}`, display: 'flex', flexDirection: 'column', overflow: 'hidden', flexShrink: 0 }}>
            <div style={{ padding: '10px 16px', borderBottom: `0.5px solid ${T.border}` }}>
              <input
                type="text" placeholder="Cerca progetto..." value={projectSearch}
                onChange={e => setProjectSearch(e.target.value)}
                style={{ width: '100%', padding: '6px 10px', boxSizing: 'border-box', border: `1px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: T.surface, color: T.ink, fontSize: 12, fontFamily: "var(--font-ui)", outline: 'none' }}
              />
            </div>
            <div style={{ overflowY: 'auto', flex: 1 }}>
              {projects
                .filter(p => !projectSearch.trim() || (p.name || '').toLowerCase().includes(projectSearch.toLowerCase()) || (p.client || '').toLowerCase().includes(projectSearch.toLowerCase()))
                .map(p => (
                  <button key={p.id} onClick={() => loadSourceContacts(p)}
                    style={{ display: 'block', width: '100%', padding: '10px 16px', textAlign: 'left', background: selectedSource?.id === p.id ? T.navyLight : 'transparent', border: 'none', borderBottom: `0.5px solid ${T.border}`, cursor: 'pointer', transition: 'background 120ms' }}
                    onMouseEnter={e => { if (selectedSource?.id !== p.id) e.currentTarget.style.background = T.surface2; }}
                    onMouseLeave={e => { if (selectedSource?.id !== p.id) e.currentTarget.style.background = 'transparent'; }}>
                    <div style={{ fontSize: 12, fontWeight: 600, color: selectedSource?.id === p.id ? T.navy : T.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</div>
                    {p.client && <div style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: T.muted, marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.client}</div>}
                  </button>
                ))}
            </div>
          </div>

          {/* Preview contatti con spunte */}
          <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
            {!selectedSource ? (
              <div style={{ padding: '32px 20px', textAlign: 'center', fontFamily: "var(--font-ui)", fontSize: 13, color: T.muted }}>← Seleziona un progetto</div>
            ) : loadingSource ? (
              <div style={{ padding: '32px 20px', textAlign: 'center', fontFamily: "var(--font-ui)", fontSize: 13, color: T.muted }}>Caricamento...</div>
            ) : sourceContacts.length === 0 ? (
              <div style={{ padding: '32px 20px', textAlign: 'center', fontFamily: "var(--font-ui)", fontSize: 13, color: T.muted }}>Nessun contatto in questo progetto</div>
            ) : <>
              {/* Seleziona tutti */}
              <button onClick={toggleAll} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px', background: 'none', border: 'none', borderBottom: `0.5px solid ${T.border}`, cursor: 'pointer', width: '100%', textAlign: 'left' }}>
                <div style={{ width: 16, height: 16, borderRadius: 4, border: `1.5px solid ${selectedIds.size === sourceContacts.length ? T.navy : T.borderMd}`, background: selectedIds.size === sourceContacts.length ? T.navy : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, transition: 'all 120ms' }}>
                  {selectedIds.size === sourceContacts.length && <svg width="9" height="7" viewBox="0 0 9 7" fill="none"><path d="M1 3.5L3.5 6L8 1" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                  {selectedIds.size > 0 && selectedIds.size < sourceContacts.length && <div style={{ width: 8, height: 2, background: T.navy, borderRadius: 1 }} />}
                </div>
                <span style={{ fontFamily: "var(--font-ui)", fontSize: 12,  color: T.muted }}>
                  {selectedIds.size === sourceContacts.length ? 'Deseleziona tutti' : 'Seleziona tutti'}
                </span>
              </button>
              {sourceContacts.map((pc, i) => {
                const gc = pc.global_contacts || {};
                const sel = selectedIds.has(pc.id);
                return (
                  <button key={pc.id} onClick={() => toggleSelect(pc.id)}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', borderBottom: i < sourceContacts.length - 1 ? `0.5px solid ${T.border}` : 'none', background: sel ? `${T.navy}08` : 'transparent', border: 'none', cursor: 'pointer', width: '100%', textAlign: 'left', transition: 'background 120ms' }}
                    onMouseEnter={e => { if (!sel) e.currentTarget.style.background = T.surface2; }}
                    onMouseLeave={e => { e.currentTarget.style.background = sel ? `${T.navy}08` : 'transparent'; }}>
                    <div style={{ width: 16, height: 16, borderRadius: 4, border: `1.5px solid ${sel ? T.navy : T.borderMd}`, background: sel ? T.navy : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, transition: 'all 120ms' }}>
                      {sel && <svg width="9" height="7" viewBox="0 0 9 7" fill="none"><path d="M1 3.5L3.5 6L8 1" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                    </div>
                    <Avatar name={gc.full_name} size={28} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 12, fontWeight: 600, color: T.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{gc.full_name || '—'}</div>
                      <div style={{ display: 'flex', gap: 6, marginTop: 2, flexWrap: 'wrap', alignItems: 'center' }}>
                        <span style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: T.navy, border: `1px solid ${T.navy}`, borderRadius: T.radiusSm, padding: '1px 6px' }}>{pc.professional_role}</span>
                        {gc.company && <span style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: T.muted }}>{gc.company}</span>}
                      </div>
                    </div>
                  </button>
                );
              })}
            </>}
          </div>
        </div>

        {/* Footer */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', borderTop: `0.5px solid ${T.border}` }}>
          <div style={{ fontFamily: "var(--font-ui)", fontSize: 12, color: T.muted }}>
            {selectedSource && !loadingSource && sourceContacts.length > 0
              ? `${selectedIds.size} di ${sourceContacts.length} selezionat${selectedIds.size === 1 ? 'o' : 'i'}`
              : ''}
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button onClick={() => setCopyModal(false)}
              style={{ border: `1px solid ${T.borderMd}`, borderRadius: T.radiusSm, background: 'transparent', color: T.ink, fontFamily: "var(--font-ui)", fontSize: 13,  padding: '8px 16px', cursor: 'pointer' }}>
              Annulla
            </button>
            <button onClick={handleCopy} disabled={copying || selectedIds.size === 0}
              style={{ background: T.navy, color: T.bg, border: 'none', borderRadius: T.radiusSm, fontFamily: "var(--font-ui)", fontSize: 13,  padding: '8px 20px', cursor: copying || selectedIds.size === 0 ? 'not-allowed' : 'pointer', opacity: copying || selectedIds.size === 0 ? 0.5 : 1 }}>
              <ProgressLabel busy={copying} busyLabel="Importazione">{`Importa ${selectedIds.size > 0 ? selectedIds.size : ''} contatt${selectedIds.size === 1 ? 'o' : 'i'}`}</ProgressLabel>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (loading) return null;

  return (
    <>
      {widget}
      {modal}
      <BodyPortal>{copyModalEl}</BodyPortal>
    </>
  );
}
