// Pone la formación a los prospectos que entraron sin ella (#1241, gemela de CRM#1625).
//
//   node scripts/rellenar-formacion.mjs                 solo cuenta: no escribe nada
//   node scripts/rellenar-formacion.mjs --aplicar       escribe, en una sola transacción
//   node scripts/rellenar-formacion.mjs --campus=12     solo un campus
//   node scripts/rellenar-formacion.mjs --dias=90       los de los últimos 90 días (30 si no se dice; 0 = todos)
//
// Las reglas son las del alta (src/modules/leads/formacion-deducida.js) y el
// recorrido está en src/modules/leads/formacion-deducida.relleno.js: este script
// NO las copia, las importa. Por este orden:
//   asociacion  la formación asociada al conjunto o la campaña de Meta (si es una)
//   conjunto    el nombre del conjunto (o de la campaña), sin el país
//   pagina      la ficha de la web por la que entró
//   whatsapp    el primer mensaje de WhatsApp o las notas del alta
//
// Solo toca `leads.producto_interes_id` de los que no tienen y deja una nota en su
// historial. Uno con formación no se toca: se puede pasar las veces que haga falta.
//
// Deshacer: cada prospecto rellenado lleva la nota «🎓 Formación deducida (relleno): #<id>, …».
//   UPDATE leads l SET producto_interes_id = NULL
//     FROM lead_interactions i
//    WHERE i.lead_id = l.id AND i.nota LIKE '🎓 Formación deducida (relleno): #%'
//      AND l.producto_interes_id = substring(i.nota from '#([0-9]+)')::int;
//
// Se niega a tocar una base que no sea la local salvo con PERMITIR_REMOTO=1:
// la de staging y la de producción las toca Diego. Con DATABASE_URL puesta:
//   PERMITIR_REMOTO=1 DATABASE_URL=... node scripts/rellenar-formacion.mjs
import pg from 'pg';
import { rellenarFormaciones } from '../src/modules/leads/formacion-deducida.relleno.js';

const URL_BD = process.env.DATABASE_URL || 'postgresql://crm_user:crm_local@127.0.0.1:15432/crm_dev';
const aplicar = process.argv.includes('--aplicar');
const num = (nombre, defecto) => {
  const arg = process.argv.find((a) => a.startsWith(`--${nombre}=`));
  if (!arg) return defecto;
  const n = Number(arg.split('=')[1]);
  return Number.isInteger(n) && n >= 0 ? n : defecto;
};
const campus = num('campus', null);
const dias = num('dias', 30);
const enLocal = /(127\.0\.0\.1|localhost)/.test(URL_BD);

if (!enLocal && !process.env.PERMITIR_REMOTO) {
  console.error('\n  Esa DATABASE_URL no es local y no la voy a tocar sin PERMITIR_REMOTO=1.\n');
  process.exit(1);
}

const REGLAS = {
  asociacion: 'Asociación del anuncio de Meta',
  conjunto: 'Nombre del conjunto de Meta',
  pagina: 'Ficha de la web',
  whatsapp: 'Primer WhatsApp o notas',
};

// Un cliente y no el pool: la transacción tiene que ir por una sola conexión.
const cli = new pg.Client({ connectionString: URL_BD });
await cli.connect();

try {
  const r = await rellenarFormaciones(cli, { aplicar, campus, dias });
  console.log(`\n  Base: ${enLocal ? 'local' : 'REMOTA'} · ${aplicar ? 'APLICANDO' : 'solo contando (añade --aplicar para escribir)'}`);
  console.log(`  Prospectos sin formación revisados (${dias ? `últimos ${dias} días` : 'todos'}) ... ${r.revisados}`);
  console.log(`  Se les pone formación ............................ ${r.cambios.length}\n`);
  for (const [regla, nombre] of Object.entries(REGLAS)) {
    console.log(`    ${String(r.porRegla[regla] || 0).padStart(6)}  ${nombre}`);
  }
  if (Object.keys(r.porCampus).length) {
    console.log(`\n  Por campus: ${Object.entries(r.porCampus).map(([id, n]) => `#${id} ${n}`).join(' · ')}`);
  }
  console.log('');
  console.log(r.aplicado ? `  Hecho: ${r.cambios.length} prospectos con formación.\n` : '  No se ha escrito nada.\n');
} catch (err) {
  console.error('\n  Falló y no se ha escrito nada:', err.message, '\n');
  process.exitCode = 1;
} finally {
  await cli.end();
}
