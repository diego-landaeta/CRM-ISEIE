import { describe, it, expect } from 'vitest';
import { textoDelResumen } from '../src/modules/cursos-pendientes/cursos-pendientes.resumen.js';

/**
 * El texto del resumen de los lunes (#336), sin base: lo que lee la super admin
 * en la campana y en Notificaciones.
 */
const campus = (nombre, abiertos, retrasados = 0, alumnas_esperando = 0) => ({ campus: nombre, abiertos, retrasados, alumnas_esperando });

describe('el texto del resumen de la semana', () => {
  it('con uno solo, en singular: «1 abierto, 1 retrasado» y «1 alumna esperando»', () => {
    const t = textoDelResumen({ campus: [campus('Psiko', 1, 1, 1)], carga: [{ tutora: 'Carmen Vidal', abiertos: 1, retrasados: 1 }] });
    expect(t.title).toBe('Cursos pendientes: 1 abierto, 1 retrasado');
    expect(t.message).toBe('Psiko: 1 abierto, 1 retrasado, 1 alumna esperando · Carga: Carmen Vidal (1, 1 retrasado)');
  });

  it('con varios, en plural, y el cero también', () => {
    const t = textoDelResumen({ campus: [campus('Psiko', 3, 2, 4), campus('Fono', 2, 0, 0)], carga: [{ tutora: 'Carmen Vidal', abiertos: 5, retrasados: 2 }] });
    expect(t.title).toBe('Cursos pendientes: 5 abiertos, 2 retrasados');
    expect(t.message).toBe('Psiko: 3 abiertos, 2 retrasados, 4 alumnas esperando · Fono: 2 abiertos, 0 retrasados, 0 alumnas esperando · Carga: Carmen Vidal (5, 2 retrasados)');
  });

  it('los campus a 0 van al final, como «Al día»', () => {
    const t = textoDelResumen({ campus: [campus('Psiko', 1), campus('Fono', 0), campus('ISEIH', 0)], carga: [] });
    expect(t.message).toBe('Psiko: 1 abierto, 0 retrasados, 0 alumnas esperando · Al día: Fono, ISEIH');
  });

  // En la lista de Notificaciones el mensaje se corta a dos renglones: lo que
  // pide atención va delante y lo que está al día, al final.
  it('primero los campus con más retrasos, luego la carga y al final los que están al día', () => {
    const t = textoDelResumen({
      campus: [campus('Fono', 4, 0), campus('ISEIH', 0), campus('Psiko', 2, 2), campus('Tarot', 5, 1)],
      carga: [{ tutora: 'Carmen Vidal', abiertos: 6, retrasados: 2 }, { tutora: 'Raúl Ortega', abiertos: 5, retrasados: 1 }],
    });
    expect(t.message).toBe('Psiko: 2 abiertos, 2 retrasados, 0 alumnas esperando · Tarot: 5 abiertos, 1 retrasado, 0 alumnas esperando · Fono: 4 abiertos, 0 retrasados, 0 alumnas esperando · Carga: Carmen Vidal (6, 2 retrasados); Raúl Ortega (5, 1 retrasado) · Al día: ISEIH');
  });

  it('la carga nombra a las cinco con más cursos y dice cuántas quedan fuera', () => {
    const carga = ['Ana', 'Bea', 'Carmen', 'Dora', 'Eva', 'Fina', 'Gema'].map((tutora, i) => ({ tutora, abiertos: 7 - i, retrasados: 0 }));
    const t = textoDelResumen({ campus: [campus('Psiko', 28)], carga });
    expect(t.message).toBe('Psiko: 28 abiertos, 0 retrasados, 0 alumnas esperando · Carga: Ana (7); Bea (6); Carmen (5); Dora (4); Eva (3) y 2 más');
    const seis = textoDelResumen({ campus: [campus('Psiko', 27)], carga: carga.slice(0, 6) });
    expect(seis.message).toMatch(/Eva \(3\) y 1 más$/);
  });

  it('sin nada abierto no hay texto: esa semana no se manda', () => {
    expect(textoDelResumen({ campus: [campus('Psiko', 0)], carga: [] })).toBeNull();
  });
});
