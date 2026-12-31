import { beforeEach, describe, expect, it, vi } from 'vitest';

/* Lo fijado arriba del menú (Diego, 30/12/2026): se valida y no pisa lo demás de `notes`. */
const query = vi.hoisted(() => vi.fn());
vi.mock('../src/shared/config/db.js', () => ({ query, default: { query } }));
const { guardarMenuFijado, leerMenuFijado, menuFijadoValido } = await import('../src/modules/users/menu-fijado.js');

beforeEach(() => { query.mockReset().mockResolvedValue({ rows: [] }); });

describe('menu_fijado', () => {
  it('acepta direcciones del CRM, sin repetir', () => {
    expect(menuFijadoValido(['/links-pago', '/', '/links-pago'])).toEqual(['/links-pago', '/']);
  });

  it.each([['texto'], [['links']], [['//otra.web']], [['https://otra.web']], [['/x?y=1']], [[3]], [Array(41).fill('/a')]])('rechaza %j', (malo) => {
    expect(() => menuFijadoValido(malo)).toThrow(/menu_fijado/);
  });

  it('guarda en la fila global y conserva lo que ya hubiera en notes', async () => {
    await guardarMenuFijado(7, ['/links-pago']);
    const [sql, valores] = query.mock.calls[0];
    expect(sql).toContain('|| EXCLUDED.notes');
    expect(sql).toContain('VALUES ($1, NULL,');
    expect(valores).toEqual([7, '["/links-pago"]']);
  });

  it('sin fila, o si la base falla, no hay nada fijado y no se cae la entrada', async () => {
    expect(await leerMenuFijado(7)).toEqual([]);
    query.mockRejectedValue(new Error('x'));
    expect(await leerMenuFijado(7)).toEqual([]);
  });
});
