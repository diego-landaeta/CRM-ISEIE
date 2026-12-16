// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

/**
 * El resumen de los lunes al supervisor (CRM-ISEIE#877, gemela de CRM#1259), en la pestaña de Supervisión:
 *   · cerrado de serie y sin pedir nada al servidor hasta abrirlo;
 *   · al abrirlo, si le saldría (o por qué no), los tutores con atrasos y el correo tal cual;
 *   · pulsar un tutor lo elige en la lista;
 *   · solo lee: ningún POST, PATCH ni DELETE.
 */

const pedidas: string[] = [];
const escritas: string[] = [];
let respuesta: unknown = null;

const BASE = {
  asunto: '[Campus A] Resumen semanal de tutores: 1 consulta fuera de plazo',
  html: '<!doctype html><html><body><p>Tus tutores esta semana</p></body></html>',
  tutores: 3,
  conAtrasos: [{
    id: 41, nombre: 'Tutor Atrasado', campus: ['Campus A'], disponible: true,
    consultasFueraDePlazo: 1, entregasAtrasadas: 2, alumnosSinMensajes: 0, tareasVencidas: 1, total: 4,
  }],
  totales: { consultasFueraDePlazo: 1, entregasAtrasadas: 2, alumnosSinMensajes: 0, tareasVencidas: 1 },
  umbrales: { horasConsultas: 48, diasEntregas: 5, conEntregas: true },
  envio: { saldria: false, motivo: 'El envío está apagado en este CRM: se enciende en Configuración › Módulos y tareas programadas («Resumen semanal de tutores»).', recibe: true, apagadoPorMi: false, frenoTutores: false, correosActivos: false, hora: 8 },
};

vi.mock('@/shared/api/client', () => ({
  default: {
    get: async (url: string) => { pedidas.push(url); return { success: true, data: respuesta }; },
    post: async (url: string) => { escritas.push(url); return { success: true }; },
    patch: async (url: string) => { escritas.push(url); return { success: true }; },
    put: async (url: string) => { escritas.push(url); return { success: true }; },
    delete: async (url: string) => { escritas.push(url); return { success: true }; },
  },
}));

const { default: ResumenSemanalSupervision, lineaDe } = await import('./ResumenSemanalSupervision');

const pintar = (elegir = vi.fn()) => {
  render(<MemoryRouter><ResumenSemanalSupervision elegir={elegir} /></MemoryRouter>);
  return elegir;
};
const abrir = () => fireEvent.click(screen.getByRole('button', { name: /El resumen de los lunes/ }));

beforeEach(() => { pedidas.length = 0; escritas.length = 0; respuesta = BASE; });
afterEach(() => { cleanup(); });

describe('el resumen de los lunes en Supervisión', () => {
  it('cerrado de serie: no pide nada hasta abrirlo', () => {
    pintar();
    expect(screen.getByRole('button', { name: /El resumen de los lunes/ }).getAttribute('aria-expanded')).toBe('false');
    expect(pedidas).toEqual([]);
  });

  it('al abrirlo: por qué no saldría, el tutor con lo suyo y el enlace a Mis preferencias', async () => {
    pintar();
    abrir();
    expect(await screen.findByText(/No te saldría/)).toBeTruthy();
    expect(screen.getByText(/Módulos y tareas programadas/)).toBeTruthy();
    expect(pedidas).toEqual(['/tutores/supervision/resumen-semanal']);
    expect(screen.getByText('Tutor Atrasado')).toBeTruthy();
    expect(screen.getByText('1 consulta fuera de plazo · 2 entregas sin corregir hace más de 5 días · 1 tarea vencida')).toBeTruthy();
    expect(screen.getByText('1 tutor con algo atrasado de 3.', { exact: false })).toBeTruthy();
    const pref = screen.getByRole('link', { name: /No quiero el resumen/ });
    expect(pref.getAttribute('href')).toBe('/preferencias');
  });

  it('si le saldría, dice cuándo', async () => {
    respuesta = { ...BASE, envio: { ...BASE.envio, saldria: true, motivo: null, correosActivos: true, hora: 9 } };
    pintar();
    abrir();
    expect(await screen.findByText(/Te llegaría el lunes a partir de las 9:00/)).toBeTruthy();
  });

  it('si lo tiene apagado, le ofrece encenderlo', async () => {
    respuesta = { ...BASE, envio: { ...BASE.envio, apagadoPorMi: true, motivo: 'Lo tienes apagado en «Mis preferencias».' } };
    pintar();
    abrir();
    expect(await screen.findByRole('link', { name: 'Encenderlo en Mis preferencias' })).toBeTruthy();
  });

  it('al superadmin sin la excepción: por qué no le llega y sin enlace a Mis preferencias (no tiene la casilla)', async () => {
    respuesta = { ...BASE, envio: { ...BASE.envio, recibe: false, motivo: 'Ves todos los campus por ser superadmin, pero el resumen solo llega a quien tiene «Supervisar tutores» por su rol o por excepción.' } };
    pintar();
    abrir();
    expect(await screen.findByText(/por ser superadmin/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Mis preferencias/ })).toBeNull();
    // El correo se puede ver igual: es lo que le llegaría con la excepción.
    expect(screen.getByRole('button', { name: 'Ver el correo' })).toBeTruthy();
  });

  it('el correo tal cual, en un iframe sin permisos, con su asunto', async () => {
    pintar();
    abrir();
    fireEvent.click(await screen.findByRole('button', { name: 'Ver el correo' }));
    const marco = screen.getByTitle('Vista previa del resumen semanal');
    expect(marco.getAttribute('sandbox')).toBe('');
    expect(marco.getAttribute('srcdoc')).toContain('Tus tutores esta semana');
    expect(screen.getByText(BASE.asunto)).toBeTruthy();
  });

  it('sin nada atrasado: no hay correo que ver', async () => {
    respuesta = { ...BASE, asunto: null, html: null, conAtrasos: [], envio: { ...BASE.envio, motivo: 'Esta semana no hay nada atrasado: no saldría.' } };
    pintar();
    abrir();
    expect(await screen.findByText(/no hay nada atrasado/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ver el correo' })).toBeNull();
  });

  it('pulsar un tutor lo elige; y nada escribe', async () => {
    const elegir = pintar();
    abrir();
    fireEvent.click(await screen.findByRole('button', { name: /Tutor Atrasado/ }));
    expect(elegir).toHaveBeenCalledWith(41);
    expect(escritas).toEqual([]);
  });

  it('si el servidor falla, lo dice y deja reintentar', async () => {
    respuesta = null;
    pintar();
    abrir();
    expect(await screen.findByRole('alert')).toBeTruthy();
    respuesta = BASE;
    fireEvent.click(screen.getByRole('button', { name: 'Volver a intentarlo' }));
    expect(await screen.findByText('Tutor Atrasado')).toBeTruthy();
  });

  it('lineaDe: solo lo que tiene', () => {
    expect(lineaDe({ ...BASE.conAtrasos[0], consultasFueraDePlazo: 0, entregasAtrasadas: 0, tareasVencidas: 0, alumnosSinMensajes: 2 }, 5))
      .toBe('2 alumnos sin mensajes');
  });
});
