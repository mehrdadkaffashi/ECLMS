#!/bin/sh
# Renders alertmanager.yml from the template using the container environment,
# then execs the real alertmanager binary. Uses gettext's envsubst (present in
# the prom/alertmanager image's base: busybox or alpine).
set -eu

TPL=/etc/alertmanager/alertmanager.yml.tpl
OUT=/etc/alertmanager/alertmanager.yml

if [ -f "${TPL}" ]; then
  # Only substitute the variables we declare, so an unexpected $ in a
  # webhook URL never expands to empty.
  envsubst \
    '${ECLMS_ALERT_SMTP_HOST} ${ECLMS_ALERT_SMTP_FROM} ${ECLMS_ALERT_SMTP_USER} ${ECLMS_ALERT_SMTP_PASSWORD} ${ECLMS_ALERT_SMTP_TLS} ${ECLMS_ALERT_EMAIL_TO} ${ECLMS_ALERT_WEBHOOK_URL} ${ECLMS_ALERT_CRITICAL_WEBHOOK_URL}' \
    < "${TPL}" > "${OUT}"
fi

exec /bin/alertmanager --config.file=/etc/alertmanager/alertmanager.yml "$@"