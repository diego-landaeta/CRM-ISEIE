import { describe, it, expect } from 'vitest';
import { CRON, instrucciones, nombreDelArchivo } from './instrucciones';

describe('el .md de la lectura de mensajes', () => {
  it('es de una sola empresa y manda parar si ve otra', () => {
    const md = instrucciones({ empresa: 'Empresa Uno S.L.', campus: ['Norte', 'Sur'] });
    expect(md).toContain('SOLO para esta empresa');
    expect(md).toContain('Norte, Sur');
    expect(md).toContain('Si sale otra empresa, para aquí');
  });
  it('usa las herramientas que existen y el horario después de las 7', () => {
    const md = instrucciones({ empresa: 'X', campus: ['Y'] });
    for (const h of ['mis_proyectos', 'seguimiento_por_evaluar', 'guardar_evaluacion_seguimiento', 'cola_por_priorizar', 'guardar_prioridades', 'Cómo se decide la prioridad', CRON]) expect(md).toContain(h);
    expect(CRON).toBe('CRON_TZ=Europe/Madrid 30 7 * * *');
  });
  it('nombre de archivo limpio', () => {
    expect(nombreDelArchivo('Formación Ñandú, S.L.')).toBe('pendientes-whatsapp-formacion-nandu-s-l.md');
  });
});
