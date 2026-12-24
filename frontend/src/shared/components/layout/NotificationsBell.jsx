import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { Bell, BellRinging, ChatCircle, Users, CreditCard, Medal, Clock, UserPlus } from '@phosphor-icons/react';
import Portal from '@/shared/components/ui/portal';
import client from '@/shared/api/client';
import { AVISOS_LEIDOS } from '@/modules/notificaciones/api/avisos.api';
import { cn } from '@/shared/lib/utils';
import { conMayuscula } from '@/shared/lib/fechas';
import { publicarCuenta } from '@/shared/lib/cuentasDelMenu';
import Pestanas from '@/shared/components/ui/Pestanas';

function fmtRelative(date) {
  if (!date) return '';
  const d = new Date(date);
  const diff = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diff < 60) return 'ahora';
  if (diff < 3600) return `hace ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `hace ${Math.floor(diff / 3600)} h`;
  if (diff < 172800) return 'ayer';
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });
}

// El icono de cada aviso, por su tipo: se reconoce de qué va sin leerlo.
function iconoDe(it) {
  const t = String(it.type || it.id || '');
  if (/whatsapp|mensaje/.test(t)) return ChatCircle;
  if (/^lead-/.test(t)) return UserPlus;
  if (/assign|asign|lead/.test(t)) return Users;
  if (/pay|pago|cobro|venta|conversion/.test(t)) return CreditCard;
  if (/diploma|certif/.test(t)) return Medal;
  if (/remind|recordatorio|^rem-/.test(t)) return Clock;
  return Bell;
}

export default function NotificationsBell({ collapsed = false, className = '', enMovil = false, enLateral = false }) {
  const navigate = useNavigate();
  const { user, activeProject } = useAuth();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [pos, setPos] = useState(null);
  const [pestana, setPestana] = useState('mios');
  const buttonRef = useRef(null);
  const popoverRef = useRef(null);

  // Cualquier user logueado ve la campana — gestores reciben notifs personales
  // (recordatorios, lead asignado, etc.) vía target_user_ids del backend.
  // Los EXTRAS (resumen del día, leads nuevos del proyecto) son admin-only:
  // - /leads/today devuelve agregados que sólo tienen sentido para admins.
  // - lista de "nuevos prospectos" del proyecto es admin.
  const canSee = !!user?.role;
  const isAdminLike = user?.role === 'admin' || user?.role === 'superadmin' || user?.role === 'soporte';

  // Combina: notifs reales del backend (/api/notifications) + derivados admin-only
  // si el user es admin. Polling cada 60s para mantener el badge fresco.
  useEffect(() => {
    if (!canSee) return;
    let cancelled = false;
    async function load() {
      try {
        // 1) Notifs personales — TODOS los users (filtrado server-side por user_id).
        const notifsRes = await client.get(`/notifications`, { params: { limit: 20 } }).catch(() => ({ success: false, data: [] }));
        // 2) Resumen del día y leads nuevos — sólo admin/superadmin con proyecto activo.
        let todayRes = { success: false, data: null };
        let leadsRes = { success: false, data: [] };
        if (isAdminLike && activeProject?.id) {
          [todayRes, leadsRes] = await Promise.all([
            client.get(`/leads/today`, { params: { projectId: activeProject.id } }).catch(() => ({ success: false, data: null })),
            // «por_contactar» y no «nuevo»: desde la migración 075 es el estado con el que
            // entra un prospecto. Con «nuevo» la lista salía vacía para todos los de después.
            client.get(`/leads`, { params: { projectId: activeProject.id, status: 'por_contactar', limit: 3 } }).catch(() => ({ success: false, data: [] })),
          ]);
        }
        if (cancelled) return;
        const list = [];

        // 1) Notifs reales (lead_reminder, lead_assigned, etc) — prioridad alta
        const notifs = Array.isArray(notifsRes?.data) ? notifsRes.data : [];
        for (const n of notifs.slice(0, 10)) {
          // `sin_leer` y no `is_read`: la fila puede ser un grupo de seis, y
          // la ultima estar leida con cinco sin leer detras (CRM#111).
          const sinLeer = (n.sin_leer ?? (n.is_read ? 0 : 1)) > 0;
          list.push({
            id: `notif-${n.grupo || n.id}`,
            notifId: n.id,
            grupo: n.grupo || `id:${n.id}`,
            kind: !sinLeer ? 'info' : (n.type === 'lead_deleted' ? 'urgent' : 'info'),
            title: n.veces > 1 ? `${n.title}\u00a0×${n.veces}` : n.title,
            body: n.message || '',
            href: n.link_path || null,
            when: n.created_at,
            isRead: !sinLeer,
            type: n.type || '',
          });
        }

        // Los siguientes bloques sólo aplican a admin/superadmin (datos agregados del proyecto)
        const today = todayRes.success ? todayRes.data : null;
        if (today?.reminders_pendientes) {
          for (const r of today.reminders_pendientes.filter((x) => x.vencido).slice(0, 3)) {
            list.push({
              id: `rem-${r.id}`,
              equipo: true,
              kind: 'overdue',
              title: 'Recordatorio vencido',
              body: `${r.lead_nombre}: ${r.nota || 'sin nota'}`,
              href: `/leads/${r.lead_id}`,
              when: r.fecha_recordatorio,
            });
          }
        }
        if (today?.cobros_vencidos > 0) {
          list.push({
            id: 'cobros',
            equipo: true,
            kind: 'urgent',
            title: 'Cobros vencidos',
            body: `${today.cobros_vencidos} pagos atrasados pendientes`,
            href: '/accounting/receivable',
            when: new Date().toISOString(),
          });
        }
        const leadsList = Array.isArray(leadsRes?.data) ? leadsRes.data : [];
        for (const l of leadsList.slice(0, 2)) {
          list.push({
            id: `lead-${l.id}`,
            equipo: true,
            kind: 'info',
            title: 'Nuevo prospecto',
            body: `${l.nombre} — ${l.email || 'sin email'}`,
            href: `/leads/${l.id}`,
            when: l.created_at,
          });
        }
        setItems(list);
      } catch {
        // Silent fail
      }
    }
    load();
    const interval = setInterval(load, 60000);
    // Lo que se lee en Notificaciones baja el globo en el acto (#1420).
    window.addEventListener(AVISOS_LEIDOS, load);
    return () => { cancelled = true; clearInterval(interval); window.removeEventListener(AVISOS_LEIDOS, load); };
  }, [canSee, isAdminLike, activeProject?.id]);

  async function handleItemClick(item) {
    if (item.grupo && !item.isRead) {
      client.patch('/notifications/read-group', { grupo: item.grupo }).catch(() => {});
    }
    setOpen(false);
    if (item.href) navigate(item.href);
  }

  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return;
    function compute() {
      const rect = buttonRef.current.getBoundingClientRect();
      const margin = 8;
      const desiredWidth = 380;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(desiredWidth, vw - margin * 2);
      // Al lado del buscador del menú (#1441), a la altura de la raya de la cabecera:
      // sale por encima de la campana, junto al borde del menú. En otro sitio, debajo.
      let top = enLateral ? Math.max(margin, rect.top - 4) : rect.bottom + 6;
      // En el menú de la izquierda se abre hacia la derecha; arriba a la derecha, hacia la izquierda.
      let left = rect.left < vw / 2 ? rect.left - 5 : rect.right - width;
      if (left < margin) left = margin;
      if (left + width + margin > vw) left = vw - width - margin;
      const maxHeight = 360;
      if (top + maxHeight + margin > vh && rect.top > maxHeight) {
        top = rect.top - 6 - maxHeight;
      }
      setPos({ top, left, width });
    }
    compute();
    window.addEventListener('resize', compute);
    window.addEventListener('scroll', compute, true);
    return () => {
      window.removeEventListener('resize', compute);
      window.removeEventListener('scroll', compute, true);
    };
  }, [open, enLateral]);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e) {
      if (buttonRef.current?.contains(e.target)) return;
      if (popoverRef.current?.contains(e.target)) return;
      setOpen(false);
    }
    function onKey(e) { if (e.key === 'Escape') setOpen(false); }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Sin leer: solo los avisos de verdad (con `notifId`), los únicos que se pueden
  // marcar como leídos. Lo de «Equipo» (recordatorios vencidos, cobros, prospectos
  // por contactar) es un resumen del proyecto que no se lee: contado aquí, «Marcar
  // todo como leído» nunca dejaba la campana a cero (CLICK-PATH-011).
  //
  // La cuenta de «Avisos» en el «Más» del móvil (#1441): la da la campana de la
  // cabecera del móvil, que está siempre montada; así no se pide dos veces.
  const sinLeer = items.filter((it) => it.notifId && !it.isRead).length;
  useEffect(() => { if (enMovil) publicarCuenta('avisos', canSee ? sinLeer : null); }, [enMovil, canSee, sinLeer]);

  if (!canSee) return null;

  // Las notificaciones ya leídas no cuentan (antes contaba las 20 últimas, leídas o no).
  // Lo del día del equipo (recordatorios vencidos, cobros, prospectos nuevos) sigue en
  // su pestaña, pero ya no suma al globo: no se puede marcar como leído y «Marcar todo
  // como leído» nunca lo dejaba a cero. El globo, el «Más» y «Para mí» cuentan lo mismo.
  const unread = sinLeer;
  const Icon = unread > 0 ? BellRinging : Bell;

  const mios = items.filter((it) => !it.equipo);
  const delEquipo = items.filter((it) => it.equipo);
  const sinLeerMios = mios.filter((it) => it.notifId && !it.isRead).length;
  // «Equipo» solo sale a quien recibe esos avisos del proyecto.
  const pestanas = [
    { clave: 'mios', texto: 'Para mí', cuenta: sinLeerMios },
    ...(delEquipo.length ? [{ clave: 'equipo', texto: 'Equipo', cuenta: null }] : []),
  ];
  const pestanaVista = pestana === 'equipo' && delEquipo.length ? 'equipo' : 'mios';
  const visibles = pestanaVista === 'equipo' ? delEquipo : mios;

  async function marcarTodo() {
    setItems((prev) => prev.map((it) => (it.notifId ? { ...it, isRead: true, kind: 'info' } : it)));
    client.patch('/notifications/mark-all-read').catch(() => {});
  }

  return (
    <>
      <button
        type="button"
        ref={buttonRef}
        onClick={() => setOpen((v) => !v)}
        aria-label={`Notificaciones${unread > 0 ? ` (${unread} sin leer)` : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Notificaciones"
        className={cn(
          'relative p-2 rounded-md transition-colors flex-shrink-0',
          open ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:text-foreground hover:bg-secondary/60',
          collapsed && 'w-full flex justify-center',
          // Móvil (#1441): un cuadro de 32 px con borde; el toque alcanza 40 px.
          enMovil && 'max-lg:flex max-lg:h-8 max-lg:w-8 max-lg:items-center max-lg:justify-center max-lg:rounded-[7px] max-lg:border max-lg:border-border max-lg:bg-card max-lg:p-0 max-lg:before:absolute max-lg:before:-inset-1 max-lg:before:content-[""]',
          // PC (#1441): al lado del buscador, el mismo cuadro de 32 px con borde.
          enLateral && 'flex h-8 w-8 items-center justify-center rounded-[7px] border border-border bg-lienzo p-0',
          className,
        )}
      >
        <Icon size={16} weight={unread > 0 && !enLateral ? 'fill' : 'regular'} />
        {unread > 0 && (
          <span className={cn('absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-medium flex items-center justify-center ring-2 ring-card', enMovil && 'max-lg:-right-1 max-lg:-top-1 max-lg:h-[15px] max-lg:min-w-0 max-lg:rounded-lg max-lg:bg-primary max-lg:text-[10px] max-lg:font-bold max-lg:text-primary-foreground max-lg:ring-0', enLateral && '-right-1 -top-1 h-[15px] min-w-0 rounded-lg bg-primary text-[10px] font-bold text-primary-foreground ring-0')}>
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && pos && (
        <Portal>
          <div
            ref={popoverRef}
            role="dialog"
            aria-label="Notificaciones"
            style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width }}
            className="bg-card border border-border rounded-xl shadow-2xl z-[60] overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            <header className="flex items-center gap-2 px-4 pb-1 pt-3">
              <h3 className="text-sm font-semibold">Avisos</h3>
              <p className="sr-only" role="status">{unread === 0 ? 'Todo al día' : `${unread} sin atender`}</p>
              <button
                type="button"
                onClick={marcarTodo}
                disabled={sinLeerMios === 0}
                className="ml-auto text-xs text-tenue hover:text-foreground disabled:pointer-events-none disabled:opacity-60"
              >
                Marcar todo como leído
              </button>
            </header>

            {/* Lo personal y, a quien lleva el proyecto, lo del equipo: recordatorios
                vencidos, cobros atrasados y prospectos por contactar. */}
            <Pestanas
              etiqueta="Qué avisos"
              pestanas={pestanas}
              activa={pestanaVista}
              onCambiar={setPestana}
              className="px-3.5 [&>button]:px-2 [&>button]:py-2.5"
            />

            <div className="max-h-[360px] overflow-y-auto">
              {visibles.length === 0 ? (
                <div className="px-4 py-10 text-center">
                  <Bell size={20} className="mx-auto mb-2 text-tenue" />
                  <p className="text-sm text-muted-foreground">No tienes notificaciones nuevas</p>
                </div>
              ) : (
                <ul>
                  {visibles.map((it) => {
                    const sinLeer = it.notifId ? !it.isRead : false;
                    const IconoFila = iconoDe(it);
                    return (
                      <li key={it.id}>
                        <button
                          type="button"
                          onClick={() => handleItemClick(it)}
                          className={cn(
                            'grid w-full grid-cols-[28px_minmax(0,1fr)] gap-2.5 border-b border-border/60 px-4 py-3 text-left text-sm transition-colors',
                            sinLeer ? 'bg-seleccion hover:bg-info-soft' : 'hover:bg-muted/50',
                          )}
                        >
                          {/* Lo vencido o urgente, con el icono en rojo: el círculo sigue gris. */}
                          <span className={cn(
                            'grid h-7 w-7 place-items-center rounded-full bg-muted',
                            it.kind === 'overdue' || it.kind === 'urgent' ? 'text-destructive-text' : 'text-muted-foreground',
                          )}>
                            <IconoFila size={14} />
                          </span>
                          <div className="min-w-0">
                            <p className={cn('leading-snug', sinLeer ? 'font-semibold' : 'font-medium')}>{it.title}</p>
                            {/* La hora va aparte: con el texto largo se cortaba lo único que cambia. */}
                            <p className="flex gap-3 text-tenue">
                              <span className="min-w-0 flex-1 truncate" title={it.body || undefined}>{it.body}</span>
                              {it.when && <span className="shrink-0 tabular-nums">{conMayuscula(fmtRelative(it.when))}</span>}
                            </p>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <button
              type="button"
              onClick={() => { setOpen(false); navigate('/notificaciones'); }}
              className="block w-full px-4 py-2.5 text-left text-sm text-primary hover:underline"
            >
              Ver todos los avisos
            </button>
          </div>
        </Portal>
      )}
    </>
  );
}
