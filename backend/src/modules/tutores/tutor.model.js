import bcrypt from 'bcrypt';
import { query, getClient } from '../../shared/config/db.js';
import { AppError } from '../../shared/utils/AppError.js';

/*
  QUE UN CURSO TENGA TUTOR HOY.

  No basta con la casilla `activa`: una colaboracion puede estar marcada activa
  y su vigencia haber terminado, y entonces ese curso no lo lleva nadie aunque
  la fila siga ahi. Al reves tambien: un tramo que empieza el mes que viene no
  deberia tapar el curso desde hoy.

  La regla estaba escrita en la lista de colaboraciones --como `rige_hoy`-- pero
  «Formaciones sin tutor» solo miraba `activa`, asi que un curso cuya
  colaboracion caducaba no volvia nunca al panel. Carlos, 17/09: «si se quita un
  tutor de colaboracion de un curso, ese curso vuelve a estar disponible y por
  tanto debe de volver al panel de cursos sin tutor».

  Vive aqui una sola vez. `alias` es como se llame la tabla en cada consulta.
*/
export const RIGE_HOY = (alias = 'c') => `(
  ${alias}.activa
  AND ${alias}.vigente_desde <= CURRENT_DATE
  AND (${alias}.vigente_hasta IS NULL OR ${alias}.vigente_hasta >= CURRENT_DATE)
)`;

// Tutores y colaboraciones.
//
// El dinero NO se calcula aqui todavia: esta es la fase 1, la de dar de alta
// gente y decir que formacion lleva cada uno, desde cuando y a que porcentaje.
// El calculo llega despues, y necesita antes una decision sobre desde donde se
// cuenta lo cobrado.

// ── Tutores ─────────────────────────────────────────────────────────────────

/**
 * Si el tutor está en alguno de esos campus (#245: su ficha solo para quien comparte campus).
 *
 * También por sus EMPRESAS (QA de Diego, 22/10, punto 7). `tutor_empresas` no
 * copia filas en `user_projects` —se resuelve al consultar (#187), al revés que
 * `user_empresas`—, así que mirando solo `user_projects` un tutor dado de alta
 * por empresa no estaba en ningún campus y su ficha daba «no encontrado».
 */
export async function tieneAlgunCampus(tutorId, projectIds) {
  if (!Array.isArray(projectIds) || !projectIds.length) return false;
  const { rows } = await query(
    `SELECT 1 FROM user_projects WHERE user_id = $1 AND project_id = ANY($2::int[])
     UNION ALL
     SELECT 1 FROM tutor_empresas te
       JOIN projects p ON p.sociedad_emisora_id = te.issuer_id AND p.active = true
      WHERE te.tutor_id = $1 AND p.id = ANY($2::int[])
     LIMIT 1`,
    [tutorId, projectIds.map(Number)]);
  return rows.length > 0;
}

/**
 * El buscador (Ctrl K, #591): un tutor por nombre o correo, sin acentos.
 * Solo lo que sale en el resultado: ni DNI, ni IBAN, ni banco, ni notas
 * (esos se ven en su ficha, con su guarda). `campus` null: todos.
 */
export async function buscar({ q, campus, limit = 5 }) {
  const { rows } = await query(
    `SELECT u.id, u.nombre, u.email, u.active,
            (SELECT string_agg(DISTINCT pr.nombre, ' · ' ORDER BY pr.nombre)
               FROM user_projects up JOIN projects pr ON pr.id = up.project_id
              WHERE up.user_id = u.id) AS marcas
       FROM users u
      WHERE u.role IN ('tutor', 'tutor_redactor')
        AND (unaccent(COALESCE(u.nombre, '')) ILIKE unaccent($1) OR u.email ILIKE $1)
        AND ($2::int[] IS NULL OR EXISTS (
              SELECT 1 FROM user_projects up
               WHERE up.user_id = u.id AND up.project_id = ANY($2::int[])))
      ORDER BY u.active DESC, u.nombre
      LIMIT $3`,
    [`%${q}%`, campus, limit],
  );
  return rows;
}

export async function listar({ projectId, projectIds = null, activos = true }) {
  // Con un proyecto elegido no se corta en seco: primero los profesores de ESE
  // proyecto y despues los de los demas proyectos de la MISMA SOCIEDAD.
  //
  // Se hace asi porque quien lleva CEDIA tambien firma las facturas del resto de
  // marcas de su sociedad, y necesita saber a quien esta pagando. Lo que no ve
  // nunca es a los profesores de otra sociedad.
  //
  // En «todos los proyectos» salen todos, cada uno con sus marcas al lado.
  const { rows } = await query(
    `WITH alcance AS (
       SELECT p.id,
              (p.id = $1) AS es_el_elegido
         FROM projects p
        -- Con una SOCIEDAD elegida, el alcance son sus campus y punto: no se
        -- amplia a la sociedad de nadie porque ya ES una sociedad.
        WHERE ($2::int[] IS NOT NULL AND p.id = ANY($2::int[]))
           OR ($2::int[] IS NULL AND (
                $1::int IS NULL
                OR p.id = $1
                OR (p.sociedad_emisora_id IS NOT NULL
                    AND p.sociedad_emisora_id = (SELECT sociedad_emisora_id FROM projects WHERE id = $1))))
     )
     SELECT u.id, u.nombre, u.email, u.active, u.last_login_at,
            -- «Aun no ha entrado»: tiene un enlace pendiente Y nunca ha iniciado
            -- sesion. Lo segundo es lo que distingue la invitacion real (caducada o
            -- no, sigue sin haber entrado) de «he olvidado mi clave» (#37), que deja
            -- un token en un tutor que ya entraba, y que nadie limpia al caducar.
            (u.set_password_token IS NOT NULL AND u.last_login_at IS NULL) AS pendiente_de_entrar,
            perfil.dni_nif, perfil.iban, perfil.banco, perfil.telefono, perfil.notas,
            -- Sus cursos dentro del alcance: los de fuera no son asunto de esta pantalla.
            (SELECT count(*) FROM tutor_collaborations c
               JOIN products pp ON pp.id = c.product_id
              WHERE c.tutor_id = u.id AND c.activa
                AND pp.project_id IN (SELECT id FROM alcance)) AS formaciones,
            -- En cuantas marcas da clase en total, aunque no se vean todas aqui.
            (SELECT count(DISTINCT pp2.project_id) FROM tutor_collaborations c2
               JOIN products pp2 ON pp2.id = c2.product_id
              WHERE c2.tutor_id = u.id AND c2.activa) AS proyectos,
            -- Los nombres de sus marcas, para enseñarlos sin otra consulta.
            (SELECT string_agg(DISTINCT pr3.nombre, ' · ' ORDER BY pr3.nombre)
               FROM user_projects up3 JOIN projects pr3 ON pr3.id = up3.project_id
              WHERE up3.user_id = u.id) AS marcas,
            -- ¿Es de la marca que hay elegida arriba, o de una hermana?
            -- (también si le llega por su empresa entera, como en tieneAlgunCampus)
            (EXISTS (SELECT 1 FROM user_projects upx
                      WHERE upx.user_id = u.id AND ($1::int IS NULL OR upx.project_id = $1))
             OR EXISTS (SELECT 1 FROM tutor_empresas tex
                          JOIN projects px ON px.sociedad_emisora_id = tex.issuer_id AND px.active = true
                         WHERE tex.tutor_id = u.id AND ($1::int IS NULL OR px.id = $1))) AS es_de_este_proyecto
       FROM users u
       LEFT JOIN tutor_profiles perfil ON perfil.user_id = u.id
      WHERE u.role IN ('tutor', 'tutor_redactor')
        ${activos ? 'AND u.active' : ''}
        -- Por sus campus o por sus EMPRESAS (QA de Diego, 22/10, punto 7): un
        -- tutor dado de alta por empresa no tiene filas en user_projects.
        AND (EXISTS (SELECT 1 FROM user_projects up
                      WHERE up.user_id = u.id AND up.project_id IN (SELECT id FROM alcance))
             OR EXISTS (SELECT 1 FROM tutor_empresas te
                          JOIN projects p ON p.sociedad_emisora_id = te.issuer_id AND p.active = true
                         WHERE te.tutor_id = u.id AND p.id IN (SELECT id FROM alcance)))
      ORDER BY es_de_este_proyecto DESC, u.nombre`,
    [projectId || null, (Array.isArray(projectIds) && projectIds.length) ? projectIds.map(Number) : null]
  );
  return rows;
}

export async function ficha(tutorId) {
  const { rows: [t] } = await query(
    `SELECT u.id, u.nombre, u.email, u.active, u.last_login_at,
            p.dni_nif, p.iban, p.banco, p.telefono, p.notas
       FROM users u
       LEFT JOIN tutor_profiles p ON p.user_id = u.id
      WHERE u.id = $1 AND u.role IN ('tutor', 'tutor_redactor')`,
    [tutorId]
  );
  return t || null;
}

// Le pone una contraseña y jubila el token del correo: si se dejara vivo, el
// enlace de «pon tu contraseña» seguiria funcionando y cualquiera que lo tuviera
// podria cambiarsela.
//
// Coste 12, el mismo que usa el resto del CRM. Bajarlo aqui haria que las
// contraseñas de los tutores fueran mas faciles de romper que las de todos los
// demas, y nadie se enteraria.
export async function ponerContrasena(userId, password) {
  const hash = await bcrypt.hash(password, 12);
  await query(
    `UPDATE users
        SET password_hash = $2,
            set_password_token = NULL,
            set_password_expires = NULL,
            updated_at = NOW()
      WHERE id = $1`,
    [userId, hash]
  );
}

/**
 * Cambiar el nombre del tutor. Vive en `users` y solo se toca si es OTRO:
 * un UPDATE que escribe lo mismo ensucia `updated_at` y no dice nada.
 */
export async function renombrarTutor(tutorId, nombre) {
  const { rows } = await query(
    `UPDATE users SET nombre = $2, updated_at = now()
      WHERE id = $1 AND role IN ('tutor', 'tutor_redactor') AND nombre IS DISTINCT FROM $2
      RETURNING id, nombre`,
    [tutorId, String(nombre).trim()]
  );
  return rows[0] || null;
}

export async function guardarPerfil(tutorId, datos = {}) {
  // Lo que NO se manda no se toca.
  //
  // Antes esto escribia los cuatro campos siempre, con `|| null`. Como el alta
  // es el unico sitio que los rellena y nadie puso el IBAN, cualquier guardado
  // posterior que no los trajera los borraba — y lo unico que hay en esa tabla
  // son los TELEFONOS: 16 de 16 en MultiCRM, con 1 DNI y 0 IBAN.
  //
  // O sea que conectar una pantalla de edicion sobre esto tal cual, con los
  // campos en blanco, se llevaba por delante el unico dato bueno. Y no habria
  // aviso: un UPDATE que pone null a algo que ya era null no se distingue del
  // que borra.
  //
  // La regla, explicita:
  //
  //   campo ausente  → no se toca
  //   null o vacio   → se borra, porque alguien lo ha vaciado a proposito
  //
  // Zod ya distingue las dos cosas: `optional()` deja el campo fuera del objeto
  // y `nullable()` lo deja en null.
  const COLUMNAS = { dniNif: 'dni_nif', iban: 'iban', banco: 'banco', telefono: 'telefono', notas: 'notas' };

  const presentes = Object.keys(COLUMNAS).filter((k) => datos[k] !== undefined);
  const valor = (k) => {
    const v = datos[k];
    return typeof v === 'string' ? (v.trim() || null) : (v ?? null);
  };

  // Sin nada que guardar no se escribe, pero SI se devuelve el perfil: quien
  // llama espera una ficha, no un hueco.
  if (!presentes.length) {
    const { rows: [actual] } = await query(
      'SELECT * FROM tutor_profiles WHERE user_id = $1', [tutorId]
    );
    return actual || null;
  }

  const columnas = presentes.map((k) => COLUMNAS[k]);
  const valores = presentes.map(valor);
  const huecos = columnas.map((_, i) => `$${i + 2}`);
  const alActualizar = columnas.map((c, i) => `${c} = $${i + 2}`).join(', ');

  const { rows: [p] } = await query(
    `INSERT INTO tutor_profiles (user_id, ${columnas.join(', ')})
     VALUES ($1, ${huecos.join(', ')})
     ON CONFLICT (user_id) DO UPDATE
       SET ${alActualizar},
           updated_at = NOW()
     RETURNING *`,
    [tutorId, ...valores]
  );
  return p;
}

// ── Colaboraciones ──────────────────────────────────────────────────────────

export async function colaboraciones({ tutorId, productId, soloActivas = false, projectIds = null }) {
  const cond = [];
  const params = [];
  // Solo las de esos campus (la formación manda): quien no lo ve todo no ve las de otra empresa.
  if (Array.isArray(projectIds)) { params.push(projectIds.map(Number)); cond.push(`p.project_id = ANY($${params.length}::int[])`); }
  if (tutorId) { params.push(tutorId); cond.push(`c.tutor_id = $${params.length}`); }
  if (productId) { params.push(productId); cond.push(`c.product_id = $${params.length}`); }
  if (soloActivas) cond.push('c.activa');

  const { rows } = await query(
    `SELECT c.*, u.nombre AS tutor, p.nombre AS formacion, p.precio,
            -- De que marca es cada curso: un profesor puede dar clase en varias.
            p.project_id, pr.nombre AS proyecto,
            -- Una colaboracion puede estar marcada activa y aun asi no regir
            -- hoy, si su vigencia ya termino. Se dice por separado para que la
            -- pantalla no tenga que recalcularlo. La regla es la de RIGE_HOY.
            ${RIGE_HOY('c')} AS rige_hoy
       FROM tutor_collaborations c
       JOIN users u ON u.id = c.tutor_id
       JOIN products p ON p.id = c.product_id
       JOIN projects pr ON pr.id = p.project_id
      ${cond.length ? 'WHERE ' + cond.join(' AND ') : ''}
      ORDER BY u.nombre, pr.nombre, p.nombre, c.vigente_desde DESC`,
    params
  );
  return rows;
}

// Se comprueba ANTES de guardar: dos tramos del mismo tutor y formacion no
// pueden solaparse. Si lo hicieran no habria forma de saber que porcentaje
// aplicar a un pago de esas fechas, y el tutor cobraria de mas o de menos sin
// que nadie lo notara.
//
// `ejecutar` es por donde va la consulta: el pool, por defecto, o el cliente de
// una transaccion. «Cobra desde» mueve varias a la vez y cada comprobacion
// tiene que ver lo que la anterior ya cambio, o dos tramos podrian pasar el
// filtro por separado y chocar juntos.
export async function haySolape({ tutorId, productId, desde, hasta, excluirId = null }, ejecutar = query) {
  const { rows } = await ejecutar(
    `SELECT id, vigente_desde, vigente_hasta FROM tutor_collaborations
      WHERE tutor_id = $1 AND product_id = $2
        AND ($5::int IS NULL OR id <> $5)
        AND vigente_desde <= COALESCE($4::date, DATE '9999-12-31')
        AND COALESCE(vigente_hasta, DATE '9999-12-31') >= $3::date`,
    [tutorId, productId, desde, hasta || null, excluirId]
  );
  return rows;
}

/**
 * «Cobra desde» de un tutor: la misma fecha de inicio para TODAS sus
 * colaboraciones activas.
 *
 * Diego, 13/10, al abrir «Editar tutor»: «ni me deja poner la fecha de inicio
 * del tutor». Y Carlos queria «colocar fecha de ingreso en el CRM y poder
 * cambiarla a más antes para que cuadren». Hasta hoy solo se podia formacion a
 * formacion, con «Editar» en cada fila.
 *
 * Lo que NO hace, a proposito:
 *   - no genera comisiones. Eso sigue siendo el boton «Calcular», que no
 *     duplica y se puede revisar antes de pagar;
 *   - no toca las comisiones ya generadas: la generacion usa ON CONFLICT DO
 *     NOTHING, asi que adelantar la fecha solo AÑADE las que falten al pulsar
 *     Calcular, y retrasarla no borra nada del historial;
 *   - no salta el corte general: la generacion cuenta desde
 *     GREATEST(aplica_desde, vigente_desde), y poner 2025 aqui no paga nada
 *     anterior a `tutor_settings.aplica_desde`.
 *
 * Una colaboracion que no se puede mover se deja como esta y se devuelve en
 * `noCambiadas` con el motivo: o terminaria antes de empezar (la base lo
 * prohibe con un CHECK) o se solaparia con otro tramo suyo de esa misma
 * formacion. Mejor que mover las demas y decir «hecho» en bloque.
 *
 * Todo en una transaccion: si algo falla a medias, no se queda ninguna movida.
 */
export async function cambiarCobraDesde(tutorId, desde) {
  const client = await getClient();
  const ejecutar = (sql, params) => client.query(sql, params);
  try {
    await client.query('BEGIN');
    // FOR UPDATE: que nadie edite una de estas filas mientras se repasan.
    const { rows: colabs } = await client.query(
      `SELECT c.id, c.product_id, c.vigente_desde, c.vigente_hasta, p.nombre AS formacion
         FROM tutor_collaborations c
         JOIN products p ON p.id = c.product_id
        WHERE c.tutor_id = $1 AND c.activa
        ORDER BY p.nombre, c.id
          FOR UPDATE OF c`,
      [tutorId]
    );

    const cambiadas = [];
    const noCambiadas = [];
    let sinCambio = 0;
    for (const c of colabs) {
      const antes = String(c.vigente_desde).slice(0, 10);
      const hasta = c.vigente_hasta ? String(c.vigente_hasta).slice(0, 10) : null;
      if (antes === desde) { sinCambio += 1; continue; }

      if (hasta && hasta < desde) {
        noCambiadas.push({
          id: c.id, formacion: c.formacion, desde: antes, hasta,
          motivo: `Termina el ${hasta}, antes de esa fecha.`,
        });
        continue;
      }

      const choques = await haySolape(
        { tutorId, productId: c.product_id, desde, hasta, excluirId: c.id }, ejecutar);
      if (choques.length) {
        const o = choques[0];
        const oDesde = String(o.vigente_desde).slice(0, 10);
        const oHasta = o.vigente_hasta ? String(o.vigente_hasta).slice(0, 10) : null;
        noCambiadas.push({
          id: c.id, formacion: c.formacion, desde: antes, hasta,
          motivo: `Se solaparía con otro tramo suyo de esa formación (${oDesde}`
            + `${oHasta ? ' a ' + oHasta : ' en adelante'}).`,
        });
        continue;
      }

      await client.query(
        `UPDATE tutor_collaborations
            SET vigente_desde = $2, updated_at = NOW()
          WHERE id = $1`,
        [c.id, desde]
      );
      cambiadas.push({ id: c.id, formacion: c.formacion, antes, desde });
    }

    await client.query('COMMIT');
    return { desde, total: colabs.length, cambiadas, noCambiadas, sinCambio };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

export async function colaboracionPorId(id) {
  const { rows: [c] } = await query('SELECT * FROM tutor_collaborations WHERE id = $1', [id]);
  return c || null;
}

export async function crearColaboracion({ tutorId, productId, pct, desde, hasta, notas, createdBy }) {
  const { rows: [c] } = await query(
    `INSERT INTO tutor_collaborations
       (tutor_id, product_id, pct, vigente_desde, vigente_hasta, notas, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [tutorId, productId, pct, desde, hasta || null, notas || null, createdBy]
  );
  return c;
}

/**
 * Dar de alta al tutor en el campus de la formacion y asignarsela, de una vez
 * (#223, gemela de MultiCRM #384). Diego: «si no está en ese campus debe de
 * salir "¿deseas añadirla a este campus?"». Hasta hoy el CRM contestaba
 * «añádelo a ese proyecto primero» y no habia desde donde: quien lleva las
 * colaboraciones no da de alta usuarios.
 *
 * Es el mismo alta en un campus que la de un tutor nuevo con `projectIds`
 * (`user_projects` activo, sin recibir prospectos), y si ya tuvo ese campus y
 * se le quito, se le vuelve a activar.
 *
 * Todo en una transaccion: si la colaboracion no se puede crear —se solapa con
 * otro tramo suyo, o falla la base— el tutor NO se queda en el campus.
 *
 * Solo un TUTOR (rol principal, el mismo criterio que la lista de Tutores): por
 * aqui no se mete a una gestora ni a un admin en un campus ajeno. Devuelve null
 * si ese id no es un tutor.
 */
export async function crearColaboracionEnOtroCampus({
  tutorId, projectId, productId, pct, desde, hasta, notas, createdBy,
}) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: [tutor] } = await client.query(
      `SELECT id FROM users WHERE id = $1 AND role IN ('tutor', 'tutor_redactor') FOR UPDATE`, [tutorId]);
    if (!tutor) { await client.query('ROLLBACK'); return null; }

    await client.query(
      `INSERT INTO user_projects (user_id, project_id, orden_cola, recibe_leads)
       VALUES ($1, $2, (SELECT COALESCE(MAX(orden_cola), 0) + 1 FROM user_projects WHERE project_id = $2), false)
       ON CONFLICT (user_id, project_id) DO UPDATE SET active = true`,
      [tutorId, projectId]
    );

    // Dentro de la transaccion: lo que se comprueba es lo que se va a escribir.
    const choques = await haySolape({ tutorId, productId, desde, hasta },
      (sql, params) => client.query(sql, params));
    if (choques.length) {
      const c = choques[0];
      throw new AppError(
        `Ya hay una colaboración suya en esa formación del ${String(c.vigente_desde).slice(0, 10)}`
        + `${c.vigente_hasta ? ' al ' + String(c.vigente_hasta).slice(0, 10) : ' en adelante'}.`
        + ' Ciérrala antes de abrir otra.',
        409, 'SOLAPE'
      );
    }

    const { rows: [colab] } = await client.query(
      `INSERT INTO tutor_collaborations
         (tutor_id, product_id, pct, vigente_desde, vigente_hasta, notas, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [tutorId, productId, pct, desde, hasta || null, notas || null, createdBy]
    );
    await client.query('COMMIT');
    return colab;
  } catch (e) {
    // Tambien el solape: el alta en el campus se deshace con la colaboracion.
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

export async function actualizarColaboracion(id, datos = {}) {
  // Lo que NO viene no se toca. Antes `vigente_hasta = $4` iba siempre, asi que
  // una llamada que solo cambiaba el porcentaje --o ahora una casilla de
  // entregables-- BORRABA la fecha de fin sin decirlo.
  //
  // `undefined` = ausente, no se toca. `null` = vaciar a proposito.
  const COLUMNAS = {
    pct: 'pct',
    desde: 'vigente_desde',
    hasta: 'vigente_hasta',
    activa: 'activa',
    notas: 'notas',
    entregoFoto: 'entrego_foto',
    entregoVideo: 'entrego_video',
    modulosPct: 'modulos_pct',
  };
  const presentes = Object.keys(COLUMNAS).filter((k) => datos[k] !== undefined);
  if (!presentes.length) return colaboracionPorId(id);

  const params = [id];
  const sets = presentes.map((k) => {
    params.push(datos[k]);
    return `${COLUMNAS[k]} = $${params.length}`;
  });

  const { rows: [c] } = await query(
    `UPDATE tutor_collaborations
        SET ${sets.join(', ')}, updated_at = NOW()
      WHERE id = $1
      RETURNING *`,
    params
  );
  return c || null;
}

export async function borrarColaboracion(id) {
  // Si ya genero comisiones no se borra: se desactiva. Borrarla dejaria pagos
  // liquidados apuntando a algo que no existe, y eso no se puede auditar.
  const { rows: [c] } = await query(
    'SELECT count(*)::int AS n FROM tutor_commissions WHERE collaboration_id = $1',
    [id]
  );
  if (c.n > 0) {
    // Diego, 17/09: «hay que poner fecha de fin / si genera debe de guardar un
    // historial». Antes solo se apagaba la casilla: quedaba constancia de que
    // el tutor estuvo, pero no de hasta cuando, y esa es justo la fecha que
    // hace falta para revisar una comision. La lista de colaboraciones ya
    // devuelve las inactivas, asi que el historial se ve sin tocar la pantalla.
    //
    // LEAST y no COALESCE a secas: si el tramo tenia fin en diciembre y se
    // quita hoy, el tutor no estuvo hasta diciembre. Y si ya habia terminado
    // antes, se respeta la fecha que tenia.
    const { rows: [h] } = await query(
      `UPDATE tutor_collaborations
          SET activa = FALSE,
              vigente_hasta = LEAST(COALESCE(vigente_hasta, CURRENT_DATE), CURRENT_DATE),
              updated_at = NOW()
        WHERE id = $1
      RETURNING vigente_desde, vigente_hasta`,
      [id]
    );
    return {
      borrada: false, desactivada: true, comisiones: c.n,
      desde: h?.vigente_desde ?? null, hasta: h?.vigente_hasta ?? null,
    };
  }
  await query('DELETE FROM tutor_collaborations WHERE id = $1', [id]);
  return { borrada: true, desactivada: false, comisiones: 0 };
}

// ── Ajustes ─────────────────────────────────────────────────────────────────

export async function ajustes() {
  const { rows: [a] } = await query('SELECT * FROM tutor_settings WHERE id = TRUE');
  return a;
}

export async function guardarAjustes({ aplicaDesde, pctPorDefecto, updatedBy }) {
  const { rows: [a] } = await query(
    `UPDATE tutor_settings
        SET aplica_desde = COALESCE($1, aplica_desde),
            pct_por_defecto = COALESCE($2, pct_por_defecto),
            updated_by = $3,
            updated_at = NOW()
      WHERE id = TRUE
      RETURNING *`,
    [aplicaDesde ?? null, pctPorDefecto ?? null, updatedBy]
  );
  return a;
}

// ── Lo que se veria si se encendiera el calculo ─────────────────────────────
//
// No crea comisiones: solo enseña que pagos las generarian con las
// colaboraciones de hoy. Sirve para revisar antes de encender nada, que es
// justo lo que falta para que esto sea util sin riesgo.
//
// La base sale de conversion_payments, NUNCA de conversions.importe_pagado:
// ese campo declara mas de 200.000 EUR de mas y al 10% serian unos 21.000 EUR
// de comisiones fantasma.
// Un mismo profesor puede dar clase en VARIOS proyectos —da Filtración en
// ICTESS y Logopedia en Fono Aprende—, asi que cada linea dice de que proyecto
// es. Y si se pide uno concreto, solo salen los suyos: sin eso, quien lleva un
// proyecto veia en su pantalla comisiones de formaciones de otra marca.
//
// El proyecto se toma de la FORMACION, no de la venta: es la formacion la que
// tiene tutor, y es su proyecto el que paga.
/*
  LA APOSTILLA NO DA COMISIÓN AL TUTOR (Diego, 23/12/2026: «no puede ser»).

  Un adicional (el producto con `servicio`: hoy, la Apostilla de La Haya) se vende
  con la formación, pero el tutor no lo da. De cada cobro solo cuenta la parte de
  la formación, con el mismo reparto que la factura (conversions/adicionales.js):
  el primer cobro paga primero el adicional y, si no llega, sigue el siguiente. El
  cobro propio de un adicional (origen «adicional») no cuenta nada.
*/
const BASE_DEL_TUTOR = `CROSS JOIN LATERAL (
        SELECT CASE
                 WHEN cp.origen::text = 'adicional' THEN 0
                 WHEN cp.importe <= 0 THEN cp.importe
                 ELSE cp.importe - LEAST(cp.importe, GREATEST(0,
                   (SELECT COALESCE(SUM(COALESCE(ci.subtotal, ci.cantidad * ci.precio_unitario)), 0)
                      FROM conversion_items ci JOIN products ps ON ps.id = ci.product_id
                     WHERE ci.conversion_id = cp.conversion_id AND ps.servicio IS NOT NULL
                       AND NOT COALESCE(ci.cobro_aparte, false))
                   - (SELECT COALESCE(SUM(a.importe), 0) FROM conversion_payments a
                       WHERE a.conversion_id = cp.conversion_id AND a.origen::text IS DISTINCT FROM 'adicional'
                         AND (a.fecha, a.id) < (cp.fecha, cp.id))))
               END AS importe
       ) formacion`;

export async function simular({ desde, hasta, tutorId = null, projectId = null }) {
  const { rows } = await query(
    `SELECT c.tutor_id, u.nombre AS tutor, c.product_id, p.nombre AS formacion,
            p.project_id, pr.nombre AS proyecto,
            c.pct,
            count(*)::int AS pagos,
            SUM(formacion.importe) AS base,
            ROUND(SUM(formacion.importe) * c.pct / 100, 2) AS comision
       FROM conversion_payments cp
       JOIN conversions cv ON cv.id = cp.conversion_id
       JOIN tutor_collaborations c ON c.product_id = cv.producto_contratado_id
       JOIN users u ON u.id = c.tutor_id
       JOIN products p ON p.id = c.product_id
       JOIN projects pr ON pr.id = p.project_id
       CROSS JOIN tutor_settings s
       ${BASE_DEL_TUTOR}
      WHERE cp.fecha >= GREATEST($1::date, s.aplica_desde, c.vigente_desde)
        AND p.servicio IS NULL AND formacion.importe <> 0
        AND cp.fecha <= $2::date
        AND (c.vigente_hasta IS NULL OR cp.fecha <= c.vigente_hasta)
        AND c.activa
        AND ($3::int IS NULL OR c.tutor_id = $3)
        AND ($4::int IS NULL OR p.project_id = $4)
      GROUP BY c.tutor_id, u.nombre, c.product_id, p.nombre, p.project_id, pr.nombre, c.pct
      ORDER BY u.nombre, pr.nombre, p.nombre`,
    [desde, hasta, tutorId, projectId]
  );
  return rows;
}

// ¿Este profesor da clase en el proyecto de esta formacion?
//
// En el MultiCRM un profesor puede estar en varios proyectos, asi que no vale
// comprobar "un" proyecto: se mira si el de la formacion esta entre los suyos.
// Sin esto se le podia colgar a un tutor de ISEIH un curso de ICTESS, y cobraria
// de una marca en la que no da clase.
//
// Devuelve tambien de QUE campus es la formacion (`projectId`, `proyecto`): si
// el tutor no esta ahi, la pantalla ofrece añadirlo a ese campus (#223). Un
// `projectId` nulo es que la formacion no existe.
//
// Cuenta solo un campus ACTIVO: si se le quito, no se le cuelgan cursos de ahi
// sin preguntar —se ofrece volver a añadirlo, que lo reactiva—.
export async function formacionEsDeSuProyecto(tutorId, productId) {
  const { rows } = await query(
    `SELECT EXISTS (
       SELECT 1 FROM products p
        WHERE p.id = $2
          AND EXISTS (SELECT 1 FROM user_projects up
                       WHERE up.user_id = $1 AND up.project_id = p.project_id AND up.active)) AS ok,
       (SELECT pr.nombre FROM products p JOIN projects pr ON pr.id = p.project_id WHERE p.id = $2) AS proyecto,
       (SELECT p.project_id FROM products p WHERE p.id = $2) AS project_id`,
    [tutorId, productId]
  );
  return {
    ok: rows[0]?.ok === true,
    proyecto: rows[0]?.proyecto || null,
    projectId: rows[0]?.project_id != null ? Number(rows[0].project_id) : null,
  };
}

// ── El dinero de verdad ─────────────────────────────────────────────────────
//
// Hasta aqui todo era simulacion. De aqui abajo se ESCRIBEN comisiones, y eso
// cambia las reglas del juego.
//
// Se hace RECONCILIANDO y no al vuelo: se recorren los cobros que todavia no
// tienen comision y se crean las que falten. Pasar dos veces no cuesta nada
// porque el indice unico (payment_id, tutor_id) lo impide en la BASE DE DATOS,
// no en el codigo. Es lo que hace que un reintento de Stripe, una
// resincronizacion o dos ejecuciones a la vez no puedan duplicar dinero.
//
// La alternativa —crear la comision en el momento del cobro— ya se probo en el
// modulo de las gestoras: se pierde los cobros de Stripe, los de cuotas y los
// borrados, y cuando falla, falla en silencio.

// Crea las comisiones que falten. Devuelve cuantas y cuanto suman.
//
// Una comision ya creada NO se toca aunque despues cambie el porcentaje de la
// colaboracion: lo devengado, devengado esta. Para rehacerla hay que revertirla
// a mano, y eso deja rastro.
export async function reconciliar({ desde = null, hasta = null, projectId = null, projectIds = null } = {}) {
  const { rows } = await query(
    `INSERT INTO tutor_commissions
       (payment_id, tutor_id, collaboration_id, product_id, base_calculo, pct, importe, periodo)
     SELECT cp.id, c.tutor_id, c.id, c.product_id,
            formacion.importe,
            c.pct,
            ROUND(formacion.importe * c.pct / 100, 2),
            to_char(cp.fecha, 'YYYY-MM')
       FROM conversion_payments cp
       JOIN conversions cv ON cv.id = cp.conversion_id
       JOIN tutor_collaborations c ON c.product_id = cv.producto_contratado_id
       JOIN products p ON p.id = c.product_id
       CROSS JOIN tutor_settings s
       ${BASE_DEL_TUTOR}
      WHERE c.activa
        AND p.servicio IS NULL AND formacion.importe <> 0
        -- Nunca antes del arranque del modulo ni de la fecha del tutor: quien
        -- empezo en septiembre no cobra de lo cobrado en agosto.
        AND cp.fecha >= GREATEST(s.aplica_desde, c.vigente_desde)
        AND (c.vigente_hasta IS NULL OR cp.fecha <= c.vigente_hasta)
        AND ($1::date IS NULL OR cp.fecha >= $1::date)
        AND ($2::date IS NULL OR cp.fecha <= $2::date)
        -- Con una empresa elegida se calcula de todos sus campus de una vez,
        -- que es lo que se pide al pulsar «Calcular» con CEDIA puesta.
        AND ($4::int[] IS NOT NULL AND p.project_id = ANY($4::int[])
             OR $4::int[] IS NULL AND ($3::int IS NULL OR p.project_id = $3))
     ON CONFLICT (payment_id, tutor_id) DO NOTHING
     RETURNING id, importe, tutor_id, periodo`,
    [desde, hasta, projectId,
     (Array.isArray(projectIds) && projectIds.length) ? projectIds.map(Number) : null]
  );

  return {
    creadas: rows.length,
    importe: rows.reduce((s, r) => s + Number(r.importe), 0),
    tutores: new Set(rows.map((r) => r.tutor_id)).size,
    periodos: [...new Set(rows.map((r) => r.periodo))].sort(),
  };
}

// Las comisiones ya creadas, con lo que hace falta para entender cada una.
export async function comisiones({ periodo = null, tutorId = null, estado = null, projectId = null, projectIds = null, limit = 1000 }) {
  const { rows } = await query(
    `SELECT tc.id, tc.periodo, tc.estado, tc.base_calculo, tc.pct, tc.importe,
            tc.fecha_liquidacion, tc.created_at,
            tc.tutor_id, u.nombre AS tutor,
            tc.product_id, p.nombre AS formacion, p.project_id, pr.nombre AS proyecto,
            cp.fecha AS fecha_cobro, cp.importe AS cobro,
            -- Que ha entregado de ESA formacion. Se lee aqui porque esta es la
            -- pantalla donde se pulsa «Marcar pagado».
            col.entrego_foto, col.entrego_video, col.modulos_pct,
            COALESCE(l.nombre, '—') AS alumno,
            liq.nombre AS liquidada_por_nombre
       FROM tutor_commissions tc
       JOIN users u ON u.id = tc.tutor_id
       LEFT JOIN products p ON p.id = tc.product_id
       LEFT JOIN projects pr ON pr.id = p.project_id
       LEFT JOIN conversion_payments cp ON cp.id = tc.payment_id
       LEFT JOIN conversions cv ON cv.id = cp.conversion_id
       LEFT JOIN leads l ON l.id = cv.lead_id
       LEFT JOIN users liq ON liq.id = tc.liquidada_por
       LEFT JOIN tutor_collaborations col ON col.id = tc.collaboration_id
      WHERE ($1::char(7) IS NULL OR tc.periodo = $1)
        AND ($2::int IS NULL OR tc.tutor_id = $2)
        AND ($3::text IS NULL OR tc.estado = $3)
        AND ($5::int[] IS NOT NULL AND p.project_id = ANY($5::int[])
             OR $5::int[] IS NULL AND ($4::int IS NULL OR p.project_id = $4))
      ORDER BY tc.periodo DESC, u.nombre, cp.fecha
      LIMIT ${Number(limit) || 1000}`,
    [periodo, tutorId, estado, projectId,
     (Array.isArray(projectIds) && projectIds.length) ? projectIds.map(Number) : null]
  );
  return rows;
}

// Una fila por tutor y mes: lo que hay que pagarle y lo que ya se le pago.
export async function resumenComisiones({ periodo = null, tutorId = null, projectId = null, projectIds = null }) {
  const { rows } = await query(
    `WITH filas AS (
     SELECT tc.periodo, tc.tutor_id, u.nombre AS tutor,
            u.email AS tutor_email, perfil.iban AS tutor_iban,
            COUNT(*)::int AS lineas,
            COALESCE(SUM(tc.base_calculo), 0) AS base,
            -- Por pagar = todo lo que no esta pagado ni revertido. Filtrar por
            -- 'pendiente' a secas hacia que una comision marcada «notificada»
            -- se cayera del total y el mes pareciera cuadrado sin estarlo.
            COALESCE(SUM(tc.importe) FILTER (WHERE tc.estado NOT IN ('pagada', 'revertida')), 0) AS pendiente,
            COALESCE(SUM(tc.importe) FILTER (WHERE tc.estado = 'pagada'), 0) AS pagada,
            COALESCE(SUM(tc.importe) FILTER (WHERE tc.estado = 'revertida'), 0) AS revertida,
            MAX(tc.fecha_liquidacion) AS ultima_liquidacion,
            -- Los campus de lo que se le reclamaria (lo que se le debe), o los
            -- de la fila si ya esta todo pagado: con ellos se decide que aviso
            -- es de esta fila.
            COALESCE(
              ARRAY_AGG(DISTINCT p.project_id) FILTER (
                WHERE p.project_id IS NOT NULL AND tc.estado NOT IN ('pagada', 'revertida')),
              ARRAY_AGG(DISTINCT p.project_id) FILTER (WHERE p.project_id IS NOT NULL)
            ) AS campus_ids
       FROM tutor_commissions tc
       JOIN users u ON u.id = tc.tutor_id
       -- El IBAN y el correo viajan con el resumen: pagar a un profesor
       -- obligaba a abrir su ficha aparte para copiar la cuenta, una a una.
       LEFT JOIN tutor_profiles perfil ON perfil.user_id = tc.tutor_id
       LEFT JOIN products p ON p.id = tc.product_id
      WHERE ($1::char(7) IS NULL OR tc.periodo = $1)
        AND ($2::int IS NULL OR tc.tutor_id = $2)
        -- Una empresa manda sobre el proyecto: son sus campus, no «todos».
        AND ($4::int[] IS NOT NULL AND p.project_id = ANY($4::int[])
             OR $4::int[] IS NULL AND ($3::int IS NULL OR p.project_id = $3))
      GROUP BY tc.periodo, tc.tutor_id, u.nombre, u.email, perfil.iban
     )
     SELECT f.periodo, f.tutor_id, f.tutor, f.tutor_email, f.tutor_iban, f.lineas, f.base,
            f.pendiente, f.pagada, f.revertida, f.ultima_liquidacion,
            -- El ultimo «Avisar al tutor» de ese mes: cuando, quien y cuantos van
            -- (CRM#165 / CRM-ISEIE#188). Va aparte del estado a proposito: avisar
            -- no es cobrar, y una comision avisada sigue contando en «pendiente».
            -- Solo los avisos que llevaban alguno de los campus de la fila: el
            -- de CEDIA no es «avisado» en la fila de Fono (QA del 26/11). Uno
            -- sin campus anotados cuenta siempre, como en el «ya se le mandó».
            av.avisado_at, av.avisado_por_nombre,
            COALESCE(av.avisos_enviados, 0)::int AS avisos_enviados,
            -- Lo que se le debe, partido por la empresa de cada campus: hace una factura a cada una.
            -- El mismo recorte que «filas».
            (SELECT ARRAY_AGG(x.debe) FROM (
               SELECT SUM(tc.importe) AS debe
                 FROM tutor_commissions tc
                 LEFT JOIN products p ON p.id = tc.product_id
                 LEFT JOIN projects pr ON pr.id = p.project_id
                WHERE tc.tutor_id = f.tutor_id AND tc.periodo = f.periodo
                  AND tc.estado NOT IN ('pagada', 'revertida')
                  AND ($4::int[] IS NOT NULL AND p.project_id = ANY($4::int[])
                       OR $4::int[] IS NULL AND ($3::int IS NULL OR p.project_id = $3))
                GROUP BY pr.sociedad_emisora_id) x) AS pendiente_por_empresa
       FROM filas f
       LEFT JOIN LATERAL (
         SELECT MAX(a.enviado_at) AS avisado_at,
                (ARRAY_AGG(ua.nombre ORDER BY a.enviado_at DESC))[1] AS avisado_por_nombre,
                COUNT(*)::int AS avisos_enviados
           FROM tutor_avisos_comisiones a
           LEFT JOIN users ua ON ua.id = a.enviado_por
          WHERE a.tutor_id = f.tutor_id AND a.periodo = f.periodo
            AND (COALESCE(cardinality(a.project_ids), 0) = 0
                 OR f.campus_ids IS NULL
                 OR a.project_ids && f.campus_ids)
       ) av ON TRUE
      ORDER BY f.periodo DESC, f.tutor`,
    [periodo, tutorId, projectId,
     (Array.isArray(projectIds) && projectIds.length) ? projectIds.map(Number) : null]
  );
  return rows;
}

// Marcar como pagadas. Por lista de identificadores o por tutor y mes entero,
// que es como se paga de verdad: una transferencia por persona.
//
// Solo pasan de 'pendiente' a 'pagada'. Una revertida no se paga por descuido, y
// una ya pagada no se paga dos veces aunque se pulse el boton dos veces.
export async function liquidar({ ids = null, periodo = null, tutorId = null, userId, projectIds = null }) {
  const { rows } = await query(
    `UPDATE tutor_commissions
        SET estado = 'pagada',
            fecha_liquidacion = CURRENT_DATE,
            liquidada_por = $1,
            updated_at = NOW()
      -- Se paga lo que se debe, tambien si ya se le habia avisado o si faltaba
      -- su factura: una revertida no, y una ya pagada tampoco dos veces.
      WHERE estado IN ('pendiente', 'notificada', 'falta_factura')
        AND ($2::int[] IS NULL OR id = ANY($2))
        AND ($3::char(7) IS NULL OR periodo = $3)
        AND ($4::int IS NULL OR tutor_id = $4)
        -- Solo las de mis campus: un tutor que da clase en varias empresas no se paga entero
        -- por quien lleva solo una de ellas.
        AND ($5::int[] IS NULL OR id IN (
          SELECT tc.id FROM tutor_commissions tc
            LEFT JOIN products p ON p.id = tc.product_id
            LEFT JOIN conversion_payments cp ON cp.id = tc.payment_id
            LEFT JOIN conversions cv ON cv.id = cp.conversion_id
           WHERE COALESCE(p.project_id, cv.project_id) = ANY($5::int[])))
      RETURNING id, importe, tutor_id`,
    [userId, ids && ids.length ? ids : null, periodo, tutorId, Array.isArray(projectIds) ? projectIds.map(Number) : null]
  );
  return { liquidadas: rows.length, importe: rows.reduce((s, r) => s + Number(r.importe), 0) };
}

/**
 * Mover una comision entre los estados de SEGUIMIENTO: pendiente, notificada y
 * falta_factura. Los otros dos no entran aqui a proposito:
 *
 *   `pagada` la pone `liquidar`, que ademas apunta la fecha y quien pago.
 *   `revertida` la pone `revertirComision`, que exige un motivo.
 */
const ESTADOS_DE_SEGUIMIENTO = ['pendiente', 'notificada', 'falta_factura'];

export async function cambiarEstadoComision(id, estado) {
  if (!ESTADOS_DE_SEGUIMIENTO.includes(estado)) return null;
  const { rows: [c] } = await query(
    `UPDATE tutor_commissions
        SET estado = $2, updated_at = NOW()
      WHERE id = $1 AND estado = ANY($3::text[])
      RETURNING *`,
    [id, estado, ESTADOS_DE_SEGUIMIENTO]
  );
  return c || null;
}

// Deshacer una liquidacion o anular una comision. Queda escrito quien y por que:
// esto mueve dinero y no puede pasar sin dejar rastro.
export async function revertirComision(id, { userId, motivo }) {
  const { rows: [c] } = await query(
    `UPDATE tutor_commissions
        SET estado = 'revertida',
            notas = TRIM(COALESCE(notas, '') || ' · revertida el ' || CURRENT_DATE || ': ' || $2),
            liquidada_por = $3,
            updated_at = NOW()
      WHERE id = $1
      RETURNING *`,
    [id, motivo || 'sin motivo', userId]
  );
  return c || null;
}

// Los cobros que NO generan comision porque su venta no dice de que formacion es.
//
// Salen a la vista a proposito: si desaparecieran, el total del mes pareceria
// cuadrado cuando en realidad hay dinero sin atribuir y un tutor sin cobrar.
export async function pagosSinFormacion({ desde, hasta, projectId = null, projectIds = null }) {
  const { rows } = await query(
    `SELECT cp.id, cp.fecha, cp.importe,
            cv.id AS venta, COALESCE(l.nombre, '—') AS alumno,
            COALESCE(NULLIF(cv.producto_contratado, ''), '— en blanco —') AS dice,
            pr.nombre AS proyecto
       FROM conversion_payments cp
       JOIN conversions cv ON cv.id = cp.conversion_id
       LEFT JOIN leads l ON l.id = cv.lead_id
       LEFT JOIN projects pr ON pr.id = cv.project_id
       CROSS JOIN tutor_settings s
      WHERE cv.producto_contratado_id IS NULL
        AND cp.fecha >= GREATEST($1::date, s.aplica_desde)
        AND cp.fecha <= $2::date
        AND ($4::int[] IS NOT NULL AND cv.project_id = ANY($4::int[])
             OR $4::int[] IS NULL AND ($3::int IS NULL OR cv.project_id = $3))
      ORDER BY cp.fecha DESC, cp.importe DESC`,
    [desde, hasta, projectId,
     (Array.isArray(projectIds) && projectIds.length) ? projectIds.map(Number) : null]
  );
  return rows;
}

/**
 * Formaciones que ya han vendido pero no tienen tutor.
 *
 * La pide Carlos: «dentro del catalogo de formaciones, tiene que existir al
 * menos 1 pago / 1 alumno y que no tenga relacionado un tutor».
 *
 * El filtro de «al menos un pago» no es un detalle: el catalogo tiene miles de
 * formaciones y casi ninguna se ha vendido nunca. Sin ese corte, la lista seria
 * el catalogo entero y no serviria para nada. Asi salen solo las que ya estan
 * generando dinero y no tienen a quien pagarle.
 *
 * Solo cuenta los cobros desde `tutor_settings.aplica_desde`, que es el
 * arranque de las comisiones. Una venta de abril pudo tener tutor entonces y
 * no tenerlo ahora: sacarla aqui seria acusar de un agujero que no existe.
 *
 * Cuenta los pagos, no las ventas: una venta a plazos con seis cobros ya lleva
 * seis comisiones sin dueño, y eso es lo que mide el agujero de verdad.
 */
/**
 * Las formaciones que nadie tutoriza.
 *
 * `desdeElCorte` manda sobre lo que se enseña:
 *
 *   true  (por defecto) · solo las ventas desde `tutor_settings.aplica_desde`.
 *                         Es lo de siempre y es lo correcto para el dia a dia:
 *                         antes del corte no se genera comision, y una venta de
 *                         febrero pudo tener tutor entonces.
 *   false · TODAS. Diego, 23/09: veintidos cursos de ICTESS sin tutor que no
 *           salian en la lista --de febrero a julio, o sea por debajo del
 *           corte--. La pantalla no los escondia por error, pero quien busca
 *           «que esta descubierto» no puede enterarse de que hay doce mas solo
 *           mirando el codigo.
 *
 * Cada fila dice si su venta mas reciente es anterior al corte, para que la
 * pantalla pueda marcarlas y no mezclar las dos cosas sin avisar.
 */
// `projectIds`: varios campus a la vez, como en MultiCRM. Lo usa Claude (#207);
// la pantalla sigue pasando uno solo.
export async function formacionesSinTutor({ projectId = null, projectIds = null, desdeElCorte = true } = {}) {
  const { rows } = await query(
    `WITH sin_tutor AS (
     SELECT p.id, p.nombre, p.precio, pr.nombre AS proyecto, p.project_id,
            count(DISTINCT cv.id)::int  AS ventas,
            count(DISTINCT cv.lead_id)::int AS alumnos,
            count(cp.id)::int           AS pagos,
            COALESCE(sum(cp.importe), 0) AS cobrado,
            min(cp.fecha) AS primer_cobro,
            max(cp.fecha) AS ultimo_cobro,
            max(cv.fecha_conversion) AS ultima_venta,
            -- Si su venta mas reciente es anterior al corte. Sirve para que la
            -- pantalla las marque en vez de mezclarlas con las de ahora.
            (max(cv.fecha_conversion) < min(s.aplica_desde)) AS antes_del_corte,
            min(s.aplica_desde) AS corte
       FROM products p
       JOIN conversions cv ON cv.producto_contratado_id = p.id
       JOIN conversion_payments cp ON cp.conversion_id = cv.id
       LEFT JOIN projects pr ON pr.id = p.project_id
       CROSS JOIN tutor_settings s
      WHERE NOT EXISTS (
              -- Con la vigencia, no solo con la casilla: un curso cuya
              -- colaboracion ya caduco no lo lleva nadie y tiene que volver
              -- aqui. Ver RIGE_HOY arriba.
              SELECT 1 FROM tutor_collaborations tc
               WHERE tc.product_id = p.id AND ${RIGE_HOY('tc')}
            )
        -- El corte va sobre la fecha de la VENTA, no la del cobro.
        --
        -- Diego: «recuerda que la sincronizacion es de las ventas de agosto
        -- para aca, que son las que se estan viendo».
        --
        -- Iba por la fecha del pago, y eso metia en la lista ventas viejas que
        -- siguen pagando cuotas. El «Master en Ginecologia y Obstetricia» es
        -- una venta del 25 de febrero cuya alumna paga 95,17 EUR al mes: cada
        -- mes volvia a asomar como formacion sin tutor. Eran 35 asi entre los
        -- dos CRMs --15 en MultiCRM y 20 en ISEIE--, casi un tercio de la
        -- lista, y buscar tutor para una matricula de febrero no tiene sentido.
        --
        -- Antes del corte tampoco se genera comision, y una venta de abril pudo
        -- tener tutor entonces y no tenerlo ahora: sacarla aqui seria acusar de
        -- un agujero que no existe.
        ${desdeElCorte ? 'AND cv.fecha_conversion >= s.aplica_desde' : ''}
        AND ($2::int[] IS NOT NULL AND p.project_id = ANY($2::int[])
             OR $2::int[] IS NULL AND ($1::int IS NULL OR p.project_id = $1))
      GROUP BY p.id, p.nombre, p.precio, pr.nombre, p.project_id
     HAVING count(cp.id) >= 1 AND count(DISTINCT cv.lead_id) >= 1
    )
    SELECT s.*,
           COALESCE(b.buscando, false)                    AS buscando,
           b.nota                                         AS busqueda_nota,
           b.updated_at                                   AS busqueda_desde,
           COALESCE(b.adset_id, b.campaign_id)            AS anuncio_id,
           COALESCE(ads.nombre, cam.nombre)               AS anuncio_nombre,
           COALESCE(ads.status, cam.status)               AS anuncio_estado,
           COALESCE(ads.total_spend, cam.total_spend)     AS anuncio_gasto,
           COALESCE(ads.total_leads, cam.total_leads)     AS anuncio_leads,
           -- Se apunto un anuncio y en Meta ya no esta: archivado o borrado
           -- alli. Se dice, no se calla: si no, el dia que alguien lo pause la
           -- pantalla seguiria diciendo «buscando» sin que nadie pague nada.
           (COALESCE(b.adset_id, b.campaign_id) IS NOT NULL
            AND ads.adset_id IS NULL AND cam.campaign_id IS NULL) AS anuncio_desaparecido
      FROM sin_tutor s
      LEFT JOIN tutor_busquedas b ON b.product_id = s.id
      LEFT JOIN meta_adsets   ads ON ads.adset_id = b.adset_id
      -- La campana sale del conjunto elegido si lo hay; si se apunto la campana
      -- entera --hay quien anuncia asi--, de ella misma.
      LEFT JOIN meta_campaigns cam ON cam.campaign_id = COALESCE(ads.campaign_id, b.campaign_id)
     ORDER BY s.cobrado DESC`,
    [projectId, (Array.isArray(projectIds) && projectIds.length) ? projectIds.map(Number) : null]
  );
  return rows;
}

/**
 * Decir que se busca --o que ya no-- tutor para una formacion.
 *
 * Es un upsert: la formacion tiene una respuesta o no la tiene, no un historial.
 * Se guarda quien lo marco y cuando porque la pregunta que sigue siempre a esta
 * pantalla es «y esto quien lo puso, y desde cuando».
 */
export async function marcarBusquedaDeTutor({
  productId, buscando = true, campaignId = null, adsetId = null, nota = null, userId = null,
}) {
  // El proyecto NO viene de fuera: se lee del producto. Mandarlo desde la
  // pantalla dejaria apuntar una formacion de un proyecto contra otro.
  const { rows: [prod] } = await query(
    'SELECT id, project_id FROM products WHERE id = $1', [productId]);
  if (!prod) return null;

  // Si se apunta un conjunto de anuncios, su campana se deduce: pedir las dos
  // cosas a la pantalla es pedir que se contradigan.
  let campana = campaignId;
  if (adsetId) {
    const { rows: [a] } = await query(
      'SELECT campaign_id FROM meta_adsets WHERE adset_id = $1', [adsetId]);
    campana = a?.campaign_id || campaignId;
  }

  const { rows } = await query(
    `INSERT INTO tutor_busquedas
       (product_id, project_id, buscando, campaign_id, adset_id, nota, marcada_por_user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (product_id) DO UPDATE
        SET buscando = EXCLUDED.buscando,
            campaign_id = EXCLUDED.campaign_id,
            adset_id = EXCLUDED.adset_id,
            nota = EXCLUDED.nota,
            marcada_por_user_id = EXCLUDED.marcada_por_user_id,
            updated_at = NOW()
     RETURNING *`,
    [productId, prod.project_id, buscando, campana, adsetId, nota, userId]);
  return rows[0];
}

/**
 * Los anuncios que se pueden enganchar a una formacion.
 *
 * Se devuelven TODOS los del ambito, no solo los que parecen de tutores: quien
 * lleva esto sabe mejor que una expresion regular cual es cual, y esconderle los
 * demas le obligaria a renombrar en Meta para poder elegir aqui. Lo que si se
 * hace es ponerle delante los que se llaman como si buscaran tutores, que es lo
 * que se busca el 95 % de las veces.
 */
export async function anunciosDeTutores({ projectId = null } = {}) {
  const { rows } = await query(
    `SELECT a.adset_id, a.nombre, a.status, a.total_spend, a.total_leads,
            a.project_id, c.campaign_id, c.nombre AS campana, c.status AS campana_estado,
            (c.nombre ~* '(tutor|docent|profesor)'
             OR a.nombre ~* '(tutor|docent|profesor)') AS parece_de_tutores
       FROM meta_adsets a
       JOIN meta_campaigns c ON c.campaign_id = a.campaign_id
      WHERE ($1::int IS NULL OR a.project_id = $1)
      ORDER BY parece_de_tutores DESC,
               (a.status = 'ACTIVE') DESC,
               a.total_spend DESC NULLS LAST
      LIMIT 300`,
    [projectId]);
  return rows;
}

// ── Reembolsos ──────────────────────────────────────────────────────────────
//
// Si a un alumno se le devuelve el dinero, el tutor no puede cobrar comision de
// ese cobro. Hasta ahora era imposible saberlo: la devolucion apuntaba a la
// VENTA y no al COBRO, asi que con una venta pagada en tres plazos no habia
// forma de saber cual se devolvio.

// Registra una devolucion y revierte de paso las comisiones de ESE cobro.
//
// Las dos cosas van en la MISMA transaccion a proposito: si se registrara la
// devolucion y fallara la reversion, el alumno tendria su dinero de vuelta y el
// tutor seguiria cobrando por el. Ese descuadre no se ve hasta que llega el
// banco, y para entonces ya se pago.
export async function registrarDevolucion({
  conversionId, paymentId = null, importe, fecha = null, motivo = null,
  stripeRefundId = null, origen = 'manual', userId = null,
}) {
  const client = await getClient();
  try {
    await client.query('BEGIN');

    // Si viene de Stripe y ya estaba registrada, no se hace nada: ni una
    // devolucion duplicada ni una comision revertida dos veces. Lo garantiza
    // ademas el indice unico, pero se comprueba antes para poder decirlo.
    if (stripeRefundId) {
      const { rows: ya } = await client.query(
        'SELECT id FROM conversion_refunds WHERE stripe_refund_id = $1', [stripeRefundId]);
      if (ya.length) {
        await client.query('COMMIT');
        return { devolucion: ya[0], comisionesRevertidas: 0, repetida: true };
      }
    }

    const { rows: [dev] } = await client.query(
      `INSERT INTO conversion_refunds
         (conversion_id, payment_id, importe, fecha, motivo, stripe_refund_id, origen, created_by)
       VALUES ($1, $2, $3, COALESCE($4::date, CURRENT_DATE), $5, $6, $7, $8)
       RETURNING *`,
      [conversionId, paymentId, importe, fecha, motivo, stripeRefundId, origen, userId]);

    // Solo se revierten las comisiones DE ESE COBRO. Si no se sabe cual es, no
    // se toca ninguna: es preferible que alguien lo revise a mano a revertir la
    // que no era y dejar a un tutor sin cobrar algo que si le corresponde.
    let revertidas = { rowCount: 0 };
    if (paymentId) {
      revertidas = await client.query(
        `UPDATE tutor_commissions
            SET estado = 'revertida',
                refund_id = $2,
                notas = TRIM(COALESCE(notas, '') || ' · revertida por la devolución del ' || CURRENT_DATE),
                updated_at = NOW()
          WHERE payment_id = $1
            AND estado <> 'revertida'
          RETURNING id`,
        [paymentId, dev.id]);
    }

    await client.query('COMMIT');
    return {
      devolucion: dev,
      comisionesRevertidas: revertidas.rowCount || 0,
      sinCobroConcreto: !paymentId,
    };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

// Devoluciones de una venta, con el cobro al que corresponde cada una.
export async function devoluciones(conversionId) {
  const { rows } = await query(
    `SELECT r.*, cp.fecha AS fecha_cobro, cp.importe AS importe_cobro,
            u.nombre AS registrada_por,
            (SELECT COUNT(*) FROM tutor_commissions tc WHERE tc.refund_id = r.id)::int AS comisiones_revertidas
       FROM conversion_refunds r
       LEFT JOIN conversion_payments cp ON cp.id = r.payment_id
       LEFT JOIN users u ON u.id = r.created_by
      WHERE r.conversion_id = $1
      ORDER BY r.fecha DESC, r.id DESC`,
    [conversionId]);
  return rows;
}

// La ficha del curso tal como se publica, para que el profesor la vea.
//
// Es SOLO LECTURA a proposito: el profesor tiene que poder consultar el temario,
// los objetivos y a quien va dirigido —es lo que imparte— pero el catalogo lo
// lleva el equipo. Aqui no hay forma de escribir nada.
export async function cursoDetalle(productId) {
  const { rows: [p] } = await query(
    `SELECT p.id, p.nombre, p.precio, p.project_id, pr.nombre AS proyecto,
            p.fecha_inicio_texto, p.presentacion_texto, p.objetivos_texto,
            p.beneficios_texto, p.dirigido_a_texto, p.para_que_te_prepara_texto,
            p.por_que_estudiar_texto, p.modulos_texto, p.metodologia_texto, p.faqs_texto
       FROM products p
       LEFT JOIN projects pr ON pr.id = p.project_id
      WHERE p.id = $1`,
    [productId]
  );
  return p || null;
}

// ¿Este profesor imparte este curso? Es lo que decide si puede ver su ficha.
// Se mira la colaboracion, no el proyecto: estar en la marca no basta para ver
// el temario de un curso que no da.
export async function imparteEsteCurso(tutorId, productId) {
  const { rows } = await query(
    `SELECT EXISTS (SELECT 1 FROM tutor_collaborations
                     WHERE tutor_id = $1 AND product_id = $2) AS ok`,
    [tutorId, productId]
  );
  return rows[0]?.ok === true;
}

// El brochure del curso: el PDF que se le manda al alumno.
//
// Vive en el modulo de dossiers y esta versionado —la version anterior no se
// borra, se marca inactiva—. Al profesor se le enseña SOLO la vigente: el
// historial de versiones es cosa de quien lleva el catalogo.
export async function brochureDelCurso(productId) {
  const { rows: [d] } = await query(
    `SELECT id, filename_original, version, size_bytes, created_at
       FROM dossiers
      WHERE product_id = $1 AND active
      ORDER BY version DESC
      LIMIT 1`,
    [productId]
  );
  return d || null;
}

// ¿Tiene la casilla de gestor de colaboraciones?
//
// Se consulta la BASE y no el token. El token dura quince minutos y lleva solo
// el rol; si la casilla viajara ahi, quitarle el permiso a alguien no surtiria
// efecto hasta que caducara su sesion. Es el mismo criterio que usa
// esFacturaManager en el modulo de facturas.
export async function esGestorColaboraciones(userId) {
  if (!userId) return false;
  const { rows } = await query('SELECT gestor_colaboraciones FROM users WHERE id = $1', [userId]);
  return rows[0]?.gestor_colaboraciones === true;
}

// Retirar a un profesor.
//
// NO se borra la fila: sus comisiones y sus colaboraciones apuntan a el, y
// borrarlo dejaria dinero pagado colgando de un usuario que ya no existe. Se
// desactiva —deja de entrar y desaparece de las listas— y se cierran sus
// colaboraciones a dia de hoy, para que no siga devengando comisiones.
export async function retirarTutor(tutorId) {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: [t] } = await client.query(
      `UPDATE users SET active = false, updated_at = NOW()
        WHERE id = $1 AND role IN ('tutor', 'tutor_redactor') RETURNING id, nombre, email`, [tutorId]);
    if (!t) { await client.query('ROLLBACK'); return null; }
    const { rowCount } = await client.query(
      `UPDATE tutor_collaborations
          SET activa = false,
              -- Mismo criterio que borrarColaboracion: el tramo se cierra hoy,
              -- no en la fecha futura que tuviera puesta.
              vigente_hasta = LEAST(COALESCE(vigente_hasta, CURRENT_DATE), CURRENT_DATE),
              updated_at = NOW()
        WHERE tutor_id = $1 AND activa`, [tutorId]);
    const { rows: [pend] } = await client.query(
      `SELECT COALESCE(SUM(importe), 0) AS pendiente
         FROM tutor_commissions WHERE tutor_id = $1 AND estado = 'pendiente'`, [tutorId]);
    await client.query('COMMIT');
    return { ...t, cursosCerrados: rowCount, pendienteDePagar: Number(pend.pendiente) };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally { client.release(); }
}

export async function reactivarTutor(tutorId) {
  const { rows: [t] } = await query(
    `UPDATE users SET active = true, updated_at = NOW()
      WHERE id = $1 AND role IN ('tutor', 'tutor_redactor') RETURNING id, nombre, email`, [tutorId]);
  return t || null;
}
