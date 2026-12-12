BEGIN;

-- El corte se guarda fuera del esquema expuesto. Renovar el JWT conserva session_id.
CREATE SCHEMA IF NOT EXISTS crm_interno;
REVOKE ALL ON SCHEMA crm_interno FROM PUBLIC, anon, authenticated;
CREATE TABLE crm_interno.cortes_sesion (
    usuario uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
    desde timestamptz NOT NULL
);
REVOKE ALL ON crm_interno.cortes_sesion FROM PUBLIC, anon, authenticated;

CREATE FUNCTION crm_interno.registrar_cambio_perfil() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF OLD.activo IS DISTINCT FROM NEW.activo THEN
        INSERT INTO crm_interno.cortes_sesion VALUES (NEW.id, clock_timestamp())
        ON CONFLICT (usuario) DO UPDATE SET desde = EXCLUDED.desde;
    END IF;
    -- No duplicar documentos, correos ni el contenido completo del perfil.
    INSERT INTO public.auditoria_operaciones
        (tabla, operacion, registro_id, usuario_id, datos_anteriores, datos_nuevos)
    VALUES ('profiles', TG_OP, NEW.id::text, auth.uid(),
        jsonb_build_object('rol', OLD.rol, 'activo', OLD.activo),
        jsonb_build_object('rol', NEW.rol, 'activo', NEW.activo));
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION crm_interno.registrar_cambio_perfil() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_control_perfiles AFTER UPDATE ON public.profiles
FOR EACH ROW WHEN (OLD.rol IS DISTINCT FROM NEW.rol OR OLD.activo IS DISTINCT FROM NEW.activo)
EXECUTE FUNCTION crm_interno.registrar_cambio_perfil();

-- Comprobación de solo lectura de la sesión de Supabase. Ningún DML en auth.
CREATE FUNCTION public.sesion_crm_vigente() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT 1 FROM auth.sessions s
        LEFT JOIN crm_interno.cortes_sesion c ON c.usuario = s.user_id
        WHERE s.id = (auth.jwt()->>'session_id')::uuid AND s.user_id = auth.uid()
          AND (c.desde IS NULL OR s.created_at > c.desde)
    );
$$;
REVOKE ALL ON FUNCTION public.sesion_crm_vigente() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sesion_crm_vigente() TO authenticated;

CREATE OR REPLACE FUNCTION public.current_user_role() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT p.rol FROM public.profiles p
    WHERE p.id = auth.uid() AND p.activo IS TRUE AND public.sesion_crm_vigente()
      AND p.rol IN ('desarrollador','admin','operador','lector');
$$;

CREATE OR REPLACE FUNCTION public.is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT COALESCE(public.current_user_role() IN ('admin','desarrollador'), false);
$$;

CREATE OR REPLACE FUNCTION public.puede_modificar_perfil_admin(target_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.profiles actor JOIN public.profiles destino ON destino.id = target_id
        WHERE actor.id = auth.uid() AND actor.activo IS TRUE
          AND actor.rol IN ('admin','desarrollador') AND public.sesion_crm_vigente()
          AND destino.id <> actor.id AND destino.rol IN ('admin','operador','lector')
          AND (actor.rol = 'desarrollador' OR destino.rol <> 'admin'
               OR destino.created_at > actor.created_at)
    );
$$;

-- Mantener la consulta propia del inactivo con sesión nueva, sin exponer
-- el perfil activo a un dispositivo anterior a la reactivación.
ALTER POLICY profiles_select_authenticated ON public.profiles
USING ((SELECT public.sesion_crm_vigente()) AND
       (auth.uid() = id OR (public.is_admin() AND rol <> 'desarrollador')));

-- Evitar que una búsqueda por documento salte la visibilidad de profiles.
ALTER FUNCTION public.obtener_login_info(text) SECURITY INVOKER;
ALTER FUNCTION public.obtener_login_info(text) SET search_path = '';

CREATE OR REPLACE FUNCTION public.es_usuario_desarrollador(p_user_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT public.is_admin() AND EXISTS (
        SELECT 1 FROM public.profiles WHERE id = p_user_id AND rol = 'desarrollador'
    );
$$;

-- Una reserva breve por cuenta coordina instancias de Edge. Su UUID aleatorio
-- actúa como dueño. Una reserva vencida nunca impide la siguiente intervención.
CREATE TABLE crm_interno.gestiones (
    usuario uuid PRIMARY KEY, operacion uuid NOT NULL, vence timestamptz NOT NULL
);
REVOKE ALL ON crm_interno.gestiones FROM PUBLIC, anon, authenticated;
CREATE FUNCTION public.reserva_gestion_crm(objetivo uuid, solicitud uuid, liberar boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF liberar THEN
        DELETE FROM crm_interno.gestiones WHERE usuario = objetivo AND operacion = solicitud;
    ELSE
        INSERT INTO crm_interno.gestiones VALUES (objetivo, solicitud, clock_timestamp() + interval '90 seconds')
        ON CONFLICT (usuario) DO UPDATE SET operacion = solicitud, vence = EXCLUDED.vence
        WHERE crm_interno.gestiones.vence < clock_timestamp();
    END IF;
    RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.reserva_gestion_crm(uuid,uuid,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserva_gestion_crm(uuid,uuid,boolean) TO service_role;
COMMIT;
