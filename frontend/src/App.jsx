import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Suspense, useEffect } from 'react';
// `lazy` que recarga UNA vez si la pieza ya no existe tras un despliegue (23/11).
import { lazyConRecarga as lazy } from '@/shared/lib/piezaNueva';
import RedirigirAWebhooks from './modules/webhooks/components/RedirigirAWebhooks';
import { useAuth } from '@/contexts/AuthContext';
import { PROCESO_EN_PRUEBAS, SOLO_EN_PRUEBAS } from '@/shared/lib/enPruebas';
import { PANTALLAS_IA } from '@/shared/lib/pantallasIA';
import ConPermiso from '@/shared/components/layout/ConPermiso';
import RedirigeA from '@/shared/components/RedirigeA';
import { MARCA } from '@/shared/config/marca';

// Layout y guardas
const AppLayout = lazy(() => import('./shared/components/layout/AppLayout'));
const ProtectedRoute = lazy(() => import('./shared/components/layout/ProtectedRoute'));

// Públicas (sin layout, sin protección)
const LoginPage = lazy(() => import('./shared/pages/LoginPage'));
const SetPasswordPage = lazy(() => import('./shared/pages/SetPasswordPage'));

// Privadas
const DashboardPage = lazy(() => import('./shared/pages/DashboardPage'));
const NotFoundPage = lazy(() => import('./shared/pages/NotFoundPage'));
const LeadsPage = lazy(() => import('./modules/leads/pages/LeadsPage'));
const LeadsPipelinePage = lazy(() => import('./modules/leads/pages/LeadsPipelinePage'));
const LeadDetailPage = lazy(() => import('./modules/leads/pages/LeadDetailPage'));
const LeadsArchivedPage = lazy(() => import('./modules/leads/pages/LeadsArchivedPage'));
const ProductsPage = lazy(() => import('./modules/products/pages/ProductsPage'));
const ProductDetailPage = lazy(() => import('./modules/products/pages/ProductDetailPage'));
const CoursesPendingPage = lazy(() => import('./modules/products/pages/CoursesPendingPage'));
const ProductsTreePage = lazy(() => import('./modules/products/pages/ProductsTreePage'));
const ClientsPage = lazy(() => import('./modules/clients/pages/ClientsPage'));
const ClientDetailPage = lazy(() => import('./modules/clients/pages/ClientDetailPage'));
// Clientes › Apostillas de La Haya (gemela de CRM#1130).
const ApostillasPage = lazy(() => import('./modules/apostillas/pages/ApostillasPage'));
const AccountingDashboardPage = lazy(() => import('./modules/accounting/pages/AccountingDashboardPage'));
const IncomePage = lazy(() => import('./modules/accounting/pages/IncomePage'));
const ReceivablePage = lazy(() => import('./modules/accounting/pages/ReceivablePage'));
const IntegrationsPage = lazy(() => import('./modules/accounting/pages/IntegrationsPage'));
const PendienteFacturarPage = lazy(() => import('./modules/accounting/pages/PendienteFacturarPage'));
const StripePaymentsPage = lazy(() => import('./modules/accounting/pages/StripePaymentsPage'));
// Cobros de PayPal y extractos del banco (#766).
const CobrosExternosPage = lazy(() => import('./modules/accounting/pages/CobrosExternosPage'));
// Equipo › Actividad (#236): lo que registra Monitask y el cotejo con las facturas.
const MonitaskActividadPage = lazy(() => import('./modules/monitask/pages/MonitaskActividadPage'));
const DisputasStripePage = lazy(() => import('./modules/accounting/pages/DisputasStripePage'));
// Finanzas › Conciliación (gemela de CRM#949 / CRM#905): el contenedor con sus pestañas y «Facturas y cobros».
const ConciliacionLayout = lazy(() => import('./modules/accounting/pages/ConciliacionLayout'));
const ConciliacionInicio = lazy(() => import('./modules/accounting/pages/ConciliacionLayout').then((m) => ({ default: m.ConciliacionInicio })));
const ConciliacionFacturasPage = lazy(() => import('./modules/accounting/pages/ConciliacionFacturasPage'));
// Conciliación › Cargos de Stripe (gemela de CRM#953 / CRM#906): los cobrados en Stripe sin cobro en el CRM.
const ConciliacionCargosStripePage = lazy(() => import('./modules/accounting/pages/conciliacion/CargosStripePestana'));
const WhatsappWidgetPage = lazy(() => import('./modules/widget/pages/WhatsappWidgetPage'));
// Todo WhatsApp pasa por aqui: el chat, con quien enlaza su numero y sus
// plantillas. La pantalla del equipo y «Mi WhatsApp» eran del metodo viejo —el
// navegador remoto— y se han retirado con el.
const ChatWhatsappPage = lazy(() => import('./modules/whatsapp/pages/ChatPage'));
const ConexionWhatsappPage = lazy(() => import('./modules/whatsapp/pages/ConexionPage'));
const PlantillasWhatsappPage = lazy(() => import('./modules/whatsapp/pages/PlantillasPage'));
const BancoWhatsappPage = lazy(() => import('./modules/whatsapp/pages/BancoPage'));
const ActividadWhatsappPage = lazy(() => import('./modules/whatsapp/pages/ActividadWhatsappPage'));
// La guia para quien usa el chat, dentro del CRM: docs/10-whatsapp.md esta
// bien para nosotros, pero a una gestora no se le manda a un repositorio.
const AyudaWhatsappPage = lazy(() => import('./modules/whatsapp/pages/AyudaPage'));
const TutoresPage = lazy(() => import('./modules/tutores/pages/TutoresPage'));
const ComisionesTutoresPage = lazy(() => import('./modules/tutores/pages/ComisionesTutoresPage'));
const FormacionesSinTutorPage = lazy(() => import('./modules/tutores/pages/FormacionesSinTutorPage'));
const MisCursosPage = lazy(() => import('./modules/tutores/pages/MisCursosPage'));
// «Mi campus» (#408, gemela de CRM#681): lo que la tutora tiene por hacer en Moodle.
const MiCampusPage = lazy(() => import('./modules/tutores/pages/MiCampusPage'));
// Corregir desde el CRM y el curso completo (#408, gemela de CRM#681).
const CorregirTareaPage = lazy(() => import('./modules/tutores/pages/CorregirTareaPage'));
const CursoCompletoPage = lazy(() => import('./modules/tutores/pages/CursoCompletoPage'));
// Consultas de alumnos (#188): la bandeja del tutor y el panel de administración.
const ConsultasPage = lazy(() => import('./modules/consultas/pages/ConsultasPage'));
const ConsultaPage = lazy(() => import('./modules/consultas/pages/ConsultaPage'));
// Fase 3 (#189): alumnos sin mensajes, carga de trabajo, panel de tutores y métricas.
const AlumnosSinMensajesPage = lazy(() => import('./modules/consultas/pages/AlumnosSinMensajesPage'));
const MiCargaPage = lazy(() => import('./modules/consultas/pages/MiCargaPage'));
const TutoresConsultasPage = lazy(() => import('./modules/consultas/pages/TutoresConsultasPage'));
const MetricasConsultasPage = lazy(() => import('./modules/consultas/pages/MetricasConsultasPage'));
const RespuestasCampusPage = lazy(() => import('./modules/consultas/pages/RespuestasCampusPage'));
const InvoicesPage = lazy(() => import('./modules/invoices/pages/InvoicesPage'));
const InvoicingConfigPage = lazy(() => import('./modules/invoices/pages/InvoicingConfigPage'));
const InvoiceTemplateEditorPage = lazy(() => import('./modules/invoices/pages/InvoiceTemplateEditorPage'));
const InvoiceCreatePage = lazy(() => import('./modules/invoices/pages/InvoiceCreatePage'));
// Facturas de colaboradores (#202, como en MultiCRM): la lista de administración,
// «Mi factura» del colaborador con usuario y la página pública del enlace.
const FacturasColaboradoresPage = lazy(() => import('./modules/facturas-colaborador/pages/FacturasColaboradoresPage'));
const MiFacturaPage = lazy(() => import('./modules/facturas-colaborador/pages/MiFacturaPage'));
const FacturaEnlacePage = lazy(() => import('./modules/facturas-colaborador/pages/FacturaEnlacePage'));
// «He recibido el pago y lo confirmo» (Diego, 04/11): el botón del correo de «Factura pagada».
const FacturaPagoPage = lazy(() => import('./modules/facturas-colaborador/pages/FacturaPagoPage'));
const RevenuePage = lazy(() => import('./modules/revenue/pages/RevenuePage'));
const ChannelsConfigPage = lazy(() => import('./modules/settings/pages/ChannelsConfigPage'));
const ShortcutsConfigPage = lazy(() => import('./modules/settings/pages/ShortcutsConfigPage'));
const ExternalPanelPage = lazy(() => import('./modules/external-panels/pages/ExternalPanelPage'));
const ManualPage = lazy(() => import('./modules/manual/pages/ManualPage'));
const PreferencesPage = lazy(() => import('./modules/preferences/pages/PreferencesPage'));
const SoportePage = lazy(() => import('./modules/soporte/pages/SoportePage'));
const IncidenciasPage = lazy(() => import('./modules/incidencias/pages/IncidenciasPage'));
const CommissionsPage = lazy(() => import('./modules/commissions/pages/CommissionsPage'));
const ExpensesPage = lazy(() => import('./modules/expenses/pages/ExpensesPage'));
const ProfilePage = lazy(() => import('./shared/pages/ProfilePage'));
const SettingsPage = lazy(() => import('./shared/pages/SettingsPage'));
const SalesAnalysisPage = lazy(() => import('./modules/sales/pages/SalesAnalysisPage'));
const VentasSinFormacionPage = lazy(() => import('./modules/sales/pages/VentasSinFormacionPage'));
const SaleDetailPage = lazy(() => import('./modules/sales/pages/SaleDetailPage'));
const SalesPage = lazy(() => import('./modules/sales/pages/SalesPage'));
// Comercial › Links de pago (#680; Diego, 19/11).
const LinksDePagoPage = lazy(() => import('./modules/links-pago/pages/LinksDePagoPage'));
const MetaAdsPage = lazy(() => import('./modules/meta-ads/pages/MetaAdsPage'));
// Google Analytics 4 y Search Console por campus (CRM-ISEIE#899, gemela de CRM#55 y CRM#36).
const GoogleAnalyticsPage = lazy(() => import('./modules/google-analytics/pages/GoogleAnalyticsPage'));
const SeoPage = lazy(() => import('./modules/seo/pages/SeoPage'));
const ChangeRequestsPage = lazy(() => import('./modules/change-requests/pages/ChangeRequestsPage'));
const ChangeRequestDetailPage = lazy(() => import('./modules/change-requests/pages/ChangeRequestDetailPage'));
const DupReviewQueuePage = lazy(() => import('./modules/leads/pages/DupReviewQueuePage'));
const DuplicatesPage = lazy(() => import('./modules/leads/pages/DuplicatesPage'));
const ReportsPage = lazy(() => import('./shared/pages/ReportsPage'));
// Preguntarle a los datos en lenguaje natural (#30), como en MultiCRM. Solo en
// pruebas hasta que Diego ponga la clave y el tope de gasto (#22).
const PreguntarPage = lazy(() => import('./modules/ia-analisis/pages/PreguntarPage'));
// El feedback de «¿por que has desistido?» (#169, #170): la encuesta es PUBLICA.
const FeedbackEncuestaPage = lazy(() => import('./modules/feedback/pages/FeedbackEncuestaPage'));
// El formulario de datos fiscales de la factura automática (#452): sin sesión, desde el correo.
const DatosFiscalesPage = lazy(() => import('./modules/factura-automatica/pages/DatosFiscalesPage'));
// Facturas › Facturación automática (#452, 24/11): formularios, facturas solas y la auditoría.
const FacturacionAutomaticaPage = lazy(() => import('./modules/factura-automatica/pages/FacturacionAutomaticaPage'));
// La confirmación de los datos del diploma (gemela de CRM#847): sin sesión, desde el correo.
const ConfirmarDiplomaPage = lazy(() => import('./modules/diploma-confirmacion/pages/ConfirmarDiplomaPage'));
const FeedbackPanelPage = lazy(() => import('./modules/feedback/pages/FeedbackPanelPage'));
const NovedadesPage = lazy(() => import('./modules/novedades/pages/NovedadesPage'));
const NotificacionesPage = lazy(() => import('./modules/notificaciones/pages/NotificacionesPage'));
const ActivityPage = lazy(() => import('./shared/pages/ActivityPage'));
const StatusPage = lazy(() => import('./shared/pages/StatusPage'));
// Sistema → Registro (#111), traído de MultiCRM (paridad, 15/10).
const RegistroPage = lazy(() => import('./modules/registro/pages/RegistroPage'));
// Sistema → Correos: la Bandeja de los buzones conectados (#701, gemela de CRM#146 y CRM#1032).
const CorreosPage = lazy(() => import('./modules/correos/pages/CorreosPage'));
// Sistema → Mensajes: el chat interno del equipo, traído de MultiCRM (paridad, 15/10).
const MessagesPage = lazy(() => import('./modules/messages/pages/MessagesPage'));

// Módulos portados desde el hermano (paridad 2026-05-22).
const RolesPage = lazy(() => import('./modules/permissions/pages/RolesPage'));
const FieldDefinitionsPage = lazy(() => import('./modules/field-definitions/pages/FieldDefinitionsPage'));
const CategoriesTreePage = lazy(() => import('./modules/product-categories/pages/CategoriesTreePage'));
const MatriculasPage = lazy(() => import('./modules/matriculas/pages/MatriculasPage'));
const TareasProgramadasPage = lazy(() => import('./modules/tareas-programadas/pages/TareasProgramadasPage'));
const McpPage = lazy(() => import('./modules/mcp/pages/McpPage'));
// Conexión → Moodle (#335): cursos, alumnos y recursos de cada campus, como en MultiCRM.
const MoodlePage = lazy(() => import('./modules/moodle/pages/MoodlePage'));
const MoodleCampusPage = lazy(() => import('./modules/moodle/pages/MoodleCampusPage'));
// Gemela de CRM#976 (CRM#957): qué curso de Moodle es cada producto (lo lee la matrícula automática).
const CursosDeProductosPage = lazy(() => import('./modules/moodle/pages/CursosDeProductosPage'));
// Gemela de CRM#1113 (CRM-ISEIE#767): crear y editar una formación con sus módulos.
const FormacionesPage = lazy(() => import('./modules/products/pages/FormacionesPage'));
const FormacionEditorPage = lazy(() => import('./modules/products/pages/FormacionEditorPage'));
const ConnectorsPage = lazy(() => import('./modules/connectors/pages/ConnectorsPage'));
// Conexión → Webhook de transferencias (Diego, 15/10), como en MultiCRM.
const WebhookTransferenciasPage = lazy(() => import('./modules/webhooks-salientes/pages/WebhookTransferenciasPage'));
// Conexión → Asignación de leads por actividad (CRM#513, 27/10/2026).
const AsignacionLeadsPage = lazy(() => import('./modules/asignacion/pages/AsignacionLeadsPage'));
const AccountsPayablePage = lazy(() => import('./modules/accounts-payable/pages/AccountsPayablePage'));
const PayrollPage = lazy(() => import('./modules/payroll/pages/PayrollPage'));
const DocumentsPage = lazy(() => import('./modules/documents/pages/DocumentsPage'));
const DocumentsConfigPage = lazy(() => import('./modules/documents/pages/DocumentsConfigPage'));
const FormsPage = lazy(() => import('./modules/forms/pages/FormsPage'));
const EmbedFormPage = lazy(() => import('./modules/forms/pages/EmbedFormPage'));
const EmailSequencesPage = lazy(() => import('./modules/email-sequences/pages/EmailSequencesPage'));
const EmailTemplatesPage = lazy(() => import('./modules/email-templates/pages/EmailTemplatesPage'));
const MakeWebhooksPage = lazy(() => import('./modules/make-webhooks/pages/MakeWebhooksPage'));
const MakeWebhookDetailPage = lazy(() => import('./modules/make-webhooks/pages/MakeWebhookDetailPage'));
// Webhooks entrantes (Zapier, n8n, cualquier POST): traídos de MultiCRM (#226).
// El servidor ya los tenía —`form_templates` con kind='webhook'—; faltaba la
// pantalla, y la entrada del menú llevaba a la de Make.
const WebhooksPage = lazy(() => import('./modules/webhooks/pages/WebhooksPage'));
const WebhookDetailPage = lazy(() => import('./modules/webhooks/pages/WebhookDetailPage'));
// Conexión → Webhooks (gemela de CRM#755): todos juntos, señalados por su función.
const WebhooksLayout = lazy(() => import('./modules/webhooks/pages/WebhooksLayout'));
const WebhooksResumenPage = lazy(() => import('./modules/webhooks/pages/WebhooksResumenPage'));
const WooCommercePage = lazy(() => import('./modules/woocommerce/pages/WooCommercePage'));
const ColaDelDiaPage = lazy(() => import('./modules/proceso/pages/ColaDelDiaPage'));
// El repaso de fin de mes: toda la base que no compro. No es la cola del dia.
const SeguimientoPage = lazy(() => import('./modules/proceso/pages/SeguimientoPage'));
const ProcesoPage = lazy(() => import('./modules/proceso/pages/ProcesoPage'));
// Las becas: las campañas, su embudo y a quién se le debe respuesta (#86).
const ConvocatoriasPage = lazy(() => import('./modules/convocatorias/pages/ConvocatoriasPage'));
// El tablero de tareas del equipo (#210, como en MultiCRM): solo en pruebas.
const TasksPage = lazy(() => import('./modules/tasks/pages/TasksPage'));
const TaskBoardConfigPage = lazy(() => import('./modules/tasks/pages/TaskBoardConfigPage'));
const TasksHistoryPage = lazy(() => import('./modules/tasks/pages/TasksHistoryPage'));

const ROUTE_TITLES = {
  '/dashboard':                       'Dashboard',
  '/leads':                           'Prospectos',

  '/whatsapp': 'Chat de WhatsApp',
  '/whatsapp/chat': 'Chat de WhatsApp',
  '/whatsapp/conexion': 'Conexión de WhatsApp',
  '/whatsapp/ayuda': 'Cómo se usa WhatsApp',
  '/products':                        'Productos',
  '/ventas/analisis':                  'Análisis de ventas',
  '/ventas':                           'Ventas',
  '/commissions':                     'Comisiones',
  '/expenses':                        'Egresos',
  '/accounting/payable':              'Cuentas por pagar',
  '/accounting/integrations':         'Integraciones',
  '/google-analytics':                'Google Analytics',
  '/trafico-organico':                'Tráfico orgánico',
  '/accounting/pendiente-facturar':   'Pendientes de facturar',
  '/accounting/pagos-stripe':         'Pagos Stripe',
  '/accounting/disputas':             'Disputas de Stripe',
  '/accounting/conciliacion':         'Conciliación',
  '/accounting/conciliacion/facturas': 'Conciliación · Facturas y cobros',
  '/accounting/conciliacion/cargos-stripe': 'Conciliación · Cargos de Stripe',
  '/accounting/facturas':             'Facturas',
  '/accounting/facturas/configuracion':'Configuración de facturación',
  '/accounting/facturas-colaboradores': 'Facturas de colaboradores',
  '/mi-factura':                      'Mi factura',
  '/equipo/actividad':                'Actividad del equipo',
  '/payroll':                         'Nóminas',
  '/matriculas':                      'Solicitud de admisión',
  '/conexion/mcp':                    'MCP',
  '/conexion/moodle':                 'Cursos y alumnos',
  '/mis-cursos/campus':               'Mi campus',
  '/consultas':                       'Consultas',
  '/consultas/alumnos':               'Alumnos sin mensajes',
  '/consultas/carga':                 'Mi carga',
  '/consultas/tutores':               'Tutores de consultas',
  '/consultas/metricas':              'Métricas de consultas',
  '/informes/preguntar':              'Pregunta a tus datos',
  '/ventas/sin-formacion':            'Ventas sin formación',
  '/products/pending':                'Cursos pendientes',
  '/products/cursos-moodle':          'Cursos de Moodle',
  '/products/formaciones':           'Formaciones',
  '/soporte':                         'Soporte',
  '/incidencias':                     'Incidencias',
  '/conexion/conectores':             'Conectores',
  '/conexion/webhooks':                'Webhooks',
  '/conexion/webhooks/prospectos':     'Webhooks de prospectos',
  '/conexion/webhooks/make':           'Make',
  '/conexion/webhooks/transferencias': 'Webhook de transferencias',
  '/conexion/asignacion-leads':       'Asignación de leads',
  '/matriculas/certificaciones':      'Certificaciones',
  '/matriculas/diplomas':            'Diplomas',
  '/forms':                           'Formularios',
  '/accounting':                      'Dashboard de finanzas',
  '/woocommerce':                     'WooCommerce',
  '/secuencias-email':                 'Secuencias de email',
  '/email-templates':                 'Plantillas de email',
  '/documentos':                      'Documentos',
  '/configuracion/categorias-arbol':  'Categorías',
  '/configuracion/campos':            'Campos personalizados',
  '/roles':                           'Roles',
  '/tareas':                          'Tablero',
  '/tareas/historial':                'Historial de tareas',
  '/tareas/configurar':               'Configurar tablero',
  '/status':                          'Status',
  '/registro':                        'Registro',
  '/correos':                         'Correos',
  '/mensajes':                        'Mensajes',
  '/informes':                         'Reportes',
  '/notificaciones':                  'Notificaciones',
  '/activity':                        'Actividad',
  '/perfil':                         'Mi cuenta',
  '/configuracion':                        'Configuración',
  '/login':                           'Iniciar sesión',
  '/set-password':                    'Establecer contraseña',
};

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return null;
}

function DocumentTitle() {
  const { pathname } = useLocation();
  useEffect(() => {
    const base = MARCA;
    const route = ROUTE_TITLES[pathname];
    document.title = route ? `${route} — ${base}` : base;
  }, [pathname]);
  return null;
}

// Redirige a /dashboard si está autenticado, a /login si no.
function RootRedirect() {
  const { isAuthenticated, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="w-10 h-10 border-4 border-primary/30 border-t-primary rounded-full animate-spin" />
      </div>
    );
  }
  return <Navigate to={isAuthenticated ? '/dashboard' : '/login'} replace />;
}

const Spinner = () => (
  <div className="flex h-screen items-center justify-center text-muted-foreground">
    Cargando…
  </div>
);

function App() {
  return (
    <Suspense fallback={<Spinner />}>
      <ScrollToTop />
      <DocumentTitle />
      <Routes>
        {/* Públicas */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/set-password" element={<SetPasswordPage />} />
        <Route path="/embed/form/:embedId" element={<EmbedFormPage />} />
        {/* Sin sesion: la abre desde el correo quien no compro. */}
        <Route path="/feedback/:token" element={<FeedbackEncuestaPage />} />
        {/* Sin sesion: el alumno da sus datos para la factura (#452). El enlace es la llave. */}
        <Route path="/datos-fiscales/:token" element={<DatosFiscalesPage />} />
        {/* Sin sesion: el alumno confirma o corrige los datos de su diploma (gemela de CRM#847). El enlace es la llave. */}
        <Route path="/confirmar-diploma/:token" element={<ConfirmarDiplomaPage />} />
        {/* El enlace personal del colaborador (#202): sin usuario, el enlace es la llave.
            Si la API no está montada (producción sin aprobar), dice que el enlace no vale. */}
        <Route path="/factura-colaborador/:token" element={<FacturaEnlacePage />} />
        {/* Y la confirmación del pago, desde el correo de «Factura pagada»: también sin usuario. */}
        <Route path="/factura-colaborador/pago/:token" element={<FacturaPagoPage />} />

        {/* Privadas (con layout) */}
        <Route element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/leads" element={<LeadsPage />} />
          <Route path="/leads/pipeline" element={<LeadsPipelinePage />} />
          <Route path="/leads/archived" element={<LeadsArchivedPage />} />
          {/* Antes que `:id`, para que «cola» y «proceso» no se lean como ids. */}
          <Route path="/leads/cola" element={<ColaDelDiaPage />} />
          {/* Solo en pruebas hasta que se apruebe (shared/lib/enPruebas.js). En
              produccion, quien tenga el enlace guardado vuelve a la lista en
              vez de caer en una pantalla que no deberia ver. */}
          <Route path="/leads/seguimiento"
            element={PROCESO_EN_PRUEBAS ? <SeguimientoPage /> : <Navigate to="/leads" replace />} />
          <Route path="/leads/proceso" element={<ProcesoPage />} />
          <Route path="/leads/convocatorias" element={<ConvocatoriasPage />} />
          <Route path="/leads/:id" element={<LeadDetailPage />} />
          <Route path="/links-pago" element={<LinksDePagoPage />} />
          <Route path="/products" element={<ProductsPage />} />
          <Route path="/products/pending" element={<CoursesPendingPage />} />
          <Route path="/products/tree" element={<ProductsTreePage />} />
          <Route path="/products/cursos-moodle" element={<CursosDeProductosPage />} />
          <Route path="/products/formaciones" element={<FormacionesPage />} />
          <Route path="/products/formaciones/:id" element={<FormacionEditorPage />} />
          <Route path="/products/:id" element={<ProductDetailPage />} />
          <Route path="/ventas/analisis" element={<SalesAnalysisPage />} />
          {/* Ventas cobradas sin formación asignada. Antes que `:id`. */}
          <Route path="/ventas/sin-formacion" element={<VentasSinFormacionPage />} />
          <Route path="/ventas/:id" element={<SaleDetailPage />} />
          <Route path="/ventas" element={<SalesPage />} />
          <Route path="/meta-ads" element={<MetaAdsPage />} />
          <Route path="/google-analytics" element={<GoogleAnalyticsPage />} />
          {/* CRM-ISEIE#899 (gemela de CRM#36): Search Console de cada campus. */}
          <Route path="/trafico-organico" element={<SeoPage />} />
          <Route path="/leads/revision-duplicados" element={<DupReviewQueuePage />} />
          <Route path="/leads/duplicados" element={<DuplicatesPage />} />
          <Route path="/commissions" element={<CommissionsPage />} />
          <Route path="/expenses" element={<ExpensesPage />} />
          <Route path="/accounting" element={<AccountingDashboardPage />} />
          <Route path="/accounting/income" element={<IncomePage />} />
          <Route path="/accounting/receivable" element={<ReceivablePage />} />
          <Route path="/accounting/payable" element={<AccountsPayablePage />} />
          <Route path="/accounting/integrations" element={<IntegrationsPage />} />
          <Route path="/accounting/pendiente-facturar" element={<PendienteFacturarPage />} />
          <Route path="/accounting/pagos-stripe" element={<StripePaymentsPage />} />
          <Route path="/accounting/cobros-externos" element={<CobrosExternosPage />} />
          {/* Disputas de Stripe (#396): solo lectura, por empresa y por campus. */}
          <Route path="/accounting/disputas" element={<DisputasStripePage />} />
          {/* Conciliación (CRM#905): lo cobrado y facturado sin enlazar, una pestaña por
              pantalla. Sus pestañas, en modules/accounting/lib/pestanasConciliacion.ts. */}
          <Route path="/accounting/conciliacion" element={<ConciliacionLayout />}>
            <Route index element={<ConciliacionInicio />} />
            <Route path="facturas" element={<ConciliacionFacturasPage />} />
            <Route path="cargos-stripe" element={<ConciliacionCargosStripePage />} />
          </Route>
          <Route path="/accounting/facturas" element={<InvoicesPage />} />
          <Route path="/accounting/facturas/nueva" element={<InvoiceCreatePage />} />
          <Route path="/accounting/facturas/automatica" element={<FacturacionAutomaticaPage />} />
          <Route path="/accounting/facturas/configuracion" element={<InvoicingConfigPage />} />
          <Route path="/accounting/facturas/plantillas" element={<InvoiceTemplateEditorPage />} />
          {/* Facturas de colaboradores (#202): en evaluación, solo en /staging y en local, como en MultiCRM. */}
          <Route path="/accounting/facturas-colaboradores"
            element={<FacturasColaboradoresPage />} />
          <Route path="/mi-factura" element={<MiFacturaPage />} />
          {/* Monitask (#236): la pantalla dice si el servidor lo tiene apagado (MONITASK_ACTIVO). */}
          <Route path="/equipo/actividad" element={<ConPermiso permiso="monitask.view"><MonitaskActividadPage /></ConPermiso>} />
          <Route path="/revenue" element={<RevenuePage />} />
          <Route path="/clients" element={<ClientsPage />} />
          {/* Apostillas de La Haya (gemela de CRM#1130): antes que `/clients/:id`. */}
          <Route path="/clients/apostillas" element={<ConPermiso permiso="apostillas.view" a="/clients"><ApostillasPage /></ConPermiso>} />
          <Route path="/clients/:id" element={<ClientDetailPage />} />
          <Route path="/configuracion/canales" element={<ChannelsConfigPage />} />
          <Route path="/configuracion/atajos" element={<ShortcutsConfigPage />} />
          <Route path="/external-panels/:id" element={<ExternalPanelPage />} />
          <Route path="/manual" element={<ManualPage />} />
          <Route path="/preferencias" element={<PreferencesPage />} />
          {/* La dirección de antes (#216 decía «Aún no conectado»): ahora es Tráfico orgánico (CRM-ISEIE#899). */}
          <Route path="/seo" element={<Navigate to="/trafico-organico" replace />} />
          <Route path="/soporte" element={<SoportePage />} />
          {/* Incidencias (gemela de CRM#612), al lado de Soporte. */}
          <Route path="/incidencias" element={<IncidenciasPage />} />
          <Route path="/payroll" element={<PayrollPage />} />
          <Route path="/matriculas" element={<MatriculasPage />} />
          {/* Conexión → MCP y Conectores, como en MultiCRM. Quién puede usar el MCP lo decide el servidor. */}
          <Route path="/conexion/mcp" element={<McpPage />} />
          {/* Conexión → Moodle (#335). Solo super admin y admin: lo corta el servidor. */}
          <Route path="/conexion/moodle" element={<MoodlePage />} />
          <Route path="/conexion/moodle/:campusId" element={<MoodleCampusPage />} />
          {/* Moodle › Conexión del campus (apartado Moodle, Diego 25/11): la tarjeta Moodle de Integraciones. */}
          <Route path="/moodle/conexion" element={<Navigate to="/accounting/integrations?seccion=moodle" replace />} />
          <Route path="/conexion/conectores" element={<ConnectorsPage />} />
          {/* Conexión → Webhooks (gemela de CRM#755): el resumen por función y, en
              pestañas, las pantallas que estaban sueltas. Cada una la corta el
              servidor por su permiso. */}
          <Route path="/conexion/webhooks" element={<WebhooksLayout />}>
            <Route index element={<WebhooksResumenPage />} />
            <Route path="prospectos" element={<WebhooksPage />} />
            <Route path="prospectos/:id" element={<WebhookDetailPage />} />
            <Route path="make" element={<MakeWebhooksPage />} />
            <Route path="make/:id" element={<MakeWebhookDetailPage />} />
            <Route path="transferencias" element={<WebhookTransferenciasPage />} />
          </Route>
          <Route path="/conexion/webhook-transferencias" element={<RedirigirAWebhooks a="/conexion/webhooks/transferencias" />} />
          {/* Conexión → Asignación de leads por actividad (CRM#513). Solo super admin y admin: lo corta el servidor. */}
          <Route path="/conexion/asignacion-leads" element={<AsignacionLeadsPage />} />
          {/* Certifex vive dentro de Matrículas (Diego, 30/09). */}
          <Route path="/matriculas/certificaciones" element={<MatriculasPage />} />
          {/* Diplomas (#272): las solicitudes desde Moodle y los diplomas emitidos. */}
          <Route path="/matriculas/diplomas" element={<MatriculasPage />} />
          <Route path="/certifex/consultas" element={<Navigate to="/matriculas/certificaciones?vista=consultas" replace />} />
          <Route path="/certifex/emisiones" element={<Navigate to="/matriculas/certificaciones" replace />} />
          <Route path="/forms" element={<FormsPage />} />
          <Route path="/captacion/whatsapp" element={<WhatsappWidgetPage />} />
          <Route path="/whatsapp" element={<ChatWhatsappPage />} />
          <Route path="/whatsapp/chat" element={<ChatWhatsappPage />} />
          <Route path="/whatsapp/conexion" element={<ConexionWhatsappPage />} />
          <Route path="/whatsapp/plantillas" element={<PlantillasWhatsappPage />} />
          {/* El banco de mensajes (#101). No es el chat: uno sirve para
              conversar y este para buscar, auditar y llevarse una copia. */}
          <Route path="/whatsapp/banco" element={<BancoWhatsappPage />} />
          <Route path="/whatsapp/actividad" element={<ActividadWhatsappPage />} />
          <Route path="/whatsapp/ayuda" element={<AyudaWhatsappPage />} />
          <Route path="/tutores" element={<TutoresPage />} />
          <Route path="/tutores/comisiones" element={<ComisionesTutoresPage />} />
          <Route path="/tutores/sin-tutor" element={<FormacionesSinTutorPage />} />
          <Route path="/mis-cursos" element={<MisCursosPage />} />
          {/* «Mi campus» (#408): bajo /mis-cursos para que el tutor ya pueda abrirlo (ProtectedRoute, betaConfig). */}
          <Route path="/mis-cursos/campus" element={<MiCampusPage />} />
          <Route path="/mis-cursos/campus/tarea/:projectId/:cursoId/:tareaId" element={<CorregirTareaPage />} />
          <Route path="/mis-cursos/campus/curso/:projectId/:cursoId" element={<CursoCompletoPage />} />
          {/* Consultas de alumnos (#187–#190), como en MultiCRM. */}
          <Route path="/consultas" element={<ConsultasPage />} />
          <Route path="/consultas/alumnos" element={<AlumnosSinMensajesPage />} />
          <Route path="/consultas/carga" element={<MiCargaPage />} />
          <Route path="/consultas/tutores" element={<TutoresConsultasPage />} />
          <Route path="/consultas/metricas" element={<MetricasConsultasPage />} />
          <Route path="/consultas/respuestas" element={<RespuestasCampusPage />} />
          <Route path="/consultas/:id" element={<ConsultaPage />} />
          {/* Make y Webhooks vivían aquí (Captación); desde la gemela de CRM#755
              están en Conexión › Webhooks. Las direcciones de antes redirigen: los
              avisos de Make enlazan `/make-webhooks/:id`. */}
          <Route path="/make-webhooks" element={<RedirigirAWebhooks a="/conexion/webhooks/make" />} />
          <Route path="/make-webhooks/:id" element={<RedirigirAWebhooks a="/conexion/webhooks/make" />} />
          <Route path="/webhooks" element={<RedirigirAWebhooks a="/conexion/webhooks/prospectos" />} />
          <Route path="/webhooks/:id" element={<RedirigirAWebhooks a="/conexion/webhooks/prospectos" />} />
          <Route path="/woocommerce" element={<WooCommercePage />} />
          <Route path="/secuencias-email" element={<EmailSequencesPage />} />
          <Route path="/email-templates" element={<EmailTemplatesPage />} />
          <Route path="/documentos" element={<DocumentsPage />} />
          <Route path="/documentos/config" element={<DocumentsConfigPage />} />
          <Route path="/configuracion/categorias-arbol" element={<CategoriesTreePage />} />
          <Route path="/configuracion/campos" element={<FieldDefinitionsPage />} />
          <Route path="/roles" element={<RolesPage />} />
          {/* Módulos y tareas programadas (gemela de CRM#1276): solo super admin; lo corta el servidor. */}
          <Route path="/configuracion/tareas-programadas" element={<TareasProgramadasPage />} />
          <Route path="/informes" element={<ReportsPage />} />
          {/* Las pantallas de IA del CRM (#30) están apagadas (Diego, 10/11/2026:
              se usa Claude por el MCP). Quien entre por su dirección va al
              inicio (/dashboard), sin error. Se encienden con `PANTALLAS_IA`.
              Pregunta a tus datos, además, solo en pruebas, y solo con su
              permiso aunque se escriba la dirección a mano (#580). */}
          <Route path="/informes/preguntar"
            element={PANTALLAS_IA && SOLO_EN_PRUEBAS
              ? <ConPermiso permiso="reports_ia.generar" a="/informes"><PreguntarPage /></ConPermiso>
              : <Navigate to={PANTALLAS_IA ? '/informes' : '/dashboard'} replace />} />
          {/* Chat IA no tiene pantalla en ISEIE (era «Próximamente»): su dirección,
              al inicio (/dashboard) en vez de «Página no encontrada». */}
          <Route path="/chat-ia" element={<Navigate to="/dashboard" replace />} />
          <Route path="/ai-chat" element={<Navigate to="/dashboard" replace />} />
          {/* «Análisis IA» (/informes/ia) es de MultiCRM: ISEIE no tiene esa
              pantalla. Quien llegue con la dirección (un enlace o un favorito
              de allí) va al inicio, como las otras dos, y no a «Página no
              encontrada» (QA del 11/11). */}
          <Route path="/informes/ia" element={<Navigate to="/dashboard" replace />} />
          {/* El panel de feedback, fuera de produccion hasta aprobarlo. */}
          <Route path="/informes/feedback"
            element={PROCESO_EN_PRUEBAS ? <FeedbackPanelPage /> : <Navigate to="/informes" replace />} />
          {/* Las novedades de la 2.0.0 cuentan lo que aun esta en pruebas: con ello. */}
          <Route path="/novedades"
            element={PROCESO_EN_PRUEBAS ? <NovedadesPage /> : <Navigate to="/" replace />} />
          <Route path="/notificaciones" element={<NotificacionesPage />} />
          <Route path="/notifications" element={<Navigate to="/notificaciones" replace />} />
          <Route path="/activity" element={<ActivityPage />} />
          <Route path="/status" element={<StatusPage />} />
          <Route path="/registro" element={<RegistroPage />} />
          <Route path="/correos" element={<CorreosPage />} />
          <Route path="/mensajes" element={<MessagesPage />} />
          <Route path="/messages" element={<Navigate to="/mensajes" replace />} />
          <Route path="/solicitudes-cambio" element={<ChangeRequestsPage />} />
          <Route path="/solicitudes-cambio/:id" element={<ChangeRequestDetailPage />} />
          <Route path="/perfil" element={<ProfilePage />} />
          <Route path="/configuracion" element={<SettingsPage />} />
          {/* Equipo de Desarrollo (#210): sin aprobar para producción, solo en /staging. */}
          <Route path="/tareas" element={<TasksPage />} />
          {/* «Por revisar» pasó a «Historial de tareas» (CRM-ISEIE#419): el enlace viejo lleva al nuevo. */}
          <Route path="/tareas/historial" element={<TasksHistoryPage />} />
          <Route path="/tareas/revisar" element={<Navigate to="/tareas/historial" replace />} />
          <Route path="/tareas/configurar" element={<TaskBoardConfigPage />} />
        </Route>

        {/* Entrada y catch-all */}
        <Route path="/" element={<RootRedirect />} />
        {/* Las direcciones de antes, en ingles, siguen funcionando: si no,
            se rompen los favoritos del equipo y los enlaces ya enviados. */}
        <Route path="/settings" element={<Navigate to="/configuracion" replace />} />
        {/* Cada redirección lleva a una pantalla que existe AQUÍ (#226). Se
            copiaron de MultiCRM y cuatro llevaban a «Página no encontrada»:
            /informes/ia, /mensajes, /chat-ia y /configuracion/plantillas-email
            no existen en ISEIE. Las dos sin pantalla equivalente se quitan.
            (/chat-ia y /ai-chat llevan a /dashboard desde el 10/11, y
            /informes/ia desde el 11/11, arriba: #30.) */}
        <Route path="/reports/ia" element={<Navigate to="/informes" replace />} />
        <Route path="/reports" element={<Navigate to="/informes" replace />} />
        <Route path="/sales" element={<Navigate to="/ventas" replace />} />
        <Route path="/profile" element={<Navigate to="/perfil" replace />} />
        <Route path="/preferences" element={<Navigate to="/preferencias" replace />} />
        <Route path="/email-sequences" element={<Navigate to="/secuencias-email" replace />} />
        <Route path="/configuracion/email-templates" element={<Navigate to="/email-templates" replace />} />
        {/* Direcciones de MultiCRM que el servidor de aquí llegó a mandar
            (CRM#633, ISEIE#360): avisos y correos de «prospecto sin tocar»
            (/prospectos/:id), de cursos pendientes (/productos/pendientes), de
            Google Ads (/finanzas/integraciones) y los atajos de proyecto, que
            se guardan en la base con su ruta (/clientes, /formularios). Los ya
            enviados siguen funcionando; `RedirigeA` conserva el id y el `?`. */}
        <Route path="/prospectos" element={<RedirigeA a="/leads" />} />
        <Route path="/prospectos/:id" element={<RedirigeA a="/leads/:id" />} />
        <Route path="/productos/pendientes" element={<RedirigeA a="/products/pending" />} />
        <Route path="/finanzas/integraciones" element={<RedirigeA a="/accounting/integrations" />} />
        <Route path="/clientes" element={<RedirigeA a="/clients" />} />
        <Route path="/formularios" element={<RedirigeA a="/forms" />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}

export default App;
