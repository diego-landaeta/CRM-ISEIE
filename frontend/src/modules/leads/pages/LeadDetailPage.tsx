import { useState, useEffect, useRef } from 'react';
import type { LeadStatus } from '@/shared/types';
import { useParams, useNavigate } from 'react-router-dom';
import { useLeadDetail } from '../hooks/useLeads';
import ConversionsTab from '@/modules/conversions/components/ConversionsTab';
import { useAuth } from '@/contexts/AuthContext';
import client from '@/shared/api/client';
import { toast } from '@/shared/hooks/useToast';
import { ArrowClockwise, CurrencyEur, WarningCircle } from '@phosphor-icons/react';
import { STATUS_LABELS as ESTADO_LABELS } from '@/shared/components/ui/StatusBadge';
import EmptyState from '@/shared/components/ui/EmptyState';
import LeadHeaderCard from '../components/lead-detail/LeadHeaderCard';
import LeadInfoCard from '../components/lead-detail/LeadInfoCard';
import LeadProductsCard from '../components/lead-detail/LeadProductsCard';
import AgendaDelProspecto from '@/modules/proceso/components/AgendaDelProspecto';
import ConvocatoriasDelProspecto from '@/modules/convocatorias/components/ConvocatoriasDelProspecto';
import FeedbackDeLaFicha from '@/modules/feedback/components/FeedbackDeLaFicha';
import { PROCESO_EN_PRUEBAS } from '@/shared/lib/enPruebas';
import LeadUtmsCard from '../components/lead-detail/LeadUtmsCard';
import LeadInteractionsCard, { InteractionDialog } from '../components/lead-detail/LeadInteractionsCard';
import LeadRemindersCard, { ReminderDialog } from '../components/lead-detail/LeadRemindersCard';
import LeadTimelineCard from '../components/lead-detail/LeadTimelineCard';
import LeadSidebar from '../components/lead-detail/LeadSidebar';
import LeadLossDialog from '../components/lead-detail/LeadLossDialog';
import LeadReassignDialog from '../components/lead-detail/LeadReassignDialog';
import usePermission from '@/shared/hooks/usePermission';
import MergeLeadDialog from '../components/MergeLeadDialog';
import LeadEmailDialog from '../components/LeadEmailDialog';
import LeadEmailsCard from '../components/LeadEmailsCard';
import EnrollSequenceModal from '../components/EnrollSequenceModal';
// Links de pago (#407, gemela de CRM#680): solo en pruebas; en producción la tarjeta se esconde sola.
import LinksDePagoCard from '@/modules/links-pago/components/LinksDePagoCard';
import OtrosPagadoresCard from '../components/OtrosPagadoresCard';
import ImpagoFichaCard from '@/modules/impagos/components/ImpagoFichaCard';
import { usePorQueNo } from '@/shared/lib/faltaPermiso';

function LoadingSkeleton() {
  return (
    <div className="space-y-6">
      <div className="w-24 h-4 bg-muted rounded animate-pulse" />
      <div className="flex items-center gap-4 animate-pulse">
        <div className="w-12 h-12 rounded-full bg-muted" />
        <div>
          <div className="w-40 h-6 bg-muted rounded mb-2" />
          <div className="w-24 h-4 bg-muted rounded" />
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-5">
          <div className="bg-card p-6 rounded-lg border border-border animate-pulse">
            <div className="w-32 h-5 bg-muted rounded mb-5" />
            <div className="grid grid-cols-2 gap-5">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i}>
                  <div className="w-16 h-3 bg-muted rounded mb-2" />
                  <div className="w-28 h-4 bg-muted rounded" />
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="bg-card p-5 rounded-lg border border-border animate-pulse">
              <div className="w-24 h-4 bg-muted rounded mb-3" />
              <div className="w-full h-11 bg-muted rounded-md" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function LeadDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { can } = usePermission();
  // Por qué no se puede gestionar una venta, para enseñar sus botones apagados (gemela de CRM#1341).
  const porQueNoDe = usePorQueNo();
  const {
    lead, timeline, interacciones, reminders, utms, loading, error, errorStatus, refetch,
    updateStatus, addInteraction: addInteractionRaw, addReminder: addReminderRaw,
    completeReminder: completeReminderRaw, reassign: reassignRaw, updateLead: updateLeadRaw,
  } = useLeadDetail(id);

  // Wrappers que descartan el ApiResponse para compatibilidad con sub-componentes
  // que esperan Promise<void>.
  const addInteraction = async (tipo: 'whatsapp' | 'llamada' | 'email' | 'nota', nota: string, fecha?: string): Promise<void> => {
    await addInteractionRaw(tipo, nota, fecha);
  };
  const addReminder = async (fecha: string, nota: string): Promise<void> => {
    await addReminderRaw(fecha, nota);
  };
  const completeReminder = async (remId: number): Promise<void> => {
    await completeReminderRaw(remId);
  };
  const reassign = async (responsable_id: number): Promise<void> => {
    await reassignRaw(responsable_id);
  };
  const updateLead = async (fields: Partial<import('@/shared/types').Lead>): Promise<void> => {
    await updateLeadRaw(fields);
  };

  const [selectedEstado, setSelectedEstado] = useState<LeadStatus | ''>('');
  const [statusLoading, setStatusLoading] = useState(false);
  const [lossOpen, setLossOpen] = useState(false);
  const [gestores, setGestores] = useState([]);
  const scrollTimeoutRef = useRef(null);

  useEffect(() => () => {
    if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
  }, []);

  const [interactionOpen, setInteractionOpen] = useState(false);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [reassignOpen, setReassignOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  // Con qué plantilla se abre el correo. Solo cuando se pide desde el paso
  // del proceso: escrito a pelo, la ventana sigue empezando en blanco.
  const [plantillaCorreo, setPlantillaCorreo] = useState<number | null>(null);
  const [emailRefreshKey, setEmailRefreshKey] = useState(0);
  const [enrollOpen, setEnrollOpen] = useState(false);

  const isAdmin = user?.role === 'superadmin' || user?.role === 'admin';

  // Las gestoras para «Reasignar»: por permiso y alcance, no por rol (Diego,
  // 25/11/2026). La líder de equipo tenía el botón (`leads.assign`) y la lista
  // vacía; el servidor le da ella y su equipo (`equipos.su_equipo`).
  const { veGestoras } = usePermission();
  useEffect(() => {
    if (!veGestoras || gestores.length > 0) return;
    // alcance=comercial: a quien lleva un equipo, solo su equipo (QA 09/11/2026).
    client.get('/users?limit=100&alcance=comercial')
      .then((res) => { if (res.success) setGestores(res.data || []); })
      .catch(() => {});
  }, [veGestoras, gestores.length]);

  useEffect(() => {
    if (lead?.estado && !selectedEstado) {
      setSelectedEstado(lead.estado);
    }
  }, [lead, selectedEstado]);

  async function handleEstadoUpdate() {
    if (!selectedEstado || selectedEstado === lead.estado) return;

    if (selectedEstado === 'convertido') {
      toast({
        title: 'Registra la compra',
        description: 'Ve al apartado "Historial de compras" más abajo y registra la conversión con importe y método de pago.',
      });
      if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
      scrollTimeoutRef.current = setTimeout(() => {
        document.querySelector('[data-section="compras"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 100);
      return;
    }
    if (selectedEstado === 'no_interesado') {
      setLossOpen(true);
      return;
    }

    setStatusLoading(true);
    try {
      await updateStatus(selectedEstado, `Cambio manual a ${ESTADO_LABELS[selectedEstado]}`);
      toast({ title: 'Estado actualizado', description: `Cambiado a ${ESTADO_LABELS[selectedEstado]}` });
    } catch (err) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setStatusLoading(false);
    }
  }

  async function handleLossConfirm(reason) {
    if (!reason) return;
    setStatusLoading(true);
    try {
      await updateStatus('no_interesado', reason);
      toast({ title: 'Lead marcado como no interesado', description: `Motivo: ${reason}` });
      setLossOpen(false);
    } catch (err) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      setStatusLoading(false);
    }
  }

  if (loading) return <LoadingSkeleton />;

  if (error || !lead) {
    // Un 403 es que el prospecto es de otra gestora: «Reintentar» no lo cambia
    // (UX 28/11, #1269). Se dice tal cual y sin ese botón.
    const sinPermiso = errorStatus === 403;
    return (
      <EmptyState
        icon={WarningCircle}
        title={sinPermiso ? 'No puedes abrir este prospecto' : error ? 'No se pudo cargar el prospecto' : 'Prospecto no encontrado'}
        description={error || 'El prospecto que buscas ya no existe o no tienes permisos para verlo.'}
        action={
          <div className="flex items-center justify-center gap-2">
            <button
              onClick={() => navigate('/leads')}
              className="text-sm font-semibold text-primary hover:underline focus:outline-none focus:ring-2 focus:ring-primary/40 focus:ring-offset-2 rounded px-2 py-1"
            >
              Volver a Prospectos
            </button>
            {error && !sinPermiso && (
              <button
                onClick={() => refetch()}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-muted-foreground hover:text-foreground border border-border bg-card px-3 py-1.5 rounded-lg hover:bg-muted transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40 focus:ring-offset-2"
              >
                <ArrowClockwise size={12} weight="bold" /> Reintentar
              </button>
            )}
          </div>
        }
        className="py-24"
      />
    );
  }

  // Como en el 360 (CRM#1341): con el permiso, y suya o de admin. El servidor ya
  // pedía `conversions.edit` para editarla; ahora la pantalla lo sabe antes.
  const gestionaVentas = can('conversions.edit') && (user?.role === 'admin' || user?.role === 'superadmin' || lead.responsable_id === user?.id);

  return (
    /* El margen de scroll de lo que señala el recorrido de la ficha (#619): la
       barra fija de arriba le tapaba el principio al subir. */
    <div className="space-y-5 [&_[data-recorrido]]:scroll-mt-40 max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <LeadLossDialog
        open={lossOpen}
        onClose={() => setLossOpen(false)}
        onConfirm={handleLossConfirm}
        loading={statusLoading}
      />
      <InteractionDialog
        open={interactionOpen}
        onClose={() => setInteractionOpen(false)}
        onSubmit={addInteraction}
      />
      <ReminderDialog
        open={reminderOpen}
        onClose={() => setReminderOpen(false)}
        onSubmit={addReminder}
      />
      <LeadReassignDialog
        open={reassignOpen}
        gestores={gestores}
        onClose={() => setReassignOpen(false)}
        onSubmit={reassign}
      />
      <MergeLeadDialog
        open={mergeOpen}
        winner={lead}
        projectId={lead.project_id}
        onClose={() => setMergeOpen(false)}
        onMerged={() => { setMergeOpen(false); refetch?.(); }}
      />
      <LeadEmailDialog
        open={emailOpen}
        plantillaId={plantillaCorreo}
        leadId={lead.id}
        leadName={lead.nombre}
        leadEmail={lead.email}
        onClose={() => { setEmailOpen(false); setPlantillaCorreo(null); }}
        onSent={() => setEmailRefreshKey(k => k + 1)}
      />
      <EnrollSequenceModal
        open={enrollOpen}
        leadId={lead.id}
        onClose={() => setEnrollOpen(false)}
        onEnrolled={() => setEnrollOpen(false)}
      />

      <LeadHeaderCard
        lead={lead}
        isAdmin={isAdmin}
        onReassign={() => setReassignOpen(true)}
        onBack={() => navigate('/leads')}
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4">
          <LeadInfoCard lead={lead} onUpdate={updateLead}
            onLlamada={(nota) => addInteraction('llamada', nota)}
            onWhatsapp={(nota) => addInteraction('whatsapp', nota)} />
          {/* El correo de «¿por qué has desistido?» y lo que contestó (#169).
              El aviso «Te han contestado al feedback» trae aquí, no al panel
              lateral: sin esto, la gestora llegaba y no veía la respuesta (#593). */}
          <FeedbackDeLaFicha leadId={lead.id} />
          {/* El proceso de ventas, fuera de produccion hasta aprobarlo (28/09). */}
          {PROCESO_EN_PRUEBAS && (
          <AgendaDelProspecto
            leadId={lead.id}
            projectId={lead.project_id}
            nombreProyecto={lead.proyecto_nombre}
            datos={{
              nombre: lead.nombre,
              email: lead.email,
              telefono: lead.telefono,
              producto: lead.producto_nombre,
              inicio: lead.fecha_inicio_texto,
              cierre: lead.fecha_cierre_convocatoria,
            }}
            // Queda en su historial, pero como NOTA: copiar no es contactar, y
            // el recuento de contactos —el que cierra el paso— no suma notas.
            alCopiar={(nombre) => addInteraction('nota', `Copiado el mensaje «${nombre}»`)}
            // El correo del paso: se abre la ventana de siempre, pero con su
            // plantilla ya elegida. Antes había que acordarse de cuál de las
            // tres de la lista era la de este paso.
            alCorreo={(plantilla) => { setPlantillaCorreo(plantilla.id); setEmailOpen(true); }}
          />
          )}
          <LeadProductsCard leadId={lead.id} projectId={lead.project_id} isAdmin={isAdmin} />
          <ConvocatoriasDelProspecto leadId={lead.id} projectId={lead.project_id} />
          <LeadUtmsCard utms={utms} leadOrigen={lead.origen} />
          <LeadInteractionsCard
            interacciones={interacciones}
            onOpen={() => setInteractionOpen(true)}
          />
          <LeadEmailsCard
            leadId={lead.id}
            hasEmail={!!lead.email}
            onCompose={() => setEmailOpen(true)}
            onEnrollSequence={() => setEnrollOpen(true)}
            refreshKey={emailRefreshKey}
          />
          <LinksDePagoCard projectId={lead.project_id} leadId={lead.id} productoId={lead.producto_interes_id} />
          <OtrosPagadoresCard leadId={lead.id} emailDeLaFicha={lead.email} />
          <ImpagoFichaCard leadId={lead.id} />
          <div data-section="compras" data-recorrido="ficha-ventas" className="bg-card p-5 rounded-lg border border-border">
            <h3 className="font-semibold mb-3 flex items-center gap-2">
              <CurrencyEur size={16} weight="regular" /> Historial de compras
            </h3>
            <ConversionsTab
              lead={lead}
              projectId={lead.project_id}
              canManage={gestionaVentas}
              porQueNoBorrar={porQueNoDe('conversions.delete', 'borrar ventas')}
              porQueNo={gestionaVentas ? null : (porQueNoDe('conversions.edit', 'editar ventas') || 'Es una venta de otra gestora: la gestiona ella o un admin de su campus. Si hay que cambiar algo, pídeselo.')}
            />
          </div>
          <LeadRemindersCard
            reminders={reminders}
            onOpen={() => setReminderOpen(true)}
            onComplete={completeReminder}
          />
          <LeadTimelineCard timeline={timeline} />
        </div>

        <LeadSidebar
          lead={lead}
          interacciones={interacciones}
          reminders={reminders}
          isAdmin={isAdmin}
          selectedEstado={selectedEstado}
          onSelectedEstadoChange={setSelectedEstado}
          statusLoading={statusLoading}
          onEstadoUpdate={handleEstadoUpdate}
          onOpenInteraction={() => setInteractionOpen(true)}
          onOpenReminder={() => setReminderOpen(true)}
          onOpenReassign={() => setReassignOpen(true)}
          onOpenMerge={() => setMergeOpen(true)}
        />
      </div>
    </div>
  );
}
