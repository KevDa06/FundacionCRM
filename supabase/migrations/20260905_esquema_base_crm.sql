-- ==============================================================================
-- MIGRACIÓN BASE INICIAL: ESQUEMA CORE DEL CRM DE DONANTES Y DONACIONES
-- Archivo: supabase/migrations/20260905_esquema_base_crm.sql
-- Garantiza la creación limpia de todas las tablas base en una BD vacía.
-- ==============================================================================

BEGIN;

-- 1. EXTENSIONES REQUERIDAS
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- 2. FUNCIÓN AUXILIAR PARA ACTUALIZAR updated_at AUTOMÁTICAMENTE
CREATE OR REPLACE FUNCTION public.actualizar_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

-- 3. TABLA: public.donantes
CREATE TABLE IF NOT EXISTS public.donantes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre TEXT,
    documento TEXT,
    tipo TEXT NOT NULL DEFAULT 'Natural',
    fecha_nac DATE DEFAULT NULL,
    telefono TEXT,
    correo TEXT,
    periodicidad TEXT NOT NULL DEFAULT 'Ocasional',
    estado TEXT NOT NULL DEFAULT 'Activo',
    fecha_registro DATE DEFAULT CURRENT_DATE,
    nota TEXT,
    monto_habitual NUMERIC DEFAULT NULL,
    proxima_donacion DATE DEFAULT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Índice de unicidad parcial para documentos reales (permite múltiples NULL/vacíos)
CREATE UNIQUE INDEX IF NOT EXISTS idx_donantes_documento_unique
    ON public.donantes (LOWER(TRIM(documento)))
    WHERE documento IS NOT NULL AND TRIM(documento) <> '';

DROP TRIGGER IF EXISTS trg_donantes_updated_at ON public.donantes;
CREATE TRIGGER trg_donantes_updated_at
    BEFORE UPDATE ON public.donantes
    FOR EACH ROW EXECUTE FUNCTION public.actualizar_updated_at();

ALTER TABLE public.donantes ENABLE ROW LEVEL SECURITY;

-- 4. TABLA: public.donaciones
CREATE TABLE IF NOT EXISTS public.donaciones (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    donante_id UUID NOT NULL REFERENCES public.donantes(id) ON DELETE CASCADE,
    monto NUMERIC NOT NULL,
    moneda_aporte TEXT NOT NULL DEFAULT 'COP',
    fecha DATE DEFAULT CURRENT_DATE,
    medio TEXT,
    comprobante TEXT,
    destinacion TEXT,
    nota TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_donaciones_donante_id
    ON public.donaciones (donante_id);

CREATE INDEX IF NOT EXISTS idx_donaciones_fecha
    ON public.donaciones (fecha DESC);

DROP TRIGGER IF EXISTS trg_donaciones_updated_at ON public.donaciones;
CREATE TRIGGER trg_donaciones_updated_at
    BEFORE UPDATE ON public.donaciones
    FOR EACH ROW EXECUTE FUNCTION public.actualizar_updated_at();

ALTER TABLE public.donaciones ENABLE ROW LEVEL SECURITY;

-- 5. TABLA: public.recordatorios_donacion
CREATE TABLE IF NOT EXISTS public.recordatorios_donacion (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    donante_id UUID NOT NULL REFERENCES public.donantes(id) ON DELETE CASCADE,
    fecha_recordatorio DATE NOT NULL,
    estado_recordatorio TEXT NOT NULL DEFAULT 'Pendiente'
        CHECK (estado_recordatorio IN ('Pendiente', 'Mensaje enviado', 'Gestionado')),
    monto_recordatorio NUMERIC,
    nota_recordatorio TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recordatorios_donante_id
    ON public.recordatorios_donacion (donante_id);

CREATE INDEX IF NOT EXISTS idx_recordatorios_fecha
    ON public.recordatorios_donacion (fecha_recordatorio ASC);

DROP TRIGGER IF EXISTS trg_recordatorios_updated_at ON public.recordatorios_donacion;
CREATE TRIGGER trg_recordatorios_updated_at
    BEFORE UPDATE ON public.recordatorios_donacion
    FOR EACH ROW EXECUTE FUNCTION public.actualizar_updated_at();

ALTER TABLE public.recordatorios_donacion ENABLE ROW LEVEL SECURITY;

COMMIT;
