// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';

// Revisión de producción del 03/12: quien no tiene WhatsApp (ni usarlo ni
// supervisarlo) abría el chat y cada efecto pedía /conexion, /chats, /etiquetas y
// /sincronizacion: cuatro 403. Ahora se le dice por qué y no se pide nada.
const permisos = { usar: false, supervisar: false };
vi.mock('@/shared/hooks/usePermission', () => ({
  default: () => ({ can: (p) => (p === 'whatsapp.usar' ? permisos.usar : p === 'whatsapp.supervisar' ? permisos.supervisar : false) }),
}));
const pedidas = [];
vi.mock('@/modules/whatsapp/api/whatsapp.api', async (orig) => {
  const real = await orig();
  const espia = new Proxy({}, { get: (_, k) => (...a) => { pedidas.push(String(k)); return new Promise(() => {}); } });
  return { ...real, chatApi: espia, etiquetasWhatsapp: (...a) => { pedidas.push('etiquetas'); return new Promise(() => {}); } };
});

import ChatPage from '@/modules/whatsapp/pages/ChatPage';

afterEach(() => { cleanup(); pedidas.length = 0; });

describe('el chat de WhatsApp sin WhatsApp', () => {
  it('sin usar ni supervisar: dice por qué y no pide nada al servidor', () => {
    permisos.usar = false; permisos.supervisar = false;
    render(<MemoryRouter><ChatPage /></MemoryRouter>);
    expect(screen.getByTestId('chat-sin-whatsapp')).toHaveTextContent('No tienes activado el WhatsApp del CRM');
    expect(pedidas).toEqual([]);
  });
});
