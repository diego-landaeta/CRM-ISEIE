// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/*
  #1420 · Notificaciones cuando el servidor falla (QA, ronda 4).

  Con la API caída, la lista decía «No tienes notificaciones» —que es mentira:
  no se sabe— y «Qué avisos quiero» se quedaba en «Cargando preferencias…»
  para siempre. Ninguna de las dos ofrecía volver a intentarlo.
*/

const servidor = vi.hoisted(() => ({ caido: true }));
const TIPOS = [
  { tipo: 'lead_asignado', clase: 'accion', etiqueta: 'Prospecto asignado', descripcion: null },
  { tipo: 'catalogo_revision', clase: 'aviso', etiqueta: 'Revisión diaria', descripcion: null },
];
const AVISO = {
  id: 1, type: 'lead_asignado', etiqueta: 'Prospecto asignado', clase: 'accion', title: 'Nuevo prospecto: Marta',
  message: null, link_path: null, is_read: false, created_at: new Date().toISOString(), grupo: 'id:1', veces: 1, sin_leer: 1,
  desde: new Date().toISOString(),
};

vi.mock('@/shared/api/client', () => ({
  default: {
    get: async (url: string) => {
      if (servidor.caido) throw Object.assign(new Error('Error interno'), { status: 500 });
      if (url === '/notifications/preferences') return { success: true, data: { tipos: TIPOS, apagados: [], guardable: true, aviso: null } };
      return { success: true, data: [AVISO] };
    },
    patch: async () => ({ success: true }),
    put: async () => ({ success: true }),
  },
}));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

const { default: NotificationsList } = await import('@/modules/notificaciones/components/NotificationsList');
const { default: QueAvisosQuiero } = await import('@/modules/notificaciones/components/QueAvisosQuiero');

beforeEach(() => { servidor.caido = true; });

afterEach(() => cleanup());

describe('Notificaciones · el servidor falla (#1420)', () => {
  it('la lista no dice «No tienes notificaciones»: dice que no se han podido cargar', async () => {
    render(<MemoryRouter><NotificationsList /></MemoryRouter>);
    expect(await screen.findByText('No se han podido cargar las notificaciones.')).toBeInTheDocument();
    expect(screen.queryByText('No tienes notificaciones.')).toBeNull();
  });

  it('«Reintentar» las vuelve a pedir, y salen', async () => {
    render(<MemoryRouter><NotificationsList /></MemoryRouter>);
    const reintentar = await screen.findByRole('button', { name: 'Reintentar' });
    servidor.caido = false;
    fireEvent.click(reintentar);
    expect(await screen.findByText('Nuevo prospecto: Marta')).toBeInTheDocument();
    expect(screen.queryByText('No se han podido cargar las notificaciones.')).toBeNull();
  });

  it('«Qué avisos quiero» no se queda cargando: lo dice y deja reintentar', async () => {
    render(<QueAvisosQuiero />);
    expect(await screen.findByText('No se han podido cargar tus preferencias de avisos.')).toBeInTheDocument();
    expect(screen.queryByText(/Cargando preferencias/)).toBeNull();
    servidor.caido = false;
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('button', { name: /Para hacer/ })).toBeInTheDocument();
  });
});
