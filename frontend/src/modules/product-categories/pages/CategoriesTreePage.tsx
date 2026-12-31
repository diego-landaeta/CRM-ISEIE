import usePermission from '@/shared/hooks/usePermission';
import PageHeader from '@/shared/components/ui/PageHeader';
import { useEffect, useId, useRef, useState, useMemo } from 'react';
// TODO: el hermano usa `useProject` desde `@/shared/hooks/useProject` (no existe en
// CRM-ISEIE). Usamos `useProjectContext` del provider canonico de este repo.
import { useProjectContext } from '@/contexts/ProjectContext';
import {
  getTree,
  createCategory,
  updateCategory,
  deleteCategory,
  getCurrentSyncStatus,
  startWcSync,
  type CategoryNode,
  type WcRunStatus,
} from '../api/categories.api';
import {
  CaretDown,
  CaretRight,
  Plus,
  Pencil,
  Trash,
  MagnifyingGlass,
  ArrowsClockwise,
  TreeStructure,
  X,
} from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import { useConfirm } from '@/shared/components/ui/useConfirm';
import { useModalAccesible } from '@/shared/hooks/useDialogA11y';
import Portal from '@/shared/components/ui/portal';
import EmptyState from '@/shared/components/ui/EmptyState';
// El recorrido guiado de la pantalla (#619, tanda I).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import FilaFiltros from '@/shared/components/ui/FilaFiltros';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { Badge } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';
import { inputClass } from '@/shared/lib/ui';

type SourceFilter = 'all' | 'manual' | 'wc' | 'wp_menu';

interface CategoryFormState {
  mode: 'create' | 'edit';
  id?: number;
  parent_id: number | null;
  parent_name?: string;
  nombre: string;
}

// De dónde sale cada categoría, dicho con palabras.
const ORIGEN: Record<string, string> = { manual: 'Manual', wc: 'WooCommerce', wp_menu: 'Menú WP' };

// Los avisos de la pantalla: una tira de borde a borde.
const AVISO = 'border-b border-border px-4 py-2.5 text-sm lg:px-6';

function NodeRow({
  node,
  depth,
  search,
  hideEmpty,
  sourceFilter,
  onCreate,
  onEdit,
  onDelete,
}: {
  node: CategoryNode;
  depth: number;
  search: string;
  hideEmpty: boolean;
  sourceFilter: SourceFilter;
  onCreate: (parent: CategoryNode) => void;
  onEdit: (node: CategoryNode) => void;
  onDelete: (node: CategoryNode) => void;
}) {
  const [open, setOpen] = useState(depth < 2);
  const hasChildren = node.children.length > 0;

  // Filtros: si este nodo no matchea pero algún descendiente sí, aún lo mostramos
  const matchesSelf =
    (!search || node.nombre.toLowerCase().includes(search.toLowerCase())) &&
    (!hideEmpty || node.productos_count > 0 || hasChildren) &&
    (sourceFilter === 'all' || node.source === sourceFilter);

  const visibleChildren = node.children.filter((c) =>
    nodeMatchesRecursive(c, search, hideEmpty, sourceFilter),
  );

  if (!matchesSelf && visibleChildren.length === 0) return null;

  return (
    <div>
      <div
        className="group flex flex-wrap items-center gap-x-2 gap-y-1 py-2 border-b border-border/60 pr-4 text-sm hover:bg-muted/40 sm:py-1 lg:pr-6"
        style={{ paddingLeft: `${Math.min(depth, 5) * 22 + 14}px` }}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-label={open ? `Plegar ${node.nombre}` : `Desplegar ${node.nombre}`}
            aria-expanded={open}
            className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted"
          >
            {open ? <CaretDown size={14} aria-hidden="true" /> : <CaretRight size={14} aria-hidden="true" />}
          </button>
        ) : (
          <span className="inline-block h-6 w-6 flex-shrink-0" aria-hidden="true" />
        )}
        <span className="min-w-[8rem] flex-1 font-medium truncate">{node.nombre}</span>
        {node.productos_count > 0 && (
          <span className="text-xs tabular-nums text-muted-foreground">
            {node.productos_count} {node.productos_count === 1 ? 'producto' : 'productos'}
          </span>
        )}
        <Badge variant={node.source === 'manual' ? 'secondary' : 'default'}>{ORIGEN[node.source] || node.source}</Badge>
        <div className="ml-auto flex items-center gap-1 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100 transition-opacity">
          <button
            type="button"
            title="Crear subcategoría"
            aria-label={`Crear subcategoría en ${node.nombre}`}
            onClick={() => onCreate(node)}
            className="inline-flex h-8 w-8 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Plus size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            title="Editar"
            aria-label={`Editar ${node.nombre}`}
            onClick={() => onEdit(node)}
            className="inline-flex h-8 w-8 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Pencil size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            title="Borrar"
            aria-label={`Borrar ${node.nombre}`}
            onClick={() => onDelete(node)}
            className="inline-flex h-8 w-8 items-center justify-center rounded text-muted-foreground hover:bg-destructive-soft hover:text-destructive-soft-foreground"
          >
            <Trash size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
      {hasChildren && open && (
        <div>
          {visibleChildren.map((child) => (
            <NodeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              search={search}
              hideEmpty={hideEmpty}
              sourceFilter={sourceFilter}
              onCreate={onCreate}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function nodeMatchesRecursive(
  node: CategoryNode,
  search: string,
  hideEmpty: boolean,
  sourceFilter: SourceFilter,
): boolean {
  const self =
    (!search || node.nombre.toLowerCase().includes(search.toLowerCase())) &&
    (!hideEmpty || node.productos_count > 0 || node.children.length > 0) &&
    (sourceFilter === 'all' || node.source === sourceFilter);
  if (self) return true;
  return node.children.some((c) => nodeMatchesRecursive(c, search, hideEmpty, sourceFilter));
}

function FormModal({
  state,
  onCancel,
  onSubmit,
  saving,
}: {
  state: CategoryFormState;
  onCancel: () => void;
  onSubmit: (nombre: string) => void;
  saving: boolean;
}) {
  const [nombre, setNombre] = useState(state.nombre);
  const isEdit = state.mode === 'edit';
  const ref = useRef<HTMLDivElement>(null);
  const tituloId = useId();
  useModalAccesible(ref, { open: true, onClose: onCancel, bloqueado: saving });

  return (
    <Portal>
      <div className="fixed inset-0 !m-0 z-[80] flex items-end justify-center sm:items-center sm:p-4">
        <div className="fixed inset-0 !m-0 bg-black/40" aria-hidden="true" onClick={() => { if (!saving) onCancel(); }} />
        <div
          ref={ref}
          role="dialog"
          aria-modal="true"
          aria-labelledby={tituloId}
          className="relative w-full rounded-t-2xl border-t border-border bg-card sm:max-w-md sm:rounded-2xl sm:border"
        >
          <div className="space-y-4 p-4 sm:p-6">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <h2 id={tituloId} className="text-base font-semibold">
                  {isEdit ? 'Editar categoría' : state.parent_id ? 'Nueva subcategoría' : 'Nueva categoría raíz'}
                </h2>
                {state.parent_name && <p className="mt-1 text-sm text-muted-foreground">Bajo: {state.parent_name}</p>}
              </div>
              <button type="button" onClick={onCancel} disabled={saving} aria-label="Cerrar"
                className="-mr-2 -mt-1 grid h-8 w-8 flex-none place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <div>
              <label htmlFor="categoria-nombre" className="mb-1 block text-sm font-medium">Nombre</label>
              <input
                id="categoria-nombre"
                data-autofocus
                type="text"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && nombre.trim()) onSubmit(nombre.trim());
                }}
                className={inputClass}
                placeholder="Ej: Adicciones y conductas compulsivas"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 border-t border-border px-4 py-3 sm:px-6 max-sm:[&>button]:h-10 max-sm:[&>button]:flex-1">
            <Button variant="outline" onClick={onCancel} disabled={saving}>Cancelar</Button>
            <Button onClick={() => { if (nombre.trim()) onSubmit(nombre.trim()); }} disabled={!nombre.trim() || saving}>
              {saving ? 'Guardando…' : isEdit ? 'Guardar' : 'Crear'}
            </Button>
          </div>
        </div>
      </div>
    </Portal>
  );
}

export default function CategoriesTreePage() {
  const { activeProject } = useProjectContext();
  const { can } = usePermission();
  const [tree, setTree] = useState<CategoryNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filtros
  const [search, setSearch] = useState('');
  const [hideEmpty, setHideEmpty] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');

  // Form modal
  const [form, setForm] = useState<CategoryFormState | null>(null);
  const [saving, setSaving] = useState(false);

  // Sync status (polling)
  // TODO: depende del modulo `woocommerce` no portado todavia. Mientras no exista,
  // el polling devolvera 404 y el banner permanecera oculto.
  const [sync, setSync] = useState<WcRunStatus | null>(null);
  const [syncStarting, setSyncStarting] = useState(false);
  const confirm = useConfirm();

  // Sin «Ver WooCommerce» el servidor da 403 cada 30 s: no se pregunta (#631).
  const veWoo = can('woocommerce.view');
  useEffect(() => {
    if (!activeProject?.id || !veWoo) return;
    let cancel = false;
    async function tick() {
      try {
        const s = await getCurrentSyncStatus(activeProject!.id);
        if (cancel) return;
        setSync(s);
        // Si terminó (success/error) y antes estaba running → recargar árbol
        if (s && s.status !== 'running' && sync?.status === 'running') {
          await reload();
        }
      } catch { /* silencioso */ }
    }
    tick();
    const interval = setInterval(tick, sync?.status === 'running' ? 3000 : 30000);
    return () => { cancel = true; clearInterval(interval); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject?.id, sync?.status, veWoo]);

  async function handleStartSync() {
    if (!activeProject?.id) return;
    setSyncStarting(true);
    try {
      await startWcSync(activeProject.id);
      const s = await getCurrentSyncStatus(activeProject.id);
      setSync(s);
    } catch (e) {
      toast({ title: 'No se pudo iniciar el sync', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setSyncStarting(false);
    }
  }

  async function reload() {
    if (!activeProject?.id) return;
    setLoading(true);
    try {
      const data = await getTree(activeProject.id);
      setTree(data);
      setError(null);
    } catch (e) {
      setError((e as Error).message || 'Error al cargar el árbol');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject?.id]);

  function openCreateRoot() {
    setForm({ mode: 'create', parent_id: null, nombre: '' });
  }
  function openCreateChild(parent: CategoryNode) {
    setForm({ mode: 'create', parent_id: parent.id, parent_name: parent.nombre, nombre: '' });
  }
  function openEdit(node: CategoryNode) {
    setForm({ mode: 'edit', id: node.id, parent_id: node.parent_id, nombre: node.nombre });
  }
  async function handleDelete(node: CategoryNode) {
    const msg = node.children.length > 0
      ? `"${node.nombre}" tiene ${node.children.length} subcategorías. ¿Borrar de todas formas?`
      : `¿Borrar "${node.nombre}"?`;
    if (!(await confirm({ title: 'Borrar categoría', message: msg, tone: 'destructive', confirmLabel: 'Borrar' }))) return;
    try {
      await deleteCategory(node.id);
      await reload();
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' });
    }
  }
  async function handleSubmit(nombre: string) {
    if (!form || !activeProject?.id) return;
    setSaving(true);
    try {
      if (form.mode === 'create') {
        await createCategory({
          project_id: activeProject.id,
          parent_id: form.parent_id,
          nombre,
        });
      } else if (form.mode === 'edit' && form.id) {
        await updateCategory(form.id, { nombre });
      }
      setForm(null);
      await reload();
    } catch (e) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  }

  const stats = useMemo(() => {
    let total = 0;
    let productos = 0;
    function walk(n: CategoryNode[]) {
      for (const x of n) {
        total++;
        productos += x.productos_count;
        walk(x.children);
      }
    }
    walk(tree);
    return { total, productos };
  }, [tree]);

  const sincronizando = sync?.status === 'running';

  return (
    <Pantalla>
      <PageHeader
        title="Árbol de categorías"
        subtitle="Jerarquía de N niveles. Cada categoría tiene sus botones para crear una subcategoría, editarla o borrarla."
        detalle={stats.total > 0 ? `${stats.total} ${stats.total === 1 ? 'categoría' : 'categorías'} · ${stats.productos} ${stats.productos === 1 ? 'producto asignado' : 'productos asignados'}` : null}
        actions={(
          <>
          <VerRecorrido id="arbol-categorias" listo={!loading} />
          <div data-recorrido="arbol-acciones" className="flex items-center gap-2">
            <Button
              variant="ghost"
              onClick={handleStartSync}
              disabled={syncStarting || sincronizando}
              aria-label={sincronizando ? 'Sincronizando…' : 'Sincronizar WC'}
              title="Traer las categorías de WooCommerce"
              className="max-sm:w-8 max-sm:px-0"
            >
              <ArrowsClockwise size={16} aria-hidden="true" className={sincronizando ? 'animate-spin' : ''} />
              <span className="max-sm:hidden">{sincronizando ? 'Sincronizando…' : 'Sincronizar WC'}</span>
            </Button>
            <Button onClick={openCreateRoot}>
              <Plus size={16} aria-hidden="true" /> Categoría raíz
            </Button>
          </div>
          </>
        )}
      />

      {/* La sincronización: en curso o con error, un aviso; la última buena, una línea gris. */}
      {sync?.status === 'running' && (
        <p role="status" className={`${AVISO} bg-info-soft text-info-soft-foreground`}>
          Sincronización en curso · <strong>{sync.elapsed_seconds}s</strong> transcurridos
          {sync.total_fetched ? ` · ${sync.total_fetched} traídos / ${sync.total_created} nuevos / ${sync.total_updated} actualizados` : ''}
        </p>
      )}
      {sync?.status === 'success' && (
        <p className={`${AVISO} text-muted-foreground`}>
          Última sync OK · <strong className="font-medium text-foreground">{sync.total_fetched}</strong> productos
          ({sync.total_created} nuevos, {sync.total_updated} actualizados, {sync.total_skipped} omitidos)
          · {sync.elapsed_seconds}s · finalizó {new Date(sync.finished_at!).toLocaleTimeString('es-ES')}
        </p>
      )}
      {sync?.status === 'error' && (
        <p className={`${AVISO} bg-destructive-soft text-destructive-soft-foreground [overflow-wrap:anywhere]`}>
          Error en última sync: <strong>{sync.error_message || 'desconocido'}</strong>
        </p>
      )}

      <div data-recorrido="arbol-filtros">
      <FilaFiltros
        etiqueta="Filtros de las categorías"
        buscador={(
          <label className="flex h-9 w-full items-center gap-2 rounded-md border border-border bg-card px-2.5 focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/40 sm:h-8 sm:w-72">
            <MagnifyingGlass size={16} aria-hidden="true" className="shrink-0 text-tenue" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nombre…"
              aria-label="Buscar categoría"
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-tenue"
            />
          </label>
        )}
      >
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value as SourceFilter)}
          aria-label="Origen de la categoría"
          className={`${inputClass} sm:w-auto`}
        >
          <option value="all">Todos los orígenes</option>
          <option value="manual">Solo manuales</option>
          <option value="wc">Solo WC</option>
          <option value="wp_menu">Solo del menú WP</option>
        </select>
        <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={hideEmpty}
            onChange={(e) => setHideEmpty(e.target.checked)}
          />
          Ocultar vacías
        </label>
      </FilaFiltros>
      </div>

      {loading && <p className="px-4 py-4 text-sm text-muted-foreground lg:px-6">Cargando árbol…</p>}

      {error && (
        <div role="alert" className={`${AVISO} flex flex-wrap items-center gap-x-3 gap-y-2 bg-destructive-soft text-destructive-soft-foreground`}>
          <span className="min-w-0">No se ha podido cargar el árbol de categorías ({error}).</span>
          <Button variant="outline" size="sm" onClick={reload} className="text-foreground">Reintentar</Button>
        </div>
      )}

      {!loading && !error && tree.length === 0 && (
        <EmptyState
          icon={TreeStructure}
          title="Sin categorías en este proyecto."
          action={<Button variant="outline" onClick={openCreateRoot}>Crear la primera</Button>}
        />
      )}

      {!loading && tree.length > 0 && (
          <div data-recorrido="arbol-lista" className="bg-card">
            {tree
              .filter((n) => nodeMatchesRecursive(n, search, hideEmpty, sourceFilter))
              .map((node) => (
                <NodeRow
                  key={node.id}
                  node={node}
                  depth={0}
                  search={search}
                  hideEmpty={hideEmpty}
                  sourceFilter={sourceFilter}
                  onCreate={openCreateChild}
                  onEdit={openEdit}
                  onDelete={handleDelete}
                />
              ))}
          </div>
      )}

      {form && (
        <FormModal
          state={form}
          onCancel={() => setForm(null)}
          onSubmit={handleSubmit}
          saving={saving}
        />
      )}
    </Pantalla>
  );
}
