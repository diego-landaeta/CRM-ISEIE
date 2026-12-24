import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * #869 · El aviso de verdad sale con el remitente de la pantalla.
 *
 * «Con el ajuste puesto, el aviso sale y se contesta a ese buzón (`replyTo`).
 *  Sin él, sale como hoy.»
 *
 * Sin base y SIN MANDAR NADA, como avisarAlTutor.test.js: la base y `sendEmail`
 * están doblados, y se mira con qué se llama a `sendEmail`.
 */

vi.mock('../src/modules/permissions/permissions.service.js', () => import('./helpers/permisosSinBase.js'));

const h = vi.hoisted(() => ({ empresas: [], remitentes: [], marca: null }));

const sendEmail = vi.fn(async () => ({ sent: true, messageId: '<m@brevo>' }));
vi.mock('../src/shared/services/brevo.service.js', () => ({ sendEmail: (...a) => sendEmail(...a) }));
vi.mock('../src/shared/config/frenoTutores.js', () => ({ noEscribirATutores: () => false }));

const query = vi.fn(async (sql) => {
  const s = String(sql);
  if (s.includes('FROM aviso_tutor_remitentes')) return { rows: h.remitentes };
  if (s.includes('invoice_issuers')) return { rows: h.empresas };
  return { rows: [] };
});
const cliente = {
  query: vi.fn(async (sql) => (String(sql).includes('INSERT INTO tutor_avisos_comisiones')
    ? { rows: [{ id: 1, enviado_at: '2026-12-01T09:00:00.000Z' }] } : { rows: [] })),
  release: vi.fn(),
};
vi.mock('../src/shared/config/db.js', () => ({ query: (...a) => query(...a), getClient: vi.fn(async () => cliente) }));

const h2 = vi.hoisted(() => ({ resumen: [], lineas: [] }));
vi.mock('../src/modules/tutores/tutor.model.js', () => ({
  resumenComisiones: vi.fn(async () => h2.resumen),
  comisiones: vi.fn(async () => h2.lineas),
}));
vi.mock('../src/shared/services/marca.service.js', async () => {
  const real = await vi.importActual('../src/shared/services/marca.service.js');
  return { ...real, marcaDeLosCampus: vi.fn(async () => h.marca) };
});

const aviso = await import('../src/modules/tutores/avisarTutor.js');
const { remitenteDelAviso, deLaPantalla, explicarPrueba } = await import('../src/modules/tutores/avisoTutorRemitente.js');

const CEDIA = {
  project_id: 5, issuer_id: 1, razon_social: 'CEDIA SL', alias: 'CEDIA', nif: 'B00000000',
  direccion: 'Calle 1', cp: '46000', ciudad: 'Valencia', pais: 'España', email: 'facturacion@cedia.test',
};
const ICTESS = { ...CEDIA, project_id: 8, issuer_id: 2, razon_social: 'Ictess SL', alias: 'Ictess', email: 'admin@ictess.test' };
const linea = (o) => ({ id: 1, periodo: '2026-11', estado: 'pendiente', importe: '10', formacion: 'Curso', project_id: 5, proyecto: 'Psiko', ...o });

beforeEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.stubEnv('AVISO_TUTOR_FROM', '');
  vi.stubEnv('AVISO_TUTOR_FROM_NAME', '');
  h2.resumen = [{ periodo: '2026-11', tutor_id: 3, tutor: 'Lola', tutor_email: 'lola@prueba.local', tutor_iban: 'ES00', pendiente: '10' }];
  h2.lineas = [linea({ id: 11 })];
  h.empresas = [CEDIA];
  h.remitentes = [];
  h.marca = { id: 5, nombre: 'Psiko Aprende', slug: 'psiko' };
});

const mandar = () => aviso.avisar({ tutorId: 3, periodo: '2026-11', userId: 1 });

describe('#869 · el aviso, con lo de la pantalla', () => {
  it('con el buzón y el nombre puestos: sale de ese buzón, con ese nombre, y se contesta a él', async () => {
    h.remitentes = [{ issuer_id: 1, email: 'facturas@pantalla.test', nombre: 'CEDIA · Facturas' }];
    await mandar();
    expect(sendEmail.mock.calls[0][0]).toMatchObject({
      fromEmail: 'facturas@pantalla.test', replyTo: 'facturas@pantalla.test', fromName: 'CEDIA · Facturas',
    });
  });

  it('la pantalla manda sobre AVISO_TUTOR_FROM / _NAME del .env', async () => {
    vi.stubEnv('AVISO_TUTOR_FROM', 'facturas@servidor.test');
    vi.stubEnv('AVISO_TUTOR_FROM_NAME', 'Del servidor');
    h.remitentes = [{ issuer_id: 1, email: 'facturas@pantalla.test', nombre: 'De la pantalla' }];
    await mandar();
    expect(sendEmail.mock.calls[0][0]).toMatchObject({ fromEmail: 'facturas@pantalla.test', fromName: 'De la pantalla' });
  });

  it('sin nada en la pantalla, sale como hoy: el .env si está…', async () => {
    vi.stubEnv('AVISO_TUTOR_FROM', 'facturas@servidor.test');
    vi.stubEnv('AVISO_TUTOR_FROM_NAME', 'Del servidor');
    await mandar();
    expect(sendEmail.mock.calls[0][0]).toMatchObject({ fromEmail: 'facturas@servidor.test', replyTo: 'facturas@servidor.test', fromName: 'Del servidor' });
  });

  it('…y si no, el correo de la empresa y «<marca> · Facturación»', async () => {
    await mandar();
    expect(sendEmail.mock.calls[0][0]).toMatchObject({
      fromEmail: 'facturacion@cedia.test', replyTo: 'facturacion@cedia.test', fromName: 'Psiko Aprende · Facturación',
    });
  });

  it('la vista previa dice con qué remitente sale y de dónde viene', async () => {
    h.remitentes = [{ issuer_id: 1, email: 'facturas@pantalla.test', nombre: null }];
    const p = await aviso.previsualizar({ tutorId: 3, periodo: '2026-11' });
    expect(p.remitente).toEqual({
      email: 'facturas@pantalla.test', nombre: 'Psiko Aprende · Facturación', origenEmail: 'pantalla', origenNombre: 'marca',
    });
  });

  it('dos empresas y el buzón puesto solo en una: no se manda la factura de la otra a ese buzón', async () => {
    h.empresas = [CEDIA, ICTESS];
    h2.lineas = [linea({ id: 11 }), linea({ id: 12, project_id: 8, proyecto: 'Ictess' })];
    h.remitentes = [{ issuer_id: 1, email: 'facturas@pantalla.test', nombre: null }];
    await mandar();
    // Como hoy con dos empresas de correos distintos: sin buzón propio.
    expect(sendEmail.mock.calls[0][0].fromEmail).toBeUndefined();
  });

  it('dos empresas con el mismo buzón puesto: ese', async () => {
    h.empresas = [CEDIA, ICTESS];
    h2.lineas = [linea({ id: 11 }), linea({ id: 12, project_id: 8, proyecto: 'Ictess' })];
    h.remitentes = [
      { issuer_id: 1, email: 'comun@grupo.test', nombre: null },
      { issuer_id: 2, email: 'COMUN@grupo.test', nombre: null },
    ];
    await mandar();
    expect(sendEmail.mock.calls[0][0]).toMatchObject({ fromEmail: 'comun@grupo.test', replyTo: 'comun@grupo.test' });
  });
});

describe('#869 · las piezas, sueltas', () => {
  it('deLaPantalla ignora las líneas sin empresa', () => {
    const grupos = [{ empresa: { remitente: { email: 'a@b.test' } } }, { empresa: null }];
    expect(deLaPantalla(grupos, 'email')).toBe('a@b.test');
    expect(deLaPantalla([{ empresa: null }], 'email')).toBeUndefined();
  });

  it('remitenteDelAviso sin empresa ni .env: sin buzón, con la marca', () => {
    expect(remitenteDelAviso({ grupos: [{ empresa: null }] }, { marcaNombre: null, env: {} }))
      .toEqual({ email: undefined, nombre: 'Facturación', origenEmail: 'marca', origenNombre: 'marca' });
  });

  it('explicarPrueba: Brevo sin la API key, en castellano', () => {
    expect(explicarPrueba({ sent: false, reason: 'NO_API_KEY' }, { buzon: 'a@b.test', para: 'yo@b.test' }).mensaje)
      .toBe('No hay clave de Brevo configurada en este entorno.');
  });
});
