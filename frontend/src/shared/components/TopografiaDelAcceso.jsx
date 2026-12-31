import { useId } from 'react';

/**
 * La forma geométrica del acceso (#1030).
 *
 * Es el mismo dibujo topográfico que tenía el login (Hero Patterns
 * «Topography», MIT), en SVG vivo en vez de imagen de fondo para que pueda
 * trazarse al entrar. Va en tres por tres baldosas de 800 px centradas, así
 * llena cualquier pantalla sin costuras.
 *
 * Con `latidos`, unos pocos nudos de la baldosa del centro laten despacio en
 * el color de acción. Con «reducir movimiento» nada se traza ni late: las
 * reglas están en index.css (.topo-*).
 */

const TRAZOS = [
  'M769 229L1037 260.9M927 880L731 737 520 660 309 538 40 599 295 764 126.5 879.5 40 599-197 493 102 382-31 229 126.5 79.5-69-63',
  'M-31 229L237 261 390 382 603 493 308.5 537.5 101.5 381.5M370 905L295 764',
  'M520 660L578 842 731 737 840 599 603 493 520 660 295 764 309 538 390 382 539 269 769 229 577.5 41.5 370 105 295 -36 126.5 79.5 237 261 102 382 40 599 -69 737 127 880',
  'M520-140L578.5 42.5 731-63M603 493L539 269 237 261 370 105M902 382L539 269M390 382L102 382',
  'M-222 42L126.5 79.5 370 105 539 269 577.5 41.5 927 80 769 229 902 382 603 493 731 737M295-36L577.5 41.5M578 842L295 764M40-201L127 80M102 382L-261 269',
];

const NUDOS = [
  [769, 229], [539, 269], [603, 493], [731, 737], [520, 660], [309, 538], [295, 764],
  [40, 599], [102, 382], [127, 80], [370, 105], [578, 42], [237, 261], [390, 382],
];

// Los que laten, y cuándo: separados para que nunca coincidan dos a la vez.
const LATEN = [
  { nudo: 1, retraso: 2.0 },
  { nudo: 5, retraso: 3.6 },
  { nudo: 2, retraso: 5.2 },
  { nudo: 12, retraso: 6.8 },
];

export function RedTopografica({ className = '', latidos = false }) {
  // latidos: true para los de siempre, o la lista de nudos que deben latir.
  const laten = Array.isArray(latidos)
    ? latidos.map((nudo, i) => ({ nudo, retraso: 2 + i * 1.6 }))
    : latidos ? LATEN : [];
  const recorte = `topo-baldosa-${useId().replace(/:/g, '')}`;
  const baldosas = [];
  for (let fila = 0; fila < 3; fila += 1) {
    for (let col = 0; col < 3; col += 1) baldosas.push([col * 800, fila * 800]);
  }
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 2400 2400"
      width="2400"
      height="2400"
      className={`absolute left-1/2 top-1/2 max-w-none -translate-x-1/2 -translate-y-1/2 ${className}`}
    >
      <defs>
        <clipPath id={recorte}><rect width="800" height="800" /></clipPath>
      </defs>
      {baldosas.map(([dx, dy]) => (
        <g key={`${dx}-${dy}`} transform={`translate(${dx} ${dy})`} clipPath={`url(#${recorte})`}>
          <g fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round">
            {TRAZOS.map((d, i) => (
              <path key={i} d={d} pathLength="1" className="topo-linea" style={{ animationDelay: `${i * 90}ms` }} />
            ))}
          </g>
          <g fill="currentColor">
            {NUDOS.map(([cx, cy], i) => (
              <circle key={i} cx={cx} cy={cy} r="3.5" className="topo-nudo" style={{ animationDelay: `${700 + i * 35}ms` }} />
            ))}
          </g>
        </g>
      ))}
      {laten.length > 0 && (
        <g transform="translate(800 800)">
          {laten.map(({ nudo, retraso }) => {
            const [cx, cy] = NUDOS[nudo];
            return (
              <g key={nudo}>
                <circle cx={cx} cy={cy} r="4" fill="hsl(var(--primary))" className="topo-nudo" style={{ animationDelay: '1200ms' }} />
                <circle cx={cx} cy={cy} r="4" fill="none" stroke="hsl(var(--primary))" strokeWidth="1.5" className="topo-late" style={{ animationDelay: `${retraso}s` }} />
              </g>
            );
          })}
        </g>
      )}
    </svg>
  );
}
