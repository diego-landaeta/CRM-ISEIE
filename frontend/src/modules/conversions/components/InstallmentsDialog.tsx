import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { incidenciaDe } from '../lib/incidenciaCuota';
import { X, CalendarBlank, Plus, Trash, CheckCircle, Coins, Warning } from '@phosphor-icons/react';
import { Link } from 'react-router-dom';
import { conversionsApi, type Conversion } from '../api/conversions.api';
import { motivoParaNoBorrar, avisoNuevo, COBRO_NO_SE_BORRA, type CamposBloqueoCobro } from '../api/cobroBloqueo';
import { toast } from '@/shared/hooks/useToast';
import Select from '@/shared/components/ui/Select';
import { formatCurrency, formatDate } from '@/shared/lib/format';
import EmitirFacturaCobro from '@/modules/invoices/components/EmitirFacturaCobro';
import DocumentoAlCobrar from './DocumentoAlCobrar';
import { hoyEnMadrid } from '@/shared/lib/fechas';
import { fechasMensuales, primeraCuotaPorDefecto } from '../lib/primeraCuota';

interface Installment extends CamposBloqueoCobro {
  id?: number;
  numero?: number;
  importe_previsto: number;
  fecha_vencimiento: string;
  fecha_cobro?: string | null;
  importe_cobrado?: number | null;
  metodo?: string | null;
  metodo_pago?: string | null;
  // La forma de pago y la referencia del COBRO de la cuota (una cuota saldada
  // con un abono no siempre tiene su propio `metodo`).
  pago_metodo?: string | null;
  pago_referencia?: string | null;
  concepto?: string | null;
  factura_id?: number | null;
  factura_codigo?: string | null;
  factura_estado?: string | null;
  /** CRM#1438: devuelta, en disputa o disputa perdida/ganada, con su nota. */
  incidencia?: string | null;
  incidencia_nota?: string | null;
  /**
   * CRM-ISEIE#953 (gemela de CRM#1339): un cargo de Stripe de este alumno, de los
   * últimos días, que aún no se ha enlazado a la venta y casa con lo previsto de la
   * cuota. Puede que ya esté pagada.
   */
  posible_stripe?: { cargo_id: number; importe: number; fecha: string } | null;
}

/** Donde se enlaza un cargo de Stripe a su venta (Conciliación › Cargos de Stripe). */
export const RUTA_CARGOS_STRIPE = '/accounting/conciliacion/cargos-stripe';

/** El aviso de la cuota que puede estar ya pagada por Stripe, en palabras de gestora. */
export function avisoPosibleStripe(p: NonNullable<Installment['posible_stripe']>): string {
  return `El ${formatDate(p.fecha)} entró por Stripe un cobro de ${formatCurrency(p.importe)} de este alumno que todavía no está enlazado a la venta. Puede que sea esta cuota: revísalo en Conciliación antes de apuntarla a mano, o se cobrará dos veces.`;
}

interface Props {
  conversion: Conversion | null;
  onClose: () => void;
  onSaved?: () => void;
}

// Los conceptos de siempre; también se puede escribir otro.
const CONCEPTOS_CUOTA = ['Mensualidad', 'Matrícula', 'Cuota del curso', 'Materiales', 'Certificado', 'Reserva de plaza'];

// Diálogo para gestionar las cuotas de una conversión.
// - Si la conversión es de pago único: ofrece "Convertir a fraccionado" (N cuotas mensuales o personalizadas).
// - Si ya tiene cuotas: las lista, permite marcar pagadas, editar fechas/importes, añadir/quitar cuotas.
export default function InstallmentsDialog({ conversion, onClose, onSaved }: Props) {
  const [installments, setInstallments] = useState<Installment[]>([]);
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<'view' | 'create'>('view');
  // Sin saber si hay plan no se ofrece crear otro: al guardarlo, el servidor borra
  // las cuotas sin cobrar del que ya hubiera.
  const [fallo, setFallo] = useState(false);
  const [numCuotas, setNumCuotas] = useState(3);
  const [concepto, setConcepto] = useState(''); // concepto de las cuotas (predefinidos + otros)
  const [fechaInicio, setFechaInicio] = useState<string>(() => hoyEnMadrid());
  const [draftInstallments, setDraftInstallments] = useState<Installment[]>([]);
  // Editor de importe_total para aplicar descuentos/becas antes de fraccionar.
  const [totalDraft, setTotalDraft] = useState<string>('');
  const [savingTotal, setSavingTotal] = useState(false);
  // Mini-form de cobro/edición de cuota: pide importe + fecha (no asume hoy).
  // mode='new' marca pagada por primera vez; mode='edit' modifica un pago hecho.
  const [payingInst, setPayingInst] = useState<Installment | null>(null);
  // La cuota que se acaba de cobrar: su factura, aquí mismo (CRM#1043).
  const [cuotaCobrada, setCuotaCobrada] = useState<{ paymentId: number; numero?: number } | null>(null);
  const [payMode, setPayMode] = useState<'new' | 'edit'>('new');
  const [payImporte, setPayImporte] = useState<string>('');
  const [payFecha, setPayFecha] = useState<string>('');
  const [payMetodo, setPayMetodo] = useState<string>('transferencia');
  // Al editar, con qué forma de pago llegó: solo se manda si se cambia. Antes el
  // desplegable salía en «Editar pago» pero no se guardaba; ahora sí, y cambiar
  // una cuota A transferencia o depósito avisa al webhook de transferencias.
  const [payMetodoInicial, setPayMetodoInicial] = useState<string>('');
  const [payReferencia, setPayReferencia] = useState<string>('');
  const [payReferenciaInicial, setPayReferenciaInicial] = useState<string>('');
  // Con un posible cobro de Stripe, apuntarla a mano pide confirmarlo.
  const [revisadoStripe, setRevisadoStripe] = useState(false);
  const [payingNow, setPayingNow] = useState(false);
  // Edicion de una cuota que aun no se ha cobrado: fecha e importe.
  //
  // El endpoint existia desde el principio (PATCH /conversions/installments/:id)
  // y hasta la funcion del cliente, pero ninguna pantalla lo llamaba: la lista
  // solo dejaba cobrar o borrar. Una gestora que acordaba con el alumno cobrar
  // el 25 y no el 21 no tenia donde ponerlo — tenia que borrar el plan entero y
  // rehacerlo. Daniela, 21/09.
  const [editDraft, setEditDraft] = useState<Record<number, { importe: string; fecha: string }>>({});
  const [savingInst, setSavingInst] = useState<number | null>(null);
  const generandoRef = useRef(false);
  const [generando, setGenerando] = useState(false);

  async function load() {
    if (!conversion) return;
    setLoading(true);
    try {
      const res = await conversionsApi.listInstallments(conversion.id);
      if (!res.success) throw new Error('sin datos');
      const items = (res.data as Installment[]) || [];
      setFallo(false);
      setInstallments(items);
      setMode(items.length > 0 ? 'view' : 'create');
    } catch {
      setInstallments([]);
      setMode('view');
      setFallo(true);
    } finally { setLoading(false); }
  }

  useEffect(() => {
    if (conversion) {
      load();
      setTotalDraft(String(conversion.importe_total));
      // Con algo ya cobrado (el pago inicial), la primera cuota del resto va al
      // mes siguiente de la venta, con su mismo día y nunca antes de hoy (CRM#1570).
      setFechaInicio(primeraCuotaPorDefecto(hoyEnMadrid(), Number(conversion.importe_pagado || 0) > 0, conversion.fecha_conversion));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversion?.id]);

  // Actualiza el importe_total de la conversión (para aplicar descuentos).
  async function handleSaveTotal() {
    if (!conversion) return;
    const nuevoTotal = Number(totalDraft);
    if (!isFinite(nuevoTotal) || nuevoTotal <= 0) {
      toast({ title: 'Importe inválido', variant: 'destructive' });
      return;
    }
    const pagado = Number(conversion.importe_pagado || 0);
    if (nuevoTotal < pagado) {
      toast({ title: 'Total no puede ser menor a lo pagado', description: `Ya cobrado: ${formatCurrency(pagado)}`, variant: 'destructive' });
      return;
    }
    setSavingTotal(true);
    try {
      await conversionsApi.update(conversion.id, { importe_total: nuevoTotal } as any);
      toast({ title: 'Total actualizado', description: `Nuevo pendiente: ${formatCurrency(nuevoTotal - pagado)}` });
      onSaved?.();
      // Forzar recálculo del draft con el nuevo total
      if (conversion) {
        (conversion as any).importe_total = nuevoTotal;
      }
      // re-trigger del useEffect generador
      setNumCuotas((n) => n);
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setSavingTotal(false); }
  }

  // Si entra en modo create, genera draft equirepartido por num+fecha.
  // IMPORTANTE: NO ajustamos la ultima cuota para que todas tengan el mismo
  // importe. Si la division no es exacta, la suma diferira y el total de
  // la conversion se actualizara al guardar (ver handleGenerate).
  // `useLayoutEffect`: las cuotas se rellenan antes de que se vea «Guardar cuotas». Con
  // `useEffect` el botón salía un instante antes, y un clic ahí decía «Añade al menos una cuota».
  useLayoutEffect(() => {
    if (mode !== 'create' || !conversion) return;
    const total = Number(conversion.importe_total) - Number(conversion.importe_pagado || 0);
    const importeCuota = Math.floor((total / numCuotas) * 100) / 100;
    // Las fechas en UTC (CRM#1570): con `new Date` + `setMonth` local, en
    // Latinoamérica la cuota del día 1 salía el último del mes anterior.
    setDraftInstallments(fechasMensuales(fechaInicio, numCuotas, Number(conversion.importe_pagado || 0) > 0 ? conversion.fecha_conversion : null)
      .map((fecha) => ({ importe_previsto: importeCuota, fecha_vencimiento: fecha })));
  }, [mode, numCuotas, fechaInicio, conversion]);

  async function handleGenerate() {
    if (!conversion) return;
    const suma = draftInstallments.reduce((s, c) => s + Number(c.importe_previsto || 0), 0);
    const pagado = Number(conversion.importe_pagado || 0);
    const totalActual = Number(conversion.importe_total);
    const nuevoTotal = +(suma + pagado).toFixed(2);

    if (draftInstallments.length < 1) {
      toast({ title: 'Añade al menos una cuota', variant: 'destructive' });
      return;
    }
    if (draftInstallments.some((c) => !c.fecha_vencimiento || Number(c.importe_previsto) <= 0)) {
      toast({ title: 'Cuota incompleta', description: 'Todas las cuotas requieren fecha e importe > 0', variant: 'destructive' });
      return;
    }

    // Un doble clic mandaba el plan dos veces (CRM#1570): el segundo no entra. La
    // ref corta al momento; el estado solo pinta el botón.
    if (generandoRef.current) return;
    generandoRef.current = true;
    setGenerando(true);
    try {
      // Si la suma de cuotas + pagado no es igual al total actual de la conversión,
      // ajustamos el total para que cuadre con lo que la gestora puso. NO redondeamos.
      if (Math.abs(nuevoTotal - totalActual) > 0.001) {
        await conversionsApi.update(conversion.id, { importe_total: nuevoTotal } as any);
        toast({
          title: 'Total ajustado',
          description: `Importe total: ${formatCurrency(totalActual)} → ${formatCurrency(nuevoTotal)} (suma exacta de cuotas + ya pagado)`,
        });
      }
      await conversionsApi.generateInstallments(conversion.id, {
        installments: draftInstallments.map(c => ({
          importe_previsto: Number(c.importe_previsto),
          fecha_vencimiento: c.fecha_vencimiento,
        })),
        concepto: concepto.trim() || undefined,
      });
      await conversionsApi.update(conversion.id, { metodo_pago: 'fraccionado' } as any);
      toast({ title: 'Cuotas creadas', description: `${draftInstallments.length} cuotas programadas.` });
      onSaved?.();
      await load();
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally {
      generandoRef.current = false;
      setGenerando(false);
    }
  }

  // Lo que hay escrito ahora mismo en la fila de una cuota: lo tocado por la
  // gestora o, si no ha tocado nada, lo que hay guardado.
  function draftDe(inst: Installment) {
    return editDraft[inst.id!] ?? {
      importe: String(inst.importe_previsto ?? ''),
      fecha: String(inst.fecha_vencimiento || '').slice(0, 10),
    };
  }

  function cambiada(inst: Installment) {
    const d = draftDe(inst);
    return Number(d.importe) !== Number(inst.importe_previsto)
      || d.fecha !== String(inst.fecha_vencimiento || '').slice(0, 10);
  }

  async function handleSaveInstallment(inst: Installment) {
    if (!inst.id) return;
    const d = draftDe(inst);
    const importe = Number(d.importe);
    if (!isFinite(importe) || importe <= 0) {
      toast({ title: 'Importe inválido', description: 'La cuota tiene que ser mayor que 0', variant: 'destructive' });
      return;
    }
    if (!d.fecha) {
      toast({ title: 'Falta la fecha', description: 'Pon la fecha de vencimiento', variant: 'destructive' });
      return;
    }
    setSavingInst(inst.id);
    try {
      await conversionsApi.updateInstallment(inst.id, {
        importe_previsto: importe,
        fecha_vencimiento: d.fecha,
      });
      toast({ title: `Cuota #${inst.numero} guardada`, description: `${formatCurrency(importe)} · vence ${formatDate(d.fecha)}` });
      setEditDraft((prev) => { const n = { ...prev }; delete n[inst.id!]; return n; });
      onSaved?.();
      await load();
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setSavingInst(null); }
  }

  function handlePayInstallment(inst: Installment) {
    if (!inst.id) return;
    setPayingInst(inst);
    setPayMode('new');
    setRevisadoStripe(false);
    setPayImporte(String(inst.importe_previsto));
    setPayFecha(hoyEnMadrid());
    setPayMetodo(inst.metodo || 'transferencia');
    setPayMetodoInicial('');
    setPayReferencia('');
    setPayReferenciaInicial('');
  }

  function handleEditPaid(inst: Installment) {
    if (!inst.id) return;
    setPayingInst(inst);
    setPayMode('edit');
    setPayImporte(String(inst.importe_cobrado || inst.importe_previsto));
    setPayFecha((inst.fecha_cobro || '').slice(0, 10));
    // La del cobro, y si no hay, «Sin indicar»: proponer «transferencia» aquí
    // la guardaría sin que nadie la eligiera.
    const metodo = inst.pago_metodo || inst.metodo || '';
    setPayMetodo(metodo);
    setPayMetodoInicial(metodo);
    setPayReferencia(inst.pago_referencia || '');
    setPayReferenciaInicial(inst.pago_referencia || '');
  }

  // Un cobro con factura vigente no se deshace borrándolo: la factura se
  // quedaba huérfana (CRM-ISEIE#856). Anulada y a cero, sí (CRM-ISEIE#858). La regla y el
  // texto son los del servidor (cobro-facturado.js), los mismos que en
  // «Eliminar pago»: la pantalla no decide por su cuenta.
  const NO_SE_DESHACE = 'No se puede deshacer este pago';
  // Un doble clic no apila el mismo aviso (QA de CRM-ISEIE#860).
  const avisosVistos = useRef(new Map<string, number>());

  async function handleUnpay(inst: Installment) {
    if (!inst.id) return;
    const motivo = motivoParaNoBorrar(inst);
    if (motivo) {
      if (avisoNuevo(avisosVistos.current, `${inst.id}:${motivo}`)) {
        toast({ title: NO_SE_DESHACE, description: motivo, variant: 'destructive' });
      }
      return;
    }
    if (!confirm(`¿Deshacer el pago de la cuota #${inst.numero}? Se borra el cobro y la cuota vuelve a pendiente.`)) return;
    try {
      const res = await conversionsApi.unpayInstallment(inst.id);
      toast({ title: 'Pago deshecho', description: `Cuota #${inst.numero} vuelve a pendiente` });
      // La comisión de la gestora ya pagada no se rebaja: se avisa (CRM-ISEIE#858).
      if (res?.data?.aviso) toast({ title: 'Comisión ya pagada', description: res.data.aviso, variant: 'warning', duration: 10000 });
      onSaved?.();
      await load();
    } catch (err: any) {
      if (COBRO_NO_SE_BORRA.includes(err?.data?.code)) {
        // La factura salió mientras la pantalla estaba abierta: se explica y
        // se recarga, para que la cuota enseñe su factura.
        toast({ title: NO_SE_DESHACE, description: err.data.error, variant: 'destructive' });
        await load();
        return;
      }
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    }
  }

  async function confirmPayInstallment() {
    if (!payingInst?.id) return;
    const importe = Number(payImporte);
    if (!isFinite(importe) || importe <= 0) {
      toast({ title: 'Importe inválido', variant: 'destructive' });
      return;
    }
    if (!payFecha) {
      toast({ title: 'Fecha requerida', variant: 'destructive' });
      return;
    }
    setPayingNow(true);
    try {
      const bancario = payMetodo === 'transferencia' || payMetodo === 'deposito';
      const referencia = bancario && payReferencia.trim() ? payReferencia.trim() : null;
      if (payMode === 'edit') {
        await conversionsApi.editPaidInstallment(payingInst.id, {
          importe_cobrado: importe, fecha_cobro: payFecha,
          ...(payMetodo !== payMetodoInicial ? { metodo: payMetodo || null } : {}),
          ...((referencia || '') !== payReferenciaInicial ? { referencia } : {}),
        });
        toast({ title: 'Pago actualizado', description: `${importe}€ el ${payFecha}` });
      } else {
        const datos = { importe_cobrado: importe, fecha_cobro: payFecha, metodo: payMetodo, referencia };
        let r: Awaited<ReturnType<typeof conversionsApi.payInstallment>> | undefined;
        try {
          r = await conversionsApi.payInstallment(payingInst.id, datos);
        } catch (err: any) {
          // Ya estaba pagada: se dice con qué cobro y se recarga el plan (CRM#888).
          if (err?.data?.code === 'CUOTA_YA_PAGADA') {
            toast({ title: 'Esta cuota ya está pagada', description: err.data.error });
            setPayingInst(null);
            onSaved?.();
            await load();
            return;
          }
          // Posible duplicado (un cargo de Stripe sin enlazar, o la venta ya
          // cobrada): se pregunta antes de apuntarlo.
          if (err?.data?.code !== 'DUPLICATE_PAYMENT') throw err;
          if (!window.confirm(`${err.data.error}\n\n¿Apuntarlo igualmente?`)) return;
          r = await conversionsApi.payInstallment(payingInst.id, { ...datos, confirmar: true });
        }
        toast({ title: 'Cuota cobrada', description: `${importe}€ el ${payFecha}` });
        const pagoId = Number(r?.data?.payment_id) || null;
        setCuotaCobrada(pagoId ? { paymentId: pagoId, numero: payingInst.numero } : null);
      }
      setPayingInst(null);
      onSaved?.();
      await load();
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' });
    } finally { setPayingNow(false); }
  }

  async function handleDeleteInstallment(inst: Installment) {
    if (!inst.id || !confirm(`¿Eliminar cuota #${inst.numero}? Esto no es reversible.`)) return;
    try {
      await conversionsApi.deleteInstallment(inst.id);
      toast({ title: 'Cuota eliminada' });
      onSaved?.();
      await load();
    } catch (err: any) {
      toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' });
    }
  }

  if (!conversion) return null;

  const pendiente = Number(conversion.importe_total) - Number(conversion.importe_pagado || 0);

  return (
    <div className="fixed inset-0 !m-0 z-[80] flex items-center justify-center sm:p-4">
      <div className="fixed inset-0 !m-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <div role="dialog" className="relative bg-card sm:rounded-lg border border-border w-full max-w-2xl flex flex-col max-h-[90vh]">
        <div className="px-5 py-4 border-b border-border flex items-start gap-3">
          <div className="w-9 h-9 rounded-md bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
            <Coins size={18} weight="regular" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="font-semibold text-base">Cuotas de pago</h3>
            {/* En el móvil se corta el nombre de la formación, no lo pendiente. */}
            <p className="text-xs text-muted-foreground flex min-w-0 gap-1">
              <span className="truncate">{conversion.producto_contratado}</span>
              <span className="flex-shrink-0 whitespace-nowrap">· Pendiente {formatCurrency(pendiente)}</span>
            </p>
          </div>
          <button onClick={onClose} className="p-1 text-muted-foreground hover:text-foreground"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {cuotaCobrada && (
            <div className="space-y-1.5" data-testid="factura-cuota-cobrada">
              <p className="text-xs font-semibold">Factura de la cuota{cuotaCobrada.numero ? ` #${cuotaCobrada.numero}` : ''} cobrada</p>
              <EmitirFacturaCobro conversionId={conversion.id} paymentId={cuotaCobrada.paymentId}
                onEmitida={() => { onSaved?.(); load(); }} />
            </div>
          )}
          {loading ? (
            <p className="text-sm text-muted-foreground">Cargando…</p>
          ) : fallo ? (
            <div role="alert" className="flex flex-col items-center gap-3 rounded-md border border-border p-6 text-center">
              <Warning size={24} className="text-muted-foreground" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold">No se han podido cargar las cuotas</p>
                <p className="mt-1 text-sm text-muted-foreground">Puede que esta venta ya tenga su plan. Vuelve a intentarlo antes de crear otro.</p>
              </div>
              <button type="button" onClick={() => load()} className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90">
                Reintentar
              </button>
            </div>
          ) : mode === 'view' && installments.length > 0 ? (
            <>
              <p className="text-xs text-muted-foreground">Cuotas programadas:</p>
              <div className="border border-border rounded-md divide-y divide-border">
                {installments.map(inst => {
                  const pagada = !!inst.fecha_cobro;
                  // Solo la siguiente por cobrar lleva el botón azul (#1441).
                  const esLaSiguiente = inst.id === installments.find((i) => !i.fecha_cobro)?.id;
                  return (
                    <div key={inst.id} className="p-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
                      <span className="font-semibold text-muted-foreground w-8 flex-shrink-0">#{inst.numero}</span>
                      <div className="flex-1 min-w-[11rem]">
                        {pagada ? (
                          <>
                            <p className="font-semibold tabular-nums">{formatCurrency(inst.importe_previsto)}</p>
                            <p className="text-xs text-muted-foreground">Vence {formatDate(inst.fecha_vencimiento)}{inst.concepto ? ` · ${inst.concepto}` : ''}</p>
                          </>
                        ) : (
                          <>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <input
                                type="number" step="0.01" min={0} value={draftDe(inst).importe}
                                title="Importe de la cuota"
                                onChange={(e) => setEditDraft((prev) => ({
                                  ...prev, [inst.id!]: { ...draftDe(inst), importe: e.target.value },
                                }))}
                                className="w-24 h-8 px-2 rounded-md border border-border bg-muted/50 text-sm font-semibold tabular-nums"
                              />
                              <input
                                type="date" value={draftDe(inst).fecha}
                                title="Fecha de vencimiento"
                                onChange={(e) => setEditDraft((prev) => ({
                                  ...prev, [inst.id!]: { ...draftDe(inst), fecha: e.target.value },
                                }))}
                                className="h-8 px-2 rounded-md border border-border bg-muted/50 text-sm"
                              />
                              {cambiada(inst) && (
                                <button
                                  onClick={() => handleSaveInstallment(inst)}
                                  disabled={savingInst === inst.id}
                                  className="h-8 px-2.5 rounded-md bg-primary text-white text-[11px] font-semibold hover:bg-primary/90 disabled:opacity-50">
                                  {savingInst === inst.id ? 'Guardando…' : 'Guardar'}
                                </button>
                              )}
                            </div>
                            {inst.concepto && (
                              <p className="text-xs text-muted-foreground mt-0.5">{inst.concepto}</p>
                            )}
                          </>
                        )}
                        {inst.factura_codigo && (
                          <button
                            onClick={async () => { const { invoicesApi } = await import('@/modules/invoices/api/invoices.api'); invoicesApi.openPdf(inst.factura_id!).catch(() => {}); }}
                            className="text-xs font-semibold text-primary hover:underline inline-flex items-center gap-1 mt-0.5"
                            title="Ver la factura de esta cuota">
                            Factura {inst.factura_codigo}{inst.factura_anulada ? ' · anulada' : ''}
                          </button>
                        )}
                      </div>
                      {pagada ? (
                        <>
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-success-soft-foreground whitespace-nowrap">
                            <CheckCircle size={14} weight="fill" /> {inst.pago_metodo === 'tarjeta_stripe' ? 'Pagada por Stripe el ' : ''}{inst.fecha_cobro ? formatDate(inst.fecha_cobro) : 'Pagada'} · {formatCurrency(Number(inst.importe_cobrado || 0))}
                          </span>
                          {incidenciaDe(inst.incidencia) && (
                            <span title={inst.incidencia_nota || undefined} data-testid="incidencia-cuota"
                              className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${incidenciaDe(inst.incidencia)!.tono === 'bad' ? 'bg-destructive-soft text-destructive-soft-foreground' : incidenciaDe(inst.incidencia)!.tono === 'warn' ? 'bg-warning-soft text-warning-soft-foreground' : 'bg-success-soft text-success-soft-foreground'}`}>
                              {incidenciaDe(inst.incidencia)!.texto}
                            </span>
                          )}
                          <button onClick={() => handleEditPaid(inst)}
                            title="Editar pago (fecha o importe)"
                            className="px-2 py-1 rounded-md text-[11px] font-semibold text-info-soft-foreground hover:bg-info-soft">
                            Editar
                          </button>
                          <button onClick={() => handleUnpay(inst)}
                            title={motivoParaNoBorrar(inst)
                              || (inst.factura_anulada_a_cero
                                ? `Deshacer el pago (vuelve a pendiente). La factura ${inst.factura_codigo || ''} está anulada y se queda como está`
                                : 'Deshacer el pago (vuelve a pendiente)')}
                            className="px-2 py-1 rounded-md text-[11px] font-semibold text-warning-soft-foreground hover:bg-warning-soft">
                            Deshacer
                          </button>
                        </>
                      ) : (
                        <>
                          {inst.posible_stripe && (
                            <span data-testid="posible-stripe" title={avisoPosibleStripe(inst.posible_stripe)}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-warning-soft text-warning-soft-foreground text-[11px] font-semibold whitespace-nowrap">
                              <Warning size={12} weight="bold" /> ¿Ya pagada por Stripe?
                            </span>
                          )}
                          <button onClick={() => handlePayInstallment(inst)}
                            className={`h-8 px-2.5 rounded-md text-xs font-semibold ${esLaSiguiente ? 'bg-primary text-primary-foreground hover:bg-primary/90' : 'border border-border bg-card hover:bg-muted'}`}>
                            Marcar pagada
                          </button>
                          <button onClick={() => handleDeleteInstallment(inst)}
                            title="Eliminar cuota"
                            className="p-1 text-muted-foreground hover:text-destructive"><Trash size={14} /></button>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
              <button
                onClick={() => setMode('create')}
                className="text-xs text-primary hover:underline"
              >+ Regenerar cuotas (sobreescribe las no cobradas)</button>
            </>
          ) : (
            // Modo create
            <>
              <p className="text-xs text-muted-foreground">
                Convierte esta conversión en pagos fraccionados. Las cuotas se distribuyen sobre el importe <strong>pendiente</strong> ({formatCurrency(pendiente)}).
              </p>

              {/* Sin pendiente no hay nada que repartir: el borrador sale a 0 y
                  al guardar saltaba «cuota incompleta», que no dice por que. */}
              {pendiente <= 0 && (
                <div className="border border-warning/30 bg-warning-soft rounded-md p-3">
                  <p className="text-xs font-semibold text-warning-soft-foreground">
                    Esta venta ya figura cobrada entera ({formatCurrency(Number(conversion.importe_pagado || 0))} de {formatCurrency(Number(conversion.importe_total))}), así que no queda nada que fraccionar.
                  </p>
                  <p className="text-xs text-warning-soft-foreground mt-1">
                    Si el alumno va a pagar a plazos, deshaz primero el cobro desde la venta, o sube aquí arriba el importe total. Las cuotas se reparten sobre lo que queda pendiente, no sobre el total.
                  </p>
                </div>
              )}

              {/* Editor de importe total para aplicar descuentos/becas */}
              <div className="border border-warning/30 bg-warning-soft rounded-md p-3">
                <label className="text-xs font-semibold text-warning-soft-foreground mb-1 block">
                  ¿Aplicar descuento o beca? Modifica el importe total antes de fraccionar:
                </label>
                <div className="flex gap-2 items-center">
                  <input
                    type="number" step="0.01" min={0} value={totalDraft}
                    onChange={(e) => setTotalDraft(e.target.value)}
                    className="flex-1 h-9 px-3 rounded-md border border-border bg-card text-sm tabular-nums"
                  />
                  <button
                    onClick={handleSaveTotal}
                    disabled={savingTotal || Number(totalDraft) === Number(conversion.importe_total)}
                    className="h-9 px-3 rounded-md bg-warning text-white text-xs font-semibold hover:bg-warning/90 disabled:opacity-50"
                  >
                    {savingTotal ? '...' : 'Actualizar total'}
                  </button>
                </div>
                <p className="text-xs text-warning-soft-foreground mt-1">
                  Ejemplo: 30% de beca sobre 950€ → escribe <strong>665</strong>. Luego abajo las 6 cuotas sumarán ese nuevo total.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-muted-foreground mb-1 block">Nº de cuotas</label>
                  <input
                    type="number" min={1} max={36} value={numCuotas}
                    onChange={(e) => setNumCuotas(Math.max(1, Math.min(36, Number(e.target.value) || 1)))}
                    className="w-full h-9 px-3 rounded-md border border-border bg-muted/50 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-muted-foreground mb-1 block">Fecha primera cuota</label>
                  <input type="date" value={fechaInicio} onChange={(e) => setFechaInicio(e.target.value)}
                    className="w-full h-9 px-3 rounded-md border border-border bg-muted/50 text-sm" />
                  {Number(conversion.importe_pagado || 0) > 0 && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      Ya hay un pago: se propone el siguiente mes con el mismo día que la venta (el día en que cobra Stripe), para que el plan vaya con los cobros. Cámbiala si no es así.
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="cuotas-concepto" className="text-xs font-semibold text-muted-foreground mb-1 block">Concepto de las cuotas (opcional)</label>
                {/* Sin datalist: la lista del navegador tenía otro estilo y mezclaba
                    lo escrito antes en otras casillas. Como el producto de Nueva
                    venta: los de siempre en el desplegable y debajo, otro (#106). */}
                <div className="space-y-1.5">
                  <Select<string>
                    value={CONCEPTOS_CUOTA.includes(concepto) ? concepto : ''}
                    onChange={(v) => setConcepto(v)}
                    options={[
                      { value: '', label: 'Seleccionar o escribir abajo' },
                      ...CONCEPTOS_CUOTA.map((c) => ({ value: c, label: c })),
                    ]}
                    ariaLabel="Concepto de las cuotas"
                  />
                  <input
                    id="cuotas-concepto" value={concepto}
                    onChange={(e) => setConcepto(e.target.value)}
                    placeholder="Escribe o selecciona del listado"
                    aria-label="Escribir el concepto"
                    autoComplete="off"
                    className="w-full h-9 px-3 rounded-md border border-border bg-muted/50 text-sm"
                  />
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">Aparece en cada cuota. Predefinidos o texto libre.</p>
              </div>

              <div className="border border-border rounded-md divide-y divide-border">
                {draftInstallments.map((c, i) => (
                  <div key={i} className="p-2 flex items-center gap-2 text-sm">
                    <span className="font-semibold text-muted-foreground w-8">#{i + 1}</span>
                    <input
                      type="number" step="0.01" value={c.importe_previsto}
                      onChange={(e) => {
                        const next = [...draftInstallments];
                        next[i] = { ...next[i], importe_previsto: Number(e.target.value) || 0 };
                        setDraftInstallments(next);
                      }}
                      className="flex-1 min-w-0 h-8 px-2 rounded-md border border-border bg-muted/50 text-sm tabular-nums"
                    />
                    <input
                      type="date" value={c.fecha_vencimiento}
                      onChange={(e) => {
                        const next = [...draftInstallments];
                        next[i] = { ...next[i], fecha_vencimiento: e.target.value };
                        setDraftInstallments(next);
                      }}
                      className="h-8 px-2 rounded-md border border-border bg-muted/50 text-sm"
                    />
                    <button onClick={() => setDraftInstallments(draftInstallments.filter((_, j) => j !== i))}
                      className="p-1 text-muted-foreground hover:text-destructive"><Trash size={12} /></button>
                  </div>
                ))}
                <div className="p-2 flex items-center justify-between">
                  <button
                    onClick={() => setDraftInstallments([...draftInstallments, {
                      importe_previsto: 0,
                      fecha_vencimiento: draftInstallments[draftInstallments.length - 1]?.fecha_vencimiento || fechaInicio,
                    }])}
                    className="text-xs text-primary hover:underline inline-flex items-center gap-1"
                  ><Plus size={12} weight="bold" /> Añadir cuota</button>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    Suma: {formatCurrency(draftInstallments.reduce((s, c) => s + Number(c.importe_previsto || 0), 0))}
                  </span>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex justify-between items-center gap-2 p-4 border-t border-border bg-muted/20">
          <button onClick={onClose} className="h-8 px-4 rounded-md border border-border bg-card text-sm font-medium hover:bg-muted">
            Cerrar
          </button>
          {mode === 'create' && !loading && (
            <button onClick={handleGenerate} disabled={generando}
              className="h-8 px-4 rounded-md bg-primary text-white text-sm font-semibold hover:bg-primary/90 disabled:opacity-50 inline-flex items-center gap-2">
              <CalendarBlank size={14} weight="bold" /> {generando ? 'Guardando…' : 'Guardar cuotas'}
            </button>
          )}
        </div>
      </div>

      {/* Mini-modal cobro de cuota: importe + fecha (no se asume hoy) */}
      {payingInst && (
        <div className="fixed inset-0 !m-0 z-[90] flex items-center justify-center p-4" onClick={() => setPayingInst(null)}>
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" />
          <div role="dialog" className="relative bg-card rounded-lg border border-border w-full max-w-sm p-5" onClick={(e) => e.stopPropagation()}>
            <h4 className="font-semibold text-base mb-1">
              {payMode === 'edit' ? 'Editar pago' : 'Cobrar cuota'} #{payingInst.numero}
            </h4>
            <p className="text-xs text-muted-foreground mb-4">
              {payMode === 'edit'
                ? 'Cambia importe, fecha o forma de pago. Se actualizará el pago y el total cobrado.'
                : `Importe previsto: ${formatCurrency(payingInst.importe_previsto)}`}
            </p>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-muted-foreground mb-1 block">Importe cobrado (€)</label>
                <input
                  type="number" step="0.01" min={0} value={payImporte}
                  onChange={(e) => setPayImporte(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-border bg-muted/50 text-sm tabular-nums"
                  autoFocus
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground mb-1 block">Fecha del pago</label>
                <input
                  type="date" value={payFecha}
                  onChange={(e) => setPayFecha(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-border bg-muted/50 text-sm"
                />
                <p className="text-xs text-muted-foreground mt-1">Por defecto hoy. Cámbialo si registras un pago pasado.</p>
              </div>
              <div>
                <label className="text-xs font-semibold text-muted-foreground mb-1 block">Método de pago de esta cuota</label>
                <select
                  value={payMetodo}
                  onChange={(e) => setPayMetodo(e.target.value)}
                  className="w-full h-9 px-3 rounded-md border border-border bg-muted/50 text-sm"
                >
                  {payMode === 'edit' && payMetodoInicial === '' && <option value="">— Sin indicar —</option>}
                  <option value="transferencia">Transferencia bancaria</option>
                  <option value="deposito">Depósito bancario</option>
                  <option value="tarjeta">Tarjeta</option>
                  <option value="tarjeta_stripe">Tarjeta (Stripe)</option>
                  <option value="efectivo">Efectivo</option>
                  <option value="bizum">Bizum</option>
                  <option value="paypal">PayPal</option>
                  <option value="otro">Otro</option>
                </select>
              </div>
              {(payMetodo === 'transferencia' || payMetodo === 'deposito') && (
                <div>
                  <label className="text-xs font-semibold text-muted-foreground mb-1 block">Referencia del banco (opcional)</label>
                  <input
                    value={payReferencia} maxLength={120}
                    onChange={(e) => setPayReferencia(e.target.value)}
                    placeholder="Nº de operación o concepto"
                    className="w-full h-9 px-3 rounded-md border border-border bg-muted/50 text-sm"
                  />
                </div>
              )}
              {/* Qué documento sale al guardar, y por qué (CRM#1338). Solo al cobrar:
                  editar un pago ya hecho no saca otro documento. */}
              {payMode === 'new' && payingInst.posible_stripe && (
                <div role="alert" data-testid="aviso-posible-stripe" className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-xs text-warning-soft-foreground space-y-2">
                  <p className="font-semibold flex items-center gap-1"><Warning size={14} weight="bold" /> Puede que ya esté pagada por Stripe</p>
                  <p>{avisoPosibleStripe(payingInst.posible_stripe)}</p>
                  <Link to={RUTA_CARGOS_STRIPE} className="inline-block font-semibold underline">Revisarlo en Conciliación</Link>
                  <label className="flex items-start gap-2 text-foreground">
                    <input type="checkbox" checked={revisadoStripe} onChange={(e) => setRevisadoStripe(e.target.checked)} className="mt-0.5" />
                    <span>Lo he revisado: es otro pago y la apunto igualmente.</span>
                  </label>
                </div>
              )}
              {payMode === 'new' && (
                <DocumentoAlCobrar conversionId={conversion.id} importe={Number(payImporte)} fecha={payFecha} />
              )}
            </div>
            <div className="flex justify-end gap-2 mt-5">
              <button onClick={() => setPayingInst(null)} disabled={payingNow}
                className="h-8 px-4 rounded-md border border-border bg-card text-sm font-medium hover:bg-muted disabled:opacity-50">
                Cancelar
              </button>
              <button onClick={confirmPayInstallment}
                disabled={payingNow || (payMode === 'new' && !!payingInst.posible_stripe && !revisadoStripe)}
                className="h-8 px-4 rounded-md bg-primary text-white text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
                {payingNow ? 'Guardando…' : (payMode === 'edit' ? 'Guardar cambios' : 'Confirmar cobro')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
