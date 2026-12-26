/**
 * Medidor de las reglas del diseño (docs/DISENO.md): cuenta lo que se salta las que se pueden
 * contar en los ficheros de pantalla que cambia la rama frente a la base.
 *   node scripts/reglas-diseno.cjs [base=origin/staging] [--detalle]
 * Cada pasada de revisión del rediseño baja estos totales; la última termina en cero.
 */
const { execSync } = require('child_process');
const fs = require('fs'); const path = require('path');
const args = process.argv.slice(2); const detalle = args.includes('--detalle');
const wt = path.resolve(__dirname, '..');
const [base = 'origin/staging'] = args.filter((a) => !a.startsWith('--'));
const files = execSync(`git -C "${wt}" diff --name-only ${base}...HEAD`).toString().trim().split('\n')
  .filter((f) => /frontend\/src\/.*\.(jsx|tsx)$/.test(f) && !/\/(test|__smoke__)\/|\.test\.|shared\/components\/ui\//.test(f));

const ESCALA = new Set(['0', '0.5', '1', '2', '3', '4', '6', '8', '10', '12', '16', 'px', 'fila', 'tarjeta', 'bloque']);
const REGLAS = [
  ['1 tarjeta a mano (bg-card + border en vez de <Card>)', /className=["'`{][^"'`]*\bbg-card\b[^"'`]*\bborder\b/],
  ['1 tabla a mano (<table> en vez de <Tabla>)', /<table\b/],
  ['1 botón a mano (<button className=…> con fondo o borde)', /<button\b[^>]*className=["'`{][^"'`]*\b(bg-primary|bg-blue|border-border|border\b)/],
  ['1 esquinas sueltas (rounded-md/xl/2xl/3xl fuera de las piezas)', /\brounded-(md|xl|2xl|3xl)\b/],
  ['1 cifra con la pieza vieja (KpiCard en vez de Cifra/FranjaCifras)', /<KpiCard\b/],
  ['4 color suelto de Tailwind (text/bg/border-red|green|amber…-NNN)', /\b(text|bg|border)-(red|green|emerald|amber|yellow|orange|blue|sky|rose|violet|indigo|teal|slate|gray|zinc)-\d{2,3}\b/],
  ['5 espaciado fuera de escala', null],
  ['11 degradado (bg-gradient / from-… to-…)', /\bbg-gradient-|\bfrom-[a-z]+-\d+\b.*\bto-[a-z]+-\d+\b/],
  ['11 desenfoque de cristal (backdrop-blur)', /\bbackdrop-blur/],
  ['11 sombra grande (shadow-lg/xl/2xl)', /\bshadow-(lg|xl|2xl)\b/],
  ['11 MAYÚSCULAS espaciadas (uppercase + tracking)', /\buppercase\b.*\btracking-|\btracking-(wider|widest)\b/],
  ['11 chispas fuera de IA (Sparkle / MagicWand)', /\b(Sparkle|MagicWand)\b/],
  ['11 emoji en la interfaz', /\p{Extended_Pictographic}/u],
  ['9 «...» en un texto (va «…»)', /(['"`>])[^'"`<>{}]*[A-Za-zÁÉÍÓÚáéíóúñ]\.\.\.(?![.\w])/],
];
const tot = Object.fromEntries(REGLAS.map(([n]) => [n, 0])); const ejemplos = Object.fromEntries(REGLAS.map(([n]) => [n, []]));
const reEspCorchete = /(?<![\w-])-?(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|space-y|space-x)-\[(\d+(?:\.\d+)?)px\]/g;
const ESCALA_PX = new Set([0, 2, 4, 8, 12, 16, 24, 32, 40, 48, 64]);
const reEsp = /(?<![\w-])-?(?:p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr|gap|gap-x|gap-y|space-y|space-x)-([0-9.]+|px|fila|tarjeta|bloque)\b/g;
for (const f of files) {
  const ruta = path.join(wt, f); if (!fs.existsSync(ruta)) continue;
  const corto = f.replace('frontend/src/', '');
  fs.readFileSync(ruta, 'utf8').split(/\r?\n/).forEach((l, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(l)) return; // comentarios fuera
    for (const [n, re] of REGLAS) {
      if (n.startsWith('11 chispas') && /ai-chat|ia-analisis|reports-ia|ia-dashboard/.test(corto)) continue;
      if (re) { if (re.test(l)) { tot[n]++; ejemplos[n].push(`${corto}:${i + 1}`); } continue; }
      let m; reEsp.lastIndex = 0;
      while ((m = reEsp.exec(l))) if (!ESCALA.has(m[1]) && m[1] !== '1.5' && m[1] !== '2.5') { tot[n]++; ejemplos[n].push(`${corto}:${i + 1} ${m[0]}`); }
      reEspCorchete.lastIndex = 0;
      while ((m = reEspCorchete.exec(l))) if (!ESCALA_PX.has(Number(m[1])) && m[1] !== '6' && m[1] !== '10') { tot[n]++; ejemplos[n].push(`${corto}:${i + 1} ${m[0]}`); }
    }
  });
}
console.log(`${path.basename(wt)} · ${files.length} ficheros de pantalla`);
for (const [n] of REGLAS) {
  console.log(`${String(tot[n]).padStart(5)}  ${n}`);
  if (detalle && ejemplos[n].length) console.log('        ' + ejemplos[n].slice(0, 12).join('\n        '));
}
