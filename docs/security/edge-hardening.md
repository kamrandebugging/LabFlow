# Edge / DDoS hardening (LAB-49 Phase 2.7 and 2.7b)

The "one kid with a laptop" scenario is OWASP API4: no rate limit + no firewall
means a trivial request flood takes the lab down. Controls are layered:

## 1. Application layer (implemented)

- `DEFAULT_THROTTLE_CLASSES` in `backend/config/settings/base.py`:
  reads 600/min/user, writes 300/min/user, 3,000/min/tenant.
  Every 429 carries `Retry-After` (`apps/core/exceptions.py`).
- Login 5/15 min per (tenant, email), 20/15 min per (tenant, IP), progressive
  1-hour lock after three throttled windows.
- TOTP verify 10/15 min per account, independent of challenge freshness.
- Refresh 30/min/IP; public demo requests 5/hour/IP; callbacks 120/min/IP;
  report portal 60/min/IP plus 60/10 min per token and 20 invalid tokens/hour.
- Body cap 5 MB (`PayloadLimitMiddleware` → 413) and invoice `items` max 200.
- Container limits: backend 1 GB/2 CPU, worker 1.5 GB/2 CPU, postgres 1 GB/2 CPU,
  redis 256 MB/1 CPU, minio 512 MB/1 CPU (`docker-compose.yml`).

## 2. Caddy (implemented)

- `trusted_proxies static private_ranges` trusts the Docker/RFC1918 peer. When
  the immediate peer is in `TRUSTED_PROXY_CIDRS`, `apps/core/ip.py` reads the
  **last** `X-Forwarded-For` hop. It honours `CF-Connecting-IP` only when that
  hop is also in `TRUSTED_PROXY_CIDRS` and is not a private address: Caddy
  forwards a client-supplied `CF-Connecting-IP` unchanged, so the header alone
  proves nothing. Values that
  are not valid IP addresses are ignored. A Cloudflare-proxied
  deployment **must** add Cloudflare's published ranges to both Caddy's
  `trusted_proxies` and `TRUSTED_PROXY_CIDRS`; with only `private_ranges`, all
  clients appear as one edge IP and per-IP limits/audit IPs are wrong.
- Application code gets the client IP only from `apps/core/ip.py`.
  `tests/test_client_ip_paths.py` fails if other application code reads
  `REMOTE_ADDR`, `X-Forwarded-For` or `CF-Connecting-IP` itself.
- `request_body { max_size 5MB }` on `/api/*` (second 413 layer).
- `/internal/*` blocked publicly, and refused again in Django when the resolved
  client IP is public.
- `/admin/*` is proxied without an IP filter; Django enforces the allowlist
  (section 2a).

**Check on the real host:** if Docker's port publishing hides the visitor's
address (userland proxy, IPv6 forwarded to an IPv4-only network, Docker
Desktop), Caddy sees a private gateway address instead. A forged
`CF-Connecting-IP` is ignored in that case, but every such visitor then shares
the gateway's address: `/admin/` returns 404 to them, per-IP limits are shared
and audit IPs are wrong. Never add a private range to `ADMIN_ALLOWED_IPS` to work
around this. Confirm that Caddy logs real public client addresses, over IPv4 and IPv6, before
relying on any per-IP control.

There is no `rate_limit` directive in the stock `caddy:2.8.4` image (it needs
the `caddy-ratelimit` plugin). Application throttling is the enforced layer;
add the plugin only if you also rebuild the Caddy image.

## 2a. Django admin IP allowlist (implemented in Django, not Caddy)

`AdminIPAllowlistMiddleware` compares the client IP from `apps/core/ip.py` with
`ADMIN_ALLOWED_IPS`, a space-separated list of IPs and CIDRs (IPv4 or IPv6).

| `ADMIN_ALLOWED_IPS` | Result on `/admin/*` |
|---|---|
| Set, client matches | Normal Django admin login |
| Set, client does not match | 404 |
| Empty, production (any settings module except dev/test) | 404 for everyone |
| Empty, dev or test settings | Open, Django login only |
| Contains an invalid entry | The backend refuses to start (`core.E002`) |

Commas are not separators, and a CIDR with host bits set (`203.0.113.10/24`) is
invalid; write `203.0.113.0/24`. Other paths are not affected. The allowlist is
only as reliable as the client IP, so `TRUSTED_PROXY_CIDRS` must be correct
(section 3, step 8) and the host check in section 2 must be done.

## 2b. Client-facing 429 contract (implemented)

Every throttled response is `429` with `Retry-After` (seconds) and a stable
`rate_limited` error code. Defaults:

| Scope | Budget |
|---|---|
| Authenticated reads | 600/min/user |
| Authenticated writes | 300/min/user, 3,000/min/tenant |
| Login | 5/15 min per tenant+email, 20/15 min per tenant+IP |
| TOTP verify | 10/15 min per account (bound to the server challenge user) |
| Refresh | 30/min/IP |
| Report access | 60/min/IP, 120/10 min/IP, 60/10 min/token, 20 invalid/hour/IP |
| Demo requests | 5/hour/IP |
| n8n callbacks | 120/min/IP |
| Exports | 1/hour/tenant; downloads 60/min/IP |

A Redis outage makes the public report-portal and core throttles fail **closed**
(429), not open. Clients should honour `Retry-After` and back off.

## 3. Cloudflare WAF + CDN (deployment checklist, 2.7b)

Cloudflare is already the DNS provider (Doc 10). In the dashboard:

1. Proxy the apex and `*.<base-domain>` records (orange cloud).
2. SSL/TLS mode: Full (strict); enable Always Use HTTPS and HSTS (6 months+).
3. WAF managed rules: enable the Cloudflare Managed Ruleset + OWASP Core Ruleset
   in block mode.
4. Rate-limiting rule: `/api/v1/auth/login`, `/api/v1/auth/totp/verify`,
   `/api/v1/auth/password-reset/*` — 20 requests / minute / IP, action block
   with a 60-second timeout. Second rule for `/api/v1/*`: 600/minute/IP.
5. Bot Fight Mode: on for the apex marketing site; exclude `/api/*` if it breaks
   legitimate SPA traffic — the app-level limits still apply.
6. Under Attack Mode is the manual break-glass switch.
7. Keep the origin IP out of DNS history (proxied records only); firewall the
   VPS so only Cloudflare IP ranges reach ports 80/443.
8. Add the Cloudflare ranges to `TRUSTED_PROXY_CIDRS` and Caddy's
   `trusted_proxies`, keeping the private ranges (exact values in section 3a), so
   the app sees the real client IP instead of the edge IP.

## 3a. Values the owner must set at deploy

Set all four together, before the release that contains the allowlist goes live.
Compare the ranges with <https://www.cloudflare.com/ips/> first; the lists below
were read on 2026-12-23.

1. `.env`: your own fixed public IPs, space-separated. Empty locks everyone out
   of `/admin/`.

   ```
   ADMIN_ALLOWED_IPS=<office IPv4> <office IPv6 prefix, e.g. 2001:db8:1::/64>
   ```

2. `.env`: the default private ranges plus Cloudflare, comma-separated, one line.

   ```
   TRUSTED_PROXY_CIDRS=127.0.0.1/32,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16,173.245.48.0/20,103.21.244.0/22,103.22.200.0/22,103.31.4.0/22,141.101.64.0/18,108.162.192.0/18,190.93.240.0/20,188.114.96.0/20,197.234.240.0/22,198.41.128.0/17,162.158.0.0/15,104.16.0.0/13,104.24.0.0/14,172.64.0.0/13,131.0.72.0/22,2400:cb00::/32,2606:4700::/32,2803:f800::/32,2405:b500::/32,2405:8100::/32,2a06:98c0::/29,2c0f:f248::/32
   ```

3. `infra/Caddyfile`, in the `servers` block:

   ```
   trusted_proxies static private_ranges 173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22 2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32
   ```

4. Firewall: allow ports 80 and 443 only from those Cloudflare ranges. Use the
   hosting provider's firewall, for IPv4 and IPv6. On the host itself, a plain
   `ufw` rule does not cover ports that Docker publishes.

**Still unverified:** the Docker gateway case in section 2. It can only be
checked on the real host. Until Caddy there is seen logging real public
addresses over IPv4 and IPv6, do not treat the allowlist as proven.

## 4. Acceptance test (the "one laptop" test)

Run a single-IP k6 burst against staging's login endpoint:

```
k6 run --vus 50 --duration 60s scripts/k6-login-burst.js
```

Expected: HTTP 429 with `Retry-After` after the budget, **zero 5xx**, the worker
stays up, and a fake leftmost `X-Forwarded-For` does not reset the bucket
(the app reads the last hop). Record the result in the LAB-49 evidence folder.
