import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { WarningCircle, ClockCounterClockwise, ShieldWarning } from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import usePermission from '@/shared/hooks/usePermission';
import { formatDate, formatCurrency } from '@/shared/lib/format';
import { hoyEnMadrid } from '@/shared/lib/fechas';
import { MOTIVOS_DISPUTA, ESTADOS_DISPUTA } from '@/shared/lib/disputasStripe';
import { bajaAlumnoApi, type BajaDeLaVenta, type MotivoBaja, type DisputaAbierta } from '../api/bajaAlumno.api';

/*
  «Dar de baja al alumno» en la ficha de la venta (Diego, 25/11/2026, sobre
  CRM#1113 / CRM-ISEIE#767).

  Fecha de baja, motivo (desistimiento en plazo, baja voluntaria, impago, otro)
  y nota. Desde esa fecha la venta deja de contar como activa en Productos ›
  Formaciones › Alumnos. Se puede cambiar y deshacer; cada paso queda en el
  historial con quién y cuándo.

  NO anula facturas ni toca cuotas (si quedan por cobrar, lo avisa) y NO da de
  baja en Moodle: eso lo hacen las tutoras o Make.

  CRM-ISEIE#1066 (Diego, 07/12/2026): también se abre desde la ficha del cliente
  (ConversionsTab), enseña las DISPUTAS abiertas de sus cargos de Stripe y, con
  «No pagará más» marcado y confirmado, apaga el cobro automático y cancela la
  suscripción de Stripe. Deshacer la baja no vuelve a encender lo parado.

  Darla o deshacerla pide `conversions.baja_alumno`; sin él, solo se ve.
  Sin la migración en el servidor (`disponible: false`), no se pinta.
*/

const eur = (n: number) => formatCurrency(n || 0);
const cuando = (t: string | null | undefined) => (t
  ? new Date(t).toLocaleString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  : '');

const ACCION: Record<string, string> = { baja: 'Dado de baja', cambio: 'Baja cambiada', deshecha: 'Baja deshecha' };

type Edicion = { fecha: string; motivo: MotivoBaja | ''; nota: string; dejarDeCobrar: boolean; confirmando: boolean };

const DECISION: Record<string, string> = {
  pending: 'Sin decidir', accept_refund: 'Aceptar el reembolso', contest: 'Disputarla', won: 'Ganada', lost: 'Perdida',
};
const dinero = (n: number, moneda: string) => {
  try { return n.toLocaleString('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: moneda || 'EUR' }); } catch { return `${n} ${moneda}`; }
};

/** «Apaga el cobro automático de las cuotas y cancela la suscripción en Stripe.» */
function queSeParara(a: { cobro_automatico: boolean; suscripcion_activa: boolean }): string {
  const partes = [a.cobro_automatico && 'apaga el cobro automático de las cuotas', a.suscripcion_activa && 'cancela la suscripción en Stripe']
    .filter(Boolean).join(' y ');
  return partes ? `${partes[0].toUpperCase()}${partes.slice(1)}.` : '';
}

/** Las disputas abiertas de los cargos de la venta: avisa, no impide la baja (CRM-ISEIE#1066). */
export function PanelDisputas({ disputas, idBase }: { disputas: DisputaAbierta[]; idBase: string }) {
  if (!disputas.length) return null;
  return (
    <div className="rounded-md border border-destructive/40 bg-destructive-soft px-3 py-2 text-xs text-destructive-soft-foreground space-y-1.5"
      role="alert" aria-labelledby={`${idBase}-disputas`}>
      <p id={`${idBase}-disputas`} className="font-semibold flex items-center gap-1.5">
        <ShieldWarning size={14} weight="bold" className="shrink-0" />
        {disputas.length === 1 ? 'Tiene una disputa abierta en Stripe' : `Tiene ${disputas.length} disputas abiertas en Stripe`}
      </p>
      <ul className="space-y-1">
        {disputas.map((d) => (
          <li key={d.id} className="border-l-2 border-destructive/40 pl-2">
            <span className="font-medium">{dinero(d.importe, d.moneda)}</span>
            {' · '}{(d.motivo && MOTIVOS_DISPUTA[d.motivo]) || d.motivo || 'Sin motivo'}
            {' · '}{ESTADOS_DISPUTA[d.estado]?.texto || d.estado}
            {d.responder_antes_de && <span className="block">Responder antes del {formatDate(d.responder_antes_de)}</span>}
            <span className="block opacity-80">Decisión: {(d.decision && DECISION[d.decision]) || 'sin decidir'}</span>
          </li>
        ))}
      </ul>
      <p>
        La baja no cierra la disputa: se responde en Stripe.{' '}
        <Link to="/accounting/disputas" className="font-semibold underline underline-offset-2">Ver en Disputas</Link>
      </p>
    </div>
  );
}

export default function BajaAlumnoCard({ conversionId, onCambio, producto, enDialogo = false }: {
  conversionId: number;
  onCambio?: () => void;
  /** Desde la ficha del cliente (CRM#1455): de qué compra es la baja, que un cliente puede tener varias. */
  producto?: string | null;
  /** Dentro del diálogo de la ficha: el título y el marco los pone él. */
  enDialogo?: boolean;
}) {
  const { can } = usePermission();
  const puede = can('conversions.baja_alumno');
  const [datos, setDatos] = useState<BajaDeLaVenta | null>(null);
  const [edicion, setEdicion] = useState<Edicion | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let vivo = true;
    bajaAlumnoApi.leer(conversionId)
      .then((r) => { if (vivo && r?.success && r.data) setDatos(r.data); })
      .catch(() => { /* sin permiso o sin el módulo: no se enseña */ });
    return () => { vivo = false; };
  }, [conversionId]);

  if (!datos || !datos.disponible) return null;
  const { baja, avisos, historial } = datos;
  const disputas = datos.disputas || [];
  const algoCobraSolo = avisos.cobro_automatico || avisos.suscripcion_activa;

  function abrir() {
    setEdicion(baja
      ? { fecha: baja.fecha, motivo: baja.motivo, nota: baja.nota || '', dejarDeCobrar: false, confirmando: false }
      : { fecha: hoyEnMadrid(), motivo: '', nota: '', dejarDeCobrar: false, confirmando: false });
  }

  function fallo(titulo: string, err: unknown) {
    const e = err as { data?: { error?: string }; message?: string };
    toast({ title: titulo, description: e?.data?.error || e?.message, variant: 'destructive' });
  }

  async function guardar() {
    if (!edicion) return;
    if (!edicion.fecha || !edicion.motivo) {
      toast({ title: 'Faltan datos', description: 'Elige la fecha de baja y el motivo.', variant: 'destructive' });
      return;
    }
    if (edicion.motivo === 'otro' && !edicion.nota.trim()) {
      toast({ title: 'Falta el motivo', description: 'Con «Otro», escribe el motivo en la nota.', variant: 'destructive' });
      return;
    }
    // «No pagará más» mueve cosas en Stripe: se pide confirmarlo antes (CRM-ISEIE#1066).
    const parar = edicion.dejarDeCobrar && algoCobraSolo;
    if (parar && !edicion.confirmando) { setEdicion({ ...edicion, confirmando: true }); return; }
    setGuardando(true);
    try {
      const r = await bajaAlumnoApi.dar(conversionId, {
        fecha: edicion.fecha, motivo: edicion.motivo, nota: edicion.nota.trim() || null, ...(parar ? { dejar_de_cobrar: true } : {}),
      });
      if (r?.data) setDatos(r.data);
      setEdicion(null);
      onCambio?.();
      const paro = r?.data?.cobros_parados;
      if (paro?.errores?.length) {
        toast({ title: baja ? 'Baja cambiada, pero algo no se paró' : 'Alumno dado de baja, pero algo no se paró', description: paro.texto || paro.errores.join(' '), variant: 'destructive' });
      } else {
        toast({
          title: baja ? 'Baja cambiada' : 'Alumno dado de baja',
          description: paro?.texto || 'Las facturas, los cobros y Moodle no se han tocado.',
        });
      }
    } catch (err) { fallo('No se pudo guardar la baja', err); } finally { setGuardando(false); }
  }

  async function deshacer() {
    setGuardando(true);
    try {
      const r = await bajaAlumnoApi.deshacer(conversionId);
      if (r?.data) setDatos(r.data);
      setEdicion(null);
      onCambio?.();
      toast({ title: 'Baja deshecha', description: 'Vuelve a contar como alumno.' });
    } catch (err) { fallo('No se pudo deshacer la baja', err); } finally { setGuardando(false); }
  }

  const quedanCuotas = avisos.cuotas_pendientes > 0;
  const idBase = `baja-venta-${conversionId}`;

  return (
    <section className={enDialogo ? 'space-y-4 text-sm' : 'bg-card border border-border rounded-lg p-4 space-y-3 text-sm'} aria-labelledby={enDialogo ? undefined : `${idBase}-titulo`}>
      {!enDialogo && <h3 id={`${idBase}-titulo`} className="text-sm font-semibold">Baja del alumno</h3>}
      {producto && <p className="-mt-2 text-xs text-muted-foreground">{producto}</p>}

      <PanelDisputas disputas={disputas} idBase={idBase} />

      {baja ? (
        <div className="rounded-md bg-warning-soft px-3 py-2 text-xs text-warning-soft-foreground space-y-0.5" role="status">
          <p className="font-semibold">
            {baja.fecha > hoyEnMadrid() ? 'Baja programada' : 'De baja'} desde el {formatDate(baja.fecha)} · {baja.motivo_texto}
          </p>
          {baja.nota && <p className="whitespace-pre-line">{baja.nota}</p>}
          {baja.por && <p className="opacity-80">Apuntada por {baja.por}{baja.at ? ` · ${cuando(baja.at)}` : ''}</p>}
        </div>
      ) : (
        !edicion && <p className="text-xs text-muted-foreground">El alumno sigue en curso.</p>
      )}

      {puede && !edicion && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={abrir} disabled={guardando}
            className="h-8 px-3 rounded-md border border-border text-xs font-semibold hover:bg-muted disabled:opacity-50">
            {baja ? 'Cambiar la baja' : 'Dar de baja al alumno'}
          </button>
          {baja && (
            <button type="button" onClick={deshacer} disabled={guardando}
              className="h-8 px-3 rounded-md border border-border text-xs font-semibold hover:bg-muted disabled:opacity-50">
              Deshacer la baja
            </button>
          )}
        </div>
      )}

      {puede && edicion && (
        <div className={enDialogo ? 'space-y-3' : 'space-y-2.5 rounded-md border border-border p-3'}>
          <label className="block text-xs" htmlFor={`${idBase}-fecha`}>
            <span className="text-muted-foreground">Fecha de baja</span>
            <input id={`${idBase}-fecha`} type="date" value={edicion.fecha}
              onChange={(e) => setEdicion({ ...edicion, fecha: e.target.value })}
              className="mt-1 block h-8 w-full rounded-md border border-border bg-background px-2 text-sm" />
          </label>
          <label className="block text-xs" htmlFor={`${idBase}-motivo`}>
            <span className="text-muted-foreground">Motivo</span>
            <select id={`${idBase}-motivo`} value={edicion.motivo}
              onChange={(e) => setEdicion({ ...edicion, motivo: e.target.value as MotivoBaja })}
              className="mt-1 block h-8 w-full rounded-md border border-border bg-background px-2 text-sm">
              <option value="">Elige el motivo…</option>
              {datos.motivos.map((m) => <option key={m.clave} value={m.clave}>{m.texto}</option>)}
            </select>
          </label>
          <label className="block text-xs" htmlFor={`${idBase}-nota`}>
            <span className="text-muted-foreground">Nota{edicion.motivo === 'otro' ? ' (obligatoria con «Otro»)' : ''}</span>
            <textarea id={`${idBase}-nota`} value={edicion.nota} rows={2} maxLength={1000}
              onChange={(e) => setEdicion({ ...edicion, nota: e.target.value })}
              className="mt-1 block w-full rounded-md border border-border bg-background px-2 py-1 text-sm" />
          </label>

          {(quedanCuotas || algoCobraSolo) && (
            <p className="flex items-start gap-1.5 rounded-md bg-destructive-soft px-2.5 py-2 text-xs text-destructive-soft-foreground" role="alert">
              <WarningCircle size={14} weight="bold" className="mt-0.5 shrink-0" />
              <span>
                {quedanCuotas && `Quedan ${avisos.cuotas_pendientes} cuota${avisos.cuotas_pendientes === 1 ? '' : 's'} por cobrar (${eur(avisos.importe_cuotas_pendientes)}). `}
                {avisos.cobro_automatico && 'El cobro automático de las cuotas sigue encendido. '}
                {avisos.suscripcion_activa && 'La suscripción de Stripe sigue activa. '}
                {algoCobraSolo
                  ? 'Si ya no va a pagar, marca «No pagará más». La baja no anula facturas.'
                  : 'La baja no anula facturas ni cuotas: si no se van a cobrar, hazlo aparte.'}
              </span>
            </p>
          )}

          {algoCobraSolo && (
            <label className="flex items-start gap-2 rounded-md border border-border px-2.5 py-2 text-xs" htmlFor={`${idBase}-parar`}>
              <input id={`${idBase}-parar`} type="checkbox" checked={edicion.dejarDeCobrar} className="mt-0.5"
                onChange={(e) => setEdicion({ ...edicion, dejarDeCobrar: e.target.checked, confirmando: false })} />
              <span>
                <span className="font-semibold">No pagará más: dejar de cobrarle</span>
                <span className="block text-muted-foreground">
                  {queSeParara(avisos)} Deshacer la baja no lo vuelve a encender.
                </span>
              </span>
            </label>
          )}

          {edicion.confirmando && (
            <p className="rounded-md bg-warning-soft px-2.5 py-2 text-xs text-warning-soft-foreground" role="alert">
              ¿Seguro? Se dejará de cobrar a este alumno en Stripe ahora mismo. Pulsa «Sí, dejar de cobrar» para confirmarlo.
            </p>
          )}
          <p className="text-xs text-muted-foreground">No da de baja en Moodle: eso lo hacen las tutoras o Make.</p>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => (edicion.confirmando ? setEdicion({ ...edicion, confirmando: false }) : setEdicion(null))} disabled={guardando}
              className="h-8 px-3 rounded-md border border-border text-xs font-semibold hover:bg-muted disabled:opacity-50">
              Cancelar
            </button>
            <button type="button" onClick={guardar} disabled={guardando}
              className="h-8 px-3 rounded-md bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-50">
              {guardando ? 'Guardando…'
                : edicion.confirmando ? 'Sí, dejar de cobrar'
                  : edicion.dejarDeCobrar && algoCobraSolo ? (baja ? 'Guardar y dejar de cobrar' : 'Dar de baja y dejar de cobrar')
                    : (baja ? 'Guardar el cambio' : 'Dar de baja')}
            </button>
          </div>
        </div>
      )}

      {historial.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground flex items-center gap-1.5">
            <ClockCounterClockwise size={13} weight="bold" /> Historial de la baja ({historial.length})
          </summary>
          <ul className="mt-2 space-y-1.5" aria-label="Historial de la baja">
            {historial.map((h) => (
              <li key={h.id} className="border-l-2 border-border pl-2">
                <span className="font-medium">{ACCION[h.accion] || h.accion}</span>
                {h.fecha_baja && ` · desde el ${formatDate(h.fecha_baja)}`}
                {h.motivo_texto && ` · ${h.motivo_texto}`}
                {h.nota && <span className="block text-muted-foreground">{h.nota}</span>}
                <span className="block text-xs text-muted-foreground">{[h.usuario, cuando(h.at)].filter(Boolean).join(' · ')}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
