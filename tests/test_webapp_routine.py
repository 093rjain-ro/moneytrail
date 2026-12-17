"""Routine web app health check: FastAPI endpoints + Vite frontend build."""

import shutil
import subprocess
from pathlib import Path
from fastapi.testclient import TestClient
from backend.main import app

ROOT = Path(__file__).resolve().parent.parent


def test_backend_routes_and_headers():
    with TestClient(app) as client:
        resp = client.get("/health")
        assert resp.status_code == 200
        body = resp.json()
        assert body["status"] == "ok"
        assert body["db_ready"] is True

        # Verify OpenAPI schema generates cleanly without errors
        openapi = client.get("/openapi.json")
        assert openapi.status_code == 200
        assert "paths" in openapi.json()


def test_frontend_builds_cleanly():
    npm_exe = shutil.which("npm.cmd") or shutil.which("npm")
    assert npm_exe is not None, "npm is required for frontend build check"
    proc = subprocess.run(
        [npm_exe, "run", "build"],
        cwd=str(ROOT / "frontend"),
        capture_output=True,
        text=True,
        check=False,
    )
    assert proc.returncode == 0, f"Frontend build failed:\n{proc.stdout}\n{proc.stderr}"
