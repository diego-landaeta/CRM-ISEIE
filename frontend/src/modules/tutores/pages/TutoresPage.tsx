import Iniciales from '@/shared/components/ui/Iniciales';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GraduationCap, Plus, X, Warning, Trash, CheckCircle, Copy, ArrowsClockwise, Key, UserMinus, PencilSimple, MagnifyingGlass, Bank } from '@phosphor-icons/react';
import { useProjectContext } from '@/contexts/ProjectContext';
import { useProyectosDelAmbito } from '@/shared/hooks/useAmbito';
import { toast } from '@/shared/hooks/useToast';
import { useEscapeKey, useModalAccesible } from '@/shared/hooks/useDialogA11y';
import { avisoDeLoQueFalta, numerosMalEscritos, type Falta } from '@/shared/lib/loQueFalta';
import client from '@/shared/api/client';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
// El recorrido guiado de la pantalla (#619, tanda F).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import EmptyState from '@/shared/components/ui/EmptyState';
import { Button } from '@/shared/components/ui/button';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import Field from '@/shared/components/ui/Field';
import FilaCampos from '@/shared/components/ui/FilaCampos';
import { inputClass } from '@/shared/lib/ui';
import BuscadorCurso from '../components/BuscadorCurso';
import Entregables from '../components/Entregables';
import CampoCobraDesde from '../components/CampoCobraDesde';
import ConsultasDelTutor from '../components/ConsultasDelTutor';
import RedaccionEnMoodle from '../components/RedaccionEnMoodle';
import CursosMoodleDelTutor from '../components/CursosMoodleDelTutor';
import QuitarCursosMoodle from '../components/QuitarCursosMoodle';
import { SOLO_EN_PRUEBAS } from '@/shared/lib/enPruebas';
import { tutoresApi, type Tutor, type Colaboracion, type AjustesTutores } from '../api/tutores.api';
import { avisoCambioCorreo, confirmacionCambioCorreo, problemaDeContrasena } from '@/shared/lib/credenciales';
import {
  cursosParaElAlta, avisoDelAlta, type CursoDelAlta, type CursoQueFallo,
  cobraDesdeActual, hayQueMandarCobraDesde, confirmacionCobraDesde, avisoCobraDesde,
  campusDelRechazo, formacionesConCampus, type CampusDeLaFormacion, type FormacionConCampus,
} from '../lib/colaboraciones';
import usePermission from '@/shared/hooks/usePermission';
import { hoyEnMadrid } from '@/shared/lib/fechas';

// Tutores y sus colaboraciones.
//
// Una lista a la izquierda y, al elegir a alguien, sus formaciones con el
// porcentaje y las fechas. La fecha importa tanto como el porcentaje: cada
// tutor cobra desde el dia que empezo, no desde que se creo el modulo.

interface Formacion { id: number; nombre: string; precio: string }

// Un curso tal como se asigna en el alta: cada uno con SU fecha. No es un
// detalle: un tutor puede llevar Logopedia desde marzo y haber cogido Disfagia
// en septiembre, y cobrar de los dos desde el mismo dia le regala meses.

const hoy = () => hoyEnMadrid();
const soloFecha = (f: string | null) => (f ? String(f).slice(0, 10) : null);

const enCastellano = (f: string) => {
  const [a, m, d] = f.split('-');
  return d && m && a ? `${d}/${m}/${a}` : f;
};

/*
  Los avisos de los formularios de tutor los da el CRM, no el globo del
  navegador (#106): los formularios llevan noValidate y aquí se comprueba lo
  mismo que comprobaba el navegador, diciendo qué falta y dónde.
*/
// La misma regla que type="email" del navegador (la del estándar HTML).
const CORREO_RE = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
type Aviso = { title: string; description: string };
const avisar = (a: Aviso | null) => { if (a) toast({ ...a, variant: 'destructive' }); return Boolean(a); };
const faltaNombre = (nombre: string): Aviso | null => (nombre.trim()
  ? null : { title: 'Falta el nombre', description: 'Escríbelo en «Nombre y apellidos».' });
const correoMalo = (correo: string): Aviso | null => (CORREO_RE.test(correo.trim())
  ? null : { title: 'Correo no válido', description: 'Escríbelo en «Correo» como nombre@dominio.com.' });
// Lo mismo que min="0" max="100" step="0.5" del campo.
const porcentajeMalo = (pct: string, campo: string): Aviso | null => {
  const n = Number(pct);
  return pct.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 100 && Number.isInteger(n * 2)
    ? null
    : { title: 'Porcentaje no válido', description: `En «${campo}», un número de 0 a 100 (se admiten medios, como 7,5).` };
};

// Contraseña legible para dictarla por telefono: sin l/1/O/0, que al oido son
// la misma letra y acaban en una llamada de vuelta.
function generarContrasena() {
  const letras = 'abcdefghijkmnpqrstuvwxyz';
  const mayus = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const numeros = '23456789';
  const de = (s: string, n: number) => Array.from({ length: n }, () => s[Math.floor(Math.random() * s.length)]).join('');
  return `${de(mayus, 1)}${de(letras, 5)}${de(numeros, 3)}`;
}

// Que le falta a un tutor para poder cobrar.
//
// Sin IBAN no se le puede pagar, y sin DNI no se puede justificar el pago. El
// correo cuenta como «falta» cuando es uno construido con el dominio de la
// marca: esos no existen, y por eso ninguno de sus dueños ha entrado nunca.
const CORREO_DE_LA_CASA = /@(iseie|psikoaprende|iseih|fonoaprende|ictess)\.(com|es)$/i;

function loQueFalta(t: Tutor): string[] {
  const falta: string[] = [];
  if (!t.iban) falta.push('IBAN');
  if (!t.banco) falta.push('banco');
  if (!t.dni_nif) falta.push('DNI');
  if (!t.telefono) falta.push('teléfono');
  if (!t.email || CORREO_DE_LA_CASA.test(t.email)) falta.push('correo');
  return falta;
}

// Lo que se le dice a quien ha pulsado cuando el servidor no da un motivo
// (QA ronda 4, CRM#1436): «Error interno del servidor» o «Network Error» no le
// sirven; un motivo de verdad («Ese IBAN no es correcto») sí, y se enseña.
const SIN_MOTIVO = /^(no|error|error interno( del servidor)?|internal server error|network error)\.?$|status code \d+|timeout|relation|constraint|violates|syntax error/i;
function motivoDe(err: unknown): string {
  const e = err as { message?: string; status?: number } | null;
  const motivo = String(e?.message || '').trim();
  return (!motivo || SIN_MOTIVO.test(motivo) || Number(e?.status) >= 500)
    ? 'Ha fallado el servidor. Prueba otra vez en un momento.'
    : motivo;
}

export default function TutoresPage() {
  const { activeProject, projects } = useProjectContext() as {
    activeProject: { id: number } | null;
    projects: Array<{ id: number; nombre: string }>;
  };
  // «Gestionar colaboraciones» del catálogo (#423; antes, admin o la casilla).
  const { can } = usePermission();
  const puede = can('tutores.gestionar');
  // El correo de un tutor, solo el super admin (#248). La contraseña, también el
  // admin (Diego, 09/10, #246).
  // Basta el permiso (el superadmin lo tiene siempre): se le da a quien administración diga
  // desde su ficha de permisos. Antes pedía además ser superadmin y la excepción no servía.
  const puedeCambiarCorreo = can('tutores.cambiar_correo');
  // Lo decide el permiso (#423), no el rol: así también un admin con roles extra.
  const puedeContrasena = can('tutores.contrasena');
  const projectId = activeProject?.id && activeProject.id !== -1 ? activeProject.id : null;
  // Dar de alta no obliga a tener un campus arriba (#219): sin él, el
  // formulario pide el campus, entre los suyos, y de su catálogo salen los cursos.
  const campus = useProyectosDelAmbito<{ id: number; nombre: string }>();
  const puedeAlta = Boolean(projectId) || campus.length > 0;
  const [campusAlta, setCampusAlta] = useState<number | null>(null);
  const [formacionesAlta, setFormacionesAlta] = useState<Formacion[]>([]);

  const [tutores, setTutores] = useState<Tutor[]>([]);
  const [elegido, setElegido] = useState<Tutor | null>(null);
  const [colabs, setColabs] = useState<Colaboracion[]>([]);
  const [formaciones, setFormaciones] = useState<Formacion[]>([]);
  const [cargando, setCargando] = useState(true);
  const [popupAlta, setPopupAlta] = useState(false);
  const [popupColab, setPopupColab] = useState(false);
  const [cursoColab, setCursoColab] = useState<number | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [borrando, setBorrando] = useState<number | null>(null);
  // Cursos que se le asignan EN EL ALTA. Crear al tutor y luego entrar a
  // añadirle cursos son dos pasos para una sola decision: cuando das de alta a
  // alguien ya sabes que imparte.
  const [cursosAlta, setCursosAlta] = useState<CursoDelAlta[]>([]);
  // La fila de "añadir curso", en estado y no leyendo el DOM a mano.
  const [nuevoCurso, setNuevoCurso] = useState('');
  const [nuevoPct, setNuevoPct] = useState('10');
  const [nuevaFecha, setNuevaFecha] = useState(hoy());
  const [ajustes, setAjustes] = useState<AjustesTutores | null>(null);
  // Si el CRM NO escribe a los tutores (freno del 15/09). Mientras no se sepa,
  // se da por parado: prometer un correo que no sale es peor que no ofrecerlo.
  const sinCorreos = ajustes?.correos_a_tutores !== true;
  const [contrasena, setContrasena] = useState('');
  const [copiada, setCopiada] = useState(false);
  // En que marcas da clase. Un profesor puede estar en varias —Filtracion en
  // ICTESS y Logopedia en Fono Aprende— y solo puede cobrar de cursos de las
  // marcas en las que este dado de alta.
  const [marcas, setMarcas] = useState<number[]>([]);

  // Retirados: no salen por defecto. Se pueden enseñar porque, si no, retirar a
  // alguien por error no tendria vuelta atras desde esta pantalla.
  const [verRetirados, setVerRetirados] = useState(false);
  // Buscador de la lista (paridad con MultiCRM). No habia ninguno.
  // `?buscar=` lo trae el buscador (Ctrl K, #591): la lista sale ya filtrada por ese tutor.
  // Se lee una vez, al abrir, de la dirección: sin el hook del router, que esta
  // pantalla no necesitaba (y sus pruebas la montan sin él).
  const [busca, setBusca] = useState(() => new URLSearchParams(window.location.search).get('buscar') ?? '');
  // `?formacion=` lo trae «Asignar tutor» desde Formaciones sin tutor: al abrir
  // «Añadir formación», esa formación ya va elegida. Se lee igual que `buscar`.
  const [formacionDeLaUrl] = useState<number | null>(() => Number(new URLSearchParams(window.location.search).get('formacion')) || null);
  const [popupClave, setPopupClave] = useState(false);

  // Editar los datos del tutor. Existia el endpoint (PATCH /tutores/:id/perfil)
  // y no lo llamaba nadie: el formulario era solo de alta, asi que el IBAN se
  // ponia una vez y despues no habia forma de verlo ni de cambiarlo.
  const [popupDatos, setPopupDatos] = useState(false);
  const [datos, setDatos] = useState({ nombre: '', dniNif: '', telefono: '', iban: '', banco: '', email: '', reenviar: true });
  // «Cobra desde» en Editar tutor (Diego, 13/10): la fecha de inicio de TODAS
  // sus colaboraciones activas. `tocado` importa: sin el, guardar el IBAN de un
  // tutor con fechas distintas las igualaria todas a la mas antigua.
  const [cobraDesde, setCobraDesde] = useState('');
  const [cobraDesdeTocado, setCobraDesdeTocado] = useState(false);
  const [claveNueva, setClaveNueva] = useState('');
  const [claveRepetida, setClaveRepetida] = useState('');
  const [claveCopiada, setClaveCopiada] = useState(false);
  const [popupRetiro, setPopupRetiro] = useState(false);
  // Tras retirarlo, se ofrece quitarle los cursos en Moodle (CRM-ISEIE#1017), con vista previa.
  const [quitarMoodleDe, setQuitarMoodleDe] = useState<{ id: number; nombre: string } | null>(null);
  // La formacion que se esta editando. Hasta hoy la unica accion de la fila era
  // «Quitar»: un 10 % mal puesto solo se arreglaba borrando la asignacion, y eso
  // se lleva por delante el historico de por que se le pago lo que se le pago.
  const [editColab, setEditColab] = useState<Colaboracion | null>(null);
  const [procesando, setProcesando] = useState(false);
  // Que la lista o las formaciones NO hayan cargado no es lo mismo que estar
  // vacías (QA ronda 4, CRM#1436): con el servidor caído se leía «Sin tutores
  // todavía» y, en la ficha, las formaciones del tutor mirado antes.
  const [falloLista, setFalloLista] = useState(false);
  const [estadoColabs, setEstadoColabs] = useState<'ok' | 'cargando' | 'fallo'>('ok');
  const turnoColabs = useRef(0);
  // «Añadir formación» ofrece las de TODOS los campus de quien asigna, cada una
  // con el suyo (#223), no solo las del campus de arriba.
  const [formacionesColab, setFormacionesColab] = useState<FormacionConCampus[] | null>(null);
  // La formación es de un campus en el que el tutor no está: lo que se iba a
  // guardar, esperando a que se diga si se le añade a ese campus.
  const [otroCampus, setOtroCampus] = useState<{
    campus: CampusDeLaFormacion;
    datos: Parameters<typeof tutoresApi.crearColaboracion>[0];
    formacion: string;
  } | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const r = await tutoresApi.listar(projectId, verRetirados);
      if (!r.success) throw new Error('no');
      setTutores(r.data || []);
      setFalloLista(false);
    } catch {
      // Se queda lo que hubiera en pantalla y se dice que no ha cargado.
      setFalloLista(true);
    } finally { setCargando(false); }
  }, [projectId, verRetirados]);

  useEffect(() => { if (puede) cargar(); }, [cargar, puede]);

  useEffect(() => {
    if (!projectId) return;
    client.get(`/products?projectId=${projectId}&limit=500`)
      .then((r) => setFormaciones(r.success ? (r.data || []) : []))
      .catch(() => setFormaciones([]));
  }, [projectId]);

  // Las del alta: las del campus elegido en el formulario (#219). Si es el de
  // arriba, ya están pedidas.
  useEffect(() => {
    if (!popupAlta || !campusAlta) { setFormacionesAlta([]); return; }
    if (campusAlta === projectId) { setFormacionesAlta(formaciones); return; }
    let vivo = true;
    client.get(`/products?projectId=${campusAlta}&limit=500`)
      .then((r) => {
        if (!vivo) return;
        const filas = (r.success ? (r.data || []) : []) as Formacion[];
        setFormacionesAlta([...filas].sort((a, b) => a.nombre.localeCompare(b.nombre)));
      })
      .catch(() => { if (vivo) setFormacionesAlta([]); });
    return () => { vivo = false; };
  }, [popupAlta, campusAlta, projectId, formaciones]);

  // Las de «Añadir formación»: las de todos los campus de quien asigna, cada una
  // con su campus (#223). Antes eran solo las del campus elegido arriba —y sin
  // ninguno elegido, ninguna—. Se piden al abrirlo por primera vez; si cambian
  // sus campus, se vuelven a pedir.
  useEffect(() => { setFormacionesColab(null); }, [projects]);
  useEffect(() => {
    if (!popupColab || formacionesColab) return;
    const suyos = (projects || []).filter((p) => p?.id && p.id !== -1);
    if (!suyos.length) { setFormacionesColab([]); return; }
    let vivo = true;
    Promise.all(suyos.map((p) =>
      client.get(`/products?projectId=${p.id}&limit=500`)
        .then((r) => ({ projectId: p.id, campus: p.nombre, formaciones: (r.success ? (r.data || []) : []) as Formacion[] }))
        .catch(() => ({ projectId: p.id, campus: p.nombre, formaciones: [] as Formacion[] }))))
      .then((tandas) => { if (vivo) setFormacionesColab(formacionesConCampus(tandas)); });
    return () => { vivo = false; };
  }, [popupColab, formacionesColab, projects]);

  // El arranque del modulo manda sobre la fecha por defecto: si las comisiones
  // empiezan en agosto, proponer hoy solo invita a ponerlo mal.
  // Los ajustes son de quien gestiona tutores; sin eso, 403 (#631).
  useEffect(() => {
    if (!puede) return;
    tutoresApi.ajustes().then((r) => {
      if (!r.success || !r.data) return;
      setAjustes(r.data);
      const arranque = String(r.data.aplica_desde).slice(0, 10);
      setNuevaFecha(arranque > hoy() ? arranque : hoy());
    }).catch(() => { /* se queda con hoy */ });
  }, [puede]);

  // Cerrar con Escape, que es lo que hace todo el mundo antes de buscar la X.
  // Todas las ventanas, no solo el alta y la formación; y con un desplegable
  // abierto, Escape cierra solo el desplegable, como en los demás (#106).
  // Con la pregunta del campus abierta (#223), Escape la cierra solo a ella.
  const cerrarVentanas = useCallback(() => {
    setPopupAlta(false); setPopupColab(false); setPopupDatos(false);
    setPopupClave(false); setPopupRetiro(false); setEditColab(null);
  }, []);
  useEscapeKey(cerrarVentanas,
    (popupAlta || popupColab || popupDatos || popupClave || popupRetiro || Boolean(editColab)) && !otroCampus);
  // Las dos ventanas de la tanda 8, con el teclado (QA ronda 3, CRM#1436): el
  // tabulador no sale de la ventana hacia el menú de detrás y, al cerrarla, el
  // foco vuelve al botón que la abrió. Es la pieza común; aquí solo se usa.
  const refVentanaDatos = useRef<HTMLFormElement>(null);
  const refVentanaFormacion = useRef<HTMLFormElement>(null);
  useModalAccesible(refVentanaDatos, { open: popupDatos && Boolean(elegido), onClose: () => setPopupDatos(false), bloqueado: procesando });
  useModalAccesible(refVentanaFormacion, { open: Boolean(editColab), onClose: () => setEditColab(null), bloqueado: procesando });
  // Las otras cuatro, con la misma pieza.
  const refVentanaAlta = useRef<HTMLFormElement>(null);
  const refVentanaColab = useRef<HTMLFormElement>(null);
  const refVentanaClave = useRef<HTMLDivElement>(null);
  const refVentanaRetiro = useRef<HTMLDivElement>(null);
  useModalAccesible(refVentanaAlta, { open: popupAlta, onClose: () => setPopupAlta(false), bloqueado: procesando });
  useModalAccesible(refVentanaColab, { open: popupColab && Boolean(elegido), onClose: () => setPopupColab(false), bloqueado: procesando });
  useModalAccesible(refVentanaClave, { open: popupClave && Boolean(elegido), onClose: () => setPopupClave(false), bloqueado: procesando });
  useModalAccesible(refVentanaRetiro, { open: popupRetiro && Boolean(elegido), onClose: () => setPopupRetiro(false), bloqueado: procesando });

  function anadirCursoAlAlta() {
    const id = Number(nuevoCurso);
    if (!id) return;
    const pct = Number(nuevoPct);
    if (!(pct >= 0 && pct <= 100)) return;
    setCursosAlta((prev) => [...prev, { productId: id, pct, desde: nuevaFecha }]);
    setNuevoCurso('');
  }

  function abrirAlta() {
    setCursosAlta([]);
    setNuevoCurso('');
    setNuevoPct(String(ajustes?.pct_por_defecto ?? 10));
    // Con los correos a tutores parados la contraseña es la UNICA forma de
    // entrar: va ya generada, y el alta no se deja sin ella.
    setContrasena(sinCorreos ? generarContrasena() : '');
    setCopiada(false);
    // El campus del alta: el de arriba; si no hay y la empresa tiene uno solo,
    // ese; si tiene varios, se elige en el formulario (#219).
    const inicial = projectId ?? (campus.length === 1 ? campus[0].id : null);
    setCampusAlta(inicial);
    setMarcas(inicial ? [inicial] : []);
    setPopupAlta(true);
  }

  // Cambiar el campus del alta cambia el catálogo: los cursos ya añadidos eran
  // del otro, así que se quitan. Y el campus va marcado en «En qué marcas».
  function elegirCampusAlta(id: number | null) {
    setCursosAlta([]);
    setNuevoCurso('');
    setMarcas((prev) => {
      const sin = prev.filter((x) => x !== campusAlta);
      return id && !sin.includes(id) ? [...sin, id] : sin;
    });
    setCampusAlta(id);
  }

  // `deCero`: al cambiar de tutor, lo del anterior se quita ANTES de pedir lo
  // del nuevo. Al refrescar tras guardar (mismo tutor) la lista se queda a la
  // vista hasta que llega la nueva, sin parpadeo. El turno descarta la
  // respuesta de un tutor que llega cuando ya se ha elegido otro.
  const cargarColabs = useCallback(async (t: Tutor, deCero = false) => {
    const turno = ++turnoColabs.current;
    if (deCero) { setColabs([]); setEstadoColabs('cargando'); }
    try {
      const r = await tutoresApi.colaboraciones(t.id);
      if (turno !== turnoColabs.current) return;
      if (!r.success) throw new Error('no');
      setColabs(r.data || []);
      setEstadoColabs('ok');
    } catch {
      if (turno !== turnoColabs.current) return;
      if (deCero) setEstadoColabs('fallo');
    }
  }, []);

  // Lo que hay hoy: el valor inicial del campo es la fecha mas temprana de sus
  // colaboraciones activas. Se rellena al abrir, y si las colaboraciones llegan
  // con el dialogo ya abierto, tambien — mientras nadie haya tocado el campo.
  const cobraActual = useMemo(() => cobraDesdeActual(colabs), [colabs]);
  useEffect(() => {
    if (!popupDatos) { setCobraDesdeTocado(false); return; }
    if (!cobraDesdeTocado) setCobraDesde(cobraActual.desde || '');
  }, [popupDatos, cobraActual.desde, cobraDesdeTocado]);

  function elegir(t: Tutor) {
    setElegido(t); cargarColabs(t, true);
    // Por debajo de 1024 px la ficha va DEBAJO de la lista: con una pantalla
    // baja o muchos tutores, tocar uno no cambiaba nada a la vista (QA ronda 2,
    // CRM#1436). Se baja hasta ella; con la ficha al lado no se mueve nada.
    if (typeof window !== 'undefined' && !window.matchMedia?.('(min-width: 1024px)').matches) {
      // Sin animación para quien tiene puesto «reducir movimiento» (ronda 8).
      const sinAnimar = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      requestAnimationFrame(() => {
        document.querySelector('[data-recorrido="tutor-ficha"]')?.scrollIntoView?.({ behavior: sinAnimar ? 'auto' : 'smooth', block: 'start' });
      });
    }
  }

  // La ficha enseña al tutor TAL COMO ESTÁ en la lista recién cargada. Antes se
  // quedaba con el objeto del momento del clic: tras guardar seguía el nombre
  // viejo arriba y la ventana se reabría con los datos viejos (QA ronda 2,
  // CRM#1436).
  useEffect(() => {
    setElegido((actual) => {
      if (!actual) return actual;
      const fresco = tutores.find((t) => t.id === actual.id);
      return fresco && fresco !== actual ? fresco : actual;
    });
  }, [tutores]);

  function abrirColab() { setCursoColab(formacionDeLaUrl); setPopupColab(true); }

  // Se rellena con lo que YA tiene. Es lo que evita el estropicio de guardar
  // con los campos en blanco y borrarle el telefono al tutor.
  function abrirDatos() {
    if (!elegido) return;
    setDatos({
      nombre: elegido.nombre || '',
      dniNif: elegido.dni_nif || '',
      telefono: elegido.telefono || '',
      iban: elegido.iban || '',
      banco: elegido.banco || '',
      email: elegido.email || '',
      reenviar: true,
    });
    setPopupDatos(true);
  }

  async function guardarDatos() {
    if (!elegido) return;
    const correoEscrito = puedeCambiarCorreo ? datos.email : '';
    if (avisar(faltaNombre(datos.nombre)
      || (correoEscrito.trim() ? correoMalo(correoEscrito) : null))) return;
    // El correo solo lo cambia el super admin (#248); a los demás el campo les
    // sale bloqueado y el servidor les contesta 403.
    const correoNuevo = datos.email.trim().toLowerCase();
    const cambiaCorreo = puedeCambiarCorreo && correoNuevo !== (elegido.email || '').toLowerCase();
    if (cambiaCorreo) {
      const aviso = await avisoCambioCorreo(elegido.id).catch(() => null);
      if (!window.confirm(confirmacionCambioCorreo(elegido.nombre || 'este tutor', elegido.email || '—', correoNuevo, aviso))) return;
    }
    // Igualar fechas distintas se pregunta antes: es mover dinero de varios
    // cursos a la vez.
    const mandaFecha = hayQueMandarCobraDesde(cobraDesde, cobraDesdeTocado, cobraActual);
    const pregunta = mandaFecha ? confirmacionCobraDesde(cobraDesde, cobraActual) : null;
    if (pregunta && !window.confirm(pregunta)) return;
    setProcesando(true);
    try {
      const r = await tutoresApi.guardarPerfil(elegido.id, {
        dniNif: datos.dniNif.trim() || null,
        telefono: datos.telefono.trim() || null,
        iban: datos.iban.replace(/\s+/g, '').toUpperCase() || null,
        banco: datos.banco.trim() || null,
        ...(cambiaCorreo
          ? { email: correoNuevo, reenviarEnlace: datos.reenviar && !sinCorreos }
          : {}),
      });
      if (!r.success) throw new Error((r as { error?: string }).error || 'no se pudo');
      // El nombre vive en users, no en el perfil, y va por otra puerta.
      if (datos.nombre.trim() && datos.nombre.trim() !== elegido.nombre) {
        await client.patch(`/users/${elegido.id}`, { nombre: datos.nombre.trim() });
      }

      // «Cobra desde», despues del perfil y por su propia puerta: lo puede
      // tocar quien gestiona colaboraciones, no el tutor. Si falla, los datos
      // ya estan guardados y se dice asi, sin mezclarlo.
      if (mandaFecha) {
        try {
          const rc = await tutoresApi.cambiarCobraDesde(elegido.id, cobraDesde);
          if (!rc?.success || !rc.data) throw new Error('no se pudo cambiar la fecha');
          const a = avisoCobraDesde(rc.data);
          toast({ ...a, description: `Datos guardados. ${a.description}` });
        } catch (err) {
          toast({
            title: 'Datos guardados, pero la fecha no',
            description: motivoDe(err),
            variant: 'destructive',
            duration: 0,
          });
        }
        await cargarColabs(elegido);
      } else {
        toast({ title: 'Datos guardados' });
      }
      setPopupDatos(false);
      await cargar();
    } catch (e) {
      toast({ title: 'No se pudo guardar',
        description: motivoDe(e), variant: 'destructive' });
    } finally { setProcesando(false); }
  }

  function abrirClave() {
    const clave = generarContrasena();
    setClaveNueva(clave);
    setClaveRepetida(clave);
    setClaveCopiada(false);
    setPopupClave(true);
  }

  // Se le cambia la clave y se enseña en pantalla: el profesor la recibe por
  // donde ya hable con el —telefono, correo— y entra con ella. No se le manda
  // nada automatico porque quien la cambia suele estar hablando con el.
  async function guardarClave() {
    if (!elegido) return;
    setProcesando(true);
    try {
      const r = await tutoresApi.cambiarContrasena(elegido.id, claveNueva, claveRepetida);
      if (!r.success) throw new Error(r.error || 'no se pudo');
      toast({ title: 'Contraseña cambiada', description: `${elegido.nombre} ya puede entrar con ella, y con la anterior no. Una sesión que ya tuviera abierta puede seguir hasta 8 horas.` });
      setPopupClave(false);
      cargar();
    } catch (err) {
      toast({ title: 'No se ha podido cambiar', description: motivoDe(err), variant: 'destructive' });
    } finally { setProcesando(false); }
  }

  // Retirar NO borra: sus comisiones son dinero devengado. Si le queda algo por
  // pagar se dice con todas las letras, porque es justo lo que se olvida.
  async function retirar() {
    if (!elegido) return;
    setProcesando(true);
    try {
      const r = await tutoresApi.retirar(elegido.id);
      if (!r.success) throw new Error(r.error || 'no se pudo');
      const { cursosCerrados, pendienteDePagar } = r.data!;
      toast({
        title: `${elegido.nombre} queda retirado`,
        description: pendienteDePagar > 0
          ? `Se han cerrado ${cursosCerrados} cursos. OJO: le quedan ${pendienteDePagar.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' as unknown as boolean })} € pendientes de pagar.`
          : `Se han cerrado ${cursosCerrados} cursos. No le queda nada pendiente de pagar.`,
        variant: pendienteDePagar > 0 ? 'destructive' : undefined,
      });
      setPopupRetiro(false);
      if (can('tutores.matricular_moodle')) setQuitarMoodleDe({ id: elegido.id, nombre: elegido.nombre });
      setElegido(null);
      cargar();
    } catch (err) {
      toast({ title: 'No se ha podido retirar', description: motivoDe(err), variant: 'destructive' });
    } finally { setProcesando(false); }
  }

  async function reactivar(t: Tutor) {
    setProcesando(true);
    try {
      const r = await tutoresApi.reactivar(t.id);
      if (!r.success) throw new Error(r.error || 'no se pudo');
      toast({
        title: `${t.nombre} vuelve a estar activo`,
        description: 'Sus cursos siguen cerrados: hay que volver a asignárselos con la fecha desde la que cobra.',
      });
      cargar();
    } catch (err) {
      toast({ title: 'No se ha podido reactivar', description: motivoDe(err), variant: 'destructive' });
    } finally { setProcesando(false); }
  }

  // Una fila de la lista. Se saca aparte porque se pinta en dos grupos: los de
  // este proyecto y los de las marcas hermanas.
  // El gris de los datos secundarios de la fila. En la elegida va sobre un
  // fondo de color y el gris normal se quedaba en 4,4:1 (QA ronda 5, CRM#1436).
  const grisDeFila = (t: Tutor) => (t.id === elegido?.id ? 'text-foreground/80' : 'text-muted-foreground');
  const fila = (t: Tutor) => (
    <button key={t.id} type="button" onClick={() => elegir(t)}
      aria-current={t.id === elegido?.id ? 'true' : undefined}
      className={`grid w-full grid-cols-[32px_minmax(0,1fr)] gap-x-2.5 text-left px-4 py-2.5 transition-colors border-l-2 lg:px-6 ${
        t.id === elegido?.id ? 'bg-primary/10 border-l-primary' : 'hover:bg-muted/50 border-l-transparent'
      }`}>
      <Iniciales nombre={t.nombre} neutro />
      <div className="min-w-0">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-sm truncate">{t.nombre}</span>
        <span className={`text-xs ${grisDeFila(t)} shrink-0 tabular-nums`}>
          {t.formaciones} {t.formaciones === 1 ? 'curso' : 'cursos'}
        </span>
      </div>
      <div className={`text-xs ${grisDeFila(t)} truncate`}>{t.email}</div>
      {/* Lo que le falta para poder cobrar. Va en la lista y no solo en la
          ficha: asi se ve de un vistazo a quien hay que perseguir, sin abrir
          uno por uno los cuarenta y cinco. */}
      {/* El IBAN en rojo, que es lo único sin lo que no se le puede pagar.
          Solo en los activos: a un retirado no se le paga (#1392, como en el 360). */}
      {t.active !== false && loQueFalta(t).length > 0 && (
        <div className="flex flex-wrap gap-1 mt-1">
          {loQueFalta(t).map((q) => (
            <span key={q}
              className={`inline-flex items-center rounded-full px-1.5 py-px text-[11px] font-medium ${
                q === 'IBAN'
                  ? 'bg-destructive-soft text-destructive-soft-foreground'
                  : 'bg-warning-soft text-warning-soft-foreground'}`}>
              Falta {q}
            </span>
          ))}
        </div>
      )}
      {t.marcas && (
        <div className={`text-xs ${grisDeFila(t)} truncate mt-0.5`}>{t.marcas}</div>
      )}
      {t.active === false && (
        <div className="text-xs text-muted-foreground font-semibold mt-0.5">Retirado</div>
      )}
      {t.pendiente_de_entrar && (
        <div className="text-xs text-warning-soft-foreground font-semibold mt-0.5">
          Aún no ha entrado
        </div>
      )}
      </div>
    </button>
  );

  async function altaTutor(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    // Todo lo que falta o está mal, de una vez (#106).
    const correo = String(f.get('email') || '');
    const faltan: Falta[] = numerosMalEscritos(e.currentTarget);
    if (!campusAlta) faltan.push({ title: 'Falta el campus', description: 'Elige en «Campus» en cuál se le da de alta: de su catálogo salen sus cursos.', que: 'el campus en «Campus»' });
    if (!String(f.get('nombre') || '').trim()) faltan.push({ ...faltaNombre('')!, que: 'el nombre en «Nombre y apellidos»' });
    if (!correo.trim()) faltan.push({ title: 'Falta el correo', description: 'Escríbelo en «Correo»: es con lo que entra al CRM.', que: 'el correo en «Correo»' });
    else if (correoMalo(correo)) faltan.push({ ...correoMalo(correo)!, que: 'un correo válido en «Correo» (nombre@dominio.com)' });
    if (sinCorreos && !contrasena) {
      faltan.push({ title: 'Falta la contraseña', description: 'Sin correos no se le puede mandar el enlace: escríbela o pulsa «Generar».', que: 'la contraseña (escríbela o pulsa «Generar»)' });
    } else if (contrasena && contrasena.length < 8) {
      faltan.push({ title: 'Contraseña demasiado corta', description: 'En «Contraseña», al menos 8 caracteres.', que: 'una contraseña de al menos 8 caracteres' });
    }
    // Como el navegador: vacío vale (se toma el de por defecto); escrito, de 0 a 100.
    if (nuevoPct.trim() !== '' && porcentajeMalo(nuevoPct, '%')) {
      faltan.push({ ...porcentajeMalo(nuevoPct, '%')!, que: 'un % del curso de 0 a 100' });
    }
    const falta = avisoDeLoQueFalta(faltan);
    if (falta || !campusAlta) { if (falta) toast(falta); return; }
    setGuardando(true);
    try {
      const r = await tutoresApi.alta({
        nombre: String(f.get('nombre') || ''),
        email: String(f.get('email') || ''),
        // El campus del alta, siempre; y las demás marcas que se hayan marcado.
        projectIds: [...new Set([campusAlta, ...marcas])],
        dniNif: String(f.get('dniNif') || '') || undefined,
        iban: String(f.get('iban') || '') || undefined,
        telefono: String(f.get('telefono') || '') || undefined,
        password: contrasena || undefined,
      });
      if (!r.success) throw new Error(r.error || 'no se pudo');

      // Cada curso con SU fecha, y cada uno por separado. El tutor YA existe:
      // un curso que falla no puede convertir el alta entera en «No se ha
      // podido dar de alta», que era lo que pasaba, porque la llamada lanza el
      // error y saltaba al `catch` de abajo con el tutor ya creado (#206).
      const cursos = cursosParaElAlta(cursosAlta, nuevoCurso, nuevoPct, nuevaFecha, Number(ajustes?.pct_por_defecto ?? 10));
      const fallidos: CursoQueFallo[] = [];
      for (const c of cursos) {
        const nombre = formacionesAlta.find((x) => x.id === c.productId)?.nombre || `curso ${c.productId}`;
        try {
          const rc = await tutoresApi.crearColaboracion({
            tutorId: r.data!.id, productId: c.productId, pct: c.pct, desde: c.desde,
          });
          if (!rc.success) fallidos.push({ nombre, motivo: rc.error || 'no se pudo guardar' });
        } catch (err) {
          fallidos.push({ nombre, motivo: err instanceof Error ? err.message : 'no se pudo guardar' });
        }
      }
      toast(avisoDelAlta(Boolean(r.data?.entraYa), cursos.length - fallidos.length, fallidos));
      // #187: si en algún campus conectado su correo no es usuario, queda
      // pendiente de matrícula, y se dice aquí mismo.
      const enElCampus = (r.data as { avisosDelCampus?: string[] } | undefined)?.avisosDelCampus || [];
      if (enElCampus.length) {
        toast({ title: 'Revisa la matrícula en el campus', description: enElCampus.join(' '), variant: 'destructive' });
      }
      setPopupAlta(false);
      setCursosAlta([]);
      setNuevoCurso('');
      setContrasena('');
      cargar();
    } catch (err) {
      toast({ title: 'No se ha podido dar de alta', description: err instanceof Error && err.message ? err.message : 'Inténtalo de nuevo en un momento.', variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  async function altaColaboracion(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!elegido) return;
    const f = new FormData(e.currentTarget);
    const productId = Number(f.get('productId'));
    const pctEscrito = String(f.get('pct') ?? '');
    const faltan: Falta[] = [];
    // Sin curso, el servidor contestaba con un error que no tenía que ver.
    if (!productId) faltan.push({ title: 'Falta el curso', description: 'Elígelo en «Curso»: escribe para buscarlo.', que: 'el curso en «Curso»' });
    // Vacío no es «no válido»: falta (visto en la prueba a mano).
    if (!pctEscrito.trim()) {
      faltan.push({ title: 'Falta el porcentaje', description: 'Escríbelo en «Porcentaje»: de 0 a 100 (se admiten medios, como 7,5).', que: 'el porcentaje en «Porcentaje»' });
    } else if (porcentajeMalo(pctEscrito, 'Porcentaje')) {
      faltan.push({ ...porcentajeMalo(pctEscrito, 'Porcentaje')!, que: 'un porcentaje de 0 a 100 en «Porcentaje»' });
    }
    if (!String(f.get('desde') || '')) {
      faltan.push({ title: 'Falta la fecha', description: 'Pon en «Desde» el día que empezó con esta formación.', que: 'la fecha en «Desde»' });
    }
    const falta = avisoDeLoQueFalta(faltan);
    if (falta) { toast(falta); return; }
    setGuardando(true);
    try {
      const datos = {
        tutorId: elegido.id,
        productId,
        pct: Number(f.get('pct')),
        desde: String(f.get('desde')),
        hasta: String(f.get('hasta') || '') || null,
      };
      try {
        const r = await tutoresApi.crearColaboracion(datos);
        if (!r.success) throw new Error(r.error || 'no se pudo');
      } catch (err) {
        // Es de un campus en el que no está: se pregunta si añadirlo, en vez
        // de dejar un «no» sin salida (#223).
        const campusDeLaFormacion = campusDelRechazo(err);
        if (!campusDeLaFormacion) throw err;
        setOtroCampus({
          campus: campusDeLaFormacion,
          datos,
          formacion: formacionesColab?.find((x) => x.id === productId)?.nombre || 'Esa formación',
        });
        return;
      }
      setPopupColab(false);
      cargarColabs(elegido);
      cargar();
    } catch (err) {
      toast({ title: 'No se ha podido añadir', description: err instanceof Error && err.message ? err.message : 'Inténtalo de nuevo en un momento.', variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  /** «Sí, añádela a este campus»: el mismo alta, con `anadirAlCampus`. */
  async function anadirAlCampusYAsignar() {
    if (!otroCampus || !elegido) return;
    const { campus: c, datos } = otroCampus;
    const nombreCampus = c.proyecto || 'ese campus';
    setGuardando(true);
    try {
      const r = await tutoresApi.crearColaboracion({ ...datos, anadirAlCampus: true });
      if (!r.success) throw new Error(r.error || 'no se pudo');
      toast({ title: `Añadida a ${nombreCampus} y formación asignada`, description: `${elegido.nombre} ya está en ${nombreCampus}.` });
      setOtroCampus(null);
      setPopupColab(false);
      cargarColabs(elegido);
      cargar();
    } catch (err) {
      // 403 si ese campus no es de quien lo pide: el servidor dice por qué.
      toast({ title: `No se ha podido añadir a ${nombreCampus}`, description: err instanceof Error ? err.message : '', variant: 'destructive' });
      setOtroCampus(null);
    } finally { setGuardando(false); }
  }

  /** Marcar lo que ha entregado de una formacion. Se guarda al pulsar: pedir
   *  confirmacion para una casilla sobra. */
  async function marcarEntregado(
    c: Colaboracion,
    cambio: { entregoFoto?: boolean; entregoVideo?: boolean; modulosPct?: number },
  ) {
    const antes = colabs;
    setColabs((xs) => xs.map((x) => (x.id === c.id ? {
      ...x,
      entrego_foto: cambio.entregoFoto ?? x.entrego_foto,
      entrego_video: cambio.entregoVideo ?? x.entrego_video,
      modulos_pct: cambio.modulosPct ?? x.modulos_pct,
    } : x)));
    try {
      const r = await tutoresApi.editarColaboracion(c.id, cambio);
      if (!r?.success) throw new Error('no');
    } catch (err) {
      setColabs(antes);
      toast({
        title: 'No se ha podido marcar',
        description: motivoDe(err),
        variant: 'destructive',
      });
    }
  }

  /** Volver a activar una formacion desactivada, o desactivarla sin borrarla. */
  async function alternarColab(c: Colaboracion) {
    setProcesando(true);
    try {
      const r = await tutoresApi.editarColaboracion(c.id, { activa: !c.activa });
      if (!r?.success) throw new Error('no');
      toast({
        title: c.activa ? 'Formación desactivada' : 'Formación reactivada',
        description: c.activa
          ? 'Deja de generar comisión nueva. Lo ya generado se queda.'
          : 'Vuelve a generar comisión desde su fecha de inicio.',
      });
      if (elegido) { cargarColabs(elegido); cargar(); }
    } catch (err) {
      toast({
        title: 'No se ha podido cambiar',
        description: motivoDe(err),
        variant: 'destructive',
      });
    } finally { setProcesando(false); }
  }

  /** El porcentaje y las fechas, sin quitar y rehacer. */
  async function guardarEdicionColab(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editColab) return;
    const f = new FormData(e.currentTarget);
    const hasta = String(f.get('hasta') || '').trim();
    // Como en «Añadir formación» (#106): el aviso lo da el CRM, no el navegador.
    const pctEscrito = String(f.get('pct') ?? '');
    const faltan: Falta[] = [];
    if (!pctEscrito.trim()) {
      faltan.push({ title: 'Falta el porcentaje', description: 'Escríbelo en «Porcentaje»: de 0 a 100 (se admiten medios, como 7,5).', que: 'el porcentaje en «Porcentaje»' });
    } else if (porcentajeMalo(pctEscrito, 'Porcentaje')) {
      faltan.push({ ...porcentajeMalo(pctEscrito, 'Porcentaje')!, que: 'un porcentaje de 0 a 100 en «Porcentaje»' });
    }
    if (!String(f.get('desde') || '')) {
      faltan.push({ title: 'Falta la fecha', description: 'Pon en «Desde» el día que empezó con esta formación.', que: 'la fecha en «Desde»' });
    }
    // «Hasta» antes que «Desde» lo rechaza la base de datos, y lo que volvía era
    // su error en inglés (QA ronda 2, CRM#1436). Se dice aquí, antes de mandar.
    const desdeEscrito = String(f.get('desde') || '');
    if (hasta && desdeEscrito && hasta < desdeEscrito) {
      faltan.push({ title: 'Revisa las fechas', description: '«Hasta» no puede ser anterior a «Desde». Déjalo en blanco si sigue en adelante.', que: 'una fecha en «Hasta» que no sea anterior a «Desde»' });
    }
    const falta = avisoDeLoQueFalta(faltan);
    if (falta) { toast(falta); return; }
    setProcesando(true);
    try {
      const r = await tutoresApi.editarColaboracion(editColab.id, {
        pct: Number(f.get('pct')),
        desde: String(f.get('desde') || ''),
        hasta: hasta || null,
      });
      if (!r?.success) throw new Error('no');
      toast({ title: 'Formación actualizada' });
      setEditColab(null);
      if (elegido) { cargarColabs(elegido); cargar(); }
    } catch (err) {
      toast({
        title: 'No se ha podido guardar',
        // Un error de la base («violates check constraint…») no se enseña:
        // aquí lo que lo provoca es un tramo que pisa otro del mismo curso.
        description: (err instanceof Error && /relation|constraint|violates/i.test(err.message))
          ? 'Revisa las fechas: no pueden solaparse con otra del mismo curso.'
          : motivoDe(err),
        variant: 'destructive',
      });
    } finally { setProcesando(false); }
  }

  async function quitar(c: Colaboracion) {
    // Dos toques: el primero avisa, el segundo hace. Sin dialogo aparte, que
    // los dos CRM tienen componentes distintos para eso.
    if (borrando !== c.id) { setBorrando(c.id); setTimeout(() => setBorrando(null), 4000); return; }
    const r = await tutoresApi.borrarColaboracion(c.id);
    if (r.success && r.data?.desactivada) {
      toast({
        title: 'Desactivada, no borrada',
        description: `Ya generó ${r.data.comisiones} comisiones. Borrarla dejaría pagos apuntando a algo que no existe.`,
      });
    }
    setBorrando(null);
    if (elegido) { cargarColabs(elegido); cargar(); }
  }

  if (!puede) {
    return (
      <div className="px-4 py-6 text-center text-sm text-muted-foreground lg:px-6">
        Esta pantalla es para administradores y gestores de colaboraciones.
      </div>
    );
  }
  // Sin un campus arriba ya no se tapia la pantalla (#219, como en MultiCRM):
  // la lista sale con los tutores de todos sus campus —lo recorta el servidor— y
  // el alta pide el campus en el formulario.

  return (
    /* El margen de scroll de lo que señala el recorrido (#619, tanda F): que la
       barra fija de arriba no tape el principio de lo señalado. */
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Tutores"
        subtitle={cargando
          ? 'cargando…'
          // Sin la lista cargada no se sabe cuántos hay: «0 tutores» era falso
          // (QA ronda 9, CRM#1436).
          : falloLista && tutores.length === 0
            ? 'Cobran un porcentaje de lo que se cobra de sus formaciones'
          : `${tutores.length} ${tutores.length === 1 ? 'tutor' : 'tutores'} · cobran un porcentaje de lo que se cobra de sus formaciones`
            + (puedeAlta ? '' : ' · no tienes ningún campus en el que dar de alta')}
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <VerRecorrido id="tutores" listo={!cargando} />
            <Button data-recorrido="tutores-nuevo" onClick={abrirAlta} disabled={!puedeAlta}
              title={puedeAlta ? undefined : 'No tienes ningún campus en el que dar de alta'}>
              <Plus size={15} weight="bold" className="mr-1.5" /> Nuevo tutor
            </Button>
          </div>
        )}
      />

      {/* Lista y ficha de borde a borde, separadas por una línea (pasada 3). */}
      <div className="grid grid-cols-1 border-b border-border bg-card lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        <div className="overflow-hidden border-b border-border lg:border-b-0 lg:border-r">
          <div data-recorrido="tutores-buscar" className="relative border-b border-border">
            <MagnifyingGlass size={14} className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground lg:left-6" />
            <input autoComplete="off"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar tutor por nombre o correo…"
              aria-label="Buscar tutor"
              className="w-full h-10 pl-10 pr-8 bg-transparent text-sm outline-none lg:pl-12"
            />
            {busca && (
              <button type="button" onClick={() => setBusca('')} aria-label="Quitar la búsqueda"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                <X size={13} weight="bold" />
              </button>
            )}
          </div>
          <label className="flex items-center gap-2 px-4 py-2 border-b border-border text-xs text-muted-foreground cursor-pointer lg:px-6">
            <input type="checkbox" checked={verRetirados} className="accent-primary"
              onChange={(e) => { setVerRetirados(e.target.checked); setElegido(null); }} />
            Ver también los retirados
          </label>
          <div data-recorrido="tutores-lista" className="lg:max-h-[calc(100vh-268px)] lg:overflow-y-auto divide-y divide-border">
            {falloLista && (
              <div role="alert" className="px-3 py-3 text-sm space-y-2">
                <p className="text-destructive font-medium">No se ha podido cargar la lista de tutores.</p>
                <Button type="button" variant="outline" size="sm" onClick={() => cargar()}>Reintentar</Button>
              </div>
            )}
            {cargando && !falloLista && tutores.length === 0 && (
              <p className="px-3 py-6 text-sm text-muted-foreground text-center">Cargando tutores…</p>
            )}
            {!cargando && !falloLista && tutores.length === 0 && (
              <EmptyState icon={GraduationCap} title="Sin tutores todavía"
                description="Da de alta el primero para asignarle formaciones." />
            )}
            {(() => {
              const plano = (x: string) => (x || '').toLowerCase()
                .replace(/[áàä]/g, 'a').replace(/[éèë]/g, 'e').replace(/[íìï]/g, 'i')
                .replace(/[óòö]/g, 'o').replace(/[úùü]/g, 'u').replace(/ñ/g, 'n');
              const q = plano(busca.trim());
              const visibles = q
                ? tutores.filter((t) => plano(t.nombre || '').includes(q) || plano(t.email || '').includes(q))
                : tutores;
              const deAqui = visibles.filter((t) => t.es_de_este_proyecto);
              const hermanos = visibles.filter((t) => !t.es_de_este_proyecto);
              return (
                <>
                  {/* Buscar algo que no está dejaba la lista en blanco. */}
                  {q && tutores.length > 0 && visibles.length === 0 && (
                    <div className="px-3 py-4 text-sm text-muted-foreground space-y-2">
                      <p>Ningún tutor coincide con «{busca.trim()}».</p>
                      <Button type="button" variant="outline" size="sm" onClick={() => setBusca('')}>Quitar la búsqueda</Button>
                    </div>
                  )}
                  {hermanos.length > 0 && deAqui.length > 0 && (
                    <div className="px-4 py-1.5 text-xs font-medium text-muted-foreground bg-muted/40 lg:px-6">
                      De este proyecto
                    </div>
                  )}
                  {deAqui.map(fila)}
                  {hermanos.length > 0 && (
                    <div className="px-4 py-1.5 text-xs font-medium text-muted-foreground bg-muted/40 lg:px-6">
                      Otras marcas de la misma sociedad
                    </div>
                  )}
                  {hermanos.map(fila)}
                </>
              );
            })()}

          </div>
        </div>

        <div data-recorrido="tutor-ficha" className={`min-w-0 px-4 py-4 lg:px-6 ${elegido ? "" : "max-lg:hidden"}`}>
          {!elegido ? (
            <EmptyState icon={GraduationCap} title="Elige un tutor"
              description="Verás sus formaciones, con el porcentaje y desde cuándo cobra cada una." />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <div className="min-w-0">
                  <p className="font-semibold truncate">{elegido.nombre}</p>
                  <p className="text-xs text-muted-foreground truncate">
                    {elegido.email}{elegido.dni_nif ? ` · ${elegido.dni_nif}` : ''}
                  </p>
                  {/* La etiqueta de la lista dice el problema; este lleva a la
                      solución (#1392, como en el 360). */}
                  {elegido.active !== false && !elegido.iban && (
                    <button type="button" onClick={abrirDatos}
                      className="mt-1 min-h-8 text-left text-xs font-semibold text-destructive hover:underline inline-flex items-center gap-1">
                      <Bank size={12} weight="bold" />
                      Sin IBAN · poner el suyo para poder pagarle
                    </button>
                  )}
                </div>
                <div className="ml-auto flex flex-wrap items-center gap-2">
                  {elegido.active === false ? (
                    <Button variant="ghost" size="sm" disabled={procesando}
                      onClick={() => reactivar(elegido)}>
                      <ArrowsClockwise size={14} weight="bold" className="mr-1.5" /> Reactivar
                    </Button>
                  ) : (
                    <>
                      <Button variant="ghost" size="sm" onClick={abrirDatos}>
                        <PencilSimple size={14} weight="bold" className="mr-1.5" /> Editar tutor
                      </Button>
                      {/* El super admin y el admin (#246). */}
                      {puedeContrasena && (
                        <Button variant="ghost" size="sm" onClick={abrirClave}>
                          <Key size={14} weight="bold" className="mr-1.5" /> Cambiar contraseña
                        </Button>
                      )}
                      <Button variant="ghost" size="sm"
                        onClick={() => setPopupRetiro(true)}>
                        <UserMinus size={14} weight="bold" className="mr-1.5" /> Retirar
                      </Button>
                    </>
                  )}
                  <Button variant="ghost" size="sm" onClick={abrirColab}>
                    <Plus size={14} weight="bold" className="mr-1.5" /> Añadir formación
                  </Button>
                </div>
              </div>

              {/* Lo que señala «Sus formaciones» del recorrido: la tabla o, sin ninguna, el aviso. */}
              <div data-recorrido="tutor-formaciones">
              {estadoColabs === 'cargando' ? (
                <p className="py-6 text-sm text-muted-foreground text-center border-t border-border">Cargando sus formaciones…</p>
              ) : estadoColabs === 'fallo' ? (
                <div role="alert" className="py-4 text-sm space-y-2 border-t border-border">
                  <p className="text-destructive font-medium">No se han podido cargar sus formaciones.</p>
                  <Button type="button" variant="outline" size="sm" onClick={() => cargarColabs(elegido, true)}>Reintentar</Button>
                </div>
              ) : colabs.length === 0 ? (
                <EmptyState icon={Warning} title="Sin formaciones asignadas"
                  description="Mientras no tenga ninguna, no genera comisión."
                  action={<Button variant="outline" onClick={abrirColab}>Añadir la primera</Button>} />
              ) : (
                <ul role="list" aria-label={`Formaciones de ${elegido.nombre}`} className="divide-y divide-border border-t border-border">
                  {/* Una lista y no una tabla (#1392): con ocho columnas no
                      cabía a 1280 px y había que desplazarla para llegar a
                      «Editar». Cada formación en tres renglones: qué es y qué
                      se puede hacer con ella, sus condiciones, y lo entregado. */}
                  {colabs.map((c) => (
                    <li key={c.id} className="py-3 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-semibold min-w-0">{c.formacion}</span>
                        {c.rige_hoy ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-success">
                            <CheckCircle size={13} weight="fill" /> Vigente
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {c.activa ? 'Fuera de fecha' : 'Desactivada'}
                          </span>
                        )}
                        <div className="ml-auto inline-flex items-center gap-3">
                          {/* Editar el porcentaje y las fechas SIN quitar la
                              formación: quitarla borra el histórico de por qué
                              se le pagó lo que se le pagó. */}
                          <button type="button" onClick={() => setEditColab(c)}
                            className="min-h-8 text-xs font-semibold inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
                            <PencilSimple size={13} weight="bold" /> Editar
                          </button>
                          {/* Apagarla o volver a ponerla en vigor sin borrarla. */}
                          <button type="button" disabled={procesando} onClick={() => alternarColab(c)}
                            className={`min-h-8 text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50 ${
                              c.activa ? 'text-muted-foreground hover:text-foreground' : 'text-success hover:text-success-soft-foreground'
                            }`}>
                            <ArrowsClockwise size={13} weight="bold" />
                            {c.activa ? 'Desactivar' : 'Reactivar'}
                          </button>
                          <button type="button" onClick={() => quitar(c)}
                            className={`min-h-8 text-xs font-semibold inline-flex items-center gap-1 ${
                              borrando === c.id ? 'text-destructive' : 'text-muted-foreground hover:text-foreground'
                            }`}>
                            <Trash size={13} weight="bold" />
                            {borrando === c.id ? '¿Seguro?' : 'Quitar'}
                          </button>
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {c.proyecto} · <strong className="text-foreground">{Number(c.pct).toLocaleString('es-ES')} %</strong>
                        {/* Cada fecha, entera en su renglón: se partía por el guion (QA ronda 6). */}
                        {/* En dd/mm/aaaa, como el resto del CRM: salía «2026-03-01» (QA, ronda 4). */}
                        {' · '}<span className="whitespace-nowrap">desde {enCastellano(soloFecha(c.vigente_desde) || '')}</span>
                        {' · '}<span className="whitespace-nowrap">{soloFecha(c.vigente_hasta) ? `hasta ${enCastellano(soloFecha(c.vigente_hasta) || '')}` : 'en adelante'}</span>
                      </p>
                      {/* Marcas, no archivos: aquí se apunta que llegó la foto,
                          el vídeo o los módulos. Se lee igual en la fila del
                          cobro de Comisiones. */}
                      <Entregables
                        valor={c}
                        ocupado={procesando}
                        onCambiar={(cambio) => marcarEntregado(c, cambio)}
                      />
                    </li>
                  ))}
                </ul>
              )}
              </div>
              {/* Consultas de alumnos (#187): campus, empresas y matrícula. */}
              <ConsultasDelTutor key={elegido.id} tutorId={elegido.id} puedeGestionar data-recorrido="tutor-consultas" />
              {/* Sus cursos de Moodle, campus a campus, con su rol y si cuenta como tutora (#1018, gemela de CRM#1426). */}
              {can('tutores.cursos_moodle') && <CursosMoodleDelTutor key={`cursos-moodle-${elegido.id}`} tutorId={elegido.id} tutorNombre={elegido.nombre} puedeMatricular={can('tutores.matricular_moodle')} />}
              {/* La redactora en Moodle (CRM#1026): su cuenta y su rol en los cursos que redacta. Aún en pruebas. */}
              {SOLO_EN_PRUEBAS && <RedaccionEnMoodle key={`redaccion-${elegido.id}`} tutorId={elegido.id} />}
            </>
          )}
        </div>
      </div>

      {/* Alta de tutor */}
      {popupAlta && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" onClick={() => setPopupAlta(false)}>
          <form ref={refVentanaAlta} onSubmit={altaTutor} onClick={(e) => e.stopPropagation()} noValidate
            role="dialog" aria-modal="true" aria-labelledby="nuevo-tutor-titulo"
            className="bg-card border border-border rounded-lg shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">

            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-border">
              <div>
                <h2 id="nuevo-tutor-titulo" className="font-semibold text-base">Nuevo tutor</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Sus datos, su contraseña y los cursos por los que cobra.
                </p>
              </div>
              <button type="button" onClick={() => setPopupAlta(false)}
                className="text-muted-foreground hover:text-foreground shrink-0" aria-label="Cerrar">
                <X size={18} weight="bold" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
              {/* Sin un campus arriba, se elige aquí (#219). */}
              {!projectId && (
                <section className="space-y-2">
                  <Field label="Campus" required htmlFor="alta-campus"
                    hint="En el que se le da de alta. De su catálogo salen los cursos de abajo.">
                    <select id="alta-campus" value={campusAlta ?? ''}
                      onChange={(e) => elegirCampusAlta(e.target.value ? Number(e.target.value) : null)}
                      className={inputClass}>
                      <option value="">Elige el campus…</option>
                      {campus.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                    </select>
                  </Field>
                </section>
              )}

              <section className="space-y-3">
                <h3 className="text-xs font-medium text-muted-foreground">Quién es</h3>
                <FilaCampos>
                  <Field label="Nombre y apellidos" required htmlFor="alta-nombre" className="sm:col-span-2">
                    <input autoComplete="off" id="alta-nombre" name="nombre" required autoFocus className={inputClass} />
                  </Field>
                  <Field label="Correo" required htmlFor="alta-email" className="sm:col-span-2" hint="Es con lo que entra al CRM.">
                    <input autoComplete="off" id="alta-email" name="email" type="email" required className={inputClass} />
                  </Field>
                  <Field label="DNI / NIF" htmlFor="alta-dni">
                    <input autoComplete="off" id="alta-dni" name="dniNif" className={inputClass} />
                  </Field>
                  <Field label="Teléfono" htmlFor="alta-tel">
                    <input autoComplete="off" id="alta-tel" name="telefono" className={inputClass} />
                  </Field>
                  <Field label="IBAN" htmlFor="alta-iban" className="sm:col-span-2" hint="Donde se le paga. Puedes dejarlo para más adelante.">
                    <input autoComplete="off" id="alta-iban" name="iban" placeholder="ES00 0000 0000 0000 0000 0000"
                      className={`${inputClass} tabular-nums`} />
                  </Field>
                </FilaCampos>
              </section>

              <section className="space-y-2 border-t border-border pt-4">
                {/* La casilla tenía solo el título del apartado y el texto gris: se
                    veía que era la contraseña solo por el ejemplo (#106). */}
                <Field label="Contraseña" required={sinCorreos} htmlFor="alta-clave"
                  hint={sinCorreos
                    ? 'No se le manda ningún correo: entra con esta contraseña. Cópiala y pásasela tú antes de dar de alta, porque después no se puede volver a ver.'
                    : contrasena
                      ? 'Entra ya con esa contraseña. Cópiala antes de dar de alta — después no se puede volver a ver.'
                      : 'Si la dejas vacía se le manda un correo para que la ponga él. Con contraseña entra al momento.'}>
                <div className="flex gap-2">
                  <input id="alta-clave" value={contrasena} onChange={(e) => { setContrasena(e.target.value); setCopiada(false); }}
                    type="text" minLength={8} required={sinCorreos} autoComplete="new-password" placeholder="Mínimo 8 caracteres"
                    className={`${inputClass} flex-1 min-w-0`} />
                  <Button type="button" variant="outline" size="sm"
                    onClick={() => { setContrasena(generarContrasena()); setCopiada(false); }}>
                    <ArrowsClockwise size={14} weight="bold" className="mr-1.5" /> Generar
                  </Button>
                  <Button type="button" variant="outline" size="sm" disabled={!contrasena}
                    aria-label={copiada ? 'Contraseña copiada' : 'Copiar la contraseña'}
                    onClick={() => { navigator.clipboard?.writeText(contrasena); setCopiada(true); }}>
                    {copiada ? <CheckCircle size={14} weight="fill" className="text-success" /> : <Copy size={14} weight="bold" />}
                  </Button>
                </div>
                </Field>
              </section>

              {projects.length > 1 && (
                <section className="space-y-2 border-t border-border pt-4">
                  <h3 className="text-xs font-medium text-muted-foreground">
                    En qué marcas da clase
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Solo podrá cobrar de cursos de las marcas que marques aquí.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {projects.map((p) => {
                      const puesta = marcas.includes(p.id);
                      return (
                        <button key={p.id} type="button"
                          onClick={() => setMarcas((prev) => puesta ? prev.filter((x) => x !== p.id) : [...prev, p.id])}
                          className={`px-2.5 h-8 rounded-md border text-xs transition-colors ${
                            puesta
                              ? 'border-primary bg-primary/10 text-primary font-semibold'
                              : 'border-border text-muted-foreground hover:bg-muted/50'
                          }`}>
                          {p.nombre}
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}

              <section className="space-y-2 border-t border-border pt-4">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-xs font-medium text-muted-foreground">Sus cursos</h3>
                  {cursosAlta.length > 0 && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {cursosAlta.length} {cursosAlta.length === 1 ? 'curso' : 'cursos'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  Puedes añadirle todos los que dé. Cada uno con su porcentaje y desde cuándo lo lleva.
                </p>

                {/* En el móvil no caben cuatro columnas: el curso va arriba, el
                    porcentaje y la fecha debajo, y «Añadir» a lo ancho (#106). */}
                <div className="grid grid-cols-2 sm:grid-cols-[minmax(0,1fr)_6rem_9.5rem_auto] gap-2 items-end">
                  <Field label="Curso" htmlFor="alta-curso" className="col-span-2 sm:col-span-1">
                    <BuscadorCurso
                      id="alta-curso"
                      cursos={formacionesAlta}
                      placeholder={campusAlta ? 'Escribe para buscar un curso…' : 'Elige antes el campus'}
                      valor={nuevoCurso ? Number(nuevoCurso) : null}
                      onElegir={(id) => setNuevoCurso(id ? String(id) : '')}
                      excluir={cursosAlta.map((c) => c.productId)}
                    />
                  </Field>
                  <Field label="%" htmlFor="alta-curso-pct">
                    <input autoComplete="off" id="alta-curso-pct" type="number" step="0.5" min="0" max="100" value={nuevoPct}
                      onChange={(e) => setNuevoPct(e.target.value)}
                      className={`${inputClass} tabular-nums`} />
                  </Field>
                  <Field label="Lo lleva desde" htmlFor="alta-curso-desde">
                    <input id="alta-curso-desde" type="date" value={nuevaFecha} onChange={(e) => setNuevaFecha(e.target.value)}
                      className={inputClass} />
                  </Field>
                  <Button type="button" variant="outline" size="sm" disabled={!nuevoCurso}
                    onClick={anadirCursoAlAlta} className="h-9 col-span-2 sm:col-span-1">
                    <Plus size={14} weight="bold" className="mr-1" /> Añadir
                  </Button>
                </div>

                {cursosAlta.length > 0 ? (
                  <ul className="divide-y divide-border border border-border rounded-md overflow-hidden">
                    {cursosAlta.map((c) => (
                      <li key={c.productId} className="flex items-center gap-3 px-3 py-2 text-sm bg-muted/30">
                        <div className="min-w-0 flex-1">
                          <p className="truncate">{formaciones.find((fo) => fo.id === c.productId)?.nombre}</p>
                          <p className="text-xs text-muted-foreground tabular-nums">
                            Desde el {enCastellano(c.desde)}
                          </p>
                        </div>
                        <span className="tabular-nums font-semibold shrink-0">{c.pct} %</span>
                        <button type="button" aria-label="Quitar"
                          className="text-muted-foreground hover:text-destructive shrink-0"
                          onClick={() => setCursosAlta((prev) => prev.filter((x) => x.productId !== c.productId))}>
                          <Trash size={14} weight="bold" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground border border-dashed border-border rounded-md px-3 py-3 text-center">
                    {nuevoCurso
                      ? 'El curso elegido se le asigna al darle de alta, aunque no pulses «Añadir».'
                      : 'Sin cursos todavía. Mientras no tenga ninguno, no genera comisión.'}
                  </p>
                )}

                {ajustes && (
                  <p className="text-xs text-muted-foreground flex gap-1.5">
                    <Warning size={13} weight="fill" className="text-warning shrink-0 mt-0.5" />
                    <span>
                      Aunque pongas una fecha anterior, no se paga nada cobrado antes del{' '}
                      <strong className="tabular-nums">{enCastellano(String(ajustes.aplica_desde).slice(0, 10))}</strong>,
                      que es el arranque del módulo.
                    </span>
                  </p>
                )}
              </section>
            </div>

            <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-border">
              <Button type="button" variant="outline" onClick={() => setPopupAlta(false)}>Cancelar</Button>
              <Button type="submit" disabled={guardando}>
                {guardando ? 'Dando de alta…' : 'Dar de alta'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Añadir formación */}
      {popupColab && elegido && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" onClick={() => setPopupColab(false)}>
          <form ref={refVentanaColab} onSubmit={altaColaboracion} onClick={(e) => e.stopPropagation()} noValidate
            role="dialog" aria-modal="true" aria-labelledby="nueva-formacion-titulo"
            className="bg-card border border-border rounded-lg shadow-2xl w-full max-w-lg p-4 space-y-3">
            {/* max-w-lg: con max-w-md, las tres fechas no cabían y «Hasta» salía
                cortada, con el calendario encima (visto en la prueba a mano). */}
            <div className="flex items-start justify-between gap-3">
              <h2 id="nueva-formacion-titulo" className="font-semibold">Formación de {elegido.nombre}</h2>
              <button type="button" onClick={() => setPopupColab(false)} aria-label="Cerrar" className="text-muted-foreground hover:text-foreground">
                <X size={16} weight="bold" />
              </button>
            </div>

            {/* Con cientos de cursos, un desplegable no vale: hay que poder escribir.
                Las de todos los campus de quien asigna, cada una con el suyo a la
                derecha (#223). Una de un campus en el que el tutor no está se
                puede elegir: al guardar se pregunta si añadirlo a ese campus. */}
            <Field label="Curso" required htmlFor="colab-curso">
              <BuscadorCurso
                id="colab-curso"
                cursos={formacionesColab ?? []}
                valor={cursoColab}
                onElegir={setCursoColab}
                excluir={colabs.map((c) => c.product_id)}
                placeholder={formacionesColab ? 'Escribe para buscar un curso o un campus…' : 'Cargando las formaciones…'}
                autoFocus
              />
            </Field>
            <input type="hidden" name="productId" value={cursoColab ?? ''} />
            {elegido.marcas && (
              <p className="text-xs text-muted-foreground">
                Está en: {elegido.marcas}. Si eliges una de otro campus, te preguntaremos si añadirlo.
              </p>
            )}

            <FilaCampos columnas={3}>
              <Field label="Porcentaje" required htmlFor="colab-pct">
                <input autoComplete="off" id="colab-pct" name="pct" type="number" step="0.5" min="0" max="100" defaultValue="10" required
                  className={inputClass} />
              </Field>
              <Field label="Desde" required htmlFor="colab-desde">
                <input id="colab-desde" name="desde" type="date" defaultValue={hoy()} required className={inputClass} />
              </Field>
              <Field label="Hasta" htmlFor="colab-hasta">
                <input id="colab-hasta" name="hasta" type="date" className={inputClass} />
              </Field>
            </FilaCampos>

            <p className="text-xs text-muted-foreground flex gap-1.5">
              <Warning size={14} weight="fill" className="text-warning shrink-0 mt-0.5" />
              <span>
                <strong>Desde</strong> es el día que empezó con esta formación, no el de hoy si ya llevaba
                tiempo. Cobra los pagos a partir de esa fecha — y nunca antes del arranque general del módulo.
              </span>
            </p>

            <Button type="submit" disabled={guardando} className="w-full">
              {guardando ? 'Guardando…' : 'Añadir'}
            </Button>
          </form>
        </div>
      )}

      {/* La formación es de un campus en el que no está (#223). */}
      <ConfirmDialog
        open={!!otroCampus && !!elegido}
        title={`Esta tutora no está en ${otroCampus?.campus.proyecto || 'ese campus'}`}
        message={otroCampus && elegido ? (
          <>
            «{otroCampus.formacion}» es de <strong>{otroCampus.campus.proyecto || 'otro campus'}</strong>. ¿Quieres añadirla a
            este campus? {elegido.nombre} queda en {otroCampus.campus.proyecto || 'ese campus'} con esta formación asignada: las
            dos cosas a la vez.
          </>
        ) : null}
        confirmLabel={`Añadir a ${otroCampus?.campus.proyecto || 'ese campus'}`}
        loading={guardando}
        onConfirm={anadirAlCampusYAsignar}
        onCancel={() => setOtroCampus(null)}
      />

      {/* Editar los datos del tutor.
          Se abre con lo que ya tiene relleno, a proposito: `guardarPerfil`
          escribe `iban || null`, asi que un formulario en blanco le borraria el
          telefono y el DNI a quien ya los tenia. */}
      {popupDatos && elegido && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => setPopupDatos(false)}>
          <form ref={refVentanaDatos} noValidate onSubmit={(e) => { e.preventDefault(); guardarDatos(); }}
            role="dialog" aria-modal="true" aria-labelledby="editar-tutor-titulo"
            className="bg-card border border-border rounded-lg shadow-2xl w-full max-w-md max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}>
            {/* Cabecera, cuerpo y pie como en el 360 (#1392): el nombre debajo
                del título y Cancelar junto a Guardar. */}
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-border">
              <div className="min-w-0">
                <h2 id="editar-tutor-titulo" className="font-semibold text-base">Editar tutor</h2>
                <p className="text-xs text-muted-foreground mt-0.5 truncate">{elegido.nombre}</p>
              </div>
              <button type="button" onClick={() => setPopupDatos(false)} aria-label="Cerrar"
                className="text-muted-foreground hover:text-foreground">
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto min-h-0 px-5 py-4 space-y-3">
            {!elegido.iban && (
              <p className="text-xs text-destructive flex items-start gap-1.5">
                <Warning size={14} weight="fill" className="shrink-0 mt-0.5" aria-hidden="true" />
                <span>Sin IBAN no se le puede pagar la comisión, aunque ya la haya generado.</span>
              </p>
            )}

            <Field label="Nombre y apellidos" required htmlFor="datos-nombre">
              <input autoComplete="off" data-autofocus id="datos-nombre" value={datos.nombre}
                onChange={(e) => setDatos({ ...datos, nombre: e.target.value })}
                className={inputClass} />
            </Field>

            {/* El correo es la CREDENCIAL, no un dato de contacto: al cambiarlo,
                con el viejo ya no se entra. De ahi la casilla de reenviar. */}
            <Field label="Correo" disabled={!puedeCambiarCorreo} htmlFor="datos-email"
              hint={puedeCambiarCorreo ? 'Es con lo que entra al CRM.' : 'Solo quien tiene el permiso «Correo de un tutor» puede cambiarlo.'}>
              <input autoComplete="off" id="datos-email" type="email" value={datos.email}
                onChange={(e) => setDatos({ ...datos, email: e.target.value })}
                readOnly={!puedeCambiarCorreo} disabled={!puedeCambiarCorreo}
                className={`${inputClass} ${puedeCambiarCorreo ? '' : 'opacity-60 cursor-not-allowed'}`} />
            </Field>

            {puedeCambiarCorreo && datos.email.trim().toLowerCase() !== (elegido.email || '').toLowerCase() && (
              <div className="rounded-md border border-warning/30 bg-warning-soft px-3 py-2 space-y-2">
                <p className="text-xs text-warning-soft-foreground">
                  El correo es con lo que entra al CRM. Al cambiarlo se cierran sus
                  sesiones y con el anterior ya no podrá entrar.
                </p>
                {sinCorreos ? (
                  <p className="text-xs text-warning-soft-foreground">
                    No se le manda ningún correo: después de cambiarlo, ponle una contraseña
                    nueva desde «Cambiar contraseña» y pásasela tú.
                  </p>
                ) : (
                  <label className="flex items-start gap-2 text-xs text-warning-soft-foreground">
                    <input type="checkbox" checked={datos.reenviar} className="mt-0.5"
                      onChange={(e) => setDatos({ ...datos, reenviar: e.target.checked })} />
                    <span>
                      Mandarle el enlace para poner contraseña a la dirección nueva.
                      Sin esto se queda sin poder entrar.
                    </span>
                  </label>
                )}
              </div>
            )}

            <FilaCampos>
              <Field label="DNI / NIF" htmlFor="datos-dni">
                <input autoComplete="off" id="datos-dni" value={datos.dniNif}
                  onChange={(e) => setDatos({ ...datos, dniNif: e.target.value })}
                  className={inputClass} />
              </Field>
              <Field label="Teléfono" htmlFor="datos-tel">
                <input autoComplete="off" id="datos-tel" value={datos.telefono}
                  onChange={(e) => setDatos({ ...datos, telefono: e.target.value })}
                  className={inputClass} />
              </Field>
            </FilaCampos>

            <Field label="IBAN" htmlFor="datos-iban" hint="Se guarda sin espacios. Vaciar un campo lo borra; el resto no se toca.">
              <input autoComplete="off" id="datos-iban" value={datos.iban}
                onChange={(e) => setDatos({ ...datos, iban: e.target.value })}
                placeholder="ES00 0000 0000 0000 0000 0000"
                className={`${inputClass} font-mono tracking-wide`} />
            </Field>

            {/* El banco, suelto y no deducido del IBAN: hay tutores fuera de
                Europa, y ahi el numero de cuenta no lleva codigo de entidad. */}
            <Field label="Banco" htmlFor="datos-banco">
              <input autoComplete="off" id="datos-banco" value={datos.banco}
                onChange={(e) => setDatos({ ...datos, banco: e.target.value })}
                placeholder="BBVA, Santander, Galicia…"
                className={inputClass} />
            </Field>

            <CampoCobraDesde
              colabs={colabs}
              valor={cobraDesde}
              onCambio={(v) => { setCobraDesde(v); setCobraDesdeTocado(true); }}
              aplicaDesde={ajustes?.aplica_desde}
            />

            </div>

            <div className="flex justify-end gap-2 px-5 py-4 border-t border-border">
              <Button type="button" variant="outline" onClick={() => setPopupDatos(false)}>Cancelar</Button>
              <Button type="submit" disabled={procesando}>
                {procesando ? 'Guardando…' : 'Guardar'}
              </Button>
            </div>
          </form>
        </div>
      )}

      {/* Editar una formación ya asignada: el porcentaje y las fechas.
          Sin esto, cambiar un 10 % obligaba a quitarla y volver a ponerla, y
          quitarla borra el rastro de por qué se le pagó lo que se le pagó.
          En ventana y no en la fila (#1392): así el nombre del curso no se
          pierde de vista mientras se escribe. */}
      {editColab && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" onClick={() => setEditColab(null)}>
          {/* Con alto máximo y el cuerpo desplazable (QA ronda 1, CRM#1436). */}
          <form ref={refVentanaFormacion} onSubmit={guardarEdicionColab} onClick={(e) => e.stopPropagation()} noValidate
            role="dialog" aria-modal="true" aria-labelledby="editar-formacion-titulo"
            className="bg-card border border-border rounded-lg shadow-2xl w-full max-w-md max-h-[90vh] flex flex-col">
            <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-border">
              <div className="min-w-0">
                <h2 id="editar-formacion-titulo" className="font-semibold text-base">Editar formación</h2>
                <p className="text-xs text-muted-foreground mt-0.5 truncate">{editColab.formacion}</p>
              </div>
              <button type="button" onClick={() => setEditColab(null)} aria-label="Cerrar"
                className="text-muted-foreground hover:text-foreground">
                <X size={18} />
              </button>
            </div>

            <div className="px-5 py-4 space-y-3 overflow-y-auto min-h-0">
              <FilaCampos columnas={3}>
                <Field label="Porcentaje" required htmlFor="editcolab-pct">
                  <input autoComplete="off" data-autofocus id="editcolab-pct" name="pct" type="number" step="0.5" min="0" max="100" required
                    defaultValue={Number(editColab.pct)}
                    className={`${inputClass} tabular-nums`} />
                </Field>
                <Field label="Desde" required htmlFor="editcolab-desde">
                  <input id="editcolab-desde" name="desde" type="date" required
                    defaultValue={String(editColab.vigente_desde).slice(0, 10)}
                    className={inputClass} />
                </Field>
                <Field label="Hasta" htmlFor="editcolab-hasta">
                  <input id="editcolab-hasta" name="hasta" type="date"
                    defaultValue={editColab.vigente_hasta ? String(editColab.vigente_hasta).slice(0, 10) : ''}
                    className={inputClass} />
                </Field>
              </FilaCampos>

              <p className="text-xs text-muted-foreground">
                Dejar «hasta» en blanco es <strong>en adelante</strong>. Cambiar el porcentaje no rehace
                las comisiones ya calculadas: solo manda de aquí en adelante.
              </p>

              {!editColab.activa && (
                <p className="text-xs text-warning-soft-foreground">
                  Está desactivada, así que no genera comisión aunque cambies las fechas. Reactívala desde su fila.
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 px-5 py-4 border-t border-border">
              <Button type="button" variant="outline" onClick={() => setEditColab(null)}>Cancelar</Button>
              <Button type="submit" disabled={procesando}>{procesando ? 'Guardando…' : 'Guardar'}</Button>
            </div>
          </form>
        </div>
      )}

      {popupClave && elegido && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => setPopupClave(false)}>
          <div ref={refVentanaClave} role="dialog" aria-modal="true" aria-labelledby="clave-tutor-titulo"
            className="bg-card border border-border rounded-lg w-full max-w-sm p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-2">
              <h3 id="clave-tutor-titulo" className="font-semibold">Nueva contraseña</h3>
              <button type="button" onClick={() => setPopupClave(false)} aria-label="Cerrar"
                className="text-muted-foreground hover:text-foreground">
                <X size={16} weight="bold" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Para <strong>{elegido.nombre}</strong>. Cópiala y pásasela: no se le manda ningún correo.
            </p>
            <Field label="Nueva contraseña" htmlFor="clave-nueva">
            <div className="flex gap-1.5">
              <input id="clave-nueva" value={claveNueva} onChange={(e) => { setClaveNueva(e.target.value); setClaveCopiada(false); }}
                autoComplete="new-password"
                className={`${inputClass} flex-1 font-mono min-w-0`} />
              <Button type="button" variant="outline" size="sm" aria-label="Generar otra"
                onClick={() => { const c = generarContrasena(); setClaveNueva(c); setClaveRepetida(c); setClaveCopiada(false); }}>
                <ArrowsClockwise size={14} weight="bold" />
              </Button>
              <Button type="button" variant="outline" size="sm" aria-label="Copiar"
                onClick={() => { navigator.clipboard?.writeText(claveNueva); setClaveCopiada(true); }}>
                {claveCopiada ? <CheckCircle size={14} weight="fill" className="text-success" /> : <Copy size={14} weight="bold" />}
              </Button>
            </div>
            </Field>
            {/* Repetida, como en «Establece tu contraseña» (#248). La generada ya la rellena. */}
            <Field label="Repite la contraseña" htmlFor="clave-repetida">
              <input id="clave-repetida" value={claveRepetida} onChange={(e) => setClaveRepetida(e.target.value)}
                autoComplete="new-password"
                className={`${inputClass} font-mono`} />
            </Field>
            {problemaDeContrasena(claveNueva, claveRepetida) && (
              <p className="text-xs text-warning">
                {problemaDeContrasena(claveNueva, claveRepetida)}
              </p>
            )}
            <Button className="w-full" disabled={procesando || Boolean(problemaDeContrasena(claveNueva, claveRepetida))} onClick={guardarClave}>
              {procesando ? 'Cambiando…' : 'Cambiar la contraseña'}
            </Button>
          </div>
        </div>
      )}

      {quitarMoodleDe && (
        <QuitarCursosMoodle tutorId={quitarMoodleDe.id} tutorNombre={quitarMoodleDe.nombre} onClose={() => setQuitarMoodleDe(null)} />
      )}

      {popupRetiro && elegido && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => setPopupRetiro(false)}>
          <div ref={refVentanaRetiro} role="dialog" aria-modal="true" aria-labelledby="retirar-tutor-titulo"
            className="bg-card border border-border rounded-lg w-full max-w-sm p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-2">
              <h3 id="retirar-tutor-titulo" className="font-semibold">Retirar a {elegido.nombre}</h3>
              <button type="button" onClick={() => setPopupRetiro(false)} aria-label="Cerrar"
                className="text-muted-foreground hover:text-foreground">
                <X size={16} weight="bold" />
              </button>
            </div>
            {/* Se dice lo que pasa de verdad. «Retirar» suena a borrar, y no lo
                es: lo que se borrase dejaria sus comisiones sin dueño. */}
            <ul className="text-xs text-muted-foreground space-y-1.5 list-disc pl-4">
              <li>Deja de poder entrar en el CRM.</li>
              <li>Sus {elegido.formaciones} {elegido.formaciones === 1 ? 'curso se cierra' : 'cursos se cierran'} con la fecha de hoy, así que no genera más comisión.</li>
              <li><strong>Lo que ya devengó se queda</strong>: si le debes algo, sigue debiéndoselo y te lo diremos al retirarlo.</li>
              <li>Se puede deshacer desde «ver también los retirados».</li>
              {can('tutores.matricular_moodle') && (
                <li>Después podrás quitarle los cursos en Moodle, con vista previa: solo la matrícula de profesor, nunca su cuenta.</li>
              )}
            </ul>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={() => setPopupRetiro(false)}>Cancelar</Button>
              <Button variant="destructive" className="flex-1" disabled={procesando} onClick={retirar}>
                {procesando ? 'Retirando…' : 'Retirar'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </Pantalla>
  );
}
