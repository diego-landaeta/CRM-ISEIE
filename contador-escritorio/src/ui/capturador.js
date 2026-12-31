/* La ventana oculta que mantiene abierta la pantalla y saca de ella una imagen reducida en WebP. */
let video = null;
const ANCHO = 1280;
const TOPE = 500 * 1024;

async function abrir() { // eslint-disable-line no-unused-vars
  const flujo = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 1 }, audio: false });
  video = document.createElement('video');
  video.srcObject = flujo;
  video.muted = true;
  await video.play();
}

async function capturar(borrosa) { // eslint-disable-line no-unused-vars
  if (!video || !video.videoWidth) return null;
  const escala = Math.min(1, ANCHO / video.videoWidth);
  const lienzo = new OffscreenCanvas(Math.round(video.videoWidth * escala), Math.round(video.videoHeight * escala));
  const ctx = lienzo.getContext('2d');
  if (borrosa) ctx.filter = 'blur(6px)';
  ctx.drawImage(video, 0, 0, lienzo.width, lienzo.height);
  for (const quality of [0.5, 0.3, 0.1]) {
    const imagen = await lienzo.convertToBlob({ type: 'image/webp', quality });
    if (imagen.size <= TOPE) return new Uint8Array(await imagen.arrayBuffer());
  }
  return null;
}
