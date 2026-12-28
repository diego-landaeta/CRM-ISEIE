import { describe, it, expect } from 'vitest';
import { reconocerContrato, contratoAlMomento } from '../src/modules/matriculas/admision.contratos.js';
import { generarContrato } from '../src/modules/matriculas/admision.contrato.pdf.js';

const FIRMA = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const ENVIO = { form_nombre: 'Lucia', apellidos: 'Inventada Prueba', doctipo: 'DNI', docnumero: '00000000T', form_direccion: 'Calle Inventada 1',
  ciudad: 'Valencia', form_pais: 'España', cp: '46000', programa: 'Máster en Pruebas', firma: FIRMA };
const DATOS = { nombre: 'Lucia', apellidos: 'Inventada Prueba', docTipo: 'DNI', docNumero: '00000000T', direccion: 'Calle Inventada 1',
  ciudad: 'Valencia', pais: 'España', cp: '46000', programa: 'Máster en Pruebas' };
const contrato = (datos = {}) => generarContrato({ plantilla: 'iseie-es-1', fecha: '2026-12-05', firma: null, datos: { ...DATOS, ...datos } });
const texto = async (b) => (await (await import('pdf-parse/lib/pdf-parse.js')).default(b)).text.replace(/\s+/g, ' ');

describe('el contrato de admisión se monta al abrirlo (28/12/2026)', () => {
  it('el que sale igual se reconoce, con su fecha, y al abrirlo dice lo mismo', async () => {
    const original = await contrato();
    const hecho = await reconocerContrato(ENVIO, original);
    expect(hecho).toEqual({ plantilla: 'iseie-es-1', fecha: '2026-12-05', datos: DATOS });
    const abierto = await contratoAlMomento({ contrato_generado: hecho, datos_admision: { firma: FIRMA } });
    expect(await texto(abierto)).toBe(await texto(original));
    expect(await texto(abierto)).toContain('En Valencia a 05 de Diciembre de 2026');
    expect(abierto.length).toBeLessThan(400 * 1024);
  });

  it('la firma llega como archivo genérico, que es como la manda la web: se reconoce y sale en el PDF', async () => {
    const firma = FIRMA.replace('image/png', 'application/octet-stream');
    const hecho = await reconocerContrato({ ...ENVIO, firma }, await contrato());
    expect(hecho).toEqual({ plantilla: 'iseie-es-1', fecha: '2026-12-05', datos: DATOS });
    const con = await contratoAlMomento({ contrato_generado: hecho, datos_admision: { firma } });
    const { PDFDocument, PDFName } = await import('pdf-lib');
    const imagenes = (await PDFDocument.load(con)).context.enumerateIndirectObjects()
      .filter(([, o]) => o.dict?.get(PDFName.of('Subtype')) === PDFName.of('Image') && o.dict.get(PDFName.of('Width')).asNumber() === 1);
    expect(imagenes.length).toBeGreaterThan(0);
    expect(await reconocerContrato({ ...ENVIO, firma: 'data:application/octet-stream;base64,QUFBQUFB' }, await contrato())).toBeNull();
  });

  it('un dato distinto, sin firma o un PDF que no es el contrato: no se reconoce', async () => {
    expect(await reconocerContrato(ENVIO, await contrato({ docNumero: '99999999R' }))).toBeNull();
    expect(await reconocerContrato({ ...ENVIO, firma: undefined }, await contrato())).toBeNull();
    expect(await reconocerContrato(ENVIO, Buffer.from('%PDF-1.4 roto'))).toBeNull();
  });
});
