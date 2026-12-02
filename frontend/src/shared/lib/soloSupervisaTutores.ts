/**
 * ¿Solo supervisa tutores? (UX del 28/11, CRM-ISEIE#885, gemela de CRM#1266.) Tiene «Supervisar tutores» y
 * ni sus propios cursos (`tutores.mis_cursos`) ni la administración del campus
 * (`tutores.campus_administracion`). Es la misma regla con la que «Mi campus» le
 * abre directamente la pestaña «Supervisión de tutores» (y solo esa), y con la que
 * el menú le pone «Supervisar tutores» en vez de «Mi campus»:
 * así el menú y la pantalla nunca dicen cosas distintas.
 */
export function soloSupervisaTutores(can?: ((permiso: string) => boolean) | null): boolean {
  if (typeof can !== 'function') return false;
  return can('tutores.supervisar') === true
    && can('tutores.mis_cursos') !== true
    && can('tutores.campus_administracion') !== true;
}
