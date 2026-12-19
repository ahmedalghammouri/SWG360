import { type Said, say, word } from '../../common/say';

/**
 * Who may take a step, and who should.
 *
 * A person is qualified for a step when the step needs no skill, or when they
 * hold its skill at the minimum level or above and the skill has not expired:
 * the same rule production start() applies (BR-05), so a person the supervisor
 * can give a step to can also start it.
 *
 * Among the qualified, people clocked in now are the ones a supervisor can give
 * work to. Before anybody has clocked in (planning ahead of the shift) every
 * qualified person is offered, and the answer says nobody is on shift yet.
 *
 * The suggestion ranks them by a score a supervisor can follow:
 *   +25 clocked in now
 *   +10 for each level above the minimum (at most +20)
 *   +15 their team works in the step's area
 *   -30 x (their open assigned work / one shift), so the least loaded comes first
 *   -10 they are on a running step right now
 * Ties go to the less loaded person, then by employee number.
 */

export interface SkillHeld { level: number; validUntil: Date | null }

export interface Person {
  id: string;
  employeeNo: string;
  name: string;
  nameAr: string | null;
  team: { id: string; code: string; name: string; areaId: string | null } | null;
  skills: Map<string, SkillHeld>;
  /** clocked in and not clocked out */
  onShift: boolean;
  /** clocked out today */
  clockedOut: boolean;
  /** booked on a running step now */
  busyNow: boolean;
  /** standard minutes of the open steps already given to the person */
  loadMin: number;
}

export interface Need {
  skillId: string | null;
  skillCode: string | null;
  skillName: string | null;
  minLevel: number;
  areaId: string | null;
}

export interface Judged {
  person: Person;
  qualified: boolean;
  eligible: boolean;
  level: number | null;
  score: number;
  /** why the person is left out, in words the screen can translate */
  reasons: Said[];
  /** what the supervisor should know although the person is offered */
  notes: Said[];
}

/** One working shift, in minutes: the load scale. */
export const SHIFT_MIN = 480;

/** Whether the person holds the step's skill at the level it needs, with the reason when not. */
export function qualification(p: Person, need: Need, now: number): { ok: boolean; level: number | null; reason: Said | null } {
  if (!need.skillId) return { ok: true, level: null, reason: null };
  const held = p.skills.get(need.skillId);
  const skill = need.skillName ?? need.skillCode ?? '';
  if (!held) return { ok: false, level: null, reason: say`Does not hold ${skill}` };
  if (held.validUntil && held.validUntil.getTime() < now) return { ok: false, level: held.level, reason: say`${skill} expired on ${held.validUntil.toISOString().slice(0, 10)}` };
  if (held.level < need.minLevel) return { ok: false, level: held.level, reason: say`${skill} at level ${held.level}, level ${need.minLevel} needed` };
  return { ok: true, level: held.level, reason: null };
}

export function judge(p: Person, need: Need, opts: { now: number; anyOnShift: boolean }): Judged {
  const q = qualification(p, need, opts.now);
  const reasons: Said[] = [];
  const notes: Said[] = [];
  if (q.reason) reasons.push(q.reason);
  // Before anybody has clocked in, nobody is left out for it: the answer says so once (anyOnShift).
  if (!p.onShift && opts.anyOnShift) reasons.push(word(p.clockedOut ? 'Clocked out' : 'Not clocked in'));
  const eligible = q.ok && (p.onShift || !opts.anyOnShift);
  let score = 0;
  if (p.onShift) score += 25;
  if (need.skillId && q.level != null) score += Math.min(2, Math.max(0, q.level - need.minLevel)) * 10;
  if (need.areaId && p.team?.areaId === need.areaId) score += 15;
  score -= 30 * Math.min(1, Math.max(0, p.loadMin) / SHIFT_MIN);
  if (p.busyNow) score -= 10;
  if (p.busyNow && eligible) notes.push(word('On a running step now'));
  return { person: p, qualified: q.ok, eligible, level: q.level, score: Math.round(score * 10) / 10, reasons, notes };
}

/** Everyone judged for one step: the eligible best first, the others with why they are left out. */
export function rank(people: Person[], need: Need, opts: { now: number; exclude?: string[] }) {
  const pool = people.filter((p) => !opts.exclude?.includes(p.id));
  const anyOnShift = pool.some((p) => p.onShift);
  const all = pool.map((p) => judge(p, need, { now: opts.now, anyOnShift }));
  const order = (a: Judged, b: Judged) => b.score - a.score || a.person.loadMin - b.person.loadMin || a.person.employeeNo.localeCompare(b.person.employeeNo);
  const eligible = all.filter((j) => j.eligible).sort(order);
  // Left out: the qualified (off shift) first, then the rest by employee number.
  const excluded = all.filter((j) => !j.eligible).sort((a, b) => Number(b.qualified) - Number(a.qualified) || a.person.employeeNo.localeCompare(b.person.employeeNo));
  return { anyOnShift, eligible, excluded, best: eligible[0] ?? null };
}
