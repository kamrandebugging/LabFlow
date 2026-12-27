import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { formatDate, formatDateTime } from "../../lib/format";
import { operatorRoleLabel } from "./operatorRoles";
import { platformService } from "./platformService";
import { TotpConfirmModal } from "./TotpConfirmModal";
import type {
  LabOwnerUserItem,
  PlatformTeamMember,
  PlatformUserInviteItem,
} from "./types";

/** What each kind of operator may do (Doc 04 §8). */
const ROLE_OPTIONS = [
  ["support", "Support: can look, cannot change"],
  ["admin", "Admin: runs labs and payments"],
  ["super_admin", "Super admin: everything"],
] as const;

function LastLogin({ at }: { at: string | null }): ReactNode {
  return at ? formatDateTime(at) : "Never";
}

export function UsersScreen() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [labOwners, setLabOwners] = useState<LabOwnerUserItem[]>([]);
  const [platformTeam, setPlatformTeam] = useState<PlatformTeamMember[]>([]);
  const [invitations, setInvitations] = useState<PlatformUserInviteItem[]>([]);

  const [search, setSearch] = useState("");

  // Invite Operator modal
  const [inviteModalOpen, setInviteModalOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("support");
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Disable modal
  const [userToDisable, setUserToDisable] = useState<PlatformTeamMember | null>(
    null,
  );
  const [disableLoading, setDisableLoading] = useState(false);
  const [disableError, setDisableError] = useState<string | null>(null);

  const loadUsers = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await platformService.listUsers();
      setLabOwners(res.lab_owners);
      setPlatformTeam(res.platform_team);
      setInvitations(res.invitations);
    } catch (e: unknown) {
      setError(
        e instanceof Error ? e.message : "Failed to load users directory.",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const filteredOwners = useMemo(() => {
    if (!search.trim()) return labOwners;
    const q = search.toLowerCase();
    return labOwners.filter(
      (o) =>
        o.owner_name.toLowerCase().includes(q) ||
        o.owner_email.toLowerCase().includes(q) ||
        o.lab_name.toLowerCase().includes(q) ||
        o.lab_slug.toLowerCase().includes(q) ||
        o.owner_phone.toLowerCase().includes(q),
    );
  }, [labOwners, search]);

  const handleInviteConfirm = async (totpCode: string) => {
    try {
      setInviteLoading(true);
      setInviteError(null);
      const res = await platformService.invitePlatformUser(
        inviteEmail.trim(),
        inviteRole,
        totpCode,
      );
      setInviteModalOpen(false);
      setInviteEmail("");
      setSuccess(res.detail || "Platform operator invitation created.");
      loadUsers();
    } catch (e: unknown) {
      setInviteError(e instanceof Error ? e.message : "Invitation failed.");
    } finally {
      setInviteLoading(false);
    }
  };

  const handleDisableConfirm = async (totpCode: string) => {
    if (!userToDisable) return;
    try {
      setDisableLoading(true);
      setDisableError(null);
      const res = await platformService.disablePlatformUser(
        userToDisable.id,
        totpCode,
      );
      setUserToDisable(null);
      setSuccess(res.detail || "Account status updated.");
      loadUsers();
    } catch (e: unknown) {
      setDisableError(
        e instanceof Error ? e.message : "Account update failed.",
      );
    } finally {
      setDisableLoading(false);
    }
  };

  return (
    <div className="flex flex-col w-full gap-space-lg">
      {/* Top Utility Context Bar */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-space-md pb-space-xs">
        <div className="flex flex-col gap-space-2xs">
          <div className="flex items-center gap-space-xs text-outline font-label-sm text-label-sm uppercase tracking-wider">
            <span>Platform</span>
            <span className="material-symbols-outlined text-[14px]">
              chevron_right
            </span>
            <span className="text-primary font-bold">Users</span>
          </div>
          <h1 className="font-headline-xl text-headline-xl text-on-surface tracking-tight font-extrabold">
            Users
          </h1>
          <p className="font-body-md text-body-md text-on-surface-variant max-w-3xl">
            The Owner of every lab, and the LabFlow operators who can open this
            console.
          </p>
        </div>

        {/* Quick Search Field */}
        <div className="flex items-center gap-space-sm w-full lg:w-96">
          <div className="relative w-full">
            <span className="material-symbols-outlined absolute left-space-sm top-1/2 -translate-y-1/2 text-outline text-[18px]">
              person_search
            </span>
            <input
              type="text"
              placeholder="Search by owner, email, lab or phone"
              aria-label="Search lab owners"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full h-9 bg-surface-container-lowest pl-8 pr-space-md rounded font-body-sm text-body-sm text-on-surface placeholder:text-outline shadow-sm border border-outline-variant/30 focus:outline-none focus:bg-surface-container-low transition-colors"
            />
          </div>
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

      {/* Part A: Laboratory Owner Accounts Table */}
      <div className="bg-surface-container-lowest p-space-lg rounded shadow-sm flex flex-col gap-space-md">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm pb-space-xs border-b border-surface-container">
          <div className="flex items-center gap-space-xs">
            <span className="material-symbols-outlined text-primary text-[22px]">
              medical_services
            </span>
            <div>
              <h2 className="font-title-md text-title-md text-on-surface font-bold">
                Lab owners
              </h2>
              <p className="font-body-xs text-body-xs text-outline">
                The contact given when the lab was created. Other staff are seen
                only inside their own lab.
              </p>
            </div>
          </div>
          <span className="font-code-sm text-code-sm bg-surface-container-high text-on-surface-variant px-2 py-0.5 rounded font-bold">
            {filteredOwners.length}{" "}
            {filteredOwners.length === 1 ? "lab owner" : "lab owners"}
          </span>
        </div>

        {loading ? (
          <div className="p-12 text-center text-outline">
            <span className="inline-block w-6 h-6 border-2 border-primary/20 border-t-primary rounded-full animate-spin mb-2" />
            <p className="font-body-sm text-body-sm">Loading…</p>
          </div>
        ) : filteredOwners.length === 0 ? (
          <div className="p-8 text-center text-outline">
            <p className="font-body-sm text-body-sm">No lab owner matches.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-low h-9 font-label-sm text-label-sm text-outline uppercase tracking-wider">
                  <th className="px-3 py-1 font-semibold">Owner</th>
                  <th className="px-3 py-1 font-semibold">Lab</th>
                  <th className="px-3 py-1 font-semibold">WhatsApp / Phone</th>
                  <th className="px-3 py-1 font-semibold">Status</th>
                  <th className="px-3 py-1 font-semibold">Last login (PKT)</th>
                  <th className="px-3 py-1 font-semibold text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container-high font-body-sm text-body-sm text-on-surface">
                {filteredOwners.map((owner) => {
                  const isActive = owner.status === "active";

                  return (
                    <tr
                      key={owner.id}
                      className="h-12 hover:bg-surface-container-low transition-colors"
                    >
                      <td className="px-3 py-2">
                        <div className="flex flex-col">
                          <span className="font-title-sm text-title-sm font-bold text-on-surface">
                            {owner.owner_name || "Not configured"}
                          </span>
                          <span className="font-code-sm text-code-sm text-outline">
                            {owner.owner_email || "Not configured"}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-col">
                          <Link
                            to={`/platform/tenants/${owner.id}`}
                            className="font-medium text-on-surface hover:text-primary transition-colors flex items-center gap-1"
                          >
                            <span>{owner.lab_name}</span>
                            <span className="material-symbols-outlined text-[14px] text-outline">
                              launch
                            </span>
                          </Link>
                          <span className="font-code-sm text-code-sm text-outline">
                            {owner.lab_slug}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        {owner.owner_phone ? (
                          <a
                            href={`https://wa.me/${owner.owner_phone.replace(/\D/g, "")}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-primary hover:underline font-code-sm font-semibold"
                          >
                            <span className="material-symbols-outlined text-[16px]">
                              chat
                            </span>
                            <span>{owner.owner_phone}</span>
                          </a>
                        ) : (
                          <span className="text-outline font-code-sm">
                            Not configured
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {isActive ? (
                          <span className="px-2 py-0.5 bg-primary-fixed text-on-primary-fixed font-label-sm text-label-sm font-bold uppercase rounded">
                            ACTIVE
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 bg-error-container text-on-error-container font-label-sm text-label-sm font-bold uppercase rounded">
                            {owner.status.toUpperCase()}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-code-sm text-outline">
                        {owner.last_login_known ? (
                          <LastLogin at={owner.last_login} />
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-1 justify-end">
                          <Link
                            to={`/platform/tenants/${owner.id}`}
                            className="h-7 px-2.5 bg-surface-container-low hover:bg-surface-container text-on-surface font-label-sm text-label-sm rounded transition-colors flex items-center gap-1"
                          >
                            <span>Open lab</span>
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Part B: Platform Internal Team */}
      <div className="bg-surface-container-lowest p-space-lg rounded shadow-sm flex flex-col gap-space-md">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-sm pb-space-xs border-b border-surface-container">
          <div className="flex items-center gap-space-xs">
            <span className="material-symbols-outlined text-primary text-[22px]">
              admin_panel_settings
            </span>
            <div>
              <h2 className="font-title-md text-title-md text-on-surface font-bold">
                Platform operators
              </h2>
              <p className="font-body-xs text-body-xs text-outline">
                LabFlow staff who can sign in to this console.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setInviteError(null);
              setInviteModalOpen(true);
            }}
            className="h-8 px-space-md bg-primary text-on-primary font-label-sm text-label-sm font-bold rounded hover:bg-primary/90 transition-colors flex items-center gap-1 self-start sm:self-auto shadow-sm"
          >
            <span className="material-symbols-outlined text-[16px]">
              person_add
            </span>
            <span>Invite operator</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface-container-low h-9 font-label-sm text-label-sm text-outline uppercase tracking-wider">
                <th className="px-3 py-1 font-semibold">Operator</th>
                <th className="px-3 py-1 font-semibold">Role</th>
                <th className="px-3 py-1 font-semibold">2FA</th>
                <th className="px-3 py-1 font-semibold">Status</th>
                <th className="px-3 py-1 font-semibold">Last login (PKT)</th>
                <th className="px-3 py-1 font-semibold">Added</th>
                <th className="px-3 py-1 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-container-high font-body-sm text-body-sm text-on-surface">
              {platformTeam.map((u) => {
                const isSuper = u.role === "super_admin";

                return (
                  <tr
                    key={u.id}
                    className="h-12 hover:bg-surface-container-low transition-colors"
                  >
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-space-sm">
                        <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-on-primary font-bold">
                          {u.email[0]?.toUpperCase() || "U"}
                        </div>
                        <div className="flex flex-col">
                          <span className="font-title-sm text-title-sm font-bold text-on-surface">
                            {u.email.split("@")[0]}
                          </span>
                          <span className="font-code-sm text-code-sm text-outline">
                            {u.email}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      {isSuper ? (
                        <span className="px-2 py-0.5 bg-primary text-on-primary font-code-sm text-[11px] font-bold uppercase rounded">
                          {operatorRoleLabel(u.role)}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 bg-surface-container-high text-on-surface-variant font-code-sm text-[11px] font-bold uppercase rounded">
                          {operatorRoleLabel(u.role)}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {u.totp_enabled ? (
                        <span className="inline-flex items-center gap-1 text-primary font-body-xs font-semibold">
                          <span className="material-symbols-outlined text-[16px]">
                            verified_user
                          </span>
                          <span>On</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-error font-body-xs font-semibold">
                          <span className="material-symbols-outlined text-[16px]">
                            warning
                          </span>
                          <span>Not set up yet</span>
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {u.is_active ? (
                        <span className="px-2 py-0.5 bg-primary-fixed text-on-primary-fixed font-label-sm text-label-sm font-bold uppercase rounded">
                          ACTIVE
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 bg-error-container text-on-error-container font-label-sm text-label-sm font-bold uppercase rounded">
                          DISABLED
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2 font-code-sm text-outline">
                      <LastLogin at={u.last_login} />
                    </td>
                    <td className="px-3 py-2 font-code-sm text-outline">
                      {formatDate(u.created_at)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {!isSuper && u.is_active && (
                        <button
                          type="button"
                          onClick={() => setUserToDisable(u)}
                          className="h-7 px-2.5 bg-surface-container-high hover:bg-error-container hover:text-on-error-container text-on-surface-variant font-label-sm text-label-sm rounded transition-colors"
                        >
                          Disable
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Pending Invitations */}
        {invitations.length > 0 && (
          <div className="mt-space-md pt-space-md border-t border-surface-container flex flex-col gap-space-xs">
            <span className="font-label-sm text-label-sm text-outline uppercase tracking-wider font-semibold">
              Pending Operator Invitations ({invitations.length})
            </span>
            <div className="divide-y divide-surface-container-high">
              {invitations.map((inv) => (
                <div
                  key={inv.id}
                  className="py-2 flex flex-wrap items-center justify-between gap-x-space-sm text-body-sm"
                >
                  <div className="flex items-center gap-space-sm font-code-sm">
                    <span className="material-symbols-outlined text-outline text-[18px]">
                      mail
                    </span>
                    <span className="font-semibold">{inv.email}</span>
                    <span className="px-1.5 py-0.5 bg-surface-container-high rounded text-xs text-on-surface-variant uppercase">
                      {operatorRoleLabel(inv.role)}
                    </span>
                  </div>
                  <span className="font-code-sm text-xs text-outline">
                    Invited {formatDate(inv.created_at)}, expires{" "}
                    {formatDateTime(inv.expires_at)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <TotpConfirmModal
        isOpen={inviteModalOpen}
        title="Invite operator"
        description="They get an email with a link to set their password, and must set up 2FA before they can change anything."
        confirmLabel="Send invitation"
        confirmDisabled={!inviteEmail.trim()}
        isLoading={inviteLoading}
        error={inviteError}
        onConfirm={handleInviteConfirm}
        onCancel={() => setInviteModalOpen(false)}
      >
        <label className="flex flex-col gap-1 font-label-sm text-label-sm text-on-surface font-semibold">
          Work email *
          <input
            type="email"
            autoComplete="off"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            className="w-full h-9 bg-surface-container-low px-3 font-code-sm text-code-sm text-on-surface rounded border border-outline-variant/60 focus:outline-none focus:border-primary"
          />
        </label>
        <label className="flex flex-col gap-1 font-label-sm text-label-sm text-on-surface font-semibold">
          Role *
          <select
            value={inviteRole}
            onChange={(e) => setInviteRole(e.target.value)}
            className="w-full h-9 bg-surface-container-low px-2 font-body-sm text-body-sm text-on-surface rounded border border-outline-variant/60 focus:outline-none focus:border-primary cursor-pointer"
          >
            {ROLE_OPTIONS.map(([role, label]) => (
              <option key={role} value={role}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </TotpConfirmModal>

      {/* Disable TOTP Modal */}
      <TotpConfirmModal
        isOpen={Boolean(userToDisable)}
        title="Disable operator"
        description={`${userToDisable?.email} is signed out and can no longer open this console. Enter your 6-digit code to confirm.`}
        confirmLabel="Disable operator"
        confirmVariant="danger"
        isLoading={disableLoading}
        error={disableError}
        onConfirm={handleDisableConfirm}
        onCancel={() => setUserToDisable(null)}
      />
    </div>
  );
}
