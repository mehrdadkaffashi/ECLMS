import type { DiffSegment } from '../utils/textDiff';

interface Props {
  segments: DiffSegment[];
  /** Compact rendering for inline preview blocks */
  dense?: boolean;
}

/**
 * Renders word-level diff segments with colour coding:
 * - removed text: red background, strike-through
 * - added text: green background
 * - unchanged text: plain
 *
 * Colour is never the only signal: removed/added segments also carry
 * a visible prefix symbol so colour-blind users see the change type.
 */
export default function DiffView({ segments, dense }: Props) {
  const fontSize = dense ? 11 : 12;
  return (
    <div
      style={{
        whiteSpace: 'pre-wrap',
        lineHeight: 1.7,
        fontSize,
        fontFamily: 'inherit',
        unicodeBidi: 'plaintext',
      }}
    >
      {segments.map((s, i) => {
        if (s.type === 'same') return <span key={i}>{s.text}</span>;
        if (s.type === 'remove') {
          return (
            <span
              key={i}
              style={{
                background: '#fee2e2',
                color: '#991b1b',
                textDecoration: 'line-through',
                textDecorationColor: '#dc2626',
                padding: dense ? '0 2px' : '1px 3px',
                borderRadius: 3,
              }}
            >
              {'− '}
              {s.text}
            </span>
          );
        }
        return (
          <span
            key={i}
            style={{
              background: '#dcfce7',
              color: '#166534',
              padding: dense ? '0 2px' : '1px 3px',
              borderRadius: 3,
            }}
          >
            {'+ '}
            {s.text}
          </span>
        );
      })}
    </div>
  );
}
