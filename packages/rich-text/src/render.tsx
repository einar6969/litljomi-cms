import { Fragment, type ComponentType, type ReactNode } from 'react';
import { fileFacts } from './file-facts.ts';
import { attributesFor, siteHosts } from './link-attributes.ts';
import type { ProjectedBlock, ProjectedInline, ProjectedMark, ProjectedRichTextDoc, ProjectedTable, ProjectedTopBlock } from './project.ts';

// A pure node-to-element mapping. Text goes through React's escaping; there is no raw HTML path.

type Hosts = ReadonlySet<string>;

/** The site's own components for „Innskot“, by the name its module gave each. One is given the editor's choice, where it has choices. */
export type RichTextComponents = Readonly<Record<string, ComponentType<{ choice?: string | undefined }>>>;

type How = { own: Hosts; facts: boolean; components: RichTextComponents };

function mark(m: ProjectedMark, children: ReactNode, how: How, ends: boolean): ReactNode {
  switch (m.type) {
    case 'bold':
      return <strong>{children}</strong>;
    case 'italic':
      return <em>{children}</em>;
    case 'code':
      return <code>{children}</code>;
    case 'link':
      return (
        <a {...attributesFor(m.attrs.href, how.own)}>
          {children}
          {/* In the link, so that its name says it to a screen reader too. */}
          {how.facts && ends && m.attrs.file ? <span className="cms-file-facts"> ({fileFacts(m.attrs.file)})</span> : null}
        </a>
      );
    default:
      // A mark from a later version of the format: its words are kept, without it (decision 122.5).
      return children;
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

function table(b: ProjectedTable, key: number, how: How): ReactNode {
  const { caption, headingRow, headingColumn } = b.attrs;
  const cells = (row: ProjectedTable['content'][number], heading: boolean) => (
    row.content.map((cell, k) => {
      const words = cell.content?.map((n, i, all) => inline(n, i, how, linkEnds(all, i)));
      if (heading) return <th key={k} scope="col">{words}</th>;
      return headingColumn && k === 0 ? <th key={k} scope="row">{words}</th> : <td key={k}>{words}</td>;
    })
  );
  const body = headingRow ? b.content.slice(1) : b.content;
  return (
    <div key={key} className="cms-table">
      <table>
        {caption ? <caption>{caption}</caption> : null}
        {headingRow ? <thead><tr>{cells(b.content[0]!, true)}</tr></thead> : null}
        {body.length > 0 ? <tbody>{body.map((row, k) => <tr key={k}>{cells(row, false)}</tr>)}</tbody> : null}
      </table>
    </div>
  );
}

function block(b: ProjectedTopBlock, key: number, how: How): ReactNode {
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
    case 'table':
      return table(b, key, how);
    case 'component': {
      // `hasOwn`: a name is only ever one the site gave, never one every object has.
      const Site = Object.hasOwn(how.components, b.attrs.name) ? how.components[b.attrs.name] : undefined;
      return Site ? <Site key={key} choice={b.attrs.choice} /> : null;
    }
    default:
      // A block from a later version of the format is passed over.
      return null;
  }
}

/**
 * `siteUrls`: the site's own addresses (`https://example.is`), so that a link to one of them opens
 * in the same tab, as a path does. Every other `http(s)` link opens in a new one (`linkAttributes`).
 *
 * `fileFacts`: whether a link to a document says what it is after its words, „(PDF, 2,4 MB, 18 síður)“,
 * where the CMS sent it (0.2.8). It stands in `<span class="cms-file-facts">`, for the site's own CSS.
 *
 * `components`: the site's own components for the blocks that name one („Innskot“, 0.2.9). A name the
 * site gave none for draws nothing. A table stands in `<div class="cms-table">`, for the site's own CSS.
 */
export function RichText({ doc, siteUrls = [], fileFacts: facts = true, components = {} }: { doc: ProjectedRichTextDoc; siteUrls?: readonly string[] | undefined; fileFacts?: boolean | undefined; components?: RichTextComponents | undefined }) {
  const how: How = { own: siteHosts(siteUrls), facts, components };
  return <>{doc.content.map((b, k) => block(b, k, how))}</>;
}
