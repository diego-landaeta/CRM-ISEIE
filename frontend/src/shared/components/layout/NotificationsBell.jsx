import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { Bell, BellRinging, ArrowRight } from '@phosphor-icons/react';
import Portal from '@/shared/components/ui/portal';
import client from '@/shared/api/client';
import { AVISOS_LEIDOS } from '@/modules/notificaciones/api/avisos.api';
import { cn } from '@/shared/lib/utils';

function fmtRelative(date) {
  if (!date) return '';
  const d = new Date(date);
  const diff = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diff < 60) return 'ahora';
  if (diff < 3600) return `hace ${Math.floor(diff / 60)}m`;
  if (diff < 86400) return `hace ${Math.floor(diff / 3600)}h`;
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });
}

export default function NotificationsBell({ collapsed = false, className = '' }) {
  const navigate = useNavigate();
  const { user, activeProject } = useAuth();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [pos, setPos] = useState(null);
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
            title: n.veces > 1 ? `${n.title} ×${n.veces}` : n.title,
            body: n.message || '',
            href: n.link_path || null,
            when: n.created_at,
            isRead: !sinLeer,
          });
        }

        // Los siguientes bloques sólo aplican a admin/superadmin (datos agregados del proyecto)
        const today = todayRes.success ? todayRes.data : null;
        if (today?.reminders_pendientes) {
          for (const r of today.reminders_pendientes.filter((x) => x.vencido).slice(0, 3)) {
            list.push({
              id: `rem-${r.id}`,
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
      const desiredWidth = 340;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(desiredWidth, vw - margin * 2);
      let top = rect.bottom + 6;
      let left = rect.right - width;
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
  }, [open]);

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

  if (!canSee) return null;

  // Las notificaciones ya leídas no cuentan (antes contaba las 20 últimas, leídas o no);
  // los avisos del día —recordatorios vencidos, cobros, prospectos nuevos— sí. En MultiCRM
  // la campana ya contaba solo lo no leído.
  const unread = items.filter((it) => (it.notifId ? !it.isRead : true)).length;
  const Icon = unread > 0 ? BellRinging : Bell;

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
          className,
        )}
      >
        <Icon size={16} weight={unread > 0 ? 'fill' : 'regular'} />
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-destructive text-destructive-foreground text-[9px] font-bold flex items-center justify-center ring-2 ring-card">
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
            <header className="flex items-center justify-between px-4 py-3 border-b border-border">
              <div>
                <h3 className="font-semibold text-sm">Notificaciones</h3>
                <p className="text-[11px] text-muted-foreground">
                  {unread === 0 ? 'Todo al día' : `${unread} sin atender`}
                </p>
              </div>
              <button
                onClick={() => { setOpen(false); navigate('/notificaciones'); }}
                className="text-[11px] font-bold text-primary hover:underline flex items-center gap-1"
              >
                Ver todas <ArrowRight size={10} weight="bold" />
              </button>
            </header>

            <div className="max-h-[360px] overflow-y-auto">
              {items.length === 0 ? (
                <div className="px-4 py-10 text-center">
                  <Bell size={28} className="mx-auto text-muted-foreground/40 mb-2" weight="thin" />
                  <p className="text-xs text-muted-foreground">No tienes notificaciones nuevas</p>
                </div>
              ) : (
                <ul className="divide-y divide-border">
                  {items.map((it) => (
                    <li key={it.id}>
                      <button
                        onClick={() => handleItemClick(it)}
                        className={cn(
                          'w-full text-left px-4 py-3 hover:bg-muted/50 transition-colors flex items-start gap-3',
                          it.notifId && !it.isRead ? 'bg-primary/5' : ''
                        )}
                      >
                        <span className={cn(
                          'w-2 h-2 rounded-full mt-1.5 flex-shrink-0',
                          it.kind === 'overdue' ? 'bg-destructive' : it.kind === 'urgent' ? 'bg-warning' : 'bg-info',
                        )} />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold leading-tight">{it.title}</p>
                          <p className="text-xs text-muted-foreground truncate">{it.body}</p>
                          <p className="text-[10px] text-muted-foreground/70 mt-0.5">{fmtRelative(it.when)}</p>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Portal>
      )}
    </>
  );
}
