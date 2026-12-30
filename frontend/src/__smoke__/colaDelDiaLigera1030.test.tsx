// @vitest-environment jsdom
import { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, within, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  La Cola del día, más ligera (#1030). Lo que se defiende: ningún filtro ni dato se
  pierde al aligerar. Los filtros guardados siguen a un clic y a la vista si están
  puestos; lo que ya no lleva la fila está en la ventana que abre.
*/
vi.mock('@/modules/proceso/components/PlantillaDelPaso', () => ({ default: () => null }));

import FiltrosDeCola, { textoDeFechas, type ValoresDeFiltro } from '@/modules/proceso/components/FiltrosDeCola';
import FilaDeCola from '@/modules/proceso/components/FilaDeCola';
import PanelDeCola from '@/modules/proceso/components/PanelDeCola';
import { cuandoToca } from '@/modules/proceso/lib/cuandoToca';
import type { PasoEnCola } from '@/modules/proceso/api/agenda.api';

const VACIO: ValoresDeFiltro = { busca: '', producto: '', estado: '', desde: '', hasta: '' };
const PASOS = [
  { clave: 'p1', orden: 1, nombre: 'Primer contacto', cuantos: 3, atrasados: 0 },
  { clave: 'p2', orden: 2, nombre: 'Segundo contacto', cuantos: 5, atrasados: 2 },
];

function Filtros({ inicial = VACIO, onPaso = () => {} }: { inicial?: ValoresDeFiltro; onPaso?: (c: string | null) => void }) {
  const [v, setV] = useState(inicial);
  return (
    <FiltrosDeCola recorrido="cola-filtros" valores={v} onCambiar={(c) => setV((x) => ({ ...x, ...c }))}
      formaciones={[{ ids: [7, 8], nombre: 'Máster de ejemplo', personas: 4 }]}
      pasos={PASOS} paso={null} onPaso={onPaso} total={4} cargando={false} />
  );
}
const boton = () => screen.getByRole('button', { name: /^Filtros/ });

afterEach(cleanup);

describe('los filtros de la cola', () => {
  it('formación, estado y fechas están a un clic, y puestos quedan a la vista al plegar', () => {
    render(<Filtros />);
    expect(screen.queryByLabelText('Filtrar por formación')).toBeNull();
    fireEvent.click(boton());
    fireEvent.change(screen.getByLabelText('Filtrar por formación'), { target: { value: '7,8' } });
    fireEvent.change(screen.getByLabelText('Filtrar por estado'), { target: { value: 'contactado' } });
    fireEvent.change(screen.getByLabelText('Desde qué día'), { target: { value: '2026-12-03' } });
    fireEvent.click(boton());
    expect(screen.queryByLabelText('Filtrar por formación')).toBeNull();
    expect(boton().textContent).toBe('Filtros3');
    expect(screen.getByRole('button', { name: 'Máster de ejemplo' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('4 personas');

    fireEvent.click(screen.getByRole('button', { name: 'Quitar la formación' }));
    fireEvent.click(screen.getByRole('button', { name: 'Quitar las fechas' }));
    expect(boton().textContent).toBe('Filtros1');
    fireEvent.click(screen.getByRole('button', { name: 'Quitar filtros' }));
    expect(boton().textContent).toBe('Filtros');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('el paso dice cuántos hay y cuántos llegan tarde', () => {
    const onPaso = vi.fn();
    render(<Filtros onPaso={onPaso} />);
    const pasos = screen.getByLabelText('Filtrar por paso');
    expect([...pasos.querySelectorAll('option')].map((o) => o.textContent)).toEqual([
      'Todos los pasos (8)', 'Paso 1 · Primer contacto (3)', 'Paso 2 · Segundo contacto (5, 2 tarde)',
    ]);
    fireEvent.change(pasos, { target: { value: 'p2' } });
    expect(onPaso).toHaveBeenLastCalledWith('p2');
    fireEvent.change(pasos, { target: { value: '' } });
    expect(onPaso).toHaveBeenLastCalledWith(null);
  });

  it('las fechas se leen enteras, con una o con las dos', () => {
    expect(textoDeFechas('2026-12-03', '2026-12-09')).toBe('Del 3 dic al 9 dic');
    expect(textoDeFechas('2026-12-03', '')).toBe('Desde el 3 dic');
    expect(textoDeFechas('', '2026-12-09')).toBe('Hasta el 9 dic');
  });
});

const FILA: PasoEnCola = {
  lead_id: 1, lead_nombre: 'Alumna de Ejemplo', lead_estado: 'contactado', responsable_id: 3, gestora: 'Gestora de Ejemplo',
  clave: 'p2', orden: 2, paso_nombre: 'Segundo contacto', canales: ['llamada', 'email'], paso_nota: 'La nota del paso',
  fecha_prevista: '2026-12-03', dias_de_retraso: 0, contactos: 1, producto: 'Máster de ejemplo', producto_precio: null,
  avisa_plazas: true, project_id: 4, proyecto: 'Campus Norte',
};

describe('la fila y su ventana', () => {
  it('la fila abre a la persona y marca en rojo solo lo que llega tarde', () => {
    const abrir = vi.fn();
    const { rerender } = render(<FilaDeCola nombre="Alumna" detalle="Paso 2" cuando="Hace 3 días" urgente gestora="Gestora" onAbrir={abrir} />);
    expect(screen.getByText('Hace 3 días').className).toContain('text-destructive');
    fireEvent.click(screen.getByRole('button'));
    expect(abrir).toHaveBeenCalledTimes(1);
    rerender(<FilaDeCola nombre={null} cuando="Hoy" onAbrir={abrir} />);
    expect(screen.getByText('Sin nombre')).toBeTruthy();
    expect(screen.getByText('Hoy').className).not.toContain('text-destructive');
  });

  const ventana = (mas = {}) => render(
    <MemoryRouter>
      <PanelDeCola fila={FILA} posicion={1} total={2} guardando={false}
        onContactado={() => {}} onAnterior={() => {}} onSiguiente={() => {}} onCerrar={() => {}} {...mas} />
    </MemoryRouter>,
  );

  it('lo que la fila ya no enseña está en su ventana', () => {
    ventana();
    const datos = screen.getByLabelText('Sus datos').textContent;
    for (const x of ['Máster de ejemplo', 'Gestora de Ejemplo', '3 dic', 'Contactos1']) expect(datos).toContain(x);
    expect(screen.getByText('Contactado')).toBeTruthy();
    expect(within(screen.getByLabelText('Canales, en orden')).getAllByRole('button')).toHaveLength(2);
    expect(screen.getByText('La nota del paso')).toBeTruthy();
    expect(screen.getByText(/Comprueba cuántas plazas/)).toBeTruthy();
  });

  it('en el repaso de fin de mes no se inventa la fecha del paso', () => {
    ventana({ textoUrgencia: 'Lleva 40 días sin noticias.' });
    expect(screen.getByLabelText('Sus datos').textContent).not.toContain('Le toca');
  });

  it('cuándo toca, en palabras', () => {
    expect(cuandoToca('2026-12-03', 1)).toEqual({ texto: 'Ayer', urgente: true });
    expect(cuandoToca('2026-12-03', 0)).toEqual({ texto: 'Hoy', urgente: false });
    expect(cuandoToca('2026-12-03', -1)).toEqual({ texto: 'Mañana', urgente: false });
  });
});
