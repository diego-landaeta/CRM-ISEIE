import { useCallback, useEffect, useState } from 'react';
import { Desktop, DownloadSimple, Key, Copy, CheckCircle, WarningCircle, Clock, Prohibit } from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import { copyToClipboard } from '@/shared/lib/clipboard';
import { apiPublicUrl } from '@/shared/lib/direccionesPublicas';
import {
  appEscritorioApi, formarCodigoApp, saludDe,
  type EstadoAppEscritorio, type SaludApp,
} from '../api/appEscritorio.api';

// La app de escritorio de WhatsApp (CRM#1572, encargo de Carlos del 16/12).
//
// Cada comercial la instala en SU ordenador, la vincula a SU WhatsApp con el QR
// (como WhatsApp Web) y cada noche a las 23:50 manda al CRM los chats del día.
// Aquí se descarga, se saca el código que la conecta con este CRM y se ve si
// está mandando. Quien supervisa ve además la de cada persona.

const SALUD: Record<SaludApp, { texto: string; clase: string; Icono: typeof CheckCircle }> = {
  al_dia: { texto: 'Al día', clase: 'text-success', Icono: CheckCircle },
  atrasada: { texto: 'No manda desde hace más de un día', clase: 'text-warning', Icono: Clock },
  callada: { texto: 'Sin noticias (¿ordenador apagado?)', clase: 'text-destructive', Icono: WarningCircle },
  sin_vincular: { texto: 'Instalada, falta vincular WhatsApp', clase: 'text-warning', Icono: WarningCircle },
  pendiente: { texto: 'Código generado, falta pegarlo en la app', clase: 'text-warning', Icono: Clock },
  sin_app: { texto: 'Sin instalar', clase: 'text-muted-foreground', Icono: Prohibit },
};

const cuando = (iso: string | null) => (iso
  ? new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  : '—');

function Salud({ e }: { e: EstadoAppEscritorio }) {
  const s = SALUD[saludDe(e)];
  return <span className={`inline-flex items-center gap-1 ${s.clase}`}><s.Icono size={14} weight="bold" />{s.texto}</span>;
}

export default function AppEscritorioPage() {
  const { can } = usePermission();
  const supervisa = can('whatsapp.supervisar');
  const [mia, setMia] = useState<EstadoAppEscritorio | null>(null);
  const [equipo, setEquipo] = useState<EstadoAppEscritorio[] | null>(null);
  const [enterado, setEnterado] = useState(false);
  const [codigo, setCodigo] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const leer = useCallback(() => {
    appEscritorioApi.mia().then((r) => setMia(r.success ? r.data : null)).catch(() => {});
    if (supervisa) appEscritorioApi.equipo().then((r) => setEquipo(r.success ? r.data : [])).catch(() => setEquipo([]));
  }, [supervisa]);
  useEffect(leer, [leer]);

  const generar = async () => {
    setOcupado(true);
    try {
      const r = await appEscritorioApi.generarClave();
      if (!r.success) throw new Error(r.error || 'No se pudo generar');
      // La dirección de la API tal como la ve el navegador: la misma que usa el CRM.
      setCodigo(formarCodigoApp(apiPublicUrl(''), r.data.clave));
      setEnterado(false);
      leer();
    } catch (err) {
      toast({ title: 'No se pudo generar el código', description: (err as Error).message, variant: 'destructive' });
    } finally {
      setOcupado(false);
    }
  };

  const anular = async () => {
    setOcupado(true);
    try {
      await appEscritorioApi.anularClave();
      setCodigo(null);
      toast({ title: 'Código anulado', description: 'La app de tu ordenador ya no puede mandar nada al CRM.' });
      leer();
    } finally {
      setOcupado(false);
    }
  };

  const descargar = async () => {
    try {
      const blob = await appEscritorioApi.descargar();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'WhatsApp-CRM-Setup.exe';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      toast({ title: 'No se pudo descargar', description: (err as Error).message, variant: 'destructive' });
    }
  };

  const copiar = async () => {
    if (codigo && (await copyToClipboard(codigo))) toast({ title: 'Código copiado', description: 'Pégalo en la app.' });
  };

  return (
    <div className="space-y-4 pb-8 max-w-4xl">
      <PageHeader
        title={(<span className="flex items-center gap-2"><Desktop size={20} /> App de escritorio</span>) as unknown as string}
        subtitle="Tus chats de WhatsApp llegan al CRM cada noche, desde tu ordenador"
      />

      {mia && (
        <div className="bg-card border border-border rounded-md p-4 flex flex-wrap gap-x-8 gap-y-2 text-sm">
          <div><div className="text-xs text-muted-foreground">Tu app</div><Salud e={mia} /></div>
          {mia.numero && <div><div className="text-xs text-muted-foreground">WhatsApp</div>+{mia.numero}</div>}
          {mia.equipo && <div><div className="text-xs text-muted-foreground">Ordenador</div>{mia.equipo}</div>}
          <div>
            <div className="text-xs text-muted-foreground">Último envío</div>
            {cuando(mia.ultimo_envio_at)}
            {mia.ultimo_envio_at && ` · ${mia.ultimo_envio_mensajes ?? 0} mensajes, ${mia.ultimo_envio_archivos ?? 0} archivos`}
          </div>
          {mia.ultimo_error && (
            <div className="basis-full text-xs">
              <span className="font-semibold">Lo que dice la comprobación de tu app:</span>{' '}
              <span className="text-destructive">{mia.ultimo_error}</span>
            </div>
          )}
        </div>
      )}

      <section className="bg-card border border-border rounded-md p-4 space-y-3">
        <h2 className="font-semibold flex items-center gap-2"><span className="text-primary">1.</span> Instala WhatsApp para Windows (obligatorio)</h2>
        <p className="text-sm text-muted-foreground">
          Para escribir a los alumnos se usa <b>WhatsApp para Windows</b>, la aplicación oficial, y no WhatsApp Web en el navegador.
          Se vincula con el QR como siempre. La app del CRM del paso siguiente se vincula aparte, como otro dispositivo:
          WhatsApp deja tener hasta 4 a la vez, y las dos funcionan juntas.
        </p>
        <a href="https://www.whatsapp.com/download" target="_blank" rel="noopener noreferrer"
          className="h-9 px-4 rounded-md border border-border text-sm font-semibold inline-flex items-center gap-2 hover:bg-muted">
          <DownloadSimple size={16} weight="bold" /> Descargar WhatsApp para Windows
        </a>
      </section>

      <section className="bg-card border border-border rounded-md p-4 space-y-3">
        <h2 className="font-semibold flex items-center gap-2"><span className="text-primary">2.</span> Descarga e instala la app del CRM</h2>
        <p className="text-sm text-muted-foreground">
          Solo para Windows. Se instala sin pedir permisos de administrador, arranca sola con el ordenador y se queda junto al reloj.
        </p>
        <button type="button" onClick={descargar} disabled={!mia?.hayInstalador}
          className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50">
          <DownloadSimple size={16} weight="bold" /> Descargar para Windows
        </button>
        {mia && !mia.hayInstalador && (
          <p className="text-xs text-muted-foreground">El instalador aún no está subido. Avisa a soporte.</p>
        )}
      </section>

      <section className="bg-card border border-border rounded-md p-4 space-y-3">
        <h2 className="font-semibold flex items-center gap-2"><span className="text-primary">3.</span> Conecta la app del CRM</h2>

        {codigo ? (
          <div className="space-y-2">
            <p className="text-sm">Copia este código y pégalo en la app. <b>Solo se enseña ahora</b>: si lo pierdes, genera otro.</p>
            <div className="flex gap-2">
              <code className="flex-1 min-w-0 truncate rounded-md border border-border bg-muted px-3 py-2 text-xs">{codigo}</code>
              <button type="button" onClick={copiar}
                className="h-9 px-3 rounded-md border border-border text-sm inline-flex items-center gap-1 hover:bg-muted">
                <Copy size={14} /> Copiar
              </button>
            </div>
          </div>
        ) : (
          <>
            {mia?.prefijo && (
              <p className="text-sm">
                Ya tienes un código (empieza por <code className="text-xs">{mia.prefijo}…</code>,
                {' '}{mia.last_used_at ? `la app lo usó por última vez el ${cuando(mia.last_used_at)}` : 'la app aún no lo ha usado'}).
                {' '}Si generas otro, el anterior deja de valer.
              </p>
            )}
            <div className="rounded-md border border-warning/40 bg-warning/5 p-3 text-sm space-y-2">
              <p className="font-semibold">Antes de conectar, lee esto</p>
              <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
                <li>La app recoge <b>todas</b> las conversaciones del WhatsApp que vincules, con sus fotos, audios y documentos, y las guarda en el CRM de la empresa.</li>
                <li>Las verán tú y quien supervisa WhatsApp en el CRM. Usa el número del trabajo, no el personal.</li>
                <li>La app solo lee: no escribe a nadie ni marca nada como leído. Para escribir, WhatsApp para Windows.</li>
                <li>Puedes desconectarla cuando quieras desde la propia app o anulando el código aquí.</li>
              </ul>
              <label className="flex items-center gap-2 pt-1">
                <input type="checkbox" checked={enterado} onChange={(e) => setEnterado(e.target.checked)} />
                <span>Lo he leído y quiero conectar mi WhatsApp del trabajo</span>
              </label>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={generar} disabled={!enterado || ocupado}
                className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50">
                <Key size={16} weight="bold" /> {mia?.prefijo ? 'Generar un código nuevo' : 'Generar código'}
              </button>
              {mia?.prefijo && (
                <button type="button" onClick={anular} disabled={ocupado}
                  className="h-9 px-4 rounded-md border border-destructive/50 text-destructive text-sm hover:bg-destructive/5">
                  Anular el código
                </button>
              )}
            </div>
          </>
        )}
      </section>

      <section className="bg-card border border-border rounded-md p-4 space-y-2">
        <h2 className="font-semibold flex items-center gap-2"><span className="text-primary">4.</span> Vincula la app del CRM a tu WhatsApp</h2>
        <ol className="list-decimal pl-5 text-sm text-muted-foreground space-y-1">
          <li>La app del CRM te enseña un código QR (es otro distinto del de WhatsApp para Windows).</li>
          <li>En el móvil: <b>WhatsApp › Ajustes › Dispositivos vinculados › Vincular un dispositivo</b>.</li>
          <li>Apunta la cámara al QR. Listo: cada noche a las 23:50 manda los chats del día. Si el ordenador está apagado a esa hora, los manda al encenderlo.</li>
        </ol>
      </section>

      {supervisa && (
        <section className="bg-card border border-border rounded-md p-4 space-y-3">
          <h2 className="font-semibold">Cómo va la de cada persona</h2>
          {!equipo ? (
            <p className="text-sm text-muted-foreground">Cargando…</p>
          ) : !equipo.length ? (
            <p className="text-sm text-muted-foreground">Nadie tiene la app todavía.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wide text-muted-foreground border-b border-border">
                    <th className="text-left py-1.5 pr-2 font-semibold">Persona</th>
                    <th className="text-left py-1.5 px-2 font-semibold">Estado</th>
                    <th className="text-left py-1.5 px-2 font-semibold">WhatsApp</th>
                    <th className="text-left py-1.5 px-2 font-semibold">Último envío</th>
                    <th className="text-right py-1.5 px-2 font-semibold">Mensajes</th>
                    <th className="text-left py-1.5 pl-2 font-semibold">Versión</th>
                  </tr>
                </thead>
                <tbody>
                  {equipo.map((e) => (
                    <tr key={e.user_id} className="border-b border-border/60">
                      <td className="py-1.5 pr-2">{e.nombre}</td>
                      <td className="py-1.5 px-2 text-xs">
                        <Salud e={e} />
                        {/* Lo que dice el comprobador de la app (falta WhatsApp para Windows, reloj, disco…). */}
                        {e.ultimo_error && <div className="text-[11px] text-muted-foreground max-w-[28rem]" title={e.ultimo_error}>{e.ultimo_error}</div>}
                      </td>
                      <td className="py-1.5 px-2 text-xs">{e.numero ? `+${e.numero}` : '—'}</td>
                      <td className="py-1.5 px-2 text-xs">{cuando(e.ultimo_envio_at)}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums">{e.ultimo_envio_mensajes ?? '—'}</td>
                      <td className="py-1.5 pl-2 text-xs text-muted-foreground">{e.version ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
