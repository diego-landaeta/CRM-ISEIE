import router from './whatsapp-cloud.routes.js';

// La API oficial de WhatsApp (WhatsApp Business Platform / Cloud API de Meta):
// recibe por webhook los mensajes del número de empresa y los guarda en las
// mismas conversaciones del CRM. Es la forma LEGÍTIMA de traer los chats, sin
// descifrar el WhatsApp del ordenador de nadie.
export default { prefix: '/api/whatsapp-cloud', router };
