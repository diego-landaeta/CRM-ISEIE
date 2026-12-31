<?php
/**
 * Plugin Name: CRM · Revisión de formularios (ejemplo)
 * Description: Dice al CRM cuántos envíos ha tenido Elementor y la huella de cada correo, para saber si alguno no ha entrado. Nunca da nombres, teléfonos ni correos.
 * Version: 1.0.0
 * Requires PHP: 7.4
 *
 * ESTE FICHERO ES UN EJEMPLO: no está puesto en ninguna web.
 *
 * PARA PONERLO
 *   1. En el CRM, Conexión › Webhooks › Prospectos › «Cruce con la web», pulsa
 *      «Generar» y copia la clave. Una distinta por web.
 *   2. En wp-config.php de la web, antes de «That's all, stop editing!»:
 *        define( 'CRM_REVISION_CLAVE', 'la-clave-del-CRM' );
 *   3. Copia este fichero en wp-content/mu-plugins/ (sin subcarpeta).
 *   4. En el CRM, pon la dirección https://LA-WEB/wp-json/crm-revision/v1/envios,
 *      guarda y pulsa «Revisar ahora».
 *
 * PARA QUITARLO: apaga el cruce en el CRM, borra el fichero y la línea de wp-config.php.
 *
 * QUÉ NECESITA: Elementor Pro con «Collect Submissions» puesto en el formulario (Acciones
 * tras el envío); solo cuentan los envíos guardados ahí. Si un complemento de seguridad
 * cierra la API REST, hay que permitir esta ruta. La hora del servidor ha de ir bien.
 *
 * SEGURIDAD: solo contesta a una petición firmada con la clave (HMAC-SHA256), de hace menos
 * de 5 minutos y una sola vez. No escribe nada salvo el aviso temporal de «ya usada».
 */

defined( 'ABSPATH' ) || exit;

const CRM_REVISION_CADUCA  = 300;            // Segundos que vale una petición.
const CRM_REVISION_VENTANA = 3 * 86400;      // Lo más que se puede preguntar de una vez.
const CRM_REVISION_MAXIMO  = 5000;           // Más envíos que esto no se contestan a medias: es un error.

add_action( 'rest_api_init', function () {
	register_rest_route( 'crm-revision/v1', '/envios', array(
		'methods'             => 'POST',
		'callback'            => 'crm_revision_envios',
		'permission_callback' => 'crm_revision_firma_valida',
	) );
} );

function crm_revision_clave() {
	$clave = defined( 'CRM_REVISION_CLAVE' ) ? (string) CRM_REVISION_CLAVE : '';
	return strlen( $clave ) >= 32 ? $clave : '';
}

function crm_revision_firma_valida( WP_REST_Request $peticion ) {
	$clave = crm_revision_clave();
	if ( '' === $clave ) {
		return new WP_Error( 'crm_sin_clave', 'Sin configurar.', array( 'status' => 503 ) );
	}
	$no    = new WP_Error( 'crm_firma', 'Firma no válida.', array( 'status' => 401 ) );
	$fecha = (string) $peticion->get_header( 'X-Crm-Fecha' );
	$nonce = (string) $peticion->get_header( 'X-Crm-Nonce' );
	$firma = (string) $peticion->get_header( 'X-Crm-Firma' );
	if ( ! preg_match( '/^\d{10}$/D', $fecha ) || ! preg_match( '/^[0-9a-f]{32}$/D', $nonce ) ) {
		return $no;
	}
	if ( abs( time() - (int) $fecha ) > CRM_REVISION_CADUCA ) {
		return $no;
	}
	$buena = hash_hmac( 'sha256', "peticion.$fecha.$nonce." . $peticion->get_body(), $clave );
	if ( ! hash_equals( $buena, $firma ) ) {
		return $no;
	}
	// Una sola vez. Se apunta después de la firma: sin la clave no se puede llenar la tabla.
	if ( false !== get_transient( "crm_revision_$nonce" ) ) {
		return $no;
	}
	set_transient( "crm_revision_$nonce", 1, 2 * CRM_REVISION_CADUCA );
	return true;
}

function crm_revision_minusculas( $texto ) {
	$texto = trim( (string) $texto );
	return function_exists( 'mb_strtolower' ) ? mb_strtolower( $texto, 'UTF-8' ) : strtolower( $texto );
}

function crm_revision_envios( WP_REST_Request $peticion ) {
	global $wpdb;
	$datos = json_decode( $peticion->get_body(), true );
	$desde = isset( $datos['desde'] ) && is_int( $datos['desde'] ) ? $datos['desde'] : 0;
	$hasta = isset( $datos['hasta'] ) && is_int( $datos['hasta'] ) ? $datos['hasta'] : 0;
	if ( ! is_array( $datos ) || 1 !== ( $datos['version'] ?? 0 ) || $desde <= 0 || $hasta <= $desde || $hasta - $desde > CRM_REVISION_VENTANA ) {
		return new WP_Error( 'crm_datos', 'Petición no válida.', array( 'status' => 400 ) );
	}
	$quiere = array_map( 'crm_revision_minusculas', array_filter( (array) ( $datos['formularios'] ?? array() ), 'is_string' ) );

	// Los envíos sin los de la papelera (pruebas y spam ya apartados a mano).
	$envios = $wpdb->get_results( $wpdb->prepare(
		"SELECT id, main_meta_id, form_name, element_id FROM {$wpdb->prefix}e_submissions
		  WHERE type = 'submission' AND status <> 'trash' AND created_at_gmt >= %s AND created_at_gmt <= %s
		  ORDER BY id LIMIT %d",
		gmdate( 'Y-m-d H:i:s', $desde ), gmdate( 'Y-m-d H:i:s', $hasta ), CRM_REVISION_MAXIMO + 1
	) );
	if ( $wpdb->last_error || ! is_array( $envios ) || count( $envios ) > CRM_REVISION_MAXIMO ) {
		return new WP_Error( 'crm_envios', 'No se pueden leer los envíos.', array( 'status' => 503 ) );
	}
	if ( $quiere ) {
		$envios = array_filter( $envios, function ( $e ) use ( $quiere ) {
			return in_array( crm_revision_minusculas( $e->form_name ), $quiere, true )
				|| in_array( crm_revision_minusculas( $e->element_id ), $quiere, true );
		} );
	}

	$correos = array();
	foreach ( array_chunk( array_column( $envios, null, 'id' ), 500, true ) as $grupo ) {
		$ids     = implode( ',', array_map( 'intval', array_keys( $grupo ) ) );
		$valores = $wpdb->get_results( "SELECT id, submission_id, `key`, value FROM {$wpdb->prefix}e_submissions_values WHERE submission_id IN ($ids) ORDER BY id" ); // phpcs:ignore -- solo enteros.
		if ( $wpdb->last_error || ! is_array( $valores ) ) {
			return new WP_Error( 'crm_envios', 'No se pueden leer los envíos.', array( 'status' => 503 ) );
		}
		$peso = array();
		foreach ( $valores as $v ) {
			if ( ! is_email( trim( (string) $v->value ) ) ) {
				continue;
			}
			// El campo que se llama correo, antes que el principal; si no, el primero que lo sea.
			$vale = preg_match( '/mail|correo/i', (string) $v->key ) ? 3 : ( (int) $v->id === (int) $grupo[ $v->submission_id ]->main_meta_id ? 2 : 1 );
			if ( $vale > ( $peso[ $v->submission_id ] ?? 0 ) ) {
				$peso[ $v->submission_id ]    = $vale;
				$correos[ $v->submission_id ] = crm_revision_minusculas( $v->value );
			}
		}
	}

	$clave   = crm_revision_clave();
	$huellas = array();
	foreach ( array_unique( $correos ) as $correo ) {
		$huellas[] = hash_hmac( 'sha256', "correo.$correo", $clave );
	}
	sort( $huellas ); // Sin el orden de llegada.
	$recuento   = count( $envios );
	$sin_correo = $recuento - count( $correos );
	$nonce      = (string) $peticion->get_header( 'X-Crm-Nonce' );

	$respuesta = new WP_REST_Response( array(
		'version'    => 1,
		'recuento'   => $recuento,
		'sin_correo' => $sin_correo,
		'huellas'    => $huellas,
		'firma'      => hash_hmac( 'sha256', "respuesta.$nonce.$recuento.$sin_correo." . implode( ',', $huellas ), $clave ),
	) );
	$respuesta->header( 'Cache-Control', 'no-store' );
	return $respuesta;
}
