/**
 * ¿Le puede poner contraseña un admin? Solo a un tutor o tutora redactora (por su
 * rol o por un rol extra) que no tenga además un rol de dirección. Es la misma
 * regla que aplica el servidor en PATCH /users/:id/password (Diego, 09/12/2026:
 * «los admin no pueden cambiar la contraseña, cuando sí deben»).
 */
export function esCuentaDeTutor(u: { role?: string; roles_extra?: string[] | null } | null | undefined) {
  if (!u) return false;
  const suyos = [u.role, ...(u.roles_extra || [])];
  return suyos.some((r) => r === 'tutor' || r === 'tutor_redactor')
    && !suyos.some((r) => r === 'superadmin' || r === 'admin' || r === 'soporte');
}
