// #1412, ronda 7 de QA: el aviso de «no se han podido cargar…» iba en rojo sobre
// rojo claro (4,12:1 en claro, por debajo de 4,5) y su «Reintentar» era un
// enlace de 60×16 px, pequeño para el dedo.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const dialogo = readFileSync('src/modules/commissions/components/RulesDialog.tsx', 'utf8');
const aviso = dialogo.slice(dialogo.indexOf('role="alert"'), dialogo.indexOf('role="alert"') + 900);

describe('el aviso de carga a medias del diálogo de reglas', () => {
  it('se lee con el color del texto normal, no rojo sobre rojo', () => {
    expect(aviso).toMatch(/text-foreground/);
    expect(aviso.split('>')[0]).not.toMatch(/text-destructive/);
  });
  it('«Reintentar» mide al menos 24 px de alto', () => {
    const boton = aviso.slice(aviso.indexOf('<button'), aviso.indexOf('Reintentar'));
    expect(boton).toMatch(/inline-flex/);
    expect(boton).toMatch(/\bh-7\b/);
  });
});
