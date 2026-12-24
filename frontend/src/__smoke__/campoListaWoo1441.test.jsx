// @vitest-environment jsdom
import { useState } from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import CampoLista from '@/modules/woocommerce/components/CampoLista';

/* #1441 · En WooCommerce no se podía teclear la coma ni abrir la línea siguiente. */
function Prueba({ inicial, separa }) {
  const [v, setV] = useState(inicial);
  return <><CampoLista valores={v} alCambiar={setV} separa={separa} aria-label="lista" />
    <button onClick={() => setV(['de', 'fuera'])}>cargar</button><output>{JSON.stringify(v)}</output></>;
}
const lista = () => screen.getByLabelText('lista');
const escribe = (value) => fireEvent.change(lista(), { target: { value } });

afterEach(cleanup);

describe('CampoLista (#1441)', () => {
  it('por comas: la coma y el espacio se quedan mientras se escribe', () => {
    render(<Prueba inicial={['temario']} separa="coma" />);
    escribe('temario,'); expect(lista().value).toBe('temario,');
    escribe('temario, módulos'); expect(screen.getByRole('status').textContent).toBe('["temario","módulos"]');
  });
  it('por líneas: deja abrir la siguiente', () => {
    render(<Prueba inicial={['cursos']} separa="linea" />);
    escribe('cursos\n'); expect(lista().value).toBe('cursos\n');
    escribe('cursos\nmasters'); expect(screen.getByRole('status').textContent).toBe('["cursos","masters"]');
  });
  it('si la lista cambia desde fuera, manda esa', () => {
    render(<Prueba inicial={['a']} separa="coma" />);
    escribe('a, b'); fireEvent.click(screen.getByText('cargar'));
    expect(lista().value).toBe('de, fuera');
  });
});
