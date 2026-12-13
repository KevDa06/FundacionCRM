BEGIN;

CREATE FUNCTION public.listar_informe_crm(
    p_tipo text, p_desde date, p_hasta date, p_personal text[], p_ids uuid[],
    p_nombre text, p_tipo_persona text, p_vinculo text, p_estado text, p_periodicidad text,
    p_moneda text, p_destinacion text, p_medio text, p_offset integer, p_limite integer,
    p_filtros jsonb DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = public
AS $$
DECLARE
    resultado jsonb;
    por_aporte boolean := p_tipo IN ('historial', 'destinaciones');
    proximas boolean := COALESCE(p_filtros->>'periodicidad' = 'proximas3dias', false);
    hoy date := COALESCE((p_filtros->>'hoy')::date, (now() AT TIME ZONE 'America/Bogota')::date);
BEGIN
    IF COALESCE(public.current_user_role(), '') NOT IN ('admin', 'desarrollador', 'operador') THEN
        RAISE EXCEPTION 'Permiso de exportación requerido' USING ERRCODE = '42501';
    END IF;
    IF p_tipo NOT IN ('donantes', 'nuevos', 'resumen', 'historial', 'destinaciones', 'seguimiento', 'padrinos', 'actividad') THEN
        RAISE EXCEPTION 'Tipo de informe inválido' USING ERRCODE = '22023';
    END IF;

    IF cardinality(p_ids) > 500 THEN
        RAISE EXCEPTION 'Envía las selecciones en lotes de hasta 500 identificadores' USING ERRCODE = '22023';
    END IF;

    -- Reusar la búsqueda del listado dentro de PostgreSQL. Solo los identificadores
    -- se usan para filtrar y la proyección del informe controla qué campos salen.
    WITH personas_filtradas AS (
        SELECT f.id FROM public.buscar_donantes_paginados(
            p_termino => p_filtros->>'termino', p_vinculacion => p_filtros->>'vinculacion',
            p_tipo => p_filtros->>'tipo', p_estado => p_filtros->>'estado',
            p_periodicidad => CASE WHEN NOT proximas THEN p_filtros->>'periodicidad' END,
            p_orden => '', p_desde => 0, p_hasta => 2147483646
        ) f WHERE p_filtros IS NOT NULL AND NOT por_aporte
    ), aportes_filtrados AS (
        SELECT f.id FROM public.buscar_donaciones_paginadas(
            p_termino => p_filtros->>'termino', p_destinacion => p_filtros->>'destinacion',
            p_vinculacion => p_filtros->>'vinculacion', p_medio => p_filtros->>'medio',
            p_moneda => p_filtros->>'moneda', p_mes => p_filtros->>'mes',
            p_fecha_desde => GREATEST(p_desde, NULLIF(p_filtros->>'fechaDesde', '')::date),
            p_fecha_hasta => LEAST(p_hasta, NULLIF(p_filtros->>'fechaHasta', '')::date),
            p_desde => 0, p_hasta => 2147483646
        ) f WHERE p_filtros IS NOT NULL AND por_aporte
    ), personas AS (
        SELECT d.id, d.nombre, d.tipo, d.estado, d.vinculaciones, d.periodicidad, d.proxima_donacion,
               COALESCE(d.fecha_registro, (d.created_at AT TIME ZONE 'America/Bogota')::date) AS registro,
               CASE WHEN 'documento' = ANY(p_personal) THEN d.documento END AS documento,
               CASE WHEN 'correo' = ANY(p_personal) THEN d.correo END AS correo,
               CASE WHEN 'telefono' = ANY(p_personal) THEN d.telefono END AS telefono
        FROM public.donantes d
        WHERE (p_tipo IN ('historial', 'destinaciones') OR p_ids IS NULL OR d.id = ANY(p_ids))
          AND (p_filtros IS NULL OR por_aporte OR d.id IN (SELECT id FROM personas_filtradas))
          -- El filtro de proximidad parte de las tres fuentes del directorio.
          AND (NOT proximas OR (d.estado = 'Activo' AND (
              d.proxima_donacion BETWEEN hoy AND hoy + 3
              OR EXISTS (SELECT 1 FROM public.recordatorios_donacion r WHERE r.donante_id = d.id
                  AND r.estado_recordatorio <> 'Gestionado' AND r.fecha_recordatorio BETWEEN hoy AND hoy + 3)
              OR EXISTS (
                  WITH RECURSIVE ciclo(fecha, paso, meses) AS (
                      SELECT CASE WHEN a.id IS NULL THEN d.fecha_registro ELSE a.fecha END, 0,
                         CASE lower(btrim(d.periodicidad)) WHEN 'mensual' THEN 1 WHEN 'bimestral' THEN 2
                            WHEN 'trimestral' THEN 3 WHEN 'semestral' THEN 6 WHEN 'anual' THEN 12 END
                      FROM (SELECT 1) inicio LEFT JOIN LATERAL (
                          SELECT a.id, a.fecha FROM public.donaciones a WHERE a.donante_id = d.id
                          ORDER BY a.fecha DESC NULLS LAST LIMIT 1
                      ) a ON true
                      UNION ALL
                      SELECT (fecha + make_interval(months => meses))::date, paso + 1, meses
                      FROM ciclo WHERE meses IS NOT NULL AND (paso = 0 OR fecha < hoy) AND paso < 25
                  )
                  SELECT 1 FROM ciclo WHERE paso > 0 AND fecha BETWEEN hoy AND hoy + 3
              )
          )))
          AND (p_tipo_persona = '' OR p_tipo_persona = d.tipo)
          AND (p_estado = '' OR p_estado = d.estado)
          AND (p_vinculo = '' OR p_vinculo = ANY(d.vinculaciones))
          AND (p_periodicidad = '' OR p_periodicidad = d.periodicidad)
          AND (p_tipo <> 'padrinos' OR 'Padrino' = ANY(d.vinculaciones))
          AND strpos(public.normalizar_texto_crm(d.nombre), public.normalizar_texto_crm(p_nombre)) > 0
    ), personas_pagina AS (
        SELECT id FROM personas
        WHERE p_tipo IN ('resumen', 'seguimiento', 'padrinos', 'actividad')
        ORDER BY nombre, id OFFSET GREATEST(p_offset, 0) LIMIT LEAST(GREATEST(p_limite, 1), 500)
    ), aportes AS (
        SELECT a.id, a.donante_id, a.fecha, a.monto, a.moneda_aporte, a.destinacion, a.medio,
               CASE WHEN 'comprobante' = ANY(p_personal) THEN a.comprobante END AS comprobante,
               CASE WHEN 'nota' = ANY(p_personal) THEN a.nota END AS nota, d.nombre
        FROM public.donaciones a JOIN personas d ON d.id = a.donante_id
        WHERE p_tipo NOT IN ('donantes', 'nuevos')
          AND (p_tipo IN ('historial', 'destinaciones') OR a.donante_id IN (SELECT id FROM personas_pagina))
          AND (NOT por_aporte OR p_ids IS NULL OR a.id = ANY(p_ids))
          AND (p_filtros IS NULL OR NOT por_aporte OR a.id IN (SELECT id FROM aportes_filtrados))
          AND (p_desde IS NULL OR a.fecha >= p_desde)
          AND (p_hasta IS NULL OR a.fecha <= p_hasta)
          AND (p_moneda = '' OR p_moneda = a.moneda_aporte)
          AND (p_destinacion = '' OR p_destinacion = a.destinacion)
          AND (p_medio = '' OR p_medio = a.medio)
    ), agrupados AS (
        SELECT donante_id, moneda_aporte, count(*) AS cantidad, sum(monto) AS total,
            min(fecha) AS primera, max(fecha) AS ultima
        FROM aportes
        WHERE p_tipo IN ('resumen', 'seguimiento', 'padrinos', 'actividad') GROUP BY 1, 2
    ), totales_persona AS (
        SELECT donante_id, sum(cantidad) AS cantidad, min(primera) AS primera, max(ultima) AS ultima,
            jsonb_object_agg(moneda_aporte, total) AS totales
        FROM agrupados GROUP BY 1
    ), filas AS (
        SELECT d.id::text AS clave, d.nombre AS etiqueta,
               to_jsonb(d) || jsonb_build_object('cantidad', COALESCE(a.cantidad, 0), 'primera', a.primera,
                   'ultima', a.ultima, 'totales', COALESCE(a.totales, '{}'::jsonb),
                   'proxima_donacion', CASE WHEN p_tipo = 'seguimiento' AND d.id IN (SELECT id FROM personas_pagina)
                       THEN COALESCE((SELECT min(r.fecha_recordatorio) FROM public.recordatorios_donacion r
                           WHERE r.donante_id = d.id AND r.estado_recordatorio = 'Pendiente'), d.proxima_donacion)
                       ELSE d.proxima_donacion END) AS fila
        FROM personas d LEFT JOIN totales_persona a ON a.donante_id = d.id
        WHERE p_tipo NOT IN ('historial', 'destinaciones')
          AND (p_tipo NOT IN ('donantes', 'nuevos') OR
              ((p_desde IS NULL OR d.registro >= p_desde) AND (p_hasta IS NULL OR d.registro <= p_hasta)))
        UNION ALL
        SELECT a.id::text, COALESCE(a.fecha::text, ''), to_jsonb(a)
        FROM aportes a WHERE p_tipo = 'historial'
        UNION ALL
        SELECT a.moneda_aporte, COALESCE(NULLIF(a.destinacion, ''), 'Sin destinación'),
            jsonb_build_object('destinacion', COALESCE(NULLIF(a.destinacion, ''), 'Sin destinación'),
                'moneda_aporte', a.moneda_aporte, 'cantidad', count(*), 'monto', sum(a.monto),
                'monto_decimal', CASE WHEN p_ids IS NOT NULL THEN sum(a.monto)::text END)
        FROM aportes a WHERE p_tipo = 'destinaciones' GROUP BY 1, 2
    ), pagina AS (
        SELECT * FROM filas ORDER BY etiqueta, clave
        OFFSET GREATEST(p_offset, 0) LIMIT LEAST(GREATEST(p_limite, 1), 500)
    )
    SELECT jsonb_build_object('total', (SELECT count(*) FROM filas), 'filas', COALESCE(
        (SELECT jsonb_agg(fila ORDER BY etiqueta, clave) FROM pagina), '[]'::jsonb)) INTO resultado;
    RETURN resultado;
END;
$$;
REVOKE ALL ON FUNCTION public.listar_informe_crm(text, date, date, text[], uuid[], text, text, text, text, text, text, text, text, integer, integer, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.listar_informe_crm(text, date, date, text[], uuid[], text, text, text, text, text, text, text, text, integer, integer, jsonb) TO authenticated;

CREATE FUNCTION public.registrar_exportacion_crm(p_formato text, p_cantidad integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
    IF COALESCE(public.current_user_role(), '') NOT IN ('admin', 'desarrollador', 'operador') THEN
        RAISE EXCEPTION 'Permiso de exportación requerido' USING ERRCODE = '42501';
    END IF;
    IF p_formato IS NULL OR p_formato NOT IN ('csv', 'xlsx') OR p_cantidad IS NULL OR p_cantidad < 1 THEN
        RAISE EXCEPTION 'Metadatos de descarga inválidos' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.auditoria_operaciones (tabla, operacion, registro_id, usuario_id, datos_nuevos)
    VALUES ('informes', 'INSERT', gen_random_uuid()::text, auth.uid(),
            jsonb_build_object('formato', p_formato, 'registros', p_cantidad));
END;
$$;
REVOKE ALL ON FUNCTION public.registrar_exportacion_crm(text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_exportacion_crm(text, integer) TO authenticated;
CREATE FUNCTION public.guardar_donaciones_asistente(p_filas jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public
AS $$
DECLARE
    destino text;
    nuevas integer;
BEGIN
    IF COALESCE(public.current_user_role(), '') NOT IN ('admin', 'desarrollador', 'operador') THEN
        RAISE EXCEPTION 'Permiso de importación requerido' USING ERRCODE = '42501';
    END IF;
    IF jsonb_typeof(p_filas) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Filas inválidas' USING ERRCODE = '22023';
    END IF;
    IF jsonb_array_length(p_filas) NOT BETWEEN 1 AND 80 THEN
        RAISE EXCEPTION 'Tamaño de lote inválido' USING ERRCODE = '22023';
    END IF;

    -- Verificar el catálogo y proteger las referencias durante esta escritura.
    FOR destino IN SELECT DISTINCT f.destinacion
        FROM jsonb_to_recordset(p_filas) AS f(destinacion text)
        WHERE NULLIF(f.destinacion, '') IS NOT NULL ORDER BY 1
    LOOP
        PERFORM 1 FROM public.destinaciones d WHERE d.nombre = destino FOR SHARE;
        IF NOT FOUND THEN
            RAISE EXCEPTION 'Destinación inexistente' USING ERRCODE = '23503';
        END IF;
    END LOOP;

    INSERT INTO public.donaciones (id, donante_id, fecha, monto, moneda_aporte, medio, comprobante, destinacion, nota)
    SELECT f.id, f.donante_id, f.fecha, f.monto, f.moneda_aporte, f.medio, f.comprobante, f.destinacion, f.nota
    FROM jsonb_to_recordset(p_filas) AS f(id uuid, donante_id uuid, fecha date, monto numeric,
        moneda_aporte text, medio text, comprobante text, destinacion text, nota text)
    ON CONFLICT (id) DO NOTHING;
    GET DIAGNOSTICS nuevas = ROW_COUNT;
    RETURN nuevas;
END;
$$;
REVOKE ALL ON FUNCTION public.guardar_donaciones_asistente(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guardar_donaciones_asistente(jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
