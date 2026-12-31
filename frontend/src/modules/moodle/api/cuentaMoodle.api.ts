import client from '@/shared/api/client';

/* ─── Cuenta de Moodle por campus, en la ficha (CRM-ISEIE#882) ─────────────────── */

/** enlazada · pendiente (su correo no es usuario del campus) · sin_cuenta (aún sin comprobar o sin cuenta). */
export type EstadoCuentaMoodle = 'enlazada' | 'pendiente' | 'sin_cuenta';

export interface CuentaMoodleEnlazada {
  id: number;
  nombre: string | null;
  /** El usuario de Moodle: solo si el servicio del campus lo deja ver. */
  usuario: string | null;
  email: string | null;
  suspendido: boolean;
}

export interface CampusCuentaMoodle {
  project_id: number;
  campus: string;
  /** Si es un campus de quien mira: solo en esos se enlaza o desenlaza. */
  gestionable: boolean;
  estado: EstadoCuentaMoodle;
  moodle_user_id: number | null;
  cuenta: CuentaMoodleEnlazada | null;
  aviso: string | null;
  error: string | null;
  admin_sitio_excepcion: boolean;
  admin_sitio_excepcion_at: string | null;
  admin_sitio_excepcion_por: string | null;
  /** Con la excepción: si el campus la deja responder y corregir desde el CRM. */
  admin_sitio_permitida?: boolean;
  /** En cuántos cursos tiene un rol de tutora y en cuántos está (#1394). null = no se sabe. */
  cursos_tutora?: number | null;
  cursos_matriculada?: number | null;
  /** Tutora con la cuenta enlazada y activa, pero sin ningún curso como profesora. */
  sin_cursos?: boolean;
}

export interface CuentasMoodleDeLaFicha {
  /** false: esa persona no usa «Mi campus» y no hay nada que enlazar. */
  aplica: boolean;
  campus: CampusCuentaMoodle[];
  admin_del_sitio?: boolean;
}

/** Una cuenta de Moodle encontrada. Buscando por nombre o usuario vienen también `usuario` y `admin_del_sitio`. */
export interface CuentaMoodleEncontrada {
  id: number; nombre: string | null; email: string | null; suspendido: boolean; usuario?: string | null; admin_del_sitio?: boolean;
}

export async function getCuentasMoodle(userId: number): Promise<CuentasMoodleDeLaFicha> {
  const res = await client.get(`/users/${userId}/moodle-campus`);
  if (!res.success) throw new Error(res.error || 'No se pudo cargar la cuenta de Moodle');
  return res.data;
}

export async function buscarCuentaMoodle(userId: number, projectId: number, correo: string): Promise<CuentaMoodleEncontrada | null> {
  const res = await client.get(`/users/${userId}/moodle-campus/${projectId}/buscar-cuenta?q=${encodeURIComponent(correo)}`);
  if (!res.success) throw new Error(res.error || 'No se pudo buscar la cuenta');
  return res.data ?? null;
}

/** Por nombre, usuario o parte del correo: solo cuentas que dan clase en ese campus, diez como mucho. */
export async function buscarCuentasMoodle(userId: number, projectId: number, texto: string): Promise<{ cuentas: CuentaMoodleEncontrada[]; hay_mas: boolean }> {
  const res = await client.get(`/users/${userId}/moodle-campus/${projectId}/buscar-cuentas?q=${encodeURIComponent(texto)}`);
  if (!res.success) throw new Error(res.error || 'No se pudo buscar la cuenta');
  return res.data;
}

/** «Que pueda responder y corregir desde el CRM», con la cuenta de administración del sitio. */
export async function permitirResponderMoodle(userId: number, projectId: number, permitir: boolean): Promise<CuentasMoodleDeLaFicha> {
  const res = await client.post(`/users/${userId}/moodle-campus/${projectId}/responder`, { permitir });
  if (!res.success) throw new Error(res.error || 'No se pudo cambiar');
  return res.data;
}

/** Con `excepcionAdminDelSitio`, la cuenta de administración del sitio, confirmada en la ficha. */
export async function enlazarCuentaMoodle(
  userId: number, projectId: number, moodleUserId: number, excepcionAdminDelSitio = false,
): Promise<CuentasMoodleDeLaFicha> {
  const res = await client.post(`/users/${userId}/moodle-campus/${projectId}/vincular`,
    excepcionAdminDelSitio ? { moodleUserId, excepcionAdminDelSitio: true } : { moodleUserId });
  if (!res.success) throw new Error(res.error || 'No se pudo enlazar la cuenta');
  return res.data;
}

export async function desenlazarCuentaMoodle(userId: number, projectId: number): Promise<CuentasMoodleDeLaFicha> {
  const res = await client.post(`/users/${userId}/moodle-campus/${projectId}/desvincular`, {});
  if (!res.success) throw new Error(res.error || 'No se pudo desenlazar la cuenta');
  return res.data;
}
