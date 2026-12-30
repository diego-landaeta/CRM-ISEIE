// #1412, ronda 8 de QA: con la red lenta, pulsar tres veces «Añadir regla»
// mandaba la regla tres veces y el botón no decía que estaba guardando.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const dialogo = readFileSync('src/modules/commissions/components/RulesDialog.tsx', 'utf8');
const alta = dialogo.slice(dialogo.indexOf('async function handleAdd'), dialogo.indexOf('function handleDelete'));
const boton = dialogo.slice(dialogo.indexOf('<button type="submit"'), dialogo.indexOf('<button type="submit"') + 500).split('>')[0];

describe('añadir una regla con la red lenta', () => {
  it('mientras se guarda no se manda otra vez', () => {
    expect(alta).toMatch(/if \(guardando\) return;/);
    expect(alta.indexOf('if (guardando) return;')).toBeLessThan(alta.indexOf('commissionsApi.createRule'));
    expect(alta).toMatch(/finally \{ setGuardando\(false\); \}/);
  });
  it('el botón se deshabilita y lo dice', () => {
    expect(boton).toMatch(/disabled=\{guardando\}/);
    expect(boton).toMatch(/aria-busy=\{guardando\}/);
    expect(boton).toMatch(/disabled:opacity-60/);
  });
});
