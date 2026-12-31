import { useCallback, useEffect, useState } from 'react';
import { Prohibit, ClockCounterClockwise } from '@phosphor-icons/react';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import { formatCurrency, formatDate } from '@/shared/lib/format';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import AcuerdoDialog from './AcuerdoDialog';
import {
  impagosApi, fichaCompleta, errorDe, sumarDias, TEXTO_EVENTO, type FichaImpago, type CuotaFicha,
} from '../api/impagos.api';

/*
  PAGOS Y ACCESO AL CAMPUS, EN LA FICHA (CRM-ISEIE#1028, gemela de CRM#1439; lo que pedía CRM#531).

  Si el alumno está suspendido en Moodle por impago (desde cuándo, por qué cuota),
  sus cuotas vencidas o que vencen en 7 días con el día en que se suspendería, el
  acuerdo de fecha nueva (quién y qué) y el historial. Sin nada de eso, no sale.
*/

const dias = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

function cuandoVence(c: CuotaFicha, hoy: string) {
  const efectivo = c.acuerdo_fecha || c.fecha_vencimiento;
  const d = dias(hoy, efectivo);
  if (d > 0) return { texto: d === 1 ? 'Vence mañana' : `Vence en ${d} días`, tono: 'neutro' as const };
  if (d === 0) return { texto: 'Vence hoy', tono: 'warn' as const };
  return { texto: -d === 1 ? 'Vencida hace 1 día' : `Vencida hace ${-d} días`, tono: 'bad' as const };
}

const TONO = {
  neutro: 'bg-muted text-muted-foreground',
  warn: 'bg-warning-soft text-warning-soft-foreground',
  bad: 'bg-destructive-soft text-destructive-soft-foreground',
};

/**
 * `alCambiar`: tras guardar o quitar un acuerdo, para que la ficha vuelva a pedir su
 * resumen (las cuotas de la cabecera y la columna, CLICK-PATH-005).
 */
export default function ImpagoFichaCard({ leadId, alCambiar }: { leadId: number; alCambiar?: () => void }) {
  const { can } = usePermission();
  const puedeVer = can('leads.view');
  const puedeAcordar = can('impagos.acuerdo');
  const puedeSuspender = can('impagos.gestionar');
  const [datos, setDatos] = useState<FichaImpago | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acordando, setAcordando] = useState<CuotaFicha | null>(null);
  const [suspendiendo, setSuspendiendo] = useState<CuotaFicha | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorDialogo, setErrorDialogo] = useState<string | null>(null);
  const [verHistorial, setVerHistorial] = useState(false);

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const r = await impagosApi.ficha(leadId);
      if (r?.success) setDatos(fichaCompleta(r.data as Partial<FichaImpago>));
      else setError((r as { error?: string } | undefined)?.error || 'No se pudo cargar');
    } catch (e) {
      // Ficha de otra gestora (403) o que ya no existe (404): la tarjeta no sale.
      const status = (e as { status?: number })?.status;
      if (status === 403 || status === 404) setDatos(fichaCompleta({}));
      else setError(errorDe(e, 'No se pudo cargar'));
    }
  }, [leadId]);
  useEffect(() => { if (puedeVer) cargar(); }, [cargar, puedeVer]);

  if (!puedeVer) return null;
  if (!error && datos && !datos.cuotas.length && !datos.eventos.length && !datos.suspensiones.length) return null;

  const hoy = datos?.hoy || new Date().toISOString().slice(0, 10);
  const activa = datos?.suspensiones.find((s) => s.estado === 'activa');

  async function guardarAcuerdo(fecha: string, nota: string) {
    if (!acordando) return;
    setGuardando(true); setErrorDialogo(null);
    try {
      const r = await impagosApi.acordar(acordando.id, { fecha, nota });
      if (r.success) {
        setDatos((prev) => ({ ...fichaCompleta(r.data as Partial<FichaImpago>), hoy: prev?.hoy }));
        setAcordando(null);
        alCambiar?.();
        toast({ title: 'Acuerdo guardado', description: `La cuota ${acordando.numero} pasa a vencer el ${formatDate(fecha)}.${activa ? ' Si era la que debía, su acceso se reactiva.' : ''}` });
      }
    } catch (e) {
      setErrorDialogo(errorDe(e, 'No se pudo guardar el acuerdo'));
    } finally { setGuardando(false); }
  }

  async function suspender() {
    if (!suspendiendo) return;
    setGuardando(true);
    try {
      const r = await impagosApi.suspender(suspendiendo.id);
      if (r.success) {
        setDatos((prev) => ({ ...fichaCompleta(r.data.ficha as Partial<FichaImpago>), hoy: prev?.hoy }));
        toast(r.data.estado === 'suspendida'
          ? { title: 'Acceso suspendido', description: 'Se ha avisado al alumno, a su comercial y a administración.' }
          : { title: 'Ya estaba suspendido', description: r.data.motivo || '' });
      }
    } catch (e) {
      toast({ title: 'No se ha suspendido', description: errorDe(e, ''), variant: 'destructive' });
      await cargar();
    } finally { setGuardando(false); setSuspendiendo(null); }
  }

  async function quitar(c: CuotaFicha) {
    try {
      const r = await impagosApi.quitarAcuerdo(c.id);
      if (r.success) {
        setDatos((prev) => ({ ...fichaCompleta(r.data as Partial<FichaImpago>), hoy: prev?.hoy }));
        alCambiar?.();
        toast({ title: 'Acuerdo quitado', description: `La cuota ${c.numero} vuelve a su fecha (${formatDate(c.fecha_vencimiento)}).` });
      }
    } catch (e) {
      toast({ title: 'No se pudo quitar el acuerdo', description: errorDe(e, ''), variant: 'destructive' });
    }
  }

  return (
    <div className="bg-card p-5 rounded-lg border border-border" data-recorrido="ficha-impago" data-testid="ficha-impago">
      <div className="flex items-start gap-2 mb-1">
        <h3 className="font-semibold flex items-center gap-2 flex-1">
          Pagos y acceso al campus
        </h3>
        <VerRecorrido id="impago-ficha" compacto />
      </div>
      <p className="text-xs text-muted-foreground mb-3">
        Las cuotas vencidas o que vencen esta semana. Sin pago ni acuerdo, la cuenta del campus se suspende y se reactiva sola al pagar.
      </p>

      {error && (
        <div role="alert" className="border border-destructive/40 bg-destructive-soft text-destructive-soft-foreground rounded-md p-2 text-sm flex flex-wrap items-center gap-2 mb-3">
          <span>{error}</span>
          <button type="button" onClick={cargar} className="underline font-semibold">Reintentar</button>
        </div>
      )}
      {!datos && !error && <div className="h-10 rounded-md bg-muted/40 animate-pulse" aria-busy="true" aria-label="Cargando los pagos" />}

      {activa && (
        <div className="mb-3 rounded-md border border-destructive/40 bg-destructive-soft/60 p-3 text-sm" data-testid="suspendido-impago">
          <p className="font-semibold flex items-center gap-1.5 text-destructive-soft-foreground">
            <Prohibit size={16} weight="bold" /> Suspendido en el campus por impago
          </p>
          <p className="mt-0.5">
            Desde el {formatDate(activa.suspendida_at)} en {activa.campus}
            {activa.numero ? ` · cuota ${activa.numero}${activa.importe ? ` (${formatCurrency(activa.importe)})` : ''}` : ''}.
            {activa.cursos && activa.cursos > 1 ? ` Sin acceso a sus ${activa.cursos} cursos.` : ''}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">{activa.nota || 'Se reactiva sola cuando no le queden cuotas vencidas, o al acordar otra fecha.'}{activa.nota ? '. Cuando pague, os avisamos por si hay que reactivarla a mano.' : ''}</p>
        </div>
      )}

      {datos && datos.cuotas.length > 0 && (
        <ul className="divide-y divide-border border border-border rounded-md">
          {datos.cuotas.map((c, i) => {
            const v = cuandoVence(c, hoy);
            const efectivo = c.acuerdo_fecha || c.fecha_vencimiento;
            const seSuspende = sumarDias(efectivo, c.dias_gracia);
            return (
              <li key={c.id} className="p-3 text-sm flex flex-wrap items-start gap-x-3 gap-y-1.5" data-testid="cuota-impago" data-recorrido={i === 0 ? 'impago-cuota' : undefined}>
                <div className="min-w-0 flex-1">
                  <p>
                    <span className="font-semibold">Cuota {c.numero}</span>
                    <span className="tabular-nums"> · {formatCurrency(c.importe)}</span>
                    <span className="text-muted-foreground"> · {c.programa || 'venta'}</span>
                  </p>
                  <p className="flex flex-wrap items-center gap-1.5 mt-0.5">
                    <span className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${TONO[v.tono]}`}>{v.texto}</span>
                    <span className="text-xs text-muted-foreground">{formatDate(efectivo)}</span>
                    {c.modo === 'suspender' && !activa && seSuspende >= hoy && (
                      <span className="text-xs text-muted-foreground">· sin pago, se suspende el {formatDate(seSuspende)}</span>
                    )}
                  </p>
                  {c.acuerdo_fecha && (
                    <p className="text-xs mt-1" data-testid="acuerdo">
                      Acordado para el <strong>{formatDate(c.acuerdo_fecha)}</strong>
                      {c.acuerdo_por ? ` por ${c.acuerdo_por}` : ''}{c.acuerdo_nota ? `: «${c.acuerdo_nota}»` : ''}
                      <span className="text-muted-foreground"> (vencía el {formatDate(c.fecha_vencimiento)})</span>
                    </p>
                  )}
                  {c.impago_omitida_motivo && (
                    <p className="text-xs text-warning-soft-foreground mt-1">No se ha suspendido: {c.impago_omitida_motivo}.</p>
                  )}
                </div>
                {(puedeAcordar || puedeSuspender) && (
                  <div className="flex flex-wrap gap-1.5">
                    {puedeSuspender && !activa && seSuspende <= hoy && (
                      <button type="button" onClick={() => setSuspendiendo(c)} disabled={guardando} data-recorrido={i === 0 ? 'impago-suspender' : undefined}
                        className="h-8 px-2.5 rounded-md border border-destructive/50 text-destructive text-xs font-semibold hover:bg-destructive/5 disabled:opacity-50">
                        Suspender ahora
                      </button>
                    )}
                    {puedeAcordar && <button type="button" onClick={() => { setErrorDialogo(null); setAcordando(c); }} data-recorrido={i === 0 ? 'impago-acordar' : undefined}
                      className="h-8 px-2.5 rounded-md border border-border text-xs font-semibold hover:bg-muted">
                      {c.acuerdo_fecha ? 'Cambiar el acuerdo' : 'Acordar otra fecha'}
                    </button>}
                    {puedeAcordar && c.acuerdo_fecha && (
                      <button type="button" onClick={() => quitar(c)}
                        className="h-8 px-2.5 rounded-md text-xs font-semibold text-muted-foreground hover:bg-muted">Quitar</button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {datos && datos.eventos.length > 0 && (
        <div className="mt-3" data-recorrido="impago-historial">
          <button type="button" onClick={() => setVerHistorial((v) => !v)} aria-expanded={verHistorial}
            className="text-xs font-semibold text-primary inline-flex items-center gap-1 hover:underline">
            <ClockCounterClockwise size={13} /> {verHistorial ? 'Ocultar el historial' : `Ver el historial (${datos.eventos.length})`}
          </button>
          {verHistorial && (
            <ol className="mt-2 space-y-1.5 text-xs" data-testid="historial-impago">
              {datos.eventos.map((e) => (
                <li key={e.id} className="flex gap-2">
                  <span className="text-muted-foreground tabular-nums shrink-0">{formatDate(e.created_at)}</span>
                  <span className="min-w-0">
                    <strong>{TEXTO_EVENTO[e.tipo] || e.tipo}</strong>
                    {e.detalle ? ` · ${e.detalle}` : ''}{e.por ? ` · ${e.por}` : ''}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      <ConfirmDialog open={!!suspendiendo} tone="destructive" loading={guardando}
        title="Suspender el acceso al campus"
        message={suspendiendo ? `Se suspende su cuenta de Moodle por la cuota ${suspendiendo.numero} (${formatCurrency(suspendiendo.importe)}). No se le da de baja ni se borra nada. Se avisa al alumno, a su comercial y a administración.` : ''}
        confirmLabel="Suspender ahora" onConfirm={suspender} onCancel={() => !guardando && setSuspendiendo(null)} />

      {acordando && (
        <AcuerdoDialog cuota={acordando} hoy={hoy} guardando={guardando} error={errorDialogo}
          onGuardar={guardarAcuerdo} onCerrar={() => !guardando && setAcordando(null)} />
      )}
    </div>
  );
}
