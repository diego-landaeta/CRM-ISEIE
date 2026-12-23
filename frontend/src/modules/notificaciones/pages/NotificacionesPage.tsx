import { Link } from 'react-router-dom';
import { useState } from 'react';
import PageHeader from '@/shared/components/ui/PageHeader';
import SpamReportsSection from '../components/SpamReportsSection';
import NotificationsList from '../components/NotificationsList';
import QueAvisosQuiero from '../components/QueAvisosQuiero';
import EmptyState from '@/shared/components/ui/EmptyState';
import { toast } from '@/shared/hooks/useToast';
// El recorrido guiado de la pantalla (#619, tanda K).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import {
  Bell, BellRinging, BellSlash, EnvelopeSimple, DeviceMobile, ChatCircle,
  CheckCircle, WarningCircle, MoonStars, Lightning, ShieldCheck,
} from '@phosphor-icons/react';
import { useNotifications } from '../hooks/useNotifications';
import { useAuth } from '@/contexts/AuthContext';
import { soloEsTutor, soloEsTutorRedactor, soloEsColaborador } from '@/shared/lib/roles';
import { KIND_META, type NotificationKind, type NotificationChannel } from '../lib/preferences';

const CHANNEL_META: Record<NotificationChannel, { label: string; Icon: typeof Bell; help: string }> = {
  inApp: { label: 'En la app', Icon: ChatCircle, help: 'Toast + campana' },
  push: { label: 'Push', Icon: DeviceMobile, help: 'Notificación del sistema' },
  email: { label: 'Email', Icon: EnvelopeSimple, help: 'Vía Brevo (pendiente backend)' },
};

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
  const [savingPrefs, setSavingPrefs] = useState(false);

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

  function toggleKind(kind: NotificationKind) {
    setSavingPrefs(true);
    updatePrefs({ ...prefs, enabled: { ...prefs.enabled, [kind]: !prefs.enabled[kind] } });
    setTimeout(() => setSavingPrefs(false), 300);
  }

  function toggleChannel(kind: NotificationKind, channel: NotificationChannel) {
    const current = prefs.channels[kind] || [];
    const next = current.includes(channel)
      ? current.filter(c => c !== channel)
      : [...current, channel];
    updatePrefs({ ...prefs, channels: { ...prefs.channels, [kind]: next } });
  }

  function toggleDoNotDisturb() {
    updatePrefs({ ...prefs, doNotDisturb: !prefs.doNotDisturb });
    toast({ title: prefs.doNotDisturb ? 'Modo "no molestar" desactivado' : 'Modo "no molestar" activado' });
  }

  // ─── Estados UI ──────────────────────────────────────────────────────────
  if (!isSupported) {
    return (
      <div className="space-y-6 pb-8">
        <PageHeader title="Centro de notificaciones" />
        <EmptyState
          icon={WarningCircle}
          title="Tu navegador no soporta notificaciones"
          description="Las notificaciones del navegador requieren un browser moderno con soporte de Notifications API. Edge, Chrome y Firefox actualizados funcionan."
        />
      </div>
    );
  }

  return (
    /* El margen de scroll de lo que señala el recorrido (#619, tanda K). */
    <div className="space-y-6 pb-8 [&_[data-recorrido]]:scroll-mt-40 max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Centro de notificaciones"
        subtitle="Tus avisos, y cuáles quieres recibir."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <VerRecorrido id="notificaciones" />
            <button
              type="button"
              onClick={handleTest}
              disabled={permission !== 'granted'}
              data-recorrido="notificaciones-probar"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-sm font-medium hover:bg-muted disabled:opacity-50 transition-colors"
            >
              <Lightning size={14} weight="bold" /> Probar
            </button>
          </div>
        }
      />

      {/* Listado completo de notificaciones (lo que abre "Ver todas"). */}
      <NotificationsList />

      {/* Reportes de spam pendientes (solo superadmin) */}
      <SpamReportsSection />

      {/* Estado del permiso */}
      <section
        data-recorrido="notificaciones-navegador"
        className={`border rounded-2xl p-5 flex items-start gap-4 ${
          permission === 'granted'
          ? 'bg-success-soft border-success/30'
            : permission === 'denied'
              ? 'bg-destructive-soft border-destructive/30'
              : 'bg-card border-border'
        }`}
      >
        <div className={`w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 ${
          permission === 'granted'
          ? 'bg-success-soft text-success-soft-foreground'
            : permission === 'denied'
              ? 'bg-destructive-soft text-destructive-soft-foreground'
              : 'bg-primary/15 text-primary'
        }`}>
          {permission === 'granted' && isSubscribed
            ? <BellRinging size={24} weight="duotone" />
            : permission === 'denied'
              ? <BellSlash size={24} weight="duotone" />
              : <Bell size={24} weight="duotone" />}
        </div>
        <div className="min-w-0 flex-1">
          {permission === 'granted' && isSubscribed ? (
            <>
              <h2 className="font-semibold text-base">Notificaciones activas</h2>
              <p className="text-sm text-muted-foreground mt-0.5">
                Tu navegador entregará alertas según las preferencias configuradas abajo.
                {!isPushSupported && (
                  <> Push no está disponible en este navegador — solo recibirás avisos in-app.</>
                )}
              </p>
              <div className="flex flex-wrap gap-2 mt-3">
                <button
                  type="button"
                  onClick={handleDisable}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md border border-border bg-card text-sm font-medium hover:bg-muted"
                >
                  <BellSlash size={14} weight="bold" /> Desactivar
                </button>
                <button
                  type="button"
                  onClick={toggleDoNotDisturb}
                  className={`inline-flex items-center gap-1.5 h-9 px-4 rounded-md text-sm font-medium border ${
                    prefs.doNotDisturb
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-card border-border hover:bg-muted'
                  }`}
                >
                  <MoonStars size={14} weight="bold" /> {prefs.doNotDisturb ? 'No molestar (ON)' : 'No molestar'}
                </button>
              </div>
            </>
          ) : permission === 'denied' ? (
            <>
              <h2 className="font-semibold text-base">Permiso bloqueado en el navegador</h2>
              <p className="text-sm text-muted-foreground mt-0.5">
                Has denegado el permiso anteriormente. Para reactivarlo: clic en el icono de candado/ajustes
                de la barra de URL → Permisos del sitio → Notificaciones → Permitir.
              </p>
            </>
          ) : (
            <>
              <h2 className="font-semibold text-base">Activa las notificaciones</h2>
              <p className="text-sm text-muted-foreground mt-0.5">
                El navegador te avisa cuando {ejemplosDeAvisos(user)},
                aunque tengas el CRM en otra pestaña. Solo de los tipos que tengas encendidos abajo.
              </p>
              <div className="flex flex-wrap gap-2 mt-3">
                <button
                  type="button"
                  onClick={handleEnable}
                  className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90"
                >
                  <BellRinging size={14} weight="bold" /> Activar notificaciones
                </button>
              </div>
            </>
          )}
        </div>
      </section>

      {/* Qué avisos quiero — apagar por tipo (#111).

          Sustituye a los siete interruptores que había aquí. Aquellos no
          apagaban nada: guardaban en `localStorage` y encima con nombres de
          tipo que el backend no emite. Y solo se veían con el permiso de push
          concedido, que no tiene nada que ver con la campana de dentro. */}
      <div data-recorrido="notificaciones-tipos">
        <QueAvisosQuiero />
      </div>

      {/* Estado backend */}
      <section className="bg-muted/40 border border-border rounded-xl p-5">
        <div className="flex items-start gap-3">
          <ShieldCheck size={18} weight="regular" className="text-muted-foreground flex-shrink-0 mt-0.5" />
          <div className="text-sm text-muted-foreground space-y-2">
            <p className="font-semibold text-foreground">Por dónde te llegan los avisos</p>
            <ul className="text-xs space-y-1 list-disc ml-4">
              <li>
                <strong>En el CRM:</strong> funcionan. Lo repetido va en una sola fila con su
                «×N», y lo que pide hacer algo va separado de lo que solo hay que saber.
                La campana de arriba (
                <Bell size={11} weight="bold" className="inline mx-0.5" />) enseña además los recordatorios
                vencidos, los cobros atrasados y los prospectos recientes.
              </li>
              <li>
                <strong>En el navegador:</strong> {permission === 'granted'
                  ? 'tienes el permiso dado. Todavía no llegan con el CRM cerrado: esa parte está por hacer.'
                  : 'falta tu permiso. Lo das arriba, en «Activa las notificaciones».'}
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
            <p className="text-xs italic pt-1">
              Lo que apagues arriba se guarda en tu cuenta, no en este navegador, y es
              lo mismo que se apaga en <strong>Mis avisos por correo</strong>: un aviso
              apagado lo está en los dos sitios.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
