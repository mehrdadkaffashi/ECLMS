"""Tests for the LLM test-connection endpoint (verify before saving).

Covers the probe helper (success, auth failure, transport failure, empty
URL) and the route contract: admin-only, profile resolution server-side,
and secrets never echoed back.
"""

from __future__ import annotations

import httpx
import pytest

from backend.modules.intelligence.application.review_provider import probe_llm_connection


def _ok_transport(*, status=200):
    def handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path.endswith('/chat/completions')
        assert request.headers['Authorization'] == 'Bearer sk-test'
        return httpx.Response(status, json={'choices': [{'message': {'content': 'ok'}}]})
    return httpx.MockTransport(handler)


def _status_transport(status: int):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(status, json={'error': 'nope'})
    return httpx.MockTransport(handler)


@pytest.mark.asyncio
async def test_probe_success():
    async with httpx.AsyncClient(transport=_ok_transport()) as client:
        result = await probe_llm_connection(
            api_url='https://llm.example.com/v1', api_key='sk-test', model='m', http_client=client,
        )
    assert result['ok'] is True
    assert result['endpoint'].endswith('/chat/completions')
    assert result['model'] == 'm'
    assert 'llm_api_key' not in result and 'sk-test' not in str(result)


@pytest.mark.asyncio
async def test_probe_rejects_bad_key_without_echoing_it():
    async with httpx.AsyncClient(transport=_status_transport(401)) as client:
        result = await probe_llm_connection(
            api_url='https://llm.example.com/v1', api_key='sk-secret-xyz', model='m', http_client=client,
        )
    assert result['ok'] is False
    assert '401' in result['error']
    assert 'sk-secret-xyz' not in str(result)


@pytest.mark.asyncio
async def test_probe_transport_failure_is_data_not_crash():
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError('refused')
    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        result = await probe_llm_connection(
            api_url='http://localhost:9/v1', api_key='k', model='m', http_client=client,
        )
    assert result['ok'] is False
    assert 'error' in result


@pytest.mark.asyncio
async def test_probe_empty_url():
    result = await probe_llm_connection(api_url='', api_key='k', model='m')
    assert result['ok'] is False


def test_route_requires_authentication(authed_client):
    client, _ = authed_client
    r = client.post('/api/v1/config/llm-test-connection', json={'llm_api_url': 'http://x'})
    assert r.status_code == 401


def test_route_requires_manage_permission(authed_client):
    client, admin = authed_client
    viewer = client.post(
        '/api/v1/identity/users',
        json={'username': 'tc-viewer', 'email': 'tc@e.local', 'full_name': 'T',
              'password': 'password123', 'role': 'VIEWER'},
        headers=admin,
    )
    assert viewer.status_code == 200, viewer.text
    login = client.post('/api/v1/identity/auth/login', json={'username': 'tc-viewer', 'password': 'password123'})
    viewer_headers = {'Authorization': f"Bearer {login.json()['data']['access_token']}"}
    r = client.post(
        '/api/v1/config/llm-test-connection',
        json={'llm_api_url': 'https://llm.example.com/v1'},
        headers=viewer_headers,
    )
    assert r.status_code == 403


def test_route_rejects_non_url(authed_client):
    client, admin = authed_client
    r = client.post(
        '/api/v1/config/llm-test-connection',
        json={'llm_api_url': 'not-a-url'},
        headers=admin,
    )
    assert r.status_code == 422
    assert r.json()['error']['code'] == 'VALIDATION_ERROR'


def test_route_tests_stored_profile_without_disclosing_key(authed_client, monkeypatch):
    import backend.modules.intelligence.application.review_provider as provider_mod

    seen: dict = {}

    async def fake_probe(*, api_url, api_key, model, timeout_seconds=15, http_client=None):
        seen.update(api_url=api_url, api_key=api_key, model=model)
        return {'ok': True, 'endpoint': api_url, 'model': model, 'latency_ms': 3}

    monkeypatch.setattr(provider_mod, 'probe_llm_connection', fake_probe)

    client, admin = authed_client
    saved = client.patch(
        '/api/v1/config/llm-settings',
        json={'profiles': [{'name': 'probe-me', 'llm_api_url': 'https://llm.example.com/v1',
                            'llm_api_key': 'sk-stored-secret', 'llm_model': 'probe-model'}],
              'active_llm_profile': 'probe-me'},
        headers=admin,
    )
    assert saved.status_code == 200, saved.text

    r = client.post('/api/v1/config/llm-test-connection', json={'profile_name': 'probe-me'}, headers=admin)
    assert r.status_code == 200, r.text
    assert r.json()['data']['ok'] is True
    assert seen['api_key'] == 'sk-stored-secret'
    assert 'sk-stored-secret' not in r.text


def test_route_unknown_profile_is_validation_error(authed_client):
    client, admin = authed_client
    r = client.post('/api/v1/config/llm-test-connection', json={'profile_name': 'nope'}, headers=admin)
    assert r.status_code == 422
