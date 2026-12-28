import { useEffect, useState } from 'react';
import { ArrowsLeftRight, WarningCircle, ClockCounterClockwise } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { toast } from '@/shared/hooks/useToast';
import usePermission from '@/shared/hooks/usePermission';
import type { ApiResponse } from '@/shared/types';

/*
  «Mover a otro campus» (CRM-ISEIE#845 / CRM#1213), en la ficha de la matrícula
  y en la de la venta: hoy lo hacía soporte por SSH, con copia previa y sin
  rastro en el CRM.

  Mueve la venta, sus cobros, el prospecto y la matrícula juntos, en una sola
  transacción (hoy una venta y su prospecto siempre comparten campus: moverla
  sin moverlo lo dejaría huérfano en el de origen). Si el prospecto tiene OTRAS
  ventas en el campus de origen, se bloquea: moverlo las dejaría descuadradas.
  Si hay facturas emitidas (puede haber más de una: una venta a plazos tiene una
  por cuota cobrada), se puede pedir el abono de cada una o de todas (no se
  tocan las originales: una factura emitida no cambia de campus ni de serie).
  Si el alumno ya estaba
  matriculado de verdad en el Moodle de origen, se crea una tarea para
  desmatricularlo allí y matricularlo en el de destino: no hay forma de hacerlo
  solo.

  Moverlo pide `matriculas.mover_campus` (de serie, admin y soporte); verlo,
  nada especial (si hay historial, se enseña a quien ya ve la ficha).
*/

interface CampusOpcion { id: number; nombre: string }
interface VistaPreviaMoverCampus {
  campus_origen: CampusOpcion;
  campus_destino_posibles: CampusOpcion[];
  cuotas: { total: number; pendientes: number };
  facturas_emitidas: { id: number; codigo: string; total: number }[];
  moodle: { ya_matriculado: boolean } | null;
  lead: { id: number; nombre: string } | null;
  otras_ventas_del_prospecto_en_origen: number;
  avisos: {
    links_pago_vivos: { n: number; importe: number };
    proformas_pendientes: number;
    apostillas_en_curso: number;
    reparto: { id: number; nombre: string; porcentaje: number }[];
    cobro_automatico_activo: boolean;
  };
}
interface AbonoResultado { factura_id: number; abono_id: number | null; error?: string }
interface MovimientoCampus {
  id: number;
  campus_origen_nombre: string;
  campus_destino_nombre: string;
  motivo: string;
  abonos_resultado: AbonoResultado[];
  moodle_resultado: { accion: string; tarea_id?: number } | null;
  usuario: string | null;
  created_at: string;
}

type Props = { onCambio?: () => void } & (
  | { matriculaId: number; conversionId?: undefined }
  | { conversionId: number; matriculaId?: undefined }
);

const baseUrl = (p: Props) => (p.matriculaId != null ? `/matriculas/${p.matriculaId}` : `/conversions/${p.conversionId}`);

const eur = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(n || 0);
const cuando = (t: string) => new Date(t).toLocaleString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const MOODLE_TEXTO: Record<string, string> = {
  movida_sola: 'Su matrícula pendiente en Moodle se recalculó para el campus nuevo.',
  tarea: 'Se creó una tarea para moverlo en Moodle (ya estaba matriculado de verdad en origen).',
  error: 'Algo falló al resolver Moodle: revísalo a mano.',
};

type Edicion = { campusDestinoId: string; motivo: string; abonarFacturaIds: number[]; confirmando: boolean };

export default function MoverCampusCard(props: Props) {
  const { can } = usePermission();
  const puede = can('matriculas.mover_campus');
  const [historial, setHistorial] = useState<MovimientoCampus[] | null>(null);
  const [previa, setPrevia] = useState<VistaPreviaMoverCampus | null>(null);
  const [edicion, setEdicion] = useState<Edicion | null>(null);
  const [cargandoPrevia, setCargandoPrevia] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const url = baseUrl(props);

  useEffect(() => {
    let vivo = true;
    (client.get(`${url}/movimientos-campus`) as Promise<ApiResponse<MovimientoCampus[]>>)
      .then((r) => { if (vivo && r?.success) setHistorial(r.data || []); })
      .catch(() => { /* sin permiso de ver, o aún sin la migración: no se enseña */ });
    return () => { vivo = false; };
  }, [url]);

  function fallo(titulo: string, err: unknown) {
    const e = err as { data?: { error?: string }; message?: string };
    toast({ title: titulo, description: e?.data?.error || e?.message, variant: 'destructive' });
  }

  async function abrir() {
    setCargandoPrevia(true);
    try {
      const r = await (client.get(`${url}/mover-campus/vista-previa`) as Promise<ApiResponse<VistaPreviaMoverCampus>>);
      if (r?.data) {
        setPrevia(r.data);
        setEdicion({ campusDestinoId: '', motivo: '', abonarFacturaIds: [], confirmando: false });
      }
    } catch (err) { fallo('No se pudo cargar la vista previa', err); } finally { setCargandoPrevia(false); }
  }

  function cerrar() { setEdicion(null); setPrevia(null); }

  async function guardar() {
    if (!edicion || !previa) return;
    if (previa.otras_ventas_del_prospecto_en_origen > 0 || previa.avisos.cobro_automatico_activo) return;
    if (!edicion.campusDestinoId) {
      toast({ title: 'Falta el campus', description: 'Elige a qué campus se mueve.', variant: 'destructive' });
      return;
    }
    if (!edicion.motivo.trim()) {
      toast({ title: 'Falta el motivo', description: 'El motivo es obligatorio.', variant: 'destructive' });
      return;
    }
    // Confirmación con el diálogo del CRM (nunca confirm() nativo): un segundo paso siempre, antes de mover nada.
    if (!edicion.confirmando) { setEdicion({ ...edicion, confirmando: true }); return; }

    setGuardando(true);
    try {
      const r = await (client.post(`${url}/mover-campus`, {
        campus_destino_id: Number(edicion.campusDestinoId),
        motivo: edicion.motivo.trim(),
        abonar_facturas: edicion.abonarFacturaIds,
      }) as Promise<ApiResponse<{ movimiento: MovimientoCampus; abonos: AbonoResultado[] }>>);
      const campusDestino = previa.campus_destino_posibles.find((c) => c.id === Number(edicion.campusDestinoId));
      const moodleAccion = r?.data?.movimiento?.moodle_resultado?.accion;
      const abonosFallidos = (r?.data?.abonos || []).filter((a) => a.error);
      cerrar();
      if (abonosFallidos.length) {
        toast({
          title: 'Movido, pero falló algún abono',
          description: `No se pudo abonar ${abonosFallidos.length === 1 ? 'la factura' : 'estas facturas'}: ${abonosFallidos.map((a) => a.error).join('; ')}. Revísalo a mano.`,
          variant: 'destructive',
        });
      }
      toast({
        title: 'Movido de campus',
        description: [`Ahora está en ${campusDestino?.nombre || 'el campus nuevo'}.`, moodleAccion ? MOODLE_TEXTO[moodleAccion] : '']
          .filter(Boolean).join(' '),
      });
      props.onCambio?.();
      (client.get(`${url}/movimientos-campus`) as Promise<ApiResponse<MovimientoCampus[]>>)
        .then((rr) => { if (rr?.success) setHistorial(rr.data || []); })
        .catch(() => {});
    } catch (err) { fallo('No se pudo mover de campus', err); } finally { setGuardando(false); }
  }

  if (!puede && !historial?.length) return null;

  const idBase = `mover-campus-${url.replace(/\W+/g, '-')}`;

  return (
    <section className="bg-card border border-border rounded-lg p-4 space-y-3 text-sm" aria-labelledby={`${idBase}-titulo`}>
      <h3 id={`${idBase}-titulo`} className="font-semibold flex items-center gap-1.5">
        <ArrowsLeftRight size={15} weight="bold" /> Campus
      </h3>

      {puede && !edicion && (
        <button type="button" onClick={abrir} disabled={cargandoPrevia}
          className="h-8 px-3 rounded-md border border-border text-[12px] font-semibold hover:bg-muted disabled:opacity-50">
          {cargandoPrevia ? 'Cargando…' : 'Mover a otro campus'}
        </button>
      )}

      {puede && edicion && previa && (
        <div className="space-y-2.5 rounded-md border border-border p-3">
          <p className="text-[12px] text-muted-foreground">
            Mueve la venta, sus cobros{previa.lead ? `, el prospecto (${previa.lead.nombre})` : ''} y la matrícula de <strong>{previa.campus_origen.nombre}</strong> al campus que elijas.
            {previa.cuotas.pendientes > 0 && ` Quedan ${previa.cuotas.pendientes} cuota${previa.cuotas.pendientes === 1 ? '' : 's'} por cobrar: se mueven igual.`}
          </p>

          {previa.otras_ventas_del_prospecto_en_origen > 0 && (
            <p className="flex items-start gap-1.5 rounded-md bg-destructive-soft px-2.5 py-2 text-[12px] text-destructive-soft-foreground" role="alert">
              <WarningCircle size={14} weight="bold" className="mt-0.5 shrink-0" />
              <span>
                No se puede mover: el prospecto tiene {previa.otras_ventas_del_prospecto_en_origen === 1 ? 'otra venta' : `otras ${previa.otras_ventas_del_prospecto_en_origen} ventas`} en {previa.campus_origen.nombre}.
                Muévelas también primero (o esta no), para no dejarlo descuadrado entre dos campus.
              </span>
            </p>
          )}

          {previa.avisos.cobro_automatico_activo && (
            <p className="flex items-start gap-1.5 rounded-md bg-destructive-soft px-2.5 py-2 text-[12px] text-destructive-soft-foreground" role="alert">
              <WarningCircle size={14} weight="bold" className="mt-0.5 shrink-0" />
              <span>No se puede mover: el cobro automático de las cuotas está encendido. Párelo primero (en los links de pago) y vuelve a intentarlo.</span>
            </p>
          )}

          {(previa.avisos.links_pago_vivos.n > 0 || previa.avisos.proformas_pendientes > 0 || previa.avisos.apostillas_en_curso > 0 || !!previa.avisos.reparto.length) && (
            <div className="space-y-1 rounded-md bg-warning-soft px-2.5 py-2 text-[12px] text-warning-soft-foreground" role="alert">
              <p className="flex items-start gap-1.5">
                <WarningCircle size={14} weight="bold" className="mt-0.5 shrink-0" />
                <span>Esto se queda en {previa.campus_origen.nombre}, no se mueve con la venta:</span>
              </p>
              <ul className="ml-5 list-disc space-y-0.5">
                {previa.avisos.links_pago_vivos.n > 0 && (
                  <li>{previa.avisos.links_pago_vivos.n} link{previa.avisos.links_pago_vivos.n === 1 ? '' : 's'} de pago sin pagar ({eur(previa.avisos.links_pago_vivos.importe)}).</li>
                )}
                {previa.avisos.proformas_pendientes > 0 && <li>{previa.avisos.proformas_pendientes} proforma{previa.avisos.proformas_pendientes === 1 ? '' : 's'} pendiente{previa.avisos.proformas_pendientes === 1 ? '' : 's'}.</li>}
                {previa.avisos.apostillas_en_curso > 0 && <li>{previa.avisos.apostillas_en_curso} apostilla{previa.avisos.apostillas_en_curso === 1 ? '' : 's'} en curso.</li>}
                {!!previa.avisos.reparto.length && (
                  <li>Reparto: {previa.avisos.reparto.map((r) => `${r.nombre} (${r.porcentaje}%)`).join(', ')}.</li>
                )}
              </ul>
            </div>
          )}

          <label className="block text-[12px]" htmlFor={`${idBase}-campus`}>
            <span className="text-muted-foreground">Campus de destino</span>
            <select id={`${idBase}-campus`} value={edicion.campusDestinoId} disabled={previa.otras_ventas_del_prospecto_en_origen > 0 || previa.avisos.cobro_automatico_activo}
              onChange={(e) => setEdicion({ ...edicion, campusDestinoId: e.target.value, confirmando: false })}
              className="mt-1 block h-8 w-full rounded-md border border-border bg-background px-2 text-sm disabled:opacity-50">
              <option value="">Elige el campus…</option>
              {previa.campus_destino_posibles.map((c) => <option key={c.id} value={String(c.id)}>{c.nombre}</option>)}
            </select>
          </label>

          <label className="block text-[12px]" htmlFor={`${idBase}-motivo`}>
            <span className="text-muted-foreground">Motivo</span>
            <textarea id={`${idBase}-motivo`} value={edicion.motivo} rows={2} maxLength={500} disabled={previa.otras_ventas_del_prospecto_en_origen > 0 || previa.avisos.cobro_automatico_activo}
              onChange={(e) => setEdicion({ ...edicion, motivo: e.target.value, confirmando: false })}
              placeholder="Por ejemplo: se matriculó en el campus equivocado"
              className="mt-1 block w-full rounded-md border border-border bg-background px-2 py-1 text-sm disabled:opacity-50" />
          </label>

          {!!previa.facturas_emitidas.length && (
            <div className="space-y-1.5 rounded-md bg-warning-soft px-2.5 py-2 text-[12px] text-warning-soft-foreground" role="alert">
              <p className="flex items-start gap-1.5">
                <WarningCircle size={14} weight="bold" className="mt-0.5 shrink-0" />
                <span>
                  Tiene {previa.facturas_emitidas.length === 1 ? 'una factura emitida' : `${previa.facturas_emitidas.length} facturas emitidas`}
                  {' '}(puede tener una por cuota cobrada): no cambian de campus ni de serie.
                </span>
              </p>
              {previa.facturas_emitidas.length > 1 && (
                <button type="button"
                  onClick={() => setEdicion({
                    ...edicion,
                    abonarFacturaIds: edicion.abonarFacturaIds.length === previa.facturas_emitidas.length
                      ? [] : previa.facturas_emitidas.map((f) => f.id),
                    confirmando: false,
                  })}
                  className="text-[11px] underline underline-offset-2">
                  {edicion.abonarFacturaIds.length === previa.facturas_emitidas.length ? 'Ninguna' : 'Todas'}
                </button>
              )}
              {previa.facturas_emitidas.map((f) => (
                <label key={f.id} className="flex items-start gap-2" htmlFor={`${idBase}-abonar-${f.id}`}>
                  <input id={`${idBase}-abonar-${f.id}`} type="checkbox" checked={edicion.abonarFacturaIds.includes(f.id)} className="mt-0.5"
                    onChange={(e) => setEdicion({
                      ...edicion,
                      abonarFacturaIds: e.target.checked
                        ? [...edicion.abonarFacturaIds, f.id]
                        : edicion.abonarFacturaIds.filter((id) => id !== f.id),
                      confirmando: false,
                    })} />
                  <span>Abonar {f.codigo} ({eur(f.total)}) ahora (queda anulada con su rectificativa). Si no, se deja para otra vez.</span>
                </label>
              ))}
            </div>
          )}

          {previa.moodle?.ya_matriculado && (
            <p className="flex items-start gap-1.5 rounded-md bg-warning-soft px-2.5 py-2 text-[12px] text-warning-soft-foreground" role="alert">
              <WarningCircle size={14} weight="bold" className="mt-0.5 shrink-0" />
              <span>Ya está matriculado de verdad en el Moodle de origen: se creará una tarea para moverlo allí a mano (no hay forma de hacerlo solo).</span>
            </p>
          )}

          {edicion.confirmando && (
            <p className="rounded-md bg-destructive-soft px-2.5 py-2 text-[12px] text-destructive-soft-foreground" role="alert">
              ¿Seguro? Pulsa «Sí, mover» para confirmarlo.
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button type="button"
              onClick={() => { if (edicion.confirmando) setEdicion({ ...edicion, confirmando: false }); else cerrar(); }}
              disabled={guardando}
              className="h-8 px-3 rounded-md border border-border text-[12px] font-semibold hover:bg-muted disabled:opacity-50">
              Cancelar
            </button>
            <button type="button" onClick={guardar} disabled={guardando || previa.otras_ventas_del_prospecto_en_origen > 0 || previa.avisos.cobro_automatico_activo}
              className="h-8 px-3 rounded-md bg-primary text-primary-foreground text-[12px] font-semibold disabled:opacity-50">
              {guardando ? 'Moviendo…' : edicion.confirmando ? 'Sí, mover' : 'Mover'}
            </button>
          </div>
        </div>
      )}

      {!!historial?.length && (
        <details className="text-[12px]">
          <summary className="cursor-pointer text-muted-foreground flex items-center gap-1.5">
            <ClockCounterClockwise size={13} weight="bold" /> Historial de movimientos de campus ({historial.length})
          </summary>
          <ul className="mt-2 space-y-1.5" aria-label="Historial de movimientos de campus">
            {historial.map((h) => (
              <li key={h.id} className="border-l-2 border-border pl-2">
                <span className="font-medium">{h.campus_origen_nombre} → {h.campus_destino_nombre}</span>
                {h.motivo && ` · ${h.motivo}`}
                {!!h.abonos_resultado?.length && h.abonos_resultado.filter((a) => !a.error).length > 0 && (
                  <span className="block text-muted-foreground">
                    Con abono de {h.abonos_resultado.filter((a) => !a.error).length === 1 ? 'la factura emitida' : `${h.abonos_resultado.filter((a) => !a.error).length} facturas emitidas`}.
                  </span>
                )}
                {h.abonos_resultado?.filter((a) => a.error).map((a) => (
                  <span key={a.factura_id} className="block text-destructive">
                    Falló el abono de la factura #{a.factura_id}: {a.error}
                  </span>
                ))}
                {h.moodle_resultado?.accion && MOODLE_TEXTO[h.moodle_resultado.accion] && (
                  <span className="block text-muted-foreground">{MOODLE_TEXTO[h.moodle_resultado.accion]}</span>
                )}
                <span className="block text-[11px] text-muted-foreground">{[h.usuario, cuando(h.created_at)].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}