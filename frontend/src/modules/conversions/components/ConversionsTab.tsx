import { useState, useEffect, useRef } from 'react';
import { conversionsApi, type Conversion, type Payment, type Refund, type Installment } from '../api/conversions.api';
import { toast } from '@/shared/hooks/useToast';
import ConversionDialog from './ConversionDialog';
import PaymentDialog from './PaymentDialog';
import RefundDialog from './RefundDialog';
import InstallmentsDialog from './InstallmentsDialog';
import EditConversionDialog from './EditConversionDialog';
import { Plus, Receipt, CreditCard, Trash, WarningCircle, CheckCircle, ArrowCounterClockwise, Coins, PencilSimple, Warning, UserMinus, X } from '@phosphor-icons/react';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import EmptyState from '@/shared/components/ui/EmptyState';
import InvoiceButton from '@/modules/invoices/components/InvoiceButton';
import EmitirBorradorDialog from '@/modules/invoices/components/EmitirBorradorDialog';
import { invoicesApi, type Invoice } from '@/modules/invoices/api/invoices.api';
import SendInvoiceDialog from '@/modules/invoices/components/SendInvoiceDialog';
import { formatCurrency, formatDate } from '@/shared/lib/format';
import { motivoParaNoBorrar, avisoNuevo, COBRO_NO_SE_BORRA, VENTA_NO_SE_BORRA } from '../api/cobroBloqueo';
import AccionNoPermitida from '@/shared/components/ui/AccionNoPermitida';
import BajaAlumnoCard from '@/modules/sales/components/BajaAlumnoCard';
import { hoyEnMadrid } from '@/shared/lib/fechas';

// Un cobro con factura vigente no se borra (CRM-ISEIE#856 + CRM-ISEIE#858): la
// regla y el texto son los del servidor, los mismos que en «Deshacer el pago».
const NO_SE_ELIMINA = 'No se puede eliminar este pago';

interface ConversionsTabTarget {
  id: number;
  nombre?: string;
  producto_nombre?: string;
}

interface ConversionsTabProps {
  lead: ConversionsTabTarget | null | undefined;
  projectId: number;
  canManage?: boolean;
  /** Sin `canManage`: por qué no (CRM#1341). Con él, «Editar» y «Eliminar» salen apagados y lo explican. */
  porQueNo?: string | null;
  /** Con `canManage` pero sin poder borrar ventas: por qué (CRM#1341). «Eliminar» sale apagado y lo dice. */
  porQueNoBorrar?: string | null;
}

export default function ConversionsTab({ lead, projectId, canManage, porQueNo, porQueNoBorrar }: ConversionsTabProps) {
  const [conversions, setConversions] = useState<Conversion[]>([]);
  const [loading, setLoading] = useState(true);
  // De qué prospecto es la lista que hay pintada: al recargar no se vuelve al esqueleto.
  const [cargadasDe, setCargadasDe] = useState<number | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [paymentDialogConv, setPaymentDialogConv] = useState<Conversion | null>(null);
  const [refundDialogConv, setRefundDialogConv] = useState<Conversion | null>(null);
  const [installmentsDialogConv, setInstallmentsDialogConv] = useState<Conversion | null>(null);
  const [editDialogConv, setEditDialogConv] = useState<Conversion | null>(null);
  // CRM-ISEIE#1066: «Dar de baja» desde la ficha del cliente, en cada compra.
  const [bajaConv, setBajaConv] = useState<Conversion | null>(null);
  // Escape cierra el diálogo de la baja, como el resto de capas.
  useEffect(() => {
    if (!bajaConv) return undefined;
    const alPulsar = (e: KeyboardEvent) => { if (e.key === 'Escape') setBajaConv(null); };
    window.addEventListener('keydown', alPulsar);
    return () => window.removeEventListener('keydown', alPulsar);
  }, [bajaConv]);
  const [pendingPayment, setPendingPayment] = useState<number | null>(null);
  const [pendingConversion, setPendingConversion] = useState<number | null>(null);
  const [deleteReason, setDeleteReason] = useState<string>('duplicada');
  const [deleteMotivo, setDeleteMotivo] = useState<string>('');
  const [refundsByConv, setRefundsByConv] = useState<Record<number, Refund[]>>({});
  const [sendInvoiceDialog, setSendInvoiceDialog] = useState<Invoice | null>(null);
  const [installmentsReload, setInstallmentsReload] = useState(0);
  // Sube con cada `load()`: el historial de pagos y las cuotas de cada venta
  // se cargan aparte y tienen que volver a pedirse cuando la pestaña recarga
  // (tras borrar un pago, o tras un 409, CRM-ISEIE#858). Sin esto el historial seguía
  // enseñando el cobro borrado y la cuota seguía «Pagada».
  const [recarga, setRecarga] = useState(0);

  // Tras registrar un pago: si la conversion tiene factura emitida y aún no
  // enviada, ofrecer enviarla por email (con confirmación, no automático).
  async function checkInvoiceAfterPayment(conversionId: number): Promise<void> {
    try {
      const res = await invoicesApi.byConversion(conversionId);
      if (res.success && res.data && res.data.tipo !== 'proforma' && res.data.estado === 'emitida' && res.data.cliente_email) {
        setSendInvoiceDialog(res.data);
      }
    } catch { /* silencioso */ }
  }

  async function loadRefunds(conversionId: number): Promise<void> {
    try {
      const r = await conversionsApi.listRefunds(conversionId);
      if (r.success) {
        setRefundsByConv((prev) => ({ ...prev, [conversionId]: r.data || [] }));
      }
    } catch { /* silencioso */ }
  }

  async function load(): Promise<void> {
    if (!lead?.id) return;
    const deQuien = lead.id;
    setLoading(true);
    try {
      const res = await conversionsApi.byLead(lead.id);
      if (res.success) setConversions((res.data as Conversion[]) || []);
    } catch {
      // silencioso — la tab mostrará estado vacío
    } finally {
      setLoading(false);
      setCargadasDe(deQuien);
      setRecarga((k) => k + 1);
    }
  }

  useEffect(() => { load(); }, [lead?.id]);
  // CRM#1438: un pago apuntado desde «Otros pagadores» (o asociado al añadir uno) cambia las ventas.
  useEffect(() => {
    const alCambiar = () => { load(); setInstallmentsReload((n) => n + 1); };
    window.addEventListener('ventas:cambiadas', alCambiar);
    return () => window.removeEventListener('ventas:cambiadas', alCambiar);
  }, [lead?.id]);

  // Tras cargar conversiones, traemos las devoluciones de cada una (suelen ser pocas).
  useEffect(() => {
    conversions.forEach((c) => { loadRefunds(c.id); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversions]);

  async function handleDeleteRefund(refundId: number): Promise<void> {
    if (!confirm('¿Eliminar esta devolución? La operación es irreversible.')) return;
    try {
      await conversionsApi.removeRefund(refundId);
      toast({ title: 'Devolución eliminada' });
      // Recargamos las devoluciones de TODAS las conversiones (la mas barata)
      conversions.forEach((c) => loadRefunds(c.id));
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    }
  }

  function handleDeletePayment(paymentId: number): void { setPendingPayment(paymentId); }
  async function doDeletePayment(): Promise<void> {
    if (pendingPayment === null) return;
    try {
      const res = await conversionsApi.removePayment(pendingPayment);
      toast({ title: 'Pago eliminado' });
      // La comisión de la gestora ya pagada no se rebaja: se avisa (CRM-ISEIE#858).
      if (res?.data?.aviso) toast({ title: 'Comisión ya pagada', description: res.data.aviso, variant: 'warning', duration: 10000 });
      await load();
    } catch (err: any) {
      if (COBRO_NO_SE_BORRA.includes(err?.data?.code)) {
        // El mismo título y el mismo texto que «Deshacer el pago» (CRM-ISEIE#856 + #858).
        toast({ title: NO_SE_ELIMINA, description: err.data.error, variant: 'destructive' });
        await load();
        return;
      }
      toast({ title: 'Error', description: err?.data?.error || 'Error desconocido', variant: 'destructive' });
    } finally { setPendingPayment(null); }
  }

  function handleDeleteConversion(id: number): void {
    setPendingConversion(id);
    setDeleteReason('duplicada');
    setDeleteMotivo('');
  }
  async function doDeleteConversion(): Promise<void> {
    if (pendingConversion === null) return;
    if (deleteReason === 'otro' && deleteMotivo.trim().length < 3) {
      toast({ title: 'Detalle requerido', description: 'Si motivo = Otro, escribe el detalle (mín 3 chars)', variant: 'destructive' });
      return;
    }
    try {
      await conversionsApi.remove(pendingConversion, { reason: deleteReason, motivo: deleteMotivo.trim() || null });
      // El diálogo se cierra en cuanto contesta el servidor, no al acabar de
      // recargar: con la lista lenta se quedaba abierto encima del aviso.
      setPendingConversion(null);
      toast({ title: 'Conversión eliminada', description: 'Queda registro en el historial del lead' });
      await load();
    } catch (err: any) {
      if (VENTA_NO_SE_BORRA.includes(err?.data?.code)) {
        // Con facturas sin anular o comisiones pagadas no se borra (CRM-ISEIE#862): el
        // servidor dice cuáles; se enseña tal cual y se recarga por si cambió.
        // Dice qué facturas anular, con su número: se deja 10 s para poder leerlo.
        setPendingConversion(null);
        toast({ title: 'No se puede eliminar esta compra', description: err.data.error, variant: 'destructive', duration: 10000 });
        await load();
        return;
      }
      toast({ title: 'Error', description: err?.data?.error || 'Error desconocido', variant: 'destructive' });
    } finally { setPendingConversion(null); }
  }

  /*
    EL ESQUELETO, SOLO LA PRIMERA VEZ (25/11, Ana y la venta 540).

    Al cobrar una cuota, un abono o registrar la venta, su diálogo llama a
    `load()` para refrescar la lista. Con `if (loading) return <esqueleto/>` la
    pestaña entera —y con ella el diálogo abierto, que se pinta más abajo— se
    desmontaba mientras recargaba, y al volver salía de cero: sin «Emitir ya la
    factura de este cobro» (CRM#1043). El cobro quedaba en la cola y la gestora
    no veía dónde emitir su factura. Ahora el esqueleto solo sale mientras no
    hay nada de ESTE prospecto; al recargar se queda lo que había.
  */
  if (loading && cargadasDe !== lead?.id) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 animate-pulse" aria-busy="true">
        {[1, 2, 3].map((i) => (
          <div key={i} className="bg-card border border-border rounded-md p-3">
            <div className="h-3 w-24 bg-muted rounded mb-2" />
            <div className="h-7 w-32 bg-muted rounded" />
          </div>
        ))}
      </div>
    );
  }

  const totalFacturado = conversions.reduce((acc, c) => acc + Number(c.importe_total), 0);
  const totalPagado = conversions.reduce((acc, c) => acc + Number(c.importe_pagado), 0);
  const totalPendiente = totalFacturado - totalPagado;

  return (
    <div className="space-y-4">
      {/* Header con stats */}
      <div className="flex items-start justify-between">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 flex-1">
          <div className="bg-card border border-border rounded-md p-3">
            <div className="text-[10px] text-muted-foreground font-bold mb-1">Total facturado</div>
            <div className="text-xl font-semibold tabular-nums">{formatCurrency(totalFacturado)}</div>
          </div>
          <div className="bg-card border border-border rounded-md p-3">
            <div className="text-[10px] text-muted-foreground font-bold mb-1">Total pagado</div>
            <div className="text-xl font-semibold text-green-600 tabular-nums">{formatCurrency(totalPagado)}</div>
          </div>
          <div className="bg-card border border-border rounded-md p-3">
            <div className="text-[10px] text-muted-foreground font-bold mb-1">Pendiente</div>
            <div className="text-xl font-semibold text-orange-600 tabular-nums">{formatCurrency(totalPendiente)}</div>
          </div>
        </div>
      </div>

      {canManage && (
        <button
          onClick={() => setDialogOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40 focus:ring-offset-2"
        >
          <Plus size={16} weight="bold" />
          Nueva conversión
        </button>
      )}

      {/* Lista de conversiones */}
      {conversions.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title="Aún no hay compras registradas"
          description="Registra una conversión cuando este lead complete una compra."
          action={
            canManage && (
              <button
                onClick={() => setDialogOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors"
              >
                <Plus size={14} weight="bold" />
                Registrar primera conversión
              </button>
            )
          }
        />
      ) : (
        <div className="space-y-3">
          {conversions.map((c) => {
            const pendiente = Number(c.importe_total) - Number(c.importe_pagado);
            const pagado = pendiente === 0;
            // Vencida con la regla del servidor (CRM#1570): con plan, por sus cuotas; sin
            // plan, por el compromiso, salvo que se cobre por una suscripción de Stripe
            // activa (va al día: lo que falta es el plan). Sin el dato, como antes.
            const sinPlan = !!c.suscripcion_sin_plan && pendiente > 0;
            const vencido = typeof c.vencida === 'boolean'
              ? c.vencida && pendiente > 0
              : !sinPlan && !!c.fecha_compromiso_pago && pendiente > 0 && new Date(c.fecha_compromiso_pago) < new Date();

            return (
              <div key={c.id} className="bg-card border border-border rounded-md p-4">
                {/* Gemela de CRM#917: en el móvil la fila de botones iba al lado
                    del programa y sacaba la página de la pantalla. En pantallas
                    estrechas baja debajo y salta de línea; en el PC sigue a la
                    derecha, en una línea. */}
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between mb-3">
                  {/* CRM-ISEIE#1066: con «Dar de baja» la fila de botones aplastaba el nombre
                      del curso (una palabra por línea). El título guarda un ancho mínimo y los
                      botones bajan de línea cuando no caben. */}
                  <div className="min-w-0 sm:flex-1 sm:min-w-[12rem]">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <h3 className="font-semibold">{c.producto_contratado}</h3>
                      {pagado && <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300"><CheckCircle size={10} weight="fill" /> Pagado</span>}
                      {vencido && <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300"><WarningCircle size={10} weight="fill" /> Vencido</span>}
                      {!pagado && !vencido && !sinPlan && <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-300">Pendiente</span>}
                      {sinPlan && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300"
                          title="Stripe la cobra cada mes con una suscripción, pero la venta no tiene plan de cuotas: sin él, el CRM no sabe qué cuota toca ni cuándo.">
                          <Coins size={10} weight="bold" /> Suscripción sin plan de cuotas
                        </span>
                      )}
                      {c.baja_fecha && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-muted text-muted-foreground"
                          title={`Alumno de baja desde el ${formatDate(c.baja_fecha)}`}>
                          <UserMinus size={10} weight="bold" /> {String(c.baja_fecha).slice(0, 10) > hoyEnMadrid() ? 'Baja programada' : 'De baja'}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {formatDate(c.fecha_conversion)} {c.metodo_pago ? `• ${c.metodo_pago}` : ''}
                      {c.fecha_compromiso_pago && ` • Compromiso: ${formatDate(c.fecha_compromiso_pago)}`}
                      {c.fecha_inicio && ` • Inicio del curso: ${formatDate(c.fecha_inicio)}`}
                    </div>
                  </div>
                  {canManage && (
                    <div className="flex flex-wrap gap-1 sm:justify-end sm:max-w-[65%]">
                      {!pagado && (
                        <button
                          onClick={() => setPaymentDialogConv(c)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20"
                        >
                          <CreditCard size={14} weight="bold" />
                          Abonar
                        </button>
                      )}
                      {/* Factura "general" de la conversión SOLO si aún no hay pagos
                          (emisión manual). Con pagos, cada pago lleva su propia
                          factura (se ve en la lista de pagos). */}
                      {(Number(c.payments_count) || 0) === 0 && (
                        <InvoiceButton
                          projectId={projectId}
                          leadId={lead.id}
                          conversionId={c.id}
                          importePagado={Number(c.importe_pagado) || 0}
                          items={(c.items && c.items.length > 0)
                            ? c.items.map(it => ({ descripcion: it.descripcion, cantidad: it.cantidad, precio_unitario: Number(it.precio_unitario) }))
                            : [{ descripcion: `Producto/servicio: servicio académico, ${c.producto_contratado || 'programa'}`, cantidad: 1, precio_unitario: Number(c.importe_total) }]}
                        />
                      )}
                      <button
                        onClick={() => setEditDialogConv(c)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-sky-100 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300 text-xs font-semibold hover:bg-sky-200 dark:hover:bg-sky-950/60"
                        title="Editar datos de la conversión (producto, importe, fechas, método)"
                      >
                        <PencilSimple size={14} weight="bold" />
                        Editar
                      </button>
                      <button
                        onClick={() => setInstallmentsDialogConv(c)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-violet-100 text-violet-800 dark:bg-violet-950/40 dark:text-violet-300 text-xs font-semibold hover:bg-violet-200 dark:hover:bg-violet-950/60"
                        title={c.metodo_pago === 'fraccionado' ? 'Ver/editar cuotas' : 'Convertir a fraccionado'}
                      >
                        <Coins size={14} weight="bold" />
                        {sinPlan ? 'Crear plan de cuotas' : c.metodo_pago === 'fraccionado' ? 'Cuotas' : 'Fraccionar'}
                      </button>
                      <button
                        onClick={() => setBajaConv(c)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-muted text-foreground text-xs font-semibold hover:bg-muted/70"
                        title={c.baja_fecha ? 'Ver, cambiar o deshacer la baja del alumno' : 'Dar de baja al alumno: deja el curso o no pagará más'}
                      >
                        <UserMinus size={14} weight="bold" />
                        {c.baja_fecha ? 'Baja' : 'Dar de baja'}
                      </button>
                      {Number(c.importe_pagado) > 0 && (
                        <button
                          onClick={() => setRefundDialogConv(c)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 text-xs font-semibold hover:bg-amber-200 dark:hover:bg-amber-950/60"
                          title="Registrar devolución (fase de prueba)"
                        >
                          <ArrowCounterClockwise size={14} weight="bold" />
                          Devolver
                          <span className="text-[8px] font-bold uppercase opacity-70">test</span>
                        </button>
                      )}
                      {porQueNoBorrar ? (
                        <AccionNoPermitida porque={porQueNoBorrar} ariaLabel="Eliminar (no disponible)" testId="borrar-venta-no-permitido"
                          className="p-1 rounded-md text-muted-foreground">
                          <Trash size={14} weight="bold" />
                        </AccionNoPermitida>
                      ) : (
                        <button
                          onClick={() => handleDeleteConversion(c.id)}
                          className="p-1 rounded-md hover:bg-red-50 text-muted-foreground hover:text-red-600"
                          title="Eliminar"
                        >
                          <Trash size={14} weight="bold" />
                        </button>
                      )}
                    </div>
                  )}
                  {/* Sin poder gestionarla: no se esconde, sale apagado y dice por qué (gemela de CRM#1341). */}
                  {!canManage && porQueNo && (
                    <div className="flex flex-wrap gap-1 sm:justify-end sm:max-w-[65%]" data-testid="venta-acciones-no-permitidas">
                      <AccionNoPermitida porque={porQueNo} testId="editar-venta-no-permitido"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-sky-100 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300 text-xs font-semibold">
                        <PencilSimple size={14} weight="bold" />
                        Editar
                      </AccionNoPermitida>
                      <AccionNoPermitida porque={porQueNo} ariaLabel="Eliminar (no disponible)"
                        className="p-1 rounded-md text-muted-foreground">
                        <Trash size={14} weight="bold" />
                      </AccionNoPermitida>
                    </div>
                  )}
                </div>

                {/* Items comprados (multi-producto) */}
                {c.items && c.items.length > 0 && (
                  <div className="mb-3 border border-border rounded-md divide-y divide-border">
                    {c.items.map((it) => (
                      <div key={it.id} className="flex items-center justify-between px-3 py-1.5 text-xs">
                        <span className="flex items-center gap-2">
                          <span className="inline-flex items-center justify-center min-w-[22px] h-[18px] px-1 rounded bg-primary/10 text-primary font-bold text-[10px]">{it.cantidad}×</span>
                          {it.descripcion}
                        </span>
                        <span className="tabular-nums text-muted-foreground">
                          {formatCurrency(Number(it.precio_unitario))} {it.cantidad > 1 && `· ${formatCurrency(Number(it.subtotal))}`}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Desglose descuento + IVA */}
                {(c.descuento_tipo !== 'none' || Number(c.descuento_importe) > 0) && (
                  <div className="mb-3 bg-emerald-50/50 dark:bg-emerald-950/10 border border-emerald-200 dark:border-emerald-900 rounded-md px-3 py-2 text-xs space-y-0.5">
                    <div className="flex justify-between text-muted-foreground">
                      <span>Subtotal</span><span className="tabular-nums">{formatCurrency(Number(c.subtotal_bruto || c.importe_total))}</span>
                    </div>
                    <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-semibold">
                      <span>Descuento {c.descuento_tipo === 'pct' ? `(${Number(c.descuento_valor)}%)` : '(monto)'}</span>
                      <span className="tabular-nums">−{formatCurrency(Number(c.descuento_importe))}</span>
                    </div>
                    {!c.iva_exento && Number(c.iva_importe) > 0 && (
                      <div className="flex justify-between text-muted-foreground">
                        <span>IVA ({Number(c.iva_pct)}%){c.iva_incluido ? ' incl.' : ''}</span><span className="tabular-nums">{formatCurrency(Number(c.iva_importe))}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Importes */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3">
                  <div className="bg-muted/50 rounded-lg p-2">
                    <div className="text-[9px] text-muted-foreground font-bold">Total</div>
                    <div className="text-sm font-semibold tabular-nums">{formatCurrency(c.importe_total)}</div>
                  </div>
                  <div className="bg-muted/50 rounded-lg p-2">
                    <div className="text-[9px] text-muted-foreground font-bold">Pagado</div>
                    <div className="text-sm font-semibold text-green-600 tabular-nums">{formatCurrency(c.importe_pagado)}</div>
                  </div>
                  <div className="bg-muted/50 rounded-lg p-2">
                    <div className="text-[9px] text-muted-foreground font-bold">Pendiente</div>
                    <div className="text-sm font-semibold text-orange-600 tabular-nums">{formatCurrency(pendiente)}</div>
                  </div>
                </div>

                {/* En ventas fraccionadas se muestran AMBAS cosas: el plan y el
                    historial de cobros. Así la inicial no desaparece por no estar
                    vinculada a una cuota del plan. */}
                {c.metodo_pago === 'fraccionado' && (
                  <CuotasInline
                    conversionId={c.id}
                    canManage={canManage}
                    refreshKey={installmentsReload + recarga}
                    onManage={() => setInstallmentsDialogConv(c)}
                  />
                )}
                {(Number(c.payments_count) || 0) > 0 && (
                  <details open={c.metodo_pago === 'fraccionado'} className="text-xs mt-3">
                    <summary className="cursor-pointer text-muted-foreground hover:text-foreground font-semibold">
                      Ver historial de {c.payments_count} pago{Number(c.payments_count) !== 1 ? 's' : ''}
                    </summary>
                    <PaymentsList
                      conversionId={c.id}
                      onDelete={handleDeletePayment}
                      canManage={canManage}
                      markInitial={c.metodo_pago === 'fraccionado'}
                      refreshKey={recarga}
                    />
                  </details>
                )}

                {/* Devoluciones (FASE DE PRUEBA) */}
                {(refundsByConv[c.id]?.length || 0) > 0 && (
                  <div className="mt-3 pt-3 border-t border-amber-200 dark:border-amber-900">
                    <div className="flex items-center gap-2 mb-2">
                      <ArrowCounterClockwise size={12} className="text-amber-600" weight="bold" />
                      <span className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300">
                        Devoluciones registradas — fase de prueba
                      </span>
                      <span className="text-[10px] text-muted-foreground ml-auto">
                        Neto cobrado: {formatCurrency(Number(c.importe_pagado) - (refundsByConv[c.id] || []).reduce((s, r) => s + Number(r.importe), 0))}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {(refundsByConv[c.id] || []).map((r) => (
                        <div key={r.id} className="flex items-center gap-2 text-[11px] bg-amber-50/50 dark:bg-amber-950/20 rounded px-2 py-1">
                          <span className="font-mono text-muted-foreground">{r.fecha}</span>
                          <span className="font-semibold text-amber-700 dark:text-amber-300 tabular-nums">−{formatCurrency(r.importe)}</span>
                          <span className="flex-1 text-muted-foreground truncate">{r.motivo || '(sin motivo)'}</span>
                          {r.created_by_nombre && <span className="text-muted-foreground italic">por {r.created_by_nombre}</span>}
                          {canManage && (
                            <button onClick={() => handleDeleteRefund(r.id)}
                              className="text-muted-foreground hover:text-red-600 p-0.5"
                              title="Eliminar devolución">
                              <Trash size={10} weight="bold" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ConversionDialog
        open={dialogOpen}
        onClose={() => setDialogOpen(false)}
        lead={lead}
        projectId={projectId}
        onCreated={() => load()}
      />

      <PaymentDialog
        open={!!paymentDialogConv}
        onClose={() => setPaymentDialogConv(null)}
        conversion={paymentDialogConv}
        onPaid={() => {
          const convId = paymentDialogConv?.id;
          load();
          if (convId) checkInvoiceAfterPayment(convId);
        }}
      />
      {sendInvoiceDialog && (
        <SendInvoiceDialog
          invoice={sendInvoiceDialog}
          onClose={() => setSendInvoiceDialog(null)}
          onSent={() => setSendInvoiceDialog(null)}
        />
      )}
      <RefundDialog
        open={!!refundDialogConv}
        conversion={refundDialogConv}
        onClose={() => setRefundDialogConv(null)}
        onSaved={() => {
          const id = refundDialogConv?.id;
          setRefundDialogConv(null);
          if (id) loadRefunds(id);
        }}
      />
      <ConfirmDialog open={pendingPayment !== null} title="¿Eliminar pago?" message="Se recalculará el total de la conversión." onConfirm={doDeletePayment} onCancel={() => setPendingPayment(null)} />
      {/* Dialog eliminar conversión con motivo obligatorio para auditoría */}
      {pendingConversion !== null && (
        <div className="fixed inset-0 !m-0 z-[80] flex items-center justify-center p-4" onClick={() => setPendingConversion(null)}>
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" />
          <div role="dialog" className="relative bg-card rounded-lg border border-border w-full max-w-md p-5" onClick={(e) => e.stopPropagation()}>
            <h4 className="font-semibold text-base mb-1">Eliminar compra</h4>
            <p className="text-xs text-muted-foreground mb-4">
              Se eliminarán todos sus pagos. Esta acción no se puede deshacer, pero quedará un registro en el historial del lead con el motivo. Si tiene facturas sin anular o comisiones ya pagadas, no se podrá eliminar.
            </p>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-foreground mb-1.5 block">Motivo *</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    { value: 'duplicada', label: 'Duplicada' },
                    { value: 'error_carga', label: 'Error al cargar' },
                    { value: 'anulacion_cliente', label: 'Anulación cliente' },
                    { value: 'otro', label: 'Otro' },
                  ].map((r) => (
                    <button key={r.value} type="button"
                      onClick={() => setDeleteReason(r.value)}
                      className={`h-9 rounded-md border text-xs font-medium ${deleteReason === r.value ? 'bg-red-600 text-white border-red-600' : 'border-border bg-card hover:bg-muted'}`}
                    >{r.label}</button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-xs font-semibold text-foreground mb-1.5 block">
                  Detalle {deleteReason === 'otro' ? '*' : '(opcional)'}
                </label>
                <textarea
                  value={deleteMotivo}
                  onChange={(e) => setDeleteMotivo(e.target.value)}
                  rows={2}
                  placeholder={deleteReason === 'duplicada' ? 'Ej: misma compra cargada 2 veces por error' : 'Detalle del motivo...'}
                  className="w-full px-3 py-2 rounded-md border border-border bg-card text-sm resize-none"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setPendingConversion(null)}
                className="h-9 px-4 rounded-md border border-border bg-card text-sm font-medium hover:bg-muted">
                Cancelar
              </button>
              <button onClick={doDeleteConversion}
                className="h-9 px-4 rounded-md bg-red-600 text-white text-sm font-semibold hover:bg-red-700 inline-flex items-center gap-1">
                <Trash size={14} weight="bold" /> Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
      {bajaConv && (
        <div className="fixed inset-0 !m-0 z-[80] flex items-center justify-center p-4" onClick={() => setBajaConv(null)}>
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" />
          <div role="dialog" aria-modal="true" aria-label={`Baja del alumno: ${bajaConv.producto_contratado}`}
            className="relative w-full max-w-lg max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => setBajaConv(null)} aria-label="Cerrar"
              className="absolute right-2 top-2 z-10 p-1.5 rounded-md text-muted-foreground hover:bg-muted">
              <X size={16} weight="bold" />
            </button>
            <BajaAlumnoCard conversionId={bajaConv.id} producto={bajaConv.producto_contratado} onCambio={() => load()} />
          </div>
        </div>
      )}
      <InstallmentsDialog
        conversion={installmentsDialogConv}
        onClose={() => setInstallmentsDialogConv(null)}
        onSaved={() => { load(); setInstallmentsReload((k) => k + 1); }}
      />
      <EditConversionDialog
        conversion={editDialogConv}
        onClose={() => setEditDialogConv(null)}
        onSaved={() => load()}
      />
    </div>
  );
}

interface PaymentsListProps {
  conversionId: number;
  onDelete: (id: number) => void;
  canManage?: boolean;
  markInitial?: boolean;
  /** Cambia cuando la pestaña recarga: el historial se vuelve a pedir. */
  refreshKey?: number;
}

function PaymentsList({ conversionId, onDelete, canManage, markInitial, refreshKey = 0 }: PaymentsListProps) {
  const [payments, setPayments] = useState<Payment[] | null>(null);
  // Un doble clic en la papelera no apila el mismo aviso.
  const avisosVistos = useRef(new Map<string, number>());

  const reload = () => {
    conversionsApi.getById(conversionId).then(res => {
      if (res.success && res.data) setPayments(res.data.payments || []);
    });
  };
  useEffect(reload, [conversionId, refreshKey]);

  if (!payments) return <div className="mt-2 text-muted-foreground">Cargando…</div>;

  const initialId = markInitial && payments.length > 0
    ? [...payments].sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)) || a.id - b.id)[0].id
    : null;

  return (
    <ul className="mt-2 space-y-1">
      {payments.map(p => (
        <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 bg-muted/30 rounded px-2 py-1.5">
          <div className="min-w-0">
            <span className="font-semibold tabular-nums whitespace-nowrap">{formatCurrency(p.importe)}</span>
            <span className="text-muted-foreground ml-2 whitespace-nowrap">{formatDate(p.fecha)}</span>
            {p.id === initialId && (
              <span className="ml-2 inline-flex items-center rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-800 dark:bg-violet-950/50 dark:text-violet-300">
                Inicial pagada
              </span>
            )}
            {(p.pagado_por_stripe || p.metodo === 'tarjeta_stripe') && (
              <span className="ml-2 inline-flex items-center rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300">
                Pagado por Stripe
              </span>
            )}
            {p.cuota_numero && <span className="text-muted-foreground ml-2 whitespace-nowrap">· Cuota {p.cuota_numero}</span>}
            {/* La nota que pone el CRM al cobrar una cuota es «Cuota N»: ya sale arriba. */}
            {p.notas && !(p.cuota_numero && p.notas.trim() === `Cuota ${p.cuota_numero}`) && (
              <span className="text-muted-foreground ml-2">• {p.notas}</span>
            )}
          </div>
          <div className="flex items-center gap-1.5 flex-shrink-0 ml-auto">
            {/* Factura de ESTE pago */}
            <PaymentInvoiceCell src={p} onChanged={reload} />
            {canManage && (
              <button
                onClick={() => {
                  // Lo dice antes de preguntar «¿Eliminar pago?», con el texto del servidor.
                  const motivo = motivoParaNoBorrar(p);
                  if (!motivo) onDelete(p.id);
                  else if (avisoNuevo(avisosVistos.current, `${p.id}:${motivo}`)) {
                    toast({ title: NO_SE_ELIMINA, description: motivo, variant: 'destructive' });
                  }
                }}
                className="text-muted-foreground hover:text-red-600 p-0.5"
                title={motivoParaNoBorrar(p) || 'Eliminar pago'}
                aria-label="Eliminar pago">
                <Trash size={12} weight="bold" />
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

// Campos de factura que trae tanto un pago como una cuota cobrada.
interface FacturaSrc {
  factura_id?: number | null;
  factura_codigo?: string | null;
  factura_estado?: string | null;
  factura_tipo?: string | null;
  /** Anulada (CRM#793): se dice, como en el plan de cuotas. */
  factura_anulada?: boolean;
  cliente_nif?: string | null;
  cliente_direccion?: string | null;
  cliente_ciudad?: string | null;
  cliente_cp?: string | null;
  cliente_pais?: string | null;
}

// Muestra la factura correspondiente a un pago/cuota concreto:
// - completa → "Nº X" abre el PDF.
// - con datos faltantes → "Nº X · faltan datos" abre el diálogo para completarlos.
// - sin factura → nada.
function PaymentInvoiceCell({ src, onChanged }: { src: FacturaSrc; onChanged: () => void }) {
  const [emitOpen, setEmitOpen] = useState(false);
  const [inv, setInv] = useState<Invoice | null>(null);

  if (!src.factura_id) return null;
  const isProforma = src.factura_tipo === 'proforma';
  const isDraft = src.factura_estado === 'borrador';
  const noVal = (v?: string | null) => !v || String(v).trim() === '' || String(v).trim() === '—';
  const faltan = isProforma ? [] : [
    ['NIF', src.cliente_nif], ['dirección', src.cliente_direccion],
    ['ciudad', src.cliente_ciudad], ['CP', src.cliente_cp], ['país', src.cliente_pais],
  ].filter(([, v]) => noVal(v as string)).map(([k]) => k);
  const incompleta = !isDraft && faltan.length > 0;
  const warn = isDraft || incompleta;

  async function onClick() {
    if (warn) {
      const res = await invoicesApi.getOne(src.factura_id!);
      if (res.success && res.data) { setInv(res.data); setEmitOpen(true); }
      return;
    }
    invoicesApi.openPdf(src.factura_id!).catch((e: unknown) =>
      toast({ title: 'No se pudo abrir el PDF', description: (e as { message?: string })?.message, variant: 'destructive' }));
  }

  return (
    <>
      <button
        onClick={onClick}
        title={warn ? 'Faltan datos: complétalos para descargar/enviar' : `Ver factura ${src.factura_codigo || ''}`}
        className={`inline-flex items-center gap-1 h-6 px-2 rounded text-[10px] font-semibold border ${
          warn ? 'border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300'
               : 'border-border bg-card hover:bg-muted'}`}
      >
        {warn ? <Warning size={11} weight="bold" /> : <Receipt size={11} weight="bold" />}
        {isDraft ? 'BORRADOR' : `Nº ${src.factura_codigo || ''}`}{src.factura_anulada ? ' · anulada' : ''}{incompleta ? ' · faltan datos' : ''}
      </button>
      {emitOpen && inv && (
        <EmitirBorradorDialog
          invoice={inv}
          onClose={() => setEmitOpen(false)}
          onEmitted={(codigo, id) => {
            setEmitOpen(false);
            toast({ title: 'Factura lista', description: codigo });
            invoicesApi.openPdf(id).catch(() => {});
            onChanged();
          }}
        />
      )}
    </>
  );
}

// Plan de cuotas de una conversión fraccionada. Muestra cada cuota con su
// vencimiento; las pagadas muestran su factura (una por cuota); las pendientes
// permiten registrar el pago (abre el diálogo de cuotas, que crea el pago +
// su factura al cobrar). Los pagos pueden ir en cualquier orden.
function CuotasInline({ conversionId, canManage, refreshKey, onManage }:
  { conversionId: number; canManage?: boolean; refreshKey: number; onManage: () => void }) {
  const [cuotas, setCuotas] = useState<Installment[] | null>(null);

  const reload = () => conversionsApi.getById(conversionId).then((res) => {
    if (res.success && res.data) setCuotas(res.data.installments || []);
  });
  useEffect(() => { reload(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [conversionId, refreshKey]);

  if (!cuotas) return <div className="mt-3 text-xs text-muted-foreground">Cargando cuotas…</div>;
  if (cuotas.length === 0) return null;

  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const pagadas = cuotas.filter((q) => q.fecha_cobro).length;

  return (
    <div className="mt-3 border-t border-border pt-3">
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 mb-2">
        <span className="text-[10px] font-bold uppercase text-muted-foreground flex items-center gap-1">
          <Coins size={12} weight="bold" /> Plan de cuotas — {pagadas}/{cuotas.length} pagadas
        </span>
        {canManage && (
          <button onClick={onManage} className="text-[11px] text-primary hover:underline">Gestionar cuotas</button>
        )}
      </div>
      <ul className="space-y-1">
        {cuotas.map((q) => {
          const pagada = !!q.fecha_cobro;
          const vence = q.fecha_vencimiento ? new Date(q.fecha_vencimiento) : null;
          const vencida = !pagada && vence !== null && vence < hoy;
          return (
            <li key={q.id} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded px-2 py-1.5 text-xs bg-muted/30">
              <div className="min-w-0 flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center justify-center min-w-[22px] h-[18px] px-1 rounded bg-primary/10 text-primary font-bold text-[10px]">#{q.numero}</span>
                <span className="font-semibold tabular-nums">{formatCurrency(Number(pagada ? (q.importe_cobrado ?? q.importe_previsto) : q.importe_previsto))}</span>
                {pagada ? (
                  <span className="text-green-600 dark:text-green-400 inline-flex items-center gap-1 whitespace-nowrap">
                    <CheckCircle size={11} weight="fill" /> Pagada {formatDate(q.fecha_cobro!)}
                  </span>
                ) : (
                  <span className={`whitespace-nowrap ${vencida ? "text-red-600 dark:text-red-400 font-medium" : "text-muted-foreground"}`}>
                    Vence {formatDate(q.fecha_vencimiento)}{vencida ? ' · vencida' : ''}
                  </span>
                )}
                {pagada && (q.pagado_por_stripe || q.metodo === 'tarjeta_stripe') && (
                  <span className="inline-flex items-center rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300">
                    Pagado por Stripe
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0 ml-auto">
                {pagada ? (
                  <PaymentInvoiceCell src={q} onChanged={reload} />
                ) : canManage && (
                  <button onClick={onManage}
                    className="inline-flex items-center gap-1 h-6 px-2 rounded text-[10px] font-semibold border border-primary/40 bg-primary/10 text-primary hover:bg-primary/20">
                    <CreditCard size={11} weight="bold" /> Registrar pago
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
