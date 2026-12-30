// El precio con la moneda del producto («1.200,00 €»). formatCurrency solo
// sabe euros, y un producto puede ir en otra (#1389). En un solo sitio para el
// Catálogo y la ficha, que lo enseñaba crudo («1200.00 EUR», QA de la #1411).
export function precioDe(p: { precio?: number | string | null; moneda?: string | null }): string {
  const n = Number(p.precio);
  if (p.precio == null || p.precio === '' || Number.isNaN(n)) return '—';
  try {
    return new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: p.moneda || 'EUR' }).format(n);
  } catch {
    return `${n.toLocaleString('es-ES')} ${p.moneda || ''}`.trim();
  }
}
