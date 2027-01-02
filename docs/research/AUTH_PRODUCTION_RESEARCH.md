# LabFlow AUTH — Production Research Report

> Research only; no code was changed for this report. LabFlow claims were verified against `main` @ `2fb9638bcdd7fc73dac185f57702517f08e3b4dc` (Merge PR #85) and cite file paths. External claims cite source numbers `[S#]` from §2. Companion: `AUTH_RESEARCH_WORKLOG.md` (same source numbers).

## 1. Executive summary

- LabFlow's core AUTH shape — schema-per-tenant isolation, 15-minute JWT access, 7-day rotating refresh in an HttpOnly cookie, Redis sessions, TOTP + step-up, five roles, deny-by-default central role policy, separate platform-operator identity — is aligned with documented production practice, and its token lifetimes are stricter than Auth0/Okta defaults [S14][S16][S54].
- Physical schema isolation is stronger than the logical "organization claim + query scoping" model every major identity vendor uses [S13][S19][S21]; LabFlow's gaps versus vendors are enterprise features (per-tenant SSO/SAML, SCIM, JIT provisioning), not core isolation.
- The urgent items are not architectural: they are the already-known defects in §6 (frontend logout not revoking the server session, Pathologist TOTP not backend-enforced, dead activation link, undelivered platform reset token, challenge token in URL, branch-scope drift). All 10 known gaps were confirmed in code at this HEAD; none had changed since the brief.
- Refresh-token rotation with family-wide reuse revocation and security-event logging is the production norm [S14][S16][S43]; LabFlow implements rotation/reuse handling, and should ensure reuse is audit-logged/alertable.
- TOTP is low-assurance, non-phishing-resistant MFA [S44]; NIST AAL2 expects a phishing-resistant option to be offered [S1]. Passkeys/WebAuthn for Owner and platform-operator accounts are the documented upgrade path, with recovery design first [S45][S46][S59][S61].
- Authorization should stay RBAC for now, run like a policy engine: one decision layer, explicit forbids, exhaustive negative tests [S28][S32]. Zanzibar/ReBAC [S24][S33][S35][S60] is a future option only if object-level sharing becomes a product requirement.
- Credential defense must be layered (edge + app + anomaly response), with separate per-username and per-IP throttling and breached-password screening [S26][S47][S48][S29][S30].
- Integration credentials (n8n, WhatsApp, partner/report links) should be scoped, revocable, identifiable and leak-detectable, never one super-key [S27][S25][S53].
- Support/impersonation access, if ever added, must be actor-attributed, time-boxed and auditable — never silent login-as [S22][S51].
- 66 sources were logged (standards, vendor docs, engineering blogs, book previews/excerpts, guides, 11 YouTube talks consumed via caption transcripts); 11 are snippet-only due to HTTP 429 rate limits and are marked as such wherever cited.

## 2. Method and source log

**Method.** Six parallel research clusters (standards; identity vendors; big-tech practices; YouTube talks/courses; books/long-form guides; cross-cutting topics) searched the web and opened primary sources where possible. YouTube videos were consumed via caption transcripts fetched with yt-dlp (head/middle/tail + keyword-context sampling — never claimed as "watched"). Books were used only where a publisher preview, official excerpt, free ebook or open chapter was actually readable; nothing is quoted from memory. LabFlow claims were spot-verified in code on `main` @ `2fb9638`; the brief (`labflow-claude-brief-auth.md` §2/§2.8) was treated as a starting point, code as truth. Full activity, failures and dead ends are in the work log. HTTP 429 rate limits during browsing left some pages snippet-only; those rows say so and support only limited claims.

| # | Title | Author/Org | Type | Date | URL | How consumed |
|---|---|---|---|---|---|---|
| S1 | NIST SP 800-63B (Digital Identity Guidelines, Authentication & Authenticator Mgmt) | NIST | Standard, Rev. 4 | Jul 2025 (page 26 Aug 2025) | https://pages.nist.gov/800-63-4/sp800-63b.html | Excerpt read (lines 0–204/3712) + suite landing in full |
| S2 | OWASP Application Security Verification Standard (ASVS) | OWASP | Verification standard | v5.0.0, 30 May 2025 | https://asvs.owasp.org/ | Landing page in full; chapters not opened |
| S3 | Authentication Cheat Sheet | OWASP | Cheat sheet (living) | No date shown; accessed 11 Dec 2026 | https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html | Excerpt read (0–234/663) |
| S4 | Session Management Cheat Sheet | OWASP | Cheat sheet (living) | No date shown | https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html | Excerpt read (0–179/727) |
| S5 | Multifactor Authentication Cheat Sheet | OWASP | Cheat sheet (living) | No date shown | https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html | Excerpt read (0–283/805) |
| S6 | JSON Web Token Cheat Sheet | OWASP | Cheat sheet (living) | No date verified | https://cheatsheetseries.owasp.org/cheatsheets/JSON_Web_Token_Cheat_Sheet.html | Snippet only (429) |
| S7 | SAML Security Cheat Sheet | OWASP | Cheat sheet (living) | No date shown | https://cheatsheetseries.owasp.org/cheatsheets/SAML_Security_Cheat_Sheet.html | Excerpt read (0–256/485) |
| S8 | Best Current Practice for OAuth 2.0 Security (RFC 9700/BCP 240) | IETF | RFC | Jan 2025 | https://www.rfc-editor.org/rfc/rfc9700.txt | Excerpt read (0–513/4670) |
| S9 | The OAuth 2.1 Authorization Framework (draft-ietf-oauth-v2-1-13) | IETF OAuth WG | Internet-Draft (not an RFC) | 28 May 2025 | https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/13/ | Snippet only (429) |
| S10 | OpenID Connect Core 1.0 (errata set 2) | OpenID Foundation | Final specification | 15 Dec 2023 | https://openid.net/specs/openid-connect-core-1_0.html | Excerpt read (0–578/11108) |
| S11 | WebAuthn Level 3 Is Now a W3C Recommendation | FIDO Alliance | Announcement (secondary) | Rec. 25 Aug 2026 per snippet | https://fidoalliance.org/webauthn-level-3-is-now-a-w3c-recommendation/ | Snippet only (429) |
| S12 | SCIM Core Schema / Protocol (RFC 7643/7644) | IETF SCIM WG | RFCs | Sep 2015 per snippet | https://www.rfc-editor.org/rfc/rfc7643 and https://www.rfc-editor.org/rfc/rfc7644 | Snippet only |
| S13 | Multi-Tenant SaaS Apps with Auth0 Organizations — Part One | Auth0 (Okta) | Vendor blog | 9 Oct 2026 | https://auth0.com/blog/multi-tenant-saas-apps-with-auth0-organizations-part-one/ | Read in full |
| S14 | Configure Refresh Token Rotation | Auth0 | Vendor docs | Updated 12 Nov 2026 | https://auth0.com/docs/secure/tokens/refresh-tokens/configure-refresh-token-rotation | Read in full |
| S15 | Add Step-up Authentication | Auth0 | Vendor docs (dev mirror) | No date shown; possibly stale | https://dev.auth0.com/docs/secure/multi-factor-authentication/step-up-authentication | Read in full |
| S16 | Refresh access tokens and rotate refresh tokens | Okta | Vendor docs | No date shown | https://developer.okta.com/docs/guides/refresh-tokens/main | Excerpt read (0–262/290) |
| S17 | Support for CIAM and Multi-tenancy (Keycloak Organizations) | Keycloak project | Project blog | 20 Jun 2024 (tech preview then) | https://www.keycloak.org/2024/06/announcement-keycloak-organizations | Read in full |
| S18 | Server Administration Guide | Keycloak project | Project docs (nightly) | No date shown | https://www.keycloak.org/docs/nightly/server_admin/ | Excerpt read (0–363/26953) |
| S19 | Users and Organizations – AuthKit | WorkOS | Vendor docs | 11 Dec 2026 (page metadata) | https://workos.com/docs/authkit/users-organizations | Read in full |
| S20 | Model your B2B SaaS with organizations | WorkOS | Vendor blog | No date shown; older guidance | https://workos.com/blog/model-your-b2b-saas-with-organizations | Excerpt read (0–309/448) |
| S21 | Set up Organization-level SAML and OIDC for B2B/B2C apps | Clerk | Vendor docs | Updated 10 Dec 2026 | https://clerk.com/docs/guides/organizations/add-members/sso | Read in full |
| S22 | User impersonation | Clerk | Vendor docs | Updated 10 Dec 2026 | https://clerk.com/docs/guides/users/impersonation | Read in full |
| S23 | SCIM Overview | Stytch | Vendor docs | Updated 16 Nov 2026 | https://stytch.com/docs/multi-tenant-auth/enterprise-ready/scim/overview | Read in full |
| S24 | Zanzibar: Google's Consistent, Global Authorization System | Pang et al., Google | USENIX ATC paper | Jul 2019 | https://www.usenix.org/system/files/atc19-pang.pdf | Excerpt read (0–294/1515) |
| S25 | Behind GitHub's new authentication token formats | GitHub | Engineering blog | 5 Apr 2021, upd. 10 May 2023 | https://blog.github.com/engineering/behind-githubs-new-authentication-token-formats/ | Read in full |
| S26 | A safer Internet with Cloudflare (threat intel, ATO defense) | Cloudflare | Engineering blog | Not shown; references Jun 2024 | https://blog.cloudflare.com/a-safer-internet-with-cloudflare | Excerpt read (0–198/264) |
| S27 | Upgrading your Stripe plugin security | Stripe | Developer blog | 19 Sep 2024 | https://stripe.dev/blog/upgrading-your-stripe-plugin-security | Read in full |
| S28 | How we built Cedar with automated reasoning and differential testing | Amazon Science/AWS | Engineering blog | 10 May 2023, upd. 6 Apr 2024 | https://www.amazon.science/blog/how-we-built-cedar-with-automated-reasoning-and-differential-testing | Read in full |
| S29 | Proactive Measures Against Password Breaches and Cookie Hijacking | Slack Engineering | Engineering blog | Date unverified in fetch | https://slack.engineering/proactive-measures-against-password-breaches-and-cookie-hijacking/ | Snippet only (429) |
| S30 | Building Slack's Anomaly Event Response | Slack Engineering | Engineering blog | Date unverified in fetch | https://slack.engineering/building-slacks-anomaly-event-response/ | Snippet only (429) |
| S31 | How to Implement a Secure Central Authentication Service in Six Steps | Shopify Engineering | Engineering blog | Older/foundational; date unverified | https://shopify.engineering/implement-secure-central-authentication-service-six-steps | Snippet only (429) |
| S32 | Attribute-Based Access Control at Uber | Uber Engineering | Engineering blog | Date unverified in fetch | https://www.uber.com/uy/en/blog/attribute-based-access-control-at-uber/ | Snippet only (429) |
| S33 | Concepts | OpenFGA project | Documentation (living) | No fixed date | https://openfga.dev/docs/concepts | Snippet only (429) |
| S34 | Google Workspace passkeys security innovation | Google Workspace | Product/security blog | 2023 rollout era; exact date unverified | https://workspace.google.com/blog/product-announcements/major-security-innovation-passkeys | Snippet only (429) |
| S35 | Relationships (SpiceDB concepts) | AuthZed | Documentation (living) | No date shown | https://authzed.com/docs/spicedb/concepts/relationships | Snippet only |
| S36 | OAuth 2 in Action, Chapter 2 preview | Manning | Book preview (overview+FAQ, not full prose) | Not shown on preview | https://www.manning.com/preview/oauth-2-in-action/chapter-2 | Preview page read in full (weak) |
| S37 | API Security in Action, Chapters 1–2 excerpts | Neil Madden, Manning | Book excerpt | Ch. pages 22 Apr 2020; book 2021 | https://livebook.manning.com/book/api-security-starter/chapter-1 and https://livebook.manning.com/book/api-security-starter/chapter-2 | Excerpts read (headings/openings only; weak) |
| S38 | Web Application Security, Chapter 2 preview | Andrew Hoffman, O'Reilly | Book preview | 4 Mar 2020 (1st ed.) | https://www.oreilly.com/library/view/web-application-security/9781492053101/ch02.html | Preview excerpt read (weak) |
| S39 | The Tangled Web, Chapter 11 preview | Michal Zalewski, No Starch | Book preview | 19 Nov 2011 | https://www.oreilly.com/library/view/the-tangled-web/9781593273880/ch11.html | Preview excerpt read (weak) |
| S40 | Authentication Survival Guide (free ebook) | João Angelo, Auth0 | Free ebook v1.0 | 2017 | https://assets.ctfassets.net/2ntc334xpx65/6CTKUiISqs08Kga28Auqku/a87fc0d765fb8c18280afffe26aece64/authentication-survival-guide.pdf | Excerpt read (0–492/1646) |
| S41 | Multifactor authentication (MFA) | The Copenhagen Book | Open guide | No date shown | https://copenhagen.pilcrowonpaper.com/mfa | Read in full |
| S42 | OAuth 2 Simplified | Aaron Parecki | Long-form guide (living) | No date shown | https://aaronparecki.com/oauth-2-simplified/ | Excerpt read (0–353/519) |
| S43 | Refresh Token Rotation | Auth0 | Vendor docs/guide | Updated 28 Jan 2026 | https://auth0.com/docs/secure/tokens/refresh-tokens/refresh-token-rotation | Read in full |
| S44 | Multi-factor authentication deployment guide | Okta | Whitepaper (vendor) | Jan 2023 | https://www.okta.com/sites/default/files/2026-03/Okta-MFA-Deployment-Guide.pdf | Excerpt read (0–450/911) |
| S45 | FIDO Alliance Passkey Index launch | FIDO Alliance/Liminal | Industry index/press release | 14 Oct 2025, upd. 29 Apr 2026 | https://fidoalliance.org/fido-alliance-launches-passkey-index-revealing-significant-passkey-uptake-and-business-benefits/ | Read in full |
| S46 | UK Businesses Should Adopt Passkeys and Test Recovery | Compare the Cloud (synthesizing NCSC/FIDO) | Guidance synthesis (secondary) | 21 Nov 2026 | https://www.comparethecloud.net/opinions/needs-edit-uk-businesses-should-start-replacing-passwords-with-passkeys | Read in full |
| S47 | Bot Management and Anti-Automation Cheat Sheet | OWASP | Cheat sheet (living) | No date shown | https://cheatsheetseries.owasp.org/cheatsheets/Bot_Management_and_Anti-Automation_Cheat_Sheet.html | Excerpt read (0–306/396) |
| S48 | Validating Leaked Passwords with k-Anonymity | Cloudflare (with HIBP) | Engineering blog (foundational) | 2018-era content; date not shown | https://blog.cloudflare.com/validating-leaked-passwords-with-k-anonymity | Excerpt read (0–220/247) |
| S49 | How to add SSO and SAML to my SaaS Product — Part 2 | Clerk | Vendor guide | Last verified 17 Aug 2026 per page | https://clerk.com/articles/how-to-add-sso-and-saml-to-my-saas-product-2 | Excerpt read (0–175/304) |
| S50 | SCIM directory sync: A deep dive into deprovisioning | WorkOS | Vendor blog | No date shown; recent per index | https://workos.com/blog/scim-directory-sync-deprovisioning-deep-dive | Excerpt read (0–302/366) |
| S51 | Support Impersonation in Multi-Tenant SaaS (design article) | Developers.dev | Design article (not a standard) | No date shown | https://www.developers.dev/tech-talk/support-impersonation-in-multi-tenant-saas-a-tech-lead-s-design-for-consent-scoping-and-verified-revocation.html | Excerpt read (0–231/584) |
| S52 | JWT Key Rotation & Revocation: KID, JWKS, Safe Rollover | YeshBe | Practical guide | No date shown | https://yeshbe.com/blog/jwt-key-rotation-and-revocation-kid-jwks-rollover | Excerpt read (0–257/314) |
| S53 | Machine-to-Machine (M2M) Authentication | Maria Shimkovska, SuperTokens | Engineering guide | 18 Mar 2025, upd. 2 Nov 2026 | https://supertokens.com/blog/machine-to-machine-authentication | Excerpt read (0–305/561) |
| S54 | Session Management: JWTs vs Opaque Tokens, and How to Pick | Deepak Gupta (CIAM Compass) | Architecture guide | Updated 7 May 2026 | https://guptadeepak.com/ciam-compass/guides/session-management-jwts-vs-opaque-tokens/ | Read in full |
| S55 | Audit Log Retention and SIEM Export | Security Boulevard | Guidance article | Sep 2026 (URL-dated) | https://securityboulevard.com/2026/09/audit-log-retention-and-siem-export-what-enterprise-buyers-require/ | Excerpt read (0–242/368) |
| S56 | Breaking & Securing OAuth 2.0 in Frontends (YOW! 2025) | Philippe De Ryck / GOTO Conferences | YouTube conference talk, 40:39 | Uploaded 11 Mar 2026 | https://www.youtube.com/watch?v=oGktdQ45bTg | Transcript sampled (captions) |
| S57 | OAuth 2.0 and OpenID Connect (in plain English) | Nate Barbettini / OktaDev | YouTube lecture, 1:02:17 | Uploaded 5 Feb 2018 | https://www.youtube.com/live/996OiexHze0?pp=ugUEEgJlbg%3D%3D | Transcript sampled |
| S58 | Passkeys Pwned: Turning WebAuthn Against Itself (DEF CON 33) | Singh, Lin, Seetoh / DEFCONConference | YouTube conference talk, 33:39 | Uploaded 10 Oct 2025 | https://www.youtube.com/watch?v=GG4gAhbhPH8 | Transcript sampled |
| S59 | Going Passwordless: passkeys in ASP.NET Core (NDC Oslo 2026) | Maarten Balliauw / NDC Conferences | YouTube conference talk, 58:00 | Uploaded 24 Nov 2026 | https://www.youtube.com/watch?v=C9sS5CFoWx8 | Transcript sampled |
| S60 | How Google built a Consistent, Global Authorization System | Sohan Maheshwar / Cloud Native Summit Munich | YouTube conference talk, 30:46 | Uploaded 27 Jul 2025 | https://www.youtube.com/watch?v=mHDBsS9c9MM | Transcript sampled |
| S61 | Passkeys in Django (DjangoCon Europe 2025) | Tom Carrick / DjangoCon Europe | YouTube conference talk, 24:48 | Uploaded 5 Jun 2025 | https://www.youtube.com/watch?v=V28q8n3MBbk | Transcript sampled |
| S62 | Effective RBAC | Jordan Liggitt, Red Hat / CNCF | YouTube conference talk, 39:38 | Uploaded 15 Dec 2017 | https://www.youtube.com/watch?v=Nw1ymxcLIDI&pp=0gcJCS0MAYcqIYzv | Transcript sampled |
| S63 | WebAuthn 101 — Demystifying WebAuthn (Black Hat USA 2019) | Christian Brand / All Hacking Cons | YouTube conference talk, 26:27 | Uploaded 9 Jan 2022 | https://www.youtube.com/watch?v=xlgXhU7ZSO4 | Transcript sampled |
| S64 | Who Dis: The Right Way To Authenticate (DEF CON 27 Blue Team Village) | Lak Shmi Sudheer et al. / DEFCONConference | YouTube conference talk, 48:20 | Uploaded 13 Dec 2019 | https://www.youtube.com/watch?v=BE4xBwJOjkU | Transcript sampled |
| S65 | Backend Security: Everything You Need to Know | Sriniously | YouTube long-form course, 2:50:02 | Uploaded 14 Dec 2025 | https://www.youtube.com/watch?v=xB1C1xZZW4k | Transcript sampled (not full) |
| S66 | How Authenticator Apps Work Offline: TOTP & HOTP | Bits To Billions | YouTube lecture, 23:26 | Uploaded 27 Sep 2026 | https://www.youtube.com/watch?v=8MQML66759o | Transcript sampled |

## 3. The 10 production AUTH strategies

### Strategy 1 — Central identity + logical organizations (vendor B2B model)
- **What/who:** One identity store; each customer is an Organization with members, per-org IdP connections, metadata and org-scoped roles; tenant context travels as a token claim (`org_id`/`organization`) and the API scopes queries by it. Auth0 [S13], WorkOS [S19][S20], Clerk [S21], Stytch [S23], Keycloak Organizations inside a realm [S17]. Shopify's move from per-shop users to a central Identity service is the same lesson from the operator side (snippet-only) [S31].
- **How it works:** Login is scoped to an organization (often via email-domain home-realm discovery); switching tenant mints a new org-scoped token; membership lifecycle (pending/active/inactive) drives session revocation on deactivation [S19].
- **Strengths:** One credential per human across tenants; per-tenant SSO/SCIM/MFA policy; JIT provisioning; mature vendor implementation.
- **Weaknesses:** Isolation is logical — one missing `org_id` filter is a cross-tenant leak; depends on vendor availability/pricing if bought.
- **Fits when:** Users span multiple tenants, enterprise SSO is required, or auth is bought rather than built. LabFlow today is the opposite pole (Strategy 2); the transferable parts are membership lifecycle and per-tenant policy.

### Strategy 2 — Physical tenant isolation (schema/realm per tenant)
- **What/who:** Each tenant gets an isolated store: Keycloak realms each manage their own users/credentials/roles and are isolated from one another, with a master realm only for administration [S18]; LabFlow's django-tenants schema-per-tenant is the same family.
- **How it works:** Host/subdomain (or realm path) resolves the tenant before authentication; credentials exist only inside that tenant; operator identity lives outside all tenants.
- **Strengths:** Strongest blast-radius control; cross-tenant data leak requires breaking schema routing, not just forgetting a filter; per-tenant backup/restore/delete is natural.
- **Weaknesses:** Same human in two tenants = two credentials/passwords/TOTP enrolments; migrations and connection/schema count grow with tenants; no built-in federation.
- **Fits when:** Regulated/sensitive data (patient reports), many small tenants, self-hosted stack. This is LabFlow's current strategy and the research supports keeping it.

### Strategy 3 — Hybrid session: short JWT access + rotating refresh with reuse detection
- **What/who:** 5–15-minute JWT access token plus a rotating, server-tracked refresh token (7–30 days) with family-wide revocation on reuse. Auth0 [S14][S43], Okta [S16], architecture guides [S54], OAuth BCP direction [S8][S9].
- **How it works:** Every refresh exchange invalidates the presented token and issues a new pair; replay of an invalidated token revokes the whole family/grant and forces re-authentication, logged as a security event [S43][S16]. Small leeway/grace windows (Auth0 off by default; Okta 30s default, max 60s) tolerate concurrent exchanges [S14][S16]. Absolute lifetime is not extended by rotation [S14].
- **Strengths:** Stateless fast access checks; revocation and theft detection at refresh; browser storage can be HttpOnly-cookie based.
- **Weaknesses:** Access token remains valid until expiry after logout/role change unless a denylist/version check exists [S6][S54]; rotation does not stop XSS session-riding [S56].
- **Fits when:** First-party SPA + API — exactly LabFlow. Its 15-min/7-day values sit inside the documented norm and are stricter than vendor defaults [S14][S16].

### Strategy 4 — Backend-for-Frontend / token-handler (tokens never reach browser JS)
- **What/who:** A server-side BFF holds OAuth tokens and gives the browser only an HttpOnly session cookie. Advocated in De Ryck's frontend OAuth talk (transcript sampled) [S56]; consistent with OWASP session guidance that cookies are the preferred exchange mechanism and session IDs must not travel in URLs [S4].
- **How it works:** Browser talks to BFF with a cookie; BFF attaches tokens to API calls; XSS cannot exfiltrate tokens it cannot read, though it can still ride the live session, so XSS defence remains mandatory [S56].
- **Strengths:** Removes token-theft-via-XSS class; centralises refresh/revocation.
- **Weaknesses:** Extra component, CSRF surface moves to cookie endpoints, scaling/session affinity questions.
- **Fits when:** Browser client is the main client and XSS risk dominates. LabFlow already keeps refresh HttpOnly; access token in SPA memory is the remaining exposure to evaluate against this strategy (inference).

### Strategy 5 — Phishing-resistant MFA (passkeys/WebAuthn) + step-up for sensitive actions
- **What/who:** NIST AAL2 requires two factors and offering a phishing-resistant option; AAL3 requires phishing-resistant, non-exportable key proof; step-up raises session assurance [S1]. Google Workspace passkey rollout (snippet-only) [S34]; FIDO Passkey Index adoption data [S45]; Django/NDC implementation talks [S59][S61]; attack-side caution from DEF CON 33 [S58].
- **How it works:** Origin-bound public-key credentials unlocked by device biometrics/PIN; server stores only public keys. Sensitive actions (funds, approvals) trigger a fresh factor or a scope-bound elevated token [S15][S44].
- **Strengths:** Phishing-resistant, faster sign-in, fewer help-desk incidents in large deployments [S45].
- **Weaknesses:** Recovery, shared workstations, staff departure and attestation policy decide real security [S46][S58][S59]; even hyperscalers see only ~1/3 enrolment, so password+TOTP cannot simply be removed [S45].
- **Fits when:** Privileged accounts first (Owner, platform operator, Manager/Pathologist), TOTP retained as fallback. TOTP itself is low-assurance [S44] but a real improvement over password-only, with secret-handling discipline per [S41][S66].

### Strategy 6 — Centralized policy engine, deny-by-default (RBAC/ABAC as policy-as-code)
- **What/who:** AWS Cedar/Verified Permissions: principal-action-resource-context evaluated by an engine, explicit-permit only, forbid-overrides-permit, with automated reasoning/differential testing [S28]. Uber ABAC: central policy authoring, local evaluation, actor/action/resource/context framing (snippet-only) [S32]. Kubernetes RBAC lessons: bindings, service accounts as principals, escalation auditing [S62].
- **How it works:** One policy source of truth; application asks allow/deny; negative tests cover the role × action × tenant/branch × object-state matrix.
- **Strengths:** Consistent enforcement, auditable decisions, policy change without scattering view checks.
- **Weaknesses:** Policy authoring/testing discipline required; over-abstraction risk at small scale.
- **Fits when:** Always, in proportion. LabFlow's central `ROLE_POLICY` (`backend/apps/core/authorization.py:41`) is this strategy in monolith form; the upgrade is test depth and explicit forbids, not a new engine (inference).

### Strategy 7 — Relationship-based authorization (ReBAC / Zanzibar family)
- **What/who:** Google Zanzibar relation tuples with consistency timestamps and bounded-staleness reads [S24]; OpenFGA [S33] and SpiceDB [S35] as implementations (both snippet-only here); explanatory talk [S60].
- **How it works:** Permissions are relationship tuples (user/group — relation — object) with inheritance through parents/nested groups; checks traverse the graph; consistency tokens prevent the "new enemy" problem after revocation [S24][S60].
- **Strengths:** Object-level sharing, inheritance, revocation freshness at global scale.
- **Weaknesses:** A second source of truth that must stay consistent with application data; operational weight.
- **Fits when:** Authorization is relationship-heavy (sharing, assignments, partner visibility). Over-engineering for LabFlow's five roles today; revisit only if object-level grants become a product requirement (inference, supported by [S24] scale context).

### Strategy 8 — Enterprise federation lifecycle: per-tenant SSO (OIDC/SAML) + SCIM provisioning
- **What/who:** Clerk enterprise connections per organization [S21][S49], WorkOS org-level SSO/SCIM/audit [S20][S50], Stytch SCIM [S23]; standards OIDC Core [S10], SCIM RFCs (snippet-only) [S12], SAML hardening [S7].
- **How it works:** Each tenant connects its IdP; JIT provisioning on first SSO login or SCIM-driven joiner/mover/leaver; deprovisioning must end sessions, revoke refresh tokens, kill API keys and bust cached authz — soft-delete alone is not finished [S50][S23]. SAML's cost is operations: cert rotation is a top outage cause, XML signature wrapping history — do not hand-roll an SP [S49][S7].
- **Strengths:** Enterprise procurement requirement; centralised offboarding at the customer's IdP.
- **Weaknesses:** Per-tenant configuration/support load; local removal is not authoritative if the IdP still admits the user [S21].
- **Fits when:** A tenant segment (lab chains/hospitals) actually has an IdP. Not a small-lab v1 need (inference). If built: OIDC first, brokered, per-tenant connections from day one [S49][S7].

### Strategy 9 — Layered credential-attack defense + anomaly response
- **What/who:** Cloudflare edge + origin account-takeover defense [S26], OWASP bot-management layering [S47], HIBP k-anonymity breach screening [S48], Slack breach/cookie-hijack and anomaly-response programmes (snippet-only) [S29][S30].
- **How it works:** Separate per-username and per-IP rate-limit buckets (never a combined key), breached-password screening at set/change and step-up on login hit, bot challenge as last-resort step-up, generic errors, and automated session termination on high-confidence anomaly signals [S47][S48][S30].
- **Strengths:** No single control has to hold; response time drops from hours to minutes [S30].
- **Weaknesses:** False positives lock out real staff; edge signals must feed, not replace, origin authorization [S26].
- **Fits when:** Any internet-facing login — LabFlow included. Its throttling/lockout/TOTP/step-up are the app layer; edge/bot and anomaly automation are the missing layers (inference).

### Strategy 10 — Scoped, identifiable integration & service credentials
- **What/who:** Stripe restricted API keys/OAuth over unrestricted secret keys [S27]; GitHub typed token prefixes + checksum for offline leak-scanning validation [S25]; M2M progression API keys → client credentials → private_key_jwt/mTLS → workload identity/SPIFFE [S53].
- **How it works:** Each integration/service gets its own least-privilege, revocable, rotatable credential, scoped by tenant/resource/action, with per-credential usage logs; token format itself enables secret-scanning detection without database lookups [S25][S27].
- **Strengths:** Small blast radius, fast revocation, leak detection in repos/logs.
- **Weaknesses:** Credential lifecycle management overhead; mTLS/SPIFFE weight at small scale [S53].
- **Fits when:** Any n8n/WhatsApp/partner/report-link/API access. Directly applicable to LabFlow's automation surface (inference).

## 4. Cross-cutting best practices by topic

**Session vs JWT vs opaque tokens.** JWTs are stateless and fast but valid until expiry regardless of logout/deletion; opaque tokens give instant revocation and per-user session listing at the cost of a per-request store lookup [S54]. The documented 2026 B2B default is the hybrid LabFlow already runs [S54]. OWASP's JWT guidance (snippet-only) similarly warns that JWT sessions still need an invalidation solution [S6]. First-party login is not OAuth: OAuth is delegated authorization, OIDC adds the identity layer [S40][S57][S10]; LabFlow should not build an authorization server, only borrow the disciplines — no browser secrets, exact redirect matching, per-flow CSRF state, scoped short-lived tokens [S42][S36][S8].

**Refresh rotation and reuse detection.** Rotate on every exchange, revoke the whole family on reuse, log it as a security event, keep a small or zero leeway, never extend absolute lifetime by rotating [S14][S16][S43]. Rotation is containment/detection, not an XSS boundary [S56].

**Token revocation at scale.** Layer it: short access TTL, rotating refresh, server-side session registry, denylist/version checks for high-risk changes, and a signing-key kill switch [S52][S54]. Deprovisioning is finished only when sessions, refresh tokens, API keys/PATs and cached authz decisions are all dead [S50]. Revocation freshness ("new enemy") must be an explicit design answer, not an accident of token lifetime [S24][S60].

**MFA, TOTP, WebAuthn/passkeys, step-up.** MFA mandatory for privileged users, re-required for sensitive changes; TOTP seeds encrypted at rest (KMS/HSM ideally), never returned after enrolment, replay rejected with atomic last-step tracking; recovery/reset is a major bypass risk [S5][S41][S66]. Assurance calibration: OTP apps low, push medium, FIDO2/WebAuthn high; SMS undermined by SIM hijacking [S44]. Step-up bound to a sensitive scope/action with a fresh elevated token [S15]; NIST explicitly allows step-up to raise assurance [S1]. Passkey recovery/departure/shared-device procedures must be tested before rollout [S46][S59]; attestation/origin/challenge/counter verification must be explicit [S58].

**Account lockout, rate limiting, credential stuffing.** Two independent buckets — per-username AND per-IP — never a combined key; cover every credential endpoint (login, reset, token, API); generic 429s without diagnostic detail; CAPTCHA only as last-resort step-up [S47]. Edge leaked-credential checks, bot defense and risk headers complement origin enforcement [S26]. Automated anomaly response terminating sessions is the mature end-state [S30] (snippet-only).

**Password storage and breach checks.** Argon2id as current standard (course transcript [S65]; OWASP password-storage sheet itself was not opened in this pass — lead only, see work log). Password policy: length over composition, no silent truncation, blocklist common/breached, no periodic forced rotation [S3]. Breach screening via HIBP k-anonymity: only a 5-hex-char SHA-1 prefix leaves the client, matching is local; prefer server-side checking, decide fail-open vs fail-closed, never log the prefix per user [S48]. Proactive forced reset on known compromise is production practice [S29] (snippet-only).

**Tenant isolation and tenant resolution.** Logical organization claim + query scoping (vendors) vs physical schema/realm isolation (Keycloak realms, LabFlow) — see Strategies 1–2 [S13][S18][S19]. Tenant context must be resolved server-side (host/subdomain), never trusted from client-supplied body/claims alone; validation slips, not broken crypto, cause most auth failures [S64].

**RBAC vs ABAC vs ReBAC, policy engines.** RBAC fits stable role sets; ABAC adds context attributes (tenant, branch, step-up freshness, object state) [S32]; ReBAC fits relationship-heavy sharing [S24]. Whatever the model: one policy source of truth, deny-by-default, forbid-overrides-permit, exhaustive negative tests [S28][S62]. Check permissions rather than role names in app code where feasible [S20].

**Service-to-service auth and audit logging.** Progress from shared static secrets to scoped short-lived credentials, private_key_jwt/mTLS, then workload identity as services split across hosts [S53]. Audit: log auth success AND failure with distinguishable failure reasons, session lifecycle, role/permission changes, provisioning, credential lifecycle, staff access to customer data; never log tokens/session IDs/passwords; UTC timestamps; tenant-scoped export [S55]. Reuse detection and impersonation must be auditable events [S16][S22].

**Account recovery, SSO/SAML/OIDC, SCIM, impersonation.** Recovery must match the risk profile or it becomes the weakest link [S59][S5]. OIDC first for new SSO; SAML only brokered/mature-library with strict signature validation, short-lived one-time responses, replay detection [S7][S49]. SCIM deprovisioning checklist in Strategy 8 [S50][S23]. Impersonation: one-time actor tokens, `act` claim, 10-min idle / 30-min max, admin-logged, killable [S22]; design as consent-bound, scope-limited delegation with dual-actor audit, read-only masked view first [S51].

**Key rotation, secrets handling, incident response.** Prefer asymmetric signing (RS256/ES256) with `kid` + JWKS, two-key overlap windows, never reuse a kid, never trust token-supplied `jku`; emergency playbook: publish new key, drop JWKS cache TTL, flip signer, kid-denylist the compromised key, rehearse in staging [S52]. HS256 shared-secret rotation means forced logout for everyone and any verifier leak equals token minting [S52]. Integration tokens should be prefix-typed and checksum-bearing for leak scanning [S25]. Incident response for leaked credentials: revoke/rotate server-side first, preserve logs/timeline (noted from a source read but discarded for count — see work log §4).

## 5. Multi-tenant specifics

- **Isolation strength vs identity convenience** is the core trade-off: schema-per-tenant (LabFlow, Keycloak-realm-like [S18]) beats logical org-claim isolation [S13] on blast radius, and loses on single-credential-across-tenants and federation. Shopify's central-identity migration shows the pressure that appears when one organisation spans multiple stores/tenants (snippet-only) [S31]. LabFlow should document explicitly: identity is per-tenant today; if owners/managers must span labs, that is a deliberate future migration, not an accident (inference).
- **Per-tenant auth policy** is the enterprise expectation: domain policies (force SSO/MFA for a matching email domain) vs organization policies (enforced when signing into that org, covering guests/contractors) [S20]. LabFlow's per-tenant enabled-roles is a start; per-tenant MFA mandate is the natural extension (inference).
- **Tenant-scoped lockout/throttling:** lockout keyed per tenant+email+IP prevents an attacker locking a victim out from another IP and contains noisy-neighbour abuse to one tenant; rate-limit buckets must still be per-username and per-IP independently [S47]. Edge controls should not let one tenant's traffic exhaust shared login capacity (inference from [S26][S47]).
- **Noisy neighbour / shared fate:** Redis session registry, throttling and challenge stores are shared infrastructure — their outage behaviour (fail-closed login vs fail-open) is a tenant-wide availability decision and must be deliberate and documented (inference; LabFlow throttling is fail-closed per brief §2.2, verified design intent in `backend/apps/accounts/throttling.py` per code notes).
- **Operator vs tenant boundary:** Keycloak's master realm must not host application users [S18]; OWASP advises sensitive/internal accounts not share the ordinary front-end/auth solution [S3]. LabFlow's separate platform identity matches both. Any future support access must keep operator identity visible next to tenant context in every log/action [S51][S22].
- **Tenant lifecycle:** provisioning, suspension (read-only), deprovisioning and data export/delete are auth events: sessions, tokens, integration credentials and cached authz must die with the tenant/membership [S19][S50].

## 6. LabFlow gap analysis

Verified against `main` @ `2fb9638` (spot-checks logged in work log §5; design summary from brief §2, confirmed where cited).

**Where LabFlow already matches production practice (verified fact):**
- Schema-per-tenant isolation with host-resolved tenant and separate platform-operator identity — Strategy 2, stronger isolation than vendor logical-org models [S13][S18]. Evidence: brief §2.1; `backend/config/settings/base.py`, `backend/apps/core/models.py` (per code notes).
- Hybrid session: 15-min JWT access (memory-only in SPA) + 7-day rotating refresh in HttpOnly, host-only cookie named `refresh_token` (`backend/config/settings/base.py:318`), Redis session registry, reuse handling — Strategy 3 [S14][S43][S54].
- Central deny-by-default role policy enforced per authenticated request (`backend/apps/core/authorization.py:41` `ROLE_POLICY`, `:282` deny-by-default note), five-role enum (`backend/apps/accounts/models.py:10-15`) — Strategy 6 [S28].
- TOTP with enrolment confirmation, backup codes, step-up on money actions; backend-mandatory for Owner+Manager (`backend/apps/accounts/authentication.py:134-152` gate; `MANDATORY_TOTP_ROLES` at `backend/apps/accounts/auth_service.py:59`) — Strategy 5 partial [S5][S15].
- Login throttling/lockout, generic 401s, Argon2id, temp-password forced change, non-enumerating password reset (brief §2.2/§2.5) — Strategy 9 app layer [S3][S47].

**The 10 known gaps (brief §2.8) — status at this HEAD: all 10 already known AND confirmed in code; none changed since the brief.**

| # | Gap | Status | Code evidence (main @ 2fb9638) | Research relevance |
|---|---|---|---|---|
| 1 | Pathologist TOTP mandatory in UI/constant, not backend gate | Already known, confirmed | Backend gate is `{Role.OWNER, Role.MANAGER}` only (`backend/apps/accounts/authentication.py` ~139); `MANDATORY_TOTP_ROLES` includes pathologist (`auth_service.py:59`) | MFA mandatory for high-privilege users [S5]; inconsistent enforcement is a bypass-shaped hole (inference) |
| 2 | Frontend logout sends no Authorization header; server session/refresh cookie survive; reload restores session | Already known, confirmed | `frontend/src/features/auth/authService.ts:110-115` logout fetch has credentials only, no Authorization header | Logout must revoke server-side; session token equals strongest factor [S4][S54] |
| 3 | Owner activation email link `/activate#token` dead (no route/endpoint) | Already known, confirmed | URL built at `backend/apps/platform/provisioning.py:820`; no matching frontend route found in `frontend/src/App.tsx` | Recovery/activation flows must be end-to-end tested [S46][S59] |
| 4 | Platform invite = DB row only; platform password-reset token issued but never delivered | Already known, confirmed | `PlatformUserInvitation` usage in `backend/apps/platform/views_users.py`; delivery comment at `backend/apps/platform/auth_views.py:391` | Operator account recovery is a privileged-path risk [S3][S5] |
| 5 | Staff TOTP reset does not revoke sessions (revoking view unrouted) | Already known, confirmed | `StaffService.reset_totp` (`backend/apps/accounts/staff_service.py:788`, docstring says re-enrolment optional); `StaffTotpResetView` exists at `views_auth.py:791` with no route found | MFA reset is a major bypass risk; revocation must accompany reset [S5][S50] |
| 6 | Branch-scope source drift (assigned vs effective vs session branch IDs) | Already known, confirmed | `assigned_branch_ids` (`backend/apps/accounts/models.py:98`) vs `effective_branch_ids` (`backend/apps/branches/scoping.py:40`), used by different modules | One policy source of truth; context attributes consistent everywhere [S28][S32] |
| 7 | Manager allowed Day Close in backend, unreachable in frontend | Already known, confirmed | Backend `day-close` POST = ADMIN (`backend/apps/core/authorization.py:97`); manager nav pick includes `/billing` which matches no nav item and manager `ALLOWED_PREFIXES` omit `/billing` (`frontend/src/features/auth/access.ts` ~116-201) | Policy/UI drift; permission checks must be coherent [S20] |
| 8 | Login onboarding claim inconsistent (plain login omits it; refresh re-derives) | Already known, confirmed | Login session creation without onboarding derivation, with D1/D2 dismissible-notice comment (`backend/apps/accounts/auth_service.py` ~165-188) | Claims must be reliable or clients misbehave; enforcement is DB-state based so security holds (brief §2.8) |
| 9 | TOTP challenge token in JSON body and URL query despite HttpOnly cookie | Already known, confirmed | Body field `backend/apps/accounts/views_auth.py:213`; frontend puts it in query (`frontend/src/App.tsx:171-173`) | Session/challenge IDs must not travel in URLs [S4] |
| 10 | Dev/test TOTP Fernet key committed in repo, treated compromised, rejected outside dev/test | Already known, confirmed (value not reproduced) | Comment at `backend/config/settings/base.py:48-49`; key setting at `:320` (value not read/printed) | Secrets handling/rotation; TOTP seeds encrypted with properly held keys [S5][S52] |

**Additional gaps versus research (inference, source-backed):** no passkey/WebAuthn option for privileged accounts [S1][S45]; no per-tenant MFA policy [S20]; no impersonation/support-access design yet (correctly absent rather than unsafe — keep it that way until designed per [S22][S51]); signing-key rotation readiness (kid/JWKS/asymmetric) unverified in this pass [S52]; integration credentials (n8n/WhatsApp) scoping/prefix-identifiability unverified [S25][S27]; audit-log completeness (failure reasons, tenant-visible operator access, retention/export) unverified [S55]; edge/bot layer and anomaly automation absent or unverified [S26][S47][S30].

## 7. Prioritized recommendations

Effort = rough engineering size (S/M/L), not a schedule. No recommendation silently weakens an existing control; trade-offs are flagged.

### P0 — fix known defects before pilot
1. **Make frontend logout revoke the server session** (send Authorization, handle failure honestly). Effort S, risk low. Addresses gap 2. [S4]
2. **Backend-enforce Pathologist TOTP** (add to the per-request gate) or explicitly downgrade the UI/constant with a documented decision — do not leave the mismatch. Effort S, risk low (enrolment friction for pathologists — flagged trade-off). Addresses gap 1. [S5]
3. **Remove challenge token from URL query and response body**; cookie-only challenge. Effort S, risk low. Addresses gap 9. [S4]
4. **Fix or remove the dead activation link**; make owner onboarding one tested path (temp-password login → forced change → TOTP). Effort S–M, risk low. Addresses gap 3.
5. **Platform operator recovery:** deliver platform password-reset tokens through a real channel and finish or remove platform invite; operator accounts are the highest-value target. Effort M, risk medium (new delivery channel must itself be secured). Addresses gap 4. [S3]
6. **Revoke sessions on staff TOTP reset** (route the revoking behaviour or add revocation to the service). Effort S, risk low. Addresses gap 5. [S5][S50]
7. **Unify branch-scope source** to one function used by policy, querysets, services and session payload, with negative tests. Effort M, risk medium (behaviour change for home-branch-only staff — flagged). Addresses gap 6. [S28]
8. **Manager Day Close:** either expose it in manager nav/prefixes or remove manager from backend policy — one coherent decision. Effort S, risk low. Addresses gap 7.
9. **Make onboarding claim consistent** across login/TOTP-verify/refresh, derived from DB state. Effort S, risk low. Addresses gap 8.
10. **Verify production TOTP encryption key is rotated, unique per environment, and held outside the repo** (KMS/secret manager path documented); confirm dev/test key rejection in prod settings. Effort S (verification), risk low. Addresses gap 10. [S5][S52]

### P1 — strengthen to production norm
11. **Audit-log refresh-reuse, lockout, step-up failures and role changes as security events**, owner-visible; define retention and never log tokens/session IDs. Effort M, risk low. [S16][S55]
12. **Passkeys/WebAuthn for Owner + platform operator first** (TOTP fallback retained), with recovery/departure/shared-device procedures tested before enforcement. Effort L, risk medium (recovery design). [S1][S45][S46][S61]
13. **Per-tenant MFA policy** (lab can mandate TOTP/passkey for all staff) building on enabled-roles. Effort M, risk low. [S20]
14. **Signing-key rotation readiness:** kid on tokens, documented rotation + emergency playbook, evaluate asymmetric signing before any external verifier exists. Effort M, risk medium (flagged: HS256 rotation today = forced logout). [S52]
15. **Scoped integration credentials** for n8n/WhatsApp/partner surfaces: per-integration, tenant-scoped, revocable, prefix-typed/checksummed where long-lived. Effort M, risk low. [S25][S27][S53]
16. **Credential-defense completion:** verify separate per-username/per-IP buckets on all credential endpoints, HIBP screening at password set/change (decide fail-open/closed), step-up on breach hit at login, bot challenge on suspicious attempts if Cloudflare is in front. Effort M, risk medium (false-positive lockouts — flagged). [S47][S48][S26]
17. **Policy test matrix:** exhaustive role × action × branch × object-state negative tests for `ROLE_POLICY` + branch scoping. Effort M, risk low. [S28][S62]

### P2 — enterprise/future, only on demand
18. **Per-tenant SSO (OIDC first, SAML brokered) + SCIM** when a lab-chain segment with an IdP appears; deprovisioning checklist mandatory. Effort L, risk high if hand-rolled — buy/broker. [S21][S49][S50]
19. **Impersonation/support access** only as actor-attributed, time-boxed, consent-bound delegation with dual-actor audit; read-only masked view first. Effort L, risk high if done casually. [S22][S51]
20. **Central identity + tenant membership** evaluation if users must span labs; **ReBAC (OpenFGA/SpiceDB)** evaluation only if object-level sharing becomes a product requirement; **BFF/token-handler** evaluation if XSS exposure of the in-memory access token becomes the dominant risk. Effort L each, risk medium. [S31][S24][S56]

## 8. Open questions and things not verified

- Live deployment environment values, Caddy host routing, Redis topology/failover, and whether Cloudflare (or any edge/WAF) actually fronts production — not verified.
- Signing algorithm/key management in production (HS256 vs asymmetric, kid presence, rotation rehearsal) — not verified in this pass; recommendation 14 assumes the brief's HS256 description.
- Whether refresh-reuse events are currently audit-logged/alertable, and audit-log retention/export behaviour — not verified.
- Integration credential scoping for n8n/WhatsApp/report links — not verified.
- 11 sources are snippet-only due to HTTP 429 rate limits (S6, S9, S11, S12, S29–S35); claims resting on them are marked and should be re-read before implementation decisions.
- Book evidence is preview/excerpt-grade: no candidate book yielded a full free auth chapter (see work log §4). *API Security in Action* and *Solving Identity Management in Modern Applications* (2nd ed.) would need purchase/borrow for depth.
- YouTube evidence is caption-transcript sampling, not full viewing; auto-caption accuracy was not independently verified.
- ASVS 5.0 requirement chapters, OWASP Password Storage/Forgot Password/Authorization cheat sheets, RFC 6749/6750/7009/7662/9068 primary texts, OIDC Discovery final text, and the W3C WebAuthn Level 3 spec itself were not opened (429/lead-only) — follow-up reads recommended before citing claim-level detail.
- Keycloak Organizations maturity beyond the 2024 tech-preview announcement, and Auth0 step-up doc currency (dev mirror, undated), were not re-verified.
- Test suite was not executed; code verification was spot-checks (work log §5), not a full audit.

## 9. Glossary

- **AAL (Authenticator Assurance Level):** NIST strength level of an authentication (AAL2 = two factors; AAL3 = phishing-resistant hardware-backed) [S1].
- **ABAC:** Attribute-based access control — decisions from actor/action/resource/context attributes [S32].
- **BFF (Backend-for-Frontend):** Server component holding tokens so browser JS never sees them [S56].
- **Challenge token:** Short-lived token binding a login attempt to its pending TOTP verification.
- **Credential stuffing:** Automated login attempts using breached username/password pairs [S47].
- **Deny-by-default:** No explicit policy entry/permit means access is refused [S28].
- **Family (refresh token):** All refresh tokens descended from one login; reuse revokes the family [S43].
- **HIBP k-anonymity:** Breach-password check sending only a hash prefix, matching locally [S48].
- **IdP:** Identity provider (the system that authenticates users, e.g. a customer's Okta/Entra).
- **JIT provisioning:** Creating the local account/membership automatically on first SSO login [S21].
- **JWKS / kid:** Published JSON Web Key Set / key ID used to select the verification key and rotate signing keys [S52].
- **OIDC:** OpenID Connect — identity layer on OAuth 2.0 (ID token, claims, UserInfo) [S10].
- **Passkey/WebAuthn:** Origin-bound public-key credential unlocked by device biometrics/PIN; phishing-resistant [S45][S63].
- **RBAC / ReBAC:** Role-based / relationship-based access control [S62][S24].
- **Reuse detection:** Treating replay of an invalidated refresh token as theft and revoking the family [S43].
- **SAML:** XML-based enterprise SSO protocol; powerful, operationally heavy [S7][S49].
- **SCIM:** Provisioning protocol for user/group lifecycle from an IdP [S12][S50].
- **Step-up authentication:** Fresh factor required for a sensitive action within an existing session [S15][S1].
- **TOTP:** Time-based one-time password from a shared secret (authenticator apps) [S66][S41].

