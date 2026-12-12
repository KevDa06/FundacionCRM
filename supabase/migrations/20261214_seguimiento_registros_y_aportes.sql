BEGIN;

ALTER TABLE public.donantes ALTER COLUMN fecha_registro SET DEFAULT ((now() AT TIME ZONE 'America/Bogota')::date);

CREATE INDEX IF NOT EXISTS idx_donantes_registro_id
    ON public.donantes ((COALESCE(fecha_registro, (created_at AT TIME ZONE 'America/Bogota')::date)), id);
CREATE INDEX IF NOT EXISTS idx_donaciones_donante_fecha_id
    ON public.donaciones (donante_id, fecha DESC, id DESC);

CREATE FUNCTION public.resumen_nuevos_donantes(
    p_desde date, p_hasta date, p_anterior_desde date, p_anterior_hasta date,
    p_serie_desde date, p_serie_hasta date, p_actual_corte date, p_anterior_corte date
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $$
    WITH registros AS (
        SELECT id, COALESCE(fecha_registro, (created_at AT TIME ZONE 'America/Bogota')::date) AS fecha
        FROM public.donantes
        WHERE COALESCE(fecha_registro, (created_at AT TIME ZONE 'America/Bogota')::date)
            BETWEEN LEAST(p_desde, p_anterior_desde, p_serie_desde) AND GREATEST(p_hasta, p_anterior_hasta, p_serie_hasta)
    ), serie AS (
        SELECT date_trunc('month', fecha::timestamp)::date AS mes, count(*) AS cantidad
        FROM registros WHERE fecha BETWEEN p_serie_desde AND p_serie_hasta GROUP BY 1
    )
    SELECT jsonb_build_object(
        'actual', count(*) FILTER (WHERE fecha BETWEEN p_desde AND p_hasta),
        'anterior', count(*) FILTER (WHERE fecha BETWEEN p_anterior_desde AND p_anterior_hasta),
        'actual_comparable', count(*) FILTER (WHERE fecha BETWEEN p_desde AND p_actual_corte),
        'anterior_comparable', count(*) FILTER (WHERE fecha BETWEEN p_anterior_desde AND p_anterior_corte),
        'con_aportes', count(*) FILTER (WHERE fecha BETWEEN p_desde AND p_hasta AND EXISTS (
            SELECT 1 FROM public.donaciones a WHERE a.donante_id = registros.id
        )),
        'serie', COALESCE((SELECT jsonb_object_agg(mes, cantidad) FROM serie), '{}'::jsonb)
    )
    FROM registros
    WHERE public.current_user_role() IN ('desarrollador', 'admin', 'operador', 'lector');
$$;

CREATE FUNCTION public.listar_nuevos_donantes(
    p_desde date, p_hasta date, p_busqueda text, p_aportes text, p_tipo text, p_estado text,
    p_vinculo text, p_periodicidad text, p_orden text, p_offset integer, p_limite integer
) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $$
    WITH registros AS (
        SELECT d.id, d.nombre, d.tipo, d.vinculaciones, d.periodicidad, d.estado,
               COALESCE(d.fecha_registro, (d.created_at AT TIME ZONE 'America/Bogota')::date) AS fecha_registro
        FROM public.donantes d
        WHERE public.current_user_role() IN ('desarrollador', 'admin', 'operador', 'lector')
          AND COALESCE(d.fecha_registro, (d.created_at AT TIME ZONE 'America/Bogota')::date) BETWEEN p_desde AND p_hasta
          AND (p_tipo = '' OR d.tipo = p_tipo) AND (p_estado = '' OR d.estado = p_estado)
          AND (p_vinculo = '' OR p_vinculo = ANY(d.vinculaciones))
          AND (p_periodicidad = '' OR d.periodicidad = p_periodicidad)
          AND strpos(public.normalizar_texto_crm(COALESCE(d.nombre, '')), public.normalizar_texto_crm(p_busqueda)) > 0
          AND CASE p_aportes
                WHEN 'con' THEN EXISTS (SELECT 1 FROM public.donaciones a WHERE a.donante_id = d.id)
                WHEN 'sin' THEN NOT EXISTS (SELECT 1 FROM public.donaciones a WHERE a.donante_id = d.id)
                ELSE true END
    ), pagina AS (
        SELECT * FROM registros
        ORDER BY CASE WHEN p_orden = 'nombre' THEN nombre END,
                 CASE WHEN p_orden = 'antiguos' THEN fecha_registro END,
                 fecha_registro DESC, id DESC
        OFFSET GREATEST(p_offset, 0) LIMIT LEAST(GREATEST(p_limite, 1), 500)
    ), detalles AS (
        SELECT p.*, a.cantidad, a.primera, a.ultima, a.totales
        FROM pagina p
        CROSS JOIN LATERAL (
            SELECT COALESCE(sum(cantidad), 0) AS cantidad, min(primera) AS primera, max(ultima) AS ultima,
                   COALESCE(jsonb_object_agg(moneda, monto), '{}'::jsonb) AS totales
            FROM (
                SELECT moneda_aporte AS moneda, count(*) AS cantidad, min(fecha) AS primera,
                       max(fecha) AS ultima, sum(monto) AS monto
                FROM public.donaciones WHERE donante_id = p.id GROUP BY moneda_aporte
            ) por_moneda
        ) a
    )
    SELECT jsonb_build_object('total', (SELECT count(*) FROM registros), 'filas', COALESCE(
        (SELECT jsonb_agg(to_jsonb(detalles) ORDER BY CASE WHEN p_orden = 'nombre' THEN nombre END,
            CASE WHEN p_orden = 'antiguos' THEN fecha_registro END, fecha_registro DESC, id DESC) FROM detalles),
        '[]'::jsonb));
$$;

CREATE FUNCTION public.resumen_aportes_persona(p_id uuid, p_mes date, p_anio date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $$
    SELECT jsonb_build_object(
        'cantidad', COALESCE(sum(cantidad), 0), 'ultima', max(ultima),
        'totales', COALESCE(jsonb_object_agg(moneda, total), '{}'::jsonb),
        'mes', COALESCE(jsonb_object_agg(moneda, mes), '{}'::jsonb),
        'anio', COALESCE(jsonb_object_agg(moneda, anio), '{}'::jsonb)
    )
    FROM (
        SELECT moneda_aporte AS moneda, count(*) AS cantidad, max(fecha) AS ultima, sum(monto) AS total,
            COALESCE(sum(monto) FILTER (WHERE fecha >= p_mes AND fecha < p_mes + interval '1 month'), 0) AS mes,
            COALESCE(sum(monto) FILTER (WHERE fecha >= p_anio AND fecha < p_anio + interval '1 year'), 0) AS anio
        FROM public.donaciones WHERE donante_id = p_id
            AND public.current_user_role() IN ('desarrollador', 'admin', 'operador', 'lector')
        GROUP BY moneda_aporte
    ) aportes;
$$;

REVOKE ALL ON FUNCTION public.resumen_nuevos_donantes(date, date, date, date, date, date, date, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.listar_nuevos_donantes(date, date, text, text, text, text, text, text, text, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.resumen_aportes_persona(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resumen_nuevos_donantes(date, date, date, date, date, date, date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.listar_nuevos_donantes(date, date, text, text, text, text, text, text, text, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resumen_aportes_persona(uuid, date, date) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
