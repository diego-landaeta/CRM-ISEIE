import { describe, it, expect } from 'vitest';
import { hostDeEntrada } from './entrada';

describe('la web por la que entró un prospecto', () => {
  it('solo el host, sin www ni mayúsculas', () => {
    expect(hostDeEntrada('https://mxn.iseie.com/curso/x?utm_source=meta')).toBe('mxn.iseie.com');
    expect(hostDeEntrada('https://WWW.FonoAprende.com/')).toBe('fonoaprende.com');
  });
  it('la de la ficha primero; si no hay, la del origen', () => {
    expect(hostDeEntrada(null, 'https://cl.fonoaprende.com/')).toBe('cl.fonoaprende.com');
    expect(hostDeEntrada('https://iseie.com/', 'https://cl.iseie.com/')).toBe('iseie.com');
  });
  it('los enlaces de seguimiento de Brevo van juntos', () => {
    expect(hostDeEntrada('https://fedjhbi.r.tsp1-brevo.net/tr/cl/abc')).toBe('enlace de un correo');
    expect(hostDeEntrada('https://abc.sendibt3.com/tr')).toBe('enlace de un correo');
  });
  it('sin dirección o con algo que no lo es, nada', () => {
    expect(hostDeEntrada()).toBeNull();
    expect(hostDeEntrada('', null, undefined)).toBeNull();
    expect(hostDeEntrada('iseie.com/curso')).toBeNull();
  });
});
