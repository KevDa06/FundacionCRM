"""Offline checks of the managed staging HTTP client."""

from io import BytesIO
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import MagicMock
from urllib.error import HTTPError


runner = runpy.run_path(str(Path(__file__).with_name("validate-managed-staging.py")))


class MigrationTest(unittest.TestCase):
    def test_session_precedes_both_hardening_migrations(self):
        directory = Path(__file__).resolve().parents[1] / "supabase" / "migrations"
        # El workflow descarga un SHA histórico. Este ensayo reproduce su inventario
        # sin usar la red ni permitir que el runner acepte versiones adicionales.
        with TemporaryDirectory() as temp:
            snapshot = Path(temp)
            for file in directory.glob("*.sql"):
                if file.name.split("_")[0] in runner["VERSIONS"]:
                    (snapshot / file.name).touch()
            initial, remaining = runner["migration_groups"](snapshot)
            self.assertEqual(len(initial), 7)
            self.assertEqual([file.name for file in remaining], [
                "20261212_sesiones_y_jerarquia.sql",
                "20261213_credenciales_administradas.sql",
            ])
            (snapshot / "20261214_fixture_adicional.sql").touch()
            with self.assertRaises(runner["Blocked"]):
                runner["migration_groups"](snapshot)
        with self.assertRaises(runner["Blocked"]):
            runner["migration_groups"](directory / "missing")


class RequestTest(unittest.TestCase):
    def setUp(self):
        self.staging = runner["Staging"].__new__(runner["Staging"])
        self.staging.admin = "fixture-admin-key"
        self.staging.public = "fixture-public-key"
        self.staging.http = MagicMock()

    def test_methods_and_keys(self):
        for method, path, admin, body in (
            ("GET", "/auth/v1/admin/users", True, None),
            ("POST", "/auth/v1/admin/users", True, {"email": "fixture@example.org"}),
            ("GET", "/rest/v1/donantes", False, None),
            ("POST", "/rest/v1/donantes", False, {"nombre": "Sintético PR5"}),
        ):
            with self.subTest(method=method, path=path):
                response = BytesIO(b"{}")
                response.status = 200
                self.staging.http.open.return_value = response
                self.staging.request(method, path, admin=admin, body=body)
                request = self.staging.http.open.call_args.args[0]
                self.assertEqual(request.method, method)
                self.assertEqual(request.full_url, runner["ORIGIN"] + path)
                self.assertEqual(request.get_header("Apikey"),
                                 self.staging.admin if admin else self.staging.public)

    def test_unexpected_status_does_not_disclose_response(self):
        self.staging.http.open.side_effect = HTTPError(
            runner["ORIGIN"], 502, "fixture-admin-key", {}, BytesIO(b"fixture-admin-key")
        )
        with self.assertRaisesRegex(runner["Blocked"], r"^Solicitud a Auth o PostgREST falló \(HTTP 502\)$"):
            self.staging.request("GET", "/auth/v1/admin/users", admin=True)


if __name__ == "__main__":
    unittest.main()
