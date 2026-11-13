import pytest

from backend.modules.contracts.interfaces.routes import _valid_signature

from backend.modules.contracts.application.documenso_client import (
  DocumensoClient,
  DocumensoNotConfigured,
)


def test_documenso_client_rejects_unsafe_configuration():
  with pytest.raises(DocumensoNotConfigured):
    DocumensoClient(base_url='https://sign.example', api_token='')
  with pytest.raises(ValueError, match='absolute http'):
    DocumensoClient(base_url='file:///tmp/sign', api_token='token')
  with pytest.raises(ValueError, match='embedded credentials'):
    DocumensoClient(base_url='https://user:pass@sign.example', api_token='token')
  with pytest.raises(ValueError, match='between 0 and 300'):
    DocumensoClient(base_url='https://sign.example', api_token='token', timeout=301)


def test_signature_callback_uses_constant_time_hmac_shape():
  body = b'{"contract_id":"c1","status":"SIGNED"}'
  import hashlib
  import hmac

  signature = hmac.new(b'secret', body, hashlib.sha256).hexdigest()
  assert _valid_signature(body, signature, 'secret')
  assert _valid_signature(body, f'sha256={signature}', 'secret')
  assert not _valid_signature(body, signature[:-1] + '0', 'secret')
  assert not _valid_signature(body, signature, 'wrong-secret')
