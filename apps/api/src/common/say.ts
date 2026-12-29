/**
 * A refusal the screen can say in the reader's language.
 *
 *   throw new ConflictException(say`${o.orderNo} is already cancelled`);
 *
 * answers the English sentence as `message`, as every refusal does, and beside
 * it the same sentence with numbered blanks ("{{1}} is already cancelled") and
 * what goes in them. The web looks the blanked sentence up in its language
 * file, so the reason reads in Arabic on an Arabic screen. A client that knows
 * nothing about it reads `message` as before.
 *
 * A value that is itself a sentence or a word to translate is passed as another
 * `say`, or as `word('released')`, and is translated too. Anything else (a
 * number, an order number, what somebody typed) is shown as it is.
 */
export interface SaidKey { key: string; vars: Record<string, string | number | SaidKey>; ar?: string }
export interface Said { message: string; i18n: SaidKey }

const isSaid = (v: unknown): v is Said =>
  !!v && typeof v === 'object' && typeof (v as Said).message === 'string' && typeof (v as Said).i18n?.key === 'string';

export function say(strings: TemplateStringsArray, ...values: unknown[]): Said {
  let message = strings[0];
  let key = strings[0];
  const vars: SaidKey['vars'] = {};
  values.forEach((v, i) => {
    const n = String(i + 1);
    if (isSaid(v)) {
      message += v.message;
      vars[n] = v.i18n;
    } else {
      const shown = typeof v === 'number' ? v : String(v ?? '');
      message += String(shown);
      vars[n] = shown;
    }
    key += `{{${n}}}${strings[i + 1]}`;
    message += strings[i + 1];
  });
  return { message, i18n: { key, vars } };
}

/**
 * A name from the records that carries its own Arabic (a routing step, a
 * stage): the screen shows the Arabic name on an Arabic screen, where a plain
 * value would stay as it was typed.
 */
export const named = (name: string, nameAr?: string | null): Said => ({ message: name, i18n: { key: name, vars: {}, ...(nameAr ? { ar: nameAr } : {}) } });

/** A fixed word or sentence used as a value of another one: a status, the name of a field. */
export const word = (text: string): Said => ({ message: text, i18n: { key: text, vars: {} } });

/** The body of a refusal that lists every reason, each of them translatable. */
export function refusal(what: Said | string, problems: Array<Said | string>) {
  const head = typeof what === 'string' ? word(what) : what;
  const each = problems.map((p) => (typeof p === 'string' ? word(p) : p));
  return { ...head, problems: each.map((p) => p.message), i18nProblems: each.map((p) => p.i18n) };
}
