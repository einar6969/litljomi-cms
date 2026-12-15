/** The tenant's initial, as the tile shows it when the module has no brand mark. */
export function tenantInitial(name: string): string {
  return (Array.from(name.trim())[0] ?? '').toLocaleUpperCase('is');
}

type Props = {
  /** The tenant's name: its initial is the fallback. */
  name: string;
  /** The module's brand mark as SVG markup (`branding.mark.svg`, checked by `defineModule`), if it has one. */
  mark?: string;
  /** The box's class: `tile` in the sidebar, `acct-mark` in the chooser and on the account page. */
  className: string;
};

/**
 * The tenant's mark beside its name: the module's brand mark when it has one, else the tenant's
 * initial on an ink tile. Decorative, since the name is always beside it. The mark is an `<img>` of
 * a data URI, so its SVG runs no script, loads nothing and keeps its styles to itself; it scales to
 * the box's height without distortion, up to twice as wide as tall (`.has-mark`).
 */
export function TenantMark({ name, mark, className }: Props) {
  if (mark) {
    return (
      <span className={`${className} has-mark`} aria-hidden="true">
        <img src={`data:image/svg+xml,${encodeURIComponent(mark)}`} alt="" />
      </span>
    );
  }
  return (
    <span className={className} aria-hidden="true">
      {tenantInitial(name)}
    </span>
  );
}
