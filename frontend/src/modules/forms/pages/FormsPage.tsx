import { apiPublicUrl, appPublicUrl } from '@/shared/lib/direccionesPublicas';
import { useEffect, useRef, useState, useCallback, lazy, Suspense } from 'react';
import { copyToClipboard } from '@/shared/lib/clipboard';
import { codigoIframe } from '../lib/codigoIframe';
import { useSearchParams } from 'react-router-dom';
import { useProjectContext } from '@/contexts/ProjectContext';
import client from '@/shared/api/client';
import PageHeader from '@/shared/components/ui/PageHeader';
import NoSeHaPodidoLeer from '@/shared/components/ui/NoSeHaPodidoLeer';
import { Pantalla } from '@/shared/components/ui/Seccion';
import EmptyState from '@/shared/components/ui/EmptyState';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import Select from '@/shared/components/ui/Select';
import { Globe, Plus, Trash, Copy, X, FloppyDisk, Code, Power } from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import { useModalAccesible } from '@/shared/hooks/useDialogA11y';
// El recorrido guiado de la pantalla (#619, tanda H).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { Button } from '@/shared/components/ui/button';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';

const ConfirmDialog = lazy(() => import('@/shared/components/ui/ConfirmDialog'));

type TemplateKind = 'contacto_basico' | 'lead_con_producto' | 'custom';

interface FormConfig {
  color?: string;
  button_label?: string;
  success_msg?: string;
  redirect_url?: string;
}

interface FormDef {
  id?: number;
  project_id?: number;
  nombre: string;
  kind: 'form';
  template_kind: TemplateKind;
  config: FormConfig;
  schema?: Record<string, unknown>;
  field_mapping?: Record<string, unknown>;
  active: boolean;
  embed_id?: string;
  submissions_count?: number;
}

const KINDS: ReadonlyArray<{ v: TemplateKind; label: string }> = [
  { v: 'contacto_basico', label: 'Contacto básico (nombre + email + teléfono)' },
  { v: 'lead_con_producto', label: 'Lead con producto de interés' },
  { v: 'custom', label: 'Custom (campos manuales)' },
];

export default function FormsPage() {
  const { activeProject } = useProjectContext();
  const [forms, setForms] = useState<FormDef[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<FormDef | null>(null);
  const [embedFor, setEmbedFor] = useState<FormDef | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FormDef | null>(null);

  const [fallo, setFallo] = useState(false);
  const load = useCallback(async () => {
    if (!activeProject?.id) return;
    setLoading(true);
    setFallo(false);
    try {
      const res = await client.get(`/forms?projectId=${activeProject.id}&kind=form`);
      if (res.success) setForms((res.data as FormDef[]) || []);
    } catch { setFallo(true);
    } finally { setLoading(false); }
  }, [activeProject?.id]);

  useEffect(() => { load(); }, [load]);

  // CRM-147: quick-add via ?new=1 desde el FAB.
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setEditing({ nombre: '', kind: 'form', template_kind: 'contacto_basico', config: { color: '#4361ee', button_label: 'Enviar', success_msg: 'Gracias!' }, schema: {}, field_mapping: {}, active: true });
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  async function handleSave(f: FormDef): Promise<void> {
    if (!activeProject?.id) return;
    try {
      if (f.id) await client.patch(`/forms/${f.id}`, f);
      else await client.post('/forms', { ...f, project_id: activeProject.id });
      toast({ title: 'Guardado' });
      setEditing(null); load();
    } catch (err: any) { toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' }); }
  }
  function handleDelete(f: FormDef): void {
    setDeleteTarget(f);
  }

  async function confirmDelete(): Promise<void> {
    if (!deleteTarget) return;
    try {
      await client.delete(`/forms/${deleteTarget.id}`);
      toast({ title: 'Eliminado' });
      load();
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' });
    } finally {
      setDeleteTarget(null);
    }
  }

  async function toggleActive(f: FormDef): Promise<void> {
    try {
      await client.patch(`/forms/${f.id}`, { active: !f.active });
      toast({ title: f.active ? 'Form apagado' : 'Form encendido' });
      load();
    } catch (err: any) { toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' }); }
  }

  return (
    /* El margen de scroll de lo que señala el recorrido (#619, tanda H): que la
       barra fija de arriba no tape el principio de lo señalado. */
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Formularios"
        subtitle={`${forms.length} en ${activeProject?.nombre || 'este proyecto'}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <VerRecorrido id="formularios" listo={!loading} />
            <Button
              data-recorrido="forms-nuevo"
              onClick={() => setEditing({ nombre: '', kind: 'form', template_kind: 'contacto_basico', config: { color: '#4361ee', button_label: 'Enviar', success_msg: 'Gracias!' }, schema: {}, field_mapping: {}, active: true })}
              aria-label="Nuevo form"
              className="sm:px-4"
            >
              <Plus size={14} /> <span className="hidden sm:inline">Nuevo form</span>
            </Button>
          </div>
        }
      />

      {loading ? <div className="px-4 py-4 lg:px-6"><SkeletonTable rows={3} columns={3} /></div> :
        fallo ? <NoSeHaPodidoLeer que="los formularios" onReintentar={load} /> : forms.length === 0 ? (
          <div className="border-b border-border bg-card"><EmptyState icon={Globe} title="Sin formularios" description="Crea uno e insértalo en tu web." /></div>
        ) : (
          <div data-recorrido="forms-lista" className="divide-y divide-border border-b border-border bg-card">
            {forms.map(f => (
              <div key={f.id} className={`px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-4 lg:px-6 ${!f.active ? 'opacity-60' : ''}`}>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-medium">{f.nombre}</h3>
                    {!f.active && <span className="inline-flex items-center whitespace-nowrap rounded-full px-2 py-px text-xs font-medium bg-muted text-muted-foreground">Inactivo</span>}
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5 break-words sm:truncate">
                    {KINDS.find(k => k.v === f.template_kind)?.label || f.template_kind} · {f.submissions_count || 0} submissions · <code>{f.embed_id}</code>
                  </p>
                </div>
                <div data-recorrido="forms-acciones" className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap">
                  <button
                    onClick={() => toggleActive(f)}
                    className={`flex items-center gap-1 h-7 px-2.5 rounded-full text-xs font-medium ${f.active ? 'bg-success-soft text-success-soft-foreground' : 'bg-muted text-muted-foreground'}`}
                    title={f.active ? 'Apagar form' : 'Encender form'}
                  >
                    <Power size={12} /> {f.active ? 'Encendido' : 'Apagado'}
                  </button>
                  <Button onClick={() => setEmbedFor(f)} variant="ghost" size="sm">
                    <Code size={12} /> Embed
                  </Button>
                  <Button onClick={() => setEditing(f)} variant="ghost" size="sm">Editar</Button>
                  <Button onClick={() => handleDelete(f)} variant="ghost" size="icon" className="h-7 w-7 hover:bg-destructive-soft hover:text-destructive" aria-label="Eliminar"><Trash size={14} /></Button>
                </div>
              </div>
            ))}
          </div>
        )}

      {editing && <FormEditor form={editing} onSave={handleSave} onClose={() => setEditing(null)} />}
      {embedFor && <EmbedDialog form={embedFor} onClose={() => setEmbedFor(null)} />}
      <Suspense fallback={null}>
        <ConfirmDialog
          open={!!deleteTarget}
          title="Eliminar form"
          message={`¿Eliminar "${deleteTarget?.nombre}"? Esta acción no se puede deshacer.`}
          confirmLabel="Eliminar"
          tone="destructive"
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      </Suspense>
    </Pantalla>
  );
}

interface FormEditorProps {
  form: FormDef;
  onSave: (f: FormDef) => void | Promise<void>;
  onClose: () => void;
}

function FormEditor({ form, onSave, onClose }: FormEditorProps) {
  const [f, setF] = useState<FormDef>({ ...form, kind: 'form', config: form.config || {} });
  // Escape cierra, como en el resto de ventanas del CRM.
  const ventana = useRef<HTMLDivElement>(null);
  useModalAccesible(ventana, { onClose });

  function saveAndClose(): void {
    onSave({ ...f, kind: 'form' });
  }

  return (
    <div className="fixed inset-0 !m-0 z-50 flex items-center justify-center p-4 bg-black/40" onClick={onClose}>
      <div ref={ventana} role="dialog" aria-modal="true" aria-labelledby="form-editor-title" className="bg-card rounded-2xl border border-border max-w-3xl w-full max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-border">
          <h3 id="form-editor-title" className="font-semibold">{f.id ? 'Editar' : 'Nuevo'} form</h3>
          <Button onClick={onClose} variant="ghost" size="icon" className="h-7 w-7" aria-label="Cerrar"><X size={18} /></Button>
        </div>
        <div className="p-4 space-y-3">
          <input value={f.nombre} onChange={e => setF({ ...f, nombre: e.target.value })} placeholder="Nombre interno" className={cn(inputClass, 'h-9 px-3')} />

          <Select<TemplateKind>
            value={f.template_kind}
            onChange={(v) => setF({ ...f, template_kind: v })}
            options={KINDS.map(k => ({ value: k.v, label: k.label }))}
            ariaLabel="Tipo de plantilla"
          />

          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs">
              <span className="font-medium text-muted-foreground">Texto del botón</span>
              <input value={f.config.button_label || ''} onChange={e => setF({ ...f, config: { ...f.config, button_label: e.target.value } })} placeholder="Enviar" className={cn(inputClass, 'h-9 px-3 mt-1')} />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-muted-foreground">Color principal</span>
              <input type="color" value={f.config.color || '#4361ee'} onChange={e => setF({ ...f, config: { ...f.config, color: e.target.value } })} className={cn(inputClass, 'h-9 px-3 mt-1')} />
            </label>
          </div>
          <label className="block text-xs">
            <span className="font-medium text-muted-foreground">Mensaje de exito</span>
            <input value={f.config.success_msg || ''} onChange={e => setF({ ...f, config: { ...f.config, success_msg: e.target.value } })} placeholder="Gracias!" className={cn(inputClass, 'h-9 px-3 mt-1')} />
          </label>
          <label className="block text-xs">
            <span className="font-medium text-muted-foreground">URL de redireccion (opcional)</span>
            <input value={f.config.redirect_url || ''} onChange={e => setF({ ...f, config: { ...f.config, redirect_url: e.target.value } })} placeholder="https://…" className={cn(inputClass, 'h-9 px-3 mt-1')} />
          </label>

          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={f.active} onChange={e => setF({ ...f, active: e.target.checked })} />
            Activo
          </label>

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button onClick={onClose} variant="ghost">Cancelar</Button>
            <Button onClick={saveAndClose}><FloppyDisk size={14} /> Guardar</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface EmbedDialogProps {
  form: FormDef;
  onClose: () => void;
}

function EmbedDialog({ form, onClose }: EmbedDialogProps) {
  const ventana = useRef<HTMLDivElement>(null);
  useModalAccesible(ventana, { onClose });
  async function copy(text: string): Promise<void> {
    const ok = await copyToClipboard(text);
    toast({ title: ok ? 'Copiado' : 'No se pudo copiar — usa Ctrl+C', variant: ok ? undefined : 'destructive' });
  }

  const apiBase = apiPublicUrl(`/forms/public/${form.embed_id}`);
  // Con la base: sin ella el iframe apuntaba a /embed/form/... fuera del CRM.
  const iframeSrc = appPublicUrl(`/embed/form/${form.embed_id}`);
  const iframeHtml = codigoIframe(iframeSrc, form.embed_id);
  const scriptHtml = `<div id="crm-form-${form.embed_id}"></div>\n<script src="${appPublicUrl('/embed/form.js')}" data-form-id="${form.embed_id}"></script>`;
  return (
    <div className="fixed inset-0 !m-0 z-50 flex items-center justify-center p-4 bg-black/40" onClick={onClose}>
      <div ref={ventana} role="dialog" aria-modal="true" aria-labelledby="form-embed-title" className="bg-card rounded-2xl border border-border max-w-2xl w-full max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-border">
          <h3 id="form-embed-title" className="font-semibold">Embed: {form.nombre}</h3>
          <Button onClick={onClose} variant="ghost" size="icon" className="h-7 w-7" aria-label="Cerrar"><X size={18} /></Button>
        </div>
        <div className="p-4 space-y-3 text-xs">
          <div>
            <p className="font-medium text-muted-foreground mb-1">URL API publico</p>
            <div className="flex gap-2"><code className="flex-1 p-2 bg-muted/40 rounded overflow-x-auto">{apiBase}</code><button onClick={() => copy(apiBase)} aria-label="Copiar URL API" className="p-2 rounded bg-muted"><Copy size={12} /></button></div>
          </div>
          <div>
            <p className="font-medium text-muted-foreground mb-1">Iframe</p>
            <div className="flex gap-2"><code className="flex-1 p-2 bg-muted/40 rounded overflow-x-auto whitespace-pre">{iframeHtml}</code><button onClick={() => copy(iframeHtml)} aria-label="Copiar iframe" className="p-2 rounded bg-muted"><Copy size={12} /></button></div>
          </div>
          <div>
            <p className="font-medium text-muted-foreground mb-1">Script (Shadow DOM)</p>
            <div className="flex gap-2"><code className="flex-1 p-2 bg-muted/40 rounded overflow-x-auto whitespace-pre">{scriptHtml}</code><button onClick={() => copy(scriptHtml)} aria-label="Copiar script" className="p-2 rounded bg-muted"><Copy size={12} /></button></div>
          </div>
          <p className="text-muted-foreground italic">Embed JS y página iframe pendientes; el endpoint API ya funciona y puedes integrarlo desde JS propio.</p>
        </div>
      </div>
    </div>
  );
}
