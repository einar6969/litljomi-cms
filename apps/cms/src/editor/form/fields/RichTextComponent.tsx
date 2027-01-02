'use client';

import type { RichTextComponentOption } from '@litljomi/cms-schema';
import { NodeViewWrapper, ReactNodeViewRenderer, type Extensions, type Node, type ReactNodeViewProps } from '@tiptap/react';
import { t } from '@/i18n/is';
import { Icon } from '@/ui/Icon';
import { useLocked } from '../locked';

const r = t.editor.richText;

type ViewOptions = { declared: readonly RichTextComponentOption[] };

/**
 * „Innskot“ in the text (decision 122.4): a quiet card that says which component the site draws here,
 * with its choice where it has any. It holds no text. It is selected, moved, copied and deleted as an
 * image in a text is; what it looks like is the site's, and is seen in the preview. One the module no
 * longer has says so: publishing refuses it until it is removed.
 */
function RichTextComponentView({ node, selected, extension, updateAttributes }: ReactNodeViewProps) {
  const { declared } = extension.options as ViewOptions;
  const locked = useLocked();
  const { name, choice } = node.attrs as { name: string; choice?: string };
  const component = declared.find((c) => c.name === name);
  const choices = component?.choices ?? [];
  const known = choices.some((c) => c.value === choice);
  const label = component?.label ?? name;
  return (
    <NodeViewWrapper className="rt-comp" data-component={name} data-selected={selected || undefined} role="group" aria-label={`${r.component}: ${label}`}>
      <Icon name="component" size={20} />
      <span className="rt-comp-name">
        <span className="rt-comp-kind">{r.component}</span>
        {label}
      </span>
      {choices.length > 0 ? (
        <select aria-label={r.componentChoice.replace('{heiti}', () => label)} value={known ? choice : ''} disabled={locked} aria-invalid={!known} onChange={(e) => updateAttributes({ choice: e.target.value })}>
          {known ? null : (
            <option value="" disabled>
              {t.editor.select.placeholder}
            </option>
          )}
          {choices.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      ) : null}
      {component ? null : <span className="err w-full">{r.componentUnknown}</span>}
    </NodeViewWrapper>
  );
}

/** The extensions with a component shown as its card. Only a field with components has the node. */
export function withComponentView(extensions: Extensions, declared: readonly RichTextComponentOption[]): Extensions {
  return extensions.map((extension) =>
    extension.name === 'component'
      ? (extension as Node).extend<ViewOptions>({
          addOptions() {
            return { ...this.parent?.(), declared };
          },
          addNodeView() {
            return ReactNodeViewRenderer(RichTextComponentView);
          },
        })
      : extension,
  );
}
