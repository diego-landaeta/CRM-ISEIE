import { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useLeadDetail } from '../hooks/useLeads';
import ConversionsTab from '@/modules/conversions/components/ConversionsTab';
import { useAuth } from '@/contexts/AuthContext';
import usePermission from '@/shared/hooks/usePermission';
import client from '@/shared/api/client';
import { toast } from '@/shared/hooks/useToast';
import { ArrowClockwise, WarningCircle } from '@phosphor-icons/react';
import EmptyState from '@/shared/components/ui/EmptyState';
import FichaCabecera from '../components/lead-detail/FichaCabecera';
import FichaEtapas from '../components/lead-detail/FichaEtapas';
import FichaActividad, { type PestanaFicha, type QuePosponer } from '../components/lead-detail/FichaActividad';
import FichaColumnaDatos, { SinMarco } from '../components/lead-detail/FichaColumnaDatos';
import FichaMovil, { type PestanaMovil } from '../components/lead-detail/FichaMovil';
import useEsMovil from '@/shared/hooks/useEsMovil';
import SeccionPlegable from '@/shared/components/ui/SeccionPlegable';
import AvanceMoodleBloque from '@/modules/clients/components/AvanceMoodle';
import { cuotaVencida, useResumenDeLaFicha } from '../hooks/useResumenDeLaFicha';
import LeadInfoCard from '../components/lead-detail/LeadInfoCard';
import LeadProductsCard from '../components/lead-detail/LeadProductsCard';
// El proceso comercial de esta persona: que paso le toca y por donde va.
import AgendaDelProspecto from '@/modules/proceso/components/AgendaDelProspecto';
// Las becas de esta persona: a cual se le ofrecio y en que quedo.
import ConvocatoriasDelProspecto from '@/modules/convocatorias/components/ConvocatoriasDelProspecto';
import FeedbackDeLaFicha from '@/modules/feedback/components/FeedbackDeLaFicha';
import { PROCESO_EN_PRUEBAS } from '@/shared/lib/enPruebas';
import LeadUtmsCard from '../components/lead-detail/LeadUtmsCard';
import { InteractionDialog } from '../components/lead-detail/LeadInteractionsCard';
import LeadRemindersCard, { ReminderDialog } from '../components/lead-detail/LeadRemindersCard';
import LeadReassignDialog from '../components/lead-detail/LeadReassignDialog';
import MergeLeadDialog from '../components/MergeLeadDialog';
import LeadEmailDialog from '../components/LeadEmailDialog';
import LeadEmailsCard from '../components/LeadEmailsCard';
import EnrollSequenceModal from '../components/EnrollSequenceModal';
// Links de pago (#407, gemela de CRM#680): solo en pruebas; en producción la tarjeta se esconde sola.
import CrearLinkAsistente from '@/modules/links-pago/components/CrearLinkAsistente';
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
  const { can, veGestoras } = usePermission();
  // Por qué no se puede gestionar una venta, para enseñar sus botones apagados (gemela de CRM#1341).
  const porQueNoDe = usePorQueNo();
  const {
    lead, timeline, interacciones, reminders, utms, loading, error, errorStatus, refetch,
    addInteraction: addInteractionRaw, addReminder: addReminderRaw,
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

  const [gestores, setGestores] = useState([]);
  // La pestaña de la derecha: «Todo» al entrar.
  const [pestana, setPestana] = useState<PestanaFicha>('todo');
  const resumen = useResumenDeLaFicha(lead?.id);
  // En el móvil la ficha es otra (gemela de CRM#1441): la persona, cuatro botones y cuatro pestañas.
  const esMovil = useEsMovil();
  const [pestanaMovil, setPestanaMovil] = useState<PestanaMovil>('resumen');
  // «Datos de contacto», desde el «⋮» del móvil.
  const [datosAbiertos, setDatosAbiertos] = useState(false);

  const [interactionOpen, setInteractionOpen] = useState(false);
  // Ctrl K lleva aquí con una acción ya elegida (gemela de CRM#1441): «?accion=nota» abre la nota y
  // «?accion=cobrar», el link de pago. Se hace una vez y se quita de la dirección.
  const [params, setParams] = useSearchParams();
  const [cobrarDesdeBuscador, setCobrarDesdeBuscador] = useState(false);
  useEffect(() => {
    const accion = params.get('accion');
    if (!accion) return;
    if (accion === 'nota') setInteractionOpen(true);
    if (accion === 'cobrar' && can('links_pago.crear')) setCobrarDesdeBuscador(true);
    const resto = new URLSearchParams(params);
    resto.delete('accion');
    setParams(resto, { replace: true });
  }, [params, setParams, can]);
  const [reminderOpen, setReminderOpen] = useState(false);
  // Lo que se pospone desde «Pendiente» (CLICK-PATH-002): con qué nota se abre el
  // recordatorio y cuál se da por hecho al guardarlo. Null: «Programar recordatorio».
  const [posponiendo, setPosponiendo] = useState<QuePosponer | null>(null);
  function posponer(que: QuePosponer) { setPosponiendo(que); setReminderOpen(true); }
  async function guardarRecordatorio(fecha: string, nota: string) {
    const que = posponiendo;
    // El de una cuota lleva su nota delante, aunque se haya cambiado: es lo que la aparta del bloque.
    const texto = que?.cuota && !nota.startsWith(que.cuota) ? `${que.cuota}${nota.trim() ? ` · ${nota.trim()}` : ''}` : nota;
    // El de useLeadDetail, que devuelve la respuesta (el envoltorio de arriba la tira).
    const res = await addReminderRaw(fecha, texto);
    if (res?.success === false) throw new Error(res?.error || 'No se pudo programar el recordatorio');
    if (que?.recordatorioId) await completeReminder(que.recordatorioId);
  }
  const [reassignOpen, setReassignOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [emailOpen, setEmailOpen] = useState(false);
  // Con qué plantilla se abre el correo. Solo cuando se pide desde el paso
  // del proceso: escrito a pelo, la ventana sigue empezando en blanco.
  const [plantillaCorreo, setPlantillaCorreo] = useState<number | null>(null);
  const [emailRefreshKey, setEmailRefreshKey] = useState(0);
  const [enrollOpen, setEnrollOpen] = useState(false);
  // Las secciones de abajo salen si tienen algo: cuántos programas y correos hay al cargar.
  const [cuentaInteres, setCuentaInteres] = useState<number | null>(null);
  const [cuentaCorreos, setCuentaCorreos] = useState<number | null>(null);
  // Cuántas veces se ha pedido desde el «⋮»: cada vez abre la sección otra vez, aunque
  // se haya plegado entre medias (antes, la segunda vez no hacía nada).
  const [verInteres, setVerInteres] = useState(0);
  // Desde el «⋮»: abre la sección y la trae a la vista, que está al final de la columna.
  useEffect(() => {
    if (verInteres) document.getElementById('ficha-interes')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [verInteres]);

  const isAdmin = user?.role === 'superadmin' || user?.role === 'admin';

  // Las gestoras para «Reasignar»: por permiso y alcance, no por rol (Diego,
  // 25/11/2026). La líder de equipo tenía el botón (`leads.assign`) y la lista
  // vacía; el servidor le da ella y su equipo (`equipos.su_equipo`).
  useEffect(() => {
    if (!veGestoras || gestores.length > 0) return;
    // alcance=comercial: a quien lleva un equipo, solo su equipo (QA 09/11/2026).
    client.get('/users?limit=100&alcance=comercial')
      .then((res) => { if (res.success) setGestores(res.data || []); })
      .catch(() => {});
  }, [veGestoras, gestores.length]);

  // «Convertido» se marca registrando la venta: lleva a «Pagos», donde está «Registrar venta».
  function irARegistrarVenta() {
    setPestana('pagos');
    setPestanaMovil('cuotas');
    toast({ title: 'Registra la compra', description: 'En «Pagos», registra la venta con su importe y la forma de pago.' });
  }

  // El esqueleto solo mientras no hay persona (CLICK-PATH-006): cada nota, llamada,
  // recordatorio o cambio de estado vuelve a pedir la ficha, y con el esqueleto se
  // desmontaba entera (se plegaban las secciones y se volvía arriba).
  if (loading && !lead) return <LoadingSkeleton />;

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

  // Lo decide el servidor (alcance real, incluido el equipo de una líder):
  // ver el mismo comentario en ClientDetailPage.tsx / CRM#1220.
  const gestionaVentas = user?.role === 'admin' || user?.role === 'superadmin' || !!lead.puede_gestionar_venta;

  const interes = (
    <>
      {/* Montadas siempre (cargan solas), pero solo se ven si tienen algo. Añadir un
          programa se pide desde el «⋮» de la cabecera; un correo, desde «Enviar correo». */}
      <div id="ficha-interes" className={cuentaInteres || verInteres ? 'scroll-mt-40' : 'hidden'}>
        <SeccionPlegable key={`interes-${verInteres}`} titulo="Interés y becas" abierta={verInteres > 0}>
          <SinMarco><LeadProductsCard leadId={lead.id} projectId={lead.project_id} isAdmin={isAdmin} alCargar={setCuentaInteres} /></SinMarco>
        </SeccionPlegable>
      </div>
    </>
  );
  const recordatorios = (
    <>
      {reminders.length > 0 && (
        <SeccionPlegable titulo={`Recordatorios${reminders.filter((x) => !x.completado).length ? ` · ${reminders.filter((x) => !x.completado).length}` : ''}`} abierta={false}>
          <SinMarco><LeadRemindersCard reminders={reminders} onOpen={() => setReminderOpen(true)} onComplete={completeReminder} /></SinMarco>
        </SeccionPlegable>
      )}
    </>
  );
  const correos = (
    <SeccionPlegable titulo="Correos" abierta={false} className={cuentaCorreos ? undefined : 'hidden'}>
      <SinMarco><LeadEmailsCard leadId={lead.id} hasEmail={!!lead.email} onCompose={() => setEmailOpen(true)} onEnrollSequence={() => setEnrollOpen(true)} refreshKey={emailRefreshKey} alCargar={setCuentaCorreos} /></SinMarco>
    </SeccionPlegable>
  );
  const extras = <>{interes}{recordatorios}{correos}</>;

  const pagos = (
    <>
      {/* El correo de «¿por qué has desistido?» y lo que contestó (#169, #593). */}
      <div data-section="compras">
        <ConversionsTab
          lead={lead}
          projectId={lead.project_id}
          canManage={gestionaVentas}
          porQueNoBorrar={porQueNoDe('conversions.delete', 'borrar ventas')}
          porQueNo={gestionaVentas ? null : (lead.motivo_no_gestionar_venta || 'Es una venta de otra gestora: la gestiona ella o un admin de su campus. Si hay que cambiar algo, pídeselo.')}
          // Lo que se cobra o se borra aquí, a la cabecera y a la columna (CLICK-PATH-005).
          alCambiar={resumen.recargar}
        />
      </div>
      <LinksDePagoCard projectId={lead.project_id} leadId={lead.id} productoId={lead.producto_interes_id} />
      <ImpagoFichaCard leadId={lead.id} alCambiar={resumen.recargar} />
      <OtrosPagadoresCard leadId={lead.id} emailDeLaFicha={lead.email} />
      <ConvocatoriasDelProspecto leadId={lead.id} projectId={lead.project_id} />
    </>
  );

  const contacto = <LeadInfoCard lead={lead} onUpdate={updateLead} campana={utms?.utm_campaign} detalleOrigen={<LeadUtmsCard utms={utms} leadOrigen={lead.origen} />} />;
  // El proceso de ventas, fuera de produccion hasta aprobarlo (28/09).
  const proceso = PROCESO_EN_PRUEBAS ? (
    <AgendaDelProspecto
      enSeccion
      leadId={lead.id}
      contactos={interacciones?.length || 0}
      // Marcar un paso mueve el estado del prospecto: sin esto la
      // cabecera seguiria diciendo el de antes hasta recargar.
      alCambiar={() => refetch?.()}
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
      // El correo del paso: la ventana de siempre, con su plantilla ya elegida.
      alCorreo={(plantilla) => { setPlantillaCorreo(plantilla.id); setEmailOpen(true); }}
    />
  ) : null;
  const campus = <AvanceMoodleBloque datos={resumen.campus} cargando={resumen.cargando} error={null} onActualizar={resumen.recargar} />;
  const feedback = <FeedbackDeLaFicha leadId={lead.id} />;

  return (
    /* El margen de scroll de lo que señala el recorrido de la ficha (#619). La ficha
       ocupa todo el hueco, sin el margen de las demás pantallas: dos columnas que
       llegan a los bordes, como una sola hoja. */
    <div className="-m-4 bg-lienzo lg:-m-6 [&_[data-recorrido]]:scroll-mt-40 max-sm:[&_[data-recorrido]]:scroll-mt-64">
      {cobrarDesdeBuscador && lead && (
        <CrearLinkAsistente
          leadId={lead.id}
          conversionId={null}
          onClose={() => setCobrarDesdeBuscador(false)}
          onCreado={(l) => window.dispatchEvent(new CustomEvent('links-pago:creado', { detail: l }))}
        />
      )}
      <InteractionDialog
        open={interactionOpen}
        onClose={() => setInteractionOpen(false)}
        onSubmit={addInteraction}
      />
      <ReminderDialog
        open={reminderOpen}
        onClose={() => { setReminderOpen(false); setPosponiendo(null); }}
        onSubmit={guardarRecordatorio}
        notaInicial={posponiendo?.nota}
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

      <FichaCabecera
        lead={lead}
        isAdmin={isAdmin}
        onEstadoCambiado={() => refetch?.()}
        onConvertir={irARegistrarVenta}
        onNota={() => setInteractionOpen(true)}
        onRecordatorio={() => setReminderOpen(true)}
        onCorreo={() => setEmailOpen(true)}
        onReasignar={() => setReassignOpen(true)}
        onFusionar={() => setMergeOpen(true)}
        onInteres={() => { setVerInteres((n) => n + 1); setPestanaMovil('resumen'); }}
        // Lo que hay que resolver ya sale en la píldora, en vez del estado.
        aviso={resumen.cuotas.some((c) => cuotaVencida(c)) ? { texto: 'Cuota vencida', clase: 'bg-destructive-soft text-destructive-soft-foreground' } : null}
        onLlamada={(nota) => addInteraction('llamada', nota)}
        onWhatsapp={(nota) => addInteraction('whatsapp', nota)}
        movil={esMovil}
        onDatos={() => setDatosAbiertos(true)}
      />

      {esMovil ? (
        <FichaMovil
          lead={lead}
          resumen={resumen}
          reminders={reminders}
          interacciones={interacciones}
          timeline={timeline}
          pestana={pestanaMovil}
          onPestana={setPestanaMovil}
          onEstadoCambiado={() => refetch?.()}
          onConvertir={irARegistrarVenta}
          onNota={() => setInteractionOpen(true)}
          onPosponer={posponer}
          onRecordatorioHecho={completeReminder}
          onFusionar={() => setMergeOpen(true)}
          onLlamada={(nota) => addInteraction('llamada', nota)}
          onWhatsapp={(nota) => addInteraction('whatsapp', nota)}
          feedback={feedback}
          proceso={proceso}
          interes={interes}
          pagos={pagos}
          campus={campus}
          recordatorios={recordatorios}
          correos={correos}
          contacto={contacto}
          datosAbiertos={datosAbiertos}
          onCerrarDatos={() => setDatosAbiertos(false)}
        />
      ) : (
      <>
      <FichaEtapas lead={lead} resumen={resumen} />

      <div className="grid lg:grid-cols-[380px_1fr]">
        <div className="min-w-0 border-border lg:border-r">
          <FichaColumnaDatos
            lead={lead}
            resumen={resumen}
            contacto={contacto}
            proceso={proceso}
            extras={extras}
            onVerPagos={() => setPestana('pagos')}
            onVerCampus={() => setPestana('campus')}
            onFusionar={() => setMergeOpen(true)}
          />
        </div>
        <div className="min-w-0">
          {/* El correo de «¿por qué has desistido?» y lo que contestó (#169): el aviso
              «Te han contestado al feedback» trae aquí, y se tiene que ver al entrar (#593). */}
          <div className="px-7 empty:hidden [&>*]:mt-4">{feedback}</div>
          <FichaActividad
            pestana={pestana}
            onPestana={setPestana}
            interacciones={interacciones}
            timeline={timeline}
            reminders={reminders}
            resumen={resumen}
            pagos={pagos}
            campus={campus}
            onNuevaInteraccion={() => setInteractionOpen(true)}
            onPosponer={posponer}
            onRecordatorioHecho={completeReminder}
          />
        </div>
      </div>
      </>
      )}
    </div>
  );
}
