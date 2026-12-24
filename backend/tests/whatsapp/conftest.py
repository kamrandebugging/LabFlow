"""A lab with WhatsApp switched on, and a way to be Meta."""

from __future__ import annotations

import hashlib
import hmac
import itertools
import json
import time
from collections.abc import Callable, Iterator
from typing import Any

import pytest
from django.core.cache import cache
from django.db import connection
from django.test import Client
from django_tenants.utils import schema_context

from apps.accounts.jwt_engine import mint_access_token
from apps.accounts.models import Role, StaffUser
from apps.core.models import WhatsAppNumber
from apps.whatsapp.client import FakeClient
from tests.factories import (
    BranchFactory,
    InvoiceFactory,
    PatientConsentFactory,
    PatientFactory,
    ReportFactory,
    ReportVersionFactory,
    SampleFactory,
    StaffBranchFactory,
    StaffUserFactory,
    WhatsAppSettingFactory,
)

PHONE_ID_A = "100000000000001"
PHONE_ID_B = "100000000000002"
PATIENT_NUMBER = "923001110001"
STRANGER = "923009990009"
WEBHOOK = "/api/v1/webhooks/whatsapp"
_ids = itertools.count(1)


@pytest.fixture(autouse=True)
def _clean() -> Iterator[None]:
    cache.clear()
    FakeClient.reset()
    yield
    FakeClient.reset()


class Lab:
    def __init__(self, tenant: Any, phone_id: str) -> None:
        self.tenant = tenant
        self.schema = tenant.schema_name
        self.phone_id = phone_id
        WhatsAppNumber.objects.create(tenant=tenant, phone_number_id=phone_id)
        with schema_context(self.schema):
            self.branch = BranchFactory(address="12 Test Road", phone="042-0000000")
            self.setting = WhatsAppSettingFactory(
                phone_number_id=phone_id,
                timings_en="9am to 9pm",
                timings_ur="صبح 9 سے رات 9",
            )

    def patient(self, phone: str = "0300-1110001", **kwargs: Any) -> Any:
        with schema_context(self.schema):
            return PatientFactory(branch=self.branch, phone=phone, **kwargs)

    def report(
        self, patient: Any, *, status: str = "final", consent: bool = True, **inv: Any
    ) -> Any:
        with schema_context(self.schema):
            sample = SampleFactory(
                branch=self.branch,
                invoice=InvoiceFactory(patient=patient, branch=self.branch, **inv),
            )
            approved = status in ("final", "amended")
            report = ReportFactory(
                sample=sample, status=status, current_version=1 if approved else 0
            )
            if approved:
                ReportVersionFactory(report=report, version=1)
            if consent:
                PatientConsentFactory(patient=patient)
            return report

    def staff(self, role: str, branch: Any = None) -> StaffUser:
        with schema_context(self.schema):
            user: StaffUser = StaffUserFactory.create(
                role=role, is_active=True, totp_enabled=True, branch=None
            )
            if role in (Role.MANAGER, Role.RECEPTION, Role.TECHNICIAN):
                StaffBranchFactory(staff_user=user, branch=branch or self.branch)
            return user

    def api(self, user: StaffUser, base: str = "whatsapp") -> Callable[..., Any]:
        token, _, _ = mint_access_token(
            staff_user_id=user.id, tenant_slug=self.tenant.slug, role=user.role
        )
        client = Client(HTTP_HOST=f"{self.schema.replace('_', '-')}.localhost")

        def call(method: str, path: str, data: Any = None) -> Any:
            response = client.generic(
                method,
                f"/api/v1/{base}/{path}",
                json.dumps(data) if data is not None else "",
                content_type="application/json",
                HTTP_AUTHORIZATION=f"Bearer {token}",
            )
            connection.set_schema_to_public()
            return response

        return call


@pytest.fixture
def lab(tenant_a: Any) -> Lab:
    return Lab(tenant_a, PHONE_ID_A)


@pytest.fixture
def lab_b(tenant_b: Any) -> Lab:
    return Lab(tenant_b, PHONE_ID_B)


def sign(raw: bytes, secret: str = "test-app-secret") -> str:
    return "sha256=" + hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()


def post_raw(raw: bytes, signature: str | None = None) -> Any:
    headers = {} if signature is None else {"X-Hub-Signature-256": signature}
    response = Client(HTTP_HOST="localhost").generic(
        "POST", WEBHOOK, raw, content_type="application/json", headers=headers
    )
    connection.set_schema_to_public()
    return response


def envelope(phone_id: str, **value: Any) -> bytes:
    body = {"metadata": {"phone_number_id": phone_id}, **value}
    return json.dumps(
        {"entry": [{"changes": [{"field": "messages", "value": body}]}]}
    ).encode()


def inbound(
    text: str | None = None, *, number: str | None = PATIENT_NUMBER, **extra: Any
) -> dict[str, Any]:
    message: dict[str, Any] = {
        "id": f"wamid.in.{next(_ids)}",
        "timestamp": str(int(time.time())),
        "type": "text",
    }
    if number:
        message["from"] = number
    if text is not None:
        message["text"] = {"body": text}
    return {**message, **extra}


@pytest.fixture
def say(django_capture_on_commit_callbacks: Any) -> Callable[..., Any]:
    """Send one signed patient message and let the bot finish. Returns replies."""

    def _say(lab: Lab, text: str | None = None, **kwargs: Any) -> list[str]:
        before = len(FakeClient.sent)
        with django_capture_on_commit_callbacks(execute=True):
            raw = envelope(lab.phone_id, messages=[inbound(text, **kwargs)])
            assert post_raw(raw, sign(raw)).status_code == 200
        return [call["body"] for call in FakeClient.sent[before:]]

    return _say
