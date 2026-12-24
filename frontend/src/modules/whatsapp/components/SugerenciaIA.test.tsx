// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SugerenciaIA } from './SeguimientoWhatsapp';
import type { FilaSeguimiento } from '../api/whatsapp.api';

// CRM#1572, fase 2: lo que leyó Claude en el chat, debajo de cada fila de la cola.
const copiado = vi.hoisted(() => vi.fn(async () => true));
vi.mock('@/shared/lib/clipboard', () => ({ copyToClipboard: copiado }));
vi.mock('@/shared/hooks/useToast', () => ({ toast: vi.fn() }));

const fila = (x: Partial<FilaSeguimiento>): FilaSeguimiento => ({
  id: 1, conversacion_id: 1, lead_id: 1, lead_nombre: 'Prueba', lead_estado: 'nuevo', campus: null,
  que_toca: 'contestar', motivo: null, ultimo_de: 'cliente', ultimo_at: '2026-12-16T07:00:00Z',
  parada_horas: 0, espera_horas: null, primera_respuesta_min: null, mediana_respuesta_min: null,
  intentos: 0, ia_punto: null, ia_objecion: null, ia_mensaje: null, hecho_at: null, ...x,
} as FilaSeguimiento);

describe('la propuesta de la IA en la cola', () => {
  it('sin evaluar, no pinta nada', () => {
    const { container } = render(<SugerenciaIA fila={fila({})} />);
    expect(container.innerHTML).toBe('');
  });

  it('el punto, lo pendiente y el mensaje, que se copia', async () => {
    render(<SugerenciaIA fila={fila({ ia_punto: 'Pregunta por cuotas.', ia_objecion: 'Precio', ia_mensaje: 'Hola, sí hay cuotas.' })} />);
    expect(screen.getByText('Pregunta por cuotas.')).toBeTruthy();
    expect(screen.getByText('Pendiente: Precio')).toBeTruthy();
    expect(screen.getByText(/No se envía sola/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Copiar/ }));
    await waitFor(() => expect(copiado).toHaveBeenCalledWith('Hola, sí hay cuotas.'));
  });
});
