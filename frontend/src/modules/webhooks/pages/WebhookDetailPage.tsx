import { apiPublicUrl } from '@/shared/lib/direccionesPublicas';
import { useEffect, useState, useCallback, lazy, Suspense } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft, Copy, FloppyDisk, Power, Users, GraduationCap, Trash,
} from '@phosphor-icons/react';
import type { Icon as PhosphorIcon } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { toast } from '@/shared/hooks/useToast';
import PasoAPaso, { Ruta } from '@/shared/components/ui/PasoAPaso';
import ListenModePanel from '../components/ListenModePanel';
import PayloadMapper from '../components/PayloadMapper';
import EventsHistory from '../components/EventsHistory';
import type { Webhook, WebhookDestination, WebhookFieldMapping } from '../lib/types';

const ConfirmDialog = lazy(() => import('@/shared/components/ui/ConfirmDialog'));

interface DestinationOption {
  v: WebhookDestination;
  label: string;
  Icon: PhosphorIcon;
  desc: string;
}

const DESTINATIONS: ReadonlyArray<DestinationOption> = [
  { v: 'lead', label: 'Lead / Prospecto', Icon: Users, desc: 'Crea un lead en el embudo (round-robin de gestores)' },
  { v: 'matricula', label: 'Solicitud de admisión', Icon: GraduationCap, desc: 'Crea una solicitud de admisión en estado pendiente' },
];

type WebhookDetail = Webhook & { awaiting_sample?: boolean };

export default function WebhookDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [webhook, setWebhook] = useState<WebhookDetail | null>(null);
  const [mapping, setMapping] = useState<WebhookFieldMapping>({});
  const [samplePayload, setSamplePayload] = useState<Record<string, unknown> | null>(null);
  const [listening, setListening] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await client.get(`/forms/${id}`);
      if (res.success && res.data) {
        const w = res.data as WebhookDetail;
        if (w.kind !== 'webhook') {
          toast({ title: 'No es un webhook', variant: 'destructive' });
          navigate('/conexion/webhooks/prospectos', { replace: true });
          return;
        }
        setWebhook(w);
        setMapping(w.field_mapping || {});
        setSamplePayload((w.sample_payload as Record<string, unknown>) || null);
        setListening(w.awaiting_sample || false);
        setDirty(false);
      }
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [id, navigate]);

  useEffect(() => { load(); }, [load]);

  function patch(changes: Partial<WebhookDetail>): void {
    setWebhook((w) => (w ? { ...w, ...changes } : w));
    setDirty(true);
  }

  function patchMapping(next: WebhookFieldMapping): void {
    setMapping(next);
    setDirty(true);
  }

  async function save(): Promise<void> {
    if (!webhook) return;
    setSaving(true);
    try {
      const res = await client.patch(`/forms/${id}`, {
        nombre: webhook.nombre,
        destination: webhook.destination,
        field_mapping: mapping,
        active: webhook.active,
      });
      if (res.success) {
        toast({ title: 'Cambios guardados' });
        setDirty(false);
        load();
      }
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(): Promise<void> {
    if (!webhook) return;
    try {
      await client.patch(`/forms/${id}`, { active: !webhook.active });
      toast({ title: webhook.active ? 'Apagado' : 'Encendido' });
      load();
    } catch (err: any) { toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' }); }
  }

  function remove() {
    setConfirmDelete(true);
  }

  async function doRemove(): Promise<void> {
    setConfirmDelete(false);
    try {
      await client.delete(`/forms/${id}`);
      toast({ title: 'Eliminado' });
      navigate('/conexion/webhooks/prospectos');
    } catch (err: any) { toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' }); }
  }

  async function copy(text: string): Promise<void> {
    // Intentar Clipboard API (solo HTTPS o localhost)
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        toast({ title: 'Copiado al portapapeles' });
        return;
      } catch { /* fallback abajo */ }
    }
    // Fallback HTTP: textarea + execCommand (deprecado pero funciona en todos lados)
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    ta.style.pointerEvents = 'none';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    document.body.removeChild(ta);
    toast({
      title: ok ? 'Copiado al portapapeles' : 'No se pudo copiar',
      description: ok ? undefined : 'Selecciona el texto manualmente con Ctrl+C',
      variant: ok ? undefined : 'destructive',
    });
  }

  if (loading) {
    return (
      <Pantalla>
        <PageHeader title="Webhook" subtitle="Cargando…" />
      </Pantalla>
    );
  }

  if (!webhook) {
    return (
      <Pantalla>
        <PageHeader title="Webhook no encontrado" />
        <p className="px-4 py-5 lg:px-6"><Link to="/conexion/webhooks/prospectos" className="text-sm text-primary hover:underline">← Volver a webhooks</Link></p>
      </Pantalla>
    );
  }

  const apiBase = apiPublicUrl('');
  const url = webhook.embed_id
    ? `${apiBase}/forms/webhook/${webhook.embed_id}`
    : null;
  const mailhookUrl = webhook.embed_id
    ? `${apiBase}/forms/mailhook/${webhook.embed_id}`
    : null;
  const curlExample = url
    ? `curl -X POST '${url}' \\\n  -H 'Content-Type: application/json' \\\n  -d '${JSON.stringify({ nombre: 'Juan', email: 'juan@ejemplo.com' })}'`
    : '';

  return (
    <Pantalla>
      <PageHeader
        title={webhook.nombre}
        // `submissions_count` solo sube cuando el aviso se procesa bien (crea el
        // prospecto o la matrícula, se apunta como reenvío o se salta por
        // duplicado): los que fallan no cuentan. «Recibidos» hacía creer que no
        // había llegado nada aunque el historial tuviera avisos.
        subtitle={`${webhook.submissions_count || 0} procesados con éxito · ${webhook.embed_id}`}
        actions={
          <div className="flex items-center gap-2">
            <Link
              to="/conexion/webhooks/prospectos"
              aria-label="Volver"
              className="flex items-center gap-1 h-8 px-2.5 rounded-[7px] text-[13px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            >
              <ArrowLeft size={14} /> <span className="hidden sm:inline">Volver</span>
            </Link>
            <button
              onClick={toggleActive}
              aria-label={webhook.active ? 'Apagar' : 'Encender'}
              className={`flex items-center gap-1 h-8 px-3 rounded-full text-[13px] font-medium ${
                webhook.active
                  ? 'bg-success-soft text-success-soft-foreground'
                  : 'bg-muted text-muted-foreground'
              }`}
            >
              <Power size={14} /> {webhook.active ? 'Encendido' : 'Apagado'}
            </button>
            <button
              onClick={save}
              disabled={!dirty || saving}
              aria-label="Guardar"
              className="flex items-center gap-1 h-8 px-3 rounded-[7px] bg-primary text-primary-foreground text-[13px] font-medium disabled:opacity-50"
            >
              <FloppyDisk size={14} /> <span className="hidden sm:inline">{saving ? 'Guardando...' : 'Guardar'}</span>
            </button>
          </div>
        }
      />

      <div className="border-b border-border bg-card px-4 py-5 lg:px-6">
      <PasoAPaso
        id="webhook-prospectos"
        abiertoAlEmpezar={!webhook.submissions_count}
        que={<>Una dirección propia a la que un sistema externo (Elementor, Make, Zapier, una web a medida…) manda un POST con los datos de un prospecto o de una solicitud de admisión. No pide cabecera ni clave aparte: la propia dirección, con su <code>{webhook.embed_id}</code>, es lo que la hace difícil de adivinar.</>}
        pasos={[
          <>Ponle un <Ruta>Nombre interno</Ruta> para reconocerlo y elige en <Ruta>¿Dónde van los datos?</Ruta> si crea un <Ruta>Lead / Prospecto</Ruta> o una <Ruta>Solicitud de admisión</Ruta>.</>,
          <>Copia el <Ruta>Endpoint del webhook</Ruta> de abajo y pégalo en el formulario externo (en Elementor, <Ruta>Form › Acciones › Webhook</Ruta>; en Make, un módulo <Ruta>HTTP › Make a request</Ruta> con <code>POST</code> y <code>Content-Type: application/json</code>).</>,
          <>Pulsa <Ruta>Esperar payload</Ruta> y manda un envío de prueba desde el formulario externo: en unos segundos aparece el JSON recibido.</>,
          <>En <Ruta>Mapeo del payload</Ruta>, haz clic en cada campo del JSON para decir a qué dato del CRM corresponde (nombre, email, teléfono…) y pulsa <Ruta>Guardar</Ruta>.</>,
        ]}
        alGuardar={<>El mapeo se aplica a partir de ese momento a los envíos que lleguen; los que ya habían entrado no se vuelven a procesar. El botón <Ruta>Encendido / Apagado</Ruta> apaga el webhook sin borrarlo.</>}
        comprobar={<>Manda otro envío de prueba: debe salir en el historial de abajo con el prospecto o la solicitud creada, y el contador de «procesados con éxito» sube. Si no sube, revisa el mapeo o si el formulario externo está mandando el <code>Content-Type</code> correcto.</>}
      />
      </div>

      <section className="border-b border-border bg-card px-4 py-5 lg:px-6 space-y-3">
        <h3 className="text-sm font-semibold">Datos básicos</h3>
        <label className="block">
          <span className="text-xs font-medium text-muted-foreground">Nombre interno</span>
          <input
            value={webhook.nombre}
            onChange={(e) => patch({ nombre: e.target.value })}
            className="mt-1 w-full max-w-xl h-9 px-3 rounded-[7px] border border-border bg-card text-sm"
          />
        </label>

        <div>
          <p className="text-xs font-medium text-muted-foreground mb-2">¿Dónde van los datos?</p>
          <div className="grid max-w-3xl gap-1 sm:grid-cols-2">
            {DESTINATIONS.map((d) => {
              const sel = (webhook.destination || 'lead') === d.v;
              return (
                <button
                  key={d.v}
                  type="button"
                  aria-pressed={sel}
                  onClick={() => patch({ destination: d.v })}
                  className={`flex items-start gap-2 p-3 rounded-[7px] text-left ${
                    sel ? 'bg-muted' : 'hover:bg-muted/40'
                  }`}
                >
                  <d.Icon size={18} weight={sel ? 'fill' : 'regular'} className={sel ? 'text-foreground' : 'text-muted-foreground'} />
                  <div>
                    <p className="text-sm font-medium">{d.label}</p>
                    <p className="text-[11px] text-muted-foreground">{d.desc}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {url && (
        <section className="border-b border-border bg-card px-4 py-5 lg:px-6 space-y-3">
          <h3 className="text-sm font-semibold">Endpoint del webhook (JSON)</h3>
          <div className="flex gap-2">
            <code className="flex-1 p-2.5 bg-muted/40 rounded text-xs overflow-x-auto break-all">{url}</code>
            <button onClick={() => copy(url)} className="h-8 w-8 inline-flex items-center justify-center rounded-[7px] text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Copiar URL">
              <Copy size={14} />
            </button>
          </div>
          <p className="text-xs text-muted-foreground">
            Método: <strong>POST</strong> · Content-Type: <strong>application/json</strong> · Para Elementor → Form → Webhook, Make/Zapier, código custom, etc.
          </p>
          <details className="text-xs">
            <summary className="cursor-pointer font-medium text-muted-foreground">Ejemplo curl</summary>
            <div className="mt-2 flex gap-2">
              <pre className="flex-1 p-2.5 bg-muted/40 rounded overflow-x-auto whitespace-pre text-[11px]">{curlExample}</pre>
              <button onClick={() => copy(curlExample)} className="h-8 w-8 inline-flex items-center justify-center rounded-[7px] text-muted-foreground hover:bg-muted hover:text-foreground self-start" aria-label="Copiar curl">
                <Copy size={14} />
              </button>
            </div>
          </details>
        </section>
      )}

      {mailhookUrl && (
        <section className="border-b border-border bg-card px-4 py-5 lg:px-6 space-y-3">
          <h3 className="text-sm font-semibold flex items-center gap-2">
            Endpoint del mailhook (email entrante)
          </h3>
          <div className="flex gap-2">
            <code className="flex-1 p-2.5 bg-muted/40 rounded text-xs overflow-x-auto break-all">{mailhookUrl}</code>
            <button onClick={() => copy(mailhookUrl)} className="h-8 w-8 inline-flex items-center justify-center rounded-[7px] text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Copiar URL mailhook">
              <Copy size={14} />
            </button>
          </div>
          <p className="text-xs text-muted-foreground">
            Para cuando el formulario solo envía <strong>email</strong> (Elementor sin webhook, Contact Form 7, WPForms…).
            Conecta este URL a un servicio de email-to-webhook que reenvíe los emails recibidos como JSON.
          </p>
          <details className="text-xs">
            <summary className="cursor-pointer font-medium text-muted-foreground">Cómo configurarlo (3 opciones)</summary>
            <div className="mt-3 space-y-3 pl-2">
              <div>
                <p className="font-medium text-foreground">A) Cloudflare Email Routing (gratis)</p>
                <ol className="list-decimal pl-5 mt-1 space-y-1 text-muted-foreground">
                  <li>En Cloudflare → tu dominio → Email Routing → Routes</li>
                  <li>Crea una dirección: <code className="bg-muted/40 px-1 rounded break-all">leads-{webhook.embed_id?.slice(4, 12)}@tudominio.com</code></li>
                  <li>Acción: <strong>Send to a Worker</strong>. Worker hace <code className="bg-muted/40 px-1 rounded break-all">fetch(POST a este URL con el email parseado como JSON)</code></li>
                  <li>En Elementor configuras el form para enviar al email creado arriba</li>
                </ol>
              </div>
              <div>
                <p className="font-medium text-foreground">B) Brevo Inbound Webhook</p>
                <ol className="list-decimal pl-5 mt-1 space-y-1 text-muted-foreground">
                  <li>Brevo Dashboard → Transactional → Settings → Inbound Parsing</li>
                  <li>Webhook URL: <code className="bg-muted/40 px-1 rounded break-all">{mailhookUrl}</code></li>
                  <li>Configura tu MX record para apuntar al subdominio que te da Brevo</li>
                </ol>
              </div>
              <div>
                <p className="font-medium text-foreground">C) Mailgun Routes</p>
                <ol className="list-decimal pl-5 mt-1 space-y-1 text-muted-foreground">
                  <li>Mailgun → Routes → Create Route</li>
                  <li>Action: <code className="bg-muted/40 px-1 rounded break-all">forward("{mailhookUrl}")</code></li>
                  <li>Apunta tu MX al subdominio Mailgun</li>
                </ol>
              </div>
              <p className="text-[11px] italic text-muted-foreground">
                El sistema detecta automáticamente el formato (Cloudflare/Brevo/Mailgun/SendGrid) y extrae los campos del email
                (Nombre, Email, Teléfono, Mensaje…) sin importar si el email viene como tabla HTML (Elementor) o texto plano (CF7).
              </p>
            </div>
          </details>
        </section>
      )}

      <section className="border-b border-border bg-card px-4 py-5 lg:px-6 space-y-3">
        <h3 className="text-sm font-semibold">Escuchar un envío de prueba</h3>
        <ListenModePanel
          webhookId={webhook.id}
          listening={listening}
          onListeningChange={setListening}
          onPayloadCaptured={(payload) => { setSamplePayload(payload); }}
        />
      </section>

      {samplePayload && (
        <section className="border-b border-border bg-card px-4 py-5 lg:px-6 space-y-3">
          <h3 className="text-sm font-semibold">Mapeo del payload</h3>
          <PayloadMapper
            payload={samplePayload}
            mapping={mapping}
            destination={webhook.destination || 'lead'}
            onChange={patchMapping}
          />
          <p className="text-xs text-muted-foreground">
            Los cambios en el mapeo no se guardan automáticamente — pulsa «Guardar».
          </p>
        </section>
      )}

      <div className="border-b border-border bg-card px-4 py-5 lg:px-6">
        <EventsHistory webhookId={webhook.id} />
      </div>

      <section className="flex justify-end px-4 py-4 lg:px-6">
        <button
          onClick={remove}
          className="flex items-center gap-1 h-8 px-2.5 rounded-[7px] text-[13px] font-medium text-destructive hover:bg-destructive-soft transition-colors"
        >
          <Trash size={13} /> Eliminar webhook
        </button>
      </section>

      <Suspense fallback={null}>
        <ConfirmDialog
          open={confirmDelete}
          title="Eliminar webhook"
          message={`¿Eliminar "${webhook?.nombre}"? Esta acción no se puede deshacer.`}
          confirmLabel="Eliminar"
          tone="destructive"
          onConfirm={doRemove}
          onCancel={() => setConfirmDelete(false)}
        />
      </Suspense>
    </Pantalla>
  );
}
