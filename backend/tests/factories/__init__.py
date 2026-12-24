"""Factory package for LabFlow test suites per Doc 09 §9.4.

Root exports the public-schema core factories (LAB-5) plus the LAB-4
test-harness fixture factories and domain model factories (KAN-45 / KAN-36).
"""

from __future__ import annotations

from tests.factories.accounts import (
    DataExportFactory,
    StaffPasswordResetRequestFactory,
)
from tests.factories.audit_log import AuditLogFactory
from tests.factories.automation import WebhookDeliveryFactory
from tests.factories.base import (
    BaseTenantFixtureFactory,
    PublicModelFactory,
    TenantModelFactory,
)
from tests.factories.billing import (
    BranchDayFactory,
    CreditNoteFactory,
    CreditNoteVoidFactory,
    DayCloseFactory,
    DayCloseReopenFactory,
    InvoiceFactory,
    InvoiceItemFactory,
    InvoiceLineCancelledFactory,
    InvoiceVoidFactory,
    PaymentFactory,
)
from tests.factories.branch import BranchFactory
from tests.factories.catalog import (
    PanelFactory,
    PanelTestFactory,
    ReferenceRangeFactory,
    TestCategoryBandFactory,
    TestFactory,
    TestPriceFactory,
)
from tests.factories.core import (
    DomainFactory,
    PlanFactory,
    PlatformAuditFactory,
    PlatformUserFactory,
    SubscriptionFactory,
    TenantFactory,
)
from tests.factories.enrollment_credential import EnrollmentCredentialFactory
from tests.factories.integrations import IntegrationFactory, IntegrationUsageFactory
from tests.factories.login_event import LoginEventFactory
from tests.factories.notifications import (
    NotificationFactory,
    NotificationTemplateFactory,
)
from tests.factories.partners import (
    ReferralPartnerFactory,
    RevenueShareRuleFactory,
    SettlementFactory,
    SettlementLineFactory,
    ShareLedgerEntryFactory,
)
from tests.factories.password_reset_token import PasswordResetTokenFactory
from tests.factories.patients import (
    PatientConsentFactory,
    PatientContactFactory,
    PatientFactory,
)
from tests.factories.reports import (
    ReportAccessTokenFactory,
    ReportDeliveryFactory,
    ReportFactory,
    ReportVersionFactory,
)
from tests.factories.results import (
    CriticalNotificationFactory,
    ResultApprovalFactory,
    ResultFactory,
)
from tests.factories.samples import (
    AccessionCounterFactory,
    SampleEventFactory,
    SampleFactory,
    SampleTestFactory,
    SampleTransferFactory,
)
from tests.factories.staff_branch import StaffBranchFactory
from tests.factories.staff_user import StaffUserFactory
from tests.factories.support import ChangelogEntryFactory, SupportTicketFactory
from tests.factories.tenant_setting import TenantSettingFactory
from tests.factories.tenants import TenantFixtureFactory
from tests.factories.whatsapp import (
    ConversationFactory,
    MessageEventFactory,
    MessageFactory,
    QuickReplyFactory,
    WhatsAppSettingFactory,
    WhatsAppTemplateFactory,
)

__all__ = [
    "AccessionCounterFactory",
    "AuditLogFactory",
    "BaseTenantFixtureFactory",
    "BranchDayFactory",
    "BranchFactory",
    "ChangelogEntryFactory",
    "CreditNoteFactory",
    "CreditNoteVoidFactory",
    "CriticalNotificationFactory",
    "DataExportFactory",
    "DayCloseFactory",
    "DayCloseReopenFactory",
    "DomainFactory",
    "EnrollmentCredentialFactory",
    "InvoiceFactory",
    "InvoiceItemFactory",
    "InvoiceLineCancelledFactory",
    "InvoiceVoidFactory",
    "IntegrationFactory",
    "IntegrationUsageFactory",
    "LoginEventFactory",
    "NotificationFactory",
    "NotificationTemplateFactory",
    "PanelFactory",
    "PanelTestFactory",
    "PasswordResetTokenFactory",
    "PatientConsentFactory",
    "PatientContactFactory",
    "PatientFactory",
    "PaymentFactory",
    "PlanFactory",
    "PlatformAuditFactory",
    "PlatformUserFactory",
    "PublicModelFactory",
    "ReferenceRangeFactory",
    "ReferralPartnerFactory",
    "ReportAccessTokenFactory",
    "ReportDeliveryFactory",
    "ReportFactory",
    "ReportVersionFactory",
    "ResultApprovalFactory",
    "ResultFactory",
    "RevenueShareRuleFactory",
    "SampleEventFactory",
    "SampleFactory",
    "SampleTestFactory",
    "SampleTransferFactory",
    "SettlementFactory",
    "SettlementLineFactory",
    "ShareLedgerEntryFactory",
    "StaffBranchFactory",
    "StaffPasswordResetRequestFactory",
    "StaffUserFactory",
    "SubscriptionFactory",
    "SupportTicketFactory",
    "TenantFactory",
    "TenantFixtureFactory",
    "TenantModelFactory",
    "TenantSettingFactory",
    "TestCategoryBandFactory",
    "TestFactory",
    "TestPriceFactory",
    "WebhookDeliveryFactory",
    "ConversationFactory",
    "MessageEventFactory",
    "MessageFactory",
    "QuickReplyFactory",
    "WhatsAppSettingFactory",
    "WhatsAppTemplateFactory",
]
