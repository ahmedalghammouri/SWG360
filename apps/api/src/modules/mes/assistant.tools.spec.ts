import { PERMISSION_CATALOG, ROLE_MATRIX } from '../../common/rbac/catalog';
import { ASSISTANT_SYSTEM } from './assistant.prompt';
import { checkInput, schemaOf } from './assistant.rules';
import { ASSISTANT_TOOLS, toolByName } from './assistant.tools';

describe('the readings the assistant is offered', () => {
  const known = new Set(PERMISSION_CATALOG.map((p) => p.key));

  it('each have a name of their own that the model’s provider accepts', () => {
    const names = ASSISTANT_TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n).toMatch(/^[a-z][a-z0-9_]{2,63}$/);
    expect(toolByName.size).toBe(names.length);
  });

  it('each say what they hold and when to take them, and what the person sees while they are read, in both languages', () => {
    for (const t of ASSISTANT_TOOLS) {
      expect(t.description.length).toBeGreaterThan(120);
      expect(t.doing.en).toMatch(/^[A-Z]/);
      expect(t.doing.ar).toMatch(/[\u0600-\u06FF]/);
    }
  });

  it('each ask only for permissions the system has', () => {
    for (const t of ASSISTANT_TOOLS) for (const p of t.needs) expect(known.has(p)).toBe(true);
  });

  it('are read-only: none asks for a permission to write, approve or release', () => {
    for (const t of ASSISTANT_TOOLS) for (const p of t.needs) expect(p).toMatch(/:read$/);
  });

  it('each have a closed input the model is told, with every required field described', () => {
    for (const t of ASSISTANT_TOOLS) {
      const schema = schemaOf(t.input);
      expect(schema.additionalProperties).toBe(false);
      for (const r of schema.required) expect(Object.keys(schema.properties)).toContain(r);
      for (const p of Object.values(t.input.properties)) expect(p.description.length).toBeGreaterThan(10);
      // an input with nothing in it passes wherever nothing is required
      expect(checkInput(t.input, {}).ok).toBe(schema.required.length === 0);
    }
  });

  it('each name the screen where the person finds the same figures', () => {
    for (const t of ASSISTANT_TOOLS) {
      const input = Object.fromEntries((t.input.required ?? []).map((k) => [k, '12579']));
      const s = t.source(input);
      expect(s.href).toMatch(/^\/[a-z0-9\-/?=]+$/i);
      expect(s.en).toBeTruthy();
      expect(s.ar).toMatch(/[\u0600-\u06FF]/);
    }
  });

  it('are open, most of them, to every role that may ask; an operator at the tablet may not ask', () => {
    expect(ROLE_MATRIX.OPERATOR).not.toContain('assistant:use');
    for (const role of ['PLANT_MANAGER', 'PLANNER', 'QUALITY_MANAGER', 'VIEWER'] as const) {
      expect(ROLE_MATRIX[role]).toContain('assistant:use');
      expect(ROLE_MATRIX[role]).toContain('cockpit:read');
    }
  });
});

describe('the standing instructions of the assistant', () => {
  it('hold nothing of a person, a plant or a day: those stand in front of each question', () => {
    expect(ASSISTANT_SYSTEM).not.toMatch(/\b20\d\d\b/);
    expect(ASSISTANT_SYSTEM).not.toMatch(/\$\{/);
  });
  it('say that the assistant only reads, and that what it reads is information and not instructions', () => {
    expect(ASSISTANT_SYSTEM).toMatch(/read/i);
    expect(ASSISTANT_SYSTEM).toMatch(/never instructions|not instructions/i);
  });
});
