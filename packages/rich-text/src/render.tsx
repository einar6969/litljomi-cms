import { Fragment, type ReactNode } from 'react';
import { fileFacts } from './file-facts.ts';
import { attributesFor, siteHosts } from './link-attributes.ts';
import type { ProjectedBlock, ProjectedInline, ProjectedMark, ProjectedRichTextDoc } from './project.ts';

// A pure node-to-element mapping. Text goes through React's escaping; there is no raw HTML path.

type Hosts = ReadonlySet<string>;
type How = { own: Hosts; facts: boolean };

function mark(m: ProjectedMark, children: ReactNode, how: How, ends: boolean): ReactNode {
  switch (m.type) {
    case 'bold':
      return <strong>{children}</strong>;
    case 'italic':
      return <em>{children}</em>;
    case 'link':
      return (
        <a {...attributesFor(m.attrs.href, how.own)}>
          {children}
          {/* In the link, so that its name says it to a screen reader too. */}
          {how.facts && ends && m.attrs.file ? <span className="cms-file-facts"> ({fileFacts(m.attrs.file)})</span> : null}
        </a>
      );
  }
}

const hrefOf = (n: ProjectedInline | undefined): string | undefined => (n?.type === 'text' ? n.marks?.find((m) => m.type === 'link')?.attrs.href : undefined);

/** Whether the link of `nodes[at]` ends there: a link with a word in bold, or a line break, is several nodes. */
function linkEnds(nodes: readonly ProjectedInline[], at: number): boolean {
  let next = at + 1;
  while (nodes[next]?.type === 'hardBreak') next += 1;
  return hrefOf(nodes[next]) !== hrefOf(nodes[at]);
}

function inline(n: ProjectedInline, key: number, how: How, ends: boolean): ReactNode {
  if (n.type === 'hardBreak') return <br key={key} />;
  // The first mark is outermost.
  const node = (n.marks ?? []).reduceRight<ReactNode>((acc, m) => mark(m, acc, how, ends), n.text);
  return <Fragment key={key}>{node}</Fragment>;
}

function block(b: ProjectedBlock, key: number, how: How): ReactNode {
  const text = (n: ProjectedInline, k: number, all: ProjectedInline[]) => inline(n, k, how, linkEnds(all, k));
  const child = (c: ProjectedBlock, k: number) => block(c, k, how);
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
 *
 * `fileFacts`: whether a link to a document says what it is after its words, „(PDF, 2,4 MB, 18 síður)“,
 * where the CMS sent it (0.2.8). It stands in `<span class="cms-file-facts">`, for the site's own CSS.
 */
export function RichText({ doc, siteUrls = [], fileFacts: facts = true }: { doc: ProjectedRichTextDoc; siteUrls?: readonly string[] | undefined; fileFacts?: boolean | undefined }) {
  const how: How = { own: siteHosts(siteUrls), facts };
  return <>{doc.content.map((b, k) => block(b, k, how))}</>;
}
