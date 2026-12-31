import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { logger } from './shared/utils/logger.js';
import { errorHandler } from './shared/middleware/errorHandler.js';

// Cada módulo exporta { prefix, router } y opcionalmente publicMount.
import authModule from './modules/auth/index.js';
import usersModule from './modules/users/index.js';
import projectsModule from './modules/projects/index.js';
import statusModule from './modules/status/index.js';
import leadsModule from './modules/leads/index.js';
import productsModule from './modules/products/index.js';
import conversionsModule from './modules/conversions/index.js';
import salesModule from './modules/sales/index.js';
import whatsappModule from './modules/whatsapp/index.js';
import whatsappAppModule from './modules/whatsapp-app/index.js';
import zadarmaModule from './modules/zadarma/index.js';
import tutoresModule from './modules/tutores/index.js';
import consultasModule from './modules/consultas/index.js';
import notificationsModule from './modules/notifications/index.js';
import metaAdsModule from './modules/meta-ads/index.js';
import campanasControlModule from './modules/campanas-control/index.js';
// Google Analytics 4 y Search Console por campus (CRM-ISEIE#899, gemela de CRM#55 y CRM#36).
import googleAnalyticsModule from './modules/google-analytics/index.js';
import searchConsoleModule from './modules/search-console/index.js';
import commissionsModule from './modules/commissions/index.js';
import accountingModule from './modules/accounting/index.js';
import integrationsModule from './modules/integrations/index.js';
import stripePaymentsModule from './modules/stripe-payments/index.js';
import invoicesModule from './modules/invoices/index.js';
// Auditoría de facturación cada 2 horas y pausa de la emisión (#765).
import facturacionAuditoriaModule from './modules/facturacion-auditoria/index.js';
// Finanzas › Conciliación: facturas sin cobro y cobros sin factura (gemela de CRM#949 / CRM#905).
import conciliacionModule from './modules/conciliacion/index.js';
// Facturas de colaboradores (#202, como en MultiCRM): solo en pruebas hasta que
// Diego lo apruebe con FACTURAS_COLABORADOR_EN_PRODUCCION=1.
import facturasColaboradorModule from './modules/facturas-colaborador/index.js';
// Registro automático de cobros: PayPal y extractos del banco (#766). Cada parte, con su interruptor.
import cobrosExternosModule from './modules/cobros-externos/index.js';
import monitaskModule from './modules/monitask/index.js';
import horasModule from './modules/horas/index.js';
import { startHorasBorradoScheduler } from './jobs/horasBorradoScheduler.js';
import { cuerpoDeCaptura } from './modules/horas/horas.routes.js';
import { startFacturasColaboradorScheduler } from './jobs/facturasColaboradorJob.js';
import { startFacturasColaboradorAvisosScheduler } from './jobs/facturasColaboradorAvisosJob.js';
import widgetModule from './modules/widget/index.js';
import expensesModule from './modules/expenses/index.js';
import accountsPayableModule from './modules/accounts-payable/index.js';
import payrollModule from './modules/payroll/index.js';
import permissionsModule from './modules/permissions/index.js';
import fieldDefinitionsModule from './modules/field-definitions/index.js';
import productCategoriesModule from './modules/product-categories/index.js';
import matriculasModule from './modules/matriculas/index.js';
import formsModule from './modules/forms/index.js';
import webhookTokensModule from './modules/webhook-tokens/index.js';
import emailSequencesModule from './modules/email-sequences/index.js';
import emailTemplatesModule from './modules/email-templates/index.js';
import documentsModule from './modules/documents/index.js';
import makeModule from './modules/make/index.js';
import woocommerceModule from './modules/woocommerce/index.js';
import connectorsModule from './modules/connectors/index.js';
// Conexión → «Webhook de transferencias» (Diego, 15/10), como en MultiCRM. Migración 206.
import webhooksSalientesModule from './modules/webhooks-salientes/index.js';
import asignacionModule from './modules/asignacion/index.js';
import automatizacionesModule from './modules/automatizaciones/index.js';
import revisionFormulariosModule from './modules/revision-formularios/index.js';
import { registrarActividad } from './shared/middleware/registrarActividad.js';
import { senalDeLaPeticion } from './shared/services/moodle.limitador.js';
import { startWebhooksSalientesScheduler } from './jobs/webhooksSalientesScheduler.js';
import { startCopiaDiariaScheduler } from './jobs/copiaDiariaJob.js';
import { startFacturacionAuditoriaScheduler } from './jobs/facturacionAuditoriaJob.js';
import { startInformeMensualScheduler } from './jobs/informeMensualJob.js';
import { startBrevoBloqueadosScheduler } from './jobs/brevoBloqueadosScheduler.js';
import { startApostillasScheduler } from './jobs/apostillasScheduler.js';
import { startAsignacionScheduler } from './jobs/asignacionScheduler.js';
import { startAutomatizacionesScheduler } from './jobs/automatizacionesScheduler.js';
import { startRevisionFormulariosJob } from './jobs/revisionFormulariosJob.js';
import projectChannelsModule from './modules/project-channels/index.js';
import installationModule from './modules/installation/index.js';
import credentialsModule from './modules/credentials/index.js';
import avisosSistemaModule from './modules/avisos-sistema/index.js';
import dossiersModule from './modules/dossiers/index.js';
import reportsModule from './modules/reports/index.js';
// Configuración › Módulos y tareas programadas (gemela de CRM#1276): solo super admin.
import tareasProgramadasModule from './modules/tareas-programadas/index.js';
import clientErrorsModule from './modules/client-errors/index.js';
import copiaDiariaModule from './modules/copia-diaria/index.js';
import informeMensualModule from './modules/informe-mensual/index.js';
import changeRequestsModule from './modules/change-requests/index.js';
// El proceso comercial (#87): los pasos, y de ahí la cola del día.
import procesoModule from './modules/proceso/index.js';
// «¿Por que has desistido?» (#169) y su panel (#170).
import feedbackModule from './modules/feedback/index.js';
// Factura automática con formulario de datos fiscales (#452, gemela de CRM#764): apagada de serie.
import facturaAutomaticaModule from './modules/factura-automatica/index.js';
import facturacionAjustesModule from './modules/facturacion-ajustes/index.js';
import novedadesModule from './modules/novedades/index.js';
import certifexModule from './modules/certifex/index.js';
// El alumno confirma los datos de su diploma antes de emitirlo (gemela de CRM#847). Apagado de serie.
import diplomaConfirmacionModule from './modules/diploma-confirmacion/index.js';
// Sistema → Registro (#111), como en MultiCRM: quién hizo qué y los sucesos del sistema.
import registroModule from './modules/registro/index.js';
// Sistema → Correos: la Bandeja de los buzones conectados (#701, gemela de CRM#146 y CRM#1032).
import correosModule from './modules/correos/index.js';
import { startCorreoEntranteScheduler } from './jobs/correoEntranteScheduler.js';
// Sistema → Mensajes: el chat interno del equipo, como en MultiCRM. Migración 232.
import messagesModule from './modules/messages/index.js';
import mcpModule from './modules/mcp/index.js';
// 2.6.0 (paridad con la staging del 360): consultas de alumnos, Moodle, soporte,
// cursos pendientes, «qué ha pasado hoy», «Pregunta a tus datos» y los pedidos de WooCommerce.
import moodleModule from './modules/moodle/index.js';
import soporteModule from './modules/soporte/index.js';
// Incidencias (gemela de CRM#612): al lado de Soporte, sobre todo las de capa 8.
import incidenciasModule from './modules/incidencias/index.js';
// Apostilla de La Haya (gemela de CRM#1130): el trámite de cada apostilla vendida.
import apostillasModule from './modules/apostillas/index.js';
import actividadModule from './modules/actividad/index.js';
import cursosPendientesModule from './modules/cursos-pendientes/index.js';
import iaAnalisisModule from './modules/ia-analisis/index.js';
import wcWebhook from './modules/woocommerce/wc.webhook.js';
import moodleAvisos from './modules/consultas/consultas.webhook.js';
import githubWebhook from './modules/tasks/tasks.github.webhook.js';
import { githubTableroActivo } from './modules/tasks/tasks.github.js';
import { startFeedbackDia7Scheduler } from './jobs/feedbackDia7Scheduler.js';
import { startFacturaAutomaticaScheduler } from './jobs/facturaAutomaticaScheduler.js';
import { startDiplomaConfirmacionScheduler } from './jobs/diplomaConfirmacionScheduler.js';
// Matrícula automática en Moodle, fase 1 (gemela de CRM#838). Apagada de serie.
import { startMatriculaMoodleScheduler } from './jobs/matriculaMoodleScheduler.js';
import { startNovedadesScheduler } from './jobs/novedadesScheduler.js';
import convocatoriasModule from './modules/convocatorias/index.js';
import { startEmailSequenceScheduler } from './jobs/emailSequenceScheduler.js';
import { startDocumentOrphanScheduler } from './jobs/documentOrphanScheduler.js';
import { startGoogleAdsTokenScheduler } from './jobs/googleAdsTokenScheduler.js';
import { startMetaAdsSyncScheduler } from './jobs/metaAdsSyncScheduler.js';
import { startGoogleAnalyticsSyncScheduler } from './jobs/googleAnalyticsSyncScheduler.js';
import { startSearchConsoleSyncScheduler } from './jobs/searchConsoleSyncScheduler.js';
import { startMetaTokensScheduler } from './jobs/metaTokensScheduler.js';
import { startReminderScheduler } from './jobs/reminderScheduler.js';
import { startWooCommerceSyncScheduler } from './jobs/wooCommerceSyncScheduler.js';
import { startStripePaymentsSyncScheduler } from './jobs/stripePaymentsSyncScheduler.js';
import { startPaypalCobrosSyncScheduler } from './jobs/paypalCobrosSyncScheduler.js';
import { startMonitaskSyncScheduler } from './jobs/monitaskSyncScheduler.js';
import { startZadarmaSaldoScheduler } from './jobs/zadarmaSaldoScheduler.js';
import { startZadarmaAsignarScheduler } from './jobs/zadarmaAsignarScheduler.js';
import { startStripeSinAsociarCorreo } from './jobs/stripeSinAsociarCorreo.js';
import { startStripeDisputasScheduler } from './jobs/stripeDisputasScheduler.js';
import { startImpagoScheduler } from './jobs/impagoScheduler.js';
import { startComprasMetaScheduler } from './jobs/comprasMetaScheduler.js';
import { startTutorCommissionsScheduler } from './jobs/tutorCommissionsScheduler.js';
import { startTutoresCampusScheduler } from './jobs/tutoresCampusScheduler.js';
import { startConsultasCampusScheduler } from './jobs/consultasCampusScheduler.js';
import { startMoodleSincronizacionScheduler } from './jobs/moodleSincronizacionScheduler.js';
import { startConsultasAlumnosScheduler } from './jobs/consultasAlumnosScheduler.js';
import { startConsultasResumenScheduler } from './jobs/consultasResumenScheduler.js';
import { startSupervisionResumenScheduler } from './jobs/supervisionResumenScheduler.js';
import { startWhatsappSeguimientoScheduler } from './jobs/whatsappSeguimientoScheduler.js';
import { startConsultasPlazoScheduler } from './jobs/consultasPlazoScheduler.js';
import { startConsultasCargaScheduler } from './jobs/consultasCargaScheduler.js';
import { startCertifexReversionesScheduler } from './jobs/certifexReversionesScheduler.js';
import { startVigilanteCatalogoScheduler } from './jobs/vigilanteCatalogoScheduler.js';
import { startLeadSinTocarScheduler } from './jobs/leadSinTocarScheduler.js';
import { startSuscripcionesPlazosScheduler } from './jobs/suscripcionesPlazosScheduler.js';
import { startLinksPagoCaducidadScheduler } from './jobs/linksPagoCaducidadScheduler.js';
import { startLinksPagoExternosScheduler } from './jobs/linksPagoExternosScheduler.js';
import { startCobroAutomaticoScheduler } from './jobs/cobroAutomaticoScheduler.js';
import { startLinksPagoSeguimientoScheduler } from './jobs/linksPagoSeguimientoScheduler.js';
import { startCursosPendientesScheduler } from './jobs/cursosPendientesScheduler.js';
import { startEntregasSinCorregirScheduler } from './jobs/entregasSinCorregirScheduler.js';
import { startResumenDiarioScheduler } from './jobs/resumenDiarioScheduler.js';
import { startPrioridadesCorreoScheduler } from './jobs/prioridadesCorreoScheduler.js';
import { startReporteSemanalScheduler } from './jobs/reporteSemanalScheduler.js';
import { startMcpRotacionScheduler } from './jobs/mcpRotacionScheduler.js';
import { startMoodleAvisosScheduler } from './jobs/moodleAvisosScheduler.js';
import { startMcpVigilanciaScheduler } from './jobs/mcpVigilanciaScheduler.js';
// Tablero de tareas del equipo (#210, paridad con MultiCRM): solo en pruebas.
import tasksModule from './modules/tasks/index.js';
import { refrescar as refrescarTareas, iniciarAjustes as iniciarAjustesTareas } from './jobs/tareas.ajustes.js';
import { iniciarAjustes as iniciarAjustesAvisos } from './modules/avisos-sistema/avisos.ajustes.js';
import { startTasksDailySummaryScheduler } from './jobs/tasksDailySummaryJob.js';
import { startTareasResumenScheduler } from './jobs/tareasResumenJob.js';
// Lo que aún no está aprobado para producción: el tablero (#210), las facturas de colaboradores (#202),
// el aviso de entregas sin corregir (#457) y el plugin del CRM en cada Moodle (#406).
import { tareasActivas, facturasColaboradorActivas, linksPagoActivos, pluginMoodleActivo, zadarmaActiva } from './shared/config/soloEnPruebas.js';
// El encendido de cada módulo desde la pantalla (gemela de CRM#1276, segunda parte).
import { refrescarModulos, iniciarModulos } from './shared/config/modulosPantalla.js';
import { soloConModulo } from './shared/middleware/soloConModulo.js';
// Links de pago (#407, gemela de CRM#680): solo en pruebas también en el servidor, hasta que Diego lo apruebe.
import linksPagoModule from './modules/links-pago/index.js';
// Impago: aviso del vencimiento, suspensión en Moodle y reactivación (#1028, gemela de CRM#1439).
import impagosModule from './modules/impagos/index.js';
import comprasMetaModule from './modules/compras-meta/index.js';
import { porteroDelWebhook, topeDelEnvio, traducirTope } from './modules/webhook-tokens/portero.js';
import { MAX_ENVIO_BYTES } from './modules/matriculas/admision.archivos.js';
// La versión del CRM: la primera de Novedades, la misma que enseña el frontal (25/11).
import { ACTUAL as VERSION_ACTUAL } from './modules/novedades/versiones.js';
import { iniciarAjustes as iniciarRitmoMoodle } from './shared/services/moodle.ritmo.js';

const app = express();
const PORT = process.env.PORT || 3005;

// Detrás de Nginx (un único hop). Necesario para que express-rate-limit
// y req.ip funcionen con X-Forwarded-For sin lanzar ERR_ERL_UNEXPECTED_X_FORWARDED_FOR.
app.set('trust proxy', 1);

// Middleware global
app.use(helmet());
app.use(cors({
  origin: process.env.CORS_ORIGINS?.split(',') || ['http://localhost:5173'],
  credentials: true,
}));
// El webhook de WhatsApp entra por su propia puerta, mas ancha.
//
// Evolution manda la foto o el audio dentro del propio aviso, en base64, y eso
// abulta un tercio mas que el archivo. Con el tope general de 5 MB, Express
// rechazaba el aviso ENTERO con «request entity too large»: no es que llegara el
// mensaje sin la foto, es que se perdia el mensaje. Paso el 21/08/2026.
//
// Se abre solo esta ruta y no el tope general: 25 MB en todos los endpoints es
// una invitacion a tumbar el servidor mandando cuerpos enormes. Los 25 MB son
// los mismos que deja pasar Nginx, para que no se rechace en dos sitios
// distintos con dos mensajes distintos.
app.use('/api/whatsapp/webhook', express.json({ limit: '25mb' }));
// El webhook de admisión (#198): el formulario puede mandar los documentos como
// imagen en texto (DNI por las dos caras, foto, título, firma), y con 5 MB se
// perdía la solicitud entera. Solo esta ruta, con 19 MB: por debajo de los 20 MB de
// Nginx (nginx/crm.conf), para que lo que no quepa lo rechace la aplicación con su
// motivo y no Nginx con un 413 sin explicación (QA de Diego, 22/10; antes eran 25 MB).
// Antes de leerlo, el portero: el token tiene que existir (si no, se leían 19 MB
// para nada con cualquier token inventado), y el envío no pasar del tope.
app.use('/api/webhook-tokens/receive/:token', porteroDelWebhook, topeDelEnvio,
  express.json({ limit: MAX_ENVIO_BYTES }), express.urlencoded({ extended: true, limit: MAX_ENVIO_BYTES }), traducirTope);

// El aviso de WooCommerce (#14) lleva su propio parser, en bruto, para poder comprobar la firma.
app.use('/api/woocommerce/webhook', wcWebhook);
// El aviso del plugin del CRM en cada Moodle (#406, gemela de MultiCRM #679): cada mensaje
// del campus, firmado. Solo en pruebas hasta aprobarlo (PLUGIN_MOODLE_EN_PRODUCCION): sin
// montar, responde 404 y ningún campus puede conectarse ni avisar al CRM de producción.
// Siempre montado (gemela de CRM#1276): con el plugin apagado, 404 en cada petición.
app.use('/api/moodle-avisos', soloConModulo(pluginMoodleActivo), moodleAvisos);

// El aviso de GitHub (CRM-ISEIE#435): las issues del repositorio, al tablero. Firmado
// (X-Hub-Signature-256), con su parser en bruto. Solo con el tablero montado y
// GITHUB_TABLERO_ACTIVO encendido (apagado de serie): si no, 404.
// Siempre montado (gemela de CRM#1276): se mira en cada petición, así se enciende sin reiniciar.
app.use('/api/github/webhook', soloConModulo(() => tareasActivas() && githubTableroActivo()), githubWebhook);

// El aviso de Stripe (CRM#680), igual: en bruto y ANTES del express.json general. La firma
// se calcula sobre el cuerpo tal cual llega; el express.json de abajo lo convertía en
// objeto antes de llegar al módulo, el raw() de su ruta ya no hacía nada y la firma se
// comprobaba contra «[object Object]»: se rechazaban todos los avisos (los cobros solo
// entraban por el sondeo de cada 5 minutos).
app.use('/api/stripe-webhook', express.raw({ type: 'application/json', limit: '2mb' }));
// Igual el de PayPal (#766): la firma se comprueba con el cuerpo tal cual llegó.
app.use('/api/paypal-webhook', express.raw({ type: 'application/json', limit: '1mb' }));

// El archivo de un mensaje que sube la app de escritorio (gemela de CRM#1572), en bruto
// y sea del tipo que sea (un .json de un alumno no puede pasar por express.json).
// 19 MB: por debajo de los 20 MB de Nginx, para que lo que no quepa lo diga la app.
app.use('/api/whatsapp-app/app/adjunto', express.raw({ type: () => true, limit: '19mb' }));

// Las capturas del contador de horas (#1329), en bruto.
app.use('/api/horas/contador/captura', ...cuerpoDeCaptura);

app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));
app.use(cookieParser());
// Si el navegador cierra la petición, sus llamadas a Moodle que aún esperan turno en el
// freno común salen de la cola (moodle.limitador.js). Después de express.json a propósito.
app.use(senalDeLaPeticion);
// Lo que hace una gestora y no guarda su autor, para «activa en los últimos 15 min» (CRM#513).
app.use(registrarActividad);

// API root
app.get('/api', (_req, res) => {
  res.json({
    success: true,
    data: {
      name: 'CRM-ISEIE API',
      version: VERSION_ACTUAL.version,
      status: 'online',
      endpoints: {
        health: '/api/health',
        auth: '/api/auth',
        users: '/api/users',
        projects: '/api/projects',
        leads: '/api/leads',
        products: '/api/products',
        conversions: '/api/conversions',
        commissions: '/api/commissions',
        accounting: '/api/accounting',
        expenses: '/api/expenses',
        accountsPayable: '/api/accounts-payable',
        payroll: '/api/payroll',
        permissions: '/api/permissions',
        fieldDefinitions: '/api/field-definitions',
        productCategories: '/api/product-categories',
        matriculas: '/api/matriculas',
        forms: '/api/forms',
        webhookTokens: '/api/webhook-tokens',
        emailSequences: '/api/email-sequences',
        emailTemplates: '/api/email-templates',
        documents: '/api/documents',
        make: '/api/make-webhooks',
        makeIngest: '/api/webhooks/make/:slug',
        woocommerce: '/api/woocommerce',
        connectors: '/api/connectors',
        projectChannels: '/api/project-channels',
        installation: '/api/installation',
        credentials: '/api/credentials',
        dossiers: '/api/dossiers',
        informes: '/api/informes',
        status: '/api/status',
      },
    },
  });
});

// Health check (público, ligero).
app.get('/api/health', (_req, res) => {
  res.json({ success: true, data: { status: 'ok', version: VERSION_ACTUAL.version, timestamp: new Date().toISOString() } });
});

// Health detallado: DB ping + estado de credenciales externas + uptime +
// memoria. NO requiere auth (operativo para monitoring externo) pero NO
// expone secretos (solo presencia/ausencia y last_test_result).
app.get('/api/health/detailed', async (_req, res) => {
  const start = Date.now();
  const checks = { timestamp: new Date().toISOString() };

  // Uptime + memoria del proceso
  checks.process = {
    uptime_seconds: Math.round(process.uptime()),
    node_version: process.version,
    memory_mb: Math.round(process.memoryUsage().rss / 1024 / 1024),
  };

  // DB connectivity (timeout 3s)
  try {
    const { query } = await import('./shared/config/db.js');
    const r = await Promise.race([
      query('SELECT 1 AS ping, COUNT(*)::int AS user_count FROM users'),
      new Promise((_, rej) => setTimeout(() => rej(new Error('DB timeout 3s')), 3000)),
    ]);
    checks.database = { status: 'ok', user_count: r.rows[0].user_count };
  } catch (err) {
    checks.database = { status: 'fail', error: err.message };
  }

  // Credenciales externas configuradas (sin exponer valores)
  try {
    const { query } = await import('./shared/config/db.js');
    const { rows } = await query(
      `SELECT service, last_test_result, last_tested_at
         FROM api_credentials
        WHERE active = true`
    );
    checks.integrations = rows.reduce((acc, r) => {
      acc[r.service] = {
        configured: true,
        last_test: r.last_test_result || 'never',
        last_tested_at: r.last_tested_at || null,
      };
      return acc;
    }, {});
    const expected = ['brevo', 'google_ads', 'gsc', 'stripe', 'claude', 'meta'];
    for (const svc of expected) {
      if (!checks.integrations[svc]) checks.integrations[svc] = { configured: false };
    }
  } catch (err) {
    checks.integrations = { error: err.message };
  }

  // Schedulers: leemos de variables de entorno qué están activos
  checks.schedulers = {
    email_sequence: process.env.EMAIL_SEQ_DISABLED !== '1',
    document_orphan: process.env.DOC_ORPHAN_DISABLED !== '1',
    google_ads_token: process.env.GOOGLE_ADS_TOKEN_DISABLED !== '1',
    reminder: process.env.REMINDER_DISABLED !== '1',
    woocommerce_sync: process.env.WC_SYNC_DISABLED !== '1',
  };

  checks.elapsed_ms = Date.now() - start;
  const overallOk = checks.database?.status === 'ok';
  res.status(overallOk ? 200 : 503).json({ success: overallOk, data: checks });
});

// Catálogo de módulos a montar.
// Un módulo con interruptor (gemela de CRM#1276): se monta siempre y contesta 404 mientras
// esté apagado; se enciende en Configuración › Módulos y tareas programadas sin reiniciar.
// `siFalla`: qué hacer si el interruptor falla (apagado si mueve dinero, CRM#1299).
const conInterruptor = (mod, encendido, { siFalla = true } = {}) => ({ ...mod, encendido, siFalla });

const MODULES = [
  authModule,
  whatsappModule,
  // La app de escritorio de WhatsApp de los comerciales (gemela de CRM#1572): su clave y los chats que manda.
  whatsappAppModule,
  // Zadarma (gemela de CRM#137): llamar por la centralita, el registro de cada llamada y su
  // reporte. Migración 395. En producción, apagado hasta ZADARMA_EN_PRODUCCION=1 (404,
  // también el aviso); encendido, no hace nada en un campus sin credenciales.
  conInterruptor(zadarmaModule, zadarmaActiva),
  tutoresModule,
  usersModule,
  projectsModule,
  leadsModule,
  productsModule,
  productCategoriesModule,
  conversionsModule,
  salesModule,
  notificationsModule,
  metaAdsModule,
  // Pausar y activar campañas de Meta. Apagado hasta que se enciende por campus.
  campanasControlModule,
  googleAnalyticsModule,
  searchConsoleModule,
  commissionsModule,
  accountingModule,
  integrationsModule,
  stripePaymentsModule,
  invoicesModule,
  facturacionAuditoriaModule,
  conciliacionModule,
  // Facturas de colaboradores (#202): la lista, el enlace del mes y «Mi factura».
  // Solo en pruebas también en el servidor: en producción ni la API ni la tarea del mes.
  conInterruptor(facturasColaboradorModule, facturasColaboradorActivas),
  // Cobros de PayPal y extractos del banco (#766): cada ruta contesta 404 con su interruptor apagado.
  cobrosExternosModule,
  // Monitask (#236): cada ruta contesta 404 con MONITASK_ACTIVO apagado.
  monitaskModule,
  // Control de horas propio (#1329): cada ruta contesta 404 con HORAS_ACTIVO apagado.
  horasModule,
  widgetModule,
  expensesModule,
  accountsPayableModule,
  payrollModule,
  permissionsModule,
  fieldDefinitionsModule,
  matriculasModule,
  // Clientes › Apostillas (gemela de CRM#1130). Migración 344.
  apostillasModule,
  formsModule,
  webhookTokensModule,
  emailSequencesModule,
  emailTemplatesModule,
  documentsModule,
  makeModule,
  woocommerceModule,
  connectorsModule,
  // Avisa a fuera de los cobros por transferencia o depósito bancario (Diego, 15/10).
  webhooksSalientesModule,
  // Asignación de leads por actividad (CRM#513, 27/10/2026). Migración 243.
  asignacionModule,
  // Automatizaciones propias, en vez de Make (CRM-ISEIE#1331). Migración 417.
  automatizacionesModule,
  // La revisión diaria de los formularios de las webs. Migración 418.
  revisionFormulariosModule,
  projectChannelsModule,
  installationModule,
  credentialsModule,
  avisosSistemaModule,
  dossiersModule,
  reportsModule,
  // El informe mensual por equipo y comercial y el ZIP de facturas para la gestoría (#772).
  informeMensualModule,
  clientErrorsModule,
  // La descarga de la copia diaria de la base (enlace firmado; con la copia apagada, 404).
  copiaDiariaModule,
  changeRequestsModule,
  statusModule,
  procesoModule,
  feedbackModule,
  facturaAutomaticaModule,
  facturacionAjustesModule,
  novedadesModule,
  convocatoriasModule,
  // Certifex: el CRM aprueba y Certifex emite (Matrículas → Certificaciones).
  certifexModule,
  // El alumno confirma los datos de su diploma antes de emitirlo (gemela de CRM#847). Apagado de serie.
  diplomaConfirmacionModule,
  // Sistema → Registro (#111): solo lectura sobre lo que ya se apunta. Admin y superadmin.
  registroModule,
  // Sistema → Correos (#701): lo que llega a los buzones conectados. Solo leer.
  correosModule,
  // Mensajes del equipo (/api/mensajes, con /api/messages de alias).
  messagesModule,
  // Conexion de Claude por MCP: solo consulta, con token personal (como MultiCRM).
  mcpModule,
  // Consultas de alumnos (#188): la bandeja del tutor y el panel.
  consultasModule,
  // El Moodle de cada campus (#335): conectarlo y verlo.
  moodleModule,
  // Soporte (#38): los tickets se guardan en el servidor y llegan a alguien.
  soporteModule,
  // Incidencias (gemela de CRM#612), al lado de Soporte.
  incidenciasModule,
  // «Qué ha pasado hoy», para cada gestora con lo suyo (#13).
  actividadModule,
  // Cursos pendientes para las tutoras, por campus (#336).
  cursosPendientesModule,
  // «Pregunta a tus datos» (#30): sin clave de Claude contesta 503 SIN_CLAVE.
  iaAnalisisModule,
  // El tablero aún no está aprobado para producción: solo en local y /staging.
  conInterruptor(tasksModule, tareasActivas),
  // Links de pago (#407): solo en pruebas también en el servidor, hasta que Diego lo apruebe.
  // Mueve dinero: si el interruptor falla, apagado (CRM#1299).
  conInterruptor(linksPagoModule, linksPagoActivos, { siFalla: false }),
  // Configuración › Módulos y tareas programadas (gemela de CRM#1276): solo super admin.
  tareasProgramadasModule,
  // Impagos y suspensiones (#1028, gemela de CRM#1439). Cada campus empieza apagado.
  impagosModule,
  // Las compras cobradas, a Meta (API de conversiones). Apagado hasta que se enciende por campus.
  comprasMetaModule,
];

for (const mod of MODULES) {
  // Un módulo con interruptor: el filtro va delante de todas sus rutas (también alias y públicas).
  const puerta = mod.encendido ? [soloConModulo(mod.encendido, { siFalla: mod.siFalla })] : [];
  app.use(mod.prefix, ...puerta, mod.router);
  logger.info(`Modulo registrado: ${mod.prefix}${mod.encendido ? ` (con interruptor; ahora ${mod.encendido() ? 'encendido' : 'apagado'})` : ''}`);
  // Un modulo puede responder tambien por su nombre anterior. Sirve para
  // renombrar sin romper lo que ya apuntaba al viejo.
  if (mod.alias) {
    app.use(mod.alias, ...puerta, mod.router);
    logger.info(`Modulo registrado (alias): ${mod.alias}`);
  }
  if (mod.publicMount) {
    app.use(mod.publicMount.prefix, ...puerta, mod.publicMount.router);
    logger.info(`Modulo registrado (public): ${mod.publicMount.prefix}`);
  }
}

// Error handler (debe ir ultimo)
app.use(errorHandler);

// Traído de MultiCRM (a5087a0e, paridad 15/10).
/**
 * Vuelve a encolar los adjuntos que se quedaron a medias.
 *
 * La cola de descarga vive en memoria, asi que un reinicio la vacia. Habia un
 * boton para recuperarla, pero esperar a que una gestora lo pulse es esperar
 * sentado: lo que ve es que las fotos no llegan, no que hay una cola muerta.
 *
 * Se hace por sesion, porque para descifrar un adjunto hace falta el socket de
 * la sesion que lo recibio. Y con un retraso: al arrancar, Evolution todavia
 * esta levantando las suyas, y pedirle archivos antes de tiempo es tirar
 * peticiones que van a fallar.
 */
async function recuperarAdjuntosDeWhatsapp() {
  setTimeout(async () => {
    try {
      const { query } = await import('./shared/config/db.js');
      const media = await import('./modules/whatsapp/media.service.js');
      const { rows } = await query(
        `SELECT DISTINCT c.instancia
           FROM wa_mensajes m
           JOIN wa_conversaciones c ON c.id = m.conversacion_id
          WHERE m.media_url IS NULL
            AND NOT m.media_irrecuperable
            AND m.tipo NOT IN ('texto', 'otro')
            AND m.wa_id IS NOT NULL`
      );
      let total = 0;
      for (const { instancia } of rows) total += await media.reencolarPendientes(instancia);
      if (total) logger.info({ sesiones: rows.length, archivos: total }, 'WhatsApp: adjuntos pendientes recuperados tras el arranque');
    } catch (err) {
      // Que no se pueda recuperar no puede impedir arrancar: el boton de
      // reintentar sigue estando para hacerlo a mano.
      logger.warn({ err: err.message }, 'WhatsApp: no se pudieron recuperar los adjuntos pendientes');
    }
  }, 45_000).unref();
}

// ── La red de seguridad del proceso ──────────────────────────────────────────
//
// No habia ninguna, y eso significa que UN fallo asincrono sin capturar en
// cualquier rincon tumba la API entera. Paso el 21/08/2026: un parpadeo de
// Postgres, el cron de Stripe lanzo dentro de su `setTimeout` —tenia
// `try/finally` pero no `catch`— y se llevo por delante el CRM completo.
//
// Y en WhatsApp eso duele el doble, porque la cola de descarga de adjuntos vive
// en memoria: al reiniciar, los archivos del historial que estaban en cola se
// quedan sin bajar y la gestora ve «⬇ Descargar» para siempre. Eso es lo que se
// veia como «la sincronizacion va fatal».
//
// Una promesa rota no puede tirar el servidor: se apunta y se sigue sirviendo.
// Una excepcion sincrona sin capturar SI se sale, porque ahi el proceso puede
// haber quedado a medias — pero por la puerta, dando tiempo a cerrar, y PM2 lo
// levanta. Al arrancar se recupera la cola, asi que reiniciar ya no pierde nada.
process.on('unhandledRejection', (motivo) => {
  logger.error(
    { err: motivo instanceof Error ? motivo.message : String(motivo),
      stack: motivo instanceof Error ? motivo.stack : undefined },
    'Promesa rechazada sin capturar — se sigue sirviendo'
  );
});

process.on('uncaughtException', (err) => {
  logger.fatal({ err: err.message, stack: err.stack }, 'Excepcion sin capturar — se cierra');
  // Un margen para que el registro salga antes de irse.
  setTimeout(() => process.exit(1), 500).unref();
});

if (process.env.NODE_ENV !== 'test') {
  // CRM-ISEIE#868: el ritmo de las llamadas a los Moodle puesto en la pantalla, antes de la
  // primera llamada a un campus (y al día cada minuto).
  await iniciarRitmoMoodle();
  app.listen(PORT, async () => {
    logger.info(`CRM-ISEIE API corriendo en puerto ${PORT}`);
    // Gemela de CRM#1276: lo puesto en «Módulos y tareas programadas», antes de la primera
    // vuelta de ninguna tarea (si no, una apagada en la pantalla daría una vuelta al arrancar).
    await refrescarTareas();
    iniciarAjustesTareas();
    await iniciarAjustesAvisos();
    // Y el encendido de cada módulo (gemela de CRM#1276, segunda parte).
    await refrescarModulos();
    iniciarModulos();
    if (process.env.EMAIL_SEQ_DISABLED !== '1') {
      try {
        startEmailSequenceScheduler();
        logger.info('Email sequence scheduler arrancado');
      } catch (err) {
        logger.error({ err }, 'Email sequence scheduler fallo al arrancar');
      }
    }
    if (process.env.DOC_ORPHAN_DISABLED !== '1') {
      try {
        startDocumentOrphanScheduler();
        logger.info('Document orphan scheduler arrancado');
      } catch (err) {
        logger.error({ err }, 'Document orphan scheduler fallo al arrancar');
      }
    }
    if (process.env.GOOGLE_ADS_TOKEN_DISABLED !== '1') {
      try {
        startGoogleAdsTokenScheduler();
        logger.info('Google Ads token scheduler arrancado');
      } catch (err) {
        logger.error({ err }, 'Google Ads token scheduler fallo al arrancar');
      }
    }
    if (process.env.META_SYNC_DISABLED !== '1') {
      try {
        startMetaAdsSyncScheduler();
        logger.info('Meta Ads sync scheduler arrancado');
      } catch (err) {
        logger.error({ err }, 'Meta Ads sync scheduler fallo al arrancar');
      }
    }
    // Sincronización de Google Analytics 4 y de Search Console (CRM-ISEIE#899). Apagadas
    // sin GA4_SYNC_ACTIVO=1 / GSC_SYNC_ACTIVO=1: el propio arranque lo mira.
    try {
      startGoogleAnalyticsSyncScheduler();
    } catch (err) {
      logger.error({ err }, 'Sincronización de Google Analytics fallo al arrancar');
    }
    try {
      startSearchConsoleSyncScheduler();
    } catch (err) {
      logger.error({ err }, 'Sincronización de Search Console fallo al arrancar');
    }
    // Renovación diaria de tokens de Meta e Instagram (#471). Apagada sin META_TOKENS_RENOVACION_ACTIVA=1.
    try {
      startMetaTokensScheduler();
    } catch (err) {
      logger.error({ err }, 'Renovación de tokens de Meta fallo al arrancar');
    }
    if (process.env.REMINDER_DISABLED !== '1') {
      try {
        startReminderScheduler();
        logger.info('Reminder scheduler arrancado');
      } catch (err) {
        logger.error({ err }, 'Reminder scheduler fallo al arrancar');
      }
    }
    if (process.env.WC_SYNC_DISABLED !== '1') {
      try {
        startWooCommerceSyncScheduler();
        logger.info('WooCommerce sync scheduler arrancado');
      } catch (err) {
        logger.error({ err }, 'WooCommerce sync scheduler fallo al arrancar');
      }
    }
    if (process.env.STRIPE_SYNC_DISABLED !== '1') {
      try {
        startStripePaymentsSyncScheduler();
        startTutorCommissionsScheduler();
        startVigilanteCatalogoScheduler();
        startLeadSinTocarScheduler();
        // Ventas a plazos: cerrar la suscripción de Stripe al completar el pago (#747).
        startSuscripcionesPlazosScheduler();
        startFeedbackDia7Scheduler();
        startFacturaAutomaticaScheduler();
        startDiplomaConfirmacionScheduler();
        startMatriculaMoodleScheduler();
        startNovedadesScheduler();
        startResumenDiarioScheduler();
        startPrioridadesCorreoScheduler();
        startReporteSemanalScheduler();
      } catch (err) {
        logger.error({ err }, 'Stripe sync scheduler fallo al arrancar');
      }
    }
    // Cobros de PayPal (#766): fuera del bloque de Stripe, con su propio
    // interruptor (PAYPAL_COBROS_ACTIVO=1); apagado, no arranca.
    try {
      startPaypalCobrosSyncScheduler();
    } catch (err) {
      logger.error({ err }, 'PayPal: el sondeo de cobros falló al arrancar');
    }
    // Monitask (#236): cada noche, solo con MONITASK_ACTIVO=1.
    try {
      startMonitaskSyncScheduler();
    // Control de horas (#1329): las capturas de meses pagados. Apagado de serie: HORAS_BORRADO_ACTIVO.
    startHorasBorradoScheduler();
    // Zadarma: un correo al día a quien diga la tarjeta cuando queda poco saldo.
    startZadarmaSaldoScheduler();
    startZadarmaAsignarScheduler();
    startStripeSinAsociarCorreo();
    } catch (err) {
      logger.error({ err }, 'Monitask: la sincronización nocturna falló al arrancar');
    }
    // Disputas de Stripe (#396, gemela de CRM#839): traerlas de cada cuenta y avisar
    // a los admins. Solo con STRIPE_DISPUTAS_ACTIVO=1; apagado, no arranca.
    try {
      startStripeDisputasScheduler();
    } catch (err) {
      logger.error({ err }, 'Disputas de Stripe: el sondeo falló al arrancar');
    }
    // Impago (#1028, gemela de CRM#1439): cada hora; cada campus decide en Finanzas › Impagos.
    try {
      startImpagoScheduler();
    startComprasMetaScheduler();
    } catch (err) {
      logger.error({ err }, 'Impago: la vuelta falló al arrancar');
    }
    // Seguridad del MCP (#237, desde #194 y #195): fuera del bloque de Stripe
    // a propósito, para que apagar la sincronización de Stripe no la apague.
    // Cada uno con su interruptor en el .env, como los demás trabajos.
    if (process.env.MCP_ROTACION_DISABLED !== '1') {
      try {
        startMcpRotacionScheduler();
      } catch (err) {
        logger.error({ err }, 'MCP: la rotación de URLs falló al arrancar');
      }
    }
    // Lo nuevo de la 2.6.0. Cada uno se apaga con su interruptor del .env, que
    // mira el propio trabajo: TUTORES_CAMPUS_DISABLED, CONSULTAS_CAMPUS_DISABLED,
    // CONSULTAS_ALUMNOS_DISABLED, CONSULTAS_RESUMEN_DISABLED, CONSULTAS_PLAZO_DISABLED,
    // CONSULTAS_CARGA_RECORDATORIO_DISABLED, CURSOS_PENDIENTES_DISABLED, MOODLE_AVISOS_DISABLED y
    // CERTIFEX_REVERSIONES_DISABLED (diplomas revertidos que el CRM no llegó a apuntar, #351).
    for (const [nombre, arrancar] of [
      ['tutores en los campus', startTutoresCampusScheduler],
      ['consultas de los campus', startConsultasCampusScheduler],
      ['alumnos de los campus', startConsultasAlumnosScheduler],
      ['resumen semanal de consultas', startConsultasResumenScheduler],
      // El resumen de los lunes al supervisor de tutores (#877). El correo, solo con su interruptor (Módulos y tareas programadas).
      ['resumen semanal al supervisor de tutores', startSupervisionResumenScheduler],
      // El seguimiento de WhatsApp de cada mañana (CRM-ISEIE#1186): WHATSAPP_SEGUIMIENTO_DISABLED.
      ['seguimiento de WhatsApp', startWhatsappSeguimientoScheduler],
      ['plazos de las consultas', startConsultasPlazoScheduler],
      ['carga de los tutores', startConsultasCargaScheduler],
      ['cursos pendientes', startCursosPendientesScheduler],
      ['avisos del Moodle', startMoodleAvisosScheduler],
      ['diplomas revertidos', startCertifexReversionesScheduler],
      // El repaso de los campus con el plugin: siempre programado, mira su módulo en cada vuelta (CRM#1276).
      ['repaso de los campus con el plugin', startMoodleSincronizacionScheduler],
    ]) {
      try {
        arrancar();
      } catch (err) {
        logger.error({ err }, `${nombre}: el trabajo falló al arrancar`);
      }
    }
    // Entregas sin corregir (#457): lee Moodle y escribe a tutoras y administración.
    // Apagado en producción hasta aprobarlo (PLUGIN_MOODLE_EN_PRODUCCION=1), como en el 360.
    try {
      startEntregasSinCorregirScheduler(); // mira su módulo en cada vuelta (CRM#1276)
    } catch (err) {
      logger.error({ err }, 'entregas sin corregir: el trabajo falló al arrancar');
    }
    // Links de pago (#407, gemela de CRM#680): desactivar en Stripe los que caducan sin
    // pagar. Solo con los links encendidos (LINKS_PAGO_EN_PRODUCCION); sin interruptor propio.
    // Siempre programadas: cada una mira su módulo en cada vuelta (gemela de CRM#1276).
    {
      try {
        startLinksPagoCaducidadScheduler();
      } catch (err) {
        logger.error({ err }, 'Links de pago: la caducidad falló al arrancar');
      }
      // Los links creados directamente en Stripe (gemela de CRM#1019): recogerlos y, si su aviso no llegó, su cobro.
      try {
        startLinksPagoExternosScheduler();
      } catch (err) {
        logger.error({ err }, 'Links de pago: los links de Stripe fallaron al arrancar');
      }
    }
    // Cobro automático de las cuotas (gemela de CRM 309): el reintento y el repaso del plan en Stripe.
    startCobroAutomaticoScheduler();
    // Seguimiento de los links sin pagar (gemela de CRM#984): aperturas, aviso a la gestora y recordatorios.
    startLinksPagoSeguimientoScheduler();
    if (process.env.MCP_VIGILANCIA_DISABLED !== '1') {
      try {
        startMcpVigilanciaScheduler();   // alertas de uso raro
      } catch (err) {
        logger.error({ err }, 'MCP: la vigilancia de alertas falló al arrancar');
      }
    }
    // Facturas de colaboradores (#202): el correo del mes y el recordatorio del día 5.
    {
      try {
        startFacturasColaboradorScheduler();
      } catch (err) {
        logger.error({ err }, 'Facturas de colaboradores: la tarea del mes falló al arrancar');
      }
      // Los avisos a la empresa: «Han llegado N facturas» y «Faltan por pagar» (Diego, 04/11).
      try {
        startFacturasColaboradorAvisosScheduler();
      } catch (err) {
        logger.error({ err }, 'Facturas de colaboradores: los avisos a la empresa fallaron al arrancar');
      }
    }
    // La copia diaria de la base, cifrada y por correo (11/11). Apagada de serie: COPIA_DIARIA_ACTIVA.
    try {
      startCopiaDiariaScheduler();
    } catch (err) {
      logger.error({ err }, 'Copia diaria de la base: falló al arrancar');
    }
    // La auditoría de facturación cada 2 horas (#765). Apagada de serie: FACTURACION_AUDITORIA_ACTIVA.
    try {
      startFacturacionAuditoriaScheduler();
    } catch (err) {
      logger.error({ err }, 'Auditoría de facturación: falló al arrancar');
    }
    // El informe del mes y las facturas a la gestoría (#772). Apagado de serie: INFORME_MENSUAL_ACTIVO.
    try {
      startInformeMensualScheduler();
    } catch (err) {
      logger.error({ err }, 'Informe mensual a la gestoría: falló al arrancar');
    }
    // Leer los buzones conectados cada media hora (#701). Sin buzones —ni en la base
    // ni en el .env— cada vuelta es una consulta vacía. Se apaga con CORREO_ENTRANTE_DISABLED=1.
    try {
      startCorreoEntranteScheduler();
    } catch (err) {
      logger.error({ err }, 'Correo entrante: la lectura de los buzones falló al arrancar');
    }
    // Correos del equipo bloqueados en Brevo (17/11). Apagada de serie: BREVO_BLOQUEADOS_ACTIVO.
    try {
      startBrevoBloqueadosScheduler();
    } catch (err) {
      logger.error({ err }, 'Correos bloqueados en Brevo: la vigilancia falló al arrancar');
    }
    // Apostillas (gemela de CRM#1130): fichas nuevas cada 10 minutos y el aviso de
    // atascadas, solo en la campana. Se apaga con APOSTILLAS_DESACTIVADAS=1.
    try {
      startApostillasScheduler();
    } catch (err) {
      logger.error({ err }, 'Apostillas: la tarea falló al arrancar');
    }
    // Los reintentos del webhook de transferencias (se apaga con WEBHOOKS_SALIENTES_DISABLED=1).
    try {
      startWebhooksSalientesScheduler();
    } catch (err) {
      logger.error({ err }, 'Webhook de transferencias: los reintentos fallaron al arrancar');
    }
    // Los reintentos de la asignación de leads (CRM#513; se apaga con ASIGNACION_DISABLED=1).
    try {
      startAsignacionScheduler();
    } catch (err) {
      logger.error({ err }, 'Asignación de leads: los reintentos fallaron al arrancar');
    }
    // Los reintentos de las automatizaciones (se apaga con AUTOMATIZACIONES_DISABLED=1).
    try {
      startAutomatizacionesScheduler();
    } catch (err) {
      logger.error({ err }, 'Automatizaciones: los reintentos fallaron al arrancar');
    }
    // La revisión diaria de los formularios (apagada: REVISION_FORMULARIOS_ACTIVA).
    try {
      startRevisionFormulariosJob();
    } catch (err) {
      logger.error({ err }, 'Revisión de formularios: falló al arrancar');
    }
    // Los adjuntos de WhatsApp que se quedaron a medias con el reinicio (como en MultiCRM).
    recuperarAdjuntosDeWhatsapp();
    // El correo de cada mañana del tablero (se apaga con TAREAS_DIARIO_DISABLED=1).
    {
      try {
        startTasksDailySummaryScheduler();
      } catch (err) {
        logger.error({ err }, 'Tareas: el correo de cada mañana falló al arrancar');
      }
      // El resumen de la tarde y los correos de cambio de estado (26/10/2026).
      try {
        startTareasResumenScheduler();
      } catch (err) {
        logger.error({ err }, 'Tareas: el resumen de la tarde falló al arrancar');
      }
    }
  });
}

export default app;
