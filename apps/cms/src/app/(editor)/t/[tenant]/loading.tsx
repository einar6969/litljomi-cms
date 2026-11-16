// Shown in a tenant's content area while the next page is read (Einar, 2026-11-16): the sidebar
// stays, and the page's place is held by a quiet outline of a bar, a heading and a block. It fades
// in only after 150 ms (globals.css, .page-loading), so a quick navigation shows nothing at all.
// No text: the new page's title is announced when it arrives.
export default function Loading() {
  return (
    <div className="page-loading" aria-busy="true">
      <div className="top" />
      <main className="page">
        <div className="sk sk-h" />
        <div className="sk sk-block" />
      </main>
    </div>
  );
}
