// ============================================================
// BETA 1.0.0 — Allowlist de rutas operativas en CRM-ISEIE
// ============================================================
// Las secciones del sidebar que NO estan aqui se renderizan
// como "Proximamente" (atenuadas, no clicables) cuando VITE_BETA_MODE=true.
//
// Para mover un item de "Proximamente" a operativo, agregalo a BETA_ROUTES.
// ============================================================

// La versión que enseña el CRM vive en `version.ts` (sale de Novedades).

export const BETA_MODE: boolean = String(import.meta.env.VITE_BETA_MODE || '').toLowerCase() === 'true';

// Prefijos `to=` activos en la beta de ISEIE.
export const BETA_ROUTES: readonly string[] = [
  '/',                              // Dashboard
  '/dashboard',                     // Dashboard
  '/leads',                         // Prospectos (incluye /leads/revision-duplicados)
  '/clients',                       // Clientes
  '/matriculas',                    // Matriculas
  '/conexion',                      // Conexión: MCP de Claude y Conectores (como MultiCRM)
  '/ventas',                         // Ventas (registro venta historica + listado conversiones)
  '/links-pago',                     // Links de pago de Stripe (v2.8.0; Diego, 19/11: «actívalo»)
  '/accounting',                    // Finanzas: dashboard, income, conversions, receivable, payable, integrations
  '/expenses',                      // Egresos
  '/commissions',                   // Comisiones
  '/payroll',                       // Nóminas
  '/meta-ads',                      // Integracion Meta Ads (metricas campanas)
  '/google-analytics',              // Google Analytics 4: visitas → prospectos → ventas (CRM-ISEIE#899)
  '/trafico-organico',              // Search Console: búsquedas, páginas e indexación (CRM-ISEIE#899)
  '/informes',                       // Analisis › Reportes (overview + descargables prospectos/ventas)
  '/products',                      // Productos (incluye /products/tree)
  '/woocommerce',                   // Importacion WordPress/WC
  '/configuracion/categorias-arbol',// Categorias
  '/forms',                         // Captacion (forms + make + webhooks)
  '/make-webhooks',                 // Captacion Make
  '/webhooks',                      // Webhooks entrantes
  '/captacion/whatsapp',            // Widget WhatsApp rotativo
  '/whatsapp',                      // WhatsApp: cola, plantillas y el panel del equipo
  '/tutores',                       // Tutores: alta, colaboraciones y comisiones
  '/mis-cursos',                    // La pantalla del propio tutor
  '/moodle',                        // Moodle › Conexión del campus (apartado Moodle, Diego 25/11)
  '/consultas',                     // Consultas de alumnos (#187–#190): bandeja, carga, tutores y métricas (2.6.0)
  '/moodle/subir',                  // Subir al campus: las redactoras suben a los módulos de Moodle (11/12)
  '/secuencias-email',               // Email
  '/email-templates',
  '/documentos',                    // Documentos PDF
  '/solicitudes-cambio',            // RFC — Solicitud de Cambio (todos los roles)
  '/notificaciones',
  '/preferencias',
  '/perfil',
  '/configuracion',
  '/status',
  '/set-password',
  '/manual',
  '/soporte',
  '/incidencias',                   // Incidencias, al lado de Soporte (gemela de CRM#612)
  '/activity',                      // Gestores: actividad
  '/novedades',                     // Lo nuevo de cada versión (2.0.0), con su aviso y su correo
  '/mensajes',                      // Sistema › Mensajes, el chat del equipo (paridad, 2.2.0)
  '/registro',                      // Sistema › Registro (paridad, 2.2.0)
  '/correos',                       // Configuración › Correos: la Bandeja de los buzones (#701)
  '/tareas',                        // Equipo de Desarrollo: el tablero (#210), aprobado en la 2.2.0
  '/mi-factura',                    // «Mi factura» del colaborador (#202), aprobada en la 2.2.0
];

export function isBetaAllowed(to?: string): boolean {
  if (!BETA_MODE) return true;
  if (!to) return false;
  if (to === '/') return true;
  return BETA_ROUTES.some((p) => p !== '/' && (to === p || to.startsWith(p + '/')));
}
