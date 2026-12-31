import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { verifyToken } from '../../shared/middleware/auth.js';
import { puede } from '../../shared/middleware/permissions.js';
import { conClaveDeApp } from './whatsapp-app.auth.js';
import * as ctrl from './whatsapp-app.controller.js';

const router = Router();

// ── La app (con su clave, sin sesión): PUBLICAS_CON_CLAVE en el inventario ──
// El cuerpo del archivo lo lee app.js en bruto (express.raw), antes del JSON general.
// Entrar con el correo y la contraseña del CRM (Diego, 23/12: «con login y ya», sin
// código). Mismo freno que el login de la web: 10 fallos cada 15 minutos por IP.
const entrarLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Demasiados intentos. Intenta de nuevo en 15 minutos.', code: 'RATE_LIMITED' },
});
router.post('/app/entrar', entrarLimiter, ctrl.entrar);
router.post('/app/salir', conClaveDeApp, ctrl.salir);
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

// El instalador lo baja el navegador: sin sesión, con la firma que da /descarga-enlace.
router.get('/instalador', ctrl.instalador);

// ── La pantalla (con sesión) ────────────────────────────────────────────────
router.use(verifyToken);
router.get('/mia', puede('whatsapp.usar'), ctrl.mia);
router.post('/clave', puede('whatsapp.usar'), ctrl.generarClave);
router.delete('/clave', puede('whatsapp.usar'), ctrl.anularClave);
router.get('/descarga', puede('whatsapp.usar'), ctrl.descargar);
router.get('/descarga-enlace', puede('whatsapp.usar'), ctrl.enlaceDescarga);
router.get('/equipo', puede('whatsapp.supervisar'), ctrl.equipo);

export default router;
