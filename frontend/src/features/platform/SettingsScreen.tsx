import { useEffect, useState } from "react";
import { cycleSuffix, pkr } from "./billing";
import { platformService } from "./platformService";
import { TotpConfirmModal } from "./TotpConfirmModal";
import type {
  CommercialTiersConfig,
  FoundingOfferConfig,
  PlatformSettingsResponse,
  PlatformTogglesConfig,
  SettingsUpdate,
} from "./types";

const PRICES = [
  { key: "starter_price", label: "Starter", cycle: "monthly" },
  { key: "growth_price", label: "Growth", cycle: "monthly" },
  { key: "scale_price", label: "Scale", cycle: "monthly" },
  {
    key: "lifetime_single_price",
    label: "Lifetime, single branch",
    cycle: "lifetime",
  },
  {
    key: "lifetime_multi_price",
    label: "Lifetime, multi-branch",
    cycle: "lifetime",
  },
] as const;

export function SettingsScreen() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Form states
  // Null until the server has answered: only saved values are ever shown.
  const [commercial, setCommercial] = useState<CommercialTiersConfig | null>(
    null,
  );
  const [founding, setFounding] = useState<FoundingOfferConfig | null>(null);
  const [toggles, setToggles] = useState<PlatformTogglesConfig | null>(null);

  // TOTP save modals
  const [totpSection, setTotpSection] = useState<
    "commercial" | "founding" | "toggles" | null
  >(null);
  const [saving, setSaving] = useState(false);
  const [totpError, setTotpError] = useState<string | null>(null);

  const show = (saved: PlatformSettingsResponse) => {
    // Whole rupees are typed and shown without ".00".
    const prices = { ...saved.commercial_tiers };
    for (const { key } of PRICES)
      prices[key] = prices[key].replace(/\.0+$/, "");
    setCommercial(prices);
    setFounding(saved.founding_offer);
    setToggles(saved.platform_toggles);
  };

  useEffect(() => {
    platformService
      .getSettings()
      .then(show)
      .catch((e: unknown) =>
        setError(
          e instanceof Error ? e.message : "Failed to load platform settings.",
        ),
      )
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async (totpCode: string) => {
    if (!totpSection || !commercial || !founding || !toggles) return;
    try {
      setSaving(true);
      setTotpError(null);

      const updates: Record<typeof totpSection, SettingsUpdate> = {
        commercial: { section: "commercial_tiers", data: commercial },
        founding: {
          section: "founding_offer",
          data: {
            enabled: founding.enabled,
            slots_total: founding.slots_total,
          },
        },
        toggles: { section: "platform_toggles", data: toggles },
      };
      show(
        await platformService.updateSettings(updates[totpSection], totpCode),
      );
      setTotpSection(null);
      setSuccess("Settings saved.");
    } catch (e: unknown) {
      setTotpError(e instanceof Error ? e.message : "Settings update failed.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col w-full gap-space-lg max-w-7xl mx-auto">
      {/* Top Meta & Title Breadcrumb Ribbon */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-space-md">
        <div className="flex flex-col gap-space-2xs">
          <div className="flex items-center gap-space-xs font-label-sm text-label-sm text-outline">
            <span>Platform</span>
            <span className="material-symbols-outlined text-[14px]">
              chevron_right
            </span>
            <span className="text-primary font-semibold">Settings</span>
          </div>
          <h1 className="font-headline-xl text-headline-xl text-on-surface tracking-tight font-extrabold">
            Platform settings
          </h1>
          <p className="font-body-sm text-body-sm text-on-surface-variant max-w-3xl">
            Plan prices, the founding offer, and the switches that affect every
            lab.
          </p>
        </div>
      </div>

      {success && (
        <div className="p-space-md bg-primary-fixed/30 border border-primary text-on-surface rounded flex items-center justify-between font-title-sm text-title-sm font-semibold">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px]">
              check_circle
            </span>
            <span>{success}</span>
          </div>
          <button
            onClick={() => setSuccess(null)}
            className="text-on-surface-variant hover:text-on-surface"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>
      )}

      {error && (
        <div className="p-space-md bg-error/10 border border-error/20 text-error rounded flex items-center gap-2 font-body-sm text-body-sm">
          <span className="material-symbols-outlined text-[20px]">error</span>
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="p-16 text-center text-outline">
          <span className="inline-block w-8 h-8 border-2 border-primary/20 border-t-primary rounded-full animate-spin mb-3" />
          <p className="font-body-md text-body-md font-semibold">
            Loading settings…
          </p>
        </div>
      ) : commercial && founding && toggles ? (
        <div className="flex flex-col gap-space-xl">
          {/* Section 1: Commercial Subscription Tiers & Pricing */}
          <div className="bg-surface-container-lowest p-space-lg rounded shadow-sm flex flex-col gap-space-md">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm pb-space-xs border-b border-surface-container">
              <div className="flex items-center gap-space-xs">
                <span className="material-symbols-outlined text-primary text-[22px]">
                  payments
                </span>
                <div>
                  <h2 className="font-title-md text-title-md text-on-surface font-bold">
                    Plan prices (PKR)
                  </h2>
                  <p className="font-body-xs text-body-xs text-outline">
                    A new price is charged from each lab&apos;s next payment. A
                    year costs ten months.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTotpError(null);
                  setTotpSection("commercial");
                }}
                className="h-8 px-space-md bg-primary text-on-primary font-label-sm text-label-sm font-bold rounded hover:bg-primary/90 transition-colors shadow-sm flex items-center gap-1 self-start sm:self-auto"
              >
                <span className="material-symbols-outlined text-[16px]">
                  save
                </span>
                <span>Save prices</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-space-md pt-2">
              {PRICES.map(({ key, label, cycle }) => (
                <div
                  key={key}
                  className="p-space-md bg-surface-container-low rounded flex flex-col gap-1.5 border border-outline-variant/30"
                >
                  <label
                    htmlFor={key}
                    className="font-label-sm text-label-sm text-on-surface font-semibold flex items-center justify-between gap-space-sm"
                  >
                    <span>{label}</span>
                    <span className="font-mono text-xs text-on-surface-variant whitespace-nowrap">
                      {pkr(commercial[key])} {cycleSuffix(cycle)}
                    </span>
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 font-code-sm text-xs text-outline font-bold">
                      PKR
                    </span>
                    <input
                      id={key}
                      type="number"
                      step="1"
                      value={commercial[key]}
                      onChange={(e) =>
                        setCommercial({ ...commercial, [key]: e.target.value })
                      }
                      className="w-full h-9 bg-surface-container-lowest pl-12 pr-3 font-code-sm text-sm font-bold text-on-surface rounded border border-outline-variant/50 focus:outline-none focus:border-primary"
                    />
                  </div>
                </div>
              ))}

              <div className="p-space-md bg-surface-container-low rounded flex flex-col gap-1.5 border border-outline-variant/30">
                <label className="font-label-sm text-label-sm text-on-surface font-semibold flex items-center justify-between">
                  <span>Yearly maintenance</span>
                  <span className="font-code-sm text-xs text-outline">
                    Lifetime plans, after year 1
                  </span>
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="1"
                    min="0"
                    max="100"
                    aria-label="Yearly maintenance, percent of the licence price"
                    value={commercial.annual_maintenance_pct}
                    onChange={(e) =>
                      setCommercial({
                        ...commercial,
                        annual_maintenance_pct:
                          parseInt(e.target.value, 10) || 0,
                      })
                    }
                    className="w-full h-9 bg-surface-container-lowest px-3 font-code-sm text-sm font-bold text-on-surface rounded border border-outline-variant/50 focus:outline-none focus:border-primary"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 font-code-sm text-xs text-outline font-bold">
                    %
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Section 2: Founding Member Campaign Allocation */}
          <div className="bg-surface-container-lowest p-space-lg rounded shadow-sm flex flex-col gap-space-md">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm pb-space-xs border-b border-surface-container">
              <div className="flex items-center gap-space-xs">
                <span className="material-symbols-outlined text-secondary text-[22px]">
                  workspace_premium
                </span>
                <div>
                  <h2 className="font-title-md text-title-md text-on-surface font-bold">
                    Founding offer
                  </h2>
                  <p className="font-body-xs text-body-xs text-outline">
                    Places taken are counted from the labs on a founding plan.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTotpError(null);
                  setTotpSection("founding");
                }}
                className="h-8 px-space-md bg-primary text-on-primary font-label-sm text-label-sm font-bold rounded hover:bg-primary/90 transition-colors shadow-sm flex items-center gap-1 self-start sm:self-auto"
              >
                <span className="material-symbols-outlined text-[16px]">
                  save
                </span>
                <span>Save offer</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-space-lg items-center pt-2">
              <div className="flex items-center justify-between p-space-md bg-surface-container-low rounded border border-outline-variant/30">
                <div className="flex flex-col">
                  <span className="font-title-sm text-title-sm font-bold text-on-surface">
                    Offer is on
                  </span>
                  <span className="font-body-xs text-body-xs text-outline">
                    Whether LabFlow is offering founding places now.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setFounding({ ...founding, enabled: !founding.enabled })
                  }
                  className={`w-11 h-6 rounded-full relative transition-colors cursor-pointer ${
                    founding.enabled
                      ? "bg-primary"
                      : "bg-surface-container-high"
                  }`}
                >
                  <span
                    className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all shadow-xs ${
                      founding.enabled ? "right-1" : "left-1"
                    }`}
                  />
                </button>
              </div>

              <div className="p-space-md bg-surface-container-low rounded border border-outline-variant/30 flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="font-title-sm text-title-sm font-bold text-on-surface">
                    Places
                  </span>
                  <span className="font-code-sm text-xs font-bold text-primary">
                    {founding.slots_used} of {founding.slots_total} taken
                  </span>
                </div>
                <div className="w-full bg-surface-container-high h-2 rounded-full overflow-hidden my-1">
                  <div
                    className="bg-primary h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.min(100, (founding.slots_used / Math.max(1, founding.slots_total)) * 100)}%`,
                    }}
                  />
                </div>
                <span className="font-body-xs text-body-xs text-outline">
                  {Math.max(0, founding.slots_total - founding.slots_used)} left
                </span>
              </div>
            </div>
          </div>

          {/* Section 3: Platform Availability & Orchestration Toggles */}
          <div className="bg-surface-container-lowest p-space-lg rounded shadow-sm flex flex-col gap-space-md">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm pb-space-xs border-b border-surface-container">
              <div className="flex items-center gap-space-xs">
                <span className="material-symbols-outlined text-primary text-[22px]">
                  toggle_on
                </span>
                <div>
                  <h2 className="font-title-md text-title-md text-on-surface font-bold">
                    Switches for every lab
                  </h2>
                  <p className="font-body-xs text-body-xs text-outline">
                    New labs, and maintenance mode.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTotpError(null);
                  setTotpSection("toggles");
                }}
                className="h-8 px-space-md bg-primary text-on-primary font-label-sm text-label-sm font-bold rounded hover:bg-primary/90 transition-colors shadow-sm flex items-center gap-1 self-start sm:self-auto"
              >
                <span className="material-symbols-outlined text-[16px]">
                  save
                </span>
                <span>Save switches</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-space-md pt-2">
              <div className="flex items-center justify-between p-space-md bg-surface-container-low rounded border border-outline-variant/30">
                <div className="flex flex-col">
                  <span className="font-title-sm text-title-sm font-bold text-on-surface">
                    Allow New Tenant Provisioning
                  </span>
                  <span className="font-body-xs text-body-xs text-outline">
                    When off, nobody can create a new lab, from this console or
                    through the API.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setToggles({
                      ...toggles,
                      new_signups_enabled: !toggles.new_signups_enabled,
                    })
                  }
                  className={`w-11 h-6 rounded-full relative transition-colors cursor-pointer ${
                    toggles.new_signups_enabled
                      ? "bg-primary"
                      : "bg-surface-container-high"
                  }`}
                >
                  <span
                    className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all shadow-xs ${
                      toggles.new_signups_enabled ? "right-1" : "left-1"
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between p-space-md bg-surface-container-low rounded border border-outline-variant/30">
                <div className="flex flex-col">
                  <span className="font-title-sm text-title-sm font-bold text-on-surface">
                    Platform Maintenance Mode
                  </span>
                  <span className="font-body-xs text-body-xs text-error font-semibold">
                    Warning: every lab can read but not save until this is off.
                    Patient report links keep working.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setToggles({
                      ...toggles,
                      maintenance_mode: !toggles.maintenance_mode,
                    })
                  }
                  className={`w-11 h-6 rounded-full relative transition-colors cursor-pointer ${
                    toggles.maintenance_mode
                      ? "bg-error"
                      : "bg-surface-container-high"
                  }`}
                >
                  <span
                    className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all shadow-xs ${
                      toggles.maintenance_mode ? "right-1" : "left-1"
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* TOTP Confirmation Modal */}
      <TotpConfirmModal
        isOpen={Boolean(totpSection)}
        title="Save settings"
        description="This affects every lab. Enter your 6-digit code to save it."
        confirmLabel="Save"
        isLoading={saving}
        error={totpError}
        onConfirm={handleSave}
        onCancel={() => setTotpSection(null)}
      />
    </div>
  );
}
