import { useCallback, useEffect, useState } from 'react';
import { Desktop, DownloadSimple, CheckCircle, WarningCircle, Clock, Prohibit } from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import {
  appEscritorioApi, saludDe,
  type EstadoAppEscritorio, type SaludApp,
} from '../api/appEscritorio.api';

// La app de escritorio de WhatsApp (CRM#1572, encargo de Carlos del 16/12).
//
// Cada comercial la instala en SU ordenador, inicia sesión con su usuario del CRM
// (Diego, 23/12: «con login y ya», sin códigos) y escanea el QR con el móvil. La
// sesión de WhatsApp vive en el servidor (Evolution), no en el ordenador.
// Aquí se descarga y se ve si está conectada; quien supervisa ve la de cada persona.

const SALUD: Record<SaludApp, { texto: string; clase: string; Icono: typeof CheckCircle }> = {
  al_dia: { texto: 'Conectada', clase: 'text-success', Icono: CheckCircle },
  callada: { texto: 'Sin noticias (¿ordenador apagado?)', clase: 'text-destructive', Icono: WarningCircle },
  sin_vincular: { texto: 'Con la sesión iniciada, falta escanear el QR', clase: 'text-warning', Icono: WarningCircle },
  pendiente: { texto: 'Falta iniciar sesión en la app', clase: 'text-warning', Icono: Clock },
  sin_app: { texto: 'Sin sesión en la app', clase: 'text-muted-foreground', Icono: Prohibit },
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
  const [ocupado, setOcupado] = useState(false);
  const [bajando, setBajando] = useState(false);

  const leer = useCallback(() => {
    appEscritorioApi.mia().then((r) => setMia(r.success ? r.data : null)).catch(() => {});
    if (supervisa) appEscritorioApi.equipo().then((r) => setEquipo(r.success ? r.data : [])).catch(() => setEquipo([]));
  }, [supervisa]);
  useEffect(leer, [leer]);

  const anular = async () => {
    setOcupado(true);
    try {
      await appEscritorioApi.anularClave();
      toast({ title: 'Sesión cerrada', description: 'La app de tu ordenador vuelve a pedir tu usuario del CRM.' });
      leer();
    } finally {
      setOcupado(false);
    }
  };

  // La descarga la hace el navegador, no la pantalla: son 120 MB y, guardándolos
  // aquí antes de soltarlos, el botón parecía no hacer nada (30/12).
  const descargar = async () => {
    setBajando(true);
    try {
      const { data } = await appEscritorioApi.enlaceDescarga();
      const a = document.createElement('a');
      a.href = appEscritorioApi.urlInstalador(data.firma);
      a.download = 'WhatsApp-CRM-Setup.exe';
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast({ title: 'Descarga empezada', description: `Pesa ${data.mb} MB: síguela en las descargas del navegador. No hace falta volver a pulsar.` });
      setTimeout(() => setBajando(false), 5000);
    } catch (err) {
      setBajando(false);
      toast({ title: 'No se pudo descargar', description: (err as Error).message, variant: 'destructive' });
    }
  };

  return (
    <div className="space-y-4 pb-8 max-w-4xl [&_[data-recorrido]]:scroll-mt-40 max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title={(<span className="flex items-center gap-2"><Desktop size={20} /> App de escritorio</span>) as unknown as string}
        subtitle="Obligatoria para todo el equipo comercial: instálala y vincula el WhatsApp del trabajo"
        actions={<VerRecorrido id="app-whatsapp" />}
      />

      {mia && (
        <div data-recorrido="app-wa-estado" className="bg-card border border-border rounded-md p-4 flex flex-wrap gap-x-8 gap-y-2 text-sm">
          <div><div className="text-xs text-muted-foreground">Tu app</div><Salud e={mia} /></div>
          {mia.numero && <div><div className="text-xs text-muted-foreground">WhatsApp</div>+{mia.numero}</div>}
          {mia.equipo && <div><div className="text-xs text-muted-foreground">Ordenador</div>{mia.equipo}</div>}
          <div>
            <div className="text-xs text-muted-foreground">Última señal</div>
            {cuando(mia.ultimo_latido_at)}
          </div>
          {mia.ultimo_error && (
            <div className="basis-full text-xs">
              <span className="font-semibold">Lo que dice la comprobación de tu app:</span>{' '}
              <span className="text-destructive">{mia.ultimo_error}</span>
            </div>
          )}
        </div>
      )}

      <section data-recorrido="app-wa-descargar" className="bg-card border border-border rounded-md p-4 space-y-3">
        <h2 className="font-semibold flex items-center gap-2"><span className="text-primary">1.</span> Descarga e instala la app</h2>
        <p className="text-sm text-muted-foreground">
          Solo para Windows. Se instala sin permisos de administrador, arranca sola con el ordenador y se queda junto al reloj.
        </p>
        <button type="button" onClick={descargar} disabled={!mia?.hayInstalador || bajando}
          className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50">
          <DownloadSimple size={16} weight="bold" /> {bajando ? 'Descargando…' : 'Descargar para Windows'}
        </button>
        {mia && !mia.hayInstalador && (
          <p className="text-xs text-muted-foreground">El instalador aún no está subido. Avisa a soporte.</p>
        )}
      </section>

      <section data-recorrido="app-wa-sesion" className="bg-card border border-border rounded-md p-4 space-y-3">
        <h2 className="font-semibold flex items-center gap-2"><span className="text-primary">2.</span> Inicia sesión en la app</h2>
        <p className="text-sm text-muted-foreground">
          Elige tu CRM y entra con <b>el mismo correo y contraseña</b> que usas aquí. La app queda unida a tu perfil.
          Si entras en otro ordenador, se cierra la sesión del anterior.
        </p>
        {mia?.prefijo && (
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span>
              Tienes la sesión iniciada
              {mia.last_used_at ? `; la app la usó por última vez el ${cuando(mia.last_used_at)}` : ''}.
            </span>
            <button type="button" onClick={anular} disabled={ocupado}
              className="h-9 px-4 rounded-md border border-destructive/50 text-destructive text-sm hover:bg-destructive/5 disabled:opacity-50">
              Cerrar la sesión de la app
            </button>
          </div>
        )}
      </section>

      <section data-recorrido="app-wa-qr" className="bg-card border border-border rounded-md p-4 space-y-3">
        <h2 className="font-semibold flex items-center gap-2"><span className="text-primary">3.</span> Escanea el QR con tu móvil</h2>
        <ol className="list-decimal pl-5 text-sm text-muted-foreground space-y-1">
          <li>En la app, lee el aviso, marca <b>Acepto</b> y pulsa <b>Conectar</b>: sale un código QR.</li>
          <li>En el móvil: WhatsApp › <b>Dispositivos vinculados</b> › <b>Vincular un dispositivo</b>, y apunta al código.</li>
          <li>Cuando ponga <b>Conectado</b>, ya está.</li>
        </ol>
        <p className="text-sm text-muted-foreground">
          Tus conversaciones se guardan en el CRM y las veis tú y quien supervisa WhatsApp. Usa el número del trabajo, no el personal.
        </p>
      </section>

      {supervisa && (
        <section data-recorrido="app-wa-equipo" className="bg-card border border-border rounded-md p-4 space-y-3">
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
                    <th className="text-left py-1.5 px-2 font-semibold">Última señal</th>
                    <th className="text-left py-1.5 pl-2 font-semibold">Versión</th>
                  </tr>
                </thead>
                <tbody>
                  {equipo.map((e) => (
                    <tr key={e.user_id} className="border-b border-border/60">
                      <td className="py-1.5 pr-2">{e.nombre}</td>
                      <td className="py-1.5 px-2 text-xs">
                        <Salud e={e} />
                        {/* Lo que dice el comprobador de la app. */}
                        {e.ultimo_error && <div className="text-[11px] text-muted-foreground max-w-[28rem]" title={e.ultimo_error}>{e.ultimo_error}</div>}
                      </td>
                      <td className="py-1.5 px-2 text-xs">{e.numero ? `+${e.numero}` : '—'}</td>
                      <td className="py-1.5 px-2 text-xs">{cuando(e.ultimo_latido_at)}</td>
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
