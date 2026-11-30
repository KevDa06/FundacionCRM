-- ==============================================================================
-- MIGRACIÓN CONSOLIDADA 2/3: RBAC, USUARIOS, AUDITORÍA, DESTINACIONES Y RLS
-- Archivo: supabase/migrations/20260906_seguridad_rbac_auditoria_y_usuarios.sql
-- Requiere haber ejecutado previamente: 20260905_esquema_base_crm.sql
-- ==============================================================================

BEGIN;

-- 1. EXTENSIÓN PGCRYPTO PARA HASHING Y UTILIDADES DE AUTH
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- 2. TABLA DE PERFILES DE USUARIO (RBAC + DOCUMENTO + ESTADO)
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    documento TEXT,
    nombre TEXT,
    rol TEXT NOT NULL
        CHECK (rol IN ('desarrollador', 'admin', 'operador', 'lector'))
        DEFAULT 'operador',
    activo BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

UPDATE public.profiles
SET documento = NULL
WHERE documento IS NOT NULL AND trim(documento) = '';

DROP INDEX IF EXISTS public.idx_profiles_documento_unique;
CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_documento_unique
    ON public.profiles (documento)
    WHERE documento IS NOT NULL AND trim(documento) <> '';

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.actualizar_updated_at();

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- 3. FUNCIONES AUXILIARES DE ROL Y JERARQUÍA (SECURITY DEFINER SIN RECURSIÓN)
CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT rol
    FROM public.profiles
    WHERE id = auth.uid() AND activo = true;
$$;

REVOKE EXECUTE ON FUNCTION public.current_user_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO authenticated;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_rol text;
    v_activo boolean;
BEGIN
    SELECT rol, activo
    INTO v_rol, v_activo
    FROM public.profiles
    WHERE id = auth.uid();

    IF v_rol IN ('admin', 'desarrollador') AND COALESCE(v_activo, true) = true THEN
        RETURN true;
    END IF;

    -- Fallback exclusivamente a app_metadata firmado si aún no existe fila en profiles
    IF v_rol IS NULL AND (auth.jwt() -> 'app_metadata' ->> 'rol') IN ('admin', 'desarrollador') THEN
        RETURN true;
    END IF;

    RETURN false;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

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
    v_target_doc TEXT;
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

    SELECT rol, documento, created_at
    INTO v_target_rol, v_target_doc, v_target_created
    FROM public.profiles
    WHERE id = target_id;

    IF v_target_rol IS NULL THEN
        RETURN FALSE;
    END IF;

    -- Ningún usuario puede modificar al perfil desarrollador ni al documento 1013459819 desde el CRM
    IF v_target_rol = 'desarrollador'
       OR lower(regexp_replace(COALESCE(v_target_doc, ''), '[^a-zA-Z0-9]', '', 'g')) = '1013459819' THEN
        RETURN FALSE;
    END IF;

    -- El desarrollador puede administrar cuentas de admin, operador y lector (excepto a sí mismo)
    IF v_current_rol = 'desarrollador' THEN
        RETURN v_current_user_id <> target_id;
    END IF;

    IF v_target_rol <> 'admin' THEN
        RETURN TRUE;
    END IF;

    IF v_current_user_id = target_id THEN
        RETURN FALSE;
    END IF;

    -- Cadena de mando por antigüedad: un admin solo modifica admins creados estrictamente después
    IF v_target_created > v_current_created THEN
        RETURN TRUE;
    END IF;

    RETURN FALSE;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.puede_modificar_perfil_admin(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.puede_modificar_perfil_admin(UUID) TO authenticated;

-- 4. TRIGGER AUTOMÁTICO DE NUEVOS USUARIOS (SOPORTA ARRANQUE EN BD VACÍA)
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

    IF lower(COALESCE(new.email, '')) = '1013459819@auth.fundacion.local' OR v_doc = '1013459819' THEN
        v_doc := '1013459819';
        v_rol := 'desarrollador';
        IF v_nombre = '' OR v_nombre = '1013459819' THEN
            v_nombre := 'Desarrollador';
        END IF;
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

REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 5. SINCRONIZACIÓN DE USUARIOS YA EXISTENTES EN AUTH.USERS (SI LOS HAY)
INSERT INTO public.profiles (id, email, documento, nombre, rol, activo)
SELECT
    u.id,
    u.email,
    '1013459819',
    COALESCE(NULLIF(trim(u.raw_user_meta_data->>'nombre'), ''), 'Desarrollador'),
    'desarrollador',
    true
FROM auth.users u
WHERE lower(u.email) = '1013459819@auth.fundacion.local'
   OR lower(regexp_replace(COALESCE(u.raw_user_meta_data->>'documento', ''), '[^a-zA-Z0-9]', '', 'g')) = '1013459819'
ON CONFLICT (id) DO UPDATE
SET rol = 'desarrollador',
    documento = '1013459819',
    activo = true,
    updated_at = now();

UPDATE auth.users
SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb) || '{"rol":"desarrollador"}'::jsonb,
    raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || '{"rol":"desarrollador","documento":"1013459819"}'::jsonb,
    updated_at = now()
WHERE id IN (
    SELECT id FROM public.profiles
    WHERE lower(regexp_replace(COALESCE(documento, ''), '[^a-zA-Z0-9]', '', 'g')) = '1013459819'
       OR rol = 'desarrollador'
);

INSERT INTO public.profiles (id, email, nombre, rol, activo)
SELECT
    id,
    email,
    COALESCE(NULLIF(trim(raw_user_meta_data->>'nombre'), ''), 'Administrador Principal'),
    'admin',
    true
FROM auth.users
WHERE lower(email) = 'admin@fundacion.local'
ON CONFLICT (id) DO UPDATE
SET rol = 'admin',
    activo = true,
    updated_at = now();

INSERT INTO public.profiles (id, email, documento, nombre, rol, activo)
SELECT
    id,
    email,
    NULLIF(lower(regexp_replace(trim(COALESCE(raw_user_meta_data->>'documento', '')), '[^a-zA-Z0-9]', '', 'g')), ''),
    COALESCE(NULLIF(trim(raw_user_meta_data->>'nombre'), ''), split_part(email, '@', 1)),
    'operador',
    true
FROM auth.users
WHERE lower(email) NOT IN ('admin@fundacion.local', '1013459819@auth.fundacion.local')
ON CONFLICT (id) DO NOTHING;

-- Reparar identidades faltantes en auth.identities para cuentas existentes @auth.fundacion.local
DO $$
DECLARE
    r RECORD;
    v_has_provider_id boolean;
BEGIN
    SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'auth' AND table_name = 'identities' AND column_name = 'provider_id'
    ) INTO v_has_provider_id;

    FOR r IN
        SELECT u.id, u.email
        FROM auth.users u
        LEFT JOIN auth.identities i ON i.user_id = u.id
        WHERE i.id IS NULL AND u.email LIKE '%@auth.fundacion.local'
    LOOP
        IF v_has_provider_id THEN
            EXECUTE '
                INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
                VALUES ($1, $2, jsonb_build_object(''sub'', $1::text, ''email'', $3), ''email'', $1::text, now(), now(), now())
                ON CONFLICT DO NOTHING
            ' USING r.id, r.id, r.email;
        ELSE
            EXECUTE '
                INSERT INTO auth.identities (id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
                VALUES ($1, $2, jsonb_build_object(''sub'', $1::text, ''email'', $3), ''email'', now(), now(), now())
                ON CONFLICT DO NOTHING
            ' USING r.id, r.id, r.email;
        END IF;
    END LOOP;
END $$;

-- 6. TABLA DE AUDITORÍA DE OPERACIONES Y TRIGGERS
CREATE TABLE IF NOT EXISTS public.auditoria_operaciones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tabla TEXT NOT NULL,
    operacion TEXT NOT NULL CHECK (operacion IN ('INSERT', 'UPDATE', 'DELETE')),
    registro_id TEXT NOT NULL,
    usuario_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    usuario_email TEXT,
    usuario_nombre TEXT,
    usuario_documento TEXT,
    datos_anteriores JSONB,
    datos_nuevos JSONB,
    fecha TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auditoria_fecha_desc
    ON public.auditoria_operaciones (fecha DESC);

ALTER TABLE public.auditoria_operaciones ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.registrar_auditoria()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_registro_id TEXT;
    v_usuario_email TEXT;
    v_usuario_nombre TEXT;
    v_usuario_documento TEXT;
BEGIN
    IF (TG_OP = 'DELETE') THEN
        v_registro_id := OLD.id::text;
    ELSE
        v_registro_id := NEW.id::text;
    END IF;

    IF auth.uid() IS NOT NULL THEN
        SELECT email INTO v_usuario_email FROM auth.users WHERE id = auth.uid();
        SELECT nombre, documento INTO v_usuario_nombre, v_usuario_documento
        FROM public.profiles WHERE id = auth.uid();
    ELSE
        v_usuario_email := 'sistema/anónimo';
        v_usuario_nombre := 'Sistema';
        v_usuario_documento := NULL;
    END IF;

    INSERT INTO public.auditoria_operaciones (
        tabla,
        operacion,
        registro_id,
        usuario_id,
        usuario_email,
        usuario_nombre,
        usuario_documento,
        datos_anteriores,
        datos_nuevos
    ) VALUES (
        TG_TABLE_NAME,
        TG_OP,
        v_registro_id,
        auth.uid(),
        v_usuario_email,
        v_usuario_nombre,
        v_usuario_documento,
        CASE WHEN TG_OP IN ('UPDATE', 'DELETE') THEN to_jsonb(OLD) ELSE NULL END,
        CASE WHEN TG_OP IN ('INSERT', 'UPDATE') THEN to_jsonb(NEW) ELSE NULL END
    );

    IF (TG_OP = 'DELETE') THEN
        RETURN OLD;
    ELSE
        RETURN NEW;
    END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.registrar_auditoria() FROM PUBLIC;

DROP TRIGGER IF EXISTS trg_auditoria_donantes ON public.donantes;
CREATE TRIGGER trg_auditoria_donantes
    AFTER INSERT OR UPDATE OR DELETE ON public.donantes
    FOR EACH ROW EXECUTE FUNCTION public.registrar_auditoria();

DROP TRIGGER IF EXISTS trg_auditoria_donaciones ON public.donaciones;
CREATE TRIGGER trg_auditoria_donaciones
    AFTER INSERT OR UPDATE OR DELETE ON public.donaciones
    FOR EACH ROW EXECUTE FUNCTION public.registrar_auditoria();

DROP TRIGGER IF EXISTS trg_auditoria_recordatorios ON public.recordatorios_donacion;
CREATE TRIGGER trg_auditoria_recordatorios
    AFTER INSERT OR UPDATE OR DELETE ON public.recordatorios_donacion
    FOR EACH ROW EXECUTE FUNCTION public.registrar_auditoria();

-- 7. TABLA DE DESTINACIONES COMPARTIDAS
CREATE TABLE IF NOT EXISTS public.destinaciones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by UUID REFERENCES auth.users(id) DEFAULT auth.uid(),
    CONSTRAINT destinaciones_nombre_no_vacio CHECK (char_length(btrim(nombre)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS destinaciones_nombre_unico
    ON public.destinaciones ((lower(btrim(nombre))));

ALTER TABLE public.destinaciones ENABLE ROW LEVEL SECURITY;

INSERT INTO public.destinaciones (nombre)
VALUES
    ('Apadrinamiento'),
    ('Evento Especial'),
    ('Donación General'),
    ('Fondo de Emergencia')
ON CONFLICT DO NOTHING;

-- 8. LIMPIEZA Y POLÍTICAS DEFINITIVAS RLS EN TODAS LAS TABLAS
DO $$
DECLARE
    pol record;
BEGIN
    FOR pol IN
        SELECT policyname, tablename
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename IN ('donantes', 'donaciones', 'recordatorios_donacion', 'profiles', 'auditoria_operaciones', 'destinaciones')
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, pol.tablename);
    END LOOP;
END $$;

-- 8.1 PROFILES (oculta desarrollador/1013459819 al resto del CRM y protege jerarquía)
CREATE POLICY "profiles_select_authenticated" ON public.profiles
    FOR SELECT TO authenticated
    USING (
        auth.uid() = id
        OR (
            rol <> 'desarrollador'
            AND lower(regexp_replace(COALESCE(documento, ''), '[^a-zA-Z0-9]', '', 'g')) <> '1013459819'
        )
    );

CREATE POLICY "profiles_insert_admin_only" ON public.profiles
    FOR INSERT TO authenticated
    WITH CHECK (
        public.is_admin()
        AND rol IN ('admin', 'operador', 'lector')
        AND lower(regexp_replace(COALESCE(documento, ''), '[^a-zA-Z0-9]', '', 'g')) <> '1013459819'
    );

CREATE POLICY "profiles_update_admin_hierarchy" ON public.profiles
    FOR UPDATE TO authenticated
    USING (public.puede_modificar_perfil_admin(id))
    WITH CHECK (
        public.puede_modificar_perfil_admin(id)
        AND rol IN ('admin', 'operador', 'lector')
        AND lower(regexp_replace(COALESCE(documento, ''), '[^a-zA-Z0-9]', '', 'g')) <> '1013459819'
    );

CREATE POLICY "profiles_delete_admin_hierarchy" ON public.profiles
    FOR DELETE TO authenticated
    USING (public.puede_modificar_perfil_admin(id));

-- Vista de compatibilidad public.usuarios sin exponer desarrollador
CREATE OR REPLACE VIEW public.usuarios
WITH (security_invoker = true)
AS
SELECT *
FROM public.profiles
WHERE rol <> 'desarrollador'
  AND lower(regexp_replace(COALESCE(documento, ''), '[^a-zA-Z0-9]', '', 'g')) <> '1013459819';

GRANT SELECT ON public.usuarios TO authenticated;

-- 8.2 AUDITORÍA (solo admin/desarrollador; oculta actividad del desarrollador 1013459819)
CREATE POLICY "auditoria_select_admin_only" ON public.auditoria_operaciones
    FOR SELECT TO authenticated
    USING (
        public.is_admin()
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

-- 8.3 DONANTES
CREATE POLICY "donantes_select_authenticated" ON public.donantes
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('desarrollador', 'admin', 'operador', 'lector'));

CREATE POLICY "donantes_insert_admin_operador" ON public.donantes
    FOR INSERT TO authenticated
    WITH CHECK (public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

CREATE POLICY "donantes_update_admin_operador" ON public.donantes
    FOR UPDATE TO authenticated
    USING (public.current_user_role() IN ('desarrollador', 'admin', 'operador'))
    WITH CHECK (public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

CREATE POLICY "donantes_delete_admin_operador" ON public.donantes
    FOR DELETE TO authenticated
    USING (public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

-- 8.4 DONACIONES
CREATE POLICY "donaciones_select_authenticated" ON public.donaciones
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('desarrollador', 'admin', 'operador', 'lector'));

CREATE POLICY "donaciones_insert_admin_operador" ON public.donaciones
    FOR INSERT TO authenticated
    WITH CHECK (public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

CREATE POLICY "donaciones_update_admin_operador" ON public.donaciones
    FOR UPDATE TO authenticated
    USING (public.current_user_role() IN ('desarrollador', 'admin', 'operador'))
    WITH CHECK (public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

CREATE POLICY "donaciones_delete_admin_operador" ON public.donaciones
    FOR DELETE TO authenticated
    USING (public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

-- 8.5 RECORDATORIOS DE DONACIÓN
CREATE POLICY "recordatorios_select_authenticated" ON public.recordatorios_donacion
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('desarrollador', 'admin', 'operador', 'lector'));

CREATE POLICY "recordatorios_insert_admin_operador" ON public.recordatorios_donacion
    FOR INSERT TO authenticated
    WITH CHECK (public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

CREATE POLICY "recordatorios_update_admin_operador" ON public.recordatorios_donacion
    FOR UPDATE TO authenticated
    USING (public.current_user_role() IN ('desarrollador', 'admin', 'operador'))
    WITH CHECK (public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

CREATE POLICY "recordatorios_delete_admin_operador" ON public.recordatorios_donacion
    FOR DELETE TO authenticated
    USING (public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

-- 8.6 DESTINACIONES
CREATE POLICY "Destinaciones legibles por usuarios autenticados" ON public.destinaciones
    FOR SELECT TO authenticated
    USING (public.current_user_role() IN ('desarrollador', 'admin', 'operador', 'lector'));

CREATE POLICY "Destinaciones administrables por administradores" ON public.destinaciones
    FOR ALL TO authenticated
    USING (public.is_admin() OR public.current_user_role() IN ('desarrollador', 'admin', 'operador'))
    WITH CHECK (public.is_admin() OR public.current_user_role() IN ('desarrollador', 'admin', 'operador'));

COMMIT;
