/*
  Cómo se llama cada pantalla (como en el CRM del 360, 03/12/2026).

  Estaba dentro de App.jsx y solo lo usaba el título de la pestaña del
  navegador. Ahora también lo usa la cabecera de arriba (Topbar) para las
  pantallas sin `PageHeader`: una pantalla no puede llamarse de una forma en la
  pestaña y de otra encima del contenido.

  Al añadir una ruta, añadir aquí su nombre. Si falta, la cabecera no rompe:
  se queda sin título.
*/
export const ROUTE_TITLES = {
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
  '/meta-ads':                        'Meta Ads',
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
  '/horas':                           'Horas',
  '/equipo/actividad':                'Actividad del equipo',
  '/payroll':                         'Nóminas',
  '/matriculas':                      'Solicitud de admisión',
  '/conexion/mcp':                    'MCP',
  '/conexion/lectura-mensajes':          'Lectura de mensajes con IA',
  '/conexion/moodle':                 'Cursos y alumnos',
  '/mis-cursos/campus':               'Mi campus',
  '/consultas':                       'Consultas',
  '/moodle/subir':                    'Subir al campus',
  '/consultas/alumnos':               'Alumnos sin mensajes',
  '/consultas/carga':                 'Mi carga',
  '/consultas/tutores':               'Tutores de consultas',
  '/consultas/metricas':              'Métricas de consultas',
  '/consultas/avisos':                'Avisos del campus',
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
  '/accounting/impagos':              'Impagos y suspensiones',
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
  '/configuracion':                        'Ajustes',
  '/login':                           'Iniciar sesión',
  '/set-password':                    'Establecer contraseña',
};

/** El título de una ruta: la clave más larga que la contiene (/leads/12 → Prospectos). */
export function tituloDeRuta(pathname) {
  const clave = Object.keys(ROUTE_TITLES)
    .sort((a, b) => b.length - a.length)
    .find((k) => pathname === k || pathname.startsWith(k + '/'));
  return clave ? ROUTE_TITLES[clave] : null;
}
