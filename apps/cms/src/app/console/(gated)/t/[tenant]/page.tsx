import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { consoleAccess } from '@/lib/console-access';
import { findTenant, tenantDetail, LIMIT } from '@/console/data';
import { statusText, when } from '@/console/format';
import { consoleMetadata } from '@/console/metadata';
import { Notice } from '@/ui/Notice';
import { StatusBadge } from '@/ui/StatusBadge';
import { ConsoleFrame } from '../../../_components/ConsoleFrame';
import { ReleaseStatus } from '../../../_components/ReleaseStatus';
import { Section } from '../../../_components/Section';
import { TenantStatus } from '../../../_components/TenantStatus';

type Props = { params: Promise<{ tenant: string }> };

/** The tenant, read once per request for the page and its title. */
const loadTenant = cache((slug: string) => findTenant(slug));

// Named by the tenant, as its heading is. Below `aal2` nothing is read: the page goes to /console/mfa.
export const generateMetadata = ({ params }: Props) =>
  consoleMetadata(async (access) => {
    if (access !== 'ok') return 'Console';
    const found = await loadTenant((await params).tenant);
    return found.ok ? (found.tenant?.name ?? null) : 'Console';
  });

/** A timestamp in the console's monospace. */
const time = (value: string | null) => <span className="mono">{when(value)}</span>;

// A layout is not the boundary: the page checks access itself before it reads (§4.4). An unknown
// slug is a 404, as for anyone who may not see the tenant.
export default async function ConsoleTenantPage({ params }: Props) {
  const access = await consoleAccess();
  if (access === 'none') notFound();
  if (access === 'needs_mfa') redirect('/console/mfa');

  const { tenant: slug } = await params;
  const found = await loadTenant(slug);
  if (!found.ok) {
    return (
      <ConsoleFrame>
        <main className="page">
          <BackLink />
          <Notice tone="error" role="alert">
            The tenant could not be read. Reload the page to try again.
          </Notice>
        </main>
      </ConsoleFrame>
    );
  }
  if (!found.tenant) notFound();
  const { tenant } = found;
  const detail = await tenantDetail(tenant.id);
  // The sites' addresses for the deliveries; unknown when the sites read failed.
  const addresses = new Map(detail.sites.ok ? detail.sites.rows.map((site) => [site.id, site.base_url]) : []);

  return (
    <ConsoleFrame tenant={{ slug: tenant.slug, name: tenant.name }}>
    <main className="page">
      <div className="flex flex-col gap-1.5">
        <BackLink />
        <h1>{tenant.name}</h1>
        <p className="flex flex-wrap items-center gap-2.5 text-muted">
          <span className="mono">{tenant.slug}</span>
          <TenantStatus status={tenant.status} />
        </p>
        <p className="text-sm text-muted">Requests, releases, deliveries and audit events: the latest {LIMIT} of each, newest first. Sites: up to {LIMIT}, by address.</p>
      </div>

      <Section
        id="requests"
        title="Requests"
        noun="requests"
        read={detail.requests}
        rowKey={(row) => row.id}
        columns={[
          { header: 'Requested', cell: (row) => time(row.requested_at) },
          { header: 'Action', cell: (row) => statusText(row.action) },
          { header: 'Status', cell: (row) => statusText(row.status) },
          { header: 'Claimed', cell: (row) => time(row.claimed_at) },
          { header: 'Error', cell: (row) => row.error_code ?? '–' },
        ]}
      />
      <Section
        id="releases"
        title="Releases"
        noun="releases"
        read={detail.releases}
        rowKey={(row) => row.id}
        columns={[
          { header: 'Release', cell: (row) => row.number },
          { header: 'Status', cell: (row) => <ReleaseStatus status={row.status} code={row.error_code} step={row.error_step} /> },
          { header: 'Created', cell: (row) => time(row.created_at) },
          { header: 'Delivered', cell: (row) => time(row.delivered_at) },
        ]}
      />
      <Section
        id="deliveries"
        title="Deliveries"
        noun="deliveries"
        read={detail.deliveries}
        rowKey={(row) => `${row.release_id}:${row.site_id}`}
        columns={[
          { header: 'Release', cell: (row) => row.release_number },
          { header: 'Site', cell: (row) => <span className="mono break-all">{addresses.get(row.site_id) ?? 'unknown'}</span> },
          {
            header: 'Notified',
            cell: (row) => (
              <span className="stack">
                <StatusBadge tone={row.notify_status === 'failed' ? 'error' : row.notify_status === 'pending' ? 'pending' : 'ok'}>
                  {statusText(row.notify_status)}
                </StatusBadge>
                <span className="text-sm text-muted">
                  {row.notify_attempts} {row.notify_attempts === 1 ? 'attempt' : 'attempts'}, {time(row.notified_at)}
                </span>
              </span>
            ),
          },
          {
            header: 'Live',
            cell: (row) => (
              <span className="stack">
                <span>{statusText(row.live_status)}</span>
                <span className="text-muted">{time(row.live_confirmed_at)}</span>
              </span>
            ),
          },
          {
            header: 'Last error',
            cell: (row) =>
              row.last_error_code
                ? `${row.last_error_code}${row.last_error_status ? ` (${row.last_error_status})` : ''}, first failed ${when(row.first_failed_at)}, next attempt ${when(row.next_attempt_at)}`
                : '–',
          },
        ]}
      />
      <Section
        id="sites"
        title="Sites"
        noun="sites"
        read={detail.sites}
        rowKey={(row) => row.id}
        columns={[
          { header: 'Address', cell: (row) => <span className="mono break-all">{row.base_url}</span> },
          { header: 'State', cell: (row) => (row.active ? 'active' : 'inactive') },
        ]}
      />
      <Section
        id="audit"
        title="Audit events"
        noun="audit events"
        read={detail.audit}
        rowKey={(row) => String(row.id)}
        columns={[
          { header: 'When', cell: (row) => time(row.at) },
          { header: 'Action', cell: (row) => statusText(row.action) },
          { header: 'Target', cell: (row) => (row.target_type ? `${row.target_type} ${row.target_id ?? ''}`.trim() : '–') },
          { header: 'Actor', cell: (row) => <span className="mono break-all">{row.actor_id ?? 'system'}</span> },
        ]}
      />
    </main>
    </ConsoleFrame>
  );
}

function BackLink() {
  return (
    <Link href="/console" prefetch={false} className="inline-flex min-h-[28px] w-fit items-center text-sm">
      ← All tenants
    </Link>
  );
}
