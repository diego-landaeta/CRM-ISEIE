import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useState, useRef, useEffect, useMemo, lazy, Suspense } from 'react';
import {
  SquaresFour, Users, UserCheck, Stamp, Package, ChartLineUp, Gear, SignOut,
  Moon, Sun, CaretLeft, CaretRight, UserCircle,
  CaretUp, CaretDown, Bell, Pulse, Calculator, Envelope, Globe,
  FilePdf, ShieldCheck, MagnifyingGlass, Headset, BookOpen, Sliders,
  Robot, Sparkle, PlugsConnected, WebhooksLogo, CreditCard, WarningCircle, WhatsappLogo,
  ChatText,
  Receipt, Coins, Wrench, ShoppingBag, ChatCircleText, Wallet, Prohibit, Bank, Shuffle, Clock, GitMerge, CopySimple,
  UsersThree, CloudArrowDown,
  GraduationCap, Warning, Certificate, ClipboardText, ChatsCircle, Kanban, ClockCounterClockwise, SlidersHorizontal, Key, Timer, WarningDiamond, ArrowsLeftRight,
  CalendarCheck, ArrowCounterClockwise, LinkSimple, EnvelopeSimple,
  Books, ChalkboardTeacher, ChartBar, ChartPieSlice, Code, CurrencyEur, Funnel, HandCoins, House, ListChecks, Megaphone, QrCode, Student, Tree, TrendDown, TrendUp,
  MoneyWavy, UploadSimple, Desktop,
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
      { to: '/dashboard',  label: 'Dashboard',  icon: SquaresFour, end: true },
      // Prospectos cuelga de si mismo, como WhatsApp: la lista, la cola del dia
      // y el proceso que la cola aplica son el mismo sitio.
      {
        label: 'Prospectos',
        icon: Users,
        defaultOpen: true,
        children: [
          { to: '/leads', label: 'Lista de prospectos', end: true, sectionPrefixes: ['/leads'], permiso: 'leads.view' },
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
      { to: '/tareas/historial', label: 'Historial de tareas', icon: ClockCounterClockwise, roles: [...ROLES_TAREAS, 'tutor'], permiso: 'tasks.view_own', oPermiso: 'tasks.view_own' },
      { to: '/tareas/configurar', label: 'Configurar tablero', icon: SlidersHorizontal, roles: ROLES_TAREAS, permiso: 'tasks.manage', oPermiso: 'tasks.manage' },
      // «Mi factura» (#202): el colaborador con usuario sube aquí su factura del mes.
      // Aquí, junto a su tablero, como en MultiCRM: es lo otro que ve un colaborador.
      // Y la vendedora de la lista (CRM-ISEIE#422): con su ficha se le da «Subir su factura» a ella
      // (`oPermiso`), sin perder lo que ve como gestora. `conFicha`: solo quien tiene ficha viva;
      // un super admin (que lo puede todo) no la ve si no factura.
      { to: '/mi-factura', label: 'Mi factura', icon: Receipt, roles: ['colaborador', 'tutor_redactor'], permiso: 'facturas_colaborador.subir', oPermiso: 'facturas_colaborador.subir', conFicha: true },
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
      { to: '/accounting',            label: 'Dashboard',          icon: ChartBar, roles: ['admin', 'superadmin'], statusTag: 'Pruebas', end: true, permiso: 'accounting.view' },
      { to: '/ventas',                label: 'Ventas',             icon: Receipt, statusTag: 'Pruebas', permiso: 'ventas.view' },
      { to: '/accounting/income',    label: 'Ingresos', seguirPorRol: true,           icon: TrendUp,      roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: 'conversions.view' },
      { to: '/revenue',              label: 'Conversiones', seguirPorRol: true,       icon: CurrencyEur, roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: 'conversions.view' },
      { to: '/expenses',             label: 'Egresos',            icon: TrendDown,    roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: 'expenses.view' },
      { to: '/accounting/receivable', label: 'Cuentas por cobrar', icon: Wallet,    roles: ['admin', 'superadmin', 'soporte', ...ROLES_DE_GESTORA], permiso: 'accounting.por_cobrar' },
      // #1028 (gemela de CRM#1439): vencen hoy, se suspenden mañana, suspendidos por impago y reactivados.
      { to: '/accounting/impagos', label: 'Impagos y suspensiones', icon: Prohibit, roles: ['admin', 'superadmin', 'soporte', ...ROLES_DE_GESTORA], permiso: 'impagos.view' },
      { to: '/accounting/payable',   label: 'Cuentas por pagar',  icon: MoneyWavy,     roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: 'accounts_payable.view' },
      { to: '/commissions',          label: 'Comisiones',         icon: HandCoins,  roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: 'commissions.view' },
      { to: '/payroll',              label: 'Nóminas',            icon: Calculator,      roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: 'payroll.view' },
      { to: '/accounting/pendiente-facturar', label: 'Pendientes de facturar', seguirPorRol: true, icon: WarningCircle, roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: 'facturas.view' },
      { to: '/accounting/pagos-stripe', label: 'Pagos Stripe', seguirPorRol: true,    icon: CreditCard, roles: ['admin', 'superadmin'], permiso: 'stripe.view' },
      // Disputas de Stripe (#396, gemela de CRM#839): solo admin y super admin, cada uno las de sus campus.
      { to: '/accounting/disputas', label: 'Disputas de Stripe', icon: Warning, roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: 'stripe.edit' },
      // Conciliación (gemela de CRM#949 / CRM#905): facturas sin cobro y cobros sin
      // factura, y enlazarlos. Es de administración: admin y super admin, cada uno en
      // sus campus. Sus pestañas, cada una con su permiso en `SIN_ENTRADA`; la entrada,
      // con el de cualquiera de ellas (basta uno): los cargos de Stripe (CRM#906) piden `stripe.edit`.
      { to: '/accounting/conciliacion', label: 'Conciliación', seguirPorRol: true, icon: ArrowsLeftRight, roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: ['facturas.gestionar', 'stripe.edit'] },
      // Registro automático de cobros (#766): solo en /staging y en local hasta que
      // Diego lo apruebe. Además, cada parte va con su interruptor del servidor.
      ...(SOLO_EN_PRUEBAS ? [{ to: '/accounting/cobros-externos', label: 'PayPal y banco', icon: Wallet, roles: ['admin', 'superadmin'], statusTag: 'Pruebas', permiso: 'cobros_externos.view' }] : []),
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

// El menú por bloques de uso (gemela de CRM#900 y #903). Las secciones del menú
// de ISEIE no llevan icono: solo el nombre.
const BLOQUES_DEL_MENU = {
  Hoy: { icon: House },
  Comercial: { icon: UsersThree },
  'Captación y publicidad': { icon: Funnel },
  Académico: { icon: ChalkboardTeacher },
  Configuración: { icon: SlidersHorizontal },
};

/** La versión en vivo (#892): se le pasa el valor real del servidor. */
export function construirNavSections(certifexPanel = CERTIFEX_PANEL) {
  return reagruparMenu(construirSecciones(certifexPanel), BLOQUES_DEL_MENU);
}

export const NAV_SECTIONS = reagruparMenu(SECCIONES_DE_ANTES, BLOQUES_DEL_MENU);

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
  // «Reportes» enruta a quien no es admin a `/activity` (línea ~621), que no
  // tiene su propia entrada en el menú: sin esto, rutaPermitida no la vigilaba
  // y la pantalla se abría vacía (el servidor pide `users.view`, CRM-ISEIE#1055).
  '/activity': 'users.view',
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

/**
 * Las entradas de una sección que ve alguien (#230, gemela de CRM#423: sacado del
 * componente para poder probar qué menú ve cada perfil sin montarlo). Los hijos de
 * un grupo se filtran luego en `NavGroup`, con `canSeeItem`.
 */
export function entradasDeSeccion(section, { user, can, soloColab }) {
  const role = rolesDe(user).length ? rolesDe(user) : ['gestor'];
  return section.items
    .map((it) => {
      if (it.sectionPrefixes?.includes('/informes') && it.sectionPrefixes?.includes('/activity')) {
        // #1184: lo decide el permiso, no el rol (antes comparaba la lista de roles con un
        // texto y nunca coincidía: todos iban a Actividad). Quien ve informes (todos los
        // roles traen al menos los suyos) va a Reportes; si no, a Actividad.
        const veInformes = can?.('reports.view') || can?.('reports.mis_informes');
        return { ...it, to: veInformes ? '/informes' : '/activity' };
      }
      return it;
    })
    .filter((it) => canSeeItem(it, role, soloColab, user, can))
    // Quien solo supervisa tutores (UX 28/11, #885): en «Mi campus» no tiene nada suyo,
    // así que la entrada dice lo que sí encuentra. La regla es la misma con la que la
    // pantalla le abre la pestaña «Supervisión de tutores».
    .map((it) => (it.labelSoloSupervisa && soloSupervisaTutores(can) ? { ...it, label: it.labelSoloSupervisa } : it));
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
export function EntradaProximamente({ label, icon: Icon, collapsed = false, compacta = false }) {
  // Como en el 360 (03/12/2026): `compacta` es la de dentro de un grupo, sin icono.
  return (
    <div
      aria-disabled="true"
      data-proximamente=""
      title={`${label} — Próximamente`}
      aria-label={`${label} — Próximamente`}
      className={cn(
        'relative flex items-center text-muted-foreground/50 cursor-not-allowed select-none',
        compacta ? 'gap-2 px-3 py-1.5 rounded-lg text-[12px]' : 'rounded-md text-[13px]',
        !compacta && (collapsed ? 'justify-center h-9' : 'gap-2.5 px-3 py-1.5'),
      )}
    >
      {!compacta && Icon && <Icon size={18} weight="regular" />}
      {!collapsed && (
        <>
          <span className="truncate">{label}</span>
          <span className="ml-auto text-[9px] uppercase tracking-wider bg-muted/60 text-muted-foreground/70 px-1.5 py-0.5 rounded">Próximamente</span>
        </>
      )}
    </div>
  );
}

/*
  Una entrada del menú. El dibujo es el del 360 (03/12/2026, «que sean iguales»):
  encendida, fondo del color de la marca, letra en negrita y la barrita a la
  izquierda. La lógica es la de ISEIE: `end`, los prefijos de la sección y el
  contador de Consultas.
*/
export function NavItem({ to, label, icon: Icon, end, comingSoon, collapsed, onClick, sectionPrefixes }) {
  const location = useLocation();
  if (comingSoon) return <EntradaProximamente label={label} icon={Icon} collapsed={collapsed} />;

  const isPrefixActive = sectionPrefixes
    ? sectionPrefixes.some((p) => location.pathname === p || location.pathname.startsWith(p + '/'))
    : false;

  return (
    <NavLink
      to={to}
      end={end}
      onClick={onClick}
      title={collapsed ? label : undefined}
      aria-label={collapsed ? label : undefined}
      className={({ isActive }) => {
        const active = isActive || isPrefixActive;
        return cn(
          'relative flex items-center rounded-md text-[13px] transition-all',
          collapsed ? 'justify-center h-9' : 'gap-2.5 px-3 py-1.5',
          active
            ? 'bg-primary/10 text-primary font-bold shadow-sm'
            : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
        );
      }}
    >
      {({ isActive }) => {
        const active = isActive || isPrefixActive;
        return (
          <>
            {active && !collapsed && (
              <span aria-hidden="true" className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r-full bg-primary" />
            )}
            <span className="relative">
              <Icon size={18} weight={active ? 'duotone' : 'regular'} />
            </span>
            {!collapsed && (
              <span className="min-w-0 flex-1">
                <span className="block truncate">{label}</span>
              </span>
            )}
            {to === '/consultas' && <ContadorConsultas collapsed={collapsed} />}
          </>
        );
      }}
    </NavLink>
  );
}

/*
  Un grupo (Prospectos, WhatsApp…). Como en el 360: las entradas de dentro van
  sin icono, más pequeñas y colgando de una raya, para que se vea que son del
  grupo y no otra entrada más.
*/
function NavGroup({ label, icon: Icon, items, defaultOpen, role, soloColab, permisos, can, collapsed, onNavigate, onExpandSidebar }) {
  const location = useLocation();
  const visible = items
    .filter((c) => canSeeItem(c, role, soloColab, permisos, can))
    .map((c) => ({ ...c, comingSoon: c.comingSoon || !isBetaAllowed(c.to) }));
  const hasActiveChild = visible.some(
    (c) => !c.comingSoon && (location.pathname === c.to || location.pathname.startsWith(c.to + '/'))
  );
  const [open, setOpen] = useState(hasActiveChild || !!defaultOpen);
  useEffect(() => { if (hasActiveChild) setOpen(true); }, [hasActiveChild]);
  if (!visible.length) return null;

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={() => { onExpandSidebar?.(); setOpen(true); }}
        title={label}
        aria-label={label}
        className={cn(
          'w-full flex items-center justify-center h-9 rounded-md transition-colors',
          hasActiveChild ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
        )}
      >
        <Icon size={18} weight={hasActiveChild ? 'duotone' : 'regular'} />
      </button>
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className={cn(
          'w-full flex items-center gap-2.5 px-3 py-1.5 rounded-md text-[13px] transition-all',
          hasActiveChild ? 'text-foreground font-bold' : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
        )}
      >
        <Icon size={18} weight={hasActiveChild ? 'duotone' : 'regular'} />
        {label}
        <CaretRight size={12} weight="bold" className={cn('ml-auto transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <div className="ml-4 mt-0.5 pl-4 border-l border-border space-y-0.5">
          {visible.map((child) => (
            child.comingSoon ? (
              <EntradaProximamente key={child.to} label={child.label} compacta />
            ) : (
              <NavLink
                key={child.to}
                to={child.to}
                end={child.end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  cn(
                    'flex items-center px-3 py-1.5 rounded-lg text-[12px] transition-all',
                    isActive
                      ? 'bg-primary/10 text-primary font-semibold'
                      : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
                  )
                }
              >
                <span className="min-w-0 flex-1 truncate">{child.label}</span>
                {child.to === '/consultas' && <ContadorConsultas />}
              </NavLink>
            )
          ))}
        </div>
      )}
    </div>
  );
}

function defaultOpenSections(sections, pathname) {
  const out = {};
  for (const s of sections) {
    const containsActive = s.items.some((it) => {
      // Una entrada con hijos no tiene ruta propia: cuenta lo de dentro.
      if (it.children) {
        return it.children.some((c) => pathname === c.to || (c.to && pathname.startsWith(c.to + '/')));
      }
      if (pathname === it.to) return true;
      if (it.sectionPrefixes?.some((p) => pathname === p || pathname.startsWith(p + '/'))) return true;
      if (it.to && it.to !== '/' && pathname.startsWith(it.to + '/')) return true;
      return false;
    });
    // Abiertos de entrada, lo de cada día: Hoy y Comercial (gemela de CRM#900).
    out[s.label] = s.label === 'Hoy' || s.label === 'Comercial' || containsActive;
  }
  return out;
}

function CollapsibleNav({ sections, role, soloColab, permisos, can, collapsed, onNavigate, onExpandSidebar, anclas = false }) {
  const location = useLocation();
  const STORAGE_KEY = 'crm-sidebar-sections-v1';
  const [openMap, setOpenMap] = useState(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) return { ...defaultOpenSections(sections, location.pathname), ...JSON.parse(stored) };
    } catch { /* ignore */ }
    return defaultOpenSections(sections, location.pathname);
  });

  // Cuando cambia la ruta, NO sobrescribimos las preferencias del usuario
  // (esto sería molesto). Solo abrimos la sección activa si estaba cerrada.
  useEffect(() => {
    const auto = defaultOpenSections(sections, location.pathname);
    setOpenMap((prev) => {
      const next = { ...prev };
      for (const k of Object.keys(auto)) {
        if (auto[k] && !next[k]) next[k] = true;
      }
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  function toggle(label) {
    setOpenMap((prev) => {
      const next = { ...prev, [label]: !prev[label] };
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }

  return (
    <nav className={cn(
      'flex-1 overflow-y-auto min-h-0 sidebar-scroll',
      collapsed ? 'space-y-1.5 -mr-1 pr-1' : 'space-y-3 -mr-2 pr-2'
    )}>
      {sections.map((section, sIdx) => {
        const items = entradasDeSeccion(section, { user: permisos, can, soloColab })
          // Una entrada con hijos no tiene ruta que mirar: lo de BETA lo decide
          // cada hijo por su cuenta, dentro de NavGroup.
          .map((it) => (it.children ? it : { ...it, comingSoon: it.comingSoon || !isBetaAllowed(it.to) }));
        if (!items.length) return null;

        const pintar = (item) => (item.children ? (
          <NavGroup
            key={'g|' + item.label}
            label={item.label}
            icon={item.icon}
            items={item.children}
            defaultOpen={item.defaultOpen}
            soloColab={soloColab}
            permisos={permisos}
            can={can}
            role={role}
            collapsed={collapsed}
            onNavigate={onNavigate}
            onExpandSidebar={onExpandSidebar}
          />
        ) : (
          <NavItem
            key={item.to + '|' + item.label}
            to={item.to}
            label={item.label}
            icon={item.icon}
            end={item.end}
            comingSoon={item.comingSoon}
            statusTag={item.statusTag}
            collapsed={collapsed}
            onClick={onNavigate}
            sectionPrefixes={item.sectionPrefixes}
          />
        ));

        // En modo colapsado (sidebar mini) no mostramos headers ni colapso —
        // todos los items se ven como iconos en línea.
        const SectionIcon = section.icon;
        if (collapsed) {
          return (
            // Plegado también lleva su anclaje: el recorrido general (#681) lo señala.
            // Solo hay menú plegado en el PC (el del cajón nunca lo está).
            // Como en el 360: una raya y el icono de la sección (no pulsable).
            <div key={section.label} className="space-y-1" data-recorrido={anclaDelBloque(section.label)}>
              {sIdx > 0 && <div className="mx-2 mt-2 border-t border-border" aria-hidden="true" />}
              {SectionIcon && (
                <div className="flex h-6 items-center justify-center text-muted-foreground/50" title={nombreDeSeccion(section, permisos)}>
                  <SectionIcon size={18} weight="regular" />
                </div>
              )}
              {items.map(pintar)}
            </div>
          );
        }

        const open = !!openMap[section.label];
        return (
          <div
            key={section.label}
            className="space-y-0.5"
            // Los bloques que señala el recorrido del menú (#611). Un bloque
            // que esa persona no tiene no se pinta, y su paso se salta.
            // Solo en el menú que se ve (`anclas`): el otro también está montado
            // y el recorrido cogería el primero que encuentre, aunque esté oculto.
            data-recorrido={!anclas ? undefined
              : section.label === 'Hoy' ? 'menu-hoy'
                : section.label === 'Comercial' ? 'menu-comercial'
                  : section.label === 'Académico' ? 'menu-academico'
                    : section.label === 'Finanzas' ? 'menu-finanzas'
                      : section.label === 'Configuración' ? 'menu-configuracion'
                        : section.label === 'Moodle' ? 'menu-moodle' : anclaDelBloque(section.label)}
          >
            <button
              type="button"
              onClick={() => toggle(section.label)}
              aria-expanded={open}
              className="w-full flex items-center justify-between px-3 py-1.5 rounded-md text-[10px] font-bold uppercase tracking-wider text-muted-foreground/60 hover:text-foreground hover:bg-secondary/40 transition-colors select-none"
            >
              <span className="flex min-w-0 items-center gap-2">
                {SectionIcon && <SectionIcon size={18} weight="regular" className="shrink-0" />}
                <span className="truncate">{nombreDeSeccion(section, permisos)}</span>
              </span>
              <CaretDown
                size={10}
                weight="bold"
                className={cn('transition-transform duration-150', open ? '' : '-rotate-90')}
              />
            </button>
            {open && (
              <div className="space-y-0.5 mt-0.5 ml-1 pl-2 border-l border-border/50">
                {items.map(pintar)}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}

/** ¿Se ve el menú fijo del PC (`lg`, 1024 px)? El mismo corte que AppLayout. */
const PC = '(min-width: 1024px)';
/** El nombre de una sección del menú: la tutora redactora ve el suyo si lo tiene (Diego, 24/11/2026). */
export function nombreDeSeccion(section, user) {
  return section.labelRedactora && soloEsTutorRedactor(user) ? section.labelRedactora : section.label;
}

function useEsPC() {
  const mq = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(PC) : null);
  const [esPC, setEsPC] = useState(() => !!mq()?.matches);
  useEffect(() => {
    const m = mq();
    if (!m?.addEventListener) return undefined;
    const alCambiar = () => setEsPC(m.matches);
    m.addEventListener('change', alCambiar);
    return () => m.removeEventListener('change', alCambiar);
  }, []);
  return esPC;
}

export default function Sidebar({ collapsed = false, onToggleCollapsed, onNavigate, visible = true }) {
  const { user, logout } = useAuth();
  // El valor real del servidor (#892): esto sí es lo que se pinta.
  const certifexPanel = useCertifexPanel();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  // El recorrido del menú (#611), solo en el menú que se ve: en el PC, el fijo;
  // en el móvil, el del cajón (`onNavigate`). El fijo sigue montado (oculto)
  // en el móvil, y su recorrido se abriría sobre nada. En ISEIE el cajón
  // también sigue montado cerrado (para deslizarse): `visible` dice si está abierto.
  const esPC = useEsPC();
  const conRecorrido = !collapsed && visible && (onNavigate ? !esPC : esPC);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef(null);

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
  const role = rolesDe(user).length ? rolesDe(user) : ['gestor'];
  // Cada entrada con `permiso` la mira `canSeeItem` contra el mapa del servidor
  // (#230, gemela de CRM#423): lo que se cambia en Configuración › Roles manda aquí.
  const { can } = usePermission();
  const secciones = useMemo(() => construirNavSections(certifexPanel), [certifexPanel]);
  const initials = user?.nombre?.split(' ').map((w) => w[0]).join('').toUpperCase().slice(0, 2) || '??';
  // Quien lleva las colaboraciones no es una gestora: se la llama por su trabajo,
  // que es dar de alta profesores y ajustarles el porcentaje.
  const rolLabel = user?.gestor_colaboraciones ? 'Colaboraciones' : (ROLE_LABELS[role] || '');

  return (
    <aside
      role="navigation"
      aria-label="Menu principal"
      className={cn(
        'border-r bg-card h-screen flex flex-col z-40 transition-[width] duration-200',
        'lg:fixed lg:left-0 lg:top-0',
        collapsed ? 'w-16 p-2' : 'w-60 lg:w-64 p-4'
      )}
    >
      {/* La cabecera, como en el 360 (03/12/2026): el logo en su recuadro arriba,
          y debajo el nombre con la versión. Con el menú plegado, solo el logo. */}
      <div className={cn('mb-6', collapsed ? 'flex flex-col items-center gap-2' : 'px-2')}>
        <div className={cn('flex', collapsed ? 'flex-col items-center gap-2' : 'items-start justify-between gap-2')}>
          <span className={cn(
            'rounded-lg bg-white ring-1 ring-black/5 dark:ring-white/10 flex items-center justify-center overflow-hidden flex-shrink-0',
            collapsed ? 'w-8 h-8' : 'w-12 h-12',
          )}>
            <img src="/iseie-icon-192.png" alt="ISEIE" width={48} height={48} className="w-full h-full object-contain p-[3px]" />
          </span>
          {onToggleCollapsed && (
            <button
              type="button"
              onClick={onToggleCollapsed}
              aria-label={collapsed ? 'Expandir barra lateral' : 'Contraer barra lateral'}
              title={collapsed ? 'Expandir (Ctrl+B)' : 'Contraer (Ctrl+B)'}
              className="hidden lg:flex w-7 h-7 rounded-md items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground transition-colors flex-shrink-0"
            >
              {collapsed ? <CaretRight size={14} weight="bold" /> : <CaretLeft size={14} weight="bold" />}
            </button>
          )}
        </div>
        {!collapsed && (
          <div className="mt-2 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-semibold text-sm text-foreground truncate">{MARCA}</span>
              {/* La versión, la de Novedades (25/11). */}
              {ETIQUETA_VERSION && (
                <span
                  title={`Versión ${VERSION_APP}`}
                  className="text-[10px] font-mono font-semibold tabular-nums bg-muted text-muted-foreground px-1.5 py-0.5 rounded flex-shrink-0"
                >
                  {ETIQUETA_VERSION}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* El 360 pone aquí «Configurar esta marca» (logo y color de cada campus).
          ISEIE es una sola empresa con la marca fija (shared/config/marca), así
          que no hay nada que configurar: como el selector de campus, no va. */}

      {/* El buscador (Ctrl/Cmd + K), como en el 360. El modal vive en AppLayout;
          aquí se dispara el atajo. */}
      {!collapsed && (
        <div className="mb-4 space-y-2">
          <button
            type="button"
            data-recorrido={conRecorrido ? 'menu-buscar' : undefined}
            onClick={() => {
              const ev = new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true });
              window.dispatchEvent(ev);
            }}
            className="w-full h-9 px-3 rounded-lg border border-border bg-muted/40 hover:bg-muted text-muted-foreground hover:text-foreground transition-colors group flex items-center gap-2"
            aria-label="Abrir buscador (Cmd+K)"
          >
            <MagnifyingGlass size={14} weight="bold" className="flex-shrink-0" />
            <span className="text-sm flex-1 text-left truncate">Buscar…</span>
            <kbd className="flex-shrink-0 text-[10px] font-mono px-1.5 py-0.5 rounded border border-border bg-card text-muted-foreground/70 group-hover:text-foreground transition-colors">
              {typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'} K
            </kbd>
          </button>
          {/* El recorrido del menú por bloques (#611): solo con el botón (#681). */}
          {conRecorrido && <VerRecorrido id="menu-bloques" compacto />}
        </div>
      )}

      {/* Llamar desde el CRM (Zadarma): solo lo ve quien tiene extensión. */}
      <Suspense fallback={null}>
        <BotonTelefono enMenu plegado={collapsed} onAbrir={onNavigate} />
      </Suspense>

      {/* Nav — secciones colapsables. El estado se persiste en localStorage por
          sección. Por defecto se abre la sección que contiene la ruta activa
          (más «Hoy» y «Comercial» siempre como ancla). El usuario puede plegar/expandir
          libremente con click en el header de sección. */}
      <CollapsibleNav
        sections={secciones}
        role={role}
        soloColab={esSoloColaboraciones(user)}
        permisos={user}
        can={can}
        collapsed={collapsed}
        onNavigate={onNavigate}
        onExpandSidebar={onToggleCollapsed}
        anclas={conRecorrido}
      />

      {/* El pie, como en el 360: quién eres y su menú. La campana va arriba, en la barra. */}
      <div className="mt-auto pt-3 border-t border-border relative" ref={userMenuRef}>
        <div className={cn(collapsed ? 'flex flex-col items-center gap-1.5' : 'flex items-center gap-2')}>
          <button
            type="button"
            onClick={() => setUserMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={userMenuOpen}
            aria-label="Menu de usuario"
            title={collapsed ? `${user?.nombre || ''} · ${rolLabel}` : undefined}
            className={cn(
              'rounded-lg transition-colors flex items-center',
              collapsed ? 'w-10 h-10 justify-center' : 'flex-1 min-w-0 gap-3 p-2',
              userMenuOpen ? 'bg-secondary' : 'hover:bg-secondary/60'
            )}
          >
            <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center text-primary font-semibold text-xs flex-shrink-0 overflow-hidden">
              {user?.avatar_url ? (
                <img src={`/api/users/${user.id}/avatar`} alt="" width={36} height={36} loading="lazy" decoding="async" className="w-full h-full object-cover" />
              ) : initials}
            </div>
            {!collapsed && (
              <>
                <div className="flex-1 min-w-0 text-left">
                  <p className="text-xs font-bold text-foreground truncate">{user?.nombre || 'Sin sesión'}</p>
                  <p className="text-[10px] text-muted-foreground">{rolLabel}</p>
                </div>
                <CaretUp size={12} weight="bold" className={cn('text-muted-foreground transition-transform flex-shrink-0', !userMenuOpen && 'rotate-180')} />
              </>
            )}
          </button>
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
            </div>
          </div>
        )}
      </div>
    </aside>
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
        'w-full flex items-center gap-2.5 px-2.5 mx-1 rounded-md py-1.5 text-[13px] font-medium transition-colors whitespace-nowrap',
        toneClasses
      )}
      style={{ width: 'calc(100% - 8px)' }}
    >
      <Icon size={15} weight="regular" className="flex-shrink-0 text-muted-foreground" />
      <span>{label}</span>
    </button>
  );
}
