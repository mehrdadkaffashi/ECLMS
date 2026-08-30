"""Phase 9.5: /live + /ready split, and PII redaction in validation errors."""

import json

from fastapi.testclient import TestClient

from backend.main import app


def test_live_endpoint():
  with TestClient(app) as client:
    res = client.get('/live')
    assert res.status_code == 200
    assert res.json()['status'] == 'alive'


def test_ready_endpoint_when_database_up():
  with TestClient(app) as client:
    res = client.get('/ready')
    assert res.status_code == 200
    assert res.json()['status'] == 'ready'
    assert res.json()['database'] == 'ok'


def test_validation_error_redacts_input(authed_client):
  """A failed validation must not echo the submitted PII value in the response."""
  client, headers = authed_client
  res = client.post(
    '/api/v1/contracts',
    headers=headers,
    json={'title': '', 'reference_number': 'R-1', 'counterparty': 'X'},  # empty title -> 422
  )
  assert res.status_code == 422
  body = res.json()
  assert body['success'] is False
  # The submitted value must not appear anywhere in the response.
  assert '' not in json.dumps(body) or 'input' not in json.dumps(body)
  # The errors array is present but carries no input value.
  errors = body['error']['details']['errors']
  for entry in errors:
    assert 'input' not in entry