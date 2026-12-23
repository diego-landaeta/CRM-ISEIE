import * as React from 'react';
import { useState, useEffect, useRef, useMemo } from 'react';
import {
  BookOpen, SquaresFour, Users, UserCheck, Package, Megaphone,
  MagnifyingGlass, Robot, Sparkle, Calculator, Gear, ArrowRight,
  ChartLineUp, GraduationCap, Globe, Envelope, Coins, CurrencyEur,
  Receipt, Wallet, CaretRight, Keyboard, Warning, CheckCircle, Info,
  Export, Bell, FileText, Link, WhatsappLogo, CalendarCheck,
  ArrowsDownUp, DownloadSimple, Trash, UserPlus, LockKey,
  ShieldCheck, WebhooksLogo, Tag, ToggleRight, Upload, Eye,
  MagnifyingGlass as Search, Command, Lightning,
  PlugsConnected, CalendarBlank,
  ChatText, Stamp, Prohibit, ArrowsLeftRight, ShieldWarning,
  Kanban, ChalkboardTeacher, ChatsCircle, Student, Certificate, SealCheck,
  Plugs, ClipboardText, Pulse, BellRinging, Sliders, CloudArrowDown, Shuffle,
} from '@phosphor-icons/react';
import { MARCA } from '@/shared/config/marca';
import { ETIQUETA_VERSION } from '@/shared/config/version';
// El recorrido guiado de la pantalla (#619, tanda M).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';

/* ─── Navigation ──────────────────────────────────────────── */
// `claves`: lo que encuentra el buscador además del nombre (#1584). Sin tildes
// ni mayúsculas, que el buscador las quita al comparar.
const SECTIONS: { id: string; label: string; icon: React.ElementType; claves: string }[] = [
  { id: 'introduccion', label: 'Introducción', icon: BookOpen, claves: 'roles superadmin admin gestor proyecto campus menu' },
  { id: 'dashboard',    label: 'Dashboard',    icon: SquaresFour, claves: 'inicio kpi tu dia de hoy recordatorios pendientes' },
  { id: 'prospectos',   label: 'Prospectos',   icon: Users, claves: 'leads filtros pipeline ficha conversion venta acciones masivas audiencia meta csv' },
  { id: 'clientes',     label: 'Clientes',     icon: UserCheck, claves: 'alumnos convertidos compras cobrado pendiente' },
  { id: 'productos',    label: 'Productos',    icon: Package, claves: 'catalogo cursos formaciones precio dossier pdf' },
  { id: 'matriculas',   label: 'Solicitud de admisión',   icon: GraduationCap, claves: 'matricula admision solicitud webhook' },
  { id: 'whatsapp',     label: 'WhatsApp',     icon: WhatsappLogo, claves: 'chat mensajes conexion enlazar numero codigo qr plantillas banco de mensajes actividad nota de voz llamadas bloqueo topes desvincular' },
  { id: 'apostillas',   label: 'Apostillas',   icon: Stamp, claves: 'apostilla la haya tramite documentos atascadas adicionales' },
  { id: 'tareas',       label: 'Tareas',       icon: Kanban, claves: 'tablero tarea columnas por hacer en curso en revision hecha supervisor aprobar devolver archivar historial configurar areas equipos' },
  { id: 'tutores',      label: 'Tutores',      icon: ChalkboardTeacher, claves: 'tutor profesor profesora formaciones porcentaje comisiones iban retirar sin tutor no disponible vacaciones' },
  { id: 'consultas',    label: 'Consultas de alumnos', icon: ChatsCircle, claves: 'consulta duda alumno chat moodle responder tutora plazo nota interna respuestas guardadas carga de trabajo metricas sin mensajes' },
  { id: 'mi-campus',    label: 'Mi campus',    icon: Student, claves: 'moodle corregir entregas nota por responder por desarrollar cursos alumnos supervision tutores comisiones' },
  { id: 'diplomas',     label: 'Diplomas',     icon: Certificate, claves: 'diploma titulo certifex expediente qr solicitud emitir enviar reenviar dni firma a3 imprenta corregir nombre revocar revertir rechazar verificacion' },
  { id: 'certificaciones', label: 'Certificaciones', icon: SealCheck, claves: 'certifex visto bueno propuesto titulo emitir aprobar rechazar campus curso nota avance consultas web centro inscribir campus' },
  { id: 'campanas',     label: 'Campañas',     icon: Megaphone, claves: 'meta ads google ads publicidad cpa' },
  { id: 'seo',          label: 'Tráfico orgánico', icon: MagnifyingGlass, claves: 'seo search console gsc organico keywords' },
  { id: 'ia',           label: 'IA y Reportes', icon: Robot, claves: 'reportes informes mrr suscripciones excel csv claude' },
  { id: 'contabilidad', label: 'Contabilidad', icon: Calculator, claves: 'ingresos egresos cuentas por cobrar por pagar comisiones nominas' },
  { id: 'facturacion',  label: 'Facturación',  icon: Receipt, claves: 'factura emitir empresa emisora serie numeracion iva coletilla plantilla rectificativa abono' },
  { id: 'documentos',   label: 'Certificados', icon: Receipt, claves: 'certificado diploma pdf' },
  { id: 'links-pago',   label: 'Links de pago', icon: Link, claves: 'link de pago enlace stripe cobrar tarjeta cuotas plan de pago cobro automatico descuento renovar caducado anular' },
  { id: 'impagos',      label: 'Impagos y suspensiones', icon: Prohibit, claves: 'impago vencida cuota sin pagar suspender suspension suspendido reactivar reactivado moodle acceso campus aviso vencimiento acordar fecha' },
  { id: 'conciliacion', label: 'Conciliación', icon: ArrowsLeftRight, claves: 'conciliar enlazar factura cobro sin factura cargos de stripe sin asociar asociar pago seguros tolerancia pagos stripe' },
  { id: 'disputas',     label: 'Disputas de Stripe', icon: ShieldWarning, claves: 'disputa reclamacion contracargo chargeback banco plazo responder' },
  { id: 'configuracion',label: 'Configuración',icon: Gear, claves: 'usuarios crear usuario proyecto modulos api keys campos personalizados webhook' },
  { id: 'integraciones',label: 'Integraciones (Make)', icon: PlugsConnected, claves: 'make webhook escenario http json' },
  { id: 'disponibilidad',label: 'Disponibilidad',icon: CalendarBlank, claves: 'vacaciones ausencia baja round robin reparto bloques' },
  { id: 'roles',        label: 'Roles y permisos', icon: ShieldCheck, claves: 'rol roles permiso permisos casillas rol a medida acceso quien puede que puede hacer cambios superadmin gestora soporte project manager' },
  { id: 'conexiones',   label: 'Conexiones',   icon: Plugs, claves: 'conexion mcp claude url conector conectores woocommerce wordpress api importar mapear moodle cursos alumnos campus webhook webhooks make transferencias asignacion de leads escenario reparto gestora activa formulario' },
  { id: 'registro',     label: 'Registro',     icon: ClipboardText, claves: 'registro historial quien cambio auditoria log errores sucesos csv descargar' },
  { id: 'status',       label: 'Status',       icon: Pulse, claves: 'status estado del sistema caido caida funciona piezas correos enviados no salio componentes operativo incidencias activas' },
  { id: 'notificaciones', label: 'Notificaciones', icon: BellRinging, claves: 'notificaciones avisos campana navegador push no molestar para hacer para saber marcar leidas' },
  { id: 'preferencias', label: 'Mis preferencias', icon: Sliders, claves: 'preferencias ajustes tema oscuro claro densidad avisos por correo menu esconder bloques dashboard filtros guardados equipos' },
  { id: 'atajos',       label: 'Atajos',       icon: Keyboard, claves: 'teclado ctrl k atajo' },
];

/** Sin tildes ni mayúsculas: «Conciliación» y «conciliacion» son lo mismo. */
const sinTildes = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Las secciones que tienen todas las palabras buscadas, en su nombre o en sus claves. */
function buscarSecciones(texto: string) {
  const palabras = sinTildes(texto).split(/\s+/).filter(Boolean);
  if (sinTildes(texto).trim().length < 2) return [];
  return SECTIONS.filter((s) => {
    const donde = sinTildes(`${s.label} ${s.claves}`);
    return palabras.every((p) => donde.includes(p));
  });
}

/* ─── Primitives ──────────────────────────────────────────── */
// Asignamos un numero secuencial a cada seccion del manual — usado en
// SectionHeader y en el sidebar para dar sensacion editorial profesional.
const SECTION_NUMBER: Record<string, string> = SECTIONS.reduce((acc, s, i) => {
  acc[s.id] = String(i + 1).padStart(2, '0');
  return acc;
}, {} as Record<string, string>);

function SectionHeader({ id, icon: Icon, label, description }: {
  id: string;
  icon: React.ElementType;
  label: string;
  /** Aceptado por compat — actualmente se ignora; el diseno usa un solo acento. */
  color?: string;
  description?: string;
}) {
  const num = SECTION_NUMBER[id] || '';
  return (
    <header id={id} className="scroll-mt-6 mt-16 mb-6 first:mt-2">
      <div className="flex items-baseline gap-3 mb-2">
        <span className="text-[11px] font-mono font-semibold tracking-widest text-primary/70">{num}</span>
        <span className="h-px flex-1 bg-border" />
        <Icon size={14} weight="duotone" className="text-muted-foreground" />
      </div>
      <h2 className="text-3xl font-bold tracking-tight text-foreground leading-tight">{label}</h2>
      {description && (
        <p className="text-[15px] text-muted-foreground mt-2 max-w-2xl leading-relaxed">{description}</p>
      )}
    </header>
  );
}

function SubHeader({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <h3 id={id} className="scroll-mt-4 text-base font-semibold text-foreground mt-8 mb-3 tracking-tight">
      {children}
    </h3>
  );
}

function P({ children }: { children: React.ReactNode }) {
  return <p className="text-[14.5px] text-muted-foreground leading-7 mb-3">{children}</p>;
}

function FeatureGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 my-4">{children}</div>;
}

function FeatureCard({ icon: Icon, title, children }: {
  icon: React.ElementType;
  title: string;
  children: React.ReactNode;
  /** Aceptado por compat; ignorado para uniformidad visual. */
  color?: string;
}) {
  return (
    <div className="group rounded-xl border border-border bg-card hover:border-primary/30 transition-colors p-4">
      {Icon && (
        <div className="flex items-center gap-2.5 mb-2">
          <div className="w-7 h-7 rounded-lg bg-muted/60 flex items-center justify-center group-hover:bg-primary/10 transition-colors">
            <Icon size={13} weight="duotone" className="text-foreground/70 group-hover:text-primary transition-colors" />
          </div>
          <span className="text-[13px] font-semibold text-foreground tracking-tight">{title}</span>
        </div>
      )}
      {!Icon && title && <p className="text-[13px] font-semibold text-foreground mb-1.5 tracking-tight">{title}</p>}
      <p className="text-[13px] text-muted-foreground leading-relaxed">{children}</p>
    </div>
  );
}

type Step = string | { title: string; desc: string };
function Steps({ items }: { items: Step[] }) {
  return (
    <ol className="my-5 space-y-1 relative">
      {items.map((item, i) => {
        const last = i === items.length - 1;
        return (
          <li key={i} className="flex gap-4 items-start relative pb-4">
            {!last && <span aria-hidden className="absolute left-[13px] top-7 bottom-0 w-px bg-border" />}
            <div className="relative w-7 h-7 rounded-full border border-border bg-card flex items-center justify-center flex-shrink-0 z-10 text-[12px] font-mono font-semibold text-foreground/70">
              {i + 1}
            </div>
            <div className="flex-1 pt-0.5">
              {typeof item === 'string'
                ? <p className="text-[14px] text-muted-foreground leading-relaxed">{item}</p>
                : <>
                    <p className="text-[14px] font-semibold text-foreground tracking-tight">{item.title}</p>
                    <p className="text-[13px] text-muted-foreground mt-1 leading-relaxed">{item.desc}</p>
                  </>
              }
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Callout({ type = 'info', children }: { type?: 'info' | 'warning' | 'success' | 'tip' | 'warn'; children: React.ReactNode }) {
  const cfg = {
    info: { icon: Info,        accent: 'border-l-blue-500',    ic: 'text-blue-500' },
    tip:  { icon: CheckCircle, accent: 'border-l-emerald-500', ic: 'text-emerald-500' },
    warn: { icon: Warning,     accent: 'border-l-amber-500',   ic: 'text-amber-500' },
  };
  const c = cfg[type];
  const Icon = c.icon;
  return (
    <aside className={`flex gap-3 p-4 my-4 rounded-r-lg bg-muted/30 border-l-4 ${c.accent}`}>
      <Icon size={16} className={`${c.ic} mt-0.5 flex-shrink-0`} weight="fill" />
      <p className="text-[13.5px] leading-relaxed text-foreground/85">{children}</p>
    </aside>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex items-center px-2 py-0.5 rounded-md bg-card border border-border shadow-sm text-[11px] font-mono font-semibold text-foreground/80 mx-0.5">
      {children}
    </kbd>
  );
}

function StatusBadge({ label, color }: { label: string; color: string }) {
  const colors = {
    blue:   'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
    orange: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
    sky:    'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
    amber:  'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
    violet: 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300',
    red:    'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
    green:  'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
    gray:   'bg-muted text-muted-foreground',
    indigo: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300',
  };
  return (
    <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold ${colors[color]}`}>
      {label}
    </span>
  );
}

/* ─── Main component ──────────────────────────────────────── */
export default function ManualPage() {
  const [activeId, setActiveId] = useState('introduccion');
  // El buscador del manual (#1584).
  const [busqueda, setBusqueda] = useState('');
  const resultados = useMemo(() => buscarSecciones(busqueda), [busqueda]);
  const buscando = busqueda.trim().length >= 2;
  const contentRef = useRef(null);

  function scrollTo(id) {
    const el = document.getElementById(id);
    if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); setActiveId(id); }
  }

  useEffect(() => {
    const obs = new IntersectionObserver(
      entries => {
        const vis = entries.filter(e => e.isIntersecting);
        if (vis.length > 0) setActiveId(vis[0].target.id);
      },
      { rootMargin: '-8% 0px -72% 0px', threshold: 0 }
    );
    const hs = contentRef.current?.querySelectorAll('[id]') || [];
    hs.forEach(h => obs.observe(h));
    return () => obs.disconnect();
  }, []);

  // Agrupacion editorial del sidebar — 3 categorias semantica claras.
  const NAV_GROUPS: { label: string; ids: string[] }[] = [
    { label: 'Empezar',    ids: ['introduccion', 'dashboard', 'atajos'] },
    { label: 'Operación',  ids: ['prospectos', 'clientes', 'productos', 'matriculas', 'whatsapp', 'apostillas', 'tareas'] },
    { label: 'Campus y tutores', ids: ['tutores', 'consultas', 'mi-campus', 'diplomas', 'certificaciones'] },
    { label: 'Cobros',     ids: ['links-pago', 'impagos', 'conciliacion', 'disputas'] },
    { label: 'Análisis',   ids: ['campanas', 'seo', 'ia'] },
    // Integraciones y Disponibilidad estaban en la página pero no en el índice.
    { label: 'Sistema',    ids: ['contabilidad', 'facturacion', 'documentos', 'configuracion', 'integraciones', 'disponibilidad', 'roles', 'conexiones', 'registro', 'status', 'notificaciones', 'preferencias'] },
  ];

  return (
    /* El margen de scroll de lo que señala el recorrido (#619, tanda M). */
    <div className="flex gap-10 max-w-[1240px] pb-24 [&_[data-recorrido]]:scroll-mt-40 max-sm:[&_[data-recorrido]]:scroll-mt-64">

      {/* ── Sidebar ── */}
      <aside className="hidden lg:block w-56 flex-shrink-0" data-recorrido="manual-indice">
        <div className="sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto pr-2">
          <p className="text-[10px] font-mono font-semibold tracking-[0.18em] uppercase text-muted-foreground/70 px-2 mb-4">
            Manual{ETIQUETA_VERSION && <> · <span className="normal-case">{ETIQUETA_VERSION}</span></>}
          </p>
          <nav className="space-y-5">
            {NAV_GROUPS.map(group => (
              <div key={group.label}>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/60 px-2 mb-2">
                  {group.label}
                </p>
                <div className="space-y-0.5">
                  {group.ids.map(id => {
                    const s = SECTIONS.find(x => x.id === id);
                    if (!s) return null;
                    const active = activeId === s.id;
                    return (
                      <button
                        type="button"
                        key={s.id}
                        onClick={() => scrollTo(s.id)}
                        className={`w-full flex items-center gap-3 pl-2 pr-2 py-1.5 rounded-md text-[13px] transition-all text-left ${
                          active
                            ? 'text-foreground font-semibold bg-muted'
                            : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
                        }`}
                      >
                        <span className={`text-[10px] font-mono w-6 text-right tabular-nums ${active ? 'text-primary' : 'text-muted-foreground/60'}`}>
                          {SECTION_NUMBER[s.id]}
                        </span>
                        <span className="truncate">{s.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>
        </div>
      </aside>

      {/* ── Content ── */}
      <main ref={contentRef} className="flex-1 min-w-0">

        {/* Hero — minimalista editorial */}
        <header className="mb-14 pt-2">
          <div className="flex items-center gap-2 mb-6">
            <span className="text-[11px] font-mono font-semibold uppercase tracking-[0.2em] text-primary">Documentación</span>
            <span className="h-px flex-1 bg-border" />
            <span className="text-[11px] font-mono text-muted-foreground/70 tabular-nums">{ETIQUETA_VERSION}</span>
            <VerRecorrido id="manual" compacto />
          </div>
          <h1 className="text-[44px] sm:text-[52px] font-bold tracking-tight leading-[1.05] text-foreground">
            Manual del CRM.
          </h1>
          <p className="text-lg text-muted-foreground mt-4 max-w-2xl leading-relaxed">
            Guía completa de {MARCA}. Todos los módulos, flujos y atajos en un único sitio,
            organizados para que encuentres lo que buscas en menos de 30 segundos.
          </p>

          <div className="mt-8 flex flex-wrap gap-2" data-recorrido="manual-accesos">
            {[
              { id: 'prospectos',   label: 'Empezar con prospectos' },
              { id: 'facturacion',  label: 'Emitir factura' },
              { id: 'links-pago',   label: 'Crear un link de pago' },
              { id: 'whatsapp',     label: 'Enlazar WhatsApp' },
              { id: 'configuracion',label: 'Crear un usuario' },
              { id: 'atajos',       label: 'Atajos de teclado' },
            ].map(q => (
              <button
                type="button"
                key={q.id}
                onClick={() => scrollTo(q.id)}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-border bg-card hover:border-primary/40 hover:bg-muted/50 transition-colors text-[12.5px] text-foreground/80"
              >
                {q.label}
                <ArrowRight size={11} weight="bold" className="text-muted-foreground" />
              </button>
            ))}
          </div>

          {/* El buscador (#1584): busca en el nombre de cada sección y en sus claves. */}
          <div className="mt-6 max-w-xl" data-recorrido="manual-buscador">
            <div className="relative">
              <Search size={15} aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <input
                type="search"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                aria-label="Buscar en el manual"
                placeholder="Buscar: link de pago, disputa, plantilla…"
                className="w-full h-10 pl-9 pr-3 rounded-lg border border-border bg-card text-[14px] text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>
            {buscando && resultados.length > 0 && (
              <ul aria-label="Resultados del manual" className="mt-2 rounded-lg border border-border bg-card divide-y divide-border overflow-hidden">
                {resultados.map((s) => {
                  const Icon = s.icon;
                  return (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => scrollTo(s.id)}
                        className="w-full flex items-center gap-3 px-3 py-2 text-left text-[13px] text-foreground hover:bg-muted/60 focus:outline-none focus:bg-muted/60"
                      >
                        <span className="text-[10px] font-mono w-6 text-right tabular-nums text-muted-foreground/70">{SECTION_NUMBER[s.id]}</span>
                        <Icon size={14} weight="duotone" className="text-muted-foreground flex-shrink-0" />
                        <span className="flex-1 truncate">{s.label}</span>
                        <ArrowRight size={11} weight="bold" className="text-muted-foreground" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {buscando && resultados.length === 0 && (
              <p role="status" className="mt-2 text-[13px] text-muted-foreground">
                Nada con «{busqueda.trim()}». Prueba con otra palabra.
              </p>
            )}
          </div>

          <div className="mt-10 grid grid-cols-2 sm:grid-cols-4 gap-0 border-y border-border divide-x divide-border">
            {[
              { kpi: '13', label: 'módulos' },
              { kpi: '3',  label: 'roles' },
              { kpi: '∞',  label: 'proyectos' },
              { kpi: '15+', label: 'atajos' },
            ].map(item => (
              <div key={item.label} className="px-4 py-4 first:pl-0">
                <div className="text-2xl font-bold tabular-nums tracking-tight">{item.kpi}</div>
                <div className="text-[11px] uppercase tracking-wider text-muted-foreground/70 mt-0.5">{item.label}</div>
              </div>
            ))}
          </div>
        </header>

        {/* ── INTRODUCCIÓN ── */}
        <SectionHeader id="introduccion" icon={BookOpen} label="Introducción" color="blue"
          description={`¿Qué es ${MARCA} y cómo está organizado?`} />
        <P>
          {MARCA} es un CRM interno multi-proyecto para gestionar el ciclo completo de ventas:
          captación de prospectos, conversión, cobro y análisis de campañas. Cada usuario pertenece
          a uno o más proyectos que se seleccionan en el desplegable del menú lateral.
        </P>

        <SubHeader id="roles">Roles de acceso</SubHeader>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 my-3" data-recorrido="manual-roles">
          {[
            { role: 'Superadmin', color: 'violet', desc: 'Acceso total al sistema. Crea y desactiva usuarios, ve todos los proyectos y toda la configuración.', icon: ShieldCheck },
            { role: 'Admin', color: 'blue', desc: 'Acceso operativo completo dentro de sus proyectos. Puede crear usuarios pero no gestionarlos globalmente.', icon: LockKey },
            { role: 'Gestor', color: 'gray', desc: 'Gestiona únicamente los leads asignados a él.', icon: Users },
          ].map(r => {
            const borderColors = { violet: 'border-violet-200 dark:border-violet-900', blue: 'border-blue-200 dark:border-blue-900', gray: 'border-border' };
            const bgColors = { violet: 'bg-violet-50/60 dark:bg-violet-950/20', blue: 'bg-blue-50/60 dark:bg-blue-950/20', gray: 'bg-muted/40' };
            return (
              <div key={r.role} className={`rounded-xl border p-4 ${borderColors[r.color]} ${bgColors[r.color]}`}>
                <div className="flex items-center gap-2 mb-2">
                  <StatusBadge label={r.role} color={r.color} />
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">{r.desc}</p>
              </div>
            );
          })}
        </div>
        <Callout type="tip">
          Si no ves alguna sección en el menú, tu rol no tiene acceso o el módulo está desactivado para ese proyecto.
          Un Admin puede habilitarlo en Configuración → Proyecto → Módulos.
        </Callout>

        {/* ── DASHBOARD ── */}
        <SectionHeader id="dashboard" icon={SquaresFour} label="Dashboard" color="violet"
          description="Vista general del proyecto: KPIs, tareas del día y pipeline" />
        <P>La pantalla principal con una visión de 360° del estado del proyecto en tiempo real.</P>

        <SubHeader>KPIs principales</SubHeader>
        <FeatureGrid>
          <FeatureCard icon={Users} title="Total prospectos" color="blue">
            Suma de todos los leads del proyecto activos e inactivos.
          </FeatureCard>
          <FeatureCard icon={Lightning} title="Nuevos" color="orange">
            Prospectos en estado «Nuevo» o «Por contactar» pendientes de gestión.
          </FeatureCard>
          <FeatureCard icon={CheckCircle} title="Convertidos" color="green">
            Prospectos que han llegado a estado «Convertido» con compra registrada.
          </FeatureCard>
          <FeatureCard icon={ChartLineUp} title="Tasa de conversión" color="violet">
            Porcentaje de convertidos sobre el total de prospectos del proyecto.
          </FeatureCard>
        </FeatureGrid>

        <SubHeader>Panel «Tu día de hoy»</SubHeader>
        <P>Resumen de tareas urgentes que aparece en la parte superior del dashboard:</P>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 my-3">
          {[
            { icon: Bell, label: 'Pendientes', desc: 'Recordatorios vencidos hoy', color: 'text-orange-500' },
            { icon: Users, label: 'Nuevos hoy', desc: 'Prospectos llegados hoy y esta semana', color: 'text-blue-500' },
            { icon: Warning, label: 'Inactivos', desc: 'Sin actividad reciente, necesitan contacto', color: 'text-amber-500' },
            { icon: Receipt, label: 'Cobros vencidos', desc: 'Pagos atrasados en cuentas por cobrar', color: 'text-red-500' },
            { icon: CurrencyEur, label: 'Ingresos hoy', desc: 'Importe cobrado en el día actual', color: 'text-emerald-500' },
          ].map(item => {
            const Icon = item.icon;
            return (
              <div key={item.label} className="flex gap-2.5 p-3 rounded-lg border border-border bg-card">
                <Icon size={16} className={`${item.color} flex-shrink-0 mt-0.5`} weight="duotone" />
                <div>
                  <p className="text-xs font-bold text-foreground">{item.label}</p>
                  <p className="text-[11px] text-muted-foreground">{item.desc}</p>
                </div>
              </div>
            );
          })}
        </div>
        <Callout type="warn">
          Los recordatorios vencidos aparecen marcados en rojo. Resuélvelos antes de que se acumulen —
          haz clic en cualquiera para ir directamente a la ficha del prospecto.
        </Callout>

        {/* ── PROSPECTOS ── */}
        <SectionHeader id="prospectos" icon={Users} label="Prospectos" color="emerald"
          description="El núcleo del CRM — gestión completa del funnel de ventas" />

        <SubHeader>Lista y filtros</SubHeader>
        <FeatureGrid>
          <FeatureCard icon={Search} title="Búsqueda" color="blue">
            Filtra por nombre, email o teléfono en tiempo real.
          </FeatureCard>
          <FeatureCard icon={Tag} title="Estado" color="violet">
            Nuevo · Por contactar · Contactado · En seguimiento · Convertido · No interesado
          </FeatureCard>
          <FeatureCard icon={Megaphone} title="Canal de origen" color="orange">
            Meta Ads · Google Ads · TikTok Ads · Orgánico · ChatGPT IA · Referido · Directo
          </FeatureCard>
          <FeatureCard icon={Users} title="Responsable" color="green">
            Filtra por gestor asignado (solo Admin/Superadmin).
          </FeatureCard>
        </FeatureGrid>

        <SubHeader>Vista pipeline</SubHeader>
        <P>
          Accesible desde el botón «Pipeline» en la cabecera. Muestra columnas Kanban por estado.
          Arrastra las tarjetas para cambiar el estado — los cambios se guardan al instante.
        </P>

        <SubHeader>Ficha del prospecto</SubHeader>
        <P>Haz clic en cualquier prospecto para abrir su ficha completa con 6 paneles:</P>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 my-3">
          {[
            { icon: FileText, title: 'Datos personales', desc: 'Nombre, email, teléfono, origen, estado y responsable. Editables con el botón «Editar»', color: 'blue' },
            { icon: Tag, title: 'UTMs y campaña', desc: 'Parámetros de seguimiento del tráfico (utm_source, utm_medium, utm_campaign…)', color: 'violet' },
            { icon: ChartLineUp, title: 'Timeline', desc: 'Historial cronológico de llamadas, emails, WhatsApp y notas del equipo', color: 'emerald' },
            { icon: CalendarCheck, title: 'Recordatorios', desc: 'Seguimientos programados con fecha y nota. Aparecen en el Dashboard del día', color: 'orange' },
            { icon: CurrencyEur, title: 'Conversiones', desc: 'Productos comprados, importes, pagos parciales y estado de cobro', color: 'green' },
            { icon: Package, title: 'Dossier', desc: 'Enlace temporal del PDF del producto para enviárselo al prospecto (15 min)', color: 'default' },
          ].map(item => {
            const Icon = item.icon;
            return <FeatureCard key={item.title} icon={Icon} title={item.title} color={item.color}>{item.desc}</FeatureCard>;
          })}
        </div>

        <SubHeader>Registrar una conversión</SubHeader>
        <Steps items={[
          { title: 'Cambia el estado a «Convertido»', desc: 'O usa el botón «+ Conversión» en la sección de conversiones de la ficha' },
          { title: 'Rellena el formulario', desc: 'Producto del catálogo, importe total, método de pago y fecha de venta' },
          { title: 'Registra pagos parciales', desc: 'Desde la conversión creada, usa «+ Pago» para ir añadiendo cobros. El sistema calcula el pendiente automáticamente' },
        ]} />

        <SubHeader>Acciones masivas</SubHeader>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 my-3">
          {[
            { icon: Tag, label: 'Cambiar estado', color: 'text-blue-500' },
            { icon: UserPlus, label: 'Asignar gestor', color: 'text-violet-500' },
            { icon: DownloadSimple, label: 'Exportar CSV', color: 'text-emerald-500' },
            { icon: Trash, label: 'Eliminar', color: 'text-red-500' },
          ].map(a => {
            const Icon = a.icon;
            return (
              <div key={a.label} className="flex items-center gap-2 p-2.5 rounded-lg border border-border bg-card">
                <Icon size={14} className={a.color} weight="duotone" />
                <span className="text-xs font-semibold text-foreground">{a.label}</span>
              </div>
            );
          })}
        </div>
        <Callout type="info">
          Selecciona prospectos con los checkboxes de la tabla. Aparece la barra de acciones en la parte inferior.
        </Callout>

        <SubHeader>Crear audiencia para Meta</SubHeader>
        <P>
          En <strong>Prospectos → Crear audiencia</strong> exporta segmentos en formato CSV compatible
          con Meta Custom Audiences. Los emails se hashean con SHA-256 antes de exportar (requisito de Meta).
          Usa los presets (No convertidos, Convertidos, Solo pagado, Orgánico) o crea un filtro personalizado.
        </P>

        {/* ── CLIENTES ── */}
        <SectionHeader id="clientes" icon={UserCheck} label="Clientes" color="sky"
          description="Listado operativo de clientes, programas, cuotas y pagos registrados" />
        <P>
          Muestra todos los contactos que tienen al menos un programa contratado, aunque el estado
          actual del prospecto sea distinto de «Convertido».
        </P>
        <FeatureGrid>
          <FeatureCard icon={UserCheck} title="Lista de clientes" color="sky">
            Nombre, datos de contacto, programa y gestora responsable, con filtros para encontrarlos rápidamente.
          </FeatureCard>
          <FeatureCard icon={Package} title="Cuotas y pagos" color="blue">
            Cantidad de cuotas, pagadas, pendientes, pagos reales registrados y próximo vencimiento, sin mostrar importes.
          </FeatureCard>
        </FeatureGrid>
        <Callout type="tip">
          Haz clic en una fila para abrir la ficha completa. La lista también puede filtrarse por
          gestora, programa y estado del plan de cuotas.
        </Callout>

        {/* ── PRODUCTOS ── */}
        <SectionHeader id="productos" icon={Package} label="Productos" color="amber"
          description="Catálogo del proyecto con dossiers PDF versionados" />
        <P>Cada proyecto tiene su propio catálogo de productos con precios, categorías y materiales de venta.</P>
        <FeatureGrid>
          <FeatureCard icon={Package} title="Catálogo" color="orange">
            Crea, edita o archiva productos. Asigna categorías y subcategorías para organizarlos.
          </FeatureCard>
          <FeatureCard icon={FileText} title="Precio por defecto" color="blue">
            El precio del producto se autocompletará al registrar una conversión.
          </FeatureCard>
        </FeatureGrid>

        <SubHeader>Dossiers PDF</SubHeader>
        <Steps items={[
          { title: 'Sube el PDF desde la ficha del producto', desc: 'Drag & drop o clic. Se guarda en almacenamiento privado.' },
          { title: 'El sistema guarda versiones', desc: 'Subir un nuevo PDF no elimina el anterior — el historial queda intacto.' },
          { title: 'Genera un enlace temporal desde la ficha del prospecto', desc: 'Válido 15 minutos. Cópialo y envíalo por WhatsApp o email.' },
        ]} />
        <Callout type="warn">
          Los enlaces de dossier caducan a los 15 minutos por seguridad. No los guardes en plantillas reutilizables —
          genera uno nuevo cada vez que necesites enviárselo a alguien.
        </Callout>

        {/* ── MATRÍCULAS ── */}
        <SectionHeader id="matriculas" icon={GraduationCap} label="Solicitud de admisión" color="indigo"
          description="Solicitudes de admisión para proyectos educativos" />
        <P>
          Módulo específico para gestionar el proceso de admisión de alumnos, desde la solicitud inicial hasta la validación.
        </P>
        <div className="flex flex-wrap gap-2 my-3">
          {[
            { label: 'Solicitud admisión', color: 'sky' },
            { label: 'Datos validados', color: 'indigo' },
            { label: 'Pendiente', color: 'amber' },
            { label: 'Validada', color: 'green' },
            { label: 'Rechazada', color: 'red' },
          ].map(s => <StatusBadge key={s.label} label={s.label} color={s.color} />)}
        </div>

        <SubHeader>Webhooks de admisión</SubHeader>
        <P>
          Las solicitudes de admisión llegan automáticamente desde formularios externos.
          En la pestaña «Webhooks de admisión» genera tokens, obtén el endpoint y configura tu formulario.
        </P>

        {/* ── WHATSAPP (#1584) ── */}
        <SectionHeader id="whatsapp" icon={WhatsappLogo} label="WhatsApp" color="emerald"
          description="Escribir a los prospectos con tu número desde el CRM: chat, plantillas, conexión, banco de mensajes y actividad" />
        <P>
          Enlazas tu número de WhatsApp al CRM y escribes desde aquí. Cada conversación se guarda y se une
          sola a la ficha del prospecto que tiene ese teléfono. Está en el menú, en <strong>WhatsApp</strong>.
        </P>
        <Callout type="warn">
          No es la vía oficial de WhatsApp y el número se puede bloquear. Usa un número de empresa, nunca el personal.
        </Callout>

        <SubHeader>Enlazar tu número (una vez)</SubHeader>
        <Steps items={[
          { title: 'Ve a WhatsApp › Conexión', desc: 'Lee el aviso y marca la casilla. Sin la casilla no sale el código.' },
          { title: 'Elige qué te traes del móvil', desc: '«Empezar de cero» es lo recomendado: solo entra lo que llegue desde ahora. El último mes o todo el historial se guardan en el CRM y ya no se quitan solos.' },
          { title: 'Pulsa «Enlazar mi número» y escanea el código', desc: 'En el móvil: WhatsApp › Dispositivos vinculados › Vincular un dispositivo. El código se renueva solo.' },
          { title: 'Listo', desc: 'Las conversaciones nuevas aparecen solas en el chat. «Desvincular mi número» lo quita cuando quieras; antes te pregunta.' },
        ]} />
        <Callout type="info">
          <strong>Si se desconecta:</strong> arriba del chat sale «No tienes WhatsApp enlazado» y la caja de escribir
          se pone gris. Vuelve a enlazar en Conexión. Lo guardado no se pierde, pero lo que llegó mientras estaba
          desconectado no vuelve a entrar.
        </Callout>

        <SubHeader>El chat</SubHeader>
        <P>A la izquierda, tus conversaciones. En el centro, la abierta. Al lado, la ficha del prospecto.</P>
        <FeatureGrid>
          <FeatureCard icon={ChatText} title="Escribir a un prospecto">
            El lápiz encima de la lista. Busca por nombre, email o teléfono. Si ya te escribió, su conversación ya está en la lista.
          </FeatureCard>
          <FeatureCard icon={ArrowsDownUp} title="Responder, reenviar o corregir">
            Pasa el ratón por un mensaje: responder citado, reenviar a otro chat o corregir (durante 15 minutos).
          </FeatureCard>
          <FeatureCard icon={Upload} title="Archivos y notas de voz">
            El clip, o pega la imagen en la caja, o arrástrala. El micrófono graba una nota de voz y se manda sola.
          </FeatureCard>
          <FeatureCard icon={Warning} title="Un mensaje con ⚠ no salió">
            Debajo tiene «Reintentar»: lo vuelve a mandar con el mismo texto.
          </FeatureCard>
          <FeatureCard icon={Tag} title="Estado del prospecto">
            Cámbialo sin salir del chat. Una conversación sin ficha es alguien que aún no está en el CRM: créale la ficha desde ahí.
          </FeatureCard>
          <FeatureCard icon={Trash} title="Si te pide que no le escribas">
            «Más acciones» › «No volver a escribir a este número». El CRM no le manda nada más, ni con plantilla.
          </FeatureCard>
        </FeatureGrid>
        <P>
          Las <strong>llamadas</strong> se cogen y se hacen en el móvil, no en el CRM. El CRM avisa mientras suena y
          apunta las perdidas en el chat y en la ficha del prospecto.
        </P>
        <Callout type="warn">
          Para que no bloqueen tu número, el CRM pone topes: <strong>6 mensajes por minuto, 60 por hora y 300 al día</strong> por
          número. Si sale «Vas muy rápido», espera. Mandar el mismo texto idéntico a muchas personas seguidas es lo que más
          rápido acaba en bloqueo: cambia algo cada vez.
        </Callout>

        <SubHeader>Plantillas</SubHeader>
        <P>
          Los mensajes del proceso comercial, por el día que toca: Día 1 · Primer contacto, Día 2 · Prueba social,
          Día 3 · Última plaza, Día 4 · Último recurso y Fin de mes · Seguimiento. Se copian desde
          <strong> WhatsApp › Plantillas</strong> o se usan desde el chat con el botón «Plantillas».
        </P>
        <Steps items={[
          { title: 'Pulsa «Nueva»', desc: 'Si llevas «Todos» arriba, elige antes un campus: la plantilla se guarda en uno concreto.' },
          { title: 'Escribe el nombre y el texto', desc: '«Insertar dato» pone el nombre, la formación… donde está el cursor, y se rellena con los datos de cada persona. Lo que va [entre corchetes] lo completas tú antes de enviar.' },
          { title: 'Para todo el equipo o solo para ti', desc: 'Las compartidas las ve todo el equipo y solo un administrador las cambia. Las tuyas, solo tú.' },
        ]} />

        <SubHeader>Banco de mensajes</SubHeader>
        <P>
          No es el chat: aquí se busca, se audita y se lleva una copia de todo lo que ha pasado por WhatsApp, aunque esa
          sesión ya no esté enlazada. Mira por <strong>Mensajes</strong> (uno por fila) o <strong>Por número</strong>, filtra
          por texto, número y fechas, y descarga en CSV o Excel todo lo filtrado. Una gestora ve lo de su número; quien
          supervisa, lo de sus campus.
        </P>

        <SubHeader>Actividad</SubHeader>
        <P>
          Si cada gestora responde: una fila por persona, con cuántos le escribieron, a cuántos respondió, cuántos esperan
          respuesta, cuánto tarda en responder y cuántos mensajes y audios mandó. Hoy, los últimos 7 días o los últimos 30.
          «Apuntó» son los contactos que registró en las fichas. Sin número conectado, las cifras del chat salen a cero.
        </P>
        <Callout type="info">
          <strong>Quién lo ve:</strong> Chat y Conexión, quien tiene permiso para usar WhatsApp. Plantillas y Banco de mensajes
          llevan su propio permiso, y Actividad es de quien ve Reportes. Tus compañeros no ven tus conversaciones; la
          administración de tus campus sí. La guía completa está en <strong>WhatsApp › Cómo se usa</strong>.
        </Callout>

        {/* ── APOSTILLAS (#1584) ── */}
        <SectionHeader id="apostillas" icon={Stamp} label="Apostillas" color="indigo"
          description="El trámite de cada apostilla de La Haya vendida, paso a paso" />
        <P>
          Cada apostilla que se vende, en qué paso va y quién la lleva. Está en <strong>Clientes › Apostillas</strong>.
          Es una pantalla del equipo: desde aquí no se escribe nada al alumno.
        </P>

        <SubHeader>De dónde sale cada una</SubHeader>
        <Steps items={[
          { title: 'Se vende en la venta', desc: 'En «Adicionales», marca «Apostilla de La Haya» y su precio. También se puede añadir luego desde la ficha de la venta.' },
          { title: 'Cuenta en la venta', desc: 'Suma al total y sale como línea aparte en la factura.' },
          { title: 'Aparece sola en Apostillas', desc: 'Al guardar la venta. «Nueva apostilla» es solo para una cuyo cobro no está en el CRM.' },
        ]} />

        <SubHeader>Los pasos</SubHeader>
        <div className="flex flex-wrap items-center gap-2 my-3">
          {['Por iniciar', 'Documentación', 'En trámite', 'Apostillada', 'Enviada', 'Entregada'].map((paso, i, todos) => (
            <span key={paso} className="inline-flex items-center gap-2">
              <StatusBadge label={paso} color={i === todos.length - 1 ? 'green' : 'indigo'} />
              {i < todos.length - 1 && <CaretRight size={11} className="text-muted-foreground" />}
            </span>
          ))}
        </div>
        <P>
          Debajo de cada paso dice qué hay que hacer para pasar al siguiente. Pulsa una apostilla para abrir su ficha:
          ahí se cambia de paso, se suben los documentos y queda el historial.
        </P>
        <FeatureGrid>
          <FeatureCard icon={Warning} title="Solo atascadas">
            Las que llevan demasiados días en el mismo paso. Salen en amarillo, y su gestora recibe un aviso en la campana.
            A los cuántos días, se elige por campus.
          </FeatureCard>
          <FeatureCard icon={Link} title="Sin asociar">
            Cobros de un link de apostilla que no se sabe de quién son. Hay que unirlos a su cliente.
          </FeatureCard>
        </FeatureGrid>
        <Callout type="info">
          <strong>Quién lo ve:</strong> quien tiene el permiso de Apostillas. Asociar cobros, crear una apostilla a mano y
          cambiar el aviso de atascadas llevan su propio permiso.
        </Callout>

        {/* ── TAREAS (#1584, Manual-2) ── */}
        <SectionHeader id="tareas" icon={Kanban} label="Tareas" color="indigo"
          description="Un solo tablero para todo el equipo, con filtros, revisión e historial" />
        <P>
          El tablero de <strong>Tareas</strong> tiene cuatro columnas: <strong>Por hacer</strong>, <strong>En curso</strong>,{' '}
          <strong>En revisión</strong> y <strong>Hecha</strong>. Es un solo tablero: lo que se ve lo deciden los filtros, no
          hay uno por persona.
        </P>
        <SubHeader>Qué ver</SubHeader>
        <FeatureGrid>
          <FeatureCard icon={Eye} title="«Ver»">
            Mis tareas, las de mi equipo o todo. «Todo» nunca enseña más de lo que deja tu permiso.
          </FeatureCard>
          <FeatureCard icon={MagnifyingGlass} title="Filtros">
            Persona, equipo, área, campus, prioridad, etiqueta y proyecto propio. Y un buscador por el título o la descripción.
          </FeatureCard>
          <FeatureCard icon={ChartLineUp} title="Cifras del equipo">
            Con el permiso de ver todo el equipo: por persona y por área, cuántas tiene abiertas, vencidas y cerradas.
          </FeatureCard>
        </FeatureGrid>
        <SubHeader>Crear y cerrar una tarea</SubHeader>
        <Steps items={[
          { title: 'Crear tarea', desc: 'El título, a quién le toca, la fecha límite, la prioridad y, si quieres, el campus, el área, las etiquetas y una lista de pasos. Si puedes asignar, también eliges un supervisor.' },
          { title: 'Moverla', desc: 'Arrástrala de columna o cámbiala desde la tarea. En la tarea quedan los comentarios, los enlaces y su historial.' },
          { title: 'Cerrarla', desc: 'Sin supervisor, la pasa a «Hecha» quien la lleva. Con supervisor, quien la lleva pulsa «Mandar a revisar» y la cierra el supervisor con «Aprobar».' },
          { title: 'Devolverla', desc: 'Una hecha o en revisión puede volver a «En curso» con «Devolver», y hay que decir el motivo.' },
        ]} />
        <Callout type="tip">
          <strong>Archivar no borra:</strong> la tarea sale del tablero, pero sigue contando en las cifras del equipo.
        </Callout>
        <SubHeader>Historial y configuración</SubHeader>
        <FeatureGrid>
          <FeatureCard icon={CheckCircle} title="Historial de tareas">
            Lo que ya está hecho: quién lo hizo, quién lo cerró y cuándo. Por semana, por mes o todo, con lo que hizo cada persona.
          </FeatureCard>
          <FeatureCard icon={Gear} title="Configurar tablero">
            Las columnas (añadir, ordenar, renombrar o archivar), las áreas y los proyectos propios. Vale para todo el equipo.
            Las cuatro columnas fijas no se archivan, ni una que tenga tareas.
          </FeatureCard>
        </FeatureGrid>
        <Callout type="info">
          <strong>Quién lo ve:</strong> cada uno, su tablero. Ver todo el equipo, asignar a otros, devolver, archivar y
          configurar el tablero llevan cada uno su permiso. Quién cierra una tarea no es un permiso: lo decide la propia tarea.
        </Callout>

        {/* ── TUTORES (#1584, Manual-2) ── */}
        <SectionHeader id="tutores" icon={ChalkboardTeacher} label="Tutores" color="teal"
          description="Quién imparte cada formación, cuánto cobra y qué consultas atiende" />
        <P>
          En <strong>Tutores</strong>, a la izquierda está la lista y a la derecha la ficha del tutor que elijas. Busca por nombre o
          correo, sin preocuparte de las tildes. Los retirados no salen salvo que marques la casilla de debajo.
        </P>
        <Steps items={[
          { title: 'Nuevo tutor', desc: 'Sus datos y su IBAN. Desde su ficha se editan, se le cambia la contraseña (si eres admin) o se retira.' },
          { title: 'Sus formaciones', desc: 'Cada una con su campus, el porcentaje que cobra de lo que se cobra de ella y desde y hasta cuándo. «Editar» cambia porcentaje y fechas sin perder lo pagado; «Desactivar» la apaga sin borrarla.' },
          { title: 'Sus consultas', desc: 'En qué campus atiende las dudas de los alumnos y si está matriculado en ese Moodle: sin matrícula no le llegan. «Marcar no disponible» pasa sus consultas a otro tutor mientras esté fuera.' },
        ]} />
        <Callout type="warn">
          <strong>Retirar no borra:</strong> lo que ya ganó un tutor se le sigue debiendo.
        </Callout>
        <FeatureGrid>
          <FeatureCard icon={Warning} title="Sin tutor">
            Las formaciones que ya han cobrado algo y no tienen tutor: ese dinero no le genera comisión a nadie. «Asignar tutor»
            lleva a Tutores con la formación ya elegida.
          </FeatureCard>
          <FeatureCard icon={Coins} title="Comisiones de tutores">
            Lo que se debe a cada tutor por lo cobrado de sus formaciones, en Finanzas. Liquidarlas mueve dinero y lleva su propio permiso.
          </FeatureCard>
        </FeatureGrid>
        <Callout type="info">
          <strong>Quién lo ve:</strong> quien gestiona colaboraciones da de alta tutores, les asigna formaciones y ve sus fichas.
          Liquidar comisiones, cambiar porcentajes y poner contraseñas llevan cada uno su permiso.
        </Callout>

        {/* ── CONSULTAS (#1584, Manual-2) ── */}
        <SectionHeader id="consultas" icon={ChatsCircle} label="Consultas de alumnos" color="emerald"
          description="Las dudas que el alumno escribe en el chat de Moodle, contestadas desde el CRM" />
        <P>
          Lo que el alumno escribe en el chat de su campus llega a <strong>Consultas</strong>. La respuesta le sale en Moodle,
          a nombre de su tutora. El CRM lee los campus cada 5 minutos; «Leer el campus ahora» no espera.
        </P>
        <SubHeader>Contestar</SubHeader>
        <Steps items={[
          { title: 'Pendientes primero', desc: 'Las que esperan respuesta. El color dice cuánto llevan: verde, a tiempo; ámbar, cerca del plazo; rojo, pasado.' },
          { title: 'Abrir la consulta', desc: 'Toda la conversación por días. La doble marca dice que la respuesta ya está en el campus; si no llegó, sale «Reintentar».' },
          { title: 'Escribir', desc: 'Con respuestas guardadas (las tuyas y las del campus) y adjuntos: PDF, imágenes, Word, Excel o texto. Ctrl + Intro envía.' },
          { title: 'Enviar o enviar y cerrar', desc: '«Enviar» la deja abierta; «Enviar y cerrar» la da por resuelta. Si el alumno vuelve a escribir por privado, se abre sola.' },
        ]} />
        <Callout type="tip">
          <strong>Nota interna:</strong> para dejar algo al resto del equipo sin que lo vea el alumno. Administración solo puede dejar notas: responde la tutora.
        </Callout>
        <SubHeader>Las demás pestañas</SubHeader>
        <FeatureGrid>
          <FeatureCard icon={UserPlus} title="Alumnos sin mensajes">
            Matriculados que aún no han hablado con su tutor. Los días se cuentan desde la matrícula: ámbar desde el 5 y rojo desde el 7.
            «Escribir al alumno» le manda un mensaje al campus.
          </FeatureCard>
          <FeatureCard icon={Bell} title="Mi carga de trabajo">
            La tutora dice si tiene carga baja, media, alta o completa y en qué está. Hay que guardarla una vez por semana o sale
            «desactualizada». Con «Completa» no le entran consultas nuevas si hay otro tutor en el campus.
          </FeatureCard>
          <FeatureCard icon={Users} title="Tutores">
            Para quien lleva el equipo: la carga de cada tutor al lado de lo que cuenta el CRM, y los campus sin tutor, cuyas consultas entran sin asignar.
          </FeatureCard>
          <FeatureCard icon={ChartLineUp} title="Métricas">
            La primera respuesta y la resolución (mediana y media), cuántas en plazo, las de fuera de plazo y el ranking de tutores y campus.
          </FeatureCard>
          <FeatureCard icon={ChatText} title="Respuestas del campus">
            Las que coordinación deja preparadas para todas las tutoras de un campus. <Kbd>{'{nombre}'}</Kbd> se cambia por el del alumno.
          </FeatureCard>
        </FeatureGrid>
        <Callout type="info">
          <strong>Quién lo ve:</strong> la tutora, su bandeja, su carga y sus métricas. El panel de todos lo ve quien tiene el
          permiso de ver consultas. Reasignar, leer los campus y sincronizar alumnos llevan el de gestionarlas.
        </Callout>

        {/* ── MI CAMPUS (#1584, Manual-2) ── */}
        <SectionHeader id="mi-campus" icon={Student} label="Mi campus" color="blue"
          description="Lo que a una tutora le toca en Moodle, sin entrar en Moodle" />
        <P>
          <strong>Mi campus</strong> junta lo de todos los campus de la tutora, o solo los que pulse: lo elegido se queda guardado.
          Arriba, la cuenta de lo de hoy y «Actualizar» para volver a leer Moodle.
        </P>
        <FeatureGrid>
          <FeatureCard icon={ChatText} title="Por responder">
            Las consultas que esperan, con su último mensaje. «Responder» contesta ahí mismo y el alumno lo ve en Moodle, a su nombre.
          </FeatureCard>
          <FeatureCard icon={CheckCircle} title="Por corregir">
            Cada entrega sin nota, la más antigua primero. «Corregir» abre la entrega para poner la nota y el comentario, que el alumno ve en Moodle.
          </FeatureCard>
          <FeatureCard icon={BookOpen} title="Cada curso">
            Lo pendiente de ese curso, todas sus tareas y sus alumnos con el último acceso y el % hecho.
          </FeatureCard>
          <FeatureCard icon={FileText} title="Por desarrollar">
            Los cursos que prepara: el plazo, el % de módulos y si ya están la foto y el vídeo.
          </FeatureCard>
        </FeatureGrid>
        <Callout type="warn">
          <strong>Campus sin conectar:</strong> si en un campus su cuenta de Moodle no está unida a la del CRM, sale aparte. Lo arregla coordinación.
        </Callout>
        <P>
          La pestaña <strong>Mis cursos y comisiones</strong> tiene sus cursos en el CRM y lo que le corresponde.
          Administración tiene su propio «Mi campus» con todos los cursos de sus campus, solo para mirar. Lo que abra en Moodle se abre con su cuenta.
          Quien supervisa tutores ve, en <strong>Supervisión de tutores</strong>, lo de cada tutor sin tocar nada.
        </P>
        <Callout type="info">
          <strong>Quién lo ve:</strong> la tutora, lo suyo. El «Mi campus» de administración y la supervisión de tutores llevan cada uno su permiso.
        </Callout>

        {/* ── DIPLOMAS (#69, Manual-3) ── */}
        <SectionHeader id="diplomas" icon={Certificate} label="Diplomas" color="amber"
          description="Lo que el alumno pide desde su campus, hasta que el diploma le llega por correo" />
        <P>
          El alumno pide su diploma desde el campus y la solicitud llega a <strong>Diplomas</strong>. Desde aquí se revisan sus
          datos, se emite en Certifex y se le envía. El diploma lleva un <strong>nº de expediente</strong> y un QR para que
          cualquiera compruebe que es auténtico.
        </P>
        <SubHeader>Las pestañas</SubHeader>
        <FeatureGrid>
          <FeatureCard icon={Bell} title="Pendientes">
            Las solicitudes por decidir. Las que esperan al alumno se podrán emitir cuando conteste o venza el plazo.
          </FeatureCard>
          <FeatureCard icon={Student} title="Terminaron sin pedir">
            Quien acabó el curso y no lo pidió. «Pasar a pendientes» lo deja por decidir, como si lo hubiera pedido, a tu nombre.
          </FeatureCard>
          <FeatureCard icon={CheckCircle} title="Emitidos">
            Los diplomas ya creados, con el estado del aviso: falta enviarlo, enviado o no salió.
          </FeatureCard>
          <FeatureCard icon={Prohibit} title="Rechazados, Revocados y Revertidos">
            Cada uno con su motivo, quién y cuándo. Revertidos guarda el número anulado aunque luego se vuelva a emitir.
          </FeatureCard>
        </FeatureGrid>
        <SubHeader>Emitir un diploma</SubHeader>
        <Steps items={[
          { title: 'Revisar los datos', desc: 'El nombre tal como se imprimirá, el DNI (o NIE o pasaporte), el correo y la formación. Sin DNI no se emite: «Poner DNI» lo añade.' },
          { title: 'Aprobar y emitir', desc: 'Se emite en Certifex con el nombre que escribió el alumno. Se pueden elegir varias y emitirlas a la vez.' },
          { title: 'Revisar el PDF', desc: 'Queda en «Emitidos», pendiente de aviso. Nada sale al alumno todavía.' },
          { title: 'Enviar al alumno', desc: 'El correo sale solo cuando pulsas «Enviar». «Reenviar» lo vuelve a mandar.' },
        ]} />
        <SubHeader>Si algo está mal</SubHeader>
        <FeatureGrid>
          <FeatureCard icon={FileText} title="Corregir el nombre o el título">
            Mismo número y mismo QR. Si el alumno ya lo recibió, usa «Reenviar» para mandarle el corregido.
          </FeatureCard>
          <FeatureCard icon={ArrowsLeftRight} title="Revertir">
            Anula el número de uno emitido desde el CRM y aún sin enviar. Vuelve a «Aprobados sin diploma» y sale con otro número.
          </FeatureCard>
          <FeatureCard icon={Prohibit} title="Rechazar y revocar">
            Rechazar deja un aviso que hay que aprobar antes de que le llegue al alumno. Revocar anula un diploma emitido y cierra ese curso para el alumno.
          </FeatureCard>
        </FeatureGrid>
        <P>
          Además: la firma del alumno («Subir firma», sale sobre «El interesado»), el <strong>PDF de imprenta (A3)</strong>,
          «Copiar enlace de verificación», «Exportar a Excel» con los filtros puestos y «Crear diploma» para uno que no vino del campus.
        </P>
        <Callout type="info">
          <strong>Quién lo ve:</strong> ver Diplomas, emitir, corregir, revocar, revertir y el PDF de imprenta son permisos distintos.
          Quien solo emite revisa datos, aprueba, emite y envía, pero no rechaza, corrige ni revoca.
        </Callout>

        {/* ── CERTIFICACIONES (#69, Manual-3) ── */}
        <SectionHeader id="certificaciones" icon={SealCheck} label="Certificaciones" color="teal"
          description="El visto bueno del CRM antes de que Certifex emita un título, y las consultas de su web" />
        <P>
          En <strong>Certificaciones</strong> eliges un campus y ves sus cursos y sus alumnos. Certifex no emite nada que no se
          apruebe aquí: cada alumno propuesto para su título espera el visto bueno del CRM.
        </P>
        <Steps items={[
          { title: 'Elegir campus y curso', desc: '«Solo con trabajo» deja los cursos con algo pendiente. En cada alumno: nota, avance, tareas entregadas y si completó el curso.' },
          { title: 'Decidir', desc: 'Las pestañas «Por decidir», «Aprobadas», «Rechazadas» y «Todas». «Aprobar y emitir» le da el visto bueno y lo emite en Certifex.' },
          { title: 'Emitir lo aprobado', desc: 'Todo lo aprobado y sin título del campus o del curso elegido sale de una vez, en tandas.' },
        ]} />
        <SubHeader>Consultas de la web</SubHeader>
        <P>
          La segunda vista recoge lo que llega desde la web de Certifex, como centros que quieren inscribir su campus. Cada consulta
          se marca <strong>En curso</strong> o <strong>Resuelta</strong> y lleva una nota interna que solo ve el equipo.
        </P>

        {/* ── CAMPAÑAS ── */}
        <SectionHeader id="campanas" icon={Megaphone} label="Campañas publicitarias" color="rose"
          description="Meta Ads + Google Ads sincronizados con datos reales del CRM" />
        <Callout type="info">
          Los datos se sincronizan automáticamente cada noche. Las APIs de Meta y Google tienen una
          latencia de 24-48h para datos consolidados — es normal ver datos del día anterior.
        </Callout>
        <FeatureGrid>
          <FeatureCard icon={Megaphone} title="Vista consolidada" color="violet">
            Gasto + clicks + prospectos CRM + CPA real unificados para Meta y Google en el período seleccionado.
          </FeatureCard>
          <FeatureCard icon={ChartLineUp} title="CPA real" color="orange">
            Coste por adquisición calculado con prospectos del CRM atribuidos por utm_campaign,
            no con conversiones de Meta/Google.
          </FeatureCard>
          <FeatureCard icon={Globe} title="Meta Ads" color="blue">
            KPIs por campaña: inversión, clicks, CPC, prospectos CRM y CPA real.
          </FeatureCard>
          <FeatureCard icon={Search} title="Google Ads" color="green">
            Igual que Meta, más tabla de keywords con clicks, impresiones, CTR y posición media.
          </FeatureCard>
        </FeatureGrid>

        {/* ── SEO ── */}
        <SectionHeader id="seo" icon={MagnifyingGlass} label="Tráfico orgánico (SEO)" color="teal"
          description="Google Search Console integrado directamente en el CRM" />
        <FeatureGrid>
          <FeatureCard icon={Search} title="Clicks e impresiones" color="blue">
            Visitas orgánicas reales desde Google y veces que el sitio apareció en resultados.
          </FeatureCard>
          <FeatureCard icon={ChartLineUp} title="CTR y posición media" color="green">
            Porcentaje de clics sobre impresiones y posición media global en los resultados.
          </FeatureCard>
          <FeatureCard icon={Tag} title="Top 20 keywords" color="violet">
            Las palabras clave con más clicks con su CTR y posición individual.
          </FeatureCard>
          <FeatureCard icon={Megaphone} title="Gráfica consolidada" color="orange">
            Evolución mensual de tráfico orgánico vs pagado vs prospectos CRM (12 meses).
          </FeatureCard>
        </FeatureGrid>
        <Callout type="warn">
          Los datos de GSC tienen un retraso de 2-3 días. La fecha de última actualización
          se muestra en el banner superior de la página.
        </Callout>

        {/* ── IA ── */}
        <SectionHeader id="ia" icon={Robot} label="IA y Reportes" color="violet"
          description="Dashboard Stripe para proyectos SaaS + reportes automáticos con Claude" />

        <SubHeader>Dashboard IA</SubHeader>
        <FeatureGrid>
          <FeatureCard icon={CurrencyEur} title="MRR" color="green">
            Ingresos mensuales recurrentes con evolución de los últimos 12 meses.
          </FeatureCard>
          <FeatureCard icon={Users} title="Suscripciones" color="blue">
            Usuarios con plan activo y churn rate mensual (tasa de cancelación).
          </FeatureCard>
        </FeatureGrid>

        <SubHeader>Reportes CRM (datos)</SubHeader>
        <P>
          La página <strong>Reportes</strong> muestra los datos del CRM en el período seleccionado:
          KPIs (total prospectos, tasa conversión, ventas cobradas, por cobrar), pipeline por estado,
          ingresos mensuales, distribución por canal, rendimiento por gestor y top productos.
          Botón <strong>CSV</strong> exporta un archivo con todas las secciones; botón <strong>PDF</strong>
          genera un informe formateado (header con branding, KPIs, tablas) listo para imprimir o enviar.
        </P>

        <SubHeader>Reportes descargables (Excel/CSV, por rango de fechas)</SubHeader>
        <P>
          En la tarjeta <strong>«Reportes descargables»</strong> eliges un <strong>rango de fechas</strong>
          (Desde / Hasta) y bajas cada reporte en <strong>Excel o CSV</strong>. Desde <strong>Prospectos</strong>
          el botón <strong>Reportes</strong> te lleva directo a esta sección. Reportes disponibles:
        </P>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 my-3">
          {[
            ['Resumen mensual', 'Por mes: prospectos entrados, convertidos, tasa, ventas y cobrado.'],
            ['Prospectos', 'Por fecha de entrada, con el valor estimado del producto de interés.'],
            ['Ventas (cobros)', 'Por fecha de PAGO: cada cuota donde cae, con mes de origen, país y pendiente de cobro.'],
            ['General (todos los contactos)', 'Prospectos y convertidos juntos: estimado en prospectos, importe real en clientes.'],
            ['General + Facturación', 'Lo mismo más lo facturado (nº de facturas e importe facturado).'],
          ].map(([t, d]) => (
            <div key={t} className="flex items-start gap-2 text-xs text-muted-foreground">
              <CheckCircle size={13} className="text-emerald-500 flex-shrink-0 mt-0.5" weight="fill" />
              <span><strong className="text-foreground">{t}:</strong> {d}</span>
            </div>
          ))}
        </div>
        <P>
          Clave: el reporte de <strong>Ventas es por fecha de pago</strong>, así una cuota de un alumno
          antiguo aparece en el mes en que pagó (con su «mes de origen»), sin contar como conversión nueva.
          Las fechas se exportan como texto <code>dd/mm/aaaa</code> para que Excel no las reinterprete.
        </P>

        <SubHeader>Reportes IA</SubHeader>
        <P>
          Genera informes mensuales de rendimiento con inteligencia artificial (Claude de Anthropic).
          El reporte analiza todos los datos del proyecto y produce un informe completo en markdown:
        </P>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 my-3">
          {['Resumen ejecutivo del mes', 'Análisis de prospectos por canal y estado',
            'Rendimiento campañas vs tráfico orgánico', 'Conversiones y facturación del período',
            'Recomendaciones de mejora', 'Exportación a PDF con un clic (markdown → PDF cliente-side)',
          ].map(item => (
            <div key={item} className="flex items-center gap-2 text-xs text-muted-foreground">
              <CheckCircle size={13} className="text-emerald-500 flex-shrink-0" weight="fill" />
              {item}
            </div>
          ))}
        </div>

        {/* ── CONTABILIDAD ── */}
        <SectionHeader id="contabilidad" icon={Calculator} label="Contabilidad" color="emerald"
          description="Control financiero completo del proyecto" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 my-3">
          {[
            { icon: CurrencyEur, title: 'Ingresos', desc: 'Lista de conversiones con estado de cobro (facturado / cobrado / pendiente).', color: 'green' },
            { icon: Receipt, title: 'Egresos', desc: 'Gastos del proyecto con categorías, pagos parciales y filtros por fecha.', color: 'orange' },
            { icon: Wallet, title: 'Cuentas por cobrar', desc: 'Conversiones con importe pendiente. Las vencidas se destacan en rojo.', color: 'blue' },
            { icon: Receipt, title: 'Cuentas por pagar', desc: 'Egresos pendientes de pago con fecha de vencimiento y alertas.', color: 'violet' },
            { icon: Coins, title: 'Comisiones', desc: 'Cálculo automático de comisiones por ventas para cada gestor.', color: 'orange' },
            { icon: FileText, title: 'Nóminas', desc: 'Generación de períodos: salario fijo + horas extra + comisiones.', color: 'default' },
          ].map(item => {
            const Icon = item.icon;
            return <FeatureCard key={item.title} icon={Icon} title={item.title} color={item.color}>{item.desc}</FeatureCard>;
          })}
        </div>
        <Callout type="tip">
          Los registros de «Cuentas por cobrar» se crean automáticamente al registrar una conversión.
          No necesitas duplicar el trabajo — solo registra la conversión desde la ficha del prospecto.
        </Callout>

        {/* ── FACTURACIÓN ── */}
        <SectionHeader id="facturacion" icon={Receipt} label="Facturación" color="blue"
          description="Facturas fiscales con multi-emisor, editor visual (Canva) y numeración por empresa" />
        <P>
          La facturación vive en <b>Finanzas → Facturación</b>. Emite facturas y rectificativas (de abono),
          con datos fiscales del cliente, IVA/descuentos, y un diseño de PDF totalmente personalizable.
          Los certificados/diplomas están aparte, en <b>Catálogo → Certificados</b>.
        </P>

        <SubHeader>Empresas emisoras (multi-emisor)</SubHeader>
        <P>
          En <b>Configuración de facturación</b> das de alta las empresas desde las que facturás
          (razón social, NIF, dirección, IBAN, logo por URL o subido al servidor). Solo las
          administradoras las gestionan. Al emitir, elegís con cuál empresa se factura.
        </P>

        <SubHeader>Numeración por empresa</SubHeader>
        <Steps items={[
          { title: 'Cada empresa lleva su propia serie', desc: 'En el alta de la empresa definís su Serie (ej: A, FAC, 2026). El correlativo es independiente por empresa — nunca se mezclan dos NIF.' },
          { title: 'Migrar desde un sistema anterior', desc: 'Poné el «Nº desde el que arranca» (el último que emitiste). Ej: serie A y número 200 → la próxima factura será 2026/0201.' },
          { title: 'Los abonos tienen su serie', desc: 'Las rectificativas usan la serie R+serie de la empresa (ej: serie A → abonos RA), con su propio correlativo e importe negativo.' },
          { title: 'La plantilla NO afecta la numeración', desc: 'Podés cambiar de diseño/plantilla sin romper el correlativo: la numeración depende solo de la empresa emisora, no del diseño.' },
        ]} />

        <SubHeader>Emitir una factura</SubHeader>
        <Steps items={[
          { title: 'Nueva factura', desc: 'Botón «Nueva factura». Elegí la empresa emisora y el tipo (persona física / empresa / contado).' },
          { title: 'Buscar cliente', desc: 'Buscá por nombre o email: trae DNI/NIF, dirección, ciudad, CP, país, email y teléfono del prospecto. Lo que falte lo completás; los obligatorios se marcan en rojo.' },
          { title: 'Conceptos, IVA y pago', desc: 'Añadí líneas (descripción, cantidad, precio), definí IVA (21%, incluido o exento) y el método/pie de pago.' },
          { title: 'Generar', desc: 'Se emite con el correlativo de la empresa y se abre el PDF con tu diseño.' },
        ]} />

        <SubHeader>Editor visual de facturas (Canva)</SubHeader>
        <P>
          Desde Configuración → <b>Diseñador de facturas</b> armás el PDF arrastrando bloques en una hoja A4:
          logo, datos emisor, datos cliente, Nº/fecha, tabla de ítems, totales/IVA, pie y texto libre.
          Cada bloque se mueve, redimensiona y se le ajusta fuente, alineación, color. Los <b>encabezados de
          la tabla</b> (Descripción, Cant., Precio, Total) son editables — por ejemplo, escribí «Precio unitario».
        </P>

        <SubHeader>Plantillas condicionales por país</SubHeader>
        <Steps items={[
          { title: 'Varias plantillas', desc: 'Podés crear varias (Estándar España, Cliente extranjero, Minimalista) y guardarlas por empresa emisora.' },
          { title: 'Condición por cliente', desc: 'Cada plantilla se marca para «Todos», «Clientes de España» o «Clientes extranjeros».' },
          { title: 'Selección automática', desc: 'Al emitir, el sistema elige la plantilla que corresponde según el país del cliente (España vs extranjero). Si no hay match, usa la de «Todos» o la marcada por defecto (★).' },
        ]} />
        <Callout type="tip">
          Para clientes extranjeros conviene una plantilla con la leyenda de operación exenta / inversión del
          sujeto pasivo. La numeración sigue siendo la de la empresa emisora — cambiar de plantilla no
          altera el correlativo.
        </Callout>

        <SubHeader>Regímenes fiscales y coletillas</SubHeader>
        <P>
          La <b>coletilla</b> es la frase legal que se imprime en la factura para justificar por qué no lleva el
          21% de IVA (o por qué aplica un régimen especial). En España, si emitís sin IVA, la ley obliga a citar
          el artículo correspondiente. El CRM ya trae los textos borrador cargados y <b>editables</b>.
        </P>
        <Steps items={[
          { title: 'Dónde se editan', desc: 'Configuración de facturación → "Regímenes fiscales y coletillas". Cada régimen (España 21%, España exento, Canarias, UE B2B, UE B2C, fuera UE) tiene su % de IVA y su coletilla editable. Solo admin/superadmin.' },
          { title: 'Validar con la asesoría', desc: 'Los textos vienen como borrador (art. 20.Uno.9º LIVA para formación exenta, inversión del sujeto pasivo para UE B2B, etc.). Validalos con tu asesor y ajustá el texto en el panel — no hace falta tocar código.' },
          { title: 'Al facturar', desc: 'En "Nueva factura", en la tarjeta "IVA / Régimen fiscal", elegís el régimen. La factura aplica automáticamente el IVA correspondiente y estampa su coletilla legal en el PDF.' },
        ]} />
        <Callout type="warn">
          Los textos por defecto son un <b>borrador</b>. El tratamiento fiscal exacto de cada producto (exento vs
          21%) y el régimen B2C en la UE deben confirmarse con la asesoría antes de usarlos en producción.
        </Callout>

        {/* ── CERTIFICADOS (ex Documentos) ── */}
        <SectionHeader id="documentos" icon={Receipt} label="Certificados" color="rose"
          description="Certificados y diplomas en PDF. Las facturas ahora se emiten en Finanzas → Facturación." />
        <P>
          Genera facturas y certificados en PDF directamente desde el CRM, sin depender de Canva o
          herramientas externas. Cada documento se numera secuencialmente por proyecto y queda
          archivado con auditoría fiscal completa.
        </P>

        <SubHeader>Crear factura</SubHeader>
        <Steps items={[
          { title: 'Datos del cliente', desc: 'Busca por nombre/email para autocompletar desde tu base de prospectos. DNI/NIF y fecha son obligatorios.' },
          { title: 'Líneas de la factura', desc: 'Añade cuantas líneas necesites con descripción, cantidad y precio. Puedes elegir productos del catálogo para autocompletar precios.' },
          { title: 'IVA exento o aplicable', desc: 'Por defecto, exento (Art. 20.1.9° LIVA — servicios educativos). Desactiva el toggle para introducir un % de IVA aplicable.' },
          { title: 'Vista previa o generar', desc: 'Vista previa renderiza la factura sin numerarla. Generar la emite, descarga el PDF y avanza el contador.' },
        ]} />

        <SubHeader>Facturas con muchas líneas (multi-página)</SubHeader>
        <P>
          Hasta 22 líneas, la factura cabe en una sola página con el layout pixel-perfect del Canva.
          A partir de 23 líneas, el sistema cambia automáticamente a layout multi-página: la cabecera de
          la tabla (DESCRIPCIÓN · CANTIDAD · PRECIO · TOTAL) se repite en cada página, el footer rosa-palo
          con LOPD aparece en cada página, y el sello + totales quedan fijados en una página final dedicada.
        </P>

        <SubHeader>Crear certificado de finalización</SubHeader>
        <Steps items={[
          { title: 'Datos del alumno', desc: 'Nombre completo, DNI/NIE y email (opcional para envío automático).' },
          { title: 'Datos del curso', desc: 'Nombre del diplomado, horas totales, fecha inicio, fecha fin y fecha de expedición. Las fechas se introducen en formato natural ("7 de mayo de 2026") con calendario integrado.' },
          { title: 'Plan de estudios', desc: 'Lista de módulos del curso (página 2 del certificado). Añade los que apliquen.' },
          { title: 'Generar', desc: 'Se descarga un PDF con dos páginas A4 horizontales — diploma + plan de estudios. La línea de firma del alumno queda vacía para firma manual.' },
        ]} />

        <Callout type="tip">
          Los datos fijos del emisor (ISEIE Innovation School S.L.: razón social, NIF, dirección) y del certificado
          (Director, Responsable de Formación, modalidad, ciudad) se guardan como predeterminados.
          Solo necesitas cambiarlos si emites para otra entidad.
        </Callout>

        <SubHeader>Numeración automática</SubHeader>
        <P>
          Cada proyecto tiene contadores independientes para facturas (FAC-2026-0001) y certificados
          (CERT-2026-0001). El siguiente número aparece en el formulario antes de generar — puedes
          editarlo manualmente si necesitas saltar o retroceder (la numeración continúa desde el valor
          que pongas).
        </P>

        <SubHeader>Configuración avanzada</SubHeader>
        <P>
          En <strong>Configuración → Numeración docs</strong> (solo SA/Admin) tienes el panel de
          administración cross-proyecto:
        </P>
        <FeatureGrid>
          <FeatureCard icon={Receipt} title="Editar contadores" color="orange">
            Cambia el próximo número de cualquier proyecto. Útil al migrar desde otro sistema o
            recuperar numeración.
          </FeatureCard>
          <FeatureCard icon={Envelope} title="Email automático" color="green">
            Toggle por proyecto. Si está activo, al generar una factura/certificado se envía
            automáticamente al cliente/alumno con el PDF adjunto vía Brevo.
          </FeatureCard>
          <FeatureCard icon={ChartLineUp} title="Histograma 12 meses" color="blue">
            Gráfica de documentos emitidos en los últimos 12 meses por tipo (facturas vs certificados).
          </FeatureCard>
          <FeatureCard icon={ShieldCheck} title="Audit log fiscal" color="violet">
            Cada generación, descarga, regeneración, eliminación y envío queda registrado con usuario, IP
            y user-agent (requisito Hacienda).
          </FeatureCard>
        </FeatureGrid>

        <Callout type="warn">
          Una vez generado el PDF, el documento queda guardado y la numeración avanza. Si necesitas
          regenerar el PDF (ej. cambio en la plantilla), usa <strong>Regenerar</strong> desde la lista —
          mantiene el mismo número. La eliminación es irreversible y rompe la secuencia legal.
        </Callout>

        {/* ── LINKS DE PAGO (#1584) ── */}
        <SectionHeader id="links-pago" icon={Link} label="Links de pago" color="violet"
          description="Cobrar con tarjeta por un enlace de Stripe: el cobro entra solo en la venta y en su cuota" />
        <P>
          Un link de pago es un enlace de Stripe. El alumno lo abre y paga con tarjeta, y el cobro entra solo en el CRM,
          en su venta y en su cuota. Se crean y se siguen en <strong>Links de pago</strong>, en el menú detrás de Ventas.
        </P>

        <SubHeader>Crear un link</SubHeader>
        <Steps items={[
          { title: 'Pulsa «Crear link de pago»', desc: 'En Links de pago o en la ficha de la venta. Desde la venta, el alumno y la venta ya salen puestos.' },
          { title: 'Elige el curso', desc: 'Busca por el nombre; al lado sale su precio del catálogo. Si llevas más de un campus, elige antes de cuál es: el cobro va a la cuenta de Stripe de ese campus.' },
          { title: 'Ajusta el importe si hace falta', desc: 'Otro importe, o un descuento en € o en %: sale el total con el precio de antes tachado. El tope de descuento del campus manda: si te pasas, no deja crear.' },
          { title: 'Cómo paga', desc: '«Pago único»: todo de una vez. «Inicial + cuotas»: el link cobra la inicial, guarda la tarjeta y Stripe cobra solas las demás, una al mes.' },
          { title: 'Para quién (opcional)', desc: 'Busca al prospecto y elige «Venta nueva» (se crea al pagar) o una venta suya. Si no pones a nadie, al pagar el CRM busca su ficha por el correo o la crea.' },
          { title: 'Crear link', desc: 'Lo crea en Stripe y te lo enseña: «Copiar», «Abrir» y, si va para un prospecto, «Enviar por WhatsApp» o «Enviar por correo».' },
        ]} />
        <Callout type="tip">
          Lo más rápido es al registrar la venta. Si paga de una vez, deja marcado «Generar link de pago de Stripe». Si va
          a plazos, te pregunta «¿Se cobra con link de pago?»: con «Sí», un link por cuota. Al terminar te los da para copiar.
        </Callout>

        <SubHeader>Cómo va cada link</SubHeader>
        <div className="flex flex-wrap gap-2 my-3">
          {[
            { label: 'Pendiente', color: 'gray' },
            { label: 'Abierto', color: 'amber' },
            { label: 'Pagado', color: 'green' },
            { label: 'Caducado', color: 'red' },
            { label: 'Anulado', color: 'gray' },
          ].map(s => <StatusBadge key={s.label} label={s.label} color={s.color} />)}
        </div>
        <FeatureGrid>
          <FeatureCard icon={Eye} title="Si lo abre y no paga">
            Debajo de cada link sale cuándo lo abrió, si se te avisó a ti y los recordatorios que le llegaron por correo a las 24 y a las 72 horas. Es el momento de escribirle.
          </FeatureCard>
          <FeatureCard icon={ArrowsDownUp} title="Renovar un caducado">
            Un link caducado no se puede pagar. «Renovar» crea uno igual con un clic y te lo deja copiado.
          </FeatureCard>
          <FeatureCard icon={Export} title="Mandarlo">
            «Copiar mensaje» lo deja listo, con su texto, para WhatsApp o un correo. Con tu WhatsApp conectado, «Enviar por WhatsApp» lo manda en su conversación.
          </FeatureCard>
          <FeatureCard icon={Trash} title="Anular">
            Si te equivocaste, «Anular» y escribe por qué. Se desactiva en Stripe y queda apuntado quién y cuándo.
          </FeatureCard>
        </FeatureGrid>

        <SubHeader>Cuando el alumno paga (lo hace solo)</SubHeader>
        <P>
          No hay que apuntar nada. El cobro entra en su venta, salda su cuota con la etiqueta Stripe y va a la cola de
          facturación de <strong>Finanzas › Facturación</strong>: una factura por cobro. El link pasa a «Pagado». Si aún no
          había venta, la crea el CRM al entrar el pago y te avisa.
        </P>

        <SubHeader>Cobro automático de las cuotas</SubHeader>
        <P>Para que Stripe cobre solas las cuotas en sus fechas, sin perseguir ninguna.</P>
        <Steps items={[
          { title: 'En la venta, «Generar plan de pago»', desc: 'La venta tiene que estar en cuotas. Si no lo está, crea antes su plan de cuotas.' },
          { title: 'Marca «Cobrar automáticamente con Stripe en las fechas de las cuotas»', desc: 'Y pulsa «Activar y generar el link de la cuota …».' },
          { title: 'Manda al alumno solo ese link', desc: 'Paga la primera cuota, guarda su tarjeta y acepta los cobros siguientes.' },
          { title: 'Stripe cobra el resto en su fecha', desc: 'Cada cuota cobrada entra en la venta, se salda y va a la cola de facturación.' },
        ]} />
        <P>
          En la venta ves la tarjeta guardada y, cuota a cuota, qué hará Stripe: cuándo la cobra, si ya la cobró o si falló
          (sin saldo, tarjeta caducada…) y si se reintenta. Si cambias una fecha o un importe del plan, pasa solo a Stripe;
          mientras, sale «Cambio pendiente de pasar a Stripe». Si lo quitas, Stripe deja de cobrar solo y la tarjeta se queda
          guardada por si se vuelve a activar.
        </P>
        <Callout type="warn">
          Si sale «Todavía no se pueden crear links» o «Cuotas no disponibles», el campus no tiene Stripe conectado para los
          links o no tiene permitido el cobro automático. Lo conecta un admin en Configuración › Integraciones › Links de pago.
          Mientras, cobra con «Pago único» o con un link por cuota.
        </Callout>
        <Callout type="info">
          <strong>Quién lo ve:</strong> quien puede crear links o ver los de todos, y solo con los links encendidos en el CRM.
          Cada gestora ve los suyos; quien ve los de todos, los de sus campus. Ahí también salen los links creados directamente
          en Stripe: si uno se paga y el CRM no sabe de qué venta es, aparece en «Cobros de Stripe por vincular». Activar el
          cobro automático lleva su propio permiso.
        </Callout>

        {/* ── IMPAGOS (#1584) ── */}
        <SectionHeader id="impagos" icon={Prohibit} label="Impagos y suspensiones" color="red"
          description="El aviso del día que vence una cuota, la suspensión en Moodle y la vuelta al pagar" />
        <P>
          Para no perseguir a mano las cuotas sin pagar. Está en <strong>Finanzas › Impagos y suspensiones</strong>.
          Lo importante pasa solo: el CRM lo revisa cada hora.
        </P>

        <SubHeader>Los tres momentos (los hace el CRM solo)</SubHeader>
        <Steps items={[
          { title: 'Vence la cuota y no está pagada', desc: 'Ese mismo día, aviso a la comercial del alumno.' },
          { title: 'Pasan los días de margen sin pago ni acuerdo', desc: 'Se suspende su cuenta del campus: no puede entrar, pero no se desmatricula ni se borra nada. Ese día le llega un correo.' },
          { title: 'Paga o se acuerda otra fecha', desc: 'Vuelve a entrar al campus sola, en menos de una hora, y le llega otro correo. No hay que tocar nada en Moodle.' },
        ]} />
        <Callout type="info">
          Si algo no cuadra, el CRM no suspende y lo deja en la pantalla con el motivo: un pago de Stripe sin asociar que puede
          ser suyo, una fecha anterior a la venta, un error del campus o el máximo del día. Míralo y, si está bien, «Volver a revisar».
        </Callout>

        <SubHeader>Cada campus va aparte</SubHeader>
        <FeatureGrid>
          <FeatureCard icon={ToggleRight} title="Apagado">
            Como empieza todo. No avisa ni suspende a nadie de ese campus.
          </FeatureCard>
          <FeatureCard icon={Bell} title="Solo avisos">
            Avisa a la comercial el día que vence, pero nunca suspende.
          </FeatureCard>
          <FeatureCard icon={Prohibit} title="Suspender en Moodle">
            Avisa y, pasados los días de margen, suspende.
          </FeatureCard>
          <FeatureCard icon={Gear} title="Ajustes">
            Días hasta suspender (de 1 a 30), máximo de suspensiones al día, el correo de facturación que ve el alumno y
            «Ver el correo», para ver cómo le llega.
          </FeatureCard>
        </FeatureGrid>
        <Callout type="warn">
          Antes de encender la suspensión, el CRM pide confirmarlo. Solo cuentan las cuotas que venzan desde ese día: nadie se
          queda sin acceso por deudas antiguas. Si Make ya suspende en ese campus, apágalo allí para que no lo hagan los dos.
        </Callout>

        <SubHeader>El día a día</SubHeader>
        <FeatureGrid>
          <FeatureCard icon={Bell} title="Vencen hoy sin pagar">
            Su comercial ya tiene el aviso.
          </FeatureCard>
          <FeatureCard icon={Warning} title="Se suspenden mañana">
            Es la última oportunidad: llama hoy. Si promete pagar más tarde, acuerda otra fecha y no se suspende.
          </FeatureCard>
          <FeatureCard icon={LockKey} title="Suspendidos y reactivados">
            Quién está sin acceso por impago, desde cuándo y por qué cuota. Cuando paga, pasa a «Reactivados» solo.
          </FeatureCard>
          <FeatureCard icon={CalendarCheck} title="Acordar otra fecha">
            En la ficha del alumno, la tarjeta «Pagos y acceso al campus»: pon el día y lo que se habló. La cuota vence ese
            día; hasta entonces no hay aviso ni suspensión, y si estaba suspendido y no debe otra, vuelve a entrar.
          </FeatureCard>
        </FeatureGrid>
        <Callout type="info">
          <strong>Quién lo ve:</strong> quien tiene el permiso de Impagos (administración, soporte y gestoras). Cambiar los
          ajustes de un campus y acordar otra fecha llevan su propio permiso. La tarjeta de la ficha solo sale si el alumno
          tiene cuotas vencidas, que vencen esta semana, o ha estado suspendido.
        </Callout>

        {/* ── CONCILIACIÓN (#1584) ── */}
        <SectionHeader id="conciliacion" icon={ArrowsLeftRight} label="Conciliación" color="blue"
          description="Que cada factura tenga su cobro y cada cargo de Stripe esté en un cobro del CRM" />
        <P>
          En <strong>Finanzas › Conciliación</strong>, con dos pestañas: <strong>Facturas y cobros</strong> y
          <strong> Cargos de Stripe</strong>. Enlazar no cambia el número, el importe ni los datos del cliente de una factura.
        </P>

        <SubHeader>Facturas y cobros</SubHeader>
        <Steps items={[
          { title: 'Elige el campus y el mes', desc: 'Arriba ves cuántas hay de cada tipo.' },
          { title: 'Facturas sin cobro', desc: 'Cada factura propone los cobros que le pueden corresponder: mismo campus, mismo importe, a 7 días o menos y del mismo cliente (por venta, correo, nombre o NIF). «Enlazar» la une con el que es.' },
          { title: 'Cobros sin factura', desc: 'Con la factura que les puede corresponder. Si no tienen ninguna, «Emitir factura» te lleva a la cola de facturación de su campus.' },
          { title: '«Enlazar todas las seguras»', desc: 'Una pareja es segura si la factura solo casa con ese cobro y el cobro solo con esa factura. Se enlazan de una vez; antes pide confirmar.' },
        ]} />

        <SubHeader>Cargos de Stripe</SubHeader>
        <P>
          Lo cobrado en Stripe que no está en ningún cobro del CRM, por campus y por mes. Se abre en el mes actual.
          Cada cargo dice qué toca hacer:
        </P>
        <FeatureGrid>
          <FeatureCard icon={Link} title="Con cobro">
            Hay un cobro en el CRM que le corresponde. «Enlazar» los une sin crear nada.
          </FeatureCard>
          <FeatureCard icon={Receipt} title="Con venta, sin cobro">
            El alumno tiene venta, pero el cobro no está apuntado. «Apuntar el cobro en esa venta» lo apunta, salda su cuota
            y lo deja en la cola de facturación.
          </FeatureCard>
          <FeatureCard icon={Package} title="Sin venta">
            El alumno no tiene venta en el CRM. «Crear la venta» la abre con el alumno y el importe puestos.
          </FeatureCard>
          <FeatureCard icon={CheckCircle} title="Seguros">
            Un solo cobro candidato que ningún otro cargo pide. Con un campus elegido arriba, «Enlazar todos los seguros» los une de una vez.
          </FeatureCard>
        </FeatureGrid>
        <Callout type="warn">
          Cada candidato dice por qué casa: su venta, el correo, el nombre u otro pagador de la ficha. Si casa solo por el
          importe y el día, o por una cuota pendiente del mismo importe, la tarjeta es de otra persona: compruébalo antes.
        </Callout>
        <P>
          <strong>Tolerancia de la cuota:</strong> cuánto puede faltar o sobrar a un cobro para saldar su cuota entera (de 0 a
          50 €), por redondeos o comisiones. La diferencia queda anotada en la cuota. La ve quien ve Stripe; la cambia quien
          asocia pagos.
        </P>

        <SubHeader>Cobros sin asociar</SubHeader>
        <P>
          En <strong>Finanzas › Pagos Stripe</strong> entran solos, cada cinco minutos, los pagos con tarjeta de tus campus.
          «Sincronizar» trae los de los últimos 30 días, con un campus elegido arriba. Un pago en rojo no está unido a ningún
          alumno: el filtro «Sin asociar» deja solo esos.
        </P>
        <Steps items={[
          { title: 'Pulsa «Asociar»', desc: 'Elige su venta y sale su factura.' },
          { title: 'O pon el correo del pago en la ficha del alumno', desc: 'Y pulsa «Sincronizar»: se une solo.' },
        ]} />
        <Callout type="info">
          <strong>Quién lo ve:</strong> administración, cada uno sus campus. «Facturas y cobros» pide gestionar facturas;
          «Cargos de Stripe» y asociar pagos, editar Stripe. Si solo tienes una, la otra pestaña no sale.
        </Callout>

        {/* ── DISPUTAS (#1584) ── */}
        <SectionHeader id="disputas" icon={ShieldWarning} label="Disputas de Stripe" color="amber"
          description="Cuando un alumno reclama un pago a su banco: el plazo, quién la lleva y cómo se responde" />
        <P>
          Una disputa es cuando el alumno reclama un pago a su banco. Stripe retiene ese dinero hasta que se resuelve, y hay
          un plazo para responder. Están en <strong>Finanzas › Disputas de Stripe</strong>.
        </P>
        <Callout type="warn">
          Si no se responde antes del plazo, la disputa se pierde. Empieza siempre por las que vencen pronto.
        </Callout>

        <SubHeader>Qué hacer con una disputa</SubHeader>
        <Steps items={[
          { title: 'Mira las que corren prisa', desc: 'Arriba, las abiertas de tus campus con su importe y las que vencen pronto. Tú eliges cuántos días son «pronto».' },
          { title: 'Responde en Stripe', desc: 'Pulsa «Stripe» en su fila y sube las pruebas (la factura, los correos o mensajes con el alumno, su acceso al campus) antes de la fecha de «Responder antes de». Al lado tienes su venta y su ficha.' },
          { title: 'Apúntalo en «Gestionar»', desc: 'Quién se encarga, notas para el equipo y márcala como respondida cuando ya esté contestada en Stripe. Así no llega el aviso de que vence. Todo queda en su historial.' },
        ]} />

        <SubHeader>Lo que hace solo</SubHeader>
        <FeatureGrid>
          <FeatureCard icon={ArrowsDownUp} title="Entran solas">
            Cada media hora, con un aviso. «Traer ahora» las pide a Stripe en el momento, para el campus elegido arriba.
          </FeatureCard>
          <FeatureCard icon={Envelope} title="Avisa por correo">
            A los admins de cada empresa: al entrar, a pocos días de vencer y al resolverse. Dirección puede añadir correos que las reciben todas.
          </FeatureCard>
        </FeatureGrid>
        <P>
          Se pueden agrupar por empresa o por campus, y ver las abiertas, las cerradas o todas. En Pagos Stripe, un pago en
          disputa sale marcado: púlsalo para ver el detalle.
        </P>
        <Callout type="info">
          <strong>Quién lo ve:</strong> administración con permiso para editar Stripe, cada uno las de sus campus.
        </Callout>

        {/* ── CONFIGURACIÓN ── */}
        <SectionHeader id="configuracion" icon={Gear} label="Configuración" color="orange"
          description="Gestión de usuarios, proyectos, módulos, API keys y webhooks" />
        <Callout type="info">Solo accesible para roles Admin y Superadmin.</Callout>

        <SubHeader>Crear un nuevo usuario</SubHeader>
        <Steps items={[
          { title: 'Rellena nombre, email y rol', desc: 'Elige Admin o Gestor. El Superadmin no se puede crear desde el panel.' },
          { title: 'Asigna proyectos', desc: 'El usuario solo verá los proyectos que le asignes.' },
          { title: 'El usuario recibe el email de bienvenida', desc: 'Brevo envía automáticamente un enlace para que establezca su contraseña. El enlace caduca en 48h.' },
        ]} />

        <SubHeader>Configuración del proyecto</SubHeader>
        <FeatureGrid>
          <FeatureCard icon={Globe} title="Identidad" color="blue">
            Nombre, emoji o logo del proyecto. El logo se muestra en el selector del sidebar.
          </FeatureCard>
          <FeatureCard icon={Sparkle} title="Color de marca" color="violet">
            Hex personalizado por proyecto (ej. #3b82f6). Se aplica al sidebar, botones y acentos al
            activar el proyecto. Vacío = color por defecto del CRM.
          </FeatureCard>
          <FeatureCard icon={ToggleRight} title="Módulos activos" color="green">
            Activa o desactiva Leads, Solicitud de admisión, Contabilidad, Documentos, etc. Solo aparecen en el menú
            los módulos habilitados.
          </FeatureCard>
          <FeatureCard icon={LockKey} title="API keys" color="violet">
            Credenciales de Meta Ads, Google Ads, Stripe, GSC, Brevo encriptadas con AES-256. Validación
            real al pulsar «Probar» (Google Ads valida el refresh_token contra OAuth2 de Google).
          </FeatureCard>
          <FeatureCard icon={Tag} title="Campos personalizados" color="orange">
            Añade campos extra a la ficha del prospecto (texto, número, fecha, lista, sí/no). Agrúpalos por sección.
          </FeatureCard>
          <FeatureCard icon={Envelope} title="Email automático docs" color="green">
            Toggle desde «Configuración → Numeración docs» que activa el envío automático de facturas y
            certificados al cliente al generarse.
          </FeatureCard>
        </FeatureGrid>

        <SubHeader>Webhook de leads</SubHeader>
        <div className="my-3 rounded-xl border border-border bg-muted/30 p-4 space-y-3">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
              <Globe size={16} weight="duotone" className="text-primary" />
            </div>
            <div>
              <p className="text-xs font-bold text-foreground">Endpoint</p>
              <code className="text-[11px] text-muted-foreground">POST /api/leads/webhook</code>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
              <LockKey size={16} weight="duotone" className="text-primary" />
            </div>
            <div>
              <p className="text-xs font-bold text-foreground">Autenticación</p>
              <code className="text-[11px] text-muted-foreground">Header: X-API-Key: &lt;clave_del_proyecto&gt;</code>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
              <FileText size={16} weight="duotone" className="text-primary" />
            </div>
            <div>
              <p className="text-xs font-bold text-foreground">Campos</p>
              <code className="text-[11px] text-muted-foreground">nombre, email, telefono, canal, utm_source, utm_medium, utm_campaign</code>
            </div>
          </div>
        </div>
        <Callout type="tip">
          El lead se asigna por round-robin automático al gestor con menos carga del proyecto.
          La respuesta del webhook es menor de 500ms — el email de notificación al gestor se envía de forma asíncrona.
        </Callout>

        {/* ── INTEGRACIONES (MAKE) ── */}
        <SectionHeader id="integraciones" icon={PlugsConnected} label="Integraciones (Make)" color="violet"
          description="Cómo conectar tu escenario de Make para que mande leads al CRM con todos los datos, incluido a quién asignárselo" />

        <Callout type="info">
          Esta sección asume que ya tienes un escenario en Make que recibe emails / formularios, filtra spam y mapea los campos.
          Aquí solo añadiremos el paso final: <strong>POST al CRM</strong> con los datos limpios.
        </Callout>

        <SubHeader>1. Obtener el API key del proyecto</SubHeader>
        <Steps items={[
          { title: 'Abre Configuración → Webhooks', desc: 'Acceso desde el sidebar (sólo Admin/Superadmin).' },
          { title: 'Copia URL y API key', desc: 'Verás la URL del webhook y el API key. Copia ambos — los pegarás en Make. Si necesitas regenerar la key, hay un botón "Regenerar" (invalida la anterior).' },
        ]} />

        <SubHeader>2. Añadir el módulo HTTP en Make</SubHeader>
        <Steps items={[
          { title: 'Abre tu escenario en Make', desc: 'Al final del flujo (después del Router que filtra spam y mapea los campos JSON).' },
          { title: 'Añade un módulo «HTTP → Make a request»', desc: 'En la rama "no es spam". Es el módulo del icono naranja.' },
          { title: 'URL', desc: 'Pega la URL del webhook que copiaste. Tiene esta forma: https://crm.iseih.com/api/leads/webhooks/{slug-del-proyecto}' },
          { title: 'Method', desc: 'POST' },
          { title: 'Headers (añade 2)', desc: 'Authorization: Bearer TU_API_KEY  ·  Content-Type: application/json' },
          { title: 'Body type', desc: 'Raw' },
          { title: 'Content type', desc: 'JSON (application/json)' },
          { title: 'Parse response', desc: 'Yes — así Make podrá ramificar según el lead_id devuelto.' },
        ]} />

        <SubHeader>3. Pegar el JSON del body</SubHeader>
        <p className="text-xs text-muted-foreground mb-2">
          En «Request content» pega este JSON y reemplaza los <code className="px-1 rounded bg-muted">{`{{...}}`}</code> por los placeholders de tu escenario.
          El módulo que mapea los campos suele estar 1 o 2 antes del HTTP — Make te lo deja arrastrar.
        </p>
        <pre className="my-3 p-3 rounded-lg bg-zinc-950 text-zinc-100 text-[11px] leading-relaxed overflow-x-auto">
{`{
  "nombre": "{{2.nombre}}",
  "email": "{{2.email}}",
  "telefono": "{{2.telefono}}",
  "producto_interes": "{{2.programa_interes}}",
  "canal": "directo",
  "responsable_email": "{{2.gestor_asignado_email}}",
  "notas": "{{2.mensaje_original}}",
  "idempotency_key": "{{1.headers.\`message-id\`}}",
  "custom_fields": {
    "spam_score": "{{2.spam_score}}",
    "scenario": "Psiko Contestacion Auto"
  }
}`}
        </pre>

        <SubHeader>4. Cómo decidir el gestor desde Make</SubHeader>
        <p className="text-xs text-muted-foreground mb-2">
          El campo <code className="px-1 rounded bg-muted">responsable_email</code> es <strong>opcional</strong>.
          Si lo mandas, el CRM asigna directo a ese gestor (saltando round-robin). Si lo omites, aplica round-robin respetando disponibilidad. Tres formas de hacerlo:
        </p>
        <FeatureGrid>
          <FeatureCard icon={Robot} title="Lo decide tu GPT mapeador" color="violet">
            En el prompt del módulo "json con campos mapeados" añade reglas como:
            <em> "si el programa contiene 'TEPT' → responsable_email='dayana@iseih.com'; si es 'Neuromodulación' → 'ana@iseih.com'"</em>. El GPT devuelve el campo y Make lo pasa al HTTP.
          </FeatureCard>
          <FeatureCard icon={ArrowsDownUp} title="Router de Make" color="blue">
            Crea ramas según el contenido (idioma, programa, país, hora). Cada rama setea su propio <code>responsable_email</code> antes del HTTP.
          </FeatureCard>
          <FeatureCard icon={UserPlus} title="No lo asignas" color="green">
            Omites el campo. El CRM aplica round-robin entre gestores activos y disponibles del proyecto.
          </FeatureCard>
        </FeatureGrid>

        <SubHeader>5. Campos que acepta el webhook</SubHeader>
        <div className="rounded-xl border border-border overflow-hidden my-3">
          {[
            { name: 'nombre',              req: 'sí', desc: 'Nombre del lead.' },
            { name: 'email',               req: '*',  desc: 'Email del lead. Opcional si hay teléfono.' },
            { name: 'telefono',            req: '*',  desc: 'Teléfono. Opcional si hay email. Hace falta al menos uno de los dos.' },
            { name: 'producto_interes',    req: 'no', desc: 'Nombre del producto. Se busca en el catálogo del proyecto.' },
            { name: 'producto_interes_id', req: 'no', desc: 'Id del producto si lo conoces (más fiable que por nombre).' },
            { name: 'canal',               req: 'no', desc: 'meta_ads · google_ads · tiktok_ads · whatsapp · organico · chatgpt_ia · referido · directo. Si no viene, se detecta por UTMs.' },
            { name: 'responsable_email',   req: 'no', desc: 'Email del gestor a quien asignar. Saltea round-robin.' },
            { name: 'responsable_id',      req: 'no', desc: 'Id del gestor (alternativa al email; si vienen los dos, prioriza id).' },
            { name: 'idempotency_key',     req: 'no', desc: 'Clave única para que los reintentos de Make no dupliquen. Muy recomendado.' },
            { name: 'custom_fields',       req: 'no', desc: 'Objeto JSON con cualquier dato extra (spam_score, scenario, fuente…).' },
            { name: 'notas',               req: 'no', desc: 'Texto libre, máx 2000 caracteres.' },
            { name: 'landing_url',         req: 'no', desc: 'URL de la página de origen.' },
            { name: 'utm_source / utm_medium / utm_campaign / utm_content / utm_term', req: 'no', desc: 'Tracking de campaña.' },
          ].map((row, i) => (
            <div key={i} className={`grid grid-cols-[180px_50px_1fr] gap-3 px-4 py-2.5 ${i > 0 ? 'border-t border-border' : ''}`}>
              <code className="text-[11px] font-mono text-primary self-center">{row.name}</code>
              <span className={`text-[10px] font-bold uppercase self-center ${row.req === 'sí' ? 'text-red-600' : row.req === '*' ? 'text-amber-600' : 'text-muted-foreground'}`}>{row.req}</span>
              <p className="text-[11px] text-muted-foreground self-center">{row.desc}</p>
            </div>
          ))}
        </div>
        <Callout type="warn">
          <strong>email o teléfono</strong> (marcados con <code>*</code>): debes mandar al menos uno. Si Make filtra emails que no tienen ni email ni teléfono, no llegarán al CRM.
        </Callout>

        <SubHeader>6. Idempotency: evitar duplicados en reintentos</SubHeader>
        <p className="text-xs text-muted-foreground mb-2">
          Make puede reintentar un módulo si falla la red. Si en cada reintento crea un nuevo lead, terminarás con duplicados.
          Solución: manda un <code className="px-1 rounded bg-muted">idempotency_key</code> único por evento.
          Si dentro de 24h el CRM recibe la misma key, devuelve el lead que ya creó en lugar de duplicarlo.
        </p>
        <Callout type="tip">
          Buen valor para la key: el <code>message-id</code> del email original, o <code>{`{{project}}-{{email}}-{{fecha_dia}}`}</code>. Cualquier string único basta.
        </Callout>

        <SubHeader>7. Respuesta del webhook</SubHeader>
        <pre className="my-3 p-3 rounded-lg bg-zinc-950 text-zinc-100 text-[11px] leading-relaxed overflow-x-auto">
{`{
  "success": true,
  "data": {
    "lead_id": 1234,
    "responsable_id": 12,
    "assignment_source": "webhook",   // o "round_robin"
    "duplicado": false,
    "reincidente": false,
    "canal": "whatsapp"
  }
}`}
        </pre>
        <p className="text-xs text-muted-foreground">
          Si fue un reintento idempotente, la respuesta incluirá <code>idempotent_replay: true</code> y el mismo <code>lead_id</code> que la primera vez.
        </p>

        <SubHeader>8. Probar antes de ir a producción</SubHeader>
        <Steps items={[
          { title: 'Pulsa «Run once» en Make', desc: 'Con un email de prueba que sepas que pasa el filtro de spam.' },
          { title: 'Verifica el HTTP en el panel de Make', desc: 'Debe devolver código 201 y el cuerpo con lead_id.' },
          { title: 'Ve a Prospectos en el CRM', desc: 'El lead debe aparecer en la lista, con el gestor asignado correcto (revisa la columna «Gestor»).' },
          { title: 'Si algo sale 400/401', desc: 'Mira el mensaje de error en el panel de Make. Causas típicas: API key mal, slug del proyecto mal escrito, falta email y teléfono, o un campo con valor inválido (canal fuera del enum).' },
        ]} />

        <Callout type="warn">
          Si activas el escenario con «Immediately as data arrives» y tu Make procesa cientos de emails al día, considera añadir un <strong>Sleep de 1s</strong> antes del HTTP para no saturar la API. El webhook tolera ráfagas, pero es mejor ir suave.
        </Callout>

        {/* ── DISPONIBILIDAD ── */}
        <SectionHeader id="disponibilidad" icon={CalendarBlank} label="Disponibilidad de gestores" color="amber"
          description="Saltar gestores que no están trabajando hoy o que están de vacaciones — sin tocar el round-robin" />

        <Callout type="info">
          Cuando un gestor no está disponible, el round-robin lo <strong>salta</strong> al asignar nuevos leads.
          El reparto sigue funcionando con el resto del equipo. Cuando vuelve, recibe normalmente.
        </Callout>

        <SubHeader>Dónde se gestiona</SubHeader>
        <Steps items={[
          { title: 'Ve a Configuración → tab «Disponibilidad»', desc: 'Lista todos los gestores del CRM con su estado actual.' },
          { title: 'Toggle Disponible / No disponible', desc: 'Botón verde/rojo a la derecha de cada gestor. Al marcar como No disponible, el sistema pide un motivo opcional ("enfermo", "formación", etc.) que queda registrado.' },
          { title: 'Botón «Bloques»', desc: 'Despliega un panel para programar ausencias futuras (vacaciones, baja, formación). Indica fecha inicio, fecha fin y motivo. El sistema lo aplica automáticamente cuando llega el día y lo desactiva cuando termina.' },
        ]} />

        <SubHeader>Qué se considera "no disponible"</SubHeader>
        <FeatureGrid>
          <FeatureCard icon={ToggleRight} title="Toggle manual" color="orange">
            Botón rojo "No disponible" activado. Útil para ausencias del momento (enfermo hoy, urgencia familiar).
          </FeatureCard>
          <FeatureCard icon={CalendarBlank} title="Bloque activo" color="amber">
            Hay un bloque programado donde <strong>hoy</strong> está entre la fecha de inicio y la de fin. Útil para vacaciones planificadas.
          </FeatureCard>
        </FeatureGrid>

        <Callout type="warn">
          <strong>Excepción</strong>: si Make manda <code>responsable_email</code> en el webhook, el CRM asigna a ese gestor aunque esté no disponible.
          Se asume que Make sabe lo que hace y a veces se quiere meter en su cola un lead específico aunque esté de baja.
        </Callout>

        <SubHeader>Casos de uso típicos</SubHeader>
        <div className="rounded-xl border border-border overflow-hidden my-3">
          {[
            { case: 'Hoy no vienes a trabajar', sol: 'Toggle rojo "No disponible" + motivo "ausencia". Lo desactivas mañana.' },
            { case: 'Vacaciones del 1 al 15 de agosto', sol: 'Bloque: 2026-08-01 → 2026-08-15. Motivo: "Vacaciones". Se activa solo el 1 de agosto.' },
            { case: 'Formación 2 días al mes', sol: 'Un bloque por cada día/rango. Puedes tener varios bloques futuros.' },
            { case: 'Gestor de baja médica indefinida', sol: 'Toggle rojo "No disponible" con motivo "Baja médica". No tiene fecha de vuelta, lo reactivas cuando sea.' },
          ].map((row, i) => (
            <div key={i} className={`grid grid-cols-[280px_1fr] gap-4 px-4 py-3 ${i > 0 ? 'border-t border-border' : ''}`}>
              <p className="text-xs font-semibold text-foreground">{row.case}</p>
              <p className="text-xs text-muted-foreground">{row.sol}</p>
            </div>
          ))}
        </div>

        <Callout type="tip">
          Los leads que se reciben mientras un gestor está no disponible <strong>no se le encolan</strong> — se reparten entre el resto. Al volver, no le llega un "atraso", recibe los nuevos al ritmo normal del round-robin.
        </Callout>

        {/* ── ROLES Y PERMISOS (#1584, Manual-4) ── */}
        <SectionHeader id="roles" icon={ShieldCheck} label="Roles y permisos" color="indigo"
          description="Qué puede hacer cada rol, y los roles a medida para lo que no encaja en ninguno" />
        <P>
          Está en <strong>Configuración</strong>, pestaña «Roles y permisos». A la izquierda, los roles fijos y los roles a
          medida, cada uno con cuántas personas lo tienen. A la derecha, todo lo que trae el elegido, por secciones del menú, con
          casillas. Lo de una persona suelta no se cambia aquí: se cambia en su ficha de Usuarios.
        </P>
        <Steps items={[
          { title: 'Elegir el rol', desc: 'Púlsalo en la lista. La marca «cambiado» quiere decir que ya no trae lo mismo que de serie.' },
          { title: 'Marcar o desmarcar', desc: 'En la pestaña «Permisos». Si un permiso necesita otro que no está marcado, el CRM lo dice y no deja guardar.' },
          { title: 'Guardar', desc: '«Guardar» vale para todas las empresas y queda apuntado en el registro de cambios. «Descartar» lo deja como estaba.' },
        ]} />
        <FeatureGrid>
          <FeatureCard icon={UserPlus} title="Nuevo rol a medida">
            Le pones un nombre y eliges el rol fijo del que parte. Luego cambias solo lo que lo hace distinto. «Desactivar» hace que no se aplique a nadie.
          </FeatureCard>
          <FeatureCard icon={FileText} title="Cambios">
            Quién cambió qué en ese rol y cuándo. Esta pestaña solo sale a quien puede cambiar roles.
          </FeatureCard>
        </FeatureGrid>
        <Callout type="warn">
          Nadie puede darle a un rol un permiso que no tenga él mismo. El rol Superadmin no se toca: lo tiene todo.
        </Callout>
        <Callout type="info">
          <strong>Quién lo ve:</strong> «Ver roles» lo traen de serie el admin y el project manager; «Cambiar roles», el admin. Quien solo
          puede ver encuentra todo en solo lectura.
        </Callout>

        {/* ── CONEXIONES (#1584, Manual-4) ── */}
        <SectionHeader id="conexiones" icon={Plugs} label="Conexiones" color="violet"
          description="Lo que une el CRM con fuera: Claude, el Moodle de cada campus, conectores, webhooks y el reparto de formularios" />
        <P>
          El apartado <strong>Conexión</strong> del menú reúne cinco pantallas. Cada una pide su permiso: quien no lo tiene no ve la entrada.
        </P>
        <FeatureGrid>
          <FeatureCard icon={Robot} title="MCP">
            Conecta Claude al CRM para consultar prospectos, ventas y facturas. Solo consulta: no crea, cambia ni borra nada. Nunca ve datos
            de otros campus, ni DNI, IBAN, datos fiscales o contraseñas.
          </FeatureCard>
          <FeatureCard icon={GraduationCap} title="Moodle">
            «Cursos y alumnos»: el Moodle de cada campus, en solo lectura. Arriba, cuántos campus tienen Moodle conectado y cuántos cursos
            activos. Al pulsar un campus, sus cursos con buscador, categorías, «Para revisar» y el detalle de cada curso.
          </FeatureCard>
          <FeatureCard icon={CloudArrowDown} title="Conectores">
            Traen al CRM lo que ya está escrito fuera: productos o pedidos de WooCommerce, un WordPress o una API propia, hacia Productos,
            Prospectos, Solicitud de admisión o Categorías. «Nuevo conector», «Probar y mapear» e «Importar». Borrar uno no quita lo ya importado.
          </FeatureCard>
          <FeatureCard icon={WebhooksLogo} title="Webhooks">
            Todos en un sitio. «Resumen» los agrupa por lo que hacen, con su último aviso. «Prospectos», «Make» y «Transferencias» son
            donde se configura cada uno. El paso a paso de Make está en la sección «Integraciones (Make)».
          </FeatureCard>
          <FeatureCard icon={Shuffle} title="Asignación de leads">
            A quién va cada formulario que entra por Make: a la gestora que está trabajando ahora o, si no hay ninguna, al escenario de siempre.
          </FeatureCard>
        </FeatureGrid>
        <SubHeader>Conectar Claude por MCP</SubHeader>
        <Steps items={[
          { title: 'Sacar la URL', desc: 'Ponle un nombre y pulsa «Crear mi URL personal». Quien administra el MCP la saca de una conexión: «Sacar mi URL» o «Nueva conexión con Claude». Cópiala: no se vuelve a mostrar.' },
          { title: 'Pegarla en Claude', desc: 'En Claude: Configuración → Conectores → Agregar → Agregar conector personalizado. Ponle un nombre y pega la URL. Deja vacíos «OAuth Client ID» y «OAuth Client Secret».' },
          { title: 'Autorizar y preguntar', desc: 'Si la pantalla te pide autorizar esa conexión, pulsa «Autorizar»; si no la has hecho tú, «Rechazar»: alguien tiene tu URL. Después, pregúntale a Claude lo que necesites de tus campus.' },
        ]} />
        <SubHeader>Repartir los formularios por actividad</SubHeader>
        <P>
          Una gestora cuenta como activa si ha hecho algo en el CRM en los últimos minutos (15 de serie): una llamada, una nota, un cambio
          de estado, una venta… Abrir una ficha o tener la sesión abierta no cuenta. Entre varias activas, va a la que menos leads lleva hoy
          en ese campus.
        </P>
        <Steps items={[
          { title: '«Nueva»', desc: 'Elige el campus y pon el mailhook o la URL de Make del escenario 1 (el de siempre) y del escenario 2 (con la gestora ya elegida). Copia la clave: solo se enseña una vez.' },
          { title: 'Probar', desc: '«Probar escenario 1» y «Probar escenario 2» mandan uno de prueba a cada escenario.' },
          { title: 'Revisar', desc: 'El «Registro de decisiones» dice a quién fue cada formulario, por qué y si llegó.' },
        ]} />
        <Callout type="info">
          <strong>Quién lo ve:</strong> el MCP, quien tiene «Usar el MCP» (de serie, el admin; a otras personas se lo da quien tiene
          «Administrar el MCP»), y nunca tutores, tutores redactores ni colaboradores. Moodle, con «Ver el Moodle de los campus»; conectar
          uno es solo del superadmin. Conectores, con «Ver conectores». Webhooks, con el permiso de alguna de sus pestañas («Ver webhooks»,
          «Ver escenarios de Make» o «Ver webhooks de salida»). Asignación de leads, con «Ver webhooks de salida». Esos permisos de ver los
          traen de serie el admin y el project manager.
        </Callout>

        {/* ── REGISTRO (#1584, Manual-4) ── */}
        <SectionHeader id="registro" icon={ClipboardText} label="Registro" color="blue"
          description="Qué ha pasado en el CRM y quién lo hizo" />
        <P>
          Dos vistas. <strong>General</strong>: lo que ha hecho una persona (cambios en fichas, documentos y accesos). <strong>Todos</strong>:
          además, los sucesos del sistema, como tareas programadas, webhooks y errores. Cada fila dice cuándo, dónde, quién y qué pasó.
        </P>
        <Steps items={[
          { title: 'Filtrar', desc: '«Desde», «Hasta», «Usuario» y «Buscar» (un nombre, un campo, un error). Debajo, las fuentes: pulsa las que quieras ver. «Quitar filtros» vuelve a todo.' },
          { title: 'Abrir una fila', desc: '«Ver el detalle» enseña lo que cambió. Si la fila es de una ficha, «Ir a la ficha» lleva a ella.' },
          { title: 'Descargar', desc: '«Descargar CSV» baja lo que se ve, con los filtros puestos.' },
        ]} />
        <Callout type="info">
          <strong>Quién lo ve:</strong> «Ver el registro» lo traen de serie el admin, soporte y el project manager, cada uno lo de sus campus.
          Lo que no es de ningún campus (errores y tareas programadas) pide además «Ver lo del sistema en el registro», que es de soporte.
        </Callout>

        {/* ── STATUS (#69, Manual-4) ── */}
        <SectionHeader id="status" icon={Pulse} label="Status" color="emerald"
          description="Si algo del CRM está caído, y si los correos están saliendo" />
        <P>
          En el menú se llama <strong>Status</strong>; la pantalla, «Estado del sistema». Arriba, un resumen: «Todos los sistemas
          operativos» o «Hay incidencias activas».
        </P>
        <FeatureGrid>
          <FeatureCard icon={CheckCircle} title="Componentes">
            Cada servicio del CRM con su estado: Operativo, Degradado, Parcial, Caído o Mantenimiento.
          </FeatureCard>
          <FeatureCard icon={Warning} title="Incidencias activas">
            Las que siguen abiertas, con su severidad y su estado. Si no hay ninguna, el bloque no sale.
          </FeatureCard>
          <FeatureCard icon={Pulse} title="Cómo está ahora mismo">
            Cada pieza del sistema: Funciona, Atención, Caída, Sin datos o Sin configurar. Si algo falla, dice qué y desde cuándo.
            «Comprobar» lo vuelve a mirar.
          </FeatureCard>
          <FeatureCard icon={Envelope} title="Correos del CRM">
            Lo que el CRM intentó mandar en las últimas 24 horas, saliera o no: Salió, No salió o Frenado.
          </FeatureCard>
        </FeatureGrid>
        <Steps items={[
          { title: 'Mirar el resumen', desc: 'Si dice «Hay incidencias activas», baja a ver cuál.' },
          { title: 'Buscar la pieza', desc: 'Si alguna no está en «Funciona», su tarjeta dice el motivo.' },
          { title: 'Buscar un correo', desc: 'Si a alguien no le llegó un correo, mira en «Correos del CRM» si salió.' },
        ]} />
        <Callout type="info">
          <strong>Quién lo ve:</strong> los componentes y las incidencias, todo el equipo. Las piezas y los correos, quien tiene «Ver el
          estado» (de serie, el admin, soporte y el project manager).
        </Callout>

        {/* ── NOTIFICACIONES (#69, Manual-4) ── */}
        <SectionHeader id="notificaciones" icon={BellRinging} label="Notificaciones" color="sky"
          description="Tus avisos, y cuáles quieres recibir" />
        <P>
          La campana de arriba enseña tus avisos; «Ver todas» lleva al <strong>Centro de notificaciones</strong>. Ahí van en dos grupos:
          <strong> Para hacer</strong> (piden que alguien actúe) y <strong>Para saber</strong> (han pasado, no piden nada). Lo repetido va
          en una sola fila con su «×N».
        </P>
        <Steps items={[
          { title: 'Activar las del navegador', desc: '«Activar notificaciones» y acepta el permiso del navegador. «Probar» manda una de prueba; «No molestar» las calla sin apagarlas.' },
          { title: 'Elegir qué avisos quieres', desc: 'En «Qué avisos quiero», enciende o apaga cada tipo y pulsa «Guardar».' },
          { title: 'Ponerte al día', desc: '«Marcar todas como leídas» deja la lista limpia.' },
        ]} />
        <Callout type="tip">
          Apagar un aviso no lo borra: deja de enseñarse, y al encenderlo vuelve con su fecha. Es lo mismo que apagarlo en «Avisos por
          correo», en Mis preferencias: apagado en un sitio, apagado en los dos. Los avisos del navegador todavía no llegan con el CRM cerrado.
        </Callout>
        <Callout type="info">
          <strong>Quién lo ve:</strong> las notificaciones, cada persona las suyas.
        </Callout>

        {/* ── MIS PREFERENCIAS (#69, Manual-4) ── */}
        <SectionHeader id="preferencias" icon={Sliders} label="Mis preferencias" color="teal"
          description="Cómo ves el CRM tú. No cambia nada a nadie más" />
        <FeatureGrid>
          <FeatureCard icon={Envelope} title="Avisos por correo">
            Los que te llegan al correo. Apagas uno y dejas de recibirlo, sin que afecte a nadie más.
          </FeatureCard>
          <FeatureCard icon={Users} title="Tus equipos">
            Los equipos del tablero de tareas en los que estás.
          </FeatureCard>
          <FeatureCard icon={Eye} title="Densidad y tema">
            Tablas más holgadas o compactas, y el tema: «Auto (sistema)», «Claro» u «Oscuro».
          </FeatureCard>
          <FeatureCard icon={Search} title="Filtros guardados">
            Los filtros que guardas desde Prospectos.
          </FeatureCard>
        </FeatureGrid>
        <Steps items={[
          { title: 'Abrir «Mis preferencias»', desc: 'En el menú, dentro de Sistema.' },
          { title: 'Cambiar lo que quieras', desc: 'Cada cambio se guarda al pulsarlo, sin botón de guardar.' },
        ]} />
        <Callout type="info">
          <strong>Quién lo ve:</strong> cada persona, las suyas. No pide ningún permiso.
        </Callout>

        {/* ── ATAJOS ── */}
        <SectionHeader id="atajos" icon={Keyboard} label="Atajos de teclado" color="indigo"
          description="Navega el CRM sin levantar las manos del teclado" />
        <p className="text-xs font-bold uppercase text-muted-foreground/60 mt-3 mb-1.5">Generales</p>
        <div className="rounded-xl border border-border overflow-hidden mb-3" data-recorrido="manual-atajos">
          {[
            { keys: ['Ctrl', 'K'], desc: 'Abre la paleta de búsqueda rápida — navega a cualquier sección o busca un prospecto, cliente o producto' },
            { keys: ['Ctrl', 'B'], desc: 'Contrae o expande la barra lateral — modo compacto solo iconos vs. modo expandido' },
            { keys: ['?'], desc: 'Abre el modal de ayuda con todos los atajos de teclado disponibles' },
            { keys: ['Esc'], desc: 'Cierra la paleta de búsqueda o cualquier modal abierto' },
          ].map((row, i) => (
            <div key={i} className={`flex items-center gap-4 px-4 py-3 ${i > 0 ? 'border-t border-border' : ''}`}>
              <div className="flex items-center gap-1 flex-shrink-0 w-28">
                {row.keys.map((k, j) => (
                  <span key={j}>
                    <Kbd>{k}</Kbd>
                    {j < row.keys.length - 1 && <span className="text-[10px] text-muted-foreground mx-0.5">+</span>}
                  </span>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">{row.desc}</p>
            </div>
          ))}
        </div>

        <p className="text-xs font-bold uppercase text-muted-foreground/60 mt-3 mb-1.5">Navegación rápida (pulsa G luego la tecla)</p>
        <div className="rounded-xl border border-border overflow-hidden mb-3">
          {[
            { keys: ['G', 'D'], desc: 'Ir a Dashboard' },
            { keys: ['G', 'L'], desc: 'Ir a Prospectos' },
            { keys: ['G', 'C'], desc: 'Ir a Clientes' },
            { keys: ['G', 'P'], desc: 'Ir a Productos' },
            { keys: ['G', 'R'], desc: 'Ir a Reportes' },
            { keys: ['G', 'A'], desc: 'Ir a Contabilidad' },
            { keys: ['G', 'S'], desc: 'Ir a Configuración' },
          ].map((row, i) => (
            <div key={i} className={`flex items-center gap-4 px-4 py-3 ${i > 0 ? 'border-t border-border' : ''}`}>
              <div className="flex items-center gap-1 flex-shrink-0 w-28">
                {row.keys.map((k, j) => (
                  <span key={j}>
                    <Kbd>{k}</Kbd>
                    {j < row.keys.length - 1 && <span className="text-[10px] text-muted-foreground mx-0.5">luego</span>}
                  </span>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">{row.desc}</p>
            </div>
          ))}
        </div>

        <p className="text-xs font-bold uppercase text-muted-foreground/60 mt-3 mb-1.5">Acciones contextuales</p>
        <div className="rounded-xl border border-border overflow-hidden mb-3">
          {[
            { keys: ['N'], desc: 'Crear nuevo según la página actual (prospecto en /leads, producto en /products, etc.)' },
            { keys: ['↑', '↓'], desc: 'Navega por los resultados de la paleta de búsqueda' },
            { keys: ['↵'], desc: 'Selecciona el resultado resaltado y navega a esa sección o prospecto' },
          ].map((row, i) => (
            <div key={i} className={`flex items-center gap-4 px-4 py-3 ${i > 0 ? 'border-t border-border' : ''}`}>
              <div className="flex items-center gap-1 flex-shrink-0 w-28">
                {row.keys.map((k, j) => (
                  <span key={j}>
                    <Kbd>{k}</Kbd>
                    {j < row.keys.length - 1 && <span className="text-[10px] text-muted-foreground mx-0.5">o</span>}
                  </span>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">{row.desc}</p>
            </div>
          ))}
        </div>

        <Callout type="tip">
          Los atajos <strong>sin modificadores</strong> (<Kbd>?</Kbd>, <Kbd>G</Kbd>, <Kbd>N</Kbd>) se desactivan
          automáticamente cuando estás escribiendo en un campo de texto, así que escribir "necesario" no dispara "n".
          Si te quedas atrapado en un input, pulsa <Kbd>Esc</Kbd> para volver a usar los atajos.
        </Callout>

        {/* Footer — editorial */}
        <footer className="mt-20 pt-8 border-t border-border" data-recorrido="manual-fin">
          <div className="flex items-start justify-between gap-6 flex-wrap">
            <div>
              <p className="text-[11px] font-mono font-semibold uppercase tracking-[0.18em] text-muted-foreground/70 mb-2">
                Fin del manual
              </p>
              <h3 className="text-xl font-bold tracking-tight">¿Falta algo o detectaste un error?</h3>
              <p className="text-[14px] text-muted-foreground mt-2 max-w-md leading-relaxed">
                Comunícalo al equipo de desarrollo. El manual evoluciona con el producto y cada
                aporte mejora la experiencia para todos.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => scrollTo('introduccion')}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-md border border-border bg-card hover:bg-muted text-[13px] font-medium text-foreground/80"
              >
                Volver al inicio
                <ArrowRight size={12} weight="bold" className="rotate-[-90deg]" />
              </button>
            </div>
          </div>
          <div className="mt-8 flex items-center justify-between gap-4 text-[11px] font-mono text-muted-foreground/60">
            <span>MULTICRM · MANUAL DE USUARIO</span>
            <span>{ETIQUETA_VERSION}</span>
          </div>
        </footer>
      </main>
    </div>
  );
}
