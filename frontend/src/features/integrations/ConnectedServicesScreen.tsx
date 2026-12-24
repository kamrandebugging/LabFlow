/**
 * Connected Services — locked Veyla Sources design (Admin Foundation,
 * Screen 5). Two tabs: Connected (rows with real measured metrics and the
 * On/Limited/Off control that actually gates calling) and Add a source
 * (catalog; only services with a real backend implementation are
 * connectable — everything else is an honest "Coming soon" card).
 *
 * Nothing here is invented: calls/cost/latency come from IntegrationUsage;
 * unmeasured values render as "—". Services without metering show the
 * measured total with a "Measured services only" note.
 */

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { formatMoney } from "../../lib/format";
import { useSearchParams } from "react-router-dom";
import {
  CreditCard,
  Database,
  Mail,
  MessageCircle,
  Plus,
  Smartphone,
  Sparkles,
  Workflow,
  X,
} from "lucide-react";
import { useAuthStore } from "../auth/authStore";
import { useModalContract } from "../controls/modalContract";
import { withTimeout } from "../../lib/withTimeout";
import { ResultsToastHost } from "../results/ResultsToastHost";
import {
  pushErrorToast,
  pushSuccessToast,
  pushToast,
} from "../results/resultsNotifications";
import { messageForError } from "../../lib/errors";
import {
  integrationsService,
  IntegrationsApiError,
  type CatalogService,
  type ConnectedService,
  type IntegrationHealth,
} from "./integrationsService";
import styles from "./ConnectedServicesScreen.module.css";

const ICONS: Record<string, React.ReactNode> = {
  email: <Mail size={18} aria-hidden="true" />,
  n8n: <Workflow size={18} aria-hidden="true" />,
  whatsapp: <MessageCircle size={18} aria-hidden="true" />,
  sms: <Smartphone size={18} aria-hidden="true" />,
  storage: <Database size={18} aria-hidden="true" />,
  openai: <Sparkles size={18} aria-hidden="true" />,
  payment: <CreditCard size={18} aria-hidden="true" />,
};

const STATUSES = ["on", "limited", "off"] as const;
type StatusValue = (typeof STATUSES)[number];

type Filter = "all" | StatusValue;

export const ConnectedServicesScreen: React.FC = () => {
  const { t } = useTranslation(["settings", "common"]);
  const user = useAuthStore((s) => s.user);
  const isOwner = user?.role === "owner";

  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get("tab") === "add" ? "add" : "connected";

  const [rows, setRows] = useState<ConnectedService[] | null>(null);
  const [catalog, setCatalog] = useState<CatalogService[] | null>(null);
  const [health, setHealth] = useState<IntegrationHealth | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [connecting, setConnecting] = useState<CatalogService | null>(null);

  const formatEndpointError = useCallback(
    (endpoint: string, reason: unknown): string => {
      const msg = messageForError(reason, (key, options) =>
        t(`common:${key}`, options),
      );
      const status =
        reason instanceof IntegrationsApiError ? ` (${reason.status})` : "";
      return `${endpoint}${status}: ${msg}`;
    },
    [t],
  );

  const refresh = useCallback(async (): Promise<void> => {
    const [listRes, catRes, healthRes] = await Promise.allSettled([
      withTimeout(integrationsService.list()),
      withTimeout(integrationsService.catalog()),
      withTimeout(integrationsService.health()),
    ]);

    if (listRes.status === "fulfilled") {
      setRows(listRes.value);
      setListError(null);
    } else {
      setRows([]);
      setListError(formatEndpointError("/api/v1/integrations", listRes.reason));
    }

    if (catRes.status === "fulfilled") {
      setCatalog(catRes.value);
      setCatalogError(null);
    } else {
      setCatalog([]);
      setCatalogError(
        formatEndpointError("/api/v1/integrations/catalog", catRes.reason),
      );
    }

    if (healthRes.status === "fulfilled") {
      setHealth(healthRes.value);
    } else {
      setHealth(null);
    }
  }, [formatEndpointError]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const setStatus = useCallback(
    async (row: ConnectedService, next: StatusValue): Promise<void> => {
      const previous = row.status;
      if (previous === next) return;
      try {
        const updated = await integrationsService.setStatus(
          row.service_key,
          next,
        );
        setRows((cur) =>
          cur
            ? cur.map((r) =>
                r.service_key === updated.service_key ? updated : r,
              )
            : cur,
        );
        void integrationsService
          .health()
          .then(setHealth)
          .catch(() => undefined);
        pushToast(
          "success",
          t("settings:integrations.status_toast", {
            name: t(`settings:integrations.name.${row.service_key}`),
            status: t(`settings:integrations.status_${next}`),
          }),
          isOwner
            ? {
                label: t("settings:integrations.undo"),
                onClick: () => {
                  void integrationsService
                    .setStatus(row.service_key, previous)
                    .then((reverted) => {
                      setRows((cur) =>
                        cur
                          ? cur.map((r) =>
                              r.service_key === reverted.service_key
                                ? reverted
                                : r,
                            )
                          : cur,
                      );
                      void integrationsService
                        .health()
                        .then(setHealth)
                        .catch(() => undefined);
                    })
                    .catch(() => undefined);
                },
              }
            : undefined,
        );
      } catch (err: unknown) {
        pushErrorToast(
          messageForError(err, (key, options) => t(`common:${key}`, options)),
        );
      }
    },
    [isOwner, t],
  );

  /* KPIs — measured values only; cost totals sum measured rows. */
  const kpis = useMemo(() => {
    const list = rows ?? [];
    const calls = list.reduce(
      (acc, r) => acc + (typeof r.calls_today === "number" ? r.calls_today : 0),
      0,
    );
    const costs = list
      .map((r) => r.cost_today)
      .filter((c): c is string => c !== null)
      .reduce((acc, c) => acc + Number(c), 0);
    const withLatency = list
      .filter((r) => typeof r.median_latency_ms === "number")
      .sort((a, b) => (b.median_latency_ms ?? 0) - (a.median_latency_ms ?? 0));
    const slowest = withLatency[0];
    const anyUnmeasured = list.some((r) => r.calls_today === null);
    return {
      calls,
      cost: costs,
      slowestKey: slowest?.service_key ?? null,
      anyUnmeasured,
      connected: list.length,
    };
  }, [rows]);

  const visibleRows = useMemo(() => {
    const list = rows ?? [];
    return filter === "all" ? list : list.filter((r) => r.status === filter);
  }, [rows, filter]);

  const counts = useMemo(() => {
    const list = rows ?? [];
    return {
      all: list.length,
      on: list.filter((r) => r.status === "on").length,
      limited: list.filter((r) => r.status === "limited").length,
      off: list.filter((r) => r.status === "off").length,
    };
  }, [rows]);

  const selectTab = (next: "connected" | "add"): void => {
    const p = new URLSearchParams(searchParams);
    if (next === "connected") p.delete("tab");
    else p.set("tab", "add");
    setSearchParams(p);
  };

  const pill =
    health === null || health.state === "none"
      ? null
      : health.state === "on"
        ? { cls: styles.statusPillTeal, key: "status_all_on" }
        : health.state === "limited"
          ? {
              cls: `${styles.statusPill} ${styles.statusPillAmber}`,
              key: "status_some_limited",
            }
          : { cls: styles.statusPill, key: "status_one_off" };

  return (
    <div className={styles.page}>
      <ResultsToastHost />
      <div className={styles.headRow}>
        <header>
          <h1 className={styles.pageTitle}>
            {t("settings:integrations.title")}
          </h1>
          <p className={styles.pageSubtitle}>
            {t("settings:integrations.subtitle")}
          </p>
        </header>
        {pill ? (
          <span className={pill.cls}>
            <span
              aria-hidden="true"
              className={`${styles.dot} ${
                health?.state === "on"
                  ? styles.dotOn
                  : health?.state === "limited"
                    ? styles.dotLimited
                    : styles.dotOff
              }`}
            />
            {t(`settings:integrations.${pill.key}`)}
          </span>
        ) : null}
      </div>

      <nav
        className={styles.tabRow}
        aria-label={t("settings:integrations.tabs_aria")}
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === "connected"}
          className={`${styles.tab} ${tab === "connected" ? styles.tabActive : ""}`}
          onClick={() => selectTab("connected")}
        >
          {t("settings:integrations.tab_connected")}
          <span className={styles.tabCount}>{counts.all}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "add"}
          className={`${styles.tab} ${tab === "add" ? styles.tabActive : ""}`}
          onClick={() => selectTab("add")}
        >
          {t("settings:integrations.tab_add")}
        </button>
      </nav>

      {(tab === "connected" ? listError : catalogError) ? (
        <div className={styles.errorBox} role="alert">
          <span>{tab === "connected" ? listError : catalogError}</span>
          <button
            type="button"
            className={styles.retryBtn}
            onClick={() => void refresh()}
          >
            {t("common:actions.retry")}
          </button>
        </div>
      ) : null}

      {tab === "connected" ? (
        <>
          <div className={styles.kpiGrid}>
            <div className={`${styles.kpiCard} ${styles.kpiCardHighlight}`}>
              <p className={styles.kpiLabel}>
                {t("settings:integrations.calls_today")}
              </p>
              <p className={styles.kpiValue}>
                <bdi dir="ltr">
                  {rows === null ? "—" : kpis.calls.toLocaleString()}
                </bdi>
              </p>
              {kpis.anyUnmeasured && rows && rows.length > 0 ? (
                <p className={styles.kpiNote}>
                  {t("settings:integrations.measured_only")}
                </p>
              ) : null}
            </div>
            <div className={styles.kpiCard}>
              <p className={styles.kpiLabel}>
                {t("settings:integrations.cost_today")}
              </p>
              <p className={styles.kpiValue}>
                {rows === null || kpis.cost === 0 ? (
                  "—"
                ) : (
                  <bdi dir="ltr">{formatMoney(kpis.cost.toFixed(2))}</bdi>
                )}
              </p>
            </div>
            <div className={styles.kpiCard}>
              <p className={styles.kpiLabel}>
                {t("settings:integrations.slowest")}
              </p>
              <p className={styles.kpiValue}>
                {kpis.slowestKey
                  ? t(`settings:integrations.name.${kpis.slowestKey}`)
                  : t("settings:integrations.no_data")}
              </p>
            </div>
          </div>

          <div
            className={styles.filterRow}
            role="group"
            aria-label={t("settings:integrations.filter_aria")}
          >
            {(["all", ...STATUSES] as Filter[]).map((f) => (
              <button
                key={f}
                type="button"
                className={`${styles.filterPill} ${filter === f ? styles.filterPillActive : ""}`}
                onClick={() => setFilter(f)}
              >
                {t(`settings:integrations.filter_${f}`)}
              </button>
            ))}
          </div>

          {rows === null && !listError ? (
            <div className={styles.skeleton} aria-hidden="true">
              <div className={styles.skeletonLine} />
              <div className={styles.skeletonLine} />
            </div>
          ) : listError ? null : visibleRows.length === 0 ? (
            <div className={styles.rowsCard}>
              <div className={styles.emptyState}>
                <p className={styles.emptyTitle}>
                  {t("settings:integrations.empty_title")}
                </p>
                <p>{t("settings:integrations.empty_body")}</p>
              </div>
            </div>
          ) : (
            <div className={styles.rowsCard}>
              {visibleRows.map((row) => (
                <ServiceRow
                  key={row.service_key}
                  row={row}
                  canManage={isOwner}
                  onSetStatus={(next) => void setStatus(row, next)}
                />
              ))}
            </div>
          )}
        </>
      ) : (
        <div className={styles.catalogGrid}>
          {(catalog ?? []).map((item) => (
            <article
              key={item.service_key}
              className={`${styles.catalogCard} ${
                item.available ? "" : styles.catalogCardDisabled
              }`}
            >
              <span className={styles.serviceIcon}>
                {ICONS[item.service_key] ?? ICONS.email}
              </span>
              <h3 className={styles.serviceName}>
                {t(`settings:integrations.name.${item.service_key}`)}
              </h3>
              <p className={styles.catalogDesc}>
                {t(`settings:integrations.desc.${item.service_key}`)}
              </p>
              <div className={styles.chipRow}>
                <span className={styles.chip}>
                  {item.region === "PK"
                    ? t("settings:integrations.region_pk")
                    : t("settings:integrations.region_global")}
                </span>
                <span className={styles.chip}>
                  {item.available && item.cost_per_unit_pkr === "0.00"
                    ? t("settings:integrations.cost_free", {
                        unit: t(`settings:integrations.unit_${item.cost_unit}`),
                      })
                    : item.cost_per_unit_pkr
                      ? t("settings:integrations.cost_per", {
                          amount: item.cost_per_unit_pkr,
                          unit: t(
                            `settings:integrations.unit_${item.cost_unit}`,
                          ),
                        })
                      : t("settings:integrations.cost_not_set")}
                </span>
                {!item.available ? (
                  <span className={`${styles.chip} ${styles.chipSoon}`}>
                    {t("settings:integrations.coming_soon")}
                  </span>
                ) : null}
              </div>
              {item.available ? (
                <button
                  type="button"
                  className={styles.btnPrimary}
                  onClick={() => setConnecting(item)}
                  disabled={!isOwner}
                >
                  <Plus size={15} aria-hidden="true" />
                  {t("settings:integrations.connect")}
                </button>
              ) : (
                /* G-77: unavailable services render a clearly disabled button
                   labelled "Coming soon". */
                <button
                  type="button"
                  disabled
                  className={styles.btnDisabled}
                  data-testid={`coming-soon-${item.service_key}`}
                >
                  {t("settings:integrations.coming_soon")}
                </button>
              )}
            </article>
          ))}
          {catalog === null ? (
            <div className={styles.skeleton} aria-hidden="true">
              <div className={styles.skeletonLine} />
            </div>
          ) : null}
        </div>
      )}

      {connecting ? (
        <ConnectWizard
          key={connecting.service_key}
          service={connecting}
          onDone={() => {
            setConnecting(null);
            void refresh();
          }}
          onClose={() => setConnecting(null)}
        />
      ) : null}
    </div>
  );
};

/* ---------------------------------------------------------------- row */

const ServiceRow: React.FC<{
  row: ConnectedService;
  canManage: boolean;
  onSetStatus: (next: StatusValue) => void;
}> = ({ row, canManage, onSetStatus }) => {
  const { t } = useTranslation(["settings"]);
  return (
    <div
      className={styles.serviceRow}
      data-testid={`service-row-${row.service_key}`}
    >
      <div className={styles.serviceMain}>
        <span className={styles.serviceIcon}>
          {ICONS[row.service_key] ?? ICONS.email}
        </span>
        <div>
          <p className={styles.serviceName}>
            {t(`settings:integrations.name.${row.service_key}`)}
          </p>
          <p className={styles.serviceDesc}>
            {t(`settings:integrations.desc.${row.service_key}`)}
          </p>
          {row.status === "limited" ? (
            <p className={styles.limitedNote}>
              {t(`settings:integrations.limited_note.${row.service_key}`)}
            </p>
          ) : null}
        </div>
      </div>

      <div className={styles.metric}>
        <p className={styles.metricLabel}>{t("settings:integrations.calls")}</p>
        <p className={styles.metricValue}>
          <bdi dir="ltr">
            {row.calls_today === null ? "—" : row.calls_today.toLocaleString()}
          </bdi>
        </p>
      </div>
      <div className={styles.metric}>
        <p className={styles.metricLabel}>
          {t("settings:integrations.answers_in")}
        </p>
        <p className={styles.metricValue}>
          {row.median_latency_ms === null ? (
            "—"
          ) : (
            <bdi dir="ltr">
              {row.median_latency_ms >= 1000
                ? `${(row.median_latency_ms / 1000).toFixed(2)}s`
                : `${row.median_latency_ms}ms`}
            </bdi>
          )}
        </p>
      </div>
      <div className={styles.metric}>
        <p className={styles.metricLabel}>
          {t("settings:integrations.uptime")}
        </p>
        <p className={styles.metricValue}>
          {/* Uptime is not tracked by the backend — honest em-dash. */}—
        </p>
      </div>

      <div className={styles.controlCell}>
        <span
          aria-hidden="true"
          className={`${styles.dot} ${
            row.status === "on"
              ? styles.dotOn
              : row.status === "limited"
                ? styles.dotLimited
                : styles.dotOff
          }`}
        />
        <span
          className={styles.segment}
          role="group"
          aria-label={t("settings:integrations.status_aria")}
        >
          {STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              className={`${styles.segmentBtn} ${
                row.status === s ? styles.segmentBtnActive : ""
              }`}
              disabled={!canManage}
              onClick={() => onSetStatus(s)}
            >
              {t(`settings:integrations.status_${s}`)}
            </button>
          ))}
        </span>
      </div>
    </div>
  );
};

/* ------------------------------------------------------------- wizard */

const ConnectWizard: React.FC<{
  service: CatalogService;
  onDone: () => void;
  onClose: () => void;
}> = ({ service, onDone, onClose }) => {
  const { t } = useTranslation(["settings", "common"]);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  useModalContract(true, onClose, panelRef, closeRef);

  const [values, setValues] = useState<Record<string, string>>({});
  const [testState, setTestState] = useState<
    "idle" | "testing" | "ok" | "fail"
  >("idle");
  const [testInfo, setTestInfo] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const missingRequired = service.credential_fields.some(
    (f) => f.required && !(values[f.name] ?? "").trim(),
  );

  const runTest = async (): Promise<void> => {
    setTestState("testing");
    setError(null);
    try {
      const res = await integrationsService.connect(
        service.service_key,
        values,
        true,
      );
      setTestState("ok");
      setTestInfo(
        res.test.latency_ms !== null
          ? t("settings:integrations.test_ok_latency", {
              ms: res.test.latency_ms,
            })
          : t("settings:integrations.test_ok"),
      );
    } catch (err: unknown) {
      setTestState("fail");
      setTestInfo("");
      setError(
        err instanceof IntegrationsApiError
          ? err.message
          : messageForError(err, (key, options) => t(`common:${key}`, options)),
      );
    }
  };

  const save = async (): Promise<void> => {
    setSaving(true);
    setError(null);
    try {
      await integrationsService.connect(service.service_key, values, false);
      pushSuccessToast(
        t("settings:integrations.connected_toast", {
          name: t(`settings:integrations.name.${service.service_key}`),
        }),
      );
      onDone();
    } catch (err: unknown) {
      setError(
        messageForError(err, (key, options) => t(`common:${key}`, options)),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.modalBackdrop} data-testid="connect-wizard">
      <div
        ref={panelRef}
        className={styles.modalPanel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-wizard-title"
      >
        <div className={styles.modalHead}>
          <div>
            <h2 id="connect-wizard-title" className={styles.modalTitle}>
              {t("settings:integrations.wizard_title", {
                name: t(`settings:integrations.name.${service.service_key}`),
              })}
            </h2>
            <p className={styles.modalSub}>
              {t("settings:integrations.wizard_sub")}
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className={styles.modalClose}
            onClick={onClose}
            aria-label={t("common:actions.close")}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className={styles.noticeBox}>
          {service.cost_per_unit_pkr === "0.00"
            ? t("settings:integrations.wizard_cost", {
                cost: t("settings:integrations.cost_free", {
                  unit: t(`settings:integrations.unit_${service.cost_unit}`),
                }),
              })
            : service.cost_per_unit_pkr
              ? t("settings:integrations.wizard_cost", {
                  cost: t("settings:integrations.cost_per", {
                    amount: service.cost_per_unit_pkr,
                    unit: t(`settings:integrations.unit_${service.cost_unit}`),
                  }),
                })
              : t("settings:integrations.wizard_cost_not_set")}{" "}
          {t("settings:integrations.wizard_no_charge")}
        </div>
        {/* G-29c: fields start empty, and the modal says why nothing is
            pre-filled — saved secrets are never re-shown by the API. */}
        <p className={styles.modalSub}>
          {t("settings:integrations.wizard_prefill_note")}
        </p>

        {service.credential_fields.map((field) => (
          <div key={field.name}>
            <label className={styles.formLabel} htmlFor={`cred-${field.name}`}>
              {t(`settings:integrations.cred_${field.name}`)}
              {field.required ? " *" : ""}
            </label>
            <input
              id={`cred-${field.name}`}
              className={styles.formInput}
              type={field.secret ? "password" : "text"}
              dir="ltr"
              autoComplete={field.secret ? "new-password" : "off"}
              value={values[field.name] ?? ""}
              onChange={(e) =>
                setValues((v) => ({ ...v, [field.name]: e.target.value }))
              }
            />
          </div>
        ))}

        {testState === "ok" ? (
          <p className={styles.testOk}>
            ✓ {t("settings:integrations.test_passed")} {testInfo}
          </p>
        ) : null}
        {error ? <p className={styles.testFail}>{error}</p> : null}

        <div className={styles.modalFooter}>
          <button type="button" className={styles.btnNeutral} onClick={onClose}>
            {t("common:actions.cancel")}
          </button>
          <button
            type="button"
            className={styles.btnNeutral}
            onClick={() => void runTest()}
            disabled={missingRequired || testState === "testing"}
          >
            {testState === "testing"
              ? t("settings:integrations.testing")
              : t("settings:integrations.test_connection")}
          </button>
          <button
            type="button"
            className={styles.btnPrimary}
            style={{ inlineSize: "auto" }}
            onClick={() => void save()}
            disabled={missingRequired || testState !== "ok" || saving}
          >
            {saving
              ? t("settings:integrations.saving")
              : t("settings:integrations.save_connected")}
          </button>
        </div>
        <p className={styles.modalSub}>
          {t("settings:integrations.wizard_off_note")}
        </p>
      </div>
    </div>
  );
};

export default ConnectedServicesScreen;
