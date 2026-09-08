"""Unit tests for the contract lifecycle state machine."""

import pytest

from backend.core.exceptions import StateTransitionError
from backend.modules.contracts.domain.contract import Contract


def _contract() -> Contract:
  return Contract(
    title='Test',
    reference_number='REF-1',
    counterparty='ACME',
    organization_id='org-default',
    owner_id='admin',
  )


def test_new_contract_starts_in_draft():
  assert _contract().state == 'DRAFT'


@pytest.mark.parametrize(
  'transitions,expected',
  [
    (['SUBMITTED'], 'SUBMITTED'),
    (['SUBMITTED', 'UNDER_REVIEW'], 'UNDER_REVIEW'),
    (['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'], 'APPROVED'),
    (['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'EXECUTED'], 'EXECUTED'),
    (['SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'EXECUTED', 'ACTIVE'], 'ACTIVE'),
  ],
)
def test_valid_lifecycle_transitions(transitions, expected):
  contract = _contract()
  for state in transitions:
    contract.transition_to(state)
  assert contract.state == expected


def test_rejected_transition_raises():
  contract = _contract()
  with pytest.raises(StateTransitionError):
    contract.transition_to('APPROVED')


def test_no_bypass_of_states():
  contract = _contract()
  contract.transition_to('SUBMITTED')
  with pytest.raises(StateTransitionError):
    contract.transition_to('ACTIVE')


def test_metadata_only_patch_preserves_active_content(authed_client):
  """A PATCH without content must carry the active version's text forward.

  Regression: title-only updates snapshotted a new active version with
  content=None, silently orphaning the analyzable text (AI review, clauses,
  risk, and search then operated on an empty document).
  """
  client, headers = authed_client
  body = 'The contractor accepts unlimited liability for all damages.'
  r = client.post(
    '/api/v1/contracts',
    json={'title': 'Carry', 'reference_number': 'CARRY-1', 'counterparty': 'ACME', 'content': body},
    headers=headers,
  )
  assert r.status_code == 200, r.text
  cid = r.json()['data']['id']

  p = client.patch(f'/api/v1/contracts/{cid}', json={'title': 'Carry v2'}, headers=headers)
  assert p.status_code == 200, p.text

  versions = client.get(f'/api/v1/contracts/{cid}/versions', headers=headers).json()['data']['items']
  assert len(versions) == 2
  assert versions[1]['content'] == body

  review = client.get(f'/api/v1/intelligence/review/{cid}?provider=rules', headers=headers)
  assert review.status_code == 200, review.text
  assert 'Unlimited liability' in {f['title'] for f in review.json()['data']['findings']}


def test_explicit_content_patch_replaces_text(authed_client):
  """Passing content still replaces the active text (no stale carry-forward)."""
  client, headers = authed_client
  r = client.post(
    '/api/v1/contracts',
    json={'title': 'Replace', 'reference_number': 'REPL-1', 'counterparty': 'ACME', 'content': 'Original text.'},
    headers=headers,
  )
  cid = r.json()['data']['id']

  p = client.patch(f'/api/v1/contracts/{cid}', json={'content': 'Revised text.'}, headers=headers)
  assert p.status_code == 200, p.text

  versions = client.get(f'/api/v1/contracts/{cid}/versions', headers=headers).json()['data']['items']
  assert len(versions) == 2
  assert versions[0]['content'] == 'Original text.'
  assert versions[1]['content'] == 'Revised text.'
