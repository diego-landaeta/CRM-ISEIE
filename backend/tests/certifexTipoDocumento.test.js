import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { editarSchema, nuevoDiplomaSchema } from '../src/modules/certifex/certifex.validation.js';

// Tipo de documento del diploma (Diego, 14/12/2026): una alumna mexicana dio su CURP y el
// diploma decía «DNI». En «Editar» y en «Nuevo diploma» se elige el tipo, y Certifex imprime
// «<tipo> <número>». Sin base.

const nuevo = { centro: 'academiaia', leadId: 12, productoId: 345, dni: '12345678z' };

describe('tipo de documento · validación', () => {
  it('«Editar» acepta el tipo solo, y CURP, Cédula o C.C. tal cual', () => {
    for (const t of ['CURP', 'Pasaporte', 'Cédula', 'C.C.', 'C.I.']) {
      const r = editarSchema.safeParse({ matriculaId: 7, tipoDocumento: t });
      expect(r.success, t).toBe(true);
      expect(r.data.tipoDocumento).toBe(t);
    }
  });

  it('«DNI», vacío o null es el de siempre (null)', () => {
    for (const t of ['DNI', 'dni', '', '  ', null]) {
      const r = editarSchema.safeParse({ matriculaId: 7, tipoDocumento: t });
      expect(r.success, String(t)).toBe(true);
      expect(r.data.tipoDocumento).toBeNull();
    }
  });

  it('rechaza números, símbolos y rótulos largos', () => {
    for (const t of ['CURP1', '<b>', 'A', 'Documento nacional de identidad', '-CURP']) {
      expect(editarSchema.safeParse({ matriculaId: 7, tipoDocumento: t }).success, t).toBe(false);
    }
  });

  it('«Nuevo diploma» lo acepta opcional, junto al DNI obligatorio', () => {
    expect(nuevoDiplomaSchema.parse(nuevo).tipoDocumento).toBeUndefined();
    expect(nuevoDiplomaSchema.parse({ ...nuevo, tipoDocumento: 'CURP' }).tipoDocumento).toBe('CURP');
    expect(nuevoDiplomaSchema.safeParse({ ...nuevo, tipoDocumento: 'CURP<1>' }).success).toBe(false);
  });
});

describe('tipo de documento · va a Certifex', () => {
  const src = readFileSync(new URL('../src/modules/certifex/certifex.diplomas.js', import.meta.url), 'utf8');
  it('«Editar» y «Nuevo diploma» lo mandan en /solicitudes/dni', () => {
    expect(src.match(/tipoDocumento: d\.tipoDocumento/g)?.length).toBeGreaterThanOrEqual(2);
  });
  it('si el Certifex conectado no lo guarda, se dice (no se da por hecho)', () => {
    expect(src).toContain('TIPO_DOCUMENTO_NO_DISPONIBLE');
    expect(src).toContain('todavía no guarda el tipo');
  });
});
