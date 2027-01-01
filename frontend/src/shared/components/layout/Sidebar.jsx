import { Link, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useState, useRef, useEffect, useMemo, lazy, Suspense } from 'react';
import {
  SquaresFour, Users, UserCheck, Stamp, Package, ChartLineUp, Gear, SignOut,
  Moon, Sun, CaretRight, UserCircle,
  CaretDown, Bell, Pulse, Calculator, Envelope, Globe,
  FilePdf, ShieldCheck, MagnifyingGlass, Headset, BookOpen, Sliders,
  Robot, Sparkle, PlugsConnected, WebhooksLogo, CreditCard, WarningCircle, WhatsappLogo,
  ChatText,
  Receipt, Coins, Wrench, ShoppingBag, ChatCircleText, Wallet, Prohibit, Bank, Shuffle, Clock, GitMerge, CopySimple,
  UsersThree, CloudArrowDown,
  GraduationCap, Warning, Certificate, ClipboardText, ChatsCircle, Kanban, ClockCounterClockwise, SlidersHorizontal, Key, Timer, WarningDiamond, ArrowsLeftRight,
  CalendarCheck, ArrowCounterClockwise, LinkSimple, EnvelopeSimple,
  Books, ChalkboardTeacher, ChartBar, ChartPieSlice, Code, CurrencyEur, Funnel, HandCoins, House, ListChecks, Megaphone, QrCode, Student, Tree, TrendDown, TrendUp,
  MoneyWavy, SidebarSimple, Question, GearSix,
  // El rayo de los atajos, en el «Más» del móvil (gemela de CRM#1441, QA ronda 5).
  Lightning,
  // Las entradas y los bloques del menú corto (gemela de CRM#1441).
  Tray, CheckSquare, DotsThreeCircle, Info,
  // Subir al campus (tutoras redactoras, 11/12).
  UploadSimple,
  // La app de escritorio de WhatsApp (gemela de CRM#1572).
  Desktop,
} from '@phosphor-icons/react';
import { linksPagoEncendidos } from '@/shared/lib/linksPago';
import { funcionEncendida } from '@/shared/lib/funcionesDelServidor';
import { abrirPedirAcceso } from '@/modules/soporte/lib/accesos';
import { useAuth } from '@/contexts/AuthContext';
import { rolesDe, soloEsTutorRedactor, ROLES_DE_GESTORA } from '@/shared/lib/roles';
import usePermission from '@/shared/hooks/usePermission';
import ContadorConsultas from './ContadorConsultas';
import { useTheme } from '@/contexts/ThemeContext';
import { cn } from '@/shared/lib/utils';
import client from '@/shared/api/client';
import { getMarcaLocal, BASE_MARCAS } from '@/shared/lib/marcas';
import { isBetaAllowed, BETA_MODE } from '@/shared/config/betaConfig';
import { VERSION_APP, ETIQUETA_VERSION } from '@/shared/config/version';
import { PROCESO_EN_PRUEBAS, SOLO_EN_PRUEBAS } from '@/shared/lib/enPruebas';
// #892, segunda mitad: el menú ya se puede reconstruir con el valor real del
// servidor (`construirNavSections`, más abajo). CERTIFEX_PANEL (el de
// compilar) se queda como valor de serie para las funciones de aquí que no
// viven dentro de un componente (permisos de ruta, «Mi vista», etiquetas):
// esas no cambian hoy, no son pantalla.
import { CERTIFEX_PANEL_AL_COMPILAR as CERTIFEX_PANEL, useCertifexPanel } from '@/shared/lib/certifexPanel';
import { PANTALLAS_IA } from '@/shared/lib/pantallasIA';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { soloSupervisaTutores } from '@/shared/lib/soloSupervisaTutores';
import { reagruparMenu } from './bloquesDelMenu';
import { MARCA } from '@/shared/config/marca';
import BotonRecorrido from './BotonRecorrido';
import { BotonFijar, FilaDelMenu, nombreDeLaEntrada, nombreFijada, resolverFijadas, useMenuFijado } from './MenuFijado';
import BotonAtajos, { useAtajos } from './BotonAtajos';
import Portal from '@/shared/components/ui/portal';
import useEsPC from '@/shared/hooks/useEsPC';
import { publicarCuenta, useCuentaDelMenu } from '@/shared/lib/cuentasDelMenu';

const NotificationsBell = lazy(() => import('./NotificationsBell'));

const BotonTelefono = lazy(() => import('@/modules/zadarma/components/BotonTelefono'));


const ROLE_LABELS = { superadmin: 'Superadmin', admin: 'Admin', gestor: 'Gestor', lider_equipo: 'Líder de equipo', soporte: 'Soporte', tutor: 'Tutor', colaborador: 'Colaborador', tutor_redactor: 'Tutor redactor' };

// Quién tiene tablero de tareas: el mismo `ROLES_TAREAS` que el backend (#210).
// El tutor redactor (CRM-ISEIE#420) tiene su tablero como un colaborador.
const ROLES_TAREAS = ['superadmin', 'admin', 'colaborador', 'tutor_redactor'];

// NAV_SECTIONS: agrupaciones del sidebar. Las "secciones" (Prospectos,
// Captación, Productos, Contabilidad) son ahora una sola entrada en el
// sidebar que navega al primer hijo; los hijos viven como tabs horizontales
// dentro de la página (ver shared/lib/sections.js + SectionTabs.jsx).
//
// Ninguna entrada puede llevar a «Página no encontrada» (#226). Diego, 10/10:
// «Las entradas del menú que NO existen en ISEIE se marcan "Próximamente" (sin
// enlace). Las que SÍ existen en algún CRM se hacen funcionar donde falten».
// Lo vigila `__smoke__/menuSinRutasRotas.test.jsx`: cada `to` tiene su <Route> en
// App.jsx, o lleva `comingSoon: true`.
// Conexión › Webhooks (gemela de CRM#755): la entrada se ve con el permiso de
// alguna de las TRES entradas que sustituye (Captación › Webhooks, Captación ›
// Make y Conexión › Webhook de transferencias), ni uno más: así la ve
// exactamente quien veía alguna de ellas, también con permisos quitados o dados
// a mano. Lo demás que reúne el resumen (Stripe, formularios…) tiene su
// pantalla propia, y dentro cada tarjeta pide su permiso. Lo vigila
// __smoke__/webhooksJuntos755.test.jsx y el traslado de `trasladosDeMenu.js`.
export const PERMISOS_WEBHOOKS = ['webhooks.view', 'make.view', 'webhooks_salientes.view'];

/*
  LAS SECCIONES DE ANTES, tal cual: cada entrada con sus permisos y sus roles.
  El menú que se pinta (`NAV_SECTIONS`, abajo) sale de repartirlas por bloques
  de uso (gemela de CRM#900, `bloquesDelMenu.js`): ahí se dice adónde va cada
  una, y aquí sigue todo lo que decide quién la ve.
*/
export function construirSecciones(certifexPanel = CERTIFEX_PANEL) {
  return [
  {
    label: 'Principal',
    icon: House,
    items: [
      // `pestana`: el nombre corto que lleva en la barra de pestañas de su entrada (gemela de CRM#1441).
      { to: '/dashboard',  label: 'Dashboard', pestana: 'Hoy',  icon: SquaresFour, end: true },
      // Prospectos cuelga de si mismo, como WhatsApp: la lista, la cola del dia
      // y el proceso que la cola aplica son el mismo sitio.
      {
        label: 'Prospectos',
        icon: Users,
        defaultOpen: true,
        // Las vistas de la lista que no son entradas del menú, también como pestañas.
        pestanasExtra: [{ label: 'Pipeline', to: '/leads/pipeline' }],
        children: [
          { to: '/leads', label: 'Lista de prospectos', pestana: 'Lista', end: true, sectionPrefixes: ['/leads'], permiso: 'leads.view' },
          // La cola y el seguimiento salen del grupo, a «Hoy» (gemela de CRM#900):
          // llevan su icono porque ahí se pintan sueltos.
          { to: '/leads/cola', label: 'La cola del día', icon: CalendarCheck, permiso: 'proceso.view' },
          // El quinto paso no cabe en la cola: es toda la base que no compro.
          // Solo en pruebas hasta que se apruebe: ver shared/lib/enPruebas.js.
          ...(PROCESO_EN_PRUEBAS ? [{ to: '/leads/seguimiento', label: 'Seguimiento de fin de mes', icon: ArrowCounterClockwise, permiso: 'proceso.view' }] : []),
          { to: '/leads/proceso', label: 'Proceso comercial', icon: ListChecks, permiso: 'proceso.view' },
          // Las becas y su embudo (#86): a quién se le ofrecieron y en qué acabaron.
          // Sin aprobar para producción (07/10): solo en /staging.
          { to: '/leads/convocatorias', label: 'Convocatorias', icon: GraduationCap, permiso: 'convocatorias.view' },
        ],
      },
      // WhatsApp cuelga de su propia entrada, con lo suyo escalonado debajo: son
      // tres pantallas del mismo sitio, no tres apartados sueltos del menu.
      {
        label: 'WhatsApp',
        icon: WhatsappLogo,
        apagable: 'whatsapp',
        children: [
          // Un solo sitio: el Chat. «Mi WhatsApp» y el panel del equipo eran del
          // metodo viejo —cada gestora en un navegador remoto— y tener los dos a la
          // vez es lo que confunde: dos pantallas que parecen lo mismo y no lo son.
          // Abierto a todo el equipo por decision del owner. El aviso previo —lo
          // que puede pasarle a su numero -- sigue pendiente en la tarea #45.
          { to: '/whatsapp/chat', label: 'Chat', icon: ChatText, permiso: 'whatsapp.usar' },
          // Sin recorte por rol: cada gestora enlaza SU numero, y el servidor solo
          // la deja tocar el suyo.
          { to: '/whatsapp/conexion', label: 'Conexión', icon: QrCode, permiso: 'whatsapp.usar' },
          // La app de Windows para conectar el WhatsApp (CRM#1572): bajarla y ver cómo va.
          { to: '/whatsapp/app-escritorio', label: 'App de escritorio', icon: Desktop, permiso: 'whatsapp.usar' },
          { to: '/whatsapp/plantillas', label: 'Plantillas', icon: ChatText, permiso: 'whatsapp.plantillas' },
          // El servidor pide usarlo, supervisarlo o verlo (#631; `whatsapp.banco`, el project
          // manager, Diego 04/11: «el project manager ve todo», con las líneas de sus campus).
          { to: '/whatsapp/banco', label: 'Banco de mensajes', icon: ChatText, permiso: ['whatsapp.usar', 'whatsapp.supervisar', 'whatsapp.banco'] },
          // Si cada gestora responde y lo que apunta (Diego, 30/10). Para quien ve Reportes.
          { to: '/whatsapp/actividad', label: 'Actividad', icon: ChartBar, permiso: 'reports.view' },
          { to: '/whatsapp/ayuda', label: 'Cómo se usa' },
          // Solo para quien manda: entrar en el WhatsApp de cada gestora.
          // Fuera del menu: usaba el navegador remoto, que se ha retirado.
          // Vuelve cuando se rehaga sobre el chat nuevo.
        ],
      },
      // Ventas estaba en Principal y también en Finanzas: con los bloques de uso
      // queda una sola, en Comercial (gemela de CRM#900).
      { to: '/ventas',      label: 'Ventas',     icon: Receipt, permiso: 'ventas.view' },
      // Links de pago de Stripe (#680, gemela de CRM#940; Diego, 19/11: «tampoco hay
      // una opción en el menú»). Quien los crea o los ve todos, y solo con los links
      // encendidos en el servidor (`funcion`, de /auth/me).
      { to: '/links-pago',  label: 'Links de pago', icon: LinkSimple, permiso: ['links_pago.crear', 'links_pago.ver_todos'], funcion: 'links_pago' },
    ],
  },
  // El tablero del equipo (#210, como en MultiCRM). Es lo único que ve quien es
  // solo colaborador. «Configurar tablero» se enseña por permiso (`permiso`), no
  // por rol: lo que se cambie en Configuración › Roles manda también aquí.
  // Aprobada para producción en la 2.2.0 (Diego, 16/10). «Por revisar» pasó a
  // «Historial de tareas» (CRM-ISEIE#419): quien hace la tarea la cierra él
  // mismo y nadie tiene una bandeja de «por aprobar» (tampoco Carlos).
  {
    label: 'Equipo de Desarrollo',
    icon: Code,
    // Para quien es solo tutora redactora, «Mis tareas»: funciona igual (Diego, 24/11/2026).
    labelRedactora: 'Mis tareas',
    items: [
      // El tutor, su tablero de tutores (Diego, 04/11): con «Ver su tablero».
      { to: '/tareas', label: 'Mi tablero', icon: Kanban, roles: [...ROLES_TAREAS, 'tutor'], end: true, permiso: 'tasks.view_own', oPermiso: 'tasks.view_own' },
      { to: '/tareas/historial', label: 'Historial de tareas', icon: ClockCounterClockwise, roles: [...ROLES_TAREAS, 'tutor'], permiso: 'tasks.view_own', oPermiso: 'tasks.view_own', recorrido: 'historial' },
      { to: '/tareas/configurar', label: 'Configurar tablero', icon: SlidersHorizontal, roles: ROLES_TAREAS, permiso: 'tasks.manage', oPermiso: 'tasks.manage', recorrido: 'configurar' },
      // «Mi factura» (#202): el colaborador con usuario sube aquí su factura del mes.
      // Aquí, junto a su tablero, como en MultiCRM: es lo otro que ve un colaborador.
      // Y la vendedora de la lista (CRM-ISEIE#422): con su ficha se le da «Subir su factura» a ella
      // (`oPermiso`), sin perder lo que ve como gestora. `conFicha`: solo quien tiene ficha viva;
      // un super admin (que lo puede todo) no la ve si no factura.
      { to: '/mi-factura', label: 'Mi factura', icon: Receipt, roles: ['colaborador', 'tutor_redactor'], permiso: 'facturas_colaborador.subir', oPermiso: 'facturas_colaborador.subir', conFicha: true },
      // Horas (#1329): el control de horas propio, una sola entrada. Con HORAS_ACTIVO en el
      // servidor y alguno de sus permisos; las gestoras no lo traen.
      { to: '/horas', label: 'Horas', icon: Clock, roles: ['admin', 'superadmin', 'colaborador', 'tutor_redactor'], permiso: ['horas.fichar', 'horas.view', 'horas.configurar'], oPermiso: ['horas.fichar', 'horas.view', 'horas.configurar'], colaboradorConPermiso: 'horas.fichar', funcion: 'horas' },
      // Monitask (#236): qué hace cada colaborador y el cotejo con sus facturas. Solo en
      // /staging y local hasta que Diego lo apruebe; además, con MONITASK_ACTIVO en el servidor.
      // Sale cuando el SERVIDOR lo tiene encendido (MONITASK_ACTIVO → `/auth/me` →
      // `funciones.monitask`), también en producción (gemela de CRM#236). Antes iba
      // detrás de SOLO_EN_PRUEBAS y en producción no salía nunca, aunque se encendiera.
      { to: '/equipo/actividad', label: 'Actividad', icon: ChartBar, roles: ['admin', 'superadmin'], permiso: 'monitask.view', funcion: 'monitask' },
    ],
  },
  {
    label: 'Captación',
    icon: Funnel,
    items: [
      { to: '/secuencias-email', label: 'Email', seguirPorRol: true,     icon: Envelope, roles: ['admin', 'superadmin'], sectionPrefixes: ['/secuencias-email', '/email-templates'], permiso: 'email_sequences.view' },
      { to: '/forms',           label: 'Formularios', seguirPorRol: true, icon: Globe,  roles: ['admin', 'superadmin'], sectionPrefixes: ['/forms'], permiso: 'forms.view' },
      // Make y Webhooks estaban aquí: desde la gemela de CRM#755, en Conexión ›
      // Webhooks. Lo que Webhooks pedía además (`forms.view`) va con su parte y su pestaña.
      { to: '/captacion/whatsapp', label: 'Widget web', seguirPorRol: true, icon: WhatsappLogo, roles: ['admin', 'superadmin', 'soporte'], permiso: 'widget.view' },
      // Campañas («Próximamente», #226) sale del menú hasta que tenga pantalla de verdad
      // (gemela de CRM#900; `menu-sin-proximamente-534`). Tráfico orgánico vuelve, ya
      // conectado a Search Console, en Publicidad (CRM-ISEIE#899); /seo lleva allí.
    ],
  },
  {
    label: 'Publicidad',
    icon: Megaphone,
    items: [
      // Meta Ads: administración por su rol; y en solo lectura a quien se le da
      // `meta_ads.view` (26/10/2026: Jonathan, Gustavo, Ruth, Julián, Jesús), también si es solo colaborador.
      { to: '/meta-ads',   label: 'Meta Ads',   icon: ChartBar, roles: ['admin', 'superadmin'], permiso: 'meta_ads.view', oPermiso: 'meta_ads.view', colaboradorConPermiso: 'meta_ads.view' },
      // Google Analytics (CRM-ISEIE#899, gemela de CRM#55): visitas → prospectos → ventas, por canal y por página.
      { to: '/google-analytics', label: 'Google Analytics', icon: ChartLineUp, roles: ['admin', 'superadmin'], permiso: 'google_analytics.view', oPermiso: 'google_analytics.view' },
      // Tráfico orgánico (CRM-ISEIE#899, gemela de CRM#36): Search Console, búsquedas, páginas e indexación.
      { to: '/trafico-organico', label: 'Tráfico orgánico', icon: MagnifyingGlass, roles: ['admin', 'superadmin'], permiso: 'search_console.view', oPermiso: 'search_console.view' },
      // Google Ads («Próximamente», #226) sale del menú hasta que tenga pantalla
      // (gemela de CRM#900; `menu-sin-proximamente-534`).
    ],
  },
  {
    label: 'Catálogo',
    icon: Books,
    items: [
      { to: '/products',   label: 'Productos',  icon: Package, sectionPrefixes: ['/products'], permiso: 'products.view' },
      // Por campus, con tutora y fecha (#336): también gestoras y tutoras, como en MultiCRM.
      // `oPermiso` (gemela de CRM#843): el tutor y el tutor redactor no tienen «Ver
      // productos», pero sus avisos («Te han asignado un curso») llevan aquí. Con
      // «Sus cursos» la pantalla se les abre (`rutaPermitida`); el menú no cambia,
      // porque la entrada sigue pidiendo `products.view` para salir.
      { to: '/products/pending', label: 'Cursos pendientes', icon: Clock, roles: ['admin', 'superadmin', ...ROLES_DE_GESTORA, 'tutor'], permiso: 'products.view', oPermiso: 'tutores.mis_cursos' },
      { to: '/woocommerce', label: 'WooCommerce', icon: ShoppingBag, roles: ['admin', 'superadmin'], permiso: 'woocommerce.view' },
      { to: '/configuracion/categorias-arbol', label: 'Árbol de categorías', icon: Tree, roles: ['admin', 'superadmin'], permiso: 'products.categorias' },
      // Gemela de CRM#976 (CRM#957): qué curso de Moodle es cada producto; sin él, la
      // matrícula automática no sabe dónde matricular. Admin y soporte de serie
      // (`moodle.cursos_producto`). En MultiCRM es /productos/cursos-moodle.
      { to: '/products/cursos-moodle', label: 'Cursos de Moodle', icon: GraduationCap, roles: ['superadmin', 'admin'], permiso: 'moodle.cursos_producto' },
      // «Certificados» (/documentos) fuera del menú: estaba vacío, y los títulos
      // ahora los emite Certifex desde Matrículas → Certificaciones (Diego, 30/09).
    ],
  },
  {
    label: 'Tutores',
    icon: ChalkboardTeacher,
    items: [
      { to: '/tutores', label: 'Tutores', icon: GraduationCap, roles: ['admin', 'superadmin'], sectionPrefixes: ['/tutores'], permiso: 'tutores.gestionar', oPermiso: 'tutores.gestionar' },
      // #408 (gemela de CRM#681): sus cursos en Moodle, con lo que tiene por corregir y contestar.
      // Y administración (Diego, 25/11, gemela de CRM), con «Mi campus de administración»: todo el campus.
      // Quien solo supervisa tutores (sin cursos propios ni administración) no tiene nada suyo
      // en «Mi campus»: la entrada dice dónde está lo que busca (UX 28/11, #885). Aquí el menú
      // no lleva subtítulo como en el 360, así que cambia el nombre.
      { to: '/mis-cursos/campus', label: 'Mi campus', labelSoloSupervisa: 'Supervisar tutores', icon: ClipboardText, roles: ['superadmin', 'admin', 'tutor', 'tutor_redactor'], statusTag: 'Pruebas', permiso: ['tutores.mis_cursos', 'tutores.campus_administracion', 'tutores.supervisar'] },
      // «Mis cursos» (sus cursos y su parte) ya no va en el menú: desde la #1392 es una
      // pestaña de «Mi campus», como en el 360 (Diego, 08/12). /mis-cursos sigue
      // abriéndola, porque los correos enlazan ahí.
      // Subir a los módulos de un curso de Moodle lo que hace la tutora redactora (archivos,
      // vídeos, enlaces, páginas, tareas, H5P y SCORM; plugin local_crm 1.19.0). Diego, 11/12,
      // gemela de CRM#1514. Va al bloque «Moodle» (bloquesDelMenu.js).
      { to: '/moodle/subir', label: 'Subir al campus', icon: UploadSimple, roles: ['superadmin', 'admin', 'soporte', 'tutor_redactor'], statusTag: 'Pruebas', permiso: 'moodle.subir_contenido', oPermiso: 'moodle.subir_contenido', funcion: 'contenido_moodle' },
      // Productos › Formaciones para la tutora redactora que crea cursos (Diego, 15/12):
      // las demás la tienen en Productos; ella no ve Productos. Solo con el permiso
      // dado a ella (crear o editar formaciones); sin él no sale.
      { to: '/products/formaciones', label: 'Formaciones', icon: BookOpen, roles: ['tutor_redactor'], soloRedactora: true, permiso: ['products.edit', 'products.create'] },
      // Consultas de alumnos (#188), como en MultiCRM: el tutor, su bandeja; administración, todas.
      { to: '/consultas', label: 'Consultas', icon: ChatCircleText, roles: ['admin', 'superadmin', 'tutor', 'tutor_redactor'], statusTag: 'Pruebas', sectionPrefixes: ['/consultas'], permiso: ['consultas.view', 'consultas.atender'], oPermiso: 'consultas.view' },
      { to: '/tutores/sin-tutor', label: 'Sin tutor', icon: Warning, roles: ['admin', 'superadmin'], permiso: 'tutores.gestionar', oPermiso: 'tutores.gestionar' },
      { to: '/tutores/comisiones', label: 'Comisiones', icon: Coins, roles: ['admin', 'superadmin'], permiso: 'tutores.gestionar', oPermiso: 'tutores.gestionar' },
    ],
  },
  {
    label: 'Finanzas',
    icon: Bank,
    items: [
      // El dashboard de finanzas, el mismo que MultiCRM abre en /finanzas. Llevaba
      // a /ventas, igual que la entrada de debajo: dos entradas para una sola
      // pantalla (#234). `end` para que no se encienda en /accounting/income.
      { to: '/accounting',            label: 'Dashboard', pestana: 'Resumen',          icon: ChartBar, roles: ['admin', 'superadmin'], statusTag: 'Pruebas', end: true, permiso: 'accounting.view' },
      { to: '/ventas',                label: 'Ventas',             icon: Receipt, statusTag: 'Pruebas', permiso: 'ventas.view' },
      { to: '/accounting/income',    label: 'Ingresos', seguirPorRol: true,           icon: TrendUp,      roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: 'conversions.view' },
      { to: '/revenue',              label: 'Conversiones', seguirPorRol: true,       icon: CurrencyEur, roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: 'conversions.view' },
      { to: '/expenses',             label: 'Egresos',            icon: TrendDown,    roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: 'expenses.view' },
      { to: '/accounting/receivable', label: 'Cuentas por cobrar', pestana: 'Cuotas', icon: Wallet,    roles: ['admin', 'superadmin', 'soporte', ...ROLES_DE_GESTORA], permiso: 'accounting.por_cobrar' },
      // #1028 (gemela de CRM#1439): vencen hoy, se suspenden mañana, suspendidos por impago y reactivados.
      { to: '/accounting/impagos', label: 'Impagos y suspensiones', pestana: 'Impagos', icon: Prohibit, roles: ['admin', 'superadmin', 'soporte', ...ROLES_DE_GESTORA], permiso: 'impagos.view' },
      { to: '/accounting/payable',   label: 'Cuentas por pagar',  icon: MoneyWavy,     roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: 'accounts_payable.view' },
      { to: '/commissions',          label: 'Comisiones',         icon: HandCoins,  roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: 'commissions.view' },
      { to: '/payroll',              label: 'Nóminas',            icon: Calculator,      roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: 'payroll.view' },
      { to: '/accounting/pendiente-facturar', label: 'Pendientes de facturar', seguirPorRol: true, icon: WarningCircle, roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: 'facturas.view' },
      { to: '/accounting/pagos-stripe', label: 'Pagos Stripe', seguirPorRol: true,    icon: CreditCard, roles: ['admin', 'superadmin'], permiso: 'stripe.view' },
      // Disputas de Stripe (#396, gemela de CRM#839): solo admin y super admin, cada uno las de sus campus.
      { to: '/accounting/disputas', label: 'Disputas de Stripe', pestana: 'Disputas', icon: Warning, roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: 'stripe.edit' },
      // Conciliación (gemela de CRM#949 / CRM#905): facturas sin cobro y cobros sin
      // factura, y enlazarlos. Es de administración: admin y super admin, cada uno en
      // sus campus. Sus pestañas, cada una con su permiso en `SIN_ENTRADA`; la entrada,
      // con el de cualquiera de ellas (basta uno): los cargos de Stripe (CRM#906) piden `stripe.edit`.
      { to: '/accounting/conciliacion', label: 'Conciliación', seguirPorRol: true, icon: ArrowsLeftRight, roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: ['facturas.gestionar', 'stripe.edit'] },
      // Registro automático de cobros (CRM#766): en producción sale al encender PayPal o los
      // extractos en Módulos y tareas programadas (#838, `funciones.cobros_externos`).
      // En /staging y en local, siempre: apagado, la pantalla dice dónde se enciende.
      { to: '/accounting/cobros-externos', label: 'PayPal y banco', icon: Wallet, roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: 'cobros_externos.view', funcion: SOLO_EN_PRUEBAS ? undefined : 'cobros_externos' },
      { to: '/accounting/facturas', label: 'Facturación', icon: Receipt, roles: ['admin', 'superadmin', 'soporte', ...ROLES_DE_GESTORA], sectionPrefixes: ['/accounting/facturas'], permiso: ['facturas.emitir', 'facturas.configurar'], oPermiso: 'facturas.emitir' },
      // Facturas de colaboradores (#202): en evaluación, solo en /staging y en local.
      { to: '/accounting/facturas-colaboradores', label: 'Facturas de colaboradores', icon: Receipt, roles: ['admin', 'superadmin'], permiso: 'facturas_colaborador.ver_todas' },
      { to: '/accounting/integrations', label: 'Integraciones',   icon: PlugsConnected, roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: 'integrations.view' },
    ],
  },
  {
    label: 'Análisis',
    icon: ChartPieSlice,
    items: [
      { to: '/informes',     label: 'Reportes',      icon: ChartLineUp, sectionPrefixes: ['/informes', '/activity'] },
      // Por que no compran (#170). Fuera de produccion hasta aprobarlo.
      ...(PROCESO_EN_PRUEBAS ? [{ to: '/informes/feedback', label: 'Feedback', seguirPorRol: true, icon: ChatCircleText, roles: ['admin', 'superadmin'], permiso: 'feedback.view' }] : []),
      // Las pantallas de IA del CRM (#30) —Pregunta a tus datos y Chat IA— están
      // APAGADAS (Diego, 10/11/2026: se usa Claude por el MCP), como en MultiCRM.
      // Se encienden juntas con `PANTALLAS_IA` (`shared/lib/pantallasIA.js`).
      ...(PANTALLAS_IA
        ? [
          // Preguntarle a los datos (#30): además, solo en pruebas hasta que
          // haya clave y tope de gasto (#22).
          ...(SOLO_EN_PRUEBAS ? [{ to: '/informes/preguntar', label: 'Pregunta a tus datos', icon: Sparkle, roles: ['admin', 'superadmin'], permiso: 'reports_ia.generar' }] : []),
          // Próximamente (#226): depende de la API de Claude, cuya clave y cuyo
          // módulo (`claude-chat`) ISEIE no tiene.
          { to: '/chat-ia',     label: 'Chat IA',       icon: ChatCircleText, roles: ['admin', 'superadmin'], comingSoon: true },
        ]
        : []),
    ],
  },
  {
    // Clientes = consulta de datos de clientes (no ventas). Va al final.
    label: 'Clientes',
    icon: UsersThree,
    items: [
      { to: '/clients',    label: 'Clientes',   icon: UserCheck, sectionPrefixes: ['/clients'], permiso: 'clients.view' },
      { to: '/leads/revision-duplicados', label: 'Revisión duplicados', icon: GitMerge, roles: ['admin', 'superadmin'], permiso: 'leads.duplicados' },
      { to: '/leads/duplicados', label: 'Buscar duplicados', icon: CopySimple, roles: ['admin', 'superadmin'], permiso: 'leads.duplicados' },
      { to: '/matriculas', label: 'Solicitud de admisión', icon: GraduationCap, permiso: 'matriculas.view' },
      // Apostilla de La Haya (gemela de CRM#1130): el trámite de cada apostilla vendida. La ven
      // todos los que entran al CRM salvo tutores, colaboradores y redactoras (`apostillas.view`).
      { to: '/clients/apostillas', label: 'Apostillas', icon: Stamp, permiso: 'apostillas.view' },
      // Diplomas de Certifex (#272): lo que piden los alumnos desde Moodle, aprobarlo,
      // enviarlo y revocarlo. Administración, como en MultiCRM, y además, para VERLO en
      // solo lectura, quien tenga `diplomas.view` (#223, `oPermiso`), y para emitir,
      // quien tenga `diplomas.emit` (Diego, 22/10/2026: «que Dayana pueda emitir»). Se
      // enciende por configuración, como Certificaciones (VITE_CERTIFEX_PANEL).
      ...(certifexPanel ? [{ to: '/matriculas/diplomas', label: 'Diplomas', icon: Certificate, roles: ['superadmin', 'admin'], permiso: ['diplomas.view', 'diplomas.emit'], oPermiso: ['diplomas.view', 'diplomas.emit'] }] : []),
    ],
  },
  {
    // Conexión: el MCP de Claude y los Conectores (WordPress, tiendas, APIs), como en
    // MultiCRM. Diego, 30/09: «en iseie no puedo ver el status de conectores de mcp,
    // no está ese apartado, tiene que ponerlos como en el 360».
    // `accesoMcp` y no `roles`: soporte se salta los roles, y aquí no puede. Es la
    // misma regla que el servidor (`puedeUsarMcp` en mcp.acceso.js).
    label: 'Conexión',
    icon: PlugsConnected,
    items: [
      { to: '/conexion/mcp', label: 'MCP', icon: Robot, accesoMcp: true },
      { to: '/conexion/lectura-mensajes', label: 'Lectura de mensajes con IA', icon: Robot, roles: ['admin', 'superadmin'], permiso: 'connectors.view' },
      // #335, como en MultiCRM: los cursos, alumnos y recursos de los Moodle de cada campus.
      // En el menú, «Moodle › Cursos y alumnos» (apartado Moodle, Diego 25/11: `bloquesDelMenu.js`).
      { to: '/conexion/moodle', label: 'Moodle', icon: GraduationCap, roles: ['admin', 'superadmin'], permiso: 'moodle.view' },
      { to: '/conexion/conectores', label: 'Conectores', icon: CloudArrowDown, roles: ['admin', 'superadmin'], permiso: 'connectors.view' },
      // Todos los webhooks en un sitio, señalados por su función (gemela de
      // CRM#755, Diego 05/11: «hay demasiados y están repartidos por el menú»).
      // Reúne los que estaban en Captación (Webhooks, Make) y el de
      // transferencias, que estaba aquí suelto (Diego, 15/10). Se ve con el
      // permiso de alguna de las tres entradas que sustituye (PERMISOS_WEBHOOKS,
      // arriba); dentro, cada tarjeta pide el suyo. La de Webhooks pedía además
      // `forms.view`: la pantalla lee `/api/forms`.
      { to: '/conexion/webhooks', label: 'Webhooks', icon: WebhooksLogo, roles: ['admin', 'superadmin'], permiso: PERMISOS_WEBHOOKS,
        partes: [{ permiso: 'webhooks.view', tambienPermiso: 'forms.view' }, { permiso: 'make.view' }, { permiso: 'webhooks_salientes.view' }] },
      { to: '/conexion/asignacion-leads', label: 'Asignación de leads', icon: Shuffle, roles: ['admin', 'superadmin'], permiso: 'webhooks_salientes.view' },
    ],
  },
  // El apartado Moodle (Diego, 25/11/2026: «que en el menú salga un apartado de
  // Moodle […] y poder meter todo lo de Moodle ahí»; gemela del 360). Sus entradas
  // se declaran donde estaban, con sus permisos y roles, y `bloquesDelMenu.js` las
  // trae aquí (Mi campus, Consultas, Cursos y alumnos, Cursos de Moodle, Cursos
  // pendientes, Diplomas). La única propia es la conexión del campus: la tarjeta
  // Moodle de Integraciones, con el mismo permiso que «Integraciones».
  {
    label: 'Moodle',
    icon: Student,
    items: [
      { to: '/moodle/conexion', label: 'Conexión del campus', icon: PlugsConnected, roles: ['admin', 'superadmin'], permiso: 'integrations.view' },
    ],
  },
  {
    label: 'Sistema',
    icon: Gear,
    items: [
      // Lo que trae cada versión (Diego, 28/09). La 2.0.0 cuenta lo que aún está
      // en pruebas: sale con ello.
      ...(PROCESO_EN_PRUEBAS ? [{ to: '/novedades', label: 'Novedades', icon: Sparkle, roles: ['superadmin', 'admin', ...ROLES_DE_GESTORA, 'soporte'], permiso: 'novedades.view' }] : []),
      // El chat interno del equipo, como en MultiCRM.
      { to: '/mensajes', label: 'Mensajes', icon: ChatsCircle, permiso: 'mensajes.usar' },
      { to: '/solicitudes-cambio', label: 'Solicitudes de cambio', icon: GitMerge, permiso: 'change_requests.view' },
      // Para todos. También para quien es SOLO tutora, redactora o colaborador, a
      // quienes el menú solo enseña lo que les nombra (gemela de CRM#1420): la campana
      // ya la tenían y «Ver todas» no les llevaba a ningún sitio.
      { to: '/notificaciones', label: 'Notificaciones',   icon: Bell, tambienRolesRecortados: true },
      // El tutor entra aqui: es donde cambia su contraseña.
      { to: '/preferencias',    label: 'Mis preferencias', icon: Sliders, roles: ['superadmin', 'admin', ...ROLES_DE_GESTORA, 'tutor', 'colaborador', 'tutor_redactor'] },
      { to: '/soporte',        label: 'Soporte',          icon: Headset },
      // Incidencias (gemela de CRM#612), al lado de Soporte. Los mismos roles
      // que traen `incidencias.view` de serie (la gestora ve las suyas).
      { to: '/incidencias',    label: 'Incidencias',      icon: WarningDiamond, roles: ['superadmin', 'admin', ...ROLES_DE_GESTORA, 'soporte'], permiso: 'incidencias.view' },
      { to: '/manual',         label: 'Manual del CRM',   icon: BookOpen },
      { to: '/status',         label: 'Status',           icon: Pulse },
      // Módulos y tareas programadas (gemela de CRM#1276): encender, apagar y la hora de cada tarea. Solo super admin.
      { to: '/configuracion/tareas-programadas', label: 'Módulos y tareas programadas', icon: Clock, roles: ['superadmin'], permiso: 'tareas_programadas.view' },
      // El registro (#111), como en MultiCRM: quién hizo qué y, en «todos», los sucesos
      // del sistema. Los mismos roles que exige el servidor.
      { to: '/registro',       label: 'Registro',         icon: ClipboardText, roles: ['superadmin', 'admin'], permiso: 'registro.view' },
      // La Bandeja de correos (#701, gemela de CRM#146 y CRM#1032): lo que llega a los
      // buzones conectados. Los mismos roles que el Registro: enseña el TEXTO de correos.
      { to: '/correos',        label: 'Correos',          icon: EnvelopeSimple, roles: ['superadmin', 'admin'], permiso: 'correos.view' },
    ],
  },
  ];
}
// Versión «tal como se sabe al compilar»: la siguen usando las funciones de
// aquí que no viven dentro de un componente (permisos de ruta, etiquetas) —
// #892 no cambia ésas, solo lo que se pinta.
export const SECCIONES_DE_ANTES = construirSecciones();

// El menú corto (gemela de CRM#1441, `MENU_CORTO` en bloquesDelMenu.js): los bloques y,
// como «Bloque › Entrada», las entradas nuevas que recogen varias de antes. Cada una con
// su icono y, si las tiene, sus pestañas que no son entradas (`pestanasExtra`) o las
// rutas que la encienden sin ser pestaña (`rutasExtra`).
const BLOQUES_DEL_MENU = {
  Hoy: { icon: House },
  Comercial: { icon: UsersThree },
  Captación: { icon: Funnel },
  'Alumnos y campus': { icon: ChalkboardTeacher },
  Dinero: { icon: Bank },
  Más: { icon: DotsThreeCircle },
  Ajustes: { icon: Gear },
  'Avisos y ayuda': { icon: Info },
  'Hoy › Hoy': { icon: Tray },
  'Hoy › Tareas': { icon: CheckSquare },
  // El análisis de ventas y las ventas sin formación cuelgan de Ventas.
  'Comercial › Ventas': { icon: ChartLineUp, rutasExtra: ['/ventas/analisis'], pestanasExtra: [{ label: 'Sin formación', to: '/ventas/sin-formacion' }] },
  'Comercial › Clientes': { icon: UserCheck },
  'Captación › Campañas': { icon: Envelope, pestanasExtra: [{ label: 'Plantillas', to: '/email-templates' }] },
  'Captación › Formularios y web': { icon: Globe },
  'Captación › Anuncios': { icon: Megaphone },
  'Alumnos y campus › Tutores': { icon: GraduationCap },
  'Alumnos y campus › Mi campus': { icon: ClipboardText },
  'Alumnos y campus › Cursos de Moodle': { icon: Books },
  'Dinero › Resumen': { icon: ChartBar },
  'Dinero › Cobros': { icon: CreditCard },
  'Dinero › Facturación': { icon: Receipt },
  'Dinero › Pagos y equipo': { icon: HandCoins },
  'Más › Productos': { icon: Package, pestanasExtra: [{ label: 'Árbol', to: '/products/tree' }, { label: 'Formaciones', to: '/products/formaciones' }] },
  'Más › Informes': { icon: ChartLineUp },
  'Ajustes › Conexiones': { icon: PlugsConnected },
  'Ajustes › Reparto de prospectos': { icon: Shuffle },
  'Ajustes › Sistema': { icon: Wrench },
  'Ajustes › Mi cuenta': { icon: UserCircle },
  'Avisos y ayuda › Avisos': { icon: Bell },
  'Avisos y ayuda › Ayuda': { icon: Question },
};

/** La versión en vivo (#892): se le pasa el valor real del servidor. */
export function construirNavSections(certifexPanel = CERTIFEX_PANEL) {
  return reagruparMenu(construirSecciones(certifexPanel), BLOQUES_DEL_MENU);
}

export const NAV_SECTIONS = reagruparMenu(SECCIONES_DE_ANTES, BLOQUES_DEL_MENU);

/**
 * Los bloques que no van en la lista del menú del PC (gemela de CRM#1441): «Ajustes»
 * se abre desde la rueda del pie, y «Avisos y ayuda» es la campana y la ayuda (el «?»
 * del pie). En el «Más» del móvil sí salen, como un bloque más.
 */
export const BLOQUE_EN_LA_RUEDA = 'Ajustes';
export const BLOQUE_FUERA_DEL_PC = 'Avisos y ayuda';
/** Los bloques que arrancan plegados (cada uno recuerda luego cómo lo dejaste). */
export const BLOQUES_PLEGADOS = ['Captación', 'Más'];
/** El bloque de arriba no lleva rótulo: Hoy, WhatsApp y Tareas, siempre a la vista. */
export const BLOQUE_SIN_ROTULO = 'Hoy';
/** Hasta cuántas entradas (fuera de las de arriba) van juntas bajo «Registros». */
export const MAXIMO_PARA_REGISTROS = 6;
/** Con tantas pantallas o menos, las de dentro de cada entrada salen abiertas de serie. */
export const PANTALLAS_A_LA_VISTA = 14;
/** La portada de ISEIE: «Hoy» (en el 360 es «/»). */
export const RUTA_HOY = '/dashboard';
/** La lista de prospectos (en el 360, «/prospectos»). */
export const RUTA_PROSPECTOS = '/leads';

/**
 * El `data-recorrido` de cada bloque del menú: «menu-» y su nombre sin tildes
 * («Captación y publicidad» → `menu-captacion-y-publicidad`). Lo señalan el
 * recorrido del menú (#611) y el recorrido general según el rol (#681, gemela
 * de CRM#1012).
 */
export function anclaDelBloque(label) {
  return `menu-${String(label).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
}

// Interruptor de compilacion para dejar una parte fuera de una instalacion sin
// borrar su codigo. Se usa con WhatsApp, que en produccion todavia no se enciende
// —esta en revision— pero viaja en el mismo build que el resto.
const APAGADOS = String(import.meta.env.VITE_MODULOS_APAGADOS || '')
  .split(',').map((s) => s.trim()).filter(Boolean);

/**
 * Que entradas del menu ve alguien.
 *
 * Recibe TODOS sus roles, no uno: desde que se puede tener mas de uno, «es
 * gestor» dejo de ser una pregunta de igualdad.
 */
// Espejo de `puedeUsarMcp` (backend/src/modules/mcp/mcp.acceso.js). Con el rol
// PRINCIPAL, como el servidor: un rol añadido no da el MCP.
export function tieneAccesoMcp(can) {
  // «Usar el MCP» del catálogo (#230, gemela de CRM#423), como el servidor (`puedeUsarMcp`).
  return typeof can === 'function' && can('mcp.usar') === true;
}

//
// `can` es el de usePermission: lo usa `oPermiso`, una entrada que se ve por su rol
// O por un permiso del sistema de Roles (Diplomas, #223), como en MultiCRM.
export function canSeeItem(item, role, soloColaboraciones, permisos, can) {
  const roles = Array.isArray(role) ? role.filter(Boolean) : [role].filter(Boolean);
  const es = (...r) => r.some((x) => roles.includes(x));
  // «Por su rol o porque se le ha dado»: quien tiene el permiso la ve aunque su rol
  // no esté en `roles`. Lo que ve dentro lo recorta la pantalla (y la API).
  // `oPermiso` puede ser una lista: basta con uno (Diplomas: ver O emitir).
  const porPermiso = Boolean(item.oPermiso && typeof can === 'function'
    && [].concat(item.oPermiso).some((p) => can(p) === true));
  if (item.apagable && APAGADOS.includes(item.apagable)) return false;
  // Una entrada solo para quien es SOLO tutora redactora (Formaciones, 15/12): los demás
  // con ese permiso ya la tienen en Productos y la verían dos veces.
  if (item.soloRedactora && !(roles.length > 0 && roles.every((r) => r === 'tutor_redactor'))) return false;
  // Una función que enciende el servidor (`/auth/me` → `funciones`): apagada, no sale.
  if (item.funcion === 'links_pago' && !linksPagoEncendidos(permisos)) return false;
  if (item.funcion && item.funcion !== 'links_pago' && !funcionEncendida(permisos, item.funcion)) return false;
  // El permiso de la pantalla (#230, gemela de CRM#423): sin él no sale, sea quien
  // sea. Es el mismo mapa que mira el servidor; quitarle a alguien «Ver
  // prospectos» le quita también la entrada. Los `roles` de cada entrada siguen
  // diciendo a quién se le enseña de serie. `permiso` puede ser una lista: basta
  // con uno (Diplomas: ver O emitir).
  if (item.permiso && !(typeof can === 'function' && [].concat(item.permiso).some((p) => can(p) === true))) return false;
  if (!tieneLosDeMas(item, can)) return false;
  // «Mi factura» (CRM-ISEIE#422): quien no es colaborador ni tutor redactor la ve solo si
  // tiene ficha viva en Facturas de colaboradores (`factura_propia`, de /auth/me): la
  // lista explícita de vendedoras, no el rol. Ni el super admin sin ficha.
  if (item.conFicha && !es('colaborador', 'tutor_redactor') && permisos?.factura_propia !== true) return false;
  // Una entrada que junta varias (Conexión › Webhooks, gemela de CRM#755): sale
  // si alguna de sus `partes` se puede abrir, cada una con su permiso y lo que
  // pide además (`tambienPermiso`), como salían las entradas que sustituye.
  if (Array.isArray(item.partes) && !item.partes.some((p) => (!p.permiso || (typeof can === 'function' && can(p.permiso) === true))
    && tieneLosDeMas(p, can))) return false;
  // MCP de Claude: «Usar el MCP» del catálogo, como el servidor.
  // Va ANTES del atajo de soporte y del recorte del tutor: «roles únicamente».
  if (item.accesoMcp) return tieneAccesoMcp(can);
  // Un tutor solo ve lo suyo: lo que no le nombre expresamente queda fuera.
  // Al reves —listar lo prohibido— se olvida siempre algo, y lo que se olvida
  // es un tutor paseandose por Prospectos o por Finanzas.
  // El recorte del tutor es para quien es SOLO tutor.
  // Lo que es de todos de verdad (Notificaciones) lo ven también ellos.
  const recortado = (roles.length === 1 && roles[0] === 'tutor')
    || (roles.length > 0 && (roles.every((r) => r === 'colaborador') || roles.every((r) => r === 'tutor_redactor')));
  if (recortado && item.tambienRolesRecortados) return true;
  if (roles.length === 1 && roles[0] === 'tutor') {
    return Array.isArray(item.roles) && item.roles.includes('tutor');
  }
  // Lo mismo para quien es SOLO colaborador (#210, fase 5): Tareas y sus
  // preferencias. El servidor le responde 403 en todo lo demas.
  if (roles.length > 0 && roles.every((r) => r === 'colaborador')) {
    // Lo que no es de su rol, solo si se le ha dado a propósito para él (Meta
    // Ads, 26/10/2026). `oPermiso` a secas no basta: Diplomas no es para un colaborador.
    if (item.colaboradorConPermiso) return typeof can === 'function' && can(item.colaboradorConPermiso) === true;
    // «Historial de tareas» y «Configurar tablero», solo con su clave (como en MultiCRM).
    if (item.permiso && String(item.permiso).includes('.') && !(typeof can === 'function' && can(item.permiso) === true)) return false;
    return Array.isArray(item.roles) && item.roles.includes('colaborador');
  }
  // Y para quien es SOLO tutor redactor (CRM-ISEIE#420): su tablero, su factura,
  // sus consultas y sus cursos. El servidor le responde 403 en todo lo demas.
  if (roles.length > 0 && roles.every((r) => r === 'tutor_redactor')) {
    return Array.isArray(item.roles) && item.roles.includes('tutor_redactor');
  }
  // Un gestor de colaboraciones se dedica SOLO a los tutores: no lleva
  // prospectos, ni ventas, ni finanzas. Se declara lo que puede ver, igual que
  // con el tutor — enumerar lo prohibido deja fuera siempre la pantalla nueva.
  if (soloColaboraciones) {
    // «Sin tutor» faltaba, y era un olvido de la lista, no una decisión: el
    // servidor ya la dejaba entrar —`formacionesSinTutor` pasa por
    // `exigirGestion`, que acepta la casilla de colaboraciones— y era la
    // pantalla la que se la escondía. Y es justo la que dice qué formaciones
    // están sin cubrir, o sea el trabajo de quien lleva las colaboraciones.
    //
    // Van las TRES del apartado. «Mis cursos» no: esa es la de un tutor
    // mirando lo suyo, no la de quien los organiza.
    // Y lo que se le haya dado a propósito (`oPermiso`, #223).
    return ['/tutores', '/tutores/sin-tutor', '/tutores/comisiones', '/preferencias']
      .includes(item.to) || porPermiso;
  }

  // La entrada de Facturación la ve quien PUEDE facturar o configura la facturación (soporte):
  // la casilla de antes es ahora una excepción de la persona (migración 239) y la
  // mira el `permiso` de arriba, como el resto.

  if (!item.roles) return true;
  if (es('superadmin', 'soporte')) return true;
  // El menú, por permiso y no por rol (gemela de CRM#1046; #230: «el rol solo vale
  // para el ALCANCE»). Una entrada que pide `permiso` sale a quien lo TIENE —ya
  // mirado arriba—, sea cual sea su rol: una gestora con permisos de admin dados
  // como excepción ve sus pantallas (Productos con `products.view`, por ejemplo).
  // Los `roles` de la entrada solo deciden a quién se le enseña de serie cuando la
  // entrada NO pide permiso. Antes esto era solo del project manager (Diego, 04/11).
  // Lo que ve dentro, de sus campus o solo lo suyo: lo recorta el servidor.
  //
  // `seguirPorRol` (pendiente de Diego): entradas cuyo permiso trae DE SERIE el
  // rol de gestora. Con esta regla le saldrían a todas las gestoras; hasta que
  // Diego decida, siguen saliendo solo a sus `roles` (o con `oPermiso`). El
  // project manager las ve como antes, por su permiso.
  if (item.permiso && !item.comingSoon && (!item.seguirPorRol || es('project_manager'))) return true;
  return item.roles.some((r) => roles.includes(r)) || porPermiso;
}

/**
 * ¿Puede abrir esta pantalla, por la dirección? (#631, gemela de CRM#643)
 *
 * El menú ya esconde lo que no se puede usar cuando la entrada declara su
 * `permiso`, pero escribiendo la dirección la pantalla se abría igual y luego
 * llegaba el 403. Esta es la misma regla, para la ruta: todas las entradas del
 * menú que llevan a ella; si alguna pide `permiso` y ninguna lo cumple (ni su
 * `oPermiso`), está cerrada. Solo el permiso, nunca el rol (#230): los `roles`
 * de cada entrada dicen a quién se le enseña de serie, no quién entra. Lo que no
 * está en el menú (fichas de detalle…) no se toca.
 */
const SIN_ENTRADA = {
  // El chat de WhatsApp también se abre por `/whatsapp` (App.jsx), sin entrada.
  // Lo mismo que su entrada «Chat» (`/whatsapp/chat`): usarlo. Antes valía también
  // supervisarlo, y a un supervisor sin WhatsApp propio el chat le arrancaba
  // pidiendo SU sesión: cuatro 403 (CRM#1377 / ISEIE#989). La supervisión se hace
  // desde el Banco de mensajes (Diego, 03/12: «que pida lo mismo que /whatsapp/chat»).
  '/whatsapp': 'whatsapp.usar',
  // Las pestañas de Conexión › Webhooks (gemela de CRM#755): el permiso de las
  // entradas que tenían en el menú antes de juntarse.
  '/conexion/webhooks/prospectos': ['webhooks.view'],
  '/conexion/webhooks/make': ['make.view'],
  '/conexion/webhooks/transferencias': ['webhooks_salientes.view'],
  // Las pestañas de Finanzas › Conciliación (CRM#905): la de facturas y cobros.
  '/accounting/conciliacion/facturas': 'facturas.gestionar',
  // La de cargos de Stripe (CRM#906): la clave de «Asociar» en Pagos Stripe.
  '/accounting/conciliacion/cargos-stripe': 'stripe.edit',
  // Productos › Formaciones (gemela de CRM#1113): crear y editar formaciones con sus
  // módulos. A quien puede editar el catálogo; el servidor pide lo mismo.
  '/products/formaciones': ['products.edit', 'products.create'],
};
// Lo que esas rutas piden ADEMÁS (todos), como `tambienPermiso` en una entrada
// del menú. La pestaña Prospectos es la pantalla de Captación › Webhooks, que
// lee y escribe en `/api/forms`: con `webhooks.view` solo, daba 403.
const SIN_ENTRADA_TAMBIEN = {
  '/conexion/webhooks/prospectos': 'forms.view',
};

export function rutaPermitida(pathname, can) {
  const ruta = String(pathname || '').replace(/\/+$/, '') || '/';
  const tiene = (claves) => typeof can === 'function' && [].concat(claves).some((p) => can(p) === true);
  const suyas = [];
  const recorrer = (items) => {
    for (const it of items || []) {
      if (it.to && !it.href && it.to === ruta) suyas.push(it);
      if (it.children) recorrer(it.children);
    }
  };
  for (const s of NAV_SECTIONS) recorrer(s.items);
  // Rutas sin entrada propia en el menú: su permiso, aquí.
  if (!suyas.length && SIN_ENTRADA[ruta]) suyas.push({ permiso: SIN_ENTRADA[ruta], tambienPermiso: SIN_ENTRADA_TAMBIEN[ruta] });
  if (!suyas.length) return true;
  return suyas.some((it) => tieneLosDeMas(it, can) && (!it.permiso || tiene(it.permiso) || (it.oPermiso && tiene(it.oPermiso))));
}

/**
 * `tambienPermiso`: lo que pide ADEMÁS la pantalla, porque es lo que mira el
 * servidor. Todos, no basta uno. Captación › Webhooks pide `webhooks.view`
 * —lo que dice el catálogo— pero la pantalla lee y escribe en `/api/forms`
 * (los webhooks de captación son formularios con `kind='webhook'`), que pide
 * `forms.*`: con uno solo de los dos la pantalla se abría y daba 403.
 */
export function tieneLosDeMas(item, can) {
  if (!item?.tambienPermiso) return true;
  return typeof can === 'function' && [].concat(item.tambienPermiso).every((p) => can(p) === true);
}

/**
 * La clave del permiso que le falta para abrir esta pantalla (gemela de
 * CRM#820), para que «No tienes acceso» ofrezca pedir ESE. Con la misma regla
 * que `rutaPermitida`: la primera clave del catálogo que pide su entrada del
 * menú y no tiene. `null` si la puede abrir o no se sabe cuál es.
 */
export function permisoQueFalta(pathname, can) {
  if (rutaPermitida(pathname, can)) return null;
  const ruta = String(pathname || '').replace(/\/+$/, '') || '/';
  const claves = [];
  const recorrer = (items) => {
    for (const it of items || []) {
      if (it.to && !it.href && it.to === ruta && it.permiso) claves.push(...[].concat(it.permiso));
      if (it.children) recorrer(it.children);
    }
  };
  for (const s of NAV_SECTIONS) recorrer(s.items);
  if (!claves.length && SIN_ENTRADA[ruta]) claves.push(...[].concat(SIN_ENTRADA[ruta]), ...[].concat(SIN_ENTRADA_TAMBIEN[ruta] || []));
  return claves.find((c) => String(c).includes('.') && !(typeof can === 'function' && can(c) === true)) || null;
}

/** Vanessa y quien lleve las colaboraciones: solo tutores. Un admin con la casilla NO se recorta. */
export function esSoloColaboraciones(user) {
  return user?.gestor_colaboraciones === true
    && !['superadmin', 'admin', 'soporte'].includes(user?.role);
}

/** Los roles con los que se mira el menú: todos los suyos (sin ninguno, gestor). */
function rolesDelMenu(user) {
  return rolesDe(user).length ? rolesDe(user) : ['gestor'];
}

/**
 * Una entrada tal como la ve esa persona: Reportes lleva a /informes o a /activity
 * según su permiso, y «Mi campus» se llama «Supervisar tutores» a quien solo supervisa.
 */
function comoLaVe(it, role, can) {
  let out = it;
  if (it.sectionPrefixes?.includes('/informes') && it.sectionPrefixes?.includes('/activity')) {
    // #1184: lo decide el permiso, no el rol (antes comparaba la lista de roles con un
    // texto y nunca coincidía: todos iban a Actividad). Quien ve informes (todos los
    // roles traen al menos los suyos) va a Reportes; si no, a Actividad.
    const veInformes = can?.('reports.view') || can?.('reports.mis_informes');
    out = { ...out, to: veInformes ? '/informes' : '/activity' };
  }
  // Quien solo supervisa tutores (UX 28/11, #885): en «Mi campus» no tiene nada suyo,
  // así que la entrada dice lo que sí encuentra. La regla es la misma con la que la
  // pantalla le abre la pestaña «Supervisión de tutores».
  if (it.labelSoloSupervisa && soloSupervisaTutores(can)) out = { ...out, label: it.labelSoloSupervisa };
  return out;
}

/**
 * Las entradas de una sección que ve alguien (#230, gemela de CRM#423: sacado del
 * componente para poder probar qué menú ve cada perfil sin montarlo). Lo de dentro
 * de una entrada (sus pestañas) se filtra luego con `canSeeItem` (`paginasDeLaEntrada`).
 */
export function entradasDeSeccion(section, { user, can, soloColab }) {
  const role = rolesDelMenu(user);
  const ve = (it) => canSeeItem(comoLaVe(it, role, can), role, soloColab, user, can);
  return section.items
    .map((it) => (it.children ? { ...comoLaVe(it, role, can), children: it.children.map((c) => comoLaVe(c, role, can)) } : comoLaVe(it, role, can)))
    // Una entrada nueva que recoge varias (gemela de CRM#1441, `agrupa`) no tiene
    // permiso ni rol propios: se ve si se ve alguna de las suyas, cada una con lo suyo.
    .filter((it) => (it.agrupa ? it.children.some(ve) : ve(it)));
}

/**
 * Las pantallas de una entrada que ve alguien, en su orden: las de dentro que
 * puede abrir (sus pestañas), o la propia entrada si no tiene nada dentro.
 */
export function paginasDeLaEntrada(item, { user, can, soloColab }) {
  if (!item.children) return [item];
  const role = rolesDelMenu(user);
  return item.children.filter((c) => canSeeItem(c, role, soloColab, user, can));
}

/**
 * Cada entrada del menú que ve alguien, con su bloque y sus pantallas
 * (`paginasDeLaEntrada`). Una entrada sin ninguna pantalla que abrir no sale.
 * `ctx.secciones`: el menú en vivo (#892, `construirNavSections`); sin él, el de serie.
 */
export function entradasDelMenu(ctx) {
  return (ctx.secciones || NAV_SECTIONS).flatMap((seccion) => entradasDeSeccion(seccion, ctx)
    .map((item) => ({ seccion, item, paginas: paginasDeLaEntrada(item, ctx) }))
    .filter((e) => e.paginas.length > 0));
}

/**
 * Todas las pantallas que esa persona tiene en el menú, en una lista plana. La barra
 * de abajo del móvil (gemela de CRM#1441) solo enseña un atajo si su pantalla está
 * aquí: el mismo filtro que el menú, no otra lista.
 */
export function entradasVisiblesDelMenu({ user, can }) {
  const ctx = { user, can, soloColab: esSoloColaboraciones(user) };
  return entradasDelMenu(ctx)
    .flatMap((e) => e.paginas)
    .filter((e) => !!e.to && !e.comingSoon && isBetaAllowed(e.to));
}

/** Adónde lleva una entrada: a su primera pantalla que se puede abrir. */
export function destinoDeLaEntrada(paginas) {
  const p = paginas.find((x) => x.to && !x.comingSoon && isBetaAllowed(x.to)) || paginas[0];
  return p?.irA || p?.to;
}

const encaja = (camino, ruta) => camino === ruta || camino.startsWith(`${ruta}/`);

/**
 * De qué entrada es una ruta, entre las que ve esa persona (gemela de CRM#1441): la
 * que tiene la pantalla que encaja más de cerca. Cuentan sus pestañas, sus prefijos
 * (`sectionPrefixes`), las de más (`pestanasExtra`) y las rutas que la encienden
 * (`rutasExtra`): la ficha de un prospecto (`/leads/12`) es de Prospectos, y la
 * cola (`/leads/cola`), de Hoy. El `end` de una pantalla es para su pestaña, no
 * para esto.
 */
export function entradaDeLaRuta(pathname, entradas) {
  const ruta = String(pathname || '').replace(/\/+$/, '') || '/';
  let mejor = null;
  let largo = -1;
  for (const e of entradas) {
    const rutas = [
      ...e.paginas.flatMap((p) => [
        p.to && { to: p.to },
        p.irA && { to: p.irA, exacta: true },
        ...(p.sectionPrefixes || []).map((to) => ({ to })),
      ]),
      ...(e.item.pestanasExtra || []).map((t) => ({ to: t.to })),
      ...(e.item.rutasExtra || []).map((to) => ({ to })),
    ].filter(Boolean);
    for (const r of rutas) {
      const ok = r.exacta ? ruta === r.to : encaja(ruta, r.to);
      if (ok && r.to.length > largo) { mejor = e; largo = r.to.length; }
    }
  }
  return mejor;
}

/**
 * Las pestañas de la entrada en la que se está (gemela de CRM#1441): sus pantallas,
 * con su nombre corto (`pestana`) si lo tiene, y las de más que puede abrir. Una
 * pestaña se marca solo en su ruta exacta si otra de la fila cuelga de ella
 * (`/accounting` y `/accounting/income`); si no, también en lo que cuelga de ella.
 *
 * `null` si la ruta no es de ninguna entrada; `esGrupo: false` si su entrada no
 * lleva pestañas (no tiene nada dentro, o `sinPestanas`).
 */
export function pestanasDeLaRuta(pathname, ctx) {
  const e = entradaDeLaRuta(pathname, entradasDelMenu(ctx));
  if (!e) return null;
  if (!e.item.children || e.item.sinPestanas) return { entrada: e.item, esGrupo: false, pestanas: [] };
  const pestanas = [
    ...e.paginas
      .filter((p) => p.to && !p.href && !p.comingSoon && isBetaAllowed(p.to))
      .map((p) => ({ label: p.pestana || p.label, to: p.to, exacta: !!p.end, ...(p.recorrido ? { recorrido: p.recorrido } : {}) })),
    ...(e.item.pestanasExtra || [])
      .filter((t) => rutaPermitida(t.to, ctx.can))
      .map((t) => ({ label: t.label, to: t.to, exacta: false })),
  ];
  return {
    entrada: e.item,
    esGrupo: true,
    pestanas: pestanas.map(({ exacta, ...t }) => ({
      ...t,
      end: exacta || t.to === RUTA_HOY || pestanas.some((o) => o !== t && o.to.startsWith(`${t.to}/`)),
    })),
  };
}

/**
 * Una entrada del menú que todavía no lleva a ninguna parte (#226).
 *
 * Diego, 10/10: «Las entradas del menú que NO existen en ISEIE se marcan
 * "Próximamente" (sin enlace)». Es un <div> y no un enlace: no navega, el
 * tabulador no se para en ella y no hay forma de acabar en «Página no
 * encontrada». La etiqueta dice siempre «Próximamente» —antes unas ponían
 * «Próx.» y otras «Pruebas», y «Pruebas» es otra cosa: esa SÍ se abre—.
 *
 * El mismo aspecto que en MultiCRM: entrada atenuada y la etiqueta a la derecha.
 */
export function EntradaProximamente({ label, icon: Icon, collapsed = false, compacta = false, movil = false }) {
  // Como en el 360 (03/12/2026): `compacta` es la de dentro de un grupo, sin icono.
  return (
    <div
      aria-disabled="true"
      data-proximamente=""
      title={`${label} — Próximamente`}
      aria-label={`${label} — Próximamente`}
      className={movil ? cn(FILA_MOVIL, 'text-muted-foreground/50 cursor-not-allowed select-none', compacta && 'pl-11') : cn(
        'relative flex items-center text-muted-foreground/50 cursor-not-allowed select-none',
        compacta ? 'gap-2 px-3 py-1.5 rounded-lg text-xs' : 'rounded-md text-sm',
        !compacta && (collapsed ? 'justify-center h-9' : 'gap-2.5 px-3 py-1.5'),
      )}
    >
      {!compacta && Icon && <Icon size={movil ? 16 : 18} weight="regular" />}
      {!collapsed && (
        <>
          <span className="truncate">{label}</span>
          <span className="ml-auto text-[11px] bg-muted/60 text-tenue px-1.5 py-0.5 rounded">Próximamente</span>
        </>
      )}
    </div>
  );
}

// Móvil (gemela de CRM#1441): las entradas del «Más» son filas de 44 px a todo el
// ancho, para el dedo; el nombre en letra normal y el icono apagado. La cuenta, en
// gris y sin pastilla, como un número más de la fila.
// PC: filas de 32 px, letra de 14 y peso 500; el icono, apagado. La elegida, en
// blanco con su borde, como una hoja encima del menú. La cuenta, un número azul.
const ITEM_PC = 'relative flex items-center rounded-[6px] text-sm font-medium transition-colors';
const ITEM_PC_ABIERTO = 'gap-[9px] px-2 h-8';
const ITEM_PC_ON = 'bg-lienzo text-foreground shadow-sm ring-1 ring-border';
const ITEM_PC_OFF = 'text-muted-foreground hover:bg-lienzo/70 hover:text-foreground';
// La cuenta, tenue; en azul cuando pide hacer algo (Hoy, WhatsApp sin leer).
const CUENTA_PC = 'ml-auto text-xs font-semibold tabular-nums text-primary';
const CUENTA_PC_TENUE = 'ml-auto text-xs font-medium tabular-nums text-tenue';
const FILA_MOVIL = 'relative flex items-center gap-3 h-11 px-4 text-sm font-medium text-foreground transition-colors active:bg-muted';
const CUENTA_MOVIL = 'ml-auto text-sm font-normal tabular-nums text-muted-foreground';

/*
  Una entrada del menú (gemela de CRM#1441): una sola línea, con su icono apagado y,
  si la hay, su cuenta a la derecha. Las entradas del menú corto dicen ellas si están
  encendidas (`activa`): una entrada recoge varias pantallas y el router solo sabe de
  una. Sin `activa`, la lógica de siempre de ISEIE: `end` y los prefijos de la sección.
  `extra`: lo que la entrada pinta a la derecha además de su cuenta (el contador de
  Consultas, que pide él solo cuántas esperan).
*/
export function NavItem({ to, label, icon: Icon, end, comingSoon, collapsed, onClick, sectionPrefixes, badge, cuentaDeAccion = false, activa, extra = null, movil = false, flecha = false }) {
  const location = useLocation();
  if (comingSoon) return <EntradaProximamente label={label} icon={Icon} collapsed={collapsed} movil={movil} />;

  const isPrefixActive = sectionPrefixes
    ? sectionPrefixes.some((p) => location.pathname === p || location.pathname.startsWith(p + '/'))
    : false;

  const pintar = (isActive) => (
    <>
      <span className="relative">
        {Icon && <Icon size={16} weight="regular" className={isActive && !movil ? 'text-foreground' : movil ? 'text-muted-foreground' : 'text-tenue'} />}
        {collapsed && badge && (
          <span className="absolute -top-1 -right-1.5 min-w-[14px] h-3.5 px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-bold flex items-center justify-center">
            {badge > 9 ? '9+' : badge}
          </span>
        )}
      </span>
      {!collapsed && (
        <span className="min-w-0 flex-1">
          <span className="block truncate">{label}</span>
        </span>
      )}
      {!collapsed && badge && (
        <span className={movil ? CUENTA_MOVIL : cuentaDeAccion ? CUENTA_PC : CUENTA_PC_TENUE}>
          {badge}
        </span>
      )}
      {extra}
      {/* En el «Más»: «›» si la entrada lleva pestañas dentro y no tiene cuenta. */}
      {movil && flecha && !badge && (
        <CaretRight size={16} weight="regular" aria-hidden="true" className="ml-auto flex-shrink-0 text-muted-foreground" />
      )}
    </>
  );
  const clases = (isActive) => (movil ? cn(FILA_MOVIL, isActive && 'bg-muted') : cn(
    ITEM_PC,
    collapsed ? 'justify-center h-9' : ITEM_PC_ABIERTO,
    isActive ? ITEM_PC_ON : ITEM_PC_OFF,
  ));

  if (activa !== undefined) {
    return (
      <Link
        to={to}
        aria-current={activa ? 'page' : undefined}
        onClick={onClick}
        title={collapsed ? label : undefined}
        aria-label={collapsed ? label : undefined}
        className={clases(activa)}
      >
        {pintar(activa)}
      </Link>
    );
  }
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onClick}
      title={collapsed ? label : undefined}
      aria-label={collapsed ? label : undefined}
      className={({ isActive }) => clases(isActive || isPrefixActive)}
    >
      {({ isActive }) => pintar(isActive || isPrefixActive)}
    </NavLink>
  );
}

/** El nombre de una sección del menú: la tutora redactora ve el suyo si lo tiene (Diego, 24/11/2026). */
export function nombreDeSeccion(section, user) {
  return section.labelRedactora && soloEsTutorRedactor(user) ? section.labelRedactora : section.label;
}

export default function Sidebar({ collapsed = false, onToggleCollapsed, onNavigate, movil = false }) {
  const { user, logout } = useAuth();
  // El valor real del servidor (#892): esto sí es lo que se pinta.
  const certifexPanel = useCertifexPanel();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  // El recorrido del menú (#611), solo en el menú que se ve: en el PC, el fijo; en
  // el móvil, el «Más» (`onNavigate`). El fijo sigue montado (oculto) en el móvil, y
  // su recorrido se abriría sobre nada.
  const esPC = useEsPC();
  const conRecorrido = !collapsed && (onNavigate ? !esPC : esPC);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef(null);
  // «Ayuda y manual» y «Mi cuenta y preferencias» en el «Más» del móvil: cerradas al abrirlo.
  const [ayudaAbierta, setAyudaAbierta] = useState(false);
  const [cuentaAbierta, setCuentaAbierta] = useState(false);
  // Los atajos (gemela de CRM#1441, QA ronda 5): en el PC, el rayo del pie; en el
  // «Más» del móvil, una fila que los despliega. Ya no flotan sobre la pantalla.
  const { atajos, ejecutar: ejecutarAtajo } = useAtajos();
  const [atajosAbiertos, setAtajosAbiertos] = useState(false);
  const cuentaAvisos = useCuentaDelMenu('avisos') || 0;

  useEffect(() => {
    if (!userMenuOpen) return;
    const onDoc = (e) => { if (!userMenuRef.current?.contains(e.target)) setUserMenuOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [userMenuOpen]);

  async function handleLogout() {
    setUserMenuOpen(false);
    await logout();
    navigate('/login');
  }

  // Todos sus roles, no solo el principal: el menu suma lo de cada uno.
  const role = rolesDelMenu(user);
  // Cada entrada con `permiso` la mira `canSeeItem` contra el mapa del servidor
  // (#230, gemela de CRM#423): lo que se cambia en Configuración › Roles manda aquí.
  const { can } = usePermission();
  const secciones = useMemo(() => construirNavSections(certifexPanel), [certifexPanel]);
  const soloColab = esSoloColaboraciones(user);
  const ctxMenu = { user, can, soloColab, secciones };
  const entradasMenu = entradasDelMenu(ctxMenu);
  const entradaEncendida = entradaDeLaRuta(location.pathname, entradasMenu);
  const bloqueEncendido = entradaEncendida?.seccion.label;
  // Con pocas pantallas (los tutores redactores), el menú las enseña todas ya abiertas.
  const todoALaVista = entradasMenu.reduce((t, e) => t + e.paginas.length, 0) <= PANTALLAS_A_LA_VISTA;
  const { fijadas, alternar: alternarFijada } = useMenuFijado();
  const initials = user?.nombre?.split(' ').map((w) => w[0]).join('').toUpperCase().slice(0, 2) || '??';
  // Quien lleva las colaboraciones no es una gestora: se la llama por su trabajo,
  // que es dar de alta profesores y ajustarles el porcentaje.
  const rolLabel = user?.gestor_colaboraciones ? 'Colaboraciones' : (ROLE_LABELS[role] || ROLE_LABELS[role[0]] || '');

  // Qué bloques están abiertos. Persistido en localStorage. Por defecto, todos menos
  // los que arrancan plegados (Captación, Más); el de la ruta activa, siempre abierto.
  const SECTIONS_KEY = 'crm-sidebar-sections-v2';
  const [openSections, setOpenSections] = useState(() => {
    const out = {};
    for (const s of secciones) out[s.label] = !BLOQUES_PLEGADOS.includes(s.label) || s.label === bloqueEncendido;
    try {
      const stored = localStorage.getItem(SECTIONS_KEY);
      if (stored) return { ...out, ...JSON.parse(stored), ...(bloqueEncendido ? { [bloqueEncendido]: true } : {}) };
    } catch { /* ignore */ }
    return out;
  });
  // Al navegar, abrir el bloque de la nueva ruta si estaba plegado.
  useEffect(() => {
    if (!bloqueEncendido) return;
    setOpenSections((prev) => (prev[bloqueEncendido] ? prev : { ...prev, [bloqueEncendido]: true }));
  }, [bloqueEncendido]);
  function toggleSection(label) {
    setOpenSections((prev) => {
      const next = { ...prev, [label]: !prev[label] };
      try { localStorage.setItem(SECTIONS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }

  // Las cuentas de arriba (gemela de CRM#1441), las mismas que en la barra de abajo
  // del móvil (`cuentasDelMenu`). Hoy: lo que queda en la cola, que publica la propia
  // cola al cargarse. WhatsApp: los chats por contestar (sin leer y con lo último del
  // cliente); los cuenta el menú del PC, que siempre está montado (también en el
  // móvil, escondido), y solo si esa persona tiene el chat.
  const hoyBadge = useCuentaDelMenu('hoy') || 0;
  const waBadge = useCuentaDelMenu('whatsapp') || 0;
  const veChats = entradasMenu.some((e) => e.paginas.some((p) => p.to === '/whatsapp/chat'));
  useEffect(() => {
    if (movil) return undefined;
    if (!veChats) { publicarCuenta('whatsapp', null); return undefined; }
    let cancelled = false;
    let interval = null;
    async function contar() {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const res = await client.get('/whatsapp/chats');
        if (!cancelled && res?.success && Array.isArray(res.data)) {
          publicarCuenta('whatsapp', res.data.filter((c) => Number(c?.no_leidos) > 0 && c?.ultimo_direccion !== 'saliente').length);
        }
      } catch { /* sin cuenta, el menú sigue */ }
    }
    function start() { stop(); contar(); interval = setInterval(contar, 2 * 60 * 1000); }
    function stop() { if (interval) { clearInterval(interval); interval = null; } }
    function alVolver() { if (document.hidden) stop(); else start(); }
    if (typeof document === 'undefined' || !document.hidden) start();
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', alVolver);
    return () => {
      cancelled = true;
      stop();
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', alVolver);
    };
  }, [movil, veChats]);

  // La rueda del pie (gemela de CRM#1441): los Ajustes que ve esa persona, en una
  // lista que se abre hacia arriba. En el «Más» del móvil son un bloque más.
  const entradasDeAjustes = entradasMenu.filter((e) => e.seccion.label === BLOQUE_EN_LA_RUEDA);
  const [ajustesOpen, setAjustesOpen] = useState(false);
  const [ajustesPos, setAjustesPos] = useState(null);
  const ajustesBtnRef = useRef(null);
  const ajustesMenuRef = useRef(null);
  useEffect(() => {
    if (!ajustesOpen || !ajustesBtnRef.current) return undefined;
    const rect = ajustesBtnRef.current.getBoundingClientRect();
    setAjustesPos({ bottom: window.innerHeight - rect.top + 8, left: Math.max(8, rect.left - 180) });
    function fuera(e) {
      if (ajustesBtnRef.current?.contains(e.target) || ajustesMenuRef.current?.contains(e.target)) return;
      setAjustesOpen(false);
    }
    function tecla(e) { if (e.key === 'Escape') setAjustesOpen(false); }
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('mousedown', fuera);
      document.removeEventListener('keydown', tecla);
    };
  }, [ajustesOpen]);
  useEffect(() => { setAjustesOpen(false); }, [location.pathname]);

  // Las secciones y sus entradas, ya filtradas por permisos: las mismas en el menú del
  // PC y en el «Más» del móvil, para que nadie vea en uno lo que no puede abrir. Cada
  // entrada es UNA fila: lo que recoge son pestañas dentro de su página
  // (`pestanasDeLaRuta`), no hijas que se despliegan en el menú.
  const cuentaDeLaEntrada = ({ item, paginas }) => {
    const rutas = paginas.map((p) => p.to);
    if (item.label === 'Hoy' && rutas.includes(RUTA_HOY)) return { n: hoyBadge, accion: true };
    if (rutas.includes('/whatsapp/chat')) return { n: waBadge, accion: true };
    return { n: 0, accion: false };
  };
  const pintarEntrada = (e, { flecha = false, cuenta } = {}) => {
    const { n, accion } = cuenta !== undefined ? { n: cuenta, accion: false } : cuentaDeLaEntrada(e);
    const destino = destinoDeLaEntrada(e.paginas);
    const unica = !e.item.children ? e.item : null;
    // Consultas por contestar (gemela de CRM#1082): el contador lo pide él solo.
    const conConsultas = e.paginas.some((p) => p.to === '/consultas');
    const fila = (
      <NavItem
        key={`${e.seccion.label}›${e.item.label}`}
        to={destino}
        icon={e.item.icon || e.paginas[0]?.icon}
        label={nombreDeLaEntrada(e)}
        comingSoon={unica ? (unica.comingSoon || !isBetaAllowed(unica.to)) : false}
        badge={n > 0 ? n : undefined}
        cuentaDeAccion={accion}
        activa={entradaEncendida === e}
        extra={conConsultas ? <ContadorConsultas collapsed={collapsed} /> : null}
        onClick={onNavigate}
        collapsed={collapsed}
        movil={movil}
        flecha={flecha}
      />
    );
    // En el PC, abierto: la flecha con sus pantallas o la chincheta (MenuFijado.jsx).
    if (movil || collapsed) return fila;
    return (
      <FilaDelMenu
        key={`${e.seccion.label}›${e.item.label}`}
        entrada={e}
        pathname={location.pathname}
        fijadas={fijadas}
        alternar={alternarFijada}
        abiertaDeSerie={todoALaVista}
        onNavigate={onNavigate}
      >
        {fila}
      </FilaDelMenu>
    );
  };

  // Los bloques que se pintan, cada uno con sus entradas. En el PC, Ajustes va en la
  // rueda del pie y Avisos y ayuda son la campana y el «?»; plegado el menú, la
  // campana y el «?» no están, así que Avisos y ayuda sigue en la lista.
  const bloquesAPintar = secciones
    .map((section) => ({ section, entradas: entradasMenu.filter((e) => e.seccion === section) }))
    .filter(({ section, entradas }) => entradas.length > 0
      && (movil || section.label !== BLOQUE_EN_LA_RUEDA)
      && (movil || collapsed || section.label !== BLOQUE_FUERA_DEL_PC));
  // Con pocas entradas (la gestora: Prospectos, Ventas, Clientes y Cobros), los
  // bloques sobran: van juntas bajo «Registros». Es por número, no por rol.
  const FIJOS = [BLOQUE_SIN_ROTULO, BLOQUE_EN_LA_RUEDA, BLOQUE_FUERA_DEL_PC];
  const registrables = bloquesAPintar.filter((b) => !FIJOS.includes(b.section.label));
  const enRegistros = registrables.length > 1
    && registrables.reduce((t, b) => t + b.entradas.length, 0) <= MAXIMO_PARA_REGISTROS;

  // Cada bloque conserva su anclaje del recorrido (#611, #681), también dentro de
  // «Registros». Los que señala el recorrido del menú van escritos tal cual en el
  // `data-recorrido` (la prueba de anclajes los busca en el código); el resto, con
  // la misma regla (`anclaDelBloque`). Solo en el menú que se ve (`conRecorrido`): el
  // otro también está montado y el recorrido cogería el primero que encuentre.
  const ancla = (valor) => (conRecorrido ? valor : undefined);
  const pintarBloque = ({ section, entradas }, sIdx, { sinRotulo = false, nombre } = {}) => {
    const sectionLabel = nombre || nombreDeSeccion(section, user);
    // Modo colapsado (sidebar mini): solo iconos, separados por una raya y el icono
    // del bloque, que al pasar por encima da su nombre.
    if (collapsed) {
      const SectionIcon = section.icon;
      return (
        // Plegado también lleva su anclaje: el recorrido general (#681) lo señala.
        <div key={section.label} className="space-y-1" data-recorrido={anclaDelBloque(section.label)}>
          {sIdx > 0 && <div className="mx-2 mt-2 border-t border-border" aria-hidden="true" />}
          {SectionIcon && sIdx > 0 && (
            <div className="flex h-6 items-center justify-center text-muted-foreground/50" title={sectionLabel}>
              <SectionIcon size={16} weight="regular" />
            </div>
          )}
          {entradas.map((e) => pintarEntrada(e))}
        </div>
      );
    }
    if (sinRotulo) {
      return (
        <div key={section.label} className="space-y-0.5" data-recorrido={ancla(section.label === 'Hoy' ? 'menu-hoy' : anclaDelBloque(section.label))}>
          {entradas.map((e) => pintarEntrada(e))}
        </div>
      );
    }
    const isOpen = !!openSections[section.label];
    return (
      <div
        key={section.label}
        className="space-y-0.5"
        data-recorrido={ancla(section.label === 'Comercial' ? 'menu-comercial'
          : section.label === 'Alumnos y campus' ? 'menu-alumnos-y-campus'
            : section.label === 'Dinero' ? 'menu-dinero'
              : section.label === 'Más' ? 'menu-mas'
                : anclaDelBloque(section.label))}
      >
        <button
          type="button"
          onClick={() => toggleSection(section.label)}
          aria-expanded={isOpen}
          className="group flex w-full select-none items-center gap-1.5 rounded-md px-2 pb-1 pt-3.5 text-xs font-medium text-tenue transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <CaretDown size={12} weight="bold" className={cn('shrink-0 transition-transform duration-150', !isOpen && '-rotate-90')} />
          <span className="truncate">{sectionLabel}</span>
          {/* Plegado, cuántas entradas guarda: se sabe qué hay sin abrirlo. */}
          {!isOpen && <span className="ml-auto tabular-nums">{entradas.length}</span>}
        </button>
        {isOpen && entradas.map((e) => pintarEntrada(e))}
      </div>
    );
  };

  // El «Más» del móvil (gemela de CRM#1441): no repite lo que está en la barra de
  // abajo (Hoy, WhatsApp, Prospectos; Buscar es un botón), abre con «Mi trabajo» —lo
  // de cada día que queda y los registros que esa persona ve— y detrás van los demás
  // bloques, con su nombre, para quien los tenga. «Avisos y ayuda» y la «Mi cuenta»
  // de Ajustes pasan a «Cuenta». Ninguna entrada se pierde: lo que no está aquí está
  // en la barra.
  const enLaBarra = (e) => {
    const destino = destinoDeLaEntrada(e.paginas);
    return destino === RUTA_HOY || destino === RUTA_PROSPECTOS
      || (e.item.label === 'WhatsApp' && destino === '/whatsapp/chat');
  };
  // «›»: la entrada lleva pestañas dentro (más de una pantalla que se abre).
  const tienePestanasDentro = (e) => !!e.item.children && !e.item.sinPestanas
    && e.paginas.filter((p) => p.to && !p.href && !p.comingSoon).length > 1;
  const filaDelMas = (e) => pintarEntrada(e, { flecha: tienePestanasDentro(e) });
  const entradaMiCuenta = entradasMenu.find((e) => e.seccion.label === BLOQUE_EN_LA_RUEDA && e.item.label === 'Mi cuenta');
  const entradaAvisos = entradasMenu.find((e) => e.seccion.label === BLOQUE_FUERA_DEL_PC && e.item.label === 'Avisos');
  const GRUPO_MAS = 'border-b border-border py-2';
  const ROTULO_MAS = 'px-4 pb-0.5 pt-2 text-xs font-medium text-muted-foreground';
  const gruposDelMas = () => {
    const delBloque = (b) => b.entradas.filter((e) => !enLaBarra(e) && e !== entradaMiCuenta);
    const hoy = bloquesAPintar.find((b) => b.section.label === BLOQUE_SIN_ROTULO);
    // Con «Registros» (pocas entradas) van todas a «Mi trabajo»; si no, solo Comercial.
    const deTrabajo = enRegistros ? registrables : registrables.filter((b) => b.section.label === 'Comercial');
    const resto = bloquesAPintar.filter((b) => b !== hoy && !deTrabajo.includes(b) && b.section.label !== BLOQUE_FUERA_DEL_PC);
    // Cada bloque, en su caja con su anclaje: el recorrido del menú (#611) y el
    // general (#681) siguen encontrando «Hoy», «Comercial» o «Dinero».
    const cajas = [hoy, ...deTrabajo].filter(Boolean)
      .map((b) => ({ b, entradas: delBloque(b) }))
      .filter(({ entradas }) => entradas.length > 0);
    return (
      <>
        {cajas.length > 0 && (
          <div className={GRUPO_MAS} role="group" aria-labelledby="mas-mi-trabajo">
            <p id="mas-mi-trabajo" className={ROTULO_MAS}>Mi trabajo</p>
            {cajas.map(({ b, entradas }) => (
              <div key={b.section.label} data-recorrido={ancla(b === hoy ? 'menu-hoy' : anclaDelBloque(b.section.label))}>
                {entradas.map(filaDelMas)}
              </div>
            ))}
          </div>
        )}
        {resto.map((b) => {
          const entradas = delBloque(b);
          if (entradas.length === 0) return null;
          return (
            <div key={b.section.label} className={GRUPO_MAS} data-recorrido={ancla(anclaDelBloque(b.section.label))}>
              <p className={ROTULO_MAS}>{nombreDeSeccion(b.section, user)}</p>
              {entradas.map(filaDelMas)}
            </div>
          );
        })}
      </>
    );
  };

  // Lo que esta persona ha fijado (Diego, 30/12): lo primero del menú, sin quitarlo de su sitio.
  const loFijado = resolverFijadas(fijadas, entradasMenu);
  const bloqueFijado = loFijado.length > 0 && (
    <div key="fijado" className={movil ? 'border-b border-border py-2' : 'space-y-0.5'} data-testid="menu-fijado">
      {!collapsed && (
        <p className={movil ? 'px-4 pb-0.5 pt-2 text-xs font-medium leading-[1.45] text-tenue' : 'px-2 pb-1 text-xs font-medium text-tenue'}>Fijado</p>
      )}
      {loFijado.map((f) => {
        const nombre = nombreFijada(f);
        const fila = (
          <NavItem
            key={f.pagina.to}
            to={f.pagina.irA || f.pagina.to}
            icon={f.pagina.icon || f.entrada.item.icon}
            label={nombre}
            activa={location.pathname === f.pagina.to || location.pathname === f.pagina.irA}
            onClick={onNavigate}
            collapsed={collapsed}
            movil={movil}
          />
        );
        if (collapsed || movil) return fila;
        return (
          <div key={f.pagina.to} className="group/fila relative [&>a]:pr-9">
            {fila}
            <span className="absolute right-1.5 top-1">
              <BotonFijar nombre={nombre} fijada onClick={() => alternarFijada(f.pagina.to)} />
            </span>
          </div>
        );
      })}
    </div>
  );

  const contenidoDelMenu = (() => {
    if (movil) return gruposDelMas();
    if (!enRegistros) {
      return bloquesAPintar.map((b, i) => pintarBloque(b, i, { sinRotulo: b.section.label === BLOQUE_SIN_ROTULO }));
    }
    const fijosArriba = bloquesAPintar.filter((b) => b.section.label === BLOQUE_SIN_ROTULO);
    const fijosAbajo = bloquesAPintar.filter((b) => FIJOS.includes(b.section.label) && b.section.label !== BLOQUE_SIN_ROTULO);
    const isOpen = openSections.Registros !== false;
    const todas = registrables.flatMap((b) => b.entradas);
    // Cada bloque de antes, en su caja sin rótulo: así el recorrido sigue encontrando
    // «Comercial» o «Dinero» aunque se lean juntos.
    const cajas = registrables.map((b) => (
      <div key={b.section.label} className="space-y-0.5" data-recorrido={ancla(anclaDelBloque(b.section.label))}>
        {b.entradas.map((e) => pintarEntrada(e))}
      </div>
    ));
    return (
      <>
        {fijosArriba.map((b, i) => pintarBloque(b, i, { sinRotulo: true }))}
        {collapsed ? (
          <div className="space-y-1">
            <div className="mx-2 mt-2 border-t border-border" aria-hidden="true" />
            {cajas}
          </div>
        ) : (
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => setOpenSections((prev) => {
                const next = { ...prev, Registros: !isOpen };
                try { localStorage.setItem(SECTIONS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
                return next;
              })}
              aria-expanded={isOpen}
              className="group flex w-full select-none items-center gap-1.5 rounded-md px-2 pb-1 pt-3.5 text-xs font-medium text-tenue transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <CaretDown size={12} weight="bold" className={cn('shrink-0 transition-transform duration-150', !isOpen && '-rotate-90')} />
              <span className="truncate">Registros</span>
              {!isOpen && <span className="ml-auto tabular-nums">{todas.length}</span>}
            </button>
            {isOpen && cajas}
          </div>
        )}
        {fijosAbajo.map((b, i) => pintarBloque(b, i + 2))}
      </>
    );
  })();

  // La marca de ISEIE (el escudo en color, gemela de las marcas de campus del 360),
  // en su azulejo blanco con aro fino, también en oscuro. Si no carga, el icono de antes.
  const logo = (lado) => (
    <span className={cn('flex flex-shrink-0 items-center justify-center overflow-hidden rounded-md bg-white ring-1 ring-black/10 dark:ring-white/15', lado)} data-marca="campus">
      <img
        src={getMarcaLocal('iseie')} alt="ISEIE" width={28} height={28} className="h-full w-full object-contain p-[2px]"
        onError={(e) => { if (!e.currentTarget.src.endsWith('/iseie-icon-192.png')) e.currentTarget.src = `${BASE_MARCAS}/iseie-icon-192.png`; }}
      />
    </span>
  );

  // Móvil (gemela de CRM#1441): el «Más», a pantalla completa sobre el contenido y con
  // la barra de abajo a la vista. ISEIE no tiene selector de campus: arriba, su logo.
  // En «Cuenta», lo que en el PC está en el menú de tu nombre.
  if (movil) {
    const cerrarY = (hacer) => () => { hacer(); onNavigate?.(); };
    return (
      <aside
        id="menu-mas"
        role="navigation"
        aria-label="Menu principal"
        className="fixed inset-x-0 top-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-40 flex flex-col bg-card lg:hidden"
      >
        <div className="flex h-14 flex-none items-center gap-2.5 border-b border-border px-4">
          <h2 className="text-base font-semibold">Más</h2>
          <span className="flex-1" />
          {logo('h-7 w-7')}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {/* En el PC va sobre el menú; aquí, la primera fila: sin ella no se podía llamar desde el móvil. */}
          <Suspense fallback={null}>
            <BotonTelefono claseFila={FILA_MOVIL} onAbrir={onNavigate} />
          </Suspense>
          {bloqueFijado}{contenidoDelMenu}
          <div className="py-2" role="group" aria-labelledby="mas-cuenta">
            <p id="mas-cuenta" className={ROTULO_MAS}>Cuenta</p>
            {/* Avisos: la entrada de la campana, con lo que hay sin leer. */}
            {entradaAvisos && pintarEntrada(entradaAvisos, { cuenta: cuentaAvisos })}
            {/* «Atajos» (gemela de CRM#1441, QA ronda 5): el rayo, que flotaba abajo a la
                derecha y quedaba detrás de la barra de abajo. Lo mismo que en el pie del PC. */}
            {atajos.length > 0 && (
              <>
                <FilaQueDespliega icon={Lightning} label="Atajos" abierta={atajosAbiertos} id="mas-atajos" onClick={() => setAtajosAbiertos((v) => !v)} />
                {atajosAbiertos && (
                  <div id="mas-atajos" role="group" aria-label="Atajos" className="ml-6 border-l border-border">
                    {atajos.map((a) => (
                      <FilaCuenta key={a.label} icon={a.icon} label={a.label} onClick={cerrarY(() => ejecutarAtajo(a))} />
                    ))}
                  </div>
                )}
              </>
            )}
            {/* «Ayuda y manual»: los recorridos —antes, en la barra de arriba—, el
                manual, soporte y pedir acceso. */}
            <FilaQueDespliega icon={Question} label="Ayuda y manual" abierta={ayudaAbierta} id="mas-ayuda" onClick={() => setAyudaAbierta((v) => !v)} />
            {ayudaAbierta && (
              <div id="mas-ayuda" className="ml-6 border-l border-border">
                <BotonRecorrido
                  enFilas
                  claseFila={FILA_MOVIL}
                  alElegirDePantalla={() => onNavigate?.()}
                  extraGeneral={conRecorrido ? <VerRecorrido id="menu-bloques" claseFila={FILA_MOVIL} /> : null}
                />
                <FilaCuenta icon={BookOpen} label="Manual del CRM" onClick={cerrarY(() => navigate('/manual'))} />
                <FilaCuenta icon={Headset} label="Soporte" onClick={cerrarY(() => navigate('/soporte'))} />
                <FilaCuenta icon={Key} label="Pedir acceso o permiso" onClick={cerrarY(() => abrirPedirAcceso())} />
              </div>
            )}
            {/* «Mi cuenta y preferencias»: lo del menú de tu nombre del PC y la «Mi
                cuenta» de Ajustes. */}
            <FilaQueDespliega icon={GearSix} label="Mi cuenta y preferencias" abierta={cuentaAbierta} id="mas-mi-cuenta" onClick={() => setCuentaAbierta((v) => !v)} />
            {cuentaAbierta && (
              <div id="mas-mi-cuenta" className="ml-6 border-l border-border">
                <FilaCuenta icon={UserCircle} label="Mi cuenta" onClick={cerrarY(() => navigate('/perfil'))} />
                {entradaMiCuenta?.paginas.filter((p) => p.to && p.to !== '/perfil').map((p) => (
                  <NavItem key={p.to} to={p.to} icon={p.icon || Sliders} label={p.label} onClick={onNavigate} movil />
                ))}
                <FilaCuenta icon={Gear} label="Configuración del CRM" onClick={cerrarY(() => navigate('/configuracion'))} />
                <FilaCuenta icon={theme === 'dark' ? Sun : Moon} label={theme === 'dark' ? 'Modo claro' : 'Modo oscuro'} onClick={() => toggleTheme()} />
                <FilaCuenta icon={SignOut} label="Cerrar sesión" peligro onClick={() => handleLogout()} />
              </div>
            )}
            <div className={cn(FILA_MOVIL, 'font-normal text-muted-foreground active:bg-transparent')}>
              <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-[11px] font-semibold text-muted-foreground">
                {user?.avatar_url ? (
                  <img src={`/api/users/${user.id}/avatar`} alt="" width={24} height={24} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                ) : initials}
              </span>
              <span className="truncate">{user?.nombre}{rolLabel ? ` · ${rolLabel}` : ''}</span>
            </div>
          </div>
        </div>
      </aside>
    );
  }

  // La rueda: Conexiones, Reparto de prospectos, Sistema y Mi cuenta. Lleva el anclaje
  // del recorrido del menú (#611) que antes tenía el bloque Configuración.
  const botonAjustes = entradasDeAjustes.length > 0 ? (
    <button
      ref={ajustesBtnRef}
      type="button"
      data-recorrido={ancla('menu-ajustes')}
      onClick={() => setAjustesOpen((v) => !v)}
      aria-haspopup="menu"
      aria-expanded={ajustesOpen}
      aria-label="Ajustes"
      title="Ajustes"
      className={cn(
        'grid h-6 w-6 place-items-center rounded-md text-tenue transition-colors hover:bg-lienzo hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        (ajustesOpen || entradaEncendida?.seccion.label === BLOQUE_EN_LA_RUEDA) && 'bg-lienzo text-foreground',
      )}
    >
      <Gear size={16} weight="regular" />
    </button>
  ) : null;

  return (
    <aside
      role="navigation"
      aria-label="Menu principal"
      className={cn(
        'border-r border-border bg-lateral h-screen fixed left-0 top-0 flex flex-col z-40 transition-[width] duration-200',
        collapsed ? 'w-16 p-2' : 'w-[248px] px-2.5 py-3'
      )}
    >
      {/* La cabecera (gemela de CRM#1441): el logo y el nombre de ISEIE —en el 360, el
          selector de proyecto; aquí hay una sola empresa—, y a la derecha plegar el
          menú. La versión pasa al menú de tu nombre, abajo. */}
      <div className={cn(collapsed ? 'mb-3 flex flex-col items-center gap-2' : 'flex h-9 items-center gap-2 px-1')}>
        {logo('h-7 w-7')}
        {!collapsed && <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">{MARCA}</span>}
        {onToggleCollapsed && (
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label={collapsed ? 'Expandir barra lateral' : 'Contraer barra lateral'}
            title={collapsed ? 'Expandir (Ctrl+B)' : 'Contraer (Ctrl+B)'}
            className="hidden lg:flex w-7 h-7 rounded-md items-center justify-center text-tenue hover:bg-lienzo hover:text-foreground transition-colors flex-shrink-0"
          >
            {collapsed ? <CaretRight size={14} weight="bold" /> : <SidebarSimple size={16} weight="regular" />}
          </button>
        )}
      </div>

      {/* El buscador (Ctrl/Cmd + K). El modal vive en AppLayout; aquí se dispara el
          atajo. A su lado, la campana: en el PC vive aquí; en el móvil, arriba. */}
      {!collapsed && (
        <div className="mb-2.5 mt-1.5 flex items-center gap-1.5">
          <button
            type="button"
            data-recorrido={ancla('menu-buscar')}
            onClick={() => {
              const ev = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true });
              window.dispatchEvent(ev);
            }}
            className="min-w-0 flex-1 h-8 px-[9px] rounded-[7px] border border-border bg-lienzo text-tenue hover:text-foreground transition-colors group flex items-center gap-2 text-sm"
            aria-label="Abrir buscador (Cmd+K)"
          >
            <MagnifyingGlass size={16} weight="regular" className="flex-shrink-0" />
            <span className="flex-1 text-left truncate">Buscar</span>
            <kbd className="flex-shrink-0 rounded border border-border bg-lienzo px-1 font-sans text-[11px] leading-[18px] text-tenue">
              {typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'} K
            </kbd>
          </button>
          {esPC && !onNavigate && (
            <Suspense fallback={null}>
              <NotificationsBell enLateral />
            </Suspense>
          )}
        </div>
      )}

      {/* Llamar desde el CRM (Zadarma): solo lo ve quien tiene extensión. */}
      <Suspense fallback={null}>
        <BotonTelefono enMenu plegado={collapsed} onAbrir={onNavigate} />
      </Suspense>

      {/* Los bloques. Su estado (abierto o plegado) se guarda por bloque; el de la ruta
          activa se abre solo. */}
      <nav className={cn(
        'flex-1 overflow-y-auto min-h-0 sidebar-scroll',
        collapsed ? 'space-y-1.5 -mr-1 pr-1' : 'space-y-3 -mr-2 pr-2'
      )}>
        {bloqueFijado}{contenidoDelMenu}
      </nav>

      {/* El pie: tú, y a la derecha los recorridos, los ajustes y la ayuda. Pulsando tu
          nombre, lo de siempre: tu cuenta, la configuración, el modo oscuro, salir. */}
      <div className="mt-auto border-t border-border relative" ref={userMenuRef}>
        <div className={cn(collapsed ? 'pt-3 flex flex-col items-center gap-1.5' : 'flex items-center gap-[9px] p-2 pr-1')}>
          <button
            type="button"
            onClick={() => setUserMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={userMenuOpen}
            aria-label="Menu de usuario"
            title={collapsed ? `${user?.nombre || ''} · ${rolLabel}` : 'Tu cuenta, ajustes y salir'}
            className={cn(
              'rounded-md transition-colors flex items-center',
              collapsed ? 'w-10 h-10 justify-center' : 'flex-1 min-w-0 gap-[9px] -m-1 p-1',
              userMenuOpen ? 'bg-lienzo' : 'hover:bg-lienzo/70'
            )}
          >
            <div className="w-7 h-7 rounded-full bg-muted flex items-center justify-center text-muted-foreground font-semibold text-[11px] flex-shrink-0 overflow-hidden">
              {user?.avatar_url ? (
                <img src={`/api/users/${user.id}/avatar`} alt="" width={28} height={28} loading="lazy" decoding="async" className="w-full h-full object-cover" />
              ) : initials}
            </div>
            {!collapsed && (
              <div className="flex-1 min-w-0 text-left">
                <p className="text-sm text-foreground truncate">{user?.nombre || 'Sin sesión'}</p>
                <p className="text-xs text-tenue truncate">{rolLabel}</p>
              </div>
            )}
          </button>
          {collapsed && botonAjustes}
          {/* Los atajos (gemela de CRM#1441, QA ronda 5): antes, un botón fijo abajo a la
              derecha que tapaba la esquina de cada pantalla. Plegado el menú, debajo de la rueda. */}
          {collapsed && esPC && !onNavigate && <BotonAtajos />}
          {!collapsed && (
            <span className="flex flex-shrink-0 items-center gap-0.5 text-tenue">
              {esPC && !onNavigate && <BotonAtajos />}
              {/* «Recorrido» (#681, gemela de CRM#1012): en el PC, aquí; en el móvil, en el «Más». */}
              {esPC && !onNavigate && <BotonRecorrido lateral extraGeneral={conRecorrido ? <VerRecorrido id="menu-bloques" comoOpcion /> : null} />}
              {botonAjustes}
              <button
                type="button"
                onClick={() => { navigate('/manual'); onNavigate?.(); }}
                aria-label="Ayuda: el manual del CRM"
                title="Ayuda: el manual del CRM"
                className="grid h-6 w-6 place-items-center rounded-md text-tenue transition-colors hover:bg-lienzo hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Question size={16} weight="regular" />
              </button>
            </span>
          )}
        </div>

        {/* El menú de usuario: el mismo en los dos CRM (03/12/2026), con lo que tenía cada uno. */}
        {userMenuOpen && (
          <div
            role="menu"
            aria-label="Acciones de usuario"
            className={cn(
              'absolute bottom-full mb-2 w-max max-w-[90vw] bg-card border border-border rounded-lg shadow-dialog ring-1 ring-black/5 dark:ring-white/5 z-[60] overflow-hidden animate-in fade-in zoom-in-95 slide-in-from-bottom-1 duration-150',
              collapsed ? 'left-full ml-2 min-w-48' : 'left-0 min-w-full'
            )}
          >
            <div className="py-1.5">
              <UserMenuItem icon={UserCircle} label="Mi cuenta" onClick={() => { setUserMenuOpen(false); navigate('/perfil'); onNavigate?.(); }} />
              <UserMenuItem icon={Gear} label="Configuración del CRM" onClick={() => { setUserMenuOpen(false); navigate('/configuracion'); onNavigate?.(); }} />
              <UserMenuItem icon={BookOpen} label="Manual del CRM" onClick={() => { setUserMenuOpen(false); navigate('/manual'); onNavigate?.(); }} />
              <UserMenuItem icon={Headset} label="Soporte" onClick={() => { setUserMenuOpen(false); navigate('/soporte'); onNavigate?.(); }} />
              {/* Gemela de CRM#820: un alta, un permiso, un campus o Claude, a soporte como ticket. Para todos. */}
              <UserMenuItem icon={Key} label="Pedir acceso o permiso" onClick={() => { setUserMenuOpen(false); abrirPedirAcceso(); onNavigate?.(); }} />
              <UserMenuItem
                icon={theme === 'dark' ? Sun : Moon}
                label={theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}
                onClick={() => { toggleTheme(); }}
              />
              <div className="mx-2 my-1 border-t border-border" />
              <UserMenuItem icon={SignOut} label="Cerrar sesión" tone="danger" onClick={() => { setUserMenuOpen(false); handleLogout(); }} />
              {/* La versión, la de Novedades: estaba junto al nombre, arriba. */}
              {ETIQUETA_VERSION && (
                <p className="px-3 pb-1 pt-1.5 text-xs tabular-nums text-tenue" title={`Versión ${VERSION_APP}`}>{MARCA} · {ETIQUETA_VERSION}</p>
              )}
            </div>
          </div>
        )}
      </div>

      {ajustesOpen && ajustesPos && (
        <Portal>
          <div
            ref={ajustesMenuRef}
            role="menu"
            aria-label="Ajustes"
            style={{ position: 'fixed', bottom: ajustesPos.bottom, left: ajustesPos.left }}
            className="w-56 space-y-0.5 rounded-lg border border-border bg-card p-1.5 shadow-dialog ring-1 ring-black/5 dark:ring-white/5 z-[60] animate-in fade-in zoom-in-95 slide-in-from-bottom-1 duration-150"
          >
            <p className="px-2 pb-1 pt-1 text-xs font-medium text-tenue">Ajustes</p>
            {entradasDeAjustes.map((e) => (
              <NavItem
                key={e.item.label}
                to={destinoDeLaEntrada(e.paginas)}
                icon={e.item.icon || e.paginas[0]?.icon}
                label={e.item.label}
                activa={entradaEncendida === e}
                onClick={() => { setAjustesOpen(false); onNavigate?.(); }}
              />
            ))}
          </div>
        </Portal>
      )}
    </aside>
  );
}

/** Una fila del «Más» que despliega lo suyo debajo: «›» cerrada, «⌄» abierta. */
function FilaQueDespliega({ icon: Icon, label, abierta, id, onClick }) {
  return (
    <button type="button" onClick={onClick} aria-expanded={abierta} aria-controls={abierta ? id : undefined} className={cn(FILA_MOVIL, 'w-full text-left')}>
      <Icon size={16} weight="regular" className="text-muted-foreground" />
      <span className="flex-1 truncate">{label}</span>
      {abierta
        ? <CaretDown size={16} weight="regular" aria-hidden="true" className="text-muted-foreground" />
        : <CaretRight size={16} weight="regular" aria-hidden="true" className="text-muted-foreground" />}
    </button>
  );
}

/** Una fila de «Cuenta» en el «Más» del móvil: lo del menú de tu nombre, en grande. */
function FilaCuenta({ icon: Icon, label, onClick, peligro = false }) {
  return (
    <button type="button" onClick={onClick} className={cn(FILA_MOVIL, 'w-full text-left', peligro && 'text-destructive')}>
      <Icon size={16} weight="regular" className={peligro ? 'text-destructive' : 'text-muted-foreground'} />
      <span className="truncate">{label}</span>
    </button>
  );
}

function UserMenuItem({ icon: Icon, label, onClick, tone = 'default' }) {
  const toneClasses = tone === 'danger'
    ? 'text-destructive hover:bg-destructive-soft'
    : 'text-foreground hover:bg-muted';
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        'w-full flex items-center gap-2.5 px-2.5 mx-1 rounded-md py-1.5 text-sm font-medium transition-colors whitespace-nowrap',
        toneClasses
      )}
      style={{ width: 'calc(100% - 8px)' }}
    >
      <Icon size={15} weight="regular" className="flex-shrink-0 text-muted-foreground" />
      <span>{label}</span>
    </button>
  );
}
