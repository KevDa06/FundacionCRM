-- ==============================================================================
-- MIGRACIÓN CONSOLIDADA 3/3: FUNCIONES RPC SEGURAS DEL CRM
-- Archivo: supabase/migrations/20260907_funciones_rpc_crm.sql
-- Requiere haber ejecutado:
--   1. 20260905_esquema_base_crm.sql
--   2. 20260906_seguridad_rbac_auditoria_y_usuarios.sql
-- ==============================================================================

BEGIN;

-- 1. IDENTIFICACIÓN DE LOGIN POR DOCUMENTO (SIN EXPONER CONTRASEÑAS NI ROLES)
CREATE OR REPLACE FUNCTION public.obtener_login_info(p_documento text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_raw text := trim(COALESCE(p_documento, ''));
    v_clean text := lower(regexp_replace(trim(COALESCE(p_documento, '')), '[^a-zA-Z0-9]', '', 'g'));
    v_id uuid;
    v_email text;
    v_activo boolean;
    v_nombre text;
BEGIN
    IF v_raw = '' THEN
        RETURN jsonb_build_object('encontrado', false);
    END IF;

    SELECT id, email, activo, nombre
    INTO v_id, v_email, v_activo, v_nombre
    FROM public.profiles
    WHERE (v_clean <> '' AND lower(regexp_replace(COALESCE(documento, ''), '[^a-zA-Z0-9]', '', 'g')) = v_clean)
       OR lower(trim(COALESCE(documento, ''))) = lower(v_raw)
       OR documento = v_raw
    LIMIT 1;

    IF v_id IS NULL AND (lower(v_raw) = 'admin' OR v_clean = 'admin' OR lower(v_raw) = 'admin@fundacion.local') THEN
        SELECT id, email, activo, nombre
        INTO v_id, v_email, v_activo, v_nombre
        FROM public.profiles
        WHERE lower(email) = 'admin@fundacion.local'
        LIMIT 1;
    END IF;

    IF v_id IS NULL THEN
        SELECT id, email, activo, nombre
        INTO v_id, v_email, v_activo, v_nombre
        FROM public.profiles
        WHERE (v_clean <> '' AND lower(email) = lower(v_clean || '@auth.fundacion.local'))
           OR lower(email) = lower(v_raw)
        LIMIT 1;
    END IF;

    IF v_id IS NULL THEN
        RETURN jsonb_build_object('encontrado', false);
    END IF;

    IF v_activo = false THEN
        RETURN jsonb_build_object(
            'encontrado', true,
            'activo', false,
            'mensaje', 'Usuario desactivado'
        );
    END IF;

    RETURN jsonb_build_object(
        'encontrado', true,
        'activo', true,
        'email', v_email,
        'nombre', v_nombre
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.obtener_login_info(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.obtener_login_info(text) TO anon, authenticated;

-- 2. CREACIÓN DE USUARIO POR ADMINISTRADOR (RESPALDO RPC A EDGE FUNCTION)
CREATE OR REPLACE FUNCTION public.admin_crear_usuario(
    p_nombre text,
    p_documento text,
    p_password text,
    p_rol text DEFAULT 'operador'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
    v_new_id uuid;
    v_email text;
    v_doc text;
    v_nom text;
    v_rol text := lower(trim(COALESCE(p_rol, 'operador')));
    v_has_provider_id boolean;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Acceso denegado: Solo un administrador puede registrar nuevos usuarios.';
    END IF;

    v_doc := lower(regexp_replace(trim(COALESCE(p_documento, '')), '[^a-zA-Z0-9]', '', 'g'));
    v_nom := trim(COALESCE(p_nombre, ''));

    IF v_doc = '' OR length(v_doc) < 3 THEN
        RAISE EXCEPTION 'El documento es obligatorio y debe tener al menos 3 caracteres alfanuméricos.';
    END IF;

    IF v_doc = '1013459819' THEN
        RAISE EXCEPTION 'No es posible registrar un usuario con este documento.';
    END IF;

    IF v_nom = '' OR length(v_nom) < 2 THEN
        RAISE EXCEPTION 'El nombre es obligatorio y debe tener al menos 2 caracteres.';
    END IF;

    IF p_password IS NULL OR length(trim(p_password)) < 6 THEN
        RAISE EXCEPTION 'La contraseña debe tener al menos 6 caracteres.';
    END IF;

    IF v_rol NOT IN ('admin', 'operador', 'lector') THEN
        RAISE EXCEPTION 'Rol no válido. Debe ser admin, operador o lector.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.profiles
        WHERE lower(regexp_replace(COALESCE(documento, ''), '[^a-zA-Z0-9]', '', 'g')) = v_doc
    ) THEN
        RAISE EXCEPTION 'Ya existe un usuario registrado con el documento %.', v_doc;
    END IF;

    v_email := v_doc || '@auth.fundacion.local';

    IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = lower(v_email)) THEN
        SELECT id INTO v_new_id FROM auth.users WHERE lower(email) = lower(v_email);
        UPDATE auth.users
        SET encrypted_password = extensions.crypt(trim(p_password), extensions.gen_salt('bf')),
            raw_app_meta_data = jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'rol', v_rol),
            raw_user_meta_data = jsonb_build_object('nombre', v_nom, 'documento', v_doc),
            updated_at = now()
        WHERE id = v_new_id;
    ELSE
        v_new_id := gen_random_uuid();

        INSERT INTO auth.users (
            instance_id,
            id,
            aud,
            role,
            email,
            encrypted_password,
            email_confirmed_at,
            raw_app_meta_data,
            raw_user_meta_data,
            created_at,
            updated_at,
            confirmation_token,
            recovery_token
        ) VALUES (
            '00000000-0000-0000-0000-000000000000',
            v_new_id,
            'authenticated',
            'authenticated',
            v_email,
            extensions.crypt(trim(p_password), extensions.gen_salt('bf')),
            now(),
            jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'rol', v_rol),
            jsonb_build_object('nombre', v_nom, 'documento', v_doc),
            now(),
            now(),
            '',
            ''
        );
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'auth' AND table_name = 'identities' AND column_name = 'provider_id'
    ) INTO v_has_provider_id;

    IF v_has_provider_id THEN
        EXECUTE '
            INSERT INTO auth.identities (
                id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
            ) VALUES (
                $1, $2, jsonb_build_object(''sub'', $1::text, ''email'', $3), ''email'', $1::text, now(), now(), now()
            )
            ON CONFLICT DO NOTHING
        ' USING v_new_id, v_new_id, v_email;
    ELSE
        EXECUTE '
            INSERT INTO auth.identities (
                id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at
            ) VALUES (
                $1, $2, jsonb_build_object(''sub'', $1::text, ''email'', $3), ''email'', now(), now(), now()
            )
            ON CONFLICT DO NOTHING
        ' USING v_new_id, v_new_id, v_email;
    END IF;

    INSERT INTO public.profiles (
        id, email, documento, nombre, rol, activo, created_at, updated_at
    ) VALUES (
        v_new_id, v_email, v_doc, v_nom, v_rol, true, now(), now()
    )
    ON CONFLICT (id) DO UPDATE SET
        email = EXCLUDED.email,
        documento = EXCLUDED.documento,
        nombre = EXCLUDED.nombre,
        rol = EXCLUDED.rol,
        activo = true,
        updated_at = now();

    RETURN jsonb_build_object(
        'success', true,
        'id', v_new_id,
        'documento', v_doc,
        'nombre', v_nom,
        'rol', v_rol,
        'activo', true
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_crear_usuario(text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_crear_usuario(text, text, text, text) TO authenticated;

-- 3. CAMBIAR ROL DE USUARIO (CON VALIDACIÓN JERÁRQUICA ESTRICTA)
CREATE OR REPLACE FUNCTION public.admin_cambiar_rol(
    p_user_id uuid,
    p_nuevo_rol text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_rol text := lower(trim(COALESCE(p_nuevo_rol, '')));
    v_target_profile record;
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Acceso denegado: Solo un administrador puede modificar roles.';
    END IF;

    IF v_rol NOT IN ('admin', 'operador', 'lector') THEN
        RAISE EXCEPTION 'Rol no válido. Debe ser admin, operador o lector.';
    END IF;

    SELECT id, rol, email INTO v_target_profile
    FROM public.profiles
    WHERE id = p_user_id;

    IF v_target_profile.id IS NULL THEN
        RAISE EXCEPTION 'Usuario no encontrado.';
    END IF;

    IF NOT public.puede_modificar_perfil_admin(p_user_id) THEN
        RAISE EXCEPTION 'Acceso denegado: No tienes permisos jerárquicos para modificar este usuario.';
    END IF;

    IF auth.uid() = p_user_id AND v_rol <> 'admin' THEN
        IF (SELECT count(*) FROM public.profiles WHERE rol = 'admin' AND activo = true) <= 1 THEN
            RAISE EXCEPTION 'No puedes revocar tu propio rol de administrador porque eres el único administrador activo.';
        END IF;
    END IF;

    UPDATE public.profiles
    SET rol = v_rol,
        updated_at = now()
    WHERE id = p_user_id;

    RETURN jsonb_build_object('success', true, 'id', p_user_id, 'nuevo_rol', v_rol);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_cambiar_rol(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_cambiar_rol(uuid, text) TO authenticated;

-- 4. ACTIVAR / DESACTIVAR USUARIO (CON VALIDACIÓN JERÁRQUICA ESTRICTA)
CREATE OR REPLACE FUNCTION public.admin_cambiar_estado(
    p_user_id uuid,
    p_activo boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Acceso denegado: Solo un administrador puede activar o desactivar usuarios.';
    END IF;

    IF auth.uid() = p_user_id AND p_activo = false THEN
        RAISE EXCEPTION 'No puedes desactivar tu propia cuenta de usuario.';
    END IF;

    IF NOT public.puede_modificar_perfil_admin(p_user_id) THEN
        RAISE EXCEPTION 'Acceso denegado: No tienes permisos jerárquicos para cambiar el estado de este usuario.';
    END IF;

    UPDATE public.profiles
    SET activo = p_activo,
        updated_at = now()
    WHERE id = p_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Usuario no encontrado.';
    END IF;

    UPDATE auth.users
    SET raw_app_meta_data = jsonb_set(
        COALESCE(raw_app_meta_data, '{}'::jsonb),
        '{banned}',
        CASE WHEN p_activo = false THEN 'true'::jsonb ELSE 'false'::jsonb END
    ),
    updated_at = now()
    WHERE id = p_user_id;

    RETURN jsonb_build_object('success', true, 'id', p_user_id, 'activo', p_activo);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_cambiar_estado(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_cambiar_estado(uuid, boolean) TO authenticated;

-- 5. CAMBIAR CONTRASEÑA DE USUARIO (CON VALIDACIÓN JERÁRQUICA ESTRICTA)
CREATE OR REPLACE FUNCTION public.admin_cambiar_password(
    p_user_id uuid,
    p_nueva_password text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Acceso denegado: Solo un administrador puede restablecer contraseñas.';
    END IF;

    IF p_nueva_password IS NULL OR length(trim(p_nueva_password)) < 6 THEN
        RAISE EXCEPTION 'La contraseña debe tener al menos 6 caracteres.';
    END IF;

    IF NOT public.puede_modificar_perfil_admin(p_user_id) THEN
        RAISE EXCEPTION 'Acceso denegado: No tienes permisos jerárquicos para cambiar la contraseña de este usuario.';
    END IF;

    UPDATE auth.users
    SET encrypted_password = extensions.crypt(trim(p_nueva_password), extensions.gen_salt('bf')),
        updated_at = now()
    WHERE id = p_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Usuario no encontrado en el sistema de autenticación.';
    END IF;

    RETURN jsonb_build_object('success', true, 'id', p_user_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_cambiar_password(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_cambiar_password(uuid, text) TO authenticated;

-- 6. IMPORTACIÓN ATÓMICA DE DONACIONES EN LOTE (AUTORIZADA POR RBAC)
CREATE OR REPLACE FUNCTION public.importar_donaciones_batch(donaciones_json jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_total_insertadas integer := 0;
    v_item jsonb;
    v_donante_id uuid;
    v_monto numeric;
    v_moneda text;
    v_fecha date;
    v_medio text;
    v_comprobante text;
    v_destinacion text;
    v_nota text;
    v_fila_num integer := 0;
    v_rol_actual text;
BEGIN
    v_rol_actual := COALESCE(public.current_user_role(), '');
    IF v_rol_actual NOT IN ('desarrollador', 'admin', 'operador') THEN
        RAISE EXCEPTION 'Acceso denegado: Tu rol no tiene autorización para importar donaciones.';
    END IF;

    IF donaciones_json IS NULL OR jsonb_typeof(donaciones_json) <> 'array' THEN
        RAISE EXCEPTION 'El parámetro donaciones_json debe ser un arreglo JSON válido.';
    END IF;

    IF jsonb_array_length(donaciones_json) = 0 THEN
        RETURN jsonb_build_object('success', true, 'insertadas', 0);
    END IF;

    FOR v_item IN SELECT * FROM jsonb_array_elements(donaciones_json)
    LOOP
        v_fila_num := v_fila_num + 1;

        v_donante_id := NULLIF(trim(COALESCE(v_item->>'donante_id', '')), '')::uuid;
        v_monto := COALESCE(NULLIF(trim(COALESCE(v_item->>'monto', '')), '')::numeric, 0);
        v_moneda := COALESCE(NULLIF(upper(trim(COALESCE(v_item->>'moneda_aporte', ''))), ''), 'COP');
        v_fecha := NULLIF(trim(COALESCE(v_item->>'fecha', '')), '')::date;
        v_medio := NULLIF(trim(COALESCE(v_item->>'medio', '')), '');
        v_comprobante := COALESCE(NULLIF(trim(COALESCE(v_item->>'comprobante', '')), ''), 'S/N');
        v_destinacion := NULLIF(trim(COALESCE(v_item->>'destinacion', '')), '');
        v_nota := NULLIF(trim(COALESCE(v_item->>'nota', '')), '');

        IF v_donante_id IS NULL THEN
            RAISE EXCEPTION 'Fila %: El ID del donante es requerido.', v_fila_num;
        END IF;

        IF v_monto IS NULL OR v_monto < 0 THEN
            RAISE EXCEPTION 'Fila %: El monto no puede ser negativo.', v_fila_num;
        END IF;

        IF NOT EXISTS (SELECT 1 FROM public.donantes WHERE id = v_donante_id) THEN
            RAISE EXCEPTION 'Fila %: El donante con ID "%" no existe en la base de datos.', v_fila_num, v_donante_id;
        END IF;

        INSERT INTO public.donaciones (
            donante_id, monto, moneda_aporte, fecha, medio, comprobante, destinacion, nota
        ) VALUES (
            v_donante_id, v_monto, v_moneda, v_fecha, v_medio, v_comprobante, v_destinacion, v_nota
        );

        v_total_insertadas := v_total_insertadas + 1;
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'insertadas', v_total_insertadas
    );

EXCEPTION
    WHEN OTHERS THEN
        RAISE EXCEPTION 'Transacción de importación abortada en fila %: %', v_fila_num, SQLERRM;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.importar_donaciones_batch(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.importar_donaciones_batch(jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
