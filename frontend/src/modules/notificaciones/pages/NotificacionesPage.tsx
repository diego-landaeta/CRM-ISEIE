import { Link } from 'react-router-dom';
import PageHeader from '@/shared/components/ui/PageHeader';
import SpamReportsSection from '../components/SpamReportsSection';
import NotificationsList from '../components/NotificationsList';
import QueAvisosQuiero from '../components/QueAvisosQuiero';
import EmptyState from '@/shared/components/ui/EmptyState';
import { toast } from '@/shared/hooks/useToast';
import { CaretDown, Lightning, WarningCircle } from '@phosphor-icons/react';
import { Badge } from '@/shared/components/ui/badge';
// El recorrido guiado de la pantalla (#619, tanda K).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import { useNotifications } from '../hooks/useNotifications';
import { useAuth } from '@/contexts/AuthContext';
import { soloEsTutor, soloEsTutorRedactor, soloEsColaborador } from '@/shared/lib/roles';
import { Button } from '@/shared/components/ui/button';

/**
 * De qué te avisa el navegador, con ejemplos que le pasan a quien lee (#1420).
 * A una tutora nunca le asignan un prospecto ni le llega un pago.
 */
export function ejemplosDeAvisos(user: Parameters<typeof soloEsTutor>[0]): string {
  if (soloEsTutor(user) || soloEsTutorRedactor(user)) return 'te asignan un curso o una consulta de alumno se acerca a su plazo';
  if (soloEsColaborador(user)) return 'te asignan una tarea o te la devuelven con lo que falta';
  return 'te asignan un prospecto, vence un recordatorio o llega un pago';
}

export default function NotificacionesPage() {
  const { user } = useAuth();
  const {
    permission, isSupported, isPushSupported, isSubscribed,
    prefs, requestPermission, subscribe, unsubscribe, showLocal, updatePrefs,
  } = useNotifications();

  async function handleEnable() {
    const result = await requestPermission();
    if (result === 'granted') {
      const ok = await subscribe();
      if (ok) toast({ title: 'Notificaciones activadas', description: 'Recibirás alertas según tus preferencias.' });
    } else if (result === 'denied') {
      toast({
        title: 'Permiso denegado',
        description: 'Ve a la configuración del navegador para volver a habilitarlas.',
        variant: 'destructive',
      });
    }
  }

  async function handleDisable() {
    await unsubscribe();
    toast({ title: 'Notificaciones desactivadas' });
  }

  function handleTest() {
    if (permission !== 'granted') {
      toast({ title: 'Activa primero las notificaciones', variant: 'destructive' });
      return;
    }
    showLocal('CRM ISEIE — Notificación de prueba', {
      body: 'Si ves esto, tu navegador está listo para recibir alertas push.',
      tag: 'test',
    });
    toast({ title: 'Notificación enviada', description: 'Si no la ves, revisa permisos del navegador.' });
  }

  function toggleDoNotDisturb() {
    updatePrefs({ ...prefs, doNotDisturb: !prefs.doNotDisturb });
    toast({ title: prefs.doNotDisturb ? 'Modo "no molestar" desactivado' : 'Modo "no molestar" activado' });
  }

  // ─── Estados UI ──────────────────────────────────────────────────────────
  if (!isSupported) {
    return (
      <Pantalla>
        <PageHeader title="Centro de notificaciones" />
        <EmptyState
          icon={WarningCircle}
          title="Tu navegador no soporta notificaciones"
          description="Las notificaciones del navegador requieren un browser moderno con soporte de Notifications API. Edge, Chrome y Firefox actualizados funcionan."
        />
      </Pantalla>
    );
  }

  const activas = permission === 'granted' && isSubscribed;
  const bloqueado = permission === 'denied';

  return (
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Centro de notificaciones"
        subtitle="Tus avisos, y cuáles quieres recibir."
        actions={(
          <>
            <VerRecorrido id="notificaciones" />
            <Button variant="ghost" onClick={handleTest} disabled={permission !== 'granted'} data-recorrido="notificaciones-probar"
              aria-label="Probar" title="Mandar una notificación de prueba a este navegador">
              <Lightning size={16} aria-hidden="true" /> <span className="max-sm:hidden">Probar</span>
            </Button>
          </>
        )}
      />

      {/* Listado completo de notificaciones (lo que abre "Ver todas"). */}
      <NotificationsList />

      {/* Reportes de spam pendientes (solo superadmin) */}
      <SpamReportsSection />

      {/* El permiso de este navegador: su estado en una píldora y, al lado, lo que se puede hacer. */}
      <Seccion
        data-recorrido="notificaciones-navegador"
        titulo={(
          <span className="flex flex-wrap items-center gap-2">
            Notificaciones en este navegador
            {activas ? <Badge variant="exito">Activas</Badge>
              : bloqueado ? <Badge variant="destructive">Bloqueadas</Badge>
                : <Badge variant="secondary">Sin activar</Badge>}
          </span>
        )}
        accion={activas ? (
          <>
            <Button variant={prefs.doNotDisturb ? 'secondary' : 'outline'} size="sm" aria-pressed={prefs.doNotDisturb} onClick={toggleDoNotDisturb}>
              {prefs.doNotDisturb ? 'No molestar (ON)' : 'No molestar'}
            </Button>
            <Button variant="ghost" size="sm" onClick={handleDisable}>Desactivar</Button>
          </>
        ) : bloqueado ? null : (
          <Button size="sm" onClick={handleEnable}>Activar notificaciones</Button>
        )}
      >
        <p className="max-w-3xl text-sm text-muted-foreground">
          {activas ? (
            <>
              Tu navegador entregará alertas según las preferencias configuradas abajo.
              {!isPushSupported && (
                <> Push no está disponible en este navegador — solo recibirás avisos in-app.</>
              )}
            </>
          ) : bloqueado ? (
            <>
              Has denegado el permiso anteriormente. Para reactivarlo: clic en el icono de candado/ajustes
              de la barra de URL → Permisos del sitio → Notificaciones → Permitir.
            </>
          ) : (
            <>
              El navegador te avisa cuando {ejemplosDeAvisos(user)},
              aunque tengas el CRM en otra pestaña. Solo de los tipos que tengas encendidos abajo.
            </>
          )}
        </p>
      </Seccion>

      {/* Qué avisos quiero — apagar por tipo (#111).

          Sustituye a los siete interruptores que había aquí. Aquellos no
          apagaban nada: guardaban en `localStorage` y encima con nombres de
          tipo que el backend no emite. Y solo se veían con el permiso de push
          concedido, que no tiene nada que ver con la campana de dentro. */}
      <div data-recorrido="notificaciones-tipos">
        <QueAvisosQuiero />
      </div>

      {/* Por dónde llegan los avisos: plegado, para quien lo busque. */}
      <details className="group border-b border-border bg-card px-4 text-sm text-muted-foreground lg:px-6">
        <summary className="flex h-11 cursor-pointer list-none items-center justify-between gap-3 font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          Por dónde te llegan los avisos
          <CaretDown size={16} aria-hidden="true" className="text-tenue transition-transform group-open:rotate-180" />
        </summary>
        <div className="max-w-3xl space-y-2 pb-4">
          <ul className="ml-4 list-disc space-y-1">
            <li>
              <strong>En el CRM:</strong> funcionan. Lo repetido va en una sola fila con su
              «×N», y lo que pide hacer algo va separado de lo que solo hay que saber.
              La campana de arriba enseña además los recordatorios
              vencidos, los cobros atrasados y los prospectos recientes.
            </li>
            <li>
              <strong>En el navegador:</strong> {permission === 'granted'
                ? 'tienes el permiso dado. Todavía no llegan con el CRM cerrado: esa parte está por hacer.'
                : 'falta tu permiso. Lo das arriba, en «Notificaciones en este navegador».'}
            </li>
            <li>
              <strong>Por correo:</strong> todavía no hay un correo por cada aviso. Los correos de
              seguimiento a prospectos (
              <Link to="/secuencias-email" className="text-primary font-medium hover:underline">secuencias</Link>) sí
              funcionan.
            </li>
          </ul>
          {/* Decia «se guardan en este navegador. Cuando exista
              /api/notification-preferences, se sincronizaran con tu cuenta».
              Las dos cosas dejaron de ser verdad al hacer el #111: se guardan
              por usuario y el endpoint existe. Un pie que miente sobre donde
              van tus datos es peor que no ponerlo. */}
          <p>
            Lo que apagues arriba se guarda en tu cuenta, no en este navegador, y es
            lo mismo que se apaga en <strong>Mis avisos por correo</strong>: un aviso
            apagado lo está en los dos sitios.
          </p>
        </div>
      </details>
    </Pantalla>
  );
}
