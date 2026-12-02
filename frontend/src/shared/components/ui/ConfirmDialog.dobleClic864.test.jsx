// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';

/**
 * ConfirmDialog y el doble clic (#864, gemela MultiCRM #1238).
 *   · doble clic en el botón que lo abre: el segundo clic cae en el fondo y no debe cerrarlo;
 *     si cae en un botón del diálogo (la X, Cancelar o Confirmar), tampoco lo pulsa;
 *   · un clic que empieza dentro del diálogo y acaba en el fondo no lo cierra;
 *   · doble clic en Confirmar: onConfirm una vez y el segundo clic no llega a la página de detrás;
 *   · Escape y Enter (clic de teclado, `detail` 0) siguen funcionando y no bloquean nada.
 *
 * Los clics de ratón llevan `detail` >= 1 (en el navegador lo pone el propio clic);
 * `fireEvent.click` lo deja en 0, que es como llega un clic de teclado.
 *
 *   npx vitest run src/shared/components/ui/ConfirmDialog.dobleClic864.test.jsx
 */

function Pantalla({ onConfirm, onCancel, onFila }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setAbierto(true)}>Borrar venta</button>
      <button type="button" onClick={onFila}>Fila de detrás</button>
      <ConfirmDialog
        open={abierto}
        title="¿Borrar la venta?"
        confirmLabel="Sí, borrar"
        onConfirm={() => { onConfirm(); setAbierto(false); }}
        onCancel={() => { onCancel?.(); setAbierto(false); }}
      />
    </>
  );
}

const dialogo = () => screen.queryByRole('dialog');
const fondo = () => screen.getByRole('dialog').previousElementSibling;
const pasan = (ms) => act(() => { vi.advanceTimersByTime(ms); });

function montar() {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  const onFila = vi.fn();
  render(<Pantalla onConfirm={onConfirm} onCancel={onCancel} onFila={onFila} />);
  return { onConfirm, onCancel, onFila };
}

function abrir() {
  fireEvent.click(screen.getByText('Borrar venta'), { detail: 1 });
  expect(dialogo()).not.toBeNull();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  vi.setSystemTime(new Date('2026-11-30T10:00:00Z'));
});

afterEach(() => {
  cleanup();
  vi.runOnlyPendingTimers();
  vi.useRealTimers();
});

describe('ConfirmDialog · doble clic (#864)', () => {
  it('doble clic en el botón que lo abre: el segundo clic cae en el fondo y el diálogo sigue abierto', () => {
    const { onCancel } = montar();
    abrir();
    pasan(120);
    // El segundo clic del doble clic ya no cae en el botón: lo tapa el fondo.
    fireEvent.pointerDown(fondo());
    fireEvent.pointerUp(fondo());
    fireEvent.click(fondo(), { detail: 2 });
    expect(dialogo()).not.toBeNull();
    expect(onCancel).not.toHaveBeenCalled();
  });

  // Visto en el navegador (Configuración › Campos, a 390 px): el diálogo ocupa el ancho y el
  // segundo toque del doble toque en la papelera cae en su X, no en el fondo, y lo cerraba.
  it('doble clic en el botón que lo abre con el segundo clic sobre la X o Cancelar: sigue abierto', () => {
    const { onCancel, onFila } = montar();
    abrir();
    pasan(200);
    fireEvent.click(screen.getByLabelText('Cerrar'), { detail: 2 });
    fireEvent.click(screen.getByText('Cancelar'), { detail: 2 });
    expect(dialogo()).not.toBeNull();
    expect(onCancel).not.toHaveBeenCalled();
    // No arma el bloqueo: la página no se queda sorda.
    pasan(10);
    fireEvent.click(screen.getByText('Fila de detrás'), { detail: 1 });
    expect(onFila).toHaveBeenCalledTimes(1);
  });

  it('doble clic en el botón que lo abre con el segundo clic sobre Confirmar: no confirma sin verlo', () => {
    const { onConfirm } = montar();
    abrir();
    pasan(200);
    fireEvent.click(screen.getByText('Sí, borrar'), { detail: 2 });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(dialogo()).not.toBeNull();
    // Un clic normal, después, sí confirma.
    pasan(600);
    fireEvent.click(screen.getByText('Sí, borrar'), { detail: 1 });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('un clic que empieza dentro del diálogo y acaba en el fondo no lo cierra', () => {
    const { onCancel } = montar();
    abrir();
    pasan(1000);
    fireEvent.pointerDown(screen.getByText('¿Borrar la venta?'));
    fireEvent.pointerUp(fondo());
    fireEvent.click(fondo(), { detail: 1 });
    expect(dialogo()).not.toBeNull();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('un clic de verdad en el fondo, pasado el arranque, sí cancela', () => {
    const { onCancel } = montar();
    abrir();
    pasan(1000);
    fireEvent.pointerDown(fondo());
    fireEvent.pointerUp(fondo());
    fireEvent.click(fondo(), { detail: 1 });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(dialogo()).toBeNull();
  });

  it('doble clic en Confirmar: confirma una vez y el segundo clic no llega a lo de detrás', () => {
    const { onConfirm, onFila } = montar();
    abrir();
    pasan(1000);
    fireEvent.click(screen.getByText('Sí, borrar'), { detail: 1 });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(dialogo()).toBeNull();
    // El diálogo ya se fue: el segundo clic cae en la fila que había debajo.
    pasan(80);
    fireEvent.click(screen.getByText('Fila de detrás'), { detail: 2 });
    fireEvent.dblClick(screen.getByText('Fila de detrás'), { detail: 2 });
    expect(onFila).not.toHaveBeenCalled();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    // Pasado el bloqueo, la página responde con normalidad.
    pasan(500);
    fireEvent.click(screen.getByText('Fila de detrás'), { detail: 1 });
    expect(onFila).toHaveBeenCalledTimes(1);
  });

  it('doble clic en Cancelar: el segundo clic tampoco atraviesa', () => {
    const { onCancel, onFila } = montar();
    abrir();
    pasan(1000);
    fireEvent.click(screen.getByText('Cancelar'), { detail: 1 });
    expect(onCancel).toHaveBeenCalledTimes(1);
    pasan(80);
    fireEvent.click(screen.getByText('Fila de detrás'), { detail: 2 });
    expect(onFila).not.toHaveBeenCalled();
  });

  it('Escape sigue cancelando y no bloquea el clic siguiente', () => {
    const { onCancel, onFila } = montar();
    abrir();
    pasan(1000);
    fireEvent.keyDown(document.activeElement || document.body, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(dialogo()).toBeNull();
    fireEvent.click(screen.getByText('Fila de detrás'), { detail: 1 });
    expect(onFila).toHaveBeenCalledTimes(1);
  });

  it('Enter en Confirmar (clic de teclado, detail 0) confirma y no activa el bloqueo', () => {
    const { onConfirm, onFila } = montar();
    abrir();
    pasan(1000);
    fireEvent.click(screen.getByText('Sí, borrar'), { detail: 0 });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(dialogo()).toBeNull();
    fireEvent.click(screen.getByText('Fila de detrás'), { detail: 1 });
    expect(onFila).toHaveBeenCalledTimes(1);
  });
});
