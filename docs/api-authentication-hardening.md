# Belgelik API authentication hardening

## Behavior

- Every protected /api request and /uploads file request requires a verified identity.
- API token protection being disabled no longer means anonymous API access.
- Identity/group headers supplied by a caller cannot grant permissions.
- Bearer JWTs require a valid RS256 signature, expiry and an exactly configured issuer.
  Audience validation follows the existing oidcAudience setting.
- Cookie sessions are validated against the fixed internal oauth2-proxy /oauth2/auth
  endpoint. Only its response identity headers are used.
- The health endpoint and GET /api/logout-url remain public. OnlyOffice document GET/HEAD
  and callback POST retain their existing document-token/save-session validation.
  office-config now requires normal authentication.
- Legacy direct-port/USE_OAUTH2_PROXY switches do not disable backend authentication.

## Before deployment

1. Keep the configured KEYCLOAK_PUBLIC_URL / OIDC issuer consistent with issued tokens.
2. If using API keys, enable API token access in administration settings and configure
   MAM_API_TOKEN_USERNAME=belgelik-api in deploy/.env.kaisha. The user must exist and have
   the intended permissions. A valid key without a configured username returns 503.
3. The app must be able to reach http://oauth2-proxy:4180/oauth2/auth for cookie-only
   requests and the configured Keycloak JWKS endpoint for signed bearer requests.
4. Use the existing deploy/mam-kaisha.sh up deployment path.

## Verification

Automated checks:

    node scripts/test_api_authentication_service.js
    node scripts/test_auth_context_service.js
    node scripts/test_oidc_verification.js
    node scripts/test_office_restore_permissions.js

After deployment:

- Without cookies or tokens, GET /api/assets and GET /api/me must return 401.
- Adding X-Forwarded-User or X-Auth-Request-User must not change that result.
- Valid login: check /api/me, search, media seek, PDF and Office preview/edit/save.
- Valid API key: /api/me identifies the configured service user.
- Mobile: valid bearer succeeds; expired/forged bearer fails with 401.
- /api/health remains available to deployment health checks.

Local unit/regression tests do not replace these real Keycloak, browser and mobile checks.
Docker was unavailable during this change, so those end-to-end checks were not run.
