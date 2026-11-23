// The only file in the CMS app that imports tenant modules (spec §3.1; enforced by ESLint).
import { extendType, richText, type ContentType, type ModuleManifest } from '@litljomi/cms-schema';
import demo from '@litljomi/module-demo';
import dld from '@litljomi/module-dld';
import labak from '@litljomi/module-labak';
import m4Probe from '@litljomi/module-m4-probe';

/**
 * The browser suite's wiring (apps/cms/playwright.config.ts sets CMS_E2E_RICH_TEXT_IMAGES=1 on the
 * CMS it builds and starts). The demo tenant, a fixture tenant, gets the rich-text `images` option on
 * its event description, so the suite drives the image control and publishes a body image to the
 * demo site, and an optional rich-text field without it, `notes`, so the suite also sees a field that
 * keeps today's toolbar (every other seeded rich-text field has the option). It is never set anywhere
 * else. It changes only what the editor offers: the format allows image nodes in every rich-text
 * field (§5.4), the option is in neither the stored data nor the schema snapshot, and the demo site
 * does not show `notes`.
 */
const withE2eWiring = (m: ModuleManifest): ModuleManifest =>
  process.env.CMS_E2E_RICH_TEXT_IMAGES === '1'
    ? {
        ...m,
        types: m.types.map((type) =>
          type.name === 'event'
            ? extendType(type, { fieldOverrides: { description: { images: true } }, extraFields: { notes: richText({ label: 'Notes' }) } })
            : type,
        ),
      }
    : m;

export const modules: ModuleManifest[] = [labak, withE2eWiring(demo), dld, m4Probe];

/** The module of a tenant, by its slug. */
export function getModule(slug: string): ModuleManifest | undefined {
  return modules.find((m) => m.tenant === slug);
}

/** A content type of a tenant, by the tenant's slug and the type's name. */
export function getType(slug: string, type: string): ContentType | undefined {
  return getModule(slug)?.types.find((t) => t.name === type);
}
