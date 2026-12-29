import { useEffect, useState, useCallback } from 'react';
import { Receipt, Eye, PaperPlaneTilt, CheckCircle, X, MagnifyingGlass, Gear, ArrowCounterClockwise, FileText, DownloadSimple, Trash, LinkSimple, ArrowUUpLeft, Info, CalendarBlank } from '@phosphor-icons/react';
import { Link, useLocation } from 'react-router-dom';
import { useProjectContext } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import PageHeader from '@/shared/components/ui/PageHeader';
import FacturacionAlDiaCard from '../components/FacturacionAlDiaCard';
import { colasQueSeVen } from '../lib/colasDeFacturacion';
import AvisoHuecosFacturas from '../components/AvisoHuecosFacturas';
import KpiCard from '@/shared/components/ui/KpiCard';
import client from '@/shared/api/client';
import { formatDateNumeric } from '@/shared/lib/format';
import { fmtMoneda } from '../currencies';
import { invoicesApi, invoiceFaltantes, esFacturaEmitida, faltaNifCliente, AVISO_FALTAN_DATOS_FISCALES } from '../api/invoices.api';
import type { Invoice, Issuer, VentaSinFactura } from '../api/invoices.api';
import InvoiceButton from '../components/InvoiceButton';
import EmitirBorradorDialog from '../components/EmitirBorradorDialog';
import AsociarVentaDialog from '../components/AsociarVentaDialog';
import EditarFechasDialog from '../components/EditarFechasDialog';
import CobrarProformaDialog from '../components/CobrarProformaDialog';
import AnularFacturaDialog from '../components/AnularFacturaDialog';
import EliminarPorErrorDialog from '../components/EliminarPorErrorDialog';
import DevolverAColaDialog, { devolverAColaEstado, AYUDA_DEVOLVER_A_COLA, NO_ES_LA_ULTIMA } from '../components/DevolverAColaDialog';
import FacturasPorRevisar from '../components/FacturasPorRevisar';
import TutorialButton from '../components/TutorialButton';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import VerComoFunciona from '@/shared/components/ui/VerComoFunciona';
import { toast } from '@/shared/hooks/useToast';
import usePermission from '@/shared/hooks/usePermission';
import { nifEstrictoPara } from '@/shared/lib/nifCliente';

/** Valor del desplegable de estado para el filtro «Faltan datos» (CRM#1396). */
const FALTAN_DATOS = 'faltan_datos';

/**
 * Una factura NUEVA a la que le falta un dato o con un NIF que no vale: no se
 * descarga ni se envía hasta completarla (Diego, 08/12). Las de antes del 09/12,
 * como siempre (se descargan aunque falte algo).
 */
function sinDatosParaSalir(inv: Invoice) {
  return inv.estado !== 'borrador' && inv.estado !== 'cancelada' && inv.tipo !== 'proforma'
    // Sin DNI/NIF no sale ninguna, nueva o vieja (Diego, 09/12/2026).
    && (faltaNifCliente(inv) || (nifEstrictoPara(inv) && invoiceFaltantes(inv).length > 0));
}

const fmt = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(Number(n || 0));
// Usa el formateador compartido: parsea 'YYYY-MM-DD' como fecha LOCAL. Con
// new Date(s) las fechas puras se leen como UTC y en husos negativos
// (America/Caracas, Bogota…) se pintaban un dia antes.
const fmtDate = (s: string | null) => s ? formatDateNumeric(s) : '—';

// 3.1.12 (Diego, 21/12): «factura anulada con la rectificativa tal». Vale tanto si
// se marcó anulada al abonarla como si solo tiene rectificativas que la cubren
// (las de antes no se marcaban, y las proformas tampoco). Si el abono no llega al
// total, «rectificada en parte».
function anulacionDe(inv: Invoice): null | { entera: boolean; abonos: string | null } {
  if (inv.tipo === 'rectificativa' || inv.estado === 'cancelada') return null;
  const abonos = inv.abonos_codigos || inv.anulada_abono_codigo || null;
  const total = Math.abs(Number(inv.total) || 0);
  const abonado = Number(inv.abonado_total) || 0;
  if (inv.anulada_at || (abonos && abonado >= total - 0.005)) return { entera: true, abonos };
  if (abonos) return { entera: false, abonos };
  return null;
}
const estaAnulada = (inv: Invoice) => anulacionDe(inv)?.entera === true;

const ESTADO_BADGE: Record<string, string> = {
  borrador: 'bg-amber-100 text-amber-800 border border-amber-300',
  emitida:  'bg-blue-100 text-blue-800',
  enviada:  'bg-amber-100 text-amber-800',
  pagada:   'bg-emerald-100 text-emerald-800',
  cancelada: 'bg-red-100 text-red-800',
};

type Stats = { total: number; emitidas: number; enviadas: number; pagadas: number; canceladas: number; total_facturado: number; total_cobrado: number; total_iva: number };

export default function InvoicesPage() {
  const { activeProject, projects, switchProject } = useProjectContext() as {
    activeProject: { id?: number | null; nombre?: string; sociedad_emisora_id?: number | null };
    projects: Array<{ id: number; nombre: string; sociedad_emisora_id?: number | null }>;
    switchProject: (id: number) => void;
  };
  // Sociedad a la que se pide saltar (abre el aviso "entra a este proyecto").
  const [socPrompt, setSocPrompt] = useState<{ id: number; nombre: string } | null>(null);
  const { user } = useAuth() as { user: { role?: string } | null };
  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin';
  // Por permiso del catálogo (#423), como el servidor: gestionar (editar,
  // eliminar, abonar) es «Corregir y abonar» —el backend valida además que sean
  // SUS facturas—; quien factura de verdad, «Emitir desde la cola». Los totales
  // de la sociedad, las ventas sin factura y los cobros sueltos son trabajo suyo.
  const { can, llevaEquipo } = usePermission();
  const canManage = can('facturas.gestionar');
  // «Ver cómo funciona» (CRM#856): si la factura automática y la auditoría están
  // encendidas en este servidor. null mientras no se sabe (el botón espera); si no
  // contesta, apagada: mejor decir «la enciende Diego» que recorrer una pantalla vacía.
  const [interruptores, setInterruptores] = useState<{ facturaAutomatica: boolean | null; auditoria: boolean | null }>(
    { facturaAutomatica: null, auditoria: null },
  );
  const puedeCola = can('facturas.cola');
  const puedeAuditoria = can('facturas.auditoria');
  useEffect(() => {
    if (puedeCola) {
      client.get('/factura-automatica/interruptor')
        .then((r: { data?: { activa?: boolean } }) => setInterruptores((s) => ({ ...s, facturaAutomatica: !!r.data?.activa })))
        .catch(() => setInterruptores((s) => ({ ...s, facturaAutomatica: false })));
    }
    if (puedeAuditoria) {
      client.get('/facturacion-auditoria/estado')
        .then((r: { data?: { activa?: boolean } }) => setInterruptores((s) => ({ ...s, auditoria: !!r.data?.activa })))
        .catch(() => setInterruptores((s) => ({ ...s, auditoria: false })));
    }
  }, [puedeCola, puedeAuditoria]);
  // Corregir, abonar, asociar a una venta y borrar: quien lleva un equipo
  // comercial no gestiona ninguna factura (Diego, 09/11: «solo Daniela»; el
  // servidor le da 403). No se le enseña lo que no puede hacer (QA 09/11).
  // Diego, 19/11/2026: con acceso a facturación («Poner número al cobrar») se ven
  // todas las facturas del campus y se corrigen, lleve o no un equipo.
  const accesoFacturacion = can('facturas.emitir');
  const gestionaFacturas = canManage && (!llevaEquipo || accesoFacturacion);
  // CRM#1034: borrar una EMITIDA por error es un permiso aparte.
  const puedeEliminarPorError = can('facturas.eliminar_por_error');
  // CRM#1301: devolver a la cola una mal emitida y sin enviar (gestora, líder y
  // admin). Que sea de SUS ventas lo dice la lista (`en_mi_alcance`).
  const puedeDevolverACola = can('facturas.devolver_a_cola');
  const puedeFacturar = can('facturas.cola');
  const pid = activeProject?.id;
  // «Todos los proyectos» (#218): sin campus, las de todos los suyos. El servidor
  // las recorta a los campus de quien mira; los ajustes siguen siendo por campus.
  const todos = pid === -1;
  const loc = useLocation();
  const [tab, setTab] = useState<'facturas' | 'proformas' | 'abonos'>(() => {
    const t = new URLSearchParams(loc.search).get('tab');
    return t === 'proformas' ? 'proformas' : t === 'abonos' ? 'abonos' : 'facturas';
  });
  const esProformas = tab === 'proformas';
  // «Factúrala desde la cola» (CRM#1043): `?cobro=` lleva a ese cobro en la cola.
  const cobroBuscado = (() => {
    const q = new URLSearchParams(loc.search);
    const paymentId = Number(q.get('cobro'));
    return paymentId > 0 ? { paymentId, projectId: Number(q.get('campus')) || null } : null;
  })();
  const esAbonos = tab === 'abonos';
  const tipoTab = tab === 'proformas' ? 'proforma' : tab === 'abonos' ? 'rectificativa' : 'normal';
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  // Fallo al cargar la lista (no es lo mismo que no tener facturas).
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [filters, setFilters] = useState({ search: '', estado: '', from: '', to: '' });
  // Paginacion: con cientos de facturas ya no cabian todas de una tacada.
  const PER_PAGE = 50;

  // Apuntar que una factura ya se le paso al cliente. Optimista: la marca
  // cambia al momento y si el servidor dice que no, se recarga y vuelve.
  async function marcarEntregada(inv: Invoice) {
    const ahora = inv.sent_at ? null : new Date().toISOString();
    setInvoices((lista) => lista.map((x) => (x.id === inv.id ? { ...x, sent_at: ahora } : x)));
    const r = await client.patch(`/invoices/${inv.id}/entregada`, { entregada: !inv.sent_at });
    if (!r?.success) {
      toast({ title: 'No se pudo guardar la marca', variant: 'destructive' });
      load();
    }
  }
  const [page, setPage] = useState(1);
  const [totalFacturas, setTotalFacturas] = useState(0);
  const [sending, setSending] = useState<number | null>(null);
  const [issuers, setIssuers] = useState<Issuer[]>([]);
  // Vista por SOCIEDAD (admin): '' = por proyecto; id = todas las facturas de esa
  // sociedad entre proyectos (global), con la columna Proyecto.
  const [filterIssuer, setFilterIssuer] = useState<string>('');
  // Dentro de una sociedad: filtrar por uno de sus proyectos. '' = todos.
  const [filterProject, setFilterProject] = useState<string>('');
  const [allIssuers, setAllIssuers] = useState<Issuer[]>([]);
  const porSociedad = isAdmin && !!filterIssuer;
  // Proyectos que pertenecen a la sociedad seleccionada (para el filtro).
  const sociedadProjects = porSociedad
    ? (projects || []).filter((p) => p.sociedad_emisora_id != null && String(p.sociedad_emisora_id) === filterIssuer)
    : [];
  // Solo se ofrecen sociedades a las que el usuario tiene acceso — es decir, las
  // que son sociedad emisora de alguno de SUS proyectos. Nunca se cruza la
  // facturación entre sociedades: para ver otra hay que entrar a un proyecto suyo.
  // Las colas de facturación que se pintan: una por campus con empresa o con «Todos».
  const colas = colasQueSeVen({ pid, porSociedad, sociedadProjects, filterProject, projects });
  const misSociedadIds = new Set((projects || []).map((p) => p.sociedad_emisora_id).filter((x) => x != null));
  const sociedadesVisibles = allIssuers.filter((i) => misSociedadIds.has(i.id));
  const proyectosDeSociedad = (issuerId: number) => (projects || []).filter((p) => p.sociedad_emisora_id === issuerId);
  /*
    El nombre de la sociedad, CON su alias cuando lo tiene.

    Dos emisores pueden compartir razon social y NIF y ser cosas distintas a
    efectos de numeracion. En MultiCRM paso con Solvenic: el desplegable sacaba
    dos opciones identicas, elegir era a ciegas, y una factura entera parecia no
    existir porque vivia en la otra.
  */
  const nombreSociedad = (i?: { razon_social?: string; alias?: string | null } | null): string =>
    i ? (i.alias ? `${i.razon_social} · ${i.alias}` : (i.razon_social || '')) : '';
  const [ventasSinFactura, setVentasSinFactura] = useState<VentaSinFactura[]>([]);
    // Facturas con abono por el total pero sin marcar anuladas (CRM-ISEIE#1025): el
  // hueco histórico de antes de que existiera el auto-marcado al rectificar.
  const [pendientesAnular, setPendientesAnular] = useState<Array<Pick<Invoice, 'id' | 'codigo' | 'total' | 'fecha_emision' | 'cliente_nombre'> & { abonado: number | string }>>([]);
  // Cobros de Stripe cobrados pero SIN cliente asociado: salen aqui igual que en
  // Pagos Stripe, porque hasta asociarlos no generan factura.
  const [stripeSinAsociar, setStripeSinAsociar] = useState<Array<{ id: number; customer_name: string | null; customer_email: string | null; amount: number; stripe_created_at: string }>>([]);
  // Borrador que se está validando/emitiendo (abre el diálogo de completar datos)
  const [emittingInv, setEmittingInv] = useState<Invoice | null>(null);
  const [deletingInv, setDeletingInv] = useState<Invoice | null>(null);
  const [asociarInv, setAsociarInv] = useState<Invoice | null>(null);
  // «Cambiar fecha» (09/12/2026): solo las fechas, sin pedir el DNI ni nada más.
  const [fechasInv, setFechasInv] = useState<Invoice | null>(null);
  const puedeCambiarFechas = can('facturas.editar_fechas');
  // Proforma que se está marcando cobrada (apunta el cobro y la pasa a factura).
  const [cobrarInv, setCobrarInv] = useState<Invoice | null>(null);
  // Anular una emitida con su motivo (CRM#793).
  const [anularInv, setAnularInv] = useState<Invoice | null>(null);
  // Eliminar una emitida por error, con su motivo (CRM#1034).
  const [eliminarErrorInv, setEliminarErrorInv] = useState<Invoice | null>(null);
  const [devolverInv, setDevolverInv] = useState<Invoice | null>(null);
  // Cobro por Stripe: al descargar se elige entre la factura del alumno (bruto)
  // y la copia de gestión (neto liquidado).
  const [descargarInv, setDescargarInv] = useState<Invoice | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Descarga el PDF. vista='gestor' baja la copia por el neto de Stripe.
  function descargar(inv: Invoice, vista?: 'gestor') {
    const prelim = inv.estado === 'borrador';
    const fname = (vista === 'gestor' ? 'NETO-' : '') + ((inv.codigo || `BORRADOR-${inv.id}`).replace('/', '-')) + '.pdf';
    // Se avisa siempre del resultado: antes, si el navegador ignoraba la descarga,
    // el botón parecía no hacer nada y no había forma de saber qué pasaba.
    toast({ title: 'Preparando el PDF…', description: fname });
    invoicesApi.downloadPdf(inv.id, fname, prelim, !prelim, vista)
      .then(() => toast({ title: '✓ Descargado', description: fname }))
      .catch((e: unknown) => toast({ title: 'No se pudo descargar el PDF', description: (e as { message?: string })?.message || 'Error desconocido', variant: 'destructive' }));
  }

  // Las tarjetas y «Ventas sin factura» con las mismas fechas y estado que la
  // lista (#233): con septiembre puesto enseñaban el acumulado de siempre.
  const hayFechas = Boolean(filters.from || filters.to);
  // Con un filtro puesto, la lista vacía no es «todavía no hay»: tras «Cobrada»
  // la proforma buscada pasa a factura y la pestaña decía «Sin proformas todavía».
  const hayFiltro = Boolean(filters.search.trim() || filters.estado || hayFechas);

  const load = useCallback(async () => {
    if (!pid) return;
    setErrorCarga(null);
    // «Faltan datos» (gemela de CRM#1396) no es un estado: va aparte y las
    // tarjetas siguen con todos los estados.
    const faltanDatos = filters.estado === FALTAN_DATOS;
    const filtros = faltanDatos ? { ...filters, estado: '', faltanDatos: 1 as const } : filters;
    const periodo = { from: filters.from, to: filters.to, estado: filtros.estado };
    setLoading(true);
    try {
      // Modo sociedad (admin): facturas globales de esa empresa emisora; el resto
      // (stats, emisores, ventas sin factura) sigue por proyecto activo.
      const listParams = porSociedad
        ? { issuerId: Number(filterIssuer), ...(filterProject ? { projectId: Number(filterProject) } : {}), ...filtros, tipo: tipoTab, page, limit: PER_PAGE }
        : todos
          ? { ...filtros, tipo: tipoTab, page, limit: PER_PAGE }
          : { projectId: pid, ...filtros, tipo: tipoTab, page, limit: PER_PAGE };
      const [r1, r2, r3, r4, r5] = await Promise.all([
        invoicesApi.list(listParams),
        porSociedad
          ? invoicesApi.stats({ issuerId: Number(filterIssuer), projectId: filterProject ? Number(filterProject) : null, ...periodo })
          : invoicesApi.stats({ projectId: todos ? null : pid, ...periodo }),
        invoicesApi.listIssuers(todos ? undefined : pid).catch(() => ({ success: false, data: [] as Issuer[] })),
        // Con «Todos» no se piden: aquí el servidor las da por UN campus.
        (todos
          ? Promise.resolve({ success: true, data: [] as VentaSinFactura[] })
          : invoicesApi.ventasSinFactura(pid, periodo)).catch(() => ({ success: false, data: [] as VentaSinFactura[] })),
        invoicesApi.pendientesDeAnular(pid).catch(() => ({ success: false, data: [] as Array<Pick<Invoice, 'id' | 'codigo' | 'total' | 'fecha_emision' | 'cliente_nombre'> & { abonado: number | string }> })),
      ]);
      if (r1.success) {
        setInvoices(r1.data || []);
        const pg = (r1 as { pagination?: { total?: number } }).pagination;
        setTotalFacturas(pg?.total ?? (r1.data || []).length);
      }
      if (r2.success) setStats(r2.data || null);
      if (r3.success) setIssuers(r3.data || []);
      if (r4.success) setVentasSinFactura(r4.data || []);
      if (r5.success) setPendientesAnular(r5.data || []);
      // Cobros Stripe sin asociar del proyecto (no bloqueante).
      // `sinEquivalente=1`: aqui solo los huecos DE VERDAD. Un cargo sin enlazar
      // que ya tiene su cobro apuntado a mano no es dinero que falte, y salia
      // repetido con la cola de facturacion. Para enlazarlos uno a uno esta la
      // pantalla de Pagos Stripe, que los sigue enseñando todos.
      // Con «Todos», no: es la cola de UN campus, y la de todos ya está en Pagos Stripe.
      if (todos) { setStripeSinAsociar([]); return; }
      client.get<typeof stripeSinAsociar>(`/stripe-payments?projectId=${pid}&linked=no&status=succeeded&facturables=1&sinEquivalente=1&limit=50`)
        .then((r) => { if (r.success) setStripeSinAsociar(r.data || []); })
        .catch(() => setStripeSinAsociar([]));
    } catch {
      // Sin esto, con el servidor caído la lista se quedaba vacía, como si no
      // hubiera facturas, y el error se escapaba (QA de la gemela de CRM#1396).
      setInvoices([]);
      setErrorCarga('El servidor no ha respondido.');
    } finally { setLoading(false); }
  }, [pid, filters, tipoTab, porSociedad, filterIssuer, filterProject, page]);
  useEffect(() => { load(); }, [load]);
  // Cualquier cambio de filtro o de pestaña devuelve a la primera pagina.
  useEffect(() => { setPage(1); }, [filters, tipoTab, pid, filterIssuer, filterProject]);

  // Al cambiar de sociedad, resetear el filtro de proyecto (los proyectos cambian).
  useEffect(() => { setFilterProject(''); }, [filterIssuer]);

  // Todas las sociedades (para el filtro por sociedad). Solo admin.
  useEffect(() => {
    if (!isAdmin) return;
    invoicesApi.listIssuers().then((r) => { if (r.success) setAllIssuers(r.data || []); }).catch(() => {});
  }, [isAdmin]);

  // Por defecto (admin): mostrar las facturas de la SOCIEDAD emisora del proyecto
  // (cruzando todos los proyectos de esa empresa), no solo las del proyecto activo.
  useEffect(() => {
    if (!isAdmin || issuers.length === 0) return;
    const soc = activeProject?.sociedad_emisora_id;
    const match = soc != null ? issuers.find((i) => i.id === soc) : null;
    const def = match || issuers.find((i) => (i as { es_default?: boolean }).es_default) || issuers[0];
    if (def) setFilterIssuer(String(def.id));
  }, [isAdmin, issuers, activeProject?.sociedad_emisora_id]);

  async function send(inv: Invoice) {
    if (!inv.cliente_email) {
      toast({ title: 'Sin email', description: 'La factura no tiene email del cliente', variant: 'destructive' });
      return;
    }
    setSending(inv.id);
    try {
      const res = await invoicesApi.send(inv.id);
      if (res.success) {
        toast({ title: '✓ Enviada', description: `${inv.codigo} → ${inv.cliente_email}` });
        await load();
      }
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    } finally { setSending(null); }
  }

  async function markPaid(inv: Invoice) {
    if (!confirm(`¿Marcar como pagada la factura ${inv.codigo}?`)) return;
    try {
      const res = await invoicesApi.markPaid(inv.id);
      if (res.success) {
        toast({ title: '✓ Pagada' });
        await load();
      }
    } catch (e: unknown) {
      const err = e as { message?: string };
      toast({ title: 'Error', description: err?.message, variant: 'destructive' });
    }
  }

  async function rectificar(inv: Invoice) {
    const motivo = prompt(
      `Crear factura RECTIFICATIVA (de abono) de ${inv.codigo}.\n\n` +
      `Generará una factura con importe NEGATIVO (-${fmt(Number(inv.total))}) que anula la original.\n\n` +
      `Motivo (anulación / devolución / error importe):`,
      'Anulación'
    );
    if (motivo === null) return;
    // Override opcional de empresa emisora (por defecto hereda la de la factura original)
    let issuerId: number | undefined;
    if (issuers.length > 1) {
      const opciones = issuers.map((i, idx) => `${idx + 1}. ${nombreSociedad(i)}${i.es_default ? ' (default)' : ''}`).join('\n');
      const sel = prompt(
        `Empresa que emite la rectificativa.\n` +
        `Dejá vacío para usar la misma de la factura original.\n\n${opciones}\n\nNº de empresa (o vacío):`,
        ''
      );
      if (sel && sel.trim()) {
        const n = parseInt(sel.trim(), 10);
        if (n >= 1 && n <= issuers.length) issuerId = issuers[n - 1].id;
      }
    }
    try {
      const res = await invoicesApi.rectificar(inv.id, { motivo: motivo || 'Anulación', issuerId });
      if (res.success && res.data) {
        toast({ title: '✓ Rectificativa creada', description: res.data.codigo });
        await load();
      } else {
        toast({ title: 'Error', description: (res as { error?: string }).error, variant: 'destructive' });
      }
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    }
  }

  // Marcar a mano una factura histórica con abono por el total (CRM-ISEIE#1025).
  async function marcarAnuladaPorAbono(id: number, codigo: string | null) {
    if (!confirm(`¿Marcar ${codigo || 'esta factura'} como Anulada?\n\nYa tiene un abono por el total. Si esta factura no tiene cobro propio enlazado y venía cubriendo cobros de la venta, esos cobros volverán a la cola de facturación.`)) return;
    try {
      const res = await invoicesApi.marcarAnuladaPorAbono(id);
      if (res.success) {
        toast({ title: '✓ Anulada', description: codigo || undefined });
        await load();
      } else {
        toast({ title: 'Error', description: (res as { error?: string }).error, variant: 'destructive' });
      }
    } catch (e: unknown) {
      const err = e as { data?: { error?: string }; message?: string };
      toast({ title: 'Error', description: err?.data?.error || err?.message, variant: 'destructive' });
    }
  }

  if (!pid) return <div className="p-8 text-muted-foreground">Selecciona un proyecto.</div>;

  return (
    <div className="space-y-5 pb-8">
      <PageHeader
        title="Facturas"
        subtitle={`Histórico fiscal — ${activeProject?.nombre || ''}`}
        actions={(
          // Gemela de CRM#917: sin `flex-wrap` los botones iban en una sola
          // línea y en el móvil sacaban la página de la pantalla.
          <div className="flex flex-wrap gap-2">
            <TutorialButton />
            {/* Anular una emitida, la rectificativa y los huecos (recorrido, 18/11). */}
            <VerRecorrido id="anular-factura" listo={!loading} />
            {/* Los abonos (rectificativas) solo los emite un administrador. Las
                gestoras pueden ver la pestaña pero no crear abonos. */}
            {!(esAbonos && !canManage) && (
              <Link to={esAbonos ? 'nueva?tipo=rectificativa' : esProformas ? 'nueva?tipo=proforma' : 'nueva'}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90">
                {esProformas ? <FileText size={14} weight="bold" /> : <Receipt size={14} weight="bold" />}
                {esAbonos ? 'Nuevo abono' : esProformas ? 'Nueva proforma' : 'Nueva factura'}
              </Link>
            )}
            {/* Formularios, facturas que salieron solas y la auditoría (#764, 24/11). */}
            {can('facturas.automatica') && (
              <Link to="automatica" data-recorrido="facturas-automatica"
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-sm font-semibold hover:bg-muted">
                <PaperPlaneTilt size={14} weight="bold" /> Facturación automática
              </Link>
            )}
            <Link to="configuracion"
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-sm font-semibold hover:bg-muted">
              <Gear size={14} weight="bold" /> Configuración
            </Link>
          </div>
        )}
      />

      {/* Probar lo nuevo de staging (CRM#856): un recorrido por función, solo al pulsarlo.
          Apagada en este servidor, el botón lo dice. */}
      {(can('facturas.cola') || can('facturas.auditoria') || can('facturas.emitir')) && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>Ver cómo funciona:</span>
          {interruptores.facturaAutomatica !== null && (
            <VerComoFunciona id="factura-automatica" texto="Factura automática" apagada={!interruptores.facturaAutomatica} compacto />
          )}
          {interruptores.auditoria !== null && (
            <VerComoFunciona id="auditoria-facturacion" texto="Auditoría y pausa" apagada={!interruptores.auditoria} compacto />
          )}
          <VerComoFunciona id="factura-duplicada" texto="Factura duplicada" compacto />
        </div>
      )}

      {/* Si la serie tiene agujeros, se dice aqui: es donde se factura. */}
      <AvisoHuecosFacturas projectId={activeProject?.id} />

      {/* Solo sale en el listado normal: es el estado de la facturacion, no de las proformas. */}
      {/* Con una empresa elegida arriba no hay un proyecto en la cabecera: una cola por campus
          suyo. Antes salía «todo facturado» con 20 cobros esperando en ACADEMIA IA (21/10). */}
      {/* Y con «Todos los proyectos», también una por campus suyo (25/11, Ana): antes no salía ninguna. */}
      {!esProformas && !esAbonos && (colas ? (
        <>
          {colas.varias && (
            <p className="text-[11px] text-muted-foreground">Cola de facturación por campus: solo salen los que tienen cobros por facturar.</p>
          )}
          {colas.campus.map((p) => (
            <FacturacionAlDiaCard key={p.id} projectId={p.id} titulo={p.nombre} ocultarSiVacia={colas.varias} resaltar={cobroBuscado} />
          ))}
        </>
      ) : <FacturacionAlDiaCard projectId={activeProject?.id} resaltar={cobroBuscado} />)}

      {/* Pestañas: facturas fiscales vs proformas (presupuestos). Gemela de
          CRM#917: a 320 px no caben las tres; la tira se desplaza ella sola en
          vez de ensanchar la página. */}
      <div className="inline-flex max-w-full overflow-x-auto rounded-lg border border-border bg-muted/30 p-1 text-sm font-semibold" data-recorrido="facturas-pestanas">
        {([['facturas', 'Facturas', Receipt], ['proformas', 'Proformas', FileText], ['abonos', 'Abonos', ArrowCounterClockwise]] as const).map(([k, label, Icon]) => (
          <button key={k} type="button" onClick={() => setTab(k)}
            className={`inline-flex items-center gap-1.5 px-4 h-8 rounded-md transition ${tab === k ? 'bg-primary text-primary-foreground shadow' : 'text-muted-foreground hover:text-foreground'}`}>
            <Icon size={14} weight="bold" /> {label}
          </button>
        ))}
      </div>

      {!esProformas && stats && puedeFacturar && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <KpiCard icon={Receipt} iconBg="bg-blue-50 text-blue-600 dark:bg-blue-950/30 dark:text-blue-400"
            label={hayFechas ? 'Facturas del periodo' : 'Total facturas'} numericValue={stats.total} />
          <KpiCard icon={Receipt} iconBg="bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-400"
            label="Facturado" numericValue={Number(stats.total_facturado)} format={(n) => fmt(Number(n))} />
          <KpiCard icon={CheckCircle} iconBg="bg-violet-50 text-violet-600 dark:bg-violet-950/30 dark:text-violet-400"
            label="Cobrado" numericValue={Number(stats.total_cobrado)} format={(n) => fmt(Number(n))} />
          <KpiCard icon={Receipt} iconBg="bg-amber-50 text-amber-600 dark:bg-amber-950/30 dark:text-amber-400"
            label="IVA acumulado" numericValue={Number(stats.total_iva)} format={(n) => fmt(Number(n))} />
        </div>
      )}

      <div className="bg-card border border-border rounded-md p-3 flex flex-wrap gap-2 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <MagnifyingGlass size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={filters.search} onChange={(e) => setFilters(f => ({ ...f, search: e.target.value }))}
            placeholder="Buscar por nº de factura, cliente, NIF o ID de ficha…" className="w-full h-9 pl-8 pr-3 rounded-md border border-border bg-background text-sm" />
        </div>
        {isAdmin && sociedadesVisibles.length > 1 && (
          <select value={filterIssuer}
            onChange={(e) => {
              const id = Number(e.target.value);
              // No se cruza facturación entre sociedades: si piden otra, se avisa
              // y se ofrece el atajo para entrar a uno de sus proyectos.
              if (id && String(id) !== String(activeProject?.sociedad_emisora_id)) {
                const soc = sociedadesVisibles.find((s) => s.id === id);
                if (soc) setSocPrompt({ id, nombre: nombreSociedad(soc) });
                return;
              }
              setFilterIssuer(e.target.value);
            }}
            title="La facturación se consulta dentro de su sociedad. Para ver otra, entra a uno de sus proyectos."
            className={`h-9 px-2 rounded-md border text-sm ${filterIssuer ? 'border-primary/50 bg-primary/5 text-primary font-semibold' : 'border-border bg-card'}`}>
            {sociedadesVisibles.map((i) => <option key={i.id} value={String(i.id)}>{nombreSociedad(i)}</option>)}
          </select>
        )}
        {porSociedad && sociedadProjects.length > 0 && (
          <select value={filterProject} onChange={(e) => setFilterProject(e.target.value)}
            title="Filtrar por un proyecto de esta sociedad"
            className={`h-9 px-2 rounded-md border text-sm ${filterProject ? 'border-primary/50 bg-primary/5 text-primary font-semibold' : 'border-border bg-card'}`}>
            <option value="">Todos los proyectos</option>
            {sociedadProjects.map((p) => <option key={p.id} value={String(p.id)}>{p.nombre}</option>)}
          </select>
        )}
        <select value={filters.estado} onChange={(e) => setFilters(f => ({ ...f, estado: e.target.value }))}
          className="h-9 px-2 rounded-md border border-border bg-card text-sm">
          <option value="">Todos los estados</option>
          <option value="emitida">Emitida</option>
          <option value="enviada">Enviada</option>
          <option value="pagada">Pagada</option>
          <option value="cancelada">Cancelada</option>
          {/* CRM#1396: las que piden «Completar datos» y no se pueden enviar ni descargar. */}
          <option value={FALTAN_DATOS}>Faltan datos del cliente</option>
        </select>
        {/* En el móvil las dos fechas no caben en una línea: cada una va con su
            etiqueta y, si no caben, «Hasta» baja a la siguiente. Antes la fila
            empujaba la página 34 px de lado a 375 px (18/11). */}
        <div className="flex flex-wrap items-center gap-1 text-xs max-sm:w-full">
          <span className="flex min-w-0 items-center gap-1 max-sm:flex-1">
            <label className="text-muted-foreground">Desde</label>
            <input type="date" value={filters.from} onChange={(e) => setFilters(f => ({ ...f, from: e.target.value }))}
              className="h-9 min-w-0 px-2 rounded-md border border-border bg-card text-sm max-sm:flex-1" />
          </span>
          <span className="flex min-w-0 items-center gap-1 max-sm:flex-1">
            <label className="text-muted-foreground ml-1">Hasta</label>
            <input type="date" value={filters.to} onChange={(e) => setFilters(f => ({ ...f, to: e.target.value }))}
              className="h-9 min-w-0 px-2 rounded-md border border-border bg-card text-sm max-sm:flex-1" />
          </span>
        </div>
      </div>

      {porSociedad && (
        <div className="text-xs rounded-md border border-primary/30 bg-primary/5 text-primary px-3 py-2">
          Mostrando facturas de <strong>{nombreSociedad(allIssuers.find((i) => String(i.id) === filterIssuer)) || 'la sociedad'}</strong>
          {filterProject
            ? <> · proyecto <strong>{sociedadProjects.find((p) => String(p.id) === filterProject)?.nombre}</strong>.</>
            : <> entre <strong>todos sus proyectos</strong> (correlativo en orden). La columna <strong>Proyecto</strong> indica a quién pertenece cada factura.</>}
        </div>
      )}

      {/* Cobros de Stripe sin asociar - tambien visibles aqui, no solo en Pagos Stripe.
          Hasta asociarlos a un cliente NO generan factura. */}
      {!esProformas && puedeFacturar && stripeSinAsociar.length > 0 && (
        <div className="bg-red-50/70 dark:bg-red-950/20 border border-red-300 dark:border-red-900/50 rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-red-200 dark:border-red-900/40 flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <X size={15} weight="bold" className="text-red-600" />
              <span className="font-semibold text-sm text-red-800 dark:text-red-300">Cobros de Stripe sin asociar</span>
              <span className="text-[11px] text-muted-foreground">
                &middot; {stripeSinAsociar.length} cobro{stripeSinAsociar.length !== 1 ? 's' : ''} sin cliente &mdash; <strong>no generan factura</strong> hasta asociarlos
              </span>
            </div>
            <Link to="/accounting/pagos-stripe"
              className="h-8 px-3 rounded-md bg-red-600 text-white text-[11px] font-semibold hover:bg-red-700 inline-flex items-center gap-1">
              Asociar en Pagos Stripe &rarr;
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <tbody>
                {stripeSinAsociar.slice(0, 8).map((p) => (
                  <tr key={p.id} className="border-b border-red-100 dark:border-red-900/20 last:border-0">
                    <td className="px-3 py-2 whitespace-nowrap">{fmtDate(p.stripe_created_at)}</td>
                    <td className="px-3 py-2 font-medium">{p.customer_name || '—'}</td>
                    <td className="px-3 py-2 text-muted-foreground">{p.customer_email || '—'}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-semibold">{fmt(Number(p.amount))}</td>
                    <td className="px-3 py-2 text-right">
                      <Link to="/accounting/pagos-stripe" className="text-[11px] font-bold text-red-700 dark:text-red-400 hover:underline">
                        NO ASOCIADO &middot; ASOCIAR
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {stripeSinAsociar.length > 8 && (
              <div className="px-3 py-2 text-[11px] text-muted-foreground">y {stripeSinAsociar.length - 8} más…</div>
            )}
          </div>
        </div>
      )}

      {!porSociedad && !esProformas && puedeFacturar && ventasSinFactura.length > 0 && (
        <div className="bg-amber-50/60 dark:bg-amber-950/10 border border-amber-200 dark:border-amber-900/40 rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-amber-200 dark:border-amber-900/40 flex items-center gap-2">
            <Receipt size={15} weight="bold" className="text-amber-600" />
            <span className="font-semibold text-sm">Ventas sin factura</span>
            <span className="text-[11px] text-muted-foreground">· {ventasSinFactura.length} venta{ventasSinFactura.length !== 1 ? 's' : ''} registrada{ventasSinFactura.length !== 1 ? 's' : ''} sin factura emitida</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead className="bg-amber-100/40 dark:bg-amber-950/20 border-b border-amber-200 dark:border-amber-900/40">
                <tr>
                  <th className="px-3 py-2 text-left text-xs text-muted-foreground">Fecha</th>
                  <th className="px-3 py-2 text-left text-xs text-muted-foreground">Cliente</th>
                  <th className="px-3 py-2 text-left text-xs text-muted-foreground">Producto</th>
                  <th className="px-3 py-2 text-right text-xs text-muted-foreground">Importe</th>
                  <th className="px-3 py-2 text-right text-xs text-muted-foreground">Acción</th>
                </tr>
              </thead>
              <tbody>
                {ventasSinFactura.map((v) => (
                  <tr key={v.conversion_id} className="border-b border-amber-100 dark:border-amber-900/20 last:border-0">
                    <td className="px-3 py-2">{fmtDate(v.fecha_conversion)}</td>
                    <td className="px-3 py-2 font-medium">{v.cliente_nombre}</td>
                    <td className="px-3 py-2 text-muted-foreground">{v.producto_contratado || '—'}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-semibold">{fmt(Number(v.importe_total))}</td>
                    <td className="px-3 py-2 text-right">
                      {Number(v.importe_pagado) > 0 ? (
                        // Ya cobrada: su factura sale de la cola (por pago y en orden de fecha), no de
                        // una proforma. Diego, 21/10: «todas las que salen en proforma ya están pagadas».
                        // «Factúrala desde la cola» lleva a SU cobro en la cola (CRM#1043).
                        v.primer_cobro_id ? (
                          <Link
                            to={`?cobro=${v.primer_cobro_id}${v.project_id ? `&campus=${v.project_id}` : ''}`}
                            onClick={() => setTab('facturas')}
                            className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                            title="Ya tiene cobros: su factura sale de la cola de facturación, por orden de fecha. Te lleva a ese cobro en la cola.">
                            Cobrada · factúrala desde la cola →
                          </Link>
                        ) : (
                          <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400" title="Ya tiene cobros: su factura sale de la cola de facturación, por orden de fecha.">
                            Cobrada · factúrala desde la cola
                          </span>
                        )
                      ) : (
                      <InvoiceButton
                        // El campus de la VENTA: con una empresa elegida arriba no hay un
                        // proyecto en la cabecera y la proforma salía con un 400 (21/10).
                        projectId={v.project_id ?? pid}
                        leadId={v.lead_id}
                        conversionId={v.conversion_id}
                        items={[{ descripcion: v.producto_contratado || 'Servicio', cantidad: 1, precio_unitario: Number(v.importe_total) }]}
                        onInvoiced={load}
                      />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!esProformas && !esAbonos && gestionaFacturas && (
  <FacturasPorRevisar items={pendientesAnular} onMarcar={marcarAnuladaPorAbono} />
)}

      <div className="bg-card border border-border rounded-lg overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-sm text-muted-foreground">Cargando…</div>
        ) : errorCarga ? (
          <div role="alert" className="p-10 text-center space-y-2">
            <p className="font-semibold text-sm">No se han podido cargar las facturas</p>
            <p className="text-xs text-muted-foreground">{errorCarga} No es que no haya facturas: vuelve a intentarlo en un momento.</p>
            <button type="button" onClick={() => load()} className="h-8 px-3 rounded-md border border-border bg-card text-xs font-semibold hover:bg-muted">Reintentar</button>
          </div>
        ) : invoices.length === 0 && filters.estado === FALTAN_DATOS ? (
          <div className="p-12 text-center space-y-2">
            <Receipt size={32} className="text-muted-foreground mx-auto" weight="duotone" />
            <p className="font-semibold text-sm">Ninguna factura con datos por completar</p>
            <p className="text-xs text-muted-foreground">Todas las de este filtro se pueden descargar y enviar.</p>
          </div>
        ) : invoices.length === 0 && hayFiltro ? (
          <div className="p-12 text-center space-y-2">
            <Receipt size={32} className="text-muted-foreground mx-auto" weight="duotone" />
            <p className="font-semibold text-sm">{esAbonos ? 'Ningún abono' : esProformas ? 'Ninguna proforma' : 'Ninguna factura'} con este filtro</p>
            <p className="text-xs text-muted-foreground">
              {esProformas ? 'Una proforma cobrada pasa a ser factura: búscala en «Facturas». ' : ''}Prueba con otra búsqueda o quita el filtro.
            </p>
            <button type="button" onClick={() => setFilters({ search: '', estado: '', from: '', to: '' })}
              className="h-8 px-3 rounded-md border border-border bg-card text-xs font-semibold hover:bg-muted">
              Quitar el filtro
            </button>
          </div>
        ) : invoices.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Receipt size={32} className="text-muted-foreground mx-auto" weight="duotone" />
            <p className="font-semibold text-sm">{esAbonos ? 'Sin abonos todavía' : esProformas ? 'Sin proformas todavía' : 'Sin facturas todavía'}</p>
            <p className="text-xs text-muted-foreground">{esAbonos ? 'Las facturas rectificativas (abono) que emitas aparecerán aquí.' : esProformas ? 'Genera una con “Nueva proforma”.' : 'Cuando emitas una factura desde una conversión aparecerá aquí.'}</p>
          </div>
        ) : (
          <table className="w-full text-[13px]">
            <thead className="bg-muted/50 border-y">
              <tr>
                <th className="px-3 py-2 text-left text-xs text-muted-foreground">Código</th>
                <th className="px-3 py-2 text-left text-xs text-muted-foreground">Fecha</th>
                <th className="px-3 py-2 text-left text-xs text-muted-foreground">Cliente</th>
                {porSociedad && <th className="px-3 py-2 text-left text-xs text-muted-foreground">Proyecto</th>}
                <th className="px-3 py-2 text-left text-xs text-muted-foreground">Gestora</th>
                <th className="px-3 py-2 text-right text-xs text-muted-foreground">Total</th>
                <th className="px-3 py-2 text-left text-xs text-muted-foreground">Estado</th>
                <th className="px-3 py-2 text-right text-xs text-muted-foreground">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => (
                <tr key={inv.id} className={`border-b last:border-0 hover:bg-muted/30 ${inv.tipo === 'rectificativa' ? 'bg-rose-50/40 dark:bg-rose-950/10' : inv.tipo === 'proforma' ? 'bg-slate-50/60 dark:bg-slate-900/20' : ''}`}>
                  <td className="px-3 py-2 font-mono font-semibold">
                    {inv.codigo || <span className="text-muted-foreground italic">— sin numerar —</span>}
                    {inv.tipo === 'rectificativa' && (
                      <span className="ml-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700">ABONO</span>
                    )}
                    {inv.tipo === 'proforma' && (
                      <span className="ml-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">PROFORMA</span>
                    )}
                    {/* Origen del cobro: factura generada automáticamente por un pago Stripe */}
                    {inv.metodo_pago === 'tarjeta_stripe' && (
                      <span className="ml-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700" title="Factura generada por un pago de Stripe">STRIPE</span>
                    )}
                    {inv.moneda && inv.moneda !== 'EUR' && (
                      <span className="ml-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800" title="Factura en moneda extranjera">{inv.moneda}</span>
                    )}
                    {inv.rectifica_codigo && (
                      <div className="text-[10px] text-muted-foreground font-normal">rectifica {inv.rectifica_codigo}</div>
                    )}
                    {/* Anulada (CRM#793) o con rectificativa (3.1.12): el número sigue ahí, con su abono. */}
                    {(() => {
                      const an = anulacionDe(inv);
                      if (!an) return null;
                      return (
                        <div className="mt-0.5 font-normal">
                          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${an.entera ? 'bg-destructive-soft text-destructive-soft-foreground' : 'bg-warning-soft text-warning-soft-foreground'}`}
                            title={an.entera ? 'Anulada: sigue en la serie, y su rectificativa la deja a cero' : 'Su rectificativa abona solo una parte'}>
                            {an.entera ? 'ANULADA' : 'RECTIFICADA EN PARTE'}
                          </span>
                          <div className="text-[10px] text-muted-foreground whitespace-normal break-words max-w-[16rem]">
                            {an.abonos
                              ? `${an.entera ? 'Factura anulada' : 'Rectificada en parte'} con la rectificativa ${an.abonos}`
                              : 'Factura anulada'}
                            {inv.motivo_anulacion ? ` · ${inv.motivo_anulacion}` : ''}
                            {inv.anulada_por_nombre ? ` · ${inv.anulada_por_nombre}` : ''}
                            {inv.anulada_at ? ` · ${fmtDate(inv.anulada_at)}` : ''}
                          </div>
                        </div>
                      );
                    })()}
                    {/*
                      Venta nueva o cuota.

                      Diego: «veo esos pagos y no sé cuáles son cuotas o
                      compras». Sin esto, un día con 7 facturas y 3 ventas
                      parece un día de 7 ventas: una venta a plazos emite una
                      factura por cada cobro.
                    */}
                    {inv.tipo !== 'proforma' && inv.clase === 'cuota' && (
                      <div className="mt-0.5">
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300"
                          title={inv.fecha_de_la_venta ? `Cuota de una venta del ${fmtDate(inv.fecha_de_la_venta)}` : 'Cuota de una venta anterior'}>
                          CUOTA
                        </span>
                        {inv.fecha_de_la_venta && (
                          <span className="ml-1 text-[10px] text-muted-foreground font-normal whitespace-nowrap">
                            venta del {fmtDate(inv.fecha_de_la_venta)}
                          </span>
                        )}
                      </div>
                    )}
                    {/* La misma venta partida en varias facturas: no es una
                        venta nueva --contarla como tal daba 4 donde habia 3--
                        ni es una cuota. */}
                    {/* Sin cobro propio, marcada como pagada, y la venta tiene
                        mas facturado que cobrado: el dinero de esta factura no
                        existe. Es la 2026/0102 de Flavia Gerez: 33 segundos
                        despues de la 0101, mismo importe, un solo cargo en
                        Stripe. */}
                    {inv.tipo !== 'proforma' && inv.sospecha_duplicada && (
                      <div className="mt-0.5">
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                          title="Marcada como pagada sin cobro propio, y la venta tiene más facturado que cobrado. Probablemente se emitió dos veces.">
                          ¿REPETIDA?
                        </span>
                      </div>
                    )}
                    {inv.tipo !== 'proforma' && inv.clase === 'parte' && (
                      <div className="mt-0.5">
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          title="Otra factura de una venta ya facturada. No cuenta como venta nueva.">
                          MISMA VENTA
                        </span>
                        {inv.fecha_de_la_venta && (
                          <span className="ml-1 text-[10px] text-muted-foreground font-normal whitespace-nowrap">
                            venta del {fmtDate(inv.fecha_de_la_venta)}
                          </span>
                        )}
                      </div>
                    )}
                    {inv.tipo !== 'proforma' && inv.clase === 'venta' && (
                      <div className="mt-0.5">
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                          title="Es la factura de una venta nueva">
                          VENTA
                        </span>
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2">{fmtDate(inv.fecha_emision)}</td>
                  <td className="px-3 py-2">
                    <div className="font-medium">{inv.cliente_nombre}</div>
                    <div className="text-[11px] text-muted-foreground">{inv.cliente_nif}</div>
                  </td>
                  {porSociedad && (
                    <td className="px-3 py-2 text-xs text-muted-foreground">{inv.proyecto_nombre || '—'}</td>
                  )}
                  <td className="px-3 py-2 text-xs text-muted-foreground">{inv.gestora_nombre || '—'}</td>
                  {/* Un abono se guarda en negativo y en la lista se enseña asi,
                      con su signo. Estuvo un tiempo sin el —la fila ya sale en
                      rojo y la columna Tipo dice «Abono»— pero entonces la
                      columna Total no cuadraba con lo que suma la factura por
                      debajo: se leian dos cobros donde hay un cobro y una
                      devolucion. Mismo criterio que en el PDF. */}
                  <td className={`px-3 py-2 text-right tabular-nums font-semibold ${Number(inv.total) < 0 ? 'text-rose-600' : ''}`}>
                    {inv.total_divisa != null && inv.moneda && inv.moneda !== 'EUR' ? (
                      <>
                        {fmtMoneda(Number(inv.total_divisa), inv.moneda)}
                        <span className="block text-[10px] font-normal text-muted-foreground">({fmt(Number(inv.total))})</span>
                      </>
                    ) : fmt(Number(inv.total))}
                  </td>
                  <td className="px-3 py-2">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${ESTADO_BADGE[inv.estado] || 'bg-muted'}`}>
                      {inv.estado.toUpperCase()}
                    </span>
                    {/* ENTREGADA O NO. Diego, 14/09: «añadir: factura enviada o no».

                        Es una MARCA, no un envio: de 206 facturas ninguna tenia
                        `sent_at`, porque lo unico que lo rellenaba era un correo
                        que aqui no se manda --«no enviemos NADA por correo»--.
                        Las facturas salen por donde cada uno las mande; esto solo
                        lleva la cuenta de cuales estan hechas. */}
                    {inv.tipo !== 'proforma' && inv.estado !== 'borrador' && (
                      <button
                        type="button"
                        onClick={() => marcarEntregada(inv)}
                        title={inv.sent_at ? `Entregada el ${fmtDate(inv.sent_at)} — pulsa para desmarcar` : 'Marcar como entregada al cliente (no manda nada)'}
                        className={`mt-0.5 block text-[10px] font-semibold px-1.5 py-0.5 rounded transition-colors ${
                          inv.sent_at
                            ? 'bg-success-soft text-success-soft-foreground'
                            : 'border border-dashed border-border text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {inv.sent_at ? '✓ entregada' : 'sin entregar'}
                      </button>
                    )}
                    {/* La factura salió sola sin mandarse (#764, 24/11). */}
                    {inv.envio_nota && !inv.sent_at && (
                      <span className="mt-0.5 block text-[10px] text-warning-soft-foreground max-w-[14rem] whitespace-normal">{inv.envio_nota}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    {/* Los botones bajan de línea cuando no caben. Con una fila que
                        llevaba «Email» y «Pagada», la tabla de Yolanda (ICTESS) se
                        salía por la derecha y la papelera quedaba fuera de la vista:
                        parecía que no podía eliminar (Diego, 23/10/2026). */}
                    <div className="inline-flex flex-wrap justify-end gap-1">
                      <button onClick={() => {
                          const prelim = inv.estado !== 'borrador' && inv.tipo !== 'proforma' && invoiceFaltantes(inv).length > 0;
                          invoicesApi.openPdf(inv.id, prelim).catch((e: unknown) => toast({ title: 'No se pudo abrir el PDF', description: (e as { message?: string })?.message, variant: 'destructive' }));
                        }}
                        title={inv.estado !== 'borrador' && inv.tipo !== 'proforma' && invoiceFaltantes(inv).length > 0 ? 'Ver vista preliminar (con marca de agua — faltan datos del cliente)' : 'Ver PDF'}
                        className="h-7 px-2 rounded border border-border text-[11px] hover:bg-muted inline-flex items-center gap-1">
                        <Eye size={11} /> Ver
                      </button>
                      {/* Factura en divisa: ademas de la suya, la version en euros.
                          La de la divisa lleva el euro entre parentesis debajo, pero
                          a veces hace falta el documento entero en euros. */}
                      {inv.moneda && inv.moneda !== 'EUR' && inv.total_divisa != null && (
                        <button onClick={() => {
                            invoicesApi.openPdf(inv.id, false, undefined, true)
                              .catch((e: unknown) => toast({ title: 'No se pudo abrir en euros', description: (e as { message?: string })?.message, variant: 'destructive' }));
                          }}
                          title={`Ver la misma factura totalizada en euros (esta va en ${inv.moneda})`}
                          className="h-7 px-2 rounded border border-border text-[11px] hover:bg-muted inline-flex items-center gap-1">
                          <Eye size={11} /> € 
                        </button>
                      )}
                      <button onClick={() => {
                          if (sinDatosParaSalir(inv)) return;
                          // Cobro por Stripe: hay dos versiones (alumno=bruto / gestión=neto),
                          // así que se pregunta cuál. En el resto se descarga directamente.
                          if (inv.tipo === 'normal' && inv.metodo_pago === 'tarjeta_stripe' && inv.estado !== 'borrador' && canManage) {
                            setDescargarInv(inv);
                            return;
                          }
                          descargar(inv);
                        }}
                        disabled={sinDatosParaSalir(inv)}
                        aria-label="Descargar factura"
                        title={sinDatosParaSalir(inv)
                          ? (faltaNifCliente(inv) ? AVISO_FALTAN_DATOS_FISCALES : `No se descarga hasta completar: ${invoiceFaltantes(inv).join(', ')}`)
                          : 'Descargar factura (PDF definitivo)'}
                        className="h-7 px-2 rounded border border-border text-[11px] hover:bg-muted inline-flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed">
                        <DownloadSimple size={11} />
                      </button>
                      {inv.estado === 'borrador' && can('facturas.edit') && (
                        <Link to={`nueva?editId=${inv.id}`}
                          title="Editar esta factura abierta"
                          className="h-7 px-2 rounded border border-sky-300 text-sky-700 dark:text-sky-300 text-[11px] font-semibold hover:bg-sky-50 dark:hover:bg-sky-950/30 inline-flex items-center gap-1">
                          <Gear size={11} weight="bold" /> Editar
                        </Link>
                      )}
                      {inv.estado === 'borrador' && (
                        <button onClick={() => setEmittingInv(inv)}
                          title="Validar los datos y emitir la factura (asigna número fiscal)"
                          className="h-7 px-2 rounded bg-amber-500 text-white text-[11px] font-semibold hover:bg-amber-600 inline-flex items-center gap-1">
                          <CheckCircle size={11} weight="bold" /> Validar y emitir
                        </button>
                      )}
                      {/* Corregir una factura YA emitida/pagada (IVA, datos, concepto) — admin.
                          Usa el MISMO panel completo que crear/editar (?editId). */}
                      {inv.estado !== 'borrador' && inv.estado !== 'cancelada' && gestionaFacturas && (
                        <Link to={`nueva?editId=${inv.id}`} data-recorrido="factura-editar"
                          title="Editar IVA, datos del cliente, concepto o fechas"
                          className="h-7 px-2 rounded border border-info/30 text-info-soft-foreground text-[11px] font-semibold hover:bg-info-soft inline-flex items-center gap-1">
                          <Gear size={11} weight="bold" /> Editar
                        </Link>
                      )}
                      {/* «Cambiar fecha» (09/12/2026): estaba escondido dentro de «Editar», que pide el
                          DNI. Aquí cambia solo la fecha; si choca con la anterior, ofrece moverla también. */}
                      {inv.estado !== 'borrador' && inv.estado !== 'cancelada' && puedeCambiarFechas && (
                        <button onClick={() => setFechasInv(inv)} data-recorrido="factura-cambiar-fecha"
                          title="Cambiar solo la fecha de emisión o de pago: no pide el DNI ni ningún otro dato"
                          className="h-7 px-2 rounded border border-border text-[11px] hover:bg-muted inline-flex items-center gap-1">
                          <CalendarBlank size={11} /> Cambiar fecha
                        </button>
                      )}
                      {/* Sin DNI/NIF (Diego, 09/12/2026): emitida y editable, pero no sale. Se dice aquí. */}
                      {inv.estado !== 'borrador' && inv.estado !== 'cancelada' && inv.tipo !== 'proforma' && faltaNifCliente(inv) && (
                        <span role="note" className="w-full text-right text-[11px] text-warning-soft-foreground">
                          {AVISO_FALTAN_DATOS_FISCALES}
                        </span>
                      )}
                      {inv.estado !== 'borrador' && inv.estado !== 'cancelada' && inv.tipo !== 'proforma' && invoiceFaltantes(inv).length > 0 && (
                        <button onClick={() => setEmittingInv(inv)}
                          title={faltaNifCliente(inv) ? AVISO_FALTAN_DATOS_FISCALES : `Para descargar/enviar debes rellenar: ${invoiceFaltantes(inv).join(', ')}`}
                          className="h-7 px-2 rounded bg-amber-500 text-white text-[11px] font-semibold hover:bg-amber-600 inline-flex items-center gap-1">
                          <CheckCircle size={11} weight="bold" /> Completar datos
                        </button>
                      )}
                      {/* «Enviar factura» también en las pagadas (01/12, Diego: «que salga un botón de
                          enviar factura desde el CRM»): las automáticas nacen pagadas y, con la
                          revisión por administración, se quedaban «Por enviar» sin forma de mandarlas. */}
                      {inv.estado !== 'borrador' && inv.estado !== 'cancelada' && inv.cliente_email && invoiceFaltantes(inv).length === 0 && (
                        <button onClick={() => send(inv)} disabled={sending === inv.id}
                          title={inv.sent_at ? `Volver a mandarla a ${inv.cliente_email}` : `Mandar la factura a ${inv.cliente_email}`}
                          className="h-7 px-2 rounded border border-border text-[11px] hover:bg-muted inline-flex items-center gap-1 disabled:opacity-50">
                          <PaperPlaneTilt size={11} /> {sending === inv.id ? '…' : (inv.sent_at ? 'Reenviar' : 'Enviar factura')}
                        </button>
                      )}
                      {inv.estado !== 'borrador' && inv.estado !== 'pagada' && inv.estado !== 'cancelada' && inv.tipo !== 'rectificativa' && inv.tipo !== 'proforma' && (
                        <button onClick={() => markPaid(inv)}
                          title="Marcar pagada"
                          className="h-7 px-2 rounded border border-border text-[11px] hover:bg-muted inline-flex items-center gap-1">
                          <CheckCircle size={11} /> Pagada
                        </button>
                      )}
                      {/* Una proforma no se marca «Pagada»: se apunta el cobro en su venta y
                          pasa a ser la factura, con su número. Lo hace quien factura. */}
                      {inv.tipo === 'proforma' && inv.estado !== 'borrador' && inv.estado !== 'cancelada' && puedeFacturar && (
                        <button onClick={() => inv.conversion_id && setCobrarInv(inv)}
                          disabled={!inv.conversion_id}
                          title={inv.conversion_id
                            ? 'El cliente ya pagó: apunta el cobro en la venta y la proforma pasa a ser la factura'
                            : 'Asóciala antes a la venta del cliente (botón «Venta»): el cobro se apunta en la venta'}
                          className="h-7 px-2 rounded border border-emerald-300 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/30 inline-flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed">
                          <CheckCircle size={11} weight="bold" /> Cobrada
                        </button>
                      )}
                      {inv.estado !== 'borrador' && inv.tipo !== 'rectificativa' && !estaAnulada(inv) && gestionaFacturas && (
                        <button onClick={() => rectificar(inv)}
                          title="Crear factura rectificativa (de abono)"
                          className="h-7 px-2 rounded border border-rose-300 text-[11px] text-rose-600 hover:bg-rose-50 inline-flex items-center gap-1">
                          <ArrowCounterClockwise size={11} /> Abono
                        </button>
                      )}
                      {/* Asociar la factura a una venta del cliente — Opción B. */}
                      {inv.estado !== 'cancelada' && gestionaFacturas && (
                        <button onClick={() => setAsociarInv(inv)}
                          title="Asociar esta factura a una venta del cliente"
                          className="h-7 px-2 rounded border border-border text-[11px] hover:bg-muted inline-flex items-center gap-1">
                          <LinkSimple size={11} /> Venta
                        </button>
                      )}
                      {/* Anular una emitida (ISEIE#478, gemela de CRM#793): con su motivo; sale su abono. */}
                      {gestionaFacturas && esFacturaEmitida(inv) && inv.tipo !== 'rectificativa' && !estaAnulada(inv) && inv.estado !== 'cancelada' && (
                        <button onClick={() => setAnularInv(inv)} data-recorrido="factura-anular"
                          title="Anular la factura indicando el motivo: queda apuntado quién y por qué, y sale su abono"
                          className="h-7 px-2 rounded border border-destructive/40 text-[11px] text-destructive hover:bg-destructive-soft inline-flex items-center gap-1">
                          <X size={11} weight="bold" /> Anular
                        </button>
                      )}
                      {/* «Devolver a la cola de facturación» (CRM#1301): la mal emitida y SIN
                          ENVIAR, la última de su serie. Su cobro vuelve a «Pendientes de
                          facturar» y la buena sale con el mismo número. Si no es la última,
                          no sale el botón: una frase dice que la anule administración. */}
                      {puedeDevolverACola && devolverAColaEstado(inv) === 'si' && (
                        <button onClick={() => setDevolverInv(inv)} data-recorrido="factura-devolver-cola"
                          title={AYUDA_DEVOLVER_A_COLA} aria-label={`Devolver a la cola de facturación la ${inv.codigo || 'factura'}`}
                          className="h-7 px-2 rounded border border-warning/40 text-[11px] font-semibold text-warning-soft-foreground hover:bg-warning-soft inline-flex items-center gap-1">
                          <ArrowUUpLeft size={11} weight="bold" /> Devolver a la cola
                        </button>
                      )}
                      {puedeDevolverACola && devolverAColaEstado(inv) === 'no_es_la_ultima' && (
                        <span data-recorrido="factura-devolver-no-ultima" title={NO_ES_LA_ULTIMA}
                          className="text-[11px] text-muted-foreground inline-flex items-center gap-1 max-w-[16rem]">
                          <Info size={11} className="shrink-0" /> No es la última de su serie: pide a administración que la anule.
                        </span>
                      )}
                      {/* Eliminar: borradores y proformas con «Anular y abonar»; una emitida, solo
                          POR ERROR y con su permiso (CRM#1034): sin enviar, sin cobro y la última de
                          su serie. Lo normal con una emitida es anularla (sale su abono). */}
                      {inv.estado !== 'cancelada' && (esFacturaEmitida(inv)
                        ? puedeEliminarPorError && inv.tipo !== 'rectificativa' && !estaAnulada(inv)
                        : gestionaFacturas) && (
                        <button onClick={() => (esFacturaEmitida(inv) ? setEliminarErrorInv(inv) : setDeletingInv(inv))} data-recorrido="factura-eliminar"
                          title={esFacturaEmitida(inv) ? 'Eliminar: solo si se emitió por error (si no, «Anular»)' : inv.tipo === 'proforma' ? 'Eliminar la proforma' : 'Eliminar el borrador'}
                          className="h-7 px-2 rounded border border-destructive/40 text-[11px] text-destructive hover:bg-destructive-soft inline-flex items-center gap-1">
                          <Trash size={11} weight="bold" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* PAGINACION.

          El estado `page` y el limite de 50 ya existian y viajaban a la API,
          pero no habia NADA que dejara cambiar de pagina: se veian las 50
          primeras y las demas no existian para el usuario. Con 205 facturas
          eso son 155 invisibles. Diego, 14/09: «paginacion en facturacion».

          Se enseña siempre el total --no solo cuando hay varias paginas--
          porque saber cuantas facturas hay es la mitad de la pregunta. */}
      {!loading && totalFacturas > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="text-muted-foreground tabular-nums">
            {totalFacturas <= PER_PAGE
              ? `${totalFacturas} ${totalFacturas === 1 ? 'factura' : 'facturas'}`
              : `${(page - 1) * PER_PAGE + 1}–${Math.min(page * PER_PAGE, totalFacturas)} de ${totalFacturas}`}
          </span>
          {totalFacturas > PER_PAGE && (
            <div className="flex items-center gap-2">
              <button type="button" disabled={page <= 1}
                onClick={() => setPage((n) => Math.max(1, n - 1))}
                className="h-9 px-3 rounded-md border border-border text-sm font-medium disabled:opacity-40 disabled:cursor-not-allowed hover:bg-muted/60">
                ← Anterior
              </button>
              <span className="text-muted-foreground tabular-nums px-1">
                {page} de {Math.ceil(totalFacturas / PER_PAGE)}
              </span>
              <button type="button" disabled={page >= Math.ceil(totalFacturas / PER_PAGE)}
                onClick={() => setPage((n) => n + 1)}
                className="h-9 px-3 rounded-md border border-border text-sm font-medium disabled:opacity-40 disabled:cursor-not-allowed hover:bg-muted/60">
                Siguiente →
              </button>
            </div>
          )}
        </div>
      )}

      {emittingInv && (
        <EmitirBorradorDialog
          invoice={emittingInv}
          onClose={() => setEmittingInv(null)}
          onEmitted={(codigo) => {
            setEmittingInv(null);
            toast({ title: '✓ Factura emitida', description: codigo });
            load();
          }}
        />
      )}

      {/* ¿Qué PDF? Solo se pregunta en cobros por Stripe. */}
      {descargarInv && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center p-4" onClick={() => setDescargarInv(null)}>
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" />
          <div role="dialog" className="relative bg-card rounded-xl border border-border w-full max-w-md p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold text-base mb-1">Descargar {descargarInv.codigo}</h3>
            <p className="text-xs text-muted-foreground mb-4">Este cobro entró por Stripe: elige qué versión necesitas.</p>
            <div className="space-y-2">
              <button onClick={() => { descargar(descargarInv); setDescargarInv(null); }}
                className="w-full text-left p-3 rounded-md border border-border hover:bg-muted/50">
                <div className="text-sm font-semibold">Factura del alumno</div>
                <div className="text-[11px] text-muted-foreground">Importe bruto: {fmt(Number(descargarInv.total))} — lo que pagó el alumno. Es la factura fiscal.</div>
              </button>
              <button onClick={() => { descargar(descargarInv, 'gestor'); setDescargarInv(null); }}
                className="w-full text-left p-3 rounded-md border border-violet-300 hover:bg-violet-50 dark:hover:bg-violet-950/30">
                <div className="text-sm font-semibold text-violet-700 dark:text-violet-300">Copia de gestión</div>
                <div className="text-[11px] text-muted-foreground">Importe neto liquidado por Stripe (descontada su comisión). Uso interno.</div>
              </button>
            </div>
            <div className="flex justify-end mt-4">
              <button onClick={() => setDescargarInv(null)} className="h-9 px-3 rounded-md border border-border bg-card text-sm">Cancelar</button>
            </div>
          </div>
        </div>
      )}
      {fechasInv && (
        <EditarFechasDialog invoice={fechasInv} onClose={() => setFechasInv(null)}
          onSaved={() => { setFechasInv(null); load(); }} />
      )}
      {asociarInv && (
        <AsociarVentaDialog invoice={asociarInv} onClose={() => setAsociarInv(null)}
          onSaved={() => { setAsociarInv(null); load(); }} />
      )}
      {cobrarInv && (
        <CobrarProformaDialog invoice={cobrarInv} onClose={() => setCobrarInv(null)}
          onSaved={() => { setCobrarInv(null); load(); }} />
      )}
      {anularInv && (
        <AnularFacturaDialog invoice={anularInv} onClose={() => setAnularInv(null)}
          onAnulada={() => { setAnularInv(null); load(); }} />
      )}
      {devolverInv && (
        <DevolverAColaDialog invoice={devolverInv} onClose={() => setDevolverInv(null)}
          onDevuelta={() => { setDevolverInv(null); load(); }} />
      )}
      {eliminarErrorInv && (
        <EliminarPorErrorDialog invoice={eliminarErrorInv} onClose={() => setEliminarErrorInv(null)}
          onEliminada={() => { setEliminarErrorInv(null); load(); }}
          onAnular={gestionaFacturas ? () => { setAnularInv(eliminarErrorInv); setEliminarErrorInv(null); } : undefined} />
      )}

      {/* Confirmación de borrado de factura (libera el número). */}
      {deletingInv && (
        <div className="fixed inset-0 z-[85] flex items-center justify-center p-4" onClick={() => !deleting && setDeletingInv(null)}>
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" />
          <div role="dialog" className="relative bg-card rounded-xl border border-border w-full max-w-md p-5" onClick={e => e.stopPropagation()}>
            <h3 className="font-semibold text-base mb-1 flex items-center gap-2 text-red-600"><Trash size={18} weight="bold" /> Eliminar factura</h3>
            <p className="text-sm text-muted-foreground mb-4">
              Vas a eliminar <b>{deletingInv.tipo === 'proforma' ? 'la proforma' : 'la factura'} {deletingInv.codigo}</b> ({fmt(Number(deletingInv.total))}).
              Es {deletingInv.tipo === 'proforma' ? 'una proforma' : 'un borrador'}: no es una factura emitida, así que se puede borrar.
              La venta se mantiene y podrás volver a facturarla. Esta acción no se puede deshacer.
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setDeletingInv(null)} disabled={deleting}
                className="h-9 px-4 rounded-md border border-border bg-card text-sm font-medium hover:bg-muted disabled:opacity-50">Cancelar</button>
              <button disabled={deleting}
                onClick={async () => {
                  setDeleting(true);
                  try {
                    const res = await invoicesApi.remove(deletingInv.id);
                    if (res.success) { toast({ title: '✓ Eliminada', description: deletingInv.codigo || undefined }); setDeletingInv(null); load(); }
                    else toast({ title: 'Error', description: (res as { error?: string }).error, variant: 'destructive' });
                  } catch (e: any) {
                    toast({ title: 'Error', description: e?.data?.error || e?.message, variant: 'destructive' });
                  } finally { setDeleting(false); }
                }}
                className="h-9 px-4 rounded-md bg-red-600 text-white text-sm font-semibold hover:bg-red-700 inline-flex items-center gap-1.5 disabled:opacity-50">
                <Trash size={15} weight="bold" /> {deleting ? 'Eliminando…' : 'Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Aviso: la facturación NO se cruza entre sociedades. Para ver otra hay que
          entrar a uno de sus proyectos — con atajo directo para cambiar. */}
      {socPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setSocPrompt(null)}>
          <div className="bg-card border border-border rounded-lg shadow-xl max-w-md w-full p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold text-base">Entra a un proyecto de {socPrompt.nombre}</h3>
            <p className="text-sm text-muted-foreground">
              La facturación se consulta <strong>dentro de cada sociedad</strong>: no se mezclan facturas
              de sociedades distintas. Para ver la de <strong>{socPrompt.nombre}</strong>, entra a uno de sus proyectos:
            </p>
            <div className="space-y-1.5 max-h-64 overflow-auto">
              {proyectosDeSociedad(socPrompt.id).map((p) => (
                <button key={p.id}
                  onClick={() => { switchProject(p.id); setSocPrompt(null); }}
                  className="w-full text-left px-3 py-2 rounded-md border border-border hover:bg-muted text-sm font-medium flex items-center justify-between">
                  <span>{p.nombre}</span>
                  <span className="text-[11px] text-primary font-semibold">Entrar →</span>
                </button>
              ))}
              {proyectosDeSociedad(socPrompt.id).length === 0 && (
                <p className="text-xs text-amber-600">No tienes proyectos asignados en esta sociedad.</p>
              )}
            </div>
            <div className="flex justify-end">
              <button onClick={() => setSocPrompt(null)} className="h-9 px-3 rounded-md border border-border bg-card text-sm">Cancelar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
