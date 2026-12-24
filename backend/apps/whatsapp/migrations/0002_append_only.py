from typing import Any

from django.db import migrations

APPEND_ONLY_TABLES = ("whatsapp_message", "whatsapp_message_event")


def apply_append_only(apps: Any, schema_editor: Any) -> None:
    """Doc 02 §6 for the chat history: REVOKE plus the shared trigger.

    ``prevent_append_only_mutation()`` was created in every tenant schema by
    reports/0002. Never runs in the public schema.
    """
    connection = schema_editor.connection
    if getattr(connection, "schema_name", "public") == "public":
        return
    with connection.cursor() as cursor:
        cursor.execute("SELECT current_user;")
        user = schema_editor.quote_name(cursor.fetchone()[0])
    for name in APPEND_ONLY_TABLES:
        table = schema_editor.quote_name(name)
        schema_editor.execute(f"GRANT SELECT, INSERT ON TABLE {table} TO {user};")
        schema_editor.execute(
            f"REVOKE UPDATE, DELETE, TRUNCATE ON TABLE {table} FROM {user};"
        )
        schema_editor.execute(
            f'CREATE TRIGGER "trg_append_only_{name}" '
            f"BEFORE UPDATE OR DELETE OR TRUNCATE ON {table} "
            f"FOR EACH STATEMENT EXECUTE FUNCTION prevent_append_only_mutation();"
        )


def reverse_append_only(apps: Any, schema_editor: Any) -> None:
    connection = schema_editor.connection
    if getattr(connection, "schema_name", "public") == "public":
        return
    with connection.cursor() as cursor:
        cursor.execute("SELECT current_user;")
        user = schema_editor.quote_name(cursor.fetchone()[0])
    for name in APPEND_ONLY_TABLES:
        table = schema_editor.quote_name(name)
        schema_editor.execute(
            f'DROP TRIGGER IF EXISTS "trg_append_only_{name}" ON {table};'
        )
        schema_editor.execute(
            f"GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE ON TABLE {table} TO {user};"
        )


class Migration(migrations.Migration):
    dependencies = [
        ("whatsapp", "0001_initial"),
        ("reports", "0002_clinical_append_only_revoke"),
    ]

    operations = [
        migrations.RunPython(apply_append_only, reverse_append_only),
    ]
