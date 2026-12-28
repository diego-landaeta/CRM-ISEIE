// Los contratos que ya habían llegado dentro del envío, a su sitio en la ficha.
//
//   node scripts/contratos-de-admision.mjs                          solo cuenta: no escribe nada
//   node scripts/contratos-de-admision.mjs --aplicar                los enseña en su ficha, sin borrar nada
//   node scripts/contratos-de-admision.mjs --aplicar --quitar-pdf   además quita del envío el PDF
//
// El CRM monta el contrato al abrirlo (admision.contrato.pdf.js). Aquí se monta cada uno y
// se compara con el que mandó la web: solo si dicen lo mismo, palabra por palabra, se deja
// apuntado. El que no salga igual se guarda como archivo, tal como llegó.
//
//   · --quitar-pdf NO SE PUEDE DESHACER: con copia de la base antes, y solo con permiso.
//     Solo lo quita de los que salen iguales.
//   · Va de una en una: cada envío puede pesar 10 MB.
//   · Por pantalla solo salen números de matrícula, nunca datos de la persona.
//
// Se lanza desde la carpeta del servidor, con el .env del entorno y con el MISMO usuario que
// la API. Fuera de la base local pide PERMITIR_REMOTO=1.
import 'dotenv/config';

const aplicar = process.argv.includes('--aplicar');
const quitarPdf = aplicar && process.argv.includes('--quitar-pdf');
const enLocal = /(127\.0\.0\.1|localhost):15432/.test(process.env.DATABASE_URL || '');
if (aplicar && !enLocal && !process.env.PERMITIR_REMOTO) {
  console.error('\n  Esta base no es la de desarrollo: para escribir hace falta PERMITIR_REMOTO=1.\n');
  process.exit(1);
}

const { default: pool } = await import('../src/shared/config/db.js');
const { pasarContratos } = await import('../src/modules/matriculas/admision.contratos.js');

try {
  const r = await pasarContratos({ aplicar, quitarPdf });
  console.log(`\n  ${aplicar ? 'APLICANDO' : 'Solo contando (añade --aplicar para escribir)'}`);
  console.log(`  Con el PDF del contrato en el envío: ${r.encontrados}`);
  console.log(`  Salen iguales y se montan al abrirlos: ${r.iguales.length}${quitarPdf ? ' (PDF quitado del envío)' : ''}`);
  console.log(`  No salen iguales, se quedan como archivo: ${r.distintos.length}${r.distintos.length ? ` (matrículas ${r.distintos.join(', ')})` : ''}`);
  for (const { id, motivo } of r.fallidos) console.log(`  Matrícula ${id}: no vale. ${motivo}`);
  console.log('');
  if (r.fallidos.length) process.exitCode = 1;
} finally {
  await pool.end();
}
