"""Fail CI when critical documented API routes disappear or change shape."""

from __future__ import annotations

import sys

from backend.main import app

EXPECTED_METHODS: dict[str, set[str]] = {
  '/api/v1/identity/auth/login': {'post'},
  '/api/v1/identity/auth/refresh': {'post'},
  '/api/v1/identity/auth/logout': {'post'},
  '/api/v1/contracts/{contract_id}/transition': {'post'},
  '/api/v1/workflows/{workflow_id}/transition': {'post'},
  '/api/v1/audit': {'get'},
  '/api/v1/audit/export.csv': {'get'},
  '/api/v1/audit/integrity': {'get'},
  '/api/v1/reporting/overview': {'get'},
  '/api/v1/reporting/trends': {'get'},
  '/api/v1/reporting/export.csv': {'get'},
}


def main() -> int:
  paths = app.openapi().get('paths', {})
  failures: list[str] = []
  for path, methods in EXPECTED_METHODS.items():
    actual = set(paths.get(path, {}))
    missing = methods - actual
    if missing:
      failures.append(f'{path}: missing {sorted(missing)}')
  if failures:
    print('API contract verification failed:', file=sys.stderr)
    print('\n'.join(f' - {failure}' for failure in failures), file=sys.stderr)
    return 1
  print(f'API contract verification passed ({len(EXPECTED_METHODS)} critical paths)')
  return 0


if __name__ == '__main__':
  raise SystemExit(main())
