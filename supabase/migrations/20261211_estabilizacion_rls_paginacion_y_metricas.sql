-- ==============================================================================
-- MIGRACIÓN INCREMENTAL 7: ESTABILIZACIÓN RLS AUDITORÍA, PAGINACIÓN REAL Y RPCs
-- Archivo: supabase/migrations/20261211_estabilizacion_rls_paginacion_y_metricas.sql
-- Requiere haber ejecutado las migraciones 1 a 6 (20260905..20261210).
-- ==============================================================================

BEGIN;

-- 1. CORREGIR POLÍTICA DE AUDITORÍA CON HELPER SECURITY DEFINER
--    La subconsulta anterior sobre public.profiles bajo RLS ocultaba filas con
--    rol = 'desarrollador' al usuario admin, haciendo que NOT EXISTS evaluara TRUE
--    y expusiera registros de auditoría del desarrollador.

CREATE OR REPLACE FUNCTION public.es_usuario_desarrollador(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT COALESCE(
        p_user_id IS NOT NULL
        AND EXISTS (
            SELECT 1
            FROM public.profiles p
            WHERE p.id = p_user_id
              AND p.rol = 'desarrollador'
        ),
        false
    );
$$;

REVOKE ALL ON FUNCTION public.es_usuario_desarrollador(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.es_usuario_desarrollador(uuid) TO authenticated;

DROP POLICY IF EXISTS "auditoria_select_admin_only" ON public.auditoria_operaciones;
CREATE POLICY "auditoria_select_admin_only" ON public.auditoria_operaciones
    FOR SELECT TO authenticated
    USING (
        auth.uid() IS NOT NULL
        AND public.is_admin()
        AND (
            public.current_user_role() = 'desarrollador'
            OR NOT public.es_usuario_desarrollador(auditoria_operaciones.usuario_id)
        )
    );

-- Revalidar coherencia explícita de políticas en public.profiles (SELECT, INSERT, UPDATE, DELETE)
DROP POLICY IF EXISTS "profiles_delete_admin_hierarchy" ON public.profiles;
CREATE POLICY "profiles_delete_admin_hierarchy" ON public.profiles
    FOR DELETE TO authenticated
    USING (
        auth.uid() IS NOT NULL
        AND public.puede_modificar_perfil_admin(id)
    );

REVOKE ALL ON public.auditoria_operaciones FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.auditoria_operaciones FROM authenticated, anon;

-- 2. ÍNDICES DETERMINISTAS PARA PAGINACIÓN .range() Y CONSULTAS >10,000 FILAS
CREATE INDEX IF NOT EXISTS idx_donantes_nombre_id_asc
    ON public.donantes (nombre ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_donantes_created_id_desc
    ON public.donantes (created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_donantes_updated_id_desc
    ON public.donantes (updated_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_donaciones_fecha_id_desc
    ON public.donaciones (fecha DESC, created_at DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_donaciones_monto_id_desc
    ON public.donaciones (monto DESC, id ASC);

CREATE INDEX IF NOT EXISTS idx_auditoria_fecha_id_desc
    ON public.auditoria_operaciones (fecha DESC, id ASC);

-- 3. NORMALIZACIÓN DE TEXTO DETERMINISTA PARA BÚSQUEDAS SERVIDOR SIN EXTENSIONES EXTERNAS
CREATE OR REPLACE FUNCTION public.normalizar_texto_crm(p_texto text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT translate(
        lower(btrim(COALESCE(p_texto, ''))),
        'áàäâãéèëêíìïîóòöôõúùüûñçÁÀÄÂÃÉÈËÊÍÌÏÎÓÒÖÔÕÚÙÜÛÑÇ',
        'aaaaaeeeeiiiiooooouuuuncaaaaaeeeeiiiiooooouuuunc'
    );
$$;

REVOKE ALL ON FUNCTION public.normalizar_texto_crm(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.normalizar_texto_crm(text) TO authenticated;

-- 4. RPC DE PAGINACIÓN Y BÚSQUEDA COMBINADA EN SERVIDOR PARA DONANTES
CREATE OR REPLACE FUNCTION public.buscar_donantes_paginados(
    p_termino text DEFAULT '',
    p_vinculacion text DEFAULT '',
    p_tipo text DEFAULT '',
    p_periodicidad text DEFAULT '',
    p_estado text DEFAULT '',
    p_orden text DEFAULT 'nombre_asc',
    p_desde integer DEFAULT 0,
    p_hasta integer DEFAULT 24
)
RETURNS TABLE (
    id uuid,
    nombre text,
    documento text,
    tipo text,
    fecha_nac text,
    telefono text,
    correo text,
    periodicidad text,
    estado text,
    vinculaciones text[],
    nota text,
    fecha_registro text,
    created_at timestamptz,
    updated_at timestamptz,
    total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_termino text := public.normalizar_texto_crm(p_termino);
    v_vinc text := btrim(COALESCE(p_vinculacion, ''));
    v_tipo text := btrim(COALESCE(p_tipo, ''));
    v_peri text := btrim(COALESCE(p_periodicidad, ''));
    v_estado text := btrim(COALESCE(p_estado, ''));
    v_orden text := btrim(COALESCE(p_orden, 'nombre_asc'));
    v_offset integer := GREATEST(COALESCE(p_desde, 0), 0);
    v_limit integer := GREATEST(COALESCE(p_hasta, 24) - GREATEST(COALESCE(p_desde, 0), 0) + 1, 1);
    v_kw_incompleto boolean := (
        v_termino LIKE '%incomplet%'
        OR v_termino LIKE '%sin%'
        OR v_termino LIKE '%falt%'
    );
BEGIN
    IF auth.uid() IS NULL OR COALESCE(public.current_user_role(), '') NOT IN ('desarrollador', 'admin', 'operador', 'lector') THEN
        RAISE EXCEPTION 'Acceso denegado: Se requiere una sesión activa autorizada.';
    END IF;

    RETURN QUERY
    WITH filtrados AS (
        SELECT
            d.id,
            d.nombre,
            d.documento,
            d.tipo,
            d.fecha_nac::text AS fecha_nac,
            d.telefono,
            d.correo,
            d.periodicidad,
            d.estado,
            d.vinculaciones,
            d.nota,
            d.fecha_registro::text AS fecha_registro,
            d.created_at,
            d.updated_at,
            (
                NULLIF(btrim(COALESCE(d.documento, '')), '') IS NULL
                OR NULLIF(btrim(COALESCE(d.telefono, '')), '') IS NULL
                OR NULLIF(btrim(COALESCE(d.correo, '')), '') IS NULL
                OR NULLIF(btrim(COALESCE(d.nombre, '')), '') IS NULL
                OR d.nombre = 'Sin nombre registrado'
                OR NULLIF(btrim(COALESCE(d.tipo, '')), '') IS NULL
                OR NULLIF(btrim(COALESCE(d.periodicidad, '')), '') IS NULL
            ) AS es_incompleto
        FROM public.donantes d
    ),
    coincidentes AS (
        SELECT f.*
        FROM filtrados f
        WHERE (
            v_termino = ''
            OR public.normalizar_texto_crm(f.nombre) LIKE '%' || v_termino || '%'
            OR public.normalizar_texto_crm(f.documento) LIKE '%' || v_termino || '%'
            OR public.normalizar_texto_crm(f.telefono) LIKE '%' || v_termino || '%'
            OR public.normalizar_texto_crm(f.correo) LIKE '%' || v_termino || '%'
            OR public.normalizar_texto_crm(f.nota) LIKE '%' || v_termino || '%'
            OR public.normalizar_texto_crm(array_to_string(COALESCE(f.vinculaciones, ARRAY[]::text[]), ' ')) LIKE '%' || v_termino || '%'
            OR (v_kw_incompleto AND f.es_incompleto)
        )
        AND (
            v_estado = ''
            OR (v_estado = 'incompletos' AND f.es_incompleto)
            OR (v_estado <> 'incompletos' AND f.estado = v_estado)
        )
        AND (v_tipo = '' OR f.tipo = v_tipo)
        AND (v_peri = '' OR f.periodicidad = v_peri)
        AND (
            v_vinc = ''
            OR (v_vinc = 'padrino' AND f.vinculaciones @> ARRAY['Padrino']::text[])
            OR (v_vinc = 'beneficiario' AND f.vinculaciones @> ARRAY['Beneficiario']::text[])
            OR (v_vinc = 'solo_padrino' AND f.vinculaciones @> ARRAY['Padrino']::text[] AND cardinality(f.vinculaciones) = 1)
            OR (v_vinc = 'solo_beneficiario' AND f.vinculaciones @> ARRAY['Beneficiario']::text[] AND cardinality(f.vinculaciones) = 1)
            OR (v_vinc = 'ambos' AND f.vinculaciones @> ARRAY['Padrino', 'Beneficiario']::text[])
            OR (v_vinc = 'sin_clasificacion' AND COALESCE(cardinality(f.vinculaciones), 0) = 0)
        )
    )
    SELECT
        c.id,
        c.nombre,
        c.documento,
        c.tipo,
        c.fecha_nac,
        c.telefono,
        c.correo,
        c.periodicidad,
        c.estado,
        c.vinculaciones,
        c.nota,
        c.fecha_registro,
        c.created_at,
        c.updated_at,
        COUNT(*) OVER () AS total_count
    FROM coincidentes c
    ORDER BY
        CASE WHEN v_orden = 'nombre_asc' THEN lower(COALESCE(c.nombre, '')) END ASC NULLS LAST,
        CASE WHEN v_orden = 'nombre_desc' THEN lower(COALESCE(c.nombre, '')) END DESC NULLS LAST,
        CASE WHEN v_orden = 'creacion_desc' THEN c.created_at END DESC NULLS LAST,
        CASE WHEN v_orden = 'creacion_asc' THEN c.created_at END ASC NULLS LAST,
        CASE WHEN v_orden = 'actualizacion_desc' THEN COALESCE(c.updated_at, c.created_at) END DESC NULLS LAST,
        c.id ASC
    OFFSET v_offset
    LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.buscar_donantes_paginados(text, text, text, text, text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buscar_donantes_paginados(text, text, text, text, text, text, integer, integer) TO authenticated;

-- 5. RPC DE PAGINACIÓN Y BÚSQUEDA COMBINADA EN SERVIDOR PARA DONACIONES
CREATE OR REPLACE FUNCTION public.buscar_donaciones_paginadas(
    p_termino text DEFAULT '',
    p_destinacion text DEFAULT '',
    p_vinculacion text DEFAULT '',
    p_medio text DEFAULT '',
    p_moneda text DEFAULT '',
    p_mes text DEFAULT '',
    p_fecha_desde date DEFAULT NULL,
    p_fecha_hasta date DEFAULT NULL,
    p_orden text DEFAULT 'fecha_desc',
    p_tasa_usd numeric DEFAULT 4000,
    p_tasa_eur numeric DEFAULT 4400,
    p_desde integer DEFAULT 0,
    p_hasta integer DEFAULT 24
)
RETURNS TABLE (
    id uuid,
    donante_id uuid,
    monto numeric,
    moneda_aporte text,
    fecha date,
    medio text,
    comprobante text,
    destinacion text,
    nota text,
    created_at timestamptz,
    updated_at timestamptz,
    donante_nombre text,
    donante_documento text,
    donante_vinculaciones text[],
    total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_termino text := public.normalizar_texto_crm(p_termino);
    v_dest text := btrim(COALESCE(p_destinacion, ''));
    v_vinc text := btrim(COALESCE(p_vinculacion, ''));
    v_medio text := public.normalizar_texto_crm(p_medio);
    v_moneda text := upper(btrim(COALESCE(p_moneda, '')));
    v_mes text := btrim(COALESCE(p_mes, ''));
    v_orden text := btrim(COALESCE(p_orden, 'fecha_desc'));
    v_usd numeric := GREATEST(COALESCE(p_tasa_usd, 4000), 1);
    v_eur numeric := GREATEST(COALESCE(p_tasa_eur, 4400), 1);
    v_offset integer := GREATEST(COALESCE(p_desde, 0), 0);
    v_limit integer := GREATEST(COALESCE(p_hasta, 24) - GREATEST(COALESCE(p_desde, 0), 0) + 1, 1);
    v_kw_incompleto boolean := (
        v_termino LIKE '%incomplet%'
        OR v_termino LIKE '%sin%'
        OR v_termino LIKE '%falt%'
    );
BEGIN
    IF auth.uid() IS NULL OR COALESCE(public.current_user_role(), '') NOT IN ('desarrollador', 'admin', 'operador', 'lector') THEN
        RAISE EXCEPTION 'Acceso denegado: Se requiere una sesión activa autorizada.';
    END IF;

    RETURN QUERY
    WITH base AS (
        SELECT
            dn.id,
            dn.donante_id,
            dn.monto,
            dn.moneda_aporte,
            dn.fecha,
            dn.medio,
            dn.comprobante,
            dn.destinacion,
            dn.nota,
            dn.created_at,
            dn.updated_at,
            d.nombre AS donante_nombre,
            d.documento AS donante_documento,
            d.vinculaciones AS donante_vinculaciones,
            CASE
                WHEN upper(COALESCE(dn.moneda_aporte, 'COP')) = 'USD' THEN COALESCE(dn.monto, 0) * v_usd
                WHEN upper(COALESCE(dn.moneda_aporte, 'COP')) = 'EUR' THEN COALESCE(dn.monto, 0) * v_eur
                ELSE COALESCE(dn.monto, 0)
            END AS monto_cop,
            (
                dn.fecha IS NULL
                OR d.id IS NULL
                OR NULLIF(btrim(COALESCE(d.nombre, '')), '') IS NULL
                OR lower(d.nombre) LIKE '%sin vincular%'
                OR lower(d.nombre) LIKE '%sin registrar%'
                OR NULLIF(btrim(COALESCE(d.documento, '')), '') IS NULL
                OR COALESCE(dn.monto, 0) <= 0
                OR NULLIF(btrim(COALESCE(dn.medio, '')), '') IS NULL
                OR dn.medio = 'No especificado'
                OR NULLIF(btrim(COALESCE(dn.destinacion, '')), '') IS NULL
                OR dn.destinacion = 'No especificada'
                OR NULLIF(btrim(COALESCE(dn.comprobante, '')), '') IS NULL
                OR dn.comprobante IN ('S/N', 'N/A')
            ) AS es_incompleta
        FROM public.donaciones dn
        LEFT JOIN public.donantes d ON d.id = dn.donante_id
    ),
    coincidentes AS (
        SELECT b.*
        FROM base b
        WHERE (
            v_termino = ''
            OR public.normalizar_texto_crm(b.comprobante) LIKE '%' || v_termino || '%'
            OR public.normalizar_texto_crm(b.donante_nombre) LIKE '%' || v_termino || '%'
            OR public.normalizar_texto_crm(b.donante_documento) LIKE '%' || v_termino || '%'
            OR public.normalizar_texto_crm(b.destinacion) LIKE '%' || v_termino || '%'
            OR public.normalizar_texto_crm(b.medio) LIKE '%' || v_termino || '%'
            OR public.normalizar_texto_crm(b.nota) LIKE '%' || v_termino || '%'
            OR lower(COALESCE(b.monto::text, '')) LIKE '%' || v_termino || '%'
            OR public.normalizar_texto_crm(b.moneda_aporte) LIKE '%' || v_termino || '%'
            OR public.normalizar_texto_crm(array_to_string(COALESCE(b.donante_vinculaciones, ARRAY[]::text[]), ' ')) LIKE '%' || v_termino || '%'
            OR (v_kw_incompleto AND b.es_incompleta)
        )
        AND (
            v_dest = ''
            OR (v_dest = 'incompletas' AND b.es_incompleta)
            OR (v_dest <> 'incompletas' AND b.destinacion = v_dest)
        )
        AND (v_medio = '' OR public.normalizar_texto_crm(b.medio) = v_medio)
        AND (v_moneda = '' OR upper(btrim(COALESCE(b.moneda_aporte, 'COP'))) = v_moneda)
        AND (v_mes = '' OR to_char(b.fecha, 'YYYY-MM-DD') LIKE v_mes || '%')
        AND (p_fecha_desde IS NULL OR b.fecha >= p_fecha_desde)
        AND (p_fecha_hasta IS NULL OR b.fecha <= p_fecha_hasta)
        AND (
            v_vinc = ''
            OR (b.donante_id IS NOT NULL AND (
                (v_vinc = 'padrino' AND b.donante_vinculaciones @> ARRAY['Padrino']::text[])
                OR (v_vinc = 'beneficiario' AND b.donante_vinculaciones @> ARRAY['Beneficiario']::text[])
                OR (v_vinc = 'solo_padrino' AND b.donante_vinculaciones @> ARRAY['Padrino']::text[] AND cardinality(b.donante_vinculaciones) = 1)
                OR (v_vinc = 'solo_beneficiario' AND b.donante_vinculaciones @> ARRAY['Beneficiario']::text[] AND cardinality(b.donante_vinculaciones) = 1)
                OR (v_vinc = 'ambos' AND b.donante_vinculaciones @> ARRAY['Padrino', 'Beneficiario']::text[])
                OR (v_vinc = 'sin_clasificacion' AND COALESCE(cardinality(b.donante_vinculaciones), 0) = 0)
            ))
        )
    )
    SELECT
        c.id,
        c.donante_id,
        c.monto,
        c.moneda_aporte,
        c.fecha,
        c.medio,
        c.comprobante,
        c.destinacion,
        c.nota,
        c.created_at,
        c.updated_at,
        c.donante_nombre,
        c.donante_documento,
        c.donante_vinculaciones,
        COUNT(*) OVER () AS total_count
    FROM coincidentes c
    ORDER BY
        CASE WHEN v_orden = 'fecha_asc' THEN c.fecha END ASC NULLS LAST,
        CASE WHEN v_orden = 'fecha_desc' THEN c.fecha END DESC NULLS LAST,
        CASE WHEN v_orden = 'monto_desc' THEN c.monto_cop END DESC NULLS LAST,
        CASE WHEN v_orden = 'monto_asc' THEN c.monto_cop END ASC NULLS LAST,
        CASE WHEN v_orden = 'donante_asc' THEN lower(COALESCE(c.donante_nombre, 'zzz sin vincular')) END ASC,
        CASE WHEN v_orden = 'donante_desc' THEN lower(COALESCE(c.donante_nombre, 'zzz sin vincular')) END DESC,
        c.fecha DESC NULLS LAST,
        c.created_at DESC NULLS LAST,
        c.id ASC
    OFFSET v_offset
    LIMIT v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.buscar_donaciones_paginadas(text, text, text, text, text, text, date, date, text, numeric, numeric, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.buscar_donaciones_paginadas(text, text, text, text, text, text, date, date, text, numeric, numeric, integer, integer) TO authenticated;

-- 6. RPC DE AGREGACIÓN GLOBAL PARA KPIs SIN LÍMITE DE 1000 FILAS
CREATE OR REPLACE FUNCTION public.obtener_resumen_dashboard_crm(
    p_anio integer DEFAULT EXTRACT(YEAR FROM CURRENT_DATE)::integer,
    p_mes integer DEFAULT EXTRACT(MONTH FROM CURRENT_DATE)::integer,
    p_tasa_usd numeric DEFAULT 4000,
    p_tasa_eur numeric DEFAULT 4400
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
    v_usd numeric := GREATEST(COALESCE(p_tasa_usd, 4000), 1);
    v_eur numeric := GREATEST(COALESCE(p_tasa_eur, 4400), 1);
    v_total_cop numeric := 0;
    v_mes_cop numeric := 0;
    v_total_donaciones bigint := 0;
    v_total_donantes bigint := 0;
    v_donantes_activos bigint := 0;
BEGIN
    IF auth.uid() IS NULL OR COALESCE(public.current_user_role(), '') NOT IN ('desarrollador', 'admin', 'operador', 'lector') THEN
        RAISE EXCEPTION 'Acceso denegado: Se requiere una sesión activa autorizada.';
    END IF;

    SELECT
        COALESCE(SUM(
            CASE
                WHEN upper(COALESCE(moneda_aporte, 'COP')) = 'USD' THEN COALESCE(monto, 0) * v_usd
                WHEN upper(COALESCE(moneda_aporte, 'COP')) = 'EUR' THEN COALESCE(monto, 0) * v_eur
                ELSE COALESCE(monto, 0)
            END
        ), 0),
        COALESCE(SUM(
            CASE
                WHEN EXTRACT(YEAR FROM fecha)::integer = p_anio AND EXTRACT(MONTH FROM fecha)::integer = p_mes THEN
                    CASE
                        WHEN upper(COALESCE(moneda_aporte, 'COP')) = 'USD' THEN COALESCE(monto, 0) * v_usd
                        WHEN upper(COALESCE(moneda_aporte, 'COP')) = 'EUR' THEN COALESCE(monto, 0) * v_eur
                        ELSE COALESCE(monto, 0)
                    END
                ELSE 0
            END
        ), 0),
        COUNT(*)
    INTO v_total_cop, v_mes_cop, v_total_donaciones
    FROM public.donaciones;

    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE estado = 'Activo')
    INTO v_total_donantes, v_donantes_activos
    FROM public.donantes;

    RETURN jsonb_build_object(
        'total_cop', v_total_cop,
        'mes_cop', v_mes_cop,
        'total_donaciones', v_total_donaciones,
        'total_donantes', v_total_donantes,
        'donantes_activos', v_donantes_activos
    );
END;
$$;

REVOKE ALL ON FUNCTION public.obtener_resumen_dashboard_crm(integer, integer, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.obtener_resumen_dashboard_crm(integer, integer, numeric, numeric) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
