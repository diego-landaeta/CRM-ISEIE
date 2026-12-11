import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowClockwise, EnvelopeSimple, LinkSimple, MagnifyingGlass } from '@phosphor-icons/react';
import { useProjectContext } from '@/contexts/ProjectContext';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import MenuAcciones, { OpcionMenu } from '@/shared/components/ui/MenuAcciones';
import { useAuth } from '@/contexts/AuthContext';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Button } from '@/shared/components/ui/button';
import { Badge } from '@/shared/components/ui/badge';
import Chip from '@/shared/components/ui/Chip';
import Iniciales from '@/shared/components/ui/Iniciales';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { filaCsv } from '@/shared/lib/csv';
import CorreoAlumnoDialog from '../components/CorreoAlumnoDialog';
import { cn } from '@/shared/lib/utils';
import { formatCurrency, formatCurrencyShort, formatDate } from '@/shared/lib/format';
import {
  impagosApi, resumenCompleto, errorDe, type Resumen, type AjusteCampus, type Modo, type CuotaImpago, type Suspension,
} from '../api/impagos.api';

/*
  FINANZAS › COBROS › IMPAGOS (CRM-ISEIE#1028, gemela de CRM#1439; rediseño CRM-ISEIE#1030, gemela de CRM#1441).

  De borde a borde, como las demás listas: las cifras, una fila de filtros (uno
  por cada momento del impago) con el buscador, y una sola tabla con todos. Debajo,
  cómo va cada campus (apagado, solo avisos o suspender en Moodle), que se cambia
  aquí y no en el .env, y cómo funciona. Una gestora ve lo suyo.
*/

const MODO_TEXTO: Record<Modo, string> = { apagado: 'Apagado', avisos: 'Solo avisos', suspender: 'Suspender en Moodle' };
const MODO_CORTO: Record<Modo, string> = { apagado: 'apagado', avisos: 'solo avisos', suspender: 'suspende en Moodle' };
const FORMA_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Los cinco momentos de un impago: cada uno es un filtro de la lista. */
type Lista = 'vencen-hoy' | 'manana' | 'suspendidos' | 'sin-suspender' | 'reactivados';

const LISTAS: Array<{ id: Lista; chip: string; vacio: string; ayuda: string }> = [
  { id: 'vencen-hoy', chip: 'Vencen hoy', vacio: 'Hoy no vence ninguna cuota sin pagar.', ayuda: 'Cuotas que vencen hoy y no están pagadas. Su comercial ya tiene el aviso.' },
  { id: 'manana', chip: 'Se suspenden mañana', vacio: 'Mañana no se suspende a nadie.', ayuda: 'Se acaba el margen: si hoy no pagan ni se acuerda otra fecha, mañana se quedan sin acceso. Llama hoy.' },
  { id: 'suspendidos', chip: 'Suspendidos', vacio: 'Nadie está suspendido por impago.', ayuda: 'Sin acceso al campus por impago. Vuelven a entrar solos al pagar.' },
  { id: 'sin-suspender', chip: 'Sin suspender', vacio: 'Nada pendiente de revisar.', ayuda: 'El CRM no los suspendió porque algo no cuadra (un pago de Stripe sin asociar que puede ser suyo, un error del campus, el máximo del día…). Míralo; si está bien, «Volver a revisar».' },
  { id: 'reactivados', chip: 'Reactivados (30 días)', vacio: 'Nadie reactivado en los últimos 30 días.', ayuda: 'Pagaron (o se acordó otra fecha) y ya vuelven a entrar al campus.' },
];

type Tono = 'destructive' | 'aviso' | 'secondary' | 'exito' | 'default';

/** Una fila de la tabla, venga de una cuota o de una suspensión. */
interface FilaImpago {
  clave: string; lista: Lista; leadId: number; alumno: string; programa: string | null; campus: string;
  comercial: string | null; cuota: number | null; importe: number | null;
  /** Desde cuándo cuenta: el vencimiento, la suspensión o la reactivación. */
  desde: string | null; situacion: string; tono: Tono; nota?: string | null;
  cuotaImpago?: CuotaImpago;
}

const soloDia = (iso: string | null | undefined) => (iso ? String(iso).slice(0, 10) : '');
/** Días entre dos fechas (AAAA-MM-DD), contados con el «hoy» del servidor. */
function diasDesde(iso: string | null, hoy: string) {
  if (!iso || !hoy) return null;
  const d = Math.round((Date.parse(soloDia(hoy)) - Date.parse(soloDia(iso))) / 86400000);
  return Number.isFinite(d) ? d : null;
}
function haceDias(n: number | null) {
  if (n == null) return '—';
  if (n <= 0) return 'hoy';
  return `${n} ${n === 1 ? 'día' : 'días'}`;
}

function deCuota(c: CuotaImpago, lista: Lista): FilaImpago {
  const acordada = c.acuerdo_fecha ? `Acordada para el ${formatDate(c.acuerdo_fecha)}` : null;
  const situacion = lista === 'vencen-hoy' ? (acordada || 'Vence hoy')
    : lista === 'manana' ? (c.modo !== 'suspender' ? (c.modo === 'avisos' ? 'Solo aviso' : 'Campus apagado') : 'Se suspende mañana')
      : 'Míralo tú';
  const tono: Tono = lista === 'vencen-hoy' ? (acordada ? 'default' : 'aviso')
    : lista === 'manana' ? (c.modo !== 'suspender' ? 'secondary' : 'destructive') : 'aviso';
  return {
    clave: `${lista}-${c.cuota_id}`, lista, leadId: c.lead_id, alumno: c.alumno, programa: c.programa, campus: c.campus,
    comercial: c.comercial, cuota: c.numero, importe: c.importe, desde: c.fecha_vencimiento, situacion, tono,
    nota: lista === 'sin-suspender' ? c.impago_omitida_motivo : null, cuotaImpago: c,
  };
}

function deSuspension(s: Suspension, lista: 'suspendidos' | 'reactivados'): FilaImpago {
  const aMano = lista === 'reactivados' && s.estado === 'a_mano';
  return {
    clave: `${lista}-${s.id}`, lista, leadId: s.lead_id, alumno: s.alumno, programa: s.programa || null, campus: s.campus,
    comercial: s.comercial || null, cuota: s.numero ?? null, importe: s.importe ?? null,
    desde: lista === 'reactivados' ? (s.reactivada_at || s.suspendida_at) : s.suspendida_at,
    situacion: lista === 'reactivados'
      ? (aMano ? 'Reactívalo a mano' : 'Reactivado')
      : (s.cursos && s.cursos > 1 ? `Sin acceso a sus ${s.cursos} cursos` : 'Campus suspendido'),
    tono: lista === 'reactivados' ? (aMano ? 'aviso' : 'exito') : 'destructive',
    // Lo que antes decía su línea: cuándo se suspendió y, si ya no debe nada, qué hacer.
    nota: aMano ? 'Ya no debe nada, pero su suspensión la tocó una persona.'
      : lista === 'reactivados' ? `Suspendido el ${formatDate(s.suspendida_at)}` : s.nota || null,
  };
}

const sinTildes = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const suma = (l: Array<{ importe?: number | null }>) => l.reduce((s, x) => s + Number(x.importe || 0), 0);
const personas = (l: Array<{ lead_id: number }>) => {
  const n = new Set(l.map((x) => x.lead_id)).size;
  return `${n} ${n === 1 ? 'persona' : 'personas'}`;
};

/** Los tres momentos, en una línea cada uno (Diego, 09/12: «no se entiende del todo»). */
const PASOS_COMO = [
  { n: 1, titulo: 'Vence una cuota sin pagar', texto: 'Ese día le llega un aviso a su comercial para que hable con el alumno.' },
  { n: 2, titulo: 'Pasan los días de margen', texto: 'Sin pago ni acuerdo, se suspende su cuenta del campus: no puede entrar, pero no se desmatricula ni se borra nada. Ese día le llega un correo al alumno (en «Campus», «Ver el correo»).' },
  { n: 3, titulo: 'Paga o se acuerda otra fecha', texto: 'Vuelve a entrar solo, en menos de una hora. No hay que tocar nada en Moodle.' },
];

function ComoFunciona() {
  return (
    <section className="border-b border-border px-4 py-4 lg:px-6" aria-labelledby="impagos-como-t" data-recorrido="impagos-como" data-testid="impagos-como">
      <h2 id="impagos-como-t" className="font-semibold text-sm mb-3">Cómo funciona</h2>
      <ol className="grid gap-3 sm:grid-cols-3">
        {PASOS_COMO.map((p) => (
          <li key={p.n} className="flex gap-2.5">
            <span className="shrink-0 h-6 w-6 rounded-full bg-primary/10 text-primary text-xs font-bold flex items-center justify-center" aria-hidden="true">{p.n}</span>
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
    </section>
  );
}

/** Qué es cada opción y cada casilla del ajuste. */
function LeyendaAjustes() {
  return (
    <li className="bg-muted/30 px-4 py-3 text-xs text-muted-foreground lg:px-6" data-testid="leyenda-ajustes">
      <p><strong className="text-foreground">Apagado:</strong> no avisa ni suspende. <strong className="text-foreground">Solo avisos:</strong> avisa a la comercial el día que vence, pero nunca suspende. <strong className="text-foreground">Suspender en Moodle:</strong> avisa y, pasados los días de margen, suspende.</p>
      <p className="mt-1"><strong className="text-foreground">Días hasta suspender:</strong> el margen desde que vence la cuota. <strong className="text-foreground">Máximo al día:</strong> cuántas suspensiones como mucho en un día, por si algo fallara. <strong className="text-foreground">Correo de facturación:</strong> el que sale en el correo que recibe el alumno, para que escriba ahí. <strong className="text-foreground">Ver el correo:</strong> cómo le llega al alumno el día que se le suspende y el día que vuelve a entrar.</p>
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
      className="h-8 px-3 rounded-[7px] border border-border text-xs font-semibold hover:bg-muted inline-flex items-center gap-1.5">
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
      <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm lg:px-6">
        <span className="font-semibold">{a.campus}</span>
        <span className="text-muted-foreground flex-1">{MODO_TEXTO[a.modo]}{a.modo !== 'apagado' ? ` · suspende a los ${a.dias_gracia} días` : ''}</span>
        {botonCorreo}
        {dialogoCorreo}
      </li>
    );
  }

  return (
    <li className="px-4 py-3 text-sm lg:px-6" data-testid="ajuste-campus">
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (modo === 'suspender' && a.modo !== 'suspender') setConfirmar(true); else guardar(); }}>
        <div className="min-w-[9rem]">
          <p className="font-semibold">{a.campus}</p>
          <p className="text-xs text-muted-foreground">
            {a.modo === 'suspender' && a.desde ? `Suspende desde el ${formatDate(a.desde)}` : MODO_TEXTO[a.modo]}
            {a.cambiado_por ? ` · ${a.cambiado_por}` : ''}
          </p>
        </div>
        <div>
          <label htmlFor={`${base}-m`} className="block text-xs text-muted-foreground mb-0.5">Qué hace</label>
          <select id={`${base}-m`} value={modo} onChange={(e) => setModo(e.target.value as Modo)}
            className="h-8 rounded-[7px] border border-border bg-card px-2 text-sm">
            {(Object.keys(MODO_TEXTO) as Modo[]).map((m) => <option key={m} value={m}>{MODO_TEXTO[m]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`${base}-d`} className="block text-xs text-muted-foreground mb-0.5">Días hasta suspender</label>
          <input id={`${base}-d`} inputMode="numeric" value={diasG} onChange={(e) => setDiasG(e.target.value)} aria-invalid={diasMal || undefined}
            className="h-8 w-20 rounded-[7px] border border-border bg-card px-2 text-sm tabular-nums" />
        </div>
        <div>
          <label htmlFor={`${base}-t`} className="block text-xs text-muted-foreground mb-0.5">Máximo al día</label>
          <input id={`${base}-t`} inputMode="numeric" value={tope} onChange={(e) => setTope(e.target.value)} aria-invalid={topeMal || undefined}
            className="h-8 w-20 rounded-[7px] border border-border bg-card px-2 text-sm tabular-nums" />
        </div>
        <div className="flex-1 min-w-[14rem]">
          <label htmlFor={`${base}-c`} className="block text-xs text-muted-foreground mb-0.5">Correo de facturación que ve el alumno</label>
          <input id={`${base}-c`} type="email" value={correo} onChange={(e) => setCorreo(e.target.value)} aria-invalid={correoMal || undefined}
            placeholder={a.correo_sociedad ? `${a.correo_sociedad} (el de la sociedad)` : 'facturacion@…'}
            className="h-8 w-full rounded-[7px] border border-border bg-card px-2 text-sm" />
        </div>
        <button type="submit" disabled={!cambiado || diasMal || topeMal || correoMal || guardando}
          className="h-8 px-3 rounded-[7px] bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-50">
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
  const miNombre = (useAuth() as { user?: { nombre?: string } | null }).user?.nombre || null;
  const pid = activeProject?.id || null;
  const [datos, setDatos] = useState<Resumen | null>(null);
  const [ajustes, setAjustes] = useState<AjusteCampus[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verAjustes, setVerAjustes] = useState(false);
  const [lista, setLista] = useState<Lista | ''>('');
  const [busca, setBusca] = useState('');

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
  const puedeGestionar = can('impagos.gestionar');

  // Todas las filas, en el orden de urgencia: lo de hoy, lo de mañana, lo que hay
  // que mirar, los suspendidos y, al final, los reactivados.
  const filas = useMemo<FilaImpago[]>(() => (datos ? [
    ...datos.vencenHoy.map((c) => deCuota(c, 'vencen-hoy')),
    ...datos.mananaSuspende.map((c) => deCuota(c, 'manana')),
    ...datos.sinSuspender.map((c) => deCuota(c, 'sin-suspender')),
    ...datos.suspendidos.map((s) => deSuspension(s, 'suspendidos')),
    ...datos.reactivados.map((s) => deSuspension(s, 'reactivados')),
  ] : []), [datos]);
  const cuenta = (l: Lista) => filas.filter((f) => f.lista === l).length;
  const texto = sinTildes(busca.trim());
  const vistas = filas.filter((f) => (!lista || f.lista === lista) && (!texto || sinTildes(f.alumno || '').includes(texto)));
  const elegida = LISTAS.find((l) => l.id === lista) || null;
  const variosCampus = new Set(filas.map((f) => f.campus)).size > 1;

  function exportar() {
    const cabecera = ['Persona', 'Programa', 'Campus', 'Comercial', 'Cuota', 'Importe', 'Desde', 'Situación', 'Nota'];
    const csv = [filaCsv(cabecera), ...vistas.map((f) => filaCsv([
      f.alumno, f.programa || '', f.campus, f.comercial || '', f.cuota ?? '', f.importe ?? '', soloDia(f.desde), f.situacion, f.nota || '',
    ]))].join('\n');
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = `impagos-${datos?.hoy || 'hoy'}.csv`; a.click();
    URL.revokeObjectURL(url);
  }

  return (
    /* De borde a borde (rediseño #1441): se deshace el relleno del contenido y el
       margen de debajo de las pestañas, como en Prospectos. */
    <div className="-mx-4 -mt-4 lg:-mx-6 lg:-mt-6 [&_[data-recorrido]]:scroll-mt-40" data-recorrido="impagos">
      <PageHeader
        title="Cobros"
        subtitle="Impagos y suspensiones: las cuotas sin pagar de tus campus, a quién se avisa, a quién se suspende el acceso y a quién se le devuelve."
        actions={(
          <>
            {/* Recargar y el recorrido, en el «⋮»: a la vista, Exportar y crear un link. */}
            <MenuAcciones etiqueta="Más acciones de Impagos">
              <OpcionMenu icono={<ArrowClockwise size={16} />} onClick={cargar}>Recargar</OpcionMenu>
              <VerRecorrido id="impagos" comoOpcion />
            </MenuAcciones>
            <Button variant="ghost" onClick={exportar} disabled={!vistas.length}>Exportar</Button>
            {can('links_pago.crear') && (
              <Button asChild>
                <Link to="/links-pago"><LinkSimple size={16} aria-hidden /> Nuevo link de pago</Link>
              </Button>
            )}
          </>
        )}
      />

      {datos && (
        <FranjaCifras etiqueta="Los impagos de hoy">
          <CifraFranja titulo="Vencen hoy" cifra={formatCurrencyShort(suma(datos.vencenHoy))} detalle={personas(datos.vencenHoy)}
            ayuda="Lo que vence hoy sin pagar." />
          <CifraFranja titulo="Se suspenden mañana" cifra={formatCurrencyShort(suma(datos.mananaSuspende))} detalle={personas(datos.mananaSuspende)}
            ayuda="Lo que se suspende mañana si hoy no pagan ni se acuerda otra fecha." />
          <CifraFranja titulo="Reactivados (30 días)" cifra={formatCurrencyShort(suma(datos.reactivados))} detalle={personas(datos.reactivados)}
            ayuda="Quien pagó o acordó otra fecha en los últimos 30 días y ya vuelve a entrar al campus." />
        </FranjaCifras>
      )}

      {/* Un filtro por momento, con su cuenta; a la derecha, el buscador. */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 lg:px-6">
        <Chip activo={!lista} aria-pressed={!lista} onClick={() => setLista('')}>Todos</Chip>
        {LISTAS.map((l) => (
          <Chip key={l.id} activo={lista === l.id} aria-pressed={lista === l.id} onClick={() => setLista(l.id)}
            // Escritos tal cual: la prueba de los recorridos los busca en el código.
            data-recorrido={({ 'vencen-hoy': 'impagos-vencen-hoy', suspendidos: 'impagos-suspendidos', 'sin-suspender': 'impagos-sin-suspender' } as Record<string, string>)[l.id]}
            title={l.ayuda}>
            {l.chip} · {cuenta(l.id)}
          </Chip>
        ))}
        <label className="relative ml-auto w-full sm:w-60">
          <span className="sr-only">Buscar persona</span>
          <MagnifyingGlass size={16} aria-hidden className="pointer-events-none absolute left-[9px] top-1/2 -translate-y-1/2 text-tenue" />
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar persona"
            className="h-8 w-full rounded-[7px] border border-border bg-card pl-8 pr-2.5 text-[13px] placeholder:text-tenue focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40" />
        </label>
      </div>

      {error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 border-b border-border bg-destructive-soft px-4 py-2 text-[13px] text-destructive-soft-foreground lg:px-6">
          <span>{error}</span>
          <button type="button" onClick={cargar} className="font-semibold underline">Reintentar</button>
        </div>
      )}
      {!datos && !error && <div className="h-40 animate-pulse bg-muted/40" aria-busy="true" aria-label="Cargando los impagos" />}

      {datos && (
        <div data-testid={elegida ? `seccion-${elegida.id}` : 'seccion-todos'}>
          {/* Qué es la lista elegida: la explicación que antes llevaba cada bloque. */}
          {elegida && <p className="border-b border-border/60 px-4 py-2 text-[13px] text-muted-foreground lg:px-6">{elegida.ayuda}</p>}
          {vistas.length === 0 ? (
            <p className="px-4 py-8 text-center text-[13px] text-muted-foreground lg:px-6">
              {texto ? 'Nadie con ese nombre.' : elegida ? elegida.vacio : 'No hay impagos que mirar.'}
            </p>
          ) : (
            <Tabla>
              <thead>
                <tr>
                  <Th>Persona</Th>
                  <Th>Programa</Th>
                  <Th>Vencido</Th>
                  <Th numero>Importe</Th>
                  <Th>Desde hace</Th>
                  <Th>Situación</Th>
                  <Th><span className="sr-only">Acciones</span></Th>
                </tr>
              </thead>
              <tbody>
                {vistas.map((f) => {
                  const dias = diasDesde(f.desde, datos.hoy);
                  return (
                    <Fila key={f.clave} data-lista={f.lista}>
                      <Td>
                        <span className="flex items-center gap-[9px] font-medium">
                          <Iniciales nombre={f.alumno} tamano="xs" neutro />
                          {f.alumno}
                        </span>
                      </Td>
                      <Td className="text-muted-foreground">
                        {f.programa || 'venta'}
                        {/* El campus y la comercial, en tenue, solo si dicen algo: con un solo
                            campus en la lista, o siendo tú la comercial, sobran. */}
                        {(variosCampus || (f.comercial && f.comercial !== miNombre)) && (
                          <span className="text-tenue">
                            {variosCampus ? ` · ${f.campus}` : ''}{f.comercial && f.comercial !== miNombre ? ` · ${f.comercial}` : ''}
                          </span>
                        )}
                      </Td>
                      <Td className="text-muted-foreground">{f.cuota != null ? `Cuota ${f.cuota}` : '—'}</Td>
                      <Td numero className="font-medium">{f.importe != null ? formatCurrency(f.importe) : '—'}</Td>
                      <Td className={cn('tabular-nums', (dias ?? 0) < 7 && 'text-muted-foreground')}
                        title={f.desde ? formatDate(f.desde) : undefined}>{haceDias(dias)}</Td>
                      <Td>
                        <span className="flex items-center gap-2">
                          <Badge variant={f.tono}>{f.situacion}</Badge>
                          {f.nota && <span className="max-w-[16rem] truncate text-xs text-tenue" title={f.nota}>{f.nota}</span>}
                        </span>
                      </Td>
                      <Td className="pr-5 text-right">
                        {f.lista === 'sin-suspender' && puedeGestionar && f.cuotaImpago ? (
                          <Button size="sm" variant="outline" onClick={() => revisar(f.cuotaImpago!)}>Volver a revisar</Button>
                        ) : (
                          <Button size="sm" variant="outline" asChild>
                            <Link to={`/leads/${f.leadId}`} aria-label={`Ver la ficha de ${f.alumno}`}>Ver</Link>
                          </Button>
                        )}
                      </Td>
                    </Fila>
                  );
                })}
              </tbody>
            </Tabla>
          )}
        </div>
      )}

      {ajustes && (
        <section className="border-b border-border" aria-labelledby="impagos-ajustes" data-recorrido="impagos-campus">
          <div className="flex flex-wrap items-center gap-2 px-4 pb-1.5 pt-5 lg:px-6">
            <h2 id="impagos-ajustes" className="text-sm font-semibold">Campus</h2>
            <span className="text-[13px] text-muted-foreground">
              {encendidos.length
                ? encendidos.map((a) => `${a.campus}: ${MODO_CORTO[a.modo]}`).join(' · ')
                : 'Ningún campus encendido: no se avisa ni se suspende a nadie.'}
            </span>
            <Button size="sm" variant="outline" className="ml-auto" onClick={() => setVerAjustes((v) => !v)} aria-expanded={verAjustes}>
              {verAjustes ? 'Ocultar' : puedeAjustar ? 'Cambiar' : 'Ver cada campus'}
            </Button>
          </div>
          {verAjustes && (
            <ul className="mt-2 divide-y divide-border/60 border-t border-border/60">
              <LeyendaAjustes />
              {ajustes.map((a) => (
                <AjusteFila key={`${a.project_id}-${a.updated_at || ''}`} a={a} puedeCambiar={puedeAjustar}
                  onGuardado={(x) => setAjustes((l) => (l || []).map((y) => (y.project_id === x.project_id ? x : y)))} />
              ))}
            </ul>
          )}
          {!verAjustes && <div className="pb-3" />}
        </section>
      )}

      <ComoFunciona />
    </div>
  );
}
