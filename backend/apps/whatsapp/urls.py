from typing import Any

from django.urls import URLPattern, path

from apps.whatsapp import views

_CONVERSATION = "whatsapp/conversations/<uuid:id>"


def _twins(route: str, view: Any, name: str) -> list[URLPattern]:
    """Every route answers with and without the trailing slash (house rule)."""
    return [
        path(route, view, name=name),
        path(f"{route}/", view, name=f"{name}-slash"),
    ]


def _action(action: str) -> list[URLPattern]:
    return _twins(
        f"{_CONVERSATION}/{action}",
        views.ConversationActionView.as_view(action=action),
        f"whatsapp-{action}",
    )


urlpatterns = [
    *_twins("whatsapp/summary", views.SummaryView.as_view(), "whatsapp-summary"),
    *_twins(
        "whatsapp/conversations",
        views.ConversationListView.as_view(),
        "whatsapp-conversations",
    ),
    *_twins(
        _CONVERSATION, views.ConversationDetailView.as_view(), "whatsapp-conversation"
    ),
    *_twins(
        f"{_CONVERSATION}/messages",
        views.MessageListView.as_view(),
        "whatsapp-messages",
    ),
    *_twins(
        f"{_CONVERSATION}/patient", views.PatientPanelView.as_view(), "whatsapp-patient"
    ),
    *_twins(f"{_CONVERSATION}/opt-in", views.OptInView.as_view(), "whatsapp-opt-in"),
    *_action("read"),
    *_action("take-over"),
    *_action("hand-back"),
    *_action("mark-answered"),
    *_twins(
        "whatsapp/quick-replies",
        views.QuickReplyListView.as_view(),
        "whatsapp-quick-replies",
    ),
    *_twins(
        "whatsapp/quick-replies/<uuid:id>",
        views.QuickReplyDetailView.as_view(),
        "whatsapp-quick-reply",
    ),
    *_twins(
        "whatsapp/templates", views.TemplateListView.as_view(), "whatsapp-templates"
    ),
    *_twins("whatsapp/settings", views.SettingView.as_view(), "whatsapp-settings"),
]
