import { describe, it, expect } from 'vitest';
import { maxCursosConDetalle, cursosSinDetalle } from '../src/modules/tutores/tutor.micampus.js';

/*
  02/12/2026 · José Bolaños (ISEIE) está en 316 cursos: «Mi campus» los leía todos (unos
  3 minutos) y la página daba error 500 antes de acabar. Con más de MI_CAMPUS_MAX_CURSOS
  (40) en un campus, llega la lista al momento y cada curso se abre en su ficha.
*/
describe('Mi campus con muchos cursos', () => {
  it('el tope es 40 de serie y se puede cambiar; un valor raro vuelve a 40', () => {
    expect(maxCursosConDetalle({})).toBe(40);
    expect(maxCursosConDetalle({ MI_CAMPUS_MAX_CURSOS: '120' })).toBe(120);
    expect(maxCursosConDetalle({ MI_CAMPUS_MAX_CURSOS: 'abc' })).toBe(40);
    expect(maxCursosConDetalle({ MI_CAMPUS_MAX_CURSOS: '0' })).toBe(40);
  });

  it('la lista sin detalle: nombre, enlace al curso, nada leído y ordenada por nombre', () => {
    const lista = cursosSinDetalle([
      { id: 7, nombre: 'Máster en Psicología', seguimiento: true },
      { id: 3, nombre: 'Curso de Atención Temprana' },
    ], 'https://campus.example.com');
    expect(lista.map((k) => k.id)).toEqual([3, 7]);
    expect(lista[0]).toMatchObject({
      url: 'https://campus.example.com/course/view.php?id=3', sinDetalle: true, error: null,
      alumnos: [], tareas: [], dudas: [], sinResponder: [],
    });
    expect(lista[1].seguimiento).toBe(true);
  });
});

describe('El nombre del curso, como texto', () => {
  it('«&amp;» sale «&» y sin el espacio de delante', async () => {
    const { textoDeMoodle } = await import('../src/shared/services/moodle.client.js');
    expect(textoDeMoodle(' Máster en Asesoría de Imagen Avanzada &amp; Colorimetría Profesional'))
      .toBe('Máster en Asesoría de Imagen Avanzada & Colorimetría Profesional');
  });
});
