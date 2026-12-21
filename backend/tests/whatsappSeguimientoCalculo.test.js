import { describe, it, expect } from 'vitest';
import {
  turnosDe, cifrasDelChat, queToca, duracion, MAX_INTENTOS,
} from '../src/modules/whatsapp/seguimiento.calculo.js';

// CRM#1572: la cuenta del seguimiento de WhatsApp, con chats escritos a mano.
const AHORA = new Date('2026-12-16T08:00:00Z');
const hace = (h) => new Date(AHORA.getTime() - h * 3600_000);
const cli = (h, tipo = 'texto') => ({ direccion: 'entrante', ts: hace(h), tipo });
const yo = (h, tipo = 'texto') => ({ direccion: 'saliente', ts: hace(h), tipo });

describe('turnos', () => {
  it('junta los mensajes seguidos del mismo lado y ordena por hora', () => {
    const t = turnosDe([yo(1), cli(5), cli(4.9), yo(3), yo(2.9)]);
    expect(t.map((x) => [x.lado, x.mensajes.length])).toEqual([['cliente', 2], ['comercial', 3]]);
  });
  it('se salta lo que no es entrante ni saliente y las fechas rotas', () => {
    expect(turnosDe([{ direccion: 'otra', ts: hace(1) }, { direccion: 'entrante', ts: 'no' }])).toEqual([]);
  });
});

describe('cifras del chat', () => {
  it('sin mensajes no hay cifras', () => {
    expect(cifrasDelChat([], AHORA)).toBeNull();
  });

  it('el cliente escribió el último: espera desde su PRIMER mensaje sin contestar', () => {
    const c = cifrasDelChat([yo(30), cli(5), cli(2)], AHORA);
    expect(c.ultimoDe).toBe('cliente');
    expect(c.esperaHoras).toBe(5);
    expect(c.paradaHoras).toBe(2);
    expect(c.intentos).toBe(0);
  });

  it('tiempo de respuesta: del primer mensaje del cliente al primero del comercial', () => {
    // Cliente a las -10 h y -9,5 h; responde a las -9 h → 60 min. Otra a las -4 h, responde -3,5 h → 30 min.
    const c = cifrasDelChat([cli(10), cli(9.5), yo(9), cli(4), yo(3.5)], AHORA);
    expect(c.primeraRespuestaMin).toBe(60);
    expect(c.medianaRespuestaMin).toBe(45);
    expect(c.respuestas).toBe(2);
  });

  it('lo de fuera de la semana no cuenta en los tiempos', () => {
    const c = cifrasDelChat([cli(24 * 9), yo(24 * 8), cli(2), yo(1)], AHORA);
    expect(c.respuestas).toBe(1);
    expect(c.primeraRespuestaMin).toBe(60);
  });

  it('intentos: tandas del comercial separadas por más de 6 h tras el último del cliente', () => {
    // Tres mensajes seguidos = 1 intento; al día siguiente, otro; dos días después, otro.
    const c = cifrasDelChat([cli(100), yo(99), yo(98.9), yo(98.8), yo(75), yo(30)], AHORA);
    expect(c.ultimoDe).toBe('comercial');
    expect(c.intentos).toBe(3);
    expect(c.paradaHoras).toBe(30);
  });

  it('cuenta de qué tipo ha sido lo del comercial en la semana', () => {
    const c = cifrasDelChat([cli(5), yo(4, 'audio'), yo(3), yo(2, 'llamada')], AHORA);
    expect(c.tipos).toEqual({ audio: 1, texto: 1, llamada: 1 });
    expect(c.mensajesVentana).toBe(4);
  });
});

describe('qué toca hoy', () => {
  it('contestar va antes que volver a escribir, y antes cuanto más espera', () => {
    const espera10 = queToca(cifrasDelChat([yo(50), cli(10)], AHORA));
    const espera2 = queToca(cifrasDelChat([yo(50), cli(2)], AHORA));
    const insistir = queToca(cifrasDelChat([cli(200), yo(60)], AHORA));
    expect(espera10.queToca).toBe('contestar');
    expect(espera10.prioridad).toBeGreaterThan(espera2.prioridad);
    expect(espera2.prioridad).toBeGreaterThan(insistir.prioridad);
    expect(espera10.motivo).toBe('Te escribió hace 10 h y no tiene respuesta.');
  });

  it('volver a escribir solo con 2 días sin respuesta', () => {
    expect(queToca(cifrasDelChat([cli(100), yo(47)], AHORA)).queToca).toBe('esperar');
    const t = queToca(cifrasDelChat([cli(100), yo(49)], AHORA));
    expect(t.queToca).toBe('volver_a_escribir');
    expect(t.motivo).toBe('Lleva 2 días sin contestar: toca volver a escribirle.');
  });

  it(`con ${MAX_INTENTOS} intentos sin respuesta, dejar descansar`, () => {
    const t = queToca(cifrasDelChat([cli(200), yo(150), yo(100), yo(60)], AHORA));
    expect(t.queToca).toBe('dejar_descansar');
    expect(t.prioridad).toBe(0);
  });

  it('a quien ya compró no se le insiste, pero sí se le contesta', () => {
    expect(queToca(cifrasDelChat([cli(200), yo(60)], AHORA), { estadoLead: 'convertido' }).queToca).toBe('esperar');
    const t = queToca(cifrasDelChat([yo(60), cli(3)], AHORA), { estadoLead: 'convertido' });
    expect(t.queToca).toBe('contestar');
    expect(t.motivo).toMatch(/^Ya es alumno\/a/);
  });

  it('menos intentos, antes en la lista', () => {
    const uno = queToca(cifrasDelChat([cli(200), yo(72)], AHORA));
    const dos = queToca(cifrasDelChat([cli(200), yo(140), yo(72)], AHORA));
    expect(uno.prioridad).toBeGreaterThan(dos.prioridad);
  });
});

describe('duración', () => {
  it('minutos, horas y días', () => {
    expect(duracion(0.5)).toBe('30 min');
    expect(duracion(5)).toBe('5 h');
    expect(duracion(72)).toBe('3 días');
  });
});
