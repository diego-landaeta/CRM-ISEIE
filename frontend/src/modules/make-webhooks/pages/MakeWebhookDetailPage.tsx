import { apiPublicUrl } from '@/shared/lib/direccionesPublicas';
import { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { rutaApp } from '@/shared/lib/rutaApp';
import {
  Copy, ArrowsClockwise, Trash, Plus, X, PaperPlaneTilt, PencilSimple,
} from '@phosphor-icons/react';
import client from '@/shared/api/client';

import { toast } from '@/shared/hooks/useToast';
import GuiaMake from '../components/GuiaMake';
import PageHeader from '@/shared/components/ui/PageHeader';
import { useConfirm } from '@/shared/components/ui/useConfirm';
import { Pantalla, Seccion, SeccionesLadoALado } from '@/shared/components/ui/Seccion';
import { Button } from '@/shared/components/ui/button';

interface MakeWebhook {
  id: number;
  project_id: number;
  slug: string;
  label: string;
  secret: string;
  mode: 'test' | 'active';
  field_mapping: Record<string, string>;
  sample_payload: any;
  sample_received_at: string | null;
  total_received: number;
  total_created: number;
  total_errors: number;
  last_error: string | null;
  active: boolean;
}

interface Delivery {
  id: number;
  received_at: string;
  result: 'accepted' | 'rejected' | 'test_only';
  lead_id: number | null;
  error_message: string | null;
}

// Campos del CRM mapeables. Cualquier otro nombre va a custom_fields.
const KNOWN_FIELDS: Array<{ key: string; label: string }> = [
  { key: 'nombre', label: 'Nombre (requerido)' },
  { key: 'email', label: 'Email' },
  { key: 'telefono', label: 'Teléfono' },
  { key: 'responsable_email', label: 'Asesora (email del gestor)' },
  { key: 'responsable_nombre', label: 'Asesora (nombre)' },
  { key: 'producto_interes', label: 'Producto (texto/nombre)' },
  { key: 'producto_interes_sku', label: 'Producto (SKU)' },
  { key: 'landing_url', label: 'Landing URL' },
  { key: 'canal', label: 'Canal' },
  { key: 'notas', label: 'Notas' },
  { key: 'idempotency_key', label: 'Idempotency key (anti-duplicado)' },
  { key: 'utm_source', label: 'UTM Source' },
  { key: 'utm_medium', label: 'UTM Medium' },
  { key: 'utm_campaign', label: 'UTM Campaign' },
];

function jsonKeys(obj: any, prefix = '', max = 50): string[] {
  if (!obj || typeof obj !== 'object') return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      out.push(...jsonKeys(v, path, max - out.length));
    } else {
      out.push(path);
    }
    if (out.length >= max) break;
  }
  return out;
}

export default function MakeWebhookDetailPage() {
  const confirm = useConfirm();
  const { id } = useParams();
  const navigate = useNavigate();
  const [hook, setHook] = useState<MakeWebhook | null>(null);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [loading, setLoading] = useState(true);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [labelDraft, setLabelDraft] = useState('');
  const [savingLabel, setSavingLabel] = useState(false);
  const [newField, setNewField] = useState('');
  const [showSecret, setShowSecret] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [r1, r2] = await Promise.all([
        client.get(`/make-webhooks/${id}`),
        client.get(`/make-webhooks/${id}/deliveries?limit=20`),
      ]);
      if (r1.success) {
        setHook(r1.data);
        setMapping(r1.data.field_mapping || {});
        setLabelDraft(r1.data.label || '');
      }
      if (r2.success) setDeliveries(Array.isArray(r2.data) ? r2.data : []);
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' });
    } finally { setLoading(false); }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  async function save() {
    try {
      const res = await client.patch(`/make-webhooks/${id}`, { field_mapping: mapping });
      if (res.success) {
        toast({ title: 'Mapeo guardado' });
        await load();
      }
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' });
    }
  }

  async function saveLabel() {
    if (!labelDraft.trim() || labelDraft === hook?.label) return;
    setSavingLabel(true);
    try {
      const res = await client.patch(`/make-webhooks/${id}`, { label: labelDraft.trim() });
      if (res.success) {
        toast({ title: 'Nombre guardado' });
        await load();
      }
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' });
    } finally { setSavingLabel(false); }
  }

  async function changeMode(mode: 'test' | 'active') {
    try {
      const res = await client.patch(`/make-webhooks/${id}`, { mode });
      if (res.success) {
        toast({ title: `Modo ${mode === 'active' ? 'ACTIVO — creará leads' : 'TEST — solo guarda payload'}` });
        await load();
      }
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' });
    }
  }

  async function rotateSecret() {
    if (!(await confirm({ title: 'Rotar secret', message: '¿Rotar el secret? Make dejará de funcionar hasta que actualices el header X-Make-Secret en tu escenario.', tone: 'warning', confirmLabel: 'Rotar' }))) return;
    try {
      const res = await client.post(`/make-webhooks/${id}/rotate-secret`, {});
      if (res.success) {
        toast({ title: 'Secret rotado', description: 'Actualízalo en tu escenario de Make' });
        await load();
      }
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' });
    }
  }

  async function deleteHook() {
    if (!(await confirm({ title: 'Eliminar conector', message: '¿Eliminar este conector? Make dejará de poder enviar leads aquí.', tone: 'destructive', confirmLabel: 'Eliminar' }))) return;
    await client.delete(`/make-webhooks/${id}`);
    navigate('/conexion/webhooks/make');
  }

  function copy(text: string, what: string) {
    navigator.clipboard.writeText(text);
    toast({ title: `${what} copiado` });
  }

  if (loading || !hook) return <Pantalla><p className="px-4 py-8 text-center text-[13px] text-muted-foreground lg:px-6">Cargando…</p></Pantalla>;

  const webhookUrl = apiPublicUrl(`/webhooks/make/${hook.slug}`);
  const detectedKeys = hook.sample_payload ? jsonKeys(hook.sample_payload) : [];

  // Rediseño #1030: de borde a borde, sin tarjetas. Cabecera con volver y Eliminar; el
  // nombre editable en su franja; modo, conexión, payload, mapeo e historial en secciones.
  return (
    <Pantalla>
      <PageHeader
        title={labelDraft || 'Conector Make'}
        backTo="/conexion/webhooks/make"
        backLabel="Volver"
        actions={(
          <Button variant="outline" onClick={deleteHook} className="border-destructive/30 text-destructive hover:bg-destructive-soft hover:text-destructive">
            <Trash size={14} aria-hidden="true" /> Eliminar
          </Button>
        )}
      />

      <div className="border-b border-border bg-card px-4 py-3 lg:px-6">
        <div className="min-w-0">
          <div className="group flex items-center gap-2 max-w-2xl">
            <input
              type="text"
              value={labelDraft}
              onChange={(e) => setLabelDraft(e.target.value)}
              onBlur={saveLabel}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
              placeholder="Nombre del conector"
              title="Clic para editar el nombre"
              className="text-[17px] font-semibold bg-transparent border-0 border-b-2 border-dashed border-muted-foreground/30 hover:border-primary focus:border-primary focus:border-solid outline-none px-1 py-0.5 -ml-1 min-w-0 flex-1"
            />
            <PencilSimple size={15} weight="regular" className="text-muted-foreground/60 group-hover:text-primary transition-colors flex-shrink-0" aria-hidden="true" />
            {savingLabel && <span className="text-[12px] text-muted-foreground">guardando…</span>}
          </div>
          <p className="mt-1 text-[12.5px] text-muted-foreground">
            Conector Make · {hook.total_received} recibidos · {hook.total_created} leads creados · {hook.total_errors} errores
          </p>
        </div>
      </div>

      {/* Modo */}
      <Seccion titulo="Modo de operación">
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => changeMode('test')}
            className={`rounded-[7px] border px-3 py-2.5 text-left ${hook.mode === 'test' ? 'border-warning bg-warning-soft' : 'border-border hover:bg-muted'}`}
            >
            <p className="font-semibold text-sm">TEST</p>
            <p className="text-[12px] text-muted-foreground mt-0.5">Solo guarda el payload para inspección. NO crea leads.</p>
          </button>
          <button
            onClick={() => changeMode('active')}
            className={`rounded-[7px] border px-3 py-2.5 text-left ${hook.mode === 'active' ? 'border-success bg-success-soft' : 'border-border hover:bg-muted'}`}
            >
            <p className="font-semibold text-sm">ACTIVO</p>
            <p className="text-[12px] text-muted-foreground mt-0.5">Aplica el mapeo y crea leads en el CRM.</p>
          </button>
        </div>
        {hook.mode === 'active' && Object.keys(hook.field_mapping || {}).length === 0 && (
          <p className="mt-2 rounded-[7px] bg-warning-soft px-2.5 py-2 text-[12.5px] text-warning-soft-foreground"> 
           Activo sin mapeo guardado: los prospectos entran con los campos reconocidos por su nombre habitual
            (<code>email</code>, <code>full_name</code>, <code>phone_complete</code>, <code>course</code>…). Guarda el mapeo para no depender de eso.
          </p>
        )}
      </Seccion>

      {/* URL + Secret */}
      <div className="space-y-3 border-b border-border bg-card px-4 py-4 lg:px-6">
        <div>
          <p className="mb-1 text-[12.5px] font-medium text-muted-foreground">URL del webhook (configura en Make)</p>
          <div className="flex gap-1">
            <code className="flex-1 rounded-[7px] bg-muted px-2.5 py-1.5 text-xs break-all">{webhookUrl}</code>
            <Button variant="outline" size="icon" onClick={() => copy(webhookUrl, 'URL')} aria-label="Copiar la URL"><Copy size={14} /></Button>
          </div>
        </div>
        <div>
          <p className="mb-1 text-[12.5px] font-medium text-muted-foreground">Secret (header <code className="text-[11px]">X-Make-Secret</code>)</p>
          <div className="flex gap-1">
            <code className="flex-1 rounded-[7px] bg-muted px-2.5 py-1.5 text-xs break-all">
              {showSecret ? hook.secret : '••••••••••••••••••••••••••••••••'}
            </code>
            <Button variant="outline" onClick={() => setShowSecret(s => !s)}>{showSecret ? 'Ocultar' : 'Ver'}</Button>
            <Button variant="outline" size="icon" onClick={() => copy(hook.secret, 'Secret')} aria-label="Copiar el secret"><Copy size={14} /></Button>
            <Button variant="outline" size="icon" onClick={rotateSecret} title="Rotar secret" aria-label="Rotar secret"><ArrowsClockwise size={14} /></Button>
          </div>
        </div>
        <GuiaMake abiertoAlEmpezar={!hook.sample_payload} />
      </div>

      {/* Sample payload + mapeo */}
      <SeccionesLadoALado>
        <Seccion titulo={<>Último payload recibido {hook.sample_received_at && `(${new Date(hook.sample_received_at).toLocaleString('es-ES')})`}</>}>
          {hook.sample_payload ? (
            <pre className="max-h-96 overflow-auto rounded-[7px] bg-muted p-3 font-mono text-[11px]">
              {JSON.stringify(hook.sample_payload, null, 2)}
            </pre>
          ) : (
            <p className="text-[13px] text-muted-foreground italic">Aún no hemos recibido nada. Lanza un test desde Make.</p>
          )}
        </Seccion>

        <Seccion titulo="Mapeo de campos CRM ← Make" accion={<Button size="sm" onClick={save}>Guardar</Button>}>
          <div className="space-y-2 max-h-96 overflow-auto">
            {Object.entries(mapping).map(([crmField, path]) => {
              const known = KNOWN_FIELDS.find(f => f.key === crmField);
              return (
                <div key={crmField} className="flex items-center gap-1 text-[12.5px]">
                  <div className="w-44 truncate" title={crmField}>
                    <span className="font-semibold">{known?.label || crmField}</span>
                    {!known && <span className="ml-1 text-[11px] text-primary">(custom)</span>}
                  </div>
                  <span className="text-muted-foreground">←</span>
                  <select
                    value={path}
                    onChange={(e) => setMapping({ ...mapping, [crmField]: e.target.value })}
                    className="h-7 flex-1 rounded-[7px] border border-border bg-card px-2 text-[12.5px] outline-none focus:border-primary focus:ring-2 focus:ring-ring/40 font-mono"
                  >
                    <option value="">— elegir —</option>
                    {detectedKeys.map(k => <option key={k} value={k}>{k}</option>)}
                  </select>
                  <button onClick={() => { const m = { ...mapping }; delete m[crmField]; setMapping(m); }} aria-label={`Quitar ${known?.label || crmField}`} className="inline-flex h-7 w-7 items-center justify-center rounded-[7px] text-muted-foreground hover:bg-muted hover:text-destructive"><X size={12} /></button>
                </div>
              );
            })}
          </div>

          <div className="mt-3 border-t border-border/60 pt-3">
            <p className="mb-1 text-[12.5px] font-medium text-muted-foreground">Añadir campo</p>
            <div className="flex gap-1">
              <select
                value={newField}
                onChange={(e) => setNewField(e.target.value)}
                className="h-8 flex-1 rounded-[7px] border border-border bg-card px-2 text-[12.5px] outline-none focus:border-primary focus:ring-2 focus:ring-ring/40"
              >
                <option value="">— campo del CRM —</option>
                {KNOWN_FIELDS.filter(f => !(f.key in mapping)).map(f => (
                  <option key={f.key} value={f.key}>{f.label}</option>
                ))}
                <option value="__custom__">+ Campo custom (cualquier nombre)</option>
              </select>
              <Button
                size="icon"
                aria-label="Añadir campo"
                onClick={() => {
                  if (!newField) return;
                  if (newField === '__custom__') {
                    const name = prompt('Nombre del campo custom (ej: ciudad, edad, etc):');
                    if (name && !mapping[name]) { setMapping({ ...mapping, [name]: '' }); setNewField(''); }
                  } else if (!mapping[newField]) {
                    setMapping({ ...mapping, [newField]: '' });
                    setNewField('');
                  }
                }}
              >
                <Plus size={12} weight="bold" />
              </Button>
            </div>
          </div>
        </Seccion>
      </SeccionesLadoALado>

      {/* Historial de deliveries */}
      <Seccion titulo={<span className="inline-flex items-center gap-2"><PaperPlaneTilt size={14} aria-hidden="true" /> Historial de envíos (últimos 20)</span>} sinRelleno>
        {deliveries.length === 0 ? (
          <p className="px-4 pb-4 text-[13px] text-muted-foreground italic lg:px-6">Sin envíos aún.</p>
        ) : (
          <div>
            {deliveries.map(d => (
              <div key={d.id} className="flex items-center gap-2 border-t border-border/60 px-4 py-2 text-[12.5px] lg:px-6">
                <span className={`inline-flex h-[20px] w-20 items-center justify-center rounded-[6px] text-[11px] font-medium ${
                  d.result === 'accepted' ? 'bg-success-soft text-success-soft-foreground' :
                  d.result === 'rejected' ? 'bg-destructive-soft text-destructive-soft-foreground' :
                  'bg-warning-soft text-warning-soft-foreground'
                }`}>{d.result}</span>
                <span className="text-muted-foreground tabular-nums">{new Date(d.received_at).toLocaleString('es-ES')}</span>
                {d.lead_id && <a href={rutaApp(`/leads/${d.lead_id}`)} className="text-primary underline">lead #{d.lead_id}</a>}
                {/* #627: un envío aceptado con nota es uno que entró sin mapeo: aviso, no error. */}
                {d.error_message && <span className={`${d.result === 'accepted' ? 'text-warning' : 'text-destructive'} truncate`} title={d.error_message}>· {d.error_message}</span>}
              </div>
            ))}
          </div>
        )}
      </Seccion>
    </Pantalla>
  );
}
