import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowClockwise, CalendarX, Prohibit, ArrowCounterClockwise, WarningCircle, Clock, EnvelopeSimple, CaretDown } from '@phosphor-icons/react';
import { useProjectContext } from '@/contexts/ProjectContext';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { Button } from '@/shared/components/ui/button';
import CorreoAlumnoDialog from '../components/CorreoAlumnoDialog';
import SuspensionManualAjustes from '../components/SuspensionManualAjustes';
import { formatCurrency, formatDate } from '@/shared/lib/format';
import {
  impagosApi, resumenCompleto, errorDe, type Resumen, type AjusteCampus, type Modo, type CuotaImpago, type Suspension,
} from '../api/impagos.api';

/*
  FINANZAS › IMPAGOS Y SUSPENSIONES (CRM-ISEIE#1028, gemela de CRM#1439, tablero #1394).

  Arriba, cómo va cada campus (apagado, solo avisos o suspender en Moodle), que
  se cambia aquí y no en el .env. Debajo, lo del día: vencen hoy, se suspenden
  mañana, suspendidos por impago, reactivados y lo que se dejó sin suspender
  para que lo mire una persona. Una gestora ve lo suyo.
*/

const MODO_TEXTO: Record<Modo, string> = { apagado: 'Apagado', avisos: 'Solo avisos', suspender: 'Suspender en Moodle' };
const MODO_CORTO: Record<Modo, string> = { apagado: 'apagado', avisos: 'solo avisos', suspender: 'suspende en Moodle' };
const FORMA_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function Seccion({ titulo, icono, n, vacio, ayuda, children, id }: { titulo: string; icono: React.ReactNode; n: number; vacio: string; ayuda: string; children: React.ReactNode; id: string }) {
  // Vacía, una sola línea (pasada 1): pesaba lo mismo que una con gente y había
  // que leer las cinco para saber cuántas personas había. La explicación sigue
  // al pasar el ratón y para el lector de pantalla.
  if (n === 0) {
    return (
      <section className="border-b border-border bg-card" aria-labelledby={id} data-testid={`seccion-${id}`} data-recorrido={id === 'vencen-hoy' ? 'impagos-vencen-hoy' : id === 'suspendidos' ? 'impagos-suspendidos' : id === 'sin-suspender' ? 'impagos-sin-suspender' : undefined} title={ayuda}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-4 lg:px-6 py-2.5">
          <h2 id={id} className="flex shrink-0 items-center gap-2 text-sm font-semibold">{icono} {titulo}</h2>
          <span className="shrink-0 text-xs font-medium tabular-nums text-muted-foreground">0</span>
          <p className="min-w-0 text-sm text-muted-foreground max-sm:basis-full max-sm:pl-6">{vacio}</p>
          <span className="sr-only">{ayuda}</span>
        </div>
      </section>
    );
  }
  return (
    <section className="border-b border-border bg-card" aria-labelledby={id} data-testid={`seccion-${id}`} data-recorrido={id === 'vencen-hoy' ? 'impagos-vencen-hoy' : id === 'suspendidos' ? 'impagos-suspendidos' : id === 'sin-suspender' ? 'impagos-sin-suspender' : undefined}>
      <div className="px-4 lg:px-6 py-3 border-b border-border">
        <h2 id={id} className="font-semibold text-sm flex items-center gap-2">
          {icono} {titulo} <span className="ml-auto text-xs font-medium text-muted-foreground tabular-nums">{n}</span>
        </h2>
        <p className="text-xs text-muted-foreground mt-0.5">{ayuda}</p>
      </div>
      {n === 0 ? <p className="px-4 lg:px-6 py-3 text-sm text-muted-foreground">{vacio}</p> : <ul className="divide-y divide-border">{children}</ul>}
    </section>
  );
}

function FilaCuota({ c, extra }: { c: CuotaImpago; extra?: React.ReactNode }) {
  return (
    <li className="px-4 lg:px-6 py-2.5 text-sm flex flex-wrap items-center gap-x-3 gap-y-1">
      <div className="min-w-0 flex-1">
        <Link to={`/leads/${c.lead_id}`} className="font-semibold text-primary hover:underline">{c.alumno}</Link>
        <span className="text-muted-foreground"> · {c.programa || 'venta'} · {c.campus}</span>
        <p className="text-xs text-muted-foreground">
          Cuota {c.numero} · <span className="tabular-nums">{formatCurrency(c.importe)}</span> · {c.acuerdo_fecha ? `acordada para el ${formatDate(c.acuerdo_fecha)}` : `vence el ${formatDate(c.fecha_vencimiento)}`}
          {c.comercial ? ` · ${c.comercial}` : ''}
        </p>
        {c.impago_omitida_motivo && <p className="text-xs text-warning-soft-foreground mt-0.5">{c.impago_omitida_motivo}</p>}
      </div>
      {extra}
    </li>
  );
}

function FilaSuspension({ s, reactivado }: { s: Suspension; reactivado?: boolean }) {
  return (
    <li className="px-4 lg:px-6 py-2.5 text-sm">
      <Link to={`/leads/${s.lead_id}`} className="font-semibold text-primary hover:underline">{s.alumno}</Link>
      <span className="text-muted-foreground"> · {s.campus}</span>
      <p className="text-xs text-muted-foreground">
        {reactivado
          ? `${s.estado === 'a_mano' ? 'Ya no debe nada, pero su suspensión la tocó una persona: reactívala a mano' : 'Reactivado'} el ${formatDate(s.reactivada_at || '')} · suspendido el ${formatDate(s.suspendida_at)}`
          : `Suspendido el ${formatDate(s.suspendida_at)}${s.numero ? ` · cuota ${s.numero}` : ''}${s.importe ? ` (${formatCurrency(s.importe)})` : ''}${s.cursos && s.cursos > 1 ? ` · sin acceso a sus ${s.cursos} cursos` : ''}${s.comercial ? ` · ${s.comercial}` : ''}`}
      </p>
    </li>
  );
}

/** Los tres momentos, en una línea cada uno (Diego, 09/12: «no se entiende del todo»). */
const PASOS_COMO = [
  { n: 1, titulo: 'Vence una cuota sin pagar', texto: 'Ese día le llega un aviso a su comercial para que hable con el alumno.' },
  { n: 2, titulo: 'Pasan los días de margen', texto: 'Sin pago ni acuerdo, se suspende su cuenta del campus: no puede entrar, pero no se desmatricula ni se borra nada. Ese día le llega un correo al alumno (en «Campus», «Ver el correo»).' },
  { n: 3, titulo: 'Paga o se acuerda otra fecha', texto: 'Vuelve a entrar solo, en menos de una hora. No hay que tocar nada en Moodle.' },
];

function ComoFunciona() {
  return (
    // Plegado: la explicación se lee una vez y, abierta, ocupaba la primera pantalla
    // entera en el móvil. Cerrada, la línea de debajo del título ya dice los tres pasos.
    <section className="border-b border-border bg-card" aria-labelledby="impagos-como-t" data-recorrido="impagos-como" data-testid="impagos-como">
      <details className="group">
      <summary className="flex cursor-pointer list-none items-start gap-2 px-4 lg:px-6 py-3 hover:bg-muted/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 [&::-webkit-details-marker]:hidden">
        <CaretDown size={12} weight="bold" aria-hidden="true" className="mt-1 shrink-0 -rotate-90 text-muted-foreground transition-transform group-open:rotate-0" />
        <span className="min-w-0">
          <h2 id="impagos-como-t" className="font-semibold text-sm">Cómo funciona</h2>
          <span className="block text-xs text-muted-foreground group-open:hidden">
            {PASOS_COMO.map((p) => p.titulo).join(' · ')}
          </span>
        </span>
      </summary>
      <div className="px-4 lg:px-6 pb-4 pt-1">
      <ol className="grid gap-3 sm:grid-cols-3">
        {PASOS_COMO.map((p) => (
          <li key={p.n} className="flex gap-2.5">
            <span className="shrink-0 h-6 w-6 rounded-full bg-primary/10 text-primary text-xs font-semibold flex items-center justify-center" aria-hidden="true">{p.n}</span>
            <div className="min-w-0">
              <p className="text-sm font-semibold">{p.titulo}</p>
              <p className="text-xs text-muted-foreground">{p.texto}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="text-xs text-muted-foreground mt-3 pt-3 border-t border-border">
        ¿El alumno pide más tiempo? En su ficha, en «Pagos y acceso al campus», pulsa «Acordar otra fecha»: hasta ese día no hay aviso ni suspensión.
        Nada de esto pasa en un campus <strong>apagado</strong>; cada campus se enciende aparte, en «Campus».
      </p>
      </div>
      </details>
    </section>
  );
}

/** Qué es cada opción y cada casilla del ajuste. */
function LeyendaAjustes() {
  return (
    <li className="px-4 lg:px-6 py-3 text-xs text-muted-foreground bg-muted/30" data-testid="leyenda-ajustes">
      <details>
      <summary className="cursor-pointer select-none font-medium text-foreground">Qué hace cada ajuste</summary>
      <div className="mt-2">
      <p><strong className="text-foreground">Apagado:</strong> no avisa ni suspende. <strong className="text-foreground">Solo avisos:</strong> avisa a la comercial el día que vence, pero nunca suspende. <strong className="text-foreground">Suspender en Moodle:</strong> avisa y, pasados los días de margen, suspende.</p>
      <p className="mt-1"><strong className="text-foreground">Días hasta suspender:</strong> el margen desde que vence la cuota. <strong className="text-foreground">Máximo al día:</strong> cuántas suspensiones como mucho en un día, por si algo fallara. <strong className="text-foreground">Correo de facturación:</strong> el que sale en el correo que recibe el alumno, para que escriba ahí. <strong className="text-foreground">Ver el correo:</strong> cómo le llega al alumno el día que se le suspende y el día que vuelve a entrar.</p>
      </div>
      </details>
    </li>
  );
}

function AjusteFila({ a, puedeCambiar, onGuardado }: { a: AjusteCampus; puedeCambiar: boolean; onGuardado: (x: AjusteCampus) => void }) {
  const [modo, setModo] = useState<Modo>(a.modo);
  const [diasG, setDiasG] = useState(String(a.dias_gracia));
  const [tope, setTope] = useState(String(a.tope_diario));
  const [correo, setCorreo] = useState(a.correo_facturacion || '');
  const [guardando, setGuardando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [viendoCorreo, setViendoCorreo] = useState(false);
  const base = `aj-${a.project_id}`;
  const nDias = Number(diasG); const nTope = Number(tope);
  const diasMal = !Number.isInteger(nDias) || nDias < 1 || nDias > 30;
  const topeMal = !Number.isInteger(nTope) || nTope < 1 || nTope > 500;
  const correoMal = !!correo.trim() && !FORMA_CORREO.test(correo.trim());
  const cambiado = modo !== a.modo || nDias !== a.dias_gracia || nTope !== a.tope_diario || correo.trim() !== (a.correo_facturacion || '');
  const sinCorreo = modo === 'suspender' && !correo.trim() && !a.correo_sociedad;
  const botonCorreo = (
    <button type="button" onClick={() => setViendoCorreo(true)} data-testid="ver-correo-alumno"
      className="inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-border bg-card px-3 text-sm font-medium hover:bg-muted">
      <EnvelopeSimple size={14} /> Ver el correo
    </button>
  );
  const dialogoCorreo = viendoCorreo && (
    <CorreoAlumnoDialog projectId={a.project_id} campus={a.campus} correo={correoMal ? undefined : correo} onCerrar={() => setViendoCorreo(false)} />
  );

  async function guardar() {
    setGuardando(true);
    try {
      const r = await impagosApi.guardarAjustes(a.project_id, { modo, diasGracia: nDias, topeDiario: nTope, correoFacturacion: correo.trim() });
      if (r.success) {
        onGuardado(r.data as AjusteCampus);
        toast({ title: 'Guardado', description: `${a.campus}: ${MODO_CORTO[modo]}.` });
      }
    } catch (e) {
      toast({ title: 'No se pudo guardar', description: errorDe(e, ''), variant: 'destructive' });
    } finally { setGuardando(false); setConfirmar(false); }
  }

  if (!puedeCambiar) {
    return (
      <li className="px-4 lg:px-6 py-2.5 text-sm flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold">{a.campus}</span>
        <span className="text-muted-foreground flex-1">{MODO_TEXTO[a.modo]}{a.modo !== 'apagado' ? ` · suspende a los ${a.dias_gracia} días` : ''}</span>
        {botonCorreo}
        {dialogoCorreo}
      </li>
    );
  }

  return (
    <li className="px-4 lg:px-6 py-3 text-sm" data-testid="ajuste-campus">
      <form className="flex flex-wrap items-end gap-x-2 gap-y-3" onSubmit={(e) => { e.preventDefault(); if (modo === 'suspender' && a.modo !== 'suspender') setConfirmar(true); else guardar(); }}>
        <div className="w-full sm:w-32 2xl:w-52">
          <p className="font-semibold">{a.campus}</p>
          <p className="text-xs text-muted-foreground">
            {a.modo === 'suspender' && a.desde ? `Suspende desde el ${formatDate(a.desde)}` : MODO_TEXTO[a.modo]}
            {a.cambiado_por ? ` · ${a.cambiado_por}` : ''}
          </p>
        </div>
        <div>
          <label htmlFor={`${base}-m`} className="block text-xs text-muted-foreground mb-0.5">Qué hace</label>
          <select id={`${base}-m`} value={modo} onChange={(e) => setModo(e.target.value as Modo)}
            className="h-8 rounded-md border border-border bg-card px-2 text-sm">
            {(Object.keys(MODO_TEXTO) as Modo[]).map((m) => <option key={m} value={m}>{MODO_TEXTO[m]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`${base}-d`} className="block text-xs text-muted-foreground mb-0.5">Días hasta suspender</label>
          <input id={`${base}-d`} inputMode="numeric" value={diasG} onChange={(e) => setDiasG(e.target.value)} aria-invalid={diasMal || undefined}
            className="h-8 w-20 rounded-md border border-border bg-card px-2 text-sm tabular-nums" />
        </div>
        <div>
          <label htmlFor={`${base}-t`} className="block text-xs text-muted-foreground mb-0.5">Máximo al día</label>
          <input id={`${base}-t`} inputMode="numeric" value={tope} onChange={(e) => setTope(e.target.value)} aria-invalid={topeMal || undefined}
            className="h-8 w-20 rounded-md border border-border bg-card px-2 text-sm tabular-nums" />
        </div>
        <div className="flex-1 min-w-[12rem] sm:min-w-[10rem]">
          <label htmlFor={`${base}-c`} className="block text-xs text-muted-foreground mb-0.5">Correo de facturación</label>
          <input id={`${base}-c`} type="email" value={correo} onChange={(e) => setCorreo(e.target.value)} aria-invalid={correoMal || undefined}
            placeholder={a.correo_sociedad || 'facturacion@…'}
            title={a.correo_sociedad ? `Lo ve el alumno. Vacío, sale el de la sociedad: ${a.correo_sociedad}` : 'Lo ve el alumno en el correo que recibe'}
            className="h-8 w-full rounded-md border border-border bg-card px-2 text-sm" />
        </div>
        <button type="submit" disabled={!cambiado || diasMal || topeMal || correoMal || guardando}
          className="h-8 rounded-[7px] border border-primary bg-primary px-3 text-sm font-medium text-primary-foreground disabled:border-border disabled:bg-card disabled:text-muted-foreground">
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
        {botonCorreo}
      </form>
      {dialogoCorreo}
      {(diasMal || topeMal || correoMal) && (
        <p role="alert" className="text-xs text-destructive font-medium mt-1">
          {diasMal ? 'Los días, de 1 a 30. ' : ''}{topeMal ? 'El máximo al día, de 1 a 500. ' : ''}{correoMal ? 'Ese correo no es válido.' : ''}
        </p>
      )}
      {modo === 'suspender' && !a.con_moodle && (
        <p className="text-xs text-warning-soft-foreground mt-1">Este campus no tiene Moodle conectado en Integraciones: avisará, pero no podrá suspender.</p>
      )}
      {sinCorreo && <p className="text-xs text-warning-soft-foreground mt-1">Sin correo de facturación, al alumno no le llega el correo de la suspensión.</p>}
      <ConfirmDialog open={confirmar} tone="warning" loading={guardando}
        title={`¿Suspender en Moodle en ${a.campus}?`}
        message={`Desde hoy, a los ${nDias} días de vencer una cuota sin pago ni acuerdo, el CRM suspenderá la cuenta del alumno en el campus (no se desmatricula ni se borra nada) y se reactivará sola al pagar. Las cuotas que vencieron antes de hoy no cuentan. Si Make también suspende en este campus, apágalo allí.`}
        confirmLabel="Encender" onConfirm={guardar} onCancel={() => setConfirmar(false)} />
    </li>
  );
}

export default function ImpagosPage() {
  const { activeProject } = useProjectContext() as { activeProject: { id?: number | null } | null };
  const { can } = usePermission();
  const pid = activeProject?.id || null;
  const [datos, setDatos] = useState<Resumen | null>(null);
  const [ajustes, setAjustes] = useState<AjusteCampus[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verAjustes, setVerAjustes] = useState(false);

  const cargar = useCallback(async () => {
    setError(null);
    try {
      const [r, a] = await Promise.all([impagosApi.resumen(pid), impagosApi.ajustes()]);
      if (r?.success) setDatos(resumenCompleto(r.data as Partial<Resumen>));
      else setError((r as { error?: string } | undefined)?.error || 'No se pudo cargar');
      if (a?.success && Array.isArray(a.data)) setAjustes(a.data as AjusteCampus[]);
    } catch (e) { setError(errorDe(e, 'No se pudo cargar')); }
  }, [pid]);
  useEffect(() => { cargar(); }, [cargar]);

  async function revisar(c: CuotaImpago) {
    try {
      const r = await impagosApi.revisar(c.cuota_id);
      if (r.success) {
        setDatos((d) => d && { ...d, sinSuspender: d.sinSuspender.filter((x) => x.cuota_id !== c.cuota_id) });
        toast({ title: 'Se vuelve a revisar', description: `${c.alumno}: en la siguiente vuelta (cada hora).` });
      }
    } catch (e) {
      toast({ title: 'No se pudo', description: errorDe(e, ''), variant: 'destructive' });
    }
  }

  const encendidos = (ajustes || []).filter((a) => a.modo !== 'apagado');
  const puedeAjustar = can('impagos.ajustes');

  return (
    <Pantalla recorrido="impagos">
      {/* La cabecera de siempre, arriba en la barra, como en Por cobrar (pasada 1):
          antes era un segundo título dentro del contenido y la página saltaba
          al cambiar de pestaña. */}
      <PageHeader
        title="Impagos y suspensiones"
        subtitle="Las cuotas sin pagar de tus campus: a quién se avisa, a quién se suspende el acceso y a quién se le devuelve."
        actions={(
          <>
            <VerRecorrido id="impagos" />
            <Button type="button" variant="outline" size="sm" onClick={cargar}>
              <ArrowClockwise size={14} /> Recargar
            </Button>
          </>
        )}
      />

      <ComoFunciona />

      <SuspensionManualAjustes />
      {ajustes && (
        <section className="border-b border-border bg-card" aria-labelledby="impagos-ajustes" data-recorrido="impagos-campus">
          <div className="px-4 lg:px-6 py-3 flex flex-wrap items-center gap-2">
            <h2 id="impagos-ajustes" className="font-semibold text-sm flex items-center gap-2">Campus</h2>
            {/* Con todo apagado, esto explica la pantalla entera: se lee, no va en gris (pasada 1). */}
            {encendidos.length ? (
              <span className="text-xs text-muted-foreground">
                {encendidos.map((a) => `${a.campus}: ${MODO_CORTO[a.modo]}`).join(' · ')}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground">
                <span className="h-2 w-2 shrink-0 rounded-full bg-warning" aria-hidden="true" />
                Ningún campus encendido: no se avisa ni se suspende a nadie.
              </span>
            )}
            <button type="button" onClick={() => setVerAjustes((v) => !v)} aria-expanded={verAjustes}
              className="ml-auto text-xs font-semibold text-primary hover:underline">
              {verAjustes ? 'Ocultar' : puedeAjustar ? 'Cambiar' : 'Ver cada campus'}
            </button>
          </div>
          {verAjustes && (
            <ul className="divide-y divide-border border-t border-border">
              <LeyendaAjustes />
              {ajustes.map((a) => (
                <AjusteFila key={`${a.project_id}-${a.updated_at || ''}`} a={a} puedeCambiar={puedeAjustar}
                  onGuardado={(x) => setAjustes((l) => (l || []).map((y) => (y.project_id === x.project_id ? x : y)))} />
              ))}
            </ul>
          )}
        </section>
      )}

      {error && (
        <div role="alert" className="border-b border-border bg-destructive-soft text-destructive-soft-foreground px-4 py-2.5 lg:px-6 text-sm flex flex-wrap items-center gap-2">
          <span>{error}</span>
          <button type="button" onClick={cargar} className="underline font-semibold">Reintentar</button>
        </div>
      )}
      {!datos && !error && <div className="h-40 bg-muted/40 animate-pulse" aria-busy="true" aria-label="Cargando los impagos" />}

      {datos && (
        // Pasada 1: primero las listas con gente; las vacías, después y en una
        // línea. Así se ve de un vistazo cuántas personas hay sin leer las cinco.
        // `sort` es estable: entre las que tienen gente, el orden de siempre.
        <div className="grid grid-cols-1 items-start lg:grid-cols-2 lg:[&>*:nth-child(even)]:border-l">
          {[
            { n: datos.vencenHoy.length, nodo: (
              <Seccion key="vencen-hoy" id="vencen-hoy" titulo="Vencen hoy sin pagar" icono={<Clock size={16} className="text-muted-foreground" />} n={datos.vencenHoy.length}
                vacio="Hoy no vence ninguna cuota sin pagar."
                ayuda="Cuotas que vencen hoy y no están pagadas. Su comercial ya tiene el aviso.">
                {datos.vencenHoy.map((c) => <FilaCuota key={c.cuota_id} c={c} />)}
              </Seccion>
            ) },
            { n: datos.mananaSuspende.length, nodo: (
              // El único icono en rojo, y solo si hay alguien: es lo que hay que hacer hoy.
              <Seccion key="manana" id="manana" titulo="Se suspenden mañana" icono={<CalendarX size={16} className={datos.mananaSuspende.length ? 'text-destructive' : 'text-muted-foreground'} />} n={datos.mananaSuspende.length}
                vacio="Mañana no se suspende a nadie."
                ayuda="Se acaba el margen: si hoy no pagan ni se acuerda otra fecha, mañana se quedan sin acceso. Llama hoy.">
                {datos.mananaSuspende.map((c) => (
                  <FilaCuota key={c.cuota_id} c={c}
                    extra={c.modo !== 'suspender' ? <span className="text-xs text-muted-foreground">{c.modo === 'avisos' ? 'Solo aviso' : 'Campus apagado'}</span> : null} />
                ))}
              </Seccion>
            ) },
            { n: datos.suspendidos.length, nodo: (
              <Seccion key="suspendidos" id="suspendidos" titulo="Suspendidos por impago" icono={<Prohibit size={16} className="text-muted-foreground" />} n={datos.suspendidos.length}
                vacio="Nadie está suspendido por impago."
                ayuda="Sin acceso al campus por impago. Vuelven a entrar solos al pagar.">
                {datos.suspendidos.map((s) => <FilaSuspension key={s.id} s={s} />)}
              </Seccion>
            ) },
            { n: datos.reactivados.length, nodo: (
              <Seccion key="reactivados" id="reactivados" titulo="Reactivados (30 días)" icono={<ArrowCounterClockwise size={16} className="text-muted-foreground" />} n={datos.reactivados.length}
                vacio="Nadie reactivado en los últimos 30 días."
                ayuda="Pagaron (o se acordó otra fecha) y ya vuelven a entrar al campus.">
                {datos.reactivados.map((s) => <FilaSuspension key={s.id} s={s} reactivado />)}
              </Seccion>
            ) },
            { n: datos.sinSuspender.length, nodo: (
              <div key="sin-suspender" className="lg:col-span-2">
                <Seccion id="sin-suspender" titulo="Sin suspender: míralo tú" icono={<WarningCircle size={16} className="text-muted-foreground" />} n={datos.sinSuspender.length}
                  vacio="Nada pendiente de revisar."
                  ayuda="El CRM no los suspendió porque algo no cuadra (un pago de Stripe sin asociar que puede ser suyo, un error del campus, el máximo del día…). Míralo; si está bien, «Volver a revisar».">
                  {datos.sinSuspender.map((c) => (
                    <FilaCuota key={c.cuota_id} c={c}
                      extra={can('impagos.gestionar') ? (
                        <button type="button" onClick={() => revisar(c)}
                          className="h-8 px-2.5 rounded-md border border-border text-xs font-semibold hover:bg-muted">Volver a revisar</button>
                      ) : null} />
                  ))}
                </Seccion>
              </div>
            ) },
          ].sort((a, b) => Number(a.n === 0) - Number(b.n === 0)).map((s) => s.nodo)}
        </div>
      )}
    </Pantalla>
  );
}
