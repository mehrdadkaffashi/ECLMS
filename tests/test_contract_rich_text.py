"""Contract rich-text sanitization and structure numbering (Phase 7).

`rich_text.py` is the server-side XSS boundary for contract bodies: the
frontend `contentEditable` editor pushes raw `innerHTML` into state and sends it
on save, so this sanitizer is what stops hostile markup reaching persistence.
It had no tests. `structure.py` derives article numbering from list order, which
is the invariant that makes inserting an article renumber its siblings.
"""

from backend.modules.contracts.domain.rich_text import rich_text_to_plain, sanitize_rich_text
from backend.modules.contracts.domain.structure import (
  normalize_structure,
  numbered_structure,
  render_structure,
)

# --- sanitize_rich_text: allowed content survives ---------------------------


def test_allowed_formatting_tags_survive():
  assert sanitize_rich_text('<p>Hello <strong>world</strong></p>') == '<p>Hello <strong>world</strong></p>'


def test_allowed_structural_tags_survive():
  html = '<table><thead><tr><th>H</th></tr></thead><tbody><tr><td>C</td></tr></tbody></table>'
  assert sanitize_rich_text(html) == html


def test_list_markup_survives():
  assert sanitize_rich_text('<ul><li>a</li><li>b</li></ul>') == '<ul><li>a</li><li>b</li></ul>'


def test_void_tags_are_not_closed():
  out = sanitize_rich_text('<p>line<br></p>')
  assert out == '<p>line<br></p>'
  assert '</br>' not in out


def test_self_closing_tag_is_handled():
  assert sanitize_rich_text('<p>a<br/>b</p>') == '<p>a<br>b</p>'


def test_layout_attributes_are_preserved():
  out = sanitize_rich_text('<p dir="rtl" align="right" style="color:red">متن</p>')
  assert 'dir="rtl"' in out
  assert 'align="right"' in out
  assert 'style="color:red"' in out


def test_data_uri_images_are_allowed():
  out = sanitize_rich_text('<img src="data:image/png;base64,AAAA" alt="seal">')
  assert 'src="data:image/png;base64,AAAA"' in out
  assert 'alt="seal"' in out


# --- sanitize_rich_text: hostile content is removed -------------------------


def test_script_element_and_its_content_are_dropped():
  out = sanitize_rich_text('<p>before</p><script>alert(1)</script><p>after</p>')
  assert 'script' not in out
  assert 'alert' not in out
  assert out == '<p>before</p><p>after</p>'


def test_style_element_content_is_dropped():
  out = sanitize_rich_text('<style>body{display:none}</style><p>ok</p>')
  assert 'display:none' not in out
  assert out == '<p>ok</p>'


def test_iframe_object_embed_form_are_dropped():
  for tag in ('iframe', 'object', 'embed', 'form'):
    out = sanitize_rich_text(f'<{tag}>payload</{tag}><p>ok</p>')
    assert tag not in out, tag
    assert 'payload' not in out, tag
    assert out == '<p>ok</p>', tag


def test_event_handler_attributes_are_stripped():
  out = sanitize_rich_text('<img src="data:image/png;base64,AA" onerror="steal()">')
  assert 'onerror' not in out
  assert 'steal' not in out


def test_onclick_on_allowed_tag_is_stripped():
  out = sanitize_rich_text('<div onclick="x()">text</div>')
  assert 'onclick' not in out
  assert out == '<div>text</div>'


def test_non_data_uri_image_source_is_stripped():
  out = sanitize_rich_text('<img src="https://tracker.example/pixel.gif">')
  assert 'tracker.example' not in out
  assert out == '<img>'


def test_javascript_uri_image_source_is_stripped():
  out = sanitize_rich_text('<img src="javascript:alert(1)">')
  assert 'javascript' not in out


def test_anchor_tag_is_dropped_entirely():
  # 'a' is not in the allow-list, so the tag goes and only its text remains.
  out = sanitize_rich_text('<a href="https://evil.example">click</a>')
  assert 'href' not in out
  assert 'evil.example' not in out
  assert out == 'click'


def test_unknown_attributes_are_dropped():
  out = sanitize_rich_text('<p class="x" id="y" data-foo="z">t</p>')
  assert out == '<p>t</p>'


def test_text_is_html_escaped():
  out = sanitize_rich_text('<p>5 < 6 & 7 > 2</p>')
  assert '&lt;' in out
  assert '&amp;' in out
  assert '<script' not in out


def test_nested_disallowed_element_does_not_leak_content():
  out = sanitize_rich_text('<div><script><p>hidden</p></script></div><p>shown</p>')
  assert 'hidden' not in out
  assert 'shown' in out


def test_sanitizing_is_idempotent():
  once = sanitize_rich_text('<p onclick="x()">a<script>b</script></p>')
  assert sanitize_rich_text(once) == once


def test_empty_input_returns_empty():
  assert sanitize_rich_text('') == ''


def test_plain_text_is_preserved():
  assert sanitize_rich_text('Just words.') == 'Just words.'


# --- rich_text_to_plain ----------------------------------------------------


def test_plain_text_extraction_strips_markup():
  assert rich_text_to_plain('<p>Hello <strong>world</strong></p>') == 'Hello world'


def test_block_elements_become_line_breaks():
  assert rich_text_to_plain('<p>one</p><p>two</p>') == 'one\n\ntwo'


def test_list_items_are_separated():
  out = rich_text_to_plain('<ul><li>a</li><li>b</li></ul>')
  assert 'a' in out
  assert 'b' in out
  assert out.splitlines()[0] != out.splitlines()[-1]


def test_table_cells_are_spaced_not_concatenated():
  out = rich_text_to_plain('<table><tr><td>A</td><td>B</td></tr></table>')
  assert 'A' in out
  assert 'B' in out
  assert 'AB' not in out


def test_leading_and_trailing_whitespace_is_trimmed():
  assert rich_text_to_plain('<p>  padded  </p>') == 'padded'


def test_empty_html_yields_empty_string():
  assert rich_text_to_plain('') == ''


# --- normalize_structure ---------------------------------------------------


def test_non_list_input_normalizes_to_empty():
  for value in (None, 'text', 42, {'title': 'x'}):
    assert normalize_structure(value) == []


def test_non_dict_entries_are_discarded():
  assert normalize_structure(['string', 7, None, {'title': 'Kept'}]) == [
    {
      'id': '', 'title': 'Kept', 'body': '', 'children': [], 'notes': [],
      'governance': {
        'classifications': [], 'control_mode': 'COMMENT_ONLY',
        'review_roles': [], 'approver_roles': [],
        'is_confidential': False, 'is_mandatory': False,
      },
    }
  ]


def test_normalization_fills_every_field():
  node = normalize_structure([{'title': 'T'}])[0]
  assert set(node) == {'id', 'title', 'body', 'children', 'notes', 'governance'}


def test_titles_are_trimmed():
  assert normalize_structure([{'title': '  Scope  '}])[0]['title'] == 'Scope'


def test_body_is_sanitized_during_normalization():
  node = normalize_structure([{'title': 'T', 'body': '<p onclick="x()">b</p><script>bad</script>'}])[0]
  assert 'onclick' not in node['body']
  assert 'bad' not in node['body']


def test_blank_notes_are_dropped_and_others_trimmed():
  node = normalize_structure([{'title': 'T', 'notes': ['  keep  ', '', '   ']}])[0]
  assert node['notes'] == ['keep']


def test_children_are_normalized_recursively():
  tree = normalize_structure([{'title': 'A', 'children': [{'title': 'B', 'children': [{'title': 'C'}]}]}])
  assert tree[0]['children'][0]['children'][0]['title'] == 'C'


# --- numbered_structure ----------------------------------------------------


def test_numbers_are_derived_from_order():
  numbered, _, _ = numbered_structure([{'title': 'First'}, {'title': 'Second'}])
  assert [node['number'] for node in numbered] == ['1', '2']


def test_child_numbers_are_dotted_by_prefix():
  numbered, _, _ = numbered_structure([{'title': 'A', 'children': [{'title': 'A1'}, {'title': 'A2'}]}])
  assert [child['number'] for child in numbered[0]['children']] == ['1-1', '1-2']


def test_inserting_an_article_renumbers_following_siblings():
  """The reason numbers are derived rather than stored."""
  before, _, _ = numbered_structure([{'title': 'A'}, {'title': 'B'}])
  assert dict(zip([n['title'] for n in before], [n['number'] for n in before])) == {'A': '1', 'B': '2'}

  after, _, _ = numbered_structure([{'title': 'A'}, {'title': 'NEW'}, {'title': 'B'}])
  assert dict(zip([n['title'] for n in after], [n['number'] for n in after])) == {'A': '1', 'NEW': '2', 'B': '3'}


def test_article_count_includes_descendants():
  _, articles, _ = numbered_structure([
    {'title': 'A', 'children': [{'title': 'A1', 'children': [{'title': 'A1a'}]}]},
    {'title': 'B'},
  ])
  assert articles == 4


def test_note_count_includes_descendants():
  _, _, notes = numbered_structure([
    {'title': 'A', 'notes': ['n1', 'n2'], 'children': [{'title': 'A1', 'notes': ['n3']}]},
  ])
  assert notes == 3


def test_notes_are_labelled_sequentially_per_node():
  numbered, _, _ = numbered_structure([{'title': 'A', 'notes': ['first', 'second']}])
  assert numbered[0]['notes'] == ['Note 1: first', 'Note 2: second']


def test_empty_structure_counts_zero():
  numbered, articles, notes = numbered_structure([])
  assert (numbered, articles, notes) == ([], 0, 0)


# --- render_structure ------------------------------------------------------


def test_top_level_nodes_render_as_articles():
  assert render_structure([{'title': 'Scope'}]) == 'Article 1 - Scope'


def test_nested_nodes_render_without_the_article_word():
  out = render_structure([{'title': 'Scope', 'children': [{'title': 'Detail'}]}])
  assert 'Article 1 - Scope' in out
  assert '1-1 Detail' in out
  assert 'Article 1-1' not in out


def test_body_and_notes_are_included_in_order():
  out = render_structure([{'title': 'T', 'body': '<p>Body text</p>', 'notes': ['a note']}])
  lines = out.split('\n\n')
  assert lines[0] == 'Article 1 - T'
  assert 'Body text' in lines[1]
  assert lines[2] == 'Note 1: a note'


def test_empty_body_produces_no_blank_block():
  out = render_structure([{'title': 'T', 'body': ''}])
  assert out == 'Article 1 - T'


def test_rendering_an_empty_structure_yields_empty_string():
  assert render_structure([]) == ''


def test_rendered_output_carries_no_hostile_markup():
  out = render_structure([{'title': 'T', 'body': '<script>alert(1)</script><p onclick="x()">ok</p>'}])
  assert 'script' not in out
  assert 'onclick' not in out
  assert 'ok' in out
