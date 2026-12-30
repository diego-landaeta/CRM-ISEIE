import { useAuth } from '@/contexts/AuthContext';
import { SOLO_EN_PRUEBAS } from './enPruebas';

/**
 * ¿Se ven las pantallas de Certifex (Matrículas → Certificaciones y Diplomas)?
 *
 * Es el espejo de CERTIFEX_PANEL del servidor (#892, gemela de CRM#1278): sin
 * aprobar, esas rutas ni siquiera existen.
 *
 * Antes era una constante de compilación (`VITE_CERTIFEX_PANEL`, `npm run
 * build`): cambiarla pedía volver a construir el frontal de ese entorno.
 * Ahora lo dice el servidor: `/auth/me` manda `user.funciones.certifex_panel`,
 * que es lo mismo que decide `certifexPanelActivo()` en sus rutas. Basta con
 * CERTIFEX_PANEL=1 en el `.env` de producción y reiniciar la API.
 *
 * En /testeo y en local sigue encendido de entrada, sin esperar a `/auth/me`
 * (`VITE_CERTIFEX_PANEL=0` lo fuerza apagado también ahí, para probar esa
 * pantalla). `VITE_CERTIFEX_PANEL` queda solo de respaldo mientras todos los
 * sitios que lo leían pasan al servidor (ver Sidebar.jsx).
 *
 * Solo enseña u oculta las pantallas. Lo que de verdad conecta es el `.env` del backend
 * (CERTIFEX_API_URL, CERTIFEX_CRM_CLAVE, CERTIFEX_WEBHOOK_SECRETO): con el panel
 * encendido y el backend sin configurar, la pantalla dice «Certifex no está conectado».
 * Guía de enlace: docs/README.md, «Certifex: enlace en producción».
 */
const valorAlCompilar = String(import.meta.env.VITE_CERTIFEX_PANEL ?? '').trim().toLowerCase();

export const CERTIFEX_PANEL_AL_COMPILAR: boolean = ['1', 'true', 'si', 'sí'].includes(valorAlCompilar)
  ? true
  : ['0', 'false', 'no'].includes(valorAlCompilar)
    ? false
    : SOLO_EN_PRUEBAS;

/** Encendido al compilar (ver arriba), o si el servidor lo tiene aprobado. */
export function certifexPanelEncendido(delServidor?: boolean | null): boolean {
  return CERTIFEX_PANEL_AL_COMPILAR || delServidor === true;
}

/**
 * El interruptor, para una pantalla: lee `user.funciones.certifex_panel` de la
 * sesión. Sin sesión todavía (o un servidor anterior a la #892, que no lo
 * manda), lo que se sabe al compilar, que es lo que valía antes.
 */
export function useCertifexPanel(): boolean {
  const { user } = useAuth() as { user?: { funciones?: { certifex_panel?: boolean | null } | null } | null };
  return certifexPanelEncendido(user?.funciones?.certifex_panel);
}
