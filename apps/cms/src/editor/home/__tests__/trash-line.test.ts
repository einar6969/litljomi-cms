// The trash reminder's wording (HomeView `trashLine`): one entry by its own day; several by the
// window and the first of them, since only the soonest day is read and the others may differ.
import { describe, expect, it } from 'vitest';
import { trashLine } from '../HomeView';

const NOW = new Date('2026-12-18T10:00:00Z');
const inDays = (d: number) => new Date(NOW.getTime() + d * 86_400_000).toISOString();

describe('trashLine', () => {
  it('names one entry by its own day', () => {
    expect(trashLine(1, inDays(4), NOW)).toBe('1 færsla eyðist varanlega eftir 4 daga');
    expect(trashLine(1, inDays(0.5), NOW)).toBe('1 færsla eyðist varanlega eftir 1 dag');
    expect(trashLine(1, inDays(0), NOW)).toBe('1 færsla eyðist varanlega í dag');
  });

  it('names several by the window and the first of them, never all on the first day', () => {
    expect(trashLine(3, inDays(2), NOW)).toBe('3 færslur eyðast varanlega á næstu 7 dögum, sú fyrsta eftir 2 daga');
    expect(trashLine(2, inDays(0), NOW)).toBe('2 færslur eyðast varanlega á næstu 7 dögum, sú fyrsta í dag');
    expect(trashLine(21, inDays(1), NOW)).toBe('21 færsla eyðist varanlega á næstu 7 dögum, sú fyrsta eftir 1 dag');
  });
});
