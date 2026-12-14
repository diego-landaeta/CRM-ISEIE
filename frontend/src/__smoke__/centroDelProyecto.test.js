// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { centroDelProyecto, proyectosDeCentro } from '@/modules/certifex/lib/centroDelProyecto';

// Diego, 10/12/2026: en Academia IA, Diplomas enseñaba «todo Psiko Aprende».
const PROYECTOS = [
  { id: 2, nombre: 'Psiko Aprende', slug: 'psiko-aprende' },
  { id: 4, nombre: 'ICTESS', slug: 'ictess' },
  { id: 5, nombre: 'ACADEMIA IA', slug: 'academia-ia' },
  { id: 13, nombre: 'ICTESS US', slug: 'ictess-us' },
];
const CAMPUS = [
  { codigo: 'PSIKO', moodleUrl: 'https://psiko.test' },
  { codigo: 'ICTESS', moodleUrl: 'https://ictess.test' },
  { codigo: 'ACADEMIAIA', moodleUrl: null },
];

describe('el campus de Certifex de un proyecto (la regla del servidor)', () => {
  it('Academia IA es ACADEMIAIA, sin Moodle', () => {
    expect(centroDelProyecto(CAMPUS, 5, PROYECTOS)).toEqual({ codigo: 'ACADEMIAIA', moodleUrl: null });
  });
  it('por el principio del nombre: PSIKO es Psiko Aprende', () => {
    expect(centroDelProyecto(CAMPUS, 2, PROYECTOS)?.codigo).toBe('PSIKO');
  });
  it('exacto manda: ICTESS es ICTESS y no ICTESS US', () => {
    expect(proyectosDeCentro('ICTESS', PROYECTOS).map((p) => p.id)).toEqual([4]);
    expect(centroDelProyecto(CAMPUS, 13, PROYECTOS)).toBeNull();
  });
  it('sin campus, sin proyecto o sin lista: null', () => {
    expect(centroDelProyecto(null, 5, PROYECTOS)).toBeNull();
    expect(centroDelProyecto(CAMPUS, null, PROYECTOS)).toBeNull();
    expect(centroDelProyecto(CAMPUS, 99, PROYECTOS)).toBeNull();
  });
});
