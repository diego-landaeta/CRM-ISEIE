import { describe, it, expect } from 'vitest';
import { porQueNoEncaja, elegirRegla, huecosVacios } from '../src/modules/automatizaciones/automatizaciones.reglas.js';

// Las reglas de la respuesta automática (CRM#1714), sin base de datos.
const p = { pais: 'IE', canal: 'meta_ads', producto_id: 7, gestora_id: 3 };

describe('a quién contesta una regla', () => {
  it('sin condiciones, o con listas vacías, a todos', () => {
    expect(porQueNoEncaja({}, p)).toBeNull();
    expect(porQueNoEncaja({ paises: [], productos: [] }, {})).toBeNull();
  });
  it('tiene que cumplir todas las que lleve', () => {
    expect(porQueNoEncaja({ paises: ['IE', 'FR'], productos: [7] }, p)).toBeNull();
    expect(porQueNoEncaja({ paises: ['IE'], productos: [8] }, p)).toMatch(/formaciones/);
    expect(porQueNoEncaja({ gestoras: [4] }, p)).toMatch(/gestoras/);
  });
  it('si el prospecto no trae el dato, no encaja', () => {
    expect(porQueNoEncaja({ paises: ['IE'] }, { ...p, pais: null })).toMatch(/países/);
  });
});

describe('cuál contesta si encajan varias', () => {
  it('una sola: la más concreta y, a igualdad, la más antigua', () => {
    const general = { id: 1, condiciones: {} };
    const irlanda = { id: 5, condiciones: { paises: ['IE'] } };
    const meta = { id: 9, condiciones: { canales: ['meta_ads'] } };
    expect(elegirRegla([general, meta, irlanda], p).id).toBe(5);
    expect(elegirRegla([general, irlanda], { ...p, pais: 'FR' }).id).toBe(1);
    expect(elegirRegla([irlanda], { ...p, pais: 'FR' })).toBeNull();
  });
});

it('dice qué huecos de la plantilla saldrían en blanco', () => {
  expect(huecosVacios('Hola {{lead.nombre}}, sobre {{ lead.producto }} y {{total}}', { lead: { nombre: 'Ana', producto: '' } }))
    .toEqual(['lead.producto', 'total']);
});
