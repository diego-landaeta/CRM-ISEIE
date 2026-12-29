import { describe, it, expect } from 'vitest';
import {
  sumarDias, vencimientoEfectivo, diaDeSuspension, motivoParaNoSuspender, trasReactivar, acuerdoValido, textoVence,
} from '../src/modules/impagos/impagos.reglas.js';
import { correoAlAlumno } from '../src/modules/impagos/impagos.service.js';
import { textoDelFallo } from '../src/modules/impagos/impagos.moodle.js';
import { MoodleError } from '../src/shared/services/moodle.client.js';

/** CRM#1439: las decisiones, sin base de datos ni Moodle. */

describe('fechas del impago (CRM#1439)', () => {
  it('suma días cruzando meses y años', () => {
    expect(sumarDias('2026-12-30', 2)).toBe('2027-01-01');
    expect(sumarDias('2027-03-01', -1)).toBe('2027-02-28');
  });

  it('manda la fecha acordada; si no, la del vencimiento', () => {
    expect(vencimientoEfectivo({ fecha_vencimiento: '2026-12-01', acuerdo_fecha: '2026-12-10' })).toBe('2026-12-10');
    expect(diaDeSuspension({ fecha_vencimiento: '2026-12-01' })).toBe('2026-12-03');
    expect(diaDeSuspension({ fecha_vencimiento: '2026-12-01' }, 5)).toBe('2026-12-06');
  });

  it('el acuerdo: de mañana en adelante y como mucho a 90 días', () => {
    expect(acuerdoValido('2026-12-08', '2026-12-08')).toMatch(/mañana/);
    expect(acuerdoValido('2026-12-09', '2026-12-08')).toBeNull();
    expect(acuerdoValido('2027-03-09', '2026-12-08')).toMatch(/90 días/);
    expect(acuerdoValido('2026-02-31', '2026-01-08')).toMatch(/no es válida/);
  });
});

describe('cuándo no se suspende (CRM#1439)', () => {
  const cuota = { fecha_vencimiento: '2026-12-01', fecha_venta: '2026-10-01' };
  const ok = { cuota, cuenta: { id: 7, suspendido: false }, conexion: {} };

  it('con todo en orden, se suspende', () => {
    expect(motivoParaNoSuspender(ok)).toBeNull();
  });

  it('cada motivo, y el cobro sin asociar va primero', () => {
    expect(motivoParaNoSuspender({ ...ok, cobrosSinAsociar: 1, cuenta: null })).toMatch(/un cobro de Stripe sin asociar/);
    expect(motivoParaNoSuspender({ ...ok, cobrosSinAsociar: 2 })).toMatch(/2 cobros/);
    expect(motivoParaNoSuspender({ ...ok, cuota: { ...cuota, fecha_venta: '2026-12-05' } })).toMatch(/anterior a la venta/);
    expect(motivoParaNoSuspender({ ...ok, conexion: null })).toMatch(/no tiene Moodle conectado: hay que quitarle el acceso a mano/);
    expect(motivoParaNoSuspender({ ...ok, conexion: { error: 'token caducado' } })).toMatch(/token caducado/);
    expect(motivoParaNoSuspender({ ...ok, cuenta: null })).toMatch(/no tiene cuenta/);
    expect(motivoParaNoSuspender({ ...ok, cuenta: { id: 7, suspendido: true } })).toMatch(/ya estaba suspendida/);
  });

  it('el plugin sin la versión que suspende se dice claro', () => {
    expect(textoDelFallo(new MoodleError('x', 'SIN_FUNCION'))).toMatch(/1\.18\.1/);
    expect(textoDelFallo(new Error('se cortó'))).toMatch(/se cortó/);
  });
});

describe('al reactivar (CRM#1439)', () => {
  it('solo lo que sigue siendo del CRM; lo que tocó una persona, a mano', () => {
    expect(trasReactivar('reactivada')).toEqual({ estado: 'reactivada', aMano: false });
    expect(trasReactivar('no_estaba_suspendida')).toEqual({ estado: 'reactivada', aMano: false });
    expect(trasReactivar('motivo_distinto')).toEqual({ estado: 'a_mano', aMano: true });
    expect(trasReactivar('no_existe').aMano).toBe(true);
    expect(trasReactivar('raro')).toBeNull();
  });
});

describe('los textos (CRM#1439)', () => {
  it('el aviso del día que vence dice la cuota, lo que debía y cuándo se suspende', () => {
    const t = textoVence({ alumno: 'Alumna Inventada', programa: 'Curso X', campus: 'Campus Y', numero: 2, total_cuotas: 6, importe: 120, debia_antes: 120, fecha_vencimiento: '2026-12-08' });
    expect(t.titulo).toBe('Vence hoy sin pagar: Alumna Inventada');
    expect(t.mensaje).toContain('cuota 2 de 6');
    expect(t.mensaje).toContain('Ya debía 120,00');
    expect(t.mensaje).toContain('se suspende el 10 de diciembre de 2026');
    expect(textoVence({ alumno: 'A', numero: 1, importe: 1, fecha_vencimiento: '2026-12-08' }, { modo: 'avisos' }).mensaje).not.toContain('se suspende');
  });

  it('el correo al alumno: el texto de Carlos con el correo de facturación, sin datos de más', () => {
    const c = correoAlAlumno({ nombre: 'Campus Y', correo_facturacion: 'facturacion@ejemplo.test' }, { alumno: 'Alumna Inventada' });
    expect(c.asunto).toBe('Tu acceso al campus está suspendido temporalmente');
    expect(c.htmlContent).toContain('mailto:facturacion@ejemplo.test');
    expect(c.htmlContent).toContain('Hola Alumna,');
    expect(c.htmlContent).not.toContain('Hola Hola');
    expect(c.htmlContent).toContain('El equipo de Campus Y');
    expect(c.htmlContent).not.toContain('CRM');
    const r = correoAlAlumno({ nombre: 'Campus Y', correo_facturacion: 'f@ejemplo.test' }, { alumno: 'A', reactivado: true });
    expect(r.asunto).toContain('vuelve a estar activo');
  });
});
