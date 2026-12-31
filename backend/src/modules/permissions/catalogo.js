/**
 * EL CATÁLOGO DE PERMISOS (#423). La única lista.
 *
 * Diego, 21/10: «cada acción con su permiso, roles como Shopify». Aquí está
 * cada pantalla del CRM con lo que se puede hacer en ella, agrupado como el
 * menú. Un permiso nuevo se registra AQUÍ —clave, nombre, una frase y qué roles
 * lo traen— y sale solo en Configuración › Roles, en la ficha de cada persona y
 * en el mapa de /auth/me. `permissions.defaults.js` ya no es una tabla a mano:
 * se calcula de esto.
 *
 * Cada acción:
 *   accion       la segunda mitad de la clave (`leads.view` → `view`)
 *   nombre       lo que se lee en la casilla
 *   descripcion  una frase: qué deja hacer
 *   roles        los roles fijos que la traen de serie (superadmin, siempre)
 *   requiere     otras claves sin las que no tiene sentido; ver/crear/editar…
 *                de un recurso ya piden su `view` sin decirlo (`dependencias`)
 *   nunca        roles a los que NO se les puede dar, ni con excepción (si TODOS
 *                sus roles están en la lista)
 *   nuncaPrincipal  ni con excepción, si su rol PRINCIPAL es uno de estos,
 *                aunque tenga otros de más: lo que antes miraba solo el rol
 *                principal (WhatsApp, MCP) y no puede cambiar con #423
 *   soloPrincipal de serie la trae solo el rol PRINCIPAL; los roles de más no
 *                la suman (WhatsApp y MCP lo miraban así antes de #423)
 *   propia       solo sobre lo suyo (sus cursos, su correo, su factura): no da
 *                poder sobre nada de otros. Quien da un rol no necesita
 *                tenerla (un admin da de alta a un tutor, o a una gestora
 *                aunque su propio WhatsApp esté apagado)
 *   soloPantalla esconde o enseña algo en la pantalla y ninguna ruta lo pide
 *                (exportar lo que ya se ve, por ejemplo)
 *   independiente no pide el `view` de su recurso: es otra pantalla (cuentas por
 *                cobrar no es «editar» el dashboard de finanzas)
 *
 * Y cada recurso puede llevar `nota`: lo que decide el acceso a esa pantalla y
 * no es una casilla (en el tablero, quien cierra una tarea con supervisor). La
 * ficha de cada persona la enseña junto a sus permisos (#694).
 *
 * Los valores de `roles` no se han inventado: son quién entra HOY a las rutas
 * de cada clave (`inventario/asignacion.js`), y la prueba
 * `catalogoPermisos.test.js` lo comprueba rol por rol.
 */

// El tutor NO va en TODOS (Diego, 03/11, #591): solo ve lo suyo. Lo que de verdad usa
// lleva 'tutor' a mano: sus cursos y comisiones, sus consultas, cambiar su correo, las
// novedades y los mensajes. Lo demás de TODOS no le funcionaba igualmente: el servidor
// le cierra todo lo que no está en `RUTAS_DEL_TUTOR` (shared/utils/roles.js), pero el
// catálogo se lo daba y el frontal se lo creía.
const TODOS = ['admin', 'gestor', 'soporte', 'project_manager'];
const TODOS_Y_TUTOR = [...TODOS, 'tutor'];
const ADMIN = ['admin'];
const ADMIN_SOPORTE = ['admin', 'soporte'];
const SOPORTE = ['soporte'];
const COMERCIAL = ['admin', 'gestor', 'soporte'];
const NADIE = [];
// Diego, 04/11: «el project manager ve todo». Cada acción de VER, y solo de ver,
// la trae también el project manager. Su ALCANCE no cambia: sus campus (ámbito.js),
// y donde la pantalla recorta a una gestora a lo suyo, a él también.
const PM = 'project_manager';
const yPM = (roles) => [...roles, PM];

const a = (accion, nombre, descripcion, roles, extra = {}) => ({ accion, nombre, descripcion, roles, ...extra });

export const ROLES_FIJOS = [
  { clave: 'superadmin', nombre: 'Superadmin', descripcion: 'Todo, siempre. El único que cambia los roles fijos y lo que vale para todas las empresas.' },
  { clave: 'admin', nombre: 'Admin', descripcion: 'Lleva sus campus: prospectos, ventas, finanzas y su equipo.' },
  { clave: 'gestor', nombre: 'Gestora', descripcion: 'Atiende prospectos y registra ventas, solo los suyos.' },
  // CRM#1105 / ISEIE#761 (Diego, 24/11/2026): «maneja un equipo de personas y ve eso y lo suyo».
  { clave: 'lider_equipo', nombre: 'Líder de equipo', descripcion: 'Una gestora que además lleva un equipo comercial: lo suyo y lo de sus gestoras (prospectos, ventas, cola, ranking y su WhatsApp). Nada de administración.' },
  { clave: 'soporte', nombre: 'Soporte', descripcion: 'Soporte técnico: ve todos los campus y la configuración del sistema.' },
  { clave: 'project_manager', nombre: 'Project manager', descripcion: 'Lleva las solicitudes de cambio y ve todas las pantallas de sus campus, sin tocarlas; en lo demás, como una gestora.' },
  { clave: 'tutor', nombre: 'Tutor', descripcion: 'Da clase: sus cursos, sus comisiones y su perfil.' },
  { clave: 'colaborador', nombre: 'Colaborador', descripcion: 'Externo: su tablero de tareas y su factura del mes. Nada más.' },
  // CRM#708: los «Tutores-redactores», que hacen los cursos y responden en Moodle.
  { clave: 'tutor_redactor', nombre: 'Tutor redactor', descripcion: 'Hace los cursos y responde en Moodle: su tablero de tareas, su factura del mes, sus consultas de alumnos y sus cursos. Nada de prospectos, ventas ni finanzas.' },
];

export const SECCIONES = [
  {
    clave: 'principal', nombre: 'Principal',
    recursos: [
      {
        clave: 'leads', nombre: 'Prospectos', acciones: [
          a('view', 'Ver prospectos', 'Abrir la lista y la ficha de los prospectos (una gestora, solo los suyos).', TODOS),
          a('create', 'Crear prospectos', 'Dar de alta prospectos, uno a uno o en bloque.', TODOS),
          a('edit', 'Editar prospectos', 'Cambiar datos y estado, apuntar llamadas y recordatorios, fusionar fichas.', TODOS),
          a('delete', 'Borrar prospectos', 'Borrar un prospecto suyo por prueba, spam o duplicado.', ADMIN_SOPORTE),
          a('delete_cualquiera', 'Borrar cualquier prospecto', 'Borrar por cualquier motivo, aunque no sea suyo o tenga ventas.', ADMIN_SOPORTE, { requiere: ['leads.delete'] }),
          a('restaurar', 'Recuperar prospectos borrados', 'Devolver a la lista un prospecto borrado.', SOPORTE),
          a('assign', 'Asignar prospectos', 'Cambiar la gestora de un prospecto y repartir los que no tienen.', ADMIN_SOPORTE),
          a('duplicados', 'Revisar duplicados', 'Ver la cola de posibles duplicados y decidir qué se hace con cada uno.', ADMIN_SOPORTE),
          a('reportar_spam', 'Marcar como spam', 'Avisar de que un prospecto es spam.', ADMIN_SOPORTE),
          // ISEIE (#230): la lista y el contador de avisos los veía también el admin; resolverlos,
          // solo soporte y el superadmin (antes, roleGuard de admin y de superadmin).
          a('spam', 'Ver avisos de spam', 'La lista de avisos de spam y cuántos hay.', yPM(ADMIN_SOPORTE)),
          a('spam_resolver', 'Resolver avisos de spam', 'Dar por bueno o descartar un aviso de spam.', SOPORTE, { requiere: ['leads.spam'] }),
          a('enviar_correo', 'Escribir a un prospecto', 'Mandar un correo desde la ficha.', TODOS),
          a('exportar_wasapi', 'Exportar para Wasapi', 'Descargar la lista de prospectos con el formato de Wasapi.', TODOS),
          a('export', 'Exportar la lista', 'Descargar en CSV los prospectos que se ven en pantalla.', ADMIN, { soloPantalla: true }),
        ],
      },
      {
        clave: 'proceso', nombre: 'Proceso comercial', acciones: [
          a('view', 'Ver la cola y el seguimiento', 'La cola del día, el seguimiento de fin de mes y los pasos de cada prospecto.', TODOS),
          a('trabajar', 'Trabajar la cola', 'Marcar pasos hechos y añadir seguimientos a un prospecto.', TODOS),
          a('configurar_pasos', 'Configurar los pasos', 'Crear, ordenar, editar y quitar los pasos del proceso.', ADMIN_SOPORTE),
          a('replanificar', 'Replanificar un prospecto', 'Volver a calcular los pasos de un prospecto desde hoy.', ADMIN_SOPORTE),
        ],
      },
      {
        clave: 'convocatorias', nombre: 'Convocatorias', acciones: [
          a('view', 'Ver convocatorias', 'Las convocatorias, su embudo y a quién se le han ofrecido.', TODOS),
          a('ofrecer', 'Ofrecer plaza', 'Ofrecer una convocatoria a un prospecto y apuntar su respuesta.', TODOS),
          a('create', 'Crear convocatorias', 'Abrir una convocatoria nueva.', ADMIN_SOPORTE),
          a('edit', 'Editar convocatorias', 'Cambiar fechas, plazas y datos de una convocatoria.', ADMIN_SOPORTE),
        ],
      },
      {
        clave: 'whatsapp', nombre: 'WhatsApp', acciones: [
          // Antes, usar, supervisar y las plantillas compartidas los decidía el rol PRINCIPAL
          // (chat.controller.js · usuarioObjetivo, el banco): un rol de más no sumaba, y un tutor o un
          // project manager con otro rol de más seguía sin WhatsApp (QA de Diego, punto 6).
          a('usar', 'Usar su WhatsApp', 'Enlazar su número y atender sus chats desde el CRM.', COMERCIAL,
            { nunca: ['tutor', 'colaborador', 'tutor_redactor'], nuncaPrincipal: ['tutor', 'colaborador', 'tutor_redactor', 'project_manager'], soloPrincipal: true, propia: true }),
          a('supervisar', 'Supervisar el WhatsApp de otros', 'Abrir la sesión de otra persona de sus campus y el banco de mensajes de todas.', ADMIN, { nunca: ['tutor', 'colaborador', 'tutor_redactor'], soloPrincipal: true }),
          // Diego, 04/11 («el project manager ve todo»): el banco, en solo lectura y de las líneas de
          // sus campus, sin entrar en la sesión de nadie (eso es supervisar, que también deja escribir).
          a('banco', 'Ver el banco de mensajes', 'Buscar en el respaldo de los mensajes de WhatsApp de las personas de sus campus. Solo lectura.', [PM],
            { nunca: ['tutor', 'colaborador', 'tutor_redactor'], nuncaPrincipal: ['tutor', 'colaborador', 'tutor_redactor'], soloPrincipal: true }),
          a('cola', 'Ver la cola de WhatsApp', 'Los prospectos que esperan respuesta por WhatsApp.', TODOS),
          a('plantillas', 'Sus plantillas', 'Crear y usar sus propias plantillas de mensaje.', TODOS, { propia: true }),
          a('plantillas_compartidas', 'Plantillas compartidas', 'Crear y cambiar las plantillas de todo el equipo, y las de otras personas.', ADMIN_SOPORTE, { requiere: ['whatsapp.plantillas'], soloPrincipal: true }),
          a('forma_avisos', 'Forma de los avisos', 'Ver y reiniciar cómo llegan los avisos de WhatsApp (diagnóstico).', SOPORTE),
          // CRM#1572 (fase 2): la cuenta con la que se conecta la tarea programada de Claude Code.
          // Ningún rol la trae: se da a mano. Sin ella, el MCP sigue siendo de solo lectura.
          a('evaluar_ia', 'Evaluar los chats con IA', 'Desde Claude conectado por MCP: leer los chats de la lista de seguimiento de WhatsApp de sus campus y guardar en qué punto se quedó cada uno, la objeción pendiente y un mensaje propuesto. No envía nada.', NADIE,
            { nunca: ['tutor', 'colaborador', 'tutor_redactor'], requiere: ['mcp.usar'] }),
        ],
      },
      {
        // Zadarma (gemela de CRM#137): la centralita. Llamar es sobre lo suyo (el servicio recorta a
        // sus prospectos con la sesión, como la ficha); la extensión de cada una la pone un admin en
        // Integraciones (`integrations.edit`) y el reporte va con Reportes (`reports.mis_informes`).
        clave: 'zadarma', nombre: 'Llamadas (Zadarma)', acciones: [
          a('llamar', 'Llamar con Zadarma', 'Llamar a sus prospectos por la centralita, con su extensión; la llamada se apunta sola al colgar.', TODOS,
            { nunca: ['tutor', 'colaborador', 'tutor_redactor'] }),
        ],
      },
      {
        clave: 'ventas', nombre: 'Ventas', acciones: [
          a('view', 'Ver sus ventas', 'Sus cifras: por cliente, por producto, facturado y su evolución.', TODOS),
          a('registrar', 'Registrar una venta', 'Apuntar una venta nueva desde Ventas.', COMERCIAL),
          a('view_equipo', 'Ver las ventas del equipo', 'Las ventas por asesora y la tabla de todo el equipo (el resumen de arriba lo ve cada uno con lo suyo).', yPM(ADMIN_SOPORTE), { requiere: ['ventas.view'] }),
          // Solo admin y gestora (IDOR de las metas): antes la ruta no pedía rol y un tutor, soporte o project
          // manager podía fijar o borrar la meta de cualquiera. Cambio pendiente de aprobar: `metas-sin-soporte-ni-pm`.
          a('metas', 'Metas de venta', 'Poner y quitar metas (una gestora, solo la suya; un admin, la de su gente).', ['admin', 'gestor'], { nunca: ['tutor', 'soporte', 'project_manager', 'colaborador'] }),
        ],
      },
    ],
  },
  {
    clave: 'tareas', nombre: 'Tareas',
    recursos: [
      {
        clave: 'tasks', nombre: 'Tablero de tareas',
        // Diego, 11/11/2026 (#694): no es una casilla, y la ficha lo explica.
        nota: 'Quién cierra una tarea no es una casilla: lo decide la propia tarea. Sin supervisor, la cierra quien la lleva; con supervisor, solo su supervisor (ni quien la lleva ni el superadmin), tenga o no estos permisos. «Devolver tareas» es otra cosa: devolver a «En curso», con un comentario, las ya hechas o en revisión.',
        acciones: [
          // El tutor, el suyo (Diego, 04/11): sus tareas y las de su equipo de TUTORES. Lo
          // de desarrollo no lo ve: no es de ese equipo (tasks.equipos.model.js).
          // El tutor redactor (CRM#708), como un colaborador: ver, crearse y mover las suyas.
          a('view_own', 'Ver su tablero', 'Entrar al tablero y ver las tareas que tiene asignadas.', ['admin', 'colaborador', 'tutor', 'tutor_redactor']),
          a('view_all', 'Ver todo el equipo', 'El tablero de cualquiera, «Todo el equipo» y las métricas.', ADMIN),
          a('create', 'Crear tareas', 'Crearse tareas.', ['admin', 'colaborador', 'tutor_redactor'], { requiere: ['tasks.view_own'] }),
          a('assign', 'Asignar tareas', 'Asignar o reasignar tareas a otras personas.', ADMIN, { requiere: ['tasks.view_own'] }),
          // El tutor, para mover las suyas (04/11): mover y comentar siguen siendo solo de quien la lleva o la supervisa.
          a('edit', 'Editar tareas', 'Cambiar, mover y completar las tareas que puede ver.', ['admin', 'colaborador', 'tutor', 'tutor_redactor'], { requiere: ['tasks.view_own'] }),
          a('delete', 'Archivar tareas', 'Archivar cualquier tarea y borrar comentarios ajenos.', ADMIN, { requiere: ['tasks.view_own'] }),
          // CRM-ISEIE#419: cada uno cierra lo suyo (y la que tiene supervisor, su supervisor: 11/11/2026); esta clave es la del admin para devolverla.
          a('close', 'Devolver tareas', 'Devolver a «En curso», con un comentario, las tareas hechas o en revisión que puede ver.', ADMIN, { requiere: ['tasks.view_own'] }),
          a('manage', 'Configurar el tablero', 'Columnas, áreas y proyectos del tablero.', ADMIN, { requiere: ['tasks.view_own'] }),
          // Diego, 26/10/2026: «Admin y superadmin pueden crear, renombrar y archivar
          // equipos y gestionar sus miembros y encargados».
          a('manage_teams', 'Gestionar equipos', 'Crear, renombrar y archivar equipos del tablero, sus cargos y quién está en cada uno.', ADMIN, { requiere: ['tasks.view_own'] }),
          // CRM-ISEIE#435 (Diego, 11/11/2026): el tablero, al día con las issues de GitHub. Solo el superadmin.
          a('github', 'Conectar con GitHub', 'El repositorio, el equipo, el supervisor, los secretos y quién es quién en GitHub.', NADIE, { requiere: ['tasks.view_own'] }),
        ],
      },
    ],
  },
  {
    clave: 'captacion', nombre: 'Captación',
    recursos: [
      {
        clave: 'email_sequences', nombre: 'Email de seguimiento', acciones: [
          a('view', 'Ver secuencias', 'Las secuencias de correo y sus envíos.', TODOS),
          a('create', 'Crear secuencias', 'Montar una secuencia nueva.', ADMIN_SOPORTE),
          a('edit', 'Editar secuencias', 'Cambiar los correos y los tiempos de una secuencia.', ADMIN_SOPORTE),
          a('delete', 'Borrar secuencias', 'Quitar una secuencia.', ADMIN_SOPORTE),
          a('lanzar', 'Lanzar y parar secuencias', 'Poner a un prospecto en una secuencia o sacarlo.', COMERCIAL),
        ],
      },
      {
        clave: 'automatizaciones', nombre: 'Respuesta automática', acciones: [
          a('view', 'Ver la respuesta automática', 'Las reglas que contestan solas a un prospecto nuevo, su historial y la prueba en seco.', ADMIN),
          a('edit', 'Cambiar la respuesta automática', 'Crear, cambiar, encender y apagar reglas, y reintentar un envío fallido.', ADMIN),
        ],
      },
      {
        clave: 'email_templates', nombre: 'Plantillas de correo', acciones: [
          a('view', 'Ver plantillas', 'Las plantillas de correo y su vista previa.', TODOS),
          a('create', 'Crear plantillas', 'Una plantilla nueva.', ADMIN_SOPORTE),
          a('edit', 'Editar plantillas', 'Cambiar el texto de una plantilla.', ADMIN_SOPORTE),
          a('delete', 'Borrar plantillas', 'Quitar una plantilla.', ADMIN_SOPORTE),
        ],
      },
      {
        clave: 'forms', nombre: 'Formularios', acciones: [
          a('view', 'Ver formularios', 'Los formularios de la web y lo que han recibido.', TODOS),
          a('create', 'Crear formularios', 'Conectar un formulario nuevo.', ADMIN_SOPORTE),
          a('edit', 'Editar formularios', 'Cambiar un formulario y ponerlo a escuchar.', ADMIN_SOPORTE),
          a('delete', 'Borrar formularios', 'Quitar un formulario.', ADMIN_SOPORTE),
        ],
      },
      {
        clave: 'make', nombre: 'Make', acciones: [
          a('view', 'Ver escenarios de Make', 'Las entradas de Make y lo que han entregado.', yPM(ADMIN_SOPORTE)),
          a('create', 'Crear entradas de Make', 'Una entrada nueva.', ADMIN_SOPORTE),
          a('edit', 'Editar entradas de Make', 'Cambiarla o renovar su secreto.', ADMIN_SOPORTE),
          a('delete', 'Borrar entradas de Make', 'Quitar una entrada.', ADMIN_SOPORTE),
        ],
      },
      {
        clave: 'webhooks', nombre: 'Webhooks de entrada', acciones: [
          a('view', 'Ver webhooks', 'Los webhooks que reciben prospectos y su estado (de sus campus).', yPM(ADMIN)),
          a('create', 'Crear webhooks', 'Un webhook nuevo.', ADMIN),
          a('edit', 'Editar webhooks', 'Cambiarlo o ponerlo a escuchar.', ADMIN),
          a('delete', 'Borrar webhooks', 'Quitar un webhook.', ADMIN),
        ],
      },
      {
        clave: 'widget', nombre: 'Widget web', acciones: [
          a('view', 'Ver el widget', 'La configuración del botón de WhatsApp de la web.', TODOS),
          a('edit', 'Configurar el widget', 'Cambiar el botón y los teléfonos que salen en él.', TODOS),
        ],
      },
    ],
  },
  {
    clave: 'publicidad', nombre: 'Publicidad',
    recursos: [
      {
        clave: 'meta_ads', nombre: 'Meta Ads', acciones: [
          a('view', 'Ver Meta Ads', 'Cuentas, campañas, anuncios y su rendimiento.', yPM(ADMIN_SOPORTE)),
          a('edit', 'Conectar y sincronizar Meta Ads', 'Conectar cuentas, sincronizarlas y asociar campañas a productos.', ADMIN_SOPORTE),
        ],
      },
      {
        // Lo único del CRM que escribe en Meta Ads: gasto de verdad. De serie, solo el
        // superadmin; se da a quien toque desde Roles.
        clave: 'campanas_control', nombre: 'Pausar y activar campañas', acciones: [
          a('cambiar', 'Pausar y activar campañas', 'Desde Meta Ads, pausar o activar una campaña de verdad en la plataforma. Solo donde esté encendido en el campus; queda apuntado quién y cuándo.', NADIE),
          a('ajustes', 'Encender el control de campañas', 'Por campus, permitir (o no) que desde el CRM se pausen y activen campañas.', NADIE, { requiere: ['campanas_control.cambiar'] }),
        ],
      },
      {
        // CRM-ISEIE#899 (gemela de CRM#55): lo que pasa antes del lead (visitas, canales, páginas de curso).
        clave: 'google_analytics', nombre: 'Google Analytics', acciones: [
          a('view', 'Ver Google Analytics', 'Visitas por canal y por página de curso, y cuántas acaban en prospecto y en venta.', yPM(ADMIN_SOPORTE)),
          a('edit', 'Sincronizar Google Analytics', 'Traer ya los datos de GA4 de un campus.', ADMIN_SOPORTE),
        ],
      },
      {
        // Manda datos de compradores (con hash) fuera del CRM y guarda un token: de serie, solo el superadmin.
        clave: 'compras_meta', nombre: 'Enviar las compras a Meta', acciones: [
          a('gestionar', 'Enviar las compras a Meta', 'Por campus, conectar el píxel, encender o apagar el envío de las compras cobradas, ver qué ha salido y reenviar las fallidas.', NADIE),
        ],
      },
      {
        // CRM-ISEIE#899 (gemela de CRM#36): lo que pasa en Google antes de la visita (búsquedas, posiciones, indexación).
        clave: 'search_console', nombre: 'Search Console', acciones: [
          a('view', 'Ver Tráfico orgánico', 'Clics, impresiones, posición, búsquedas y páginas de Google, y qué páginas de formación no están indexadas.', yPM(ADMIN_SOPORTE)),
          a('edit', 'Sincronizar Search Console', 'Traer ya los datos de Search Console de un campus.', ADMIN_SOPORTE),
        ],
      },
    ],
  },
  {
    clave: 'catalogo', nombre: 'Catálogo',
    recursos: [
      {
        clave: 'products', nombre: 'Productos', acciones: [
          a('view', 'Ver productos', 'El catálogo, sus categorías y sus módulos.', TODOS),
          a('create', 'Crear productos', 'Un producto nuevo.', ADMIN_SOPORTE),
          a('edit', 'Editar productos', 'Datos, imagen y módulos de un producto.', ADMIN_SOPORTE),
          a('delete', 'Borrar productos', 'Quitar un producto.', ADMIN_SOPORTE),
          a('categorias', 'Árbol de categorías', 'Crear, mover y quitar categorías.', ADMIN_SOPORTE),
          a('export', 'Exportar el catálogo', 'Descargar el catálogo.', TODOS),
          // CRM-ISEIE#767 (gemela de CRM#1113): en Productos › Formaciones, los alumnos de cada formación
          // (activos, terminados y cómo van de pagos). Son ventas y cobros: con el alcance de Ventas (la gestora, lo suyo).
          a('alumnos', 'Ver los alumnos de cada formación', 'Cuántos alumnos activos tiene cada formación, hasta cuándo y cómo van de pagos (una gestora, los suyos).', TODOS, { requiere: ['conversions.view'] }),
          // CRM-ISEIE#876 (gemela de CRM#1258): en Productos › Formaciones, el aviso de las formaciones con
          // los módulos fuera de 1…n (guardadas antes de CRM#1215) y «Ordenar 1…n». Solo en sus campus.
          a('ordenar_modulos', 'Ordenar 1…n los módulos', 'Ver las formaciones de sus campus con el orden de los módulos fuera de sitio y renumerarlas 1…n, sin cambiar qué módulo va antes de cuál.', ADMIN_SOPORTE, { requiere: ['products.edit'] }),
        ],
      },
      {
        clave: 'dossiers', nombre: 'Dossieres', acciones: [
          a('view', 'Ver dossieres', 'Abrir el dossier de un producto y su historial.', TODOS),
          a('upload', 'Subir dossieres', 'Subir una versión nueva del dossier.', ADMIN_SOPORTE),
        ],
      },
      {
        clave: 'woocommerce', nombre: 'WooCommerce', acciones: [
          a('view', 'Ver WooCommerce', 'La conexión, el mapeo y las importaciones.', yPM(ADMIN_SOPORTE)),
          a('edit', 'Configurar WooCommerce', 'Credenciales y mapeo de campos.', ADMIN_SOPORTE),
          a('sync', 'Importar de WooCommerce', 'Lanzar una importación de productos.', ADMIN_SOPORTE),
          a('pedidos', 'Pedidos de WooCommerce', 'Ver los pedidos de sus campus, traerlos a mano, encender su sincronización y generar el secreto del aviso (#14).', ADMIN),
        ],
      },
    ],
  },
  {
    clave: 'tutores', nombre: 'Tutores',
    recursos: [
      {
        clave: 'tutores', nombre: 'Tutores', acciones: [
          a('mis_cursos', 'Sus cursos y comisiones', 'El tutor ve sus colaboraciones, sus cursos y sus comisiones.', ['tutor', 'tutor_redactor'], { propia: true }),
          // «Mi campus» de administración (Diego, 25/11, gemela de CRM): todo el Moodle de sus
          // campus, con el token del campus, aunque no tenga cuenta enlazada. Solo lee;
          // corregir y responder siguen siendo de la profesora del curso.
          a('campus_administracion', 'Mi campus de administración', 'Ver en «Mi campus» todos los cursos del Moodle de sus campus: consultas por responder, entregas por corregir y alumnos con su % hecho. Solo lectura; se abre en Moodle.', ADMIN),
          // Supervisor de tutores (la dirección, 26/11/2026, para ISEIE): un tutor que ve lo que hacen
          // los demás tutores de sus campus. Solo lee. De serie, nadie (el superadmin, siempre):
          // se le da a la persona como excepción o con un rol a medida (tutor.supervision.js).
          a('supervisar', 'Supervisar tutores', 'Ver, sin tocar nada, a los tutores de sus campus: su «Mi campus» (consultas, entregas por corregir, mensajes y carga), lo que redactan en Moodle y sus tareas de tutora.', NADIE),
          a('gestionar', 'Gestionar colaboraciones', 'Dar de alta tutores, asignarles cursos, calcular sus comisiones y ver las fichas de los de sus campus.', ADMIN),
          // «Avisar al tutor» desde Comisiones (CRM-ISEIE#188, gemela de CRM#165). Como en el 360.
          a('avisar', 'Avisar de comisiones', 'Ver el aviso de comisiones y mandarlo al tutor.', TODOS),
          a('liquidar', 'Liquidar comisiones', 'Pagar o revertir las comisiones de un tutor (mueve dinero).', ADMIN, { requiere: ['tutores.gestionar'] }),
          // CRM#1251 / CRM-ISEIE#869: también el remitente de «Avisar al tutor» de cada empresa de sus campus.
          a('ajustes', 'Ajustes de comisiones', 'Cambiar los porcentajes y reglas de las comisiones, y el buzón de facturación y el nombre con los que sale «Avisar al tutor» en cada empresa de sus campus (con correo de prueba).', ADMIN, { requiere: ['tutores.gestionar'] }),
          a('contrasena', 'Contraseña de un tutor', 'Ponerle contraseña nueva a un tutor de sus campus.', ADMIN, { requiere: ['tutores.gestionar'] }),
          a('cambiar_correo', 'Correo de un tutor', 'Cambiar el correo de un tutor (es el de su factura).', NADIE, { requiere: ['tutores.gestionar'] }),
          // CRM-ISEIE#1018 (gemela de CRM#1426): en su ficha, sus cursos de Moodle con su rol. Solo
          // lee, pero cada curso es una llamada al campus: por eso va aparte y no con «Gestionar».
          a('cursos_moodle', 'Cursos de Moodle de un tutor', 'Ver en su ficha, campus a campus, los cursos de Moodle en los que está matriculado, con su rol en cada uno y si ese rol cuenta como tutora. Solo lee.', ADMIN, { requiere: ['tutores.gestionar'] }),
        ],
      },
      {
        // Consultas de alumnos (#188). El tutor, las suyas; administración, el panel.
        clave: 'consultas', nombre: 'Consultas de alumnos', acciones: [
          a('view', 'Ver el panel de consultas', 'Las consultas de los alumnos de sus campus, la carga de cada tutor y las métricas de todos.', yPM(ADMIN_SOPORTE)),
          a('gestionar', 'Gestionar consultas', 'Reasignar una consulta a otro tutor, leer los campus ahora, sincronizar alumnos y el token de cada tutor.', ADMIN_SOPORTE),
          a('atender', 'Atender sus consultas', 'Su bandeja: responder y cerrar sus consultas, escribir a sus alumnos, su carga de trabajo y sus métricas.', ['tutor', 'tutor_redactor'], { independiente: true, propia: true }),
        ],
      },
    ],
  },
  {
    clave: 'finanzas', nombre: 'Finanzas',
    recursos: [
      {
        clave: 'accounting', nombre: 'Caja', acciones: [
          a('view', 'Ver el dashboard de finanzas', 'La caja del mes.', yPM(ADMIN_SOPORTE)),
          a('por_cobrar', 'Cuentas por cobrar', 'Lo pendiente de cobro (una gestora, lo suyo).', yPM(COMERCIAL), { independiente: true }),
        ],
      },
      {
        clave: 'conversions', nombre: 'Conversiones', acciones: [
          a('view', 'Ver conversiones', 'Los que compraron, sus cobros y sus cuotas.', TODOS),
          a('create', 'Crear conversiones', 'Registrar una conversión.', TODOS),
          a('edit', 'Editar conversiones', 'Cambiar los datos de una conversión.', TODOS),
          a('delete', 'Borrar conversiones', 'Quitar una conversión (una gestora, solo las suyas).', TODOS),
          a('cobros', 'Cobros y cuotas', 'Apuntar cobros, generar y pagar cuotas.', TODOS),
          a('reparto', 'Repartir una venta', 'Repartir una venta entre varias gestoras.', ADMIN),
          a('devoluciones', 'Devoluciones', 'Apuntar y quitar devoluciones.', ADMIN_SOPORTE),
          // Diego, 25/11/2026 (sobre CRM#1113): la baja o el desistimiento del alumno en la venta.
          // Como editar o cobrar la venta, la gestora la da en LAS SUYAS (ventaPorId) y la líder
          // de equipo en las de su equipo: es quien habla con el alumno. No toca dinero.
          a('baja_alumno', 'Dar de baja al alumno', 'Apuntar en la venta la baja o el desistimiento del alumno (fecha, motivo y nota) y deshacerla. Deja de contar como activo en Formaciones › Alumnos; no anula facturas ni toca Moodle; con «No pagará más», apaga el cobro automático y cancela la suscripción de Stripe. Una gestora, en sus ventas.', [...ADMIN, 'gestor']),
          a('sin_gestora', 'Venta sin gestora', 'Registrar una venta que no es de nadie: no cuenta en el informe de ninguna gestora.', ADMIN),
        ],
      },
      {
        clave: 'facturas', nombre: 'Facturación', acciones: [
          a('view', 'Ver facturas', 'Facturas, series, emisores y su PDF (una gestora, las suyas).', TODOS),
          a('create', 'Crear facturas', 'Hacer una factura o una proforma.', TODOS),
          a('completar', 'Completar datos y marcar entregada', 'Rellenar los datos fiscales del cliente y marcarla entregada.', TODOS),
          a('enviar', 'Enviar facturas', 'Mandar la factura al cliente.', TODOS),
          a('cobrar', 'Marcar cobrada', 'Marcar una factura como cobrada.', TODOS),
          a('anular', 'Cancelar borradores y proformas', 'Cancelar, con su motivo, una factura sin emitir o una proforma.', TODOS),
          a('emitir_borrador', 'Emitir un borrador', 'Darle número a un borrador.', TODOS),
          a('emitir', 'Poner número al cobrar', 'Que el cobro salga facturado y la proforma sin esperar visto bueno.', ADMIN),
          a('gestionar', 'Anular y abonar', 'Anular una emitida con su motivo (sale su abono), abonar (rectificativa), asociar a una venta, corregir facturas y borrar proformas y borradores. Diego, 19/11/2026: también las gestoras, cualquier factura de su campus.', [...ADMIN, 'gestor']),
          // CRM#1034: borrar una EMITIDA ya no va con «Anular y abonar». Norma de Diego (19/11):
          // anular es su abono; borrar, solo si se emitió por error.
          a('eliminar_por_error', 'Eliminar una emitida por error', 'Borrar, con su motivo, una factura emitida por error: solo si no se ha enviado, no tiene cobro y es la última de su serie. Si no, se anula con su abono. Queda en el Registro.', ADMIN),
          // CRM#1301 (Diego, 30/11/2026: «que las gestoras puedan eliminarla y que la devuelvan
          // a cola de facturación»). Como borrar por error, pero con cobro: el cobro vuelve a la
          // cola y el número se reutiliza. Cada una, solo en las facturas de sus ventas (alcance
          // comercial, en el controlador); la líder de equipo la trae por ser de gestora.
          a('devolver_a_cola', 'Devolver a la cola de facturación', 'Borrar, con su motivo, una factura mal emitida y sin enviar que es la última de su serie: su cobro vuelve a «Pendientes de facturar» y la buena sale con el mismo número. Una gestora, en sus ventas. Queda en el Registro.', [...ADMIN, 'gestor']),
          a('cola', 'Emitir desde la cola', 'Emitir los cobros de la cola, cobrar proformas y mover la fecha «al día».', NADIE),
          a('auditoria', 'Auditoría de facturación', 'Ver el aviso de facturación pausada, auditar y reanudarla con «Marcar como solucionado».', ADMIN),
          // Diego, 25/11: «Enviar factura automáticamente: Sí / No» y «Enviar a este
          // correo» solo los ven las administradoras; una gestora no elige nada y la
          // factura sigue el modo del CRM (en ISEIE, «Por enviar» para administración).
          a('envio_auto', 'Elegir el envío de la factura', '«Enviar factura automáticamente: Sí / No» y «Enviar a este correo» al registrar una venta o crear un link, y cambiarlo en la venta.', ADMIN),
          a('automatica', 'Ver la facturación automática', 'Los formularios de datos fiscales (enviados, contestados y vencidos), las facturas que salieron solas y las que esperan revisión. Una gestora, las de sus alumnos.', [...ADMIN, 'gestor']),
          // Solo superadmin de serie: encender la emisión automática o quitar la pausa no lo decide
          // cada empresa. A quien haga falta se le da en su ficha.
          a('automatica_configurar', 'Configurar la facturación automática', 'Encender/apagar por campus, días de plazo, envío del PDF, revisión de administración y la auditoría (antes solo por el .env, #835).', NADIE),
          a('editar_fechas', 'Cambiar fechas', 'Cambiar la fecha de emisión y de pago, sin tocar importes.', [...ADMIN, 'gestor']),
          a('edit', 'Editar facturas', 'Cambiar cualquier dato de una factura.', [...ADMIN_SOPORTE, 'gestor']),
          a('configurar', 'Configurar la facturación', 'Empresas emisoras, regímenes, plantillas, series y ajustes.', ADMIN_SOPORTE),
        ],
      },
      {
        clave: 'expenses', nombre: 'Egresos', acciones: [
          a('view', 'Ver egresos', 'Los gastos y sus comprobantes.', yPM(ADMIN_SOPORTE)),
          a('create', 'Apuntar egresos', 'Un gasto nuevo con su comprobante.', ADMIN_SOPORTE),
          a('edit', 'Editar egresos', 'Cambiar un gasto.', ADMIN_SOPORTE),
          a('delete', 'Borrar egresos', 'Quitar un gasto.', ADMIN_SOPORTE),
        ],
      },
      {
        clave: 'accounts_payable', nombre: 'Cuentas por pagar', acciones: [
          a('view', 'Ver cuentas por pagar', 'Lo pendiente de pago.', yPM(ADMIN_SOPORTE)),
          a('create', 'Apuntar cuentas por pagar', 'Una deuda nueva.', ADMIN_SOPORTE),
          a('edit', 'Editar y pagar', 'Cambiarla y apuntar pagos.', ADMIN_SOPORTE),
          a('delete', 'Borrar cuentas por pagar', 'Quitarla.', ADMIN_SOPORTE),
        ],
      },
      {
        clave: 'commissions', nombre: 'Comisiones del equipo', acciones: [
          a('view', 'Ver comisiones', 'Las comisiones del equipo comercial y sus reglas.', yPM(ADMIN_SOPORTE)),
          a('edit', 'Recalcular comisiones', 'Volver a calcular la comisión de una venta.', ADMIN_SOPORTE),
          a('pagar', 'Pagar comisiones', 'Marcar una comisión como pagada.', ADMIN_SOPORTE),
          a('reglas', 'Reglas de comisión', 'Crear, cambiar y quitar las reglas.', SOPORTE),
        ],
      },
      {
        clave: 'payroll', nombre: 'Nóminas', acciones: [
          a('view', 'Ver nóminas', 'Planes, horas y periodos.', yPM(ADMIN_SOPORTE)),
          a('create', 'Apuntar horas', 'Registrar horas trabajadas.', COMERCIAL, { independiente: true }),
          a('edit', 'Gestionar nóminas', 'Planes, generar, cerrar y pagar periodos, ajustes.', ADMIN_SOPORTE),
          a('delete', 'Borrar en nóminas', 'Quitar planes, horas y ajustes.', ADMIN_SOPORTE),
        ],
      },
      {
        clave: 'stripe', nombre: 'Pagos de Stripe', acciones: [
          a('view', 'Ver pagos de Stripe', 'Los cobros por Stripe, y traer los nuevos.', TODOS),
          a('edit', 'Asociar pagos de Stripe', 'Enlazar un pago con su venta y llevar las disputas.', ADMIN_SOPORTE),
          // CRM#1437: dirección elige a qué correos más va el aviso de cada disputa, de todas las empresas.
          a('avisos_disputas', 'Avisos de disputas a dirección', 'Elegir qué correos de dirección reciben el aviso de cada disputa nueva, a punto de vencer o resuelta, de todas las empresas.', [], { requiere: ['stripe.edit'] }),
          // CRM#1438: la comercial apunta en SU venta el pago que el CRM le avisa que parece suyo.
          a('apuntar_sugerido', 'Apuntar un pago que parece de su venta', 'Cuando el CRM avisa de un pago de Stripe sin asociar que parece de una venta suya, apuntarlo en ella con un clic o decir que no es suyo.', COMERCIAL),
        ],
      },
      {
        // Registro automático de cobros (#766): PayPal y los extractos del banco.
        clave: 'cobros_externos', nombre: 'Cobros de PayPal y del banco', acciones: [
          a('view', 'Ver cobros de PayPal y del banco', 'Los cobros que entran por PayPal y los abonos de los extractos del banco.', yPM(ADMIN_SOPORTE)),
          a('edit', 'Registrar cobros de PayPal y del banco', 'Sincronizar PayPal, subir extractos y decidir a qué venta va cada abono dudoso.', ADMIN_SOPORTE),
        ],
      },
      {
        // Impagos (#1028, gemela de CRM#1439): aviso el día que vence una cuota, suspensión en Moodle por impago y reactivación al pagar.
        clave: 'impagos', nombre: 'Impagos y suspensiones', acciones: [
          a('view', 'Ver impagos y suspensiones', 'Las cuotas que vencen hoy, las que se suspenden mañana, los alumnos suspendidos por impago y los reactivados. Una gestora, los suyos.', yPM(COMERCIAL)),
          a('acuerdo', 'Acordar otra fecha de pago', 'En la ficha, apuntar un acuerdo con el alumno con una fecha nueva para una cuota: aplaza el aviso y la suspensión y queda quién lo acordó.', COMERCIAL),
          a('gestionar', 'Suspender ahora o volver a revisar una cuota', 'Suspender ya en Moodle por una cuota vencida, o que una que se dejó sin suspender (cobro sin asociar, fecha rara…) se vuelva a mirar en la siguiente vuelta.', ADMIN_SOPORTE),
          a('ajustes', 'Encender la suspensión por impago', 'Por campus: apagado, solo avisos o suspender en Moodle; los días de margen, el tope diario y el correo de facturación que ve el alumno.', NADIE, { requiere: ['impagos.view'] }),
        ],
      },
      {
        // Links de pago (#407, gemela de CRM#680). Sin `view`: cada una ve los que creó con `crear`,
        // y los de las demás de sus campus con `ver_todos`. Siempre en SUS campus.
        clave: 'links_pago', nombre: 'Links de pago', acciones: [
          a('crear', 'Crear links de pago', 'Crear un link de pago de Stripe para un prospecto o una venta de sus campus, y ver los suyos.', COMERCIAL),
          a('ver_todos', 'Ver los links de todos', 'Los links de pago de todas las personas de sus campus (o de su equipo, si lleva uno), los creados directamente en Stripe y vincular sus cobros a una venta.', ADMIN),
          a('configurar', 'Configurar los links de pago', 'Las reglas de los links de cada campus (descuento máximo, caducidad, cuotas, monedas y códigos promocionales de campaña) y el webhook de su cuenta de Stripe.', ADMIN),
          a('cobro_automatico', 'Cobro automático de cuotas', 'Activar o quitar en una venta que Stripe cobre solas sus cuotas, en sus fechas, con la tarjeta que guarda el alumno al pagar la primera.', COMERCIAL),
        ],
      },
      {
        clave: 'facturas_colaborador', nombre: 'Facturas de colaboradores', acciones: [
          // La vendedora de la lista (CRM#710) la tiene por excepción, con su ficha: nunca por su rol.
          a('subir', 'Subir su factura', '«Mi factura»: el colaborador, o la vendedora de la lista, sube la suya del mes.', ['colaborador', 'tutor_redactor'], { propia: true }),
          a('ver_todas', 'Ver las facturas', 'Las facturas de los colaboradores de sus empresas.', yPM(ADMIN)),
          a('gestionar', 'Gestionar colaboradores', 'Dar de alta colaboradores y reenviarles el enlace.', ADMIN),
          // CRM#710: «la gestora pone su monto y luego la empresa valida y hace el pago».
          a('validar', 'Validar facturas de colaboradores', 'Revisar una factura recibida y darla por buena: solo entonces se puede pagar.', ADMIN, { requiere: ['facturas_colaborador.ver_todas'] }),
          a('anular', 'Anular facturas de colaboradores', 'Anular una factura recibida.', ADMIN, { requiere: ['facturas_colaborador.ver_todas'] }),
          a('pagar', 'Pagar facturas de colaboradores', 'Marcarlas pagadas con su justificante.', ADMIN, { requiere: ['facturas_colaborador.ver_todas'] }),
        ],
      },
      {
        // Monitask (#236): qué hace cada colaborador y el cotejo de horas con sus
        // facturas. Solo admin y superadmin (Manuel, 05/10): es actividad de personas.
        clave: 'monitask', nombre: 'Monitask', acciones: [
          a('view', 'Ver la actividad de Monitask', 'Horas, % de actividad, proyectos y tareas de cada persona, y el cotejo con las horas de sus facturas (de sus empresas).', ADMIN),
          a('capturas', 'Ver las capturas de Monitask', 'Las capturas de pantalla del día de cada persona (de sus empresas). El CRM no las guarda.', ADMIN, { requiere: ['monitask.view'] }),
          a('configurar', 'Configurar Monitask', 'Conectar la cuenta de Monitask, sincronizar y emparejar sus personas con las del CRM.', ADMIN, { independiente: true }),
        ],
      },
      {
        // Control de horas propio (#1329). Las horas, las capturas y los ajustes,
        // por separado: las capturas son lo más delicado.
        clave: 'horas', nombre: 'Control de horas', acciones: [
          a('view', 'Ver las horas', 'Las horas que mide el contador a cada persona (de sus empresas).', ADMIN),
          a('capturas', 'Ver las capturas del contador', 'Las capturas de pantalla de cada persona (de sus empresas).', ADMIN, { requiere: ['horas.view'] }),
          a('configurar', 'Configurar el control de horas', 'Los ajustes del contador, generales y de cada persona.', ADMIN, { independiente: true }),
          a('fichar', 'Usar el contador de horas', 'Registrar sus horas con el programa, llevar sus tareas y ver sus capturas.', ['admin', 'colaborador', 'tutor_redactor'], { propia: true, independiente: true }),
        ],
      },
      {
        clave: 'integrations', nombre: 'Integraciones', acciones: [
          a('view', 'Ver integraciones', 'Los servicios conectados (Stripe, Brevo…).', yPM(ADMIN_SOPORTE)),
          a('edit', 'Configurar integraciones', 'Conectarlos, probarlos y desconectarlos.', ADMIN_SOPORTE),
          // CRM#533: la salud de las conexiones de cada campus (y «Comprobar ahora»,
          // que prueba sin cambiar nada). Solo superadmin y admin, cada uno en lo suyo.
          // CRM-ISEIE#899 (gemela de CRM#1099): la cuenta de servicio de Google de cada campus
          // (GA4 y Search Console). Verla va con `view`; cargarla, probarla y quitarla, solo admin.
          a('google', 'Conectar Google Analytics y Search Console', 'Subir la cuenta de servicio de Google de un campus, elegir su propiedad de GA4 o de Search Console, probarla y quitarla.', ADMIN),
          a('salud', 'Ver la salud de las conexiones', 'Si cada conexión de sus campus funciona (Stripe, Moodle, WooCommerce, Brevo, Meta, webhooks), con su última señal y el motivo si falla; y comprobarlas ahora.', ADMIN),
          // CRM-ISEIE#868 (gemela de CRM#1244): el freno común a las llamadas a los Moodle, sin
          // `.env`. Es de todo el CRM (todos los campus a la vez), no de uno: aparte de `edit`.
          a('moodle_ritmo', 'Cambiar el ritmo de llamadas a los campus', 'Cuántas llamadas a los Moodle salen por segundo y a la vez, cuánto se espera turno, las repeticiones cuando el campus rechaza la conexión y el desfase de las tareas. Vale para todos los campus.', ADMIN),
        ],
      },
    ],
  },
  {
    clave: 'analisis', nombre: 'Análisis',
    recursos: [
      {
        clave: 'reports', nombre: 'Reportes', acciones: [
          a('mis_informes', 'Ver informes', 'Los informes de ventas, prospectos y seguimiento (una gestora, los suyos).', TODOS, { independiente: true }),
          a('view', 'Ver el resumen general', 'El resumen de todo el equipo.', yPM(ADMIN_SOPORTE)),
          a('dinero', 'Dónde poner el dinero', 'Ventas y gasto de publicidad por canal y campaña, contra el periodo anterior.', yPM(ADMIN)),
          a('editar_baremo', 'Cambiar el baremo de la tasa de cierre', 'Los tramos que dicen qué significa cada tasa (buena, regular...) por campus; el general, solo el super admin.', ADMIN),
          a('puesto_ajeno', 'El puesto de otra gestora', 'Ver en qué puesto va otra gestora del ranking.', yPM(ADMIN_SOPORTE), { requiere: ['reports.mis_informes'], independiente: true }),
          // #772: el informe del mes por equipo y comercial y el ZIP de facturas de la empresa para la gestoría.
          a('informe_mensual', 'Informe mensual para la gestoría', 'Ver y bajar el informe de ventas del mes por equipo y por comercial, y el ZIP con las facturas emitidas de una empresa.', yPM(ADMIN)),
        ],
      },
      {
        clave: 'feedback', nombre: 'Feedback', acciones: [
          a('view', 'Ver feedback', 'El panel y las respuestas de los clientes.', TODOS),
          a('enviar', 'Enviar la encuesta', 'Mandar, o no, la encuesta revisada a un cliente.', TODOS),
          // #1157: con el mismo alcance que el panel (una gestora, lo suyo; un admin, sus campus).
          a('exportar', 'Exportar las respuestas', 'Bajar en CSV las respuestas filtradas: fecha, campus, gestora, motivo, puntuación y comentario, sin datos de contacto.', TODOS, { requiere: ['feedback.view'] }),
        ],
      },
      // ISEIE no tiene los análisis IA guardados ni el monitor ni el chat de IA
      // del 360; solo «Pregunta a tus datos» (/informes/preguntar, #580), que
      // pide `reports_ia.generar` (misma clave y roles que en MultiCRM). Sin la
      // pantalla de análisis guardados, `reports_ia.view` no lo pide nadie aquí.
      {
        clave: 'reports_ia', nombre: 'Análisis IA', acciones: [
          a('generar', 'Generar análisis IA', 'Pedir un análisis nuevo y exportarlo.', ADMIN_SOPORTE),
        ],
      },
    ],
  },
  {
    clave: 'clientes', nombre: 'Clientes',
    recursos: [
      {
        clave: 'clients', nombre: 'Clientes', acciones: [
          a('view', 'Ver clientes', 'La lista de clientes.', [...COMERCIAL, 'project_manager'], { soloPantalla: true }),
          a('create', 'Vender a un cliente', 'Registrar otra compra de un cliente.', ['admin', 'gestor', 'project_manager'], { soloPantalla: true }),
          a('edit', 'Editar clientes', 'Cambiar los datos de un cliente.', ['admin', 'gestor', 'project_manager'], { soloPantalla: true }),
          a('delete', 'Borrar clientes', 'Quitar un cliente.', ADMIN, { soloPantalla: true }),
          a('export', 'Exportar clientes', 'Descargar en CSV los clientes que se ven.', ADMIN, { soloPantalla: true }),
        ],
      },
      {
        clave: 'matriculas', nombre: 'Solicitud de admisión', acciones: [
          a('view', 'Ver solicitudes de admisión', 'Las solicitudes de admisión de sus campus, con sus datos y sus documentos.', yPM(COMERCIAL)),
          a('create', 'Crear solicitudes de admisión', 'Una solicitud de admisión nueva.', COMERCIAL),
          a('edit', 'Editar solicitudes de admisión', 'Cambiar datos y subir documentos.', COMERCIAL),
          a('cambiar_estado', 'Cambiar el estado', 'Validar, rechazar o cerrar una solicitud de admisión.', ADMIN_SOPORTE),
          a('delete', 'Borrar solicitudes de admisión', 'Quitar una solicitud de admisión.', ADMIN_SOPORTE),
        ],
      },
      {
        // Apostilla de La Haya (CRM#1130, Diego 25/11/2026): «lo ven todos los que
        // entran al CRM» (no tutores, colaboradores ni redactoras: no van en TODOS) y
        // la gestionan admin y la gestora de esa venta. La líder de equipo trae lo de
        // gestora (las suyas y las de su equipo). Soporte solo la ve: da soporte
        // técnico, no lleva el trámite. QUÉ apostillas gestiona cada una es alcance
        // (apostillas.service.js), no casilla.
        clave: 'apostillas', nombre: 'Apostillas de La Haya', acciones: [
          a('view', 'Ver apostillas', 'Las apostillas de sus campus, sus cifras y su paso, y el bloque en la ficha del cliente y de la venta.', TODOS),
          a('edit', 'Gestionar apostillas', 'Cambiar el paso, quién la lleva, el envío y las notas, y subir y abrir sus documentos (una gestora, solo las de sus clientes y ventas).', ['admin', 'gestor']),
          a('asociar', 'Crear y enlazar apostillas', 'Crear una apostilla a mano y enlazar las «Sin asociar» con su cliente y su venta.', ADMIN),
          a('config', 'Configurar el aviso de atascadas', 'A los cuántos días en el mismo paso avisa la campana, en sus campus.', ADMIN),
        ],
      },
      {
        clave: 'diplomas', nombre: 'Diplomas (Certifex)', acciones: [
          a('view', 'Ver diplomas', 'La pantalla Diplomas en solo lectura (de sus campus).', yPM(ADMIN)),
          // Diego, 22/10 (#437/#438): «que Dayana pueda emitir». Quien emite también ve.
          a('emit', 'Emitir diplomas', 'Revisar los datos (nombre, DNI, correo, formación), pasar a pendientes, aprobar y emitir, enviar el diploma al alumno y crear uno nuevo, en sus campus. Rechazar, corregir y revocar, no.', ADMIN, { independiente: true }),
          a('view_emisiones', 'Ver emisiones y firmas', 'El historial de emisiones, las formaciones y las firmas.', yPM(ADMIN)),
          a('aprobar', 'Aprobar y emitir', 'Aprobar, rechazar y emitir diplomas, y crear uno nuevo.', ADMIN),
          a('edit', 'Corregir diplomas', 'Corregir datos, subir la firma y sincronizar formaciones.', ADMIN),
          a('avisar', 'Avisar al alumno', 'Mandar el aviso de diploma emitido o rechazado.', ADMIN),
          a('revocar', 'Revocar diplomas', 'Anular un diploma ya emitido.', ADMIN),
          // #351 (Diego, 03/11/2026): «que en esta sección se puedan revertir».
          a('revertir', 'Revertir diplomas', 'Anular el número de un diploma emitido desde el CRM y aún sin enviar, para corregirlo y volver a emitirlo: vuelve a «Aprobados sin diploma» y sale con otro número.', ADMIN),
          a('imprenta', 'Diploma para imprenta', 'Descargar el diploma en formato de imprenta.', ADMIN),
        ],
      },
      {
        clave: 'certifex_consultas', nombre: 'Consultas de Certifex', acciones: [
          a('view', 'Ver consultas', 'Lo que escriben los centros desde la web de Certifex.', yPM(ADMIN_SOPORTE)),
          a('edit', 'Responder consultas', 'Marcar una consulta como atendida.', ADMIN_SOPORTE),
        ],
      },
    ],
  },
  {
    clave: 'conexion', nombre: 'Conexión',
    recursos: [
      {
        clave: 'mcp', nombre: 'MCP (Claude)', acciones: [
          // Antes lo decidía el rol principal (mcp.acceso.js · puedeUsarMcp): admin de serie, el
          // resto con la casilla, y un tutor nunca, aunque tuviera otro rol de más (QA, punto 6).
          // Diego, 12/11/2026 (#752): el colaborador, como el tutor y el tutor redactor, nunca;
          // el que lo tenía con la casilla lo pierde (`colaborador-sin-mcp` en cambios-aprobados).
          a('usar', 'Usar el MCP', 'Conectar su Claude al CRM con su URL personal.', ADMIN, { nunca: ['tutor', 'tutor_redactor', 'colaborador'], nuncaPrincipal: ['tutor', 'tutor_redactor', 'colaborador'], soloPrincipal: true }),
          a('administrar', 'Administrar el MCP', 'Dar o quitar el MCP a personas de sus campus y ver qué se ha consultado.', ADMIN),
          a('supervisar', 'Apagar el MCP', 'El interruptor de emergencia y rechazar conexiones ajenas.', NADIE),
          // CRM-ISEIE#1238 (18/12/2026): cuatro cambios en prospectos desde Claude (formación, paso y próximo
          // contacto, reasignar, unir duplicados). Ningún rol lo trae: se da a mano. Cada herramienta
          // exige además el permiso de la pantalla que hace lo mismo.
          a('escribir_prospectos', 'Cambiar prospectos desde Claude', 'Desde Claude conectado por MCP: poner la formación de interés, mover el paso o el próximo contacto, reasignar y unir duplicados de los prospectos de sus campus, con nota en la ficha. No crea ni borra prospectos.', NADIE,
            { nunca: ['tutor', 'colaborador', 'tutor_redactor'], requiere: ['mcp.usar', 'leads.edit'] }),
          // Tarea 2059 (28/12/2026): asociar un cobro de Stripe a su alumno. Ningún rol lo trae.
          a('asociar_cobros', 'Asociar cobros desde Claude', 'Desde Claude conectado por MCP: asociar un cobro de Stripe a su alumno y marcar la cuota como pagada, y deshacerlo. No emite facturas, no reembolsa y no crea ventas.', NADIE,
            { nunca: ['tutor', 'colaborador', 'tutor_redactor'], requiere: ['mcp.usar', 'stripe.edit'] }),
        ],
      },
      {
        clave: 'connectors', nombre: 'Conectores', acciones: [
          a('view', 'Ver conectores', 'Los conectores de sus campus.', yPM(ADMIN)),
          a('create', 'Crear conectores', 'Un conector nuevo.', ADMIN),
          a('edit', 'Editar conectores', 'Cambiarlo, probarlo e importar.', ADMIN),
          a('delete', 'Borrar conectores', 'Quitar un conector.', ADMIN),
          a('sistema', 'Conectores de todo el sistema', 'Conectores que valen para todas las empresas.', NADIE),
        ],
      },
      {
        clave: 'moodle', nombre: 'Moodle', acciones: [
          // Cursos, alumnos y recursos del Moodle de cada campus (#335). Antes: soloRoles('superadmin', 'admin').
          a('view', 'Ver el Moodle de los campus', 'Los cursos, alumnos y recursos del Moodle de cada campus. Solo lectura.', yPM(ADMIN)),
          // Conectar un Moodle es guardar una credencial: antes soloRoles('superadmin'); NADIE = solo superadmin.
          // Por algo que no es una cuota (eso es `impagos`). Nunca desmatricula ni borra.
          a('suspender', 'Suspender y reactivar a un alumno', 'Desde su ficha, suspender la cuenta de un alumno en el Moodle de su campus, con un motivo, y volver a activarla. No borra nada. Solo donde esté encendido en el campus.', ADMIN_SOPORTE, { independiente: true }),
          a('suspender_ajustes', 'Encender la suspensión a mano', 'Por campus, permitir (o no) que se suspenda a un alumno desde su ficha.', NADIE, { independiente: true }),
          a('conectar', 'Conectar un Moodle', 'Guardar o quitar el token de un campus.', NADIE),
          // CRM#957: qué curso de Moodle es cada producto del catálogo, para la matrícula
          // automática (#767). Otra pantalla (Académico › Cursos de Moodle): no pide `moodle.view`.
          a('cursos_producto', 'Unir productos con cursos de Moodle', 'Elegir, cambiar o quitar el curso de Moodle de cada producto de sus campus.', ADMIN_SOPORTE, { independiente: true }),
          // Gemela de CRM#1113, fase 2: desde Productos › Formaciones, crear en el Moodle del campus
          // el curso de una formación, o actualizarlo, con una sección por módulo. Escribe en Moodle.
          a('crear_cursos', 'Crear cursos en Moodle', 'Crear o actualizar en el Moodle de sus campus el curso de una formación, con una sección por módulo.', ADMIN_SOPORTE, { independiente: true }),
          // Las tutoras redactoras suben lo que hacen a los módulos de un curso (plugin 1.19.0,
          // gemela de CRM#1514): archivos, vídeos, enlaces, páginas, tareas, H5P y SCORM.
          // Escribe en Moodle; solo añade.
          a('subir_contenido', 'Subir contenido a los módulos', 'Subir a los módulos de los cursos del Moodle de sus campus archivos, vídeos, enlaces, páginas, tareas, H5P y SCORM. Solo añade: no borra ni cambia lo que ya hay.', [...ADMIN_SOPORTE, 'tutor_redactor'], { independiente: true }),
        ],
      },
      {
        clave: 'webhooks_salientes', nombre: 'Webhooks de salida', acciones: [
          a('view', 'Ver webhooks de salida', 'Los avisos que el CRM manda a otros sistemas y sus envíos.', yPM(ADMIN)),
          a('create', 'Crear webhooks de salida', 'Uno nuevo.', ADMIN),
          a('edit', 'Editar webhooks de salida', 'Cambiarlo, probarlo y reenviar.', ADMIN),
          a('delete', 'Borrar webhooks de salida', 'Quitarlo.', ADMIN),
          a('todas', 'Para todas las empresas', 'Webhooks que valen para todas las empresas.', NADIE),
        ],
      },
    ],
  },
  {
    clave: 'sistema', nombre: 'Sistema',
    recursos: [
      {
        clave: 'novedades', nombre: 'Novedades', acciones: [
          a('view', 'Ver novedades', 'Lo que trae cada versión del CRM.', TODOS_Y_TUTOR),
          a('envios', 'Ver a quién llegó', 'A quién se ha mandado cada versión.', yPM(ADMIN_SOPORTE)),
          a('enviar', 'Mandar novedades', 'Mandar el correo de una versión.', SOPORTE),
        ],
      },
      {
        clave: 'mensajes', nombre: 'Mensajes internos', acciones: [
          a('usar', 'Usar los mensajes', 'Escribirse con el resto del equipo.', TODOS_Y_TUTOR),
        ],
      },
      {
        // CRM#820 (17/11): las peticiones de acceso entran como tickets de Soporte
        // del tipo «acceso». Pedir lo puede cualquiera con sesión, también quien
        // tiene la lista de rutas cerrada (tutor, colaborador, tutor redactor):
        // es justo quien más acaba pidiendo. Ver y gestionar, soporte y admin
        // (y el superadmin, siempre). Nada de esto crea usuarios ni da permisos.
        clave: 'accesos', nombre: 'Peticiones de acceso', acciones: [
          a('pedir', 'Pedir acceso o permiso', 'Pedir un alta, un permiso, un campus o Claude: queda como ticket de Soporte para que lo prepare soporte.',
            ['admin', 'gestor', 'soporte', 'project_manager', 'tutor', 'colaborador', 'tutor_redactor'], { propia: true, independiente: true }),
          a('view', 'Ver las peticiones de acceso', 'Las peticiones de acceso del equipo (un admin, las de sus campus).', ADMIN_SOPORTE),
          a('gestionar', 'Gestionar las peticiones de acceso', 'Marcarlas en preparación, hechas o rechazadas y contestar a quien las pidió.', ADMIN_SOPORTE),
        ],
      },
      {
        // Diego, 01/12/2026: «que Ángel CEDIA pueda marcar los soportes como hechos (no es un ticket,
        // es un permiso)». Antes iba por rol fijo (admin, superadmin, soporte). Un admin, en sus
        // campus; quien lo tenga sin ser admin, todos los tickets, como soporte.
        clave: 'soporte', nombre: 'Soporte', acciones: [
          a('gestionar', 'Atender tickets de Soporte', 'Responder los tickets, escribir notas internas y cambiarles el estado (en curso, resuelto, cerrado).', ADMIN_SOPORTE, { independiente: true }),
        ],
      },
      {
        clave: 'change_requests', nombre: 'Solicitudes de cambio', acciones: [
          a('view', 'Ver solicitudes', 'Las solicitudes de cambio y sus adjuntos.', TODOS),
          a('create', 'Pedir un cambio', 'Abrir una solicitud.', TODOS),
          a('edit', 'Editar solicitudes', 'Cambiarla y adjuntar.', TODOS),
          a('approve', 'Aprobar solicitudes', 'Firmar la aprobación.', TODOS),
          a('delete', 'Borrar solicitudes', 'Quitar una solicitud.', ['admin', 'soporte', 'project_manager']),
          a('reopen', 'Reabrir solicitudes', 'Volver a abrir una cerrada.', ['admin', 'soporte', 'project_manager']),
        ],
      },
      {
        // Incidencias (#253). Diego: «la crean y la ven super admin y admin; una
        // gestora ve solo las suyas». Lo de «solo las suyas» es alcance y lo
        // recorta el servidor (`incidencias.service.js`), no una clave aparte.
        // Soporte la trae porque el menú se lo enseña todo (Sidebar).
        clave: 'incidencias', nombre: 'Incidencias', acciones: [
          a('view', 'Ver incidencias', 'Las incidencias y sus cifras (una gestora, solo las suyas).', ['admin', 'gestor', 'soporte']),
          // No «Apuntar incidencias»: así se llama ya `status.edit` (las del estado del sistema).
          a('create', 'Registrar incidencias', 'Registrar una incidencia nueva con sus adjuntos.', ADMIN_SOPORTE),
          a('edit', 'Editar incidencias', 'Cambiar una incidencia, cerrarla o reabrirla.', ADMIN_SOPORTE),
        ],
      },
      {
        clave: 'registro', nombre: 'Registro', acciones: [
          // El project manager también lo ve, de sus campus (Diego, 04/11, pm-ve-todo).
          a('view', 'Ver el registro', 'Quién cambió qué y cuándo (lo de sus campus).', yPM(ADMIN_SOPORTE)),
          // Diego, 03/11 (#620): lo que no es de ningún campus —errores del servidor,
          // tareas programadas— solo para soporte (y super admin). Los inicios de sesión
          // de la gente de sus campus los ve quien ve el registro (Diego, 04/11).
          a('sistema', 'Ver lo del sistema en el registro', 'Lo que no es de ningún campus: errores y tareas programadas.', SOPORTE, { requiere: ['registro.view'] }),
        ],
      },
      {
        // La Bandeja de correos (CRM-ISEIE#701, gemela de CRM#146 y CRM#1032): lo que
        // llega a los buzones conectados. Solo leer: el envío sigue por Brevo.
        clave: 'correos', nombre: 'Correos', acciones: [
          a('view', 'Ver correos', 'Los correos que llegan a los buzones (los de sus campus).', yPM(ADMIN_SOPORTE)),
          a('sincronizar', 'Traer correos', 'Leer ahora los buzones, sin esperar a la siguiente vuelta.', ADMIN_SOPORTE),
          // Diego (CRM#1058): de serie para admin y soporte, cada uno en sus campus.
          // Las credenciales se guardan cifradas y no se ven nunca, ni con este permiso.
          a('buzones', 'Conectar buzones', 'Conectar, probar, cambiar y quitar los buzones de correo que lee la Bandeja. Un admin, los de sus campus.', ADMIN_SOPORTE),
        ],
      },
      {
        clave: 'status', nombre: 'Estado del sistema', acciones: [
          a('view', 'Ver el estado', 'Errores, piezas y correos del sistema.', yPM(ADMIN_SOPORTE)),
          a('edit', 'Apuntar incidencias', 'Abrir y cerrar incidencias y cambiar el estado de cada pieza.', ADMIN_SOPORTE),
        ],
      },
      {
        // CRM#1276: lo que antes solo se ponía en el .env de cada tarea programada
        // (*_DISABLED, *_TICK_MS, *_HORA) y de cada módulo (*_EN_PRODUCCION, *_ACTIVO).
        // De todo el CRM: solo el super admin.
        clave: 'tareas_programadas', nombre: 'Módulos y tareas programadas', acciones: [
          a('view', 'Ver los módulos y las tareas programadas', 'Qué módulos están encendidos y de dónde sale; qué tareas, cada cuánto van, a qué hora, y cuándo corrieron por última vez y cómo les fue.', NADIE),
          a('edit', 'Cambiar los módulos y las tareas programadas', 'Encender o apagar cada módulo (también lo que aún está en pruebas, como el cobro automático) y cada tarea, cada cuánto va y la hora de sus avisos, sin reiniciar el servidor.', NADIE, { requiere: ['tareas_programadas.view'] }),
        ],
      },
      {
        // CRM#1252: el freno de correos a tutores (Diego, 15/09), que solo se
        // levantaba con CORREOS_A_TUTORES=1 en el .env. Va aparte de
        // `tareas_programadas.edit` porque levantarlo escribe a los tutores.
        // De todo el CRM: solo el super admin.
        clave: 'correos_tutores', nombre: 'Correos a los tutores', acciones: [
          a('edit', 'Levantar o poner el freno de correos a tutores', 'Quitar el freno para que a los tutores les salgan los correos del CRM (bienvenida, código para cambiar su correo, «Avisar al tutor», avisos de consultas…) o volver a ponerlo. Vale en el siguiente envío, sin reiniciar, y queda en el Registro.', NADIE, { requiere: ['tareas_programadas.view'] }),
        ],
      },
      {
        clave: 'credentials', nombre: 'Claves y variables', acciones: [
          // El admin las ve, de sus campus (CRM#632 / ISEIE#359, Diego 03/11: «el
          // admin debe ver todo de todo»). Guardar sigue siendo de soporte.
          a('view', 'Ver claves', 'Qué claves hay, sin verlas, y su registro. El admin, las de sus campus.', yPM(ADMIN_SOPORTE)),
          a('edit', 'Guardar claves', 'Guardar, probar y quitar claves de servicios.', SOPORTE),
        ],
      },
      {
        clave: 'documents', nombre: 'Documentos', acciones: [
          a('view', 'Ver documentos', 'Los documentos generados y descargarlos.', TODOS),
          a('create', 'Generar documentos', 'Generar, regenerar y reenviar documentos.', ADMIN_SOPORTE),
          a('numeracion', 'Numeración', 'Ver y cambiar el siguiente número.', ADMIN_SOPORTE),
          a('delete', 'Borrar documentos', 'Quitar un documento.', ADMIN_SOPORTE),
          a('auditar', 'Auditoría de documentos', 'Quién generó y descargó cada documento.', yPM(SOPORTE)),
        ],
      },
      {
        // Gemela de CRM#1275: lo que antes solo se ponía en el `.env`
        // (SOPORTE_EMAIL, SUSCRIPCION_AVISO_PARA, EMAIL_LISTA_BLANCA). De
        // todo el CRM: solo el super admin.
        clave: 'avisos_sistema', nombre: 'Avisos del sistema', acciones: [
          a('view', 'Ver los avisos del sistema', 'A quién llegan los avisos de soporte y suscripciones, la lista blanca de pruebas, y de dónde sale cada valor.', NADIE),
          a('edit', 'Cambiar los avisos del sistema', 'A quién llegan los avisos de soporte y suscripciones, la lista blanca de pruebas, y si sale el resumen semanal de tutores, sin tocar el servidor.', NADIE, { requiere: ['avisos_sistema.view'] }),
        ],
      },
    ],
  },
  {
    clave: 'configuracion', nombre: 'Configuración',
    recursos: [
      {
        clave: 'users', nombre: 'Usuarios', acciones: [
          a('view', 'Ver usuarios', 'La lista del equipo y su disponibilidad.', yPM(ADMIN_SOPORTE)),
          a('create', 'Crear usuarios', 'Dar de alta a alguien (con su bienvenida por correo).', ADMIN_SOPORTE),
          a('edit', 'Editar usuarios', 'Datos, campus, disponibilidad y reactivar.', ADMIN_SOPORTE),
          a('delete', 'Desactivar usuarios', 'Dar de baja a alguien.', ADMIN_SOPORTE),
          a('excepciones', 'Permisos de cada persona', 'Dar o quitar permisos sueltos a personas de sus campus, y su rol a medida.', ADMIN, { requiere: ['users.view'] }),
          a('contrasena', 'Contraseña de otros', 'Ponerle contraseña a otra persona (un admin, a tutores de sus campus).', ADMIN),
          a('empresas', 'Empresas enteras y correos', 'Dar empresas enteras a un admin y cambiar el correo de alguien.', NADIE),
          a('aviso_correo', 'Aviso de cambio de correo', 'Ver el aviso que recibe quien cambia de correo.', NADIE),
          // 17/11/2026: una gestora de ISEIE, tres semanas sin avisos por un rebote duro en Brevo.
          a('brevo_desbloquear', 'Desbloquear correos en Brevo', 'Sacar de la lista de bloqueados de Brevo el correo de alguien del equipo para que vuelvan a llegarle los avisos.', ADMIN),
          // #833 (gemela de CRM#1199): si alguien dice «no me llega el código», comprobar si lo pidió y a qué dirección.
          a('cambios_correo', 'Cambios de correo', 'Ver en la ficha el cambio de correo que alguien tiene pendiente (a qué dirección, hasta cuándo, intentos) y los anteriores, y anularlo. Nunca el código.', SOPORTE, { requiere: ['users.view'] }),
        ],
      },
      {
        // Carlos, 09/11/2026: una administradora puede llevar a unas gestoras
        // concretas y ver lo suyo (migración 274, `alcanceComercial`).
        clave: 'equipos', nombre: 'Equipos comerciales', acciones: [
          a('gestionar', 'Equipo comercial de una administradora', 'Decidir qué gestoras tiene a su cargo una administradora.', NADIE, { requiere: ['users.view'] }),
          // CRM#1105 / ISEIE#761: la líder de equipo no ve Usuarios, pero necesita a su equipo en los
          // desplegables (filtro de gestora, reasignar, la cola). Solo su equipo, nunca la lista entera.
          a('su_equipo', 'Ver a su equipo', 'Las gestoras de su equipo comercial en los desplegables (filtros, reasignar, la cola), sin entrar en Usuarios.', NADIE),
        ],
      },
      {
        clave: 'roles', nombre: 'Roles y permisos', acciones: [
          a('view', 'Ver roles', 'Qué trae cada rol y los roles a medida.', yPM(ADMIN)),
          // Diego, 26/10: el admin SIGUE cambiando lo que trae cada rol y los
          // roles a medida, como antes de #423; soporte, no. Y nadie le pone a un
          // rol lo que él mismo no tiene (permissions.editar.js).
          a('edit', 'Cambiar roles', 'Cambiar lo que trae un rol fijo y crear o cambiar roles a medida (para todas las empresas), sin darles lo que uno no tiene.', ADMIN),
        ],
      },
      {
        clave: 'projects', nombre: 'Proyectos', acciones: [
          a('view', 'Ver proyectos', 'Los campus, sus empresas y sus atajos.', TODOS),
          a('create', 'Crear proyectos', 'Un campus o una empresa nueva.', SOPORTE),
          a('edit', 'Configurar proyectos', 'Datos de un campus y su clave de webhook.', SOPORTE),
        ],
      },
      {
        clave: 'channels', nombre: 'Canales', acciones: [
          a('view', 'Ver canales', 'Los canales de entrada de cada campus.', TODOS),
          a('edit', 'Configurar canales', 'Crear, cambiar y quitar canales.', ADMIN_SOPORTE),
        ],
      },
      {
        clave: 'field_defs', nombre: 'Campos personalizados', acciones: [
          a('view', 'Ver campos', 'Los campos de más de cada campus.', TODOS),
          a('edit', 'Configurar campos', 'Crear, ordenar y quitar campos.', ADMIN_SOPORTE),
        ],
      },
      {
        clave: 'installation', nombre: 'Instalación', acciones: [
          a('view', 'Ver la instalación', 'Qué módulos del CRM están encendidos.', TODOS),
          a('edit', 'Encender módulos', 'Encender y apagar módulos del CRM.', SOPORTE),
        ],
      },
      {
        clave: 'cuenta', nombre: 'Su cuenta', acciones: [
          // Hasta el #197, solo el tutor y sin código (#246). Diego, 06/11 (en
          // CRM#688, gemela CRM#211): TODOS los roles, también project manager y
          // colaborador. La líder de equipo lo hereda de la gestora. A un tutor no
          // le sale el código mientras siga el freno (cambio-de-correo.js).
          a('cambiar_correo', 'Cambiar su correo', 'Cambiar el correo con el que entra, con un código que le llega a la dirección nueva.', ['admin', 'gestor', 'soporte', 'tutor', 'project_manager', 'colaborador', 'tutor_redactor'], { propia: true }),
        ],
      },
    ],
  },
];

/*
  LA LÍDER DE EQUIPO (CRM#1105 / ISEIE#761, Diego 24/11/2026): «Raquel no es admin
  como tal: maneja un equipo de personas y ve eso y lo suyo, como si fuera líder
  de equipo con cosas de gestora».

  De serie trae TODO lo de una gestora —lo que lleva `gestor` en `roles`, aquí
  arriba— y además lo de equipo de `DEL_EQUIPO`. Se calcula aquí, una vez, para
  que un permiso nuevo de gestora le llegue solo y no haya que copiarlo a mano.
  Nada de administración: ni usuarios, ni roles, ni configuración, ni
  integraciones, ni finanzas de la empresa, ni la facturación de la serie, ni MCP.

  QUÉ VE de su equipo no lo decide esto: es ALCANCE, `alcanceComercial` (regla 2,
  por `equipo_comercial`) y `alcanceDeLider` (shared/utils/roles.js). Sin nadie a
  su cargo, lo de equipo se queda en ella sola. Igual que en el 360 (paridad).
*/
export const LIDER_EQUIPO = 'lider_equipo';
export const DEL_EQUIPO = [
  // Su puesto y la tabla del ranking, de su equipo (report.controller.js · miPuesto).
  'reports.puesto_ajeno',
  // Reportes y la actividad de WhatsApp de su equipo (asesoraDelInforme, alcanceDeLider).
  'reports.view',
  // El resumen y las ventas por asesora de su equipo (sales.controller.js).
  'ventas.view_equipo',
  // Pasar un prospecto de su equipo a otra de su equipo (lead.controller.js · reassign).
  // Repartir los sin gestora del campus, no (reassignPending).
  'leads.assign',
  // Abrir el WhatsApp de una de su equipo, y de nadie más (chat.controller.js · usuarioObjetivo).
  'whatsapp.supervisar',
  // Su equipo en los desplegables, sin la lista de Usuarios (user.controller.js · list).
  'equipos.su_equipo',
  // Diego, 24/11/2026: repartir una venta, solo entre ella y las gestoras de su equipo
  // (reparto.controller.js · set y remove, con alcanceDeLider).
  'conversions.reparto',
  // Diego, 24/11/2026: el informe mensual de ventas (CRM#772), recortado a su equipo
  // (informe-mensual.controller.js · informeDe); el ZIP de facturas de la empresa, no.
  'reports.informe_mensual',
];
for (const s of SECCIONES) {
  for (const r of s.recursos) {
    for (const x of r.acciones) {
      const deGestora = x.roles.includes('gestor');
      if ((deGestora || DEL_EQUIPO.includes(`${r.clave}.${x.accion}`)) && !x.roles.includes(LIDER_EQUIPO)) {
        x.roles = [...x.roles, LIDER_EQUIPO];
      }
    }
  }
}

/** Todas las acciones, planas, con su clave entera y su sección. */
export const ACCIONES = SECCIONES.flatMap((s) => s.recursos.flatMap((r) => r.acciones.map((x) => ({
  ...x, clave: `${r.clave}.${x.accion}`, recurso: r.clave, recursoNombre: r.nombre, seccion: s.clave, seccionNombre: s.nombre,
}))));

export const CLAVES = new Set(ACCIONES.map((x) => x.clave));
export const POR_CLAVE = Object.fromEntries(ACCIONES.map((x) => [x.clave, x]));

/**
 * Lo que necesita una clave para tener sentido: lo que dice `requiere` y,
 * para todo lo que no es `view`, el `view` de su recurso si existe.
 */
export function dependencias(clave) {
  const x = POR_CLAVE[clave];
  if (!x) return [];
  const ver = `${x.recurso}.view`;
  const deps = new Set(x.requiere || []);
  if (x.accion !== 'view' && !x.independiente && CLAVES.has(ver)) deps.add(ver);
  return [...deps];
}

/**
 * Lo que tiene marcado un mapa sin lo que necesita: `[{ clave, falta }]`, una
 * fila por cada dependencia que no está.
 */
export function dependenciasRotas(mapa = {}) {
  const rotas = [];
  for (const x of ACCIONES) {
    if (mapa[x.clave] !== true) continue;
    for (const falta of dependencias(x.clave)) if (mapa[falta] !== true) rotas.push({ clave: x.clave, falta });
  }
  return rotas;
}

/**
 * Las dependencias que rompe un cambio (Diego, #752): las rotas en `despues`
 * que no lo estaban en `antes`. Lo que ya venía roto —de serie o guardado antes
 * de esta comprobación— no se cuenta: no se le pide a nadie arreglar lo que no
 * ha tocado. Cada fila dice cómo se rompió: `nueva` si se ha marcado algo sin
 * lo que necesita, `quitada` si se ha quitado algo que otro necesita.
 */
export function roturasNuevas(antes = {}, despues = {}) {
  const ya = new Set(dependenciasRotas(antes).map((r) => `${r.clave}|${r.falta}`));
  return dependenciasRotas(despues)
    .filter((r) => !ya.has(`${r.clave}|${r.falta}`))
    .map((r) => ({ ...r, como: antes[r.clave] === true ? 'quitada' : 'nueva' }));
}

/**
 * La frase para quien guarda: qué falta, o qué se queda sin lo que necesita.
 * Hasta tres; si hay más, «…».
 */
export function explicarRoturas(roturas) {
  const n = (k) => `«${POR_CLAVE[k]?.nombre || k}»`;
  const frases = [];
  const nuevas = roturas.filter((r) => r.como === 'nueva');
  for (const clave of [...new Set(nuevas.map((r) => r.clave))]) {
    frases.push(`${n(clave)} necesita ${nuevas.filter((r) => r.clave === clave).map((r) => n(r.falta)).join(' y ')}`);
  }
  const quitadas = roturas.filter((r) => r.como === 'quitada');
  for (const falta of [...new Set(quitadas.map((r) => r.falta))]) {
    const lasQue = quitadas.filter((r) => r.falta === falta).map((r) => n(r.clave));
    frases.push(`sin ${n(falta)} no sirve ${lasQue.join(' ni ')}: quítalo también o deja ${n(falta)}`);
  }
  const texto = frases.slice(0, 3).join('; ') + (frases.length > 3 ? '…' : '');
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** Los valores de serie de cada rol fijo: `{ rol: { clave: bool } }`. Superadmin, todo. */
export function valoresPorDefecto() {
  const out = {};
  for (const r of ROLES_FIJOS) {
    if (r.clave === 'superadmin') { out.superadmin = null; continue; }
    out[r.clave] = Object.fromEntries(ACCIONES.map((x) => [x.clave, x.roles.includes(r.clave)]));
  }
  return out;
}

/** `{ recurso: [acciones] }`, como lo esperaba quien leía ALL_RESOURCES. */
export function recursos() {
  const out = {};
  for (const x of ACCIONES) (out[x.recurso] ||= []).push(x.accion);
  return out;
}

/** El catálogo para la pantalla: secciones con sus recursos y acciones, y los roles fijos. */
export function catalogoParaPantalla() {
  return {
    roles: ROLES_FIJOS,
    secciones: SECCIONES.map((s) => ({
      clave: s.clave, nombre: s.nombre,
      recursos: s.recursos.map((r) => ({
        clave: r.clave, nombre: r.nombre, ...(r.nota ? { nota: r.nota } : {}),
        acciones: r.acciones.map((x) => {
          const clave = `${r.clave}.${x.accion}`;
          return {
            clave, accion: x.accion, nombre: x.nombre, descripcion: x.descripcion,
            roles: x.roles, requiere: dependencias(clave), nunca: x.nunca || [], nuncaPrincipal: x.nuncaPrincipal || [],
            soloPantalla: x.soloPantalla === true,
            // #694: la ficha enseña cada forma de tenerlo.
            propia: x.propia === true, independiente: x.independiente === true, soloPrincipal: x.soloPrincipal === true,
          };
        }),
      })),
    })),
  };
}

/**
 * ¿No se le puede dar esta acción a esta persona, ni con excepción? Su `nunca`
 * (todos sus roles en la lista) o su `nuncaPrincipal` (su rol principal).
 */
export function vetada(x, role, rolesExtra = []) {
  const todos = [...new Set([role, ...rolesExtra].filter(Boolean))];
  if (x.nunca?.length && todos.length && todos.every((r) => x.nunca.includes(r))) return true;
  return Boolean(x.nuncaPrincipal?.includes(role));
}
