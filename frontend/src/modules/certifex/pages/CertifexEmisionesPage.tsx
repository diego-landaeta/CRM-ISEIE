import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowClockwise, ArrowSquareOut, Books, Buildings, CaretDown, Certificate, CheckCircle, DownloadSimple,
  GraduationCap, HourglassMedium, NotePencil, PlugsConnected, SealCheck, Warning, X,
} from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import PageHeader from '@/shared/components/ui/PageHeader';
import Chip from '@/shared/components/ui/Chip';
import { CifraFranja, FranjaCifras } from '@/shared/components/ui/FranjaCifras';
import { Pantalla } from '@/shared/components/ui/Seccion';
import Persona from '@/shared/components/ui/Persona';
import EmptyState from '@/shared/components/ui/EmptyState';
import StatusDot from '@/shared/components/ui/StatusDot';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import PromptDialog from '@/shared/components/ui/PromptDialog';
import { Button } from '@/shared/components/ui/button';
import { cn } from '@/shared/lib/utils';
// #351: el diálogo «Editar» vive en Diplomas; aquí se carga solo cuando se abre.
const DialogoEditar = lazy(() => import('./CertifexDiplomasPage').then((m) => ({ default: m.DialogoEditar })));
import { Avance, AvisoCasiListo, AvisoDireccionPublica, avisoSinTerminar, Barra, Buscador, Decision, DENTRO_DE_MATRICULAS, EnElCrmEtiqueta, Entregas, Etiqueta, LogoCampus, Pestana, euros } from '../components/piezas';
import {
  diplomasApi,
  emisionesApi,
  type CampusCertifex,
  type Candidato,
  type ConexionCertifex,
  type CursoCertifex,
  type EstadoEmision,
  type Recuentos,
  type ResultadoEmision,
} from '../api/certifex.api';

/**
 * Certifex · Emisiones: quién recibe su título, decidido desde el CRM.
 *
 * El recorrido es el de la Emisión de Certifex —campus → curso → personas—, porque es
 * el orden en que existe la decisión: un curso es lo que alguien sabe dar por
 * terminado, y un listado plano de mil matrículas no se puede revisar. El aspecto es el
 * del CRM: sus tarjetas, sus KPI, sus botones y sus colores.
 *
 * El 21/09 Certifex emitió 86 credenciales y solo dos personas habían terminado: Moodle
 * no sabe si alguien ha pagado o se dio de baja; el CRM sí. En un campus conectado a
 * este CRM, Certifex no emite nada que no se apruebe aquí — desde aquí ni desde su
 * panel. Aprobar y emitir son dos pasos: aprobar dice «tiene derecho»; emitir gasta un
 * número de expediente en un registro que no se borra.
 *
 * Aquí no se manda ningún correo. Si Certifex avisa al alumno al emitir, lo decide
 * Certifex con su propia configuración.
 */

const ESTADOS: { clave: EstadoEmision; rotulo: string; cuenta: (r: Recuentos) => number }[] = [
  { clave: 'pendiente', rotulo: 'Por decidir', cuenta: (r) => r.porDecidir },
  { clave: 'aprobada', rotulo: 'Aprobadas', cuenta: (r) => r.aprobadasSinEmitir },
  { clave: 'rechazada', rotulo: 'Rechazadas', cuenta: (r) => r.rechazadas },
  { clave: 'todas', rotulo: 'Todas', cuenta: (r) => r.matriculados },
];

/**
 * Cuántas matrículas por llamada al emitir. Certifex acepta hasta 50 (MAX_EMISIONES),
 * pero en un campus con Moodle cada una baja su expediente del campus, en serie: 50
 * pasan del minuto que espera nginx, y el CRM recibiría un 504 aunque la emisión
 * terminara. Con 10 cada tanda cabe de sobra, y se reparte en más llamadas.
 */
const TANDA_EMITIR = 10;

const fecha = (iso: string) => new Date(iso).toLocaleDateString('es', { day: '2-digit', month: 'short', year: 'numeric' });
const host = (url: string | null) => {
  if (!url) return null;
  try { return new URL(url).host; } catch { return url; }
};
const sinAcentos = (t: string) => t.toLocaleLowerCase('es').normalize('NFD').replace(/\p{M}/gu, '');
const suma = (xs: Recuentos[]): Recuentos => xs.reduce(
  (a, x) => ({
    matriculados: a.matriculados + x.matriculados,
    porDecidir: a.porDecidir + x.porDecidir,
    aprobadasSinEmitir: a.aprobadasSinEmitir + x.aprobadasSinEmitir,
    rechazadas: a.rechazadas + x.rechazadas,
    emitidas: a.emitidas + x.emitidas,
  }),
  { matriculados: 0, porDecidir: 0, aprobadasSinEmitir: 0, rechazadas: 0, emitidas: 0 },
);

type Accion =
  | null
  | { tipo: 'emitir' | 'aprobarEmitir'; ids: number[] }
  | { tipo: 'rechazar'; ids: number[] }
  | { tipo: 'emitirTodo'; n: number };

// ─────────────────────────────────────────────────────────────── piezas

/** Lo que hay que hacer en un curso (o en el campus), en una línea. */
function ResumenLinea({ r }: { r: Recuentos }) {
  return (
    <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
      {r.porDecidir > 0 && <span className="text-info-soft-foreground">{r.porDecidir} por decidir</span>}
      {r.aprobadasSinEmitir > 0 && <span className="text-success-soft-foreground">{r.aprobadasSinEmitir} por emitir</span>}
      <span>{r.emitidas}/{r.matriculados} con título</span>
    </span>
  );
}

/**
 * El curso, en un desplegable. Un campus real tiene cientos de cursos y el trabajo vive
 * en unos pocos: por eso lleva buscador, «solo con trabajo» encendido de salida, y cada
 * opción dice lo que tiene pendiente sin tener que abrirla.
 */
function SelectorCurso({ campus, cursos, curso, alElegir }: {
  campus: CampusCertifex;
  cursos: CursoCertifex[] | null;
  curso: number | null;
  alElegir: (c: number | null) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [buscar, setBuscar] = useState('');
  const [soloConTrabajo, setSoloConTrabajo] = useState(true);
  const caja = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false); };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setAbierto(false);
    document.addEventListener('mousedown', fuera);
    window.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fuera); window.removeEventListener('keydown', esc); };
  }, [abierto]);

  const visibles = useMemo(() => {
    const t = sinAcentos(buscar.trim());
    return (cursos ?? [])
      .filter((c) => !soloConTrabajo || c.porDecidir + c.aprobadasSinEmitir > 0 || c.cursoRef === curso)
      .filter((c) => !t || sinAcentos(c.cursoNombre).includes(t));
  }, [cursos, soloConTrabajo, buscar, curso]);

  const elegido = cursos?.find((c) => c.cursoRef === curso) ?? null;
  const elegir = (c: number | null) => { alElegir(c); setAbierto(false); setBuscar(''); };

  return (
    <div ref={caja} className="relative w-full sm:w-[420px]">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={abierto}
        onClick={() => setAbierto((v) => !v)}
        className="flex h-auto min-h-[44px] w-full items-center gap-2.5 rounded-md border border-border bg-card px-3 py-1.5 text-left hover:bg-muted/40 focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/40"
      >
        {elegido ? <GraduationCap size={16} className="flex-none text-muted-foreground" aria-hidden="true" /> : <Books size={16} className="flex-none text-muted-foreground" aria-hidden="true" />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{elegido?.cursoNombre ?? 'Todos los cursos'}</span>
          <ResumenLinea r={elegido ?? campus} />
        </span>
        <span className="flex-none text-xs text-muted-foreground">{cursos ? `${cursos.length} cursos` : '…'}</span>
        <CaretDown size={13} className={cn('flex-none text-muted-foreground transition-transform', abierto && 'rotate-180')} />
      </button>

      {abierto && (
        <div className="absolute left-0 right-0 top-full z-40 mt-1 rounded-md border border-border bg-card shadow-lg">
          <div className="flex items-center gap-2 border-b border-border p-2">
            <div className="flex-1"><Buscador id="certifex-buscar-curso" valor={buscar} alCambiar={setBuscar} placeholder="Buscar un curso…" autoFocus /></div>
            <Chip activo={soloConTrabajo} aria-pressed={soloConTrabajo} onClick={() => setSoloConTrabajo((v) => !v)}>Solo con trabajo</Chip>
          </div>
          <ul role="listbox" className="max-h-[340px] overflow-y-auto p-1">
            <OpcionCurso activa={curso === null} icono={Books} titulo="Todos los cursos" r={campus} onClick={() => elegir(null)} />
            {cursos === null && <li className="px-3 py-4 text-center text-xs text-muted-foreground">Cargando cursos…</li>}
            {cursos !== null && visibles.length === 0 && (
              <li className="px-3 py-4 text-center text-xs text-muted-foreground">
                {soloConTrabajo ? 'Ningún curso con trabajo pendiente.' : 'Ningún curso coincide.'}
              </li>
            )}
            {visibles.map((c) => (
              <OpcionCurso key={c.cursoRef} activa={curso === c.cursoRef} icono={GraduationCap} titulo={c.cursoNombre} r={c} onClick={() => elegir(c.cursoRef)} />
            ))}
          </ul>
          {cursos && (
            <div className="border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
              {visibles.length} de {cursos.length} cursos
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function OpcionCurso({ activa, icono: Icono, titulo, r, onClick }: {
  activa: boolean; icono: typeof Books; titulo: string; r: Recuentos; onClick: () => void;
}) {
  return (
    <li role="option" aria-selected={activa}>
      <button
        type="button"
        onClick={onClick}
        className={cn('flex w-full items-center gap-2.5 rounded px-2.5 py-2 text-left transition-colors', activa ? 'bg-muted' : 'hover:bg-muted/60')}
      >
        <Icono size={16} className="flex-none text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{titulo}</span>
          <ResumenLinea r={r} />
        </span>
        {activa && <CheckCircle size={16} weight="fill" className="flex-none text-primary" aria-hidden="true" />}
      </button>
    </li>
  );
}

// ─────────────────────────────────────────────────────────────── página

/**
 * `embebida`: dentro de Matrículas → Certificaciones. Sin el título grande de página
 * (ya lo pone Matrículas), pero con el estado de la conexión y los botones.
 */
export default function CertifexEmisionesPage({ embebida = false, puedeEditar = false }: {
  embebida?: boolean;
  /** #351: «Diplomas (Certifex) · Emitir» (lo que pide guardar la revisión): sin él, no hay «Editar». */
  puedeEditar?: boolean;
} = {}) {
  const Cabecera = ({ title, subtitle, actions }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }) => (
    embebida
      ? <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-1.5 text-sm text-muted-foreground lg:px-6"><div className="min-w-0">{subtitle}</div>{actions && <div className="flex flex-none gap-1">{actions}</div>}</div>
      : <PageHeader title={title} subtitle={subtitle} actions={actions} />
  );
  const [conexion, setConexion] = useState<ConexionCertifex | null>(null);
  const [campus, setCampus] = useState<CampusCertifex[] | null>(null);
  const [centro, setCentro] = useState<string | null>(null);
  const [cursos, setCursos] = useState<CursoCertifex[] | null>(null);
  const [curso, setCurso] = useState<number | null>(null);
  const [estado, setEstado] = useState<EstadoEmision>('pendiente');
  const [buscar, setBuscar] = useState('');
  const [q, setQ] = useState('');
  const [pagina, setPagina] = useState(1);
  const [filas, setFilas] = useState<Candidato[]>([]);
  const [total, setTotal] = useState(0);
  const [tam, setTam] = useState(50);
  const [cargandoFilas, setCargandoFilas] = useState(false);
  const [elegidas, setElegidas] = useState<Set<number>>(new Set());
  const [accion, setAccion] = useState<Accion>(null);
  const [trabajando, setTrabajando] = useState(false);
  const [lote, setLote] = useState<{ hechas: number; total: number } | null>(null);
  const [fallos, setFallos] = useState<{ quien: string; error: string }[]>([]);
  const [abierta, setAbierta] = useState<Candidato | null>(null);
  // #351, prevención: «Editar» (formación, programa, correo, DNI) desde el aviso de antes de
  // emitir, aquí mismo: una matrícula que el alumno no ha pedido no sale en Diplomas.
  // Con la confirmación de la que se vino, para volver a ella (y a la selección) al acabar.
  const [editando, setEditando] = useState<{ c: Candidato; volver: Accion } | null>(null);
  // «Pasar a pendientes» (22/10/2026): la matrícula que se está pidiendo, para su botón.
  const [pidiendo, setPidiendo] = useState<number | null>(null);
  // #629: a quien no ha terminado (sin nota o con calificadas < 100 %) se le pasa solo tras confirmar.
  const [confirmarPedir, setConfirmarPedir] = useState<{ c: Candidato; mensaje: string } | null>(null);

  const base = conexion?.urlPublica ?? null;

  // ── carga ───────────────────────────────────────────────────────
  const cargarCampus = useCallback(async () => {
    const r = await emisionesApi.centros();
    setCampus(r.data);
    // Por defecto, el primero con trabajo: es a donde se viene casi siempre.
    setCentro((actual) => actual ?? (r.data.find((c) => c.porDecidir + c.aprobadasSinEmitir > 0) ?? r.data[0])?.codigo ?? null);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const e = await emisionesApi.estado();
        setConexion(e.data);
        if (e.data.conectado) await cargarCampus();
      } catch {
        setConexion({ conectado: false });
      }
    })();
  }, [cargarCampus]);

  const cargarCursos = useCallback(async (cod: string) => {
    try {
      const r = await emisionesApi.cursos(cod);
      setCursos(r.data);
    } catch (e) {
      setCursos([]);
      toast({ title: 'No se pudieron cargar los cursos', description: (e as Error).message, variant: 'destructive' });
    }
  }, []);

  useEffect(() => {
    setCurso(null);
    setCursos(null);
    setPagina(1);
    if (centro) void cargarCursos(centro);
  }, [centro, cargarCursos]);

  // La búsqueda de personas va al servidor (la lista está paginada): se espera a que
  // se deje de teclear.
  useEffect(() => {
    const t = setTimeout(() => { setQ(buscar.trim()); setPagina(1); }, 300);
    return () => clearTimeout(t);
  }, [buscar]);

  const cargarFilas = useCallback(async ({ conservarSeleccion = false }: { conservarSeleccion?: boolean } = {}) => {
    if (!centro) return;
    setCargandoFilas(true);
    try {
      const r = await emisionesApi.listar({ estado, centro, curso: curso ?? undefined, q: q || undefined, pagina, conPrograma: true });
      setFilas(r.data.filas);
      setTotal(r.data.total);
      setTam(r.data.tam);
      // La selección es DE LA PÁGINA: lo que se ve es lo que se decide. Al volver de «Editar»
      // (#351) se conserva: es la misma página y el mismo lote a medias.
      if (!conservarSeleccion) setElegidas(new Set());
    } catch (e) {
      toast({ title: 'No se pudo cargar', description: (e as Error).message, variant: 'destructive' });
    } finally { setCargandoFilas(false); }
  }, [centro, curso, estado, q, pagina]);

  useEffect(() => { void cargarFilas(); }, [cargarFilas]);

  const recargarTodo = useCallback(async () => {
    await Promise.all([cargarCampus(), centro ? cargarCursos(centro) : null, cargarFilas()]);
  }, [cargarCampus, cargarCursos, cargarFilas, centro]);

  // ── derivados ───────────────────────────────────────────────────
  const elegido = campus?.find((c) => c.codigo === centro) ?? null;
  const totales = useMemo(() => suma(campus ?? []), [campus]);
  const cursoElegido = cursos?.find((c) => c.cursoRef === curso) ?? null;
  const ambito: Recuentos | null = cursoElegido ?? elegido;

  const porId = useMemo(() => new Map(filas.map((f) => [f.matriculaId, f])), [filas]);
  const seleccion = [...elegidas].map((id) => porId.get(id)).filter((c): c is Candidato => !!c);
  const emitibles = seleccion.filter((c) => c.decision?.decision === 'aprobada' && !c.nexpediente);
  const sinTitulo = seleccion.filter((c) => !c.nexpediente);
  /**
   * #351, prevención (la misma regla que Diplomas): de lo que se va a emitir, lo que
   * saldría sin el temario oficial de la formación vendida —«Con lo de Moodle»: sin programa
   * del CRM, o con sus horas pero sin módulos— y lo que NO se emitirá (revisado a mano y
   * aun así sin programa: el servidor no lo emite). Sin el dato, no se dice nada.
   */
  const avisosDeTemario = (ids: number[]) => {
    const noSeEmitiran: Candidato[] = [];
    const sinTemario: Candidato[] = [];
    for (const id of ids) {
      const c = porId.get(id);
      if (!c || c.programaCrm === undefined) continue;
      const p = c.programaCrm?.programa;
      if (!p && c.edicion) noSeEmitiran.push(c);
      else if (!p || p.modulos.length === 0) sinTemario.push(c);
    }
    return { noSeEmitiran, sinTemario };
  };
  const todasElegidas = filas.length > 0 && filas.every((f) => elegidas.has(f.matriculaId));
  const paginas = Math.max(1, Math.ceil(total / tam));
  const nombre = (id: number | null) => {
    const c = id !== null ? porId.get(id) : undefined;
    return c ? (c.titular.nombre || c.titular.email || `Matrícula #${c.matriculaId}`) : `Matrícula #${id}`;
  };
  const alternar = (id: number) => setElegidas((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  // ── acciones ────────────────────────────────────────────────────
  async function decidir(ids: number[], decision: 'aprobada' | 'rechazada', motivo: string | null = null) {
    const r = await emisionesApi.decidir(ids.map((matriculaId) => ({ matriculaId, decision, motivo })));
    const malas = r.data.resultados.filter((x) => !x.ok);
    return { buenas: r.data.resultados.length - malas.length, malas, yaEmitidas: r.data.resultados.filter((x) => x.yaEmitida) };
  }

  async function emitirEnTandas(ids: number[]) {
    const out: ResultadoEmision[] = [];
    for (let i = 0; i < ids.length; i += TANDA_EMITIR) {
      const r = await emisionesApi.emitir(ids.slice(i, i + TANDA_EMITIR));
      out.push(...r.data.resultados);
      setLote({ hechas: Math.min(i + TANDA_EMITIR, ids.length), total: ids.length });
    }
    return out;
  }

  function contarEmision(res: ResultadoEmision[], errores: { quien: string; error: string }[]) {
    const nuevas = res.filter((r) => r.ok && !r.yaExistia).length;
    const yaTenian = res.filter((r) => r.ok && r.yaExistia).length;
    errores.push(...res.filter((r) => !r.ok).map((r) => ({ quien: nombre(r.matriculaId), error: r.error ?? 'Error' })));
    toast({
      title: `${nuevas} ${nuevas === 1 ? 'título emitido' : 'títulos emitidos'}`,
      description: [yaTenian ? `${yaTenian} ya lo tenían` : '', errores.length ? `${errores.length} sin emitir: el motivo, en pantalla` : ''].filter(Boolean).join(' · ') || undefined,
      variant: errores.length && !nuevas ? 'destructive' : undefined,
    });
    setFallos(errores);
  }

  async function ejecutar(fn: () => Promise<void>, error: string) {
    setTrabajando(true);
    setFallos([]);
    try { await fn(); await recargarTodo(); }
    catch (e) { toast({ title: error, description: (e as Error).message, variant: 'destructive' }); }
    finally { setTrabajando(false); setLote(null); }
  }

  const aprobar = (ids: number[]) => ejecutar(async () => {
    const { buenas, malas } = await decidir(ids, 'aprobada');
    toast({ title: `${buenas} ${buenas === 1 ? 'aprobada' : 'aprobadas'}`, description: 'Ya se pueden emitir, desde aquí o desde el panel de Certifex.' });
    setFallos(malas.map((m) => ({ quien: nombre(m.matriculaId), error: m.error ?? 'Error' })));
  }, 'No se pudo aprobar');

  const rechazar = (ids: number[], motivo: string) => ejecutar(async () => {
    const { buenas, malas, yaEmitidas } = await decidir(ids, 'rechazada', motivo);
    toast({ title: `${buenas} ${buenas === 1 ? 'rechazada' : 'rechazadas'}` });
    setFallos([
      ...malas.map((m) => ({ quien: nombre(m.matriculaId), error: m.error ?? 'Error' })),
      // Rechazar no revoca: si ya tenía título, alguien tiene que mirarlo en Certifex.
      ...yaEmitidas.map((m) => ({ quien: nombre(m.matriculaId), error: `Ya tenía título (${m.yaEmitida}). Rechazarla no lo revoca: eso se hace en el panel de Certifex.` })),
    ]);
  }, 'No se pudo rechazar');

  const emitir = (ids: number[], aprobarAntes: boolean) => ejecutar(async () => {
    const errores: { quien: string; error: string }[] = [];
    let aEmitir = ids;
    if (aprobarAntes) {
      const { malas } = await decidir(ids, 'aprobada');
      errores.push(...malas.map((m) => ({ quien: nombre(m.matriculaId), error: m.error ?? 'Error' })));
      const fallidas = new Set(malas.map((m) => m.matriculaId));
      aEmitir = ids.filter((id) => !fallidas.has(id));
    }
    contarEmision(aEmitir.length ? await emitirEnTandas(aEmitir) : [], errores);
  }, 'No se pudo emitir');

  /**
   * Todo lo aprobado y sin título del campus (o del curso elegido), en tandas y con el
   * avance a la vista. Solo lo APROBADO: lo que está por decidir sigue necesitando que
   * alguien lo mire.
   */
  const emitirTodo = () => ejecutar(async () => {
    if (!centro) return;
    const ids: number[] = [];
    for (let p = 1; ; p++) {
      const r = await emisionesApi.listar({ estado: 'aprobada', centro, curso: curso ?? undefined, pagina: p });
      ids.push(...r.data.filas.filter((f) => !f.nexpediente).map((f) => f.matriculaId));
      if (p * r.data.tam >= r.data.total || r.data.filas.length === 0) break;
    }
    contarEmision(ids.length ? await emitirEnTandas(ids) : [], []);
  }, 'No se pudo emitir');

  /**
   * «Pasar a pendientes» (Diego, 22/10/2026: «que se pueda pasar de sin emitir a
   * pendientes»). Quien está aquí sin diploma ni solicitud no sale en Diplomas ›
   * Pendientes: Moodle no lo da por terminado o el alumno no lo ha pedido. Esto lo pide
   * por él sobre esta misma matrícula de Moodle, y se aprueba y emite desde Diplomas.
   */
  // `forzar` (#629): solo tras confirmar en la página que se pide sin terminar.
  async function pasarAPendientes(c: Candidato, forzar = false) {
    setPidiendo(c.matriculaId);
    try {
      const r = await diplomasApi.pedir({ matriculaId: c.matriculaId, centro: c.centro, cursoRef: c.curso.ref, ...(forzar ? { forzar: true } : {}) });
      toast({
        title: r.data.yaPedido ? 'Ya estaba en Pendientes' : 'Pasado a Pendientes',
        description: `${r.data.nombre} · ${r.data.curso}. Apruébalo y emítelo desde allí (Solicitud de admisión › Diplomas › Pendientes).`,
      });
      await cargarFilas();
    } catch (e) {
      // El servidor ve algo que la fila no (datos más nuevos): la misma confirmación.
      const err = e as Error & { data?: { code?: string } };
      if (!forzar && err.data?.code === 'SIN_TERMINAR') setConfirmarPedir({ c, mensaje: err.message });
      else toast({ title: 'No se ha pasado a Pendientes', description: err.message, variant: 'destructive' });
    } finally {
      setPidiendo(null);
    }
  }

  /** Antes de pedir: sin terminar (#629), primero la confirmación en la página. */
  function pedirAPendientes(c: Candidato) {
    const aviso = avisoSinTerminar(c);
    if (aviso) setConfirmarPedir({ c, mensaje: aviso });
    else void pasarAPendientes(c);
  }

  const acciones = (
    <>
      {base && (
        <Button variant="ghost" size="sm" className="px-2" asChild>
          <a href={base} target="_blank" rel="noreferrer noopener" aria-label="Abrir Certifex" title="Abrir Certifex">
            <ArrowSquareOut size={16} aria-hidden="true" />
          </a>
        </Button>
      )}
      {conexion?.conectado && (
        <Button variant="ghost" size="sm" className="px-2" onClick={recargarTodo} disabled={trabajando} aria-label="Actualizar" title="Actualizar">
          <ArrowClockwise size={16} aria-hidden="true" />
        </Button>
      )}
    </>
  );

  // ── sin conexión ────────────────────────────────────────────────
  if (conexion && !conexion.conectado) {
    return (
      <Pantalla className={embebida ? DENTRO_DE_MATRICULAS : undefined}>
        <Cabecera title="Certifex · Emisiones" subtitle="El visto bueno y la emisión de títulos en Certifex" />
        <EmptyState
            icon={PlugsConnected}
            title="Certifex no está conectado"
            description={conexion.error || 'Faltan CERTIFEX_API_URL y CERTIFEX_CRM_CLAVE en el .env del servidor del CRM. La clave se genera en Certifex con «npm run crm:clave» y solo va en el servidor: el navegador no la ve nunca.'}
        />
      </Pantalla>
    );
  }

  return (
    <Pantalla className={embebida ? DENTRO_DE_MATRICULAS : undefined}>
      <Cabecera
        title="Certifex · Emisiones"
        subtitle={conexion?.conectado
          ? <span className="inline-flex flex-wrap items-center gap-x-2">
              <StatusDot tono="success">Conectado{conexion.nombre ? ` como ${conexion.nombre}` : ''}</StatusDot>
              <span>· Certifex no emite nada que no se apruebe aquí</span>
            </span>
          : 'Conectando con Certifex…'}
        actions={acciones}
      />

      {/* Certifex en una dirección local: sus enlaces no abrirían (Certifex#96). */}
      <AvisoCasiListo />
      <AvisoDireccionPublica conexion={conexion} />

      {/* Resumen de todos los campus de este CRM. */}
      {/* Lo que señala el recorrido de Certificaciones (#619, tanda O); su botón va en la cabecera de Matrículas. */}
      <FranjaCifras etiqueta="Resumen de todos los campus" recorrido="certificaciones-cifras">
        <CifraFranja titulo="Por decidir" cifra={campus ? totales.porDecidir.toLocaleString('es') : '…'} />
        <CifraFranja titulo="Listas para emitir" cifra={campus ? totales.aprobadasSinEmitir.toLocaleString('es') : '…'} />
        <CifraFranja titulo="Rechazadas" cifra={campus ? totales.rechazadas.toLocaleString('es') : '…'} />
        <CifraFranja
          titulo="Con título"
          cifra={campus ? totales.emitidas.toLocaleString('es') : '…'}
          detalle={campus && totales.matriculados ? `${Math.round((totales.emitidas / totales.matriculados) * 100)}% de los matriculados` : undefined}
        />
      </FranjaCifras>

      {/* Los campus. */}
      <section data-recorrido="certificaciones-campus" className="border-b border-border">
        <div className="flex flex-wrap items-baseline gap-x-3 px-4 py-2.5 lg:px-6">
          <h2 className="text-sm font-semibold">Campus <span className="font-normal text-muted-foreground">· {campus?.length ?? '…'}</span></h2>
          <span className="text-xs text-muted-foreground">Elige uno para ver sus cursos y sus alumnos</span>
        </div>
        {campus === null ? (
          <div className="grid gap-4 px-4 pb-4 md:grid-cols-3 lg:px-6">{[0, 1, 2].map((i) => <div key={i} className="h-24 animate-pulse rounded-md bg-muted" />)}</div>
        ) : campus.length === 0 ? (
          <EmptyState icon={Buildings} title="Este CRM no tiene campus en Certifex" description="Al dar de alta la clave del CRM en Certifex se eligen sus campus (npm run crm:clave)." />
        ) : (
          /* En el móvil, una tira que se desliza: apilados empujaban a los alumnos varias pantallas. */
          <div className="flex overflow-x-auto overscroll-x-contain border-t border-border/60 max-md:sin-barra md:grid md:overflow-hidden md:[grid-template-columns:repeat(auto-fit,minmax(16rem,1fr))]">
            {campus.map((c) => {
              const activo = c.codigo === centro;
              const pct = c.matriculados ? Math.round((c.emitidas / c.matriculados) * 100) : 0;
              return (
                <button
                  key={c.codigo}
                  type="button"
                  aria-pressed={activo}
                  onClick={() => setCentro(c.codigo)}
                  className={cn(
                    '-mb-px -mr-px flex flex-col border-b border-r border-border/60 px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring max-md:w-[16.5rem] max-md:flex-none lg:px-6',
                    activo ? 'bg-muted/60' : 'hover:bg-muted/40',
                  )}
                >
                  <div className="flex w-full items-start gap-2.5">
                    <LogoCampus c={c} size={36} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium">{c.nombre}</span>
                        {!c.activo && <Etiqueta tono="neutral">Inactivo</Etiqueta>}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-muted-foreground">
                        {c.codigo} · {host(c.moodleUrl) ?? 'importación, sin Moodle'}
                      </div>
                    </div>
                    {activo && <CheckCircle size={16} weight="fill" className="flex-none text-primary" aria-hidden="true" />}
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {c.porDecidir > 0 && <Etiqueta tono="info">{c.porDecidir} por decidir</Etiqueta>}
                    {c.aprobadasSinEmitir > 0 && <Etiqueta tono="success">{c.aprobadasSinEmitir} por emitir</Etiqueta>}
                    {c.rechazadas > 0 && <Etiqueta tono="destructive">{c.rechazadas} rechazadas</Etiqueta>}
                    {c.porDecidir + c.aprobadasSinEmitir === 0 && <Etiqueta tono="neutral">Al día</Etiqueta>}
                  </div>
                  <div className="mt-auto w-full max-w-sm pt-2.5">
                    <div className="mb-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                      <span>{c.emitidas.toLocaleString('es')} de {c.matriculados.toLocaleString('es')} con título</span>
                      <span>{c.cursos} {c.cursos === 1 ? 'curso' : 'cursos'}</span>
                    </div>
                    <Barra valor={pct} />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Alumnos del campus elegido: el curso se elige en el desplegable. */}
      {elegido && (
        <section>
          {fallos.length > 0 && (
            <div className="border-b border-border bg-destructive-soft px-4 py-3 text-sm lg:px-6">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="font-medium text-destructive-soft-foreground">
                  {fallos.length} {fallos.length === 1 ? 'no se ha podido completar' : 'no se han podido completar'}
                </span>
                <button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setFallos([])}>Cerrar</button>
              </div>
              <ul className="space-y-1">
                {fallos.slice(0, 12).map((f, i) => (
                  <li key={i} className="text-xs"><span className="font-medium">{f.quien}:</span> <span className="text-muted-foreground">{f.error}</span></li>
                ))}
              </ul>
              {fallos.length > 12 && <p className="mt-1 text-xs text-muted-foreground">y {fallos.length - 12} más.</p>}
            </div>
          )}

          <div className="bg-card">
            <div data-recorrido="certificaciones-curso" className="flex flex-wrap items-center gap-3 px-4 pt-3 lg:px-6">
              <h2 className="min-w-0 truncate text-sm font-semibold"><span className="font-normal text-muted-foreground">Alumnos de</span> {elegido.nombre}</h2>
              <div className="order-last w-full sm:order-none sm:ml-auto sm:w-auto">
                <SelectorCurso campus={elegido} cursos={cursos} curso={curso} alElegir={(c) => { setCurso(c); setPagina(1); }} />
              </div>
              {ambito && ambito.aprobadasSinEmitir > 0 && (
                <Button disabled={trabajando} onClick={() => setAccion({ tipo: 'emitirTodo', n: ambito.aprobadasSinEmitir })}>
                  {trabajando && lote ? `Emitiendo ${lote.hechas} de ${lote.total}…` : `Emitir todo lo aprobado (${ambito.aprobadasSinEmitir})`}
                </Button>
              )}
            </div>
            <div data-recorrido="certificaciones-alumnos" className="flex flex-wrap items-center gap-x-4 border-b border-border px-4 lg:px-6">
              <div className="-ml-2.5 flex min-w-0 gap-0.5 overflow-x-auto max-lg:sin-barra">
              {ESTADOS.map((e) => (
                <Pestana key={e.clave} activa={estado === e.clave} cuenta={ambito ? e.cuenta(ambito) : undefined}
                  onClick={() => { setEstado(e.clave); setPagina(1); }}>
                  {e.rotulo}
                </Pestana>
              ))}
              </div>
              <div className="min-w-[200px] flex-1 max-sm:order-first max-sm:basis-full max-sm:pt-3 sm:ml-auto sm:max-w-[300px]">
                <Buscador id="certifex-buscar-alumno" valor={buscar} alCambiar={setBuscar} placeholder="Nombre o correo…" />
              </div>
            </div>

            {cargandoFilas && filas.length === 0 ? (
              <div className="space-y-2 p-4">{[0, 1, 2, 3].map((i) => <div key={i} className="h-10 animate-pulse rounded-md bg-muted" />)}</div>
            ) : filas.length === 0 ? (
              <EmptyState
                icon={estado === 'pendiente' ? CheckCircle : SealCheck}
                title={q ? 'Nadie coincide con la búsqueda' : estado === 'pendiente' ? 'Nada por decidir aquí' : 'Nada por aquí'}
                description={q ? 'Prueba con otra parte del nombre o del correo.' : estado === 'pendiente' ? 'Cuando Certifex proponga a alguien de este campus para su título, aparecerá aquí.' : undefined}
              />
            ) : (
              <div className="overflow-x-auto">
                {/* En el móvil cada fila se apila: alumno y visto bueno arriba, el resto debajo. */}
                <table className="w-full text-sm max-md:block md:min-w-[820px]">
                  <thead className="bg-muted/40 text-xs text-muted-foreground">
                    <tr className="border-b border-border max-md:flex max-md:items-center max-md:[&>th:not(:first-child)]:hidden">
                      <th className="w-10 py-2 pl-4 pr-2 text-left max-md:w-auto lg:pl-6">
                        <input id="certifex-elegir-todas" type="checkbox" aria-label="Elegir toda la página" checked={todasElegidas}
                          onChange={() => setElegidas(todasElegidas ? new Set() : new Set(filas.map((f) => f.matriculaId)))} />
                        <span className="ml-2 font-medium md:hidden" aria-hidden="true">Toda la página</span>
                      </th>
                      <th className="px-2 py-2 text-left font-medium">Alumno</th>
                      {curso === null && <th className="px-2 py-2 text-left font-medium">Curso</th>}
                      <th className="px-2 py-2 text-right font-medium">Nota · avance</th>
                      <th className="px-2 py-2 text-left font-medium" title="Lo que dice el CRM de ese correo: si compró y si lo tiene pagado">En el CRM</th>
                      <th className="px-2 py-2 text-left font-medium">Visto bueno</th>
                      <th className="px-2 py-2 pr-4 text-left font-medium">Título</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60 max-md:block">
                    {filas.map((c) => (
                      <tr key={c.matriculaId} onClick={() => setAbierta(c)}
                        className={cn('cursor-pointer transition-colors max-md:grid max-md:grid-cols-[auto_minmax(0,1fr)_auto] max-md:items-start max-md:py-1.5 max-md:pr-2', elegidas.has(c.matriculaId) ? 'bg-primary/5' : 'hover:bg-muted/40')}>
                        <td className="py-2.5 pl-4 pr-2 align-top max-md:pt-4 lg:pl-6" onClick={(e) => e.stopPropagation()}>
                          <input id={`certifex-elegir-${c.matriculaId}`} type="checkbox" aria-label={`Elegir a ${c.titular.nombre ?? c.matriculaId}`}
                            checked={elegidas.has(c.matriculaId)} onChange={() => alternar(c.matriculaId)} />
                        </td>
                        <td className="px-2 py-2.5 align-top">
                          <Persona nombre={c.titular.nombre || c.titular.email} sinNombre="—" debajo={c.titular.email || 'sin correo'} anchoClassName="md:max-w-[220px]" />
                        </td>
                        {curso === null && <td className="px-2 py-2.5 align-top max-md:order-4 max-md:col-span-2 max-md:col-start-2 max-md:py-1"><div className="max-w-[220px] truncate max-md:max-w-none max-md:text-sm" title={c.curso.nombre}>{c.curso.nombre}</div></td>}
                        <td className="px-2 py-2.5 text-right align-top max-md:order-5 max-md:col-span-2 max-md:col-start-2 max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:py-1 max-md:text-left">
                          <div className="whitespace-nowrap">
                            {c.notaFinal == null ? <span className="text-muted-foreground">—</span> : (
                              <span className={cn('tabular-nums', c.umbral != null && c.notaFinal >= c.umbral ? 'font-medium text-success-soft-foreground' : 'text-muted-foreground')}>
                                {c.notaFinal.toLocaleString('es', { maximumFractionDigits: 2 })}
                                {c.umbral != null && <span className="text-xs text-muted-foreground"> /{c.umbral}</span>}
                              </span>
                            )}
                          </div>
                          <div className="md:mt-1"><Avance hechas={c.actividades.calificadas} total={c.actividades.total} /></div>
                          <div className="md:mt-0.5"><Entregas e={c.entregas} /></div>
                        </td>
                        <td className="px-2 py-2.5 align-top max-md:order-6 max-md:col-start-2 max-md:py-1"><EnElCrmEtiqueta crm={c.crm} /></td>
                        <td className="px-2 py-2.5 align-top max-md:order-3">
                          <Decision c={c} />
                          {c.decision && <div className="mt-0.5 max-w-[180px] truncate text-xs text-muted-foreground max-md:max-w-[96px]">{c.decision.decididoPor}</div>}
                        </td>
                        <td className="px-2 py-2.5 pr-4 align-top max-md:order-7 max-md:col-span-2 max-md:col-start-2 max-md:py-1">
                          {c.nexpediente ? (
                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-mono text-xs">
                              <Certificate size={16} className="text-muted-foreground" aria-hidden="true" /> {c.nexpediente}
                            </span>
                          ) : c.propuesto ? <Etiqueta tono="neutral">Propuesto</Etiqueta> : <span className="text-xs text-muted-foreground">Sin emitir</span>}
                          {/* #351: su diploma se revirtió para corregirlo; el número anulado ya no vale. */}
                          {!c.nexpediente && c.revertido && (
                            <div className="mt-1 max-w-[220px] text-xs text-muted-foreground"
                              title={`Lo revirtió ${c.revertido.por} el ${new Date(c.revertido.en).toLocaleDateString('es-ES')}: ${c.revertido.motivo}`}>
                              Revertido · <span className="font-mono">{c.revertido.nexpediente}</span> anulado
                            </div>
                          )}
                          {/* Sin diploma y sin pedir: no está en Diplomas › Pendientes. Se pasa desde aquí. */}
                          {!c.nexpediente && !c.solicitud && (
                            <div className="mt-1.5" onClick={(e) => e.stopPropagation()}>
                              <Button size="sm" variant="outline" disabled={trabajando || pidiendo !== null} aria-busy={pidiendo === c.matriculaId}
                                aria-label={`Pasar a pendientes a ${c.titular.nombre || c.titular.email || `la matrícula ${c.matriculaId}`}`}
                                title="Pide el diploma por el alumno: pasa a Diplomas › Pendientes para revisarlo, aprobarlo y emitirlo"
                                onClick={() => pedirAPendientes(c)}>
                                <HourglassMedium size={16} className="mr-1.5" aria-hidden="true" /> {pidiendo === c.matriculaId ? 'Pasando…' : 'Pasar a pendientes'}
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {total > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-y border-border px-4 py-2.5 text-sm text-muted-foreground lg:px-6">
                <span>{total.toLocaleString('es')} {total === 1 ? 'matrícula' : 'matrículas'}{cargandoFilas ? ' · cargando…' : ''}</span>
                {paginas > 1 && (
                  <span className="flex items-center gap-2">
                    <Button variant="outline" size="sm" disabled={pagina <= 1 || cargandoFilas} onClick={() => setPagina((p) => p - 1)}>Anterior</Button>
                    {pagina} / {paginas}
                    <Button variant="outline" size="sm" disabled={pagina >= paginas || cargandoFilas} onClick={() => setPagina((p) => p + 1)}>Siguiente</Button>
                  </span>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Barra de acciones: solo con algo elegido, y dice cuántas de verdad se pueden emitir. */}
      {elegidas.size > 0 && (
        <div className="sticky bottom-0 z-30 flex flex-wrap items-center gap-x-3 gap-y-2 border-y max-lg:bottom-[calc(4rem+env(safe-area-inset-bottom))] border-border bg-card px-4 py-2.5 lg:px-6">
          <span className="text-sm font-semibold">{elegidas.size} {elegidas.size === 1 ? 'elegida' : 'elegidas'}</span>
          <span className="text-xs text-muted-foreground">
            {emitibles.length} lista{emitibles.length === 1 ? '' : 's'} para emitir · {sinTitulo.length} sin título
          </span>
          <button type="button" className="text-xs text-muted-foreground underline hover:text-foreground" onClick={() => setElegidas(new Set())}>Quitar selección</button>
          <div className="ml-auto flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={trabajando || sinTitulo.length === 0} onClick={() => aprobar(sinTitulo.map((c) => c.matriculaId))}>
              Aprobar
            </Button>
            <Button variant="outline" size="sm" disabled={trabajando} onClick={() => setAccion({ tipo: 'rechazar', ids: [...elegidas] })}>
              Rechazar
            </Button>
            <Button variant="outline" size="sm" disabled={trabajando || sinTitulo.length === 0} onClick={() => setAccion({ tipo: 'aprobarEmitir', ids: sinTitulo.map((c) => c.matriculaId) })}>
              Aprobar y emitir ({sinTitulo.length})
            </Button>
            <Button size="sm" disabled={trabajando || emitibles.length === 0} onClick={() => setAccion({ tipo: 'emitir', ids: emitibles.map((c) => c.matriculaId) })}>
              {trabajando && lote ? `Emitiendo ${lote.hechas} de ${lote.total}…` : `Emitir ${emitibles.length}`}
            </Button>
          </div>
        </div>
      )}

      {/* Confirmaciones, con los diálogos del CRM. */}
      {/* #629: pasar a Pendientes a quien no ha terminado, solo confirmándolo. */}
      <ConfirmDialog
        open={!!confirmarPedir}
        title="Pasar a pendientes sin terminar"
        message={confirmarPedir && (
          <>
            {confirmarPedir.mensaje}
            <span className="mt-2 block">Quedará en Pendientes, por decidir, como si lo hubiera pedido el alumno. Queda a tu nombre.</span>
          </>
        )}
        confirmLabel="Pasar a pendientes"
        tone="warning"
        loading={pidiendo !== null}
        onCancel={() => setConfirmarPedir(null)}
        onConfirm={() => {
          const x = confirmarPedir;
          setConfirmarPedir(null);
          if (x) void pasarAPendientes(x.c, true);
        }}
      />
      <ConfirmDialog
        open={!!accion && accion.tipo !== 'rechazar'}
        title={accion?.tipo === 'emitirTodo'
          ? `Emitir ${accion.n} ${accion.n === 1 ? 'título' : 'títulos'}`
          : accion?.tipo === 'aprobarEmitir' ? `Aprobar y emitir ${accion.ids.length}`
            : accion?.tipo === 'emitir' ? `Emitir ${accion.ids.length} ${accion.ids.length === 1 ? 'título' : 'títulos'}` : ''}
        message={
          <>
            {accion?.tipo === 'emitirTodo'
              ? <>Todo lo aprobado y sin título de <strong>{cursoElegido?.cursoNombre ?? elegido?.nombre}</strong>. </>
              : accion?.tipo === 'aprobarEmitir' ? 'Se aprueban y se emiten en Certifex. ' : 'Se emiten en Certifex. '}
            Cada título gasta un número de expediente en un registro que <strong>no se borra</strong>: si luego resulta que no tocaba, solo se puede revocar. Queda a tu nombre.
            {/* #351, prevención: lo que saldría «Con lo de Moodle», dicho antes y con «Editar». */}
            {(accion?.tipo === 'aprobarEmitir' || accion?.tipo === 'emitir') && (() => {
              const { noSeEmitiran, sinTemario } = avisosDeTemario(accion.ids);
              const lista = (cs: Candidato[]) => (
                <ul className="mt-1.5 max-h-36 space-y-1 overflow-y-auto">
                  {cs.slice(0, 5).map((c) => (
                    <li key={c.matriculaId} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="min-w-0 truncate">{c.titular.nombre ?? c.titular.email} · {c.curso.nombre}{c.programaCrm?.motivo ? ` · ${c.programaCrm.motivo}` : ''}</span>
                      {puedeEditar ? (
                        <Button type="button" size="sm" variant="outline" onClick={() => { const volver = accion; setAccion(null); setEditando({ c, volver }); }}
                          aria-label={`Editar los datos de ${c.titular.nombre ?? c.titular.email} antes de emitir`}>
                          <NotePencil size={16} className="mr-1.5" aria-hidden="true" /> Editar
                        </Button>
                      ) : (
                        <span className="text-muted-foreground">Lo revisa quien emite diplomas.</span>
                      )}
                    </li>
                  ))}
                  {cs.length > 5 && <li className="text-xs text-muted-foreground">y {cs.length - 5} más.</li>}
                </ul>
              );
              return (
                <>
                  {noSeEmitiran.length > 0 && (
                    <div className="mt-3 rounded-md bg-destructive-soft px-3 py-2 text-foreground" role="note">
                      <p className="flex items-start gap-1.5 font-semibold text-destructive-soft-foreground">
                        <Warning size={16} className="mt-0.5 flex-none" />
                        {noSeEmitiran.length === 1 ? 'No se emitirá' : `${noSeEmitiran.length} no se emitirán`}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {noSeEmitiran.length === 1 ? 'Tiene' : 'Tienen'} datos revisados a mano y con ellos no sale el programa. Revísalo con «Editar»: elige la formación o escribe el temario.
                      </p>
                      {lista(noSeEmitiran)}
                    </div>
                  )}
                  {sinTemario.length > 0 && (
                    <div className="mt-3 rounded-md bg-warning-soft px-3 py-2 text-foreground" role="note">
                      <p className="flex items-start gap-1.5 font-semibold">
                        <Warning size={16} className="mt-0.5 flex-none text-warning-soft-foreground" />
                        {sinTemario.length === 1 ? 'Saldrá «Con lo de Moodle»' : `${sinTemario.length} saldrán «Con lo de Moodle»`}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {sinTemario.length === 1 ? 'No tiene' : 'No tienen'} el temario de la formación vendida: el diploma llevaría las actividades del curso de Moodle en su lugar. Si no es lo que quieres, elige la formación con «Editar» antes de emitir.
                      </p>
                      {lista(sinTemario)}
                    </div>
                  )}
                </>
              );
            })()}
          </>
        }
        confirmLabel="Emitir"
        tone="warning"
        loading={trabajando}
        onCancel={() => setAccion(null)}
        onConfirm={() => {
          const a = accion;
          setAccion(null);
          if (a?.tipo === 'emitirTodo') void emitirTodo();
          else if (a && a.tipo !== 'rechazar') void emitir(a.ids, a.tipo === 'aprobarEmitir');
        }}
      />
      <PromptDialog
        open={accion?.tipo === 'rechazar'}
        title={`Rechazar ${accion?.tipo === 'rechazar' ? accion.ids.length : 0}`}
        message="Certifex no les emitirá título mientras sigan rechazadas. Si alguna ya lo tenía, no se revoca: se avisa en pantalla."
        placeholder="Motivo: sin pagar, baja, no entregó el trabajo final…"
        confirmLabel="Rechazar"
        multiline
        loading={trabajando}
        onCancel={() => setAccion(null)}
        onConfirm={(motivo: string) => {
          const a = accion;
          setAccion(null);
          if (a?.tipo === 'rechazar') void rechazar(a.ids, motivo.trim());
        }}
      />

      {editando && (
        <Suspense fallback={null}>
          <DialogoEditar
            c={editando.c}
            puedeSincronizar={false}
            alCerrar={() => { const v = editando.volver; setEditando(null); setAccion(v); }}
            alGuardar={() => {
              const { c, volver } = editando;
              const quien = c.titular.nombre ?? c.titular.email ?? `Matrícula #${c.matriculaId}`;
              setEditando(null);
              toast({ title: 'Datos revisados', description: `${quien}: al emitir se usará lo que has guardado.` });
              // Se recarga lo de la página (con el aviso ya al día) sin perder lo elegido, y se
              // vuelve a la confirmación del mismo lote.
              void cargarFilas({ conservarSeleccion: true }).then(() => setAccion(volver));
            }}
          />
        </Suspense>
      )}

      {abierta && (
        <Ficha
          c={abierta}
          campus={campus?.find((x) => x.codigo === abierta.centro) ?? null}
          base={base}
          ocupado={trabajando}
          alCerrar={() => setAbierta(null)}
          alAprobar={() => { const id = abierta.matriculaId; setAbierta(null); void aprobar([id]); }}
          alRechazar={() => { const id = abierta.matriculaId; setAbierta(null); setAccion({ tipo: 'rechazar', ids: [id] }); }}
          alEmitir={() => {
            const c = abierta;
            setAbierta(null);
            setAccion({ tipo: c.decision?.decision === 'aprobada' ? 'emitir' : 'aprobarEmitir', ids: [c.matriculaId] });
          }}
        />
      )}
    </Pantalla>
  );
}

/**
 * La ficha de una matrícula: lo que Certifex sabe de ella, el visto bueno y, si ya
 * tiene título, el título mismo. El diploma se ve aquí dentro (lo trae el servidor del
 * CRM: Certifex no se deja incrustar en otro dominio); la verificación pública se abre
 * en Certifex, como la vería cualquiera que escanee el QR.
 */
function Ficha({ c, campus, base, ocupado, alCerrar, alAprobar, alRechazar, alEmitir }: {
  c: Candidato;
  campus: CampusCertifex | null;
  base: string | null;
  ocupado: boolean;
  alCerrar: () => void;
  alAprobar: () => void;
  alRechazar: () => void;
  alEmitir: () => void;
}) {
  const [pdf, setPdf] = useState<string | null>(null);
  const [errorPdf, setErrorPdf] = useState<string | null>(null);

  useEffect(() => {
    if (!c.nexpediente) return;
    let url: string | null = null;
    let vivo = true;
    emisionesApi.diploma(c.nexpediente)
      .then((b) => { if (vivo) { url = URL.createObjectURL(b); setPdf(url); } })
      .catch((e) => { if (vivo) setErrorPdf((e as Error).message); });
    return () => { vivo = false; if (url) URL.revokeObjectURL(url); };
  }, [c.nexpediente]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && alCerrar();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [alCerrar]);

  const dato = (k: string, v: React.ReactNode) => (v !== null && v !== undefined && v !== '' ? (
    <div className="flex items-baseline gap-3 py-2 text-sm">
      <span className="w-28 shrink-0 text-muted-foreground">{k}</span>
      <span className="min-w-0 break-words">{v}</span>
    </div>
  ) : null);
  const exp = c.nexpediente ? encodeURIComponent(c.nexpediente) : '';
  const aprobada = c.decision?.decision === 'aprobada';

  return (
    // `!m-0`: el contenedor de la página pone margen al primer hijo (igual que en Consultas).
    <div className="fixed inset-0 !m-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={alCerrar}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={c.titular.nombre ?? 'Ficha'}
        className="max-h-[92vh] w-full max-w-5xl overflow-y-auto rounded-lg border border-border bg-card">
        <div className="flex items-start gap-3 border-b border-border p-4 sm:px-6">
          {campus && <LogoCampus c={campus} size={40} />}
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted-foreground">{campus?.nombre ?? c.centro} · matrícula #{c.matriculaId}</p>
            <h2 className="truncate text-base font-semibold">{c.titular.nombre || c.titular.email || 'Sin nombre'}</h2>
            <p className="truncate text-xs text-muted-foreground">{c.curso.nombre}</p>
          </div>
          <button type="button" onClick={alCerrar} aria-label="Cerrar" title="Cerrar" className="-mr-2 -mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="grid gap-6 p-4 sm:px-6 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
          <div className="space-y-4">
            <div className="divide-y divide-border/60">
              {dato('Correo', c.titular.email ? <span className="select-all">{c.titular.email}</span> : null)}
              {dato('Nota', c.notaFinal == null ? '—' : (
                <span className={c.umbral != null && c.notaFinal >= c.umbral ? 'font-medium text-success-soft-foreground' : ''}>
                  {c.notaFinal.toLocaleString('es', { maximumFractionDigits: 2 })}{c.umbral != null ? ` (aprueba con ${c.umbral})` : ''}
                </span>
              ))}
              {dato('Avance', <Avance hechas={c.actividades.calificadas} total={c.actividades.total} />)}
              {dato('Tareas entregadas', <Entregas e={c.entregas} />)}
              {c.crm !== undefined && dato('En el CRM', c.crm === null ? 'Ese correo no está en el CRM' : (
                <span className="inline-flex flex-col gap-1">
                  <EnElCrmEtiqueta crm={c.crm} />
                  {c.crm.ventas > 0 && (
                    <span className="text-xs text-muted-foreground">
                      {c.crm.ventas} {c.crm.ventas === 1 ? 'venta' : 'ventas'} · vendido {euros(c.crm.vendido)} · cobrado {euros(c.crm.cobrado)}
                    </span>
                  )}
                  <a href={`${import.meta.env.BASE_URL}leads/${c.crm.leadId}`} target="_blank" rel="noreferrer noopener" className="text-xs text-primary hover:underline">
                    Abrir su ficha en el CRM
                  </a>
                </span>
              ))}
              {dato('En Moodle', c.completado === true ? 'Curso completado' : c.completado === false ? 'Sin completar' : 'Finalización desconocida')}
              {dato('Certifex', c.propuesto ? 'Propuesto para título' : 'No propuesto')}
            </div>

            <section className="border-t border-border pt-4">
              <h3 className="mb-2 text-sm font-semibold">Visto bueno del CRM</h3>
              <div className="flex flex-wrap items-center gap-2">
                <Decision c={c} />
                {c.decision && <span className="text-xs text-muted-foreground">{c.decision.decididoPor} · {fecha(c.decision.decididoEn)}</span>}
              </div>
              {c.decision?.motivo && <p className="mt-1.5 text-sm italic text-muted-foreground">«{c.decision.motivo}»</p>}
              {!c.nexpediente && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {!aprobada && <Button variant="outline" size="sm" disabled={ocupado} onClick={alAprobar}>Aprobar</Button>}
                  {c.decision?.decision !== 'rechazada' && <Button variant="outline" size="sm" disabled={ocupado} onClick={alRechazar}>Rechazar</Button>}
                  <Button size="sm" disabled={ocupado} onClick={alEmitir}>
                    {aprobada ? 'Emitir título' : 'Aprobar y emitir'}
                  </Button>
                </div>
              )}
            </section>
          </div>

          <div className="space-y-3 max-md:border-t max-md:border-border max-md:pt-4">
            <h3 className="text-sm font-semibold">Título</h3>
            {!c.nexpediente ? (
              <EmptyState
                icon={Certificate}
                title="Todavía sin título"
                description={aprobada ? 'Está aprobada: se puede emitir ahora.' : 'Primero hay que darle el visto bueno.'}
              />
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs text-muted-foreground">Nº de expediente</div>
                    <div className="select-all font-mono text-sm font-semibold">{c.nexpediente}</div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {base && (
                      <Button variant="outline" size="sm" asChild>
                        <a href={`${base}/verificar?exp=${exp}`} target="_blank" rel="noreferrer noopener">
                          <SealCheck size={16} className="mr-1.5" aria-hidden="true" /> Verificación pública
                        </a>
                      </Button>
                    )}
                    {pdf && (
                      <>
                        <Button variant="outline" size="sm" asChild>
                          <a href={pdf} target="_blank" rel="noreferrer noopener"><ArrowSquareOut size={16} className="mr-1.5" aria-hidden="true" /> Abrir</a>
                        </Button>
                        <Button variant="outline" size="sm" asChild>
                          <a href={pdf} download={`${c.nexpediente}.pdf`}><DownloadSimple size={16} className="mr-1.5" aria-hidden="true" /> PDF</a>
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                {errorPdf ? (
                  <p className="text-sm text-destructive">No se pudo traer el diploma: {errorPdf}</p>
                ) : pdf ? (
                  <iframe title={`Diploma ${c.nexpediente}`} src={pdf} className="h-[460px] w-full max-md:h-[60vh] rounded-md border border-border bg-muted" />
                ) : (
                  <div className="h-[460px] animate-pulse rounded-md bg-muted" />
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
