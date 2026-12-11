// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';

// Rediseño CRM-ISEIE#1030 (gemela de CRM#1441): el chat en tres columnas (lista, hilo y panel de la persona).
// Lo que se defiende: que con el panel no se pierde ninguna acción —llamar,
// la ficha, el estado y «no volver a escribir»— y que la lista dice lo que
// está sin leer.
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ permissions: { 'whatsapp.usar': true }, user: { id: 5 } }) }));
vi.mock('@/shared/hooks/usePermission', () => ({ default: () => ({ can: () => true }) }));
vi.mock('@/contexts/ProjectContext', () => ({
  useProjectContext: () => ({ activeProject: { id: 1, nombre: 'ISEIE' }, activeIssuer: null, activeIssuerId: null }),
}));
vi.mock('@/modules/whatsapp/components/SelectorDeSesion', () => ({ default: () => null }));
vi.mock('@/modules/links-pago/components/BotonLinkEnChat', () => ({
  default: ({ texto = 'Link de pago', className }) => <button type="button" className={className}>{texto}</button>,
}));

// La lista de mensajes del kit usa un selector que jsdom no sabe leer; aquí no
// se prueba el hilo, así que va una caja simple en su lugar.
vi.mock('@chatscope/chat-ui-kit-react', async (orig) => {
  const real = await orig();
  const Lista = ({ children }) => <div>{children}</div>;
  Lista.Content = ({ children }) => <div>{children}</div>;
  return { ...real, MessageList: Lista };
});

const ana = {
  id: 7, instancia: 'x', jid: '34655210778@s.whatsapp.net', telefono: '34655210778', nombre_push: 'Ana López Sanz',
  avatar_url: null, lead_id: 3, lead_nombre: 'Ana López Sanz', lead_status: 'nuevo', project_id: 1,
  etiquetas_wa: [{ nombre: 'Enero', color: null, waId: 'e1' }], es_grupo: false, no_escribir: false,
  motivo_no_escribir: null, ultimo_at: new Date().toISOString(), no_leidos: 2, ultimo_texto: '¿Cuándo empieza el curso?',
  ultimo_tipo: 'texto', ultimo_direccion: 'entrante',
};
const ok = (data) => Promise.resolve({ success: true, data });
vi.mock('@/modules/whatsapp/api/whatsapp.api', async (orig) => {
  const real = await orig();
  const chatApi = new Proxy({
    conexion: () => ok({ configurado: true, conectado: true, nombre: 'ISEIE', instancia: 'x' }),
    lista: () => ok([ana]),
    hilo: () => ok({ conversacion: ana, mensajes: [], escribiendo: null }),
    sincronizacion: () => ok({ conversaciones: 1, mensajes: 0, entrando: false, haceSegundos: null, adjuntosPendientes: 0, progreso: null }),
    ficha: () => ok({ prospecto: { id: 3, nombre: 'Ana López Sanz', status: 'nuevo', producto: 'Psicología Infantil', responsable: 'Laura Méndez' }, telefono: '34655210778' }),
  }, { get: (t, k) => t[k] || (() => new Promise(() => {})) });
  return { ...real, chatApi, etiquetasWhatsapp: () => ok([]) };
});

import ChatPage from '@/modules/whatsapp/pages/ChatPage';

beforeAll(() => {
  // jsdom no trae ResizeObserver y el marco del chat lo usa para medirse.
  globalThis.ResizeObserver = globalThis.ResizeObserver || class { observe() {} unobserve() {} disconnect() {} };
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
  localStorage.setItem('wa-tour-visto-v1', '1');
  Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || (() => {});
});
afterEach(cleanup);

describe('el chat en tres columnas (CRM-ISEIE#1030)', () => {
  it('la lista dice los no leídos, y el panel trae los datos y las acciones', async () => {
    render(<MemoryRouter><ChatPage /></MemoryRouter>);
    expect(await screen.findByText('Conectado · ISEIE')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Todos', pressed: true })).toBeInTheDocument();
    expect(await screen.findByTitle('2 sin leer')).toHaveTextContent('2');

    fireEvent.click(screen.getAllByText('Ana López Sanz')[0]);
    const panel = await screen.findByRole('region', { name: 'Quién es' });
    expect(within(panel).getByLabelText('Estado del prospecto')).toHaveValue('nuevo');
    expect(await within(panel).findByText('Psicología Infantil')).toBeInTheDocument();
    expect(within(panel).getByText('Laura Méndez')).toBeInTheDocument();

    const acciones = screen.getByRole('region', { name: 'Acciones' });
    expect(within(acciones).getByRole('button', { name: /Llamar/ })).toBeInTheDocument();
    expect(within(acciones).getByRole('button', { name: 'Enviar link de pago' })).toBeInTheDocument();
    expect(within(acciones).getByRole('button', { name: /Abrir ficha/ })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Etiquetas' })).getByText('Enero')).toBeInTheDocument();

    // «No volver a escribir» no desaparece: va en el «⋮» de la cabecera del hilo.
    fireEvent.click(screen.getByRole('button', { name: 'Más acciones' }));
    expect(screen.getByRole('button', { name: /No volver a escribir/ })).toBeInTheDocument();
  });
});
