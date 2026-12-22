import { Router } from 'express';
import { verifyToken } from '../../shared/middleware/auth.js';
import { puede } from '../../shared/middleware/permissions.js';
import { conClaveDeApp } from './whatsapp-app.auth.js';
import * as ctrl from './whatsapp-app.controller.js';

const router = Router();

// ── La app (con su clave, sin sesión): PUBLICAS_CON_CLAVE en el inventario ──
// El cuerpo del archivo lo lee app.js en bruto (express.raw), antes del JSON general.
router.get('/app/yo', conClaveDeApp, ctrl.yo);
router.post('/app/latido', conClaveDeApp, ctrl.latido);
router.post('/app/lote', conClaveDeApp, ctrl.lote);
router.put('/app/adjunto', conClaveDeApp, ctrl.adjunto);
router.post('/app/sin-archivo', conClaveDeApp, ctrl.sinArchivo);
router.post('/app/fin-envio', conClaveDeApp, ctrl.finEnvio);
// Conectar el WhatsApp de la gestora por QR (Evolution), desde la app. La
// sesión queda en el servidor, no en el ordenador.
router.get('/app/whatsapp/estado', conClaveDeApp, ctrl.estadoWhatsapp);
router.post('/app/whatsapp/conectar', conClaveDeApp, ctrl.conectarWhatsapp);

// ── La pantalla (con sesión) ────────────────────────────────────────────────
router.use(verifyToken);
router.get('/mia', puede('whatsapp.usar'), ctrl.mia);
router.post('/clave', puede('whatsapp.usar'), ctrl.generarClave);
router.delete('/clave', puede('whatsapp.usar'), ctrl.anularClave);
router.get('/descarga', puede('whatsapp.usar'), ctrl.descargar);
router.get('/equipo', puede('whatsapp.supervisar'), ctrl.equipo);

export default router;
