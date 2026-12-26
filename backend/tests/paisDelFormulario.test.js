import { describe, it, expect } from 'vitest';
import { codigoDePais, paisDelFormulario, planearPaises } from '../src/modules/leads/pais.js';

/**
 * 15/12/2026 (Diego: «corrige y todo eso»): si la dirección de entrada no da país,
 * el que la persona puso en el formulario. Medido en producción: el 98 % de los
 * prospectos salía «sin país» aunque muchos formularios (y la carga inicial de
 * ISEIE) traían un campo «pais».
 */
describe('el país escrito a mano, a su código', () => {
  it('nombres en español e inglés, con o sin tildes y mayúsculas', () => {
    expect(codigoDePais('México')).toBe('MX');
    expect(codigoDePais('Perú')).toBe('PE');
    expect(codigoDePais('Peru')).toBe('PE');
    expect(codigoDePais('ESPAÑA')).toBe('ES');
    expect(codigoDePais('Espana')).toBe('ES');
    expect(codigoDePais('República Dominicana')).toBe('DO');
    expect(codigoDePais('Países bajos')).toBe('NL');
    expect(codigoDePais('Brazil')).toBe('BR');
    expect(codigoDePais('Spain')).toBe('ES');
  });

  it('lo que la gente escribe y no es el nombre oficial', () => {
    expect(codigoDePais('EE.UU')).toBe('US');
    expect(codigoDePais('USA')).toBe('US');
    expect(codigoDePais('Espanya')).toBe('ES');
    expect(codigoDePais('Holanda')).toBe('NL');
    expect(codigoDePais('UK')).toBe('GB');
    expect(codigoDePais('Costa de Marfil')).toBe('CI');
  });

  it('un código ISO de dos letras vale tal cual', () => {
    expect(codigoDePais('CL')).toBe('CL');
    expect(codigoDePais('es')).toBe('ES');
  });

  it('nunca un código retirado: «Alemania» es DE, no DD (la RDA)', () => {
    expect(codigoDePais('Alemania')).toBe('DE');
    expect(codigoDePais('Francia')).toBe('FR');
    expect(codigoDePais('Serbia')).toBe('RS');
    expect(codigoDePais('Rusia')).toBe('RU');
    expect(codigoDePais('DD')).toBeNull();
  });

  it('lo que no se reconoce con seguridad se queda sin país', () => {
    expect(codigoDePais('Por Indicar')).toBeNull();
    expect(codigoDePais('Estados Unidos / Canadá')).toBeNull();
    expect(codigoDePais('Esmeralda')).toBeNull();
    expect(codigoDePais('')).toBeNull();
    expect(codigoDePais(null)).toBeNull();
    expect(codigoDePais('Unión Europea')).toBeNull();
  });
});

describe('el país del formulario (custom_fields)', () => {
  it('lee «pais», «País» o «country», también si viene como texto JSON', () => {
    expect(paisDelFormulario({ pais: 'Chile' })).toBe('CL');
    expect(paisDelFormulario({ 'País': 'Perú' })).toBe('PE');
    expect(paisDelFormulario({ country: 'Spain' })).toBe('ES');
    expect(paisDelFormulario('{"pais":"Ecuador"}')).toBe('EC');
  });

  it('sin campo de país, o con uno que no se reconoce, nada', () => {
    expect(paisDelFormulario({ nombre: 'Chile' })).toBeNull();
    expect(paisDelFormulario({ pais: 'Por Indicar' })).toBeNull();
    expect(paisDelFormulario(null)).toBeNull();
    expect(paisDelFormulario('no es json')).toBeNull();
  });
});

describe('el relleno hacia atrás: el subdominio manda y el formulario después', () => {
  const FONO = { cl: 'CL', mx: 'MX' };
  it('usa el formulario solo si la dirección no da país, también en campus sin tabla', () => {
    const plan = planearPaises([
      // dirección con país y formulario distinto: manda la dirección
      { lead_id: 1, project_id: 1, pais_origen: null, custom_fields: { pais: 'Perú' }, urls: [{ url: 'https://cl.fonoaprende.com/', fuente: 'ficha' }] },
      // dominio raíz: el formulario
      { lead_id: 2, project_id: 1, pais_origen: null, custom_fields: { pais: 'México' }, urls: [{ url: 'https://fonoaprende.com/', fuente: 'ficha' }] },
      // sin dirección (carga inicial): el formulario
      { lead_id: 3, project_id: 2, pais_origen: null, custom_fields: { pais: 'Ecuador' }, urls: [] },
      // ya tenía país: no se toca
      { lead_id: 4, project_id: 2, pais_origen: 'CO', custom_fields: { pais: 'Chile' }, urls: [] },
      // nada que leer
      { lead_id: 5, project_id: 2, pais_origen: null, custom_fields: { pais: 'Por Indicar' }, urls: [] },
    ], { 1: FONO, 2: {} });
    expect(plan.cambios).toEqual([
      { lead_id: 1, pais: 'CL', fuente: 'ficha', url: 'https://cl.fonoaprende.com/' },
      { lead_id: 2, pais: 'MX', fuente: 'formulario', url: null },
      { lead_id: 3, pais: 'EC', fuente: 'formulario', url: null },
    ]);
    expect(plan).toMatchObject({ yaTenian: 1, sinUrl: 1, sinTabla: 0, sinPais: 0 });
  });
});
