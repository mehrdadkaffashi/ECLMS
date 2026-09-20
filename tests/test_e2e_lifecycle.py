"""End-to-end lifecycle integration test covering the full business lifecycle.

Exercises, in one flow on the live application: authentication, contract
creation and versioning, document upload/download, AI review, clause
analysis, obligations, finances, the workflow approval engine, contract
activation, audit history, notifications, CSV import, and reporting export.
"""

from __future__ import annotations


def _login(client, username: str = 'admin', password: str = 'admin') -> dict:
  result = client.post(
    '/api/v1/identity/auth/login',
    json={'username': username, 'password': password},
  )
  assert result.status_code == 200
  body = result.json()
  assert body['success'] is True
  return {'Authorization': f"Bearer {body['data']['access_token']}"}


def test_full_business_lifecycle_e2e(authed_client):
  client, admin_headers = authed_client

  # ------------------------------------------------------------------
  # 1. Contract creation with versioned text content
  # ------------------------------------------------------------------
  create = client.post(
    '/api/v1/contracts',
    json={
      'title': 'E2E Full Lifecycle Agreement',
      'reference_number': 'E2E-FULL-2026',
      'counterparty': 'Global Acme Corp',
      'state': 'DRAFT',
      'content': (
        'Master services agreement between ECLMS and Global Acme Corp. '
        'Termination: either party may give 30 days notice. '
        'Payment terms: net 30 days from invoice. '
        'Liability is uncapped.'
      ),
    },
    headers=admin_headers,
  )
  assert create.json()['success'] is True, create.text
  contract_id = create.json()['data']['id']

  # Versioned update: PATCH creates a new immutable version.
  patch = client.patch(
    f'/api/v1/contracts/{contract_id}',
    json={'title': 'E2E Full Lifecycle Agreement v2'},
    headers=admin_headers,
  )
  assert patch.json()['success'] is True, patch.text
  versions = client.get(f'/api/v1/contracts/{contract_id}/versions', headers=admin_headers)
  assert versions.json()['success'] is True
  assert len(versions.json()['data']['items']) >= 2

  # ------------------------------------------------------------------
  # 2. Document upload and download (hash-verified immutable versions)
  # ------------------------------------------------------------------
  upload = client.post(
    '/api/v1/documents/upload',
    data={'contract_id': contract_id, 'doc_type': 'agreement'},
    files={'file': ('agreement.txt', b'This is the executed agreement body.', 'text/plain')},
    headers=admin_headers,
  )
  assert upload.json()['success'] is True, upload.text
  document_id = upload.json()['data']['id']

  download = client.get(f'/api/v1/documents/{document_id}/download', headers=admin_headers)
  assert download.status_code == 200
  assert b'executed agreement body' in download.content

  docs = client.get(f'/api/v1/documents/contract/{contract_id}', headers=admin_headers)
  assert docs.json()['success'] is True
  assert len(docs.json()['data']['items']) == 1

  # ------------------------------------------------------------------
  # 3. Intelligence: AI review (rules) + clause analysis
  # ------------------------------------------------------------------
  review = client.get(f'/api/v1/intelligence/review/{contract_id}?provider=rules', headers=admin_headers)
  assert review.json()['success'] is True
  assert review.json()['data']['overall_risk_level'] in ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')

  clauses = client.get(f'/api/v1/intelligence/clauses/{contract_id}', headers=admin_headers)
  assert clauses.json()['success'] is True
  assert clauses.json()['data']['clauses']

  # ------------------------------------------------------------------
  # 4. Obligations + finances anchored to the contract
  # ------------------------------------------------------------------
  obligation = client.post(
    '/api/v1/obligations',
    json={'contract_id': contract_id, 'description': 'Deliver Q3 compliance audit', 'due_date': '2026-12-31T00:00:00Z'},
    headers=admin_headers,
  )
  assert obligation.json()['success'] is True, obligation.text

  commitment = client.post(
    '/api/v1/finances/commitments',
    json={'contract_id': contract_id, 'description': 'Annual license fee', 'amount': 50000.0, 'currency': 'USD'},
    headers=admin_headers,
  )
  assert commitment.json()['success'] is True, commitment.text

  # ------------------------------------------------------------------
  # 5. Workflow approval engine (Legal -> Finance -> Final Approval)
  # ------------------------------------------------------------------
  # Create a CONTRACT_MANAGER to approve the first two steps.
  client.post(
    '/api/v1/identity/users',
    json={'username': 'e2e-manager', 'email': 'e2e-manager@eclms.local', 'full_name': 'E2E Manager', 'password': 'password123', 'role': 'CONTRACT_MANAGER'},
    headers=admin_headers,
  )
  manager_headers = _login(client, username='e2e-manager', password='password123')

  started = client.post('/api/v1/workflows/start', json={'contract_id': contract_id}, headers=admin_headers)
  assert started.json()['success'] is True, started.text
  workflow_id = started.json()['data']['id']

  step1 = client.post(
    f'/api/v1/workflows/{workflow_id}/transition',
    json={'decision': 'APPROVE', 'comment': 'Legal review complete'},
    headers=manager_headers,
  )
  assert step1.json()['data']['current_step'] == 'Finance Review'

  step2 = client.post(
    f'/api/v1/workflows/{workflow_id}/transition',
    json={'decision': 'APPROVE', 'comment': 'Finance review complete'},
    headers=manager_headers,
  )
  assert step2.json()['data']['current_step'] == 'Final Approval'

  step3 = client.post(
    f'/api/v1/workflows/{workflow_id}/transition',
    json={'decision': 'APPROVE', 'comment': 'Final approved'},
    headers=admin_headers,
  )
  assert step3.json()['data']['status'] == 'APPROVED'

  # Contract is now APPROVED after workflow completion.
  contract = client.get(f'/api/v1/contracts/{contract_id}', headers=admin_headers)
  assert contract.json()['data']['state'] == 'APPROVED'

  # Workflow history records start + three decisions.
  history = client.get(f'/api/v1/workflows/{workflow_id}/history', headers=admin_headers)
  assert history.json()['success'] is True
  assert len(history.json()['data']['items']) == 4

  # ------------------------------------------------------------------
  # 6. Audit trail captures the lifecycle actions
  # ------------------------------------------------------------------
  audit = client.get('/api/v1/audit', params={'limit': 200}, headers=admin_headers)
  assert audit.json()['success'] is True
  event_types = {item['event_type'] for item in audit.json()['data']['items']}
  # Audit trail must contain lifecycle spans produced by this flow.
  assert 'contract.created' in event_types
  assert 'contract.state_changed' in event_types or 'workflow.started' in event_types
  assert 'workflow.step_decided' in event_types

  # ------------------------------------------------------------------
  # 7. Notifications exist for the workflow lifecycle
  # ------------------------------------------------------------------
  notifications = client.get('/api/v1/notifications', headers=admin_headers)
  assert notifications.json()['success'] is True
  assert notifications.json()['data']['items']

  # ------------------------------------------------------------------
  # 8. CSV import (contracts) + reporting export
  # ------------------------------------------------------------------
  csv_text = 'title,reference_number,counterparty\nImported E2E,IMP-E2E-1,Acme'
  imported = client.post(
    '/api/v1/import/contracts',
    content=csv_text,
    headers={**admin_headers, 'Content-Type': 'text/plain'},
  )
  assert imported.json()['success'] is True, imported.text
  assert imported.json()['data']['created'] == 1

  export = client.get('/api/v1/reporting/export.csv', headers=admin_headers)
  assert export.status_code == 200
  assert 'E2E-FULL-2026' in export.text