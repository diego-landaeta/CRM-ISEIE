// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, within, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import fs from 'fs';
import path from 'path';

/*
  #954 (gemela CRM#1340) · «Aprobar y emitir» pide revisar el temario que se imprime.

  Soporte ISEIE #3: se emitió un diploma sin haber validado el temario y hubo que revertirlo.

   · Sin el temario revisado (ni formación elegida ni programa escrito en «Editar»), el botón
     de la fila dice «Revisar el temario» y abre «Editar», que dice qué hacer y ofrece «Es
     esta formación» para dar por buena la que el CRM encontró sola.
   · Con él revisado, «Aprobar y emitir» enseña la formación y sus módulos, y «Emitir» no se
     pulsa hasta marcar «He revisado el temario».
   · En lote, las que no lo tienen revisado se quedan fuera, y se dice.
   · El recorrido de Diplomas cuenta el paso.
*/

const datos = vi.hoisted(() => {
  const MODULOS = [{ titulo: 'Fundamentos de la voz' }, { titulo: 'Práctica clínica', horas: 20 }];
  const fila = (id, nombre, programaCrm) => ({
    matriculaId: id, centro: 'ISEIE', titular: { nombre, email: `alumno${id}@prueba.test`, dni: '12345678Z' },
    curso: { ref: 12, nombre: 'Máster en Prueba (Moodle)' }, notaFinal: 8, umbral: 5, completado: true,
    actividades: { total: 4, calificadas: 4 }, propuesto: true, nexpediente: null,
    solicitud: { en: '2026-11-20T09:00:00Z', nombre }, decision: null, crm: null, edicion: null, firma: null,
    programaCrm, confirmacion: null,
  });
  const formacion = { id: 9, nombre: 'Máster en Voz Inventado', numModulos: 2 };
  const programa = { horas: 1500, modulos: MODULOS };
  return {
    MODULOS,
    // La automática: el CRM la encontró solo, nadie la ha mirado.
    sinRevisar: fila(1, 'Ana Automática', { programa, formacion, motivo: null, editado: false, elegida: false }),
    // Elegida a mano en «Editar».
    revisada: fila(2, 'Luis Elegida', { programa, formacion, motivo: null, editado: false, elegida: true }),
    aprobarEmitir: vi.fn(async (ids) => ({
      data: { resultados: ids.map((matriculaId) => ({ matriculaId, ok: true, fase: 'emitir', nexpediente: `CTF-2026-00000${matriculaId}-AAAA` })) },
    })),
    editar: vi.fn(async (c) => ({ data: { matriculaId: c.matriculaId } })),
    filas: [],
  };
});

vi.mock('@/shared/hooks/useToast', () => ({
  toast: () => {},
  useToast: () => ({ toasts: [], addListener: () => () => {} }),
}));

vi.mock('@/modules/certifex/api/certifex.api', () => ({
  emisionesApi: {
    estado: async () => ({ data: { conectado: true, nombre: 'CRM de prueba' } }),
    centros: async () => ({ data: [{ codigo: 'ISEIE', nombre: 'ISEIE' }] }),
    cursos: async () => ({ data: [] }),
  },
  diplomasApi: {
    resumen: async () => ({ data: { pendientes: 2, rechazadas: 0, vigentes: 0, revocados: 0, terminados: 0, porAvisar: 0, sinEmitir: 0, porEnviar: 0 } }),
    solicitudes: async () => ({ data: { filas: datos.filas, total: datos.filas.length, pagina: 1, tam: 50 } }),
    porAvisar: async () => ({ data: { porAvisar: [], sinEmitir: [] } }),
    diplomas: async () => ({ data: { filas: [], total: 0, pagina: 1, tam: 50 } }),
    terminados: async () => ({ data: { filas: [], total: 0, pagina: 1, tam: 50 } }),
    formaciones: async () => ({
      data: {
        proyecto: { id: 1, nombre: 'Campus de prueba' }, motivo: null,
        formaciones: [{ id: 9, nombre: 'Máster en Voz Inventado', activa: true, horas: 1500, numModulos: 2, modulos: datos.MODULOS }],
      },
    }),
    aprobarEmitir: (...a) => datos.aprobarEmitir(...a),
    editar: (...a) => datos.editar(...a),
    firma: vi.fn(),
  },
}));

const { default: CertifexDiplomasPage } = await import('@/modules/certifex/pages/CertifexDiplomasPage');
const { temarioValidado } = await import('@/modules/certifex/components/temarioRevisado');
const { RECORRIDOS_COBROS } = await import('@/shared/lib/recorridosCobros');
const { RECORRIDOS_DIPLOMAS } = await import('@/shared/lib/recorridosDiplomas');
const { recorridosDeLaRuta } = await import('@/shared/lib/recorridosPorRuta');

beforeEach(() => {
  datos.filas = [datos.sinRevisar, datos.revisada];
  datos.aprobarEmitir.mockClear();
  datos.editar.mockClear();
});
afterEach(cleanup);

const filaDe = (nombre) => screen.getByText(nombre).closest('tr');
const pintar = async () => {
  render(<MemoryRouter><CertifexDiplomasPage soloEmitir /></MemoryRouter>);
  await screen.findByText('Ana Automática');
};

describe('#954 · cuándo está revisado el temario', () => {
  it('solo si alguien eligió la formación o escribió el programa, y con eso sale programa', () => {
    const p = { horas: 10, modulos: [{ titulo: 'Uno' }] };
    expect(temarioValidado({ programaCrm: { programa: p, formacion: null, motivo: null, editado: false, elegida: false } })).toBe(false);
    expect(temarioValidado({ programaCrm: { programa: p, formacion: null, motivo: null, editado: false, elegida: true } })).toBe(true);
    expect(temarioValidado({ programaCrm: { programa: p, formacion: null, motivo: null, editado: true, elegida: false } })).toBe(true);
    // Elegida, pero sin programa (la formación ya no está, o no tiene horas ni módulos): no.
    expect(temarioValidado({ programaCrm: { programa: null, formacion: null, motivo: 'x', editado: false, elegida: true } })).toBe(false);
    expect(temarioValidado({ programaCrm: null })).toBe(false);
    expect(temarioValidado({})).toBe(false);
  });
});

describe('#954 · Diplomas › Pendientes', () => {
  it('sin revisar, la fila dice «Revisar el temario» (y no «Aprobar y emitir»), y lleva a «Editar»', async () => {
    await pintar();
    const sin = within(filaDe('Ana Automática'));
    expect(sin.queryByRole('button', { name: /^Aprobar y emitir/ })).toBeNull();
    fireEvent.click(sin.getByRole('button', { name: /^Revisar el temario/ }));
    const editar = await screen.findByRole('dialog', { name: 'Revisar datos antes de aprobar' });
    expect(within(editar).getByText('Revisa el temario antes de aprobar')).toBeTruthy();
    // La automática se da por buena con un clic, y entonces se puede guardar.
    const esEsta = await within(editar).findByRole('button', { name: /Es esta formación: Máster en Voz Inventado/ });
    await waitFor(() => expect(esEsta.disabled).toBe(false));
    fireEvent.click(esEsta);
    expect(within(editar).getByText(/pulsa «Guardar»: con eso queda revisado/)).toBeTruthy();
    fireEvent.click(within(editar).getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(datos.editar).toHaveBeenCalledWith(expect.objectContaining({ matriculaId: 1, productoId: 9 })));
  });

  it('revisado: «Aprobar y emitir» enseña la formación y sus módulos, y no emite sin marcar «He revisado el temario»', async () => {
    await pintar();
    const con = within(filaDe('Luis Elegida'));
    expect(con.queryByRole('button', { name: /^Revisar el temario/ })).toBeNull();
    fireEvent.click(con.getByRole('button', { name: /^Aprobar y emitir/ }));
    const dialogo = await screen.findByRole('dialog', { name: 'Aprobar y emitir 1' });
    const temario = within(dialogo).getByRole('region', { name: 'Temario: Máster en Voz Inventado' });
    expect(within(temario).getByText('Fundamentos de la voz')).toBeTruthy();
    expect(within(temario).getByText('Práctica clínica')).toBeTruthy();
    expect(within(temario).getByText(/1\.500 h · 2 módulos/)).toBeTruthy();

    const emitir = within(dialogo).getByRole('button', { name: 'Emitir' });
    expect(emitir.disabled).toBe(true);
    fireEvent.click(emitir);
    expect(datos.aprobarEmitir).not.toHaveBeenCalled();

    fireEvent.click(within(dialogo).getByRole('checkbox', { name: /He revisado el temario/ }));
    expect(emitir.disabled).toBe(false);
    fireEvent.click(emitir);
    await waitFor(() => expect(datos.aprobarEmitir).toHaveBeenCalledWith([2]));
  });

  it('al volver a abrirlo, la casilla sale sin marcar', async () => {
    await pintar();
    const con = within(filaDe('Luis Elegida'));
    fireEvent.click(con.getByRole('button', { name: /^Aprobar y emitir/ }));
    let dialogo = await screen.findByRole('dialog', { name: 'Aprobar y emitir 1' });
    fireEvent.click(within(dialogo).getByRole('checkbox', { name: /He revisado el temario/ }));
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Aprobar y emitir 1' })).toBeNull());
    fireEvent.click(con.getByRole('button', { name: /^Aprobar y emitir/ }));
    dialogo = await screen.findByRole('dialog', { name: 'Aprobar y emitir 1' });
    expect(within(dialogo).getByRole('checkbox', { name: /He revisado el temario/ }).checked).toBe(false);
    expect(within(dialogo).getByRole('button', { name: 'Emitir' }).disabled).toBe(true);
  });

  it('en lote, las que no tienen el temario revisado se quedan fuera, y se dice', async () => {
    await pintar();
    fireEvent.click(screen.getByLabelText('Elegir toda la página'));
    const lote = await screen.findByRole('button', { name: 'Aprobar y emitir (1)' });
    expect(screen.getByText('1 sin el temario revisado se queda fuera: «Revisar el temario» en su fila')).toBeTruthy();
    fireEvent.click(lote);
    const dialogo = await screen.findByRole('dialog', { name: 'Aprobar y emitir 1' });
    expect(within(dialogo).getByText(/1 sin el temario revisado se queda fuera/)).toBeTruthy();
    fireEvent.click(within(dialogo).getByRole('checkbox', { name: /He revisado el temario/ }));
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Emitir' }));
    await waitFor(() => expect(datos.aprobarEmitir).toHaveBeenCalledWith([2]));
  });

  it('si ninguna lo tiene revisado, «Aprobar y emitir (0)» no se pulsa', async () => {
    datos.filas = [datos.sinRevisar];
    await pintar();
    fireEvent.click(screen.getByLabelText('Elegir toda la página'));
    const lote = await screen.findByRole('button', { name: 'Aprobar y emitir (0)' });
    expect(lote.disabled).toBe(true);
  });
});

describe('#954 · el recorrido de Diplomas', () => {
  it('está registrado, se ofrece en Diplomas y cuenta el paso de revisar el temario', () => {
    expect(RECORRIDOS_COBROS.diplomas).toBe(RECORRIDOS_DIPLOMAS.diplomas);
    expect(recorridosDeLaRuta('/matriculas/diplomas')).toEqual(['diplomas']);
    const pasos = RECORRIDOS_DIPLOMAS.diplomas.pasos;
    expect(pasos.map((p) => p.titulo)).toEqual(expect.arrayContaining(['El temario que se imprime', 'Revisar el temario', 'Aprobar y emitir']));
    expect(pasos.find((p) => p.titulo === 'Aprobar y emitir').texto).toContain('He revisado el temario');
    const codigo = fs.readFileSync(path.resolve(__dirname, '../modules/certifex/pages/CertifexDiplomasPage.tsx'), 'utf8');
    expect(codigo).toMatch(/<VerRecorrido id="diplomas"/);
  });
});
