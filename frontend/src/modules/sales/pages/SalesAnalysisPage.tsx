// Ventas: resumen consolidado, por asesora y por cliente. Comparten filtros
// (proyecto activo, rango de fechas y busqueda) para que los tres cuadren entre si.
import { useEffect, useState } from 'react';
import RangoRapido from '@/shared/components/ui/RangoRapido';
import { useNavigate } from 'react-router-dom';
import client from '@/shared/api/client';
import { useProjectContext } from '@/contexts/ProjectContext';
import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (CRM-ISEIE#619, gemela de CRM#941).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import EmptyState from '@/shared/components/ui/EmptyState';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import { toast } from '@/shared/hooks/useToast';
import useUrlFilters from '@/shared/hooks/useUrlFilters';
import { enteroDeUrl, fechaDeUrl, repartoDeUrl } from '../lib/filtrosEnUrl';
import {
  CurrencyEur, CheckCircle, Wallet, Receipt, UsersThree, User,
  MagnifyingGlass, WarningCircle, Calendar,
} from '@phosphor-icons/react';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';

function fmt(n: unknown) {
  return new Intl.NumberFormat('es-ES', {
    style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(Number(n || 0));
}
function fecha(d: unknown) {
  return d ? new Date(String(d)).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
}
const PER_PAGE = 50;

type Resumen = {
  ventas: number; clientes: number; asesoras: number;
  importe: number; cobrado: number; pendiente: number;
  liquidadas: number; con_saldo: number; ticket_medio: number;
  // Lo cobrado por encima del importe de la venta (#692). Opcional: un
  // servidor anterior no lo manda.
  cobrado_de_mas?: { ventas: number; importe: number };
  cuotas: {
    ventas_con_plan: number; total: number; cobradas: number; pendientes: number;
    vencidas: number; importe_pendiente: number; importe_vencido: number;
  };
};
type Asesora = {
  user_id: number | null; nombre: string; email: string | null; role: string | null;
  ventas: number; clientes: number; importe: number; cobrado: number; pendiente: number;
  ticket_medio: number; ultima_venta: string | null;
};
type Cliente = {
  lead_id: number; cliente: string; email: string | null; telefono: string | null;
  ventas: number; importe: number; cobrado: number; pendiente: number;
  primera_venta: string; ultima_venta: string;
  cuotas_pendientes: number; cuotas_vencidas: number; cuotas_importe_pendiente: number;
  asesoras: string | null;
};

const TABS = [
  { k: 'resumen', label: 'Resumen', icon: CurrencyEur },
  { k: 'asesora', label: 'Por asesora', icon: UsersThree },
  { k: 'cliente', label: 'Por cliente', icon: User },
] as const;
type Vista = typeof TABS[number]['k'];

// Los filtros, la vista y la página, en la dirección (#830, gemela de CRM#1194):
// recargar, volver atrás desde un cliente o pasar el enlace los conserva. Lo que
// vale lo de siempre no se escribe. Fuera del componente: `useUrlFilters` pide un objeto estable.
const FILTROS = { desde: '', hasta: '', q: '', reparto: 'todas', vista: 'resumen', pagina: '' };

export default function SalesAnalysisPage() {
  const navigate = useNavigate();
  const { activeProject } = useProjectContext() as { activeProject?: { id?: number; nombre?: string } };
  // Un valor de la dirección que no se entiende se ignora (`filtrosEnUrl`).
  const [filtros, setFiltros] = useUrlFilters(FILTROS);
  const tab: Vista = TABS.some((t) => t.k === filtros.vista) ? (filtros.vista as Vista) : 'resumen';
  const rango = { from: fechaDeUrl(filtros.desde), to: fechaDeUrl(filtros.hasta) };
  const buscado = filtros.q.trim();
  // Todas · Solo compartidas · Solo enteras (#186, gemela de CRM#163), junto a
  // los filtros que ya había. Con una gestora, la compartida le sigue contando la mitad.
  const compartidas = repartoDeUrl(filtros.reparto);
  const page = enteroDeUrl(filtros.pagina) ?? 1;
  // Lo que se escribe en la caja; se busca al pulsar «Buscar».
  const [search, setSearch] = useState(buscado);
  // Atrás/adelante cambia la búsqueda de la dirección: la caja la sigue.
  useEffect(() => { setSearch(buscado); }, [buscado]);
  const [loading, setLoading] = useState(true);
  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [asesoras, setAsesoras] = useState<Asesora[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [totalClientes, setTotalClientes] = useState(0);
  // Cambiar un filtro o la vista vuelve a la primera página, en la misma escritura.
  const filtrar = (cambios: Partial<typeof FILTROS>) => setFiltros({ ...cambios, pagina: '' });
  const setPage = (n: number) => setFiltros({ pagina: n > 1 ? String(n) : '' });

  const params: Record<string, string | number> = {};
  if (activeProject?.id) params.projectId = activeProject.id;
  if (rango.from) params.from = rango.from;
  if (rango.to) params.to = rango.to;
  if (buscado) params.search = buscado;
  if (compartidas !== 'todas') params.compartidas = compartidas;
  const key = JSON.stringify(params);

  useEffect(() => {
    let vivo = true;
    (async () => {
      setLoading(true);
      try {
        if (tab === 'resumen') {
          const r = await client.get<Resumen>('/ventas/resumen', { params });
          if (vivo && r.success) setResumen(r.data);
        } else if (tab === 'asesora') {
          const r = await client.get<Asesora[]>('/ventas/por-asesora', { params });
          if (vivo && r.success) setAsesoras(r.data || []);
        } else {
          const r = await client.get<Cliente[]>('/ventas/por-cliente', { params: { ...params, page, limit: PER_PAGE } });
          if (vivo && r.success) {
            setClientes(r.data || []);
            setTotalClientes((r as { pagination?: { total?: number } }).pagination?.total ?? (r.data || []).length);
          }
        }
      } catch (err) {
        toast({
          title: 'Error cargando ventas',
          description: (err as { message?: string })?.message || '',
          variant: 'destructive',
        });
      } finally { if (vivo) setLoading(false); }
    })();
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, tab, page]);

  const totalPages = Math.max(1, Math.ceil(totalClientes / PER_PAGE));

  return (
    /* Margen de scroll en lo que señala el recorrido (#619): la barra fija de
       arriba no tapa el principio al subir hasta ello. */
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Análisis de ventas"
        subtitle={activeProject?.nombre || 'Todos los proyectos'}
        actions={<VerRecorrido id="analisis-ventas" listo={!loading} />}
      />

      {/* Filtros comunes a las tres vistas */}
      <div data-recorrido="analisis-filtros" className="flex items-center gap-2 flex-wrap border-b border-border/60 py-3 px-4 lg:px-6">
        {/* Los mismos atajos que en Facturacion: un solo componente para que no
            acaben comportandose distinto en cada pantalla. */}
        <RangoRapido valor={rango} alElegir={(r) => filtrar({ desde: r.from, hasta: r.to })} />
        {/* Cada etiqueta con su control (#1390, como Ingresos en el #886):
            sueltos, al partirse la fila «Reparto» se quedaba al final de una y
            su desplegable saltaba a la siguiente. */}
        <span className="inline-flex items-center gap-2">
          <label className="text-xs font-semibold text-muted-foreground" htmlFor="analisis-desde">Desde</label>
          <input id="analisis-desde" type="date" value={rango.from} onChange={(e) => filtrar({ desde: e.target.value })}
            className="h-8 rounded-[7px] bg-card px-2.5 text-[13px] border border-border" />
        </span>
        <span className="inline-flex items-center gap-2">
          <label className="text-xs font-semibold text-muted-foreground" htmlFor="analisis-hasta">Hasta</label>
          <input id="analisis-hasta" type="date" value={rango.to} onChange={(e) => filtrar({ hasta: e.target.value })}
            className="h-8 rounded-[7px] bg-card px-2.5 text-[13px] border border-border" />
        </span>
        <span className="inline-flex items-center gap-2">
          <label className="text-xs font-semibold text-muted-foreground" htmlFor="analisis-compartidas">Reparto</label>
          <select
            id="analisis-compartidas"
            value={compartidas}
            onChange={(e) => filtrar({ reparto: e.target.value })}
            className="h-8 rounded-[7px] bg-card px-2.5 text-[13px] border border-border font-medium"
          >
            <option value="todas">Todas</option>
            <option value="solo">Solo compartidas</option>
            <option value="enteras">Solo de una gestora</option>
          </select>
        </span>
        <form
          onSubmit={(e) => { e.preventDefault(); filtrar({ q: search.trim() }); }}
          className="flex items-center gap-2 flex-1 min-w-[220px]"
        >
          <div className="relative flex-1">
            <MagnifyingGlass size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cliente, email, programa o ID de ficha…"
              className="w-full h-9 pl-8 pr-2 rounded-md border border-border bg-card text-sm"
            />
          </div>
          <button type="submit" className="inline-flex bg-primary text-primary-foreground items-center justify-center gap-[7px] h-8 px-3 rounded-[7px] text-[13px] font-medium">
            Buscar
          </button>
        </form>
        {(rango.from || rango.to || buscado || compartidas !== 'todas') && (
          <button
            type="button"
            // Limpia también la dirección. La vista se queda: no es un filtro.
            onClick={() => { setSearch(''); setFiltros({ desde: '', hasta: '', q: '', reparto: 'todas', pagina: '' }); }}
            className="text-[12px] text-primary hover:underline whitespace-nowrap"
          >
            Quitar filtros
          </button>
        )}
      </div>

      <div data-recorrido="analisis-vistas" className="flex items-center gap-2 overflow-x-auto border-b border-border px-4 py-2.5 lg:px-6">
        {TABS.map((t) => (
          <button
            key={t.k}
            type="button"
            onClick={() => filtrar({ vista: t.k })}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap transition-colors justify-center h-8 px-3 rounded-[7px] text-[13px] font-medium ${
              tab === t.k ? 'border border-primary bg-info-soft text-primary' : 'border border-border bg-card text-muted-foreground hover:text-foreground'
            }`}
          >
            <t.icon size={14} weight="bold" /> {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        tab === 'resumen'
          ? <div className="h-[74px] animate-pulse border-b border-border bg-muted/40" aria-busy="true" aria-label="Cargando las cifras" />
          : <div className="px-4 py-4 lg:px-6"><SkeletonTable rows={6} columns={6} className="border-0" /></div>
      ) : tab === 'resumen' ? (
        !resumen ? <EmptyState icon={Receipt} title="Sin datos" description="No hay ventas en este filtro." /> : (
          <>
            <div data-recorrido="analisis-tarjetas">
              <FranjaCifras etiqueta="Las ventas del periodo">
              <CifraFranja titulo="Ventas" cifra={String(resumen.ventas)} detalle={`${resumen.clientes} clientes`} />
              <CifraFranja titulo="Importe vendido" cifra={fmt(resumen.importe)} detalle={`ticket ${fmt(resumen.ticket_medio)}`} />
              <CifraFranja titulo="Cobrado" cifra={fmt(resumen.cobrado)} detalle={`${resumen.liquidadas} liquidadas`} />
              <CifraFranja titulo="Pendiente de cobro" cifra={fmt(resumen.pendiente)} detalle={`${resumen.con_saldo} con saldo`} />
              </FranjaCifras>
            </div>

            {/* #692: «Pendiente» ya no baja de 0. Si hay ventas cobradas por
                encima de su importe, se dice aquí, con cuántas y cuánto, en vez
                de restarlo de lo que deben las demás. */}
            {(resumen.cobrado_de_mas?.ventas ?? 0) > 0 && (
              <p role="note" data-recorrido="analisis-cobrado-de-mas" className="border-b border-border bg-warning-soft px-4 py-2.5 text-[13px] text-warning-soft-foreground lg:px-6">
                <strong>{resumen.cobrado_de_mas!.ventas}</strong>{' '}
                {resumen.cobrado_de_mas!.ventas === 1 ? 'venta tiene' : 'ventas tienen'} cobrado más que su importe:{' '}
                <strong>{fmt(resumen.cobrado_de_mas!.importe)}</strong> de más. Va dentro de «Cobrado», no resta del pendiente.
                Suele ser un cobro repetido o un importe de venta mal puesto: hay que mirarlas una a una.
              </p>
            )}

            <div data-recorrido="analisis-fraccionado" className="border-b border-border py-4 px-4 lg:px-6">
              <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Calendar size={16} aria-hidden="true" className="text-tenue" /> Cobro fraccionado</h3>
              {resumen.cuotas.total === 0 ? (
                <EmptyState icon={Calendar} title="Sin ventas fraccionadas" description="Ninguna venta de este filtro tiene plan de cuotas." />
              ) : (
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-sm">
                  {[
                    { l: 'Ventas a plazos', v: String(resumen.cuotas.ventas_con_plan), c: '' },
                    { l: 'Cuotas cobradas', v: `${resumen.cuotas.cobradas} / ${resumen.cuotas.total}`, c: 'text-emerald-600 dark:text-emerald-400' },
                    { l: 'Cuotas pendientes', v: String(resumen.cuotas.pendientes), c: 'text-orange-600 dark:text-orange-400' },
                    { l: 'Importe por cobrar', v: fmt(resumen.cuotas.importe_pendiente), c: 'text-orange-600 dark:text-orange-400' },
                    { l: 'Vencido', v: `${fmt(resumen.cuotas.importe_vencido)} · ${resumen.cuotas.vencidas} cuotas`, c: 'text-red-600 dark:text-red-400' },
                  ].map((x) => (
                    <div key={x.l} className="min-w-0">
                      <p className="text-[12px] text-muted-foreground">{x.l}</p>
                      <p className={`font-semibold tabular-nums mt-0.5 ${x.c}`}>{x.v}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )
      ) : tab === 'asesora' ? (
        asesoras.length === 0 ? <EmptyState icon={UsersThree} title="Sin ventas" description="No hay ventas en este filtro." /> : (
          <div data-recorrido="analisis-tabla">
            <div className="overflow-x-auto">
              <table className="tabla-cifras w-full border-collapse text-[13.5px]">
                <thead>
                  <tr>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Asesora</th>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-right">Ventas</th>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-right">Clientes</th>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-right">Vendido</th>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-right">Cobrado</th>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-right">Pendiente</th>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-right">Ticket medio</th>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Última venta</th>
                  </tr>
                </thead>
                <tbody>
                  {asesoras.map((a) => (
                    <tr key={String(a.user_id)} className="transition-colors hover:bg-muted/40">
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 font-semibold">
                        {a.nombre}
                        {a.role && <span className="ml-2 text-[12px] text-muted-foreground font-normal">{a.role}</span>}
                      </td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right tabular-nums">{a.ventas.toLocaleString('es-ES')}</td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right tabular-nums">{a.clientes}</td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right tabular-nums font-semibold">{fmt(a.importe)}</td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right tabular-nums text-success">{fmt(a.cobrado)}</td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right tabular-nums text-warning">{fmt(a.pendiente)}</td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right tabular-nums text-muted-foreground">{fmt(a.ticket_medio)}</td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-muted-foreground whitespace-nowrap">{fecha(a.ultima_venta)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : (
        clientes.length === 0 ? <EmptyState icon={User} title="Sin clientes" description="No hay ventas en este filtro." /> : (
          <div data-recorrido="analisis-tabla">
            <div className="overflow-x-auto">
              <table className="tabla-cifras w-full border-collapse text-[13.5px]">
                <thead>
                  <tr>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Cliente</th>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Asesora</th>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-right">Ventas</th>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-right">Importe</th>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-right">Cobrado</th>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-right">Pendiente</th>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Cuotas</th>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Última</th>
                  </tr>
                </thead>
                <tbody>
                  {clientes.map((cl) => (
                    <tr
                      key={cl.lead_id}
                      className="cursor-pointer transition-colors hover:bg-muted/40"
                      onClick={() => navigate(`/leads/${cl.lead_id}`)}
                    >
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6">
                        <div className="font-semibold">{cl.cliente || '—'}</div>
                        <div className="text-[12px] text-muted-foreground truncate max-w-[220px]">{cl.email || cl.telefono || ''}</div>
                      </td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-muted-foreground text-[12px] max-w-[160px] truncate" title={cl.asesoras || ''}>{cl.asesoras || '—'}</td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right tabular-nums">{cl.ventas}</td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right tabular-nums font-semibold">{fmt(cl.importe)}</td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right tabular-nums text-success">{fmt(cl.cobrado)}</td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right tabular-nums text-warning">{fmt(cl.pendiente)}</td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6">
                        {cl.cuotas_pendientes === 0 ? (
                          <span className="text-muted-foreground text-[12px]">—</span>
                        ) : (
                          <span className={`inline-flex items-center gap-1 text-[12px] font-semibold ${
                            cl.cuotas_vencidas > 0 ? 'text-destructive' : 'text-warning'
                          }`}>
                            {cl.cuotas_vencidas > 0 && <WarningCircle size={12} weight="fill" />}
                            {cl.cuotas_pendientes} pend. · {fmt(cl.cuotas_importe_pendiente)}
                          </span>
                        )}
                      </td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-muted-foreground whitespace-nowrap">{fecha(cl.ultima_venta)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-border text-sm">
                <span className="text-muted-foreground">
                  {(page - 1) * PER_PAGE + 1}–{Math.min(page * PER_PAGE, totalClientes)} de {totalClientes}
                </span>
                <div className="flex items-center gap-2">
                  <button type="button" disabled={page <= 1} onClick={() => setPage(Math.max(1, page - 1))}
                    className="inline-flex border border-border disabled:opacity-40 hover:bg-muted items-center justify-center gap-[7px] h-8 px-3 rounded-[7px] text-[13px] font-medium">Anterior</button>
                  <span className="text-muted-foreground tabular-nums">{page} / {totalPages}</span>
                  <button type="button" disabled={page >= totalPages} onClick={() => setPage(Math.min(totalPages, page + 1))}
                    className="inline-flex border border-border disabled:opacity-40 hover:bg-muted items-center justify-center gap-[7px] h-8 px-3 rounded-[7px] text-[13px] font-medium">Siguiente</button>
                </div>
              </div>
            )}
          </div>
        )
      )}
    </Pantalla>
  );
}
