import { apiPublicUrl } from '@/shared/lib/direccionesPublicas';
import { useEffect, useState, useCallback, lazy, Suspense } from 'react';
import client from '@/shared/api/client';
import EmptyState from '@/shared/components/ui/EmptyState';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import { Button } from '@/shared/components/ui/button';
import { Badge } from '@/shared/components/ui/badge';
import Casilla from '@/shared/components/ui/Casilla';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import { PlugsConnected, Plus, Copy, Trash, X } from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import PromptDialog from '@/shared/components/ui/PromptDialog';
import { copyToClipboard } from '@/shared/lib/clipboard';

const ConfirmDialog = lazy(() => import('@/shared/components/ui/ConfirmDialog'));

interface WebhookToken {
  id: number;
  token: string;
  notas?: string;
  active: boolean;
  uses_count?: number;
  last_used_at?: string;
  field_mapping?: Record<string, string>;
  sample_payload?: any;
  aviso_emails?: string[];
}

interface Project {
  id: number;
}

// A qué dato del CRM se puede mapear cada campo del formulario de admisión (#198,
// contrato de Diego del 01/10). Las claves son las del servidor (admision.service.js):
// si el formulario ya manda estos nombres, no hace falta mapear nada.
const MATRICULA_TARGETS = [
  { key: 'nombre', label: 'Nombre' },
  // Casi todos los formularios mandan los apellidos aparte (#714): se añaden al nombre.
  { key: 'apellidos', label: 'Apellidos' },
  { key: 'email', label: 'Email' },
  { key: 'telefono', label: 'Teléfono' },
  { key: 'documento_tipo', label: 'Tipo de documento' },
  { key: 'dni', label: 'DNI / Nº de documento' },
  { key: 'fecha_nacimiento', label: 'Fecha de nacimiento' },
  { key: 'direccion', label: 'Dirección' },
  // La ciudad y el código postal solo van a los datos fiscales de la ficha (13/11/2026).
  { key: 'ciudad', label: 'Ciudad' },
  { key: 'codigo_postal', label: 'Código postal' },
  { key: 'pais', label: 'País' },
  { key: 'estudios', label: 'Estudios' },
  { key: 'curso_solicitado', label: 'Curso solicitado' },
  { key: 'titulo', label: 'Título / Programa' },
  { key: 'notas', label: 'Notas / Comentarios' },
  // Los documentos: archivo, URL o imagen en texto (data:image/…;base64).
  { key: 'dni_frente', label: 'DNI · delante (archivo)' },
  { key: 'dni_dorso', label: 'DNI · detrás (archivo)' },
  { key: 'foto', label: 'Foto (archivo)' },
  { key: 'titulo_doc', label: 'Título (archivo)' },
  { key: 'firma', label: 'Firma (archivo)' },
  { key: 'contrato', label: 'Contrato (archivo)' },
];

const CAMPO = 'h-9 w-full rounded-md border border-border bg-card px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export default function WebhooksTab({ project }: { project: Project | null | undefined }) {
  const [tokens, setTokens] = useState<WebhookToken[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<WebhookToken | null>(null);
  const [pendingDelete, setPendingDelete] = useState<WebhookToken | null>(null);

  const load = useCallback(async () => {
    if (!project?.id) return;
    setLoading(true);
    try {
      const res = await client.get(`/webhook-tokens?projectId=${project.id}&kind=matriculas`);
      if (res.success) setTokens(res.data);
    } catch (err: any) {
      toast({ title: 'Error cargando webhooks de admisión', description: err?.data?.error || err.message, variant: 'destructive' });
    } finally { setLoading(false); }
  }, [project?.id]);

  useEffect(() => { load(); }, [load]);

  async function handleCreate(data: Partial<WebhookToken>) {
    if (!project?.id) return;
    try {
      await client.post('/webhook-tokens', { project_id: project.id, kind: 'matriculas', ...data });
      toast({ title: 'Webhook creado' });
      setCreating(false);
      load();
    } catch (err: any) { toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' }); }
  }
  async function handleUpdate(t: WebhookToken, data: Partial<WebhookToken>) {
    try {
      await client.patch(`/webhook-tokens/${t.id}`, data);
      toast({ title: 'Guardado' });
      setEditing(null);
      load();
    } catch (err: any) { toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' }); }
  }
  function handleDelete(t: WebhookToken) { setPendingDelete(t); }
  async function doDelete() {
    if (!pendingDelete) return;
    try { await client.delete(`/webhook-tokens/${pendingDelete.id}`); load(); }
    catch (err: any) { toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' }); }
    finally { setPendingDelete(null); }
  }

  return (
    // Rediseño #1441: de borde a borde, una fila por webhook y un solo botón azul.
    <div>
      <div className="flex items-center justify-between gap-3 border-b border-border bg-card px-4 py-2.5 lg:px-6">
        <p className="min-w-0 text-xs text-muted-foreground">Lo que llega del formulario entra en el listado como «Solicitud admisión», sin repetir DNI ni correo.</p>
        <Button onClick={() => setCreating(true)} aria-label="Nuevo webhook" className="shrink-0">
          <Plus size={16} aria-hidden="true" /> <span className="hidden sm:inline">Nuevo webhook</span>
        </Button>
      </div>

      {loading ? <SkeletonTable rows={3} columns={3} /> : tokens.length === 0 ? (
        <EmptyState icon={PlugsConnected} title="Sin webhooks" description="Crea uno para recibir solicitudes desde tu formulario de admisión externo" />
      ) : (
        <ul>
          {tokens.map(t => <WebhookCard key={t.id} token={t} onEdit={() => setEditing(t)} onDelete={() => handleDelete(t)} />)}
        </ul>
      )}

      {(creating || editing) && (
        <WebhookEditor token={editing} onSave={editing ? (d => handleUpdate(editing, d)) : handleCreate} onClose={() => { setCreating(false); setEditing(null); }} />
      )}
      <Suspense fallback={null}>
        <ConfirmDialog
          open={pendingDelete !== null}
          title="¿Eliminar webhook?"
          message="Las solicitudes pendientes no se borrarán, pero el webhook dejará de aceptar nuevas."
          confirmLabel="Eliminar"
          tone="destructive"
          onConfirm={doDelete}
          onCancel={() => setPendingDelete(null)}
        />
      </Suspense>
    </div>
  );
}

/** La dirección del webhook con su botón de copiar: en la fila y en el editor. */
function DireccionDelWebhook({ url, etiqueta }: { url: string; etiqueta: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <code className="min-w-0 flex-1 break-all rounded-md bg-muted px-2.5 py-1.5 text-xs">{url}</code>
      <Button
        type="button" variant="outline" size="icon" className="shrink-0"
        onClick={async () => { const ok = await copyToClipboard(url); toast({ title: ok ? 'Copiado' : 'Usa Ctrl+C', variant: ok ? undefined : 'destructive' }); }}
        aria-label={etiqueta} title={etiqueta}
      >
        <Copy size={16} />
      </Button>
    </div>
  );
}

function WebhookCard({ token, onEdit, onDelete }: { token: WebhookToken; onEdit: () => void; onDelete: () => void }) {
  const url = apiPublicUrl(`/webhook-tokens/receive/${token.token}`);
  const usos = token.uses_count || 0;
  const mapeo = Object.entries(token.field_mapping || {});
  return (
    <li className="space-y-2 border-b border-border bg-card px-4 py-3 lg:px-6">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-medium">{token.notas || 'Webhook admisión'}</h3>
            {!token.active && <Badge variant="secondary">Inactivo</Badge>}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">{usos} {usos === 1 ? 'uso' : 'usos'} · {token.last_used_at ? `Último: ${new Date(token.last_used_at).toLocaleString('es-ES')}` : 'Sin usar todavía'}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button variant="outline" onClick={onEdit}>Editar</Button>
          <Button variant="ghost" size="icon" onClick={onDelete} aria-label="Eliminar webhook" title="Eliminar webhook"
            className="hover:bg-destructive-soft hover:text-destructive">
            <Trash size={16} />
          </Button>
        </div>
      </div>
      <DireccionDelWebhook url={url} etiqueta="Copiar URL del webhook" />
      <p className="text-xs text-muted-foreground">
        {(token.aviso_emails || []).length > 0
          ? <>Avisa por correo, sin datos, a <span className="font-medium text-foreground">{(token.aviso_emails || []).join(', ')}</span></>
          : 'No avisa a nadie por correo'}
      </p>
      {mapeo.length > 0 && (
        <details className="text-xs">
          <summary className="w-fit cursor-pointer text-muted-foreground hover:text-foreground">{mapeo.length === 1 ? '1 campo mapeado' : `${mapeo.length} campos mapeados`}</summary>
          <dl className="mt-1.5 grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
            {mapeo.map(([campo, ruta]) => (
              <div key={campo} className="flex min-w-0 gap-2">
                <dt className="shrink-0 text-muted-foreground">{MATRICULA_TARGETS.find((t) => t.key === campo)?.label || campo}</dt>
                <dd className="min-w-0 truncate font-mono" title={String(ruta)}>{String(ruta)}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
    </li>
  );
}

interface EditorProps {
  token: WebhookToken | null;
  onSave: (data: Partial<WebhookToken>) => void;
  onClose: () => void;
}

function WebhookEditor({ token, onSave, onClose }: EditorProps) {
  const [notas, setNotas] = useState<string>(token?.notas || '');
  const [active, setActive] = useState<boolean>(token ? token.active : true);
  const [mapping, setMapping] = useState<Record<string, string>>(token?.field_mapping || {});
  const [avisos, setAvisos] = useState<string>((token?.aviso_emails || []).join(', '));
  const [samplePayload, setSamplePayload] = useState<any>(token?.sample_payload || null);
  const [listening, setListening] = useState(false);
  const [mapPath, setMapPath] = useState<string | null>(null);
  const pollRef = useState<{ current: ReturnType<typeof setInterval> | null }>({ current: null })[0];

  async function startListening() {
    if (!token?.id) {
      toast({ title: 'Guarda primero el webhook para iniciar la escucha', variant: 'destructive' });
      return;
    }
    try {
      await client.post(`/webhook-tokens/${token.id}/listen`);
      setListening(true);
      pollRef.current = setInterval(async () => {
        try {
          const r = await client.get(`/webhook-tokens/${token.id}/status`);
          if (r.success && r.data.sample_payload) {
            setSamplePayload(r.data.sample_payload);
            setListening(false);
            if (pollRef.current) clearInterval(pollRef.current);
            toast({ title: 'Envío recibido', description: 'Pulsa cada campo para mapearlo.' });
          }
        } catch {}
      }, 2000);
    } catch (err: any) { toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' }); }
  }

  async function stopListening() {
    if (token?.id) await client.post(`/webhook-tokens/${token.id}/listen/stop`);
    if (pollRef.current) clearInterval(pollRef.current);
    setListening(false);
  }

  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, [pollRef]);

  function save() {
    const aviso_emails = avisos.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
    const mal = aviso_emails.find((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
    if (mal) { toast({ title: 'Revisa los correos del aviso', description: `«${mal}» no es un correo.`, variant: 'destructive' }); return; }
    if (aviso_emails.length > 10) { toast({ title: 'Como mucho 10 correos en el aviso', variant: 'destructive' }); return; }
    onSave({ notas, active, field_mapping: mapping, aviso_emails });
  }

  const url = token?.token ? apiPublicUrl(`/webhook-tokens/receive/${token.token}`) : null;

  return (
    <>
      <Dialogo
        open
        onClose={onClose}
        titulo={`${token ? 'Editar' : 'Nuevo'} webhook de admisión`}
        ancho="4xl"
        accion={{ texto: 'Guardar', onClick: save }}
        cuerpoClassName="text-sm"
      >
        <Field label="Nombre" htmlFor="webhook-nombre">
          <input id="webhook-nombre" value={notas} onChange={e => setNotas(e.target.value)} placeholder="Formulario de admisión de la web" className={CAMPO} />
        </Field>

        {/* El aviso sin datos (#714): la solicitud se queda en el CRM y el correo solo avisa. */}
        <Field label="Avisar por correo a" htmlFor="webhook-aviso-emails"
          hint="El correo solo dice que ha llegado una solicitud, sin nombre, DNI ni adjuntos. Separa varios con comas; vacío, no avisa a nadie.">
          <input id="webhook-aviso-emails" value={avisos} onChange={e => setAvisos(e.target.value)} placeholder="admisiones@tucampus.com, otra@tucampus.com" className={CAMPO} />
        </Field>

        {url && (
          <div>
            <p className="mb-1.5 text-xs text-muted-foreground">URL del webhook</p>
            <DireccionDelWebhook url={url} etiqueta="Copiar URL" />
          </div>
        )}

        {token?.id && (
          <section aria-label="Capturar los campos" className="border-t border-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <div className="min-w-0 flex-[1_1_16rem]">
                <h3 className="text-sm font-semibold">Capturar los campos</h3>
                <p className={`mt-0.5 text-xs ${listening ? 'text-warning-soft-foreground' : 'text-muted-foreground'}`} role="status">
                  {listening ? 'Escuchando: manda ahora un envío de prueba a la URL.' : 'Manda un envío de prueba a la URL y sus campos saldrán aquí para mapearlos con un clic.'}
                </p>
              </div>
              <Button type="button" variant="outline" onClick={listening ? stopListening : startListening}>
                {listening ? 'Dejar de escuchar' : 'Esperar envío'}
              </Button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Los documentos pueden llegar como archivo, enlace o imagen en texto: JPG, PNG, WEBP o PDF, hasta 10 MB cada uno
              y 19 MB en total (los enlaces no cuentan). La firma se guarda con el fondo transparente.
            </p>
          </section>
        )}

        {samplePayload && (
          <section aria-label="Mapeo de campos" className="border-t border-border pt-4">
            <h3 className="mb-2 text-sm font-semibold">Mapeo de campos</h3>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="min-w-0">
                <p className="mb-1.5 text-xs text-muted-foreground">Lo que ha llegado: pulsa un campo para mapearlo</p>
                <div className="max-h-80 overflow-auto rounded-md bg-muted/50 p-3">
                  <PayloadTree obj={samplePayload} path="" onSelect={(path) => setMapPath(path)} mapping={mapping} />
                </div>
              </div>
              <div className="min-w-0">
                <p className="mb-1.5 text-xs text-muted-foreground">Campos del CRM</p>
                <ul className="max-h-80 divide-y divide-border overflow-y-auto">
                  {MATRICULA_TARGETS.map(t => (
                    <li key={t.key} className="flex min-h-8 items-center gap-2 text-xs">
                      <span className="w-40 shrink-0">{t.label}</span>
                      {mapping[t.key]
                        ? <code className="min-w-0 flex-1 truncate" title={mapping[t.key]}>{mapping[t.key]}</code>
                        : <span className="flex-1 text-muted-foreground">Sin mapear</span>}
                      {mapping[t.key] && (
                        <button
                          type="button"
                          onClick={() => { const m = { ...mapping }; delete m[t.key]; setMapping(m); }}
                          aria-label={`Quitar el mapeo de ${t.label}`}
                          className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-destructive-soft hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        )}

        {!samplePayload && (
          <Field label="Mapeo a mano (opcional)" htmlFor="webhook-mapeo" hint="En JSON, si no quieres capturar un envío de prueba.">
            <textarea id="webhook-mapeo" defaultValue={JSON.stringify(mapping, null, 2)} onBlur={e => { try { setMapping(JSON.parse(e.target.value || '{}')); } catch {} }} rows={5} className={`${CAMPO} h-auto py-2 font-mono text-xs`} />
          </Field>
        )}

        <Casilla marcada={active} onCambiar={setActive} etiqueta="Activo" />
      </Dialogo>
      <PromptDialog
        open={!!mapPath}
        title="Mapear campo"
        message={mapPath ? <>¿A qué campo del CRM va <code className="font-mono text-foreground">{mapPath}</code>?</> : null}
        options={MATRICULA_TARGETS.map(t => ({ value: t.key, label: t.label }))}
        confirmLabel="Mapear"
        onConfirm={(target: string) => {
          if (target && MATRICULA_TARGETS.find(t => t.key === target)) {
            setMapping({ ...mapping, [target]: mapPath as string });
          }
          setMapPath(null);
        }}
        onCancel={() => setMapPath(null)}
      />
    </>
  );
}

interface PayloadTreeProps {
  obj: any;
  path: string;
  onSelect: (path: string) => void;
  mapping: Record<string, string>;
}

function PayloadTree({ obj, path, onSelect, mapping }: PayloadTreeProps) {
  if (obj === null || obj === undefined) return <span className="text-muted-foreground italic">null</span>;
  // Un archivo del envío (#198): el servidor lo marca como { __archivo, nombre, tamano }.
  // Se mapea entero, con un clic, como cualquier otro campo.
  if (typeof obj === 'object' && !Array.isArray(obj) && obj.__archivo) {
    const usedAs = Object.entries(mapping || {}).find(([, v]) => v === path)?.[0];
    return (
      <button
        onClick={() => onSelect(path)}
        className={`text-left px-1.5 py-0.5 rounded text-[11px] font-mono hover:bg-primary/10 focus:outline-none focus:ring-2 focus:ring-primary/40 ${usedAs ? 'bg-success-soft text-success-soft-foreground' : ''}`}
        title={usedAs ? `Mapeado a: ${usedAs}` : 'Pulsa para mapearlo'}
      >
        Archivo{obj.nombre ? `: ${String(obj.nombre).slice(0, 60)}` : ''}{usedAs && ` ← ${usedAs}`}
      </button>
    );
  }
  if (typeof obj !== 'object') {
    const usedAs = Object.entries(mapping || {}).find(([, v]) => v === path)?.[0];
    return (
      <button
        onClick={() => onSelect(path)}
        className={`text-left px-1.5 py-0.5 rounded text-[11px] font-mono hover:bg-primary/10 focus:outline-none focus:ring-2 focus:ring-primary/40 ${usedAs ? 'bg-success-soft text-success-soft-foreground' : ''}`}
        title={usedAs ? `Mapeado a: ${usedAs}` : 'Pulsa para mapearlo'}
      >
        {String(obj).slice(0, 80)}{usedAs && ` ← ${usedAs}`}
      </button>
    );
  }
  if (Array.isArray(obj)) {
    return (
      <ul className="ml-3 space-y-0.5">
        {obj.slice(0, 5).map((v, i) => (
          <li key={i} className="text-xs">
            <span className="text-muted-foreground">[{i}]:</span> <PayloadTree obj={v} path={`${path}.${i}`.replace(/^\./, '')} onSelect={onSelect} mapping={mapping} />
          </li>
        ))}
        {obj.length > 5 && <li className="text-xs text-muted-foreground italic">... +{obj.length - 5} más</li>}
      </ul>
    );
  }
  return (
    <ul className="space-y-0.5">
      {Object.entries(obj).map(([k, v]) => {
        const childPath = path ? `${path}.${k}` : k;
        return (
          <li key={k} className="text-xs">
            <span className="font-medium text-foreground">{k}:</span> <PayloadTree obj={v} path={childPath} onSelect={onSelect} mapping={mapping} />
          </li>
        );
      })}
    </ul>
  );
}
