-- Conserva las firmas, autorizaciones y compatibilidad de identities de 20261210.
-- Solo se generan hashes al crear o restablecer. No se alteran cuentas existentes.
BEGIN;

CREATE OR REPLACE FUNCTION public.admin_crear_usuario(
    p_nombre text,
    p_documento text,
    p_password text,
    p_rol text DEFAULT 'operador'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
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

    IF v_doc = '' OR length(v_doc) < 3 OR length(v_doc) > 40 THEN
        RAISE EXCEPTION 'El documento es obligatorio y debe tener entre 3 y 40 caracteres alfanuméricos.';
    END IF;

    IF v_nom = '' OR length(v_nom) < 2 OR length(v_nom) > 150 THEN
        RAISE EXCEPTION 'El nombre es obligatorio y debe tener entre 2 y 150 caracteres.';
    END IF;

    IF p_password IS NULL OR char_length(p_password) < 8 OR octet_length(p_password) > 72 THEN
        RAISE EXCEPTION 'La contraseña requiere al menos 8 caracteres y como máximo 72 bytes.';
    END IF;

    IF v_rol NOT IN ('admin', 'operador', 'lector') THEN
        RAISE EXCEPTION 'Rol no válido. Debe ser admin, operador o lector.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.profiles
        WHERE lower(regexp_replace(COALESCE(documento, ''), '[^a-zA-Z0-9]', '', 'g')) = v_doc
    ) THEN
        RAISE EXCEPTION 'Ya existe un usuario con ese documento.';
    END IF;

    v_email := v_doc || '@auth.fundacion.local';

    IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = lower(v_email)) THEN
        RAISE EXCEPTION 'Ya existe una cuenta con ese correo.';
    END IF;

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
        extensions.crypt(p_password, extensions.gen_salt('bf', 10)),
        now(),
        jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'rol', v_rol),
        jsonb_build_object('nombre', v_nom, 'documento', v_doc),
        now(),
        now(),
        '',
        ''
    );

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

REVOKE EXECUTE ON FUNCTION public.admin_crear_usuario(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_crear_usuario(text, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_cambiar_password(
    p_user_id uuid,
    p_nueva_password text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Acceso denegado: Solo un administrador puede restablecer contraseñas.';
    END IF;

    IF p_nueva_password IS NULL OR char_length(p_nueva_password) < 8 OR octet_length(p_nueva_password) > 72 THEN
        RAISE EXCEPTION 'La contraseña requiere al menos 8 caracteres y como máximo 72 bytes.';
    END IF;

    IF NOT public.puede_modificar_perfil_admin(p_user_id) THEN
        RAISE EXCEPTION 'Acceso denegado: No tienes permisos jerárquicos para cambiar la contraseña de este usuario.';
    END IF;

    UPDATE auth.users
    SET encrypted_password = extensions.crypt(p_nueva_password, extensions.gen_salt('bf', 10)),
        updated_at = now()
    WHERE id = p_user_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Usuario no encontrado en el sistema de autenticación.';
    END IF;

    RETURN jsonb_build_object('success', true, 'id', p_user_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_cambiar_password(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_cambiar_password(uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
