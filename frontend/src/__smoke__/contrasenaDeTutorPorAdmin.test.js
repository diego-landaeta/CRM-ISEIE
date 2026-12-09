import { describe, it, expect } from 'vitest';
import { esCuentaDeTutor } from '@/shared/lib/cuentaDeTutor';

// Diego, 09/12/2026: «los admin no pueden cambiar la contraseña (cuando sí deben)».
// En Usuarios, el admin ve «Reiniciar contraseña» en la ficha de un tutor o de una
// tutora redactora de sus campus; en la de una gestora o un admin, no.
describe('a quién le pone contraseña un admin', () => {
  it('al tutor y a la tutora redactora, también por un rol extra', () => {
    expect(esCuentaDeTutor({ role: 'tutor' })).toBe(true);
    expect(esCuentaDeTutor({ role: 'tutor_redactor', roles_extra: [] })).toBe(true);
    expect(esCuentaDeTutor({ role: 'colaborador', roles_extra: ['tutor'] })).toBe(true);
  });

  it('a nadie más, ni a un tutor que además dirige', () => {
    expect(esCuentaDeTutor({ role: 'gestor' })).toBe(false);
    expect(esCuentaDeTutor({ role: 'admin', roles_extra: ['tutor'] })).toBe(false);
    expect(esCuentaDeTutor({ role: 'tutor', roles_extra: ['soporte'] })).toBe(false);
    expect(esCuentaDeTutor(null)).toBe(false);
  });
});
