// Los años de facturación que se ofrecen: el de ahora y el anterior, en hora de España.

export function anosDeFacturacion(ahora: Date = new Date()): [number, number] {
  const ano = Number(ahora.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }).slice(0, 4));
  return [ano - 1, ano];
}

export const periodoDelAno = (ano: number) => ({ from: `${ano}-01-01`, to: `${ano}-12-31` });

/** El año entero que marca un periodo; null si es otro periodo o ninguno. */
export function anoDelPeriodo({ from, to }: { from: string; to: string }): number | null {
  const ano = Number(String(from || '').slice(0, 4));
  if (!ano) return null;
  const r = periodoDelAno(ano);
  return r.from === from && r.to === to ? ano : null;
}
