import { describe, it, expect } from 'vitest';
import { duracionMin, motivoAhora } from './SeguimientoWhatsapp';
import type { FilaSeguimiento } from '../api/whatsapp.api';

// CRM#1572: el porqué de cada fila se cuenta con la hora de AHORA, no la de la foto.
const FOTO = '2026-12-16T07:00:00Z';
const H = 3_600_000;
const fila = (x: Partial<FilaSeguimiento>): FilaSeguimiento => ({
  id: 1, conversacion_id: 1, lead_id: 1, lead_nombre: 'Prueba', lead_estado: 'nuevo', campus: null,
  que_toca: 'contestar', motivo: 'del servidor', ultimo_de: 'cliente', ultimo_at: FOTO,
  parada_horas: 0, espera_horas: null, primera_respuesta_min: null, mediana_respuesta_min: null,
  intentos: 0, ia_punto: null, ia_objecion: null, ia_mensaje: null, hecho_at: null, ...x,
});

describe('seguimiento de WhatsApp en la cola', () => {
  it('duraciones legibles', () => {
    expect(duracionMin(null)).toBe('—');
    expect(duracionMin(0.2)).toBe('1 min');
    expect(duracionMin(45)).toBe('45 min');
    expect(duracionMin(150)).toBe('3 h');
    expect(duracionMin(60 * 72)).toBe('3 días');
  });

  it('contestar: la espera sigue corriendo después de la foto', () => {
    // A las 7 llevaba 2 h esperando; a las 15 lleva 10.
    const f = fila({ espera_horas: 2 });
    const tarde = new Date(FOTO).getTime() + 8 * H;
    expect(motivoAhora(f, FOTO, tarde)).toBe('Te escribió hace 10 h y no tiene respuesta.');
    expect(motivoAhora({ ...f, lead_estado: 'convertido' }, FOTO, tarde)).toMatch(/^Ya es alumno\/a y te escribió/);
  });

  it('volver a escribir: desde su último mensaje', () => {
    const f = fila({ que_toca: 'volver_a_escribir', ultimo_de: 'comercial', ultimo_at: '2026-12-13T07:00:00Z', intentos: 2 });
    expect(motivoAhora(f, FOTO, new Date(FOTO).getTime())).toBe('Lleva 3 días sin contestar (2 intentos): toca volver a escribirle.');
  });

  it('sin datos para contarlo, el texto del servidor', () => {
    expect(motivoAhora(fila({}), null)).toBe('del servidor');
  });
});
