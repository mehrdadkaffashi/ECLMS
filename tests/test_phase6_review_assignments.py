"""Phase 6 slice 2: independent legal/finance review assignments with SLAs."""

from datetime import timedelta

from backend.core.utils import utc_now
from backend.modules.contracts.domain.review import ReviewAssignment


def test_assignment_sla_state_pending_then_overdue():
  assignment = ReviewAssignment(
    contract_id='c1', version_id='v1', reviewer_role='LEGAL',
    organization_id='org-1', sla_hours=48,
  )
  assert assignment.sla_state() == 'PENDING'
  assert assignment.sla_state(utc_now() + timedelta(hours=49)) == 'OVERDUE'
  assignment.status = 'SUBMITTED'
  assert assignment.sla_state(utc_now() + timedelta(hours=49)) == 'SUBMITTED'


def test_default_due_at_uses_sla_hours():
  assignment = ReviewAssignment(
    contract_id='c1', version_id='v1', reviewer_role='FINANCE',
    organization_id='org-1', sla_hours=24,
  )
  assert assignment.due_at is not None
  assert utc_now() < assignment.due_at <= utc_now() + timedelta(hours=25)


def _create_from_template(client, headers, reference):
  response = client.post(
    '/api/v1/contracts/from-template',
    headers=headers,
    json={
      'template_key': 'general-service',
      'title': 'Review flow contract',
      'reference_number': reference,
      'counterparty': 'Gamma Ltd',
      'field_values': {
        'parties': 'Org and Gamma Ltd',
        'contract_value': '100,000 EUR',
        'start_date': '2026-09-01',
        'end_date': '2027-08-31',
        'insurance_percentage': '10%',
        'payment_terms': 'Net 30',
      },
    },
  )
  assert response.json()['success'] is True
  return response.json()['data']['id']


def _current_version(client, headers, contract_id):
  versions = client.get(f'/api/v1/contracts/{contract_id}/versions', headers=headers).json()
  return next(item['id'] for item in versions['data']['items'] if item['is_active'])


def test_send_for_review_creates_parallel_assignments_with_template_slas(authed_client):
  client, headers = authed_client
  contract_id = _create_from_template(client, headers, 'REV-2026-001')

  sent = client.post(f'/api/v1/contracts/{contract_id}/review-assignments', headers=headers, json={})
  assert sent.json()['success'] is True
  items = sent.json()['data']['items']
  assert [item['reviewer_role'] for item in items] == ['LEGAL', 'FINANCE']
  # general-service template SLAs: LEGAL 48h, FINANCE 24h
  by_role = {item['reviewer_role']: item for item in items}
  assert by_role['LEGAL']['sla_hours'] == 48
  assert by_role['FINANCE']['sla_hours'] == 24
  assert all(item['status'] == 'OPEN' and item['sla_state'] == 'PENDING' for item in items)
  assert all(item['due_at'] for item in items)

  detail = client.get(f'/api/v1/contracts/{contract_id}', headers=headers).json()
  assert detail['data']['state'] == 'UNDER_REVIEW'


def test_send_for_review_is_idempotent_per_contract(authed_client):
  client, headers = authed_client
  contract_id = _create_from_template(client, headers, 'REV-2026-002')

  first = client.post(f'/api/v1/contracts/{contract_id}/review-assignments', headers=headers, json={})
  assert first.json()['success'] is True
  second = client.post(f'/api/v1/contracts/{contract_id}/review-assignments', headers=headers, json={})
  body = second.json()
  assert body['success'] is False
  assert 'open review assignments' in body['error']['message']


def test_reviewer_submits_feedback_against_assignment(authed_client):
  client, headers = authed_client
  contract_id = _create_from_template(client, headers, 'REV-2026-003')
  version_id = _current_version(client, headers, contract_id)

  sent = client.post(f'/api/v1/contracts/{contract_id}/review-assignments', headers=headers, json={})
  assignments = {item['reviewer_role']: item for item in sent.json()['data']['items']}

  feedback = client.post(
    f'/api/v1/contracts/{contract_id}/feedback',
    headers=headers,
    json={
      'version_id': version_id,
      'reviewer_role': 'LEGAL',
      'kind': 'SUGGESTION',
      'body': 'Cap liability at contract value',
      'proposed_text': 'Liability is capped at the total contract value.',
      'assignment_id': assignments['LEGAL']['id'],
    },
  )
  assert feedback.json()['success'] is True

  listing = client.get(f'/api/v1/contracts/{contract_id}/review-assignments', headers=headers).json()
  by_role = {item['reviewer_role']: item for item in listing['data']['items']}
  assert by_role['LEGAL']['status'] == 'SUBMITTED'
  assert by_role['FINANCE']['status'] == 'OPEN'

  linked = client.get(f'/api/v1/contracts/{contract_id}/feedback', headers=headers).json()
  assert linked['data']['items'][0]['assignment_id'] == assignments['LEGAL']['id']


def test_feedback_role_mismatch_with_assignment_is_rejected(authed_client):
  client, headers = authed_client
  contract_id = _create_from_template(client, headers, 'REV-2026-004')
  version_id = _current_version(client, headers, contract_id)

  sent = client.post(f'/api/v1/contracts/{contract_id}/review-assignments', headers=headers, json={})
  legal_assignment = next(item for item in sent.json()['data']['items'] if item['reviewer_role'] == 'LEGAL')

  response = client.post(
    f'/api/v1/contracts/{contract_id}/feedback',
    headers=headers,
    json={
      'version_id': version_id,
      'reviewer_role': 'FINANCE',
      'kind': 'COMMENT',
      'body': 'Wrong role',
      'assignment_id': legal_assignment['id'],
    },
  )
  body = response.json()
  assert body['success'] is False
  assert 'does not match' in body['error']['message']


def test_merge_cancels_stale_open_assignments(authed_client):
  client, headers = authed_client
  contract_id = _create_from_template(client, headers, 'REV-2026-005')
  version_id = _current_version(client, headers, contract_id)

  sent = client.post(f'/api/v1/contracts/{contract_id}/review-assignments', headers=headers, json={})
    # simulate both reviewers submitting
  for role in ('LEGAL', 'FINANCE'):
    assignment = next(item for item in sent.json()['data']['items'] if item['reviewer_role'] == role)
    submitted = client.post(
      f'/api/v1/contracts/{contract_id}/feedback',
      headers=headers,
      json={
        'version_id': version_id,
        'reviewer_role': role,
        'kind': 'SUGGESTION',
        'body': f'{role} review comment',
        'proposed_text': f'{role} approved wording.',
        'assignment_id': assignment['id'],
      },
    )
    assert submitted.json()['success'] is True

  feedback_items = client.get(f'/api/v1/contracts/{contract_id}/feedback', headers=headers).json()['data']['items']
  legal_feedback = next(item for item in feedback_items if item['reviewer_role'] == 'LEGAL')

  merged = client.post(
    f'/api/v1/contracts/{contract_id}/feedback/{legal_feedback["id"]}/merge',
    headers=headers,
    json={'new_content': 'Merged official content with legal wording.'},
  )
  assert merged.json()['success'] is True

  assignments = client.get(f'/api/v1/contracts/{contract_id}/review-assignments', headers=headers).json()['data']['items']
  assert all(item['status'] in {'SUBMITTED', 'CANCELLED'} for item in assignments)


def test_review_queue_lists_open_assignments_across_contracts(authed_client):
  client, headers = authed_client
  _create_from_template(client, headers, 'REV-2026-006')
  _create_from_template(client, headers, 'REV-2026-007')
  for reference in ('REV-2026-006', 'REV-2026-007'):
    listing = client.get('/api/v1/contracts', headers=headers, params={'limit': 200}).json()
    contract_id = next(item['id'] for item in listing['data']['items'] if item['reference_number'] == reference)
    sent = client.post(f'/api/v1/contracts/{contract_id}/review-assignments', headers=headers, json={})
    assert sent.json()['success'] is True

  queue = client.get('/api/v1/contracts/review-queue', headers=headers).json()
  assert queue['success'] is True
  assert len(queue['data']['items']) == 4  # two contracts x two roles

  legal_only = client.get('/api/v1/contracts/review-queue', headers=headers, params={'role': 'LEGAL'}).json()
  assert len(legal_only['data']['items']) == 2
  assert all(item['reviewer_role'] == 'LEGAL' for item in legal_only['data']['items'])
  assert all(item['contract_title'] for item in legal_only['data']['items'])

  invalid = client.get('/api/v1/contracts/review-queue', headers=headers, params={'role': 'AUDIT'}).json()
  assert invalid['success'] is False
