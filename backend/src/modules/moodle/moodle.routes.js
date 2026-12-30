import { Router } from 'express';
import { verifyToken } from '../../shared/middleware/auth.js';
import { puede } from '../../shared/middleware/permissions.js';
import * as ctrl from './moodle.controller.js';
import * as cursosProducto from './moodle.cursosProducto.controller.js';
import * as contenido from './moodle.contenido.js';
import * as suspension from './moodle.suspension.controller.js';

const router = Router();

// Permisos del catalogo (#423): `moodle.view` (administracion) y `moodle.conectar` (solo super admin:
// conectar un Moodle es guardar una credencial, como en Configuracion → Claves).
const verPanel = puede('moodle.view');
const conectarMoodle = puede('moodle.conectar');
// CRM#957: unir cada producto del catálogo con su curso de Moodle (admin y soporte de serie).
const unirCursos = puede('moodle.cursos_producto');
// Las tutoras redactoras suben lo que hacen a los módulos de un curso (plugin local_crm 1.19.0).
const subirContenido = puede('moodle.subir_contenido');

router.use(verifyToken);

router.get('/campus', verPanel, ctrl.campus);
router.get('/cursos', verPanel, ctrl.cursos);
router.get('/campus/:id/revision', verPanel, ctrl.revision);
router.get('/categorias', verPanel, ctrl.categorias);
router.get('/cursos/:id/alumnos', verPanel, ctrl.alumnos);
router.get('/cursos/:id/estructura', verPanel, ctrl.estructura);
router.get('/cursos/:id/recursos', verPanel, ctrl.recursos);

router.get('/campus/:id/productos-cursos', unirCursos, cursosProducto.productos);
router.get('/campus/:id/cursos-moodle', unirCursos, cursosProducto.cursosMoodle);
router.put('/campus/:id/productos/:productId/curso', unirCursos, cursosProducto.unir);
router.delete('/campus/:id/productos/:productId/curso', unirCursos, cursosProducto.quitar);

router.get('/contenido/campus', subirContenido, contenido.campus);
router.get('/contenido/cursos', subirContenido, contenido.cursos);
router.get('/contenido/cursos/:id', subirContenido, contenido.curso);
router.post('/contenido/cursos/:id/secciones/:seccion', subirContenido, contenido.recibirArchivo, contenido.subir);

// Suspender y reactivar a mano la cuenta de un alumno. Apagado hasta que se enciende por campus.
const suspenderAlumnos = puede('moodle.suspender');
const ajustarSuspension = puede('moodle.suspender_ajustes');
router.get('/suspension/ajustes', ajustarSuspension, suspension.verAjustes);
router.put('/suspension/ajustes/:projectId', ajustarSuspension, suspension.guardarAjuste);
router.get('/suspension/alumnos/:leadId', suspenderAlumnos, suspension.ver);
router.post('/suspension/alumnos/:leadId', suspenderAlumnos, suspension.suspender);
router.post('/suspension/alumnos/:leadId/reactivar', suspenderAlumnos, suspension.reactivar);

router.post('/campus/:id/conexion', conectarMoodle, ctrl.conectar);
router.delete('/campus/:id/conexion', conectarMoodle, ctrl.desconectar);

export default router;
