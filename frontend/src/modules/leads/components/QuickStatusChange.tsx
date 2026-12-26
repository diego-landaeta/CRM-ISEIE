import { puntoDeEstado } from '../lib/estadoTono';
import { useState, useRef, useEffect, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { CaretDown, CheckCircle } from '@phosphor-icons/react';
import StatusBadge, { STATUS_LABELS, STATUS_STYLES, STATUS_KEYS } from '@/shared/components/ui/StatusBadge';
import client from '@/shared/api/client';
import { toast } from '@/shared/hooks/useToast';
import { useAuth } from '@/contexts/AuthContext';

const LeadLossDialog = lazy(() => import('./lead-detail/LeadLossDialog'));

// Colores sólidos para el dot del menú — tienen que ser opacos sobre fondo
// blanco/negro para que el menú nunca se vea transparente como pasaba con
// los badges semitransparentes anteriores.
// El mapa vive en lib/estadoTono.ts: aqui habia una copia, y decia que
// «contactado» es verde y «convertido» azul — al reves que la etiqueta de la
// misma fila.

// Cambio rápido de estado de un lead desde la lista o pipeline, sin abrir la ficha.
// - Click en el badge → popover con los estados disponibles
// - Seleccionar uno → PATCH /leads/:id/status. Toast + onChanged() para refrescar
// - 'no_interesado' → abre LeadLossDialog (motivo obligatorio, se guarda como interacción)
// - 'convertido' → no se cambia desde aquí (requiere registrar la conversión en la ficha)
// - Click bloqueado para gestor que no es responsable (excepto admin/superadmin)

interface Props {
  leadId: number;
  currentStatus: string;
  responsableId?: number | null;
  onChanged?: (newStatus: string) => void;
  /** En la ficha: «Convertido» lleva a registrar la venta, en vez de solo avisar. */
  alConvertir?: () => void;
  /**
   * En la cabecera de la ficha: si hay algo que resolver (una cuota vencida), la
   * píldora dice eso en vez del estado, y sigue abriendo el cambio de estado.
   */
  aviso?: { texto: string; clase: string } | null;
}

export default function QuickStatusChange({ leadId, currentStatus, responsableId, onChanged, alConvertir, aviso }: Props) {
  const { user } = useAuth() as { user: { userId: number; role: string } | null };
  const [open, setOpen] = useState(false);
  // El menu se pinta en un portal con posicion fija: dentro de la tabla quedaba
  // recortado por el contenedor con overflow y no se veia al desplegarlo.
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  function abrir() {
    const r = btnRef.current?.getBoundingClientRect();
    if (r) {
      const alto = 260; // alto aproximado del menu
      const abajo = window.innerHeight - r.bottom;
      setMenuPos({ top: abajo < alto ? Math.max(8, r.top - alto) : r.bottom + 4, left: r.left });
    }
    setOpen((v) => !v);
  }
  const [saving, setSaving] = useState(false);
  const [lossOpen, setLossOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // El menu va en un portal, fuera de `ref`. Sin esta referencia, el clic
  // en una opcion se toma por 'fuera' y cierra el menu antes de aplicarla.
  const menuRef = useRef<HTMLDivElement>(null);

  // Las gestoras tienen el mismo permiso entre ellas: cualquiera puede mover el
  // estado de cualquier lead. Antes solo podía la responsable — y encima la
  // comparación miraba user.userId, que no existe en este objeto (es user.id),
  // así que ni la responsable podía.
  const canEdit = Boolean(user);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as Node;
      if (ref.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  async function applyStatus(newStatus: string, motivo?: string) {
    if (newStatus === currentStatus) { setOpen(false); return; }
    setSaving(true);
    try {
      await client.patch(`/leads/${leadId}/status`, { status: newStatus, motivo: motivo || undefined });
      toast({ title: 'Estado actualizado', description: STATUS_LABELS[newStatus] || newStatus });
      onChanged?.(newStatus);
    } catch (err: any) {
      toast({ title: 'No se pudo cambiar', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally {
      setSaving(false);
      setOpen(false);
      setLossOpen(false);
    }
  }

  function handleSelect(s: string) {
    if (s === currentStatus) { setOpen(false); return; }
    if (s === 'no_interesado') { setOpen(false); setLossOpen(true); return; }
    if (s === 'convertido' && alConvertir) { setOpen(false); alConvertir(); return; }
    if (s === 'convertido') {
      toast({
        title: 'Registra la compra desde la ficha',
        description: 'Para marcar como convertido entra al lead y registra la conversión con importe.',
      });
      setOpen(false);
      return;
    }
    applyStatus(s);
  }

  // Si no puede editar, solo mostrar badge sin interacción.
  if (!canEdit) {
    return <StatusBadge status={currentStatus} />;
  }

  return (
    <>
      <div ref={ref} className="relative inline-block" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          ref={btnRef}
          onClick={abrir}
          disabled={saving}
          title={aviso ? `${aviso.texto} · estado: ${STATUS_LABELS[currentStatus] || currentStatus}. Pulsa para cambiar el estado` : 'Cambiar estado'}
          aria-label={aviso ? `${aviso.texto}. Estado: ${STATUS_LABELS[currentStatus] || currentStatus}. Cambiar estado` : undefined}
          // La píldora de estado (rediseño #1441): 12 px, peso medio, 1×8 y radio de 10; la flecha, solo al pasar.
          // Con `aviso` (la ficha), dice lo que hay que resolver en vez del estado.
          className={`group inline-flex items-center gap-1 whitespace-nowrap px-2 py-px rounded-[10px] text-xs font-medium cursor-pointer transition-all hover:ring-2 hover:ring-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${aviso ? aviso.clase : STATUS_STYLES[currentStatus] || 'bg-muted text-muted-foreground'} ${saving ? 'opacity-50' : ''}`}
        >
          {aviso ? aviso.texto : STATUS_LABELS[currentStatus] || currentStatus}
          <CaretDown size={10} weight="bold" aria-hidden="true" className="hidden opacity-70 group-hover:inline group-focus-visible:inline" />
        </button>

        {open && menuPos && createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ position: 'fixed', top: menuPos.top, left: menuPos.left }}
            className="z-[100] min-w-[200px] rounded-md shadow-popover py-1 bg-card border border-border"
          >
            {STATUS_KEYS.map((s) => {
              const isCurrent = s === currentStatus;
              const dotClass = puntoDeEstado(s);
              return (
                <button
                  key={s}
                  type="button"
                  role="menuitem"
                  onClick={() => handleSelect(s)}
                  className={`w-full text-left px-3 py-1.5 text-xs flex items-center justify-between gap-2 transition-colors ${isCurrent ? 'opacity-50 cursor-default' : 'hover:bg-muted dark:hover:bg-muted cursor-pointer'} text-foreground dark:text-background`}
                  disabled={isCurrent}
                >
                  <span className="inline-flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${dotClass} flex-shrink-0`} />
                    <span className="font-medium">{STATUS_LABELS[s]}</span>
                  </span>
                  {isCurrent && <CheckCircle size={12} weight="bold" className="text-success flex-shrink-0" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
      </div>

      <Suspense fallback={null}>
        <LeadLossDialog
          open={lossOpen}
          onClose={() => setLossOpen(false)}
          onConfirm={(motivo) => applyStatus('no_interesado', motivo)}
          loading={saving}
        />
      </Suspense>
    </>
  );
}
