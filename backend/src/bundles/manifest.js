// ============================================================
// Bundles manifest — define que modulos backend pertenecen a cada bundle.
// El loader de app.js consulta installation_bundles.active_bundles
// y solo registra modulos cuyos bundles esten activos.
//
// NOTA CRM-ISEIE: en v1 montamos modulos directamente desde app.js sin
// gating por bundles. Este manifest queda disponible para cuando se active
// la logica de bundles (controlador /api/installation lo consume para
// devolver `availableBundles` y `activeModules`).
// ============================================================

export const BUNDLES = {
  core: {
    label: 'Core (obligatorio)',
    description: 'Auth, users, projects. Siempre activo.',
    modules: ['auth', 'users', 'projects', 'credentials', 'field-definitions', 'project-channels', 'permissions', 'connectors', 'webhooks-salientes', 'asignacion', 'messages', 'notifications', 'registro', 'correos', 'novedades', 'mcp', 'certifex', 'tasks', 'soporte', 'incidencias', 'moodle', 'diploma-confirmacion', 'tareas-programadas', 'avisos-sistema'],
    requires: [],
  },
  leads: {
    label: 'Leads / Captacion',
    description: 'Pipeline + audiencias + forms + webhooks',
    modules: ['leads', 'actividad', 'proceso', 'feedback', 'convocatorias', 'forms', 'webhook-tokens', 'audiences', 'make', 'meta-ads', 'compras-meta', 'google-analytics', 'search-console', 'widget', 'whatsapp', 'whatsapp-app', 'zadarma'],
    modules: ['leads', 'actividad', 'proceso', 'feedback', 'convocatorias', 'forms', 'webhook-tokens', 'audiences', 'make', 'meta-ads', 'campanas-control', 'google-analytics', 'search-console', 'widget', 'whatsapp', 'whatsapp-app', 'zadarma'],
    modules: ['leads', 'actividad', 'proceso', 'feedback', 'convocatorias', 'forms', 'revision-formularios', 'webhook-tokens', 'audiences', 'make', 'meta-ads', 'google-analytics', 'search-console', 'widget', 'whatsapp', 'whatsapp-app', 'zadarma'],
    requires: ['core'],
  },
  comercial: {
    label: 'Comercial / Ventas',
    description: 'Productos + conversiones + comisiones + tutores + matrículas + dossiers',
    modules: ['products', 'product-categories', 'cursos-pendientes', 'conversions', 'sales', 'commissions', 'tutores', 'consultas', 'matriculas', 'apostillas', 'dossiers', 'documents'],
    requires: ['core'],
  },
  accounting: {
    label: 'Contabilidad',
    description: 'Ingresos + egresos + cuentas por cobrar/pagar + integraciones (Stripe/Brevo)',
    modules: ['accounting', 'expenses', 'accounts-payable', 'integrations', 'stripe-payments', 'invoices', 'facturacion-auditoria', 'facturacion-ajustes', 'conciliacion', 'facturas-colaborador', 'cobros-externos', 'factura-automatica', 'monitask', 'horas', 'links-pago', 'impagos'],
    requires: ['core'],
  },
  payroll: {
    label: 'Nominas',
    description: 'Planes, horas, periodos, ajustes',
    modules: ['payroll'],
    requires: ['core'],
  },
  ia: {
    label: 'IA & Insights',
    description: 'Stripe IA dashboard + Reportes IA + Chat IA',
    modules: ['ia-monitor', 'reports-ia', 'ia-analisis', 'claude-chat'],
    requires: ['core'],
  },
  marketing: {
    label: 'Marketing avanzado',
    description: 'Meta Ads, Google Ads, GSC organico, email seguimiento',
    modules: ['email-sequences', 'email-templates', 'automatizaciones'],  // meta-ads, google-ads, gsc pendientes implementar
    requires: ['core', 'leads'],
  },
  ecommerce: {
    label: 'E-commerce',
    description: 'WooCommerce sync',
    modules: ['woocommerce'],
    requires: ['core', 'comercial'],
  },
  reports: {
    label: 'Reportes basicos',
    description: 'Dashboards y reportes consolidados',
    modules: ['reports', 'informe-mensual'],
    requires: ['core'],
  },
};

export function resolveActiveModules(activeBundles = []) {
  const set = new Set();
  for (const b of activeBundles) {
    const bundle = BUNDLES[b];
    if (!bundle) continue;
    for (const m of bundle.modules) set.add(m);
  }
  return set;
}

export function listAllBundles() {
  return Object.entries(BUNDLES).map(([key, v]) => ({ key, ...v }));
}
