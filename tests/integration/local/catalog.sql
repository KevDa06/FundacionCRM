SELECT json_build_object(
 'pgcrypto', (SELECT extversion FROM pg_extension WHERE extname='pgcrypto'),
 'rls', (SELECT array_agg(tablename ORDER BY tablename) FROM pg_tables WHERE schemaname='public' AND rowsecurity),
 'indices', (SELECT count(*) FROM pg_indexes WHERE schemaname='public'),
 'constraints', (SELECT count(*) FROM pg_constraint WHERE connamespace='public'::regnamespace),
 'triggers', (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgfoid IN (SELECT oid FROM pg_proc WHERE pronamespace='public'::regnamespace)),
 'policies', (SELECT count(*) FROM pg_policies WHERE schemaname='public'),
 'functions', (SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace),
 'grants', (SELECT count(*) FROM information_schema.role_table_grants WHERE table_schema='public' AND grantee IN ('anon','authenticated'))
);

SELECT json_agg(json_build_object(
    'name', p.proname,
    'definer', p.prosecdef,
    'path', p.proconfig,
    'public', EXISTS(SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f',p.proowner))) a
                     WHERE a.grantee = 0 AND a.privilege_type = 'EXECUTE'),
    'anon', has_function_privilege('anon', p.oid, 'EXECUTE'),
    'authenticated', has_function_privilege('authenticated', p.oid, 'EXECUTE')
) ORDER BY p.proname)
FROM pg_proc p WHERE p.pronamespace='public'::regnamespace;
