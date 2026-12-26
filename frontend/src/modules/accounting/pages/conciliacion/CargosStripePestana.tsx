import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowClockwise } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { useProjectContext } from '@/contexts/ProjectContext';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
import FilaFiltros from '@/shared/components/ui/FilaFiltros';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import Chip from '@/shared/components/ui/Chip';
import { Button } from '@/shared/components/ui/button';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import { toast } from '@/shared/hooks/useToast';
import { ponerAmbito } from '@/shared/lib/ambitoInforme';
import { formatCurrency, formatDate } from '@/shared/lib/format';
import CrearVentaDialog from './CrearVentaDialog';
import ToleranciaCuota from './ToleranciaCuota';
import type { CargoSinEnlazar, CobroCandidato, Conciliacion, Por, VentaDelAlumno } from './tipos';

/*
  CONCILIACIÓN › CARGOS DE STRIPE (CRM#906).

  Diego, 18/11: en el 360 quedaban unos 246 cargos de Stripe cobrados (unos
  62.000 €) que no estaban en ningún cobro del CRM, algunos de alumnos sin
  venta. Cada cargo sale con lo que toca hacer:

    · su COBRO candidato (mismo campus, importe, tres días y el mismo correo o
      nombre): «Enlazar», la ruta de #892, sin crear nada;
    · si no hay cobro pero el alumno tiene venta: «Apuntar el cobro en esa
      venta», que salda su cuota y lo deja en la cola de facturación;
    · si no hay venta: «Crear la venta», con el alumno y el importe puestos.

  «Seguro» = un solo cobro candidato y que ese cobro no lo pida otro cargo. Los
  seguros se pueden enlazar todos a la vez, con confirmación, en un campus.
  El servidor recorta a los campus de quien mira.
*/

type Filtro = 'todos' | 'seguros' | 'enlazar' | 'apuntar' | 'crear';

const POR: Record<Por, string> = {
  venta: 'su venta', correo: 'el correo', nombre: 'el nombre',
  // CRM#1452: la tarjeta es de otra persona o no trae correo.
  importe: 'el importe y el día (otro nombre en la tarjeta: compruébalo)',
  // CRM#1438: un correo de «Otros pagadores» de la ficha, o la venta más probable
  // por una cuota pendiente del mismo importe que vence cerca.
  pagador: 'otro pagador de la ficha',
  cuota: 'una cuota pendiente del mismo importe (otra persona en la tarjeta: compruébalo)',
};
/** El mismo nombre con otra tilde, mayúscula o espacio de más es el mismo alumno. */
const mismoNombre = (a?: string | null, b?: string | null) => {
  const n = (s?: string | null) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  return !!n(a) && n(a) === n(b);
};
const nombreMes = (m: string) => {
  const [a, n] = m.split('-').map(Number);
  const t = new Date(a, n - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const errorDe = (e: unknown, por: string) => {
  const err = e as { data?: { error?: string }; message?: string };
  return err?.data?.error || err?.message || por;
};

export default function CargosStripePestana() {
  const { activeProject, activeIssuerId } = useProjectContext() as {
    activeProject: { id?: number | null; nombre?: string } | null;
    activeIssuerId: number | null;
  };
  const pid = activeProject?.id;
  const unCampus = Boolean(pid && pid > 0);

  // QA del 21/11/2026: se abre en el mes actual. «Todos los meses» cruza todos
  // los cargos sin enlazar de una vez; en ISEIE (925) tardaba 71 s y Cloudflare
  // la cortaba con 504, así que la pantalla no llegaba a cargar ni a dar los
  // meses para elegir. Un mes tarda ~300 ms y trae también la lista de meses.
  const [mes, setMes] = useState(() => new Date().toISOString().slice(0, 7));
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [datos, setDatos] = useState<Conciliacion | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<number | null>(null);
  const [apuntar, setApuntar] = useState<{ cargo: CargoSinEnlazar; venta: VentaDelAlumno } | null>(null);
  const [crear, setCrear] = useState<CargoSinEnlazar | null>(null);
  const [preguntarSeguros, setPreguntarSeguros] = useState(false);
  const [enlazandoSeguros, setEnlazandoSeguros] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true); setError(null);
    try {
      const qs = ponerAmbito(new URLSearchParams(mes ? { mes } : {}), { activeIssuerId, activeProject: { id: pid } });
      const r = await client.get<Conciliacion>(`/stripe-payments/conciliacion?${qs}`);
      setDatos(r.data as Conciliacion);
    } catch (e) {
      setError(errorDe(e, 'No se pudieron cargar los cargos'));
    } finally { setCargando(false); }
  }, [mes, activeIssuerId, pid]);

  useEffect(() => { cargar(); }, [cargar]);

  const filas = useMemo(() => (datos?.cargos || []).filter((c) => (
    filtro === 'todos' ? true : filtro === 'seguros' ? c.seguro : c.sugerencia === filtro
  )), [datos, filtro]);

  async function enlazar(cargo: CargoSinEnlazar, cobro: CobroCandidato) {
    setOcupado(cargo.id);
    try {
      await client.post(`/stripe-payments/${cargo.id}/link`, { conversionPaymentId: cobro.id });
      toast({ title: 'Cargo enlazado', description: `${formatCurrency(cargo.importe)} con el cobro de ${cobro.alumno || 'la venta'} ${cobro.factura_codigo ? `(factura ${cobro.factura_codigo})` : ''}`.trim() });
      await cargar();
    } catch (e) {
      toast({ title: 'No se pudo enlazar', description: errorDe(e, 'Error de red'), variant: 'destructive' });
    } finally { setOcupado(null); }
  }

  async function apuntarEnVenta() {
    if (!apuntar) return;
    const { cargo, venta } = apuntar;
    setOcupado(cargo.id);
    try {
      await client.post(`/stripe-payments/${cargo.id}/link`, { conversionId: venta.id, leadId: venta.lead_id });
      toast({ title: 'Cobro apuntado', description: `${formatCurrency(cargo.importe)} en la venta ${venta.id}${venta.alumno ? ` de ${venta.alumno}` : ''}. Queda en la cola de facturación.` });
      setApuntar(null);
      await cargar();
    } catch (e) {
      toast({ title: 'No se pudo apuntar el cobro', description: errorDe(e, 'Error de red'), variant: 'destructive' });
    } finally { setOcupado(null); }
  }

  async function enlazarSeguros() {
    setEnlazandoSeguros(true);
    try {
      const r = await client.post<{ seguros: number; enlazados: number; importe: number; fallos: { stripe_id: string; error: string }[] }>(
        '/stripe-payments/conciliacion/enlazar-seguros', { projectId: pid, mes: mes || null });
      const d = r.data!;
      toast({
        title: `${d.enlazados} cargo${d.enlazados === 1 ? '' : 's'} enlazado${d.enlazados === 1 ? '' : 's'}`,
        description: `Por ${formatCurrency(d.importe)}.${d.fallos.length ? ` ${d.fallos.length} no se pudo: ${d.fallos.map((f) => f.error).join(' · ')}` : ''}`,
        variant: d.fallos.length ? 'destructive' : undefined,
      });
      setPreguntarSeguros(false);
      await cargar();
    } catch (e) {
      toast({ title: 'No se pudieron enlazar', description: errorDe(e, 'Error de red'), variant: 'destructive' });
    } finally { setEnlazandoSeguros(false); }
  }

  const r = datos?.resumen;
  const chips: [Filtro, string, number | undefined][] = [
    ['seguros', 'Seguros', r?.seguros],
    ['enlazar', 'Con cobro', r?.conCobro],
    ['apuntar', 'Con venta, sin cobro', r?.conVenta],
    ['crear', 'Sin venta', r?.sinVenta],
  ];

  return (
    <Pantalla>
      <PageHeader
        title="Cargos de Stripe"
        subtitle="Lo cobrado en Stripe que no está en ningún cobro del CRM, por campus y por mes: enlázalo con su cobro, apúntalo en la venta del alumno o crea la venta."
        actions={r && r.seguros > 0 && unCampus ? (
          <Button onClick={() => setPreguntarSeguros(true)} aria-label={`Enlazar todos los seguros (${r.seguros})`}><span>Enlazar <span className="max-sm:hidden">todos los </span>seguros ({r.seguros})</span></Button>
        ) : undefined}
      />

      {/* Una sola fila de filtros. Pulsar el que está puesto lo quita y vuelven todos. */}
      <FilaFiltros etiqueta="Qué cargos ver">
        <select value={mes} onChange={(e) => setMes(e.target.value)} aria-label="Mes"
          className="h-8 rounded-md border border-border bg-card px-2 text-sm">
          <option value="">Todos los meses</option>
          {(datos?.meses || []).map((m) => (
            <option key={m.mes} value={m.mes}>{nombreMes(m.mes)} · {m.cargos}</option>
          ))}
        </select>
        {chips.map(([f, t, n]) => (
          <Chip key={f} activo={filtro === f} aria-pressed={filtro === f} onClick={() => setFiltro(filtro === f ? 'todos' : f)}>
            {t}{n != null ? ` · ${n}` : ''}
          </Chip>
        ))}
        <ToleranciaCuota />
        <Button variant="ghost" size="icon" className="sm:ml-auto" onClick={cargar} disabled={cargando} aria-label="Actualizar" title="Actualizar">
          <ArrowClockwise size={15} className={cargando ? 'animate-spin' : undefined} />
        </Button>
      </FilaFiltros>

      {r && (
        <FranjaCifras etiqueta="Lo que falta por enlazar">
          <CifraFranja titulo="Cargos sin enlazar" cifra={r.cargos} detalle={formatCurrency(r.importe)} tono={r.cargos > 0 ? 'aviso' : 'neutro'} />
          <CifraFranja titulo="Seguros" cifra={r.seguros} tono={r.seguros > 0 ? 'bien' : 'neutro'}
            detalle={r.seguros > 0 && !unCampus ? `${formatCurrency(r.importeSeguros)} · Elige un campus para enlazarlos` : formatCurrency(r.importeSeguros)}
            ayuda={r.seguros > 0 && !unCampus ? 'Un solo cobro posible. Elige un campus para enlazar todos los seguros a la vez.' : 'Un solo cobro posible'} />
          <CifraFranja titulo="Con venta, sin cobro" cifra={r.conVenta} detalle="Falta apuntar el cobro" />
          <CifraFranja titulo="Sin venta" cifra={r.sinVenta} detalle="Falta crear la venta" />
        </FranjaCifras>
      )}

      {cargando && !datos && <div className="h-40 bg-muted/40 animate-pulse" aria-busy="true" aria-label="Cargando cargos" />}

      {!cargando && error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 border-b border-border bg-destructive-soft px-4 py-2.5 text-sm text-destructive-soft-foreground lg:px-6">
          <span>{error}</span>
          <button type="button" onClick={cargar} className="underline font-semibold">Reintentar</button>
        </div>
      )}

      {!error && datos && filas.length === 0 && (
        <div className="border-b border-border bg-card p-8 text-center text-sm text-muted-foreground">
          {datos.cargos.length === 0
            ? 'No hay cargos de Stripe sin enlazar aquí. Todo lo cobrado está en su cobro.'
            : 'Ningún cargo con este filtro.'}
        </div>
      )}

      <ul className="divide-y divide-border/60 border-b border-border bg-card empty:hidden">
        {filas.map((c) => (
          <li key={c.id} className="grid grid-cols-1 gap-x-8 gap-y-3 px-4 py-3.5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:px-6">
            <div className="flex min-w-0 items-start gap-x-4">
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-sm font-medium [overflow-wrap:anywhere]" title={c.customer_name || c.customer_email || undefined}>{c.customer_name || c.customer_email || 'Cliente sin nombre'}</p>
                <p className="text-xs text-muted-foreground">{formatDate(c.fecha)} · {c.proyecto}</p>
                {c.customer_name && c.customer_email && <p className="truncate text-xs text-muted-foreground" title={c.customer_email}>{c.customer_email}</p>}
                <p className="truncate text-xs text-muted-foreground" title={`${c.stripe_id}${c.description ? ` · ${c.description}` : ''}`}>{c.description ? `${c.description} · ` : ''}{c.stripe_id}</p>
              </div>
              <div className="flex-none text-right">
                <p className="text-sm font-semibold tabular-nums">{formatCurrency(c.importe)}</p>
                {c.seguro && <span className="inline-block mt-0.5 text-[11px] font-medium px-2 py-0.5 rounded-full bg-success-soft text-success-soft-foreground">Seguro</span>}
              </div>
            </div>

            <div className="min-w-0 space-y-2 text-sm">
              {c.cobros.length > 0 && (
                <>
                  <p className="text-xs font-medium text-muted-foreground">{c.cobros.length === 1 ? 'Su cobro en el CRM' : `${c.cobros.length} cobros posibles: elige el suyo`}</p>
                  {c.cobros.map((cp) => (
                    <div key={cp.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                        <span className="tabular-nums font-medium">{formatCurrency(cp.importe)}</span> del {formatDate(cp.fecha)}
                        {' · '}<Link to={`/ventas/${cp.conversion_id}`} className="text-primary hover:underline">{cp.programa && mismoNombre(cp.alumno, c.customer_name) ? cp.programa : cp.alumno || `Venta ${cp.conversion_id}`}</Link>
                        {cp.programa && !mismoNombre(cp.alumno, c.customer_name) && <span className="text-muted-foreground"> · {cp.programa}</span>}
                        <span className={`block text-xs ${cp.por === 'importe' ? 'text-warning-soft-foreground font-medium' : 'text-muted-foreground'}`}
                          data-testid={cp.por === 'importe' ? 'casa-por-importe' : undefined}>
                          Casa por {POR[cp.por]}{cp.factura_codigo ? ` · factura ${cp.factura_codigo}` : ' · sin factura'}
                          {cp.otrosCargos === 1 ? ' · otro cargo también casa con él' : cp.otrosCargos > 1 ? ` · otros ${cp.otrosCargos} cargos también casan con él` : ''}
                        </span>
                      </div>
                      <Button variant="outline" size="sm" onClick={() => enlazar(c, cp)} disabled={ocupado === c.id}>Enlazar</Button>
                    </div>
                  ))}
                </>
              )}

              {c.cobros.length === 0 && c.ventas.length > 0 && (
                <>
                  <p className="text-xs font-medium text-muted-foreground">Sin cobro que case. {c.ventas.every((v) => v.por === 'cuota')
                    ? (c.ventas.length === 1 ? 'Venta probable, por su cuota pendiente:' : 'Ventas probables, por su cuota pendiente:')
                    : (c.ventas.length === 1 ? 'Venta del alumno:' : 'Ventas del alumno:')}</p>
                  {c.ventas.map((v, i) => (
                    <div key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                      <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                        <Link to={`/ventas/${v.id}`} className="text-primary hover:underline">{v.programa && mismoNombre(v.alumno, c.customer_name) ? v.programa : v.alumno || `Venta ${v.id}`}</Link>
                        {v.programa && !mismoNombre(v.alumno, c.customer_name) && <span className="text-muted-foreground"> · {v.programa}</span>}
                        <span className="block text-xs text-muted-foreground tabular-nums">
                          Total {formatCurrency(v.total)} · pendiente {formatCurrency(v.pendiente)} · casa por {POR[v.por]}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 sm:flex-row-reverse">
                        <Button variant="outline" size="sm" onClick={() => setApuntar({ cargo: c, venta: v })} disabled={ocupado === c.id} aria-label="Apuntar el cobro en esa venta">Apuntar el cobro</Button>
                        {i === c.ventas.length - 1 && (
                          <Button variant="ghost" size="sm" onClick={() => setCrear(c)} disabled={ocupado === c.id} title="Es otra compra: crear la venta">Crear otra venta</Button>
                        )}
                      </div>
                    </div>
                  ))}
                </>
              )}

              {c.cobros.length === 0 && c.ventas.length === 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <p className="basis-full text-xs text-muted-foreground sm:flex-1 sm:basis-0">
                    {c.ficha ? `${c.ficha.nombre} tiene ficha, pero ninguna venta.` : 'Este alumno no tiene ficha ni venta en el CRM.'}
                  </p>
                  <Button variant="outline" size="sm" onClick={() => setCrear(c)} disabled={ocupado === c.id}>Crear la venta</Button>
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>

      <ConfirmDialog
        open={!!apuntar}
        title="Apuntar el cobro en esa venta"
        message={apuntar && (
          <>
            Se apunta un cobro de <strong>{formatCurrency(apuntar.cargo.importe)}</strong> del {formatDate(apuntar.cargo.fecha)} en la venta {apuntar.venta.id}
            {apuntar.venta.alumno ? ` de ${apuntar.venta.alumno}` : ''}, con el cargo de Stripe enlazado. Salda su cuota pendiente y queda en la cola de facturación.
          </>
        )}
        confirmLabel="Apuntar el cobro"
        onConfirm={apuntarEnVenta}
        onCancel={() => setApuntar(null)}
        loading={ocupado != null && ocupado === apuntar?.cargo.id}
      />

      <ConfirmDialog
        open={preguntarSeguros}
        title="Enlazar todos los seguros"
        message={r && (
          <>
            Se enlazan <strong>{r.seguros}</strong> cargo{r.seguros === 1 ? '' : 's'} por <strong>{formatCurrency(r.importeSeguros)}</strong>
            {mes ? ` de ${nombreMes(mes).toLowerCase()}` : ''} en {activeProject?.nombre || 'este campus'}, cada uno con su único cobro.
            No se crea ningún cobro ni ninguna factura.
          </>
        )}
        confirmLabel="Enlazarlos"
        tone="success"
        onConfirm={enlazarSeguros}
        onCancel={() => setPreguntarSeguros(false)}
        loading={enlazandoSeguros}
      />

      {crear && (
        <CrearVentaDialog cargo={crear} onClose={() => setCrear(null)} onHecho={() => { setCrear(null); cargar(); }} />
      )}
    </Pantalla>
  );
}
