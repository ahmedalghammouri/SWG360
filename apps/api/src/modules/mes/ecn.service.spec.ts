import { allowedDispositions, suggestedDisposition, unitState } from './ecn.service';

describe('engineering change: what may happen to a unit', () => {
  it('reads a unit with no step started as not started', () => {
    expect(unitState({ status: 'RELEASED', startedAt: null, ops: [{ status: 'WAITING' }, { status: 'READY' }] })).toBe('not-started');
  });

  it('reads a unit with a step running, paused or done as in work', () => {
    for (const s of ['IN_PROGRESS', 'PAUSED', 'COMPLETED']) {
      expect(unitState({ status: 'IN_ASSEMBLY', startedAt: null, ops: [{ status: s }, { status: 'WAITING' }] })).toBe('started');
    }
    expect(unitState({ status: 'IN_ASSEMBLY', startedAt: new Date(), ops: [] })).toBe('started');
  });

  it('reads a shipped unit as shipped, whatever its steps say', () => {
    expect(unitState({ status: 'SHIPPED', startedAt: new Date(), ops: [{ status: 'COMPLETED' }] })).toBe('shipped');
  });

  it('builds a unit not started to the new revision, or lets it go on as it is', () => {
    expect(allowedDispositions('not-started')).toEqual(['NOT_STARTED_ONLY', 'USE_AS_IS']);
    expect(suggestedDisposition('not-started')).toBe('NOT_STARTED_ONLY');
  });

  it('reworks a unit in work by default; it may also be used as is or scrapped and replaced', () => {
    expect(allowedDispositions('started')).toEqual(['REWORK', 'USE_AS_IS', 'SCRAP_REPLACE']);
    expect(suggestedDisposition('started')).toBe('REWORK');
    expect(allowedDispositions('started')).not.toContain('NOT_STARTED_ONLY');
  });

  it('only records a shipped unit as used as is (changed in the field)', () => {
    expect(allowedDispositions('shipped')).toEqual(['USE_AS_IS']);
  });
});
