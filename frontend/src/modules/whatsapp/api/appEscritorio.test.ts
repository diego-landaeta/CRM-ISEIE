import { describe, it, expect } from 'vitest';
import { saludDe } from './appEscritorio.api';

// CRM#1572: cómo está la app de escritorio de cada persona.
describe('cómo va la app de alguien', () => {
  const ahora = new Date('2026-12-20T10:00:00Z');
  const base = { prefijo: 'wap_abcdef', vinculada: true, ultimo_latido_at: '2026-12-20T09:30:00Z' };
  it('conectada, callada, sin vincular, pendiente y sin app', () => {
    expect(saludDe(base, ahora)).toBe('al_dia');
    expect(saludDe({ ...base, ultimo_latido_at: '2026-12-17T10:00:00Z' }, ahora)).toBe('callada');
    expect(saludDe({ ...base, vinculada: false }, ahora)).toBe('sin_vincular');
    expect(saludDe({ ...base, prefijo: null }, ahora)).toBe('sin_app');
    expect(saludDe({ ...base, ultimo_latido_at: null }, ahora)).toBe('pendiente');
  });
});
