import type { HTMLAttributes } from 'react';

export type BadgeTone = 'pending' | 'ok' | 'neutral' | 'warning' | 'error' | 'hollow';

type Props = HTMLAttributes<HTMLElement> & {
  tone: BadgeTone;
  as?: 'p' | 'span';
  /** `pill` is a small status in a list; `state` is the publish panel's full-width status. */
  look?: 'pill' | 'state';
  /**
   * A check in the dot's place (the publish panel's "Birt á vef"): `still`, or `draw` to draw it
   * once, when the panel saw the entry go live (docs/design/editor-craft.md section 3).
   */
  check?: 'still' | 'draw';
};

/** A status: the text is the status, the dot (or check) is only decoration. Pending alone pulses. */
export function StatusBadge({ tone, as: Tag = 'span', look = 'pill', check, className = '', children, ...props }: Props) {
  const toned = tone === 'pending' || tone === 'neutral' ? '' : `${look}-${tone}`;
  return (
    <Tag className={`${look} ${toned} ${className}`.replace(/\s+/g, ' ').trim()} {...props}>
      {check ? (
        // The dot's box, so the label does not move; the check reaches a little past it.
        <svg aria-hidden="true" className="dot-check" data-draw={check === 'draw' ? '' : undefined} viewBox="0 0 8 8">
          <path pathLength={1} d="M-1.6 4.4 1.8 7.6 9.6 0.2" />
        </svg>
      ) : (
        <span aria-hidden="true" className={tone === 'pending' ? 'dot motion-safe:animate-pulse' : 'dot'} />
      )}
      <span>{children}</span>
    </Tag>
  );
}
