// @vitest-environment jsdom
// ISEIE no tiene un setup común de pruebas: el entorno y la limpieza entre pruebas se ponen aquí.
import { afterEach as despuesDeCada } from 'vitest';
import { cleanup as limpiar } from '@testing-library/react';
despuesDeCada(() => limpiar());
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, act, fireEvent, cleanup } from '@testing-library/react';
import Toaster from '@/shared/components/layout/Toaster';
import { toast } from '@/shared/hooks/useToast';

/*
  CRM-ISEIE#863 (gemela de CRM#1237) · Los avisos emergentes: un lector de pantalla no los leía, la X no
  tenía nombre, en el móvil se salían 16 px por la izquierda, la descripción de un
  error no llegaba a 4,5:1 y, si el foco se había perdido, se quedaba en <body>.
*/
afterEach(() => { cleanup(); document.body.innerHTML = ''; });

const avisar = (t) => act(() => { toast({ duration: 0, ...t }); });

describe('Toaster accesible (#863)', () => {
  it('la región de avisos existe aunque no haya ninguno, para que el lector la tenga lista', () => {
    render(<Toaster />);
    expect(screen.getByRole('region', { name: 'Avisos' })).toBeTruthy();
  });

  it('un aviso normal es un «status» educado y uno de error es un «alert» que interrumpe', () => {
    render(<Toaster />);
    avisar({ title: 'Guardado' });
    avisar({ title: 'No se ha podido', variant: 'destructive' });
    const estado = screen.getByRole('status');
    expect(estado.textContent).toContain('Guardado');
    expect(estado.getAttribute('aria-live')).toBe('polite');
    const alerta = screen.getByRole('alert');
    expect(alerta.textContent).toContain('No se ha podido');
    expect(alerta.getAttribute('aria-live')).toBe('assertive');
  });

  it('la X tiene nombre y cierra el aviso', () => {
    render(<Toaster />);
    avisar({ title: 'Guardado' });
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar aviso' }));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('en el móvil no se sale: 16 px a cada lado y 380 px solo desde sm', () => {
    render(<Toaster />);
    const c = screen.getByRole('region', { name: 'Avisos' }).className;
    expect(c).toContain('inset-x-4');
    expect(c).toContain('sm:w-[380px]');
    expect(c).not.toMatch(/(^|\s)w-full(\s|$)/);
  });

  it('la descripción de un error hereda el color del aviso (no el gris de poco contraste)', () => {
    render(<Toaster />);
    avisar({ title: 'No se ha podido', description: 'Inténtalo otra vez', variant: 'destructive' });
    expect(screen.getByText('Inténtalo otra vez').className).not.toContain('text-muted-foreground');
  });

  it('si el foco se había perdido en <body>, va al aviso; si está en otra parte, no se toca', () => {
    render(<><Toaster /><button type="button">Otra cosa</button></>);
    document.body.focus();
    avisar({ title: 'Lista recargada' });
    expect(document.activeElement).toBe(screen.getByRole('status'));

    const boton = screen.getByRole('button', { name: 'Otra cosa' });
    boton.focus();
    avisar({ title: 'Otro aviso' });
    expect(document.activeElement).toBe(boton);
  });
});
