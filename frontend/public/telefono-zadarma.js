/* El puente entre el CRM y el teléfono web de Zadarma. Ver telefono-zadarma.html. */
(function () {
  var BASE = 'https://my.zadarma.com/webphoneWebRTCWidget/v9/js/';
  var FALTAN = ['zadarmaWidgetFn', 'zdrmWebrtcPhoneInterface', 'ZadarmaWebphoneAPI', 'JsSIP', 'md5'];
  var origen = window.location.origin;
  var empezado = false;

  function avisar(tipo, datos) {
    window.parent.postMessage(Object.assign({ telefono: tipo }, datos || {}), origen);
  }
  function cargar(url) {
    return new Promise(function (ok, mal) {
      var s = document.createElement('script');
      s.src = url;
      s.onload = ok;
      s.onerror = function () { mal(new Error('No se pudo cargar el teléfono de Zadarma')); };
      document.body.appendChild(s);
    });
  }
  // El cargador de Zadarma mete sus ficheros por su cuenta y no avisa al acabar.
  function esperar(cumple, ms) {
    return new Promise(function (ok, mal) {
      var hasta = Date.now() + ms;
      (function mirar() {
        if (cumple()) return ok();
        if (Date.now() > hasta) return mal(new Error('Zadarma no contesta. Vuelve a intentarlo.'));
        setTimeout(mirar, 100);
      })();
    });
  }
  function telefono() { return window.zdrmWPhI; }

  // Los avisos del teléfono («incoming», «confirmed»…) llegan a `getStatusMessage`:
  // se deja el suyo, que mueve sus propios botones, y se cuenta también al CRM.
  function escucharAvisos() {
    var Original = window.zdrmWebrtcPhoneInterface;
    window.zdrmWebrtcPhoneInterface = function (opciones) {
      var suyo = opciones.getStatusMessage;
      var alAcabar = opciones.callbackEndCall;
      var alTenerLineas = opciones.getSipsCallback;
      opciones.getStatusMessage = function (que, datos) {
        try { suyo(que, datos); } catch (e) { /* sus botones no se ven */ }
        avisar('estado', { que: String(que), numero: (datos && (datos.caller || datos.dst)) || null, nombre: (datos && datos.callername) || null });
      };
      opciones.callbackEndCall = function (r) {
        try { alAcabar(r); } catch (e) { /* ídem */ }
        avisar('estado', { que: 'fin' });
      };
      opciones.getSipsCallback = function (lineas, codigo, texto) {
        try { alTenerLineas(lineas, codigo, texto); } catch (e) { /* ídem */ }
        if (codigo || (lineas && lineas.disabled)) avisar('error', { mensaje: 'Zadarma: ' + (texto || codigo) });
        else avisar('listo');
      };
      return new Original(opciones);
    };
    // El suyo cuelga sus funciones de `zdrmWebrtcPhoneInterface.prototype` al construirse.
    window.zdrmWebrtcPhoneInterface.prototype = Original.prototype;
  }

  function empezar(d) {
    if (empezado) return;
    empezado = true;
    cargar(BASE + 'loader-phone-lib.js?sub_v=1')
      .then(function () { return cargar(BASE + 'loader-phone-fn.js?sub_v=1'); })
      .then(function () { return esperar(function () { return FALTAN.every(function (n) { return window[n]; }); }, 20000); })
      .then(function () {
        escucharAvisos();
        window.zadarmaWidgetFn(d.clave, d.sip, 'rounded', 'es', true, { right: '10px', bottom: '5px' });
      })
      .catch(function (e) { avisar('error', { mensaje: e.message }); });
  }

  var ordenes = {
    empezar: empezar,
    marcar: function (d) {
      var campo = document.getElementById('zdrm-webphone-phonenumber-input');
      campo.removeAttribute('disabled');
      campo.value = String(d.numero).replace(/[^0-9+]/g, '');
      telefono().callNum();
    },
    contestar: function () { telefono().hideCancelBtn(); telefono().answer(); },
    colgar: function () { telefono().hideCancelBtn(); telefono().finishCall(); },
    silenciar: function (d) { telefono().apiWidget.micSwitch(d.si ? 'off' : 'on'); },
    tono: function (d) { telefono().apiWidget.sendDTMF(String(d.tecla)); },
  };

  window.addEventListener('message', function (e) {
    if (e.origin !== origen || e.source !== window.parent || !e.data || !ordenes[e.data.orden]) return;
    try { ordenes[e.data.orden](e.data); } catch (err) { avisar('error', { mensaje: 'El teléfono no está listo. Ciérralo y vuelve a abrirlo.' }); }
  });
  avisar('cargado');
})();
