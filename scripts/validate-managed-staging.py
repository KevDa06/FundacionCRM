"""Validate the pinned PR against the dedicated, initially empty staging project."""

import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.parse import unquote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import UUID, uuid4


REF = "melrahhahsyvbgsxdgog"
POOLER = "aws-1-us-west-2.pooler.supabase.com"
ORIGIN = f"https://{REF}.supabase.co"
VERSIONS = (
    "20260905", "20260906", "20260907", "20260908",
    "20261201", "20261210", "20261211", "20261212", "20261213",
)


class Blocked(Exception):
    pass


def require(condition, description):
    if not condition:
        raise Blocked(description)


def database_environment(uri):
    parsed = urlsplit(uri)
    user = unquote(parsed.username or "")
    password = unquote(parsed.password or "")
    require(
        parsed.scheme in ("postgresql", "postgres")
        and parsed.hostname == POOLER and parsed.port == 5432
        and parsed.path == "/postgres" and not parsed.fragment
        and parsed.query in ("", "sslmode=require", "sslmode=verify-full")
        and re.fullmatch(r"[a-zA-Z_][a-zA-Z0-9_]*\." + REF, user)
        and password,
        "URI de staging inválida: se requiere Session pooler y usuario asociado a la referencia",
    )
    # No se pasa la URI ni la contraseña en argumentos. Se fijan host y TLS.
    return {
        "PATH": os.environ["PATH"],
        "PGHOST": POOLER,
        "PGPORT": "5432",
        "PGDATABASE": "postgres",
        "PGUSER": user,
        "PGPASSWORD": password,
        "PGSSLMODE": "verify-full",
        "PGSSLROOTCERT": "/etc/ssl/certs/ca-certificates.crt",
        "PGCONNECT_TIMEOUT": "10",
    }


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class Staging:
    def __init__(self):
        require(os.getenv("CRM_STAGING_PROJECT_REF") == REF, "Referencia de staging incorrecta")
        self.pg = database_environment(os.environ["CRM_STAGING_DB_URL"])
        self.public = os.environ["CRM_STAGING_PUBLISHABLE_KEY"]
        self.admin = os.environ["CRM_STAGING_AUTH_ADMIN_KEY"]
        require(self.public and self.admin and self.public != self.admin, "Claves de API inválidas")
        self.http = build_opener(NoRedirect())

    def sql(self, statement, label):
        proc = subprocess.run(
            ["psql", "-X", "-w", "-qAt", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"],
            input=statement, capture_output=True, text=True, env=self.pg, timeout=80,
        )
        if proc.returncode:
            code = re.search(r"(?:ERROR|FATAL):\s+([0-9A-Z]{5}):", proc.stderr)
            reason = code[1] if code else "conexión, TLS o ejecución"
            raise Blocked(f"{label} falló ({reason})")
        return proc.stdout.strip()

    def request(self, method, path, *, body=None, token=None, admin=False, allowed=(200,), prefer=None):
        key = self.admin if admin else self.public
        headers = {"apikey": key, "Content-Type": "application/json"}
        if prefer:
            headers["Prefer"] = prefer
        if token or key.startswith("eyJ"):
            headers["Authorization"] = "Bearer " + (token or key)
        payload = json.dumps(body).encode() if body is not None else None
        request = Request(ORIGIN + path, headers=headers, data=payload, method=method)
        try:
            with self.http.open(request, timeout=15) as response:
                require(response.status in allowed, "Respuesta HTTP inesperada")
                return response.status, json.load(response)
        except HTTPError as error:
            if error.code in allowed:
                return error.code, json.load(error)
            raise Blocked(f"Solicitud a Auth o PostgREST falló (HTTP {error.code})") from None
        except URLError:
            raise Blocked("Conexión HTTPS a staging fallida") from None

    def preflight(self):
        require(self.sql("""
            SELECT NOT EXISTS (
                SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname IN ('public', 'crm_interno') AND c.relkind IN ('r','p','f','m','v')
            ) AND NOT EXISTS (SELECT FROM auth.users)
              AND NOT EXISTS (SELECT FROM storage.objects)
              AND to_regclass('supabase_migrations.schema_migrations') IS NULL;
            """, "Inventario previo") == "t",
                "Proyecto no vacío o con historial de migraciones. No se aplicó SQL de escritura.")
        _, result = self.request("GET", "/auth/v1/admin/users?page=1&per_page=1", admin=True)
        require(result["users"] == [], "Auth Admin no confirma un proyecto vacío")
        print("Destino verificado: TLS, catálogo inicial y Auth Admin sin usuarios", flush=True)

    def login(self, email, password):
        _, result = self.request("POST", "/auth/v1/token?grant_type=password",
                                 body={"email": email, "password": password})
        return result

    def rpc(self, name, session):
        _, result = self.request("POST", "/rest/v1/rpc/" + name,
                                 body={}, token=session["access_token"])
        return result

    def profile(self, uid, session):
        _, result = self.request("GET", "/rest/v1/profiles?select=id,rol,activo&id=eq." + uid,
                                 token=session["access_token"])
        return result

    def role(self, uid, role, active=True):
        require(role in ("operador", "lector"), "Rol sintético inválido")
        self.sql(f"UPDATE public.profiles SET rol = '{role}', activo = {str(active).lower()} "
                 f"WHERE id = '{UUID(uid)}';", "Cambio sintético de perfil")


def migration_groups(directory):
    files = sorted(directory.glob("*.sql"))
    require(tuple(file.name.split("_")[0] for file in files) == VERSIONS,
            "La lista de migraciones difiere del commit revisado")
    split = VERSIONS.index("20261212")
    return files[:split], files[split:]


def validate(directory):
    initial, remaining = migration_groups(directory)
    staging = Staging()
    staging.preflight()
    for file in initial:
        staging.sql(file.read_text(), file.name)
        print(f"Aplicada {file.name}", flush=True)

    document = uuid4().hex
    email = f"crm-pr5-{document}@crm.example.org"
    password = secrets.token_urlsafe(32)
    _, user = staging.request("POST", "/auth/v1/admin/users", admin=True, allowed=(200, 201),
                              body={"email": email, "password": password, "email_confirm": True,
                                    "user_metadata": {"documento": document, "nombre": "Cuenta sintética PR5"}})
    uid = str(UUID(user["id"]))
    earlier = staging.login(email, password)
    require(earlier["user"]["id"] == uid, "Auth no devolvió la cuenta sintética esperada")

    for file in remaining:
        staging.sql(file.read_text(), file.name)
        print(f"Aplicada {file.name}", flush=True)
    staging.sql("NOTIFY pgrst, 'reload schema';", "Actualización de catálogo PostgREST")
    owner = staging.sql("""
        SELECT pg_get_userbyid(p.proowner)
        FROM pg_proc p
        WHERE p.oid = 'public.sesion_crm_vigente()'::regprocedure
          AND p.prosecdef
          AND has_schema_privilege(p.proowner, 'auth', 'USAGE')
          AND has_table_privilege(p.proowner, 'auth.sessions', 'SELECT')
          AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
          AND NOT has_function_privilege('anon', p.oid, 'EXECUTE');
        """, "Propietario y permisos de la función")
    require(re.fullmatch(r"[a-zA-Z_][a-zA-Z0-9_]*", owner), "Permisos efectivos de la función no confirmados")
    print(f"Propietario verificado: {owner}", flush=True)
    # Esperar únicamente a que PostgREST publique la función nueva.
    for attempt in range(8):
        status, result = staging.request("POST", "/rest/v1/rpc/sesion_crm_vigente", body={},
                                         token=earlier["access_token"], allowed=(200, 404))
        if status == 200:
            require(result is True, "Sesión previa rechazada tras migrar")
            break
        time.sleep(1)
    else:
        raise Blocked("RPC nueva ausente del catálogo de PostgREST")

    require(staging.profile(uid, earlier) == [{"id": uid, "rol": "operador", "activo": True}],
            "RLS no devolvió el perfil sintético esperado")
    token = earlier["access_token"]
    _, rows = staging.request("POST", "/rest/v1/donantes?select=id", body={"nombre": "Sintético PR5"},
                              token=token, allowed=(201,), prefer="return=representation")
    donor = str(UUID(rows[0]["id"]))
    donor_path = "/rest/v1/donantes?select=id&id=eq." + donor
    staging.role(uid, "lector")
    require(staging.rpc("current_user_role", earlier) == "lector", "El JWT conserva un rol obsoleto")
    require(staging.request("GET", donor_path, token=token)[1] == [{"id": donor}],
            "El lector no puede consultar el donante sintético")
    _, denied = staging.request("POST", "/rest/v1/donantes", body={"nombre": "Escritura rechazada"},
                                token=token, allowed=(403,))
    require(denied.get("code") == "42501", "El rechazo de escritura no provino de permisos SQL")
    staging.role(uid, "lector", active=False)
    require(staging.rpc("current_user_role", earlier) is None
            and staging.profile(uid, earlier) == []
            and staging.request("GET", donor_path, token=token)[1] == [],
            "Sesión anterior con acceso durante desactivación")
    staging.role(uid, "lector")

    def rejected(session):
        require(staging.rpc("sesion_crm_vigente", session) is False
                and staging.rpc("current_user_role", session) is None
                and staging.profile(uid, session) == [], "Sesión anterior con acceso tras reactivación")

    rejected(earlier)
    status, refreshed = staging.request("POST", "/auth/v1/token?grant_type=refresh_token",
                                        body={"refresh_token": earlier["refresh_token"]},
                                        allowed=(200, 400, 401, 403))
    if status == 200:
        rejected(refreshed)
    else:
        require(refreshed.get("error_code") in {
            "refresh_token_not_found", "refresh_token_already_used",
            "session_not_found", "session_expired", "user_banned",
        }, "La renovación falló por una causa ajena al estado de la sesión")
        print(f"Auth rechazó la renovación anterior (HTTP {status})", flush=True)

    fresh = staging.login(email, password)
    require(staging.rpc("sesion_crm_vigente", fresh) is True
            and staging.profile(uid, fresh) == [{"id": uid, "rol": "lector", "activo": True}],
            "Un login nuevo no recuperó acceso al perfil")
    require(staging.rpc("current_user_role", fresh) == "lector", "Rol efectivo incorrecto en sesión nueva")
    require(staging.request("GET", donor_path, token=fresh["access_token"])[1] == [{"id": donor}],
            "El login nuevo no recuperó acceso al donante sintético")
    print("Validación dirigida aprobada: migración, Auth, RLS, rol, desactivación y reactivación", flush=True)


if __name__ == "__main__":
    try:
        validate(Path(sys.argv[1]) / "supabase" / "migrations")
    except Blocked as error:
        print(f"Validación detenida: {error}", file=sys.stderr)
        sys.exit(1)
    except (KeyError, ValueError, TypeError, OSError, subprocess.SubprocessError):
        # Los errores de parseo, red y entorno pueden contener credenciales.
        print("Validación detenida por configuración, respuesta inválida o tiempo de espera", file=sys.stderr)
        sys.exit(1)
