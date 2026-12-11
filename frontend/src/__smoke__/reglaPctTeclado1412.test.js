// #1412, ronda 6 de QA: el % de una regla se guardaba solo al salir del campo
// (Enter no hacía nada), un 150 o un -3 viajaban al servidor y se quedaban
// escritos tras el 400, y un campo vacío guardaba un 0 % sin decir nada.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { pctEscrito } from '../modules/commissions/lib/reglas';

const dialogo = readFileSync('src/modules/commissions/components/RulesDialog.tsx', 'utf8');

describe('el porcentaje que se escribe en una regla', () => {
  it('vale entre 0 y 100, con coma o con punto', () => {
    expect(pctEscrito('12')).toBe(12);
    expect(pctEscrito('9,5')).toBe(9.5);
    expect(pctEscrito('0')).toBe(0);
    expect(pctEscrito('100')).toBe(100);
  });
  it('vacío, fuera de rango o que no es un número no vale: no es un 0 %', () => {
    for (const v of ['', '   ', '150', '-3', 'e', '1e5', 'abc']) expect(pctEscrito(v)).toBeNull();
  });
  it('el diálogo no manda al servidor un porcentaje que no vale y devuelve el campo a lo que había', () => {
    const guardar = dialogo.slice(dialogo.indexOf('async function handleEditPct'));
    expect(guardar.indexOf('pctEscrito(newPct)')).toBeGreaterThan(0);
    expect(guardar.indexOf('pctEscrito(newPct)')).toBeLessThan(guardar.indexOf('commissionsApi.updateRule'));
    expect(guardar).toMatch(/Porcentaje no válido/);
    expect(guardar).toMatch(/campo\.value = String\(Number\(rule\.pct\)\)/);
  });
  it('Enter guarda el porcentaje sin salir del campo, y el foco vuelve a él tras recargar la lista', () => {
    expect(dialogo).toMatch(/onKeyDown=\{e => \{ if \(e\.key === 'Enter'\) handleEditPct\(r, e\.currentTarget\.value\); \}\}/);
    expect(dialogo).not.toMatch(/\.blur\(\)/);
    expect(dialogo).toMatch(/getElementById\(`regla-pct-\$\{focoTrasGuardar\.current\}`\)\?\.focus\(\)/);
  });
});
