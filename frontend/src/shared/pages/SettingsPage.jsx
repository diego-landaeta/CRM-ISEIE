import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import {
  Users, Calendar, ShieldCheck, TextT, TreeStructure,
  Megaphone, FileText, PlugsConnected, Envelope, EnvelopeOpen, Lightning,
  ListNumbers, Key, Lock, ArrowSquareOut, Plus, WarningCircle,
  Wrench, X, Palette, GlobeHemisphereWest,
  Eye, EyeSlash, ClockCounterClockwise, MagnifyingGlass, Copy, Trash, PencilSimple, Clock, CheckCircle,
  CaretDown, CaretRight, ArrowCounterClockwise, Warning,
} from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { toast } from '@/shared/hooks/useToast';
import { useConfirm } from '@/shared/components/ui/useConfirm';
import usePermission from '@/shared/hooks/usePermission';
import { esCuentaDeTutor } from '@/shared/lib/cuentaDeTutor';
import Select from '@/shared/components/ui/Select';
import KpiCard from '@/shared/components/ui/KpiCard';
import EmptyState from '@/shared/components/ui/EmptyState';
import MarcaSection from './MarcaSection';
import PaisesPorCampus from '@/modules/settings/components/PaisesPorCampus';
import CampusPorEmpresa, { marcarVarios } from '@/shared/components/CampusPorEmpresa';
import PermisosDePersona from '@/modules/permissions/components/PermisosDePersona';
import PermisosDelAlta from '@/modules/permissions/components/PermisosDelAlta';
import EquipoComercial from '@/modules/equipo-comercial/components/EquipoComercial';
import CuentaMoodlePorCampus from '@/modules/moodle/components/CuentaMoodlePorCampus';
import CursosMoodleDelTutor from '@/modules/tutores/components/CursosMoodleDelTutor';
import { ROLES_DE_TUTOR } from '@/shared/lib/roles';
import CambioDeCorreo from '@/modules/cambio-de-correo/components/CambioDeCorreo';
import { avisoCambioCorreo, confirmacionCambioCorreo, problemaDeContrasena } from '@/shared/lib/credenciales';
// «Usuario» como los demás formularios (#106, como en MultiCRM): todo lo que
// falta en un solo aviso, Escape cierra y sin autocompletado del navegador.
import { avisoDeLoQueFalta } from '@/shared/lib/loQueFalta';
import { useEscapeKey } from '@/shared/hooks/useDialogA11y';
import BrevoBloqueoAviso from '@/modules/settings/components/BrevoBloqueoAviso';
import VerComoFunciona from '@/shared/components/ui/VerComoFunciona';
import { desbloquearBrevo, listBrevoBloqueos, porPersona, textoDelBloqueo } from '@/shared/lib/brevoBloqueo';
import PasoAPaso, { EnlaceFuera, Ruta } from '@/shared/components/ui/PasoAPaso';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
import { listRolesAsignables, mensajeNoLoTienes, motivoNoAsignable, NOMBRE_ROL, porRol } from '@/shared/lib/rolesAsignables';

// Cada item de la nav interna. Si tiene `external: true` se muestra con el
// icono de "abrir en otra página" y al hacer click navega a esa ruta.
// Si `to` no está definido es una sección embebida controlada por `tab`.
const NAV = [
  { id: 'users',        label: 'Usuarios',          icon: Users,       embedded: true },
  { id: 'availability', label: 'Disponibilidad',    icon: Calendar,    embedded: true },
  { id: 'roles',        label: 'Roles y permisos',     icon: ShieldCheck,    to: '/roles' },
  { label: 'Campos personalizados', icon: TextT,          to: '/configuracion/campos' },
  { label: 'Árbol de categorías',  icon: TreeStructure,  to: '/configuracion/categorias-arbol' },
  { label: 'Canales',              icon: Megaphone,      to: '/configuracion/canales' },
  { label: 'Formularios',          icon: FileText,       to: '/forms' },
  { id: 'webhooks',     label: 'Webhooks',             icon: PlugsConnected, to: '/conexion/webhooks' },
  { label: 'Email seguimiento',    icon: Envelope,       to: '/secuencias-email' },
  { label: 'Plantillas email',     icon: EnvelopeOpen,   to: '/email-templates' },
  { label: 'Atajos rápidos',       icon: Lightning,      to: '/configuracion/atajos' },
  { label: 'Numeración docs',      icon: ListNumbers,    to: '/documentos/config' },
  // La marca en correos y formularios: logo, colores, remitente y su Brevo.
  { id: 'marca',        label: 'Marca',         icon: Palette, embedded: true },
  // País de entrada por subdominio de cada campus (#221).
  { id: 'paises',       label: 'Países por subdominio', icon: GlobeHemisphereWest, embedded: true },
  { id: 'integrations', label: 'Claves y variables', icon: Key, embedded: true },
  { id: 'avisos',       label: 'Avisos del sistema', icon: Megaphone, embedded: true },
  { id: 'security',     label: 'Seguridad',     icon: Lock, embedded: true },
];

// id = `service` válido en el backend (api_credentials.service enum).
const INTEGRATIONS = [
  { id: 'brevo',      name: 'Brevo',          desc: 'Email transaccional (welcome, set-password, recordatorios)', label: 'API Key' },
  { id: 'meta',       name: 'Meta Ads',       desc: 'Audiencias custom y tracking Facebook / Instagram',           label: 'Access Token' },
  { id: 'google_ads', name: 'Google Ads',     desc: 'Campañas Google. Token OAuth refresh',                       label: 'Refresh Token' },
  { id: 'stripe',     name: 'Stripe',         desc: 'Pagos online, MRR y churn',                                  label: 'Secret Key (sk_live_…)' },
  { id: 'claude',     name: 'Anthropic Claude', desc: 'Reportes generados con IA',                                label: 'API Key (sk-ant-…)' },
];

// De dónde sale la clave de cada servicio (#893), para el diálogo de alta/edición.
// Solo los 5 que hay en INTEGRATIONS — el resto de servicios de CRM (WooCommerce,
// Make, Moodle, GitHub…) no se dan de alta en esta pantalla.
const DE_DONDE = {
  brevo: {
    que: <>La clave con la que el CRM envía los correos transaccionales (bienvenida, recuperar contraseña, recordatorios) a través de Brevo.</>,
    pasos: [
      <>Entra a <EnlaceFuera href="https://app.brevo.com/settings/keys/api">app.brevo.com › Settings › SMTP &amp; API › API Keys</EnlaceFuera> con la cuenta de Brevo de ISEIE.</>,
      <>Pulsa <Ruta>Generate a new API key</Ruta>, ponle un nombre (por ejemplo «CRM») y cópiala: empieza por <code>xkeysib-</code> y solo se ve una vez.</>,
    ],
  },
  meta: {
    que: <>El token con el que el CRM lee las audiencias personalizadas y el seguimiento de anuncios de Meta (Facebook e Instagram).</>,
    pasos: [
      <>En <EnlaceFuera href="https://business.facebook.com/settings/system-users">business.facebook.com › Configuración del negocio › Usuarios del sistema</EnlaceFuera>, con un usuario del sistema de ISEIE.</>,
      <>Genera un <Ruta>token de acceso</Ruta> con permiso sobre las cuentas publicitarias y las páginas que use el CRM, y cópialo.</>,
    ],
  },
  google_ads: {
    que: <>El token con el que el CRM lee las campañas de Google Ads.</>,
    pasos: [
      <>Es un <Ruta>Refresh Token</Ruta> de OAuth de la cuenta de Google Ads de ISEIE: se saca siguiendo el asistente de la Google Ads API, no es una clave que se copie tal cual de una pantalla.</>,
    ],
  },
  stripe: {
    que: <>La clave con la que el CRM lee los cobros de Stripe para el panel global (MRR y churn de toda la red). No es la de cada campus: esa va en Integraciones del campus.</>,
    pasos: [
      <>En <EnlaceFuera href="https://dashboard.stripe.com/apikeys">dashboard.stripe.com/apikeys</EnlaceFuera>, pulsa <Ruta>Create restricted key</Ruta> con permiso de lectura en <Ruta>Balance</Ruta> y <Ruta>Charges</Ruta>; con esta clave el CRM no cobra ni devuelve nada.</>,
    ],
  },
  claude: {
    que: <>La clave con la que el CRM habla con el servicio de IA: la misma que en la tarjeta de arriba.</>,
    pasos: [
      <>Entra a <EnlaceFuera href="https://console.anthropic.com">console.anthropic.com › Settings › API keys</EnlaceFuera>, pulsa <Ruta>Create Key</Ruta> y cópiala (empieza por <code>sk-ant-</code>).</>,
    ],
  },
};

// Como se llama cada quien en la lista. Quien lleva las colaboraciones tiene rol
// de gestora por dentro —es el unico que la limita a ver solo lo suyo— pero
// llamarla «gestora» en pantalla es lo que hace que se le asignen prospectos.
// Se la llama por lo que hace.
const comoSeLlama = (u) =>
  (u?.gestor_colaboraciones ? 'colaboraciones' : u?.role);

// Pestañas que piden un permiso para leerse (gemela de CRM#880). Sin él, el
// servidor contesta 403: Usuarios y Disponibilidad leen `/users*` (users.view)
// y APIs globales lee `/credentials` (credentials.view). Antes se pintaban
// igual, y una gestora abría Configuración en Usuarios con tres peticiones
// fallidas detrás (`users`, `users/brevo-bloqueos`, `users/availability`), o
// veía las APIs «sin configurar» con un «Configurar» que acababa en 403.
// Las que no salen aquí no piden permiso para leerse.
// Diego, 21/11/2026 (gemela de CRM#979): la gestora tampoco ve «Roles y
// permisos» ni «Webhooks»; las dos piden su permiso en el servidor.
export const PERMISO_DE_PESTANA = {
  users: 'users.view',
  availability: 'users.view',
  integrations: 'credentials.view',
  avisos: 'avisos_sistema.view',
  roles: 'roles.view',
  webhooks: 'webhooks.view',
};

// Adónde va quien no puede abrir Usuarios: Seguridad no pide nada al servidor.
const PESTANA_SIN_PERMISO = 'security';

export default function SettingsPage() {
  const { user } = useAuth();
  const { can } = usePermission();
  const permitida = (id) => !PERMISO_DE_PESTANA[id] || can(PERMISO_DE_PESTANA[id]);
  const nav = NAV.filter((item) => !item.id || permitida(item.id));
  const [elegida, setTab] = useState('users');
  // Sin el permiso de la pestaña elegida (la de entrada es Usuarios), Seguridad.
  // Se calcula en cada pintado: si el mapa de permisos llega un instante
  // después, se pasa sola a Usuarios.
  const tab = permitida(elegida) ? elegida : PESTANA_SIN_PERMISO;

  const isAdmin = user?.role === 'superadmin' || user?.role === 'admin';

  return (
    <div className="space-y-6">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Configuración</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Ajustes del sistema y gestión de usuarios
          </p>
        </div>
        {!isAdmin && (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900">
            <WarningCircle size={11} weight="bold" />
            Solo lectura — necesitas rol admin
          </span>
        )}
      </header>

      {/* Layout: vertical nav (lateral) + content. En mobile la nav se vuelve horizontal arriba. */}
      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-4 lg:gap-6">
        {/* Nav interna */}
        <nav
          aria-label="Configuración"
          className="rounded-2xl border border-border bg-card p-2 lg:sticky lg:top-4 lg:self-start lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto"
        >
          <div className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible">
            {nav.map((item) => {
              const Icon = item.icon;
              const isActive = item.id === tab;

              if (item.to) {
                return (
                  <Link
                    key={item.label}
                    to={item.to}
                    className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] text-muted-foreground hover:text-foreground hover:bg-secondary/60 transition-colors whitespace-nowrap"
                  >
                    <Icon size={16} weight="duotone" className="flex-shrink-0" />
                    <span className="flex-1 truncate">{item.label}</span>
                    <ArrowSquareOut size={12} weight="bold" className="opacity-60 flex-shrink-0" />
                  </Link>
                );
              }

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-primary/10 text-primary font-semibold'
                      : 'text-muted-foreground hover:text-foreground hover:bg-secondary/60'
                  }`}
                >
                  <Icon size={16} weight="duotone" className="flex-shrink-0" />
                  <span className="flex-1 truncate text-left">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Content */}
        <div className="min-w-0 space-y-4">
          {tab === 'users' && (
            <UsersSection isAdmin={isAdmin} />
          )}
          {tab === 'availability' && (
            <AvailabilitySection />
          )}
          {tab === 'marca' && (
            <MarcaSection isAdmin={isAdmin} />
          )}
          {tab === 'paises' && (
            <PaisesPorCampus />
          )}
          {tab === 'integrations' && (
            <IntegrationsSection isAdmin={isAdmin} />
          )}
          {tab === 'avisos' && (
            <AvisosSection />
          )}
          {tab === 'security' && (
            <SecuritySection />
          )}
        </div>
      </div>
    </div>
  );
}

function SectionHeader({ title, subtitle, action }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

const ROLE_BADGE = {
  superadmin: 'bg-violet-100 text-violet-800 dark:bg-violet-950/40 dark:text-violet-300',
  admin: 'bg-blue-100 text-blue-800 dark:bg-blue-950/40 dark:text-blue-300',
  gestor: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
  soporte: 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
  colaborador: 'bg-sky-100 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300',
};

function UsersSection({ isAdmin }) {
  const { projects, user: me } = useAuth();
  // Las empresas, para dar una entera a un admin (#220). Solo el super admin:
  // al resto el servidor no se lo deja guardar, así que ni se piden.
  const esSuperadmin = me?.role === 'superadmin';
  const [empresas, setEmpresas] = useState(undefined);
  useEffect(() => {
    if (!esSuperadmin) return;
    client.get('/projects/sociedades')
      .then((r) => setEmpresas((r?.data || []).map((e) => ({ id: Number(e.id), razon_social: e.razon_social }))))
      .catch(() => setEmpresas(undefined));
  }, [esSuperadmin]);
  const confirm = useConfirm();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showInvite, setShowInvite] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const { can } = usePermission();
  // Correos que Brevo no entrega (migración 290). Si falla o está apagado, sin
  // marcas: la lista sigue igual.
  const [bloqueosBrevo, setBloqueosBrevo] = useState(() => new Map());
  // Si la revisión de Brevo está encendida en este servidor («Ver cómo funciona»,
  // gemela de CRM#856). null mientras no se sabe; si no contesta, apagada.
  const [brevoActivo, setBrevoActivo] = useState(null);
  function cargarBloqueosBrevo() {
    listBrevoBloqueos()
      .then((r) => { setBloqueosBrevo(porPersona(r.bloqueos)); setBrevoActivo(r.activo); })
      .catch(() => { setBloqueosBrevo(new Map()); setBrevoActivo(false); });
  }
  useEffect(() => { cargarBloqueosBrevo(); }, []);
  async function desbloquearEnBrevo(u) {
    try {
      await desbloquearBrevo(u.id);
      toast({
        title: 'Desbloqueado en Brevo',
        description: `Los correos del CRM vuelven a salir hacia ${u.email}. Si el buzón no existe, Brevo lo volverá a bloquear.`,
      });
      cargarBloqueosBrevo();
    } catch (e) {
      toast({ title: 'No se pudo desbloquear', description: e?.data?.error || e?.message, variant: 'destructive' });
    }
  }

  async function load() {
    setLoading(true);
    try {
      const res = await client.get('/users?limit=100&incluirTodos=true');
      setUsers(res?.data || []);
    } catch (e) {
      toast({ title: 'Error', description: e?.data?.error || 'No se pudieron cargar los usuarios', variant: 'destructive' });
    } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);
  // Sin la migración 203 el listado trae `empresa_ids: null` en todos.
  const faltaMigracionEmpresas = users.length > 0 && users.every((u) => u.empresa_ids == null);

  async function toggleActive(u) {
    const activar = !u.active;
    if (!(await confirm({
      title: activar ? 'Reactivar usuario' : 'Desactivar usuario',
      message: `¿${activar ? 'Reactivar' : 'Desactivar'} a ${u.nombre}? ${activar ? '' : 'No podrá iniciar sesión ni recibir leads.'}`,
      tone: activar ? 'default' : 'destructive',
      confirmLabel: activar ? 'Reactivar' : 'Desactivar',
    }))) return;
    try {
      if (activar) await client.patch(`/users/${u.id}/reactivate`, {});
      else await client.delete(`/users/${u.id}`);
      toast({ title: activar ? '✓ Reactivado' : '✓ Desactivado' });
      await load();
    } catch (e) {
      toast({ title: 'Error', description: e?.data?.error || e?.message, variant: 'destructive' });
    }
  }

  return (
    <section className="space-y-4">
      <SectionHeader
        title="Usuarios"
        subtitle="Invita gestores, admins y soporte. Cada uno con su rol y disponibilidad."
        action={
          <div className="flex flex-wrap items-center justify-end gap-2">
          {/* Probar los correos bloqueados en Brevo (gemela de CRM#856): solo al pulsarlo. */}
          {brevoActivo !== null && <VerComoFunciona id="brevo-bloqueados" apagada={!brevoActivo} />}
          <button
            onClick={() => setShowInvite(true)}
            disabled={!isAdmin}
            title={!isAdmin ? 'Necesitas rol admin' : undefined}
            className="flex-shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus size={14} weight="bold" />
            Invitar usuario
          </button>
          </div>
        }
      />

      {loading ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">Cargando…</div>
      ) : users.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center">
          <div className="w-12 h-12 rounded-lg bg-muted flex items-center justify-center mx-auto mb-3">
            <Users size={22} weight="duotone" className="text-muted-foreground" />
          </div>
          <h3 className="font-semibold mb-1">Sin usuarios todavía</h3>
          <p className="text-sm text-muted-foreground max-w-sm mx-auto mb-4">
            Cuando invites usuarios aparecerán aquí con su rol y disponibilidad.
          </p>
        </div>
      ) : (
        // Con un correo largo o la pantalla estrecha, la tabla se desplaza dentro
        // de su caja y «Editar» / «Desactivar» no se cortan (#221 de MultiCRM,
        // gemela ISEIE #202).
        <div className="rounded-2xl border border-border bg-card overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="bg-muted/50 border-b border-border">
              <tr>
                <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground">Usuario</th>
                <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground">Rol</th>
                <th className="px-4 py-2.5 text-left text-xs font-medium text-muted-foreground">Estado</th>
                {isAdmin && <th className="px-4 py-2.5 text-right text-xs font-medium text-muted-foreground">Acciones</th>}
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id} className={`border-b border-border last:border-0 ${!u.active ? 'opacity-50' : ''}`}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold shrink-0">
                        {String(u.nombre || '?').trim().charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="font-medium truncate">{u.nombre}</div>
                        <div className="text-xs text-muted-foreground truncate">{u.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${ROLE_BADGE[u.role] || 'bg-muted'}`}>
                      <ShieldCheck size={10} weight="bold" /> {comoSeLlama(u)}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`text-[11px] font-semibold ${u.active ? 'text-emerald-600' : 'text-muted-foreground'}`}>
                      {u.active ? 'Activo' : 'Inactivo'}
                    </span>
                    {bloqueosBrevo.get(u.id) && (
                      <span data-recorrido="brevo-marca" className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-destructive" title={textoDelBloqueo(bloqueosBrevo.get(u.id))}>
                        <span className="w-1.5 h-1.5 rounded-full bg-destructive flex-shrink-0" />
                        Correo bloqueado en Brevo
                      </span>
                    )}
                  </td>
                  {isAdmin && (
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {u.role !== 'superadmin' && (
                        <div className="inline-flex gap-1.5">
                          <button onClick={() => setEditingUser(u)}
                            className="text-xs font-medium px-2.5 py-1 rounded border border-border hover:bg-muted">
                            Editar
                          </button>
                          <button onClick={() => toggleActive(u)}
                            className="text-xs font-medium px-2.5 py-1 rounded border border-border hover:bg-muted">
                            {u.active ? 'Desactivar' : 'Reactivar'}
                          </button>
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showInvite && (
        <InviteUserModal
          projects={projects || []}
          empresas={esSuperadmin ? empresas : undefined}
          faltaMigracionEmpresas={faltaMigracionEmpresas}
          onClose={() => setShowInvite(false)}
          onCreated={() => { setShowInvite(false); load(); }}
        />
      )}
      {editingUser && (
        <EditUserModal
          user={editingUser}
          projects={projects || []}
          empresas={esSuperadmin ? empresas : undefined}
          faltaMigracionEmpresas={faltaMigracionEmpresas}
          bloqueoBrevo={bloqueosBrevo.get(editingUser.id) || null}
          onDesbloquearBrevo={can('users.brevo_desbloquear') ? () => desbloquearEnBrevo(editingUser) : undefined}
          verCambiosDeCorreo={can('users.cambios_correo')}
          onClose={() => setEditingUser(null)}
          onSaved={() => { setEditingUser(null); load(); }}
        />
      )}
    </section>
  );
}

export function EditUserModal({ user, projects, onClose, onSaved, empresas, faltaMigracionEmpresas = false, bloqueoBrevo = null, onDesbloquearBrevo, verCambiosDeCorreo = false }) {
  const { user: me } = useAuth();
  const { can } = usePermission();
  const isSuperadmin = me?.role === 'superadmin';
  const [nombre, setNombre] = useState(user.nombre || '');
  // El correo de otro, solo el super admin (#248).
  const [email, setEmail] = useState(user.email || '');
  const [reenviarEnlace, setReenviarEnlace] = useState(false);
  const cambiaElCorreo = isSuperadmin && email.trim().toLowerCase() !== String(user.email || '').toLowerCase();
  const [role, setRole] = useState(user.role || 'gestor');
  // Los roles de MAS. Solo suman permisos.
  const [rolesExtra, setRolesExtra] = useState(Array.isArray(user.roles_extra) ? user.roles_extra : []);
  // Facturación y fechas de facturas ya no son casillas de aquí (#230, gemela de
  // CRM#423): son permisos del catálogo y se dan en el apartado «Permisos» de la ficha, con su
  // registro de quién y cuándo.
  const [phone, setPhone] = useState(user.whatsapp_phone || '');
  const [assigned, setAssigned] = useState(() => {
    const m = {};
    (user.projects || []).forEach((p) => { m[p.projectId ?? p.project_id] = !!(p.recibeLeads ?? p.recibe_leads); });
    return m;
  });
  const [newPass, setNewPass] = useState('');
  const [newPass2, setNewPass2] = useState('');
  const [saving, setSaving] = useState(false);
  const [savingPass, setSavingPass] = useState(false);
  // Escape cierra, como los demás formularios (#106).
  useEscapeKey(onClose);
  // Las empresas enteras (#220). Diego, 10/10: «Un admin puede tener los
  // proyectos futuros, pero de SU empresa». Solo las da el super admin.
  const puedeDarEmpresas = Array.isArray(empresas) && !faltaMigracionEmpresas;
  const [empresasEnteras, setEmpresasEnteras] = useState(Array.isArray(user.empresa_ids) ? user.empresa_ids : []);
  // El colaborador también tiene empresa, sin campus (equipo de desarrollo, 26/10/2026).
  const esColaborador = role === 'colaborador' || (rolesExtra || []).includes('colaborador');
  const llevaEmpresa = role === 'admin' || esColaborador;
  // Al marcarla se marcan ya sus campus de hoy (es lo que guardará el
  // servidor). Al quitarla NO se desmarcan: conserva lo que tiene. Al
  // colaborador no: la empresa no le da campus.
  function alternarEmpresa(issuerId) {
    const entera = empresasEnteras.includes(issuerId);
    setEmpresasEnteras((prev) => (entera ? prev.filter((x) => x !== issuerId) : [...prev, issuerId]));
    if (!entera && role === 'admin') {
      const ids = projects.filter((p) => Number(p.sociedad_emisora_id) === issuerId).map((p) => p.id);
      setAssigned((a) => marcarVarios(a, ids, true));
    }
  }

  function toggleProject(pid) {
    setAssigned((a) => {
      const next = { ...a };
      if (pid in next) delete next[pid]; else next[pid] = false;
      return next;
    });
  }

  async function save() {
    // Lo que falta o está mal, en un solo aviso que dice dónde (#106).
    const faltan = [];
    if (!nombre.trim()) faltan.push({ title: 'Falta el nombre', description: 'Escríbelo en «Nombre».', que: 'el nombre en «Nombre»' });
    else if (nombre.trim().length < 2) faltan.push({ title: 'Nombre demasiado corto', description: 'En «Nombre», al menos 2 caracteres.', que: 'un nombre de al menos 2 letras en «Nombre»' });
    const falta = avisoDeLoQueFalta(faltan);
    if (falta) { toast(falta); return; }
    const projList = Object.entries(assigned).map(([projectId, recibeLeads]) => ({ projectId: Number(projectId), recibeLeads: !!recibeLeads }));
    // El correo solo si ha cambiado, y solo lo cambia el super admin (#248). Antes
    // de guardar, lo que supone: sobre todo si recibe prospectos por Make.
    const correoNuevo = email.trim().toLowerCase();
    const cambiaCorreo = isSuperadmin && correoNuevo !== String(user.email || '').toLowerCase();
    if (cambiaCorreo) {
      if (!EMAIL_RE.test(correoNuevo)) {
        toast({ title: 'Email no válido', description: 'Escríbelo en «Email» como nombre@dominio.com.', variant: 'destructive' });
        return;
      }
      const aviso = await avisoCambioCorreo(user.id).catch(() => null);
      if (!window.confirm(confirmacionCambioCorreo(user.nombre, user.email, correoNuevo, aviso))) return;
    }
    setSaving(true);
    try {
      await client.patch(`/users/${user.id}`, {
        nombre: nombre.trim(), role, roles_extra: rolesExtra.filter((r) => r !== role),
        ...(cambiaCorreo ? { email: correoNuevo, reenviarEnlace: reenviarEnlace && user.role !== 'tutor' } : {}),
        projects: projList, whatsapp_phone: phone.trim(),
        // Las empresas enteras (#220), solo si las ha podido tocar. Para otro
        // rol que no sea admin ni colaborador van vacías: una gestora no tiene empresa.
        ...(puedeDarEmpresas ? { empresaIds: llevaEmpresa ? empresasEnteras : [] } : {}),
      });
      toast(cambiaCorreo
        ? { title: '✓ Guardado', description: `${nombre.trim()} entra ahora con ${correoNuevo}. Una sesión que ya tuviera abierta puede seguir hasta 8 horas.` }
        : { title: '✓ Guardado' });
      onSaved();
    } catch (e) {
      // Un rol que quien guarda no puede dar (gemela de CRM#644): qué rol quitar, no solo el «no».
      const sinPermiso = mensajeNoLoTienes(e, { role, roles_extra: rolesExtra });
      toast(sinPermiso
        ? { title: 'Ese rol no lo puedes dar', description: sinPermiso, variant: 'destructive' }
        : { title: 'Error', description: e?.data?.error || e?.message, variant: 'destructive' });
    } finally { setSaving(false); }
  }

  async function changePassword() {
    // Las reglas de «Establece tu contraseña», y repetida (#248).
    const problema = problemaDeContrasena(newPass, newPass2);
    if (problema) { toast({ title: 'Revisa la contraseña', description: problema, variant: 'destructive' }); return; }
    setSavingPass(true);
    try {
      await client.patch(`/users/${user.id}/password`, { password: newPass, confirmPassword: newPass2 });
      toast({ title: '✓ Contraseña actualizada', description: `${user.nombre} deberá entrar con la nueva contraseña. Una sesión que ya tuviera abierta puede seguir hasta 8 horas.` });
      setNewPass('');
      setNewPass2('');
    } catch (e) {
      toast({ title: 'Error', description: e?.data?.error || e?.message, variant: 'destructive' });
    } finally { setSavingPass(false); }
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div data-recorrido="ficha-usuario" className="relative bg-card rounded-xl border border-border w-full max-w-md p-5 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-semibold">Editar usuario</h3>
            <p className="text-xs text-muted-foreground">{user.email}</p>
          </div>
          <button onClick={onClose} className="p-1 rounded hover:bg-muted"><X size={16} weight="bold" /></button>
        </div>
        {bloqueoBrevo && <BrevoBloqueoAviso bloqueo={bloqueoBrevo} onDesbloquear={onDesbloquearBrevo} />}
        <div className="space-y-3">
          <div>
            <label htmlFor="edit-user-nombre" className="text-xs text-muted-foreground mb-1 block">Nombre</label>
            <input id="edit-user-nombre" autoComplete="off" value={nombre} onChange={(e) => setNombre(e.target.value)} className="w-full h-9 px-3 rounded-md border border-border bg-background text-sm" />
          </div>
          <div>
            <label htmlFor="edit-user-email" className="text-xs text-muted-foreground mb-1 block">Email</label>
            <input id="edit-user-email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} type="email" maxLength={255}
              readOnly={!isSuperadmin} disabled={!isSuperadmin}
              className={`w-full h-9 px-3 rounded-md border border-border bg-background text-sm ${isSuperadmin ? '' : 'opacity-60 cursor-not-allowed'}`} />
            <p className="text-[10px] text-muted-foreground mt-1">
              {isSuperadmin
                ? 'Es con lo que entra: al cambiarlo, con el viejo ya no podrá (una sesión que ya tuviera abierta puede seguir hasta 8 horas). Se le avisa por correo en la dirección vieja. Si recibe prospectos por Make, cámbialo también allí.'
                : 'Solo un superadmin puede cambiar el correo.'}
            </p>
            {/* «Reenviar enlace de acceso» al correo nuevo (#246). A un tutor no le
                sale ningún correo mientras siga el freno: se dice en vez de esconderlo. */}
            {cambiaElCorreo && (user.role === 'tutor' ? (
              <p className="text-[10px] text-muted-foreground mt-1">
                A los tutores no se les manda ningún correo por ahora: si lo necesita, ponle tú una contraseña abajo y pásasela.
              </p>
            ) : (
              <label className="mt-1.5 flex items-start gap-2 text-xs cursor-pointer">
                <input type="checkbox" checked={reenviarEnlace} onChange={(e) => setReenviarEnlace(e.target.checked)} className="mt-0.5" />
                <span>
                  Reenviar enlace de acceso
                  <span className="block text-[10px] text-muted-foreground">Le llega a la dirección nueva para poner su contraseña.</span>
                </span>
              </label>
            ))}
          </div>
          <div>
            <label htmlFor="editar-usuario-rol" className="text-xs text-muted-foreground mb-1 block">Rol</label>
            {/* El desplegable del CRM, no el del navegador (#106). «Colaborador» es el
                del tablero de tareas (#210) y «Tutor redactor» el de CRM-ISEIE#420. */}
            <Select
              id="editar-usuario-rol"
              value={role}
              onChange={setRole}
              ariaLabel="Rol"
              options={[
                { value: 'gestor', label: 'Gestor' },
                // CRM-ISEIE#761: lo de una gestora y lo de su equipo comercial (se elige más abajo).
                { value: 'lider_equipo', label: 'Líder de equipo' },
                { value: 'admin', label: 'Admin' },
                { value: 'soporte', label: 'Soporte' },
                { value: 'colaborador', label: 'Colaborador' },
                { value: 'tutor_redactor', label: 'Tutor redactor' },
                // Un rol que no está en la lista (super admin, tutor…): se enseña el suyo, no un hueco.
                ...(['gestor', 'lider_equipo', 'admin', 'soporte', 'colaborador', 'tutor_redactor'].includes(role) ? [] : [{ value: role, label: NOMBRE_ROL[role] || role }]),
              ]}
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Y además es…</label>
            {/* Mas de un rol por persona: quien lleva prospectos y ademas da
                clase no tiene que elegir. Solo SUMAN permisos; el principal
                sigue siendo el de arriba. */}
            <div className="flex flex-wrap gap-1.5">
              {['gestor', 'lider_equipo', 'admin', 'soporte', 'tutor', 'colaborador', 'tutor_redactor'].filter((r) => r !== role).map((r) => {
                const puesto = rolesExtra.includes(r);
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRolesExtra((prev) => prev.includes(r) ? prev.filter((x) => x !== r) : [...prev, r])}
                    aria-pressed={puesto}
                    className={'rounded-md border px-2.5 py-1 text-xs transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40 '
                      + (puesto ? 'border-primary bg-primary/10 font-semibold text-primary' : 'border-border hover:bg-muted')}
                  >
                    {r === 'gestor' ? 'Gestor' : r === 'lider_equipo' ? 'Líder de equipo' : r === 'admin' ? 'Admin' : r === 'soporte' ? 'Soporte' : r === 'colaborador' ? 'Colaborador' : r === 'tutor_redactor' ? 'Tutor redactor' : 'Tutor'}
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] text-muted-foreground mt-1">
              Opcional. Suma los permisos de otro rol sin perder los de este.
            </p>
          </div>
          <div>
            <label htmlFor="edit-user-tel" className="text-xs text-muted-foreground mb-1 block">Teléfono (WhatsApp)</label>
            <input id="edit-user-tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+34 600 000 000" className="w-full h-9 px-3 rounded-md border border-border bg-background text-sm" />
            <p className="text-[10px] text-muted-foreground mt-1">Se usa para el widget de WhatsApp y el contacto del gestor.</p>
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Proyectos asignados</label>
            {/* Agrupados por empresa, con «Marcar todos» y, para un admin, la
                empresa entera con los campus que se creen (#220). */}
            <CampusPorEmpresa
              projects={projects}
              assigned={assigned}
              role={role}
              onToggle={toggleProject}
              onSetRecibe={(pid, v) => setAssigned((a) => ({ ...a, [pid]: v }))}
              onSetMany={(ids, marcar) => setAssigned((a) => marcarVarios(a, ids, marcar))}
              empresas={empresas}
              empresasEnteras={empresasEnteras}
              onToggleEmpresa={empresas ? alternarEmpresa : undefined}
              faltaMigracion={faltaMigracionEmpresas}
              esColaborador={esColaborador}
            />
          </div>
        </div>

        {/* Todo lo que puede hacer y de dónde le viene (#230, gemela de CRM#423),
            siempre a la vista en su ficha (gemela de CRM#698/#752): su rol, su rol
            a medida o una excepción suya, y ahí mismo se le cambian (cada cambio
            se guarda al momento). */}
        <div className="rounded-lg border border-border p-3">
          <PermisosDePersona userId={user.id} enLinea />
        </div>
        <EquipoComercial userId={user.id} />
        {/* Quien usa «Mi campus» y su cuenta de Moodle no lleva su correo del CRM (CRM-ISEIE#882, gemela de CRM#1263). */}
        {can('users.edit') && <CuentaMoodlePorCampus userId={user.id} nombre={user.nombre} />}
        {/* Sus cursos de Moodle, con su rol y si cuenta como tutora (#1018, gemela de CRM#1426). Solo si da clase. */}
        {can('tutores.cursos_moodle') && [role, ...(rolesExtra || [])].some((r) => ROLES_DE_TUTOR.includes(r)) && (
          <CursosMoodleDelTutor tutorId={user.id} className="rounded-lg border border-border p-3" />
        )}
        {/* Si dice «no me llega el código» (#833, gemela de CRM#1199): si lo pidió, a qué dirección y hasta cuándo. */}
        {verCambiosDeCorreo && <CambioDeCorreo userId={user.id} />}

        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="h-9 px-4 rounded-md border border-border text-sm font-medium hover:bg-muted">Cancelar</button>
          <button onClick={save} disabled={saving} className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
            {saving ? 'Guardando…' : 'Guardar'}
          </button>
        </div>

        {/* El superadmin, a cualquiera; el admin, a los tutores de sus campus (#246; Diego, 09/12). */}
        {can('users.contrasena') && (isSuperadmin || esCuentaDeTutor(user)) && (
          <div className="border-t border-border pt-4 space-y-2">
            <label className="text-xs font-semibold flex items-center gap-1.5"><Key size={12} weight="bold" /> Cambiar contraseña</label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input type="text" value={newPass} onChange={(e) => setNewPass(e.target.value)} placeholder="Nueva contraseña" autoComplete="new-password" className="flex-1 min-w-0 h-9 px-3 rounded-md border border-border bg-background text-sm font-mono" />
              <input type="text" value={newPass2} onChange={(e) => setNewPass2(e.target.value)} placeholder="Repítela" aria-label="Repite la contraseña" autoComplete="new-password" className="flex-1 min-w-0 h-9 px-3 rounded-md border border-border bg-background text-sm font-mono" />
              <button onClick={changePassword} disabled={savingPass || !newPass || !newPass2} className="h-9 px-3 rounded-md border border-border text-sm font-medium hover:bg-muted disabled:opacity-50 whitespace-nowrap">
                {savingPass ? '…' : 'Cambiar'}
              </button>
            </div>
            <p className="text-[10px] text-muted-foreground">Mínimo 8 caracteres, con una mayúscula y un número. Se la comunicas tú al usuario. Al cambiarla, con la anterior ya no entra; una sesión que ya tuviera abierta puede seguir hasta 8 horas.</p>
          </div>
        )}
      </div>
    </div>
  );
}

// Los roles que se ofrecen al invitar, con lo que hace cada uno.
const ROLES_ALTA = [
  ['gestor', 'Gestor — solo sus proyectos y leads'],
  ['lider_equipo', 'Líder de equipo — lo suyo y lo de las gestoras de su equipo, sin administración'],
  ['admin', 'Admin — acceso operativo completo'],
  ['soporte', 'Soporte — tickets y consultas'],
  ['colaborador', 'Colaborador — solo su tablero de Tareas'],
  ['tutor_redactor', 'Tutor redactor — su tablero, su factura, sus consultas y sus cursos'],
];

export function InviteUserModal({ projects, onClose, onCreated, empresas, faltaMigracionEmpresas = false }) {
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('gestor');
  const [assigned, setAssigned] = useState({}); // { [projectId]: recibeLeads }
  const [saving, setSaving] = useState(false);
  // Las excepciones de permisos que van con el alta (gemela de CRM#698): se
  // crean en la misma operación que el usuario.
  const [excepciones, setExcepciones] = useState({});
  // Escape cierra, como los demás formularios (#106).
  useEscapeKey(onClose);
  // Qué roles puede dar quien invita (gemela de CRM#644: Tony, cinco altas
  // rechazadas por elegir «Soporte» sin saber por qué). Si la lista no llega,
  // el formulario sigue como antes y decide el servidor.
  const [asignables, setAsignables] = useState(null);
  useEffect(() => {
    let vivo = true;
    listRolesAsignables().then((l) => { if (vivo) setAsignables(l); }).catch(() => {});
    return () => { vivo = false; };
  }, []);
  const filaDe = porRol(asignables);
  const motivoPrincipal = (r) => motivoNoAsignable(filaDe[r]?.principal);
  // Las empresas enteras (#220). Diego, 10/10: «Un admin puede tener los
  // proyectos futuros, pero de SU empresa». Solo las da el super admin.
  const puedeDarEmpresas = Array.isArray(empresas) && !faltaMigracionEmpresas;
  const [empresasEnteras, setEmpresasEnteras] = useState([]);
  // Al marcarla se marcan ya sus campus de hoy (es lo que guardará el
  // servidor). Al quitarla NO se desmarcan: conserva lo que tiene. Al
  // colaborador no: la empresa no le da campus (26/10/2026).
  function alternarEmpresa(issuerId) {
    const entera = empresasEnteras.includes(issuerId);
    setEmpresasEnteras((prev) => (entera ? prev.filter((x) => x !== issuerId) : [...prev, issuerId]));
    if (!entera && role === 'admin') {
      const ids = projects.filter((p) => Number(p.sociedad_emisora_id) === issuerId).map((p) => p.id);
      setAssigned((a) => marcarVarios(a, ids, true));
    }
  }

  function toggleProject(pid) {
    setAssigned((a) => {
      const next = { ...a };
      if (pid in next) delete next[pid]; else next[pid] = false;
      return next;
    });
  }

  async function submit() {
    if (motivoPrincipal(role)) {
      toast({ title: 'Ese rol no lo puedes dar', description: `Elige otro rol en lugar de «${NOMBRE_ROL[role] ?? role}»: le daría permisos que tú no tienes. Si de verdad lo necesita, pídeselo a un superadmin.`, variant: 'destructive' });
      return;
    }
    const projList = Object.entries(assigned).map(([projectId, recibeLeads]) => ({ projectId: Number(projectId), recibeLeads: !!recibeLeads }));
    // Un admin o una gestora sin campus entraría a un CRM vacío (#220). Al
    // admin le vale una empresa entera; a la gestora, no.
    const conEmpresa = (role === 'admin' || role === 'colaborador') && puedeDarEmpresas && empresasEnteras.length > 0;
    // Todo lo que falta o está mal, de una vez y diciendo dónde (#106).
    const faltan = [];
    if (!nombre.trim()) faltan.push({ title: 'Falta el nombre', description: 'Escríbelo en «Nombre y apellido».', que: 'el nombre en «Nombre y apellido»' });
    else if (nombre.trim().length < 2) faltan.push({ title: 'Nombre demasiado corto', description: 'En «Nombre y apellido», al menos 2 caracteres.', que: 'un nombre de al menos 2 letras en «Nombre y apellido»' });
    if (!email.trim()) faltan.push({ title: 'Falta el email', description: 'Escríbelo en «Email» como nombre@dominio.com.', que: 'el email en «Email»' });
    else if (!EMAIL_RE.test(email.trim())) faltan.push({ title: 'Email no válido', description: 'Escríbelo en «Email» como nombre@dominio.com.', que: 'un email válido en «Email» (nombre@dominio.com)' });
    if (['admin', 'gestor', 'lider_equipo'].includes(role) && projList.length === 0 && !conEmpresa) {
      faltan.push({
        title: 'Falta el campus',
        description: role === 'admin' && puedeDarEmpresas ? 'Marca al menos un campus o una empresa entera.' : 'Marca al menos un campus.',
        que: 'al menos un campus en «Proyectos asignados»',
      });
    }
    const falta = avisoDeLoQueFalta(faltan);
    if (falta) { toast(falta); return; }
    setSaving(true);
    try {
      await client.post('/users', {
        nombre: nombre.trim(), email: email.trim().toLowerCase(), role, projects: projList,
        ...(conEmpresa ? { empresaIds: empresasEnteras } : {}),
        ...(Object.keys(excepciones).length ? { excepciones } : {}),
      });
      toast({ title: '✓ Usuario invitado', description: 'Se le envió un email para crear su contraseña.' });
      onCreated();
    } catch (e) {
      const sinPermiso = mensajeNoLoTienes(e, { role });
      toast(sinPermiso
        ? { title: 'Ese rol no lo puedes dar', description: sinPermiso, variant: 'destructive' }
        : { title: 'Error', description: e?.data?.error || e?.message || 'No se pudo crear el usuario', variant: 'destructive' });
    } finally { setSaving(false); }
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-card rounded-xl border border-border w-full max-w-md p-5 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">Invitar usuario</h3>
          <button onClick={onClose} className="p-1 rounded hover:bg-muted"><X size={16} weight="bold" /></button>
        </div>
        <div className="space-y-3">
          <div>
            <label htmlFor="invite-user-nombre" className="text-xs text-muted-foreground mb-1 block">Nombre y apellido *</label>
            <input id="invite-user-nombre" autoComplete="off" value={nombre} onChange={(e) => setNombre(e.target.value)} className="w-full h-9 px-3 rounded-md border border-border bg-background text-sm" placeholder="Ej: Fabiola Comercial" />
          </div>
          <div>
            <label htmlFor="invite-user-email" className="text-xs text-muted-foreground mb-1 block">Email *</label>
            <input id="invite-user-email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} type="email" className="w-full h-9 px-3 rounded-md border border-border bg-background text-sm" placeholder="persona@empresa.com" />
          </div>
          <div>
            <label htmlFor="invitar-rol" className="text-xs text-muted-foreground mb-1 block">Rol *</label>
            {/* El desplegable del CRM, no el del navegador (#106). El rol que no se puede
                dar sale en la lista, desactivado y diciéndolo. */}
            <Select
              id="invitar-rol"
              value={role}
              onChange={setRole}
              ariaLabel="Rol *"
              options={ROLES_ALTA.map(([v, texto]) => ({
                value: v,
                label: motivoPrincipal(v) ? `${NOMBRE_ROL[v]} (no puedes darlo)` : texto,
                disabled: !!motivoPrincipal(v),
              }))}
            />
            {/* Los roles que no se pueden dar, con su porqué, a la vista sin abrir la lista. */}
            {ROLES_ALTA.some(([v]) => motivoPrincipal(v)) && (
              <ul className="mt-1 space-y-1 text-[10px] text-muted-foreground">
                {ROLES_ALTA.filter(([v]) => motivoPrincipal(v)).map(([v]) => (
                  <li key={v} data-testid={`rol-no-asignable-${v}`}>
                    <span className="font-medium text-foreground/80">{NOMBRE_ROL[v]}.</span> {motivoPrincipal(v)}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <label className="text-xs text-muted-foreground mb-1 block">Proyectos asignados{['admin', 'gestor', 'lider_equipo'].includes(role) && ' *'}</label>
            {/* Agrupados por empresa, con «Marcar todos» y, para un admin, la
                empresa entera con los campus que se creen (#220). */}
            <CampusPorEmpresa
              projects={projects}
              assigned={assigned}
              role={role}
              onToggle={toggleProject}
              onSetRecibe={(pid, v) => setAssigned((a) => ({ ...a, [pid]: v }))}
              onSetMany={(ids, marcar) => setAssigned((a) => marcarVarios(a, ids, marcar))}
              empresas={empresas}
              empresasEnteras={empresasEnteras}
              onToggleEmpresa={empresas ? alternarEmpresa : undefined}
              faltaMigracion={faltaMigracionEmpresas}
              esColaborador={role === 'colaborador'}
            />
          </div>
        </div>
        {/* Lo que trae el rol, con sus excepciones antes de crearla (gemela de CRM#698). */}
        <div className="rounded-lg border border-border p-3">
          <PermisosDelAlta role={role} rolesExtra={[]}
            projectIds={Object.keys(assigned).map(Number)}
            excepciones={excepciones} onCambiar={setExcepciones} />
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="h-9 px-4 rounded-md border border-border text-sm font-medium hover:bg-muted">Cancelar</button>
          <button onClick={submit} disabled={saving} className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
            {saving ? 'Invitando…' : 'Invitar'}
          </button>
        </div>
      </div>
    </div>
  );
}

function AvailabilitySection() {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(null); // userId con bloques abiertos
  const [blocks, setBlocks] = useState({}); // {userId: [block...]}
  const [newBlock, setNewBlock] = useState({ fecha_inicio: '', fecha_fin: '', motivo: '' });
  const confirm = useConfirm();

  async function load() {
    setLoading(true);
    try {
      const res = await client.get('/users/availability');
      setUsers(res?.data || []);
    } catch (err) {
      if (err?.status !== 403) toast({ title: 'Error cargando disponibilidad', description: err?.message, variant: 'destructive' });
    } finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  async function toggle(user, value) {
    let motivo = null;
    if (!value) {
      motivo = window.prompt('¿Motivo? (opcional)', user.unavailable_reason || '');
      if (motivo === null) return; // cancelado
    }
    try {
      await client.patch(`/users/${user.id}/availability`, { is_available: value, motivo: motivo || null });
      toast({ title: value ? 'Gestor disponible' : 'Gestor pausado', description: user.nombre });
      await load();
    } catch (err) {
      toast({ title: 'Error', description: err?.message, variant: 'destructive' });
    }
  }

  async function toggleDeparture(user) {
    const marcando = !user.ya_no_trabaja_aqui;
    const ok = await confirm({
      title: marcando ? 'Ya no trabaja aquí' : 'Deshacer baja',
      message: marcando
        ? `${user.nombre} deja de recibir prospectos, sale de rankings/"Cómo voy" y de los filtros de gestora. Su cuenta sigue activa (puede iniciar sesión) y sus ventas/prospectos ya asignados no se reasignan.`
        : `${user.nombre} vuelve a aparecer en rankings y filtros. No recibirá prospectos nuevos hasta que también lo actives en "Activo/Pausado".`,
      tone: marcando ? 'destructive' : 'default',
      confirmLabel: marcando ? 'Marcar' : 'Deshacer',
    });
    if (!ok) return;
    try {
      await client.patch(`/users/${user.id}/ya-no-trabaja`, { ya_no_trabaja_aqui: marcando });
      toast({ title: marcando ? 'Marcado: ya no trabaja aquí' : 'Baja deshecha', description: user.nombre });
      await load();
    } catch (err) {
      toast({ title: 'Error', description: err?.message, variant: 'destructive' });
    }
  }

  async function loadBlocks(userId) {
    try {
      const res = await client.get(`/users/${userId}/availability-blocks`);
      setBlocks((b) => ({ ...b, [userId]: res?.data || [] }));
    } catch { /* */ }
  }

  function toggleExpand(userId) {
    if (expanded === userId) { setExpanded(null); return; }
    setExpanded(userId);
    if (!blocks[userId]) loadBlocks(userId);
    setNewBlock({ fecha_inicio: '', fecha_fin: '', motivo: '' });
  }

  async function addBlock(userId) {
    if (!newBlock.fecha_inicio || !newBlock.fecha_fin) {
      toast({ title: 'Faltan fechas', variant: 'destructive' });
      return;
    }
    try {
      await client.post(`/users/${userId}/availability-blocks`, newBlock);
      toast({ title: 'Bloque añadido' });
      setNewBlock({ fecha_inicio: '', fecha_fin: '', motivo: '' });
      await loadBlocks(userId);
      await load();
    } catch (err) {
      toast({ title: 'No se pudo añadir', description: err?.message, variant: 'destructive' });
    }
  }

  async function deleteBlock(userId, blockId) {
    if (!(await confirm({ title: 'Eliminar bloque', message: '¿Eliminar este bloque?', tone: 'destructive', confirmLabel: 'Eliminar' }))) return;
    try {
      await client.delete(`/users/availability-blocks/${blockId}`);
      toast({ title: 'Bloque eliminado' });
      await loadBlocks(userId);
      await load();
    } catch (err) {
      toast({ title: 'No se pudo eliminar', description: err?.message, variant: 'destructive' });
    }
  }

  function fmtDate(d) {
    if (!d) return '—';
    return new Date(d + 'T00:00:00').toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  return (
    <section className="space-y-4">
      <SectionHeader
        title="Disponibilidad"
        subtitle="Gestores que reciben leads vía round-robin. Pausa a un gestor o programa bloques de baja."
      />
      {loading ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center text-sm text-muted-foreground">Cargando…</div>
      ) : users.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center">
          <Calendar size={22} weight="duotone" className="mx-auto text-muted-foreground mb-2" />
          <p className="text-sm text-muted-foreground">Sin usuarios para mostrar.</p>
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card overflow-hidden divide-y divide-border">
          {users.map((u) => {
            const isOpen = expanded === u.id;
            const userBlocks = blocks[u.id] || [];
            return (
              <div key={u.id}>
                <div className="flex items-center gap-3 px-4 py-3">
                  <div className={`w-9 h-9 rounded-full text-white text-xs font-bold flex items-center justify-center flex-shrink-0 ${u.ya_no_trabaja_aqui ? 'bg-slate-400' : u.is_available && !u.bloque_activo ? 'bg-emerald-500' : 'bg-amber-500'}`}>
                    {u.nombre?.split(' ').map((w) => w[0]).join('').toUpperCase().slice(0, 2) || '?'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-sm truncate flex items-center gap-2">
                      {u.nombre}
                      {!u.active && <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-muted text-muted-foreground">inactivo</span>}
                    </div>
                    <div className="text-xs text-muted-foreground truncate">
                      {u.ya_no_trabaja_aqui
                        ? <span className="text-slate-500 dark:text-slate-400">Ya no trabaja aquí{u.ya_no_trabaja_aqui_desde ? ` · desde ${fmtDate(u.ya_no_trabaja_aqui_desde.slice(0, 10))}` : ''}</span>
                        : u.bloque_activo
                          ? <span className="text-amber-700 dark:text-amber-300">En baja hasta {fmtDate(u.bloque_activo.fecha_fin)}{u.bloque_activo.motivo ? ` · ${u.bloque_activo.motivo}` : ''}</span>
                          : u.is_available
                            ? <span className="text-emerald-700 dark:text-emerald-300">Disponible · recibe leads</span>
                            : <span className="text-rose-700 dark:text-rose-300">Pausado{u.unavailable_reason ? ` · ${u.unavailable_reason}` : ''}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {u.bloques_futuros > 0 && (
                      <span className="text-[10px] text-muted-foreground tabular-nums">{u.bloques_futuros} bloque{u.bloques_futuros === 1 ? '' : 's'}</span>
                    )}
                      <label className="inline-flex items-center cursor-pointer gap-2">
                      <input
                        type="checkbox"
                        checked={u.is_available}
                        onChange={(e) => toggle(u, e.target.checked)}
                        disabled={u.ya_no_trabaja_aqui}
                        className="w-4 h-4"
                      />
                      <span className="text-xs">{u.is_available ? 'Activo' : 'Pausado'}</span>
                    </label>
                    <button
                      onClick={() => toggleDeparture(u)}
                      className={`h-7 px-2 rounded-md text-xs transition-colors ${u.ya_no_trabaja_aqui ? 'text-slate-600 bg-slate-100 hover:bg-slate-200 dark:text-slate-300 dark:bg-slate-800' : 'text-muted-foreground hover:text-foreground hover:bg-muted'}`}
                    >
                      {u.ya_no_trabaja_aqui ? 'Ya no trabaja aquí' : 'Marcar como baja'}
                    </button>
                    <button
                      onClick={() => toggleExpand(u.id)}
                      className="h-7 px-2 rounded-md text-xs text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                    >
                      {isOpen ? 'Cerrar' : 'Bloques'}
                    </button>
                  </div>
                </div>
                {isOpen && (
                  <div className="bg-muted/30 px-4 py-3 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1.5fr_auto] gap-2 items-end">
                      <div>
                        <label className="block text-[10px] uppercase tracking-wider font-bold text-muted-foreground mb-1">Desde</label>
                        <input type="date" value={newBlock.fecha_inicio} onChange={(e) => setNewBlock({ ...newBlock, fecha_inicio: e.target.value })} className="w-full h-8 px-2 rounded-md border border-border bg-card text-xs" />
                      </div>
                      <div>
                        <label className="block text-[10px] uppercase tracking-wider font-bold text-muted-foreground mb-1">Hasta</label>
                        <input type="date" value={newBlock.fecha_fin} onChange={(e) => setNewBlock({ ...newBlock, fecha_fin: e.target.value })} className="w-full h-8 px-2 rounded-md border border-border bg-card text-xs" />
                      </div>
                      <div>
                        <label className="block text-[10px] uppercase tracking-wider font-bold text-muted-foreground mb-1">Motivo</label>
                        <input type="text" value={newBlock.motivo} onChange={(e) => setNewBlock({ ...newBlock, motivo: e.target.value })} placeholder="Vacaciones, baja, formación…" className="w-full h-8 px-2 rounded-md border border-border bg-card text-xs" />
                      </div>
                      <button onClick={() => addBlock(u.id)} className="h-8 px-3 rounded-md bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90">+ Añadir</button>
                    </div>
                    {userBlocks.length > 0 && (
                      <div className="space-y-1">
                        {userBlocks.map((b) => (
                          <div key={b.id} className={`flex items-center gap-2 px-3 py-2 rounded-md text-xs ${b.activo ? 'bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300' : 'bg-card border border-border'}`}>
                            <span className="font-medium tabular-nums">{fmtDate(b.fecha_inicio)} → {fmtDate(b.fecha_fin)}</span>
                            {b.activo && <span className="text-[10px] uppercase font-bold">activo</span>}
                            <span className="flex-1 truncate text-muted-foreground">{b.motivo || 'Sin motivo'}</span>
                            <button onClick={() => deleteBlock(u.id, b.id)} className="text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 p-1 rounded transition-colors" aria-label="Eliminar bloque">
                              <X size={11} weight="bold" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

// Qué tan vistoso es cada servicio en la tabla.
const COLOR_SERVICIO = {
  brevo: 'bg-primary/10 text-primary',
  stripe: 'bg-primary/10 text-primary',
  meta: 'bg-info-soft text-info-soft-foreground',
  google_ads: 'bg-warning-soft text-warning-soft-foreground',
  claude: 'bg-success-soft text-success-soft-foreground',
};

/** «hace 12 min», «hace 5 meses», «nunca». */
function hace(iso) {
  if (!iso) return 'nunca';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'ahora mismo';
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  if (d < 31) return `hace ${d} día${d > 1 ? 's' : ''}`;
  const m = Math.floor(d / 30);
  return `hace ${m} mes${m > 1 ? 'es' : ''}`;
}

/** Lleva sin usarse más de 90 días: candidata a estar de más. */
const olvidada = (iso) => !!iso && (Date.now() - new Date(iso).getTime()) > 90 * 24 * 3600 * 1000;

/**
 * Claves y variables (CRM-ISEIE#894, completa como en CRM).
 *
 * Antes, cada servicio tenía su propia tarjeta y solo cabía una fila por
 * servicio. Con el entorno (producción/pruebas) un servicio puede tener dos
 * filas activas a la vez, así que la tarjeta se queda corta: de ahí la tabla.
 *
 * Dos cosas que esta pantalla NO hace, y son a propósito:
 *   · No guarda ningún valor revelado más que en el estado de este componente,
 *     una credencial a la vez. Al cerrar «Ver» o cambiar de pestaña, se olvida.
 *   · No enseña nada sin dejar rastro: cada «Ver» queda anotado en el Registro.
 */
export function IntegrationsSection() {
  const { can } = usePermission();
  const puedeVer = can('credentials.view');
  const puedeGuardar = can('credentials.edit');
  const puedeRevelar = can('credentials.revelar');
  const confirm = useConfirm();

  const [creds, setCreds] = useState([]);
  const [huecos, setHuecos] = useState([]);
  // Qué clave usa la IA de verdad: campus, global o servidor (CRM#893).
  const [iaEnUso, setIaEnUso] = useState(null);
  const [loading, setLoading] = useState(true);
  const [entorno, setEntorno] = useState('produccion');
  const [busca, setBusca] = useState('');
  const [testing, setTesting] = useState(null);
  // El valor revelado vive AQUÍ y solo aquí: una credencial a la vez, y se
  // borra al cerrarla. No entra en `creds` ni en ninguna caché.
  const [visible, setVisible] = useState(null);
  // `undefined` = cerrado; `null` = alta; una credencial = cambio.
  const [editando, setEditando] = useState(undefined);
  const [verRegistro, setVerRegistro] = useState(false);

  async function loadCreds() {
    setLoading(true);
    try {
      const [l, p] = await Promise.all([client.get('/credentials'), client.get('/credentials/paridad')]);
      setCreds(l?.data || []);
      setHuecos(p?.data || []);
      client.get('/credentials/ia')
        .then((r) => { if (r?.success) setIaEnUso(r.data); })
        .catch(() => setIaEnUso(null));
    } catch (err) {
      if (err?.status !== 403) {
        toast({ title: 'No se pudieron cargar las claves', description: err?.message || 'Error', variant: 'destructive' });
      }
    } finally { setLoading(false); }
  }

  useEffect(() => { if (puedeVer) loadCreds(); else setLoading(false); }, [puedeVer]);

  async function ver(id) {
    if (visible?.id === id) { setVisible(null); return; }
    try {
      const r = await client.get(`/credentials/${id}/revelar`);
      if (!r?.success) throw new Error(r?.error || 'No se pudo revelar');
      setVisible({ id, value: r.data.value });
    } catch (err) {
      toast({ title: 'No se pudo mostrar', description: err?.message || 'Error', variant: 'destructive' });
    }
  }

  async function handleTest(cred) {
    setTesting(cred.id);
    try {
      const res = await client.post(`/credentials/${cred.id}/test`, {});
      const r = res?.data?.result;
      toast({
        title: r === 'ok' ? 'Test OK' : 'Test fallido',
        description: res?.data?.message || '',
        variant: r === 'ok' ? undefined : 'destructive',
      });
      await loadCreds();
    } catch (err) {
      toast({ title: 'Test fallido', description: err?.message || 'Error', variant: 'destructive' });
    } finally { setTesting(null); }
  }

  async function borrar(c) {
    const nombre = INTEGRATIONS.find((i) => i.id === c.service)?.name || c.service;
    const campus = c.project_nombre ? ` del campus ${c.project_nombre}` : '';
    if (!(await confirm({
      title: 'Eliminar credencial',
      message: `Se va a borrar la clave de ${nombre}${campus} (${c.entorno}). Lo que la use dejará de funcionar en cuanto se despliegue.`,
      tone: 'destructive',
      confirmLabel: 'Eliminar',
    }))) return;
    try {
      await client.delete(`/credentials/${c.id}`);
      toast({ title: 'Credencial eliminada', description: nombre });
      if (visible?.id === c.id) setVisible(null);
      await loadCreds();
    } catch (err) {
      toast({ title: 'No se pudo eliminar', description: err?.message || 'Error', variant: 'destructive' });
    }
  }

  const mostradas = creds.filter((c) => {
    if (entorno !== 'todos' && c.entorno !== entorno) return false;
    if (!busca.trim()) return true;
    const nombre = INTEGRATIONS.find((i) => i.id === c.service)?.name || c.service;
    return nombre.toLowerCase().includes(busca.trim().toLowerCase());
  });

  const sinUsar = creds.filter((c) => olvidada(c.last_used_at)).length;
  const probadasOk = creds.filter((c) => c.last_test_result === 'ok').length;
  const claudeConfigurado = creds.some((c) => c.service === 'claude');

  return (
    <section className="space-y-4">
      <SectionHeader
        title="Claves y variables"
        subtitle={puedeGuardar
          ? 'Qué hay puesto en cada servicio y en cada entorno. Google Analytics 4 y Search Console van por campus, en Configuración › Integraciones.'
          : 'Qué hay puesto en cada servicio y en cada entorno · guardar o ver una clave es de soporte. Google Analytics 4 y Search Console van por campus, en Configuración › Integraciones.'}
        action={
          <div className="flex items-center gap-2">
            <button
              onClick={() => setVerRegistro(true)}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-sm font-medium hover:bg-muted transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40">
              <ClockCounterClockwise size={14} weight="bold" /> Registro
            </button>
            {puedeGuardar && (
              <button
                onClick={() => setEditando(null)}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors focus:outline-none focus:ring-2 focus:ring-primary/40 whitespace-nowrap">
                <Plus size={14} weight="bold" /> Añadir clave
              </button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <KpiCard icon={Key} label="Claves guardadas" numericValue={creds.length} />
        <KpiCard icon={WarningCircle} iconBg="bg-destructive-soft text-destructive-soft-foreground"
          label="Huecos entre entornos" numericValue={huecos.length} />
        <KpiCard icon={Clock} iconBg="bg-warning-soft text-warning-soft-foreground"
          label="Sin usarse en 90 días" numericValue={sinUsar} />
        <KpiCard icon={CheckCircle} iconBg="bg-success-soft text-success-soft-foreground"
          label="Probadas con éxito" numericValue={probadasOk} />
      </div>

      {puedeVer && (
        <div className="flex gap-3 bg-card border border-border rounded-lg p-4">
          <div className="w-8 h-8 rounded-md flex items-center justify-center flex-shrink-0 bg-muted text-muted-foreground">
            <PlugsConnected size={16} weight="regular" />
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-sm">Anthropic Claude</p>
            <p className="text-xs text-muted-foreground">Qué clave usa de verdad la IA del CRM ahora mismo (CRM-ISEIE#893).</p>
            {iaEnUso && (
              <p role="status" data-ia-en-uso={iaEnUso.origen || 'ninguna'}
                className={`text-xs mt-1 ${iaEnUso.origen ? 'text-muted-foreground' : 'text-warning-soft-foreground font-semibold'}`}>
                {iaEnUso.texto}
              </p>
            )}
            <div className="mt-2">
              <PasoAPaso
                id="clave-claude"
                abiertoAlEmpezar={!claudeConfigurado}
                que={<>La clave con la que el CRM habla con el servicio de IA (chat, informes generados y lectura semanal del buzón). Es la única: aquí no hay una clave de campus que la sustituya.</>}
                pasos={[
                  <>Entra a <EnlaceFuera href="https://console.anthropic.com">console.anthropic.com › Settings › API keys</EnlaceFuera> con la cuenta de ISEIE.</>,
                  <>Comprueba que queda saldo en <Ruta>Settings › Billing</Ruta>: sin saldo, las llamadas fallan aunque la clave sea válida.</>,
                  <>Pulsa <Ruta>Create Key</Ruta>, ponle un nombre y cópiala: empieza por <code>sk-ant-</code> y solo se ve una vez.</>,
                  <>Pulsa <Ruta>Añadir clave</Ruta> arriba, elige «Anthropic Claude» y pega la clave.</>,
                ]}
                alGuardar={<>Se guarda cifrada y se enseña tapada: no se vuelve a leer desde aquí. Sustituye en el momento a la variable <code>ANTHROPIC_API_KEY</code> del <code>.env</code> del servidor, que queda de reserva si esta clave se borra.</>}
                comprobar={<>Pulsa «Test» en la tabla: si el servicio la acepta pasa a «OK»; si falla, dice por qué (clave mal copiada o sin saldo). El aviso de arriba dice además cuál está usando la IA de verdad.</>}
               />
            </div>
          </div>
        </div>
      )}

      {huecos.length > 0 && (
        <div className="flex gap-3 bg-warning-soft border border-warning/30 rounded-lg p-4">
          <WarningCircle size={20} weight="fill" className="text-warning flex-shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="font-semibold text-sm text-warning-soft-foreground">
              {huecos.length === 1 ? 'Falta una clave en un entorno' : `Faltan ${huecos.length} claves entre entornos`}
            </p>
            <p className="text-sm text-warning-soft-foreground mt-0.5 leading-relaxed">
              {huecos.map((h, i) => (
                <span key={`${h.service}-${h.project_id}`}>
                  {i > 0 && ' · '}
                  <strong>{INTEGRATIONS.find((x) => x.id === h.service)?.name || h.service}</strong>
                  {' '}falta en <strong>{h.falta_en}</strong>
                </span>
              ))}
              . Las tareas que las usan arrancan y no hacen nada, sin avisar.
            </p>
          </div>
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <div className="inline-flex bg-muted rounded-lg p-0.5 gap-0.5">
          {['produccion', 'pruebas', 'todos'].map((e) => (
            <button
              key={e} onClick={() => setEntorno(e)}
              className={`h-8 px-3 rounded-md text-[13px] font-semibold transition-colors ${
                entorno === e ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
            >
              {e === 'produccion' ? 'Producción' : e === 'pruebas' ? 'Pruebas' : 'Los dos'}
            </button>
          ))}
        </div>
        <div className="relative flex-1 min-w-[180px]">
          <MagnifyingGlass size={16} className="absolute left-3 top-2.5 text-muted-foreground" />
          <input
            type="search" value={busca} onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por servicio…"
            className="w-full h-9 pl-9 pr-3 rounded-md border border-border bg-card text-sm
                       focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>
      </div>

      <div className="bg-card border border-border rounded-lg overflow-x-auto">
        {loading ? (
          <p className="p-8 text-center text-sm text-muted-foreground">Cargando…</p>
        ) : !mostradas.length ? (
          <EmptyState icon={Key} title="Ninguna clave guardada aquí"
            description="Las que están en el .env de cada servidor no salen todavía en este panel." />
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-muted/50">
              <tr className="text-[11px] uppercase text-muted-foreground">
                <th className="text-left font-bold px-4 py-2.5">Servicio</th>
                <th className="text-left font-bold px-4 py-2.5">Entorno</th>
                <th className="text-left font-bold px-4 py-2.5">Valor</th>
                <th className="text-left font-bold px-4 py-2.5">Quién y cuándo</th>
                <th className="text-left font-bold px-4 py-2.5">Último uso</th>
                <th className="px-4 py-2.5 sticky right-0 bg-muted/50"></th>
              </tr>
            </thead>
            <tbody>
              {mostradas.map((c) => {
                const integ = INTEGRATIONS.find((i) => i.id === c.service);
                const abierta = visible?.id === c.id;
                return (
                  <tr key={c.id} className="group border-b border-border last:border-0 hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className={`w-8 h-8 rounded-md flex items-center justify-center flex-shrink-0 ${COLOR_SERVICIO[c.service] || 'bg-muted text-muted-foreground'}`}>
                          <PlugsConnected size={16} weight="regular" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold truncate">{integ?.name || c.service}</p>
                          {c.project_nombre
                            ? <p className="text-xs text-muted-foreground truncate">{c.project_nombre}</p>
                            : integ?.desc && <p className="text-xs text-muted-foreground truncate">{integ.desc}</p>}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                        c.entorno === 'produccion' ? 'bg-primary/10 text-primary' : 'bg-secondary text-secondary-foreground'}`}>
                        {c.entorno === 'produccion' ? 'Producción' : 'Pruebas'}
                      </span>
                    </td>
                    <td className="px-4 py-3 max-w-[220px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <code
                          className="text-[13px] text-muted-foreground truncate"
                          title={abierta ? visible.value : c.masked_value}
                        >
                          {abierta ? visible.value : c.masked_value}
                        </code>
                        {abierta && (
                          <button
                            onClick={() => { navigator.clipboard?.writeText(visible.value); toast({ title: 'Copiada al portapapeles' }); }}
                            aria-label="Copiar la clave"
                            className="flex-shrink-0 text-muted-foreground hover:text-foreground"
                          ><Copy size={14} weight="bold" /></button>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 max-w-[110px]">
                      <p className="text-[13px] truncate" title={c.puesta_por || undefined}>{c.puesta_por || '—'}</p>
                      <p className="text-xs text-muted-foreground">{hace(c.updated_at)}</p>
                    </td>
                    <td className={`px-4 py-3 text-xs ${olvidada(c.last_used_at) ? 'text-warning font-semibold' : 'text-muted-foreground'}`}>
                      {hace(c.last_used_at)}
                    </td>
                    <td className="px-4 py-3 sticky right-0 bg-card group-hover:bg-muted/30 transition-colors">
                      <div className="flex justify-end gap-1.5">
                        {puedeRevelar && (
                          <button
                            onClick={() => ver(c.id)}
                            aria-label={abierta ? 'Ocultar la clave' : 'Ver la clave entera'}
                            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border border-primary/20
                                       bg-primary/5 text-primary text-xs font-semibold hover:bg-primary/10 transition-colors
                                       focus:outline-none focus:ring-2 focus:ring-primary/40"
                          >
                            {abierta ? <EyeSlash size={14} weight="bold" /> : <Eye size={14} weight="bold" />}
                            {abierta ? 'Ocultar' : 'Ver'}
                          </button>
                        )}
                        {puedeGuardar && (
                          <button
                            onClick={() => handleTest(c)}
                            disabled={testing === c.id}
                            className="h-8 px-2.5 rounded-md border border-border text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors disabled:opacity-50"
                            title="Probar credencial"
                          >
                            {testing === c.id ? '…' : 'Test'}
                          </button>
                        )}
                        {puedeGuardar && (
                          <button
                            onClick={() => setEditando(c)}
                            aria-label={`Cambiar la clave de ${integ?.name || c.service}`}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-border
                                       bg-card text-muted-foreground hover:text-foreground hover:bg-muted transition-colors
                                       focus:outline-none focus:ring-2 focus:ring-primary/40"
                          ><PencilSimple size={14} weight="bold" /></button>
                        )}
                        {puedeGuardar && (
                          <button
                            onClick={() => borrar(c)}
                            aria-label={`Borrar la clave de ${integ?.name || c.service}`}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-md border border-border
                                       bg-card text-muted-foreground hover:text-destructive hover:border-destructive/30
                                       transition-colors focus:outline-none focus:ring-2 focus:ring-destructive/40"
                          ><Trash size={14} weight="bold" /></button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <p className="text-xs text-muted-foreground leading-relaxed">
        El listado nunca trae el valor: solo los cuatro primeros y los cuatro últimos caracteres. Pulsar <strong>Ver</strong> es
        otra llamada y <strong>queda registrada</strong> — quién lo miró y cuándo.
      </p>

      {editando !== undefined && (
        <DialogoClaveGlobal
          cred={editando}
          onCerrar={() => setEditando(undefined)}
          onGuardada={loadCreds}
        />
      )}
      {verRegistro && <RegistroClavesGlobal onCerrar={() => setVerRegistro(false)} />}
    </section>
  );
}

/**
 * Añadir o cambiar una clave global (CRM-ISEIE#894, como en CRM).
 *
 * Al cambiar una que ya existe, el campo de la clave sale VACÍO, no relleno
 * con la actual: traerla aquí sería enseñar un secreto que nadie ha pedido
 * ver, y sin quedar registrado. El valor no se guarda en ningún sitio al
 * cerrar: se manda y se olvida.
 */
function DialogoClaveGlobal({ cred, onCerrar, onGuardada }) {
  const cambio = !!cred;
  const [service, setService] = useState(cred?.service || INTEGRATIONS[0].id);
  const [entorno, setEntorno] = useState(cred?.entorno || 'produccion');
  const [valor, setValor] = useState('');
  const [guardando, setGuardando] = useState(false);
  useEscapeKey(onCerrar);

  const elegido = INTEGRATIONS.find((i) => i.id === service);

  async function guardar(e) {
    e.preventDefault();
    if (valor.trim().length < 4) {
      toast({ title: 'La clave es demasiado corta', variant: 'destructive' });
      return;
    }
    setGuardando(true);
    try {
       await client.post('/credentials', { service, entorno, value: valor.trim(), project_id: cred?.project_id ?? null });
      toast({ title: cambio ? 'Clave cambiada' : 'Clave guardada', description: `${elegido?.name || service} (${entorno})` });
      onGuardada();
      onCerrar();
    } catch (err) {
      toast({ title: 'No se pudo guardar', description: err?.message || 'Error', variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => !guardando && onCerrar()}>
      <form onSubmit={guardar} onClick={(e) => e.stopPropagation()}
        className="bg-card rounded-2xl border border-border shadow-2xl max-w-md w-full max-h-[90vh] overflow-y-auto">
        <header className="flex items-center justify-between p-5 border-b border-border">
          <div>
            <h3 className="font-extrabold">{cambio ? 'Cambiar la clave' : 'Añadir una clave'}</h3>
            {cambio && cred?.project_nombre && (
              <p className="text-xs text-muted-foreground mt-0.5">Del campus {cred.project_nombre}</p>
            )}
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar"
            className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground">
            <X size={16} weight="bold" />
          </button>
        </header>

        <div className="p-5 space-y-4">
          <label className="block">
            <span className="text-xs font-bold uppercase text-muted-foreground">Servicio *</span>
            <Select value={service} onChange={setService} disabled={cambio} className="mt-1 w-full"
              options={INTEGRATIONS.map((i) => ({ value: i.id, label: i.name }))} />
          </label>

          {DE_DONDE[service] && (
            <PasoAPaso
              id={`clave-${service}`}
              etiqueta="De dónde sale esta clave"
              que={DE_DONDE[service].que}
              pasos={DE_DONDE[service].pasos}
              alGuardar={<>Se cifra con AES-256-GCM antes de guardar y no vuelve a leerse desde aquí: solo se puede sobrescribir.</>}
              comprobar={<>Guarda y pulsa «Test» en la tabla: si el servicio responde, pasa a «OK».</>}
            />
          )}

          <div>
            <span className="text-xs font-bold uppercase text-muted-foreground">Entorno *</span>
            <div className="mt-1 inline-flex bg-muted rounded-lg p-0.5 gap-0.5 w-full">
              {['produccion', 'pruebas'].map((e) => (
                <button
                  key={e} type="button" onClick={() => !cambio && setEntorno(e)} disabled={cambio}
                  className={`flex-1 h-8 rounded-md text-[13px] font-semibold transition-colors ${
                    entorno === e ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground'
                  } ${cambio ? 'cursor-not-allowed' : ''}`}
                >
                  {e === 'produccion' ? 'Producción' : 'Pruebas'}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
              Producción es la que usa el CRM en vivo; Pruebas, la de /testeo. Pon una en cada uno: el aviso de arriba dice cuál falta.
            </p>
          </div>

          <label className="block">
            <span className="text-xs font-bold uppercase text-muted-foreground">
              {cambio ? 'Clave nueva *' : `${elegido?.label || 'Clave'} *`}
            </span>
            <input
              type="password" value={valor} onChange={(e) => setValor(e.target.value)}
              autoComplete="off" autoFocus placeholder="Pega aquí la clave"
              className="mt-1 w-full h-9 px-3 rounded-md border border-border bg-muted/30 text-sm font-mono
                         focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
            {cambio && (
              <span className="flex gap-1.5 text-xs text-muted-foreground mt-1.5 leading-relaxed">
                <WarningCircle size={14} className="flex-shrink-0 mt-0.5" />
                Sale en blanco a propósito: para verla, usa «Ver» en la tabla — eso queda registrado.
              </span>
            )}
          </label>
        </div>

        <footer className="p-4 border-t border-border flex gap-2 justify-end">
          <button type="button" onClick={onCerrar}
            className="h-9 px-4 rounded-lg text-sm font-bold hover:bg-muted transition-colors">
            Cancelar
          </button>
          <button type="submit" disabled={guardando}
            className="h-9 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-bold
                       hover:bg-primary/90 disabled:opacity-50 transition-colors">
            {guardando ? 'Guardando…' : cambio ? 'Cambiar' : 'Guardar'}
          </button>
        </footer>
      </form>
    </div>
  );
}

const ACCION_REGISTRO = {
  'credencial.ver':     { texto: 'miró',   Icon: Eye,          color: 'bg-primary/10 text-primary' },
  'credencial.crear':   { texto: 'puso',   Icon: Plus,         color: 'bg-success-soft text-success-soft-foreground' },
  'credencial.cambiar': { texto: 'cambió', Icon: PencilSimple, color: 'bg-warning-soft text-warning-soft-foreground' },
  'credencial.borrar':  { texto: 'borró',  Icon: Trash,        color: 'bg-destructive-soft text-destructive-soft-foreground' },
  'credencial.probar':  { texto: 'probó',  Icon: Wrench,       color: 'bg-muted text-muted-foreground' },
};

/**
 * Quién ha tocado qué (CRM-ISEIE#894, como en CRM). Aquí no hay ningún valor
 * y no lo habrá: lo que se ve es quién, qué credencial y cuándo.
 */
function RegistroClavesGlobal({ onCerrar }) {
  const [lineas, setLineas] = useState([]);
  const [cargando, setCargando] = useState(true);
  useEscapeKey(onCerrar);

  useEffect(() => {
    (async () => {
      try {
        const r = await client.get('/credentials/registro?limite=200');
        if (r?.success) setLineas(r.data || []);
      } finally { setCargando(false); }
    })();
  }, []);

  const cuando = (iso) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={onCerrar}>
      <div onClick={(e) => e.stopPropagation()}
        className="bg-card rounded-2xl border border-border shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col">
        <header className="flex items-center justify-between p-5 border-b border-border flex-shrink-0">
          <div>
            <h3 className="font-extrabold">Quién ha tocado qué</h3>
            <p className="text-sm text-muted-foreground mt-0.5">Aquí no hay ningún valor, y no lo habrá: solo quién, qué y cuándo.</p>
          </div>
          <button onClick={onCerrar} aria-label="Cerrar"
            className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground">
            <X size={16} weight="bold" />
          </button>
        </header>

        <div className="overflow-y-auto p-5">
          {cargando ? (
            <p className="text-center text-sm text-muted-foreground py-8">Cargando…</p>
          ) : !lineas.length ? (
            <EmptyState icon={Eye} title="Todavía no ha tocado nadie nada"
              description="Cada vez que alguien mire o cambie una clave, aparecerá aquí." />
          ) : (
            <ul className="divide-y divide-border">
              {lineas.map((l) => {
                const a = ACCION_REGISTRO[l.action] || { texto: l.action, Icon: Eye, color: 'bg-muted text-muted-foreground' };
                const nombreServicio = INTEGRATIONS.find((i) => i.id === l.details?.servicio)?.name || l.details?.servicio || '—';
                return (
                  <li key={l.id} className="flex items-center gap-3 py-3">
                    <div className={`w-8 h-8 rounded-md flex items-center justify-center flex-shrink-0 ${a.color}`}>
                      <a.Icon size={15} weight="regular" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm">
                        <strong className="font-semibold">{l.usuario || 'Alguien'}</strong>
                        {' '}{a.texto}{' '}
                        <strong className="font-semibold">{nombreServicio}</strong>
                        {l.details?.entorno && <span className="text-muted-foreground"> en {l.details.entorno}</span>}
                      </p>
                    </div>
                    <span className="text-xs text-muted-foreground flex-shrink-0 tabular-nums">{cuando(l.created_at)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function AvisosSection() {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [borrador, setBorrador] = useState({});
  const [verPasos, setVerPasos] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const confirm = useConfirm();

  async function cargar() {
    try {
      const res = await client.get('/avisos-sistema');
      setDatos(res?.data || null);
      setError(null);
    } catch (err) {
      if (err?.status !== 403) setError(err?.data?.error || err?.message || String(err));
    }
  }

  useEffect(() => { cargar(); }, []);

  const ORIGEN = { pantalla: 'del CRM', servidor: 'del servidor', defecto: 'sin configurar' };
  const cuando = (iso) => (iso ? new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

  const ajustes = new Map((datos?.grupos || []).flatMap((g) => g.ajustes).map((a) => [a.clave, a]));
  const cambiados = Object.keys(borrador).filter((k) => ajustes.get(k) && borrador[k] !== ajustes.get(k).valor);

  async function enviar(cambios, que) {
    setGuardando(true);
    try {
      const res = await client.put('/avisos-sistema', { cambios });
      setDatos(res?.data || null);
      setBorrador({});
      toast({ title: que });
    } catch (err) {
      toast({ title: 'No se pudo guardar', description: err?.data?.error || err?.message || 'Error', variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  function guardar() {
    const cambios = {};
    for (const k of cambiados) cambios[k] = borrador[k];
    enviar(cambios, 'Avisos del sistema guardados');
  }

  async function quitar(clave) {
    const a = ajustes.get(clave);
    if (!a) return;
    if (!(await confirm({
      title: 'Devolver al servidor',
      message: `¿Quitar «${a.etiqueta}» del CRM? Volverá a valer ${a.servidor ? `lo del servidor (${a.servidor})` : 'nada (sin configurar)'}.`,
      confirmLabel: 'Quitar',
    }))) return;
    enviar({ [clave]: null }, 'Devuelto al servidor');
  }

  return (
    <section className="space-y-4">
      <SectionHeader
        title="Avisos del sistema"
        subtitle="A quién llegan los avisos de soporte y suscripciones, y la lista blanca de pruebas. Antes solo se tocaba en el servidor."
      />

      <div className="rounded-2xl border border-border bg-muted/40 p-3 text-xs">
        <button type="button" onClick={() => setVerPasos(!verPasos)} aria-expanded={verPasos}
          className="font-semibold inline-flex items-center gap-1">
          {verPasos ? <CaretDown size={12} /> : <CaretRight size={12} />} Cómo funciona
        </button>
        {verPasos && (
          <ol className="list-decimal list-inside space-y-1.5 pl-1 mt-2 text-muted-foreground">
            <li>Cada aviso dice de dónde sale: <strong>del CRM</strong> (puesto aquí), <strong>del servidor</strong> (su variable en el <code>.env</code>) o <strong>sin configurar</strong> (no sale nada).</li>
            <li>Lo que pongas aquí manda sobre el servidor. Varios correos, separados por coma.</li>
            <li>«Devolver al servidor» lo quita del CRM y vuelve a valer lo del <code>.env</code>, o nada si allí tampoco hay nada.</li>
            <li>La <strong>lista blanca de pruebas</strong> admite dominios enteros con «@» (<code>@empresa.com</code>). En producción no hace nada: ahí sale todo el correo.</li>
            <li>Cada cambio queda en el <strong>Registro</strong>: quién y qué avisos, sin las direcciones.</li>
          </ol>
        )}
      </div>

      {error && <p role="alert" className="text-sm text-destructive">No se han podido cargar los avisos del sistema: {error}</p>}
      {!datos && !error && <p className="text-sm text-muted-foreground">Cargando…</p>}

      {datos?.grupos.map((g) => (
        <div key={g.clave} className="rounded-2xl border border-border bg-card p-4">
          <h4 className="text-sm font-semibold">{g.titulo}</h4>
          <p className="text-xs text-muted-foreground mt-0.5 mb-1">{g.ayuda}</p>
          {g.ajustes.map((a) => {
            const valor = borrador[a.clave] ?? a.valor;
            const pie = a.origen === 'pantalla'
              ? `Puesto en el CRM${a.cambiadoPor ? ` por ${a.cambiadoPor}` : ''}${a.cambiadoAt ? ` el ${cuando(a.cambiadoAt)}` : ''}. Sin él: ${a.servidor ? `${a.servidor} (del servidor)` : 'no sale nada (sin configurar)'}.`
              : a.origen === 'servidor'
                ? `Sale del servidor (${a.clave} en el .env). Si lo cambias aquí, manda el CRM.`
                : 'Sin configurar en ningún sitio: no sale nada. Si lo pones aquí, manda el CRM.';
            return (
              <div key={a.clave} className="py-3 border-t border-border/60 first:border-t-0">
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor={`aviso-${a.clave}`} className="text-sm font-medium flex-1 min-w-[220px]">{a.etiqueta}</label>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${a.origen === 'pantalla' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>
                    {ORIGEN[a.origen]}
                  </span>
                  {a.tipo === 'booleano' ? (
                    <label htmlFor={`aviso-${a.clave}`} className="inline-flex items-center gap-2 h-8">
                      <input id={`aviso-${a.clave}`} type="checkbox" checked={valor === 'true'}
                        onChange={(e) => setBorrador((b) => ({ ...b, [a.clave]: e.target.checked ? 'true' : 'false' }))}
                        className="h-4 w-4 rounded border-border" />
                      <span className="text-sm">{valor === 'true' ? 'Encendido' : 'Apagado'}</span>
                    </label>
                  ) : (
                    <input id={`aviso-${a.clave}`} type="text" value={valor}
                      onChange={(e) => setBorrador((b) => ({ ...b, [a.clave]: e.target.value }))}
                      placeholder="correo@empresa.com, otro@empresa.com"
                      className="h-8 w-full sm:w-96 px-2 rounded-md border border-border bg-background text-sm" />
                  )}
                  {a.origen === 'pantalla' && (
                    <button type="button" onClick={() => quitar(a.clave)}
                      title="Quitarlo del CRM: vuelve a mandar el servidor"
                      className="inline-flex items-center gap-1 h-8 px-2 rounded-md border border-border text-xs hover:bg-muted">
                      <ArrowCounterClockwise size={12} /> Devolver al servidor
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground mt-1">{a.descripcion}</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">{pie}</p>
                {a.clave === 'EMAIL_LISTA_BLANCA' && valor.trim() && (
                  <div className="mt-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 flex items-start gap-2">
                    <Warning size={16} weight="fill" className="text-warning flex-shrink-0 mt-0.5" />
                    <p className="text-xs text-foreground">
                      <strong>Lista blanca encendida en este entorno:</strong> fuera de producción, SOLO estas direcciones reciben correo del CRM. Cualquier otro destinatario se queda sin su correo, en silencio.
                      {' '}En producción esto no tiene efecto: ahí sale todo el correo.
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}

      {datos && (
        <div className="flex items-center gap-2 justify-end">
          {cambiados.length > 0 && (
            <button type="button" onClick={() => setBorrador({})} disabled={guardando}
              className="h-9 px-3 rounded-md border border-border text-sm hover:bg-muted">Descartar</button>
          )}
          <button type="button" onClick={guardar} disabled={guardando || cambiados.length === 0}
            className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-50">
            {guardando ? 'Guardando…' : cambiados.length ? `Guardar (${cambiados.length})` : 'Guardar'}
          </button>
        </div>
      )}
    </section>
  );
}

function SecuritySection() {
  const items = [
    {
      label: 'JWT Access Token',
      value: '15 minutos',
      desc: 'Caduca a los 15 minutos. Se renueva automáticamente desde el refresh token sin que el usuario perciba nada.',
    },
    {
      label: 'JWT Refresh Token',
      value: '30 días',
      desc: 'Cookie HttpOnly + Secure + SameSite=Lax. No accesible desde JavaScript. Rotación silenciosa al renovar.',
    },
    {
      label: 'Hash de contraseñas',
      value: 'bcrypt cost 12',
      desc: '≈ 250 ms por hash en hardware moderno. Resistente a fuerza bruta offline.',
    },
    {
      label: 'Credenciales API externas',
      value: 'AES-256-GCM',
      desc: 'Cifradas en la columna `api_credentials.encrypted_value` con IV + auth_tag por fila. La clave maestra vive sólo en variable de entorno.',
    },
    {
      label: 'Auditoría',
      value: 'user_activity_log',
      desc: 'Cada acción sensible (login, eliminación, cambio de rol, pago) queda registrada con IP, usuario, timestamp.',
    },
    {
      label: 'Rate limiting',
      value: 'express-rate-limit',
      desc: 'Endpoints públicos protegidos por IP. Login: 5 intentos / 15 min. Documentos: 30 generaciones / minuto por usuario.',
    },
    {
      label: 'CORS',
      value: 'allow-list',
      desc: 'Sólo dominios configurados en CORS_ORIGINS. Credentials: true para que el refresh cookie viaje.',
    },
    {
      label: 'Helmet headers',
      value: 'activos',
      desc: 'CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy. Reduce superficie XSS / clickjacking.',
    },
  ];

  return (
    <section className="space-y-4">
      <SectionHeader
        title="Seguridad"
        subtitle="Política de sesiones, cifrado y auditoría del CRM."
      />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {items.map((it) => (
          <div key={it.label} className="rounded-2xl border border-border bg-card p-4">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-md bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">
                <Lock size={14} weight="duotone" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <h4 className="font-semibold text-sm text-foreground truncate">{it.label}</h4>
                  <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 flex-shrink-0">
                    {it.value}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">{it.desc}</p>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/5 via-card to-card p-4">
        <h4 className="font-semibold text-sm mb-1.5 flex items-center gap-2">
          <ShieldCheck size={16} weight="duotone" className="text-primary" /> Recomendaciones
        </h4>
        <ul className="text-xs text-muted-foreground space-y-1 list-disc pl-5">
          <li>Rota la API key de Brevo / Stripe / Meta cada 6 meses desde Configuración → APIs globales.</li>
          <li>Cierra sesión en dispositivos compartidos. El refresh token se invalida al hacer logout explícito.</li>
          <li>Si sospechas que tu contraseña se filtró, cámbiala desde Mi cuenta → Cambiar contraseña.</li>
        </ul>
      </div>
    </section>
  );
}
