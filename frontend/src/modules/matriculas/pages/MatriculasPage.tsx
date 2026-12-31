import { useEffect, useRef, useState, useCallback, lazy, Suspense } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useProjectContext } from '@/contexts/ProjectContext';
import client from '@/shared/api/client';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import usePermission from '@/shared/hooks/usePermission';
import EmptyState from '@/shared/components/ui/EmptyState';
import NoSeHaPodidoLeer from '@/shared/components/ui/NoSeHaPodidoLeer';
import Segmentado from '@/shared/components/ui/Segmentado';
import SkeletonTable from '@/shared/components/ui/SkeletonTable';
import MatriculasFiltros, { SIN_FILTROS, type Filtros } from '../components/MatriculasFiltros';
import { GraduationCap, Eye, PlugsConnected, Certificate, ChatText, SealCheck } from '@phosphor-icons/react';
import { ESTADO_LABEL, ESTADO_COLOR, enHoraDeMadrid } from '../lib/estados';
import { toast } from '@/shared/hooks/useToast';
import PromptDialog from '@/shared/components/ui/PromptDialog';
import WebhooksTab from '../components/WebhooksTab';
import MatriculaDetail from '../components/MatriculaDetail';
import DocumentosLista from '../components/DocumentosLista';
import { loQueFalta } from '../lib/documentos';
import { useCertifexPanel } from '@/shared/lib/certifexPanel';
import { ponerAmbito, TODOS_LOS_PROYECTOS } from '@/shared/lib/ambitoInforme';
// El recorrido guiado del listado (#619, tanda G). Certificaciones y Diplomas no lo llevan: son de Certifex.
import VerRecorrido from '@/shared/components/ui/VerRecorrido';

// Certificaciones (Certifex). Diego, 30/09: «meterlo en la parte de matrículas en
// una subsección que sea certificaciones [...] cuando alguien termina la formación,
// en el CRM aprobamos y Certifex emite». Carga aparte: es una pantalla grande y
// solo la abre administración.
const CertifexEmisionesPage = lazy(() => import('@/modules/certifex/pages/CertifexEmisionesPage'));
const CertifexConsultasPage = lazy(() => import('@/modules/certifex/pages/CertifexConsultasPage'));
// Diplomas (#272): lo que el alumno pide desde Moodle y los diplomas emitidos. Misma
// regla que Certificaciones: en desarrollo, solo en pruebas, y solo administración.
const CertifexDiplomasPage = lazy(() => import('@/modules/certifex/pages/CertifexDiplomasPage'));

/** El campus y la empresa a la que pertenece. */
const deQuien = (m: { campus_nombre?: string | null; empresa_nombre?: string | null }) => [m.campus_nombre, m.empresa_nombre].filter(Boolean).join(' · ') || '—';

/** «28 dic 2026, 13:06» → «28 dic, 13:06» si es de este año: en el móvil no sobra sitio. */
const sinEsteAno = (fecha: string) => fecha.replace(` ${new Date().getFullYear()},`, ',');

function Estado({ estado }: { estado: string }) {
  return <span className={`inline-block shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${ESTADO_COLOR[estado]}`}>{ESTADO_LABEL[estado]}</span>;
}

function BotonVer({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" data-recorrido="admision-ver" onClick={onClick} aria-label="Ver la solicitud de admisión"
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40">
      <Eye size={16} />
    </button>
  );
}

/** El enlace a la venta, si la hay. Sin venta no se dice nada: lo decían casi todas las filas. */
function Venta({ conversionId }: { conversionId?: number | null }) {
  if (!conversionId) return null;
  return <Link to={`/ventas/${conversionId}`} onClick={(e) => e.stopPropagation()} className="text-primary underline-offset-2 hover:underline">Ver venta</Link>;
}

export default function MatriculasPage() {
  const { activeProject, activeIssuerId, activeIssuer } = useProjectContext() as {
    activeProject: { id?: number | null; nombre?: string } | null;
    activeIssuerId: number | null; activeIssuer: { nombre?: string } | null;
  };
  // El listado va por campus, por empresa o con «Todos» (#199: «por empresa y con
  // "Todos los proyectos", como el resto del CRM»). Los webhooks no: se montan
  // para un campus, y sin uno elegido se dice que hay que elegirlo.
  const campusElegido = !activeIssuerId && activeProject?.id && activeProject.id !== TODOS_LOS_PROYECTOS ? activeProject : null;
  const nombreAmbito = activeIssuerId ? (activeIssuer?.nombre || 'esta empresa')
    : campusElegido ? (campusElegido.nombre || 'este campus') : 'todos los campus';
  const { can, tieneRol } = usePermission();
  // Certificaciones tiene dirección propia (/matriculas/certificaciones):
  // la campana enlaza ahí y no depende del proyecto elegido, porque Certifex va por
  // campus de Certifex, no por proyecto del CRM.
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // `?pestana=webhooks` abre la de webhooks: el apartado Conexión › Webhooks
  // (gemela de CRM#755) enlaza aquí el de admisión. Al pasar a otra pestaña se
  // quita de la dirección, para que recargar no devuelva a la de webhooks.
  const [tab, setTab] = useState(() => (params.get('pestana') === 'webhooks' ? 'webhooks' : 'list'));
  useEffect(() => {
    if (params.get('pestana') === 'webhooks') setTab('webhooks');
  }, [params]);
  useEffect(() => {
    if (tab !== 'webhooks' && params.has('pestana')) {
      const sin = new URLSearchParams(params);
      sin.delete('pestana');
      setParams(sin, { replace: true });
    }
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps
  // Certificaciones y Diplomas (Certifex) se encienden por configuración
  // (#892, ver shared/lib/certifexPanel.ts): apagadas mientras no se enlace
  // Certifex; apagadas, la dirección cae en el listado.
  const certifexPanel = useCertifexPanel();
  const enCertificaciones = certifexPanel && location.pathname.replace(/\/$/, '').endsWith('/certificaciones');
  const enDiplomas = certifexPanel && location.pathname.replace(/\/$/, '').endsWith('/diplomas');
  const enCertifex = enCertificaciones || enDiplomas;
  // Los mismos roles que la API: emitir es de administración; las consultas de la web
  // las ve también soporte.
  const verEmisiones = tieneRol('superadmin', 'admin') && can('diplomas.view_emisiones');
  const verConsultas = tieneRol('superadmin', 'admin', 'soporte') && can('certifex_consultas.view');
  // Diplomas: administración los maneja; quien tenga `diplomas.view` (#384) los
  // VE, en solo lectura y con sus campus. Quien tenga `diplomas.emit` (Diego,
  // 22/10/2026: «que Dayana pueda emitir») los revisa, aprueba, emite y envía,
  // también con sus campus; rechazar, corregir y revocar siguen siendo de
  // administración. Es la misma regla que la API.
  const emiteDiplomas = verEmisiones || can('diplomas.emit');
  const verDiplomas = emiteDiplomas || can('diplomas.view');
  const diplomasSoloLectura = !emiteDiplomas;
  const diplomasSoloEmitir = emiteDiplomas && !verEmisiones;
  const vistaCert = params.get('vista') === 'consultas' || !verEmisiones ? 'consultas' : 'emisiones';
  const [data, setData] = useState([]);
  const [stats, setStats] = useState<{ total: number; solicitudes: number; pendientes: number; validadas: number; rechazadas: number }>({ total: 0, solicitudes: 0, pendientes: 0, validadas: 0, rechazadas: 0 });
  const [loading, setLoading] = useState(true);
  // Los filtros de Diego (#199): estado, curso, campus y fechas, en el desplegable
  // «Filtros» como en Prospectos; el buscador, arriba.
  const [filtros, setFiltros] = useState<Filtros>(SIN_FILTROS);
  const [search, setSearch] = useState('');
  const [cursos, setCursos] = useState<string[]>([]);
  // Los campus del filtro, los que da el servidor: los del ámbito (con «Todos»
  // del CRM entero, sin los de pruebas, que la lista no enseña).
  const [campusDelServidor, setCampusDelServidor] = useState<Array<{ id: number; nombre?: string }>>([]);
  // De 50 en 50: «Ver más» pide la página siguiente.
  const [pagina, setPagina] = useState(1);
  const [totalDeLaLista, setTotalDeLaLista] = useState(0);
  const [cargandoMas, setCargandoMas] = useState(false);
  const hayFiltros = !!(search.trim() || filtros.estado || filtros.curso || filtros.campusId || filtros.desde || filtros.hasta);
  const quitarFiltros = () => { setFiltros(SIN_FILTROS); setSearch(''); };
  // Los campus entre los que se puede filtrar. Con un campus en la cabecera no hay nada que elegir.
  const campusDelAmbito = campusElegido ? [] : campusDelServidor;
  const variosCampus = !campusElegido;
  const [detail, setDetail] = useState(null);

  // El enlace del aviso por correo (#714): /matriculas?matricula=ID abre su
  // ficha. El correo no lleva datos; la ficha, sí, y pide sesión y permiso como siempre.
  const matriculaDelEnlace = params.get('matricula');
  useEffect(() => {
    if (!matriculaDelEnlace || !/^[1-9]\d{0,14}$/.test(matriculaDelEnlace)) return;
    let vivo = true;
    client.get(`/matriculas/${matriculaDelEnlace}`)
      .then((res) => { if (vivo && res?.success && res.data?.id) setDetail(res.data); })
      .catch((err: any) => {
        const e = err?.data?.error;
        const motivo = typeof e === 'string' ? e : (typeof e?.message === 'string' ? e.message : 'Puede que no sea de tus campus.');
        if (vivo) toast({ title: 'No se puede abrir esa solicitud', description: motivo, variant: 'destructive' });
      });
    return () => { vivo = false; };
  }, [matriculaDelEnlace]);
  const cerrarFicha = () => {
    setDetail(null);
    if (params.get('matricula')) {
      const sin = new URLSearchParams(params);
      sin.delete('matricula');
      setParams(sin, { replace: true });
    }
  };
  const [rechazoTarget, setRechazoTarget] = useState(null);

  // Al cambiar la cabecera, el campus filtrado puede dejar de ser de este ámbito.
  useEffect(() => { setFiltros((f) => (f.campusId ? { ...f, campusId: '' } : f)); }, [activeIssuerId, activeProject?.id]);

  const [fallo, setFallo] = useState(false);
  /** La lista: la primera página (pantalla nueva) o, con `mas`, la siguiente añadida debajo. */
  const load = useCallback(async (mas = false) => {
    const siguiente = mas === true ? pagina + 1 : 1;
    if (mas === true) setCargandoMas(true); else { setLoading(true); setFallo(false); }
    try {
      const params = ponerAmbito(new URLSearchParams(), { activeIssuerId, activeProject });
      params.set('page', String(siguiente));
      if (filtros.estado) params.set('estado', filtros.estado);
      if (filtros.curso) params.set('curso', filtros.curso);
      if (filtros.campusId) params.set('campusId', filtros.campusId);
      if (filtros.desde) params.set('desde', filtros.desde);
      if (filtros.hasta) params.set('hasta', filtros.hasta);
      if (search.trim()) params.set('search', search.trim());
      const res = await client.get(`/matriculas?${params}`);
      if (res.success) {
        setData((antes) => (siguiente > 1 ? [...antes, ...(res.data || [])] : (res.data || [])));
        setPagina(siguiente);
        setTotalDeLaLista(Number((res.pagination as { total?: number } | undefined)?.total) || 0);
        setCursos(Array.isArray(res.cursos) ? res.cursos : []);
        setCampusDelServidor(Array.isArray(res.campus) ? res.campus : []);
        const s = (res.stats || {}) as Partial<typeof stats>;
        setStats({ total: s.total ?? 0, solicitudes: s.solicitudes ?? 0, pendientes: s.pendientes ?? 0, validadas: s.validadas ?? 0, rechazadas: s.rechazadas ?? 0 });
      }
    } catch {
      // Con la lista a la vista, «Cargar más» avisa y no la quita; si falla la primera página, el aviso va en su sitio.
      if (siguiente > 1) toast({ title: 'No se han podido leer más solicitudes', description: 'Comprueba la conexión y vuelve a intentarlo.', variant: 'destructive' });
      else setFallo(true);
    } finally { setLoading(false); setCargandoMas(false); }
  }, [activeIssuerId, activeProject?.id, filtros, search, pagina]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cada vez que cambian la cabecera, los filtros o la búsqueda, desde la primera página.
  useEffect(() => { load(); }, [activeIssuerId, activeProject?.id, filtros, search]); // eslint-disable-line react-hooks/exhaustive-deps

  // En el móvil la fila de pestañas se desliza y «Diplomas», la última, quedaba fuera de
  // la vista: la activa se trae a la vista al entrar.
  const pestanaDiplomas = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (enDiplomas) pestanaDiplomas.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [enDiplomas]);

  async function handleEstado(m, estado) {
    if (estado === 'rechazada') {
      setRechazoTarget(m);
      return;
    }
    try {
      const res = await client.post(`/matriculas/${m.id}/estado`, { estado, motivo_rechazo: null });
      toast({ title: estado === 'datos_validados' ? 'Datos validados' : 'Matrícula validada' });
      load();
      // La ficha sigue abierta, con el estado nuevo, sus botones y la línea del historial.
      if (detail?.id === m.id && res?.data) setDetail(res.data);
    } catch (err) { toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' }); }
  }

  async function confirmRechazo(motivo) {
    if (!rechazoTarget || !motivo) return;
    const m = rechazoTarget;
    setRechazoTarget(null);
    try {
      const res = await client.post(`/matriculas/${m.id}/estado`, { estado: 'rechazada', motivo_rechazo: motivo });
      toast({ title: 'Rechazada' });
      load();
      if (detail?.id === m.id && res?.data) setDetail(res.data);
    } catch (err) { toast({ title: 'Error', description: err?.data?.error, variant: 'destructive' }); }
  }

  return (
    /* El margen de scroll de lo que señala el recorrido (#619, tanda G): que la
       barra fija de arriba no tape el principio de lo señalado. */
    // La forma nueva (pasada 2): pestañas subrayadas sin icono, cifras en la franja, filtros
    // y lista de borde a borde. Lo que viene de otra pantalla (Diplomas, Certificaciones,
    // Webhooks) lleva el borde de la página.
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        /* Cada pestaña con su nombre, el del menú: en Diplomas decía «Solicitud de admisión». */
        title={enDiplomas ? 'Diplomas' : enCertificaciones ? 'Certificaciones' : 'Solicitud de admisión'}
        subtitle={enDiplomas
          ? 'Lo que piden los alumnos al terminar, y los diplomas emitidos, enviados y revocados'
          : enCertificaciones
          ? 'Quien termina la formación se aprueba aquí, y Certifex emite su título'
          : `${stats.total || 0} ${stats.total === 1 ? 'solicitud' : 'solicitudes'} en ${campusDelServidor.find((c) => String(c.id) === filtros.campusId)?.nombre || nombreAmbito}`}
        actions={enDiplomas ? null
          : enCertificaciones ? (verConsultas ? <VerRecorrido id="certificaciones" /> : null)
          : <VerRecorrido id="solicitud-admision" listo={!loading} />}
      />

      <div data-recorrido="admision-pestanas" className="flex gap-0.5 overflow-x-auto overflow-y-hidden border-b border-border bg-card px-2 lg:px-4 [&>button]:shrink-0">
        <button
          onClick={() => { setTab('list'); if (enCertifex) navigate('/matriculas'); }}
          className={`-mb-px flex items-center gap-1.5 whitespace-nowrap px-2.5 py-3 text-sm font-medium border-b-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${!enCertifex && (tab === 'list' || (tab === 'webhooks' && !verEmisiones)) ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
        >
          {/* Con `?pestana=webhooks` y sin permiso para esa pestaña se enseña el
              listado (más abajo): se marca el listado, no ninguna. */}
          Listado
        </button>
        {/* Los webhooks, como en la API: solo admin y super admin (#198). */}
        {verEmisiones && (
          <button
            onClick={() => { setTab('webhooks'); if (enCertifex) navigate('/matriculas'); }}
            className={`-mb-px flex items-center gap-1.5 whitespace-nowrap px-2.5 py-3 text-sm font-medium border-b-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${!enCertifex && tab === 'webhooks' ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            <span className="hidden sm:inline">Webhooks de admisión</span><span className="sm:hidden">Webhooks</span>
          </button>
        )}
        {certifexPanel && verConsultas && (
          <button
            onClick={() => navigate('/matriculas/certificaciones')}
            className={`-mb-px flex items-center gap-1.5 whitespace-nowrap px-2.5 py-3 text-sm font-medium border-b-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${enCertificaciones ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            Certificaciones
          </button>
        )}
        {certifexPanel && verDiplomas && (
          <button
            ref={pestanaDiplomas}
            aria-current={enDiplomas ? 'page' : undefined}
            onClick={() => navigate('/matriculas/diplomas')}
            className={`-mb-px flex items-center gap-1.5 whitespace-nowrap px-2.5 py-3 text-sm font-medium border-b-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${enDiplomas ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            Diplomas
          </button>
        )}
      </div>

      <div className={enDiplomas || enCertificaciones ? 'px-4 py-4 lg:px-6' : undefined}>
      {enDiplomas ? (
        !verDiplomas ? (
          <EmptyState icon={SealCheck} title="Solo administración" description="Los diplomas los aprueba, envía y revoca administración. Para verlos, pide que te den «Diplomas (Certifex) · Ver»." />
        ) : (
          <Suspense fallback={<SkeletonTable rows={5} columns={6} />}>
            <CertifexDiplomasPage soloLectura={diplomasSoloLectura} soloEmitir={diplomasSoloEmitir} puedeRevertir={can('diplomas.revertir')} />
          </Suspense>
        )
      ) : enCertificaciones ? (
        !verConsultas ? (
          <EmptyState icon={Certificate} title="Solo administración" description="Las certificaciones las aprueba y emite administración." />
        ) : (
          <div className="space-y-4">
            {verEmisiones && (
              <Segmentado
                etiqueta="Certificaciones"
                recorrido="certificaciones-vistas"
                alto="h-8"
                valor={vistaCert}
                onCambiar={(clave) => setParams(clave === 'consultas' ? { vista: 'consultas' } : {}, { replace: true })}
                opciones={[
                  { clave: 'emisiones', texto: 'Emisiones', icono: <Certificate size={16} aria-hidden="true" /> },
                  { clave: 'consultas', texto: 'Consultas de la web', icono: <ChatText size={16} aria-hidden="true" /> },
                ]}
              />
            )}
            <Suspense fallback={<SkeletonTable rows={5} columns={6} />}>
              {vistaCert === 'consultas' ? <CertifexConsultasPage embebida /> : <CertifexEmisionesPage embebida puedeEditar={can('diplomas.emit')} />}
            </Suspense>
          </div>
        )
      ) : tab === 'webhooks' && verEmisiones ? (
        campusElegido?.id ? <WebhooksTab project={{ id: campusElegido.id }} /> : (
          <EmptyState icon={PlugsConnected} title="Elige un campus"
            description="Cada webhook de admisión se conecta al formulario de un campus. Elige uno arriba para ver o crear el suyo." />
        )
      ) : <>
      {/* Las cinco cifras en la franja, sin un color por caja: solo avisa lo que espera
          (pendientes) y va en verde lo ya validado. */}
      <FranjaCifras etiqueta="Las solicitudes por estado" recorrido="admision-cifras">
        <CifraFranja titulo="Total" cifra={stats.total || 0} />
        {/* Lo que acaba de llegar del formulario de admisión (#199). */}
        <CifraFranja titulo="Solicitudes" cifra={stats.solicitudes || 0} />
        <CifraFranja titulo="Pendientes" cifra={stats.pendientes || 0} tono={stats.pendientes ? 'aviso' : 'neutro'} />
        <CifraFranja titulo="Validadas" cifra={stats.validadas || 0} />
        <CifraFranja titulo="Rechazadas" cifra={stats.rechazadas || 0} />
      </FranjaCifras>

      <div data-recorrido="admision-filtros" className="border-b border-border bg-card px-4 py-2.5 lg:px-6">
        <MatriculasFiltros busqueda={search} onBusqueda={setSearch} onLimpiar={quitarFiltros} onActualizar={load} actualizando={loading}
          filtros={filtros} onCambio={setFiltros} cursos={cursos} campus={campusDelAmbito} />
      </div>

      {/* `relative`: el «Ver» para lectores de pantalla queda recortado aquí y no ensancha la página. */}
      <div data-recorrido="admision-lista" className="relative overflow-hidden border-b border-border bg-card lg:[&_td:first-child]:pl-6 lg:[&_th:first-child]:pl-6">
        {loading ? <SkeletonTable rows={5} columns={6} /> : fallo ? <NoSeHaPodidoLeer que="las solicitudes" onReintentar={() => load()} /> : data.length === 0 ? (
          // Los textos de Diego (#199): sin filtros, cómo empezar; con filtros,
          // decirlo y dejar quitarlos.
          hayFiltros ? (
            <EmptyState icon={GraduationCap} title="Ninguna solicitud con estos filtros" description={undefined}
              action={(
                <button type="button" onClick={quitarFiltros}
                  className="h-8 px-3 rounded-md border border-border bg-card text-sm font-medium hover:bg-muted focus:outline-none focus:ring-2 focus:ring-primary/40">
                  Quitar filtros
                </button>
              )} />
          ) : (
            <EmptyState icon={GraduationCap} title="Aún no ha llegado ninguna solicitud"
              description="Conecta el formulario de admisión en la pestaña Webhooks de admisión." />
          )
        ) : (
          <>
            {/* La tabla, desde la tableta. Cinco columnas de dos líneas: con las nueve de antes, a 768 px se salía por
                la derecha y a 1280 cada dato se partía en tres (CRM#1685). La persona y el curso se reparten el sitio;
                en la tableta, la gestora va en la línea del campus para que no se corten. */}
            <div className="hidden md:block">
              <table className="w-full text-xs">
                <thead className="border-b border-border text-muted-foreground">
                  <tr>
                    <th className="w-1/3 px-3 lg:px-4 py-2.5 text-left font-medium">Persona</th>
                    <th className="w-1/3 px-3 lg:px-4 py-2.5 text-left font-medium">Curso</th>
                    {/* La gestora de su ficha (13/11/2026: «que se puedan vincular a su gestora»). */}
                    <th className="hidden px-4 py-2.5 text-left font-medium lg:table-cell">Gestora</th>
                    <th className="px-3 lg:px-4 py-2.5 text-left font-medium">Estado</th>
                    <th className="px-3 lg:px-4 py-2.5 text-left font-medium">Documentos</th>
                    <th className="px-2 py-2.5"><span className="sr-only">Ver</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.map(m => (
                    // Se abre pulsando en cualquier sitio de la fila; con el teclado, en el ojo. Mientras se
                    // selecciona texto (para copiar un correo), no se abre.
                    <tr key={m.id} onClick={() => { if (!window.getSelection()?.toString()) setDetail(m); }} className="cursor-pointer align-top hover:bg-muted/30">
                      <td className="max-w-0 px-3 lg:px-4 py-3">
                        <div className="truncate text-sm font-semibold" title={m.lead_nombre || undefined}>{m.lead_nombre || '—'}</div>
                        <div className="truncate text-muted-foreground" title={m.lead_email || undefined}>{m.lead_email}</div>
                      </td>
                      <td className="max-w-0 px-3 lg:px-4 py-3">
                        <div className="truncate" title={m.curso || undefined}>{m.curso || 'Sin curso'}</div>
                        {/* El campus y su empresa (13/11/2026): con «Todos» o una empresa arriba se mezclan campus
                            de varias, y tiene que verse a quién pertenece cada una. Con un campus elegido,
                            no: ya lo dice la cabecera y salía igual en todas las filas. */}
                        <div className="truncate text-muted-foreground" title={variosCampus ? deQuien(m) : undefined}>
                          <span className="lg:hidden">{m.gestora_nombre || 'Sin gestora'}{variosCampus && ' · '}</span>{variosCampus && deQuien(m)}
                        </div>
                      </td>
                      <td className="hidden whitespace-nowrap px-4 py-3 lg:table-cell">
                        {m.gestora_nombre
                          ? <div className="max-w-32 truncate xl:max-w-44" title={m.gestora_nombre}>{m.gestora_nombre}</div>
                          : <span className="text-muted-foreground">Sin gestora</span>}
                        <div><Venta conversionId={m.conversion_id} /></div>
                      </td>
                      <td className="whitespace-nowrap px-3 lg:px-4 py-3">
                        <Estado estado={m.estado} />
                        <div className="mt-0.5 text-muted-foreground tabular-nums" title="Recibida, en hora de Madrid">{enHoraDeMadrid(m.recibida_at)}</div>
                      </td>
                      <td className="px-3 lg:px-4 py-3">
                        <DocumentosLista documentos={m.documentos} />
                        <div className="lg:hidden"><Venta conversionId={m.conversion_id} /></div>
                      </td>
                      <td className="px-2 py-3 text-right"><BotonVer onClick={() => setDetail(m)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* En el móvil, cada solicitud es un botón entero: se abre pulsando donde sea. El correo y el
                enlace a la venta, al abrirla. */}
            <ul className="md:hidden divide-y divide-border">
              {data.map(m => (
                <li key={m.id}>
                  <button type="button" data-recorrido="admision-ver" onClick={() => setDetail(m)}
                    className="flex w-full flex-col gap-1 px-4 py-3 text-left text-xs active:bg-muted/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40">
                    <span className="flex w-full items-center justify-between gap-3">
                      <span className="truncate text-base font-semibold">{m.lead_nombre || '—'}</span>
                      <Estado estado={m.estado} />
                    </span>
                    <span className="w-full truncate text-sm">{m.curso || 'Sin curso'}</span>
                    <span className="flex w-full items-baseline justify-between gap-3 text-muted-foreground">
                      <span className="truncate">{[loQueFalta(m.documentos), m.documentos?.contrato && 'Con contrato', m.conversion_id && 'Con venta'].filter(Boolean).join(' · ')}</span>
                      <span className="shrink-0 tabular-nums" title="Recibida, en hora de Madrid">{sinEsteAno(enHoraDeMadrid(m.recibida_at))}</span>
                    </span>
                    <span className="w-full truncate text-muted-foreground">{[m.gestora_nombre || 'Sin gestora', variosCampus && deQuien(m)].filter(Boolean).join(' · ')}</span>
                  </button>
                </li>
              ))}
            </ul>
            {/* De 50 en 50: sin esto, con «Todos» las que pasaban de 50 no se veían nunca. */}
            {data.length < totalDeLaLista && (
              <div className="flex justify-center border-t border-border p-3">
                <button type="button" onClick={() => load(true)} disabled={cargandoMas}
                  className="h-8 px-3 rounded-md border border-border bg-card text-sm font-medium hover:bg-muted disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-primary/40">
                  {cargandoMas ? 'Cargando…' : `Ver más (${data.length} de ${totalDeLaLista})`}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      </>}
      </div>

      {/* Los botones de estado, solo para quien puede usarlos: el servidor pide
          `matriculas.cambiar_estado` (a la gestora le daba 403; soporte lo trae
          de serie y no le salían). La clave con el estado vuelve a montar la
          ficha con lo nuevo tras validar. */}
      {detail && (
        <MatriculaDetail key={`${detail.id}-${detail.estado}`} matricula={detail} onClose={cerrarFicha} onChange={() => load()}
          onEstado={can('matriculas.cambiar_estado') ? handleEstado : undefined} pausada={!!rechazoTarget}
          puedeAsignar={can('leads.assign')} verFacturas={can('facturas.view')} />
      )}
      <PromptDialog
        open={!!rechazoTarget}
        title="Rechazar la solicitud"
        message="Indica el motivo del rechazo para que el solicitante pueda recibirlo."
        placeholder="Ej: documentación incompleta o ilegible…"
        multiline
        confirmLabel="Rechazar"
        onConfirm={confirmRechazo}
        onCancel={() => setRechazoTarget(null)}
      />
    </Pantalla>
  );
}
