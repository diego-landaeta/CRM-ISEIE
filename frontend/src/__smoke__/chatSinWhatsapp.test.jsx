// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';

// Revisión de producción del 03/12: quien no tiene WhatsApp entraba en
// /whatsapp/chat escribiendo la dirección y, mientras llegaba el mapa de
// permisos (la guarda de AppLayout deja pasar la página en ese rato), el chat
// pedía /conexion, /chats, /etiquetas y /sincronizacion: cuatro 403.
const estado = { mapa: null, usar: false, supervisar: false };
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ permissions: estado.mapa }) }));
vi.mock('@/shared/hooks/usePermission', () => ({
  // Como crearCan con un superadmin: sin mapa, todo que sí.
  default: () => ({ can: (p) => (!estado.mapa ? true : p === 'whatsapp.usar' ? estado.usar : p === 'whatsapp.supervisar' ? estado.supervisar : false) }),
}));
const pedidas = [];
vi.mock('@/modules/whatsapp/api/whatsapp.api', async (orig) => {
  const real = await orig();
  const espia = new Proxy({}, { get: (_, k) => () => { pedidas.push(String(k)); return new Promise(() => {}); } });
  return { ...real, chatApi: espia, etiquetasWhatsapp: () => { pedidas.push('etiquetas'); return new Promise(() => {}); } };
});

import ChatPage from '@/modules/whatsapp/pages/ChatPage';

afterEach(() => { cleanup(); pedidas.length = 0; });

describe('el chat de WhatsApp antes de saber si se puede usar', () => {
  it('al entrar, sin el mapa de permisos todavía: no pinta nada ni pide nada', () => {
    estado.mapa = null;
    const { container } = render(<MemoryRouter><ChatPage /></MemoryRouter>);
    expect(container).toBeEmptyDOMElement();
    expect(pedidas).toEqual([]);
  });

  it('con el mapa y sin usar ni supervisar: dice por qué y no pide nada', () => {
    estado.mapa = { 'whatsapp.usar': false }; estado.usar = false; estado.supervisar = false;
    render(<MemoryRouter><ChatPage /></MemoryRouter>);
    expect(screen.getByTestId('chat-sin-whatsapp')).toHaveTextContent('No tienes activado el WhatsApp del CRM');
    expect(pedidas).toEqual([]);
  });

  it('con supervisar pero sin usar (sin WhatsApp propio): el aviso, sin pedir su sesión', () => {
    estado.mapa = { 'whatsapp.usar': false, 'whatsapp.supervisar': true }; estado.usar = false; estado.supervisar = true;
    render(<MemoryRouter><ChatPage /></MemoryRouter>);
    expect(screen.getByTestId('chat-sin-whatsapp')).toBeInTheDocument();
    expect(pedidas).toEqual([]);
  });
});
