# ECLMS Secret Rotation Runbook

## Scope

Production secrets are injected as environment variables by the deployment platform. Do not commit secret values, write them to `.env`, expose them through API responses, or pass them on command lines.

## Secret inventory

| Secret | Environment variable | Rotation impact |
|---|---|---|
| ECLMS JWT signing secret | `ECLMS_JWT_SECRET` | Invalidates all access tokens after API restart; rotate during a maintenance window. |
| Database password | `ECLMS_DB_PASSWORD` | Update PostgreSQL role and deployment secret together; restart API/migrate services. |
| OIDC client secret | `ECLMS_OIDC_CLIENT_SECRET` | Rotate in the identity provider, then deploy new application secret. |
| Keycloak bootstrap password | `ECLMS_KEYCLOAK_ADMIN_PASSWORD` | Bootstrap-only; rotate/remove after initial provisioning. |
| S3 credentials | `ECLMS_S3_ACCESS_KEY_ID`, `ECLMS_S3_SECRET_ACCESS_KEY` | Create replacement key, deploy, validate document access, then revoke old key. |
| SMTP/SMS credentials | `ECLMS_SMTP_PASSWORD`, `ECLMS_SMS_HTTP_PASSWORD` | Deploy replacement, send controlled test delivery, then revoke old credential. |
| LLM API key | `ECLMS_LLM_API_KEY` | Update through secret injection or the protected configuration path; verify with the test-connection endpoint. |

## Rotation procedure

1. Open a change record with owner, systems affected, fallback owner, and a scheduled maintenance window.
2. Generate replacement credentials in the source system. Do not revoke the existing credential yet.
3. Store the replacement only in the deployment platform's secret store or CI protected secret facility.
4. Deploy the affected service with the replacement environment variable.
5. Verify `/ready`, authentication, and the integration-specific smoke test without logging secret material.
6. Revoke the previous credential at the source system.
7. Record completion time, operator, and verification evidence in the change record.

## JWT emergency rotation

1. Set a new cryptographically random `ECLMS_JWT_SECRET` of at least 32 characters.
2. Deploy all API replicas together.
3. Confirm `/ready` is healthy.
4. Notify users that existing sessions require re-authentication. Refresh tokens remain revocable in the database, but their derived access tokens are invalid after restart.

## Verification

Production and staging fail startup for absent/default/short JWT secrets and wildcard CORS. Never place live values in validation output, logs, tickets, or screenshots.
