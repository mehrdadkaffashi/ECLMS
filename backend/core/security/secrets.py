"""Authenticated encryption for credentials persisted by ECLMS."""

from __future__ import annotations

from cryptography.fernet import Fernet, InvalidToken

_PREFIX = 'v1:'


def encrypt_secret(value: str, key: str) -> str:
  """Encrypt a credential using a deployment-managed Fernet key."""
  if not value:
    raise ValueError('Secret must not be empty')
  return _PREFIX + Fernet(key.encode('ascii')).encrypt(value.encode('utf-8')).decode('ascii')


def decrypt_secret(value: str, key: str | None) -> str:
  """Decrypt a stored credential, retaining read compatibility with legacy rows."""
  if not value.startswith(_PREFIX):
    return value
  if not key:
    raise ValueError('ECLMS_WEBHOOK_ENCRYPTION_KEY is required to decrypt stored webhook secrets')
  try:
    return Fernet(key.encode('ascii')).decrypt(value[len(_PREFIX):].encode('ascii')).decode('utf-8')
  except (InvalidToken, ValueError, UnicodeDecodeError) as exc:
    raise ValueError('Stored webhook secret cannot be decrypted') from exc


def validate_fernet_key(key: str) -> bool:
  try:
    Fernet(key.encode('ascii'))
  except (ValueError, UnicodeEncodeError):
    return False
  return True
