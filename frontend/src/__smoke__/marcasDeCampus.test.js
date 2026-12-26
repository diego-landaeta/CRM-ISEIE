import { describe, it, expect } from 'vitest';
import { getMarcaLocal } from '@/shared/lib/marcas';

describe('marcas de campus (gemela del 360)', () => {
  it('cada campus con marca la sirve desde /projects/marcas/<slug>.webp', () => {
    expect(getMarcaLocal('iseie')).toMatch(/\/projects\/marcas\/iseie\.webp$/);
    expect(getMarcaLocal('academia-ia')).toMatch(/\/projects\/marcas\/academia-ia\.webp$/);
  });

  it('ICTESS US usa la de ICTESS; sin marca o sin slug, nada', () => {
    expect(getMarcaLocal('ictess-us')).toMatch(/marcas\/ictess\.webp$/);
    expect(getMarcaLocal('otro')).toBeNull();
    expect(getMarcaLocal(undefined)).toBeNull();
  });
});
