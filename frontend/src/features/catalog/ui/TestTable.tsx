import { Trans, useTranslation } from "react-i18next";
import { TriangleAlert } from "lucide-react";
import { formatMoney } from "../../../lib/format";
import type { DiagnosticTest } from "../types";
import { departmentLabel, type DepartmentGroup } from "./departments";
import { LimitText } from "./ZoneStrip";
import { trimNumber } from "./rangeModel";
import { normalText } from "./zones";
import ui from "./catalog.module.css";
import styles from "./TestTable.module.css";

/** One table for the whole list; each department is a section of it. */
export function TestTable({
  groups,
  onRanges,
  onEdit,
}: {
  groups: DepartmentGroup[];
  onRanges: (test: DiagnosticTest) => void;
  onEdit: (test: DiagnosticTest) => void;
}): JSX.Element {
  const { t } = useTranslation("settings");
  return (
    // Roles are spelled out because the phone layout takes the cells out of
    // table display, and some browsers drop the table meaning with it.
    <table
      role="table"
      className={styles.table}
      data-testid="test-catalog-table"
    >
      <caption className={ui.srOnly}>{t("settings:catalog.list_aria")}</caption>
      <thead role="rowgroup" className={styles.head}>
        <tr role="row">
          <th role="columnheader" scope="col">
            {t("settings:catalog.col_test")}
          </th>
          <th role="columnheader" scope="col">
            {t("settings:catalog.col_range")}
          </th>
          <th role="columnheader" scope="col">
            {t("settings:catalog.col_critical")}
          </th>
          <th role="columnheader" scope="col" className={styles.priceHead}>
            {t("settings:catalog.col_price")}
          </th>
          <th role="columnheader" scope="col">
            <span className={ui.srOnly}>
              {t("settings:catalog.col_actions")}
            </span>
          </th>
        </tr>
      </thead>
      {groups.map((group) => (
        <tbody
          key={group.category ?? ""}
          role="rowgroup"
          className={styles.group}
        >
          <tr role="row">
            <th
              role="rowheader"
              scope="rowgroup"
              colSpan={5}
              className={styles.groupHead}
            >
              <span className={styles.groupName}>
                {departmentLabel(group.category, t)}
              </span>{" "}
              <span className={styles.groupCount}>
                {t("settings:catalog.group_count", {
                  count: group.tests.length,
                })}
              </span>
            </th>
          </tr>
          {group.tests.map((test) => (
            <TestRow
              key={test.id}
              test={test}
              onRanges={() => onRanges(test)}
              onEdit={() => onEdit(test)}
            />
          ))}
        </tbody>
      ))}
    </table>
  );
}

function TestRow({
  test,
  onRanges,
  onEdit,
}: {
  test: DiagnosticTest;
  onRanges: () => void;
  onEdit: () => void;
}): JSX.Element {
  const { t, i18n } = useTranslation(["settings", "common"]);
  const lang = i18n.resolvedLanguage === "ur" ? "ur" : "en";
  const summary = test.has_ranges ? test.range_summary : null;
  const panelCodes = (test.panel_codes ?? []).join(", ");

  return (
    <tr
      role="row"
      className={styles.row}
      data-inactive={!test.is_active || undefined}
    >
      <th role="rowheader" scope="row" className={styles.test}>
        <bdi dir="ltr" className={styles.name}>
          {test.name}
        </bdi>
        <span className={styles.meta}>
          <bdi dir="ltr">{test.code}</bdi>
          {!test.is_active ? (
            <span className={ui.chip}>{t("common:status.inactive")}</span>
          ) : null}
        </span>
      </th>

      <td
        role="cell"
        className={styles.range}
        data-label={t("settings:catalog.col_range")}
      >
        {summary ? (
          <>
            <span className={styles.value}>
              <LimitText
                {...normalText(
                  trimNumber(summary.low),
                  trimNumber(summary.high),
                )}
                unit={summary.unit}
              />
            </span>
            {summary.count > 1 ? (
              <span className={styles.aside}>
                {t("settings:catalog.one_of_ranges", { count: summary.count })}
              </span>
            ) : null}
          </>
        ) : (
          <>
            <span className={styles.missing}>
              <TriangleAlert
                className={styles.missingIcon}
                aria-hidden="true"
              />
              {t("settings:catalog.no_range")}
            </span>
            {test.unit ? (
              <span className={styles.aside}>
                {t("settings:catalog.unit_label")}:{" "}
                <bdi dir="ltr">{test.unit}</bdi>
              </span>
            ) : null}
          </>
        )}
      </td>

      <td
        role="cell"
        className={styles.critical}
        data-label={t("settings:catalog.col_critical")}
      >
        {summary?.has_critical ? (
          t("settings:catalog.critical_set")
        ) : (
          <span className={styles.none}>
            {t("settings:catalog.critical_none")}
          </span>
        )}
      </td>

      <td
        role="cell"
        className={styles.price}
        data-label={t("settings:catalog.col_price")}
      >
        {test.price ? (
          <bdi dir="ltr" className={ui.figure}>
            {formatMoney(test.price, lang)}
          </bdi>
        ) : !panelCodes ? (
          <span className={styles.none}>
            {t(
              test.is_panel_only
                ? "settings:catalog.price_panel_only"
                : "settings:catalog.price_none",
            )}
          </span>
        ) : null}
        {panelCodes ? (
          <span className={styles.aside}>
            <Trans
              i18nKey={
                test.price
                  ? "settings:catalog.price_also_in"
                  : "settings:catalog.price_only_in"
              }
              values={{ codes: panelCodes }}
              components={{ c: <bdi dir="ltr" /> }}
            />
          </span>
        ) : null}
      </td>

      <td role="cell" className={styles.actions}>
        <button type="button" onClick={onRanges} className={ui.secondary}>
          {t("settings:catalog.ranges_button")}
          <span className={ui.srOnly}> {test.name}</span>
        </button>
        <button type="button" onClick={onEdit} className={ui.quiet}>
          {t("common:actions.edit")}
          <span className={ui.srOnly}> {test.name}</span>
        </button>
      </td>
    </tr>
  );
}
