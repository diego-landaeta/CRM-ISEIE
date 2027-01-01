import { sinGestor } from '@/shared/lib/altaAutomatica';
import { useState, useEffect, useRef, useContext, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { HuecoPestanas } from '../lib/huecoPestanas';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLeads } from '../hooks/useLeads';
import { useWhatsappTemplates } from '../hooks/useWhatsappTemplates';
import LeadFormDialog from '../components/LeadFormDialog';
import { toast } from '@/shared/hooks/useToast';
import { useAuth } from '@/contexts/AuthContext';
import { useProjectContext } from '@/contexts/ProjectContext';
import { useProducts } from '@/modules/products/hooks/useProducts';
import client from '@/shared/api/client';
import { cn } from '@/shared/lib/utils';
import ComoVoy from '@/modules/reports/components/ComoVoy';
// El resumen de arriba, traído de MultiCRM: las cuatro cifras y el bloque
// plegable con la salud, las siguientes acciones y los accesos.
import CifrasProspectos from '../components/CifrasProspectos';
import SaludComercial from '../components/SaludComercial';
import SiguientesAcciones from '../components/SiguientesAcciones';
import UltimoLeadAsignado from '../components/UltimoLeadAsignado';
import AccesosClave from '@/shared/components/ui/AccesosClave';
import BloquePlegable from '@/shared/components/ui/BloquePlegable';
import {
  Plus,
  Kanban,
  GitMerge,
  Users,
  WarningCircle,
  Notepad,
  PlugsConnected,
  WhatsappLogo,
  ChatCircleText,
  ChartLineUp,
  ArrowClockwise,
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
import StatusBadge from '@/shared/components/ui/StatusBadge';
import QuickStatusChange from '../components/QuickStatusChange';
import { CHANNEL_LABELS } from '@/shared/components/ui/ChannelBadge';
import LeadFlagBadge from '../components/LeadFlagBadge';
import EmptyState from '@/shared/components/ui/EmptyState';
import LeadsFiltersBar from '../components/LeadsFiltersBar';
import QuickActions from '../components/QuickActions';
import ReminderQuickDialog from '../components/ReminderQuickDialog';
import BulkActionBar from '../components/BulkActionBar';
import usePermission from '@/shared/hooks/usePermission';
import { puedeEliminarLead, type LeadParaEliminar } from '../lib/puedeEliminar';
import { usePorQueNo } from '@/shared/lib/faltaPermiso';
import { etiquetaCampusPais } from '@/shared/lib/paises';
import { getLeadPriority, getPriorityStyle } from '../lib/leadPriority';
import { getLeadExportColumns } from '../lib/leadFormat';
import { hoyEnMadrid, conMayuscula, cuandoEntro, cuandoToca } from '@/shared/lib/fechas';
import { formatFecha } from '../lib/leadFormat';
import { Button } from '@/shared/components/ui/button';
import { Badge } from '@/shared/components/ui/badge';
import Chip from '@/shared/components/ui/Chip';
import Iniciales from '@/shared/components/ui/Iniciales';
import MenuAcciones, { OpcionMenu, SeparadorMenu } from '@/shared/components/ui/MenuAcciones';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import LoQueTocaHoyYManana from '../components/LoQueTocaHoyYManana';
// El recorrido guiado de la pantalla (#611, gemela de CRM#928): señala, paso a paso, cada parte.
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { PROCESO_EN_PRUEBAS } from '@/shared/lib/enPruebas';
import useEsMovil from '@/shared/hooks/useEsMovil';
import PageHeader from '@/shared/components/ui/PageHeader';


// La casilla de la tabla: 14 px, en gris hasta que se marca.
const CASILLA = 'h-3.5 w-3.5 cursor-pointer rounded accent-primary align-middle opacity-60 checked:opacity-100 indeterminate:opacity-100';

function SkeletonRow() {
  return (
    <tr className="animate-pulse">
      <Td><div className="h-3.5 w-3.5 rounded bg-muted" /></Td>
      <Td><div className="flex items-center gap-[9px]"><div className="h-6 w-6 rounded-full bg-muted" /><div className="h-4 w-32 rounded bg-muted" /></div></Td>
      <Td><div className="h-5 w-20 rounded-[10px] bg-muted" /></Td>
      <Td><div className="h-4 w-40 rounded bg-muted" /></Td>
      <Td><div className="h-4 w-24 rounded bg-muted" /></Td>
      <Td><div className="h-4 w-16 rounded bg-muted" /></Td>
      <Td><div className="h-4 w-16 rounded bg-muted" /></Td>
      <Td />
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
    setFilterEstadoSinRapido, quitarFiltros,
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
  // Importar y la configuración de la captación, como hasta ahora: solo admin.
  const esAdmin = user?.role === 'admin' || user?.role === 'superadmin';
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
  const [, setBulkAction] = useState(null); // null | 'reassign' | 'status' | 'export'
  const [bulkLoading, setBulkLoading] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const huecoPestanas = useContext(HuecoPestanas);
  const esMovil = useEsMovil();
  // Se lee de la dirección, sin copia en un useState: volver a Prospectos desde el
  // menú cambia solo la búsqueda (la pantalla no se monta otra vez) y la copia
  // dejaba el chip marcado con la lista sin filtrar (CRM#1523, QA ronda 1).
  const quickFilter = searchParams.get('qf') || ''; // '' | 'urgent' | 'overdue' | 'today' | 'no-contact'

  // Filtros rápidos que YA filtran por estado internamente → no se combinan
  // con el filtro "Estado" (se desactiva el otro y se avisa).
  const QF_INCOMPATIBLE_ESTADO = { urgent: 'Necesitan acción hoy', 'no-contact': 'Sin contacto' };

  // Sincronizar filtro con URL para deep-linking desde el Dashboard.
  // BUGFIX: antes hacía setSearchParams({qf}) y BORRABA el resto de filtros de
  // la URL (estado, gestor, fechas, búsqueda...) — por eso "se mezclaban".
  function setQuickFilter(v) {
    setSelectedIds([]);
    const clearEstado = !!(v && QF_INCOMPATIBLE_ESTADO[v] && filterEstado);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (v) next.set('qf', v); else next.delete('qf');
      if (clearEstado) next.delete('estado');
      // Otro tramo, otra lista: a la página 1, como cualquier otro filtro (CRM#1523).
      next.delete('page');
      return next;
    }, { replace: true, preventScrollReset: true });
    if (clearEstado) {
      toast({ title: 'Filtro "Estado" desactivado', description: `"${QF_INCOMPATIBLE_ESTADO[v]}" ya filtra por estado — no pueden estar activos a la vez.` });
    }
  }

  // Al fijar "Estado" con un filtro rápido incompatible activo → se apaga el rápido y se avisa.
  // En UN cambio de la dirección: quitar `qf` y luego poner el estado, en dos,
  // devolvía el `qf` (el segundo partía de la dirección de antes; CRM#1523).
  function setFilterEstadoSafe(v) {
    if (v && QF_INCOMPATIBLE_ESTADO[quickFilter]) {
      const label = QF_INCOMPATIBLE_ESTADO[quickFilter];
      setFilterEstadoSinRapido(v);
      toast({ title: `Filtro rápido "${label}" desactivado`, description: 'No puede estar activo junto al filtro "Estado".' });
      return;
    }
    setFilterEstado(v);
  }

  // LA SELECCIÓN ES DE LO QUE SE VE (CRM#1523, QA ronda 1). Sobrevivía a cambiar
  // de página o de filtro, y «Cambiar estado» o «Reasignar» en bloque
  // tocaban filas que ya no estaban en pantalla. Cualquier cambio de lo que
  // trae la lista la vacía.
  const claveDeLaLista = [
    page, search, filterEstado, filterPaso, filterOrigen, filterPais,
    filterResponsable, filterProducto, dateFrom, dateTo,
    sortMode, sortDir, filterDup, filterReincidente, quickFilter, activeProject?.id,
  ].join('|');
  useEffect(() => { setSelectedIds([]); }, [claveDeLaLista]);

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
  // También de la dirección, sin useState, por lo mismo que el filtro rápido.
  const vista: 'lista' | 'equipo' = searchParams.get('vista') === 'equipo' ? 'equipo' : 'lista';
  function setVista(v: 'lista' | 'equipo') {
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
    if (filteredLeads.length > 0 && filteredLeads.every((l) => selectedIds.includes(l.id))) setSelectedIds([]);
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
      l.origen || l.canal_detectado || '', l.responsable_nombre || sinGestor(l, ''),
      (l.created_at || '').slice(0, 10),
    ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `prospectos_${activeProject?.slug || 'proyecto'}_${hoyEnMadrid()}.csv`;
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
        await client.patch(`/leads/${lead.id}/status`, { status: 'convertido', motivo: 'Conversión registrada desde la lista' });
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

  // El rango de la página que se ve: «1–20 de 46».
  const desde = Math.min((page - 1) * 20 + 1, total);
  const hasta = Math.min(page * 20, total);
  // Por las filas, no por la cuenta: dos marcadas de otra página no son «todas» las de esta.
  const todosMarcados = filteredLeads.length > 0 && filteredLeads.every((l) => selectedIds.includes(l.id));
  const algunoMarcado = selectedIds.length > 0 && !todosMarcados;
  // Las columnas de la tabla, para que el estado vacío ocupe la fila entera.
  // Casilla, seis de datos y «⋮»; las tres de pantalla ancha; campus y gestora si salen.
  const columnas = 8 + 3 + (showProjectColumn ? 1 : 0) + (veGestoras ? 1 : 0);

  // Rediseño #1441: «Importar» y «Exportar» a la vista, como botones discretos;
  // Wasapi, la configuración y el recorrido, en el «⋮». Mismos permisos y mismo
  // comportamiento que cuando eran botones sueltos. En el móvil la cabecera lleva
  // solo el «+», como la propuesta: estas acciones van al final de la lista.
  const accionesDeLaLista = vista === 'lista' ? (
          <>
            {esAdmin && can('leads.create') && (
              <Button variant="ghost" onClick={() => setCsvImportOpen(true)} title="Importar prospectos desde un CSV">
                Importar
              </Button>
            )}
            {filteredLeads.length > 0 && can('leads.export') && (
              <Button
                variant="ghost"
                onClick={abrirExport}
                disabled={exportLoading}
                title="Exportar (Excel/CSV/JSON) — todos los resultados filtrados"
                aria-label="Exportar"
              >
                {exportLoading ? 'Preparando…' : 'Exportar'}
              </Button>
            )}
            <MenuAcciones etiqueta="Más acciones de prospectos">
              {/* Es el recorrido de la lista: en «Equipo» sus partes están escondidas. */}
              {vista === 'lista' && <VerRecorrido id="prospectos" comoOpcion listo={!loading} />}
              <OpcionMenu icono={<WhatsappLogo size={16} aria-hidden="true" />} onClick={() => setWasapiOpen(true)} title="Descargar plantilla Wasapi (CSV bulk WhatsApp)" ariaLabel="Wasapi">
                Plantilla Wasapi (WhatsApp masivo)
              </OpcionMenu>
              {esAdmin && (
                <>
                  <SeparadorMenu />
                  <OpcionMenu icono={<Notepad size={16} aria-hidden="true" />} onClick={() => navigate('/configuracion/campos')}>
                    Campos personalizados de prospectos
                  </OpcionMenu>
                  <OpcionMenu icono={<PlugsConnected size={16} aria-hidden="true" />} onClick={() => navigate('/conexion/webhooks/prospectos')}>
                    Webhook de captura
                  </OpcionMenu>
                  <OpcionMenu icono={<ChatCircleText size={16} aria-hidden="true" />} onClick={() => navigate('/whatsapp/plantillas')}>
                    Plantillas de WhatsApp
                  </OpcionMenu>
                </>
              )}
            </MenuAcciones>
          </>
  ) : null;

  return (
    /* De borde a borde (rediseño #1441): las barras y la tabla llegan a los
       lados de la pantalla, como las pestañas. Se deshace el relleno del
       contenido (AppLayout: p-4 lg:p-6) y, debajo de las pestañas, su margen
       (SubNav: mb-4 lg:mb-5).
       El margen de scroll de lo que señala el recorrido: la barra fija de
       arriba no le tapa el principio. */
    <div className={'-mx-4 -mb-4 lg:-mx-6 lg:-mb-6 [&_[data-recorrido]]:scroll-mt-40 max-sm:[&_[data-recorrido]]:scroll-mt-64'
      + (huecoPestanas ? ' -mt-4 lg:-mt-5' : '')}>
      <LeadFormDialog open={formOpen && can('leads.create')} onClose={() => setFormOpen(false)} onSubmit={handleCreateLead} lead={null} />

      {/* Header compacto: titulo + acciones en la misma fila, todo h-9 */}
      <PageHeader
        title="Prospectos"
        subtitle="Explora y gestiona tus clientes potenciales"
        actions={(
          <>
          {!esMovil && accionesDeLaLista}
          {can('leads.create') && (
          // En el móvil, solo el «+» en un botón cuadrado (rediseño #1441).
          <Button data-recorrido="prospectos-nuevo" onClick={() => setFormOpen(true)} aria-label="Nuevo prospecto" className="max-sm:w-8 max-sm:px-0">
            <Plus size={16} aria-hidden="true" />
            <span className="hidden sm:inline">Nuevo prospecto</span>
          </Button>
          )}
          </>
        )}
      />

      {/* Lista / Equipo (#534, parte 4). La lista, primero y sin nada delante.
          Rediseño #1441: van en la fila de pestañas de arriba (Pipeline,
          Audiencias); si esa fila no está, aquí debajo, como antes. */}
      {(() => { const pestanas = (
      <div className={'flex gap-0.5' + (huecoPestanas ? '' : ' border-b border-border px-4 lg:px-6')} role="tablist" aria-label="Vista de prospectos" data-recorrido="prospectos-vistas">
        {([['lista', 'Lista'], ['equipo', 'Equipo']] as const).map(([v, texto]) => (
          <button key={v} type="button" role="tab" aria-selected={vista === v} onClick={() => setVista(v)}
            // Las mismas medidas que las pestañas de al lado (SubNav): 14 px, 12×10.
            className={'-mb-px border-b-2 px-2.5 py-3 text-sm font-medium whitespace-nowrap transition-colors '
              + (vista === v ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}>
            {texto}
          </button>
        ))}
      </div>
      ); return huecoPestanas ? createPortal(pestanas, huecoPestanas) : pestanas; })()}

      {vista === 'equipo' && (
        <div className="space-y-6 p-4 lg:px-6 lg:py-5" role="tabpanel" aria-label="Equipo">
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
      <div id="lista-de-prospectos" hidden={vista !== 'lista'} className="bg-card" role="tabpanel" aria-label="Lista">

      {/* LOS TRAMOS, A LA VISTA. Diego, 24/09: «esto debe funcionar
          directamente, tuve que tocarlo para verlo [...] sí o sí mostrar todos
          y atrasados, con filtros hoy, mañana, vencidos». Un filtro que hay que
          descubrir no lo usa nadie, y este es el que ordena la mañana. Desde el
          rediseño #1441 están aquí todos, con su cuenta (antes, cuatro aquí y el
          resto dentro de «Filtros»). Las cuentas son de toda la base (#132). */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border px-4 py-2.5 max-sm:hidden lg:px-6">
        <span className="mr-1 text-xs text-tenue max-2xl:sr-only">
          Cuándo toca
        </span>
        {([
          ['', 'Todos', undefined],
          ['urgent', 'Acción hoy', quickCounts?.urgent],
          ['overdue', 'Vencidos', quickCounts?.overdue],
          ['today', 'Hoy', quickCounts?.today],
          ['tomorrow', 'Mañana', quickCounts?.tomorrow],
          ['week', '7 días', quickCounts?.week],
          ['no-reminder', 'Sin programar', quickCounts?.noReminder],
          ['no-contact', 'Sin contacto', quickCounts?.noContact],
        ] as Array<[string, string, number | undefined]>).map(([valor, texto, cuantos]) => (
          <Chip
            key={valor || 'todos'}
            activo={quickFilter === valor}
            onClick={() => setQuickFilter(valor)}
            aria-pressed={quickFilter === valor}
            cuenta={typeof cuantos === 'number' ? cuantos : null}
            // Un cero no pide nada: en gris, para que salten a la vista los que sí tienen gente.
            cuentaTenue={cuantos === 0}
          >
            {texto}
          </Chip>
        ))}
        {/* Las dos alertas del Dashboard llegan aquí con su filtro (#534, parte 5):
            no tienen chip propio, así que se ven puestas y se quitan con la «×». */}
        {(quickFilter === 'sin-gestora' || quickFilter === 'sin-actividad') && (
          <Chip activo onQuitar={() => setQuickFilter('')} quitarEtiqueta="Quitar filtro rápido" aria-pressed>
            {quickFilter === 'sin-gestora' ? 'Sin gestora' : 'Sin actividad'}
          </Chip>
        )}
        {/* Los que han entrado desde la última vez; en el móvil va junto a los filtros. */}
        {newCount > 0 && (
          <Chip className="ml-auto" onClick={() => { setNewCount(0); refetch(); }} aria-label={`Actualizar. Han entrado ${newCount}`}
            icono={<ArrowClockwise size={14} className={loading ? 'animate-spin' : undefined} aria-hidden="true" />}>
            {newCount > 9 ? '9+' : newCount} {newCount === 1 ? 'nuevo' : 'nuevos'}
          </Chip>
        )}
      </div>

      {/* El buscador y el resto de filtros, juntos: son un solo paso del recorrido (#928).
          Rediseño #1441: chips a la izquierda; el orden y el buscador, a la derecha. */}
      <div data-recorrido="prospectos-filtros" className="border-b border-border px-4 py-2.5 lg:px-6">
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
        quitarTodos={quitarFiltros}
        quickCounts={quickCounts}
        filterDup={filterDup} setFilterDup={setFilterDup}
        filterReincidente={filterReincidente} setFilterReincidente={setFilterReincidente}
        stats={stats}
        leadsCount={leads.length}
        filteredCount={filteredLeads.length}
        total={total}
        nuevos={newCount}
        onActualizar={() => { setNewCount(0); refetch(); }}
        actualizando={loading}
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
        <div className="mx-4 my-3 rounded-lg border border-destructive/30 bg-destructive-soft p-6 text-center lg:mx-6">
          <WarningCircle size={32} className="text-destructive mx-auto mb-2" weight="regular" />
          <p className="text-sm text-destructive font-medium">{error}</p>
        </div>
      )}

      {/* La tabla, de borde a borde y sin recuadro (rediseño #1441). */}
      <div data-recorrido="prospectos-lista">
        {/* Desktop table */}
        <div className="relative hidden md:block overflow-x-auto">
          {/* Por debajo de 1536 px, menos margen entre columnas para que la fila entera,
              con «Entró» y el «⋮», quepa a 1280 (QA ronda 8). */}
          <Tabla envolver={false} className="[&_:is(th,td):not(:first-child)]:px-2.5 2xl:[&_:is(th,td):not(:first-child)]:px-3.5">
            <thead>
              <tr>
                <Th className="w-11">
                  {/* Marca la página que se ve: las acciones en bloque salen abajo. */}
                  <input
                    type="checkbox"
                    checked={todosMarcados}
                    ref={(el) => { if (el) el.indeterminate = algunoMarcado; }}
                    onChange={toggleSelectAll}
                    aria-label="Seleccionar todos los de esta página"
                    className={CASILLA}
                  />
                </Th>
                <Th>Nombre</Th>
                <Th>Estado</Th>
                {/* Lo que toca, justo detrás del estado: a 1280 queda en la primera vista (pasada 1). */}
                <Th>Siguiente paso</Th>
                <Th>Programa</Th>
                <Th>Origen</Th>
                <Th>Entró</Th>
                <Th className="hidden 2xl:table-cell">Teléfono</Th>
                <Th className="hidden 2xl:table-cell">Valor</Th>
                {showProjectColumn && (
                  <Th className="hidden 2xl:table-cell">Proyecto</Th>
                )}
                <Th className="hidden 2xl:table-cell">Último contacto</Th>
                {/* Quién lo lleva: para quien ve a las gestoras. A una gestora
                    le sobra, son todos suyos. */}
                {veGestoras && <Th>Gestor</Th>}
                <Th className="w-12"><span className="sr-only">Acciones</span></Th>
              </tr>
            </thead>
            <tbody>
              {loading && leads.length === 0 && (
                <>
                  {[1, 2, 3, 4, 5].map((i) => <SkeletonRow key={i} />)}
                </>
              )}
              {filteredLeads.map((lead) => {
                const pStyle = getPriorityStyle(getLeadPriority(lead));
                const isPorContactar = lead.estado === 'por_contactar' || lead.status === 'por_contactar';
                const marcado = selectedIds.includes(lead.id);
                const toca = cuandoToca(lead.next_reminder_at);
                const faltaInteraccion = lead.estado === 'contactado' && !lead.last_interaction_at;
                return (
                <Fila
                  key={lead.id}
                  onClick={() => setDrawerLeadId(lead.id)}
                  title={isPorContactar ? 'Por contactar — pendiente de primer contacto' : `Prioridad: ${pStyle.label}`}
                  // Sin franjas ni fondos de color (rediseño #1441): lo que pide
                  // acción lo dicen el estado y el «Siguiente paso» en rojo.
                  className={'cursor-pointer' + (marcado ? ' bg-info-soft/50' : '')}
                  aria-selected={marcado || undefined}
                >
                  <Td onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={marcado}
                      onChange={() => toggleSelected(lead.id)}
                      aria-label={`Seleccionar a ${lead.nombre}`}
                      className={CASILLA}
                    />
                  </Td>
                  <Td>
                    {/* Un nombre largo se corta (con el nombre entero al pasar
                        el ratón) para que no empuje «Siguiente paso» fuera de
                        la primera vista a 1280 (pasada 1). */}
                    <div className="flex min-w-0 items-center gap-[9px]">
                      <Iniciales nombre={lead.nombre} tamano="xs" neutro />
                      <span className={cn('min-w-0 max-w-40 truncate font-medium 2xl:max-w-[240px]', veGestoras && faltaInteraccion && 'max-w-24')} title={lead.nombre}>{lead.nombre}</span>
                      {lead.reincidente && <LeadFlagBadge kind="reincidente" className="shrink-0" />}
                      {lead.es_propuesto && <LeadFlagBadge kind="propuesto" className="shrink-0" />}
                      {lead.has_pending_spam_report && user?.role === 'superadmin' && <LeadFlagBadge kind="spam_pending" className="shrink-0" />}
                      {!lead.reincidente && lead.lead_duplicado_de && <LeadFlagBadge kind="duplicado" className="shrink-0" />}
                      {faltaInteraccion && <LeadFlagBadge kind="sin_interaccion" className="shrink-0" />}
                      {lead.dias_inactivo != null &&
                       lead.dias_alerta_inactividad != null &&
                       lead.dias_inactivo > lead.dias_alerta_inactividad &&
                       !['convertido', 'no_interesado'].includes(lead.estado) && (
                        <LeadFlagBadge kind="inactivo" daysInactive={lead.dias_inactivo} className="shrink-0" />
                      )}
                    </div>
                  </Td>
                  <Td>
                    <QuickStatusChange
                      leadId={lead.id}
                      currentStatus={lead.estado}
                      responsableId={lead.responsable_id}
                      onChanged={() => refetch?.()}
                    />
                  </Td>
                  <Td className="tabular-nums">
                    {toca ? (
                      <span
                        className={toca.vencido ? 'font-medium text-destructive' : toca.hoy ? 'text-foreground' : 'text-muted-foreground'}
                        title={toca.vencido ? 'Vencido' : undefined}
                      >
                        {toca.texto}
                      </span>
                    ) : <span className="text-muted-foreground">—</span>}
                  </Td>
                  <Td className="text-muted-foreground">
                    {lead.producto_interes ? (
                      <span className="block max-w-36 truncate 2xl:max-w-[220px]" title={lead.producto_interes}>
                        {lead.producto_interes}
                      </span>
                    ) : lead.landing_url ? (
                      (() => {
                        // El último tramo legible de la URL como «origen»:
                        // https://psikoaprende.com/contacto/ → «Desde: Contacto».
                        let label = 'origen web';
                        try {
                          const path = new URL(lead.landing_url).pathname.replace(/\/$/, '').split('/').filter(Boolean);
                          const last = path[path.length - 1] || 'home';
                          label = `Desde: ${last.replace(/-/g, ' ').replace(/^(.)/, (c) => c.toUpperCase())}`;
                        } catch { /* mantener fallback */ }
                        return (
                          <span className="block max-w-36 truncate 2xl:max-w-[220px] text-tenue" title={lead.landing_url}>
                            {label}
                          </span>
                        );
                      })()
                    ) : (
                      <span className="text-tenue">Por definir</span>
                    )}
                  </Td>
                  <Td className="text-muted-foreground">
                    {/* Solo el canal (rediseño #1441). El país se filtra en «Más filtros»
                        y se ve en la ficha; con varios campus, en la columna Proyecto. */}
                    {CHANNEL_LABELS[lead.origen] || lead.origen || <span className="text-tenue">—</span>}
                  </Td>
                  <Td className="tabular-nums text-muted-foreground">
                    {lead.created_at ? (
                      // La fecha y la hora exactas, al pasar el ratón.
                      <span title={new Date(lead.created_at).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}>
                        {conMayuscula(cuandoEntro(lead.created_at))}
                      </span>
                    ) : <span className="text-tenue">—</span>}
                  </Td>
                  <Td className="hidden 2xl:table-cell text-muted-foreground">{lead.telefono || <span className="text-tenue">—</span>}</Td>
                  <Td className="hidden 2xl:table-cell">
                    {lead.valor_oportunidad === 'alto' && <Badge variant="exito" title="Producto de valor alto">Alto</Badge>}
                    {lead.valor_oportunidad === 'medio' && <Badge variant="aviso" title="Producto de valor medio">Medio</Badge>}
                    {lead.valor_oportunidad === 'bajo' && <Badge variant="secondary" title="Producto de valor bajo">Bajo</Badge>}
                    {!lead.valor_oportunidad && <span className="text-tenue">—</span>}
                  </Td>
                  {showProjectColumn && (
                    <Td className="hidden 2xl:table-cell text-muted-foreground">{etiquetaCampusPais(lead.proyecto_nombre, lead.pais_origen) || '—'}</Td>
                  )}
                  <Td className="hidden 2xl:table-cell text-muted-foreground">
                    {lead.last_interaction_at ? formatFecha(lead.last_interaction_at) : <span className="text-tenue">Sin contacto</span>}
                  </Td>
                  {veGestoras && (
                    // Solo las iniciales, como en el 360: el nombre entero al pasar el ratón y para
                    // los lectores de pantalla. A 1280 la columna se salía por la derecha.
                    <Td>
                      <span className="inline-flex" title={lead.responsable_nombre || lead.gestor || sinGestor(lead)}>
                        <Iniciales nombre={lead.responsable_nombre || lead.gestor || '?'} tamano="xs" neutro />
                        <span className="sr-only">{lead.responsable_nombre || lead.gestor || 'Sin asignar'}</span>
                      </span>
                    </Td>
                  )}
                  <Td className="pr-5 text-right">
                    <QuickActions comoMenu lead={lead} onFichaRapida={() => setDrawerLeadId(lead.id)} onMarkContacted={handleMarkContacted} onConvert={handleConvert} onLogInteraction={handleLogInteraction} onCreateReminder={handleCreateReminder} onEnrollSequence={(l) => setEnrollLeadId(l.id)} onSoftDelete={puedeEliminar(lead) ? (l) => setDeletingLead(l) : undefined} motivoNoEliminar={puedeEliminar(lead) ? undefined : (lead.motivo_no_eliminar || porQueNo('leads.delete', 'borrar prospectos') || undefined)} onReportSpam={(user?.role === 'superadmin' || user?.role === 'admin') ? (l) => setReportingSpamLead(l) : undefined} templates={waTemplates} projectName={activeProject?.nombre} onEditTemplates={() => navigate('/whatsapp/plantillas')} />
                  </Td>
                </Fila>
                );
              })}
              {!loading && filteredLeads.length === 0 && !error && (
                <tr>
                  <td colSpan={columnas} className="px-5">
                    <EmptyState
                      icon={Users}
                      title="No se encontraron prospectos"
                      description="Ajusta los filtros o crea un nuevo prospecto manualmente."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </Tabla>
        </div>

        {/* Mobile cards */}
        <div className="md:hidden">
          {loading && leads.length === 0 && (
            <div className="p-8 text-center">
              <div className="w-8 h-8 border-4 border-primary/30 border-t-primary rounded-full animate-spin mx-auto" />
            </div>
          )}
          {filteredLeads.map((lead) => {
            const toca = cuandoToca(lead.next_reminder_at);
            return (
            /* Rediseño #1441: iniciales, nombre y programa; a la derecha, el estado
               y el siguiente paso. Pulsar abre el panel; el «⋮», las acciones. */
            <div
              key={lead.id}
              onClick={() => setDrawerLeadId(lead.id)}
              className="grid cursor-pointer grid-cols-[36px_minmax(0,1fr)_auto_auto] items-center gap-3 border-b border-border/60 px-4 py-3.5 text-sm leading-[1.45] transition-colors active:bg-muted/50"
            >
              <Iniciales nombre={lead.nombre} tamano="md" neutro className="text-xs" />
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">{lead.nombre}</div>
                <div className="truncate text-sm text-muted-foreground">
                  {lead.producto_interes || CHANNEL_LABELS[lead.origen] || lead.origen || 'Por definir'}
                </div>
              </div>
              <div className="text-right">
                <StatusBadge status={lead.estado} />
                <div className={'mt-[3px] text-xs tabular-nums ' + (toca?.vencido ? 'font-medium text-destructive' : 'text-tenue')}>
                  {toca ? toca.texto : '—'}
                </div>
              </div>
              <div className="-my-2 -mr-2" onClick={(e) => e.stopPropagation()}>
                <QuickActions comoMenu lead={lead} onFichaRapida={() => setDrawerLeadId(lead.id)} onMarkContacted={handleMarkContacted} onConvert={handleConvert} onLogInteraction={handleLogInteraction} onCreateReminder={handleCreateReminder} onEnrollSequence={(l) => setEnrollLeadId(l.id)} onSoftDelete={puedeEliminar(lead) ? (l) => setDeletingLead(l) : undefined} motivoNoEliminar={puedeEliminar(lead) ? undefined : (lead.motivo_no_eliminar || porQueNo('leads.delete', 'borrar prospectos') || undefined)} onReportSpam={(user?.role === 'superadmin' || user?.role === 'admin') ? (l) => setReportingSpamLead(l) : undefined} templates={waTemplates} projectName={activeProject?.nombre} onEditTemplates={() => navigate('/whatsapp/plantillas')} />
              </div>
            </div>
            );
          })}
          {!loading && leads.length === 0 && filteredLeads.length === 0 && !error && (
            <EmptyState
              icon={Users}
              title="No se encontraron prospectos"
              description="Ajusta los filtros o crea un nuevo prospecto manualmente."
            />
          )}
        </div>

        {/* El pie: el rango a la izquierda, Anterior y Siguiente a la derecha.
            Entre los dos, las páginas de alrededor para saltar sin ir de una en
            una (en el móvil, solo las flechas). */}
        {total > 0 && (
          <nav aria-label="Paginación" className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border px-4 py-2.5 text-sm text-muted-foreground lg:px-6">
            <span className="tabular-nums">{desde}–{hasta} de {total}</span>
            <span className="flex-1" />
            {totalPages > 1 && (
              <span className="hidden items-center gap-0.5 md:flex">
                {getVisiblePages().map((p) => (
                  <Button
                    key={p}
                    variant="ghost"
                    size="sm"
                    onClick={() => setPage(p)}
                    aria-current={p === page ? 'page' : undefined}
                    aria-label={`Página ${p}`}
                    className={'min-w-7 px-2 tabular-nums' + (p === page ? ' text-foreground' : '')}
                  >
                    {p}
                  </Button>
                ))}
              </span>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setPage(Math.max(1, page - 1))}
              disabled={page === 1}
              aria-label="Página anterior"
            >
              Anterior
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage(Math.min(totalPages, page + 1))}
              disabled={page >= totalPages}
              aria-label="Página siguiente"
            >
              Siguiente
            </Button>
          </nav>
        )}
      </div>

      {/* En el móvil, lo que en el PC va junto a «Nuevo prospecto» (#1441). */}
      {esMovil && accionesDeLaLista && (
        <div className="flex items-center gap-2 border-t border-border px-4 py-2.5">
          <span className="flex-1 text-sm text-tenue">Más acciones</span>
          {accionesDeLaLista}
        </div>
      )}

      {/* LO QUE TOCA, HOY Y MAÑANA. Diego, 18/11 (PR CRM#883): se queda en
          Prospectos, debajo de la lista, que ahora abre primero; y separado en
          «Hoy» y «Mañana», cada uno con su número. Es la misma cola del
          Dashboard: los números y las personas salen del servidor. En ISEIE
          los contadores del proceso siguen fuera de producción (Diego, 28/09):
          detrás de PROCESO_EN_PRUEBAS, como antes; la cola y el proceso
          comercial siguen en el menú de Prospectos. */}
      {PROCESO_EN_PRUEBAS && (
        <div>
          <LoQueTocaHoyYManana projectId={proyectoDeLaCola} projectIds={campusCsv} onAbrir={(id) => setDrawerLeadId(id)} />
        </div>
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
          filename={`prospectos-${activeProject?.slug || activeProject?.nombre || 'crm'}-${hoyEnMadrid()}`}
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
              <p className="text-xs text-muted-foreground mt-1">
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

