import { describe, expect, it } from 'vitest';
import { resumenDelEnvio, textoYaLoTenian, YA_LO_TENIA, yaLoTenia } from './envioEnLote';

/**
 * #1611 · «Enviar al alumno» pide a Certifex que no mande lo que el alumno ya tenía
 * (`soloSinEnviar`). Lo que Certifex no vuelve a mandar (`omitido`) no es un error: la pantalla
 * dice «ya se le había enviado» (o «ya se le entregó desde Certifex»), en la fila y en el
 * resumen del lote, y lo cuenta aparte de lo que no se pudo enviar.
 */
describe('#1611 · lo que el alumno ya tenía', () => {
  it('la línea de cada diploma dice que ya lo tenía y cómo mandarlo otra vez, no «error»', () => {
    expect(YA_LO_TENIA.ya_enviado).toMatch(/^Ya se le había enviado: no se le ha vuelto a mandar/);
    expect(YA_LO_TENIA.entregado).toMatch(/^Ya se le entregó desde Certifex: no se le ha vuelto a mandar/);
    for (const t of Object.values(YA_LO_TENIA)) {
      expect(t).toMatch(/«Reenviar»/);
      expect(t).not.toMatch(/error/i);
    }
  });

  it('solo «ya_enviado» y «entregado» son «ya lo tenía»; los demás motivos del lote no', () => {
    expect(yaLoTenia('ya_enviado')).toBe(true);
    expect(yaLoTenia('entregado')).toBe(true);
    for (const m of ['sin_correo', 'fuera_del_crm', 'revocado', 'anulado', 'en_curso', 'no_encontrado', undefined, null, '']) {
      expect(yaLoTenia(m)).toBe(false);
    }
  });

  it('la cabecera de la lista, en singular y en plural', () => {
    expect(textoYaLoTenian(1)).toBe('1 ya lo tenía: no se le ha vuelto a mandar');
    expect(textoYaLoTenian(3)).toBe('3 ya lo tenían: no se les ha vuelto a mandar');
  });
});

describe('#1611 · el aviso al acabar el envío', () => {
  it('en la fila: uno que ya se le había enviado no sale como fallo', () => {
    expect(resumenDelEnvio({ enviados: 0, yaLoTenian: ['ya_enviado'], sinEnviar: 0 })).toEqual({
      title: 'Ya se le había enviado',
      description: 'No se le ha vuelto a mandar. Para mandarlo otra vez, «Reenviar».',
      destructive: false,
    });
  });

  it('en la fila: uno que entregó el panel de Certifex lo dice así', () => {
    const r = resumenDelEnvio({ enviados: 0, yaLoTenian: ['entregado'], sinEnviar: 0 });
    expect(r.title).toBe('Ya se le entregó desde Certifex');
    expect(r.destructive).toBe(false);
  });

  it('en el lote: cuenta aparte lo enviado, lo que ya tenían y lo que no salió', () => {
    expect(resumenDelEnvio({ enviados: 3, yaLoTenian: ['ya_enviado', 'entregado'], sinEnviar: 1 })).toEqual({
      title: '3 diplomas enviados al alumno',
      description: '2 ya lo tenían: no se les ha vuelto a mandar. 1 sin enviar: el motivo, en pantalla.',
      destructive: false,
    });
    expect(resumenDelEnvio({ enviados: 1, yaLoTenian: ['ya_enviado'], sinEnviar: 0 }).description)
      .toBe('1 ya lo tenía: no se le ha vuelto a mandar.');
  });

  it('en el lote: si todos lo tenían ya, no es un fallo', () => {
    const r = resumenDelEnvio({ enviados: 0, yaLoTenian: ['ya_enviado', 'ya_enviado', 'entregado'], sinEnviar: 0 });
    expect(r.title).toBe('Ya lo tenían: ninguno de los 3 se ha vuelto a mandar');
    expect(r.destructive).toBe(false);
  });

  it('ninguno enviado y alguno que ya lo tenía, con fallos: no es todo error', () => {
    const r = resumenDelEnvio({ enviados: 0, yaLoTenian: ['ya_enviado'], sinEnviar: 2 });
    expect(r.title).toBe('0 diplomas enviados al alumno');
    expect(r.description).toBe('1 ya lo tenía: no se le ha vuelto a mandar. 2 sin enviar: el motivo, en pantalla.');
    expect(r.destructive).toBe(false);
  });

  it('como antes: todo enviado, sin descripción; nada enviado y todo fallido, en rojo', () => {
    expect(resumenDelEnvio({ enviados: 2, yaLoTenian: [], sinEnviar: 0 })).toEqual({ title: '2 diplomas enviados al alumno', description: undefined, destructive: false });
    expect(resumenDelEnvio({ enviados: 1, yaLoTenian: [], sinEnviar: 0 }).title).toBe('1 diploma enviado al alumno');
    expect(resumenDelEnvio({ enviados: 0, yaLoTenian: [], sinEnviar: 2 })).toEqual({
      title: '0 diplomas enviados al alumno', description: '2 sin enviar: el motivo, en pantalla.', destructive: true,
    });
  });
});
