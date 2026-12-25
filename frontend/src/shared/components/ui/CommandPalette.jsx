import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  MagnifyingGlass, SquaresFour, Users, Package, Receipt, Kanban, UserGear,
  Power, Plus, ChalkboardTeacher, ArrowRight, Lightning, LinkSimple, ChatCircle, NoteBlank, Invoice, Certificate, GraduationCap,
} from '@phosphor-icons/react';
import { useAuth } from '@/contexts/AuthContext';
import { useProjectContext } from '@/contexts/ProjectContext';
import { crearCan } from '@/shared/hooks/usePermission';
import { useIdsDelAmbito } from '@/shared/hooks/useAmbito';
import {
  NAV_SECTIONS,
  construirNavSections,
  entradasDeSeccion,
  canSeeItem,
  esSoloColaboraciones,
} from '@/shared/components/layout/Sidebar';
import { isBetaAllowed } from '@/shared/config/betaConfig';
import { CERTIFEX_PANEL_AL_COMPILAR as CERTIFEX_PANEL, useCertifexPanel } from '@/shared/lib/certifexPanel';
import { rolesDe } from '@/shared/lib/roles';
import client from '@/shared/api/client';
import { abrirChatCrm } from '@/shared/lib/abrirChatCrm';
import Iniciales from '@/shared/components/ui/Iniciales';
import { useLinksPagoEncendidos } from '@/shared/lib/linksPago';
import { STATUS_LABELS, STATUS_STYLES } from '@/shared/components/ui/StatusBadge';

/*
  El buscador (Ctrl K). Gemela de CRM#591 (ISEIE #335), el que hizo Hugo en
  MultiCRM, llevado aquí:

  - Las páginas salen del MENÚ, con su mismo filtro de permisos. Antes era una
    lista fija (`ITEMS`) filtrada por el nombre del rol: no salían Facturas de
    colaboradores, Diplomas, WhatsApp, Mi tablero… y una gestora veía
    Contabilidad o Nóminas.
  - Personas, productos, ventas por número, facturas, tareas y usuarios del
    equipo, cada tipo SOLO con su permiso efectivo (/auth/me). El ámbito (sus
    campus; si es gestora, solo lo suyo) lo pone la ruta del servidor.
  - Tutores, facturas de colaboradores, diplomas y cursos de Moodle (CRM#591,
    21783e99), igual que en MultiCRM y con las rutas de este CRM.
  - Sin acentos y el teléfono por cifras: lo hace el servidor (migración 248).

  `includeConverted` no se puede quitar: sin él, /leads añade «status <>
  convertido» y la búsqueda esconde justo a quien ya compró —a quien más se
  busca, para cobrar o facturar—. Es el fallo que Diego encontró el 14/09.
*/

export function sinAcentos(str) {
  return String(str || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Las páginas que encuentra alguien: exactamente las de su menú. */
export function paginasDelBuscador({ user, can, navSections = NAV_SECTIONS }) {
  const soloColab = esSoloColaboraciones(user);
  const roles = rolesDe(user).length ? rolesDe(user) : ['gestor'];
  const abre = (it) => it.to && !it.href && !it.comingSoon && isBetaAllowed(it.to);
  const list = [];
  const seen = new Set();
  const meter = (it, grupo, iconoPadre) => {
    if (!abre(it) || seen.has(it.to)) return;
    seen.add(it.to);
    list.push({ label: it.label, grupo, to: it.to, icon: it.icon || iconoPadre || SquaresFour });
  };
  for (const section of navSections) {
    for (const item of entradasDeSeccion(section, { user, can, soloColab })) {
      if (Array.isArray(item.children)) {
        item.children
          .filter((c) => canSeeItem(c, roles, soloColab, user, can))
          .forEach((c) => meter(c, item.label, item.icon));
      } else {
        meter(item, section.label);
      }
    }
  }
  return list;
}

/**
 * Qué tipos de resultado busca alguien: los permisos que protegen su pantalla,
 * los efectivos (con sus excepciones). Sin excepciones por rol: el tutor solo
 * tiene lo suyo en el catálogo (Diego, 03/11, CRM#591), así que tampoco lo busca.
 */
export function queBusca({ can, certifexPanel = CERTIFEX_PANEL }) {
  const tiene = (p) => typeof can === 'function' && can(p) === true;
  const personas = tiene('leads.view');
  const productos = tiene('products.view');
  return {
    personas,
    clientes: personas && tiene('clients.view'),
    productos,
    crearProspecto: personas && tiene('leads.create'),
    crearProducto: productos && tiene('products.create'),
    ventas: tiene('conversions.view'),
    facturas: tiene('facturas.view'),
    tareas: tiene('tasks.view_own') || tiene('tasks.view_all'),
    usuarios: tiene('users.view'),
    // Tutores: quien gestiona colaboraciones (sin DNI ni IBAN: eso, en su ficha).
    tutores: tiene('tutores.gestionar'),
    facturasColaborador: tiene('facturas_colaborador.ver_todas'),
    // Diplomas: con la pantalla encendida (como el menú) y su permiso.
    diplomas: certifexPanel && (tiene('diplomas.view') || tiene('diplomas.emit')),
    cursosMoodle: tiene('moodle.view'),
  };
}

/** A dónde lleva cada resultado. Rutas de App.jsx (lo comprueba la prueba). */
export const destinoDePersona = (l) => (l.status === 'convertido' ? `/clients/${l.id}` : `/leads/${l.id}`);
export const destinoDeProducto = (p) => `/products/${p.id}`;
export const destinoDeVenta = (v) => `/ventas/${v.id}`;
// Una factura no tiene ficha propia: se abre la venta de la que cuelga, o la lista.
export const destinoDeFactura = (f) => (f.conversion_id ? `/ventas/${f.conversion_id}` : '/accounting/facturas');
export const destinoDeTarea = (t) => `/tareas?id=${t.id}`;
// La lista de usuarios de Configuración no tiene buscador: se abre la pestaña.
export const destinoDeUsuario = () => '/configuracion';
// Tampoco un tutor: la lista de Tutores, filtrada por su nombre.
export const destinoDeTutor = (t) => `/tutores?buscar=${encodeURIComponent(t.nombre || t.email || '')}`;
// La factura de un colaborador: el Historial, con su colaborador y su mes.
export const destinoDeFacturaColaborador = (f) => `/accounting/facturas-colaboradores?vista=historial&colaborador=${f.colaborador_id}${f.periodo ? `&periodo=${f.periodo}` : ''}`;
// Un diploma: Emitidos (clave `enviados`) o Revocados, filtrado por el alumno.
// #351: un número revertido (anulado) no está en Emitidos. Si hoy vale otro número para esa
// matrícula (`vigente`), lleva a ese en Emitidos. Si no, a Revertidos, con el número anulado, y
// ahí dice en cuál de estos casos está:
//  · curso cerrado (se revocó un diploma de ese curso): no se vuelve a emitir;
//  · se volvió a emitir, y ese también se revirtió;
//  · todavía no se volvió a emitir: su matrícula está en «Aprobados sin diploma».
// Un Certifex anterior no manda `vigente`: entonces vale `sustituidaPor`.
const vigenteDe = (d) => (d.anulacion && 'vigente' in d.anulacion ? d.anulacion.vigente : d.anulacion?.sustituidaPor) || null;
export const destinoDeDiploma = (d) => {
  if (d.anulada) {
    const v = vigenteDe(d);
    return v
      ? `/matriculas/diplomas?pestana=enviados&buscar=${encodeURIComponent(v)}`
      : `/matriculas/diplomas?pestana=revertidos&buscar=${encodeURIComponent(d.nexpediente || d.alumno || '')}`;
  }
  return `/matriculas/diplomas?pestana=${d.revocada ? 'revocados' : 'enviados'}&buscar=${encodeURIComponent(d.alumno || d.nexpediente || '')}`;
};
// Lo que dice la fila de un diploma anulado: si hoy vale otro número, cuál.
export const rotuloAnulado = (d) => (d.anulacion?.cursoCerrado
  ? 'Anulado (revertido) · se revocó un diploma de ese curso: curso cerrado'
  : vigenteDe(d) ? `Anulado (revertido) · hoy vale ${vigenteDe(d)}` : 'Anulado (revertido)');
// Un curso de Moodle: la pantalla de su campus, con su nombre en el buscador y todos los estados.
export const destinoDeCursoMoodle = (c, campus) => `/conexion/moodle/${campus}?estado=todos&q=${encodeURIComponent(c.nombre || '')}`;

/** «1234» o «#1234»: el número de una venta. */
export const numeroDeVenta = (q) => (/^#?\d{1,9}$/.test(q.trim()) ? q.trim().replace('#', '') : null);
/** «F-2026/0641» se guarda como «2026/0641»: se quita la «F-» de delante. */
export const terminoDeFactura = (q) => q.trim().replace(/^f\s*-?\s*(?=\d)/i, '');
/** Letras a partir de las que se pregunta al servidor. */
export const MIN_SERVIDOR = 2;
/**
 * Diplomas y cursos de Moodle se preguntan EN VIVO a Certifex y a cada Moodle:
 * desde tres letras, y por su lado, sin hacer esperar al resto de resultados.
 */
export const MIN_REMOTO = 3;

/** «2026-10» → «Octubre 2026», como lo dice la pantalla de facturas de colaboradores. */
export function nombreDelMes(periodo) {
  if (!/^\d{4}-\d{2}$/.test(periodo || '')) return periodo || '';
  const s = new Date(Number(periodo.slice(0, 4)), Number(periodo.slice(5, 7)) - 1, 1)
    .toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }).replace(' de ', ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const VACIO = {
  personas: [], productos: [], ventas: [], facturas: [], tareas: [], usuarios: [],
  tutores: [], facturasColaborador: [], diplomas: [], cursosMoodle: [],
};


export default function CommandPalette() {
  const { user, logout, permissions } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  // La misma `can` por usuario y mapa de permisos: una nueva en cada render
  // relanzaba la búsqueda en bucle (lo vio Hugo en MultiCRM: 75 peticiones).
  const can = useMemo(() => crearCan(user, permissions), [user, permissions]);
  const { activeProject } = useProjectContext() || {};
  const idsDelAmbito = useIdsDelAmbito();
  const certifexPanel = useCertifexPanel();
  const pages = useMemo(() => paginasDelBuscador({ user, can, navSections: construirNavSections(certifexPanel) }), [user, can, certifexPanel]);
  const busca = useMemo(() => queBusca({ can, certifexPanel }), [can, certifexPanel]);
  const linksEncendidos = useLinksPagoEncendidos();
  const [res, setRes] = useState(VACIO);
  const [buscando, setBuscando] = useState(false);
  const catalogos = useRef(new Map());
  const ultima = useRef(0);

  // Atajo global Ctrl+K / Cmd+K
  useEffect(() => {
    function onKey(e) {
      const isCmdK = (e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey);
      if (isCmdK) {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    if (open) {
      setQ('');
      setActiveIdx(0);
      setRes(VACIO);
      catalogos.current = new Map();
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  const search = useCallback(async (texto) => {
    const turno = ++ultima.current;
    const vigente = () => turno === ultima.current;
    const vaciar = () => { setRes(VACIO); setBuscando(false); };
    if (!texto || (texto.length < MIN_SERVIDOR && !numeroDeVenta(texto))) return vaciar();

    // Un campus, o los del ámbito: el servidor exige projectId o projectIds y
    // los recorta a los de la persona.
    const unCampus = activeProject?.id && activeProject.id > 0;
    const campus = unCampus ? [activeProject.id] : idsDelAmbito;
    const b = texto.length < MIN_SERVIDOR ? { ventas: busca.ventas } : busca;
    if (!campus.length || !Object.values(b).some(Boolean)) return vaciar();
    const ambito = unCampus ? `projectId=${activeProject.id}` : `projectIds=${campus.join(',')}`;
    const pedir = (url) => client.get(url).catch(() => ({ success: false }));
    const lista = (r, campo) => {
      const l = r?.success ? (campo ? r.data?.[campo] : r.data) : null;
      return Array.isArray(l) ? l.slice(0, 5) : [];
    };
    const t = encodeURIComponent(texto);
    const numero = numeroDeVenta(texto);
    const catalogoDe = (pid) => {
      if (!catalogos.current.has(pid)) {
        catalogos.current.set(pid, client.get(`/products?projectId=${pid}`)
          .then((r) => (r.success && Array.isArray(r.data) ? r.data : []))
          .catch(() => []));
      }
      return catalogos.current.get(pid);
    };

    // Usuarios y tutores: acotados al campus de arriba si hay uno; si no, sin
    // acotar (al superadmin le saldría solo quien tiene campus).
    const ambitoUsuarios = unCampus ? `&projectIds=${activeProject.id}` : '';

    setBuscando(true);
    try {
      // Lo remoto (Certifex y Moodle) sale a la vez pero no se espera: llega cuando llega.
      const remoto = texto.length >= MIN_REMOTO && (b.diplomas || (b.cursosMoodle && unCampus));
      // Lo que traiga lo remoto de ESTA búsqueda: si llega antes que lo demás, lo
      // recoge el resto al pintar; si llega después, se pinta solo.
      let remotoLlegado = null;
      let principalPintado = false;
      if (remoto) {
        Promise.all([
          b.diplomas ? pedir(`/certifex/diplomas?estado=todos&q=${t}&tam=5`) : null,
          b.cursosMoodle && unCampus
            ? pedir(`/moodle/cursos?proyecto_id=${activeProject.id}&estado=todos&texto=${t}&limite=5&con_alumnos=0`)
            : null,
        ]).then(([diplomasRes, moodleRes]) => {
          if (!vigente()) return;
          remotoLlegado = {
            diplomas: lista(diplomasRes, 'filas'),
            cursosMoodle: lista(moodleRes, 'cursos').map((c) => ({ ...c, campus: activeProject.id })),
          };
          if (principalPintado) setRes((antes) => ({ ...antes, ...remotoLlegado }));
        });
      }
      const [personas, catalogo, venta, facturas, tareas, usuarios, tutores, facturasCol] = await Promise.all([
        b.personas ? pedir(`/leads?${ambito}&search=${t}&limit=5${b.clientes ? '&includeConverted=1' : ''}`) : null,
        b.productos
          ? Promise.all(campus.map(catalogoDe)).then((ls) => { const vistos = new Set(); return ls.flat().filter((p) => !vistos.has(p.id) && vistos.add(p.id)); })
          : [],
        b.ventas && numero ? pedir(`/conversions/${numero}`) : null,
        // `GET /invoices` entiende un campus cada vez: facturas, solo con un campus arriba.
        b.facturas && unCampus ? pedir(`/invoices?projectId=${activeProject.id}&search=${encodeURIComponent(terminoDeFactura(texto))}&limit=5`) : null,
        b.tareas ? pedir(`/tasks?search=${t}`) : null,
        b.usuarios ? pedir(`/users/buscar?q=${t}${ambitoUsuarios}`) : null,
        b.tutores ? pedir(`/tutores/buscar?q=${t}${ambitoUsuarios}`) : null,
        // Las de sus campus: lo recorta el servidor.
        b.facturasColaborador ? pedir(`/facturas-colaborador/facturas?vista=historial&q=${t}`) : null,
      ]);
      if (!vigente()) return;
      const normQ = sinAcentos(texto);
      setRes({
        personas: lista(personas),
        productos: catalogo.filter((p) => sinAcentos(p.nombre).includes(normQ) || sinAcentos(p.codigo || p.sku).includes(normQ)).slice(0, 5),
        ventas: venta?.success && venta.data?.id ? [venta.data] : [],
        facturas: lista(facturas),
        tareas: lista(tareas),
        usuarios: lista(usuarios),
        tutores: lista(tutores),
        facturasColaborador: lista(facturasCol, 'facturas'),
        // Lo remoto, si ya llegó; si no, vacío hasta que llegue (nunca lo de la búsqueda anterior).
        diplomas: remotoLlegado?.diplomas ?? [],
        cursosMoodle: remotoLlegado?.cursosMoodle ?? [],
      });
      principalPintado = true;
    } catch {
      if (vigente()) vaciar();
    } finally {
      if (vigente()) setBuscando(false);
    }
  }, [activeProject?.id, idsDelAmbito, busca]);

  useEffect(() => {
    if (!open) return undefined;
    const texto = q.trim();
    if (texto.length >= MIN_SERVIDOR || numeroDeVenta(texto)) setBuscando(true);
    const timer = setTimeout(() => search(texto), 250);
    return () => clearTimeout(timer);
  }, [open, q, search]);

  const filtered = useMemo(() => {
    const acciones = [
      busca.crearProspecto && pages.some((p) => p.to === '/leads')
        && { id: '__new-lead', label: 'Crear nuevo prospecto', icon: Plus, group: 'Acciones', to: '/leads?new=1' },
      busca.crearProducto && pages.some((p) => p.to === '/products')
        && { id: '__new-product', label: 'Crear nuevo producto', icon: Plus, group: 'Acciones', to: '/products' },
      { id: '__logout', label: 'Cerrar sesión', icon: Power, group: 'Acciones', action: 'logout' },
    ].filter(Boolean);
    const paginas = pages.map((p, i) => ({ id: `pag-${i}`, label: p.label, sublabel: p.grupo, to: p.to, icon: p.icon, group: 'Ir a' }));
    const texto = q.trim();
    if (!texto) return paginas.slice(0, 8).concat(acciones);
    const needle = sinAcentos(texto);
    const casa = (it) => sinAcentos(`${it.label} ${it.sublabel || ''}`).includes(needle);
    const euros = (n) => (n != null && n !== '' ? `${Number(n).toLocaleString('es-ES', { maximumFractionDigits: 2 })} €` : '');
    // Lo que se hace con la primera persona encontrada, sin abrir antes su ficha (gemela de
    // CRM#1441): cobrarle, escribirle o apuntarle una nota. Cada una, con el permiso de la ficha.
    const primera = res.personas[0];
    const conPersona = primera ? [
      can('links_pago.crear') && linksEncendidos && { id: 'persona-cobrar', label: `Enviar link de pago a ${primera.nombre}`, icon: LinkSimple, group: 'Acciones', to: `/leads/${primera.id}?accion=cobrar` },
      primera.telefono && {
        id: 'persona-whatsapp', label: `Escribir por WhatsApp a ${primera.nombre}`, icon: ChatCircle, group: 'Acciones',
        run: () => { abrirChatCrm({ leadId: primera.id, telefono: primera.telefono }).then((d) => navigate(d || `/leads/${primera.id}`)); },
      },
      { id: 'persona-nota', label: `Añadir nota a ${primera.nombre}`, icon: NoteBlank, group: 'Acciones', to: `/leads/${primera.id}?accion=nota` },
    ].filter(Boolean) : [];
    // Las personas van DELANTE: quien escribe un nombre o un correo busca a
    // alguien, no una pantalla.
    return [
      ...res.personas.map((l) => ({
        id: `lead-${l.id}`, label: l.nombre || `#${l.id}`, icon: Users, group: 'Personas', to: destinoDePersona(l),
        // Se dice si ya compró: un cliente y un prospecto vivo no son lo mismo. El correo o el
        // teléfono, al lado: dos «Maria Garcia» son indistinguibles sin esto.
        sublabel: `${l.status === 'convertido' ? 'Cliente' : 'Prospecto'} · ${l.email || l.telefono || `#${l.id}`}`,
        estado: l.status || null, persona: true,
      })),
      ...conPersona,
      ...res.productos.map((p) => ({ id: `prod-${p.id}`, label: p.nombre, sublabel: p.codigo || '', icon: Package, group: 'Productos', to: destinoDeProducto(p) })),
      ...res.ventas.map((v) => ({
        id: `venta-${v.id}`, label: `Venta ${v.id}`, icon: Receipt, group: 'Ventas', to: destinoDeVenta(v),
        sublabel: [v.lead_nombre, v.producto_contratado, euros(v.importe_total)].filter(Boolean).join(' · '),
      })),
      ...res.facturas.map((f) => ({
        id: `fact-${f.id}`, label: `${f.tipo === 'proforma' ? 'Proforma' : 'Factura'} ${f.codigo || f.numero}`, icon: Receipt, group: 'Facturas', to: destinoDeFactura(f),
        sublabel: [f.cliente_nombre, euros(f.total)].filter(Boolean).join(' · '),
      })),
      ...res.tareas.map((tk) => ({ id: `tarea-${tk.id}`, label: tk.title, icon: Kanban, group: 'Tareas', to: destinoDeTarea(tk) })),
      ...res.usuarios.map((u) => ({
        id: `user-${u.id}`, label: u.nombre, icon: UserGear, group: 'Usuarios', to: destinoDeUsuario(u),
        sublabel: [u.email, u.active === false ? 'Inactivo' : ''].filter(Boolean).join(' · '),
      })),
      ...res.tutores.map((tu) => ({
        id: `tutor-${tu.id}`, label: tu.nombre, icon: ChalkboardTeacher, group: 'Tutores', to: destinoDeTutor(tu),
        sublabel: [tu.email, tu.marcas, tu.active === false ? 'Retirado' : ''].filter(Boolean).join(' · '),
      })),
      ...res.facturasColaborador.map((f) => ({
        id: `factcol-${f.id}`, icon: Invoice, group: 'Facturas de colaboradores', to: destinoDeFacturaColaborador(f),
        label: `${f.colaborador_nombre} · ${f.numero_factura ? `factura ${f.numero_factura}` : nombreDelMes(f.periodo)}`,
        sublabel: [f.numero_factura ? nombreDelMes(f.periodo) : '', f.empresa, euros(f.importe), f.estado].filter(Boolean).join(' · '),
      })),
      ...res.diplomas.map((d) => ({
        id: `diploma-${d.id ?? d.nexpediente}`, label: d.alumno || d.nexpediente, icon: Certificate, group: 'Diplomas', to: destinoDeDiploma(d),
        sublabel: [d.nexpediente, d.titulacion, d.revocada ? 'Revocado' : d.anulada ? rotuloAnulado(d) : ''].filter(Boolean).join(' · '),
      })),
      ...res.cursosMoodle.map((c) => ({
        id: `moodle-${c.id}`, label: c.nombre, icon: GraduationCap, group: 'Cursos de Moodle', to: destinoDeCursoMoodle(c, c.campus),
        sublabel: [c.nombre_corto, c.categoria, c.estado].filter(Boolean).join(' · '),
      })),
      ...paginas.filter(casa),
      ...acciones.filter(casa),
    ];
  }, [q, pages, busca, res, can, linksEncendidos, navigate]);

  const grouped = useMemo(() => {
    const map = new Map();
    filtered.forEach((it) => {
      const arr = map.get(it.group) || [];
      arr.push(it);
      map.set(it.group, arr);
    });
    return Array.from(map.entries());
  }, [filtered]);

  // El orden de las flechas es el de los grupos tal como se pintan.
  const flat = useMemo(() => grouped.flatMap(([, items]) => items), [grouped]);

  useEffect(() => {
    if (activeIdx >= flat.length) setActiveIdx(0);
  }, [flat.length, activeIdx]);

  // Scroll del item activo a la vista
  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector(`[data-idx="${activeIdx}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx, open]);

  async function runItem(it) {
    if (!it) return;
    setOpen(false);
    if (it.action === 'logout') {
      try { await logout(); } catch {}
      navigate('/login');
      return;
    }
    if (typeof it.run === 'function') { it.run(); return; }
    if (it.to) navigate(it.to);
  }

  function onKeyDown(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => Math.min(flat.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Tab' && !e.shiftKey) {
      // Tab salta a las acciones (las de la persona encontrada, si las hay).
      const i = flat.findIndex((it) => it.group === 'Acciones');
      if (i >= 0) { e.preventDefault(); setActiveIdx(i); }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runItem(flat[activeIdx]);
    }
  }

  if (!open) return null;

  let runningIdx = 0;
  return (
    <div role="dialog" aria-label="Búsqueda rápida" className="fixed inset-0 !m-0 z-[60] flex items-start justify-center pt-[110px] max-sm:pt-[12vh]">
      {/* El velo, del color del texto al 32 %: oscurece sin tapar del todo lo de detrás. En oscuro, negro: el color del texto aclaraba. */}
      <div className="absolute inset-0 bg-foreground/[.32] dark:bg-black/60" onClick={() => setOpen(false)} />
      <div className="relative mx-4 w-full max-w-[640px] overflow-hidden rounded-2xl border border-border bg-card shadow-dialog">
        {/* La búsqueda: 52 px, letra de 15 y la lupa a 18. */}
        <div className="flex h-[52px] items-center gap-2.5 border-b border-border px-3 sm:px-[18px]">
          <MagnifyingGlass size={20} className="flex-shrink-0 text-tenue" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => { setQ(e.target.value); setActiveIdx(0); }}
            onKeyDown={onKeyDown}
            placeholder="Buscar personas, ventas, facturas, páginas…"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-results"
            aria-activedescendant={flat[activeIdx] ? `command-palette-opcion-${activeIdx}` : undefined}
            className="h-full min-w-0 w-full bg-transparent text-base outline-none placeholder:text-tenue"
          />
          {buscando && flat.length > 0 && <span className="hidden sm:inline text-xs text-tenue animate-pulse flex-shrink-0">Buscando…</span>}
          <kbd className="hidden sm:inline-flex flex-shrink-0 items-center rounded border border-border bg-card px-1 font-sans text-[11px] font-normal text-tenue">
            Esc
          </kbd>
        </div>

        {/* Resultados de lado a lado, sin margen alrededor: como las filas de una lista. */}
        <div ref={listRef} id="command-palette-results" role="listbox" className="max-h-[400px] overflow-y-auto pb-1 sidebar-scroll">
          {flat.length === 0 ? (
            <div className="py-10 text-center">
              <Lightning size={28} weight="regular" className="text-tenue/50 mx-auto mb-2" />
              <p className="text-sm text-muted-foreground" role="status">
                {!q ? 'Empieza a escribir para buscar.'
                  : buscando ? 'Buscando…'
                    : `No hay resultados para “${q}”`}
              </p>
              {q && !buscando && (
                <p className="text-xs text-tenue mt-1">
                  Prueba con un nombre, correo, teléfono, número de venta o factura, o el nombre de una pantalla.
                </p>
              )}
            </div>
          ) : (
            grouped.map(([grupo, items]) => (
              <div key={grupo}>
                <p className="px-[18px] pb-1 pt-2.5 text-xs font-medium text-tenue">
                  {grupo}
                </p>
                {items.map((item) => {
                  const idx = runningIdx++;
                  const Icon = item.icon || ArrowRight;
                  const active = activeIdx === idx;
                  return (
                    <button
                      key={item.id}
                      id={`command-palette-opcion-${idx}`}
                      data-idx={idx}
                      role="option"
                      aria-selected={active}
                      onClick={() => runItem(item)}
                      onMouseEnter={() => setActiveIdx(idx)}
                      title={item.title}
                      className={`flex h-[38px] w-full items-center gap-2.5 px-[18px] text-sm text-foreground transition-colors ${
                        active ? 'bg-info-soft/50' : 'hover:bg-muted/60'
                      }`}
                    >
                      {/* Una persona lleva sus iniciales en gris; lo demás, su icono. */}
                      {item.persona
                        ? <Iniciales nombre={item.label} tamano="xs" neutro className="h-[22px] w-[22px] text-xs" />
                        : <Icon size={16} weight="regular" className="flex-shrink-0 text-tenue" />}
                      {/* Como en el 360: una línea por resultado; el estado junto al nombre y el detalle, a la derecha. */}
                      <span className="min-w-0 truncate text-left">{item.label}</span>
                      {item.estado && (
                        <span className={`ml-1 inline-flex flex-shrink-0 items-center rounded-full px-2 py-px text-xs font-medium ${STATUS_STYLES[item.estado] || 'bg-muted text-muted-foreground'}`}>
                          {STATUS_LABELS[item.estado] || item.estado}
                        </span>
                      )}
                      <span className="flex-1" />
                      {item.sublabel && (
                        <span className="max-w-[45%] truncate text-xs text-tenue">{item.sublabel}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        {/* «Esc» ya va arriba, junto a la búsqueda; aquí, moverse, abrir y los atajos. */}
        <div className="hidden sm:flex items-center gap-4 border-t border-border px-[18px] py-[9px] text-xs text-tenue">
          <span className="flex items-center gap-1"><kbd className="rounded border border-border px-1 font-sans text-[11px] font-normal">↑↓</kbd> moverse</span>
          <span className="flex items-center gap-1"><kbd className="rounded border border-border px-1 font-sans text-[11px] font-normal">Enter</kbd> abrir</span>
          {flat.some((it) => it.group === 'Acciones')
            ? <span className="flex items-center gap-1"><kbd className="rounded border border-border px-1 font-sans text-[11px] font-normal">Tab</kbd> ver acciones</span>
            : <span className="flex items-center gap-1"><kbd className="rounded border border-border px-1 font-sans text-[11px] font-normal">?</kbd> atajos</span>}
          {activeProject?.nombre && (
            <span className="ml-auto truncate min-w-0">En <strong>{activeProject.nombre}</strong></span>
          )}
        </div>
      </div>
    </div>
  );
}
