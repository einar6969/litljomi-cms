// The only file in the CMS app that imports tenant modules (spec §3.1; enforced by ESLint).
import type { ContentType, ModuleManifest } from '@litljomi/cms-schema';
import demo from '@litljomi/module-demo';
import dld from '@litljomi/module-dld';
import labak from '@litljomi/module-labak';
import tort from '@litljomi/module-tort';

export const modules: ModuleManifest[] = [labak, demo, dld, tort];

/** The module of a tenant, by its slug. */
export function getModule(slug: string): ModuleManifest | undefined {
  return modules.find((m) => m.tenant === slug);
}

/** A content type of a tenant, by the tenant's slug and the type's name. */
export function getType(slug: string, type: string): ContentType | undefined {
  return getModule(slug)?.types.find((t) => t.name === type);
}

/** The tenant's brand mark as SVG markup (`branding.mark`), if its module has one. */
export function getMark(slug: string): string | undefined {
  return getModule(slug)?.branding.mark?.svg;
}

/**
 * The tenant's website in Umami (`analytics`, decision 100), if its module has one. The analytics
 * page asks Umami only about this id, for the tenant resolved for the request.
 */
export function getAnalyticsWebsiteId(slug: string): string | undefined {
  return getModule(slug)?.analytics?.umamiWebsiteId;
}
