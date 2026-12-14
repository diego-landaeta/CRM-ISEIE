import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { WarningCircle, Clock, ArrowSquareOut, ArrowsClockwise, Buildings, GraduationCap, CurrencyEur, EnvelopeSimple, CheckCircle, NotePencil } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { useProjectContext } from '@/contexts/ProjectContext';
import PageHeader from '@/shared/components/ui/PageHeader';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { toast } from '@/shared/hooks/useToast';
import { ponerAmbito } from '@/shared/lib/ambitoInforme';
import { MOTIVOS_DISPUTA, ESTADOS_DISPUTA } from '@/shared/lib/disputasStripe';
import usePermission from '@/shared/hooks/usePermission';
import DisputaGestionDialog from '../components/DisputaGestionDialog';
import DisputasAvisosDialog from '../components/DisputasAvisosDialog';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';

/*
  DISPUTAS DE STRIPE (#396).

  Las disputas abiertas de todas las cuentas de Stripe de los campus de quien
  mira, por EMPRESA o por CAMPUS, con lo que vence pronto arriba. Solo lectura:
  la respuesta se da en Stripe, por eso cada fila lleva su enlace.

  El servidor recorta: un admin ve solo sus campus; super admin, todos. La
  pantalla no decide nada de eso.

  CRM#1437 (Carlos, 07/12): filtros por empresa, campus y fechas; arriba
  abiertas, importe en juego y las que vencen en 3 días; quién la lleva, notas
  y «respondida» en cada una; a quién más avisa (dirección); y una cuenta
  desconectada o que falla se dice como error, nunca como «0 disputas».
*/

interface Disputa {
  id: number;
  dispute_id: string;
  project_id: number;
  proyecto: string;
  empresa_id: number | null;
  empresa: string | null;
  amount: number | string;
  currency: string;
  reason: string | null;
  status: string;
  evidence_due_by: string | null;
  stripe_created_at: string;
  customer_name: string | null;
  customer_email: string | null;
  stripe_payment_id: number | null;
  pago_importe: number | string | null;
  conversion_id: number | null;
  lead_id: number | null;
  formacion: string | null;
  stripe_url: string;
  responsable: string | null;
  respondida_at: string | null;
  notas: number;
}
interface Cuenta {
  project_id: number;
  proyecto: string;
  empresa_id: number | null;
  empresa: string | null;
  conectada: boolean;
  disputes_synced_at: string | null;
  disputes_last_error: string | null;
  tiene_webhook: boolean;
  problema: { tipo: string; texto: string } | null;
}
interface Grupo {
  abiertas: number;
  vencenPronto: number;
  importes: Record<string, number>;
  empresa_id?: number | null;
  empresa?: string;
  project_id?: number;
  proyecto?: string;
}
interface Respuesta {
  disputas: Disputa[];
  resumen: { dias: number; total: Grupo; porEmpresa: Grupo[]; porProyecto: Grupo[]; vencenPronto: Disputa[] };
  sondeo: Cuenta[];
}

const MOTIVOS = MOTIVOS_DISPUTA;
const ESTADOS = ESTADOS_DISPUTA;

const dinero = (n: number | string, moneda: string) => {
  try { return Number(n).toLocaleString('es-ES', { style: 'currency', currency: moneda || 'EUR' }); } catch { return `${n} ${moneda}`; }
};
const importes = (m: Record<string, number>) => Object.entries(m).map(([c, v]) => dinero(v, c)).join(' · ') || '—';
const fecha = (f: string | null) => (f ? new Date(f).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const diasHasta = (f: string | null) => (f ? Math.ceil((new Date(f).getTime() - Date.now()) / 86400000) : null);

function Plazo({ f }: { f: string | null }) {
  const d = diasHasta(f);
  if (d == null) return <span className="text-muted-foreground">—</span>;
  const urgente = d <= 3;
  return (
    <span className={urgente ? 'font-semibold text-destructive' : ''}>
      {fecha(f)}
      <span className="block text-[12px] text-muted-foreground font-normal">
        {d < 0 ? 'vencida' : d === 0 ? 'vence hoy' : `quedan ${d} día${d === 1 ? '' : 's'}`}
      </span>
    </span>
  );
}

/** Los importes por moneda de las que se ven: lo que está en juego. */
const enJuego = (m: Record<string, number>) => (Object.keys(m).length ? importes(m) : '0 €');

/**
 * La consulta de la lista: el ámbito de arriba (empresa o campus elegidos en
 * el selector general) y, encima, los filtros propios de la pantalla. El
 * servidor recorta igual a lo de quien mira.
 */
export function consultaDeDisputas(base: URLSearchParams, f: { empresa: string; campus: string; desde: string; hasta: string }) {
  const qs = new URLSearchParams(base);
  if (f.campus) { qs.delete('issuerId'); qs.set('projectId', f.campus); }
  else if (f.empresa) { qs.delete('projectId'); qs.set('issuerId', f.empresa); }
  if (f.desde) qs.set('desde', f.desde);
  if (f.hasta) qs.set('hasta', f.hasta);
  return qs;
}

export default function DisputasStripePage() {
  const { activeProject, activeIssuerId } = useProjectContext() as {
    activeProject: { id?: number | null; nombre?: string } | null;
    activeIssuerId: number | null;
  };
  const { can } = usePermission();
  const [empresa, setEmpresa] = useState('');
  const [campus, setCampus] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  // Las opciones de los filtros: las cuentas de la última carga sin filtro propio.
  const [cuentas, setCuentas] = useState<Cuenta[]>([]);
  const [gestionando, setGestionando] = useState<Disputa | null>(null);
  const [verAvisos, setVerAvisos] = useState(false);
  const pidGeneral = activeProject?.id;
  // «Traer ahora» va a un campus: el del filtro, o el elegido arriba.
  const pid = campus ? Number(campus) : pidGeneral;
  const unCampus = Boolean(pid && pid > 0);

  const [vista, setVista] = useState<'empresa' | 'proyecto'>('empresa');
  const [estado, setEstado] = useState<'abiertas' | 'cerradas' | 'todas'>('abiertas');
  // Carlos (CRM#1437): «las que vencen en 3 días».
  const [dias, setDias] = useState(3);
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [trayendo, setTrayendo] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true); setError(null);
    try {
      const base = ponerAmbito(new URLSearchParams({ estado, dias: String(dias) }), { activeIssuerId, activeProject });
      const qs = consultaDeDisputas(base, { empresa, campus, desde, hasta });
      const r = await client.get<Respuesta>(`/stripe-payments/disputas?${qs}`);
      if (r.success) {
        setDatos(r.data as Respuesta);
        if (!empresa && !campus) setCuentas((r.data as Respuesta).sondeo || []);
      } else setError((r as { error?: string }).error || 'No se pudieron cargar las disputas');
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string; status?: number };
      // Un 500 o la red caída no enseñan su mensaje técnico; un 4xx sí dice qué pasa (filtro, permiso…).
      const s = err?.status;
      setError(s && s >= 400 && s < 500 && err?.data?.error ? err.data.error : 'El servidor no ha respondido.');
    } finally { setCargando(false); }
  }, [estado, dias, activeIssuerId, activeProject, empresa, campus, desde, hasta]);

  // Si cambia el selector general, los filtros propios de empresa y campus ya no valen.
  useEffect(() => { setEmpresa(''); setCampus(''); }, [activeIssuerId, activeProject]);

  useEffect(() => { cargar(); }, [cargar]);

  async function traerAhora() {
    if (!unCampus) return;
    setTrayendo(true);
    try {
      const r = await client.post<{ vistas: number; nuevas: number }>('/stripe-payments/disputas/sincronizar', { projectId: pid });
      if (r.success) {
        toast({ title: 'Disputas al día', description: `${r.data?.vistas ?? 0} vistas en Stripe, ${r.data?.nuevas ?? 0} nuevas` });
        await cargar();
      } else {
        toast({ title: 'No se pudieron traer', description: (r as { error?: string }).error || '', variant: 'destructive' });
      }
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'No se pudieron traer', description: err?.data?.error || err?.message || 'Error de red', variant: 'destructive' });
    } finally { setTrayendo(false); }
  }

  // Las filas, agrupadas por lo que se haya elegido.
  const grupos = useMemo(() => {
    const m = new Map<string, { clave: string; nombre: string; filas: Disputa[] }>();
    for (const d of datos?.disputas || []) {
      const clave = vista === 'empresa' ? String(d.empresa_id ?? 'sin') : String(d.project_id);
      const nombre = vista === 'empresa' ? (d.empresa || 'Sin empresa') : d.proyecto;
      if (!m.has(clave)) m.set(clave, { clave, nombre, filas: [] });
      m.get(clave)!.filas.push(d);
    }
    return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }, [datos, vista]);

  const resumen = datos?.resumen;
  const resumenGrupos = (vista === 'empresa' ? resumen?.porEmpresa : resumen?.porProyecto) || [];
  // Las cuentas que no se han podido leer: sus disputas pueden faltar (CRM#1437).
  const conProblema = (datos?.sondeo || []).filter((s) => s.problema);
  // Si no se ha podido leer ninguna cuenta, las cifras no son «0»: no se saben.
  const nadaLeido = Boolean(datos?.sondeo?.length) && conProblema.length === datos!.sondeo.length;
  const empresas = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of cuentas) if (c.empresa_id != null) m.set(String(c.empresa_id), c.empresa || 'Sin empresa');
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'));
  }, [cuentas]);
  const campusOpciones = cuentas.filter((c) => !empresa || String(c.empresa_id) === empresa);
  const hayFiltro = Boolean(empresa || campus || desde || hasta);
  const fechasAlReves = Boolean(desde && hasta && desde > hasta);

  return (
    <Pantalla>
      <PageHeader
        title="Disputas de Stripe"
        subtitle="Las abiertas de cada cuenta de Stripe, por empresa y por campus. Se responden en Stripe."
        actions={(
          <div className="flex flex-wrap gap-2">
          {/* El recorrido de la pantalla (18/11). */}
          <VerRecorrido id="disputas-stripe" listo={!cargando} />
          <button type="button" onClick={() => setVerAvisos(true)} data-recorrido="disputas-avisos"
            className="inline-flex items-center gap-1.5 border border-border bg-card hover:bg-muted focus:outline-none focus:ring-2 focus:ring-primary/40 justify-center h-8 px-3 rounded-[7px] text-[13px] font-medium">
            <EnvelopeSimple size={14} weight="bold" /> A quién avisa
          </button>
          {unCampus && (
          <button type="button" onClick={traerAhora} disabled={trayendo} data-recorrido="disputas-traer"
            className="inline-flex items-center gap-1.5 border border-border bg-card hover:bg-muted disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-primary/40 justify-center h-8 px-3 rounded-[7px] text-[13px] font-medium">
            <ArrowsClockwise size={14} weight="bold" className={trayendo ? 'animate-spin' : ''} />
            {trayendo ? 'Trayendo…' : 'Traer ahora'}
          </button>
          )}
          </div>
        )}
      />

      {/* Arriba, lo que hay que mirar: cuántas, cuánto y cuáles vencen. */}
      {resumen && (
        <div data-recorrido="disputas-cifras">
          <FranjaCifras etiqueta="Las disputas">
          <CifraFranja titulo="Disputas abiertas" cifra={nadaLeido ? '—' : resumen.total.abiertas}
            detalle={conProblema.length ? <span className="text-destructive">{`Falta${conProblema.length === 1 ? "" : "n"} ${conProblema.length} cuenta${conProblema.length === 1 ? "" : "s"}`}</span> : null} />
          <CifraFranja titulo="Importe en juego" cifra={nadaLeido ? '—' : enJuego(resumen.total.importes)} detalle={resumen.total.abiertas ? 'Lo retiene Stripe' : null} />
          <CifraFranja titulo={`Vencen en ${resumen.dias} días o menos`}
            cifra={<span className={!nadaLeido && resumen.vencenPronto.length ? 'text-destructive' : undefined}>{nadaLeido ? '—' : resumen.vencenPronto.length}</span>}
            detalle={nadaLeido ? 'Sin leer' : resumen.vencenPronto.length ? 'Responder en Stripe' : 'Nada urgente'} />
          </FranjaCifras>
        </div>
      )}

      {resumen && resumen.vencenPronto.length > 0 && (
        <section aria-labelledby="vencen" className="border-b border-border bg-destructive-soft/40 px-4 py-3 lg:px-6">
          <h2 id="vencen" className="text-sm font-semibold mb-2">Vencen pronto</h2>
          <ul className="space-y-1.5 text-sm">
            {resumen.vencenPronto.map((d) => (
              <li key={`${d.project_id}-${d.dispute_id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-semibold">{fecha(d.evidence_due_by)}</span>
                <span>{d.customer_name || d.customer_email || 'Cliente sin nombre'}</span>
                <span className="tabular-nums">{dinero(d.amount, d.currency)}</span>
                <span className="text-muted-foreground">{d.proyecto}{d.empresa ? ` · ${d.empresa}` : ''}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Controles: la vista (empresa / campus), el estado y el plazo. */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 lg:px-6" data-recorrido="disputas-controles">
        <div role="group" aria-label="Agrupar por" className="inline-flex rounded-md border border-border overflow-hidden">
          {([['empresa', 'Por empresa', Buildings], ['proyecto', 'Por campus', GraduationCap]] as const).map(([v, t, I]) => (
            <button key={v} type="button" onClick={() => setVista(v)} aria-pressed={vista === v}
              className={`inline-flex items-center gap-1.5 h-9 px-3 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-inset focus:ring-primary/40 ${vista === v ? 'bg-primary text-primary-foreground' : 'bg-card hover:bg-muted'}`}>
              <I size={14} weight="bold" /> {t}
            </button>
          ))}
        </div>
        <label className="text-sm inline-flex items-center gap-1.5">
          <span className="text-muted-foreground">Ver</span>
          <select value={estado} onChange={(e) => setEstado(e.target.value as typeof estado)}
            className="h-8 rounded-[7px] bg-card px-2.5 text-[13px] border border-border">
            <option value="abiertas">Abiertas</option>
            <option value="cerradas">Cerradas</option>
            <option value="todas">Todas</option>
          </select>
        </label>
        <label className="text-sm inline-flex items-center gap-1.5">
          <span className="text-muted-foreground">Vencen en</span>
          <select value={dias} onChange={(e) => setDias(Number(e.target.value))}
            className="h-8 rounded-[7px] bg-card px-2.5 text-[13px] border border-border">
            {[3, 7, 14, 30].map((n) => <option key={n} value={n}>{n} días</option>)}
          </select>
        </label>
        {empresas.length > 1 && (
          <label className="text-sm inline-flex items-center gap-1.5">
            <span className="text-muted-foreground">Empresa</span>
            <select value={empresa} onChange={(e) => { setEmpresa(e.target.value); setCampus(''); }} aria-label="Empresa"
              className="h-8 rounded-[7px] bg-card px-2.5 text-[13px] border border-border max-w-[12rem]">
              <option value="">Todas</option>
              {empresas.map(([id, nombre]) => <option key={id} value={id}>{nombre}</option>)}
            </select>
          </label>
        )}
        {campusOpciones.length > 1 && (
          <label className="text-sm inline-flex items-center gap-1.5">
            <span className="text-muted-foreground">Campus</span>
            <select value={campus} onChange={(e) => setCampus(e.target.value)} aria-label="Campus"
              className="h-8 rounded-[7px] bg-card px-2.5 text-[13px] border border-border max-w-[12rem]">
              <option value="">Todos</option>
              {campusOpciones.map((c) => <option key={c.project_id} value={c.project_id}>{c.proyecto}</option>)}
            </select>
          </label>
        )}
        <label className="text-sm inline-flex items-center gap-1.5">
          <span className="text-muted-foreground">Entraron desde</span>
          <input type="date" value={desde} max={hasta || undefined} onChange={(e) => setDesde(e.target.value)}
            className="h-8 rounded-[7px] bg-card px-2.5 text-[13px] border border-border" />
        </label>
        <label className="text-sm inline-flex items-center gap-1.5">
          <span className="text-muted-foreground">hasta</span>
          <input type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)}
            aria-invalid={fechasAlReves || undefined}
            className="h-8 rounded-[7px] bg-card px-2.5 text-[13px] border border-border" />
        </label>
        {hayFiltro && (
          <button type="button" onClick={() => { setEmpresa(''); setCampus(''); setDesde(''); setHasta(''); }}
            className="h-9 px-2 text-sm underline font-semibold">Quitar filtros</button>
        )}
      </div>
      {fechasAlReves && <p role="alert" className="border-b border-border/60 px-4 py-2 text-[13px] font-medium text-destructive lg:px-6">La fecha «desde» va después de «hasta»: no puede haber ninguna.</p>}

      {/* El resumen del grupo elegido: abiertas e importe de cada empresa o campus. */}
      {resumenGrupos.length > 0 && (
        <div className="grid grid-cols-1 border-b border-border sm:grid-cols-2 lg:grid-cols-3">
          {resumenGrupos.map((g) => (
            <div key={vista === 'empresa' ? String(g.empresa_id ?? 'sin') : String(g.project_id)}
              className="border-b border-border/60 py-3 px-4 lg:px-6">
              <p className="text-sm font-semibold">{vista === 'empresa' ? g.empresa : g.proyecto}</p>
              {vista === 'proyecto' && <p className="text-[12px] text-muted-foreground">{g.empresa}</p>}
              <p className="text-sm mt-1">
                <strong>{g.abiertas}</strong> abierta{g.abiertas === 1 ? '' : 's'} · <span className="tabular-nums">{importes(g.importes)}</span>
              </p>
              {g.vencenPronto > 0 && <p className="text-[12px] font-semibold text-destructive mt-0.5">{g.vencenPronto} vence{g.vencenPronto === 1 ? '' : 'n'} pronto</p>}
            </div>
          ))}
        </div>
      )}

      {conProblema.length > 0 && (
        <section role="alert" aria-labelledby="cuentas-mal" data-recorrido="disputas-cuentas"
          className="border-b border-border bg-destructive-soft/40 px-4 py-3 text-[13px] lg:px-6">
          <h2 id="cuentas-mal" className="font-semibold">
            {conProblema.length === 1 ? 'Una cuenta de Stripe no se ha podido leer' : `${conProblema.length} cuentas de Stripe no se han podido leer`}: sus disputas pueden faltar en las cifras
          </h2>
          <ul className="mt-1.5 space-y-0.5">
            {conProblema.map((s) => (
              <li key={s.project_id}><strong>{s.proyecto}</strong>{s.empresa ? ` · ${s.empresa}` : ''}: {s.problema?.texto}</li>
            ))}
          </ul>
        </section>
      )}

      {cargando && <div className="h-40 animate-pulse bg-muted/40" aria-busy="true" aria-label="Cargando disputas" />}

      {!cargando && error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 border-b border-border bg-destructive-soft px-4 py-2.5 text-[13px] text-destructive-soft-foreground lg:px-6">
          <span>{error}</span>
          <button type="button" onClick={cargar} className="underline font-semibold">Reintentar</button>
        </div>
      )}

      {!cargando && !error && grupos.length === 0 && (
        <div className="px-4 py-10 text-center text-[13px] text-muted-foreground lg:px-6">
          {conProblema.length
            ? 'Ninguna disputa en las cuentas que se han podido leer. Las de las cuentas de arriba no se saben todavía.'
            : hayFiltro
              ? 'No hay disputas con estos filtros.'
              : estado === 'abiertas'
                ? 'No hay disputas abiertas en tus campus. Las nuevas entran solas cada media hora y te llega un aviso.'
                : 'No hay disputas con este filtro.'}
          {hayFiltro && (
            <button type="button" onClick={() => { setEmpresa(''); setCampus(''); setDesde(''); setHasta(''); }} className="block mx-auto mt-2 underline font-semibold">Quitar filtros</button>
          )}
          {!hayFiltro && estado !== 'abiertas' && (
            <button type="button" onClick={() => setEstado('abiertas')} className="block mx-auto mt-2 underline font-semibold">Ver las abiertas</button>
          )}
        </div>
      )}

      {!cargando && !error && grupos.map((g) => (
        <section key={g.clave} aria-label={g.nombre} className="border-b border-border">
          <h2 className="px-4 pb-1.5 pt-4 text-sm font-semibold lg:px-6">{g.nombre} <span className="text-muted-foreground font-normal">· {g.filas.length}</span></h2>
          {/* `relative`: el `sr-only` de la cabecera es absoluto; sin esto se escapa y en móvil la página se desplaza de lado. */}
          <div className="relative overflow-x-auto">
            <table className="w-full border-collapse text-[13.5px]">
              <thead>
                <tr>
                  <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6">Fecha</th>
                  <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6">Cliente</th>
                  <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-right">Importe</th>
                  <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6">Motivo</th>
                  <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6">Estado</th>
                  <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6">Responder antes de</th>
                  <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6">{vista === 'empresa' ? 'Campus · venta' : 'Venta'}</th>
                  <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6">Lo lleva</th>
                  <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6"><span className="sr-only">Stripe</span></th>
                </tr>
              </thead>
              <tbody>
                {g.filas.map((d) => {
                  const e = ESTADOS[d.status] || { texto: d.status, tono: 'bg-muted text-muted-foreground' };
                  return (
                    <tr key={`${d.project_id}-${d.dispute_id}`} className="align-top transition-colors hover:bg-muted/40">
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 whitespace-nowrap">{fecha(d.stripe_created_at)}</td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6">
                        <span className="font-medium">{d.customer_name || '—'}</span>
                        {d.customer_email && <span className="block text-[12px] text-muted-foreground break-all">{d.customer_email}</span>}
                      </td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right tabular-nums whitespace-nowrap">{dinero(d.amount, d.currency)}</td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6">{MOTIVOS[d.reason || ''] || d.reason || '—'}</td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6"><span className={`inline-flex h-[22px] items-center rounded-[6px] px-2 text-[12px] font-medium whitespace-nowrap ${e.tono}`}>{e.texto}</span></td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 whitespace-nowrap"><Plazo f={d.evidence_due_by} /></td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6">
                        {vista === 'empresa' && <span className="block">{d.proyecto}</span>}
                        {d.conversion_id
                          ? <Link to={`/ventas/${d.conversion_id}`} className="text-primary hover:underline">Venta {d.conversion_id}{d.formacion ? ` · ${d.formacion}` : ''}</Link>
                          : <span className="text-[12px] text-muted-foreground">{d.stripe_payment_id ? 'Pago sin venta asociada' : 'Pago no está en el CRM'}</span>}
                        {d.lead_id && <Link to={`/leads/${d.lead_id}`} className="block text-[12px] text-primary hover:underline">Ficha del cliente</Link>}
                      </td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6">
                        <span className={`block ${d.responsable ? '' : 'text-muted-foreground'}`}>{d.responsable || 'Nadie'}</span>
                        {d.respondida_at && (
                          <span className="inline-flex items-center gap-1 text-[12px] font-medium text-success-soft-foreground bg-success-soft rounded-full px-1.5 mt-0.5 whitespace-nowrap">
                            <CheckCircle size={11} weight="bold" /> Respondida
                          </span>
                        )}
                        <button type="button" onClick={() => setGestionando(d)} data-recorrido="disputas-gestionar"
                          aria-label={`Llevar la disputa de ${d.customer_name || d.customer_email || 'este cliente'}`}
                          className="flex items-center gap-1 text-[12px] text-primary hover:underline mt-0.5 focus:outline-none focus:ring-2 focus:ring-primary/40 rounded">
                          <NotePencil size={11} weight="bold" /> {d.notas ? `${d.notas} nota${d.notas === 1 ? '' : 's'} · ` : ''}Gestionar
                        </button>
                      </td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6">
                        <a href={d.stripe_url} target="_blank" rel="noopener noreferrer" data-recorrido="disputas-responder"
                          aria-label={`Abrir la disputa de ${d.customer_name || d.customer_email || 'este cliente'} en Stripe`}
                          className="inline-flex items-center gap-1 text-primary hover:underline whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-primary/40 rounded">
                          Stripe <ArrowSquareOut size={12} weight="bold" />
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      {gestionando && (
        <DisputaGestionDialog
          disputa={{
            id: gestionando.id,
            customer_name: gestionando.customer_name,
            customer_email: gestionando.customer_email,
            proyecto: gestionando.proyecto,
            importe: dinero(gestionando.amount, gestionando.currency),
            stripe_url: gestionando.stripe_url,
          }}
          onClose={() => setGestionando(null)}
          onCambio={cargar}
        />
      )}
      {verAvisos && <DisputasAvisosDialog puedeCambiar={can('stripe.avisos_disputas')} onClose={() => setVerAvisos(false)} />}
    </Pantalla>
  );
}
