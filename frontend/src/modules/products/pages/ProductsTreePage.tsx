import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (#619, tanda M).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import NoSeHaPodidoLeer from '@/shared/components/ui/NoSeHaPodidoLeer';
import { useEffect, useState, useMemo } from 'react';
import { useProjectContext as useProject } from '@/contexts/ProjectContext';
import client from '@/shared/api/client';
import {
  getTree,
  type CategoryNode,
} from '@/modules/product-categories/api/categories.api';
import { CaretDown, CaretRight, MagnifyingGlass, Package, X } from '@phosphor-icons/react';
import EmptyState from '@/shared/components/ui/EmptyState';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { precioDe } from '../lib/precio';

// Una línea del árbol: elegida, sobre gris; el resto, solo al pasar por encima.
const LINEA = 'flex min-h-9 w-full items-center rounded-md text-sm transition-colors lg:min-h-8';
const lineaDe = (elegida: boolean) => `${LINEA} ${elegida ? 'bg-muted font-medium text-foreground' : 'hover:bg-muted/50'}`;
const BOTON_LINEA = 'min-w-0 flex-1 truncate rounded-md py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** El buscador de una columna, igual en el árbol y en la lista. */
function Buscador({ valor, onCambiar, texto, recorrido, className = '' }: {
  valor: string; onCambiar: (v: string) => void; texto: string; recorrido?: string; className?: string;
}) {
  return (
    <label data-recorrido={recorrido} className={`flex h-9 items-center gap-2 rounded-md border border-border bg-card px-2.5 focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/40 lg:h-8 ${className}`}>
      <MagnifyingGlass size={16} aria-hidden="true" className="shrink-0 text-tenue" />
      <input
        type="text"
        value={valor}
        onChange={(e) => onCambiar(e.target.value)}
        placeholder={texto}
        aria-label={texto.replace('…', '')}
        className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-tenue"
      />
    </label>
  );
}

interface Product {
  id: number;
  nombre: string;
  precio: number | null;
  moneda: string | null;
  sku: string | null;
  categoria_id: number | null;
  categoria_nombre: string | null;
  active: boolean;
}

function NodeItem({
  node,
  depth,
  selectedId,
  onSelect,
  search,
}: {
  node: CategoryNode;
  depth: number;
  selectedId: number | null;
  onSelect: (n: CategoryNode | null) => void;
  search: string;
}) {
  const [open, setOpen] = useState(depth < 2);
  const hasChildren = node.children.length > 0;

  const matchesSearch = !search || node.nombre.toLowerCase().includes(search.toLowerCase());
  const childMatches = node.children.some((c) => containsSearch(c, search));
  if (!matchesSearch && !childMatches) return null;

  const isSelected = selectedId === node.id;

  return (
    <div>
      <div className={lineaDe(isSelected)} style={{ paddingLeft: `${depth * 14 + 4}px` }}>
        {hasChildren ? (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-label={open ? `Plegar ${node.nombre}` : `Desplegar ${node.nombre}`}
            className="grid h-8 w-7 flex-none place-items-center text-muted-foreground hover:text-foreground"
          >
            {open ? <CaretDown size={12} aria-hidden="true" /> : <CaretRight size={12} aria-hidden="true" />}
          </button>
        ) : <span className="w-7 flex-none" />}
        <button
          type="button"
          onClick={() => onSelect(isSelected ? null : node)}
          aria-pressed={isSelected}
          className={BOTON_LINEA}
        >
          {node.nombre}
        </button>
        {node.productos_count > 0 && (
          <span className="px-2.5 text-xs tabular-nums text-tenue">{node.productos_count}</span>
        )}
      </div>
      {hasChildren && open && (
        <div>
          {node.children.map((c) => (
            <NodeItem key={c.id} node={c} depth={depth + 1} selectedId={selectedId} onSelect={onSelect} search={search} />
          ))}
        </div>
      )}
    </div>
  );
}

function containsSearch(node: CategoryNode, search: string): boolean {
  if (!search) return true;
  if (node.nombre.toLowerCase().includes(search.toLowerCase())) return true;
  return node.children.some((c) => containsSearch(c, search));
}

export default function ProductsTreePage() {
  const { activeProject } = useProject();
  const projectId = activeProject?.id;

  const [tree, setTree] = useState<CategoryNode[]>([]);
  const [selected, setSelected] = useState<CategoryNode | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingTree, setLoadingTree] = useState(false);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [search, setSearch] = useState('');
  const [productSearch, setProductSearch] = useState('');
  // En el móvil el árbol va plegado: abierto empujaba la lista fuera de la vista.
  const [verArbol, setVerArbol] = useState(false);

  // Cargar árbol
  const [fallo, setFallo] = useState(false);
  const [intento, setIntento] = useState(0);
  useEffect(() => {
    if (!projectId) return;
    setLoadingTree(true); setFallo(false);
    getTree(projectId)
      .then(setTree)
      .catch(() => setFallo(true))
      .finally(() => setLoadingTree(false));
  }, [projectId, intento]);

  // Cargar productos al cambiar selección
  useEffect(() => {
    if (!projectId) return;
    setLoadingProducts(true);
    const url = selected
      ? `/products?projectId=${projectId}&categoryId=${selected.id}`
      : `/products?projectId=${projectId}`;
    client
      .get(url)
      .then((res: any) => setProducts((res.data as Product[]) || []))
      .catch(() => { setProducts([]); setFallo(true); })
      .finally(() => setLoadingProducts(false));
  }, [projectId, selected, intento]);

  const filteredProducts = useMemo(() => {
    if (!productSearch) return products;
    const q = productSearch.toLowerCase();
    return products.filter(
      (p) =>
        p.nombre.toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q),
    );
  }, [products, productSearch]);

  const totalProducts = products.length;
  const hayFiltro = !!selected;
  const elegido = selected ? selected.nombre : 'Todos los productos';

  return (
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader title="Productos por categoría" actions={<VerRecorrido id="productos-arbol" />} />

      <div className="grid grid-cols-1 border-b border-border bg-card lg:grid-cols-[272px_minmax(0,1fr)]">
        {/* El árbol: columna en el PC, plegado en el móvil. */}
        <aside aria-label="Categorías" data-recorrido="productos-arbol-categorias" className="border-b border-border lg:sticky lg:top-14 lg:h-fit lg:max-h-[calc(100vh-3.5rem)] lg:overflow-y-auto lg:border-b-0">
          <div className="flex min-h-12 items-center gap-2 px-4 lg:min-h-11 lg:pl-6 lg:pr-4">
            <h2 className="text-sm font-semibold max-lg:hidden">Categorías</h2>
            <button
              type="button"
              onClick={() => setVerArbol((v) => !v)}
              aria-expanded={verArbol}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left text-sm font-semibold lg:hidden"
            >
              {verArbol ? <CaretDown size={14} aria-hidden="true" /> : <CaretRight size={14} aria-hidden="true" />}
              Categorías
            </button>
            {hayFiltro && (
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="ml-auto flex min-h-8 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
              >
                <X size={12} aria-hidden="true" /> Quitar filtro
              </button>
            )}
          </div>
          <div className={`px-3 pb-3 lg:pl-5 ${verArbol ? '' : 'max-lg:hidden'}`}>
            <Buscador valor={search} onCambiar={setSearch} texto="Buscar categoría…" recorrido="productos-arbol-buscar-categoria" className="mb-1.5" />
            <div className="max-lg:max-h-[50vh] max-lg:overflow-y-auto">
            <div className={lineaDe(!hayFiltro)}>
              <button type="button" onClick={() => setSelected(null)} aria-pressed={!hayFiltro} className={`${BOTON_LINEA} pl-2.5`}>
                Todos los productos
              </button>
            </div>
            {loadingTree && <p className="px-2.5 py-2 text-sm text-muted-foreground">Cargando…</p>}
            {!loadingTree &&
              tree.map((node) => (
                <NodeItem
                  key={node.id}
                  node={node}
                  depth={0}
                  selectedId={selected?.id ?? null}
                  onSelect={setSelected}
                  search={search}
                />
              ))}
            </div>
          </div>
        </aside>

        {/* La lista de lo elegido. */}
        <section aria-label="Productos" className="min-w-0 lg:border-l lg:border-border">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border px-4 py-2.5 lg:px-6">
            <div className="min-w-0 flex-1 basis-48">
              <h2 className="truncate text-sm font-semibold">{elegido}</h2>
              <p className="text-xs text-muted-foreground">
                {loadingProducts ? 'Cargando…' : `${totalProducts} producto${totalProducts !== 1 ? 's' : ''}`}
                {productSearch && filteredProducts.length !== totalProducts &&
                  ` · ${filteredProducts.length} coinciden con "${productSearch}"`}
              </p>
            </div>
            <Buscador valor={productSearch} onCambiar={setProductSearch} texto="Buscar producto/SKU…" recorrido="productos-arbol-buscar" className="w-full sm:w-64" />
          </div>

          {loadingProducts && (
            <p className="px-4 py-4 text-sm text-muted-foreground lg:px-6">Cargando productos…</p>
          )}

          {!loadingProducts && fallo && <NoSeHaPodidoLeer que="los productos" onReintentar={() => setIntento((n) => n + 1)} />}
          {!loadingProducts && !fallo && filteredProducts.length === 0 && (
            <EmptyState icon={Package} title={selected ? 'Esta categoría no tiene productos' : 'Sin productos'} />
          )}

          {!loadingProducts && filteredProducts.length > 0 && (
            <Tabla data-recorrido="productos-arbol-lista" className="[&_tr:last-child>td]:border-b-0">
              <thead>
                <tr>
                  <Th className="max-lg:pl-4">Nombre</Th>
                  <Th className="max-md:hidden">SKU</Th>
                  <Th className="max-md:hidden">Categoría</Th>
                  <Th numero className="max-lg:pr-4 lg:pr-6">Precio</Th>
                </tr>
              </thead>
              <tbody>
                {filteredProducts.map((p) => {
                  // En el móvil, lo de las columnas va debajo del nombre.
                  const datos = [p.categoria_nombre, p.sku].filter(Boolean).join(' · ');
                  return (
                    <Fila key={p.id}>
                      <Td className="min-w-0 whitespace-normal py-2 font-medium max-lg:pl-4">
                        <span className="[overflow-wrap:anywhere]">{p.nombre}</span>
                        {datos && <span className="mt-0.5 block text-xs font-normal text-tenue [overflow-wrap:anywhere] md:hidden">{datos}</span>}
                      </Td>
                      <Td className="text-muted-foreground max-md:hidden">{p.sku || '—'}</Td>
                      <Td className="whitespace-normal text-muted-foreground max-md:hidden">{p.categoria_nombre || '—'}</Td>
                      <Td numero className="max-lg:pr-4 lg:pr-6">
                        {precioDe(p)}
                      </Td>
                    </Fila>
                  );
                })}
              </tbody>
            </Tabla>
          )}
        </section>
      </div>
    </Pantalla>
  );
}
