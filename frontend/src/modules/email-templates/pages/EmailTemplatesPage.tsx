import { useEffect, useState, useCallback } from 'react';
import DOMPurify from 'dompurify';
import { Plus, EnvelopeSimple, Pencil, Trash, Eye, FloppyDisk, X } from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { useAuth } from '@/contexts/AuthContext';
import { useCampusDeLaPantalla } from '@/shared/hooks/useCampusDeLaPantalla';
import ElegirCampus from '@/shared/components/ui/ElegirCampus';
import { toast } from '@/shared/hooks/useToast';
import NoSeHaPodidoLeer from '@/shared/components/ui/NoSeHaPodidoLeer';
import { useConfirm } from '@/shared/components/ui/useConfirm';
import { avisoDeLoQueFalta, type Falta } from '@/shared/lib/loQueFalta';
import { emailTemplatesApi, type EmailTemplate, type TemplateVariable } from '../api/templates.api';
import Field from '@/shared/components/ui/Field';
import { inputClass } from '@/shared/lib/ui';
import usePermission from '@/shared/hooks/usePermission';

export default function EmailTemplatesPage() {
  const { user } = useAuth();
  // Las plantillas son de UN campus. Con «Todos» arriba, el campus se elige
  // aquí (CRM#632: el admin con varios campus se quedaba en el muro).
  const campus = useCampusDeLaPantalla();
  const activeProject = campus.id ? { id: campus.id } : null;
  const confirm = useConfirm();
  const role = (user as { role?: string } | null)?.role;
  // Lo que dice el servidor (#423): sale si salía antes Y tiene el permiso.
  const { can } = usePermission();
  const isAdmin = role === 'superadmin' || role === 'admin';

  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [variables, setVariables] = useState<TemplateVariable[]>([]);
  const [loading, setLoading] = useState(true);
  // Sin esto, con la red cortada decía «No hay plantillas».
  const [fallo, setFallo] = useState(false);
  const [editing, setEditing] = useState<EmailTemplate | 'new' | null>(null);
  const [previewHtml, setPreviewHtml] = useState<{ subject: string; body_html: string } | null>(null);

  const refresh = useCallback(async () => {
    if (!activeProject?.id) return;
    setLoading(true);
    setFallo(false);
    try {
      const [listRes, varsRes] = await Promise.all([
        emailTemplatesApi.list(activeProject.id, true),
        emailTemplatesApi.variables(),
      ]);
      if (listRes.success && listRes.data) setTemplates(listRes.data);
      if (varsRes.success && varsRes.data) setVariables(varsRes.data);
    } catch {
      setFallo(true);
    } finally { setLoading(false); }
  }, [activeProject?.id]);

  useEffect(() => { refresh(); }, [refresh]);

  async function handleSave(data: { name: string; subject: string; body_html: string; description?: string }) {
    if (!activeProject?.id) return;
    try {
      if (editing && editing !== 'new') {
        await emailTemplatesApi.update(editing.id, activeProject.id, data);
        toast({ title: 'Plantilla actualizada' });
      } else {
        await emailTemplatesApi.create(activeProject.id, data);
        toast({ title: 'Plantilla creada' });
      }
      setEditing(null);
      refresh();
    } catch (e: unknown) {
      toast({ title: 'No se pudo guardar la plantilla', description: e instanceof Error ? e.message : undefined, variant: 'destructive' });
    }
  }

  async function handleDelete(t: EmailTemplate) {
    if (!activeProject?.id) return;
    if (!(await confirm({ title: 'Eliminar plantilla', message: `Eliminar la plantilla "${t.name}"?`, tone: 'destructive', confirmLabel: 'Eliminar' }))) return;
    try {
      await emailTemplatesApi.remove(t.id, activeProject.id);
      toast({ title: 'Plantilla eliminada' });
      refresh();
    } catch (e: unknown) {
      toast({ title: 'No se pudo eliminar la plantilla', description: e instanceof Error ? e.message : undefined, variant: 'destructive' });
    }
  }

  async function handlePreview(t: EmailTemplate) {
    if (!activeProject?.id) return;
    try {
      const res = await emailTemplatesApi.render(t.id, activeProject.id);
      if (res.success && res.data) setPreviewHtml(res.data);
    } catch {
      toast({ title: 'No se pudo generar la vista previa', variant: 'destructive' });
    }
  }

  return (
    <Pantalla>
      <PageHeader
        title="Plantillas de email"
        subtitle="Reutiliza textos para enviar a leads, variables dinamicas con {{...}}"
        actions={isAdmin && can('email_templates.create') ? (
          <button
            onClick={() => setEditing('new')}
            className="inline-flex items-center gap-2 h-8 px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90"
          >
            <Plus size={14} /> Nueva plantilla
          </button>
        ) : undefined}
      />

      {!campus.fijo && campus.opciones?.length > 0 && (
        <div className="border-b border-border bg-card px-4 py-2.5 lg:px-6"><ElegirCampus campus={campus} que="sus plantillas" /></div>
      )}

      {!campus.id ? (
        <p className="border-b border-border bg-card px-4 py-8 text-center text-sm text-muted-foreground lg:px-6">
          Elige el campus: cada uno tiene sus plantillas.
        </p>
      ) : loading ? (
        <div className="divide-y divide-border border-b border-border bg-card">
          {[1, 2].map(i => <div key={i} className="h-16 mx-4 my-3 bg-muted/30 rounded-md animate-pulse lg:mx-6" />)}
        </div>
      ) : fallo ? (
        <NoSeHaPodidoLeer que="las plantillas" onReintentar={refresh} />
      ) : templates.length === 0 ? (
        <div className="border-b border-border bg-card px-4 py-10 text-center lg:px-6">
          <EnvelopeSimple size={28} className="mx-auto mb-2 text-muted-foreground/60" />
          <p className="text-sm font-medium">No hay plantillas en este proyecto</p>
          <p className="text-xs text-muted-foreground mt-0.5">Crea una y úsala desde la ficha de cada prospecto.</p>
        </div>
      ) : (
        <div className="divide-y divide-border border-b border-border bg-card">
          {templates.map(t => (
            <article key={t.id} className={`flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4 lg:px-6 ${!t.active ? 'opacity-60' : ''}`}>
              <div className="flex min-w-0 flex-1 items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-medium text-sm truncate">{t.name}</h3>
                  <p className="text-xs text-muted-foreground truncate">{t.subject}</p>
                </div>
                {!t.active && <span className="shrink-0 text-[11px] font-medium px-1.5 py-px rounded-full bg-muted text-muted-foreground">Inactiva</span>}
              </div>
              {t.description && <p className="text-xs text-muted-foreground line-clamp-2 sm:max-w-xs">{t.description}</p>}
              <div className="flex shrink-0 gap-1 flex-wrap">
                <button
                  onClick={() => handlePreview(t)}
                  className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[7px] text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                >
                  <Eye size={11} /> Vista previa
                </button>
                {isAdmin && can('email_templates.edit') && (
                  <>
                    <button
                      onClick={() => setEditing(t)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[7px] text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Pencil size={11} /> Editar
                    </button>
                    <button
                      onClick={() => handleDelete(t)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-[7px] text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Trash size={11} /> Eliminar
                    </button>
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {editing && (
        <TemplateEditorDialog
          template={editing === 'new' ? null : editing}
          variables={variables}
          onClose={() => setEditing(null)}
          onSave={handleSave}
        />
      )}

      {previewHtml && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setPreviewHtml(null)}>
          <div className="bg-card rounded-xl border border-border shadow-2xl w-full max-w-2xl max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-3 border-b border-border">
              <div>
                <p className="text-secundario text-muted-foreground">Asunto</p>
                <h3 className="font-semibold text-sm">{previewHtml.subject}</h3>
              </div>
              <button onClick={() => setPreviewHtml(null)} aria-label="Cerrar" className="p-1.5 rounded-md hover:bg-muted">
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-5">
              <div className="prose prose-sm dark:prose-invert max-w-none" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(previewHtml.body_html) }} />
            </div>
          </div>
        </div>
      )}
    </Pantalla>
  );
}

function TemplateEditorDialog({ template, variables, onClose, onSave }: {
  template: EmailTemplate | null;
  variables: TemplateVariable[];
  onClose: () => void;
  onSave: (data: { name: string; subject: string; body_html: string; description?: string }) => Promise<void>;
}) {
  const [name, setName] = useState(template?.name || '');
  const [subject, setSubject] = useState(template?.subject || '');
  const [body, setBody] = useState(template?.body_html || '');
  const [description, setDescription] = useState(template?.description || '');
  const [saving, setSaving] = useState(false);

  async function submit() {
    // Que diga CUÁLES faltan, con el nombre que se ve en pantalla, y con el
    // mismo aviso que los demás formularios (#106).
    const faltan: Falta[] = [];
    if (!name.trim()) faltan.push({ title: 'Falta el nombre interno', description: 'Escríbelo en «Nombre interno».', que: 'el nombre en «Nombre interno»' });
    if (!subject.trim()) faltan.push({ title: 'Falta el asunto', description: 'Escríbelo en «Asunto».', que: 'el asunto en «Asunto»' });
    if (!body.trim()) faltan.push({ title: 'Falta el cuerpo', description: 'Escríbelo en «Cuerpo HTML».', que: 'el cuerpo en «Cuerpo HTML»' });
    const falta = avisoDeLoQueFalta(faltan);
    if (falta) { toast(falta); return; }
    setSaving(true);
    try {
      await onSave({ name: name.trim(), subject: subject.trim(), body_html: body, description: description.trim() || undefined });
    } finally { setSaving(false); }
  }

  function insertVar(token: string, target: 'subject' | 'body') {
    if (target === 'subject') setSubject(s => s + token);
    else setBody(b => b + token);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="bg-card rounded-xl border border-border shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-3 border-b border-border">
          <h3 className="font-semibold text-sm">{template ? `Editar plantilla - ${template.name}` : 'Nueva plantilla'}</h3>
          <button onClick={onClose} aria-label="Cerrar" className="p-1.5 rounded-md hover:bg-muted">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          <Field label="Nombre interno" required htmlFor="plantilla-nombre">
            <input autoComplete="off" id="plantilla-nombre" value={name} onChange={e => setName(e.target.value)} className={inputClass} placeholder="Ej: Bienvenida tras conversión" maxLength={120} />
          </Field>
          <Field label="Asunto" required htmlFor="plantilla-asunto">
            <input autoComplete="off" id="plantilla-asunto" value={subject} onChange={e => setSubject(e.target.value)} className={inputClass} placeholder="Hola {{lead.nombre}}, ..." maxLength={500} />
            <VariablePicker variables={variables} onPick={tok => insertVar(tok, 'subject')} />
          </Field>
          <Field label="Cuerpo HTML" required htmlFor="plantilla-cuerpo">
            <textarea autoComplete="off"
              id="plantilla-cuerpo"
              value={body}
              onChange={e => setBody(e.target.value)}
              rows={12}
              maxLength={50000}
              className={`${inputClass} h-auto py-2 resize-y font-mono`}
              placeholder="<p>Hola {{lead.nombre}},</p><p>...</p>"
            />
            <VariablePicker variables={variables} onPick={tok => insertVar(tok, 'body')} />
          </Field>
          <Field label="Descripción interna (opcional)" htmlFor="plantilla-descripcion">
            <input autoComplete="off" id="plantilla-descripcion" value={description || ''} onChange={e => setDescription(e.target.value)} className={inputClass} placeholder="Cuándo usar esta plantilla" maxLength={1000} />
          </Field>
        </div>

        <div className="flex justify-end gap-2 px-5 py-3 border-t border-border bg-muted/20">
          <button onClick={onClose} disabled={saving} className="h-8 px-4 rounded-md border border-border bg-card text-sm hover:bg-muted">Cancelar</button>
          <button onClick={submit} disabled={saving} className="inline-flex items-center gap-1.5 h-8 px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
            <FloppyDisk size={14} weight="bold" /> {saving ? 'Guardando...' : 'Guardar'}
          </button>
        </div>
      </div>
    </div>
  );
}

function VariablePicker({ variables, onPick }: { variables: TemplateVariable[]; onPick: (token: string) => void }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {variables.map(v => (
        <button
          key={v.token}
          type="button"
          onClick={() => onPick(v.token)}
          title={v.desc}
          className="text-[11px] font-mono h-5 px-1.5 rounded bg-muted hover:bg-primary/10 hover:text-primary border border-border transition-colors"
        >
          {v.token}
        </button>
      ))}
    </div>
  );
}
