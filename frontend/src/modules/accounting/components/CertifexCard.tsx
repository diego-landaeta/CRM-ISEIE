import { useCallback, useEffect, useState } from 'react';
import {
  Certificate, CheckCircle, WarningCircle, Copy, FloppyDisk, PlugsConnected, Trash, Question, Key, Eye, EyeSlash,
} from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import usePermission from '@/shared/hooks/usePermission';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import { apiPublicUrl } from '@/shared/lib/direccionesPublicas';
import { useCertifexPanel } from '@/shared/lib/certifexPanel';
import {
  certifexApi, errorDe, URL_VALIDA, CLAVE_VALIDA, SECRETO_VALIDO,
  type EstadoCertifex, type PruebaCertifex,
} from '../api/certifex.api';

/*
  CERTIFEX EN INTEGRACIONES (CRM#1206).

  De todo el CRM, no de un campus: la clave del CRM ve los diplomas de todos.
  Va fuera de las tarjetas del campus elegido, como Monitask, y solo a quien
  tiene `integrations.certifex` (de serie, el superadmin).

  Antes se conectaba con CERTIFEX_API_URL, CERTIFEX_CRM_CLAVE y
  CERTIFEX_WEBHOOK_SECRETO en el `.env` del servidor. Ahora se pone aquí; el
  `.env` queda de reserva y la tarjeta dice de dónde sale lo que se usa.

  La clave no se vuelve a enseñar (solo sus cuatro últimos caracteres). El
  secreto de los avisos se ve UNA vez, al generarlo, para pasárselo a Certifex.
*/

const TIPO_AVISO: Record<string, string> = {
  consulta: 'una consulta de la web',
  solicitud: 'una solicitud de diploma',
  terminado: 'un «ha terminado la formación»',
};

function fecha(d: string | null | undefined): string {
  if (!d) return 'Nunca';
  return new Date(d).toLocaleString('es-ES', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

async function copiar(texto: string, que: string) {
  try {
    await navigator.clipboard.writeText(texto);
    toast({ title: `${que} copiado` });
  } catch {
    toast({ title: 'No se ha podido copiar', description: 'Selecciónalo y cópialo a mano.', variant: 'destructive' });
  }
}

const ORIGEN: Record<string, string> = {
  pantalla: 'puesta en esta pantalla',
  servidor: 'del servidor (.env), de reserva',
};

export default function CertifexCard() {
  const { can } = usePermission();
  const panel = useCertifexPanel();
  const puede = panel && can('integrations.certifex');
  const [data, setData] = useState<EstadoCertifex | null>(null);
  const [url, setUrl] = useState('');
  const [publico, setPublico] = useState('');
  const [clave, setClave] = useState('');
  const [verClave, setVerClave] = useState(false);
  const [secretoPegado, setSecretoPegado] = useState('');
  const [pegarSecreto, setPegarSecreto] = useState(false);
  const [secretoNuevo, setSecretoNuevo] = useState<string | null>(null);
  const [resultado, setResultado] = useState<PruebaCertifex | null>(null);
  const [verPasos, setVerPasos] = useState<boolean | null>(null);
  const [ocupado, setOcupado] = useState<null | 'guardar' | 'probar' | 'secreto' | 'quitar'>(null);
  const [confirmar, setConfirmar] = useState<null | 'quitar' | 'rotar'>(null);

  const aplicar = useCallback((d: EstadoCertifex) => {
    setData(d);
    setUrl(d.guardada.url || d.url || '');
    setPublico(d.guardada.publico_url || '');
  }, []);

  useEffect(() => {
    if (!puede) return;
    certifexApi.estado()
      .then((r) => { if (r?.data && typeof r.data === 'object') aplicar(r.data); })
      .catch(() => setData(null)); // sin permiso o apagado: la tarjeta no sale
  }, [puede, aplicar]);

  if (!puede || !data) return null;

  const urlLimpia = url.trim();
  const errorUrl = urlLimpia && !URL_VALIDA.test(urlLimpia)
    ? 'Pon solo la dirección principal, con https:// delante y sin nada detrás (por ejemplo, https://certifex.tech).' : null;
  const errorPublico = publico.trim() && !URL_VALIDA.test(publico.trim()) ? 'La dirección pública, igual: solo la principal.' : null;
  const errorClave = clave.trim() && !CLAVE_VALIDA.test(clave.trim())
    ? 'La clave empieza por «cfx_crm_» y tiene más de 40 caracteres: cópiala entera.' : null;
  const errorSecreto = secretoPegado.trim() && !SECRETO_VALIDO.test(secretoPegado.trim())
    ? 'El secreto tiene al menos 32 letras o números, sin espacios.' : null;
  const tieneClave = data.guardada.tiene_clave || !!clave.trim();
  const puedeGuardar = !!urlLimpia && !errorUrl && !errorPublico && !errorClave && !errorSecreto && tieneClave
    && (!pegarSecreto || !!secretoPegado.trim());
  const pasosAbiertos = verPasos ?? !data.conectada;
  const direccionAvisos = apiPublicUrl(data.ruta_avisos || '/certifex/consultas');
  const ultimo = resultado || (data.ultima_prueba?.mensaje ? { ok: data.ultima_prueba.ok, mensaje: data.ultima_prueba.mensaje } : null);

  async function guardar() {
    setOcupado('guardar');
    try {
      const body: { url: string; publico_url: string | null; clave?: string; webhook_secreto?: string } = {
        url: urlLimpia, publico_url: publico.trim() || null,
      };
      if (clave.trim()) body.clave = clave.trim();
      if (pegarSecreto && secretoPegado.trim()) body.webhook_secreto = secretoPegado.trim();
      const r = await certifexApi.guardar(body);
      aplicar(r.data.estado);
      setResultado(r.data.prueba);
      setClave(''); setSecretoPegado(''); setPegarSecreto(false);
      toast({
        title: r.data.prueba.ok ? 'Certifex conectado' : 'Guardado, pero la prueba no ha ido bien',
        description: r.data.prueba.ok ? 'La clave queda cifrada en la base.' : r.data.prueba.mensaje,
        variant: r.data.prueba.ok ? undefined : 'destructive',
      });
    } catch (e) {
      toast({ title: 'No se ha podido guardar', description: errorDe(e), variant: 'destructive' });
    } finally { setOcupado(null); }
  }

  async function probar() {
    setOcupado('probar');
    try {
      // Con una clave escrita y sin guardar, se prueba esa; si no, la que se usa.
      const body = clave.trim() && !errorClave && urlLimpia && !errorUrl ? { url: urlLimpia, clave: clave.trim() } : {};
      const r = await certifexApi.probar(body);
      const { estado, ...prueba } = r.data;
      if (estado) setData(estado);
      setResultado(prueba);
    } catch (e) {
      toast({ title: 'No se ha podido probar', description: errorDe(e), variant: 'destructive' });
    } finally { setOcupado(null); }
  }

  async function generar() {
    setConfirmar(null);
    setOcupado('secreto');
    try {
      const r = await certifexApi.generarSecreto();
      setSecretoNuevo(r.data.secreto);
      setData(r.data.estado);
    } catch (e) {
      toast({ title: 'No se ha podido generar el secreto', description: errorDe(e), variant: 'destructive' });
    } finally { setOcupado(null); }
  }

  async function quitar() {
    setOcupado('quitar');
    try {
      const r = await certifexApi.quitar();
      aplicar(r.data);
      setResultado(null); setSecretoNuevo(null); setClave('');
      toast({ title: 'Conexión quitada', description: r.data.conectada ? 'Ahora se usa la del servidor (.env).' : 'Certifex queda sin conectar.' });
    } catch (e) {
      toast({ title: 'No se ha podido quitar', description: errorDe(e), variant: 'destructive' });
    } finally { setOcupado(null); setConfirmar(null); }
  }

  const hayAlgoGuardado = data.guardada.hay;

  return (
    <section aria-label="Certifex" data-testid="integracion-certifex" className="bg-card border border-border rounded-lg overflow-hidden">
      <div className="px-5 py-4 border-b border-border flex items-start gap-3">
        <div className="w-10 h-10 rounded-lg bg-info-soft text-info-soft-foreground flex items-center justify-center flex-shrink-0">
          <Certificate size={22} weight="duotone" />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="font-semibold text-base">Certifex</h3>
          <p className="text-xs text-muted-foreground">
            Para todo el CRM, no por campus. Desde Matrículas › Diplomas se aprueban, emiten y revocan los diplomas en Certifex,
            y Certifex avisa aquí de las solicitudes de los alumnos.
          </p>
          <p className="text-[11px] text-muted-foreground mt-1" data-testid="certifex-ultimo-aviso">
            Último aviso recibido: <strong>{data.ultimo_aviso ? fecha(data.ultimo_aviso.at) : 'ninguno todavía'}</strong>
            {data.ultimo_aviso?.tipo && TIPO_AVISO[data.ultimo_aviso.tipo] && <> ({TIPO_AVISO[data.ultimo_aviso.tipo]})</>}
          </p>
        </div>
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${data.conectada ? 'bg-success-soft text-success-soft-foreground' : 'bg-muted text-muted-foreground'}`}>
          {data.conectada ? <CheckCircle size={12} weight="bold" /> : <WarningCircle size={12} weight="bold" />}
          {data.conectada ? 'Conectado' : 'Sin conectar'}
        </span>
      </div>

      <div className="p-5 space-y-4 text-sm">
        {data.falta_migracion && (
          <p role="alert" className="text-xs p-2 rounded-md bg-warning-soft text-warning-soft-foreground">
            Falta aplicar la migración 381 en este servidor: hasta entonces Certifex solo se conecta con el .env y aquí no se puede guardar.
          </p>
        )}
        {data.conectada && (
          <p className="text-xs text-muted-foreground" data-testid="certifex-origen">
            Se usa la conexión <strong className="text-foreground">{ORIGEN[data.origen || ''] || '—'}</strong>
            {data.url && <> · <code className="bg-muted px-1 rounded">{data.url}</code></>}
            {data.origen === 'pantalla' && data.guardada.puesta_por && <> · puesta por {data.guardada.puesta_por}, {fecha(data.guardada.actualizada_at)}</>}
            {data.origen === 'servidor' && <>. Lo que guardes aquí manda sobre él.</>}
          </p>
        )}

        <div>
          <button type="button" onClick={() => setVerPasos(!pasosAbiertos)} aria-expanded={pasosAbiertos}
            className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline">
            <Question size={12} weight="bold" /> {pasosAbiertos ? 'Ocultar los pasos' : 'Cómo conectarlo, paso a paso'}
          </button>
          {pasosAbiertos && (
            <ol className="mt-2 rounded-md border border-border bg-muted/30 p-3 text-xs space-y-1 list-decimal list-inside text-muted-foreground">
              <li>Pide a quien administra Certifex <strong>la clave de este CRM</strong>. Empieza por «cfx_crm_» y solo se ve una vez al crearla.</li>
              <li>Pon la <strong>dirección de Certifex</strong> (por ejemplo, https://certifex.tech), pega la clave y pulsa <strong>Guardar</strong>: se prueba sola.</li>
              <li>Pulsa <strong>Generar</strong> en «Secreto de los avisos» y copia el secreto. Pásaselo, junto con la <strong>dirección de los avisos</strong>, a quien administra Certifex, para que los ponga en la integración de este CRM. Si Certifex ya tiene uno, usa «Ya tengo uno» y pégalo.</li>
              <li><strong>Probar</strong> dice qué deja hacer Certifex a este CRM. Cuando llegue la primera solicitud de un alumno, arriba sale «Último aviso recibido».</li>
            </ol>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="certifex-url" className="text-[11px] font-semibold text-muted-foreground mb-1 block">Dirección de Certifex *</label>
            <input id="certifex-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://certifex.tech"
              aria-invalid={!!errorUrl} inputMode="url" autoComplete="off"
              className="w-full h-10 px-3 rounded-md border border-border bg-card text-sm font-mono" />
            {errorUrl && <p role="alert" className="text-[11px] text-destructive mt-1">{errorUrl}</p>}
          </div>
          <div>
            <label htmlFor="certifex-publico" className="text-[11px] font-semibold text-muted-foreground mb-1 block">Dirección pública (si es otra)</label>
            <input id="certifex-publico" value={publico} onChange={(e) => setPublico(e.target.value)} placeholder="La misma"
              aria-invalid={!!errorPublico} inputMode="url" autoComplete="off"
              className="w-full h-10 px-3 rounded-md border border-border bg-card text-sm font-mono" />
            {errorPublico
              ? <p role="alert" className="text-[11px] text-destructive mt-1">{errorPublico}</p>
              : <p className="text-[11px] text-muted-foreground mt-1">La de los QR y los enlaces de verificación. Casi siempre, vacía.</p>}
          </div>
        </div>

        <div>
          <label htmlFor="certifex-clave" className="text-[11px] font-semibold text-muted-foreground mb-1 block">
            Clave del CRM {data.guardada.tiene_clave && (
              <span className="font-normal">(guardada, termina en <code className="bg-muted px-1 rounded text-[10px]">{data.guardada.clave_cola}</code>; déjala vacía para no cambiarla)</span>
            )}
          </label>
          <div className="relative">
            <input id="certifex-clave" type={verClave ? 'text' : 'password'} value={clave} onChange={(e) => setClave(e.target.value)}
              placeholder={data.guardada.tiene_clave ? 'Sin cambios' : 'cfx_crm_…'} aria-invalid={!!errorClave} autoComplete="off"
              className="w-full h-10 pl-3 pr-10 rounded-md border border-border bg-card text-sm font-mono" />
            <button type="button" onClick={() => setVerClave((v) => !v)} aria-label={verClave ? 'Ocultar la clave' : 'Ver la clave que estás escribiendo'}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground">
              {verClave ? <EyeSlash size={14} /> : <Eye size={14} />}
            </button>
          </div>
          {errorClave && <p role="alert" className="text-[11px] text-destructive mt-1">{errorClave}</p>}
          {!data.guardada.tiene_clave && data.servidor.tiene_clave && (
            <p className="text-[11px] text-muted-foreground mt-1">El servidor tiene una en su .env: hasta que guardes aquí, se usa esa.</p>
          )}
        </div>

        {/* El secreto de los avisos: Certifex lo manda en cada aviso; sin él, no entran. */}
        <div className="rounded-md border border-border p-3 space-y-2" data-testid="certifex-secreto">
          <div className="flex flex-wrap items-center gap-2">
            <Key size={14} weight="bold" className="text-muted-foreground" />
            <p className="text-xs font-semibold flex-1 min-w-0">Secreto de los avisos</p>
            <span className={`text-[11px] ${data.secreto.configurado ? 'text-success-soft-foreground' : 'text-destructive'}`}>
              {data.secreto.configurado ? `Puesto, ${ORIGEN[data.secreto.origen || ''] || ''}` : 'Sin secreto: los avisos de Certifex no entran'}
            </span>
          </div>
          {secretoNuevo && (
            <div role="status" className="rounded-md bg-warning-soft text-warning-soft-foreground p-2 text-xs space-y-1.5">
              <p className="font-semibold">Cópialo ahora: no se vuelve a enseñar.</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 min-w-0 px-2 py-1 rounded bg-card text-foreground break-all" data-testid="certifex-secreto-nuevo">{secretoNuevo}</code>
                <button type="button" onClick={() => copiar(secretoNuevo, 'Secreto')} aria-label="Copiar el secreto"
                  className="inline-flex items-center gap-1 h-8 px-2 rounded-md border border-border bg-card text-foreground font-semibold hover:bg-muted">
                  <Copy size={12} weight="bold" /> Copiar
                </button>
              </div>
              <p>Hasta que Certifex tenga este secreto, sus avisos no entran.</p>
            </div>
          )}
          <div>
            <p className="text-[11px] text-muted-foreground mb-1">Dirección de los avisos (la que se pone en Certifex)</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 min-w-0 px-2 py-1.5 rounded bg-muted text-xs break-all" data-testid="certifex-direccion-avisos">{direccionAvisos}</code>
              <button type="button" onClick={() => copiar(direccionAvisos, 'Dirección')} aria-label="Copiar la dirección de los avisos"
                className="inline-flex items-center gap-1 h-8 px-2 rounded-md border border-border bg-card text-xs font-semibold hover:bg-muted">
                <Copy size={12} weight="bold" /> Copiar
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={!!ocupado || data.falta_migracion}
              onClick={() => (data.secreto.configurado ? setConfirmar('rotar') : generar())}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-sm font-semibold hover:bg-muted disabled:opacity-50">
              <Key size={14} weight="bold" /> {ocupado === 'secreto' ? 'Generando…' : data.secreto.configurado ? 'Rotar' : 'Generar'}
            </button>
            <label className="inline-flex items-center gap-1.5 text-xs">
              <input type="checkbox" checked={pegarSecreto} onChange={(e) => setPegarSecreto(e.target.checked)} />
              Ya tengo uno (el que tiene Certifex)
            </label>
          </div>
          {pegarSecreto && (
            <div>
              <label htmlFor="certifex-secreto-pegado" className="sr-only">Secreto que ya tiene Certifex</label>
              <input id="certifex-secreto-pegado" type="password" value={secretoPegado} onChange={(e) => setSecretoPegado(e.target.value)}
                placeholder="Pega el secreto y pulsa Guardar" aria-invalid={!!errorSecreto} autoComplete="off"
                className="w-full h-10 px-3 rounded-md border border-border bg-card text-sm font-mono" />
              {errorSecreto && <p role="alert" className="text-[11px] text-destructive mt-1">{errorSecreto}</p>}
            </div>
          )}
        </div>

        {ultimo && (
          <div role="status" data-testid="certifex-prueba"
            className={`text-xs p-2 rounded-md ${ultimo.ok ? 'bg-success-soft text-success-soft-foreground' : 'bg-destructive-soft text-destructive-soft-foreground'}`}>
            <div className="flex items-center gap-1.5">
              {ultimo.ok ? <CheckCircle size={12} weight="fill" /> : <WarningCircle size={12} weight="fill" />}
              <strong>{resultado ? 'Prueba' : 'Última prueba'}:</strong> <span>{resultado ? 'ahora' : fecha(data.ultima_prueba?.at)}</span>
            </div>
            <p className="mt-0.5 ml-5 break-words">{ultimo.mensaje}</p>
          </div>
        )}

        <div className="flex flex-wrap gap-2 pt-2 border-t border-border">
          <button type="button" onClick={guardar} disabled={!!ocupado || !puedeGuardar || data.falta_migracion}
            title={!tieneClave ? 'Falta la clave del CRM' : !urlLimpia ? 'Falta la dirección de Certifex' : undefined}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
            <FloppyDisk size={14} weight="bold" /> {ocupado === 'guardar' ? 'Guardando…' : 'Guardar'}
          </button>
          <button type="button" onClick={probar} disabled={!!ocupado || (!data.conectada && !(clave.trim() && urlLimpia))}
            title="Una llamada a Certifex: dice quién es este CRM para él y qué le deja hacer"
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-sm font-semibold hover:bg-muted disabled:opacity-50">
            <PlugsConnected size={14} weight="bold" /> {ocupado === 'probar' ? 'Probando…' : 'Probar'}
          </button>
          {hayAlgoGuardado && (
            <button type="button" onClick={() => setConfirmar('quitar')} disabled={!!ocupado}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-destructive/30 bg-card text-sm font-semibold text-destructive hover:bg-destructive-soft ml-auto disabled:opacity-50">
              <Trash size={14} weight="bold" /> Quitar
            </button>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmar === 'quitar'}
        tone="destructive"
        title="¿Quitar la conexión con Certifex?"
        message={data.servidor.url && data.servidor.tiene_clave
          ? 'Se borran la clave y el secreto guardados aquí. Se volverá a usar lo del servidor (.env).'
          : 'Se borran la clave y el secreto guardados aquí. Diplomas dejará de poder emitir y los avisos de Certifex no entrarán.'}
        confirmLabel="Quitar"
        loading={ocupado === 'quitar'}
        onConfirm={quitar}
        onCancel={() => setConfirmar(null)}
      />
      <ConfirmDialog
        open={confirmar === 'rotar'}
        tone="warning"
        title="¿Rotar el secreto de los avisos?"
        message="El secreto de ahora deja de valer en cuanto pulses. Hasta que Certifex tenga el nuevo, sus avisos (las solicitudes de diploma) no entrarán: siguen saliendo en Diplomas, pero sin campana."
        confirmLabel="Rotar"
        onConfirm={generar}
        onCancel={() => setConfirmar(null)}
      />
    </section>
  );
}
