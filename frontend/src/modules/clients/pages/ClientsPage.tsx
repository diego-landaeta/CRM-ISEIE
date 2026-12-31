import { sinGestor } from '@/shared/lib/altaAutomatica';
import Persona from '@/shared/components/ui/Persona';
import { useCallback, useEffect, useRef, useState, lazy, Suspense } from 'react';
import { useNavigate } from 'react-router-dom';
import { abrirChatCrm } from '@/shared/lib/abrirChatCrm';
import {
  DownloadSimple,
  EnvelopeSimple,
  Prohibit,
  Trash,
  UserCheck,
  WhatsappLogo,
} from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { useProjectContext } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import usePermission from '@/shared/hooks/usePermission';
import { ROLES_DE_GESTORA } from '@/shared/lib/roles';
import useUrlFilters from '@/shared/hooks/useUrlFilters';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { Badge } from '@/shared/components/ui/badge';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
// El recorrido guiado de la pantalla (#619, gemela de CRM#941).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import ComoVoy from '@/modules/reports/components/ComoVoy';
import EmptyState from '@/shared/components/ui/EmptyState';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import { toast } from '@/shared/hooks/useToast';
import type { Client } from '@/shared/types';
import ClientsFiltersBar from '../components/ClientsFiltersBar';
import { useSuspensionesMoodleEncendidas } from '@/shared/lib/suspensionesMoodle';
import { diasHasta, hoyEnMadrid } from '@/shared/lib/fechas';

const SoftDeleteDialog = lazy(() => import('@/modules/leads/components/SoftDeleteDialog'));

function formatDate(date: string | null | undefined): string {
  if (!date) return '—';
  return new Date(`${date.slice(0, 10)}T12:00:00`).toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
}

function cleanPhone(phone: string | null | undefined): string {
  return (phone || '').replace(/[^\d]/g, '');
}

function exportCSV(clients: Client[], filename: string): void {
  const rows = [
    [
      'Nombre',
      'Email',
      'Teléfono',
      'Gestora',
      'Programa',
      'Cuotas totales',
      'Cuotas pagadas',
      'Cuotas pendientes',
      'Pagos registrados',
      'Próximo vencimiento',
      'Último contacto',
    ],
    ...clients.map((item) => [
      item.nombre || '',
      item.email || '',
      item.telefono || '',
      item.responsable_nombre || sinGestor(item, ''),
      (item.programas || []).join(' · '),
      Number(item.total_cuotas) || 0,
      Number(item.cuotas_pagadas) || 0,
      Number(item.cuotas_pendientes) || 0,
      Number(item.total_pagos) || 0,
      item.proximo_vencimiento ? item.proximo_vencimiento.slice(0, 10) : '',
      item.last_interaction_at ? item.last_interaction_at.slice(0, 10) : '',
    ]),
  ];
  const csv = rows
    .map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))
    .join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

interface QuickActionsProps {
  client: Client;
  onDelete?: (client: Client) => void;
}

function QuickActions({ client: item, onDelete }: QuickActionsProps) {
  const irA = useNavigate();

  // El chat se abre DENTRO del CRM: antes esto salia a wa.me en otra pestaña y
  // no quedaba registro de que se hubiera escrito.
  async function abrirAqui() {
    const destino = await abrirChatCrm({ leadId: item.id, telefono: item.telefono });
    if (!destino) {
      toast({
        title: 'No se ha podido abrir el chat',
        description: 'Comprueba en WhatsApp / Conexión que tu número sigue enlazado.',
        variant: 'destructive',
      });
      return;
    }
    irA(destino);
  }

  const whatsapp = item.telefono ? cleanPhone(item.telefono) : null;
  return (
    <div className="flex items-center justify-end gap-0.5" onClick={(event) => event.stopPropagation()}>
      {whatsapp && (
        <button
          type="button"
          onClick={abrirAqui}
          title="Abrir el chat en el CRM"
          aria-label="Abrir el chat en el CRM"
          className="p-1.5 rounded hover:bg-success-soft text-muted-foreground hover:text-success-soft-foreground transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40"
        >
          <WhatsappLogo size={14} />
        </button>
      )}
      {item.email && (
        <a
          href={`mailto:${item.email}`}
          title="Email"
          aria-label="Enviar email"
          className="p-1.5 rounded hover:bg-warning-soft text-muted-foreground hover:text-warning-soft-foreground transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40"
        >
          <EnvelopeSimple size={14} />
        </a>
      )}
      {onDelete && (
        <button
          type="button"
          onClick={() => onDelete(item)}
          title="Eliminar cliente"
          aria-label="Eliminar cliente"
          className="p-1.5 rounded hover:bg-destructive-soft text-muted-foreground hover:text-destructive transition-colors focus:outline-none focus:ring-2 focus:ring-destructive/40"
        >
          <Trash size={14} />
        </button>
      )}
    </div>
  );
}

function ProgramsCell({ programs, className = 'max-w-[13rem] 2xl:max-w-[20rem]' }: { programs?: string[]; className?: string }) {
  if (!programs?.length) return <span className="text-tenue">Sin programa</span>;
  return (
    <span className={`flex items-center gap-1.5 ${className}`} title={programs.join(' · ')}>
      <span className="truncate">{programs[0]}</span>
      {programs.length > 1 && <span className="shrink-0 text-tenue">+{programs.length - 1}</span>}
    </span>
  );
}

/** Por dónde va con sus cuotas: cuántas ha pagado, con su barra, y los pagos registrados. */
function InstallmentsCell({ client: item }: { client: Client }) {
  const total = Number(item.total_cuotas) || 0;
  const paid = Number(item.cuotas_pagadas) || 0;
  const pending = Number(item.cuotas_pendientes) || 0;
  const pagos = Number(item.total_pagos) || 0;
  const textoPagos = `${pagos} ${pagos === 1 ? 'pago' : 'pagos'}`;

  if (total === 0) return <span className="text-tenue">Sin plan · {textoPagos}</span>;

  return (
    <div className="w-32" title={`${paid} pagadas · ${pending} pendientes · ${textoPagos}`}>
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span>{paid} de {total}</span>
        <span className="text-xs text-tenue">{textoPagos}</span>
      </div>
      <div aria-hidden="true" className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-success" style={{ width: `${Math.min(100, (paid / total) * 100)}%` }} />
      </div>
    </div>
  );
}

/** La primera cuota sin cobrar. Si ya pasó, en rojo y diciéndolo; si es esta semana, en ámbar. */
function ProximoVencimiento({ fecha }: { fecha?: string | null }) {
  if (!fecha) return <span className="text-tenue">—</span>;
  const dias = diasHasta(fecha);
  if (dias !== null && dias < 0) {
    return <Badge variant="destructive" title="Esta cuota ya ha vencido y no consta cobrada">Vencida · {formatDate(fecha)}</Badge>;
  }
  if (dias !== null && dias <= 7) return <Badge variant="aviso">{formatDate(fecha)}</Badge>;
  return <span className="text-muted-foreground">{formatDate(fecha)}</span>;
}

/** En la fila: sigue con una suspensión en Moodle (gemela de CRM#531), sin género (QA del
 * 25/11/2026: «Suspendido en Moodle» lo decía en masculino a todas). El motivo, en su ficha. */
function SuspendidoEnMoodle() {
  return (
    <span className="mt-0.5 inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-destructive-soft px-1.5 py-0.5 text-[11px] font-semibold text-destructive-soft-foreground">
      <Prohibit size={10} weight="bold" aria-hidden /> Suspensión en Moodle
    </span>
  );
}

export default function ClientsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isSuperadmin = user?.role === 'superadmin';
  const { activeProject } = useProjectContext() as {
    activeProject: { id?: number | null; nombre?: string };
  };

  const [urlFilters, setUrlFilters] = useUrlFilters({
    q: '',
    resp: '',
    prod: '',
    cuotas: '',
    // Gemela de CRM#531: 'suspendidos' = solo los que siguen suspendidos en Moodle (server-side).
    moodle: '',
    sort: 'nombre',
    page: 1,
  });
  const {
    q: search,
    resp: filterResp,
    prod: filterProducto,
    cuotas: filterInstallments,
    moodle: filtroMoodle,
    sort: sortBy,
    page,
  } = urlFilters as {
    q: string;
    resp: string;
    prod: string;
    cuotas: string;
    moodle: string;
    sort: string;
    page: number;
  };
  // Con SUSPENSIONES_MOODLE_EN_PRODUCCION apagado, el filtro ni sale ni se manda.
  const conSuspensiones = useSuspensionesMoodleEncendidas();
  const filterMoodle = conSuspensiones ? filtroMoodle : '';

  const setSearch = useCallback(
    (value: string) => setUrlFilters({ q: value, page: 1 }),
    [setUrlFilters],
  );
  const setFilterResp = useCallback(
    (value: string) => setUrlFilters({ resp: value, page: 1 }),
    [setUrlFilters],
  );
  const setFilterProducto = useCallback(
    (value: string) => setUrlFilters({ prod: value, page: 1 }),
    [setUrlFilters],
  );
  const setFilterInstallments = useCallback(
    (value: string) => setUrlFilters({ cuotas: value, page: 1 }),
    [setUrlFilters],
  );
  const setFilterMoodle = useCallback(
    (value: string) => setUrlFilters({ moodle: value, page: 1 }),
    [setUrlFilters],
  );
  const setSortBy = useCallback(
    (value: string) => setUrlFilters({ sort: value, page: 1 }),
    [setUrlFilters],
  );
  const setPage = useCallback(
    (value: number) => setUrlFilters({ page: value }),
    [setUrlFilters],
  );

  const [clients, setClients] = useState<Client[]>([]);
  const [totalBackend, setTotalBackend] = useState(0);
  const [loading, setLoading] = useState(true);
  const [gestores, setGestores] = useState<Array<{ id: number; nombre: string }>>([]);
  const [productos, setProductos] = useState<Array<{ id: number; nombre: string }>>([]);
  const [debouncedSearch, setDebouncedSearch] = useState(search);
  const [deleteClient, setDeleteClient] = useState<Client | null>(null);
  const PAGE_SIZE = 500;

  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => setDebouncedSearch(search), 350);
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, [search]);

  // Por permiso y alcance, no por rol (Diego, 25/11/2026): a la líder de equipo
  // no le salía el filtro. Las gestoras y las líderes de equipo (que también venden).
  const { veGestoras } = usePermission();
  useEffect(() => {
    if (!veGestoras) return;
    if (!activeProject?.id) {
      setGestores([]);
      return;
    }
    // alcance=comercial: a quien lleva un equipo, solo su equipo (QA 09/11/2026).
    Promise.all(ROLES_DE_GESTORA.map((rol) => client
      .get(`/users?active=true&role=${rol}&projectId=${activeProject.id}&limit=100&alcance=comercial`)
      .then((response) => (response.success ? (response.data as Array<{ id: number; nombre: string }>) || [] : []))
      .catch(() => [] as Array<{ id: number; nombre: string }>)))
      .then((listas) => setGestores(listas.flat().sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))));
  }, [veGestoras, activeProject?.id]);

  useEffect(() => {
    // Con «Todos» (-1) no hay un catálogo que pedir: era un 400 en cada visita (25/11).
    if (!(Number(activeProject?.id) > 0)) {
      setProductos([]);
      return;
    }
    client
      .get(`/products?projectId=${activeProject.id}&limit=500`)
      .then((response) => {
        if (response.success) {
          setProductos((response.data as Array<{ id: number; nombre: string }>) || []);
        }
      })
      .catch(() => setProductos([]));
  }, [activeProject?.id]);

  const abortRef = useRef<AbortController | null>(null);
  const fetchClients = useCallback(async () => {
    if (!activeProject?.id) {
      setClients([]);
      setTotalBackend(0);
      setLoading(false);
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);

    try {
      const params = new URLSearchParams({
        projectId: String(activeProject.id),
        conConversion: 'true',
        page: String(page),
        limit: String(PAGE_SIZE),
      });
      // Recortado antes de mandarlo: el nombre pegado desde WhatsApp trae
      // espacios y el backend buscaba "% Javier%", que no casa con nadie.
      if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
      if (filterResp === 'unassigned') params.set('unassigned', 'true');
      else if (filterResp) params.set('responsableId', filterResp);
      if (filterProducto) params.set('productId', filterProducto);
      if (filterInstallments) params.set('installmentStatus', filterInstallments);
      if (filterMoodle === 'suspendidos') params.set('suspendidoMoodle', 'true');

      const response = await client.get(`/leads?${params.toString()}`, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (response.success) {
        setClients((response.data as Client[]) || []);
        setTotalBackend(
          Number((response as { pagination?: { total?: number } }).pagination?.total) || 0,
        );
      }
    } catch (error: unknown) {
      const requestError = error as { name?: string; message?: string };
      if (requestError?.name === 'AbortError') return;
      toast({
        title: 'Error',
        description: requestError?.message || 'No se pudieron cargar los clientes',
        variant: 'destructive',
      });
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [
    activeProject?.id,
    page,
    debouncedSearch,
    filterResp,
    filterProducto,
    filterInstallments,
    filterMoodle,
  ]);

  useEffect(() => {
    fetchClients();
    return () => abortRef.current?.abort();
  }, [fetchClients]);

  const sortedClients = [...clients].sort((a, b) => {
    if (sortBy === 'pagos') {
      return (Number(b.total_pagos) || 0) - (Number(a.total_pagos) || 0);
    }
    if (sortBy === 'cuotas_pendientes') {
      return (Number(b.cuotas_pendientes) || 0) - (Number(a.cuotas_pendientes) || 0);
    }
    if (sortBy === 'proximo_vencimiento') {
      const aDue = a.proximo_vencimiento
        ? new Date(a.proximo_vencimiento).getTime()
        : Number.POSITIVE_INFINITY;
      const bDue = b.proximo_vencimiento
        ? new Date(b.proximo_vencimiento).getTime()
        : Number.POSITIVE_INFINITY;
      return aDue - bDue;
    }
    return (a.nombre || '').localeCompare(b.nombre || '', 'es', { sensitivity: 'base' });
  });

  const hasActiveFilters = Boolean(
    search.trim() || filterResp || filterProducto || filterInstallments || filterMoodle,
  );
  const totalPages = Math.max(1, Math.ceil(totalBackend / PAGE_SIZE));

  return (
    /* El margen de scroll de lo que señala el recorrido (#619): que la barra
       fija de arriba no tape el principio de lo señalado. */
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Clientes"
        subtitle={`Lista de clientes en ${activeProject?.nombre || 'el proyecto'} — ${
          hasActiveFilters ? `${totalBackend} encontrados` : `${totalBackend} clientes`
        }`}
        actions={<VerRecorrido id="clientes" listo={!loading} />}
      />

      {/* Como va quien mira: su puesto en ventas y su tasa de
          conversion del mes. */}
      {/* El ranking de gestoras no es el proceso comercial: sin PROCESO_EN_PRUEBAS
          (Diego, 22/10/2026; ver DashboardPage). */}
      <div className="border-b border-border px-4 py-3 empty:hidden lg:px-6 [&>*]:!rounded-none [&>*]:!border-0 [&>*]:!bg-transparent [&>*]:!p-0">
        <ComoVoy compacto />
      </div>

      {/* El buscador, los filtros y el CSV: un solo paso del recorrido (#619). */}
      <div data-recorrido="clientes-filtros" className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card px-4 py-2.5 lg:px-6">
        <ClientsFiltersBar
          user={user}
          search={search}
          setSearch={setSearch}
          filterResp={filterResp}
          setFilterResp={setFilterResp}
          filterProducto={filterProducto}
          setFilterProducto={setFilterProducto}
          filterInstallments={filterInstallments}
          setFilterInstallments={setFilterInstallments}
          sortBy={sortBy}
          setSortBy={setSortBy}
          gestores={gestores}
          productos={productos}
          totalBackend={totalBackend}
          filterMoodle={filterMoodle}
          setFilterMoodle={conSuspensiones ? setFilterMoodle : undefined}
        />
        {sortedClients.length > 0 && (
          <button
            type="button"
            onClick={() => exportCSV(
              sortedClients,
              `clientes-${activeProject?.nombre || 'crm'}-${hoyEnMadrid()}.csv`,
            )}
            title="Exportar CSV"
            aria-label="Exportar clientes a CSV"
            className="flex h-8 flex-shrink-0 items-center gap-1.5 rounded-[7px] border border-border bg-card px-3 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <DownloadSimple size={16} />
            <span className="hidden sm:inline">CSV</span>
          </button>
        )}
      </div>

      <div data-recorrido="clientes-lista" className="overflow-hidden border-b border-border bg-card">
        {loading ? (
          <SkeletonTable rows={8} columns={6} className="border-0 rounded-none" />
        ) : sortedClients.length === 0 ? (
          <EmptyState
            icon={UserCheck}
            title="Sin clientes"
            description="No hay clientes que coincidan con los filtros seleccionados"
          />
        ) : (
          <>
            {/* Como en Cobros: la persona con su correo y su teléfono, una barra para las cuotas y
                una etiqueta solo en lo que vence. Las acciones salen en el sitio de «Último
                contacto» al pasar el ratón o al llegar con el teclado. */}
            <div className="hidden md:block">
              <Tabla>
                <thead>
                  <tr>
                    <Th>Cliente</Th>
                    <Th>Programa</Th>
                    <Th>Gestora</Th>
                    <Th>Cuotas</Th>
                    <Th>Próximo vencimiento</Th>
                    <Th numero className="pr-6">Último contacto</Th>
                  </tr>
                </thead>
                <tbody>
                  {sortedClients.map((item) => (
                    <Fila
                      key={item.id}
                      className="group cursor-pointer focus-within:bg-muted/40"
                      onClick={() => navigate(`/clients/${item.id}`)}
                    >
                      <Td className="py-2">
                        <Persona
                          nombre={item.nombre}
                          debajo={[item.email, item.telefono].filter(Boolean).join(' · ') || undefined}
                          anchoClassName="max-w-[15rem] 2xl:max-w-[22rem]"
                        />
                        {item.suspendido_moodle && <div className="pl-[42px]"><SuspendidoEnMoodle /></div>}
                      </Td>
                      <Td><ProgramsCell programs={item.programas} /></Td>
                      <Td className="text-muted-foreground">{item.responsable_nombre || sinGestor(item, 'Sin gestora')}</Td>
                      <Td><InstallmentsCell client={item} /></Td>
                      <Td><ProximoVencimiento fecha={item.proximo_vencimiento} /></Td>
                      <Td className="min-w-32 pr-6 text-right">
                        <span className="text-muted-foreground group-hover:hidden group-focus-within:hidden">
                          {item.last_interaction_at ? formatDate(item.last_interaction_at) : 'Sin contacto'}
                        </span>
                        <span className="hidden justify-end group-hover:flex group-focus-within:flex">
                          <QuickActions client={item} onDelete={isSuperadmin ? setDeleteClient : undefined} />
                        </span>
                      </Td>
                    </Fila>
                  ))}
                </tbody>
              </Tabla>
            </div>

            <div className="md:hidden divide-y divide-border">
              {sortedClients.map((item) => (
                <div
                  key={item.id}
                  onClick={() => navigate(`/clients/${item.id}`)}
                  className="cursor-pointer space-y-2.5 px-4 py-3.5 transition-colors active:bg-muted/40"
                >
                  <div className="flex items-start justify-between gap-2">
                    <Persona nombre={item.nombre} debajo={item.email} className="flex-1" />
                    <QuickActions client={item} onDelete={isSuperadmin ? setDeleteClient : undefined} />
                  </div>
                  {item.suspendido_moodle && <SuspendidoEnMoodle />}
                  <ProgramsCell programs={item.programas} className="max-w-full text-sm" />
                  <div className="flex items-end justify-between gap-3 text-sm">
                    <InstallmentsCell client={item} />
                    {item.proximo_vencimiento && <ProximoVencimiento fecha={item.proximo_vencimiento} />}
                  </div>
                  <div className="flex items-center justify-between gap-3 text-xs text-tenue">
                    <span className="truncate">{item.responsable_nombre || sinGestor(item, 'Sin gestora')}</span>
                    <span className="shrink-0">
                      {item.last_interaction_at ? `Contacto: ${formatDate(item.last_interaction_at)}` : 'Sin contacto'}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {totalBackend > PAGE_SIZE && (
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-border text-xs lg:px-6">
            <span className="text-muted-foreground">
              Página <strong className="text-foreground">{page}</strong> de{' '}
              <strong className="text-foreground">{totalPages}</strong> · {totalBackend} clientes
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage(Math.max(1, page - 1))}
                disabled={page <= 1 || loading}
                className="h-8 px-3 rounded-md border border-border bg-card hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed font-semibold"
              >
                ← Anterior
              </button>
              <button
                type="button"
                onClick={() => setPage(Math.min(totalPages, page + 1))}
                disabled={page >= totalPages || loading}
                className="h-8 px-3 rounded-md border border-border bg-card hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed font-semibold"
              >
                Siguiente →
              </button>
            </div>
          </div>
        )}
      </div>

      <Suspense fallback={null}>
        <SoftDeleteDialog
          open={!!deleteClient}
          lead={deleteClient}
          onClose={() => setDeleteClient(null)}
          onDeleted={() => {
            setClients((current) => current.filter((item) => item.id !== deleteClient?.id));
            setTotalBackend((current) => Math.max(0, current - 1));
            setDeleteClient(null);
            toast({ title: 'Cliente eliminado' });
          }}
        />
      </Suspense>
    </Pantalla>
  );
}
