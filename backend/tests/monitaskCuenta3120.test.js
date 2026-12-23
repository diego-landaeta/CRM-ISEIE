import { describe, it, expect } from 'vitest';

/** Monitask: con qué cuenta se entró en cada sociedad (Diego, 23/12/2026). Sin base. */
const { encrypt } = await import('../src/shared/utils/crypto.js');
const { cuentaDe } = await import('../src/modules/monitask/monitask.service.js');
const { urlDeAutorizacion } = await import('../src/modules/monitask/monitask.client.js');

const fila = (token) => {
  const t = encrypt(token);
  return { access_cifrado: t.encrypted, access_iv: t.iv, access_tag: t.authTag };
};
const jwtDe = (carga) => `x.${Buffer.from(JSON.stringify(carga)).toString('base64url')}.y`;

describe('Monitask: la cuenta de cada conexión', () => {
  it('sale del token: su correo y su empresa allí', () => {
    expect(cuentaDe(fila(jwtDe({ email: 'a@b.test', CompanyId: 7 })))).toEqual({ correo: 'a@b.test', empresa: '7' });
  });
  it('sin token, o con uno que no se puede leer, nada: la tarjeta no falla', () => {
    expect(cuentaDe(null)).toBeNull();
    expect(cuentaDe(fila('no-es-un-jwt'))).toBeNull();
  });
  it('al conectar siempre se pide entrar: no se reutiliza la sesión de otra empresa', () => {
    const u = new URL(urlDeAutorizacion({ clientId: 'c', redirectUri: 'https://x.test/v', state: 's' }));
    expect(u.searchParams.get('prompt')).toBe('login');
  });
});
