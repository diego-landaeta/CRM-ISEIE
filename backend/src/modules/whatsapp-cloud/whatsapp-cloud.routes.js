import { Router } from 'express';
import { verifyToken } from '../../shared/middleware/auth.js';
import { puede } from '../../shared/middleware/permissions.js';
import * as ctrl from './whatsapp-cloud.controller.js';

const router = Router();

// El webhook de la API oficial va ANTES del verifyToken: quien llama es Meta, no
// un navegador con sesión. Lo que lo protege es la firma (X-Hub-Signature-256),
// comprobada en el controlador con el App Secret.
//
// El cuerpo de la ruta POST llega EN CRUDO (express.raw en app.js): la firma se
// calcula sobre los bytes tal cual, así que no puede pasar antes por express.json.
router.get('/webhook', ctrl.verificar);
router.post('/webhook', ctrl.webhook);

router.use(verifyToken);

// Para un panel: si está configurado y qué dirección pegar en Meta. Nunca
// devuelve los secretos. Lo ve quien supervisa WhatsApp.
router.get('/estado', puede('whatsapp.supervisar'), ctrl.estado);

export default router;
