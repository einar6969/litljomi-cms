import { describe, expect, it } from 'vitest';
import { assetDetailsChangeShape, detailFieldArgs } from '../media/asset-metadata';

const ID = '00000000-0000-4000-8000-0000000000a1';
const args = (change: unknown) => detailFieldArgs(ID, assetDetailsChangeShape.parse(change));

describe('the panel save’s arguments (api.save_asset_detail_fields)', () => {
  it('names only the fields the editor changed, and sends nothing else', () => {
    expect(args({ caption: '  Nýbakað ' })).toEqual({
      p_asset_id: ID,
      p_fields: ['caption'],
      p_focal_x: null,
      p_focal_y: null,
      p_default_alt: null,
      p_caption: 'Nýbakað',
      p_credit: null,
    });
    expect(args({ focal: { x: 0.25, y: 0.75 } })).toMatchObject({ p_fields: ['focal'], p_focal_x: 0.25, p_focal_y: 0.75, p_caption: null });
  });

  it('names a field cleared to nothing, so the clearing is written', () => {
    expect(args({ focal: null, credit: '   ' })).toMatchObject({ p_fields: ['focal', 'credit'], p_focal_x: null, p_credit: null });
    expect(args({ defaultAlt: 'Brauð', caption: '', credit: 'Þóra' }).p_fields).toEqual(['default_alt', 'caption', 'credit']);
  });

  it('refuses a change that names nothing, or a field it does not know', () => {
    expect(assetDetailsChangeShape.safeParse({}).success).toBe(false);
    expect(assetDetailsChangeShape.safeParse({ title: 'x' }).success).toBe(false);
  });
});
