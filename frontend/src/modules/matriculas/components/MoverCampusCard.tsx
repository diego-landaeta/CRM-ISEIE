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

  Mueve la venta, sus cobros y la matrícula juntos, en una sola transacción. Si
  hay una factura emitida, se puede pedir su abono (no se toca la original: una
  factura emitida no cambia de campus ni de serie). Si el alumno ya estaba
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
  factura_emitida: { id: number; codigo: string; total: number } | null;
  moodle: { ya_matriculado: boolean } | null;
}
interface MovimientoCampus {
  id: number;
  campus_origen_nombre: string;
  campus_destino_nombre: string;
  motivo: string;
  abono_factura_id: number | null;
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

type Edicion = { campusDestinoId: string; motivo: string; abonarFactura: boolean; confirmando: boolean };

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
        setEdicion({ campusDestinoId: '', motivo: '', abonarFactura: false, confirmando: false });
      }
    } catch (err) { fallo('No se pudo cargar la vista previa', err); } finally { setCargandoPrevia(false); }
  }

  function cerrar() { setEdicion(null); setPrevia(null); }

  async function guardar() {
    if (!edicion || !previa) return;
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
        abonar_factura: edicion.abonarFactura,
      }) as Promise<ApiResponse<{ movimiento: MovimientoCampus }>>);
      const campusDestino = previa.campus_destino_posibles.find((c) => c.id === Number(edicion.campusDestinoId));
      const moodleAccion = r?.data?.movimiento?.moodle_resultado?.accion;
      cerrar();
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
            Mueve la venta, sus cobros y la matrícula de <strong>{previa.campus_origen.nombre}</strong> al campus que elijas.
            {previa.cuotas.pendientes > 0 && ` Quedan ${previa.cuotas.pendientes} cuota${previa.cuotas.pendientes === 1 ? '' : 's'} por cobrar: se mueven igual.`}
          </p>

          <label className="block text-[12px]" htmlFor={`${idBase}-campus`}>
            <span className="text-muted-foreground">Campus de destino</span>
            <select id={`${idBase}-campus`} value={edicion.campusDestinoId}
              onChange={(e) => setEdicion({ ...edicion, campusDestinoId: e.target.value, confirmando: false })}
              className="mt-1 block h-8 w-full rounded-md border border-border bg-background px-2 text-sm">
              <option value="">Elige el campus…</option>
              {previa.campus_destino_posibles.map((c) => <option key={c.id} value={String(c.id)}>{c.nombre}</option>)}
            </select>
          </label>

          <label className="block text-[12px]" htmlFor={`${idBase}-motivo`}>
            <span className="text-muted-foreground">Motivo</span>
            <textarea id={`${idBase}-motivo`} value={edicion.motivo} rows={2} maxLength={500}
              onChange={(e) => setEdicion({ ...edicion, motivo: e.target.value, confirmando: false })}
              placeholder="Por ejemplo: se matriculó en el campus equivocado"
              className="mt-1 block w-full rounded-md border border-border bg-background px-2 py-1 text-sm" />
          </label>

          {previa.factura_emitida && (
            <div className="space-y-1.5 rounded-md bg-warning-soft px-2.5 py-2 text-[12px] text-warning-soft-foreground" role="alert">
              <p className="flex items-start gap-1.5">
                <WarningCircle size={14} weight="bold" className="mt-0.5 shrink-0" />
                <span>Tiene una factura emitida ({previa.factura_emitida.codigo}, {eur(previa.factura_emitida.total)}): no cambia de campus ni de serie.</span>
              </p>
              <label className="flex items-start gap-2" htmlFor={`${idBase}-abonar`}>
                <input id={`${idBase}-abonar`} type="checkbox" checked={edicion.abonarFactura} className="mt-0.5"
                  onChange={(e) => setEdicion({ ...edicion, abonarFactura: e.target.checked, confirmando: false })} />
                <span>Abonarla ahora (queda anulada con su rectificativa). Si no, se deja para otra vez.</span>
              </label>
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
            <button type="button" onClick={guardar} disabled={guardando}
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
                {h.abono_factura_id && <span className="block text-muted-foreground">Con abono de la factura emitida.</span>}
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