// @vitest-environment jsdom
// Gemela de CRM#1583. ISEIE no tiene setup común: el entorno va aquí.
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

/**
 * Informes a 375 px: el embudo «Hasta qué seguimiento llega cada uno» tiene siete
 * columnas de ancho fijo (más de 430 px) y ensanchaba la página entera 90 px
 * (visto en la QA de CRM#711). Ahora se desliza por dentro, como las tablas.
 */
vi.mock('@/shared/api/client', () => ({
  default: {
    get: vi.fn(async () => ({
      success: true,
      data: {
        cohorte: {
          entraron: 40,
          embudo: [
            { nivel: 1, personas: 40, pct: 100, compraron: 6, tasa: 15, mediana_desde_anterior_seg: 11160 },
            { nivel: 2, personas: 22, pct: 55, compraron: 4, tasa: 18, mediana_desde_anterior_seg: 86400 * 2 },
          ],
        },
        actividad: {},
      },
    })),
  },
}));

const { default: PanelSeguimiento } = await import('@/shared/components/PanelSeguimiento');

describe('el embudo de seguimiento en el móvil', () => {
  it('va dentro de su propio desplazamiento horizontal y con ancho mínimo para sus columnas', async () => {
    render(<PanelSeguimiento projectId={1} from="2026-12-01" to="2026-12-16" />);
    await screen.findByText('Hasta qué seguimiento llega cada uno');
    const lista = document.querySelector('[data-embudo-seguimiento]');
    expect(lista).toBeTruthy();
    expect(lista.className).toMatch(/min-w-\[28rem\]/);
    expect(lista.parentElement.className).toMatch(/overflow-x-auto/);
    expect(lista.textContent).toMatch(/6 compraron/);
  });
});
