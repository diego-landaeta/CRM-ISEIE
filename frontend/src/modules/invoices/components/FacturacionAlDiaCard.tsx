// Cola de facturación.
//
// Todo cobro que aún no tiene factura sale aquí, en orden de fecha, venga de
// Stripe o lo haya registrado una gestora a mano. Nada se adelanta: la factura
// del 30 espera a que salgan las del 29, porque la numeración es correlativa
// por fecha y una vez emitida no se puede recolocar.
//
// "Ya facturado hasta" marca hasta dónde está hecho el trabajo: lo anterior no
// aparece en la cola ni suma en los totales.
import { soloFecha } from '@/shared/lib/fechas';
import { useEffect, useState, useCallback } from 'react';
import client from '@/shared/api/client';
import { toast } from '@/shared/hooks/useToast';
import { CreditCard, User, Receipt, CheckCircle } from '@phosphor-icons/react';
import usePermission from '@/shared/hooks/usePermission';
import { posibleDuplicada, preguntarSiEmitirDuplicada, textoDuplicada, type OtraFactura } from '../lib/posibleDuplicada';
import { textoDatosFiscales, necesitaPersona, type DatosFiscalesEnCola } from '../lib/datosFiscalesCola';
import EnvioFacturaDialog from '@/modules/factura-automatica/components/EnvioFacturaDialog';

type ColaItem = {
  payment_id: number; conversion_id: number; fecha: string; importe: number;
  cliente: string | null; producto: string | null; gestora: string | null;
  origen: 'stripe' | 'manual'; es_el_siguiente: boolean;
  // «posible duplicada» (CRM#819): ya hay una factura de este cliente por el
  // mismo importe esa semana. La emision automatica no la saca; aqui se ve por que.
  motivo?: string | null; posible_duplicada?: OtraFactura | null;
  /** Factura automática (#452): en qué están los datos fiscales de esa venta. */
  datos_fiscales?: DatosFiscalesEnCola | null;
  /** «Enviar factura automáticamente» y su correo (24/11). Solo con la automática encendida. */
  envio_factura?: { auto: boolean; email: string | null; confirmado: boolean } | null;
  /** Hora del cargo en Stripe (o de cuando se apuntó), en hora de España (CRM#1450). */
  hora?: string | null;
  /** Llegó al CRM después que otro del mismo día que en Stripe es posterior: va primero. */
  se_adelanta?: { payment_id: number; texto: string } | null;
  /** Cuando llegó ya había factura de un cobro posterior: no se renumera. */
  factura_posterior?: { numero: string; texto: string } | null;
  /**
   * CRM#1336/CRM-ISEIE#950: si «Emitir con la fecha del cobro» cumpliría el
   * orden de la serie ahora mismo, y si no, con qué factura chocaría.
   */
  margen_fecha_cobro?: { puede: boolean; ultima: { codigo: string; fecha: string } | null } | null;
};
/**
 * Los cobros de la cola que cambiaron de sitio por la hora de Stripe o que
 * llegaron tarde (CRM#1450): el aviso, con su texto entero, encima de la tabla.
 * En la fila solo cabe una etiqueta, y en el móvil no hay ratón para leerla.
 */
function AvisosDeOrden({ cola }: { cola: ColaItem[] }) {
  const avisos = cola.flatMap((c) => [
    ...(c.se_adelanta ? [{ id: `a${c.payment_id}`, c, tipo: 'adelanta' as const, texto: c.se_adelanta.texto }] : []),
    ...(c.factura_posterior ? [{ id: `t${c.payment_id}`, c, tipo: 'tarde' as const, texto: c.factura_posterior.texto }] : []),
  ]);
  if (!avisos.length) return null;
  const vistos = avisos.slice(0, 3);
  return (
    <div role="note" data-testid="avisos-orden-cola" data-recorrido="cola-avisos-orden"
      className="mt-3 rounded-md border border-info/30 bg-info-soft px-2.5 py-2 text-[11px] text-info-soft-foreground">
      <p className="font-semibold">La cola va por la hora del cargo en Stripe</p>
      <ul className="mt-1 space-y-1">
        {vistos.map((a) => (
          <li key={a.id}>
            <span className="font-semibold">
              {a.c.cliente || `Cobro ${a.c.payment_id}`}{a.c.hora ? ` (${fecha(a.c.fecha)}, ${a.c.hora})` : ''}:
            </span>{' '}
            {a.texto}
          </li>
        ))}
      </ul>
      {avisos.length > vistos.length && (
        <p className="mt-1">Y {avisos.length - vistos.length} más: mira las etiquetas de la tabla.</p>
      )}
    </div>
  );
}


/**
 * A quién le llega el PDF de la factura de este cobro, y «Cambiar» (#452, 24/11):
 * la gestora decide aquí, antes de que salga, si la manda el CRM o ella.
 */
function EnvioEnLaCola({ c, puedeCambiar, onCambiar }: { c: ColaItem; puedeCambiar: boolean; onCambiar: () => void }) {
  const e = c.envio_factura;
  if (!e) return null;
  return (
    <span className="block whitespace-normal text-[10px] text-muted-foreground" data-recorrido="cola-envio-factura">
      {e.auto ? `PDF al alumno: ${e.email || 'sin correo'}` : 'PDF: lo envía la gestora'}
      {puedeCambiar && (
        <button type="button" onClick={onCambiar} className="ml-1 font-semibold text-primary hover:underline">Cambiar</button>
      )}
    </span>
  );
}

/**
 * La etiqueta de la factura automática, debajo del cliente. Sin ella, nada.
 * Solo dice «sale sola» si de verdad va a salir; si no, el motivo (#452, gemela de CRM#764).
 */
function EstadoDatosFiscales({ d }: { d: ColaItem['datos_fiscales'] }) {
  if (!d) return null;
  const texto = textoDatosFiscales(d);
  if (!texto) return null;
  const tono = necesitaPersona(d) ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground';
  return (
    <span className={`block whitespace-normal text-[10px] ${tono}`} title={d.detalle || d.motivo || undefined} data-recorrido="cola-datos-fiscales">
      {texto}
    </span>
  );
}
type PorDia = { dia: string; cobros: number; importe: number };
type Proforma = {
  id: number; total: number | string; created_at: string;
  conversion_id: number | null; cliente_nombre: string | null; creada_por: string | null;
};
type Estado = {
  al_dia_hasta: string | null;
  updated_at: string | null;
  updated_by_nombre?: string | null;
  pagos_sin_factura: number;
  importe_sin_factura: number;
  cola?: ColaItem[];
  por_dia?: PorDia[];
  proformas_pendientes?: Proforma[];
};

function fmt(n: unknown) {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(Number(n || 0));
}
// Con `soloFecha` (CRM#1450): `new Date('2026-12-05')` es medianoche UTC, y en
// Latinoamérica (UTC−4/−5) la cola enseñaba cada cobro con el día anterior.
function fecha(d: unknown) {
  const f = d ? soloFecha(String(d)) : null;
  return f ? f.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
}

// CRM#1336/CRM-ISEIE#950: el 01/12 se emitieron desde la cola facturas de
// cobros del 30/11 con fecha de hoy, sin avisar. Estas funciones trabajan con
// el texto «YYYY-MM-DD» tal cual, sin pasar por Date, para no mover el día
// por la zona horaria del navegador.
function hoyISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function diaMes(iso: string) {
  const [, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}/${m}`;
}
function mesLargo(iso: string) {
  const [y, m] = String(iso).slice(0, 7).split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('es-ES', { month: 'long' });
}

/** Debajo de la fecha del cobro, en la cola: si no es de hoy, lo dice claro. */
function AvisoFechaCobro({ fecha: f }: { fecha: string }) {
  const hoy = hoyISO();
  const cobro = String(f).slice(0, 10);
  if (!cobro || cobro === hoy) return null;
  const otroMes = cobro.slice(0, 7) !== hoy.slice(0, 7);
  return (
    <span
      data-recorrido={otroMes ? 'cola-aviso-mes' : 'cola-aviso-dia'}
      className={`block whitespace-normal text-[10px] font-medium ${
        otroMes ? 'text-destructive' : 'text-warning-soft-foreground'
      }`}
    >
      {otroMes
        ? `Este cobro es de ${mesLargo(cobro)} y la factura saldría en ${mesLargo(hoy)}: el mes no cuadra.`
        : `Cobrado el ${diaMes(cobro)} · si la emites hoy, la factura sale con fecha ${diaMes(hoy)}.`}
    </span>
  );
}

export default function FacturacionAlDiaCard({ projectId, titulo, ocultarSiVacia = false, resaltar = null }: {
  projectId?: number | null;
  /**
   * Un cobro al que se llega desde «Ventas sin factura» («factúrala desde la
   * cola», CRM#1043): su fila se marca y se trae a la vista. Con `projectId`,
   * solo lo busca la cola de ese campus.
   */
  resaltar?: { paymentId: number; projectId?: number | null } | null;
  /** El campus, cuando hay una cola por campus (empresa elegida arriba). */
  titulo?: string;
  /** Con varias colas, la que no tiene nada por facturar no se pinta. */
  ocultarSiVacia?: boolean;
}) {
  // «Emitir desde la cola» del catálogo (#423; antes, la casilla factura_manager).
  const { can } = usePermission();
  const puedeFacturar = can('facturas.cola');
  const puedeCambiarEnvio = can('facturas.envio_auto');
  // CRM#1301: la factura devuelta a la cola deja la automática de su venta en
  // pausa; «Quitar la pausa» la saca con los datos de la ficha (si ya valen).
  const puedeQuitarPausa = can('facturas.devolver_a_cola');
  const [quitandoPausa, setQuitandoPausa] = useState<number | null>(null);
  const [envioDe, setEnvioDe] = useState<ColaItem | null>(null);
  const [estado, setEstado] = useState<Estado | null>(null);
  const [generando, setGenerando] = useState<number | null>(null);
  const [aprobando, setAprobando] = useState<number | null>(null);
  // CRM#1336/CRM-ISEIE#950: «Emitir con la fecha del cobro», por cobro (checkbox de la fila).
  const [fechaDelCobro, setFechaDelCobro] = useState<Record<number, boolean>>({});

  const cargar = useCallback(async () => {
    if (!projectId) return;
    try {
      const r = await client.get<Estado>(`/invoices/facturacion-al-dia?projectId=${projectId}`);
      if (r.success) {
        setEstado(r.data);
      }
    } catch { /* si falla, la tarjeta simplemente no se muestra */ }
  }, [projectId]);

  useEffect(() => { cargar(); }, [cargar]);

  async function quitarPausa(c: ColaItem) {
    setQuitandoPausa(c.payment_id);
    try {
      const r = await client.post<{ emitidas: { id: number; codigo: string }[]; error: string | null }>(
        `/factura-automatica/venta/${c.conversion_id}/quitar-pausa`, {});
      const emitidas = r.data?.emitidas || [];
      toast(emitidas.length
        ? { title: 'Pausa quitada', description: `Emitida: ${emitidas.map((i) => i.codigo).join(', ')}` }
        : { title: 'Pausa quitada', description: r.data?.error || 'La factura saldrá sola cuando le toque.' });
      await cargar();
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'No se pudo quitar la pausa', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setQuitandoPausa(null); }
  }

  // ¿Es esta la cola del cobro buscado, y está en ella?
  const meToca = !!resaltar && (!resaltar.projectId || !projectId || Number(resaltar.projectId) === Number(projectId));
  const resaltado = meToca && estado
    ? (estado.cola || []).find((c) => Number(c.payment_id) === Number(resaltar!.paymentId)) || null
    : null;
  useEffect(() => {
    if (!resaltado) return;
    const fila = document.getElementById(`cobro-cola-${resaltado.payment_id}`);
    fila?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }, [resaltado]);


  /*
    POSIBLE DUPLICADA YA SABIDA (#452, gemela de CRM#764, 18/11). Si la fila ya
    dice que se parece a otra factura --es justo por lo que la emisión
    automática no la sacó--, se pregunta ANTES de emitir y la emisión viaja con
    `confirmar_duplicada`. Si no se sabía y el servidor la para, se pregunta
    igual al volver (más abajo, en `generar`).
  */
  async function generarDeLaFila(paymentId: number, otra: OtraFactura | null) {
    const emitirConFechaDelCobro = !!fechaDelCobro[paymentId];
    if (otra) {
      if (!(await preguntarSiEmitirDuplicada(otra))) return;
      return generar(paymentId, false, true, emitirConFechaDelCobro);
    }
    return generar(paymentId, false, false, emitirConFechaDelCobro);
  }

  async function generar(paymentId: number, forzar = false, confirmarDuplicada = false, emitirConFechaDelCobro = false) {
    if (!projectId) return;
    setGenerando(paymentId);
    try {
      const r = await client.post<{ codigo?: string; aviso_fecha?: string }>('/invoices/cola/generar',
        { projectId, paymentId, ...(forzar ? { forzar: true } : {}),
          ...(confirmarDuplicada ? { confirmar_duplicada: true } : {}),
          ...(emitirConFechaDelCobro ? { emitir_con_fecha_del_cobro: true } : {}) });
      if (r.success) {
        // Sale con la fecha del pago; si la serie obliga a otra, se dice sin
        // bloquear: «El pago es del 06/12, pero la última… sale con fecha 07/12» (09/12/2026).
        toast({ title: 'Factura generada', description: [r.data?.codigo, r.data?.aviso_fecha].filter(Boolean).join(' · ') });
        cargar();
      }
    } catch (err) {
      const e = err as { data?: { error?: string; code?: string } };
      // Hay cobros anteriores sin facturar: se pregunta antes de saltarse el orden.
      if (e?.data?.code === 'HAY_ANTERIORES' && !forzar) {
        if (window.confirm(`${e.data.error}\n\n¿Emitirla igualmente, fuera de orden?`)) {
          setGenerando(null);
          // La confirmación de la duplicada que ya se dio sigue valiendo.
          return generar(paymentId, true, confirmarDuplicada, emitirConFechaDelCobro);
        }
      } else if (!confirmarDuplicada && posibleDuplicada(err)) {
        // Ya hay una factura de este cliente por el mismo importe esa semana
        // (CRM#819): se pregunta; con «Emitir igualmente» se manda confirmada.
        if (await preguntarSiEmitirDuplicada(posibleDuplicada(err) as OtraFactura)) {
          setGenerando(null);
          return generar(paymentId, forzar, true, emitirConFechaDelCobro);
        }
      } else {
        toast({
          title: 'No se pudo generar',
          description: e?.data?.error || 'Error desconocido',
          variant: 'destructive',
        });
      }
    } finally { setGenerando(null); }
  }

  async function aprobar(id: number) {
    setAprobando(id);
    try {
      const r = await client.post(`/invoices/${id}/emitir`, {});
      if (r.success) {
        toast({ title: 'Proforma aprobada', description: 'Ya tiene su número y aparece en el listado.' });
        cargar();
      }
    } catch (err) {
      toast({
        title: 'No se pudo aprobar',
        description: (err as { data?: { error?: string } })?.data?.error || 'Error desconocido',
        variant: 'destructive',
      });
    } finally { setAprobando(null); }
  }

  if (!estado) return null;
  const cola = estado.cola || [];
  if (ocultarSiVacia && (estado.pagos_sin_factura || 0) === 0 && (estado.proformas_pendientes?.length || 0) === 0) return null;

  return (
    <>
    {envioDe && (
      <EnvioFacturaDialog conversionId={envioDe.conversion_id} cliente={envioDe.cliente}
        onClose={() => setEnvioDe(null)} onGuardado={() => { cargar(); }} />
    )}
    <div className="bg-card border border-border rounded-lg p-4" data-recorrido="cola-facturacion">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h3 className="font-semibold flex items-center gap-2">
            <Receipt size={16} weight="bold" /> Cola de facturación{titulo ? ` · ${titulo}` : ''}
          </h3>
          <p className="text-[11px] text-muted-foreground mt-1 max-w-[52ch]">
            Todo cobro sin factura sale aquí por orden de fecha y, dentro del día,
            por la hora del cargo en Stripe, venga de Stripe o lo registre una
            gestora. Se emiten en orden para que la numeración no se descoloque.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 mt-4 text-sm">
        <div className="bg-muted/40 rounded-md p-3">
          <p className="text-[11px] text-muted-foreground">Por generar factura</p>
          <p className="font-bold tabular-nums mt-0.5">{estado.pagos_sin_factura}</p>
        </div>
        <div className="bg-muted/40 rounded-md p-3">
          <p className="text-[11px] text-muted-foreground">Importe en cola</p>
          <p className="font-bold tabular-nums mt-0.5">{fmt(estado.importe_sin_factura)}</p>
        </div>
      </div>

      {estado.pagos_sin_factura === 0 && (estado.proformas_pendientes?.length || 0) === 0 && (
        <div className="mt-4 flex items-center gap-2 text-[12px] text-emerald-600 dark:text-emerald-400">
          <CheckCircle size={16} weight="fill" />
          Todo facturado: no queda ningún cobro por generar.
        </div>
      )}

      {(estado.por_dia?.length || 0) > 0 && (
        <div className="mt-4">
          <h4 className="text-[11px] font-bold text-muted-foreground mb-2">Por día</h4>
          <div className="flex gap-1.5 flex-wrap">
            {estado.por_dia!.map((d, i) => (
              <span
                key={d.dia}
                title={`${d.cobros} cobro${d.cobros === 1 ? '' : 's'} · ${fmt(d.importe)}`}
                className={`text-[11px] px-2 py-1 rounded font-semibold tabular-nums ${
                  i === 0
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400'
                    : 'bg-muted text-muted-foreground'
                }`}
              >
                {d.dia.slice(8)}/{d.dia.slice(5, 7)} · {d.cobros}
              </span>
            ))}
          </div>
          <p className="text-[10px] text-muted-foreground mt-1.5">
            En verde el día más antiguo, que es por donde toca seguir. Dentro de cada día,
            por la hora del cargo en Stripe.
          </p>
        </div>
      )}

      {meToca && !resaltado && (
        <p role="note" data-testid="cobro-no-en-cola" className="mt-3 text-[11px] text-warning-soft-foreground rounded-md border border-warning/30 bg-warning-soft px-2.5 py-1.5">
          El cobro de esa venta no sale en esta cola: o ya tiene factura, o queda antes de la fecha
          {' '}«al día» o del año que se factura, o está más abajo de los que se muestran.
        </p>
      )}
      <AvisosDeOrden cola={cola} />
      {cola.length > 0 && (
        <div className="mt-3">
          <div className="max-h-72 overflow-auto border border-border rounded-md">
            <table className="w-full text-[11px]">
              <thead className="bg-muted/50 text-muted-foreground sticky top-0">
                <tr>
                  <th className="text-left px-2 py-1.5 font-bold">Fecha del pago</th>
                  <th className="text-left px-2 py-1.5 font-bold">Cliente</th>
                  <th className="text-left px-2 py-1.5 font-bold">Gestora</th>
                  <th className="text-left px-2 py-1.5 font-bold">Origen</th>
                  <th className="text-right px-2 py-1.5 font-bold">Importe</th>
                  <th className="px-2 py-1.5"></th>
                </tr>
              </thead>
              <tbody>
                {cola.map((c) => (
                  <tr
                    key={c.payment_id}
                    id={`cobro-cola-${c.payment_id}`}
                    aria-current={resaltado?.payment_id === c.payment_id ? 'true' : undefined}
                    className={`border-b border-border/50 last:border-0 ${
                      resaltado?.payment_id === c.payment_id
                        ? 'bg-primary/10 outline outline-2 outline-primary -outline-offset-2'
                        : c.es_el_siguiente ? 'bg-emerald-50/60 dark:bg-emerald-950/10' : ''
                    }`}
                  >
                    <td className="px-2 py-1.5 text-muted-foreground whitespace-nowrap">
                      {fecha(c.fecha)}
                      {c.hora && (
                        <span className="block text-[10px] tabular-nums"
                          title={c.origen === 'stripe' ? 'Hora del cargo en Stripe (hora de España)' : 'Hora en que se apuntó el cobro (hora de España)'}>
                          {c.hora}
                        </span>
                      )}
                      <AvisoFechaCobro fecha={c.fecha} />
                      {puedeFacturar && String(c.fecha).slice(0, 10) !== hoyISO() && (() => {
                        const puedeFechaCobro = c.margen_fecha_cobro?.puede !== false;
                        return (
                          <label data-recorrido="cola-emitir-fecha-cobro" className={`mt-0.5 flex items-start gap-1 text-[10px] font-normal ${
                            puedeFechaCobro ? 'text-muted-foreground' : 'text-muted-foreground/60'
                          }`}>
                            <input
                              type="checkbox"
                              className="mt-0.5"
                              disabled={!puedeFechaCobro}
                              checked={!!fechaDelCobro[c.payment_id]}
                              onChange={(e) => setFechaDelCobro((m) => ({ ...m, [c.payment_id]: e.target.checked }))}
                            />
                            <span>
                              Emitir con esta fecha
                              {!puedeFechaCobro && c.margen_fecha_cobro?.ultima && (
                                <> (no cabe: la {c.margen_fecha_cobro.ultima.codigo} es del {diaMes(c.margen_fecha_cobro.ultima.fecha)})</>
                              )}
                            </span>
                          </label>
                        );
                      })()}
                    </td>
                    <td className="px-2 py-1.5 truncate max-w-[170px]">
                      {c.cliente || '—'}
                      {c.motivo && (
                        <span
                          data-recorrido="cola-motivo"
                          className="block w-fit mt-0.5 px-1.5 rounded bg-warning-soft text-warning-soft-foreground text-[10px] font-semibold"
                          title={c.posible_duplicada
                            ? textoDuplicada(c.posible_duplicada)
                            : undefined}
                        >
                          {c.motivo}
                        </span>
                      )}
                      {c.se_adelanta && (
                        <span data-recorrido="cola-se-adelanta" title={c.se_adelanta.texto}
                          className="block w-fit max-w-full whitespace-normal mt-0.5 px-1.5 rounded bg-info-soft text-info-soft-foreground text-[10px] font-semibold">
                          Va antes: en Stripe es anterior
                        </span>
                      )}
                      {c.factura_posterior && (
                        <span data-recorrido="cola-llego-tarde" title={c.factura_posterior.texto}
                          className="block w-fit max-w-full whitespace-normal mt-0.5 px-1.5 rounded bg-warning-soft text-warning-soft-foreground text-[10px] font-semibold">
                          Llegó tarde: la {c.factura_posterior.numero} ya salió
                        </span>
                      )}
                      <EstadoDatosFiscales d={c.datos_fiscales} />
                      {/* Devuelta a la cola por mal emitida (CRM#1301): en pausa hasta
                          corregir los datos en la venta, o «Quitar la pausa». */}
                      {c.datos_fiscales?.motivo_codigo === 'DEVUELTA_A_COLA' && puedeQuitarPausa && (
                        <button type="button" onClick={() => quitarPausa(c)} disabled={quitandoPausa === c.payment_id}
                          data-recorrido="cola-quitar-pausa"
                          title="Con los datos fiscales ya corregidos, la factura sale sola con los de la ficha del alumno. Si aún faltan, te dice cuáles."
                          className="mt-0.5 text-[10px] font-semibold text-primary hover:underline disabled:opacity-50">
                          {quitandoPausa === c.payment_id ? 'Quitando la pausa…' : 'Quitar la pausa'}
                        </button>
                      )}
                      <EnvioEnLaCola c={c} puedeCambiar={puedeCambiarEnvio} onCambiar={() => setEnvioDe(c)} />
                    </td>
                    <td className="px-2 py-1.5 truncate max-w-[130px] text-muted-foreground">{c.gestora || '—'}</td>
                    <td className="px-2 py-1.5">
                      <span className="inline-flex items-center gap-1 text-muted-foreground" data-recorrido="cola-origen">
                        {c.origen === 'stripe'
                          ? <><CreditCard size={11} weight="bold" /> Stripe</>
                          : <><User size={11} weight="bold" /> Manual</>}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums font-semibold">{fmt(c.importe)}</td>
                    <td className="px-2 py-1.5 text-right">
                      {puedeFacturar ? (
                        <button
                          type="button"
                          onClick={() => generarDeLaFila(c.payment_id, c.posible_duplicada || null)}
                          data-recorrido="cola-generar"
                          disabled={generando === c.payment_id}
                          className={`h-6 px-2 rounded font-semibold whitespace-nowrap disabled:opacity-40 ${
                            c.es_el_siguiente
                              ? 'bg-primary text-primary-foreground'
                              : 'border border-border hover:bg-muted'
                          }`}
                        >
                          {generando === c.payment_id ? 'Generando…' : 'Generar factura'}
                        </button>
                      ) : (
                        <span className="text-muted-foreground">por generar</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {estado.pagos_sin_factura > cola.length && (
            <p className="text-[10px] text-muted-foreground mt-1.5">
              Mostrando los {cola.length} más antiguos de {estado.pagos_sin_factura}.
            </p>
          )}
        </div>
      )}

      {(estado.proformas_pendientes?.length || 0) > 0 && (
        <div className="mt-4 border-t border-border pt-4">
          <h4 className="text-[11px] font-bold text-amber-600 dark:text-amber-400 mb-2">
            Proformas esperando visto bueno ({estado.proformas_pendientes!.length})
          </h4>
          <div className="space-y-1.5">
            {estado.proformas_pendientes!.map((pf) => (
              <div key={pf.id} className="flex items-center justify-between gap-3 bg-amber-50/60 dark:bg-amber-950/10 rounded-md px-3 py-2">
                <div className="min-w-0">
                  <p className="text-[12px] font-semibold truncate">{pf.cliente_nombre || 'Sin nombre'}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {pf.creada_por ? `${pf.creada_por} · ` : ''}{fecha(pf.created_at)}
                  </p>
                </div>
                <span className="text-[12px] font-bold tabular-nums">{fmt(pf.total)}</span>
                {puedeFacturar && (
                  <button
                    type="button"
                    onClick={() => aprobar(pf.id)}
                    disabled={aprobando === pf.id}
                    className="h-7 px-2.5 rounded-md bg-primary text-primary-foreground text-[11px] font-semibold disabled:opacity-40 whitespace-nowrap"
                  >
                    {aprobando === pf.id ? 'Aprobando…' : 'Aprobar y emitir'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

    </div>
    </>
  );
}
