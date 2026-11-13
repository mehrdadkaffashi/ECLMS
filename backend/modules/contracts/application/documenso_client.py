"""Small provider adapter for the self-hosted Documenso V2 API."""

from __future__ import annotations

import json
from io import BytesIO
from urllib.parse import urlsplit

import httpx


class DocumensoNotConfigured(RuntimeError):
  pass


class DocumensoDeliveryError(RuntimeError):
  pass


class DocumensoClient:
  def __init__(self, *, base_url: str, api_token: str, timeout: float = 30.0) -> None:
    if not api_token:
      raise DocumensoNotConfigured('Documenso API token is not configured')
    parsed = urlsplit(base_url)
    if parsed.scheme not in {'http', 'https'} or not parsed.netloc or parsed.username or parsed.password:
      raise ValueError('Documenso base URL must be an absolute http(s) URL without embedded credentials')
    if timeout <= 0 or timeout > 300:
      raise ValueError('Documenso timeout must be between 0 and 300 seconds')
    self.base_url = base_url.rstrip('/')
    self.api_token = api_token
    self.timeout = timeout

  async def create_and_distribute(self, *, title: str, pdf_bytes: bytes, recipients: list[dict], page_count: int) -> dict:
    fields_by_recipient: list[dict] = []
    signers = [item for item in recipients if item.get('recipient_type') == 'SIGNER']
    for index, item in enumerate(signers):
      # Signature fields are placed in a predictable final-page signature block.
      x = 8 + (index % 2) * 48
      y = 82 + (index // 2) * 10
      fields_by_recipient.append({
        'email': item['email'],
        'name': item['name'],
        'role': 'SIGNER',
        'fields': [
          {'identifier': 0, 'type': 'SIGNATURE', 'page': page_count, 'positionX': x, 'positionY': y, 'width': 38, 'height': 6},
          {'identifier': 0, 'type': 'NAME', 'page': page_count, 'positionX': x, 'positionY': y + 6, 'width': 38, 'height': 3},
          {'identifier': 0, 'type': 'DATE', 'page': page_count, 'positionX': x, 'positionY': y + 9, 'width': 25, 'height': 3},
        ],
      })
    for item in recipients:
      if item.get('recipient_type') != 'SIGNER':
        role = item.get('recipient_type') if item.get('recipient_type') in {'APPROVER', 'CC'} else 'CC'
        fields_by_recipient.append({'email': item['email'], 'name': item['name'], 'role': role})
    payload = {'type': 'DOCUMENT', 'title': title, 'recipients': fields_by_recipient}
    headers = {'Authorization': self.api_token}
    async with httpx.AsyncClient(timeout=self.timeout) as client:
      response = await client.post(
        f'{self.base_url}/envelope/create',
        headers=headers,
        data={'payload': json.dumps(payload)},
        files={'files': ('contract.pdf', BytesIO(pdf_bytes), 'application/pdf')},
        follow_redirects=False,
      )
      try:
        response.raise_for_status()
        envelope = response.json()
      except (httpx.HTTPError, ValueError) as exc:
        raise DocumensoDeliveryError('Documenso envelope creation failed') from exc
      envelope_id = envelope.get('id') or envelope.get('envelopeId')
      if not envelope_id:
        raise RuntimeError('Documenso did not return an envelope id')
      distributed = await client.post(
        f'{self.base_url}/envelope/distribute',
        headers={**headers, 'Content-Type': 'application/json'},
        json={'envelopeId': envelope_id},
        follow_redirects=False,
      )
      try:
        distributed.raise_for_status()
      except httpx.HTTPError as exc:
        raise DocumensoDeliveryError('Documenso envelope distribution failed') from exc
      return {'envelope_id': envelope_id, 'response': envelope}
