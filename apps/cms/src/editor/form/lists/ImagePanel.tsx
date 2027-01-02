'use client';

import type { ReactNode, RefObject } from 'react';
import { Dialog } from '@/ui/Dialog';
import type { FieldProps } from '../field-registry';
import { ImageControls } from '../fields/ImageField';

type Props = Pick<FieldProps, 'id' | 'label' | 'value' | 'onChange' | 'frames' | 'minWidth' | 'minHeight' | 'svg'> & {
  /** Where the image is: the panel's second line. */
  sub: string;
  returnFocus: RefObject<HTMLElement | null>;
  onClosed: () => void;
  removeLabel?: string;
  /** In the panel's head: the way to the list's other images. */
  tools?: ReactNode;
  actions?: ReactNode;
};

/**
 * One image's controls in the side panel the history opens in (a sheet below 768 px): the image
 * field's own, with how the site cuts the image. Removing the image closes the panel first.
 */
export function ImagePanel({ id, label, sub, value, onChange, frames, minWidth, minHeight, svg, returnFocus, onClosed, removeLabel, tools, actions }: Props) {
  return (
    <Dialog title={label} sub={sub} shape="panel" className="dlg-image" tools={tools} returnFocus={returnFocus} onClosed={onClosed} testId="image-panel">
      {(close) => (
        <ImageControls
            // One set of controls per image: an answer about one never reaches the next.
            key={id}
            id={id}
            label={label}
            required={false}
            value={value}
            frames={frames}
            minWidth={minWidth}
            minHeight={minHeight}
            svg={svg}
            panel
            removeLabel={removeLabel}
            actions={actions}
            onChange={(next) => {
              if (next === undefined) close();
              onChange(next);
            }}
          />
      )}
    </Dialog>
  );
}
