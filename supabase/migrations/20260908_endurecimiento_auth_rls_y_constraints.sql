-- ==============================================================================
-- MIGRACIÓN CONSOLIDADA 4/4: ENDURECIMIENTO DE IDENTIDAD, RLS, REVOCACIÓN ANON Y CONSTRAINTS
-- Archivo: supabase/migrations/20260908_endurecimiento_auth_rls_y_constraints.sql
-- Listo para ejecutar directamente en el SQL Editor de Supabase (idempotente).
-- Requiere haber ejecutado previamente las migraciones 1, 2 y 3 (20260905..20260907).
-- ==============================================================================

BEGIN;

-- 1. NORMALIZACIÓN PREVIA DE IDENTIDADES ÚNICAS Y DATOS ANTES DE CONSTRAINTS ESTRICTOS
UPDATE public.profiles
SET documento = CASE
        WHEN lower(btrim(email)) = 'admin@fundacion.local' THEN 'admin'
        WHEN lower(email) LIKE '%@auth.fundacion.local' THEN
            COALESCE(NULLIF(lower(regexp_replace(split_part(email, '@', 1), '[^a-zA-Z0-9]', '', 'g')), ''), 'usr_' || left(id::text, 8))
        ELSE
            COALESCE(NULLIF(lower(regexp_replace(btrim(COALESCE(documento, '')), '[^a-zA-Z0-9]', '', 'g')), ''), NULLIF(lower(regexp_replace(split_part(email, '@', 1), '[^a-zA-Z0-9]', '', 'g')), ''), 'usr_' || left(id::text, 8))
    END,
    updated_at = now()
WHERE documento IS NULL OR btrim(documento) = '' OR char_length(btrim(documento)) < 3;

UPDATE public.profiles
SET nombre = COALESCE(NULLIF(btrim(nombre), ''), NULLIF(split_part(email, '@', 1), ''), 'Usuario'),
    updated_at = now()
WHERE nombre IS NULL OR btrim(nombre) = '';

UPDATE public.profiles
SET activo = true,
    updated_at = now()
WHERE activo IS NULL;

-- Garantizar unicidad 1:1 de correo y documento normalizado en profiles (una cuenta Auth por usuario)
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_email_unique
    ON public.profiles (lower(btrim(email)));

DROP INDEX IF EXISTS public.idx_profiles_documento_unique;
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_documento_unique
    ON public.profiles (lower(regexp_replace(btrim(documento), '[^a-zA-Z0-9]', '', 'g')));

-- Sincronizar rol y estado de bloqueo desde public.profiles hacia auth.users
UPDATE auth.users u
SET raw_app_meta_data = jsonb_set(
        jsonb_set(
            COALESCE(u.raw_app_meta_data, '{}'::jsonb),
            '{rol}',
            to_jsonb(p.rol)
        ),
        '{banned}',
        CASE WHEN p.activo = false THEN 'true'::jsonb ELSE 'false'::jsonb END
    ),
    banned_until = CASE
        WHEN p.activo = false THEN (now() + interval '100 years')
        ELSE NULL
    END,
    updated_at = now()
FROM public.profiles p
WHERE p.id = u.id;

-- Normalizar registros legados antes de aplicar NOT NULL y CHECK constraints
UPDATE public.donantes
SET nombre = 'Sin registrar'
WHERE nombre IS NULL OR btrim(nombre) = '';

UPDATE public.donantes
SET tipo = CASE
        WHEN lower(btrim(COALESCE(tipo, ''))) IN ('juridica', 'jurídica') THEN 'Juridica'
        WHEN lower(btrim(COALESCE(tipo, ''))) = 'natural' THEN 'Natural'
        WHEN btrim(COALESCE(tipo, '')) = '' THEN ''
        ELSE 'Natural'
    END,
    periodicidad = CASE
        WHEN btrim(COALESCE(periodicidad, '')) IN ('Ocasional', 'Mensual', 'Trimestral', 'Semestral', 'Anual', '') THEN btrim(COALESCE(periodicidad, ''))
        ELSE 'Ocasional'
    END,
    estado = CASE
        WHEN btrim(COALESCE(estado, '')) IN ('Activo', 'Inactivo', 'Retirado') THEN btrim(COALESCE(estado, ''))
        ELSE 'Activo'
    END,
    monto_habitual = CASE
        WHEN monto_habitual IS NOT NULL AND monto_habitual <= 0 THEN NULL
        ELSE monto_habitual
    END;

UPDATE public.donaciones
SET moneda_aporte = CASE
        WHEN upper(btrim(COALESCE(moneda_aporte, ''))) IN ('COP', 'USD', 'EUR') THEN upper(btrim(moneda_aporte))
        ELSE 'COP'
    END,
    fecha = COALESCE(fecha, created_at::date, CURRENT_DATE)
WHERE moneda_aporte IS NULL
   OR upper(btrim(moneda_aporte)) NOT IN ('COP', 'USD', 'EUR')
   OR fecha IS NULL;

UPDATE public.recordatorios_donacion
SET monto_recordatorio = NULL
WHERE monto_recordatorio IS NOT NULL AND monto_recordatorio <= 0;

UPDATE public.auditoria_operaciones
SET fecha = COALESCE(fecha, now())
WHERE fecha IS NULL;

-- 2. ACTIVAR RLS EN TODAS LAS TABLAS PÚBLICAS
ALTER TABLE public.donantes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recordatorios_donacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auditoria_operaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.destinaciones ENABLE ROW LEVEL SECURITY;

-- 3. REVOCAR PRIVILEGIOS AL ROL ANON Y RESTRINGIR PERMISOS DE ESCRITURA
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon;

REVOKE ALL ON public.donantes FROM anon;
REVOKE ALL ON public.donaciones FROM anon;
REVOKE ALL ON public.recordatorios_donacion FROM anon;
REVOKE ALL ON public.profiles FROM anon;
REVOKE ALL ON public.auditoria_operaciones FROM anon;
REVOKE ALL ON public.destinaciones FROM anon;
REVOKE ALL ON public.usuarios FROM anon;

-- Revocar ejecución pública/anon de obtener_login_info para evitar enumeración de correos o estados
REVOKE EXECUTE ON FUNCTION public.obtener_login_info(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.obtener_login_info(text) TO authenticated;

ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon;

-- Permisos base para rol authenticated (controlados por políticas RLS)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.donantes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.donaciones TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.recordatorios_donacion TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.destinaciones TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT SELECT ON public.auditoria_operaciones TO authenticated;
GRANT SELECT ON public.usuarios TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.auditoria_operaciones FROM authenticated, anon;

-- 4. FUNCIONES DE AUTORIZACIÓN ESTRICTAS BASADAS EN auth.uid() Y PERFIL ACTIVO EN public.profiles
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT p.rol
    FROM public.profiles p
    WHERE auth.uid() IS NOT NULL
      AND p.id = auth.uid()
      AND p.activo = true;
$$;

REVOKE EXECUTE ON FUNCTION public.current_user_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE auth.uid() IS NOT NULL
          AND p.id = auth.uid()
          AND p.activo = true
          AND p.rol IN ('admin', 'desarrollador')
    );
$$;

REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- 5. POLÍTICAS RLS GRANULARES (SELECT, INSERT, UPDATE, DELETE) POR TABLA Y ROL
DO $$
DECLARE
    pol record;
BEGIN
    FOR pol IN
        SELECT policyname, tablename
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename IN (
              'donantes',
              'donaciones',
              'recordatorios_donacion',
              'profiles',
              'auditoria_operaciones',
              'destinaciones'
          )
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, pol.tablename);
    END LOOP;
END $$;

-- 5.1 public.profiles
CREATE POLICY "profiles_select_authenticated" ON public.profiles
    FOR SELECT TO authenticated
    USING (
        auth.uid() IS NOT NULL
        AND (
            auth.uid() = id
            OR (
                public.is_admin()
                AND rol <> 'desarrollador'
                AND lower(regexp_replace(COALESCE(documento, ''), '[^a-zA-Z0-9]', '', 'g')) <> '1013459819'
            )
        )
    );

CREATE POLICY "profiles_insert_admin_only" ON public.profiles
    FOR INSERT TO authenticated
    WITH CHECK (
        auth.uid() IS NOT NULL
        AND public.is_admin()
        AND rol IN ('admin', 'operador', 'lector')
        AND lower(regexp_replace(COALESCE(documento, ''), '[^a-zA-Z0-9]', '', 'g')) <> '1013459819'
    );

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
        AND lower(regexp_replace(COALESCE(documento, ''), '[^a-zA-Z0-9]', '', 'g')) <> '1013459819'
    );

CREATE POLICY "profiles_delete_admin_hierarchy" ON public.profiles
    FOR DELETE TO authenticated
    USING (
        auth.uid() IS NOT NULL
        AND public.puede_modificar_perfil_admin(id)
    );

-- 5.2 public.auditoria_operaciones (solo lectura para admin/desarrollador; inserción exclusiva por triggers)
CREATE POLICY "auditoria_select_admin_only" ON public.auditoria_operaciones
    FOR SELECT TO authenticated
    USING (
        auth.uid() IS NOT NULL
        AND public.is_admin()
        AND lower(regexp_replace(COALESCE(usuario_documento, ''), '[^a-zA-Z0-9]', '', 'g')) <> '1013459819'
        AND lower(COALESCE(usuario_email, '')) <> '1013459819@auth.fundacion.local'
        AND NOT EXISTS (
            SELECT 1
            FROM public.profiles p
            WHERE p.id = auditoria_operaciones.usuario_id
              AND (
                  p.rol = 'desarrollador'
                  OR lower(regexp_replace(COALESCE(p.documento, ''), '[^a-zA-Z0-9]', '', 'g')) = '1013459819'
              )
        )
    );

-- 5.3 public.donantes
CREATE POLICY "donantes_select_authenticated" ON public.donantes
    FOR SELECT TO authenticated
    USING (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador', 'lector'));

CREATE POLICY "donantes_insert_admin_operador" ON public.donantes
    FOR INSERT TO authenticated
    WITH CHECK (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

CREATE POLICY "donantes_update_admin_operador" ON public.donantes
    FOR UPDATE TO authenticated
    USING (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador'))
    WITH CHECK (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

CREATE POLICY "donantes_delete_admin_operador" ON public.donantes
    FOR DELETE TO authenticated
    USING (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

-- 5.4 public.donaciones
CREATE POLICY "donaciones_select_authenticated" ON public.donaciones
    FOR SELECT TO authenticated
    USING (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador', 'lector'));

CREATE POLICY "donaciones_insert_admin_operador" ON public.donaciones
    FOR INSERT TO authenticated
    WITH CHECK (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

CREATE POLICY "donaciones_update_admin_operador" ON public.donaciones
    FOR UPDATE TO authenticated
    USING (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador'))
    WITH CHECK (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

CREATE POLICY "donaciones_delete_admin_operador" ON public.donaciones
    FOR DELETE TO authenticated
    USING (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

-- 5.5 public.recordatorios_donacion
CREATE POLICY "recordatorios_select_authenticated" ON public.recordatorios_donacion
    FOR SELECT TO authenticated
    USING (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador', 'lector'));

CREATE POLICY "recordatorios_insert_admin_operador" ON public.recordatorios_donacion
    FOR INSERT TO authenticated
    WITH CHECK (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

CREATE POLICY "recordatorios_update_admin_operador" ON public.recordatorios_donacion
    FOR UPDATE TO authenticated
    USING (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador'))
    WITH CHECK (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

CREATE POLICY "recordatorios_delete_admin_operador" ON public.recordatorios_donacion
    FOR DELETE TO authenticated
    USING (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

-- 5.6 public.destinaciones (políticas granulares separadas por operación)
CREATE POLICY "destinaciones_select_authenticated" ON public.destinaciones
    FOR SELECT TO authenticated
    USING (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador', 'lector'));

CREATE POLICY "destinaciones_insert_admin_operador" ON public.destinaciones
    FOR INSERT TO authenticated
    WITH CHECK (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

CREATE POLICY "destinaciones_update_admin_operador" ON public.destinaciones
    FOR UPDATE TO authenticated
    USING (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador'))
    WITH CHECK (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

CREATE POLICY "destinaciones_delete_admin_operador" ON public.destinaciones
    FOR DELETE TO authenticated
    USING (auth.uid() IS NOT NULL AND public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

-- 6. CONSTRAINTS DE INTEGRIDAD (CHECK Y NOT NULL) EN TODAS LAS TABLAS
-- 6.1 public.donantes
ALTER TABLE public.donantes
    ALTER COLUMN nombre SET NOT NULL,
    ALTER COLUMN tipo SET NOT NULL,
    ALTER COLUMN periodicidad SET NOT NULL,
    ALTER COLUMN estado SET NOT NULL;

ALTER TABLE public.donantes DROP CONSTRAINT IF EXISTS chk_donantes_nombre_no_vacio;
ALTER TABLE public.donantes ADD CONSTRAINT chk_donantes_nombre_no_vacio
    CHECK (char_length(btrim(nombre)) > 0);

ALTER TABLE public.donantes DROP CONSTRAINT IF EXISTS chk_donantes_tipo_valido;
ALTER TABLE public.donantes ADD CONSTRAINT chk_donantes_tipo_valido
    CHECK (tipo IN ('Natural', 'Juridica', ''));

ALTER TABLE public.donantes DROP CONSTRAINT IF EXISTS chk_donantes_periodicidad_valida;
ALTER TABLE public.donantes ADD CONSTRAINT chk_donantes_periodicidad_valida
    CHECK (periodicidad IN ('Ocasional', 'Mensual', 'Trimestral', 'Semestral', 'Anual', ''));

ALTER TABLE public.donantes DROP CONSTRAINT IF EXISTS chk_donantes_estado_valido;
ALTER TABLE public.donantes ADD CONSTRAINT chk_donantes_estado_valido
    CHECK (estado IN ('Activo', 'Inactivo', 'Retirado'));

ALTER TABLE public.donantes DROP CONSTRAINT IF EXISTS chk_donantes_monto_habitual_positivo;
ALTER TABLE public.donantes ADD CONSTRAINT chk_donantes_monto_habitual_positivo
    CHECK (monto_habitual IS NULL OR monto_habitual > 0);

-- 6.2 public.donaciones
ALTER TABLE public.donaciones
    ALTER COLUMN donante_id SET NOT NULL,
    ALTER COLUMN monto SET NOT NULL,
    ALTER COLUMN moneda_aporte SET NOT NULL,
    ALTER COLUMN fecha SET NOT NULL;

ALTER TABLE public.donaciones DROP CONSTRAINT IF EXISTS chk_donaciones_monto_positivo;
ALTER TABLE public.donaciones ADD CONSTRAINT chk_donaciones_monto_positivo
    CHECK (monto > 0);

ALTER TABLE public.donaciones DROP CONSTRAINT IF EXISTS chk_donaciones_moneda_valida;
ALTER TABLE public.donaciones ADD CONSTRAINT chk_donaciones_moneda_valida
    CHECK (moneda_aporte IN ('COP', 'USD', 'EUR'));

-- 6.3 public.recordatorios_donacion
ALTER TABLE public.recordatorios_donacion
    ALTER COLUMN donante_id SET NOT NULL,
    ALTER COLUMN fecha_recordatorio SET NOT NULL,
    ALTER COLUMN estado_recordatorio SET NOT NULL;

ALTER TABLE public.recordatorios_donacion DROP CONSTRAINT IF EXISTS chk_recordatorios_monto_positivo;
ALTER TABLE public.recordatorios_donacion ADD CONSTRAINT chk_recordatorios_monto_positivo
    CHECK (monto_recordatorio IS NULL OR monto_recordatorio > 0);

-- 6.4 public.profiles
ALTER TABLE public.profiles
    ALTER COLUMN email SET NOT NULL,
    ALTER COLUMN documento SET NOT NULL,
    ALTER COLUMN nombre SET NOT NULL,
    ALTER COLUMN rol SET NOT NULL,
    ALTER COLUMN activo SET NOT NULL;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS chk_profiles_email_valido;
ALTER TABLE public.profiles ADD CONSTRAINT chk_profiles_email_valido
    CHECK (char_length(btrim(email)) > 3 AND position('@' IN email) > 1);

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS chk_profiles_documento_valido;
ALTER TABLE public.profiles ADD CONSTRAINT chk_profiles_documento_valido
    CHECK (char_length(btrim(documento)) >= 3);

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS chk_profiles_nombre_no_vacio;
ALTER TABLE public.profiles ADD CONSTRAINT chk_profiles_nombre_no_vacio
    CHECK (char_length(btrim(nombre)) > 0);

-- 6.5 public.destinaciones
ALTER TABLE public.destinaciones
    ALTER COLUMN nombre SET NOT NULL;

-- 6.6 public.auditoria_operaciones
ALTER TABLE public.auditoria_operaciones
    ALTER COLUMN tabla SET NOT NULL,
    ALTER COLUMN operacion SET NOT NULL,
    ALTER COLUMN registro_id SET NOT NULL,
    ALTER COLUMN fecha SET NOT NULL;

ALTER TABLE public.auditoria_operaciones DROP CONSTRAINT IF EXISTS chk_auditoria_tabla_no_vacia;
ALTER TABLE public.auditoria_operaciones ADD CONSTRAINT chk_auditoria_tabla_no_vacia
    CHECK (char_length(btrim(tabla)) > 0);

ALTER TABLE public.auditoria_operaciones DROP CONSTRAINT IF EXISTS chk_auditoria_registro_id_no_vacio;
ALTER TABLE public.auditoria_operaciones ADD CONSTRAINT chk_auditoria_registro_id_no_vacio
    CHECK (char_length(btrim(registro_id)) > 0);

-- 7. ENDURECIMIENTO DE FUNCIONES RPC (SIN SOBRESCRITURA DE CUENTAS Y CON CONSTRAINTS ESTRICTOS)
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

    -- Nunca sobrescribir una cuenta existente en auth.users para preservar la identidad individual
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
        extensions.crypt(trim(p_password), extensions.gen_salt('bf')),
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
    );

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

CREATE OR REPLACE FUNCTION public.admin_cambiar_rol(
    p_user_id uuid,
    p_nuevo_rol text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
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

    UPDATE auth.users
    SET raw_app_meta_data = jsonb_set(COALESCE(raw_app_meta_data, '{}'::jsonb), '{rol}', to_jsonb(v_rol)),
        updated_at = now()
    WHERE id = p_user_id;

    RETURN jsonb_build_object('success', true, 'id', p_user_id, 'nuevo_rol', v_rol);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_cambiar_rol(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_cambiar_rol(uuid, text) TO authenticated;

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
        banned_until = CASE WHEN p_activo = false THEN (now() + interval '100 years') ELSE NULL END,
        updated_at = now()
    WHERE id = p_user_id;

    RETURN jsonb_build_object('success', true, 'id', p_user_id, 'activo', p_activo);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.admin_cambiar_estado(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_cambiar_estado(uuid, boolean) TO authenticated;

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

        IF v_monto IS NULL OR v_monto <= 0 THEN
            RAISE EXCEPTION 'Fila %: El monto debe ser mayor a 0.', v_fila_num;
        END IF;

        IF v_moneda NOT IN ('COP', 'USD', 'EUR') THEN
            RAISE EXCEPTION 'Fila %: Moneda no permitida (%). Use COP, USD o EUR.', v_fila_num, v_moneda;
        END IF;

        IF v_fecha IS NULL THEN
            RAISE EXCEPTION 'Fila %: La fecha de donación es obligatoria.', v_fila_num;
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

NOTIFY pgrst, 'reload schema';

COMMIT;
