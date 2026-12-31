import type { RecorridoCobros } from '@/shared/lib/recorridosCobros';
import { FINAL_RECORRIDO as FINAL, anclaje } from '@/shared/lib/recorridosComun';

/**
 * LOS RECORRIDOS DE LA 3.1.37 (Diego, 29/12: «falta el cómo hacerlo, y en el CRM
 * debe estar el recorrido con eso»): la app de WhatsApp, la conexión de Claude,
 * el teléfono, el envío de enlaces y las prioridades de la IA (aparte de «La cola
 * del día», para que ninguno pase de 8 pasos).
 *
 * Se suman a `RECORRIDOS_COBROS`. Solo importa TIPOS de allí (sin ciclo).
 */
export type IdRecorridoNovedades3137 = 'app-whatsapp' | 'lectura-mensajes' | 'telefono' | 'envio-enlaces' | 'prioridades-ia';

type Recorrido3137 = Omit<RecorridoCobros, 'id'> & { id: IdRecorridoNovedades3137 };

export const RECORRIDOS_NOVEDADES_3137: Record<IdRecorridoNovedades3137, Recorrido3137> = {
  'app-whatsapp': {
    id: 'app-whatsapp',
    rutas: ['/whatsapp/app-escritorio'],
    titulo: 'Instalar la app de WhatsApp',
    permiso: 'whatsapp.usar',
    pantalla: ['modules/whatsapp/pages/AppEscritorioPage.tsx'],
    pasos: [
      { titulo: 'La app de WhatsApp', texto: 'Es obligatoria para todo el equipo comercial y se instala una sola vez. Ten a mano el móvil del trabajo. Son {pasos} pasos.' },
      { donde: anclaje('app-wa-descargar'), titulo: 'Descárgala e instálala', texto: 'Pulsa «Descargar para Windows», abre el archivo y sigue la instalación. No pide permisos de administrador.' },
      { donde: anclaje('app-wa-sesion'), titulo: 'Entra con tu cuenta del CRM', texto: 'En la app, elige tu CRM y entra con el mismo correo y contraseña que usas aquí.' },
      { donde: anclaje('app-wa-qr'), titulo: 'Escanea el QR', texto: 'En la app, marca «Acepto» y pulsa «Conectar». En el móvil: WhatsApp › Dispositivos vinculados › Vincular un dispositivo. Siempre el número del trabajo, nunca el personal.' },
      { donde: anclaje('app-wa-estado'), titulo: 'Comprueba que va', texto: 'Aquí ves si tu app está conectada, con qué número y su última señal. Si algo falla, sale el motivo.' },
      { donde: anclaje('app-wa-equipo'), permiso: 'whatsapp.supervisar', titulo: 'Cómo va el equipo', texto: 'Quién la tiene conectada y a quién le falta.' },
      { titulo: 'Y listo', texto: FINAL },
    ],
  },
  'lectura-mensajes': {
    id: 'lectura-mensajes',
    rutas: ['/conexion/lectura-mensajes'],
    titulo: 'Conectar Claude con tu empresa',
    permiso: 'connectors.view',
    pantalla: ['modules/lectura-mensajes/pages/LecturaMensajesPage.tsx'],
    pasos: [
      { titulo: 'Un Claude por empresa', texto: 'Lo conecta una sola persona por empresa y se hace una vez. Son {pasos} pasos. Los del 2 al 5 de la pantalla salen al elegir la empresa.' },
      { donde: anclaje('lectura-paso-1'), titulo: 'Elige la empresa', texto: 'Una sola. Ese Claude no podrá leer los chats de ninguna otra.' },
      { donde: anclaje('lectura-paso-2'), titulo: 'Conecta Claude', texto: 'Pulsa «Crear la URL» y cópiala: solo se ve una vez y no se comparte. Pégala en Claude › Ajustes › Conectores y vuelve para autorizarla en Ajustes › Conexiones › MCP.' },
      { donde: anclaje('lectura-paso-3'), titulo: 'Descarga las instrucciones', texto: 'Le dicen a Claude qué leer, qué guardar y qué no puede hacer. Ahí están los criterios de prioridad, y puedes cambiarlos.' },
      { donde: anclaje('lectura-paso-4'), titulo: 'Programa la tarea', texto: 'En Claude Code › Tareas programadas, crea una, pega las instrucciones y copia el horario de aquí. Funciona con el ordenador apagado.' },
      { donde: anclaje('lectura-paso-5'), titulo: 'Comprueba que funciona', texto: 'Al día siguiente, aquí sale cuántos chats ha leído. Los pendientes y las prioridades están en la Cola del día.' },
      { titulo: 'Y listo', texto: FINAL },
    ],
  },
  telefono: {
    id: 'telefono',
    rutas: [],
    titulo: 'Llamar desde el CRM',
    permiso: 'zadarma.llamar',
    pantalla: ['modules/zadarma/components/BotonTelefono.tsx', 'modules/zadarma/components/TelefonoZadarma.tsx'],
    pasos: [
      { titulo: 'Llamar desde el CRM', texto: 'Se habla con el micrófono del ordenador y la llamada queda a tu nombre. Son {pasos} pasos.' },
      { titulo: 'A un prospecto', texto: 'Abre su ficha y pulsa «Zadarma», junto a su teléfono. La primera vez, el navegador te pide permiso para el micrófono: acéptalo.' },
      { donde: anclaje('telefono-boton'), titulo: 'A cualquier otro número', texto: 'Pulsa el teléfono, escribe el número y llama. Si otra persona está usando la línea, te avisa cuando quede libre.' },
      { titulo: 'Tu historial', texto: 'En el teléfono, la pestaña «Historial» guarda tus llamadas, con su duración. Desde ahí puedes volver a llamar.' },
      { titulo: 'Si llamas desde otra aplicación', texto: 'Apúntala antes de media hora: en la ficha del prospecto, «Registrar interacción». En unos 10 minutos queda a tu nombre. Si no la apuntas, no cuenta en tus informes.' },
      { titulo: 'Y listo', texto: FINAL },
    ],
  },
  'prioridades-ia': {
    id: 'prioridades-ia',
    rutas: ['/leads/cola'],
    titulo: 'Prioridades según la IA',
    permiso: 'proceso.view',
    pantalla: ['modules/proceso/pages/ColaDelDiaPage.tsx', 'modules/proceso/components/PrioridadesIA.tsx', 'modules/whatsapp/components/SeguimientoWhatsapp.tsx'],
    pasos: [
      { titulo: 'A quién atender primero', texto: 'Cada mañana, Claude ordena tu cola y dice por qué. Sale cuando tu empresa tiene Claude conectado. Son {pasos} pasos.' },
      { donde: anclaje('cola-whatsapp'), titulo: 'El WhatsApp de hoy', texto: 'A quién contestar y a quién volver a escribir, con una propuesta. El CRM no envía nada: lo escribes tú.' },
      { donde: anclaje('cola-ia-pestanas'), titulo: 'Dos listas', texto: '«Prioridades según la IA» es la ordenada. «Toda la cola» es la de siempre, con sus filtros.' },
      { donde: anclaje('cola-ia-primera'), titulo: 'Empieza por aquí', texto: 'La persona más urgente, por qué y qué hacer. «Atender» abre su panel. Al apuntar el contacto, sale de la lista.' },
      { donde: anclaje('cola-ia-niveles'), titulo: 'Y después, los demás', texto: 'Agrupados por prioridad. Pulsa una persona para abrirla. Es una propuesta: tú decides a quién llamas.' },
      { titulo: 'Y listo', texto: FINAL },
    ],
  },
  'envio-enlaces': {
    id: 'envio-enlaces',
    rutas: ['/accounting/facturas-colaboradores'],
    titulo: 'Enviar los enlaces de facturas',
    permiso: 'facturas_colaborador.gestionar',
    pantalla: ['modules/facturas-colaborador/pages/FacturasColaboradoresPage.tsx', 'modules/facturas-colaborador/components/EnvioDelMes.tsx'],
    pasos: [
      { titulo: 'El envío del mes', texto: 'Quién va a recibir su enlace para subir la factura y cuándo sale. Si no tocas nada, sale solo el último día del mes a las 10:00 de Madrid. Son {pasos} pasos.' },
      { donde: anclaje('facturas-colab-pestanas'), titulo: 'La pestaña', texto: 'Todo se hace en «Envío de enlaces». Si no estás en ella, púlsala y vuelve a abrir este recorrido.' },
      { donde: anclaje('envio-empresa'), titulo: 'Cada empresa, con su fecha', texto: 'Cuándo salen los de esa empresa, cuántos faltan y cuántos se han enviado.' },
      { donde: anclaje('envio-fecha'), titulo: 'Cambiar la fecha', texto: 'Pulsa, elige el día y la hora de Madrid y dale a «Guardar fecha». Solo vale para este mes y esta empresa.' },
      { donde: anclaje('envio-personas'), titulo: 'Persona a persona', texto: '«Este mes no» deja a alguien fuera solo este mes, sin darle de baja; «Volver a incluir» lo deshace. «Enviar ahora» se lo manda solo a esa persona.' },
      { donde: anclaje('envio-ahora'), titulo: 'Enviar a todos los que faltan', texto: 'Antes te enseña la lista para confirmar. Quien ya lo tiene no lo recibe otra vez.' },
      { titulo: 'Y listo', texto: FINAL },
    ],
  },
};
