// Detalle de una venta: cabecera con el cliente y la asesora, el estado de cobro,
// el plan de cuotas y cada pago con su factura. Todo lo que hay que mirar cuando
// alguien pregunta "¿esta persona qué debe?".
import { useEffect, useState } from 'react';
import { incidenciaDe } from '@/modules/conversions/lib/incidenciaCuota';
import { useNavigate, useParams } from 'react-router-dom';
import client from '@/shared/api/client';
import { formatDate } from '@/shared/lib/format';
import PageHeader from '@/shared/components/ui/PageHeader';
import KpiCard from '@/shared/components/ui/KpiCard';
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
// Las 3 salidas de un cobro de más (CRM#1433/CRM-ISEIE#1024): corregir, unir, devolver.
import MoverCobroDialog from '@/modules/conversions/components/MoverCobroDialog';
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
  CurrencyEur, CheckCircle, Wallet, Receipt, ArrowLeft, User, Calendar,
  WarningCircle, CreditCard, ClockCounterClockwise,
} from '@phosphor-icons/react';

function fmt(n: unknown) {
  return new Intl.NumberFormat('es-ES', {
    style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2,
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
  /** Por qué no se puede mover ni quitar este cobro (factura o comisión de tutor ya pagada); null si se puede (CRM-ISEIE#856/858). */
  cobro_bloqueo?: string | null;
};
type Venta = {
  id: number; lead_id: number; producto_contratado: string;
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

function Chip({ tone, children }: { tone: 'ok' | 'warn' | 'bad' | 'mute'; children: React.ReactNode }) {
  const tones = {
    ok: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400',
    warn: 'bg-amber-100 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400',
    bad: 'bg-red-100 text-red-700 dark:bg-red-950/30 dark:text-red-400',
    mute: 'bg-muted text-muted-foreground',
  };
  return <span className={`px-2 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap ${tones[tone]}`}>{children}</span>;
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
  // Las 3 salidas de un cobro de más (CRM#1433/CRM-ISEIE#1024).
  const [editandoTotal, setEditandoTotal] = useState(false);
  const [nuevoTotal, setNuevoTotal] = useState('');
  const [guardandoTotal, setGuardandoTotal] = useState(false);
  const [moverPago, setMoverPago] = useState<Pago | null>(null);
  const [quitandoPago, setQuitandoPago] = useState<number | null>(null);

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

  // CRM#1433/CRM-ISEIE#1024: escribir a mano el importe correcto de la venta.
  async function guardarTotal() {
    const valor = Number(nuevoTotal);
    if (!valor || valor <= 0) { toast({ title: 'Importe inválido', variant: 'destructive' }); return; }
    setGuardandoTotal(true);
    try {
      await conversionsApi.update(Number(id), { importe_total: valor });
      toast({ title: 'Importe corregido' });
      setEditandoTotal(false);
      setRecarga((n) => n + 1);
    } catch (err: any) {
      toast({ title: 'No se pudo corregir', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally {
      setGuardandoTotal(false);
    }
  }

  // Quitar un pago entero (cualquiera, no solo el de más): CRM#1433/CRM-ISEIE#1024.
  async function quitarPago(pg: Pago) {
    if (!window.confirm(`¿Quitar el pago de ${fmt(pg.importe)} del ${fecha(pg.fecha)}? No se puede deshacer.`)) return;
    setQuitandoPago(pg.id);
    try {
      await conversionsApi.removePayment(pg.id);
      toast({ title: 'Pago eliminado' });
      setRecarga((n) => n + 1);
    } catch (err: any) {
      toast({ title: 'No se pudo quitar', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally {
      setQuitandoPago(null);
    }
  }

  // Devolver lo que SOBRA de un cobro de más (revisión del equipo, 28/12): con
  // un único pago, antes se borraba ENTERO y se perdía lo que sí estaba bien
  // cobrado. Ahora el servidor reduce el cobro a lo que corresponde, y solo lo
  // borra entero cuando es íntegramente lo que sobra.
  async function devolverExceso(pg: Pago) {
    if (!window.confirm(`¿Devolver lo que sobra de este pago (${fmt(pg.importe)})? No se puede deshacer.`)) return;
    setQuitandoPago(pg.id);
    try {
      const res = await conversionsApi.refundExcess(pg.id);
      const d = res?.success ? res.data : null;
      toast({
        title: d?.borrado ? 'Pago eliminado' : 'Cobro reducido',
        description: d ? `Se devolvieron ${fmt(d.devuelto)}${d.borrado ? '' : ` · queda ${fmt(d.importeFinal)}`}` : undefined,
      });
      setRecarga((n) => n + 1);
    } catch (err: any) {
      toast({ title: 'No se pudo devolver', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally {
      setQuitandoPago(null);
    }
  }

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
  const cuotasVenc = cuotasPend.filter((c) => new Date(c.fecha_vencimiento) < new Date());
  // CRM#1103: las que Stripe ya no cobrará solas (siguen pendientes).
  const cuotasCanceladas = cuotasPend.filter((c) => c.cobro_auto_cancelado_el);
  const deAnteriores = cuotas.filter((c) => (c.notas || '').toLowerCase().includes('facturacion anterior'));
  const cobradoDeMas = Number(venta.cobrado_de_mas || 0);
  const guardado = venta.importe_pagado_guardado;
  const noCuadra = guardado != null && Math.abs(Number(guardado) - Number(venta.importe_pagado || 0)) > 0.005;

  return (
    // El margen de scroll, como en Ventas (#619): la barra fija de arriba no
    // tapa lo que señala el recorrido de las cuotas (#611).
    <div className="space-y-5 pb-8 [&_[data-recorrido]]:scroll-mt-40 max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <button
        type="button"
        onClick={() => navigate(-1)}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft size={14} weight="bold" /> Volver
      </button>

      <PageHeader
        title={venta.lead_nombre || `Venta #${venta.id}`}
        subtitle={`${venta.producto_contratado || 'Sin programa'} · ${venta.proyecto_nombre || ''}`}
        actions={
          <span className="flex flex-wrap items-center gap-2">
            {/* El recorrido de las cuotas y los cobros (#611): solo con el botón (#681). */}
            <VerRecorrido id="venta-cuotas" />
            {/* «Crear link de pago» arriba (Diego, 19/11), con esta venta ya elegida. */}
            <BotonCrearLink leadId={venta.lead_id} conversionId={venta.id} />
            {/* «Generar plan de pago» (19/11): un link por cuota pendiente. */}
            <AccionesCobroVenta leadId={venta.lead_id} conversionId={venta.id} pendiente={pendiente} soloPlan />
            <button
              type="button"
              onClick={() => navigate(`/leads/${venta.lead_id}`)}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border text-sm font-semibold hover:bg-muted"
            >
              <User size={14} weight="bold" /> Ficha del cliente
            </button>
          </span>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard icon={CurrencyEur} iconBg="bg-violet-50 text-violet-600 dark:bg-violet-950/30 dark:text-violet-400"
          label="Importe de la venta" value={fmt(venta.importe_total)} />
        <KpiCard icon={CheckCircle} iconBg="bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-400"
          label="Cobrado" value={fmt(venta.importe_pagado)}
          badge={pagos.length ? `${pagos.length} pago${pagos.length === 1 ? '' : 's'}` : null}
          badgeColor="bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-400" />
        <KpiCard icon={Wallet} iconBg={pendiente > 0
          ? 'bg-orange-50 text-orange-600 dark:bg-orange-950/30 dark:text-orange-400'
          : 'bg-muted text-muted-foreground'}
          label="Pendiente" value={fmt(pendiente)}
          badge={cuotasPend.length ? `${cuotasPend.length} cuota${cuotasPend.length === 1 ? '' : 's'}` : null}
          badgeColor="bg-orange-50 text-orange-600 dark:bg-orange-950/30 dark:text-orange-400" trend="down" />
        <KpiCard icon={WarningCircle} iconBg={cuotasVenc.length
          ? 'bg-red-50 text-red-600 dark:bg-red-950/30 dark:text-red-400'
          : 'bg-muted text-muted-foreground'}
          label="Cuotas vencidas" value={String(cuotasVenc.length)} trend="down" />
      </div>

      {/* #692: «Cobrado» es lo que suman los pagos de abajo. Si el importe que
          guardaba la venta dice otra cosa, se avisa: se corrige venta a venta. */}
      {noCuadra && (
        <p role="alert" className="text-xs rounded-md border border-warning/40 bg-warning-soft text-warning-soft-foreground px-3 py-2">
          El cobrado que tenía apuntado la venta ({fmt(guardado)}) no coincide con sus pagos registrados
          ({fmt(venta.importe_pagado)}). Aquí se cuenta lo de los pagos. Hay que revisarla: o falta apuntar un pago o sobra el importe.
        </p>
      )}
      {cobradoDeMas > 0.005 && (
        <div role="alert" data-recorrido="venta-cobrado-de-mas" className="rounded-md border border-warning/40 bg-warning-soft text-warning-soft-foreground p-3 space-y-2">
          <p className="text-xs">
            Sus pagos suman {fmt(cobradoDeMas)} más que el importe de la venta. Suele ser un cobro repetido o un importe mal puesto.
          </p>
          {editandoTotal ? (
            <div className="flex flex-wrap items-center gap-2">
              <input type="number" step="0.01" min="0.01" value={nuevoTotal} onChange={(e) => setNuevoTotal(e.target.value)}
                className="h-8 w-32 px-2 rounded-md border border-border bg-card text-foreground text-sm" autoFocus />
              <button type="button" onClick={guardarTotal} disabled={guardandoTotal}
                className="h-8 px-3 rounded-md bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 disabled:opacity-50">
                {guardandoTotal ? 'Guardando…' : 'Guardar'}
              </button>
              <button type="button" onClick={() => setEditandoTotal(false)}
                className="h-8 px-3 rounded-md border border-border bg-card text-xs font-semibold hover:bg-muted">
                Cancelar
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {can('conversions.edit') && (
                <button type="button" onClick={() => { setNuevoTotal(String(venta.importe_total)); setEditandoTotal(true); }}
                  className="h-8 px-3 rounded-md border border-warning/50 bg-card text-xs font-semibold hover:bg-muted">
                  Corregir el total
                </button>
              )}
              {can('conversions.cobros') && pagos.length === 1 && (
                <>
                  <button type="button" onClick={() => setMoverPago(pagos[0])}
                    className="h-8 px-3 rounded-md border border-warning/50 bg-card text-xs font-semibold hover:bg-muted">
                    Unir a otra venta
                  </button>
                  <button type="button" onClick={() => devolverExceso(pagos[0])} disabled={quitandoPago === pagos[0].id}
                    className="h-8 px-3 rounded-md border border-warning/50 bg-card text-xs font-semibold hover:bg-muted disabled:opacity-50">
                    {quitandoPago === pagos[0].id ? 'Devolviendo…' : 'Devolver'}
                  </button>
                </>
              )}
              {can('conversions.cobros') && pagos.length > 1 && (
                <span className="text-[11px]">
                  Usa «Unir a otra venta» o «Quitar» en el pago que sobra, en la tabla de pagos de abajo.
                </span>
              )}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Primera columna: los datos y quien la vendio, uno debajo del otro. */}
        <div className="space-y-4">
        <div className="bg-card border border-border rounded-lg p-4 space-y-2.5 text-sm">
          <h3 className="font-semibold mb-1">Datos de la venta</h3>
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">Fecha</span>
            <span className="font-medium">{fecha(venta.fecha_conversion)}</span>
          </div>
          <FechaInicioEditable key={venta.id} conversionId={venta.id} value={venta.fecha_inicio}
            canEdit={can('conversions.edit')}
            onSaved={(nueva) => setVenta((v) => (v ? { ...v, fecha_inicio: nueva } : v))} />
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">Email</span>
            <span className="font-medium truncate">{venta.lead_email || '—'}</span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-muted-foreground">Método</span>
            <span className="font-medium">{venta.metodo_pago || '—'}</span>
          </div>
          {venta.fecha_compromiso_pago && (
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Compromiso de pago</span>
              <span className="font-medium">{fecha(venta.fecha_compromiso_pago)}</span>
            </div>
          )}
          {deAnteriores.length > 0 && (
            <p className="pt-2 text-[11px] text-amber-700 dark:text-amber-400 flex items-start gap-1.5">
              <ClockCounterClockwise size={13} weight="bold" className="mt-0.5 flex-shrink-0" />
              {deAnteriores.length} cuota{deAnteriores.length === 1 ? '' : 's'} de esta venta se cobraron bajo la facturación anterior.
            </p>
          )}
          {venta.notas_pago && (
            <p className="pt-2 text-[11px] text-muted-foreground whitespace-pre-line border-t border-border">{venta.notas_pago}</p>
          )}
        </div>

        {/* Quien vendio, y si la venta esta repartida entre dos gestoras. */}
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

        <div className="bg-card border border-border rounded-lg p-4 lg:col-span-2" data-recorrido="venta-cuotas">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold">Plan de cuotas</h3>
            {/* Qué documento lleva cada cuota y qué hacer si falta (CRM#1338). */}
            {cuotas.length > 0 && <VerRecorrido id="cuotas-y-facturas" />}
          </div>
          {cuotasCanceladas.length > 0 && (
            <p role="alert" className="mb-3 rounded-md bg-destructive-soft px-3 py-2 text-xs text-destructive-soft-foreground flex items-start gap-1.5">
              <WarningCircle size={14} weight="fill" className="mt-0.5 flex-shrink-0" aria-hidden="true" />
              <span>
                Stripe ya no cobrará sola{cuotasCanceladas.length === 1 ? ' la cuota' : 's las cuotas'}{' '}
                {cuotasCanceladas.map((c) => c.numero).join(', ')}: su cobro automático se canceló. Siguen pendientes
                (si vencen sin cobrarse, son impago). Mándale un link de pago de cada una o habla con el alumno.
              </span>
            </p>
          )}
          {cuotas.length === 0 ? (
            <EmptyState icon={Calendar} title="Sin plan de cuotas" description="Esta venta no está fraccionada." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-[11px] text-muted-foreground border-b border-border">
                  <tr>
                    <th className="text-left py-2 font-bold">#</th>
                    <th className="text-left py-2 font-bold">Vence</th>
                    <th className="text-right py-2 font-bold">Importe</th>
                    <th className="text-left py-2 font-bold pl-4" data-recorrido="venta-cuotas-estado">Estado</th>
                    <th className="hidden sm:table-cell text-left py-2 font-bold" data-recorrido="venta-cuotas-factura">Factura</th>
                  </tr>
                </thead>
                <tbody>
                  {cuotas.map((c, i) => {
                    const cobrada = !!c.fecha_cobro;
                    const vencida = !cobrada && new Date(c.fecha_vencimiento) < new Date();
                    const anterior = (c.notas || '').toLowerCase().includes('facturacion anterior');
                    return (
                      <tr key={c.id} className="border-b border-border/50 last:border-0">
                        <td className="py-2 font-semibold tabular-nums">{c.numero}</td>
                        <td className="py-2 text-muted-foreground">{fecha(c.fecha_vencimiento)}</td>
                        <td className="py-2 text-right tabular-nums font-medium">
                          {fmt(cobrada ? c.importe_cobrado : c.importe_previsto)}
                        </td>
                        <td className="py-2 pl-4">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {cobrada
                              ? <Chip tone="ok">Cobrada {fecha(c.fecha_cobro)}</Chip>
                              : vencida ? <Chip tone="bad">Vencida</Chip> : <Chip tone="warn">Pendiente</Chip>}
                            {c.pagado_por_stripe && <Chip tone="mute">Stripe</Chip>}
                            {cobrada && incidenciaDe(c.incidencia) && (
                              <span title={c.incidencia_nota || undefined} data-testid="incidencia-cuota">
                                <Chip tone={incidenciaDe(c.incidencia)!.tono}>{incidenciaDe(c.incidencia)!.texto}</Chip>
                              </span>
                            )}
                            {anterior && <Chip tone="mute">Facturación anterior</Chip>}
                            {!cobrada && c.cobro_auto_cancelado_el && (
                              <span title={c.cobro_auto_cancelado_motivo || undefined}>
                                <Chip tone="bad">Cobro automático cancelado</Chip>
                              </span>
                            )}
                          </div>
                          {cobrada && incidenciaDe(c.incidencia) && c.incidencia_nota && (
                            <p className="mt-1 text-[11px] text-muted-foreground">{c.incidencia_nota}</p>
                          )}
                          {/* En el móvil la columna «Factura» quedaba fuera, tras desplazar la
                              tabla: el documento va aquí, debajo del estado (CRM#1338). */}
                          {documentos.get(c.id) && (
                            <div className="mt-1.5 sm:hidden" data-recorrido={i === 0 ? 'venta-cuotas-factura' : undefined}>
                              <DocumentoCuota doc={documentos.get(c.id)!} conversionId={venta.id} primera={i === 0}
                                onEmitida={() => setRecarga((n) => n + 1)} />
                            </div>
                          )}
                          {!cobrada && c.cobro_auto_cancelado_el && (
                            <div className="mt-1 space-y-1">
                              <p className="text-[11px] text-muted-foreground">
                                Stripe, el {fecha(c.cobro_auto_cancelado_el)}
                                {c.cobro_auto_cancelado_motivo ? `: ${c.cobro_auto_cancelado_motivo}` : ''}
                              </p>
                              <LinkDeCuotaCancelada conversionId={venta.id} cuotaId={c.id} nombre={venta.lead_nombre} />
                            </div>
                          )}
                        </td>
                        <td className="hidden sm:table-cell py-2">
                          {documentos.get(c.id)
                            ? <DocumentoCuota doc={documentos.get(c.id)!} conversionId={venta.id} primera={i === 0}
                                onEmitida={() => setRecarga((n) => n + 1)} />
                            : c.factura_codigo
                              ? <span className="font-mono text-[11px] whitespace-nowrap">{c.factura_codigo}</span>
                              : <span className="text-muted-foreground text-[11px]">—</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Cobro automático de las cuotas con Stripe (309): tarjeta guardada y cuota a cuota. */}
      <CobroAutomaticoVenta conversionId={venta.id} />

      <EnlazarStripeCard conversionId={venta.id} onEnlazado={() => setRecarga((n) => n + 1)} />

      <div className="bg-card border border-border rounded-lg p-4" data-recorrido="venta-pagos">
        <h3 className="font-semibold mb-3">Pagos registrados ({pagos.length})</h3>
        {pagos.length === 0 ? (
          <EmptyState icon={CreditCard} title="Sin pagos" description="Todavía no se ha registrado ningún cobro." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-[11px] text-muted-foreground border-b border-border">
                <tr>
                  <th className="text-left py-2 font-bold">Fecha</th>
                  <th className="text-right py-2 font-bold">Importe</th>
                  <th className="text-left py-2 font-bold pl-4">Cuota</th>
                  <th className="text-left py-2 font-bold">Método</th>
                  <th className="text-left py-2 font-bold">Factura</th>
                  <th className="text-left py-2 font-bold">Notas</th>
                  {can('conversions.cobros') && <th className="text-left py-2 font-bold pl-4">Acciones</th>}
                </tr>
              </thead>
              <tbody>
                {pagos.map((pg) => {
                  // La misma regla que para borrar el cobro: factura vigente o comisión de tutor ya pagada (CRM-ISEIE#856/858).
                  const bloqueadoPorFactura = !!pg.cobro_bloqueo;
                  return (
                  <tr key={pg.id} className="border-b border-border/50 last:border-0">
                    <td className="py-2 text-muted-foreground whitespace-nowrap">{fecha(pg.fecha)}</td>
                    <td className="py-2 text-right tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">{fmt(pg.importe)}</td>
                    <td className="py-2 pl-4">{pg.cuota_numero ? <Chip tone="mute">Cuota {pg.cuota_numero}</Chip> : <span className="text-muted-foreground">—</span>}</td>
                    <td className="py-2">
                      {pg.pagado_por_stripe ? <Chip tone="mute">Stripe</Chip> : (pg.metodo || '—')}
                    </td>
                    <td className="py-2">
                      {pg.factura_codigo
                        ? <span className="font-mono text-[11px] whitespace-nowrap">{pg.factura_codigo}</span>
                        : <Chip tone="warn">Sin factura</Chip>}
                      {pg.factura_envio_nota && (
                        <span className="block text-[10px] text-warning-soft-foreground">{pg.factura_envio_nota}</span>
                      )}
                    </td>
                    <td className="py-2 text-[11px] text-muted-foreground max-w-[240px] truncate" title={pg.notas || ''}>{pg.notas || '—'}</td>
                    {can('conversions.cobros') && (
                      <td className="py-2 pl-4 whitespace-nowrap">
                        <span className="flex items-center gap-2" title={pg.cobro_bloqueo || ''}>
                          <button type="button" onClick={() => setMoverPago(pg)} disabled={bloqueadoPorFactura}
                            className="text-[11px] font-semibold text-primary hover:underline disabled:opacity-40 disabled:no-underline disabled:cursor-not-allowed">
                            Unir a otra venta
                          </button>
                          <button type="button" onClick={() => quitarPago(pg)} disabled={bloqueadoPorFactura || quitandoPago === pg.id}
                            className="text-[11px] font-semibold text-destructive hover:underline disabled:opacity-40 disabled:no-underline disabled:cursor-not-allowed">
                            {quitandoPago === pg.id ? 'Quitando…' : 'Quitar'}
                          </button>
                        </span>
                      </td>
                    )}
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <MoverCobroDialog
        open={!!moverPago}
        pago={moverPago}
        leadId={venta.lead_id}
        origenId={venta.id}
        onClose={() => setMoverPago(null)}
        onMovido={() => { setMoverPago(null); setRecarga((n) => n + 1); }}
      />
    </div>
  );
}
