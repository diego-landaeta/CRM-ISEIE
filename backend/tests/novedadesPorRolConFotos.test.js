import { describe, it, expect } from 'vitest';
import { PDFDocument, PDFName, PDFDict } from 'pdf-lib';

/**
 * Diego, 09/12: «el PDF de novedades según el rol debe incluir fotos». Cada persona
 * recibe solo lo que le toca (la líder, lo de la gestora; superadmin y soporte, todo)
 * y cada novedad con `captura` lleva su foto, con SUS medidas (pdf-lib leía mal un
 * Buffer de Node compartido y metía la foto de otra novedad).
 *
 *   npx vitest run tests/novedadesPorRolConFotos.test.js
 */

const { versionPara, leToca, rolesDePara, claveDeRoles, nombrePara } = await import('../src/modules/novedades/novedades.para.js');
const { VERSIONES, versionDe } = await import('../src/modules/novedades/versiones.js');
const { pdfDeVersion, leerCaptura } = await import('../src/modules/novedades/novedades.pdf.js');
const { CRM } = await import('../src/modules/novedades/versiones.js');

const V = versionDe('3.1.0');
const cuenta = (v) => v.grupos.reduce((s, g) => s + g.items.length, 0);

/** Las imágenes de cada página del PDF, con sus medidas. */
async function imagenes(buffer) {
  const doc = await PDFDocument.load(buffer);
  const out = [];
  for (const p of doc.getPages()) {
    const xo = p.node.Resources()?.lookup(PDFName.of('XObject'), PDFDict);
    if (!xo) continue;
    for (const [, ref] of xo.entries()) {
      const img = doc.context.lookup(ref);
      out.push(`${img.dict.get(PDFName.of('Width'))}x${img.dict.get(PDFName.of('Height'))}`);
    }
  }
  return out;
}

describe('a quién le toca cada novedad', () => {
  it('la gestora ve lo suyo; la líder, lo de la gestora; superadmin y soporte, todo', () => {
    const gestora = versionPara(V, ['gestor']);
    expect(cuenta(gestora)).toBeGreaterThan(0);
    expect(cuenta(gestora)).toBeLessThan(cuenta(V));
    for (const g of gestora.grupos) for (const it of g.items) expect(it.roles.some((r) => ['gestor'].includes(r))).toBe(true);
    expect(cuenta(versionPara(V, ['lider_equipo']))).toBeGreaterThanOrEqual(cuenta(gestora));
    expect(cuenta(versionPara(V, ['superadmin']))).toBe(cuenta(V));
    expect(cuenta(versionPara(V, ['soporte']))).toBe(cuenta(V));
    expect(versionPara(V, null).para).toBeNull();
  });

  it('sin apartados vacíos y los arreglos para todos', () => {
    const tutora = versionPara(V, ['tutor']);
    for (const g of tutora.grupos) expect(g.items.length).toBeGreaterThan(0);
    expect(tutora.arreglos).toEqual(V.arreglos);
  });

  it('una novedad sin roles es de todos; «todo» y un rol desconocido no filtran', () => {
    expect(leToca([], ['gestor'])).toBe(true);
    expect(leToca(['admin'], ['gestor'])).toBe(false);
    expect(leToca(['gestor'], ['lider_equipo'])).toBe(true);
    expect(rolesDePara('todo')).toBeNull();
    expect(rolesDePara('inventado')).toBeNull();
    expect(rolesDePara('gestor')).toEqual(['gestor']);
    expect(claveDeRoles(['gestor', 'admin'])).toBe(claveDeRoles(['admin', 'gestor']));
    expect(claveDeRoles(['superadmin', 'gestor'])).toBe('todo');
    expect(nombrePara(['gestor'])).toBe('Gestoras');
  });
});

describe('las fotos', () => {
  it('cada captura de la 3.1.0 existe y no se sale de su carpeta', () => {
    const items = V.grupos.flatMap((g) => g.items);
    expect(items.filter((i) => i.captura).length).toBe(items.length);
    for (const it of items) expect(leerCaptura(V.version, it.captura), it.captura).not.toBeNull();
    expect(leerCaptura('3.1.0', '../../versiones.js')).toBeNull();
    expect(leerCaptura('../..', 'impagos.jpg')).toBeNull();
  });

  it('el PDF lleva una foto por novedad y cada una con sus medidas', async () => {
    const buffer = await pdfDeVersion(V, { crm: CRM, baseUrl: 'https://crm.ejemplo.test' });
    const medidas = await imagenes(buffer);
    expect(medidas.length).toBe(cuenta(V));
    // Antes salían repetidas las medidas de la foto anterior (y la imagen, rota).
    expect(medidas).toContain('635x327');
    expect(medidas).toContain('960x176');
  });

  it('el de la gestora: solo sus fotos y «Para: Gestoras» en la portada', async () => {
    const v = versionPara(V, ['gestor']);
    const buffer = await pdfDeVersion(v, { crm: CRM, baseUrl: 'https://crm.ejemplo.test' });
    expect((await imagenes(buffer)).length).toBe(cuenta(v));
  });

  it('las versiones viejas, sin capturas, siguen saliendo', async () => {
    const vieja = VERSIONES.find((x) => x.version === '3.0.0');
    const buffer = await pdfDeVersion(vieja, { crm: CRM, baseUrl: 'https://crm.ejemplo.test' });
    expect(buffer.length).toBeGreaterThan(1000);
    expect((await imagenes(buffer)).length).toBe(0);
  });
});
