-- ==============================================================================
-- MIGRACIÓN INCREMENTAL 6: AUDITORÍA DE INTEGRIDAD, AUTH SIN HARDCODES Y HARDENING
-- Archivo: supabase/migrations/20261210_auditoria_integridad_auth_y_hardening.sql
-- Requiere haber ejecutado las migraciones 1 a 5 (20260905..20261201).
-- ==============================================================================

BEGIN;

-- 1. ELIMINAR REFERENCIAS DE DOCUMENTO HARDCODEADO EN FUNCIONES DE IDENTIDAD Y JERARQUÍA
--    La protección y ocultamiento de soporte técnico se basa exclusivamente en rol = 'desarrollador'.

CREATE OR REPLACE FUNCTION public.puede_modificar_perfil_admin(target_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_current_user_id UUID;
    v_current_rol TEXT;
    v_current_created TIMESTAMPTZ;
    v_target_rol TEXT;
    v_target_created TIMESTAMPTZ;
BEGIN
    v_current_user_id := auth.uid();
    IF v_current_user_id IS NULL THEN
        RETURN FALSE;
    END IF;

    SELECT rol, created_at INTO v_current_rol, v_current_created
    FROM public.profiles
    WHERE id = v_current_user_id AND activo = true;

    IF v_current_rol NOT IN ('admin', 'desarrollador') THEN
        RETURN FALSE;
    END IF;

    SELECT rol, created_at
    INTO v_target_rol, v_target_created
    FROM public.profiles
    WHERE id = target_id;

    IF v_target_rol IS NULL THEN
        RETURN FALSE;
    END IF;

    -- Ningún usuario puede modificar un perfil con rol desarrollador desde el CRM
    IF v_target_rol = 'desarrollador' THEN
        RETURN FALSE;
    END IF;

    -- El desarrollador puede administrar cuentas admin, operador y lector (excepto a sí mismo)
    IF v_current_rol = 'desarrollador' THEN
        RETURN v_current_user_id <> target_id;
    END IF;

    IF v_target_rol <> 'admin' THEN
        RETURN TRUE;
    END IF;

    IF v_current_user_id = target_id THEN
        RETURN FALSE;
    END IF;

    IF v_target_created > v_current_created THEN
        RETURN TRUE;
    END IF;

    RETURN FALSE;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.puede_modificar_perfil_admin(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.puede_modificar_perfil_admin(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_doc text;
    v_rol text := 'operador';
    v_nombre text;
BEGIN
    v_doc := NULLIF(lower(regexp_replace(trim(COALESCE(new.raw_user_meta_data->>'documento', '')), '[^a-zA-Z0-9]', '', 'g')), '');
    v_nombre := COALESCE(NULLIF(trim(new.raw_user_meta_data->>'nombre'), ''), split_part(COALESCE(new.email, ''), '@', 1));

    IF lower(COALESCE(new.raw_app_meta_data->>'rol', '')) = 'desarrollador' THEN
        v_rol := 'desarrollador';
    ELSIF lower(COALESCE(new.email, '')) = 'admin@fundacion.local'
          AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE rol = 'admin' AND activo = true AND id <> new.id) THEN
        v_rol := 'admin';
        IF v_nombre = '' OR lower(v_nombre) = 'admin' THEN
            v_nombre := 'Administrador Principal';
        END IF;
    END IF;

    INSERT INTO public.profiles (id, email, documento, nombre, rol, activo)
    VALUES (
        new.id,
        COALESCE(new.email, ''),
        v_doc,
        NULLIF(v_nombre, ''),
        v_rol,
        true
    )
    ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        documento = COALESCE(public.profiles.documento, EXCLUDED.documento),
        rol = CASE
            WHEN EXCLUDED.rol = 'desarrollador' THEN 'desarrollador'
            ELSE public.profiles.rol
        END,
        updated_at = now();

    RETURN new;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon;

-- 2. ACTUALIZAR RPCs DE GESTIÓN DE USUARIOS (SIN .trim() EN CONTRASEÑA NI HARDCODES)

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

    IF v_doc = '' OR length(v_doc) < 3 OR length(v_doc) > 40 THEN
        RAISE EXCEPTION 'El documento es obligatorio y debe tener entre 3 y 40 caracteres alfanuméricos.';
    END IF;

    IF v_nom = '' OR length(v_nom) < 2 OR length(v_nom) > 150 THEN
        RAISE EXCEPTION 'El nombre es obligatorio y debe tener entre 2 y 150 caracteres.';
    END IF;

    IF p_password IS NULL OR char_length(p_password) < 6 THEN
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
        RAISE EXCEPTION 'Ya existe una cuenta de autenticación registrada para el correo %.', v_email;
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
        extensions.crypt(p_password, extensions.gen_salt('bf')),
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
SET search_path = public, auth, extensions
AS $$
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Acceso denegado: Solo un administrador puede restablecer contraseñas.';
    END IF;

    IF p_nueva_password IS NULL OR char_length(p_nueva_password) < 6 THEN
        RAISE EXCEPTION 'La contraseña debe tener al menos 6 caracteres.';
    END IF;

    IF NOT public.puede_modificar_perfil_admin(p_user_id) THEN
        RAISE EXCEPTION 'Acceso denegado: No tienes permisos jerárquicos para cambiar la contraseña de este usuario.';
    END IF;

    UPDATE auth.users
    SET encrypted_password = extensions.crypt(p_nueva_password, extensions.gen_salt('bf')),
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

-- 3. ACTUALIZAR POLÍTICAS RLS Y VISTA public.usuarios BASADAS ÚNICAMENTE EN ROL 'desarrollador'

DROP POLICY IF EXISTS "profiles_select_authenticated" ON public.profiles;
CREATE POLICY "profiles_select_authenticated" ON public.profiles
    FOR SELECT TO authenticated
    USING (
        auth.uid() IS NOT NULL
        AND (
            auth.uid() = id
            OR (
                public.is_admin()
                AND rol <> 'desarrollador'
            )
        )
    );

DROP POLICY IF EXISTS "profiles_insert_admin_only" ON public.profiles;
CREATE POLICY "profiles_insert_admin_only" ON public.profiles
    FOR INSERT TO authenticated
    WITH CHECK (
        auth.uid() IS NOT NULL
        AND public.is_admin()
        AND rol IN ('admin', 'operador', 'lector')
    );

DROP POLICY IF EXISTS "profiles_update_admin_hierarchy" ON public.profiles;
CREATE POLICY "profiles_update_admin_hierarchy" ON public.profiles
    FOR UPDATE TO authenticated
    USING (
        auth.uid() IS NOT NULL
        AND public.puede_modificar_perfil_admin(id)
    )
    WITH CHECK (
        auth.uid() IS NOT NULL
        AND public.puede_modificar_perfil_admin(id)
        AND rol IN ('admin', 'operador', 'lector')
    );

DROP POLICY IF EXISTS "auditoria_select_admin_only" ON public.auditoria_operaciones;
CREATE POLICY "auditoria_select_admin_only" ON public.auditoria_operaciones
    FOR SELECT TO authenticated
    USING (
        auth.uid() IS NOT NULL
        AND public.is_admin()
        AND NOT EXISTS (
            SELECT 1
            FROM public.profiles p
            WHERE p.id = auditoria_operaciones.usuario_id
              AND p.rol = 'desarrollador'
        )
    );

CREATE OR REPLACE VIEW public.usuarios
WITH (security_invoker = true)
AS
SELECT *
FROM public.profiles
WHERE rol <> 'desarrollador';

GRANT SELECT ON public.usuarios TO authenticated;

-- 4. ENDURECIMIENTO DE IMPORTACIÓN MASIVA DE DONACIONES Y DESTINACIONES

ALTER TABLE public.destinaciones DROP CONSTRAINT IF EXISTS chk_destinaciones_nombre_longitud;
ALTER TABLE public.destinaciones ADD CONSTRAINT chk_destinaciones_nombre_longitud
    CHECK (char_length(btrim(nombre)) BETWEEN 1 AND 100);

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

    IF jsonb_array_length(donaciones_json) > 1000 THEN
        RAISE EXCEPTION 'El lote supera el máximo permitido de 1000 donaciones por importación.';
    END IF;

    FOR v_item IN SELECT * FROM jsonb_array_elements(donaciones_json)
    LOOP
        v_fila_num := v_fila_num + 1;

        v_donante_id := NULLIF(trim(COALESCE(v_item->>'donante_id', '')), '')::uuid;
        v_monto := NULLIF(trim(COALESCE(v_item->>'monto', '')), '')::numeric;
        v_moneda := COALESCE(NULLIF(upper(trim(COALESCE(v_item->>'moneda_aporte', ''))), ''), 'COP');
        v_fecha := NULLIF(trim(COALESCE(v_item->>'fecha', '')), '')::date;
        v_medio := NULLIF(trim(COALESCE(v_item->>'medio', '')), '');
        v_comprobante := COALESCE(NULLIF(trim(COALESCE(v_item->>'comprobante', '')), ''), 'S/N');
        v_destinacion := NULLIF(trim(COALESCE(v_item->>'destinacion', '')), '');
        v_nota := NULLIF(trim(COALESCE(v_item->>'nota', '')), '');

        IF v_donante_id IS NULL THEN
            RAISE EXCEPTION 'Fila %: El ID del donante es requerido.', v_fila_num;
        END IF;

        IF v_monto IS NULL OR v_monto <= 0 OR v_monto > 100000000000 THEN
            RAISE EXCEPTION 'Fila %: El monto debe ser mayor a 0 y dentro del límite permitido.', v_fila_num;
        END IF;

        IF v_moneda NOT IN ('COP', 'USD', 'EUR') THEN
            RAISE EXCEPTION 'Fila %: Moneda no permitida (%). Use COP, USD o EUR.', v_fila_num, v_moneda;
        END IF;

        IF v_fecha IS NULL THEN
            RAISE EXCEPTION 'Fila %: La fecha de donación es obligatoria.', v_fila_num;
        END IF;

        IF v_medio IS NOT NULL AND char_length(v_medio) > 60 THEN
            RAISE EXCEPTION 'Fila %: El medio de pago supera 60 caracteres.', v_fila_num;
        END IF;

        IF char_length(v_comprobante) > 80 THEN
            RAISE EXCEPTION 'Fila %: El comprobante supera 80 caracteres.', v_fila_num;
        END IF;

        IF v_destinacion IS NOT NULL AND char_length(v_destinacion) > 100 THEN
            RAISE EXCEPTION 'Fila %: La destinación supera 100 caracteres.', v_fila_num;
        END IF;

        IF v_nota IS NOT NULL AND char_length(v_nota) > 500 THEN
            RAISE EXCEPTION 'Fila %: Las notas superan 500 caracteres.', v_fila_num;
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

REVOKE EXECUTE ON FUNCTION public.importar_donaciones_batch(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.importar_donaciones_batch(jsonb) TO authenticated;

-- 5. ÍNDICES DE RENDIMIENTO PARA PAGINACIÓN Y CONSULTAS FRECUENTES
CREATE INDEX IF NOT EXISTS idx_donaciones_fecha_desc
    ON public.donaciones (fecha DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_donantes_nombre_asc
    ON public.donantes (nombre ASC);

CREATE INDEX IF NOT EXISTS idx_recordatorios_fecha_estado
    ON public.recordatorios_donacion (fecha_recordatorio ASC, estado_recordatorio);

-- 6. REFORZAR REVOCACIÓN ANON Y PRIVILEGIOS DE AUDITORÍA
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.auditoria_operaciones FROM authenticated, anon;

NOTIFY pgrst, 'reload schema';

COMMIT;
