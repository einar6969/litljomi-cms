import { t } from '@/i18n/is';
import { PageHeader } from '@/ui/PageHeader';
import type { HelpPage, HelpPageNote } from './build';
import { HelpTarget } from './HelpTarget';

/** A module's note: its heading, where it has one, and its text. */
function Note({ note }: { note: HelpPageNote }) {
  return (
    <p className="help-note">
      {note.title ? <strong>{note.title}. </strong> : null}
      {note.text}
    </p>
  );
}

/**
 * The help page (SV-02), in the order an editor needs it: the tasks, each under its anchor so that a
 * screen's link lands on it; what is particular to this site, where the module says something; whom to
 * contact; and what is included. Every task is open: the page is read and searched as one, and an
 * anchor needs nothing opened. The task an address names is marked (`HelpTarget`).
 */
export function HelpView({ page }: { page: HelpPage }) {
  return (
    <>
      <HelpTarget />
      <PageHeader title={t.app.help}>
        <p className="lede">{page.lede}</p>
      </PageHeader>
      <nav className="card help-index" aria-labelledby="help-index">
        <h2 id="help-index" className="lab">
          {t.help.index}
        </h2>
        <ul>
          {page.tasks.map((task) => (
            <li key={task.id}>
              <a href={`#${task.id}`}>{task.title}</a>
            </li>
          ))}
          {page.notes.length > 0 ? (
            <li>
              <a href="#site">{t.help.site}</a>
            </li>
          ) : null}
          <li>
            <a href="#contact">{t.help.contact}</a>
          </li>
          <li>
            <a href="#included">{t.help.included}</a>
          </li>
        </ul>
      </nav>
      <section className="card help-tasks" aria-labelledby="help-tasks">
        <h2 id="help-tasks" className="help-h">
          {t.help.tasks}
        </h2>
        {page.tasks.map((task) => (
          <section key={task.id} id={task.id} className="help-task" aria-labelledby={`help-${task.id}`} data-testid="help-task">
            <h3 id={`help-${task.id}`}>{task.title}</h3>
            <div className="help-task-b">
              <ul className="help-lines">
                {task.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              {task.notes.length > 0 ? (
                <div className="help-here" data-testid="help-here">
                  <h4 className="lab">{t.help.here}</h4>
                  {task.notes.map((note) => (
                    <Note key={note.text} note={note} />
                  ))}
                </div>
              ) : null}
            </div>
          </section>
        ))}
      </section>
      {page.notes.length > 0 ? (
        <section id="site" className="card help-part" aria-labelledby="help-site">
          <h2 id="help-site" className="help-h">
            {t.help.site}
          </h2>
          {page.notes.map((note) => (
            <Note key={note.text} note={note} />
          ))}
        </section>
      ) : null}
      <div className="help-parts">
        <section id="contact" className="card help-part" aria-labelledby="help-contact">
          <h2 id="help-contact" className="help-h">
            {t.help.contact}
          </h2>
          <p>{page.contact.before}</p>
          <p>
            <a className="help-mail" href={`mailto:${page.contact.email}`}>
              {page.contact.email}
            </a>
          </p>
          <p>{page.contact.after}</p>
        </section>
        <section id="included" className="card help-part" aria-labelledby="help-included">
          <h2 id="help-included" className="help-h">
            {t.help.included}
          </h2>
          {page.included.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </section>
      </div>
    </>
  );
}
