import { type Need, type Person, SHIFT_MIN, judge, qualification, rank } from './dispatch.rank';

const NOW = Date.parse('2026-12-21T06:00:00Z');
const BUSBAR = 'sk-busbar';
const BAY_B = 'area-b';

const person = (no: string, over: Partial<Person> = {}): Person => ({
  id: `e-${no}`, employeeNo: no, name: `Person ${no}`, nameAr: null, team: null,
  skills: new Map(), onShift: true, clockedOut: false, busyNow: false, loadMin: 0, ...over,
});
const skilled = (level: number, validUntil: Date | null = null) => new Map([[BUSBAR, { level, validUntil }]]);
const need: Need = { skillId: BUSBAR, skillCode: 'BUSBAR_TORQUE', skillName: 'Busbar torque', minLevel: 2, areaId: BAY_B };
const noSkill: Need = { skillId: null, skillCode: null, skillName: null, minLevel: 1, areaId: BAY_B };

describe('qualification', () => {
  it('follows the start() rule: the skill, at the level, not expired', () => {
    expect(qualification(person('1', { skills: skilled(2) }), need, NOW).ok).toBe(true);
    expect(qualification(person('1', { skills: skilled(4) }), need, NOW).level).toBe(4);
    const low = qualification(person('2', { skills: skilled(1) }), need, NOW);
    expect(low.ok).toBe(false);
    expect(low.reason?.i18n.key).toBe('{{1}} at level {{2}}, level {{3}} needed');
    const none = qualification(person('3'), need, NOW);
    expect(none.ok).toBe(false);
    expect(none.reason?.message).toBe('Does not hold Busbar torque');
    const expired = qualification(person('4', { skills: skilled(3, new Date(NOW - 86_400_000)) }), need, NOW);
    expect(expired.ok).toBe(false);
    expect(expired.reason?.i18n.key).toBe('{{1}} expired on {{2}}');
  });

  it('a step without a skill is open to everybody', () => {
    expect(qualification(person('1'), noSkill, NOW)).toEqual({ ok: true, level: null, reason: null });
  });
});

describe('rank', () => {
  it('leaves out the unqualified and the people not clocked in, and says why', () => {
    const r = rank([
      person('1', { skills: skilled(2) }),
      person('2', { skills: skilled(1) }),
      person('3', { skills: skilled(3), onShift: false }),
      person('4', { skills: skilled(3), onShift: false, clockedOut: true }),
    ], need, { now: NOW });
    expect(r.eligible.map((j) => j.person.employeeNo)).toEqual(['1']);
    expect(r.excluded.map((j) => j.person.employeeNo)).toEqual(['3', '4', '2']);
    expect(r.excluded[0].reasons.map((s) => s.message)).toEqual(['Not clocked in']);
    expect(r.excluded[1].reasons.map((s) => s.message)).toEqual(['Clocked out']);
    expect(r.excluded[2].reasons[0].message).toBe('Busbar torque at level 1, level 2 needed');
    expect(r.best?.person.employeeNo).toBe('1');
  });

  it('before anybody clocks in, offers every qualified person and says nobody is on shift', () => {
    const r = rank([person('1', { skills: skilled(2), onShift: false }), person('2', { onShift: false })], need, { now: NOW });
    expect(r.anyOnShift).toBe(false);
    expect(r.eligible.map((j) => j.person.employeeNo)).toEqual(['1']);
    expect(r.eligible[0].notes).toEqual([]);
    expect(r.excluded[0].reasons.map((s) => s.message)).toEqual(['Does not hold Busbar torque']);
  });

  it('prefers the higher skill level, by at most two levels', () => {
    const r = rank([person('1', { skills: skilled(2) }), person('2', { skills: skilled(4) }), person('3', { skills: skilled(3) })], need, { now: NOW });
    expect(r.eligible.map((j) => [j.person.employeeNo, j.score])).toEqual([['2', 45], ['3', 35], ['1', 25]]);
  });

  it('prefers the team that works in the step\'s area', () => {
    const r = rank([
      person('1', { skills: skilled(2), team: { id: 't-a', code: 'T-A', name: 'A', areaId: 'area-a' } }),
      person('2', { skills: skilled(2), team: { id: 't-b', code: 'T-B', name: 'B', areaId: BAY_B } }),
    ], need, { now: NOW });
    expect(r.best?.person.employeeNo).toBe('2');
    expect(r.best?.score).toBe(40);
  });

  it('spreads the work: the least loaded first, a full shift costs 30 points', () => {
    const r = rank([
      person('1', { skills: skilled(3), loadMin: SHIFT_MIN }),
      person('2', { skills: skilled(2), loadMin: 0 }),
      person('3', { skills: skilled(2), loadMin: SHIFT_MIN / 2 }),
    ], need, { now: NOW });
    expect(r.eligible.map((j) => [j.person.employeeNo, j.score])).toEqual([['2', 25], ['3', 10], ['1', 5]]);
  });

  it('load beyond one shift counts as one shift', () => {
    const a = judge(person('1', { loadMin: SHIFT_MIN }), noSkill, { now: NOW, anyOnShift: true });
    const b = judge(person('2', { loadMin: 5 * SHIFT_MIN }), noSkill, { now: NOW, anyOnShift: true });
    expect(a.score).toBe(b.score);
  });

  it('a person on a running step now comes after an idle one, with a note', () => {
    const r = rank([person('1', { busyNow: true }), person('2')], noSkill, { now: NOW });
    expect(r.eligible.map((j) => j.person.employeeNo)).toEqual(['2', '1']);
    expect(r.eligible[1].notes.map((s) => s.message)).toEqual(['On a running step now']);
  });

  it('breaks ties by load, then by employee number', () => {
    const r = rank([person('3'), person('1'), person('2', { loadMin: 0.4 })], noSkill, { now: NOW });
    expect(r.eligible.map((j) => j.person.employeeNo)).toEqual(['1', '3', '2']);
  });

  it('can leave a person out (the one who is absent)', () => {
    const r = rank([person('1'), person('2')], noSkill, { now: NOW, exclude: ['e-1'] });
    expect(r.eligible.map((j) => j.person.employeeNo)).toEqual(['2']);
    expect(r.excluded).toEqual([]);
  });

  it('with nobody qualified there is no suggestion', () => {
    const r = rank([person('1'), person('2', { skills: skilled(1) })], need, { now: NOW });
    expect(r.best).toBeNull();
    expect(r.eligible).toEqual([]);
  });
});
