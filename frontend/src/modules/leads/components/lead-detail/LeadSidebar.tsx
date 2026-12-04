import { Funnel, Lightning, ChartPieSlice, Phone, CalendarCheck, Users, GitMerge } from '@phosphor-icons/react';
import { STATUS_LABELS as ESTADO_LABELS } from '@/shared/components/ui/StatusBadge';
import { CHANNEL_LABELS as CANAL_LABELS } from '@/shared/components/ui/ChannelBadge';
import Select from '@/shared/components/ui/Select';
import type { Lead, Interaction, Reminder, LeadStatus } from '@/shared/types';
import usePermission from '@/shared/hooks/usePermission';
import AccionNoPermitida from '@/shared/components/ui/AccionNoPermitida';
import { usePorQueNo } from '@/shared/lib/faltaPermiso';

interface LeadSidebarProps {
  lead: Lead;
  interacciones: Interaction[];
  reminders: Reminder[];
  isAdmin: boolean;
  selectedEstado: LeadStatus | '';
  onSelectedEstadoChange: (s: LeadStatus | '') => void;
  statusLoading: boolean;
  onEstadoUpdate: () => void;
  onOpenInteraction: () => void;
  onOpenReminder: () => void;
  onOpenReassign: () => void;
  onOpenMerge?: () => void;
}

export default function LeadSidebar({
  lead, interacciones, reminders, isAdmin,
  selectedEstado, onSelectedEstadoChange, statusLoading, onEstadoUpdate,
  onOpenInteraction, onOpenReminder, onOpenReassign, onOpenMerge,
}: LeadSidebarProps) {
  // Lo que dice el servidor (#423): sale si salía antes Y tiene el permiso.
  const { can, veGestoras } = usePermission();
  const porQueNo = usePorQueNo();
  const porQueNoFusionar = porQueNo('leads.edit', 'fusionar duplicados');
  return (
    <div className="space-y-3">
      {/* `data-recorrido`: el paso «Cambiar estado» del recorrido de la ficha (#619). */}
      <div data-recorrido="ficha-estado" className="bg-card p-4 rounded-lg border border-border">
        <h3 className="text-[13px] font-semibold mb-2 flex items-center gap-1.5">
          <Funnel size={14} weight="regular" className="text-muted-foreground" /> Cambiar estado
        </h3>
        <Select<LeadStatus | ''>
          value={selectedEstado}
          onChange={onSelectedEstadoChange}
          options={Object.entries(ESTADO_LABELS).map(([k, v]) => ({ value: k as LeadStatus, label: v }))}
          ariaLabel="Cambiar estado"
        />
        <button
          onClick={onEstadoUpdate}
          disabled={statusLoading || selectedEstado === lead.estado}
          className="w-full h-9 mt-2 bg-primary text-primary-foreground rounded-md text-[13px] font-semibold hover:bg-primary/90 transition-colors disabled:opacity-40"
        >
          {statusLoading ? 'Guardando…' : selectedEstado === 'convertido' && lead.estado !== 'convertido' ? 'Convertir lead' : 'Actualizar'}
        </button>
      </div>

      <div className="bg-card p-4 rounded-lg border border-border">
        <h3 className="text-[13px] font-semibold mb-2 flex items-center gap-1.5">
          <Lightning size={14} weight="regular" className="text-muted-foreground" /> Acciones rápidas
        </h3>
        <div className="space-y-2">
          <button
            onClick={onOpenInteraction}
            className="w-full h-9 rounded-md border border-border bg-card text-[13px] font-semibold hover:bg-muted transition-colors flex items-center justify-center gap-2"
          >
            <Phone size={14} weight="bold" /> Registrar interacción
          </button>
          <button
            onClick={onOpenReminder}
            className="w-full h-9 rounded-md border border-border bg-card text-[13px] font-semibold hover:bg-muted transition-colors flex items-center justify-center gap-2"
          >
            <CalendarCheck size={14} weight="bold" /> Programar recordatorio
          </button>
          {/* También la líder de equipo, dentro del suyo (Diego, 25/11/2026). */}
          {veGestoras && can('leads.assign') && (
            <button
              onClick={onOpenReassign}
              className="w-full h-9 rounded-md border border-border bg-card text-[13px] font-semibold hover:bg-muted transition-colors flex items-center justify-center gap-2"
            >
              <Users size={14} weight="bold" /> Reasignar
            </button>
          )}
          {/* Como siempre (#423: «nada nuevo en pantalla»), al admin con `leads.edit`.
              Sin `leads.edit` ya no se esconde: sale apagado y dice qué permiso falta
              (gemela de CRM#1341). */}
          {onOpenMerge && (porQueNoFusionar || isAdmin) && (porQueNoFusionar ? (
            <AccionNoPermitida porque={porQueNoFusionar} testId="fusionar-no-permitido"
              className="w-full h-9 rounded-md border border-border bg-card text-[13px] font-semibold flex items-center justify-center gap-2">
              <GitMerge size={14} weight="bold" /> Fusionar duplicado
            </AccionNoPermitida>
          ) : (
            <button
              onClick={onOpenMerge}
              title="Fusionar este lead con un duplicado (combina interacciones, recordatorios, ventas, etc)"
              className="w-full h-9 rounded-md border border-border bg-card text-[13px] font-semibold hover:bg-muted transition-colors flex items-center justify-center gap-2"
            >
              <GitMerge size={14} weight="bold" /> Fusionar duplicado
            </button>
          ))}
        </div>
      </div>

      <div className="bg-card p-4 rounded-lg border border-border">
        <h3 className="text-[13px] font-semibold mb-2 flex items-center gap-1.5">
          <ChartPieSlice size={14} weight="regular" className="text-muted-foreground" /> Resumen
        </h3>
        <div className="space-y-2 text-[13px]">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Interacciones</span>
            <span className="font-semibold">{interacciones.length}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Recordatorios</span>
            <span className="font-semibold">{reminders.length}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Cambios de estado</span>
            <span className="font-semibold">{(lead.statusHistory || []).length}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Canal</span>
            <span className="font-semibold">{(lead.origen && CANAL_LABELS[lead.origen]) || lead.origen || '—'}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
