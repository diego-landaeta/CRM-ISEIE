import { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLeads } from '../hooks/useLeads';
import { useWhatsappTemplates } from '../hooks/useWhatsappTemplates';
import LeadFormDialog from '../components/LeadFormDialog';
import { toast } from '@/shared/hooks/useToast';
import { useAuth } from '@/contexts/AuthContext';
import { useProjectContext } from '@/contexts/ProjectContext';
import { useProducts } from '@/modules/products/hooks/useProducts';
import client from '@/shared/api/client';
import ComoVoy from '@/modules/reports/components/ComoVoy';
// El resumen de arriba, traído de MultiCRM: las cuatro cifras y el bloque
// plegable con la salud, las siguientes acciones y los accesos.
import CifrasProspectos from '../components/CifrasProspectos';
import SaludComercial from '../components/SaludComercial';
import SiguientesAcciones from '../components/SiguientesAcciones';
import UltimoLeadAsignado from '../components/UltimoLeadAsignado';
import AccesosClave from '@/shared/components/ui/AccesosClave';
import BarraFiltros from '@/shared/components/ui/BarraFiltros';
import BloquePlegable from '@/shared/components/ui/BloquePlegable';
import {
  MagnifyingGlass,
  Plus,
  Kanban,
  GitMerge,
  CaretLeft,
  CaretRight,
  Users,
  WarningCircle,
  Notepad,
  PlugsConnected,
  CaretDown,
  Phone,
  EnvelopeSimple,
  WhatsappLogo,
  CheckCircle,
  CalendarPlus,
  DotsThreeVertical,
  Lightning,
  UploadSimple,
  ChatCircleText,
  PencilSimple,
  X,
  DownloadSimple,
  Trash,
  Flag,
  ChartLineUp,
  Receipt,
} from '@phosphor-icons/react';

const ConversionDialog = lazy(() => import('@/modules/conversions/components/ConversionDialog'));
const CsvImportDialog = lazy(() => import('../components/CsvImportDialog'));
const LeadDrawer = lazy(() => import('../components/LeadDrawer'));
const EnrollSequenceModal = lazy(() => import('../components/EnrollSequenceModal'));
const ContactedDialog = lazy(() => import('../components/ContactedDialog'));
const SoftDeleteDialog = lazy(() => import('../components/SoftDeleteDialog'));
const SpamReportDialog = lazy(() => import('../components/SpamReportDialog'));
const ExportDialog = lazy(() => import('@/shared/components/export/ExportDialog'));
const WasapiExportDialog = lazy(() => import('../components/WasapiExportDialog'));
import StatusBadge, { STATUS_LABELS } from '@/shared/components/ui/StatusBadge';
import QuickStatusChange from '../components/QuickStatusChange';
import ChannelBadge from '@/shared/components/ui/ChannelBadge';
import SearchableSelect from '@/shared/components/ui/SearchableSelect';
import MultiProjectPicker from '@/shared/components/ui/MultiProjectPicker';
import DateRangeFilter from '../components/DateRangeFilter';
import LeadFlagBadge from '../components/LeadFlagBadge';
import EmptyState from '@/shared/components/ui/EmptyState';
import LeadsFiltersBar from '../components/LeadsFiltersBar';
import QuickActions from '../components/QuickActions';
// Las dos formas de abrir a una persona, a la vista y no escondidas.
import AtajosDeFicha from '../components/AtajosDeFicha';
import ReminderQuickDialog from '../components/ReminderQuickDialog';
import BulkActionBar from '../components/BulkActionBar';
import usePermission from '@/shared/hooks/usePermission';
import { puedeEliminarLead, type LeadParaEliminar } from '../lib/puedeEliminar';
import { usePorQueNo } from '@/shared/lib/faltaPermiso';
import { etiquetaCampusPais, nombreDelPais } from '@/shared/lib/paises';
import { getLeadPriority, getPriorityStyle } from '../lib/leadPriority';
import { getLeadExportColumns } from '../lib/leadFormat';
import { yaPaso } from '@/shared/lib/fechas';
import LoQueTocaHoyYManana from '../components/LoQueTocaHoyYManana';
// El recorrido guiado de la pantalla (#611, gemela de CRM#928): señala, paso a paso, cada parte.
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { PROCESO_EN_PRUEBAS } from '@/shared/lib/enPruebas';
import { qfDelServidor } from '../lib/filtrosRapidos';
import {
  getInitials,
  getAvatarColor,
  formatDate,
  formatRelative,
  formatFecha,
  cleanPhone,
} from '../lib/leadFormat';
import PageHeader from '@/shared/components/ui/PageHeader';


function StatPill({ label, value, dot }: { label: string; value: number; dot?: string }) {
  return (
    <div className="flex items-center gap-2 px-2.5 py-1 rounded bg-muted/40 flex-shrink-0">
      {dot && <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: dot }} />}
      <span className="text-[11px] text-muted-foreground whitespace-nowrap">{label}</span>
      <span className="text-sm font-semibold tabular-nums">{value}</span>
    </div>
  );
}

type ChipTone = 'default' | 'danger' | 'warning';

function QuickChip({ active, onClick, label, count, tone = 'default' }: { active: boolean; onClick: () => void; label: string; count?: number; tone?: ChipTone }) {
  const toneActive: string = {
    default: 'bg-primary text-primary-foreground',
    danger: 'bg-destructive text-destructive-foreground',
    warning: 'bg-warning text-warning-foreground',
  }[tone];
  const toneIdleCount: string = {
    default: 'bg-primary/15 text-primary',
    danger: 'bg-destructive-soft text-destructive-soft-foreground',
    warning: 'bg-warning-soft text-warning-soft-foreground',
  }[tone];
  return (
    <button
      onClick={onClick}
      className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap inline-flex items-center gap-1.5 ${
        active ? toneActive : 'bg-muted text-muted-foreground hover:bg-muted/80'
      }`}
    >
      {label}
      {typeof count === 'number' && count > 0 && (
        <span className={`text-[10px] font-bold rounded-full px-1.5 ${active ? 'bg-white/20' : toneIdleCount}`}>{count}</span>
      )}
    </button>
  );
}

function SkeletonRow() {
  return (
    <tr className="border-b animate-pulse">
      <td className="px-5 py-3.5"><div className="flex items-center gap-2.5"><div className="w-7 h-7 rounded-full bg-muted" /><div className="w-24 h-4 bg-muted rounded" /></div></td>
      <td className="px-5 py-3.5"><div className="w-32 h-4 bg-muted rounded" /></td>
      <td className="px-5 py-3.5"><div className="w-24 h-4 bg-muted rounded" /></td>
      <td className="px-5 py-3.5"><div className="w-24 h-4 bg-muted rounded" /></td>
      <td className="px-5 py-3.5"><div className="w-16 h-4 bg-muted rounded" /></td>
      <td className="px-5 py-3.5"><div className="w-20 h-5 bg-muted rounded" /></td>
      <td className="px-5 py-3.5"><div className="w-16 h-4 bg-muted rounded" /></td>
      <td className="px-5 py-3.5"><div className="w-16 h-4 bg-muted rounded" /></td>
      <td className="px-5 py-3.5"><div className="w-20 h-4 bg-muted rounded" /></td>
      <td className="px-5 py-3.5"><div className="ml-auto w-24 h-6 bg-muted rounded" /></td>
    </tr>
  );
}

export default function LeadsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { can, veGestoras } = usePermission();
  // Eliminar: por permiso y con el alcance del servidor (CRM#1220). La lista
  // trae `puede_eliminar` en cada fila: la líder de equipo, también los de su
  // equipo; la gestora (#204), los suyos sin venta. El servidor lo vuelve a mirar.
  const puedeEliminar = (l: LeadParaEliminar) => puedeEliminarLead(l, can, user?.id);
  // Por qué no, para la papelera apagada (CRM#1341): el motivo lo trae cada fila del servidor.
  const porQueNo = usePorQueNo();
  const {
    leads, stats, total, page, totalPages,
    setPage, search, setSearch,
    filterEstado, setFilterEstado,
    filterPaso, setFilterPaso,
    filterOrigen, setFilterOrigen,
    filterPais, setFilterPais,
    filterResponsable, setFilterResponsable,
    filterProducto, setFilterProducto,
    dateFrom, dateTo, setDateRange,
    sortMode, setSortMode,
    sortDir, setSortDir,
    fetchAllForExport,
    filterDup, setFilterDup,
    filterReincidente, setFilterReincidente,
    loading, error, refetch,
  } = useLeads();

  const { activeProject, projects } = useProjectContext();
  /**
   * El ámbito para la cola: un campus, o los de la empresa.
   *
   * `-1` es «todos los proyectos», un valor interno del CRM: mandarlo pediría
   * el proyecto número menos uno. Con una empresa puesta van sus campus, que
   * es lo que el servidor sabe sumar.
   */
  const proyectoDeLaCola = activeProject?.id && activeProject.id !== -1 ? activeProject.id : null;
  const campusCsv = null;

  // Columna "Proyecto" visible siempre que el usuario tenga >1 proyecto asignado
  // (no solo en modo multi). Util para saber a qué proyecto pertenece cada lead.
  const showProjectColumn = (projects?.length || 0) > 1;
  const { products } = useProducts(activeProject?.id);

  /**
   * Los pasos del proceso, para poder filtrar por ellos con su nombre.
   *
   * Se piden al servidor y no se escriben aquí: los pasos se pueden renombrar
   * desde «Proceso comercial», y un filtro que diga «Día 2» cuando la pantalla
   * de pasos dice «Prueba social» no lo entiende nadie.
   */
  const [pasosDelProceso, setPasosDelProceso] = useState<Array<{ clave: string; nombre: string; orden: number }>>([]);
  useEffect(() => {
    if (!activeProject?.id) { setPasosDelProceso([]); return; }
    let vivo = true;
    client.get(`/proceso/pasos?projectId=${activeProject.id}`)
      .then((r: any) => {
        if (!vivo) return;
        const filas = r?.success ? (r.data || []) : [];
        setPasosDelProceso(filas.map((x: any) => ({ clave: x.clave, nombre: x.nombre, orden: x.orden })));
      })
      // Sin proceso montado no hay filtro, y ya está: no es un error que enseñar.
      .catch(() => { if (vivo) setPasosDelProceso([]); });
    return () => { vivo = false; };
  }, [activeProject?.id]);

  const { templates: waTemplates } = useWhatsappTemplates(activeProject?.id);

  // Auto-polling de leads nuevos cada 30s + detección de nuevos por id
  const lastSeenIdsRef = useRef<Set<number>>(new Set());
  const [newCount, setNewCount] = useState(0);
  useEffect(() => {
    // Inicializar set en primera carga
    if (leads.length > 0 && lastSeenIdsRef.current.size === 0) {
      lastSeenIdsRef.current = new Set(leads.map((l) => l.id));
    }
  }, [leads]);
  useEffect(() => {
    if (!activeProject?.id) return;
    const id = setInterval(() => { refetch(); }, 30000);
    return () => clearInterval(id);
  }, [activeProject?.id, refetch]);
  // Detectar nuevos tras cada refetch
  useEffect(() => {
    if (!leads.length || lastSeenIdsRef.current.size === 0) return;
    const seen = lastSeenIdsRef.current;
    const fresh = leads.filter((l) => !seen.has(l.id));
    if (fresh.length > 0) {
      setNewCount((c) => c + fresh.length);
      toast({ title: `${fresh.length} prospecto${fresh.length > 1 ? 's' : ''} nuevo${fresh.length > 1 ? 's' : ''}`, description: fresh[0].nombre });
      fresh.forEach((l) => seen.add(l.id));
    }
  }, [leads]);

  const [formOpen, setFormOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // El menú «Configurar» se cierra con Escape y pulsando fuera: antes se quedaba
  // abierto encima de la lista (QA, 07/12).
  const moreRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!moreOpen) return;
    const fuera = (e: MouseEvent) => { if (!moreRef.current?.contains(e.target as Node)) setMoreOpen(false); };
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') setMoreOpen(false); };
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', tecla); };
  }, [moreOpen]);
  const [gestores, setGestores] = useState([]);
  const [convertingLead, setConvertingLead] = useState(null);
  const [confirmingContact, setConfirmingContact] = useState(null);
  const [reminderLead, setReminderLead] = useState(null);
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [drawerLeadId, setDrawerLeadId] = useState(null);
  const [enrollLeadId, setEnrollLeadId] = useState(null);
  const [deletingLead, setDeletingLead] = useState<any>(null);
  const [reportingSpamLead, setReportingSpamLead] = useState<any>(null);
  const [exportOpen, setExportOpen] = useState(false);
  // El listado va paginado; el export debe llevarse TODO lo filtrado.
  const [exportRows, setExportRows] = useState([]);
  const [exportLoading, setExportLoading] = useState(false);
  // Alcance del export: 'filtros' = lo que ves · 'todos' = todo sin filtros.
  const [expScope, setExpScope] = useState('filtros');

  // Token para que respuestas lentas no pisen a la última (no combinar datos).
  const exportReqRef = useRef(0);
  async function recomputeExport(scope) {
    const myReq = ++exportReqRef.current;
    setExportLoading(true);
    try {
      const ignoreFilters = scope === 'todos';
      const todos = await fetchAllForExport({ ignoreFilters });
      if (exportReqRef.current !== myReq) return;
      // El filtro rápido ya lo aplica el servidor (`qf` en la petición).
      setExportRows(todos);
    } catch (err) {
      if (exportReqRef.current === myReq) toast({ title: 'No se pudo preparar el export', description: err?.message, variant: 'destructive' });
    } finally { if (exportReqRef.current === myReq) setExportLoading(false); }
  }
  async function abrirExport() {
    setExpScope('filtros');
    setExportOpen(true);
    await recomputeExport('filtros');
  }
  function setExportScope(scope) { setExpScope(scope); recomputeExport(scope); }
  const [wasapiOpen, setWasapiOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]); // bulk actions
  const [bulkAction, setBulkAction] = useState(null); // null | 'reassign' | 'status' | 'export'
  const [bulkLoading, setBulkLoading] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const [quickFilter, setQuickFilterState] = useState(searchParams.get('qf') || ''); // '' | 'urgent' | 'overdue' | 'today' | 'no-contact'

  // Filtros rápidos que YA filtran por estado internamente → no se combinan
  // con el filtro "Estado" (se desactiva el otro y se avisa).
  const QF_INCOMPATIBLE_ESTADO = { urgent: 'Necesitan acción hoy', 'no-contact': 'Sin contacto' };

  // Sincronizar filtro con URL para deep-linking desde el Dashboard.
  // BUGFIX: antes hacía setSearchParams({qf}) y BORRABA el resto de filtros de
  // la URL (estado, gestor, fechas, búsqueda...) — por eso "se mezclaban".
  function setQuickFilter(v) {
    setQuickFilterState(v);
    setSelectedIds([]);
    const clearEstado = !!(v && QF_INCOMPATIBLE_ESTADO[v] && filterEstado);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (v) next.set('qf', v); else next.delete('qf');
      // Un filtro del servidor cambia lo que hay en cada página: se vuelve a la primera.
      if (qfDelServidor(v) || qfDelServidor(prev.get('qf'))) next.delete('page');
      if (clearEstado) next.delete('estado');
      return next;
    }, { replace: true, preventScrollReset: true });
    if (clearEstado) {
      toast({ title: 'Filtro "Estado" desactivado', description: `"${QF_INCOMPATIBLE_ESTADO[v]}" ya filtra por estado — no pueden estar activos a la vez.` });
    }
  }

  // Al fijar "Estado" con un filtro rápido incompatible activo → se apaga el rápido y se avisa.
  function setFilterEstadoSafe(v) {
    if (v && QF_INCOMPATIBLE_ESTADO[quickFilter]) {
      const label = QF_INCOMPATIBLE_ESTADO[quickFilter];
      setQuickFilterState('');
      setSearchParams((prev) => { const n = new URLSearchParams(prev); n.delete('qf'); return n; }, { replace: true, preventScrollReset: true });
      toast({ title: `Filtro rápido "${label}" desactivado`, description: 'No puede estar activo junto al filtro "Estado".' });
    }
    setFilterEstado(v);
  }

  // PROSPECTOS ABRE CON LA LISTA (#534, parte 4; gemela de CRM#883). Manuel,
  // 29/10: antes de llegar a la lista salían el último lead de cada gestora, el
  // ranking, «Lo que toca» y las cifras. Esos paneles van a la pestaña «Equipo».
  // Se recuerda en la URL (?vista=equipo) para poder enlazarla; la lista no
  // lleva nada.
  //
  // Los filtros rápidos también escriben en la URL, a veces en el mismo clic
  // (una cifra de «Equipo» filtra Y cambia de pestaña). Por eso la vista se
  // escribe partiendo de la dirección real (`window.location`), que ya lleva
  // lo que acaba de escribir el filtro, y no del `prev` del router, que aún no.
  const [vista, setVistaState] = useState<'lista' | 'equipo'>(
    searchParams.get('vista') === 'equipo' ? 'equipo' : 'lista',
  );
  function setVista(v: 'lista' | 'equipo') {
    setVistaState(v);
    setSearchParams(() => {
      const n = new URLSearchParams(window.location.search);
      if (v === 'equipo') n.set('vista', 'equipo'); else n.delete('vista');
      return n;
    }, { replace: true, preventScrollReset: true });
  }
  // Desde «Equipo», una cifra o un estado pulsado lleva a la lista ya filtrada.
  function irALaLista() {
    setVista('lista');
    requestAnimationFrame(() => document.getElementById('lista-de-prospectos')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  // CRM-147: quick-add via ?new=1 (lo dispara el FAB de atajos).
  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setFormOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // Parser de DATE de la API: viene como "2026-06-11" o "2026-06-11T00:00:00.000Z".
  // Si usamos new Date(str) directamente, JS lo interpreta como UTC midnight, que
  // desde TZ negativas (Caracas UTC-4, México UTC-6) cae en el día anterior LOCAL.
  // Extraemos solo la parte YYYY-MM-DD y la construimos como fecha local 00:00.
  // Los filtros rápidos los filtra y los cuenta el SERVIDOR (gemela de la #132 del
  // 360): antes se aplicaban aquí sobre la página cargada (20 de `total`), así
  // que «mañana» enseñaba los de mañana que cayeran en esta página, y las
  // pestañas contaban solo lo cargado. La lista llega ya filtrada (`?qf=`, en
  // useLeads) y los contadores salen de `/leads/quick-counts`, con la misma
  // condición (`FILTROS_RAPIDOS` en lead.model.js).
  const filteredLeads = leads;
  const [quickCounts, setQuickCounts] = useState({ overdue: 0, today: 0, tomorrow: 0, week: 0, noReminder: 0, noContact: 0, urgent: 0 });
  useEffect(() => {
    const pidCuenta = activeProject?.id && activeProject.id > 0 ? activeProject.id : null;
    if (!pidCuenta) return;
    let vivo = true;
    const p = new URLSearchParams({ projectId: String(pidCuenta) });
    if (filterResponsable && filterResponsable !== 'unassigned') p.set('responsableId', String(filterResponsable));
    client.get(`/leads/quick-counts?${p.toString()}`)
      .then((r) => {
        const d = r?.data as Record<string, number> | undefined;
        if (!vivo || !r?.success || !d) return;
        setQuickCounts({
          overdue: d.overdue || 0, today: d.today || 0, tomorrow: d.tomorrow || 0, week: d.week || 0,
          noReminder: d.no_reminder || 0, noContact: d.no_contact || 0, urgent: d.urgent || 0,
        });
      })
      .catch(() => {});
    return () => { vivo = false; };
    // `leads`: se vuelve a contar cuando cambia la lista (un recordatorio nuevo, un alta).
  }, [activeProject?.id, filterResponsable, leads]);

  // Cargar lista de responsables para el filtro y para reasignar.
  // Con un proyecto activo, solo los gestores de ESE proyecto.
  // Por permiso y alcance, no por rol (Diego, 25/11/2026): a la líder de equipo
  // le salía vacía; el servidor le da ella y su equipo (`equipos.su_equipo`).
  useEffect(() => {
    if (!veGestoras) return;
    const pidParam = activeProject?.id && activeProject.id > 0 ? `&projectId=${activeProject.id}` : '';
    // alcance=comercial: a quien lleva un equipo, solo su equipo (QA 09/11/2026).
    client.get(`/users?limit=100&alcance=comercial${pidParam}`)
      .then((res) => {
        if (res.success) setGestores(res.data || []);
      })
      .catch(() => {});
  }, [veGestoras, activeProject?.id]);

  function handleMarkContacted(lead) {
    setConfirmingContact(lead);
  }

  function handleConvert(lead) {
    setConvertingLead(lead);
  }

  function handleCreateReminder(lead) {
    setReminderLead(lead);
  }

  // Bulk actions ----------------------------------------------
  function toggleSelected(id) {
    setSelectedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  }
  function toggleSelectAll() {
    if (selectedIds.length === filteredLeads.length && filteredLeads.length > 0) setSelectedIds([]);
    else setSelectedIds(filteredLeads.map(l => l.id));
  }
  function clearSelection() {
    setSelectedIds([]);
    setBulkAction(null);
  }

  async function handleBulkStatusChange(newStatus) {
    setBulkLoading(true);
    let ok = 0, fail = 0;
    for (const id of selectedIds) {
      try {
        await client.patch(`/leads/${id}/status`, { status: newStatus, motivo: `Cambio masivo desde tabla` });
        ok++;
      } catch { fail++; }
    }
    setBulkLoading(false);
    setBulkAction(null);
    setSelectedIds([]);
    toast({ title: `${ok} actualizados`, description: fail > 0 ? `${fail} con error` : null });
    refetch();
  }

  async function handleBulkReassign(gestorId) {
    setBulkLoading(true);
    let ok = 0, fail = 0;
    for (const id of selectedIds) {
      try {
        await client.patch(`/leads/${id}/reassign`, { responsable_id: gestorId });
        ok++;
      } catch { fail++; }
    }
    setBulkLoading(false);
    setBulkAction(null);
    setSelectedIds([]);
    const gestor = gestores.find(g => g.id === gestorId);
    toast({ title: `${ok} reasignados a ${gestor?.nombre || ''}`, description: fail > 0 ? `${fail} con error` : null });
    refetch();
  }

  function handleBulkExportCsv() {
    const selected = filteredLeads.filter(l => selectedIds.includes(l.id));
    const headers = ['nombre', 'email', 'telefono', 'estado', 'origen', 'gestor', 'fecha'];
    const rows = selected.map(l => [
      l.nombre, l.email, l.telefono || '', l.estado || '',
      l.origen || l.canal_detectado || '', l.responsable_nombre || '',
      (l.created_at || '').slice(0, 10),
    ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `prospectos_${activeProject?.slug || 'proyecto'}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 100);
    toast({ title: `${selected.length} prospectos exportados` });
  }

  /**
   * Apuntar el contacto a TODOS los seleccionados.
   *
   * El repaso de fin de mes se manda en bloque --Diego, 23/09: «suele ser
   * masivo»-- y apuntarlo uno a uno despues de mandar cuarenta mensajes no lo
   * hace nadie: la lista se queda mintiendo y al mes siguiente vuelven a salir
   * los mismos.
   */
  async function marcarContactadosEnBloque() {
    if (!selectedIds.length) return;
    setBulkLoading(true);
    let bien = 0;
    let mal = 0;
    for (const id of selectedIds) {
      try {
        await client.post(`/leads/${id}/interactions`, {
          tipo: 'whatsapp',
          nota: 'Contacto en bloque',
          fecha: new Date().toISOString(),
        });
        bien += 1;
      } catch { mal += 1; }
    }
    setBulkLoading(false);
    clearSelection();
    refetch?.();
    toast(mal === 0
      ? { title: `${bien} contactos apuntados` }
      : {
        title: `${bien} apuntados, ${mal} no`,
        description: 'Los que fallaron siguen sin contacto apuntado.',
        variant: 'destructive',
      });
  }

  /** Los telefonos o los correos de los seleccionados, al portapapeles. */
  async function copiarContactosEnBloque(que) {
    const elegidos = filteredLeads.filter((l) => selectedIds.includes(l.id));
    const datos = elegidos
      .map((l) => (que === 'telefono' ? l.telefono : l.email))
      .filter(Boolean);
    if (!datos.length) {
      toast({
        title: que === 'telefono' ? 'Ninguno tiene teléfono' : 'Ninguno tiene correo',
        variant: 'destructive',
      });
      return;
    }
    const { copyToClipboard } = await import('@/shared/lib/clipboard');
    const ok = await copyToClipboard(datos.join('\n'));
    toast(ok
      ? {
        title: `${datos.length} ${que === 'telefono' ? 'teléfonos' : 'correos'} copiados`,
        // Se dice cuantos se quedan fuera: pegar 38 cuando se marcaron 40 y no
        // enterarse es quedarse con dos personas sin avisar.
        description: datos.length < elegidos.length
          ? `${elegidos.length - datos.length} de los seleccionados no tienen ese dato.`
          : undefined,
      }
      : { title: 'No se ha podido copiar', variant: 'destructive' });
  }

  // Auto-log de interaccion al usar acciones rapidas (WhatsApp/Email)
  async function handleLogInteraction(lead, tipo) {
    try {
      await client.post(`/leads/${lead.id}/interactions`, {
        tipo,
        nota: tipo === 'whatsapp' ? 'Contacto por WhatsApp (acceso rápido)' : 'Email enviado (acceso rápido)',
        fecha: new Date().toISOString(),
      });
      toast({ title: 'Interacción registrada', description: `${tipo === 'whatsapp' ? 'WhatsApp' : 'Email'} con ${lead.nombre}` });
      refetch();
    } catch (err) {
      // Silent fail — el link igual abre, no queremos bloquear al usuario
    }
  }

  async function handleConversionCreated() {
    const lead = convertingLead;
    if (!lead) return;
    // Cambiar status a convertido si no lo esta ya
    if (lead.estado !== 'convertido') {
      try {
        await client.patch(`/leads/${lead.id}/status`, { status: 'convertido', motivo: 'Conversion registrada desde lista' });
      } catch {}
    }
    setConvertingLead(null);
    toast({ title: 'Conversión registrada', description: lead.nombre });
    await refetch();
  }

  async function handleCreateLead(data) {
    // En modo ALL el dialog pasa _project_id explicitamente. En modo
    // proyecto activo, usamos activeProject.id.
    const projectId = data._project_id || activeProject?.id;
    if (!projectId || projectId === -1) {
      toast({ title: 'Error', description: 'Selecciona un proyecto primero', variant: 'destructive' });
      return;
    }

    // Resolver producto_interes_id a partir del nombre
    let productoInteresId = null;
    if (data.producto_interes) {
      const prod = products.find(p => p.nombre === data.producto_interes);
      productoInteresId = prod?.id || null;
    }

    // DEBUG: ver qué origen llega del form. Quitar después de validar.
    // eslint-disable-next-line no-console
    console.log('[handleCreateLead] data.origen recibido:', data.origen, 'tipo:', typeof data.origen);
    try {
      const res = await client.post('/leads', {
        project_id: projectId,
        nombre: data.nombre,
        email: data.email,
        telefono: data.telefono || '',
        // El usuario de WhatsApp tambien va: hay gente que solo da eso.
        //
        // Faltaba en la peticion y el servidor rechazaba el lead con «hace
        // falta al menos una forma de contacto», aunque la gestora lo hubiera
        // escrito. El formulario lo recogia y lo perdia aqui, al armar el envio.
        whatsapp_usuario: data.whatsapp_usuario || null,
        producto_interes_id: productoInteresId,
        canal: data.origen || 'directo',
        notas: data.notas || '',
        custom_fields: data.custom_fields || undefined,
      });

      if (res.success) {
        const { reincidente, duplicado } = res.data;
        let desc = 'Lead creado y asignado por round-robin';
        if (reincidente) desc = 'Prospecto REINCIDENTE detectado (mismo producto)';
        else if (duplicado) desc = 'Prospecto duplicado detectado en este proyecto';

        toast({ title: 'Lead creado', description: desc });
        await refetch();
      }
    } catch (err) {
      toast({
        title: 'Error al crear lead',
        description: err?.data?.error || err?.message || 'Error desconocido',
        variant: 'destructive',
      });
      throw err;
    }
  }

  // Generar array de paginas visibles (max 5 en torno a la actual)
  function getVisiblePages() {
    const pages = [];
    const start = Math.max(1, page - 2);
    const end = Math.min(totalPages, page + 2);
    for (let i = start; i <= end; i++) pages.push(i);
    return pages;
  }

  return (
    /* El margen de scroll de lo que señala el recorrido: la barra fija de
       arriba no le tapa el principio. */
    <div className="space-y-6 [&_[data-recorrido]]:scroll-mt-40 max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <LeadFormDialog open={formOpen} onClose={() => setFormOpen(false)} onSubmit={handleCreateLead} lead={null} />

      {/* Header compacto: titulo + acciones en la misma fila, todo h-9 */}
      <PageHeader
        title="Prospectos"
        subtitle="Explora y gestiona tus clientes potenciales"
        actions={(
          <>
          {/* Es el recorrido de la lista: en «Equipo» sus partes están escondidas. */}
          {vista === 'lista' && <VerRecorrido id="prospectos" listo={!loading} />}
          {/* Como en el 360: arriba, solo lo que es de la pantalla entera. El
              «Refrescar» se ha ido al «Actualizar» del buscador (con el aviso de
              cuántos han entrado) y el «Lista / Pipeline», a las pestañas de
              encima, que llevan a lo mismo. */}
          {can('leads.create') && (
            <button
              data-recorrido="prospectos-nuevo"
              onClick={() => setFormOpen(true)}
              className="h-9 inline-flex items-center gap-1.5 px-3 rounded-md bg-primary text-primary-foreground text-xs sm:text-sm font-semibold hover:bg-primary/90 transition-colors whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-primary/40 focus:ring-offset-2"
            >
              <Plus size={14} weight="bold" />
              <span className="hidden sm:inline">Nuevo prospecto</span>
              <span className="sm:hidden">Nuevo</span>
            </button>
          )}
          </>
        )}
      />


      {/* Lista / Equipo (#534, parte 4). La lista, primero y sin nada delante. */}
      <div className="inline-flex rounded-md border border-border overflow-hidden" role="tablist" aria-label="Vista de prospectos" data-recorrido="prospectos-vistas">
        {([['lista', 'Lista'], ['equipo', 'Equipo']] as const).map(([v, texto]) => (
          <button key={v} type="button" role="tab" aria-selected={vista === v} onClick={() => setVista(v)}
            className={'px-4 py-1.5 text-sm font-medium transition-colors '
              + (vista === v ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}>
            {texto}
          </button>
        ))}
      </div>

      {vista === 'equipo' && (
        <div className="space-y-6" role="tabpanel" aria-label="Equipo">
          {/* Lo que ha recibido cada gestora y quién está activa ahora (#11 del
              360; sombreado: CRM#524 / ISEIE #293). Solo para quien manda: es
              una vista del reparto de todo el equipo, no algo que una gestora
              necesite. */}
          {/* Por permiso y alcance (25/11/2026): también soporte y la líder de equipo, que lo
                ve de su equipo (el servidor lo recorta con `alcanceDeLider`). */}
          {veGestoras && (
            <UltimoLeadAsignado projectId={activeProject?.id} />
          )}

          {/* Cómo va quien está mirando: su puesto en ventas y su tasa de
              conversión del mes. El ranking de gestoras no es el proceso
              comercial: sin PROCESO_EN_PRUEBAS (Diego, 22/10/2026). */}
          <ComoVoy compacto />

          {/* «Lo que toca hoy y mañana» no va aquí: se queda en la pestaña
              «Lista», debajo de la tabla (Diego, 18/11, PR CRM#883). */}

          {/* Las cifras: qué pasa. Pulsar una filtra la lista y lleva a ella.
              «Piden atención» sale de los mismos contadores que los filtros
              rápidos (`/leads/quick-counts`), así que dicen lo mismo. */}
          <CifrasProspectos
            stats={stats}
            urgencias={quickCounts}
            filtroRapido={quickFilter}
            onFiltroRapido={(clave) => { setQuickFilter(clave || ''); irALaLista(); }}
          />

          {/* Plegable y con memoria (#125): «está súper bien, pero que se pueda
              desplegar». */}
          <BloquePlegable
            clave="prospectos-resumen"
            // Nace abierto (Diego, 24/11: «todo abierto como antes»); quien lo
            // pliega lo sigue viendo plegado.
            titulo="Resumen del día"
            resumen={
              quickCounts.urgent > 0
                ? `${quickCounts.urgent} piden atención`
                : 'Nada urgente'
            }
          >
          <section className="grid gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(300px,0.9fr)_minmax(260px,0.7fr)]">
            <SaludComercial
              stats={stats}
              onFiltroEstado={(v) => { setFilterEstadoSafe(v); irALaLista(); }}
              onVerPipeline={() => navigate('/leads/pipeline')}
            />
            <SiguientesAcciones
              leads={leads}
              // El PANEL, no la ficha entera. Diego, 24/09: «y abra el panel, no la
              // ficha completa».
              onAbrir={(id) => setDrawerLeadId(id)}
              // Quita el filtro rápido —se ven todos, los vencidos arriba— y
              // lleva a la lista.
              onVerTodos={() => { setQuickFilter(''); irALaLista(); }}
            />
            {/* Los accesos de MultiCRM son cuatro. «Audiencias» no viene: ISEIE no
                tiene esa pantalla. Y Duplicados y Reportes solo para admin y
                superadmin, que son los únicos que los ven en el menú y a los que el
                servidor deja entrar; a una gestora la llevarían a un «sin permiso». */}
            <AccesosClave
              accesos={[
                { label: 'Pipeline', detail: 'Arrastrar por estados', icon: Kanban, to: '/leads/pipeline' },
                ...(user?.role === 'admin' || user?.role === 'superadmin'
                  ? [
                    { label: 'Duplicados', detail: 'Repetidos por webhook', icon: GitMerge, to: '/leads/revision-duplicados' },
                    { label: 'Reportes', detail: 'Números descargables', icon: ChartLineUp, to: '/informes' },
                  ]
                  : []),
              ]}
            />
          </section>
          </BloquePlegable>
        </div>
      )}

      {/* LA LISTA. Se esconde (no se desmonta) en «Equipo», para no perder la
          página, la selección ni los filtros al volver. */}
      <div hidden={vista !== 'lista'} className="space-y-6" role="tabpanel" aria-label="Lista">

      {/* Barra de herramientas de la pantalla, como en el 360. */}
      <div className="flex flex-wrap items-center gap-1.5">
        {filteredLeads.length > 0 && can('leads.export') && (
          <button
            onClick={abrirExport}
            disabled={exportLoading}
            title="Exportar (Excel/CSV/JSON) — todos los resultados filtrados"
            aria-label="Exportar"
            className="h-9 inline-flex items-center gap-1.5 px-2.5 sm:px-3 rounded-md border border-border bg-card text-xs sm:text-sm font-medium hover:bg-muted transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40"
          >
            <DownloadSimple size={14} weight="bold" />
            <span className="hidden md:inline">{exportLoading ? 'Preparando…' : 'Exportar'}</span>
          </button>
        )}
        {/* Y aquí un «Reportes», que llevaba al mismo sitio que el acceso
            «Reportes» del bloque de abajo. Se queda el del bloque, como en
            MultiCRM, y para los mismos: admin y superadmin. */}
        <button
          onClick={() => setWasapiOpen(true)}
          title="Descargar plantilla Wasapi (CSV bulk WhatsApp)"
          aria-label="Wasapi"
          className="h-9 inline-flex items-center gap-1.5 px-2.5 sm:px-3 rounded-md border border-border bg-card text-xs sm:text-sm font-medium hover:bg-muted transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40"
        >
          <WhatsappLogo size={14} weight="bold" />
          <span className="hidden md:inline">Wasapi</span>
        </button>
        {(user?.role === 'admin' || user?.role === 'superadmin') && (
          <div className="relative" ref={moreRef}>
            <button
              onClick={() => setMoreOpen(!moreOpen)}
              className="h-9 inline-flex items-center gap-1.5 px-2.5 sm:px-3 rounded-md border border-border bg-card text-xs sm:text-sm font-medium hover:bg-muted transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40"
              aria-expanded={moreOpen}
            >
              <span className="hidden md:inline">Configurar</span>
              <span className="md:hidden">Más</span>
              <CaretDown size={11} weight="bold" />
            </button>
            {moreOpen && (
              <div className="absolute right-0 top-full mt-1 bg-card border border-border rounded-lg shadow-popover z-30 w-max py-1">
                <button
                  onClick={() => { setCsvImportOpen(true); setMoreOpen(false); }}
                  className="w-full text-left px-3 py-1.5 text-sm hover:bg-muted flex items-center gap-2 whitespace-nowrap"
                >
                  <UploadSimple size={13} weight="regular" className="flex-shrink-0" /> Importar desde CSV
                </button>
                <div className="my-1 border-t border-border" />
                <button
                  onClick={() => { navigate('/configuracion/campos'); setMoreOpen(false); }}
                  className="w-full text-left px-3 py-1.5 text-sm hover:bg-muted flex items-center gap-2 whitespace-nowrap"
                >
                  <Notepad size={13} weight="regular" className="flex-shrink-0" /> Campos personalizados de prospectos
                </button>
                <button
                  onClick={() => { navigate('/conexion/webhooks/prospectos'); setMoreOpen(false); }}
                  className="w-full text-left px-3 py-1.5 text-sm hover:bg-muted flex items-center gap-2 whitespace-nowrap"
                >
                  <PlugsConnected size={13} weight="regular" className="flex-shrink-0" /> Webhook de captura
                </button>
                <button
                  onClick={() => { navigate('/whatsapp/plantillas'); setMoreOpen(false); }}
                  className="w-full text-left px-3 py-1.5 text-sm hover:bg-muted flex items-center gap-2 whitespace-nowrap"
                >
                  <ChatCircleText size={13} weight="regular" className="flex-shrink-0" /> Plantillas de WhatsApp
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Arriba el buscador, con «Actualizar» y el aviso de cuántos han entrado;
          el resto de filtros, dentro de «Filtros». Como en el 360. Los dos son un
          solo paso del recorrido. */}
      <div data-recorrido="prospectos-filtros" className="space-y-6">
      <BarraFiltros
        busqueda={search}
        onBusqueda={setSearch}
        placeholder="Buscar por nombre, email o teléfono"
        desplegables={[]}
        hayFiltros={!!(search || filterEstado || filterOrigen || filterPais || filterResponsable || filterProducto || dateFrom || dateTo || filterDup || filterReincidente || quickFilter)}
        onLimpiar={() => {
          setSearch('');
          setFilterEstado('');
          setFilterOrigen('');
          setFilterPais('');
          setFilterResponsable('');
          setFilterProducto('');
          setDateRange('', '');
          setFilterDup(false);
          setFilterReincidente(false);
          setQuickFilter('');
        }}
        nuevos={newCount}
        onActualizar={() => { setNewCount(0); refetch(); }}
        actualizando={loading}
      />

      <LeadsFiltersBar
        activeProject={activeProject}
        gestores={gestores}
        products={products}
        user={user}
        search={search} setSearch={setSearch}
        filterEstado={filterEstado} setFilterEstado={setFilterEstadoSafe}
        filterPaso={filterPaso} setFilterPaso={setFilterPaso}
        pasosDelProceso={pasosDelProceso}
        filterOrigen={filterOrigen} setFilterOrigen={setFilterOrigen}
        filterPais={filterPais} setFilterPais={setFilterPais}
        campusDePaises={projects}
        filterResponsable={filterResponsable} setFilterResponsable={setFilterResponsable}
        filterProducto={filterProducto} setFilterProducto={setFilterProducto}
        dateFrom={dateFrom} dateTo={dateTo} setDateRange={setDateRange}
        sortMode={sortMode} setSortMode={setSortMode}
        sortDir={sortDir} setSortDir={setSortDir}
        quickFilter={quickFilter} setQuickFilter={setQuickFilter}
        quickCounts={quickCounts}
        filterDup={filterDup} setFilterDup={setFilterDup}
        filterReincidente={filterReincidente} setFilterReincidente={setFilterReincidente}
        stats={stats}
        leadsCount={leads.length}
        filteredCount={filteredLeads.length}
        onAssignPending={async () => {
          if (!activeProject?.id || activeProject.id < 0) return;
          try {
            const res = await client.post(`/leads/reassign-pending?projectId=${activeProject.id}`);
            if (res.success) {
              const d = res.data as { reassigned: number; reason?: string };
              if (d.reason === 'NO_ACTIVE_GESTORES') {
                toast({ title: 'No hay gestores activos en este proyecto', description: 'Crea usuarios con rol "gestor" o "admin" y asígnalos al proyecto.', variant: 'destructive' });
              } else {
                toast({ title: `${d.reassigned} prospecto${d.reassigned !== 1 ? 's' : ''} asignado${d.reassigned !== 1 ? 's' : ''} equitativamente` });
                refetch?.();
              }
            }
          } catch (err: any) {
            toast({ title: 'Error', description: err?.message, variant: 'destructive' });
          }
        }}
      />
      </div>

      {/* Error state */}
      {error && (
        <div className="bg-destructive-soft border border-destructive/30 rounded-lg p-6 text-center">
          <WarningCircle size={32} className="text-destructive mx-auto mb-2" weight="regular" />
          <p className="text-sm text-destructive font-medium">{error}</p>
        </div>
      )}

      {/* LOS TRAMOS, A LA VISTA (como en el 360). Siguen también dentro de
          «Filtros», con el resto: aquí están los que se pulsan a diario. El id
          es adonde baja «Ver todos» de Siguientes acciones. */}
      <div id="lista-de-prospectos" className="flex flex-wrap items-center gap-1.5 scroll-mt-4">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mr-1">
          Cuándo toca
        </span>
        {([
          ['', 'Todos', undefined],
          ['overdue', 'Vencidos', quickCounts?.overdue],
          ['today', 'Hoy', quickCounts?.today],
          ['tomorrow', 'Mañana', quickCounts?.tomorrow],
        ] as Array<[string, string, number | undefined]>).map(([valor, texto, cuantos]) => (
          <button
            key={valor || 'todos'}
            type="button"
            onClick={() => setQuickFilter(valor)}
            aria-pressed={quickFilter === valor}
            className={'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium transition-colors '
              + (quickFilter === valor
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card hover:bg-muted')}
          >
            {texto}
            {typeof cuantos === 'number' && cuantos > 0 && (
              <span className={'tabular-nums text-[11px] ' + (quickFilter === valor ? 'opacity-80' : 'text-muted-foreground')}>
                {cuantos}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Table */}
      <div data-recorrido="prospectos-lista" className="bg-card rounded-lg border border-border">
        {/* Desktop table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="bg-muted/80 backdrop-blur supports-[backdrop-filter]:bg-muted/60 border-b sticky top-0 z-10">
              <tr>
                <th className="px-5 py-2.5 text-left text-xs text-muted-foreground">Nombre</th>
                <th className="px-5 py-2.5 text-left text-xs text-muted-foreground">Teléfono</th>
                <th className="px-5 py-2.5 text-left text-xs text-muted-foreground">Programa</th>
                <th className="px-5 py-2.5 text-left text-xs text-muted-foreground">Valor</th>
                {showProjectColumn && (
                  <th className="px-5 py-2.5 text-left text-xs text-muted-foreground">Proyecto</th>
                )}
                <th className="px-5 py-2.5 text-left text-xs text-muted-foreground">Origen</th>
                <th className="px-5 py-2.5 text-left text-xs text-muted-foreground">Estado</th>
                <th className="px-5 py-2.5 text-left text-xs text-muted-foreground">Recibido</th>
                <th className="px-5 py-2.5 text-left text-xs text-muted-foreground">Último contacto</th>
                <th className="px-5 py-2.5 text-left text-xs text-muted-foreground">Próximo</th>
                <th className="px-5 py-2.5 text-left text-xs text-muted-foreground">Gestor</th>
                <th className="px-5 py-2.5 text-right text-xs text-muted-foreground pr-3">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {loading && leads.length === 0 && (
                <>
                  {[1, 2, 3, 4, 5].map((i) => <SkeletonRow key={i} />)}
                </>
              )}
              {filteredLeads.map((lead) => {
                const priority = getLeadPriority(lead);
                const pStyle = getPriorityStyle(priority);
                // Resaltado para leads pendientes de primer contacto (default tras webhook
                // o cuando un seguimiento se vence sin contactar). Hace que la fila
                // "salte a la vista" en la tabla sin tapar el color de prioridad.
                const isPorContactar = lead.estado === 'por_contactar' || lead.status === 'por_contactar';
                return (
                <tr
                  key={lead.id}
                  onClick={() => setDrawerLeadId(lead.id)}
                  title={isPorContactar ? 'Por contactar — pendiente de primer contacto' : `Prioridad: ${pStyle.label}`}
                  className={`border-b last:border-0 border-l-4 ${pStyle.borderClass} ${pStyle.rowBgClass} hover:bg-muted/50 transition-colors cursor-pointer ${isPorContactar ? 'bg-warning-soft ring-1 ring-warning/40 dark:ring-warning/40' : ''}`}
                >
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-semibold flex-shrink-0 ${getAvatarColor(lead.id)}`}>
                        {getInitials(lead.nombre)}
                      </div>
                      <span className="font-semibold">{lead.nombre}</span>
                      {lead.reincidente && <LeadFlagBadge kind="reincidente" />}
                      {lead.es_propuesto && <LeadFlagBadge kind="propuesto" />}
                      {lead.has_pending_spam_report && user?.role === 'superadmin' && <LeadFlagBadge kind="spam_pending" />}
                      {!lead.reincidente && lead.lead_duplicado_de && <LeadFlagBadge kind="duplicado" />}
                      {lead.estado === 'contactado' && !lead.last_interaction_at && <LeadFlagBadge kind="sin_interaccion" />}
                      {lead.dias_inactivo != null &&
                       lead.dias_alerta_inactividad != null &&
                       lead.dias_inactivo > lead.dias_alerta_inactividad &&
                       !['convertido', 'no_interesado'].includes(lead.estado) && (
                        <LeadFlagBadge kind="inactivo" daysInactive={lead.dias_inactivo} />
                      )}
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-muted-foreground whitespace-nowrap">{lead.telefono || <span className="text-muted-foreground/50">—</span>}</td>
                  <td className="px-5 py-3.5 text-xs">
                    {lead.producto_interes ? (
                      <span className="inline-block px-2 py-1 bg-primary/10 text-primary rounded font-medium max-w-[260px] whitespace-normal leading-snug" title={lead.producto_interes}>
                        {lead.producto_interes.length > 90 ? lead.producto_interes.slice(0, 88) + '…' : lead.producto_interes}
                      </span>
                    ) : lead.landing_url ? (
                      (() => {
                        // Mostrar el último segmento legible de la URL como "origen"
                        // ej: https://psikoaprende.com/contacto/ → "página de contacto"
                        let label = 'origen web';
                        try {
                          const path = new URL(lead.landing_url).pathname.replace(/\/$/, '').split('/').filter(Boolean);
                          const last = path[path.length - 1] || 'home';
                          // Limpiar: convertir guiones a espacios + capitalizar primera letra
                          label = `Desde: ${last.replace(/-/g, ' ').replace(/^(.)/, (c) => c.toUpperCase())}`;
                        } catch { /* mantener fallback */ }
                        return (
                          <span className="inline-block px-2 py-0.5 bg-muted text-muted-foreground rounded font-medium italic" title={lead.landing_url}>
                            {label.length > 40 ? label.slice(0, 38) + '…' : label}
                          </span>
                        );
                      })()
                    ) : (
                      <span className="text-muted-foreground italic">Por definir</span>
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-xs">
                    {lead.valor_oportunidad === 'alto' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold bg-success-soft text-success-soft-foreground" title="Producto de valor alto">
                        <span className="w-1.5 h-1.5 rounded-full bg-success" />Alto
                      </span>
                    )}
                    {lead.valor_oportunidad === 'medio' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded font-medium bg-warning-soft text-warning-soft-foreground" title="Producto de valor medio">
                        <span className="w-1.5 h-1.5 rounded-full bg-warning" />Medio
                      </span>
                    )}
                    {lead.valor_oportunidad === 'bajo' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-muted-foreground bg-muted" title="Producto de valor bajo">
                        <span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/60" />Bajo
                      </span>
                    )}
                    {!lead.valor_oportunidad && <span className="text-muted-foreground/60">—</span>}
                  </td>
                  {showProjectColumn && (
                    <td className="px-5 py-3.5 text-xs text-muted-foreground">{etiquetaCampusPais(lead.proyecto_nombre, lead.pais_origen) || '—'}</td>
                  )}
                  <td className="px-5 py-3.5">
                    <ChannelBadge channel={lead.origen} />
                    {/* Con un solo campus no hay columna de campus: el país va aquí (#221). */}
                    {!showProjectColumn && lead.pais_origen && (
                      <span className="block mt-0.5 text-secundario text-muted-foreground">{nombreDelPais(lead.pais_origen)}</span>
                    )}
                  </td>
                  <td className="px-5 py-3.5">
                    <QuickStatusChange
                      leadId={lead.id}
                      currentStatus={lead.estado}
                      responsableId={lead.responsable_id}
                      onChanged={() => refetch?.()}
                    />
                  </td>
                  <td className="px-5 py-3.5 text-xs">
                    {lead.created_at ? (
                      <div className="flex flex-col leading-tight">
                        <span className="whitespace-nowrap text-foreground">{new Date(lead.created_at).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: '2-digit' })}</span>
                        <span className="text-muted-foreground text-[11px]">{new Date(lead.created_at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                    ) : <span className="text-muted-foreground/60">—</span>}
                  </td>
                  <td className="px-5 py-3.5 text-muted-foreground text-xs">
                    {lead.last_interaction_at ? formatFecha(lead.last_interaction_at) : <span className="text-muted-foreground/60">Sin contacto</span>}
                  </td>
                  <td className="px-5 py-3.5 text-xs">
                    {lead.next_reminder_at ? (
                      <span className={yaPaso(lead.next_reminder_at) ? 'text-destructive font-medium' : 'text-foreground'}>
                        {formatRelative(lead.next_reminder_at, { future: true })}
                      </span>
                    ) : <span className="text-muted-foreground/60">—</span>}
                  </td>
                  <td className="px-5 py-3.5 text-muted-foreground">{lead.responsable_nombre || lead.gestor || 'Sin asignar'}</td>
                  <td className="px-5 py-3.5 text-right pr-3">
                    <div className="flex items-center justify-end gap-1.5">
                    <AtajosDeFicha leadId={lead.id} nombre={lead.nombre} onFichaRapida={() => setDrawerLeadId(lead.id)} />
                    <QuickActions lead={lead} onMarkContacted={handleMarkContacted} onConvert={handleConvert} onLogInteraction={handleLogInteraction} onCreateReminder={handleCreateReminder} onEnrollSequence={(l) => setEnrollLeadId(l.id)} onSoftDelete={puedeEliminar(lead) ? (l) => setDeletingLead(l) : undefined} motivoNoEliminar={puedeEliminar(lead) ? undefined : (lead.motivo_no_eliminar || porQueNo('leads.delete', 'borrar prospectos') || undefined)} onReportSpam={(user?.role === 'superadmin' || user?.role === 'admin') ? (l) => setReportingSpamLead(l) : undefined} templates={waTemplates} projectName={activeProject?.nombre} onEditTemplates={() => navigate('/whatsapp/plantillas')} />
                    </div>
                  </td>
                </tr>
                );
              })}
              {!loading && filteredLeads.length === 0 && !error && (
                <tr>
                  <td colSpan={showProjectColumn ? 13 : 12} className="px-5">
                    <EmptyState
                      icon={Users}
                      title={
                        leads.length === 0
                          ? 'No se encontraron prospectos'
                          : `Sin resultados en esta página para el filtro "${quickFilter || ''}"`
                      }
                      description={
                        leads.length === 0
                          ? 'Ajusta los filtros o crea un nuevo prospecto manualmente.'
                          : `Hay ${leads.length} leads cargados pero ninguno coincide con el filtro. Cambia el filtro o pasa a la siguiente página de resultados.`
                      }
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile cards */}
        <div className="md:hidden divide-y">
          {loading && leads.length === 0 && (
            <div className="p-8 text-center">
              <div className="w-8 h-8 border-4 border-primary/30 border-t-primary rounded-full animate-spin mx-auto" />
            </div>
          )}
          {filteredLeads.map((lead) => (
            <div
              key={lead.id}
              onClick={() => setDrawerLeadId(lead.id)}
              className="p-4 space-y-2.5 cursor-pointer active:bg-muted/50 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-semibold flex-shrink-0 ${getAvatarColor(lead.id)}`}>
                    {getInitials(lead.nombre)}
                  </div>
                  <span className="text-[13px] font-semibold truncate">{lead.nombre}</span>
                </div>
                <StatusBadge status={lead.estado} />
              </div>
              <p className="text-[13px] text-muted-foreground truncate">{lead.email}</p>
              <div className="flex items-center gap-2 flex-wrap text-[11px]">
                <ChannelBadge channel={lead.origen} />
                {lead.last_interaction_at && (
                  <span className="text-muted-foreground">Último: <span className="text-foreground">{formatFecha(lead.last_interaction_at)}</span></span>
                )}
                {lead.next_reminder_at && (
                  <span className={yaPaso(lead.next_reminder_at) ? 'text-destructive font-semibold' : 'text-muted-foreground'}>
                    Próximo: <span className="font-medium">{formatRelative(lead.next_reminder_at, { future: true })}</span>
                  </span>
                )}
              </div>
              <div className="flex items-center justify-between pt-1 border-t border-border/60">
                <span className="text-[11px] text-muted-foreground">{lead.responsable_nombre || 'Sin asignar'}</span>
                <span className="flex items-center gap-1.5">
                <AtajosDeFicha leadId={lead.id} nombre={lead.nombre} onFichaRapida={() => setDrawerLeadId(lead.id)} />
                <QuickActions lead={lead} onMarkContacted={handleMarkContacted} onConvert={handleConvert} onLogInteraction={handleLogInteraction} onCreateReminder={handleCreateReminder} onEnrollSequence={(l) => setEnrollLeadId(l.id)} onSoftDelete={puedeEliminar(lead) ? (l) => setDeletingLead(l) : undefined} motivoNoEliminar={puedeEliminar(lead) ? undefined : (lead.motivo_no_eliminar || porQueNo('leads.delete', 'borrar prospectos') || undefined)} onReportSpam={(user?.role === 'superadmin' || user?.role === 'admin') ? (l) => setReportingSpamLead(l) : undefined} templates={waTemplates} projectName={activeProject?.nombre} onEditTemplates={() => navigate('/whatsapp/plantillas')} />
                </span>
              </div>
            </div>
          ))}
          {!loading && leads.length === 0 && filteredLeads.length === 0 && !error && (
            <EmptyState
              icon={Users}
              title="No se encontraron prospectos"
              description="Ajusta los filtros o crea un nuevo prospecto manualmente."
            />
          )}
        </div>

        {/* Pagination */}
        {total > 0 && (
          // En el móvil la fila no cabe (se salía 22 px a 375): salta de línea y
          // «Anterior»/«Siguiente» se quedan en la flecha.
          <div className="px-5 py-3 border-t flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[13px] text-muted-foreground">
            <span>
              Mostrando <strong className="text-foreground">{Math.min((page - 1) * 20 + 1, total)}&ndash;{Math.min(page * 20, total)}</strong> de {total}
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setPage(Math.max(1, page - 1))}
                disabled={page === 1}
                aria-label="Página anterior"
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border bg-card text-xs font-medium hover:bg-muted transition-colors disabled:opacity-40 disabled:pointer-events-none"
              >
                <CaretLeft size={12} weight="bold" /> <span className="hidden sm:inline">Anterior</span>
              </button>
              {getVisiblePages().map((p) => (
                <button
                  key={p}
                  onClick={() => setPage(p)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    p === page
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'border border-border bg-card hover:bg-muted'
                  }`}
                >
                  {p}
                </button>
              ))}
              <button
                onClick={() => setPage(Math.min(totalPages, page + 1))}
                disabled={page === totalPages}
                aria-label="Página siguiente"
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border bg-card text-xs font-medium hover:bg-muted transition-colors disabled:opacity-40 disabled:pointer-events-none"
              >
                <span className="hidden sm:inline">Siguiente</span> <CaretRight size={12} weight="bold" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* LO QUE TOCA, HOY Y MAÑANA. Diego, 18/11 (PR CRM#883): se queda en
          Prospectos, debajo de la lista, que ahora abre primero; y separado en
          «Hoy» y «Mañana», cada uno con su número. Es la misma cola del
          Dashboard: los números y las personas salen del servidor. En ISEIE
          los contadores del proceso siguen fuera de producción (Diego, 28/09):
          detrás de PROCESO_EN_PRUEBAS, como antes; la cola y el proceso
          comercial siguen en el menú de Prospectos. */}
      {PROCESO_EN_PRUEBAS && (
        <LoQueTocaHoyYManana projectId={proyectoDeLaCola} projectIds={campusCsv} onAbrir={(id) => setDrawerLeadId(id)} />
      )}

      </div>
      {/* /LA LISTA */}

      {/* Convertir prospecto — dialog inline.
          Importante: en modo "Todos los proyectos" activeProject.id es -1 (sentinel),
          asi que tomamos el project_id del propio lead para no enviar -1 al backend. */}
      <Suspense fallback={null}>
        <ConversionDialog
          open={!!convertingLead}
          onClose={() => setConvertingLead(null)}
          lead={convertingLead}
          projectId={convertingLead?.project_id || activeProject?.id}
          onCreated={handleConversionCreated}
        />
      </Suspense>

      {/* Marcar contactado — registra nota + opcional próximo contacto */}
      <Suspense fallback={null}>
        <ContactedDialog
          open={!!confirmingContact}
          lead={confirmingContact}
          onClose={() => setConfirmingContact(null)}
          onSaved={() => { setConfirmingContact(null); refetch(); }}
        />
      </Suspense>

      {/* Bulk action bar — sticky abajo cuando hay seleccion */}
      {selectedIds.length > 0 && (
        <BulkActionBar
          count={selectedIds.length}
          onClear={clearSelection}
          onChangeStatus={status => handleBulkStatusChange(status)}
          onReassign={gestorId => handleBulkReassign(gestorId)}
          onExport={handleBulkExportCsv}
          onMarcarContactado={marcarContactadosEnBloque}
          onCopiarContactos={copiarContactosEnBloque}
          gestores={gestores}
          isAdmin={veGestoras && can('leads.assign')}
          loading={bulkLoading}
        />
      )}

      {/* Crear recordatorio inline */}
      <ReminderQuickDialog
        open={!!reminderLead}
        lead={reminderLead}
        onClose={() => setReminderLead(null)}
        onSaved={() => { setReminderLead(null); refetch(); }}
      />

      {/* Import CSV */}
      <Suspense fallback={null}>
        <CsvImportDialog
          open={csvImportOpen}
          onClose={() => setCsvImportOpen(false)}
          projectId={activeProject?.id}
          onImported={({ ok }) => { if (ok > 0) refetch(); }}
        />
      </Suspense>

      {/* Drawer detalle rapido */}
      <Suspense fallback={null}>
        <LeadDrawer
          leadId={drawerLeadId}
          open={drawerLeadId !== null}
          onClose={() => setDrawerLeadId(null)}
        />
      </Suspense>

      {/* Soft delete (superadmin) */}
      <Suspense fallback={null}>
        <SoftDeleteDialog
          open={!!deletingLead}
          lead={deletingLead}
          onClose={() => setDeletingLead(null)}
          onDeleted={() => { setDeletingLead(null); refetch(); }}
        />
      </Suspense>

      {/* Reportar como spam (gestor/admin) */}
      <Suspense fallback={null}>
        <SpamReportDialog
          open={!!reportingSpamLead}
          // El diálogo espera `leadId` y `leadNombre` (como en MultiCRM): con `lead` no le
          // llegaba nada y el reporte de spam desde la lista salía sin ficha.
          leadId={reportingSpamLead?.id}
          leadNombre={reportingSpamLead?.nombre}
          onClose={() => setReportingSpamLead(null)}
          onReported={() => setReportingSpamLead(null)}
        />
      </Suspense>

      {/* Enrolar en secuencia */}
      <Suspense fallback={null}>
        <EnrollSequenceModal
          leadId={enrollLeadId}
          open={enrollLeadId !== null}
          onClose={() => setEnrollLeadId(null)}
          onEnrolled={() => setEnrollLeadId(null)}
        />
      </Suspense>

      {/* Plantillas WhatsApp por proyecto */}
      

      {/* Export universal (CRM-196) */}
      <Suspense fallback={null}>
        <ExportDialog
          open={exportOpen}
          onClose={() => setExportOpen(false)}
          context="leads"
          title="Exportar prospectos"
          filename={`prospectos-${activeProject?.slug || activeProject?.nombre || 'crm'}-${new Date().toISOString().slice(0, 10)}`}
          columns={getLeadExportColumns()}
          rows={exportRows}
          scope={
            <section className="rounded-md border border-border bg-muted/20 p-3">
              <p className="text-xs font-semibold text-foreground mb-1.5">¿Qué prospectos exportar?</p>
              <div className="flex rounded-md border border-border overflow-hidden text-xs font-semibold">
                <button type="button" onClick={() => setExportScope('filtros')}
                  className={`flex-1 h-8 ${expScope === 'filtros' ? 'bg-primary/10 text-primary' : 'bg-card text-muted-foreground hover:bg-muted/50'}`}>
                  Con los filtros activos
                </button>
                <button type="button" onClick={() => setExportScope('todos')}
                  className={`flex-1 h-8 border-l border-border ${expScope === 'todos' ? 'bg-primary/10 text-primary' : 'bg-card text-muted-foreground hover:bg-muted/50'}`}>
                  Todos (sin filtros)
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                {expScope === 'filtros'
                  ? 'Exporta exactamente lo que ves ahora (estado, fechas, búsqueda…).'
                  : 'Exporta todos los leads del proyecto, ignorando los filtros.'}
              </p>
            </section>
          }
        />
      </Suspense>

      <Suspense fallback={null}>
        {wasapiOpen && activeProject?.id && (
          <WasapiExportDialog
            open={wasapiOpen}
            projectId={activeProject.id}
            onClose={() => setWasapiOpen(false)}
          />
        )}
      </Suspense>

    </div>
  );
}

