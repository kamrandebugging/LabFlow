"""Task 16: dev setup (Makefile/compose) and a healthcheck that can pass."""

from __future__ import annotations

import re
from pathlib import Path

import pytest
from django.test import Client, override_settings

REPO_ROOT = Path(__file__).resolve().parents[2]


@override_settings(
    ALLOWED_HOSTS=["labs.example.com"],
    SECURE_SSL_REDIRECT=True,
)
def test_healthz_passes_for_container_probe_under_prod_posture() -> None:
    """The compose probe hits 127.0.0.1 over plain HTTP; it must get 200."""
    response = Client().get("/healthz", HTTP_HOST="127.0.0.1:8000")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


@override_settings(ALLOWED_HOSTS=["labs.example.com"], SECURE_SSL_REDIRECT=True)
def test_healthz_bypass_is_exact_path_only() -> None:
    """Only /healthz skips host checks; other paths still enforce them."""
    response = Client().get("/healthz-other", HTTP_HOST="127.0.0.1:8000")
    assert response.status_code != 200


@pytest.mark.skipif(
    not (REPO_ROOT / "Makefile").exists(), reason="repo root not available"
)
def test_makefile_compose_files_exist_and_no_poetry() -> None:
    makefile = (REPO_ROOT / "Makefile").read_text()
    assert "poetry" not in makefile
    for name in re.findall(r"-f (\S+\.ya?ml)", makefile):
        assert (REPO_ROOT / name).exists(), f"Makefile references missing {name}"
