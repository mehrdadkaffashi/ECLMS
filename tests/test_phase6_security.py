"""Regression tests for Phase 6 SSRF defense-in-depth helpers."""

import pytest

from backend.bootstrap.application import LLMProfilePayload
from backend.core.security.url_safety import is_safe_outbound_url


@pytest.mark.parametrize(
  'url',
  [
    'http://169.254.169.254/latest/meta-data/',
    'http://metadata.google.internal/computeMetadata/v1/',
    'http://[fe80::1]/',
    'http://0.0.0.0:8000/',
    'file:///etc/passwd',
    'ftp://example.com/file',
  ],
)
def test_always_blocks_metadata_link_local_and_non_http(url: str):
  assert is_safe_outbound_url(url, allow_private=False) is False
  assert is_safe_outbound_url(url, allow_private=True) is False


def test_private_network_allowed_only_for_on_prem_llm():
  assert is_safe_outbound_url('http://ollama:11434/v1', allow_private=True) is True
  assert is_safe_outbound_url('http://127.0.0.1:11434/v1', allow_private=True) is True
  assert is_safe_outbound_url('http://10.0.0.12:8000/v1', allow_private=True) is True

  assert is_safe_outbound_url('http://127.0.0.1:8080/hook', allow_private=False) is False
  assert is_safe_outbound_url('http://10.0.0.12/hook', allow_private=False) is False
  assert is_safe_outbound_url('http://localhost/hook', allow_private=False) is False
  assert is_safe_outbound_url('https://hooks.example.com/eclms', allow_private=False) is True


def test_llm_profile_rejects_metadata_endpoint():
  with pytest.raises(ValueError, match='metadata'):
    LLMProfilePayload(name='bad', llm_api_url='http://169.254.169.254/latest/meta-data/')
  ok = LLMProfilePayload(name='ollama', llm_api_url='http://127.0.0.1:11434/v1')
  assert ok.llm_api_url == 'http://127.0.0.1:11434/v1'
