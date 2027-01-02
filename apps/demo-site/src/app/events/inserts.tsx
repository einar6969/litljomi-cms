import type { RichTextComponents } from '@litljomi/rich-text';

// The site's own components for „Innskot“, by the names the module declares (architecture §5.4). A site
// draws whatever it likes here; these two only show that the name and the choice arrive.

const COUNTS = [40, 65, 90];

function Countdown() {
  return <p data-insert="countdown">Viðburðurinn nálgast.</p>;
}

function AttendanceChart({ choice = 'bars' }: { choice?: string | undefined }) {
  return (
    <figure data-insert="attendance-chart" data-choice={choice}>
      <svg viewBox="0 0 120 100" width="240" height="200" role="img" aria-label="Aðsókn síðustu þrjú ár">
        {choice === 'line' ? (
          <polyline points={COUNTS.map((n, i) => `${20 + i * 40},${100 - n}`).join(' ')} fill="none" stroke="currentColor" strokeWidth="3" />
        ) : (
          COUNTS.map((n, i) => <rect key={n} x={8 + i * 40} y={100 - n} width="24" height={n} fill="currentColor" />)
        )}
      </svg>
      <figcaption>Aðsókn síðustu þrjú ár</figcaption>
    </figure>
  );
}

export const INSERTS: RichTextComponents = { countdown: Countdown, 'attendance-chart': AttendanceChart };
