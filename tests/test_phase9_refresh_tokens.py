"""Phase 9.1: refresh token rotation and revocation.

Access tokens are short-lived; a refresh token rotates them, and logout
revokes the refresh token so it can no longer be used to mint a new pair.
"""

from fastapi.testclient import TestClient

from backend.main import app


def _login(client, username='admin', password='admin'):
  return client.post('/api/v1/identity/auth/login', json={'username': username, 'password': password})


def test_login_returns_access_and_refresh_tokens():
  with TestClient(app) as client:
    body = _login(client).json()
    assert body['success'] is True
    data = body['data']
    assert data['access_token']
    assert data['refresh_token']
    assert data['token_type'] == 'bearer'


def test_refresh_token_rotates():
  """A refresh token yields a new access+refresh pair and the old one dies."""
  with TestClient(app) as client:
    login = _login(client).json()['data']
    old_refresh = login['refresh_token']

    refreshed = client.post(
      '/api/v1/identity/auth/refresh', json={'refresh_token': old_refresh}
    )
    assert refreshed.json()['success'] is True
    new_data = refreshed.json()['data']
    assert new_data['access_token']
    assert new_data['refresh_token'] != old_refresh

    # The old refresh token is now revoked (rotation) and must fail.
    reuse = client.post(
      '/api/v1/identity/auth/refresh', json={'refresh_token': old_refresh}
    )
    assert reuse.json()['success'] is False
    assert reuse.json()['error']['code'] == 'UNAUTHORIZED'


def test_refresh_token_invalid_rejected():
  with TestClient(app) as client:
    bad = client.post('/api/v1/identity/auth/refresh', json={'refresh_token': 'not-a-real-token'})
    assert bad.json()['success'] is False
    assert bad.json()['error']['code'] == 'UNAUTHORIZED'


def test_logout_revokes_refresh_token():
  with TestClient(app) as client:
    login = _login(client).json()['data']
    refresh = login['refresh_token']

    out = client.post('/api/v1/identity/auth/logout', json={'refresh_token': refresh})
    assert out.json()['success'] is True

    # After logout the refresh token cannot be used.
    reused = client.post('/api/v1/identity/auth/refresh', json={'refresh_token': refresh})
    assert reused.json()['success'] is False
    assert reused.json()['error']['code'] == 'UNAUTHORIZED'


def test_refresh_token_remains_valid_after_login():
  """A fresh, un-revoked refresh token still works before logout."""
  with TestClient(app) as client:
    refresh = _login(client).json()['data']['refresh_token']
    refreshed = client.post('/api/v1/identity/auth/refresh', json={'refresh_token': refresh})
    assert refreshed.json()['success'] is True