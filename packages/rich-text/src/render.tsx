import { Fragment, type ReactNode } from 'react';
import { attributesFor, siteHosts } from './link-attributes.ts';
import type { ProjectedBlock, ProjectedInline, ProjectedMark, ProjectedRichTextDoc } from './project.ts';

// A pure node-to-element mapping. Text goes through React's escaping; there is no raw HTML path.

type Hosts = ReadonlySet<string>;

function mark(m: ProjectedMark, children: ReactNode, own: Hosts): ReactNode {
  switch (m.type) {
    case 'bold':
      return <strong>{children}</strong>;
    case 'italic':
      return <em>{children}</em>;
    case 'link':
      return <a {...attributesFor(m.attrs.href, own)}>{children}</a>;
  }
}

function inline(n: ProjectedInline, key: number, own: Hosts): ReactNode {
  if (n.type === 'hardBreak') return <br key={key} />;
  // The first mark is outermost.
  const node = (n.marks ?? []).reduceRight<ReactNode>((acc, m) => mark(m, acc, own), n.text);
  return <Fragment key={key}>{node}</Fragment>;
}

function block(b: ProjectedBlock, key: number, own: Hosts): ReactNode {
  const text = (n: ProjectedInline, k: number) => inline(n, k, own);
  const child = (c: ProjectedBlock, k: number) => block(c, k, own);
  switch (b.type) {
    case 'paragraph':
      return <p key={key}>{b.content?.map(text)}</p>;
    case 'heading':
      return b.attrs.level === 2 ? <h2 key={key}>{b.content?.map(text)}</h2> : <h3 key={key}>{b.content?.map(text)}</h3>;
    case 'bulletList':
      return <ul key={key}>{b.content.map((i, k) => <li key={k}>{i.content.map(child)}</li>)}</ul>;
    case 'orderedList':
      return <ol key={key} start={b.attrs?.start}>{b.content.map((i, k) => <li key={k}>{i.content.map(child)}</li>)}</ol>;
    case 'blockquote':
      return <blockquote key={key}>{b.content.map(child)}</blockquote>;
    case 'image':
      return (
        <figure key={key}>
          <img src={b.attrs.src} alt={b.attrs.alt} width={b.attrs.width} height={b.attrs.height} />
          {b.attrs.caption ? <figcaption>{b.attrs.caption}</figcaption> : null}
        </figure>
      );
  }
}

/**
 * `siteUrls`: the site's own addresses (`https://example.is`), so that a link to one of them opens
 * in the same tab, as a path does. Every other `http(s)` link opens in a new one (`linkAttributes`).
 */
export function RichText({ doc, siteUrls = [] }: { doc: ProjectedRichTextDoc; siteUrls?: readonly string[] | undefined }) {
  const own = siteHosts(siteUrls);
  return <>{doc.content.map((b, k) => block(b, k, own))}</>;
}
