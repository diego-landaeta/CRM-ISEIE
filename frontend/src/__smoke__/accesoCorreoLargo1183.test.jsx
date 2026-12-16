// @vitest-environment jsdom
// Gemela de CRM#1569 (QA ronda 9). ISEIE no tiene setup común: el entorno va aquí.
import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
afterEach(cleanup);
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * CRM-ISEIE#1183 (gemela de CRM#1569) · QA del acceso, ronda 9: un correo que el servidor no acepta (más de
 * 64 letras antes de la @) salía como «Email invalido», el texto crudo del
 * servidor. Ahora se dice en la pantalla, en claro, y no se manda nada.
 */
const login = vi.hoisted(() => vi.fn());
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ isAuthenticated: false, loading: false, user: null, login }),
}));

const { default: LoginPage } = await import('@/shared/pages/LoginPage');

function intentar(correo) {
  render(<MemoryRouter initialEntries={['/login']}><LoginPage /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: correo } });
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'clave' } });
  fireEvent.click(screen.getByRole('button', { name: /iniciar sesión/i }));
}

describe('el acceso con un correo que no vale', () => {
  it.each([
    ['larguísimo antes de la @', `${'nombre-muy-largo.'.repeat(8)}@dominio.example.com`],
    ['sin @', 'persona.dominio.com'],
    ['sin dominio', 'persona@'],
  ])('%s: lo dice en claro y no llama al servidor', async (_, correo) => {
    login.mockReset();
    intentar(correo);
    expect(await screen.findByText(/Ese correo no parece válido/)).toBeTruthy();
    expect(login).not.toHaveBeenCalled();
  });

  it('un correo normal sí se manda', async () => {
    login.mockReset().mockResolvedValue(undefined);
    intentar('persona@dominio.com');
    await vi.waitFor(() => expect(login).toHaveBeenCalledWith('persona@dominio.com', 'clave'));
  });
});
