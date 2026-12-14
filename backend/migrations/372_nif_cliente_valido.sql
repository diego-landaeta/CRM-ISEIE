-- 372 · El NIF del cliente tiene que valer (CRM#1396, encargo de Carlos del 07/12).
--
-- La misma regla que `backend/src/shared/utils/nifCliente.js` y
-- `frontend/src/shared/lib/nifCliente.ts`, para el filtro «Faltan datos» de
-- Facturas (la lista pagina en el servidor). Una prueba compara las tres con
-- los mismos casos (`nifCliente1396.test.js`).
--
-- Solo crea funciones: no toca ninguna fila.

CREATE OR REPLACE FUNCTION nif_cliente_de_relleno(nif text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  n text := regexp_replace(upper(coalesce(nif, '')), '[^A-Z0-9]', '', 'g');
  numeros text := regexp_replace(n, '[^0-9]', '', 'g');
BEGIN
  IF n = '' OR numeros = '' THEN RETURN true; END IF;                    -- vacío, «—», «PENDIENTE»
  IF numeros ~ '^0+[0-9]?$' THEN RETURN true; END IF;                     -- 0000, 0001
  IF n ~ '^(.)\1+$' OR numeros ~ '^([0-9])\1+$' THEN RETURN true; END IF; -- 1111, 11111111H
  IF length(numeros) >= 4
     AND (position(numeros IN '0123456789') > 0 OR position(numeros IN '9876543210') > 0) THEN
    RETURN true;                                                          -- 1234, 87654321
  END IF;
  RETURN false;
END $$;

CREATE OR REPLACE FUNCTION nif_espanol_valido(nif text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  s text := regexp_replace(upper(coalesce(nif, '')), '[^A-Z0-9]', '', 'g');
  letras constant text := 'TRWAGMYFPDXBNJZSQVHLCKE';
  suma int := 0;
  d int;
  control int;
BEGIN
  IF s ~ '^ES[A-Z0-9]{9}$' THEN s := substr(s, 3); END IF;               -- NIF intracomunitario
  IF s ~ '^[0-9]{8}[A-Z]$' THEN                                          -- DNI
    RETURN substr(letras, (substr(s, 1, 8)::bigint % 23)::int + 1, 1) = substr(s, 9, 1);
  END IF;
  IF s ~ '^[XYZ][0-9]{7}[A-Z]$' THEN                                     -- NIE
    RETURN substr(letras, (((position(substr(s, 1, 1) IN 'XYZ') - 1)::text || substr(s, 2, 7))::bigint % 23)::int + 1, 1)
           = substr(s, 9, 1);
  END IF;
  IF s ~ '^[ABCDEFGHJNPQRSUVW][0-9]{7}[0-9A-Z]$' THEN                    -- CIF
    FOR i IN 1..7 LOOP
      d := substr(s, i + 1, 1)::int;
      IF i % 2 = 1 THEN d := d * 2; suma := suma + d / 10 + d % 10; ELSE suma := suma + d; END IF;
    END LOOP;
    control := (10 - suma % 10) % 10;
    IF substr(s, 9, 1) ~ '[0-9]' THEN RETURN substr(s, 9, 1)::int = control; END IF;
    RETURN substr(s, 9, 1) = substr('JABCDEFGHI', control + 1, 1);
  END IF;
  RETURN false;
END $$;

CREATE OR REPLACE FUNCTION nif_cliente_valido(nif text, pais text) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  n text := regexp_replace(upper(coalesce(nif, '')), '[^A-Z0-9]', '', 'g');
BEGIN
  IF btrim(coalesce(nif, '')) = '' OR n = '' THEN RETURN false; END IF;
  IF nif_cliente_de_relleno(nif) THEN RETURN false; END IF;
  IF btrim(coalesce(pais, '')) ~* '^(espa[ñn]a|spain|es)$' THEN RETURN nif_espanol_valido(n); END IF;
  RETURN n ~ '^[A-Z0-9]{5,20}$';
END $$;

COMMENT ON FUNCTION nif_cliente_valido(text, text) IS
  'CRM#1396: el NIF del cliente vale (no es de relleno; en España, DNI/NIE/CIF con su control). Igual que shared/utils/nifCliente.js.';
