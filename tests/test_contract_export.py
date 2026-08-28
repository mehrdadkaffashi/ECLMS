"""DOCX and PDF contract export tests (Phase 7).

`export_service.py` is 319 lines and was entirely untested, despite five
consecutive `fix:` commits on it (3ca6170, 16826de, 33a7f84, cf1d331, 15e8db0).
These tests pin the behaviour those fixes established: template-independent
export, list rendering (the latent crash in `add_rich_docx_content`), table
handling, letterhead extraction, and graceful degradation on a malformed
template.
"""

from io import BytesIO

import pytest

from backend.modules.contracts.application.export_service import (
  _active,
  _structure,
  build_docx,
  build_pdf,
)

CONTRACT = {
  'title': 'Service Agreement',
  'reference': 'SA-2026-001',
  'counterparty': 'Acme Corp',
}


def _version(**overrides):
  base = {'id': 'v1', 'version_number': 1, 'is_active': True, 'content': None, 'structure': None}
  base.update(overrides)
  return base


def _docx_text(payload: bytes) -> str:
  from docx import Document

  document = Document(BytesIO(payload))
  parts = [paragraph.text for paragraph in document.paragraphs]
  for table in document.tables:
    for row in table.rows:
      parts.extend(cell.text for cell in row.cells)
  return '\n'.join(parts)


def _docx_tables(payload: bytes):
  from docx import Document

  return Document(BytesIO(payload)).tables


# --- _active ---------------------------------------------------------------


def test_active_version_is_the_flagged_one():
  versions = [_version(id='v1', is_active=False), _version(id='v2', is_active=True)]
  assert _active(versions)['id'] == 'v2'


def test_active_falls_back_to_the_last_version_when_none_is_flagged():
  versions = [_version(id='v1', is_active=False), _version(id='v2', is_active=False)]
  assert _active(versions)['id'] == 'v2'


def test_active_of_empty_list_is_an_empty_dict():
  assert _active([]) == {}


# --- _structure ------------------------------------------------------------


def test_structure_prefers_the_structured_tree():
  version = _version(structure=[{'title': 'Scope'}], content='ignored legacy text')
  assert _structure(version) == [{'title': 'Scope'}]


def test_legacy_plain_content_is_wrapped_as_a_single_article():
  nodes = _structure(_version(content='Legacy body text'))
  assert len(nodes) == 1
  assert nodes[0]['id'] == 'legacy'
  assert nodes[0]['title'] == 'Contract content'
  assert nodes[0]['body'] == 'Legacy body text'


def test_version_with_neither_structure_nor_content_yields_no_articles():
  assert _structure(_version()) == []
  assert _structure(_version(content='   ')) == []


# --- build_docx ------------------------------------------------------------


def test_docx_export_produces_a_valid_document():
  payload = build_docx(**CONTRACT, version=_version(content='Body text'))
  assert payload.startswith(b'PK')  # a .docx is a zip
  assert len(payload) > 1000


def test_docx_contains_title_reference_and_counterparty():
  text = _docx_text(build_docx(**CONTRACT, version=_version(content='Body')))
  assert 'Service Agreement' in text
  assert 'SA-2026-001' in text
  assert 'Acme Corp' in text


def test_docx_renders_derived_article_numbers():
  version = _version(structure=[{'title': 'Scope'}, {'title': 'Payment'}])
  text = _docx_text(build_docx(**CONTRACT, version=version))
  assert 'Article 1 - Scope' in text
  assert 'Article 2 - Payment' in text


def test_docx_renders_sub_articles_without_the_article_word():
  version = _version(structure=[{'title': 'Scope', 'children': [{'title': 'Exclusions'}]}])
  text = _docx_text(build_docx(**CONTRACT, version=version))
  assert 'Article 1 - Scope' in text
  assert '1-1 Exclusions' in text


def test_docx_renders_notes():
  version = _version(structure=[{'title': 'Scope', 'notes': ['Subject to annex A']}])
  text = _docx_text(build_docx(**CONTRACT, version=version))
  assert 'Subject to annex A' in text


def test_docx_export_of_an_empty_version_still_succeeds():
  payload = build_docx(**CONTRACT, version=_version())
  assert payload.startswith(b'PK')
  assert 'Service Agreement' in _docx_text(payload)


# --- build_docx: rich content ----------------------------------------------


def test_docx_renders_an_unordered_list():
  """Regression: list state was read before assignment in add_rich_docx_content."""
  version = _version(structure=[{'title': 'Terms', 'body': '<ul><li>first</li><li>second</li></ul>'}])
  text = _docx_text(build_docx(**CONTRACT, version=version))
  assert '• first' in text
  assert '• second' in text


def test_docx_numbers_an_ordered_list_sequentially():
  version = _version(structure=[{'title': 'Terms', 'body': '<ol><li>alpha</li><li>beta</li><li>gamma</li></ol>'}])
  text = _docx_text(build_docx(**CONTRACT, version=version))
  assert '1. alpha' in text
  assert '2. beta' in text
  assert '3. gamma' in text


def test_docx_restarts_list_numbering_after_a_paragraph():
  body = '<ol><li>one</li></ol><p>interruption</p><ol><li>one again</li></ol>'
  text = _docx_text(build_docx(**CONTRACT, version=_version(structure=[{'title': 'T', 'body': body}])))
  assert text.count('1. ') == 2


def test_docx_renders_a_table_with_its_cells():
  body = '<table><tr><th>Item</th><th>Cost</th></tr><tr><td>Widget</td><td>100</td></tr></table>'
  payload = build_docx(**CONTRACT, version=_version(structure=[{'title': 'Schedule', 'body': body}]))
  tables = _docx_tables(payload)
  assert len(tables) == 1
  assert len(tables[0].rows) == 2
  assert tables[0].cell(0, 0).text == 'Item'
  assert tables[0].cell(1, 1).text == '100'


def test_docx_skips_an_empty_table():
  payload = build_docx(**CONTRACT, version=_version(structure=[{'title': 'T', 'body': '<table></table>'}]))
  assert _docx_tables(payload) == []


def test_docx_applies_inline_emphasis():
  from docx import Document

  body = '<p><strong>bold</strong> and <em>italic</em> and <u>underline</u></p>'
  payload = build_docx(**CONTRACT, version=_version(structure=[{'title': 'T', 'body': body}]))
  runs = [run for paragraph in Document(BytesIO(payload)).paragraphs for run in paragraph.runs]
  assert any(run.text == 'bold' and run.bold for run in runs)
  assert any(run.text == 'italic' and run.italic for run in runs)
  assert any(run.text == 'underline' and run.underline for run in runs)


def test_docx_applies_paragraph_alignment_from_inline_style():
  from docx import Document
  from docx.enum.text import WD_ALIGN_PARAGRAPH

  body = '<p style="text-align:center">centred</p><p style="text-align:right">right</p>'
  payload = build_docx(**CONTRACT, version=_version(structure=[{'title': 'T', 'body': body}]))
  alignments = {
    paragraph.text: paragraph.alignment
    for paragraph in Document(BytesIO(payload)).paragraphs
    if paragraph.text in {'centred', 'right'}
  }
  assert alignments['centred'] == WD_ALIGN_PARAGRAPH.CENTER
  assert alignments['right'] == WD_ALIGN_PARAGRAPH.RIGHT


def test_docx_ignores_an_undecodable_inline_image():
  """A broken data URI must not abort the export."""
  body = '<p>text<img src="data:image/png;base64,!!!not-base64!!!"></p>'
  payload = build_docx(**CONTRACT, version=_version(structure=[{'title': 'T', 'body': body}]))
  assert 'text' in _docx_text(payload)


def test_docx_ignores_a_non_data_uri_image():
  body = '<p>text<img src="https://example.com/x.png"></p>'
  payload = build_docx(**CONTRACT, version=_version(structure=[{'title': 'T', 'body': body}]))
  assert 'text' in _docx_text(payload)


# --- build_docx: organization template ------------------------------------


def test_docx_export_uses_an_uploaded_template():
  from docx import Document

  template = BytesIO()
  source = Document()
  source.add_paragraph('LETTERHEAD MARKER')
  source.save(template)

  payload = build_docx(**CONTRACT, version=_version(content='Body'), template_bytes=template.getvalue())
  text = _docx_text(payload)
  assert 'LETTERHEAD MARKER' in text
  assert 'Service Agreement' in text


def test_docx_export_is_template_independent():
  """Regression 16826de: exports must work with and without a template."""
  from docx import Document

  template = BytesIO()
  Document().save(template)

  without = build_docx(**CONTRACT, version=_version(content='Body'))
  with_template = build_docx(**CONTRACT, version=_version(content='Body'), template_bytes=template.getvalue())
  for payload in (without, with_template):
    assert payload.startswith(b'PK')
    assert 'Service Agreement' in _docx_text(payload)


# --- build_pdf -------------------------------------------------------------


def test_pdf_export_produces_a_valid_document():
  payload = build_pdf(**CONTRACT, version=_version(content='Body text'))
  assert payload.startswith(b'%PDF')
  assert payload.rstrip().endswith(b'%%EOF')


def test_pdf_export_of_structured_content_succeeds():
  version = _version(structure=[
    {'title': 'Scope', 'body': '<p>Deliverables</p>', 'notes': ['annex A'],
     'children': [{'title': 'Exclusions', 'body': '<p>Out of scope</p>'}]},
    {'title': 'Payment', 'body': '<p>Net 30</p>'},
  ])
  assert build_pdf(**CONTRACT, version=version).startswith(b'%PDF')


def test_pdf_export_renders_a_table():
  body = '<p>before</p><table><tr><th>Item</th></tr><tr><td>Widget</td></tr></table><p>after</p>'
  payload = build_pdf(**CONTRACT, version=_version(structure=[{'title': 'Schedule', 'body': body}]))
  assert payload.startswith(b'%PDF')
  assert len(payload) > 1000


def test_pdf_export_handles_an_empty_table():
  payload = build_pdf(**CONTRACT, version=_version(structure=[{'title': 'T', 'body': '<table></table>'}]))
  assert payload.startswith(b'%PDF')


def test_pdf_export_escapes_ampersands():
  """Unescaped '&' breaks reportlab's inline markup parser."""
  version = _version(structure=[{'title': 'T', 'body': '<p>Smith &amp; Jones &amp; Co</p>'}])
  assert build_pdf(**CONTRACT, version=version).startswith(b'%PDF')


def test_pdf_export_of_an_empty_version_still_succeeds():
  assert build_pdf(**CONTRACT, version=_version()).startswith(b'%PDF')


def test_pdf_export_survives_a_malformed_template():
  """A template that is not a readable zip must degrade, not raise."""
  payload = build_pdf(**CONTRACT, version=_version(content='Body'), template_bytes=b'not-a-docx-at-all')
  assert payload.startswith(b'%PDF')


def test_pdf_export_survives_a_template_with_no_media():
  from docx import Document

  template = BytesIO()
  Document().save(template)
  payload = build_pdf(**CONTRACT, version=_version(content='Body'), template_bytes=template.getvalue())
  assert payload.startswith(b'%PDF')


def test_pdf_export_extracts_letterhead_bands_from_a_template_image():
  """Regression 33a7f84/cf1d331: header and footer are cropped from the
  full-page letterhead image rather than the whole page being scaled."""
  pytest.importorskip('PIL')
  from zipfile import ZipFile

  from PIL import Image

  letterhead = BytesIO()
  # Tall enough for the footer crop band (0, 3260)-(w, 3535) to exist.
  Image.new('RGB', (2480, 3600), 'white').save(letterhead, format='PNG')

  template = BytesIO()
  with ZipFile(template, 'w') as archive:
    archive.writestr('word/media/image1.png', letterhead.getvalue())

  payload = build_pdf(**CONTRACT, version=_version(content='Body'), template_bytes=template.getvalue())
  assert payload.startswith(b'%PDF')
  # With a letterhead the top margin grows to clear the header band, so the
  # document differs from the plain export.
  assert payload != build_pdf(**CONTRACT, version=_version(content='Body'))


def test_both_formats_render_the_same_structure():
  version = _version(structure=[{'title': 'Scope', 'body': '<p>Deliverables</p>'}])
  docx_payload = build_docx(**CONTRACT, version=version)
  pdf_payload = build_pdf(**CONTRACT, version=version)
  assert 'Article 1 - Scope' in _docx_text(docx_payload)
  assert pdf_payload.startswith(b'%PDF')
