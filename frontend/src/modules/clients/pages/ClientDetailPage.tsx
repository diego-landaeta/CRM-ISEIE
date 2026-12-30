// @ts-nocheck — Migración piloto a TypeScript (CRM-207). El archivo está
// renombrado a .tsx, types principales (Lead, Conversion) declarados en
// `useState<...>(...)` arriba, pero el archivo consume varios componentes UI
// que aún están en .jsx con tipos inferidos demasiado estrictos. La
// migración completa de los componentes UI compartidos es follow-up.
import NombreGestora from '@/shared/components/ui/NombreGestora';

import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import type { Lead, Conversion } from '@/shared/types';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { abrirChatCrm } from '@/shared/lib/abrirChatCrm';
import client from '@/shared/api/client';
import { formatDate, formatCurrency } from '@/shared/lib/format';
import { useAuth } from '@/contexts/AuthContext';
import usePermission from '@/shared/hooks/usePermission';
import { useProjectContext } from '@/contexts/ProjectContext';
import { conversionsApi } from '@/modules/conversions/api/conversions.api';
import { toast } from '@/shared/hooks/useToast';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import EmptyState from '@/shared/components/ui/EmptyState';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import Pestanas from '@/shared/components/ui/Pestanas';
import MenuAcciones, { OPCION, OpcionMenu, SeparadorMenu } from '@/shared/components/ui/MenuAcciones';
import { Button } from '@/shared/components/ui/button';
import { cn } from '@/shared/lib/utils';
import {
  WhatsappLogo, EnvelopeSimple, Phone, ArrowSquareOut,
  ShoppingCart, CheckCircle, WarningCircle,
  Note, ChatCircleDots, User, PencilSimple, Trash, GitMerge,
} from '@phosphor-icons/react';
import ChannelBadge from '@/shared/components/ui/ChannelBadge';
import { useAvanceMoodle } from '../hooks/useAvanceMoodle';
import AvanceMoodleBloque from '../components/AvanceMoodle';
// #791: el diploma (datos pedidos, contestados o emitido).
import DiplomaDelAlumno from '../components/DiplomaDelAlumno';
// Apostilla de La Haya (gemela de CRM#1130): el bloque sale solo si el cliente tiene alguna.
import ApostillasBloque from '@/modules/apostillas/components/ApostillasBloque';
import { useSuspensionesMoodle } from '../hooks/useSuspensionesMoodle';
import SuspensionesMoodleBloque, { EtiquetaSuspendido } from '../components/SuspensionesMoodle';
import SuspenderAlumno from '../components/SuspenderAlumno';
import { usePorQueNo } from '@/shared/lib/faltaPermiso';
import GenerarDiplomaDelCliente from '@/modules/certifex/components/GenerarDiplomaDelCliente';

const ConversionDialog = lazy(() => import('@/modules/conversions/components/ConversionDialog'));
const ConversionsTab = lazy(() => import('@/modules/conversions/components/ConversionsTab'));
const LeadFormDialog = lazy(() => import('@/modules/leads/components/LeadFormDialog'));
const SoftDeleteDialog = lazy(() => import('@/modules/leads/components/SoftDeleteDialog'));
const MergeLeadDialog = lazy(() => import('@/modules/leads/components/MergeLeadDialog'));

const INTERACTION_ICONS = { llamada: Phone, email: EnvelopeSimple, whatsapp: WhatsappLogo, nota: Note };

// Con los centimos SIEMPRE. Esto son euros que alguien pago o que alguien debe,
// no una cifra de resumen: redondeando, una venta de 1.793,36 aparecia como
// 1.793 y una cuota de 896,68 como 897, que no es lo que dice la factura.
function fmt(n) {
  // Con los centimos SIEMPRE. Esto son euros que alguien pago o que alguien
  // debe, no una cifra de resumen: redondeando, una venta de 1.793,36 aparecia
  // como 1.793 y una cuota de 896,68 como 897, que no es lo que dice la factura.
  return formatCurrency(Number(n || 0));
}
// Las fechas de venta llegan como DATE («2026-10-12»): `new Date()` las lee
// en UTC y en Latinoamérica salían un día antes (#693). `formatDate` lee el día
// tal cual y, si trae hora, la respeta.
function fmtDate(d) {
  if (!d) return '—';
  return formatDate(d);
}
function fmtDateTime(d) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function cleanPhone(p) { return (p || '').replace(/[^\d+]/g, ''); }
function getInitials(name) {
  if (!name) return '??';
  return name.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2);
}

function InfoRow({ label, children }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <div className="text-sm font-medium text-foreground">{children}</div>
    </div>
  );
}

export default function ClientDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  // El chat se abre DENTRO del CRM, no en WhatsApp Web: asi queda registro y no
  // se abre por error la sesion personal del navegador.
  async function abrirChatAqui() {
    const destino = await abrirChatCrm({ leadId: lead?.id, telefono: lead?.telefono });
    if (!destino) {
      toast({
        title: 'No se ha podido abrir el chat',
        description: 'Comprueba en WhatsApp / Conexión que tu número sigue enlazado.',
        variant: 'destructive',
      });
      return;
    }
    navigate(destino);
  }
  const { user } = useAuth();
  // «Borrar cliente» pide su permiso (#423); `can` se usaba sin declararlo y la
  // ficha de un cliente reventaba («can is not defined») al abrirla un superadmin.
  const { can } = usePermission();
  const { activeProject } = useProjectContext();

  const [lead, setLead] = useState<Lead | null>(null);
  const [conversions, setConversions] = useState<Conversion[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [upsellOpen, setUpsellOpen] = useState<boolean>(false);
  const [editOpen, setEditOpen] = useState<boolean>(false);
  const [deleteOpen, setDeleteOpen] = useState<boolean>(false);
  const [mergeOpen, setMergeOpen] = useState<boolean>(false);
  const [tab, setTab] = useState<'compras' | 'interacciones' | 'recordatorios' | 'campus'>('compras');
  // Su avance en Moodle (#532). Se pide al abrir la ficha; la pestaña solo sale si el
  // servidor lo tiene encendido (el plugin del CRM aprobado en ese entorno).
  const avance = useAvanceMoodle(id);
  // Sus suspensiones en Moodle (gemela de CRM#531): solo lee el CRM; si está apagado, disponible: false.
  const suspensiones = useSuspensionesMoodle(id);
  const [suspendidaAqui, setSuspendidaAqui] = useState(false);

  // El gestor puede gestionar sus propios clientes (registrar pagos, fraccionar,
  // devoluciones). Admin/superadmin siempre. Para el resto, lo decide el
  // servidor con el alcance real (incluido el equipo de una líder) — no se
  // recalcula aquí, para no repetir el fallo de CRM#1220 con esta venta.
  const canManage = user?.role === 'admin'
    || user?.role === 'superadmin'
    || !!lead?.puede_gestionar_venta;
  const porQueNoDe = usePorQueNo();
  const porQueNoGestionar = canManage ? null
    : (lead?.motivo_no_gestionar_venta || 'Es una venta de otra gestora: la gestiona ella o un admin de su campus. Si hay que cambiar algo, pídeselo.');

  // Token de request: evita que la respuesta lenta de un cliente anterior pise
  // los datos del cliente actual al navegar rápido entre fichas.
  const reqIdRef = useRef(0);

  async function load() {
    const myReq = ++reqIdRef.current;
    setLoading(true);
    try {
      const [leadRes, convRes] = await Promise.all([
        client.get(`/leads/${id}`),
        conversionsApi.byLead(id),
      ]);
      if (reqIdRef.current !== myReq) return; // respuesta obsoleta: ignorar
      if (leadRes.success) setLead(leadRes.data);
      if (convRes.success) setConversions(convRes.data || []);
    } catch (err) {
      if (reqIdRef.current !== myReq) return;
      toast({ title: 'Error', description: err.message, variant: 'destructive' });
    } finally {
      if (reqIdRef.current === myReq) setLoading(false);
    }
  }

  // Limpiamos el cliente anterior al cambiar de id.
  useEffect(() => { setLead(null); setConversions([]); load(); }, [id]);

  if (loading) {
    return (
      <Pantalla className="pb-0">
        <div aria-busy="true" aria-live="polite">
          <div className="flex items-center gap-3 border-b border-border bg-card px-4 py-4 lg:px-6">
            <div className="h-12 w-12 rounded-full bg-muted animate-pulse" />
            <div className="h-4 w-48 rounded bg-muted animate-pulse" />
          </div>
          <div className="px-4 py-4 lg:px-6"><SkeletonTable rows={4} columns={3} /></div>
        </div>
      </Pantalla>
    );
  }

  if (!lead) {
    return (
      <EmptyState
        icon={WarningCircle}
        title="Cliente no encontrado"
        description="Es posible que haya sido eliminado o no tengas acceso al proyecto."
        action={
          <button
            onClick={() => navigate('/clients')}
            className="text-sm text-primary hover:underline focus:outline-none focus:ring-2 focus:ring-primary/40 rounded"
          >
            Volver a Clientes
          </button>
        }
      />
    );
  }

  const initials = getInitials(lead.nombre);
  const waPhone = cleanPhone(lead.telefono);

  const totalFacturado = conversions.reduce((s, c) => s + Number(c.importe_total || 0), 0);
  const totalPagado = conversions.reduce((s, c) => s + Number(c.importe_pagado || 0), 0);
  const totalPendiente = totalFacturado - totalPagado;
  const interacciones = lead.interactions || [];

  // Lo vencido, con la misma regla que la lista de compras: fecha de compromiso pasada y algo pendiente.
  const hayVencido = conversions.some((c) => {
    const pendiente = Number(c.importe_total || 0) - Number(c.importe_pagado || 0);
    return c.fecha_compromiso_pago && pendiente > 0 && new Date(c.fecha_compromiso_pago) < new Date();
  });
  const SECUNDARIO = 'inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-medium text-foreground transition-colors hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring/40';

  // La forma nueva (pasada 2, J3): la misma que la ficha del prospecto. El nombre y la
  // vuelta, en la barra; las cifras de borde a borde y los bloques separados por líneas.
  // Sin pb-24 (rediseño, 17/12): el rayo de atajos ya no flota y el hueco de la barra
  // de abajo del móvil lo deja AppLayout.
  return (
    <Pantalla className="pb-0">
      <PageHeader
        title={lead.nombre}
        backTo="/clients"
        backLabel="Clientes"
        actions={<>
          {waPhone && (
            <button type="button" onClick={abrirChatAqui} aria-label="Abrir el chat en el CRM" className={SECUNDARIO}>
              <WhatsappLogo size={16} />
              <span className="hidden sm:inline">WhatsApp</span>
            </button>
          )}
          {lead.email && (
            <a href={`mailto:${lead.email}`} aria-label="Enviar email" className={SECUNDARIO}>
              <EnvelopeSimple size={16} />
              <span className="hidden sm:inline">Email</span>
            </a>
          )}
          <Link
            to={`/leads/${lead.id}`}
            // En el móvil va en el «⋮», para que se lea el nombre.
            className={cn(SECUNDARIO, (canManage || (user?.role === 'superadmin' && can('clients.delete'))) && 'max-sm:hidden')}
            title="Ver ficha completa en Prospectos"
            aria-label="Ver ficha completa en Prospectos"
          >
            <ArrowSquareOut size={16} />
            <span className="hidden sm:inline">Ficha completa</span>
          </Link>
          {(canManage || (user?.role === 'superadmin' && can('clients.delete'))) && (
            <MenuAcciones etiqueta="Más acciones del cliente">
              <Link to={`/leads/${lead.id}`} role="menuitem" className={cn(OPCION, 'sm:hidden')}>
                <ArrowSquareOut size={16} /> Ficha completa
              </Link>
              {canManage && (
                <OpcionMenu icono={<PencilSimple size={16} />} onClick={() => setEditOpen(true)} ariaLabel="Editar datos del cliente" title="Editar nombre, email, teléfono, notas y campos personalizados">
                  Editar
                </OpcionMenu>
              )}
              {canManage && (
                <OpcionMenu icono={<GitMerge size={16} />} onClick={() => setMergeOpen(true)} ariaLabel="Fusionar cliente duplicado" title="Fusionar con otro cliente duplicado (mueve historial y elimina el duplicado)">
                  Fusionar
                </OpcionMenu>
              )}
              {user?.role === 'superadmin' && can('clients.delete') && (
                <>
                  <SeparadorMenu />
                  <OpcionMenu icono={<Trash size={16} />} onClick={() => setDeleteOpen(true)} ariaLabel="Eliminar cliente (soft delete)" title="Eliminar cliente (queda en auditoría, no se ve más)" className="text-destructive">
                    Eliminar
                  </OpcionMenu>
                </>
              )}
            </MenuAcciones>
          )}
          {/* La principal, la última y la única en azul. */}
          <Button onClick={() => setUpsellOpen(true)} aria-label="Registrar nueva venta" className="max-sm:w-8 max-sm:px-0">
            <ShoppingCart size={16} />
            <span className="hidden sm:inline">Nueva venta</span>
          </Button>
        </>}
      />

      {/* La persona: avatar gris, como en la ficha del prospecto, y sus datos en una línea. */}
      <div className="flex items-center gap-3 border-b border-border bg-card px-4 py-4 lg:px-6">
        <div className="grid h-12 w-12 flex-shrink-0 place-items-center rounded-full bg-muted text-base font-semibold text-muted-foreground" aria-hidden="true">
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-xs font-medium text-success-soft-foreground">
              <CheckCircle size={12} weight="fill" /> Cliente
            </span>
            <EtiquetaSuspendido datos={suspensiones.datos} />
            {lead.origen && <ChannelBadge channel={lead.origen} />}
          </div>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {lead.email && <span className="break-all">{lead.email}</span>}
            {lead.telefono && <span>{lead.telefono}</span>}
            {lead.responsable_nombre && (
              <span className="flex items-center gap-1">
                <User size={16} /> {lead.responsable_id ? <NombreGestora id={lead.responsable_id} nombre={lead.responsable_nombre} /> : lead.responsable_nombre}
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-tenue">
            Cliente desde {fmtDate(lead.created_at)}
            {lead.last_interaction_at && ` · Último contacto ${fmtDate(lead.last_interaction_at)}`}
          </p>
        </div>
      </div>

      {/* Las cifras, de borde a borde. Lo que se debe manda: en rojo solo si algo ya venció. */}
      <FranjaCifras etiqueta="Lo que ha comprado y lo que debe">
        <CifraFranja titulo="Pendiente" cifra={fmt(totalPendiente)} tono={hayVencido && totalPendiente > 0 ? 'peligro' : 'neutro'} detalle={hayVencido && totalPendiente > 0 ? 'Hay pagos vencidos' : undefined} />
        <CifraFranja titulo="Total cobrado" cifra={fmt(totalPagado)} />
        <CifraFranja titulo="Total facturado" cifra={fmt(totalFacturado)} />
        <CifraFranja titulo="Compras" cifra={conversions.length} />
      </FranjaCifras>

      {/* Dos columnas en el PC, separadas por una línea; una debajo de otra en el móvil. */}
      <div className="grid lg:grid-cols-[minmax(0,1fr)_360px]">

        {/* ── Columna ancha: compras, interacciones y campus ── */}
        <div className="min-w-0 border-border bg-card lg:border-r">
          {/* Con la pestaña «Campus» (#532) no caben tres en el móvil: se desplazan dentro, sin mover la página. */}
          <Pestanas
            etiqueta="Qué ver del cliente"
            className="px-2 lg:px-4"
            activa={tab}
            onCambiar={setTab}
            pestanas={[
              // Compras y cobros: qué compró y qué debe (cuotas pendientes,
              // facturas) se ve y gestiona aquí mismo, sin ir a la ficha de
              // prospecto.
              { clave: 'compras', texto: 'Compras y cobros', cuenta: conversions.length || null },
              { clave: 'interacciones', texto: 'Interacciones', cuenta: interacciones.length || null },
              ...(avance.datos?.disponible || suspensiones.datos?.disponible ? [{ clave: 'campus', texto: suspensiones.datos?.suspendido ? 'Campus · suspensión' : 'Campus', recorrido: 'ficha-pestana-campus' }] : []),
            ]}
          />

          <div className="px-4 py-4 lg:px-6">
            {tab === 'compras' && (
              <Suspense fallback={<div className="text-sm text-muted-foreground">Cargando compras…</div>}>
                <ConversionsTab
                  sinResumen
                  lead={lead}
                  projectId={lead?.project_id || activeProject?.id}
                  canManage={canManage}
                  porQueNo={porQueNoGestionar}
                  porQueNoBorrar={porQueNoDe('conversions.delete', 'borrar ventas')}
                />
              </Suspense>
            )}
            {tab === 'campus' && (
              <div className="space-y-4">
                {/* Arriba, si está suspendido y por qué (CRM#531); debajo, su avance (#532). */}
                {/* Suspendida desde aquí y Moodle aún no ha avisado: lo dice el bloque de debajo, no «Al día». */}
                {!(suspendidaAqui && !suspensiones.datos?.suspendido) && (
                  <SuspensionesMoodleBloque datos={suspensiones.datos} cargando={suspensiones.cargando} error={suspensiones.error} />
                )}
                {lead?.id && <SuspenderAlumno leadId={lead.id} onCambio={avance.actualizar} onSuspendida={setSuspendidaAqui} />}
                {avance.datos?.disponible !== false && (
                  <AvanceMoodleBloque
                    datos={avance.datos}
                    cargando={avance.cargando}
                    error={avance.error}
                    onActualizar={avance.actualizar}
                  />
                )}
              </div>
            )}
            {tab === 'interacciones' && (
              <div>
                {interacciones.length === 0 ? (
                  <EmptyState
                    icon={ChatCircleDots}
                    title="Sin interacciones registradas"
                    description="Aún no se ha registrado ninguna llamada, email, WhatsApp o nota con este cliente."
                    action={
                      <Link
                        to={`/leads/${lead.id}`}
                        className="text-xs text-primary hover:underline focus:outline-none focus:ring-2 focus:ring-primary/40 rounded"
                      >
                        Añadir desde la ficha completa
                      </Link>
                    }
                  />
                ) : (
                  // Una lista de filas, como la actividad de la ficha del prospecto: el icono
                  // en gris (el tipo ya lo dice el texto), sin una caja por suceso.
                  <ul className="divide-y divide-border/60">
                    {interacciones.map((item) => {
                      const Icon = INTERACTION_ICONS[item.tipo] || Note;
                      return (
                        <li key={item.id} className="flex gap-3 py-3">
                          <div className="grid h-8 w-8 flex-shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                            <Icon size={16} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="mb-0.5 flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold capitalize text-foreground">{item.tipo}</span>
                              <span className="flex-shrink-0 text-xs text-tenue">{fmtDateTime(item.fecha || item.created_at)}</span>
                            </div>
                            <p className="text-sm leading-relaxed text-muted-foreground">{item.nota || '—'}</p>
                            {item.usuario_nombre && (
                              <p className="mt-1 flex items-center gap-1 text-xs text-tenue">
                                <User size={12} /> {item.usuario_nombre}
                              </p>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>

        {/* ── Columna estrecha: diploma, datos y fechas ── */}
        <div className="min-w-0 max-lg:border-t max-lg:border-border">
          {/* Diploma y apostilla traen su propio bloque; aquí solo se les da el borde de la página. */}
          <div className="space-y-4 border-b border-border bg-card px-4 py-4 empty:hidden lg:px-6">
            <DiplomaDelAlumno leadId={lead?.id} />
            {/* Campus sin Moodle (Academia IA): el diploma se genera desde aquí (10/12/2026). */}
            <GenerarDiplomaDelCliente lead={lead as any} ventas={conversions} />
          </div>

          <Seccion titulo="Datos de contacto">
            <div className="space-y-3 divide-y divide-border/60">
              <InfoRow label="Email">
                {lead.email ? (
                  <a href={`mailto:${lead.email}`} className="text-primary hover:underline break-all">{lead.email}</a>
                ) : <span className="text-muted-foreground">—</span>}
              </InfoRow>
              <div className="pt-3">
                <InfoRow label="Teléfono">
                  {lead.telefono ? (
                    <a href={`tel:${lead.telefono}`} className="hover:text-primary transition-colors">{lead.telefono}</a>
                  ) : <span className="text-muted-foreground">—</span>}
                </InfoRow>
              </div>
              <div className="pt-3">
                <InfoRow label="Canal de origen">
                  {lead.origen
                    ? <ChannelBadge channel={lead.origen} />
                    : <span className="text-muted-foreground">—</span>}
                </InfoRow>
              </div>
              <div className="pt-3">
                <InfoRow label="Responsable">
                  {lead.responsable_nombre
                    ? <span className="flex items-center gap-1.5"><User size={16} className="text-muted-foreground" />{lead.responsable_id ? <NombreGestora id={lead.responsable_id} nombre={lead.responsable_nombre} /> : lead.responsable_nombre}</span>
                    : <span className="text-muted-foreground">Sin asignar</span>}
                </InfoRow>
              </div>
            </div>
          </Seccion>

          {/* Su Apostilla de La Haya (CRM#1130): paso, si está pagada y cuánto lleva. */}
          <div className="border-b border-border bg-card px-4 py-4 empty:hidden lg:px-6">
            <ApostillasBloque leadId={lead.id} />
          </div>

          {/* Datos fiscales del cliente (se rellenan al completar una factura y
              quedan globales; sirven para futuras facturas). */}
          <Seccion titulo="Datos fiscales">
            {(lead.identificacion_fiscal || lead.direccion_fiscal || lead.ciudad_fiscal || lead.codigo_postal_fiscal || lead.pais_fiscal) ? (
              <div className="space-y-3 divide-y divide-border/60">
                <InfoRow label="NIF / DNI / CIF">
                  {lead.identificacion_fiscal || <span className="text-muted-foreground">—</span>}
                </InfoRow>
                <div className="pt-3">
                  <InfoRow label="Dirección fiscal">
                    {lead.direccion_fiscal || <span className="text-muted-foreground">—</span>}
                  </InfoRow>
                </div>
                <div className="pt-3">
                  <InfoRow label="Ciudad / CP">
                    {[lead.ciudad_fiscal, lead.codigo_postal_fiscal].filter(Boolean).join(' · ') || <span className="text-muted-foreground">—</span>}
                  </InfoRow>
                </div>
                <div className="pt-3">
                  <InfoRow label="País">
                    {lead.pais_fiscal || <span className="text-muted-foreground">—</span>}
                  </InfoRow>
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Sin datos fiscales. Se rellenan al completar una factura del cliente y quedan guardados aquí para las siguientes.
              </p>
            )}
          </Seccion>

          <Seccion titulo="Fechas clave">
            <div className="space-y-3 divide-y divide-border/60">
              <InfoRow label="Cliente desde">
                {fmtDate(lead.created_at)}
              </InfoRow>
              {conversions[0] && (
                <div className="pt-3">
                  <InfoRow label="Primera compra">
                    {fmtDate(conversions[conversions.length - 1]?.fecha_conversion || conversions[conversions.length - 1]?.created_at)}
                  </InfoRow>
                </div>
              )}
              {conversions[0] && conversions.length > 1 && (
                <div className="pt-3">
                  <InfoRow label="Última compra">
                    {fmtDate(conversions[0]?.fecha_conversion || conversions[0]?.created_at)}
                  </InfoRow>
                </div>
              )}
              {lead.last_interaction_at && (
                <div className="pt-3">
                  <InfoRow label="Último contacto">
                    {fmtDate(lead.last_interaction_at)}
                  </InfoRow>
                </div>
              )}
            </div>
          </Seccion>

          {/* UTMs si existen */}
          {(lead.utm_source || lead.utm_medium || lead.utm_campaign) && (
            <Seccion titulo="Origen de tráfico">
              <div className="space-y-1.5">
                {[
                  { k: 'utm_source', v: lead.utm_source },
                  { k: 'utm_medium', v: lead.utm_medium },
                  { k: 'utm_campaign', v: lead.utm_campaign },
                  { k: 'utm_content', v: lead.utm_content },
                  { k: 'utm_term', v: lead.utm_term },
                ].filter(u => u.v).map(u => (
                  <div key={u.k} className="flex justify-between text-xs gap-2">
                    <span className="text-muted-foreground font-mono">{u.k}</span>
                    <span className="font-medium truncate text-right">{u.v}</span>
                  </div>
                ))}
              </div>
            </Seccion>
          )}

          {/* Link to full lead */}
          <Link
            to={`/leads/${lead.id}`}
            className="group flex w-full items-center justify-between border-b border-border px-4 py-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:px-6"
          >
            <span className="font-medium">Ver ficha completa en Prospectos</span>
            <ArrowSquareOut size={16} className="group-hover:translate-x-0.5 transition-transform" />
          </Link>
        </div>
      </div>

      {/* Upsell dialog */}
      <Suspense fallback={null}>
        <ConversionDialog
          open={upsellOpen}
          onClose={() => setUpsellOpen(false)}
          lead={lead}
          projectId={lead?.project_id || activeProject?.id}
          onCreated={() => { setUpsellOpen(false); load(); toast({ title: 'Venta registrada' }); }}
        />
      </Suspense>

      {/* Editar datos del cliente */}
      <Suspense fallback={null}>
        <LeadFormDialog
          open={editOpen}
          onClose={() => setEditOpen(false)}
          lead={lead}
          onSubmit={async (data) => {
            try {
              const res = await client.patch(`/leads/${lead.id}`, {
                nombre: data.nombre,
                email: data.email?.trim() || null,
                telefono: data.telefono?.trim() || null,
                notas: data.notas || null,
                custom_fields: data.custom_fields,
              });
              if (!res?.success) throw new Error(res?.error || 'No se pudo guardar el cliente');
              toast({ title: 'Cliente actualizado' });
              await load();
            } catch (err) {
              toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
              throw err;
            }
          }}
        />
      </Suspense>

      {/* Fusionar cliente duplicado (gestor + admin + superadmin) */}
      <Suspense fallback={null}>
        <MergeLeadDialog
          open={mergeOpen}
          winner={lead ? { id: lead.id, nombre: lead.nombre, email: lead.email } : null}
          projectId={(lead as any)?.project_id || null}
          onClose={() => setMergeOpen(false)}
          onMerged={() => { setMergeOpen(false); toast({ title: 'Cliente fusionado' }); navigate('/clients'); }}
        />
      </Suspense>

      {/* Eliminar cliente (superadmin) */}
      <Suspense fallback={null}>
        <SoftDeleteDialog
          open={deleteOpen}
          lead={lead}
          onClose={() => setDeleteOpen(false)}
          onDeleted={() => {
            setDeleteOpen(false);
            toast({ title: 'Cliente eliminado' });
            navigate('/clients');
          }}
        />
      </Suspense>
    </Pantalla>
  );
}
