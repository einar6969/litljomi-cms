import type { ReactNode } from 'react';

type Props = {
  /** The page's h1. */
  title: ReactNode;
  /** The line under the title: how much the page holds, or what it is for. */
  children?: ReactNode;
  /** The page's own actions, at the header's right; under the title where there is no room. */
  actions?: ReactNode;
  /** The way back, above the title: only where the sidebar doesn't already say where the page is. */
  back?: ReactNode;
};

/** A page's header, standing on the grey ground: its title, a line under it and its actions. */
export function PageHeader({ title, children, actions, back }: Props) {
  return (
    <div className="head">
      <div className="head-t">
        {back}
        <h1>{title}</h1>
        {children}
      </div>
      {actions ? <div className="head-acts">{actions}</div> : null}
    </div>
  );
}
