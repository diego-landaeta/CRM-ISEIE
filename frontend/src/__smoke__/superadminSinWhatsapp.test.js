import { describe, it, expect } from 'vitest';
import { crearCan } from '@/shared/hooks/usePermission';

// Revisión de producción del 03/12: un superadmin con su WhatsApp quitado por persona
// veía la tarjeta de WhatsApp en Webhooks y el servidor le respondía 403.
describe('can() del superadmin', () => {
  const superadmin = { id: 1, role: 'superadmin', roles_extra: [] };

  it('lo puede todo, también sin mapa todavía', () => {
    expect(crearCan(superadmin, null)('facturas.emitir')).toBe(true);
    expect(crearCan(superadmin, { 'whatsapp.usar': true })('whatsapp.usar')).toBe(true);
  });

  it('salvo lo que el servidor le niega con nombre (su WhatsApp quitado por persona)', () => {
    const can = crearCan(superadmin, { 'whatsapp.usar': false, 'facturas.emitir': true });
    expect(can('whatsapp.usar')).toBe(false);
    expect(can('facturas.emitir')).toBe(true);
  });

  it('a los demás roles no les cambia nada', () => {
    const gestora = { id: 2, role: 'gestor', roles_extra: [] };
    expect(crearCan(gestora, { 'whatsapp.usar': true })('whatsapp.usar')).toBe(true);
    expect(crearCan(gestora, { 'whatsapp.usar': false })('whatsapp.usar')).toBe(false);
  });
});
