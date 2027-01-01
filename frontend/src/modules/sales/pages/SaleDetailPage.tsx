// Detalle de una venta: cabecera con el cliente y la asesora, el estado de cobro,
// el plan de cuotas y cada pago con su factura. Todo lo que hay que mirar cuando
// alguien pregunta "¿esta persona qué debe?".
import { esAltaAutomatica, sinGestor } from '@/shared/lib/altaAutomatica';
import { useEffect, useState } from 'react';
import { incidenciaDe } from '@/modules/conversions/lib/incidenciaCuota';
import { useNavigate, useParams } from 'react-router-dom';
import client from '@/shared/api/client';
import { formatDate } from '@/shared/lib/format';
import MenuAcciones, { OpcionMenu } from '@/shared/components/ui/MenuAcciones';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla, BLOQUES_PLANOS } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import Etapas, { type Etapa } from '@/shared/components/ui/Etapas';
import { Badge } from '@/shared/components/ui/badge';
import { diasHasta } from '@/shared/lib/fechas';
import { diaYMes, euros } from '@/modules/leads/components/lead-detail/fechasDeLaFicha';
import { cn } from '@/shared/lib/utils';
import EmptyState from '@/shared/components/ui/EmptyState';
import { SkeletonCard } from '@/shared/components/ui/SkeletonTable';
import { toast } from '@/shared/hooks/useToast';
import RepartoVentaCard from '../components/RepartoVentaCard';
import FechaInicioEditable from '@/modules/conversions/components/FechaInicioEditable';
import usePermission from '@/shared/hooks/usePermission';
import EnlazarStripeCard from '../components/EnlazarStripeCard';
import BajaAlumnoCard from '../components/BajaAlumnoCard';
import AdicionalesVentaCard from '../components/AdicionalesVentaCard';
import ApostillasBloque from '@/modules/apostillas/components/ApostillasBloque';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import DocumentoCuota from '../components/DocumentoCuota';
import { conversionsApi, type DocumentoDeCuota } from '@/modules/conversions/api/conversions.api';
// Links de pago (#407, gemela de CRM#680): solo en pruebas; en producción la tarjeta se esconde sola.
import LinksDePagoCard from '@/modules/links-pago/components/LinksDePagoCard';
import BotonCrearLink from '@/modules/links-pago/components/BotonCrearLink';
import AccionesCobroVenta from '@/modules/links-pago/components/AccionesCobroVenta';
import CobroAutomaticoVenta from '@/modules/links-pago/components/CobroAutomaticoCuotas';
// «Mandar link de pago» de una cuota que Stripe ya no cobrará (CRM#1103).
import LinkDeCuotaCancelada from '@/modules/links-pago/components/LinkDeCuotaCancelada';
// «Enviar factura automáticamente: Sí / No» y el correo (#764, 24/11).
import FacturaAutomaticaVentaCard from '@/modules/factura-automatica/components/FacturaAutomaticaVentaCard';
import {
  Receipt, User, Check, Clock, Warning,
  WarningCircle, CreditCard, ClockCounterClockwise,
} from '@phosphor-icons/react';

function fmt(n: unknown) {
  return new Intl.NumberFormat('es-ES', {
    style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(Number(n || 0));
}
// La fecha de la venta es un DATE («2026-10-12»). `new Date('2026-10-12')` es
// medianoche UTC y, en un navegador de Latinoamérica, el 11 por la tarde: la
// lista (Finanzas › Ventas) decía 12 y este detalle 11 (#693). Mismo
// formateador que la lista, que lee el día tal cual.
function fecha(d: unknown) {
  return d ? formatDate(String(d)) : '—';
}

type Cuota = {
  id: number; numero: number; importe_previsto: string | number;
  fecha_vencimiento: string; fecha_cobro: string | null; importe_cobrado: string | number | null;
  metodo: string | null; pagado_por_stripe?: boolean; notas?: string | null;
  factura_id?: number | null; factura_codigo?: string | null; factura_estado?: string | null;
  /** CRM#1103: Stripe canceló (o dio por perdido) su cobro automático. Sigue pendiente. */
  cobro_auto_cancelado_el?: string | null; cobro_auto_cancelado_motivo?: string | null;
  /** CRM#1438: devuelta, en disputa o disputa perdida/ganada, con su nota. */
  incidencia?: string | null; incidencia_nota?: string | null;
};
type Pago = {
  id: number; importe: string | number; fecha: string; notas: string | null; metodo: string | null;
  cuota_numero: number | string | null; pagado_por_stripe?: boolean;
  factura_id?: number | null; factura_codigo?: string | null; factura_estado?: string | null;
  /** «No se envía automáticamente: la envía la gestora» (#764, 24/11). */
  factura_envio_nota?: string | null;
};
type Venta = {
  id: number; lead_id: number; producto_contratado: string;
  /** 'wordpress' si la creó el CRM al cobrarse una compra de la web. */
  alta_automatica?: string | null;
  project_id?: number; producto_contratado_id?: number | null;
  importe_total: string | number; importe_pagado: string | number; importe_pendiente: string | number;
  // #692: `importe_pagado` ya es la suma de los pagos; el guardado en la venta
  // viene aparte para avisar si no cuadra. Opcionales: un servidor anterior no los manda.
  importe_pagado_guardado?: string | number | null; cobrado_de_mas?: string | number | null;
  fecha_conversion: string; fecha_compromiso_pago: string | null; metodo_pago: string | null;
  /** Inicio del curso pactado (#767). Opcional: un servidor anterior no lo manda. */
  fecha_inicio?: string | null;
  notas_pago: string | null; lead_nombre: string; lead_email: string; proyecto_nombre: string;
  payments?: Pago[]; installments?: Cuota[]; items?: Array<{ id: number; descripcion: string; cantidad: number; precio_unitario: string | number }>;
};

// El tono de la incidencia de una cuota, en las píldoras comunes.
const TONO_INCIDENCIA = { ok: 'exito', warn: 'aviso', bad: 'destructive' } as const;

/** Sin cobrar y con la fecha ya pasada; el día en que vence aún no cuenta, como en la ficha del prospecto. */
const estaVencida = (c: Cuota) => !c.fecha_cobro && (diasHasta(c.fecha_vencimiento) ?? 0) < 0;

/** «Vencida hace 6 días», «Vence hoy», «Pendiente». */
function situacion(c: Cuota): { texto: string; tono: 'exito' | 'aviso' | 'destructive' | 'secondary' } {
  if (c.fecha_cobro) return { texto: `Cobrada ${fecha(c.fecha_cobro)}`, tono: 'exito' };
  const dias = diasHasta(c.fecha_vencimiento) ?? 1;
  if (dias < 0) return { texto: `Vencida hace ${-dias} ${dias === -1 ? 'día' : 'días'}`, tono: 'destructive' };
  if (dias === 0) return { texto: 'Vence hoy', tono: 'aviso' };
  return { texto: 'Pendiente', tono: 'secondary' };
}

/** El círculo gris con su icono, delante de cada cuota y de cada pago (como en la actividad de la ficha). */
function Circulo({ tono = 'neutro', children }: { tono?: 'neutro' | 'bien' | 'peligro'; children: React.ReactNode }) {
  return (
    <span aria-hidden="true" className={cn('grid h-7 w-7 place-items-center rounded-full',
      tono === 'bien' ? 'bg-success-soft text-success-soft-foreground'
        : tono === 'peligro' ? 'bg-destructive-soft text-destructive-soft-foreground'
          : 'bg-muted text-muted-foreground')}>
      {children}
    </span>
  );
}

/** «tarjeta_stripe» → «Tarjeta Stripe»: se guarda la clave, se lee el nombre. */
function metodoLegible(m: string | null): string {
  if (!m) return '—';
  const t = m.replace(/_/g, ' ').replace('stripe', 'Stripe').replace('paypal', 'PayPal');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export default function SaleDetailPage() {
  const { id } = useParams();
  const { can } = usePermission();
  const navigate = useNavigate();
  const [venta, setVenta] = useState<Venta | null>(null);
  const [loading, setLoading] = useState(true);
  // Se sube al enlazar un cargo de Stripe: la venta se vuelve a leer.
  const [recarga, setRecarga] = useState(0);
  // El documento de cada cuota (CRM#1338): factura, la de toda la venta, proforma o qué falta.
  const [documentos, setDocumentos] = useState<Map<number, DocumentoDeCuota>>(new Map());

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const res = await client.get<Venta>(`/conversions/${id}`);
        if (res.success) setVenta(res.data);
      } catch (err) {
        toast({
          title: 'No se pudo cargar la venta',
          description: (err as { message?: string })?.message || '',
          variant: 'destructive',
        });
      } finally { setLoading(false); }
    })();
  }, [id, recarga]);

  useEffect(() => {
    if (!id) return;
    conversionsApi.documentosCuotas(Number(id))
      .then((r) => setDocumentos(new Map((r?.success ? r.data : []).map((d) => [d.cuota_id, d]))))
      .catch(() => setDocumentos(new Map()));
  }, [id, recarga]);

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Venta" subtitle="Cargando…" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[1, 2, 3, 4].map((i) => <SkeletonCard key={i} />)}</div>
      </div>
    );
  }
  if (!venta) {
    return <EmptyState icon={Receipt} title="Venta no encontrada" description="Puede que se haya eliminado." />;
  }

  const cuotas = venta.installments || [];
  const pagos = venta.payments || [];
  const pendiente = Number(venta.importe_pendiente || 0);
  const cuotasPend = cuotas.filter((c) => !c.fecha_cobro);
  const cuotasVenc = cuotasPend.filter(estaVencida);
  // CRM#1103: las que Stripe ya no cobrará solas (siguen pendientes).
  const cuotasCanceladas = cuotasPend.filter((c) => c.cobro_auto_cancelado_el);
  const deAnteriores = cuotas.filter((c) => (c.notas || '').toLowerCase().includes('facturacion anterior'));
  const cobradoDeMas = Number(venta.cobrado_de_mas || 0);
  const guardado = venta.importe_pagado_guardado;
  const noCuadra = guardado != null && Math.abs(Number(guardado) - Number(venta.importe_pagado || 0)) > 0.005;
  const total = Number(venta.importe_total || 0);
  const cobrado = Number(venta.importe_pagado || 0);
  const pagada = total > 0 && pendiente <= 0.005;
  const sinFactura = pagos.filter((p) => !p.factura_codigo).length;
  const siguiente = cuotasPend.find((c) => !estaVencida(c));

  // La píldora de la cabecera: qué pasa con el dinero de esta venta.
  const estado = cuotasVenc.length
    ? <Badge variant="destructive">{cuotasVenc.length === 1 ? 'Cuota vencida' : `${cuotasVenc.length} cuotas vencidas`}</Badge>
    : pagada ? <Badge variant="exito">Pagada</Badge>
      : cobrado > 0 ? <Badge variant={cuotas.length ? 'exito' : 'aviso'}>{cuotas.length ? 'Al día' : 'Pagada en parte'}</Badge>
        : <Badge variant="aviso">Sin cobrar</Badge>;

  const dia = diaYMes;
  const etapas: Etapa[] = [
    { nombre: 'Venta', detalle: `Cerrada el ${dia(venta.fecha_conversion)}`, hecha: true },
    cuotas.length
      ? { nombre: 'Cuotas', detalle: `${cuotas.length - cuotasPend.length} de ${cuotas.length} cobradas`, hecha: !cuotasPend.length, problema: cuotasVenc.length > 0 }
      : { nombre: 'Cobro', detalle: pagada ? 'Pagada entera' : cobrado > 0 ? `${euros(cobrado)} de ${euros(total)}` : 'Sin pagos todavía', hecha: pagada },
    {
      nombre: 'Factura',
      detalle: !pagos.length ? 'Cuando se cobre' : sinFactura ? `${sinFactura} ${sinFactura === 1 ? 'pago sin factura' : 'pagos sin factura'}` : pagos.length === 1 ? 'Emitida' : 'Todas emitidas',
      hecha: pagos.length > 0 && !sinFactura,
    },
    venta.fecha_inicio
      ? { nombre: 'Curso', detalle: `${(diasHasta(venta.fecha_inicio) ?? 1) > 0 ? 'Empieza' : 'Empezó'} el ${dia(venta.fecha_inicio)}`, hecha: (diasHasta(venta.fecha_inicio) ?? 1) <= 0 }
      : { nombre: 'Curso', detalle: 'Sin fecha de inicio', hecha: false },
  ];

  return (
    // El margen de scroll, como en Ventas (#619): la barra fija de arriba no
    // tapa lo que señala el recorrido de las cuotas (#611).
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title={venta.lead_nombre || `Venta #${venta.id}`}
        alVolver={() => navigate(-1)}
        persona={venta.lead_nombre}
        estado={estado}
        detalle={[venta.producto_contratado || 'Sin programa', venta.proyecto_nombre].filter(Boolean).join(' · ')}
        subtitle={`${venta.producto_contratado || 'Sin programa'} · ${venta.proyecto_nombre || ''}`}
        actions={
          <>
            {/* «Crear link de pago» arriba (Diego, 19/11), con esta venta ya elegida. */}
            <BotonCrearLink leadId={venta.lead_id} conversionId={venta.id} />
            {/* «Generar plan de pago» (un link por cuota pendiente), la ficha y el recorrido de las cuotas. */}
            <span data-recorrido={pendiente > 0 ? 'ventas-plan-pago' : undefined} className="inline-flex">
              <MenuAcciones>
                <AccionesCobroVenta leadId={venta.lead_id} conversionId={venta.id} pendiente={pendiente} comoOpcion />
                <OpcionMenu icono={<User size={16} />} onClick={() => navigate(`/leads/${venta.lead_id}`)}>Ficha del cliente</OpcionMenu>
                <VerRecorrido id="venta-cuotas" comoOpcion />
              </MenuAcciones>
            </span>
          </>
        }
      />

      <Etapas etapas={etapas} etiqueta="Por dónde va la venta" />

      <FranjaCifras etiqueta="Resumen de la venta">
        <CifraFranja titulo="Importe de la venta" cifra={euros(total)}
          detalle={cuotas.length ? `En ${cuotas.length} ${cuotas.length === 1 ? 'cuota' : 'cuotas'}` : 'En un pago'} />
        <CifraFranja titulo="Cobrado" cifra={euros(cobrado)}
          detalle={pagos.length ? `${pagos.length} pago${pagos.length === 1 ? '' : 's'}${total > 0 ? ` · ${Math.round((cobrado / total) * 100)} %` : ''}` : 'Sin pagos'} />
        <CifraFranja titulo="Pendiente" cifra={euros(pendiente)}
          detalle={cuotasPend.length ? `${cuotasPend.length} cuota${cuotasPend.length === 1 ? '' : 's'}` : pendiente > 0 ? 'Sin plan de cuotas' : 'Nada por cobrar'} />
        {cuotasVenc.length > 0 ? (
          <CifraFranja titulo="Cuotas vencidas" cifra={euros(cuotasVenc.reduce((s, c) => s + Number(c.importe_previsto || 0), 0))} tono="peligro"
            detalle={`${cuotasVenc.length} ${cuotasVenc.length === 1 ? 'cuota' : 'cuotas'} · desde el ${dia(cuotasVenc[0].fecha_vencimiento)}`} />
        ) : (
          <CifraFranja titulo="Próxima cuota" cifra={siguiente ? euros(siguiente.importe_previsto) : '—'}
            detalle={siguiente ? `Vence el ${dia(siguiente.fecha_vencimiento)}` : 'Ninguna pendiente'} />
        )}
      </FranjaCifras>

      {/* #692: «Cobrado» es lo que suman los pagos de abajo. Si el importe que
          guardaba la venta dice otra cosa, se avisa: se corrige venta a venta. */}
      {noCuadra && (
        <p role="alert" className="border-b border-border bg-warning-soft px-4 py-2.5 text-xs text-warning-soft-foreground lg:px-6">
          Lo cobrado que tenía apuntado ({fmt(guardado)}) no coincide con sus pagos registrados ({fmt(venta.importe_pagado)}). Revisa si falta un pago o sobra importe.
        </p>
      )}
      {cobradoDeMas > 0.005 && (
        <p role="note" data-recorrido="venta-cobrado-de-mas" className="border-b border-border bg-warning-soft px-4 py-2.5 text-xs text-warning-soft-foreground lg:px-6">
          Sus pagos suman {fmt(cobradoDeMas)} más que el importe de la venta. Suele ser un cobro repetido o un importe mal puesto.
        </p>
      )}

      <div className="grid grid-cols-1 border-b border-border bg-card lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        {/* Primera columna: los datos y quien la vendio, uno debajo del otro, sin cajas (pasada 3). */}
        <div className={`${BLOQUES_PLANOS} [&>*:empty]:hidden [&>*:last-child]:border-b-0 border-b border-border lg:border-b-0 lg:border-r`}>
        <div className="space-y-2 text-sm">
          <h3 className="mb-2.5 text-sm font-semibold">Datos de la venta</h3>
          <div className="grid grid-cols-[112px_1fr] gap-x-3">
            <span className="text-tenue">Fecha</span>
            <span>{fecha(venta.fecha_conversion)}</span>
          </div>
          <FechaInicioEditable enRejilla key={venta.id} conversionId={venta.id} value={venta.fecha_inicio}
            canEdit={can('conversions.edit')}
            onSaved={(nueva) => setVenta((v) => (v ? { ...v, fecha_inicio: nueva } : v))} />
          <div className="grid grid-cols-[112px_1fr] gap-x-3">
            <span className="text-tenue">Correo</span>
            <span className="min-w-0 break-words">{venta.lead_email || '—'}</span>
          </div>
          <div className="grid grid-cols-[112px_1fr] gap-x-3">
            <span className="text-tenue">Método</span>
            <span>{metodoLegible(venta.metodo_pago)}</span>
          </div>
          {venta.fecha_compromiso_pago && (
            <div className="grid grid-cols-[112px_1fr] gap-x-3">
              <span className="text-tenue">Compromiso de pago</span>
              <span>{fecha(venta.fecha_compromiso_pago)}</span>
            </div>
          )}
          {deAnteriores.length > 0 && (
            <p className="pt-2 text-xs text-warning-soft-foreground flex items-start gap-1.5">
              <ClockCounterClockwise size={13} weight="bold" className="mt-0.5 flex-shrink-0" />
              {deAnteriores.length} cuota{deAnteriores.length === 1 ? '' : 's'} de esta venta se cobraron bajo la facturación anterior.
            </p>
          )}
          {venta.notas_pago && (
            <p className="whitespace-pre-line pt-1 text-xs text-muted-foreground">{venta.notas_pago}</p>
          )}
        </div>

        {/* Quien vendio, y si la venta esta repartida entre dos gestoras. */}
        {esAltaAutomatica(venta) && (
          <p className="border-b border-border px-4 py-3 text-sm lg:px-6">
            <span className="font-semibold">{sinGestor(venta)}</span>
            <span className="block text-xs text-muted-foreground">La creó el CRM al cobrarse la compra de la web.</span>
          </p>
        )}
        <RepartoVentaCard conversionId={venta.id} />
        <FacturaAutomaticaVentaCard conversionId={venta.id} />
        {/* La baja o el desistimiento del alumno (25/11): no toca facturas, cobros ni Moodle. */}
        <BajaAlumnoCard conversionId={venta.id} />
        {/* La Apostilla de La Haya de la venta (gemela de CRM#1130): solo si la lleva. */}
        {/* Los adicionales de la venta (CRM#1298 / ISEIE#913): la apostilla, desglosada, con su
            importe; añadirla, quitarla o cobrarla aparte. Al cambiar, se relee la venta. */}
        <AdicionalesVentaCard conversionId={venta.id} onCambio={() => setRecarga((n) => n + 1)} />
        <ApostillasBloque key={`apostillas-${recarga}`} conversionId={venta.id} />
        {venta.project_id != null && (
          <LinksDePagoCard projectId={venta.project_id} leadId={venta.lead_id} conversionId={venta.id} conRecorrido />
        )}
        </div>

        {/* En el móvil, lo primero: qué debe. Los datos de la venta, debajo. */}
        <div className="min-w-0 max-lg:order-first">
        <section className="border-b border-border px-4 pb-2 pt-5 lg:px-6" data-recorrido="venta-cuotas">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Plan de cuotas</h3>
            {/* Qué documento lleva cada cuota y qué hacer si falta (CRM#1338). */}
            {cuotas.length > 0 && <VerRecorrido id="cuotas-y-facturas" />}
          </div>
          {/* Cuánto lleva pagado, sin leer la lista: un tramo por cuota. */}
          {cuotas.length > 1 && (
            <div className="mb-2 flex gap-1" aria-hidden="true">
              {cuotas.map((c) => (
                <span key={c.id} className={cn('h-1.5 min-w-0 flex-1 rounded-full', c.fecha_cobro ? 'bg-success' : estaVencida(c) ? 'bg-destructive' : 'bg-muted')} />
              ))}
            </div>
          )}
          {cuotasCanceladas.length > 0 && (
            <p role="alert" className="-mx-4 mb-3 bg-destructive-soft px-4 py-2.5 text-xs text-destructive-soft-foreground flex items-start gap-1.5 lg:-mx-6 lg:px-6">
              <WarningCircle size={14} weight="fill" className="mt-0.5 flex-shrink-0" aria-hidden="true" />
              <span>
                Stripe ya no cobrará sola{cuotasCanceladas.length === 1 ? ' la cuota' : 's las cuotas'}{' '}
                {cuotasCanceladas.map((c) => c.numero).join(', ')}: su cobro automático se canceló. Siguen pendientes
                (si vencen sin cobrarse, son impago). Mándale un link de pago de cada una o habla con el alumno.
              </span>
            </p>
          )}
          {cuotas.length === 0 ? (
            <p className="pb-3 text-sm text-muted-foreground">Sin plan de cuotas: esta venta no está fraccionada.</p>
          ) : (
            <ul className="divide-y divide-border/60">
              {cuotas.map((c, i) => {
                const cobrada = !!c.fecha_cobro;
                const vencida = estaVencida(c);
                const anterior = (c.notas || '').toLowerCase().includes('facturacion anterior');
                const incidencia = cobrada ? incidenciaDe(c.incidencia) : null;
                const s = situacion(c);
                const doc = documentos.get(c.id);
                return (
                  <li key={c.id} className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-start gap-x-3 py-3 text-sm sm:grid-cols-[28px_minmax(0,1fr)_minmax(0,11.5rem)_6rem]">
                    <Circulo tono={cobrada ? 'bien' : vencida ? 'peligro' : 'neutro'}>
                      {cobrada ? <Check size={15} weight="bold" /> : vencida ? <Warning size={15} /> : <Clock size={15} />}
                    </Circulo>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-medium">Cuota {c.numero}</span>
                        <span className="flex flex-wrap items-center gap-1.5" data-recorrido={i === 0 ? 'venta-cuotas-estado' : undefined}>
                          <Badge variant={s.tono}>{s.texto}</Badge>
                          {c.pagado_por_stripe && <Badge variant="secondary">Stripe</Badge>}
                          {incidencia && (
                            <span title={c.incidencia_nota || undefined} data-testid="incidencia-cuota">
                              <Badge variant={TONO_INCIDENCIA[incidencia.tono]}>{incidencia.texto}</Badge>
                            </span>
                          )}
                          {anterior && <Badge variant="secondary">Facturación anterior</Badge>}
                          {!cobrada && c.cobro_auto_cancelado_el && (
                            <span title={c.cobro_auto_cancelado_motivo || undefined}>
                              <Badge variant="destructive">Cobro automático cancelado</Badge>
                            </span>
                          )}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-tenue">{cobrada || vencida ? 'Vencía' : 'Vence'} el {fecha(c.fecha_vencimiento)}</p>
                      {incidencia && c.incidencia_nota && (
                        <p className="mt-1 text-xs text-muted-foreground">{c.incidencia_nota}</p>
                      )}
                      {!cobrada && c.cobro_auto_cancelado_el && (
                        <div className="mt-1 space-y-1">
                          <p className="text-xs text-muted-foreground">
                            Stripe, el {fecha(c.cobro_auto_cancelado_el)}
                            {c.cobro_auto_cancelado_motivo ? `: ${c.cobro_auto_cancelado_motivo}` : ''}
                          </p>
                          <LinkDeCuotaCancelada conversionId={venta.id} cuotaId={c.id} nombre={venta.lead_nombre} />
                        </div>
                      )}
                    </div>
                    {/* Su documento: al lado en el PC, debajo de la cuota en el móvil (CRM#1338). */}
                    <div className="min-w-0 max-sm:col-start-2 max-sm:row-start-2 max-sm:mt-1 sm:pt-0.5" data-recorrido={i === 0 ? 'venta-cuotas-factura' : undefined}>
                      {doc
                        ? <DocumentoCuota doc={doc} conversionId={venta.id} primera={i === 0} onEmitida={() => setRecarga((n) => n + 1)} />
                        : c.factura_codigo && <span className="whitespace-nowrap text-xs text-muted-foreground">{c.factura_codigo}</span>}
                    </div>
                    <span className="whitespace-nowrap text-right font-semibold tabular-nums max-sm:col-start-3 max-sm:row-start-1">
                      {euros(cobrada ? c.importe_cobrado : c.importe_previsto)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="border-b border-border px-4 pb-2 pt-5 lg:px-6" data-recorrido="venta-pagos">
          <h3 className="mb-1 text-sm font-semibold">Pagos registrados ({pagos.length})</h3>
          {pagos.length === 0 ? (
            <EmptyState icon={CreditCard} title="Sin pagos" description="Todavía no se ha registrado ningún cobro." />
          ) : (
            <ul className="divide-y divide-border/60">
              {pagos.map((pg) => (
                <li key={pg.id} className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-start gap-x-3 py-3 text-sm sm:grid-cols-[28px_minmax(0,1fr)_minmax(0,11.5rem)_6rem]">
                  <Circulo><CreditCard size={15} /></Circulo>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="font-medium">{pg.cuota_numero ? `Cuota ${pg.cuota_numero}` : 'Pago'}</span>
                      <span className="text-xs text-muted-foreground">{pg.pagado_por_stripe ? 'Stripe' : metodoLegible(pg.metodo)}</span>
                    </div>
                    <p className="mt-0.5 break-words text-xs text-tenue">{fecha(pg.fecha)}{pg.notas ? ` · ${pg.notas}` : ''}</p>
                  </div>
                  <div className="min-w-0 text-xs max-sm:col-start-2 max-sm:row-start-2 max-sm:mt-1 sm:pt-0.5">
                    {pg.factura_codigo
                      ? <span className="whitespace-nowrap text-muted-foreground">{pg.factura_codigo}</span>
                      : <Badge variant="aviso">Sin factura</Badge>}
                    {pg.factura_envio_nota && (
                      <span className="mt-0.5 block text-warning-soft-foreground">{pg.factura_envio_nota}</span>
                    )}
                  </div>
                  <span className="whitespace-nowrap text-right font-semibold tabular-nums max-sm:col-start-3 max-sm:row-start-1">{euros(pg.importe)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Cobro automático y enlazar con Stripe: bloques planos; si no tienen nada que decir, no dejan franja. */}
        <div className={`${BLOQUES_PLANOS} [&>*:empty]:hidden`}>
          {/* Cobro automático de las cuotas con Stripe (309): tarjeta guardada y cuota a cuota. */}
          <CobroAutomaticoVenta conversionId={venta.id} />
          <EnlazarStripeCard conversionId={venta.id} onEnlazado={() => setRecarga((n) => n + 1)} />
        </div>
        </div>
      </div>
    </Pantalla>
  );
}
