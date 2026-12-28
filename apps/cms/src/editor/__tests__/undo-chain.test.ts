import { describe, expect, it } from 'vitest';
import { afterConflict, afterRestore, afterSave, breaks, canUndo, changedFields, restoreOf, startChain, type Details } from '../media/undo-chain';

const OPENED: Details = { focal: { x: 0.44, y: 0.4 }, alt: 'Hlemmur', caption: 'Hlemmur', credit: 'Dagný' };
const opened = () => startChain(7, OPENED);

describe('the undo chain (U2)', () => {
  it('offers each changed field its own undo after a save exactly one version above the chain', () => {
    const chain = afterSave(opened(), { version: 8, written: { ...OPENED, caption: 'Hlemmur, horft til norðurs' } });
    expect(chain.version).toBe(8);
    expect(canUndo(chain, 'caption')).toBe(true);
    expect(canUndo(chain, 'credit')).toBe(false);
    expect(chain.undos).toEqual({ caption: 'Hlemmur' });
    const both = afterSave(chain, { version: 9, written: { ...chain.saved, focal: { x: 0.5, y: 0.5 }, credit: null } });
    expect(both.undos).toEqual({ caption: 'Hlemmur', focal: { x: 0.44, y: 0.4 }, credit: 'Dagný' });
  });

  it("restores only that field's earlier value, with the other fields as last saved, guarded by the latest version", () => {
    let chain = afterSave(opened(), { version: 8, written: { ...OPENED, caption: 'Ný' } });
    chain = afterSave(chain, { version: 9, written: { ...chain.saved, credit: 'Annar' } });
    expect(restoreOf(chain, 'caption')).toEqual({ expectedVersion: 9, values: { ...OPENED, caption: 'Hlemmur', credit: 'Annar' } });
    expect(restoreOf(chain, 'alt')).toBeNull();
  });

  it('replaces a field\'s undo when that field changes again, one step only', () => {
    let chain = afterSave(opened(), { version: 8, written: { ...OPENED, caption: 'Önnur' } });
    chain = afterSave(chain, { version: 9, written: { ...chain.saved, caption: 'Þriðja' } });
    expect(chain.undos).toEqual({ caption: 'Önnur' });
  });

  it('withdraws every undo when a save skips a version (another save came between), and offers none until the file is read again', () => {
    let chain = afterSave(opened(), { version: 8, written: { caption: 'Ný' } });
    expect(breaks(chain, 10)).toBe(true);
    chain = afterSave(chain, { version: 10, written: { credit: 'Annar' } });
    expect(chain.undos).toEqual({});
    // The other fields may be older than the file: the version is unknown until a read.
    expect(chain.version).toBeNull();
    expect(afterSave(chain, { version: 11, written: { credit: 'Þriðji' } }).undos).toEqual({});
    // A read starts a chain again.
    const read = startChain(10, { ...OPENED, caption: 'Ný', credit: 'Annar', focal: null });
    expect(afterSave(read, { version: 11, written: { credit: 'Þriðji' } }).undos).toEqual({ credit: 'Annar' });
  });

  it('keeps the fields a save did not write as the chain holds them', () => {
    const chain = afterSave(opened(), { version: 8, written: { caption: 'Ný' } });
    expect(chain.saved).toEqual({ ...OPENED, caption: 'Ný' });
    expect(breaks(chain, 9)).toBe(false);
  });

  it('withdraws every undo when a save changed nothing (null), and when the opening version was unknown', () => {
    const chain = afterSave(opened(), { version: 8, written: { ...OPENED, caption: 'Ný' } });
    const nothing = afterSave(chain, { version: null, written: chain.saved });
    expect(nothing).toEqual({ version: null, saved: { ...OPENED, caption: 'Ný' }, undos: {} });
    expect(restoreOf(nothing, 'caption')).toBeNull();
    // A null version stays unknown: the next save starts a chain, offering nothing for itself.
    expect(afterSave(nothing, { version: 9, written: { ...chain.saved, credit: 'X' } }).undos).toEqual({});
    expect(afterSave(startChain(null, OPENED), { version: 8, written: { ...OPENED, caption: 'Ný' } }).undos).toEqual({});
  });

  it('after an undo, the field holds its earlier value and its undo is gone; the others keep theirs', () => {
    let chain = afterSave(opened(), { version: 8, written: { ...OPENED, caption: 'Ný', focal: null } });
    chain = afterRestore(chain, 'caption', 9);
    expect(chain).toEqual({ version: 9, saved: { ...OPENED, focal: null }, undos: { focal: { x: 0.44, y: 0.4 } } });
    // The focal point's undo still stands, guarded by the undo's version.
    expect(restoreOf(chain, 'focal')).toEqual({ expectedVersion: 9, values: OPENED });
  });

  it('on a conflict, every undo goes and nothing changes until the file is read again', () => {
    const chain = afterSave(opened(), { version: 8, written: { ...OPENED, caption: 'Ný', credit: 'X' } });
    const refused = afterConflict(chain);
    expect(refused).toEqual({ version: null, saved: chain.saved, undos: {} });
    expect(canUndo(refused, 'caption')).toBe(false);
  });

  it('compares the focal point by its coordinates, and none with none', () => {
    expect(changedFields(OPENED, { ...OPENED, focal: { x: 0.44, y: 0.4 } })).toEqual([]);
    expect(changedFields({ ...OPENED, focal: null }, { ...OPENED, focal: null })).toEqual([]);
    expect(changedFields(OPENED, { ...OPENED, focal: null, credit: null })).toEqual(['focal', 'credit']);
  });
});
