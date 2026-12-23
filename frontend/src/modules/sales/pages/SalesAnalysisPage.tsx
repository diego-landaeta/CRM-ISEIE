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
  CurrencyEur, Receipt, UsersThree, User,
  MagnifyingGlass, WarningCircle, Calendar,
} from '@phosphor-icons/react';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { Button } from '@/shared/components/ui/button';
import { RANGO_EN_GRIS, SELECT_PASTILLA } from '@/shared/lib/pastillas';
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

      {/* Las tres vistas, como pestañas subrayadas (pasada 2): ni azul lleno ni iconos. */}
      <div data-recorrido="analisis-vistas" className="flex items-end gap-0.5 overflow-x-auto border-b border-border bg-card px-2 sm:px-4 lg:px-6">
        {TABS.map((t) => (
          <button
            key={t.k}
            type="button"
            aria-pressed={tab === t.k}
            onClick={() => filtrar({ vista: t.k })}
            className={`-mb-px whitespace-nowrap border-b-2 px-2.5 py-3 text-sm font-medium transition-colors ${
              tab === t.k ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Filtros comunes a las tres vistas: pastillas en una fila, sin recuadro, y el buscador a la derecha. */}
      <div data-recorrido="analisis-filtros" className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-4 py-2.5 lg:px-6">
        {/* Los mismos atajos que en Facturacion: un solo componente para que no
            acaben comportandose distinto en cada pantalla. */}
        <RangoRapido valor={rango} alElegir={(r) => filtrar({ desde: r.from, hasta: r.to })} className={RANGO_EN_GRIS} />
        {/* Cada etiqueta con su control (#1390, como Ingresos en el #886):
            sueltos, al partirse la fila «Reparto» se quedaba al final de una y
            su desplegable saltaba a la siguiente. */}
        <span className="inline-flex items-center">
          <label className="sr-only" htmlFor="analisis-desde">Desde</label>
          <input id="analisis-desde" type="date" title="Desde" value={rango.from} onChange={(e) => filtrar({ desde: e.target.value })}
            className={SELECT_PASTILLA} />
        </span>
        <span className="inline-flex items-center">
          <label className="sr-only" htmlFor="analisis-hasta">Hasta</label>
          <input id="analisis-hasta" type="date" title="Hasta" value={rango.to} onChange={(e) => filtrar({ hasta: e.target.value })}
            className={SELECT_PASTILLA} />
        </span>
        <span className="inline-flex items-center">
          <label className="sr-only" htmlFor="analisis-compartidas">Reparto</label>
          <select
            id="analisis-compartidas"
            value={compartidas}
            onChange={(e) => filtrar({ reparto: e.target.value })}
            className={SELECT_PASTILLA}
          >
            <option value="todas">Todo el reparto</option>
            <option value="solo">Solo compartidas</option>
            <option value="enteras">Solo de una gestora</option>
          </select>
        </span>
        <form
          onSubmit={(e) => { e.preventDefault(); filtrar({ q: search.trim() }); }}
          className="flex min-w-56 flex-1 items-center justify-end gap-2"
        >
          <div className="relative w-full max-w-64">
            <MagnifyingGlass size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              aria-label="Buscar por cliente, email o programa"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cliente, email, programa o ID de ficha…"
              className="h-8 w-full rounded-md border border-border bg-card pl-8 pr-2 text-[13px]"
            />
          </div>
          <Button type="submit" variant="outline">
            Buscar
          </Button>
        </form>
        {(rango.from || rango.to || buscado || compartidas !== 'todas') && (
          <button
            type="button"
            // Limpia también la dirección. La vista se queda: no es un filtro.
            onClick={() => { setSearch(''); setFiltros({ desde: '', hasta: '', q: '', reparto: 'todas', pagina: '' }); }}
            className="text-[13px] text-primary hover:underline whitespace-nowrap"
          >
            Quitar filtros
          </button>
        )}
      </div>

      {loading ? (
        tab === 'resumen'
          ? (
            <div role="status" aria-busy="true" className="grid grid-cols-2 border-b border-border motion-safe:animate-pulse lg:flex">
              <span className="sr-only">Cargando…</span>
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="min-w-0 flex-1 space-y-2 px-4 py-3.5 lg:px-6">
                  <div className="h-3 w-24 rounded-md bg-muted" />
                  <div className="h-5 w-20 rounded-md bg-muted" />
                </div>
              ))}
            </div>
          )
          : <div className="px-4 py-4 lg:px-6"><SkeletonTable rows={6} columns={6} /></div>
      ) : tab === 'resumen' ? (
        !resumen ? <EmptyState icon={Receipt} title="Sin datos" description="No hay ventas en este filtro." /> : (
          <>
            <FranjaCifras etiqueta="Resumen de las ventas" recorrido="analisis-tarjetas">
              <CifraFranja titulo="Ventas" cifra={String(resumen.ventas)} detalle={`${resumen.clientes} clientes`} />
              <CifraFranja titulo="Importe vendido" cifra={fmt(resumen.importe)} detalle={`ticket ${fmt(resumen.ticket_medio)}`} />
              <CifraFranja titulo="Cobrado" cifra={fmt(resumen.cobrado)} detalle={`${resumen.liquidadas} liquidadas`} />
              <CifraFranja titulo="Pendiente de cobro" cifra={fmt(resumen.pendiente)} detalle={`${resumen.con_saldo} con saldo`} />
            </FranjaCifras>

            {/* #692: «Pendiente» ya no baja de 0. Si hay ventas cobradas por
                encima de su importe, se dice aquí, con cuántas y cuánto, en vez
                de restarlo de lo que deben las demás. */}
            {(resumen.cobrado_de_mas?.ventas ?? 0) > 0 && (
              <p role="note" data-recorrido="analisis-cobrado-de-mas" className="border-b border-border bg-warning-soft px-4 py-2.5 text-xs text-warning-soft-foreground lg:px-6">
                <strong>{resumen.cobrado_de_mas!.ventas}</strong>{' '}
                {resumen.cobrado_de_mas!.ventas === 1 ? 'venta tiene' : 'ventas tienen'} cobrado más que su importe:{' '}
                <strong>{fmt(resumen.cobrado_de_mas!.importe)}</strong> de más. Va dentro de «Cobrado», no resta del pendiente.
                Suele ser un cobro repetido o un importe de venta mal puesto: hay que mirarlas una a una.
              </p>
            )}

            {/* El cobro fraccionado: su propia franja, sin cajas; solo lo vencido en rojo. */}
            <Seccion titulo="Cobro fraccionado" sinRelleno data-recorrido="analisis-fraccionado">
              {resumen.cuotas.total === 0 ? (
                <EmptyState icon={Calendar} title="Sin ventas fraccionadas" description="Ninguna venta de este filtro tiene plan de cuotas." />
              ) : (
                <FranjaCifras etiqueta="Cobro fraccionado" className="border-b-0 border-t border-border/60">
                  <CifraFranja titulo="Ventas a plazos" cifra={String(resumen.cuotas.ventas_con_plan)} />
                  <CifraFranja titulo="Cuotas cobradas" cifra={`${resumen.cuotas.cobradas} / ${resumen.cuotas.total}`} />
                  <CifraFranja titulo="Cuotas pendientes" cifra={String(resumen.cuotas.pendientes)} />
                  <CifraFranja titulo="Importe por cobrar" cifra={fmt(resumen.cuotas.importe_pendiente)} />
                  <CifraFranja
                    titulo="Vencido"
                    cifra={fmt(resumen.cuotas.importe_vencido)}
                    detalle={`${resumen.cuotas.vencidas} ${resumen.cuotas.vencidas === 1 ? 'cuota' : 'cuotas'}`}
                    tono={resumen.cuotas.vencidas > 0 ? 'peligro' : 'neutro'}
                  />
                </FranjaCifras>
              )}
            </Seccion>
          </>
        )
      ) : tab === 'asesora' ? (
        asesoras.length === 0 ? <EmptyState icon={UsersThree} title="Sin ventas" description="No hay ventas en este filtro." /> : (
          <div data-recorrido="analisis-tabla" className="border-b border-border bg-card">
            <div className="overflow-x-auto">
              <Tabla envolver={false} className="tabla-cifras">
                <thead>
                  <tr>
                    <Th>Asesora</Th>
                    <Th numero>Ventas</Th>
                    <Th numero>Clientes</Th>
                    <Th numero>Vendido</Th>
                    <Th numero>Cobrado</Th>
                    <Th numero>Pendiente</Th>
                    <Th numero>Ticket medio</Th>
                    <Th>Última venta</Th>
                  </tr>
                </thead>
                <tbody>
                  {asesoras.map((a) => (
                    <Fila key={String(a.user_id)}>
                      <Td className="font-medium">
                        {a.nombre}
                        {a.role && <span className="ml-2 text-xs font-normal text-muted-foreground">{a.role}</span>}
                      </Td>
                      <Td numero>{a.ventas.toLocaleString('es-ES')}</Td>
                      <Td numero>{a.clientes}</Td>
                      <Td numero className="font-medium">{fmt(a.importe)}</Td>
                      <Td numero>{fmt(a.cobrado)}</Td>
                      <Td numero className="text-secundario">{fmt(a.pendiente)}</Td>
                      <Td numero className="text-muted-foreground">{fmt(a.ticket_medio)}</Td>
                      <Td className="text-muted-foreground">{fecha(a.ultima_venta)}</Td>
                    </Fila>
                  ))}
                </tbody>
              </Tabla>
            </div>
          </div>
        )
      ) : (
        clientes.length === 0 ? <EmptyState icon={User} title="Sin clientes" description="No hay ventas en este filtro." /> : (
          <div data-recorrido="analisis-tabla" className="border-b border-border bg-card">
            <div className="overflow-x-auto">
              <Tabla envolver={false} className="tabla-cifras">
                <thead>
                  <tr>
                    <Th>Cliente</Th>
                    <Th>Asesora</Th>
                    <Th numero>Ventas</Th>
                    <Th numero>Importe</Th>
                    <Th numero>Cobrado</Th>
                    <Th numero>Pendiente</Th>
                    <Th>Cuotas</Th>
                    <Th>Última</Th>
                  </tr>
                </thead>
                <tbody>
                  {clientes.map((cl) => (
                    <Fila
                      key={cl.lead_id}
                      className="cursor-pointer"
                      onClick={() => navigate(`/leads/${cl.lead_id}`)}
                    >
                      <Td className="py-2">
                        <div className="font-medium">{cl.cliente || '—'}</div>
                        <div className="max-w-52 truncate text-xs text-muted-foreground">{cl.email || cl.telefono || ''}</div>
                      </Td>
                      <Td className="max-w-40 truncate text-muted-foreground" title={cl.asesoras || ''}>{cl.asesoras || '—'}</Td>
                      <Td numero>{cl.ventas}</Td>
                      <Td numero className="font-medium">{fmt(cl.importe)}</Td>
                      <Td numero>{fmt(cl.cobrado)}</Td>
                      <Td numero className="text-secundario">{fmt(cl.pendiente)}</Td>
                      <Td className="py-2">
                        {cl.cuotas_pendientes === 0 ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <span className={`inline-flex items-center gap-1 text-xs font-medium ${
                            cl.cuotas_vencidas > 0 ? 'text-destructive' : 'text-secundario'
                          }`}>
                            {cl.cuotas_vencidas > 0 && <WarningCircle size={12} weight="fill" />}
                            {cl.cuotas_pendientes} pend. · {fmt(cl.cuotas_importe_pendiente)}
                          </span>
                        )}
                      </Td>
                      <Td className="text-muted-foreground">{fecha(cl.ultima_venta)}</Td>
                    </Fila>
                  ))}
                </tbody>
              </Tabla>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm lg:px-6">
                <span className="text-muted-foreground">
                  {(page - 1) * PER_PAGE + 1}–{Math.min(page * PER_PAGE, totalClientes)} de {totalClientes}
                </span>
                <div className="flex items-center gap-2">
                  <button type="button" disabled={page <= 1} onClick={() => setPage(Math.max(1, page - 1))}
                    className="h-8 px-3 rounded-md border border-border disabled:opacity-40 hover:bg-muted">Anterior</button>
                  <span className="text-muted-foreground tabular-nums">{page} / {totalPages}</span>
                  <button type="button" disabled={page >= totalPages} onClick={() => setPage(Math.min(totalPages, page + 1))}
                    className="h-8 px-3 rounded-md border border-border disabled:opacity-40 hover:bg-muted">Siguiente</button>
                </div>
              </div>
            )}
          </div>
        )
      )}
    </Pantalla>
  );
}
