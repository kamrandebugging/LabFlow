from django.urls import path

from apps.support.views import (
    ChangelogListView,
    SupportTicketDetailView,
    SupportTicketListView,
)

urlpatterns = [
    path(
        "support/tickets",
        SupportTicketListView.as_view(),
        name="support-ticket-list",
    ),
    path(
        "support/tickets/",
        SupportTicketListView.as_view(),
        name="support-ticket-list-slash",
    ),
    path(
        "support/tickets/<uuid:ticket_id>",
        SupportTicketDetailView.as_view(),
        name="support-ticket-detail",
    ),
    path(
        "support/tickets/<uuid:ticket_id>/",
        SupportTicketDetailView.as_view(),
        name="support-ticket-detail-slash",
    ),
    path("support/changelog", ChangelogListView.as_view(), name="support-changelog"),
    path(
        "support/changelog/",
        ChangelogListView.as_view(),
        name="support-changelog-slash",
    ),
]
