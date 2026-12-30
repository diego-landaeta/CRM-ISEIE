import { conPantalla } from '../../shared/config/modulosPantalla.js';

/** El interruptor, apagado de serie: Configuración › Módulos y tareas programadas. */
export const INTERRUPTOR = 'REVISION_FORMULARIOS_ACTIVA';
export const revisionActiva = () => conPantalla(INTERRUPTOR, () => /^(true|1)$/i.test(String(process.env[INTERRUPTOR] || '').trim()));

/** Los destinatarios (Configuración › Avisos del sistema). Vacío: los super admin. */
export const DESTINATARIOS = 'REVISION_FORMULARIOS_EMAIL';
