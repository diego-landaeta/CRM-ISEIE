/**
 * Gemela de CRM#1441 · La ficha en el móvil: el bloque «Recorrido» de «Resumen» (venta,
 * cuotas y campus en una línea cada uno) con los datos de la ficha. En ISEIE sin la
 * línea del diploma: la ficha no lo trae (`DIPLOMA_EN_LA_FICHA`).
 */
import { describe, expect, it } from 'vitest';
import { recorridoEnCorto } from '@/modules/leads/components/lead-detail/FichaMovil';

const hoy = new Date();
const dia = (n: number) => new Date(hoy.getTime() + n * 864e5).toISOString().slice(0, 10);
const lead = { id: 9001, nombre: 'Persona de prueba', producto_nombre: null } as never;

describe('recorridoEnCorto', () => {
  it('con venta en 10 cuotas, 2 pagadas y una vencida, y sin campus ni diploma', () => {
    const cuotas = Array.from({ length: 10 }, (_, i) => ({
      id: i + 1, numero: i + 1, importe_previsto: 180,
      fecha_vencimiento: dia(-6 + (i - 2) * 30),
      fecha_cobro: i < 2 ? dia(-60) : null,
    }));
    const filas = recorridoEnCorto(lead, {
      ventas: [{ id: 1, importe_total: 1800, importe_pagado: 360, producto_contratado: 'Máster' }] as never,
      cuotas: cuotas as never,
      campus: null,
      diplomas: [],
    });
    expect(filas).toEqual([
      { nombre: 'Venta', valor: '1.800 € · 10 cuotas' },
      { nombre: 'Cuotas', valor: '2 pagadas · 1 vencida' },
      { nombre: 'Campus', valor: 'sin acceso todavía', pendiente: true },
    ]);
  });

  it('sin venta: todo lo que viene después sale en gris', () => {
    const filas = recorridoEnCorto(lead, { ventas: [], cuotas: [], campus: null, diplomas: [] });
    expect(filas.map((f) => f.pendiente)).toEqual([true, true, true]);
    expect(filas[0].valor).toBe('sin venta');
  });
});
