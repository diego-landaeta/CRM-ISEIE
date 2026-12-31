/** Horas con dos decimales, para poder sumarlas y multiplicarlas en la hoja. */
const horas = (segundos) => Math.round(segundos / 36) / 100;

/** El libro de «Equipo»: por persona, por tarea y por día. Recibe lo que enseña la pantalla. */
export async function excelDelEquipo(personas, { desde, hasta }) {
  const { default: ExcelJS } = await import('exceljs');
  const libro = new ExcelJS.Workbook();
  const hoja = (nombre, columnas, filas) => {
    const h = libro.addWorksheet(nombre, { views: [{ state: 'frozen', ySplit: 1 }] });
    h.columns = columnas.map(([header, key, width]) => ({
      header, key, width, style: key === 'horas' ? { numFmt: '0.00' } : key === 'dia' ? { numFmt: 'dd/mm/yyyy' } : {},
    }));
    h.getRow(1).font = { bold: true };
    h.addRows(filas);
    return h;
  };
  const PERSONA = ['Persona', 'persona', 32];
  const HORAS = ['Horas', 'horas', 10];
  hoja('Por persona', [PERSONA, HORAS], [
    ...personas.map((p) => ({ persona: p.nombre, horas: horas(p.segundos) })),
    { persona: 'Total', horas: horas(personas.reduce((s, p) => s + p.segundos, 0)) },
  ]).lastRow.font = { bold: true };
  hoja('Por tarea', [PERSONA, ['Tarea', 'tarea', 44], ['Proyecto', 'proyecto', 26], HORAS], personas.flatMap((p) => p.tareas.map((t) => ({
    persona: p.nombre, tarea: t.tarea || 'Sin tarea', proyecto: t.proyecto || '', horas: horas(t.segundos),
  }))));
  hoja('Por día', [PERSONA, ['Día', 'dia', 12], HORAS], personas.flatMap((p) => p.dias.map((d) => ({
    persona: p.nombre, dia: new Date(`${d.dia}T00:00:00Z`), horas: horas(d.segundos),
  }))));
  const notas = libro.addWorksheet('Cómo se cuenta');
  notas.columns = [{ width: 100 }];
  notas.addRows([
    [`Horas medidas por el contador del ${desde} al ${hasta}, en días de Madrid.`],
    ['Las horas van en decimales: 1,50 es una hora y media. No hay horas añadidas a mano.'],
  ]);
  return Buffer.from(await libro.xlsx.writeBuffer());
}
