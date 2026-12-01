-- =============================================================================
-- FundaciónCRM - Migración 5: Clasificación multi-rol de personas (vinculaciones)
-- e índices para filtros y ordenamiento eficientes
-- Fecha: 2026-12-01
-- =============================================================================
-- Idempotente y compatible con registros heredados sin duplicar personas.
-- Un registro en public.donantes puede tener:
--   - ARRAY[]::TEXT[]                       -> Sin clasificación (legado / importado)
--   - ARRAY['Padrino']::TEXT[]              -> Padrino
--   - ARRAY['Beneficiario']::TEXT[]         -> Beneficiario
--   - ARRAY['Padrino','Beneficiario']::TEXT[] -> Ambos roles simultáneamente
-- =============================================================================

BEGIN;

-- 1. Columna multi-rol sin duplicar personas + retrocompatibilidad con []
ALTER TABLE public.donantes
    ADD COLUMN IF NOT EXISTS vinculaciones TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

UPDATE public.donantes
SET vinculaciones = ARRAY[]::TEXT[]
WHERE vinculaciones IS NULL;

-- 2. Función normalizadora determinista (elimina duplicados, variantes y ordena canónicamente)
CREATE OR REPLACE FUNCTION public.normalizar_vinculaciones_persona(p_roles TEXT[])
RETURNS TEXT[]
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
    v_item TEXT;
    v_clean TEXT;
    v_has_padrino BOOLEAN := FALSE;
    v_has_beneficiario BOOLEAN := FALSE;
    v_res TEXT[] := ARRAY[]::TEXT[];
BEGIN
    IF p_roles IS NULL OR array_length(p_roles, 1) IS NULL THEN
        RETURN ARRAY[]::TEXT[];
    END IF;

    FOREACH v_item IN ARRAY p_roles LOOP
        v_clean := lower(trim(coalesce(v_item, '')));
        IF v_clean = '' THEN
            CONTINUE;
        END IF;

        IF v_clean IN ('ambos', 'ambas', 'dual', 'padrino_beneficiario', 'padrino y beneficiario') THEN
            v_has_padrino := TRUE;
            v_has_beneficiario := TRUE;
        ELSIF v_clean LIKE '%padrin%' THEN
            v_has_padrino := TRUE;
        ELSIF v_clean LIKE '%beneficiari%' THEN
            v_has_beneficiario := TRUE;
        ELSE
            RAISE EXCEPTION 'Valor de vinculación no permitido: %. Valores válidos: Padrino, Beneficiario.', v_item
                USING ERRCODE = '22023';
        END IF;
    END LOOP;

    IF v_has_padrino THEN
        v_res := array_append(v_res, 'Padrino');
    END IF;
    IF v_has_beneficiario THEN
        v_res := array_append(v_res, 'Beneficiario');
    END IF;

    RETURN v_res;
END;
$$;

-- Normalizar filas existentes antes de aplicar restricción CHECK
UPDATE public.donantes
SET vinculaciones = public.normalizar_vinculaciones_persona(vinculaciones);

CREATE OR REPLACE FUNCTION public.trg_fn_normalizar_vinculaciones_donante()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    NEW.vinculaciones := public.normalizar_vinculaciones_persona(NEW.vinculaciones);
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_normalizar_vinculaciones_donante ON public.donantes;
CREATE TRIGGER trg_normalizar_vinculaciones_donante
    BEFORE INSERT OR UPDATE OF vinculaciones ON public.donantes
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_fn_normalizar_vinculaciones_donante();

ALTER TABLE public.donantes
    DROP CONSTRAINT IF EXISTS chk_donantes_vinculaciones_validas;

ALTER TABLE public.donantes
    ADD CONSTRAINT chk_donantes_vinculaciones_validas
    CHECK (vinculaciones <@ ARRAY['Padrino', 'Beneficiario']::TEXT[]);

-- 3. Índices para acelerar filtros y ordenamientos en Donantes y Donaciones
CREATE INDEX IF NOT EXISTS idx_donantes_vinculaciones
    ON public.donantes USING GIN (vinculaciones);

CREATE INDEX IF NOT EXISTS idx_donantes_created_at_desc
    ON public.donantes (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_donantes_updated_at_desc
    ON public.donantes (updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_donantes_estado_tipo
    ON public.donantes (estado, tipo);

CREATE INDEX IF NOT EXISTS idx_donaciones_fecha_desc
    ON public.donaciones (fecha DESC);

CREATE INDEX IF NOT EXISTS idx_donaciones_destinacion
    ON public.donaciones (destinacion);

CREATE INDEX IF NOT EXISTS idx_donaciones_donante_fecha
    ON public.donaciones (donante_id, fecha DESC);

-- 4. Refuerzo RLS y permisos (defensa en profundidad)
ALTER TABLE public.donantes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.donaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.recordatorios_donacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auditoria_operaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.destinaciones ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.donantes FROM anon;
REVOKE ALL ON public.donaciones FROM anon;
REVOKE ALL ON public.recordatorios_donacion FROM anon;
REVOKE ALL ON public.profiles FROM anon;
REVOKE ALL ON public.auditoria_operaciones FROM anon;
REVOKE ALL ON public.destinaciones FROM anon;

NOTIFY pgrst, 'reload schema';

COMMIT;
