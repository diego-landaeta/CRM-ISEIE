import { useEffect, useMemo, useState, lazy, Suspense } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Plus, MagnifyingGlass, Package, SquaresFour, List as ListIcon,
  Tag, CurrencyEur,
} from '@phosphor-icons/react';
import { useAuth } from '@/contexts/AuthContext';
import client from '@/shared/api/client';
import { toast } from '@/shared/hooks/useToast';
// El recorrido guiado de la pantalla (#619, tanda I).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import usePermission from '@/shared/hooks/usePermission';
import { etiquetaCatalogo, pasaFiltroCatalogo, CATALOGO_GENERAL } from '@/shared/lib/catalogoPorPais';
import { nombreDelPais } from '@/shared/lib/paises';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { conMayuscula } from '@/shared/lib/fechas';

const ProductFormDialog = lazy(() => import('../components/ProductFormDialog'));

function formatMoney(n: any, currency = 'EUR') {
  const value = Number(n || 0);
  try {
    // Con centimos: el precio del catalogo es el que se pone en la venta.
    return new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  } catch { return `${value.toFixed(2)} ${currency}`; }
}

/** «IE», «FR»: el producto viene de otra web del catálogo, con ese país. */
function EtiquetaPais({ pais }: { pais?: string | null }) {
  const e = etiquetaCatalogo(pais);
  if (!e) return null;
  return (
    <span
      title={`De la web de ${nombreDelPais(e)}`}
      className="flex-shrink-0 text-[11px] font-medium text-info-soft-foreground bg-info-soft px-1.5 py-px rounded-full"
    >
      {e}
    </span>
  );
}

export default function ProductsPage() {
  const { activeProject } = useAuth();
  const { can } = usePermission();
  const projectId = activeProject?.id;

  // En lista por defecto (rediseño, gemela de CRM#1441): una fila por producto se lee
  // de un vistazo; la cuadrícula sigue a un clic.
  const [view, setView] = useState<'grid' | 'list'>('list');
  const [search, setSearch] = useState('');
  // Filtro por web de catálogo (migración 355): '' todas, 'general' sin país, 'IE'…
  const [webFiltro, setWebFiltro] = useState('');
  const [products, setProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    setLoading(true);
    client.get('/products', { params: { projectId, limit: 200, includeInactive: true } })
      .then((r: any) => { if (!cancelled) setProducts(Array.isArray(r?.data) ? r.data : (r?.data?.data || [])); })
      .catch(() => { if (!cancelled) setProducts([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [projectId, reloadKey]);

  // El atajo «Nuevo producto» llega con ?new=1: abre el alta, como en Prospectos y Formularios.
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    setFormOpen(true);
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  async function handleCreateProduct(data: any) {
    if (!projectId) return;
    try {
      const res: any = await client.post('/products', { ...data, projectId });
      if (res?.success !== false) {
        toast({ title: 'Producto creado', description: data.nombre });
        setFormOpen(false);
        setReloadKey((k) => k + 1);
      }
    } catch (err: any) {
      toast({ title: 'Error', description: err?.message || 'No se pudo crear', variant: 'destructive' });
    }
  }

  // Los países de las otras webs del catálogo (ie./fr.) que tiene este campus.
  const paisesCatalogo = useMemo(
    () => Array.from(new Set(products.map((p) => etiquetaCatalogo(p.pais_catalogo)).filter(Boolean))).sort(),
    [products],
  );

  const filtered = useMemo(() => {
    const porWeb = products.filter((p) => pasaFiltroCatalogo(p.pais_catalogo, webFiltro));
    if (!search.trim()) return porWeb;
    const q = search.trim().toLowerCase();
    return porWeb.filter((p) =>
      (p.nombre || '').toLowerCase().includes(q) ||
      (p.sku || '').toLowerCase().includes(q)
    );
  }, [products, search, webFiltro]);

  return (
    <Pantalla>
      <PageHeader
        title="Catálogo"
        subtitle={(
          <>
          {activeProject?.nombre ? `${activeProject.nombre} · ` : ''}Productos, cursos o servicios que vendes.
          </>
        )}
        actions={(
          <>
          <div className="flex shrink-0 items-center gap-2">
          <VerRecorrido id="productos" listo={!loading} />
          <button
            type="button"
            data-recorrido="productos-nuevo"
            onClick={() => setFormOpen(true)}
            aria-label="Nuevo producto"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[7px] bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            <Plus size={14} />
            <span className="hidden sm:inline">Nuevo producto</span>
          </button>
        </div>
          </>
        )}
      />

      <div className="flex flex-col sm:flex-row sm:items-center gap-2 border-b border-border bg-card px-4 py-2.5 lg:px-6">
        <div data-recorrido="productos-buscar" className="relative flex-1 max-w-md">
          <MagnifyingGlass size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre o SKU…"
            className="w-full h-8 pl-9 pr-3 rounded-[7px] border border-border bg-card text-sm placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all"
          />
        </div>
        {paisesCatalogo.length > 0 && (
          <select
            aria-label="Web del catálogo"
            value={webFiltro}
            onChange={(e) => setWebFiltro(e.target.value)}
            className="h-8 px-2.5 rounded-[7px] border border-border bg-card text-sm self-start"
          >
            <option value="">Todas las webs</option>
            <option value={CATALOGO_GENERAL}>Web principal (sin país)</option>
            {paisesCatalogo.map((c) => <option key={c} value={c}>{c} · {nombreDelPais(c)}</option>)}
          </select>
        )}
        <div data-recorrido="productos-vista" className="flex items-center gap-0.5 self-start">
          <button
            onClick={() => setView('grid')}
            title="Vista de cuadrícula"
            className={`p-1.5 rounded-[7px] transition-colors ${view === 'grid' ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
          >
            <SquaresFour size={14} weight={view === 'grid' ? 'fill' : 'regular'} />
          </button>
          <button
            onClick={() => setView('list')}
            title="Vista de lista"
            className={`p-1.5 rounded-[7px] transition-colors ${view === 'list' ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
          >
            <ListIcon size={14} />
          </button>
        </div>
      </div>

      {loading ? (
        <div className="border-b border-border bg-card p-10 text-center text-sm text-muted-foreground">Cargando…</div>
      ) : filtered.length === 0 ? (
        <div className="border-b border-border bg-card px-4 py-12 text-center lg:px-6">
          <Package size={26} className="mx-auto mb-4 text-muted-foreground" aria-hidden />
          <h3 className="font-medium mb-1.5">
            {products.length === 0 ? 'Sin productos todavía' : 'Sin resultados para tu búsqueda'}
          </h3>
          <p className="text-sm text-muted-foreground max-w-sm mx-auto mb-4">
            {products.length === 0
              ? 'Crea tu primer producto/curso para asignar a prospectos y generar conversiones.'
              : 'Prueba con otro término o limpia la búsqueda.'}
          </p>
          {products.length === 0 && (
            <button
              type="button"
              onClick={() => setFormOpen(true)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-border text-sm font-medium hover:bg-muted transition-colors"
            >
              <Plus size={14} />
              Crear primer producto
            </button>
          )}
        </div>
      ) : view === 'grid' ? (
        <div data-recorrido="productos-lista" className="grid grid-cols-1 gap-3 border-b border-border bg-card px-4 py-4 sm:grid-cols-2 lg:grid-cols-3 lg:px-6 xl:grid-cols-4">
          {filtered.map((p) => (
            <Link
              key={p.id}
              to={`/products/${p.id}`}
              className="rounded-lg border border-border bg-card p-4 hover:border-primary/40 transition-colors flex flex-col gap-2"
            >
              <div className="aspect-video rounded-md bg-muted overflow-hidden flex items-center justify-center">
                {p.image_url ? (
                  <img src={p.image_url} alt={p.nombre} className="w-full h-full object-cover" />
                ) : (
                  <Package size={32} className="text-muted-foreground/50" />
                )}
              </div>
              <div className="flex items-start justify-between gap-2 mt-1">
                <div className="font-medium text-sm leading-tight truncate flex-1">{p.nombre}</div>
                <EtiquetaPais pais={p.pais_catalogo} />
                {p.active === false && (
                  <span className="text-[11px] font-medium text-muted-foreground bg-muted px-1.5 py-px rounded-full">Inactivo</span>
                )}
              </div>
              {p.sku && (
                <div className="text-xs text-muted-foreground inline-flex items-center gap-1">
                  <Tag size={11} />
                  {p.sku}
                </div>
              )}
              <div className="flex items-center justify-between text-xs mt-auto pt-2 border-t border-border">
                <span className="inline-flex items-center gap-1 text-muted-foreground">
                  <CurrencyEur size={11} />
                  <span className="font-medium text-foreground tabular-nums">{formatMoney(p.precio, p.moneda || 'EUR')}</span>
                </span>
                {p.modalidad && (
                  <span className="text-xs text-muted-foreground">{conMayuscula(p.modalidad)}</span>
                )}
              </div>
            </Link>
          ))}
        </div>
      ) : (
        // Sin caja (rediseño, gemela de CRM#1441): filas de borde a borde con una raya fina.
        <div data-recorrido="productos-lista" className="divide-y divide-border border-b border-border bg-card" role="list" aria-label="Productos">
          {filtered.map((p) => (
            <Link
              key={p.id}
              to={`/products/${p.id}`}
              role="listitem"
              className={`flex items-center gap-3 px-4 py-3 lg:px-6 hover:bg-muted/40 transition-colors ${p.active === false ? 'opacity-60' : ''}`}
            >
              <div className="w-10 h-10 rounded-md bg-muted overflow-hidden flex items-center justify-center flex-shrink-0">
                {p.image_url
                  ? <img src={p.image_url} alt={p.nombre} className="w-full h-full object-cover" />
                  : <Package size={18} className="text-muted-foreground/60" />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-medium text-sm truncate flex items-center gap-1.5">
                  <h3 className="truncate text-sm font-medium" title={p.nombre}>{p.nombre}</h3>
                  <EtiquetaPais pais={p.pais_catalogo} />
                  {p.active === false && (
                    <span className="flex-shrink-0 text-[11px] font-medium text-muted-foreground bg-muted px-1.5 py-px rounded-full">Inactivo</span>
                  )}
                </div>
                <div className="mt-0.5 truncate text-xs text-muted-foreground">
                  {p.sku ? `${p.sku} · ` : ''}{p.modalidad || 'sin modalidad'}
                </div>
              </div>
              <div className="text-sm font-medium tabular-nums">{formatMoney(p.precio, p.moneda || 'EUR')}</div>
            </Link>
          ))}
        </div>
      )}

      <Suspense fallback={null}>
        <ProductFormDialog open={formOpen} onClose={() => setFormOpen(false)} product={null} onSubmit={handleCreateProduct} />
      </Suspense>
    </Pantalla>
  );
}
