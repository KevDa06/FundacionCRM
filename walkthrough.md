# Security Summary

## Reviewed Files
- `src/services/auth.js`
- `src/services/supabase.js`
- `src/services/usuariosService.js`
- `src/services/mockSupabaseClient.js`
- `supabase/functions/gestion-usuarios/index.ts`
- `supabase/migrations/20260905_esquema_base_crm.sql`
- `supabase/migrations/20260906_seguridad_rbac_auditoria_y_usuarios.sql`
- `supabase/migrations/20260907_funciones_rpc_crm.sql`
- `supabase/migrations/20260908_endurecimiento_auth_rls_y_constraints.sql`
- `.env.example`
- `tests/unit/security.test.js`
- `tests/unit/migrations.test.js`

## Issues Resolved
1. **Unique Per-User Identity Enforcement:** Removed the shared `AUTH_SYSTEM_EMAIL` / `VITE_AUTH_SYSTEM_EMAIL` pattern and client-side fallback profile minting. Every user signs in with their own Supabase Auth account (`<documento>@auth.fundacion.local` or real email), individual `auth.uid()`, and individual JWT, with strict fail-closed verification against `public.profiles`.
2. **Prevented Account Overwrite & Stale Tokens on User Management:** Updated `supabase/functions/gestion-usuarios/index.ts` and `admin_crear_usuario` to return a conflict error instead of overwriting an existing Auth user's password or metadata, synchronized `app_metadata.rol` on role updates, and applied `ban_duration` / `banned_until` + `signOut` when deactivating users.
3. **Mock Auth Isolation:** Removed the fallback-to-admin behavior in `src/services/mockSupabaseClient.js` for unrecognized credentials and gave each seeded profile a distinct document identifier.
4. **Connectivity Check Compatible with Locked-Down `anon` Role:** Updated `verificarConexionSupabase()` in `src/services/supabase.js` to validate API reachability via `/auth/v1/settings` instead of querying `public.profiles` as `anon`.
5. **Database Hardening (`20260908_endurecimiento_auth_rls_y_constraints.sql`):**
   - Enabled Row Level Security (`ENABLE ROW LEVEL SECURITY`) on all 6 public tables (`donantes`, `donaciones`, `recordatorios_donacion`, `profiles`, `auditoria_operaciones`, `destinaciones`).
   - Revoked all table, view, sequence, and function privileges from `anon` (including `obtener_login_info`).
   - Enforced granular `SELECT`, `INSERT`, `UPDATE`, and `DELETE` RLS policies tied to `auth.uid()` and active `public.profiles` roles (`desarrollador`, `admin`, `operador`, `lector`), restricting non-admin `profiles` reads to the caller's own row.
   - Removed `app_metadata` fallback from `public.is_admin()` so admin checks strictly require an active profile row.
   - Added `NOT NULL` and `CHECK` integrity constraints (`monto > 0`, `moneda_aporte IN ('COP', 'USD', 'EUR')`, valid donor/reminder/profile statuses and roles, non-empty mandatory text fields).
6. **Dependency Audit:** Checked `npm audit --omit=dev` (2 high-severity advisories exist in dev/build dependencies `vite` and `source-map-js`; no runtime dependency CVEs reported).

## Safeguards Verified
- Every login resolves deterministically to a unique per-user email and authenticates individually via `signInWithPassword`.
- Missing, mismatched, or inactive profiles trigger immediate `signOut` and deny access (`fail-closed`).
- All public tables enforce RLS with zero `anon` privileges and explicit per-operation policies.
- Automated test suites (`npm test`), static analysis (`npm run lint`), and production build (`npm run build`) validate auth isolation, XSS escaping, import validation, and SQL migration invariants.

---

## PoC Verification

### 1. Per-User Auth Identity & Fail-Closed Profile Verification
1. Call `resolverEmailAuthPorDocumento('10203040')` and `resolverEmailAuthPorDocumento('98765432')` -> produces distinct emails `10203040@auth.fundacion.local` and `98765432@auth.fundacion.local`.
2. Call `iniciarSesionConDocumento('1234567890', 'ClaveSegura1')` and `iniciarSesionConDocumento('lector', 'ClaveSegura2')` -> returns distinct user IDs (`operador-001` vs `lector-001`) and distinct roles (`operador` vs `lector`).
3. Call `iniciarSesionConDocumento('9999999999', 'cualquiera')` -> fails closed with `{ exito: false, tipo: 'credenciales' }` rather than falling back to an admin profile.
4. If `cargarPerfilUsuario(authUserId)` returns `null` or `activo !== true` -> `iniciarSesionConDocumento` calls `supabaseClient.auth.signOut()`, clears in-memory user state, and denies access.

### 2. SQL Hardening Verification (`20260908_endurecimiento_auth_rls_y_constraints.sql`)
1. Verify `ENABLE ROW LEVEL SECURITY` on `donantes`, `donaciones`, `recordatorios_donacion`, `profiles`, `auditoria_operaciones`, and `destinaciones`.
2. Verify `REVOKE ALL ON ALL TABLES/SEQUENCES/FUNCTIONS IN SCHEMA public FROM anon` and `REVOKE EXECUTE ON FUNCTION public.obtener_login_info(text) FROM PUBLIC, anon`.
3. Verify granular `SELECT`, `INSERT`, `UPDATE`, and `DELETE` policies exist on all business tables and `profiles`, checking `auth.uid()` and active `public.profiles` role.
4. Verify `CHECK (monto > 0)`, `CHECK (moneda_aporte IN ('COP', 'USD', 'EUR'))`, and `NOT NULL` constraints on mandatory columns across tables.
5. Confirmed via `node --test tests/**/*.test.js` (`tests/unit/security.test.js` and `tests/unit/migrations.test.js`).
