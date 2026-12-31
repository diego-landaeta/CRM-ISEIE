import { useEffect, useMemo, useState } from 'react';
import {
  Pulse, MagnifyingGlass, Pencil, Trash, SignIn,
  Plus, ArrowsClockwise,
} from '@phosphor-icons/react';
import client from '@/shared/api/client';
import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (#619, tanda M).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { Pantalla } from '@/shared/components/ui/Seccion';
import FilaFiltros from '@/shared/components/ui/FilaFiltros';
import Chip from '@/shared/components/ui/Chip';
import EmptyState from '@/shared/components/ui/EmptyState';
import Persona from '@/shared/components/ui/Persona';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { Button } from '@/shared/components/ui/button';

const ACTION_TYPES = [
  { id: 'all',    label: 'Todas',         icon: Pulse,   prefix: null },
  { id: 'auth',   label: 'Sesiones',      icon: SignIn,  prefix: ['login', 'logout', 'auth.'] },
  { id: 'create', label: 'Creaciones',    icon: Plus,    prefix: ['.create', '.created', 'create.'] },
  { id: 'update', label: 'Cambios',       icon: Pencil,  prefix: ['.update', '.updated', '.change', 'update.'] },
  { id: 'delete', label: 'Eliminaciones', icon: Trash,   prefix: ['.delete', '.deleted', 'delete.'] },
];

function matchKind(action, kind) {
  if (kind === 'all') return true;
  const def = ACTION_TYPES.find((t) => t.id === kind);
  if (!def?.prefix) return false;
  const a = String(action || '').toLowerCase();
  return def.prefix.some((p) => a.includes(p));
}

function iconForAction(action) {
  const a = (action || '').toLowerCase();
  if (a.includes('login') || a.includes('logout') || a.startsWith('auth')) return SignIn;
  if (a.includes('create')) return Plus;
  if (a.includes('delete')) return Trash;
  if (a.includes('update') || a.includes('change')) return Pencil;
  return Pulse;
}

function colorForAction(action) {
  const a = (action || '').toLowerCase();
  if (a.includes('login') || a.includes('logout') || a.startsWith('auth')) return 'text-info-soft-foreground bg-info-soft';
  if (a.includes('create')) return 'text-success-soft-foreground bg-success-soft';
  if (a.includes('delete')) return 'text-destructive-soft-foreground bg-destructive-soft';
  if (a.includes('update') || a.includes('change')) return 'text-warning-soft-foreground bg-warning-soft';
  return 'text-muted-foreground bg-muted';
}

function formatRelative(d) {
  if (!d) return '—';
  const diffMs = Date.now() - new Date(d).getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'ahora';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  try { return new Date(d).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' }); }
  catch { return String(d).slice(0, 10); }
}

function formatExact(d) {
  if (!d) return '';
  try {
    return new Date(d).toLocaleString('es-ES', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch { return String(d); }
}

export default function ActivityPage() {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    client.get('/users/activity-log', { params: { limit: 200, search: search || undefined } })
      .then((r) => { if (!cancelled) setItems(Array.isArray(r?.data) ? r.data : (r?.data?.items || [])); })
      .catch(() => { if (!cancelled) setItems([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [search, refreshKey]);

  const filtered = useMemo(
    () => items.filter((it) => matchKind(it.action, filter)),
    [items, filter]
  );

  return (
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Actividad"
        subtitle="Quién hizo qué y cuándo"
        actions={(
          <>
            <VerRecorrido id="actividad" />
            <Button type="button" variant="outline" size="icon" data-recorrido="actividad-actualizar" onClick={() => setRefreshKey((k) => k + 1)} aria-label="Actualizar" title="Actualizar">
              <ArrowsClockwise size={16} className={loading ? 'animate-spin' : ''} />
            </Button>
          </>
        )}
      />

      <FilaFiltros
        etiqueta="Filtros de la actividad"
        buscador={(
          <div className="relative w-full sm:w-72" data-recorrido="actividad-buscar">
            <MagnifyingGlass size={16} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por usuario, acción o recurso…"
              aria-label="Buscar"
              className="h-8 w-full rounded-md border border-border bg-card pl-8 pr-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/20"
            />
          </div>
        )}
      >
        {ACTION_TYPES.map((t, i) => (
          <Chip key={t.id} data-recorrido={i === 0 ? 'actividad-tipos' : undefined} activo={filter === t.id} aria-pressed={filter === t.id} onClick={() => setFilter(t.id)}>{t.label}</Chip>
        ))}
      </FilaFiltros>

      {loading ? (
        <div className="px-4 py-10 text-center text-sm text-muted-foreground">Cargando…</div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Pulse}
          title={items.length === 0 ? 'Sin actividad reciente' : 'Sin resultados para este filtro'}
          description={items.length === 0
            ? 'Las acciones de los usuarios aparecerán aquí conforme las realicen.'
            : 'Cambia el filtro o la búsqueda para ver el resto.'}
        />
      ) : (
        <Tabla data-recorrido="actividad-lista" className="max-md:table-fixed">
          <thead>
            <tr>
              <Th className="max-sm:first:pl-4">Usuario</Th>
              <Th className="max-md:hidden">Acción</Th>
              <Th className="max-md:hidden">Detalle</Th>
              <Th className="max-lg:hidden">IP</Th>
              <Th numero className="max-md:w-20">Cuándo</Th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((it) => {
              const Icon = iconForAction(it.action);
              const accion = (
                <span className="flex min-w-0 items-center gap-2">
                  <span className={`grid h-6 w-6 flex-shrink-0 place-items-center rounded-md ${colorForAction(it.action)}`}>
                    <Icon size={14} aria-hidden="true" />
                  </span>
                  <span className="truncate text-sm">{it.action}</span>
                </span>
              );
              const details = it.details && typeof it.details === 'object'
                ? Object.entries(it.details).slice(0, 3)
                    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
                    .join(' · ')
                : '';
              return (
                <Fila key={it.id}>
                  <Td className="py-2 max-sm:first:pl-4">
                    <Persona nombre={it.user_nombre || 'Desconocido'} debajo={it.user_email || undefined} anchoClassName="max-w-60" />
                    {/* En el móvil, la acción y su detalle van debajo del nombre. */}
                    <div className="mt-1.5 space-y-0.5 pl-[42px] md:hidden">
                      {accion}
                      {details && <p className="truncate text-xs text-muted-foreground" title={details}>{details}</p>}
                    </div>
                  </Td>
                  <Td className="max-md:hidden">{accion}</Td>
                  <Td className="max-w-80 truncate text-muted-foreground max-md:hidden" title={details}>{details || '—'}</Td>
                  <Td className="tabular-nums text-muted-foreground max-lg:hidden">{it.ip_address || '—'}</Td>
                  <Td numero className="text-muted-foreground max-md:align-top max-md:pt-3" title={formatExact(it.created_at)}>{formatRelative(it.created_at)}</Td>
                </Fila>
              );
            })}
          </tbody>
        </Tabla>
      )}
    </Pantalla>
  );
}
