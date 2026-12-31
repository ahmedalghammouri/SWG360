import { type Block, type Inline, cellsOf, parseInline, parseMarkdown, plainOf } from './markdown';

const text = (v: string): Inline => ({ t: 'text', v });
const strong = (...c: Inline[]): Inline => ({ t: 'strong', c });
const em = (...c: Inline[]): Inline => ({ t: 'em', c });
const code = (v: string): Inline => ({ t: 'code', v });
const br: Inline = { t: 'br' };
const p = (...c: Inline[]): Block => ({ t: 'p', c });

describe('the inline marks of an answer', () => {
  it('reads bold, italic, struck text and inline code', () => {
    expect(parseInline('**3 orders** are *late*, ~~2~~ and `WO-26-0193` first')).toEqual([
      strong(text('3 orders')), text(' are '), em(text('late')), text(', '), { t: 'del', c: [text('2')] }, text(' and '), code('WO-26-0193'), text(' first'),
    ]);
    expect(parseInline('__bold__ and _italic_')).toEqual([strong(text('bold')), text(' and '), em(text('italic'))]);
    expect(parseInline('**bold with *italic* inside**')).toEqual([strong(text('bold with '), em(text('italic')), text(' inside'))]);
  });

  it('leaves a code, a file name and a sum as they are written', () => {
    expect(parseInline('rule PRIORITY_EDD beats CRITICAL_RATIO')).toEqual([text('rule PRIORITY_EDD beats CRITICAL_RATIO')]);
    expect(parseInline('2 * 3 = 6 and 4 * 5 = 20')).toEqual([text('2 * 3 = 6 and 4 * 5 = 20')]);
    expect(parseInline('a ** b')).toEqual([text('a ** b')]);
    expect(parseInline('snake_case_name')).toEqual([text('snake_case_name')]);
  });

  it('reads Arabic the same way', () => {
    expect(parseInline('**٣ أوامر** متأخرة')).toEqual([strong(text('٣ أوامر')), text(' متأخرة')]);
  });

  it('keeps a line break and an escaped mark', () => {
    expect(parseInline('first\nsecond')).toEqual([text('first'), br, text('second')]);
    expect(parseInline('5 \\* 3 and \\_x\\_')).toEqual([text('5 * 3 and _x_')]);
  });

  it('shows a link as its words and an image as its caption, and follows neither', () => {
    expect(parseInline('see [the schedule](https://example.com/x) and ![a chart](https://example.com/c.png "t")')).toEqual([text('see the schedule and a chart')]);
    expect(parseInline('[**bold** link](/schedule)')).toEqual([strong(text('bold')), text(' link')]);
    // what only looks like a link stays as written
    expect(parseInline('[1] and (2)')).toEqual([text('[1] and (2)')]);
  });

  it('never makes an element out of what looks like HTML', () => {
    expect(parseInline('<img src=x onerror=alert(1)> <b>x</b>')).toEqual([text('<img src=x onerror=alert(1)> <b>x</b>')]);
  });

  it('shows an unclosed mark as it is when the answer is finished', () => {
    expect(parseInline('**never closed')).toEqual([text('**never closed')]);
    expect(parseInline('a `tick')).toEqual([text('a `tick')]);
  });

  it('draws what is still open at the end as closed while the answer is being written', () => {
    expect(parseInline('The plan has **3 late', { streaming: true })).toEqual([text('The plan has '), strong(text('3 late'))]);
    expect(parseInline('order `WO-26', { streaming: true })).toEqual([text('order '), code('WO-26')]);
    // the mark alone has just arrived: nothing of it is shown
    expect(parseInline('The plan has **', { streaming: true })).toEqual([text('The plan has ')]);
  });
});

describe('the blocks of an answer', () => {
  it('reads paragraphs, keeping the lines of one apart', () => {
    expect(parseMarkdown('The plan has 3 late orders.\n\nDue: 2027-01-11\nFinish: 2027-01-12')).toEqual([
      p(text('The plan has 3 late orders.')),
      p(text('Due: 2027-01-11'), br, text('Finish: 2027-01-12')),
    ]);
  });

  it('reads headings and a rule', () => {
    expect(parseMarkdown('## Late orders\n\n---\n\n###### Deep')).toEqual([
      { t: 'h', level: 2, c: [text('Late orders')] }, { t: 'hr' }, { t: 'h', level: 4, c: [text('Deep')] },
    ]);
    // a number sign with no space after it is text
    expect(parseMarkdown('#3 in the queue')).toEqual([p(text('#3 in the queue'))]);
  });

  it('reads a list, with the list under an item', () => {
    const blocks = parseMarkdown('- **WO-26-0193**: late 1.1 days\n  - waits at MEC-01\n  - FAT on 2027-01-11\n- WO-12579-002\n\nAfter.');
    expect(blocks).toEqual([
      {
        t: 'ul', items: [
          { c: [strong(text('WO-26-0193')), text(': late 1.1 days')], children: [{ t: 'ul', items: [{ c: [text('waits at MEC-01')], children: [] }, { c: [text('FAT on 2027-01-11')], children: [] }] }] },
          { c: [text('WO-12579-002')], children: [] },
        ],
      },
      p(text('After.')),
    ]);
  });

  it('reads a numbered list from the number it starts at, in Western or Arabic digits', () => {
    expect(parseMarkdown('3. third\n4. fourth')).toEqual([{ t: 'ol', start: 3, items: [{ c: [text('third')], children: [] }, { c: [text('fourth')], children: [] }] }]);
    expect(parseMarkdown('١. الأول\n٢. الثاني')).toMatchObject([{ t: 'ol', start: 1, items: [{ c: [text('الأول')] }, { c: [text('الثاني')] }] }]);
    expect(parseMarkdown('1) one\n2) two')).toMatchObject([{ t: 'ol', start: 1 }]);
  });

  it('keeps a list whole across an empty line, and a line that goes on under its item', () => {
    const blocks = parseMarkdown('- first\n  goes on\n\n- second');
    expect(blocks).toEqual([{ t: 'ul', items: [{ c: [text('first'), br, text('goes on')], children: [] }, { c: [text('second')], children: [] }] }]);
  });

  it('does not take a date or a negative number for a list', () => {
    expect(parseMarkdown('2027-01-11 is the date')).toEqual([p(text('2027-01-11 is the date'))]);
    expect(parseMarkdown('-1.1 days of slack')).toEqual([p(text('-1.1 days of slack'))]);
  });

  it('reads a table with the side each column leans to', () => {
    const blocks = parseMarkdown('| Order | Due | Slack |\n|:---|:---:|---:|\n| WO-26-0193 | 2027-01-11 | **-1.1** |\n| WO-12579-002 | 2027-01-12 |\n\nAfter');
    expect(blocks[0]).toEqual({
      t: 'table', align: ['start', 'center', 'end'],
      head: [[text('Order')], [text('Due')], [text('Slack')]],
      rows: [
        [[text('WO-26-0193')], [text('2027-01-11')], [strong(text('-1.1'))]],
        // a short row is filled out, a long one is cut to the header
        [[text('WO-12579-002')], [text('2027-01-12')], []],
      ],
    });
    expect(blocks[1]).toEqual(p(text('After')));
  });

  it('keeps a bar that stands in code or after a backslash inside its cell', () => {
    expect(cellsOf('| `a|b` | c \\| d | e |')).toEqual(['`a|b`', 'c | d', 'e']);
  });

  it('takes a line with bars and no row of dashes under it for text', () => {
    expect(parseMarkdown('| not | a table |\nnext line')).toEqual([p(text('| not | a table |'), br, text('next line'))]);
  });

  it('reads a code block as it is, marks included', () => {
    expect(parseMarkdown('```json\n{"a": **1**}\n- not a list\n```\nafter')).toEqual([{ t: 'pre', v: '{"a": **1**}\n- not a list' }, p(text('after'))]);
  });

  it('reads a quote with what it holds', () => {
    expect(parseMarkdown('> **Note**\n> sample data')).toEqual([{ t: 'quote', c: [p(strong(text('Note')), br, text('sample data'))] }]);
  });

  it('reads an answer with Windows line ends', () => {
    expect(parseMarkdown('a\r\n\r\nb')).toEqual([p(text('a')), p(text('b'))]);
  });
});

describe('an answer while it is being written', () => {
  const live = (s: string) => parseMarkdown(s, { streaming: true });

  it('draws the first row of a table as a table before the row of dashes arrives', () => {
    expect(live('Late orders:\n\n| Order | Due |')).toEqual([p(text('Late orders:')), { t: 'table', align: [null, null], head: [[text('Order')], [text('Due')]], rows: [] }]);
    expect(live('| Order | Due |\n|---')).toMatchObject([{ t: 'table', rows: [] }]);
    expect(live('| Order | Due |\n|---|---|\n| WO-26-0193 | 2027')).toMatchObject([{ t: 'table', rows: [[[text('WO-26-0193')], [text('2027')]]] }]);
  });

  it('draws an open code block as a code block', () => {
    expect(live('```\nline 1\nline')).toEqual([{ t: 'pre', v: 'line 1\nline' }]);
    // once the answer is finished, a block that was never closed is text
    expect(parseMarkdown('```\nline 1')[0].t).toBe('p');
  });

  it('gives the same tree as the finished answer once everything is closed', () => {
    const whole = '## Late\n\n- **WO-26-0193**: 1.1 days\n- WO-12579-002\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\nDone.';
    expect(live(whole)).toEqual(parseMarkdown(whole));
  });

  it('never throws on any prefix of an answer', () => {
    const whole = '# T\n\n**a** *b* `c` ~~d~~ [l](u) ![i](u)\n\n1. x\n   - y\n\n| a | b |\n|:-:|--:|\n| 1 | `2|3` |\n\n> q\n\n```\ncode\n```\n\n---\nend';
    for (let n = 0; n <= whole.length; n++) {
      expect(() => live(whole.slice(0, n))).not.toThrow();
      expect(() => parseMarkdown(whole.slice(0, n))).not.toThrow();
    }
  });
});

describe('the words of an answer without its marks', () => {
  it('are what is copied', () => {
    const blocks = parseMarkdown('## Late\n\n**3 orders** are late:\n\n1. WO-26-0193\n   - at MEC-01\n2. WO-12579-002\n\n| Order | Slack |\n|---|---|\n| WO-26-0193 | -1.1 |');
    expect(plainOf(blocks)).toBe('Late\n\n3 orders are late:\n\n1. WO-26-0193\n  • at MEC-01\n2. WO-12579-002\n\nOrder\tSlack\nWO-26-0193\t-1.1');
  });
});
