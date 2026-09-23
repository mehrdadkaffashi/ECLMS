# Alertmanager routes firing alerts from the ECLMS Prometheus instance.
#
# This file is a template. The alertmanager container entrypoint substitutes
# the ${...} placeholders from the container's environment (see
# scripts/docker/alertmanager-entrypoint.sh), so operators configure real SMTP
# and webhook receivers via compose environment variables rather than editing
# a committed file that could drift.
#
# Variables (all optional - the stack boots with dev-safe defaults):
#   ECLMS_ALERT_SMTP_HOST       e.g. smtp.example.com:587
#   ECLMS_ALERT_SMTP_FROM       e.g. eclms-alerts@example.com
#   ECLMS_ALERT_SMTP_USER       smtp username
#   ECLMS_ALERT_SMTP_PASSWORD   smtp password (kept in the deployment secret store)
#   ECLMS_ALERT_SMTP_TLS        "true" to require TLS
#   ECLMS_ALERT_EMAIL_TO        recipient for warning+critical
#   ECLMS_ALERT_WEBHOOK_URL     generic (webhook) receiver target
#   ECLMS_ALERT_CRITICAL_WEBHOOK_URL  separate receiver for critical alerts

global:
  resolve_timeout: 5m
  smtp_smarthost: '${ECLMS_ALERT_SMTP_HOST:-localhost:25}'
  smtp_from: '${ECLMS_ALERT_SMTP_FROM:-eclms-alerts@localhost}'
  smtp_auth_username: '${ECLMS_ALERT_SMTP_USER:-}'
  smtp_auth_password: '${ECLMS_ALERT_SMTP_PASSWORD:-}'
  smtp_require_tls: '${ECLMS_ALERT_SMTP_TLS:-false}'

route:
  receiver: 'default'
  group_by: ['alertname', 'severity']
  group_wait: 30s
  group_interval: 5m
  repeat_interval: 4h
  routes:
    - matchers:
        - severity=critical
      receiver: 'critical'
      continue: true

receivers:
  - name: 'default'
    email_configs:
      - to: '${ECLMS_ALERT_EMAIL_TO:-ops@example.invalid}'
        send_resolved: true
    webhook_configs:
      - url: '${ECLMS_ALERT_WEBHOOK_URL:-http://localhost:9418/eclms-alerts}'
        send_resolved: true
  - name: 'critical'
    email_configs:
      - to: '${ECLMS_ALERT_EMAIL_TO:-ops@example.invalid}'
        send_resolved: true
    webhook_configs:
      - url: '${ECLMS_ALERT_CRITICAL_WEBHOOK_URL:-http://localhost:9419/eclms-critical}'
        send_resolved: true