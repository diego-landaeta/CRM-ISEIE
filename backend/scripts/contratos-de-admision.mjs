// Saca a su documento los contratos que ya habían llegado dentro del envío.
//
//   node scripts/contratos-de-admision.mjs              solo cuenta: no escribe nada
//   node scripts/contratos-de-admision.mjs --aplicar    guarda cada contrato en su matrícula
//
// Desde la migración 409 el webhook guarda el contrato como los demás documentos. Los
// de antes siguen como texto en `matriculas.datos_admision`: este guion los pasa por el
// mismo camino que el webhook (mismo tope de 10 MB, mismo tipo real, misma línea en el
// historial). No copia esa lógica, la importa.
//
//   · No borra ni cambia `datos_admision`: el envío se queda como llegó.
//   · No toca una matrícula que ya tenga contrato: se puede pasar las veces que haga falta.
//   · Solo mira los que vienen en texto (`data:…`); no descarga enlaces.
//   · Va de una en una: cada envío puede pesar 10 MB.
//   · Por pantalla solo salen números de matrícula, nunca datos de la persona.
//
// Se lanza desde backend/ con el .env del entorno y con el MISMO usuario que la API, para
// que los archivos queden con su dueño. Fuera de la base local pide PERMITIR_REMOTO=1.
import 'dotenv/config';

const aplicar = process.argv.includes('--aplicar');
const enLocal = /(127\.0\.0\.1|localhost):15432/.test(process.env.DATABASE_URL || '');
if (aplicar && !enLocal && !process.env.PERMITIR_REMOTO) {
  console.error('\n  Esta base no es la de desarrollo: para escribir hace falta PERMITIR_REMOTO=1.\n');
  process.exit(1);
}

const { default: pool } = await import('../src/shared/config/db.js');
const { sacarContratos } = await import('../src/modules/matriculas/admision.contratos.js');

try {
  const r = await sacarContratos({ aplicar });
  console.log(`\n  ${aplicar ? 'APLICANDO' : 'Solo contando (añade --aplicar para escribir)'}`);
  console.log(`  Con contrato en el envío y sin documento: ${r.encontrados}`);
  console.log(`  ${aplicar ? 'Guardados' : 'Se guardarían'}: ${r.validos.length}${r.validos.length ? ` (matrículas ${r.validos.join(', ')})` : ''}`);
  for (const { id, motivo } of r.fallidos) console.log(`  Matrícula ${id}: no vale. ${motivo}`);
  console.log('');
  if (r.fallidos.length) process.exitCode = 1;
} finally {
  await pool.end();
}
