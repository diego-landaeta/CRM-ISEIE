// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { useTemaOscuro } from './useTemaOscuro';

function Muestra() { return <p>{useTemaOscuro() ? 'oscuro' : 'claro'}</p>; }
const poner = (tema) => { document.documentElement.classList.remove('light', 'dark'); document.documentElement.classList.add(tema); };
const original = window.matchMedia;

describe('useTemaOscuro', () => {
  afterEach(() => { cleanup(); document.documentElement.classList.remove('light', 'dark'); window.matchMedia = original; });

  it('manda el tema del CRM aunque el ordenador esté en oscuro', () => {
    window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
    poner('light');
    render(<Muestra />);
    expect(screen.getByText('claro')).toBeTruthy();
  });

  it('cambia al momento al pulsar el botón, sin recargar', async () => {
    poner('dark');
    render(<Muestra />);
    expect(screen.getByText('oscuro')).toBeTruthy();
    act(() => poner('light'));
    await waitFor(() => expect(screen.getByText('claro')).toBeTruthy());
  });
});
