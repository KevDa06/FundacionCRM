import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATIONS_DIR = path.resolve(process.cwd(), 'supabase/migrations');

function loadMigrations() {
    const files = fs
        .readdirSync(MIGRATIONS_DIR)
        .filter((f) => f.endsWith('.sql'))
        .sort();

    return files.map((file) => ({
        file,
        sql: fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8')
    }));
}

describe('Integridad y orden de migraciones Supabase consolidadas (supabase/migrations)', () => {
    const migrations = loadMigrations();

    it('debe tener exactamente las 12 migraciones en orden cronológico estricto', () => {
        assert.deepEqual(
            migrations.map((m) => m.file),
            [
                '20260905_esquema_base_crm.sql',
                '20260906_seguridad_rbac_auditoria_y_usuarios.sql',
                '20260907_funciones_rpc_crm.sql',
                '20260908_endurecimiento_auth_rls_y_constraints.sql',
                '20261201_vinculaciones_personas_y_filtros.sql',
                '20261210_auditoria_integridad_auth_y_hardening.sql',
                '20261211_estabilizacion_rls_paginacion_y_metricas.sql',
                '20261212_sesiones_y_jerarquia.sql',
                '20261213_credenciales_administradas.sql',
                '20261214_seguimiento_registros_y_aportes.sql',
                '20261215_informes_crm.sql',
                '20261216_actualizar_consulta_informes.sql'
            ]
        );
    });

    it('debe tener delimitadores $$ balanceados y bloques BEGIN/COMMIT balanceados en cada archivo', () => {
        for (const { file, sql } of migrations) {
            const dollarCount = (sql.match(/\$\$/g) || []).length;
            assert.equal(dollarCount % 2, 0, `${file} tiene delimitadores $$ desbalanceados`);

            const begins = (sql.match(/^\s*BEGIN\s*;/gim) || []).length;
            const commits = (sql.match(/^\s*COMMIT\s*;/gim) || []).length;
            assert.equal(begins, commits, `${file} tiene BEGIN;/COMMIT; desbalanceados`);
        }
    });

    it('debe crear las tablas base donantes, donaciones y recordatorios_donacion con todas sus columnas en la migración 1', () => {
        const baseSql = migrations[0].sql;
        assert.match(baseSql, /CREATE TABLE IF NOT EXISTS public\.donantes\b/i);
        assert.match(baseSql, /CREATE TABLE IF NOT EXISTS public\.donaciones\b/i);
        assert.match(baseSql, /CREATE TABLE IF NOT EXISTS public\.recordatorios_donacion\b/i);
        assert.match(baseSql, /ALTER TABLE public\.donantes ENABLE ROW LEVEL SECURITY/i);
        assert.match(baseSql, /ALTER TABLE public\.donaciones ENABLE ROW LEVEL SECURITY/i);
        assert.match(baseSql, /ALTER TABLE public\.recordatorios_donacion ENABLE ROW LEVEL SECURITY/i);

        for (const col of [
            'id', 'nombre', 'documento', 'tipo', 'fecha_nac', 'telefono', 'correo',
            'periodicidad', 'estado', 'fecha_registro', 'nota', 'monto_habitual',
            'proxima_donacion', 'created_at', 'updated_at'
        ]) {
            assert.match(baseSql, new RegExp(`\\b${col}\\b`, 'i'), `Falta columna ${col} en donantes`);
        }

        for (const col of [
            'id', 'donante_id', 'monto', 'moneda_aporte', 'fecha',
            'medio', 'comprobante', 'destinacion', 'nota', 'created_at', 'updated_at'
        ]) {
            assert.match(baseSql, new RegExp(`\\b${col}\\b`, 'i'), `Falta columna ${col} en donaciones`);
        }

        for (const col of [
            'id', 'donante_id', 'fecha_recordatorio', 'estado_recordatorio',
            'monto_recordatorio', 'nota_recordatorio', 'created_at', 'updated_at'
        ]) {
            assert.match(baseSql, new RegExp(`\\b${col}\\b`, 'i'), `Falta columna ${col} en recordatorios_donacion`);
        }
    });

    it('debe definir RBAC, auditoría, destinaciones, ocultamiento de desarrollador y RLS completo en la migración 2', () => {
        const rbacSql = migrations[1].sql;

        assert.match(rbacSql, /CREATE TABLE IF NOT EXISTS public\.profiles\b/i);
        assert.match(rbacSql, /CREATE TABLE IF NOT EXISTS public\.auditoria_operaciones\b/i);
        assert.match(rbacSql, /CREATE TABLE IF NOT EXISTS public\.destinaciones\b/i);
        assert.match(rbacSql, /CHECK\s*\(\s*rol\s+IN\s*\('desarrollador',\s*'admin',\s*'operador',\s*'lector'\)\s*\)/i);

        const isAdminMatch = rbacSql.match(/CREATE OR REPLACE FUNCTION public\.is_admin\(\)[\s\S]*?\$\$;/i);
        assert.ok(isAdminMatch);
        assert.equal(/user_metadata/i.test(isAdminMatch[0]), false, 'is_admin() no debe confiar en user_metadata');

        assert.match(rbacSql, /CREATE OR REPLACE VIEW public\.usuarios[\s\S]*?security_invoker\s*=\s*true/i);
        assert.match(rbacSql, /1013459819@auth\.fundacion\.local/i);
        assert.match(rbacSql, /admin@fundacion\.local/i);

        for (const policy of [
            'profiles_select_authenticated',
            'profiles_insert_admin_only',
            'profiles_update_admin_hierarchy',
            'profiles_delete_admin_hierarchy',
            'auditoria_select_admin_only',
            'donantes_select_authenticated',
            'donaciones_select_authenticated',
            'recordatorios_select_authenticated',
            'recordatorios_insert_admin_operador',
            'recordatorios_update_admin_operador',
            'recordatorios_delete_admin_operador'
        ]) {
            assert.match(rbacSql, new RegExp(`"${policy}"`, 'i'), `Falta política RLS ${policy}`);
        }
    });

    it('debe definir todos los RPCs endurecidos, protección de jerarquía y recarga de schema en la migración 3', () => {
        const rpcSql = migrations[2].sql;

        const loginInfo = rpcSql.match(/CREATE OR REPLACE FUNCTION public\.obtener_login_info[\s\S]*?\$\$;/i);
        assert.ok(loginInfo);
        assert.match(loginInfo[0], /v_clean\s*<>\s*''/i);
        assert.doesNotMatch(loginInfo[0], /'rol',\s*v_rol/i);

        const crearUsr = rpcSql.match(/CREATE OR REPLACE FUNCTION public\.admin_crear_usuario[\s\S]*?\$\$;/i);
        assert.ok(crearUsr);
        assert.match(crearUsr[0], /'1013459819'/i);

        for (const fn of ['admin_cambiar_rol', 'admin_cambiar_estado', 'admin_cambiar_password']) {
            const fnMatch = rpcSql.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${fn}[\\s\\S]*?\\$\\$;`, 'i'));
            assert.ok(fnMatch, `Falta función ${fn}`);
            assert.match(fnMatch[0], /public\.puede_modificar_perfil_admin\(p_user_id\)/i, `${fn} debe validar jerarquía`);
        }

        const impBatch = rpcSql.match(/CREATE OR REPLACE FUNCTION public\.importar_donaciones_batch[\s\S]*?\$\$;/i);
        assert.ok(impBatch);
        assert.match(impBatch[0], /public\.current_user_role\(\)/i);
        assert.match(impBatch[0], /'desarrollador',\s*'admin',\s*'operador'/i);

        assert.match(rpcSql, /NOTIFY pgrst,\s*'reload schema';/i);
    });

    it('debe activar RLS en todas las tablas, revocar anon, exigir políticas granulares y constraints CHECK/NOT NULL en la migración 4', () => {
        const hardSql = migrations[3].sql;

        for (const tabla of [
            'donantes',
            'donaciones',
            'recordatorios_donacion',
            'profiles',
            'auditoria_operaciones',
            'destinaciones'
        ]) {
            assert.match(hardSql, new RegExp(`ALTER TABLE public\\.${tabla} ENABLE ROW LEVEL SECURITY`, 'i'), `Falta ENABLE RLS en ${tabla}`);
            assert.match(hardSql, new RegExp(`REVOKE ALL ON public\\.${tabla} FROM anon`, 'i'), `Falta REVOKE anon en ${tabla}`);
        }

        assert.match(hardSql, /REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon/i);
        assert.match(hardSql, /REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon/i);
        assert.match(hardSql, /REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon/i);
        assert.match(hardSql, /REVOKE EXECUTE ON FUNCTION public\.obtener_login_info\(text\) FROM PUBLIC,\s*anon/i);

        const isAdminMatch = hardSql.match(/CREATE OR REPLACE FUNCTION public\.is_admin\(\)[\s\S]*?\$\$;/i);
        assert.ok(isAdminMatch);
        assert.equal(/app_metadata/i.test(isAdminMatch[0]), false, 'is_admin() endurecida debe consultar únicamente profiles activo');

        for (const policy of [
            'profiles_select_authenticated',
            'profiles_insert_admin_only',
            'profiles_update_admin_hierarchy',
            'profiles_delete_admin_hierarchy',
            'auditoria_select_admin_only',
            'donantes_select_authenticated',
            'donantes_insert_admin_operador',
            'donantes_update_admin_operador',
            'donantes_delete_admin_operador',
            'donaciones_select_authenticated',
            'donaciones_insert_admin_operador',
            'donaciones_update_admin_operador',
            'donaciones_delete_admin_operador',
            'recordatorios_select_authenticated',
            'recordatorios_insert_admin_operador',
            'recordatorios_update_admin_operador',
            'recordatorios_delete_admin_operador',
            'destinaciones_select_authenticated',
            'destinaciones_insert_admin_operador',
            'destinaciones_update_admin_operador',
            'destinaciones_delete_admin_operador'
        ]) {
            assert.match(hardSql, new RegExp(`"${policy}"`, 'i'), `Falta política granular ${policy}`);
        }

        assert.match(hardSql, /CHECK\s*\(\s*monto\s*>\s*0\s*\)/i);
        assert.match(hardSql, /CHECK\s*\(\s*moneda_aporte\s+IN\s*\('COP',\s*'USD',\s*'EUR'\)\s*\)/i);
        assert.match(hardSql, /ALTER COLUMN nombre SET NOT NULL/i);
        assert.match(hardSql, /ALTER COLUMN documento SET NOT NULL/i);
        assert.match(hardSql, /ALTER COLUMN email SET NOT NULL/i);
        assert.match(hardSql, /ALTER COLUMN fecha SET NOT NULL/i);

        const crearUsr = hardSql.match(/CREATE OR REPLACE FUNCTION public\.admin_crear_usuario[\s\S]*?\$\$;/i);
        assert.ok(crearUsr);
        assert.match(crearUsr[0], /Ya existe una cuenta de autenticación registrada/i);
    });

    it('debe agregar vinculaciones multi-rol, normalización automática, CHECK, índices GIN/ordenamiento y refuerzo RLS en la migración 5', () => {
        const vincSql = migrations[4].sql;
        assert.match(vincSql, /ADD COLUMN IF NOT EXISTS vinculaciones TEXT\[\] NOT NULL DEFAULT ARRAY\[\]::TEXT\[\]/i);
        assert.match(vincSql, /CREATE OR REPLACE FUNCTION public\.normalizar_vinculaciones_persona/i);
        assert.match(vincSql, /CREATE TRIGGER trg_normalizar_vinculaciones_donante/i);
        assert.match(vincSql, /ADD CONSTRAINT chk_donantes_vinculaciones_validas/i);
        assert.match(vincSql, /USING GIN \(vinculaciones\)/i);
        assert.match(vincSql, /CREATE INDEX IF NOT EXISTS idx_donantes_created_at_desc/i);
        assert.match(vincSql, /CREATE INDEX IF NOT EXISTS idx_donaciones_donante_fecha/i);
        assert.match(vincSql, /NOTIFY pgrst,\s*'reload schema';/i);
    });

    it('debe eliminar documentos personales hardcodeados, preservar contraseñas sin trim, endurecer batch/destinaciones e indexar rendimiento en la migración 6', () => {
        const mig6Sql = migrations[5].sql;
        assert.equal(mig6Sql.includes('1013459819'), false, 'La migración 6 no debe contener documentos personales hardcodeados');
        assert.equal(/trim\(COALESCE\(p_password/i.test(mig6Sql), false, 'admin_crear_usuario no debe aplicar trim() a p_password');
        assert.equal(/trim\(COALESCE\(p_nueva_password/i.test(mig6Sql), false, 'admin_cambiar_password no debe aplicar trim() a p_nueva_password');

        assert.match(mig6Sql, /ADD CONSTRAINT chk_destinaciones_nombre_longitud/i);
        assert.match(mig6Sql, /El medio de pago supera 60 caracteres/i);
        assert.match(mig6Sql, /El comprobante supera 80 caracteres/i);
        assert.match(mig6Sql, /La destinación supera 100 caracteres/i);
        assert.match(mig6Sql, /Las notas superan 500 caracteres/i);
        assert.match(mig6Sql, /CREATE INDEX IF NOT EXISTS idx_donaciones_fecha_desc/i);
        assert.match(mig6Sql, /CREATE INDEX IF NOT EXISTS idx_donantes_nombre_asc/i);
        assert.match(mig6Sql, /CREATE INDEX IF NOT EXISTS idx_recordatorios_fecha_estado/i);
        assert.match(mig6Sql, /REVOKE INSERT, UPDATE, DELETE ON public\.auditoria_operaciones FROM authenticated, anon/i);
        assert.match(mig6Sql, /NOTIFY pgrst,\s*'reload schema';/i);
    });

    it('debe corregir auditoria_select_admin_only con SECURITY DEFINER, crear índices deterministas y RPCs de paginación/métricas en la migración 7', () => {
        const mig7Sql = migrations[6].sql;
        assert.match(mig7Sql, /CREATE OR REPLACE FUNCTION public\.es_usuario_desarrollador\(p_user_id uuid\)/i);
        assert.match(mig7Sql, /SECURITY DEFINER/i);
        assert.match(mig7Sql, /REVOKE ALL ON FUNCTION public\.es_usuario_desarrollador\(uuid\) FROM PUBLIC,\s*anon/i);
        assert.match(mig7Sql, /NOT public\.es_usuario_desarrollador\(auditoria_operaciones\.usuario_id\)/i);
        assert.match(mig7Sql, /CREATE POLICY "profiles_delete_admin_hierarchy" ON public\.profiles/i);
        assert.match(mig7Sql, /CREATE INDEX IF NOT EXISTS idx_donantes_nombre_id_asc/i);
        assert.match(mig7Sql, /CREATE INDEX IF NOT EXISTS idx_donaciones_fecha_id_desc/i);
        assert.match(mig7Sql, /CREATE OR REPLACE FUNCTION public\.buscar_donantes_paginados/i);
        assert.match(mig7Sql, /CREATE OR REPLACE FUNCTION public\.buscar_donaciones_paginadas/i);
        assert.match(mig7Sql, /CREATE OR REPLACE FUNCTION public\.obtener_resumen_dashboard_crm/i);
        assert.match(mig7Sql, /NOTIFY pgrst,\s*'reload schema';/i);
    });
});
