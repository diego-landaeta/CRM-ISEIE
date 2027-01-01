/*
  EL MENÚ POR BLOQUES DE USO (gemela de CRM#900 y #903; #534 del 360, parte 3;
  aquí, CRM-ISEIE#367).

  Manuel, 29/10: el menú estaba ordenado según se fue construyendo y no según
  quién lo usa. La maqueta de Diego (03/11) lo reparte por uso: Hoy, Comercial,
  Captación y publicidad, Académico, Finanzas, Análisis y Configuración, con el
  Equipo de desarrollo al final. Es el mismo reparto que en MultiCRM.

  AQUÍ SOLO CAMBIA EL SITIO, NUNCA EL ACCESO. Las entradas son las mismas de
  siempre, con sus permisos y sus roles: `Sidebar.jsx` las sigue declarando en
  sus secciones de antes (`SECCIONES_DE_ANTES`) y este fichero dice adónde va
  cada una. Así:
    · quien veía una entrada la sigue viendo, y quien no, tampoco;
    · lo que un grupo o una sección imponía a lo suyo (`module`, `salvoTipo`)
      baja a cada entrada al moverla. Hoy ISEIE no usa ninguno de los dos —no
      hay módulos por campus en el menú ni proyectos IA—, pero se deja igual
      que en MultiCRM para que el día que lo use no se pierda nada al moverla;
    · la foto del menú por perfil (#423) se traslada con esta MISMA tabla, de
      modo que cualquier entrada que aparezca o desaparezca por otra cosa sigue
      saltando en la prueba.

  REUBICACIONES: [dirección de antes, dirección nueva, { despuesDe }?], con las direcciones
  como salen en el menú («Sección › Entrada» o «Sección › Grupo › Entrada»).
  Gana la primera que encaje, y una entrada encaja con su dirección o con
  cualquiera que la contenga («Catálogo» mueve todo el Catálogo). Lo que no
  encaja con ninguna se queda donde estaba (Finanzas, Análisis, Sistema...).
  `despuesDe`: la entrada va justo detrás de esa otra de su bloque nuevo; sin
  él, al final de lo que el bloque ya tenía.

  Aprobado por Diego el 18/11 en la #534 del 360 (CRM#903), junto con sacar del
  menú las tres «Próximamente» (`menu-sin-proximamente-534` en `cambios-aprobados.js`).
*/

export const BLOQUES_DEL_MENU = {
  id: 'menu-por-bloques-534',
  que: 'El menú se reparte por uso (Hoy, Comercial, Captación y publicidad, Académico, Finanzas, Análisis, Configuración) sin cambiar quién ve qué.',
  aprobadoPor: 'Diego, 18/11',
};

/**
 * El apartado «Moodle» (Diego, 25/11/2026: «necesito que en el menú salga un
 * apartado de Moodle, porque no se entiende del todo, y poder meter todo lo de
 * Moodle ahí»; gemela del 360). Lo de Moodle estaba repartido por Académico y
 * Configuración; ahora va junto, en un bloque propio. Mismo principio que el
 * reparto por bloques: SOLO CAMBIA EL SITIO. Cada entrada conserva su permiso
 * y sus roles, así que nadie ve nada que antes no viera, y a quien no le queda
 * ninguna entrada de Moodle el bloque no le sale (un bloque vacío no se pinta).
 * La única entrada nueva, «Conexión del campus», lleva a la pantalla de siempre
 * (Integraciones › Moodle) con el permiso de siempre (`integrations.view`): la
 * ve quien ya veía «Integraciones» (`menu-apartado-moodle` en `cambios-aprobados.js`).
 */
export const APARTADO_MOODLE = {
  id: 'apartado-moodle',
  que: 'Un bloque «Moodle» en el menú con Mi campus, Consultas, Cursos y alumnos (antes «Conexión › Moodle»), Cursos de Moodle, Cursos pendientes, Diplomas y la conexión del campus, sin cambiar quién ve qué.',
  aprobadoPor: 'Diego, 25/11',
};

/**
 * El menú corto del rediseño (gemela de CRM#1441). Mismo principio que los de arriba:
 * SOLO CAMBIA EL SITIO, NUNCA EL ACCESO. «Académico» y «Moodle» se juntan en
 * «Alumnos y campus», «Finanzas» pasa a «Dinero» (con «Mi factura»), y «Sistema» y
 * «Conexión» van a «Ajustes». Ninguna entrada se despliega: cada
 * entrada nueva recoge varias de antes, que pasan a ser PESTAÑAS dentro de su
 * página (las rutas no cambian; las pestañas las pinta `PestanasDelMenu.jsx`).
 * Una entrada nueva se ve si se ve alguna de las que recoge, cada una con su
 * permiso, sus roles y sus módulos de siempre.
 *
 *   · arriba, sin rótulo («Hoy»): Hoy, WhatsApp y Tareas;
 *   · Comercial: Prospectos, Ventas y Clientes;
 *   · Captación (plegada): Campañas, Formularios y web, y Anuncios;
 *   · Alumnos y campus: Tutores, Mi campus, Cursos de Moodle y Diplomas;
 *   · Dinero: Resumen, Cobros, Facturación, y Pagos y equipo (con las comisiones
 *     de los tutores, que en ISEIE ya estaban en Finanzas);
 *   · Más (plegada): Productos e Informes;
 *   · Ajustes, en la rueda del pie: Conexiones, Reparto de prospectos, Sistema y
 *     Mi cuenta;
 *   · Avisos y ayuda: la campana y la ayuda del menú; en el móvil, en el «Más».
 */
export const MENU_CORTO = {
  id: 'menu-corto-1441',
  que: 'Pocas entradas por área, de una o dos palabras; lo que colgaba de cada una pasa a pestañas dentro de su página, sin cambiar quién ve qué.',
  aprobadoPor: 'Rediseño CRM#1441, 10/12 (aquí, CRM-ISEIE#1030)',
};

// Gana la primera regla que encaja: las de una entrada concreta van antes que la
// de su sección entera. Tres tramos («Bloque › Entrada › Pestaña»): la entrada
// vieja pasa a ser una pestaña de la entrada nueva.
export const REUBICACIONES = [
  // HOY (arriba, sin rótulo): lo de cada mañana.
  ['Principal › Dashboard', 'Hoy › Hoy › Dashboard'],
  ['Principal › Prospectos › La cola del día', 'Hoy › Hoy › La cola del día'],
  // Solo existe con el proceso en pruebas (`PROCESO_EN_PRUEBAS`, /staging).
  ['Principal › Prospectos › Seguimiento de fin de mes', 'Hoy › Hoy › Seguimiento de fin de mes'],
  // «Quién responde» es un informe (pide Reportes): va a Informes, como en MultiCRM.
  ['Principal › WhatsApp › Actividad', 'Más › Informes › Actividad de WhatsApp'],
  ['Principal › WhatsApp', 'Hoy › WhatsApp'],
  // «Mi factura» va con las demás facturas.
  ['Equipo de Desarrollo › Mi factura', 'Dinero › Facturación › Mi factura'],
  ['Equipo de Desarrollo › Horas', 'Hoy › Horas'],
  ['Equipo de Desarrollo', 'Hoy › Tareas'],
  ['Sistema › Incidencias', 'Hoy › Tareas › Incidencias'],
  // COMERCIAL.
  ['Principal › Prospectos', 'Comercial › Prospectos'],
  // Estaba dos veces (Principal y Finanzas): una sola pestaña.
  ['Principal › Ventas', 'Comercial › Ventas › Ventas'],
  ['Finanzas › Ventas', 'Comercial › Ventas › Ventas'],
  // A la vista en el menú, no como pestaña de Ventas (Diego, 30/12: «links de pago… que esté a la vista»).
  ['Principal › Links de pago', 'Comercial › Links de pago'],
  ['Finanzas › Conversiones', 'Comercial › Ventas › Conversiones'],
  ['Clientes › Diplomas', 'Alumnos y campus › Diplomas'],
  ['Clientes', 'Comercial › Clientes'],
  // CAPTACIÓN (plegada).
  ['Captación › Email', 'Captación › Campañas › Email'],
  ['Captación', 'Captación › Formularios y web'],
  ['Publicidad › Tráfico orgánico', 'Captación › Formularios y web › Tráfico orgánico'],
  ['Publicidad › Google Analytics', 'Más › Informes › Google Analytics'],
  ['Publicidad', 'Captación › Anuncios'],
  // ALUMNOS Y CAMPUS.
  ['Tutores › Mi campus', 'Alumnos y campus › Mi campus › Mi campus'],
  ['Tutores › Consultas', 'Alumnos y campus › Mi campus › Consultas'],
  // Subir al campus (tutoras redactoras, Diego 11/12): con Mi campus y Consultas.
  ['Tutores › Subir al campus', 'Alumnos y campus › Mi campus › Subir al campus'],
  // Las comisiones de los tutores, con las del equipo (ya estaban en Finanzas).
  ['Tutores › Comisiones', 'Dinero › Pagos y equipo › Comisiones de tutores'],
  ['Tutores', 'Alumnos y campus › Tutores'],
  ['Catálogo › Cursos de Moodle', 'Alumnos y campus › Cursos de Moodle › Cursos de Moodle'],
  ['Conexión › Moodle', 'Alumnos y campus › Cursos de Moodle › Cursos y alumnos'],
  ['Catálogo › Cursos pendientes', 'Alumnos y campus › Cursos de Moodle › Cursos pendientes'],
  // La conexión del campus lleva a Integraciones › Moodle: en Conexiones serían dos
  // pestañas a la misma pantalla. Va con lo de Moodle, como pidió Diego el 25/11.
  ['Moodle › Conexión del campus', 'Alumnos y campus › Cursos de Moodle › Conexión del campus'],
  // DINERO.
  ['Finanzas › Dashboard', 'Dinero › Resumen › Dashboard'],
  ['Finanzas › Ingresos', 'Dinero › Resumen › Ingresos'],
  ['Finanzas › Egresos', 'Dinero › Resumen › Egresos'],
  ['Finanzas › Cuentas por cobrar', 'Dinero › Cobros › Cuentas por cobrar'],
  ['Finanzas › Impagos y suspensiones', 'Dinero › Cobros › Impagos y suspensiones'],
  ['Finanzas › Disputas de Stripe', 'Dinero › Cobros › Disputas de Stripe'],
  ['Finanzas › Conciliación', 'Dinero › Cobros › Conciliación'],
  ['Finanzas › PayPal y banco', 'Dinero › Cobros › PayPal y banco'],
  ['Finanzas › Pagos Stripe', 'Dinero › Cobros › Pagos Stripe'],
  ['Finanzas › Facturación', 'Dinero › Facturación › Facturación'],
  ['Finanzas › Pendientes de facturar', 'Dinero › Facturación › Pendientes de facturar'],
  ['Finanzas › Facturas de colaboradores', 'Dinero › Facturación › Facturas de colaboradores'],
  ['Finanzas › Cuentas por pagar', 'Dinero › Pagos y equipo › Cuentas por pagar'],
  ['Finanzas › Comisiones', 'Dinero › Pagos y equipo › Comisiones'],
  ['Finanzas › Nóminas', 'Dinero › Pagos y equipo › Nóminas'],
  ['Finanzas › Integraciones', 'Ajustes › Conexiones › Integraciones'],
  // MÁS (plegada).
  ['Catálogo', 'Más › Productos'],
  ['Análisis', 'Más › Informes'],
  // AJUSTES (la rueda del pie).
  ['Conexión › Asignación de leads', 'Ajustes › Reparto de prospectos › Asignación de leads'],
  ['Conexión', 'Ajustes › Conexiones'],
  ['Sistema › Mis preferencias', 'Ajustes › Mi cuenta › Mis preferencias'],
  // AVISOS Y AYUDA: lo que en el PC está en la campana y en la ayuda del pie.
  ['Sistema › Notificaciones', 'Avisos y ayuda › Avisos › Notificaciones'],
  ['Sistema › Mensajes', 'Avisos y ayuda › Avisos › Mensajes'],
  ['Sistema › Novedades', 'Avisos y ayuda › Avisos › Novedades'],
  ['Sistema › Manual del CRM', 'Avisos y ayuda › Ayuda › Manual del CRM'],
  ['Sistema › Soporte', 'Avisos y ayuda › Ayuda › Soporte'],
  ['Sistema', 'Ajustes › Sistema'],
];

/**
 * Direcciones que la lista de cambios aprobados (#230) ya escribió con el nombre de
 * un reparto anterior («Comercial», «Moodle», «Captación y publicidad»…). En el menú
 * no hay ninguna entrada con esa dirección: solo sirven para llevar la foto del menú
 * por perfil a su sitio.
 */
export const NOMBRES_DE_REPARTOS_ANTERIORES = [
  ['Comercial › Ventas', 'Comercial › Ventas › Ventas'],
  ['Comercial › Revisión duplicados', 'Comercial › Clientes › Revisión duplicados'],
  ['Comercial › Buscar duplicados', 'Comercial › Clientes › Buscar duplicados'],
  ['Comercial › Apostillas', 'Comercial › Clientes › Apostillas'],
  ['Hoy › Dashboard', 'Hoy › Hoy › Dashboard'],
  ['Hoy › La cola del día', 'Hoy › Hoy › La cola del día'],
  ['Hoy › Seguimiento de fin de mes', 'Hoy › Hoy › Seguimiento de fin de mes'],
  ['Moodle › Mi campus', 'Alumnos y campus › Mi campus › Mi campus'],
  ['Moodle › Consultas', 'Alumnos y campus › Mi campus › Consultas'],
  ['Moodle › Subir al campus', 'Alumnos y campus › Mi campus › Subir al campus'],
  ['Moodle › Cursos y alumnos', 'Alumnos y campus › Cursos de Moodle › Cursos y alumnos'],
  ['Moodle › Cursos de Moodle', 'Alumnos y campus › Cursos de Moodle › Cursos de Moodle'],
  ['Moodle › Cursos pendientes', 'Alumnos y campus › Cursos de Moodle › Cursos pendientes'],
  ['Moodle › Diplomas', 'Alumnos y campus › Diplomas'],
  ['Académico › Cursos de Moodle', 'Alumnos y campus › Cursos de Moodle › Cursos de Moodle'],
  ['Académico', 'Más › Productos'],
  ['Captación y publicidad › Tráfico orgánico', 'Captación › Formularios y web › Tráfico orgánico'],
  ['Captación y publicidad › Google Analytics', 'Más › Informes › Google Analytics'],
  ['Finanzas › Comisiones de tutores', 'Dinero › Pagos y equipo › Comisiones de tutores'],
  ['Configuración › Integraciones', 'Ajustes › Conexiones › Integraciones'],
  ['Configuración › Asignación de leads', 'Ajustes › Reparto de prospectos › Asignación de leads'],
  ['Configuración › Registro', 'Ajustes › Sistema › Registro'],
  ['Configuración › Correos', 'Ajustes › Sistema › Correos'],
  ['Configuración › Status', 'Ajustes › Sistema › Status'],
  ['Configuración', 'Ajustes › Conexiones'],
];

/** El orden de los bloques. Los que no estén aquí van al final, en su orden. */
export const ORDEN_DE_LOS_BLOQUES = [
  'Hoy', 'Comercial', 'Captación', 'Alumnos y campus', 'Dinero', 'Más',
  'Ajustes', 'Avisos y ayuda',
];

/**
 * El orden de las entradas DENTRO de un bloque («Bloque») y el de las pestañas
 * dentro de una entrada («Bloque › Entrada»), cuando el de las secciones de antes
 * no sirve. La primera pestaña que alguien ve es adonde lleva la entrada. Lo que
 * no esté en la lista va detrás, en su orden.
 */
export const ORDEN_DENTRO_DEL_BLOQUE = {
  Hoy: ['Hoy', 'WhatsApp', 'Tareas'],
  Comercial: ['Prospectos', 'Ventas', 'Links de pago', 'Clientes'],
  Captación: ['Campañas', 'Formularios y web', 'Anuncios'],
  'Alumnos y campus': ['Tutores', 'Mi campus', 'Cursos de Moodle', 'Diplomas'],
  Dinero: ['Resumen', 'Cobros', 'Facturación', 'Pagos y equipo'],
  Más: ['Productos', 'Informes'],
  Ajustes: ['Conexiones', 'Reparto de prospectos', 'Sistema', 'Mi cuenta'],
  'Avisos y ayuda': ['Avisos', 'Ayuda'],
  'Alumnos y campus › Cursos de Moodle': ['Cursos de Moodle', 'Cursos y alumnos', 'Cursos pendientes', 'Conexión del campus'],
  'Dinero › Cobros': ['Cuentas por cobrar', 'Impagos y suspensiones', 'Disputas de Stripe', 'Conciliación', 'PayPal y banco', 'Pagos Stripe'],
  'Comercial › Clientes': ['Clientes', 'Solicitud de admisión', 'Apostillas', 'Revisión duplicados', 'Buscar duplicados'],
  'Más › Productos': ['Productos', 'Árbol de categorías', 'WooCommerce'],
  'Más › Informes': ['Reportes', 'Feedback', 'Google Analytics', 'Actividad de WhatsApp'],
  'Ajustes › Conexiones': ['MCP', 'Lectura de mensajes con IA', 'Conectores', 'Webhooks', 'Integraciones'],
  'Ajustes › Sistema': ['Correos', 'Registro', 'Status', 'Módulos y tareas programadas', 'Solicitudes de cambio'],
  'Avisos y ayuda › Avisos': ['Notificaciones', 'Mensajes', 'Novedades'],
};

const SEP = ' › ';

/** La dirección nueva de una entrada (o la misma si no se mueve). */
/** Dónde se coloca: la regla que mueve esa dirección, o null. */
function reglaDe(direccion, reubicaciones) {
  return reubicaciones.find(([antes]) => direccion === antes || direccion.startsWith(antes + SEP)) || null;
}

export function reubicar(direccion, reubicaciones = [...REUBICACIONES, ...NOMBRES_DE_REPARTOS_ANTERIORES]) {
  for (const [antes, ahora] of reubicaciones) {
    if (direccion === antes) return ahora;
    if (direccion.startsWith(antes + SEP)) return ahora + direccion.slice(antes.length);
  }
  return direccion;
}

/** Una lista de direcciones del menú de antes, en el de ahora (sin repetir). */
export function aplicarReubicaciones(direcciones, reubicaciones = [...REUBICACIONES, ...NOMBRES_DE_REPARTOS_ANTERIORES]) {
  return [...new Set(direcciones.map((d) => reubicar(d, reubicaciones)))];
}

const union = (a, b) => {
  const out = [...new Set([...(a || []), ...(b || [])])];
  return out.length ? out : undefined;
};

/** Lo que una sección o un grupo imponía a lo suyo, puesto en la entrada. */
function heredar(item, { salvoTipo, module } = {}) {
  const out = { ...item };
  const st = union(item.salvoTipo, salvoTipo);
  if (st) out.salvoTipo = st;
  if (module && !item.module) out.module = module;
  return out;
}

/**
 * Las secciones nuevas a partir de las de antes.
 *
 * @param {Array} secciones   las de antes, con sus entradas tal cual
 * @param {Object} bloques    { [nombre]: { icon } } para las secciones nuevas, y
 *                            { ['Bloque › Entrada']: { icon, … } } para las entradas
 *                            nuevas que recogen varias de antes
 */
export function reagruparMenu(secciones, bloques = {}, reubicaciones = REUBICACIONES) {
  const nuevas = new Map();          // nombre → { label, icon, items }
  const deAntes = new Map(secciones.map((s) => [s.label, s]));
  const seccion = (nombre) => {
    if (!nuevas.has(nombre)) {
      const vieja = deAntes.get(nombre);
      nuevas.set(nombre, {
        label: nombre,
        icon: bloques[nombre]?.icon ?? vieja?.icon,
        // Una sección que no cambia de nombre conserva lo suyo; en una nueva,
        // lo que impusiera cada sección de antes va ya en cada entrada.
        ...(vieja?.salvoTipo && !reubicaciones.some(([a]) => a === nombre) ? { salvoTipo: vieja.salvoTipo } : {}),
        // El nombre que ve la tutora redactora («Mis tareas», Diego 24/11): sin esto se perdía al reagrupar.
        ...(vieja?.labelRedactora ? { labelRedactora: vieja.labelRedactora } : {}),
        items: [],
      });
    }
    return nuevas.get(nombre);
  };
  const pendientesDeGrupo = [];      // entradas que van DENTRO de un grupo
  const colocarDespues = [];         // entradas con sitio fijo en su bloque

  for (const s of secciones) {
    // Lo que la sección imponía solo hace falta bajarlo si la entrada se va.
    const imponeSeccion = s.salvoTipo ? { salvoTipo: s.salvoTipo } : {};
    for (const item of s.items) {
      const dir = `${s.label}${SEP}${item.label}`;
      const nueva = reubicar(dir, reubicaciones).split(SEP);
      const seVa = nueva[0] !== s.label;
      // Lo que imponía la sección también baja si la entrada entra en una entrada
      // nueva: el bloque de destino puede llamarse igual y no imponerlo ya
      // («Captación › Email» → «Captación › Campañas › Email»).
      const base = seVa || nueva.length === 3 ? heredar(item, imponeSeccion) : item;

      if (nueva.length === 3) {          // entra en un grupo de otra sección
        pendientesDeGrupo.push({ seccion: nueva[0], grupo: nueva[1], item: { ...base, label: nueva[2] } });
        continue;
      }
      if (!item.children) {
        const destino = seccion(nueva[0]);
        // Si dos entradas de antes acaban en la misma (Ventas), una sola.
        if (!destino.items.some((x) => x.label === nueva[1])) {
          const despuesDe = reglaDe(dir, reubicaciones)?.[2]?.despuesDe;
          if (despuesDe) colocarDespues.push({ seccion: nueva[0], despuesDe, label: nueva[1] });
          destino.items.push({ ...base, label: nueva[1] });
        }
        continue;
      }
      // Un grupo: sus hijos van con él salvo los que tengan otro sitio.
      const quedan = [];
      for (const hijo of item.children) {
        const dirHijo = `${dir}${SEP}${hijo.label}`;
        const nh = reubicar(dirHijo, reubicaciones).split(SEP);
        if (nh.length === 3 && nh[0] === nueva[0] && nh[1] === nueva[1]) { quedan.push({ ...hijo, label: nh[2] }); continue; }
        // Sale del grupo: se lleva lo que le imponía el grupo y, si además
        // cambia de sección, lo que le imponía la sección.
        // Sin icono propio, el del grupo: dentro del grupo lo pintaba así (NavGroup).
        const delGrupo = heredar({ ...hijo, icon: hijo.icon || item.icon }, { salvoTipo: item.salvoTipo, module: item.module });
        const suelto = nh[0] !== s.label || nh.length === 3 ? heredar(delGrupo, imponeSeccion) : delGrupo;
        if (nh.length === 3) pendientesDeGrupo.push({ seccion: nh[0], grupo: nh[1], item: { ...suelto, label: nh[2] } });
        else seccion(nh[0]).items.push({ ...suelto, label: nh[1] });
      }
      seccion(nueva[0]).items.push({ ...base, label: nueva[1], children: quedan });
    }
  }

  for (const p of pendientesDeGrupo) {
    const destino = seccion(p.seccion);
    let grupo = destino.items.find((x) => x.label === p.grupo && x.children);
    // Una entrada nueva que recoge varias de antes (#1441): se declara en `bloques`
    // como «Bloque › Entrada», con su icono y, si las tiene, sus pestañas de más.
    // No lleva permiso propio: se ve si se ve alguna de las suyas (`agrupa`).
    const declarada = bloques[`${p.seccion}${SEP}${p.grupo}`];
    if (!grupo && declarada) {
      grupo = { ...declarada, label: p.grupo, agrupa: true, children: [] };
      destino.items.push(grupo);
    }
    if (!grupo) throw new Error(`bloquesDelMenu: no existe el grupo «${p.seccion}${SEP}${p.grupo}» para «${p.item.label}»`);
    // Si dos entradas de antes acaban en la misma pestaña (Ventas), una sola.
    if (grupo.children.some((x) => x.label === p.item.label)) continue;
    // Lo que el grupo ya impone a sus hijos no hace falta repetirlo, pero tampoco estorba.
    grupo.children.push(p.item);
  }

  for (const c of colocarDespues) {
    const items = seccion(c.seccion).items;
    const i = items.findIndex((x) => x.label === c.label);
    const [entrada] = items.splice(i, 1);
    const ancla = items.findIndex((x) => x.label === c.despuesDe);
    if (ancla < 0) throw new Error(`bloquesDelMenu: «${c.seccion}${SEP}${c.despuesDe}» no existe para colocar «${c.label}»`);
    items.splice(ancla + 1, 0, entrada);
  }

  for (const [donde, labels] of Object.entries(ORDEN_DENTRO_DEL_BLOQUE)) {
    // «Bloque» ordena sus entradas; «Bloque › Entrada», las pestañas de esa entrada.
    const [bloque, entrada] = donde.split(SEP);
    const s = nuevas.get(bloque);
    const lista = entrada ? s?.items.find((x) => x.label === entrada)?.children : s?.items;
    if (!lista) continue;
    const pos = (it) => {
      const i = labels.indexOf(it.label);
      return i < 0 ? labels.length : i;
    };
    // `sort` es estable: lo que no está en la lista conserva su orden.
    lista.sort((a, b) => pos(a) - pos(b));
  }

  const orden = (n) => {
    const i = ORDEN_DE_LOS_BLOQUES.indexOf(n);
    return i < 0 ? ORDEN_DE_LOS_BLOQUES.length : i;
  };
  return [...nuevas.values()]
    .filter((s) => s.items.length > 0)
    .sort((a, b) => orden(a.label) - orden(b.label));
}
