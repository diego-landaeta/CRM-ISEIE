import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  motivoNifNoValido, errorNifEscrito, nifEstrictoPara, NIF_ESTRICTO_DESDE,
} from '@/shared/lib/nifCliente';
import { invoiceFaltantes } from '@/modules/invoices/api/invoices.api';
import { errorDelNif } from '@/modules/factura-automatica/components/DatosFiscalesVenta';

/*
  CRM#1396 · NIF obligatorio y válido. La regla del frontal tiene que dar lo
  mismo que la del servidor (`backend/tests/nifCliente1396.test.js`, mismos
  casos) y cortar en la misma fecha.
*/

const CASOS: [string | null, string, boolean][] = [
  ['48392017V', 'España', true],
  ['48.392.017-v', 'España', true],
  ['ES48392017V', 'España', true],
  ['Y4829175V', 'España', true],
  ['X1234567L', 'España', false],
  ['B93806404', 'España', true],
  ['48392017A', 'España', false],
  ['00000000T', 'España', false],
  ['12345678Z', 'España', false],
  ['11111111H', 'España', false],
  ['0000', 'España', false],
  ['0001', 'México', false],
  ['00000', 'Colombia', false],
  ['12345', 'Perú', false],
  ['98765', 'Perú', false],
  ['PENDIENTE', 'México', false],
  ['—', 'España', false],
  ['', 'España', false],
  [null, 'España', false],
  ['GODE561231GR8', 'México', true],
  ['1032456789', 'Colombia', true],
  ['20512345678', 'Perú', true],
  ['48392017V', '', true],
];

describe('#1396 · la regla del NIF en el frontal', () => {
  it.each(CASOS)('«%s» (%s) → %s', (nif, pais, vale) => {
    expect(motivoNifNoValido(nif, pais) === null).toBe(vale);
  });

  it('los mismos casos que la prueba del servidor', () => {
    const servidor = readFileSync(path.resolve(__dirname, '../../../backend/tests/nifCliente1396.test.js'), 'utf8');
    for (const [nif] of CASOS) {
      if (nif) expect(servidor, `falta «${nif}» en la prueba del servidor`).toContain(`'${nif}'`);
    }
  });

  it('el corte es la misma fecha que en el servidor', () => {
    const servidor = readFileSync(path.resolve(__dirname, '../../../backend/src/shared/utils/nifCliente.js'), 'utf8');
    const fecha = servidor.match(/process\.env\.NIF_ESTRICTO_DESDE \|\| '([^']+)'/)?.[1];
    expect(fecha).toBeTruthy();
    expect(new Date(fecha as string).getTime()).toBe(NIF_ESTRICTO_DESDE.getTime());
  });

  it('el aviso bajo el campo: relleno, letra mal; vacío no es error', () => {
    expect(errorNifEscrito('00000000T', 'España')).toMatch(/de relleno/);
    expect(errorNifEscrito('48392017A', 'España')).toMatch(/letra o el dígito de control/);
    expect(errorNifEscrito('', 'España')).toBeNull();
    expect(errorDelNif({ nif: '0000', direccion: '', codigo_postal: '', ciudad: '', pais: 'México' })).toMatch(/de relleno/);
  });
});

describe('#1396 · «Completar datos»: lo estricto, solo en las nuevas', () => {
  const despues = new Date(NIF_ESTRICTO_DESDE.getTime() + 3600e3).toISOString();
  const antes = new Date(NIF_ESTRICTO_DESDE.getTime() - 3600e3).toISOString();
  const factura = (cliente_nif: string, created_at: string) => ({
    cliente_nombre: 'Cliente', cliente_nif, cliente_direccion: 'Calle 1', cliente_ciudad: 'Madrid',
    cliente_cp: '28001', cliente_pais: 'España', created_at,
  });

  it('una vieja con «0000» no pide nada; una nueva, un NIF válido', () => {
    expect(nifEstrictoPara({ created_at: antes })).toBe(false);
    expect(nifEstrictoPara({ created_at: despues })).toBe(true);
    expect(nifEstrictoPara({})).toBe(false);
    expect(invoiceFaltantes(factura('0000', antes))).toEqual([]);
    expect(invoiceFaltantes(factura('00000000T', despues)).join()).toMatch(/NIF\/DNI válido/);
    expect(invoiceFaltantes(factura('48392017V', despues))).toEqual([]);
  });
});
