"""
SWG360 data-model generator.

The data model is written once, in model.py, as a compact DSL. This script turns
it into:
  * apps/api/prisma/schema.prisma   (with every back-relation generated, so the
                                     two sides of a relation can never disagree)
  * docs/data-model/*.md            (data dictionary + one Mermaid ER diagram per domain)
  * docs/data-model/model.json      (machine-readable catalogue used by the web
                                     "Data model" screen and by tests)

Field grammar (one string per field):
    name Type[?|[]] [modifiers] [// description]
    name ref[?] Target [modifiers] [// description]
Modifiers:
    unique              @unique
    =VALUE              @default(VALUE); now/uuid/true/false/numbers/ENUM, strings auto-quoted
    @db.X               passed through (e.g. @db.Decimal(12,3), @db.Text)
    cascade|setnull|restrict   onDelete for a ref
"""
import json, os, re, sys
from collections import defaultdict, OrderedDict

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
sys.path.insert(0, os.path.dirname(__file__))
import model as M  # noqa: E402

SCALARS = {'String', 'Int', 'Float', 'Decimal', 'Boolean', 'DateTime', 'Json', 'BigInt', 'Bytes'}
ENUMS = OrderedDict((e['name'], e) for e in M.ENUMS)
MODELS = OrderedDict((m['name'], m) for m in M.MODELS)


def lc(s):
    return s[0].lower() + s[1:]


def plural(s):
    if s.endswith('atrix'):
        return s[:-1] + 'ces'
    if s.endswith('y') and not s.endswith(('ay', 'ey', 'oy', 'uy')):
        return s[:-1] + 'ies'
    if s.endswith(('s', 'x', 'ch', 'sh')):
        return s + 'es'
    return s + 's'


def parse_field(spec):
    doc = None
    if '//' in spec:
        spec, doc = spec.split('//', 1)
        doc = doc.strip()
    t = spec.split()
    f = {'name': t[0], 'doc': doc, 'opt': False, 'list': False, 'unique': False,
         'default': None, 'attrs': [], 'ref': None, 'onDelete': None}
    if t[1] in ('ref', 'ref?'):
        f['ref'] = t[2]
        f['opt'] = t[1] == 'ref?'
        f['type'] = 'String'
        rest = t[3:]
        if not f['name'].endswith('Id'):
            raise SystemExit(f'ref field must end with Id: {spec}')
    else:
        ty = t[1]
        if ty.endswith('?'):
            f['opt'] = True; ty = ty[:-1]
        if ty.endswith('[]'):
            f['list'] = True; ty = ty[:-2]
        f['type'] = ty
        rest = t[2:]
    for r in rest:
        if r == 'unique':
            f['unique'] = True
        elif r.startswith('='):
            f['default'] = r[1:]
        elif r.startswith('@'):
            f['attrs'].append(r)
        elif r in ('cascade', 'setnull', 'restrict'):
            f['onDelete'] = {'cascade': 'Cascade', 'setnull': 'SetNull', 'restrict': 'Restrict'}[r]
        else:
            raise SystemExit(f'unknown modifier {r!r} in {spec}')
    if f['type'] not in SCALARS and f['type'] not in ENUMS:
        raise SystemExit(f'unknown type {f["type"]} in {spec}')
    return f


def fmt_default(f):
    v = f['default']
    if v is None:
        return ''
    if v in ('now', 'uuid', 'cuid', 'autoincrement'):
        return f' @default({v}())'
    if f['type'] == 'String' and not v.startswith('"'):
        return f' @default("{v}")'
    if f['type'] == 'Json' and not v.startswith('"'):
        return f' @default("{v}")'
    return f' @default({v})'


def build():
    # parse
    for m in MODELS.values():
        m['parsed'] = [parse_field(s) for s in m['fields']]
        m['back'] = []
        for f in m['parsed']:
            if f['ref'] and f['ref'] not in MODELS:
                raise SystemExit(f'{m["name"]}.{f["name"]}: unknown target {f["ref"]}')
    # back relations
    for m in MODELS.values():
        refs = [f for f in m['parsed'] if f['ref']]
        per_target = defaultdict(list)
        for f in refs:
            per_target[f['ref']].append(f)
        for f in refs:
            rel_field = f['name'][:-2]
            f['relField'] = rel_field
            f['relName'] = f'{m["name"]}_{rel_field}'
            target = MODELS[f['ref']]
            base = plural(lc(m['name']))
            if len(per_target[f['ref']]) > 1 or f['ref'] == m['name']:
                base = base + 'As' + rel_field[0].upper() + rel_field[1:]
            one = f['unique']
            if one:
                base = lc(m['name']) + ('As' + rel_field[0].upper() + rel_field[1:] if len(per_target[f['ref']]) > 1 or f['ref'] == m['name'] else '')
            target['back'].append({'name': base, 'model': m['name'], 'rel': f['relName'], 'one': one})
    # collisions
    for m in MODELS.values():
        names = {f['name'] for f in m['parsed']} | {f.get('relField') for f in m['parsed'] if f['ref']}
        for b in m['back']:
            n = b['name']
            while n in names:
                n = n + 'Rel'
            b['name'] = n
            names.add(n)


def prisma():
    out = []
    out.append(M.HEADER.strip() + '\n')
    for dom in M.DOMAINS:
        out.append(f'\n// {"=" * 76}\n// {dom["title"]}\n// {dom["desc"]}\n// {"=" * 76}\n')
        for e in [e for e in ENUMS.values() if e['domain'] == dom['key']]:
            if e.get('doc'):
                out.append(f'/// {e["doc"]}')
            out.append(f'enum {e["name"]} {{')
            for v in e['values']:
                out.append(f'  {v}')
            out.append('}\n')
        for m in [m for m in MODELS.values() if m['domain'] == dom['key']]:
            out.append(f'/// {m["doc"]}')
            out.append(f'model {m["name"]} {{')
            lines = []
            if not m.get('noid'):
                lines.append(('id', 'String', '@id @default(uuid())', None))
            for f in m['parsed']:
                ty = f['type'] + ('[]' if f['list'] else '') + ('?' if f['opt'] else '')
                attr = ('@unique' if f['unique'] else '') + fmt_default(f)
                if f['attrs']:
                    attr += ' ' + ' '.join(f['attrs'])
                lines.append((f['name'], ty, attr.strip(), f['doc']))
            if m.get('ts', True):
                lines.append(('createdAt', 'DateTime', '@default(now())', None))
                lines.append(('updatedAt', 'DateTime', '@updatedAt', None))
            elif m.get('created', True):
                lines.append(('createdAt', 'DateTime', '@default(now())', None))
            if m.get('soft'):
                lines.append(('deletedAt', 'DateTime?', '', 'soft delete'))
            w1 = max(len(l[0]) for l in lines) + 1
            w2 = max(len(l[1]) for l in lines) + 1
            for n, t, a, d in lines:
                s = f'  {n.ljust(w1)}{t.ljust(w2)}{a}'.rstrip()
                if d:
                    s += f' /// {d}' if False else ''
                out.append(s + (f' // {d}' if d else ''))
            rel_lines = []
            for f in m['parsed']:
                if not f['ref']:
                    continue
                od = f['onDelete'] or ('SetNull' if f['opt'] else 'Restrict')
                t = f['ref'] + ('?' if f['opt'] else '')
                rel_lines.append((f['relField'], t, f'@relation("{f["relName"]}", fields: [{f["name"]}], references: [id], onDelete: {od})'))
            for b in m['back']:
                rel_lines.append((b['name'], b['model'] + ('?' if b['one'] else '[]'), f'@relation("{b["rel"]}")'))
            if rel_lines:
                out.append('')
                w1 = max(len(l[0]) for l in rel_lines) + 1
                w2 = max(len(l[1]) for l in rel_lines) + 1
                for n, t, a in rel_lines:
                    out.append(f'  {n.ljust(w1)}{t.ljust(w2)}{a}')
            out.append('')
            for u in m.get('uniques', []):
                out.append(f'  @@unique([{", ".join(u)}])')
            idx = list(m.get('indexes', []))
            # index every FK that is not the first column of a unique/index
            covered = {tuple(u)[0] for u in m.get('uniques', [])} | {tuple(i)[0] for i in idx}
            for f in m['parsed']:
                if f['ref'] and f['name'] not in covered and not f['unique']:
                    idx.append([f['name']])
            for i in idx:
                out.append(f'  @@index([{", ".join(i)}])')
            out.append(f'  @@map("{m["table"]}")')
            out.append('}\n')
    return '\n'.join(out) + '\n'


def docs():
    d = os.path.join(ROOT, 'docs', 'data-model')
    os.makedirs(d, exist_ok=True)
    cat = {'domains': [], 'enums': {}, 'models': []}
    index = ['# SWG360 data model', '',
             f'{len(MODELS)} entities and {len(ENUMS)} enumerations in {len(M.DOMAINS)} domains, generated from `tools/datamodel/model.py`.',
             'PostgreSQL 16 through Prisma. Every transactional table carries `factoryId` (tenant key, ISA-95 site).', '',
             '| # | Domain | Entities | What it holds |', '|---|---|---|---|']
    for i, dom in enumerate(M.DOMAINS, 1):
        ms = [m for m in MODELS.values() if m['domain'] == dom['key']]
        index.append(f'| {i} | [{dom["title"]}]({dom["key"]}.md) | {len(ms)} | {dom["desc"]} |')
        cat['domains'].append({'key': dom['key'], 'title': dom['title'], 'titleAr': dom.get('titleAr', ''), 'desc': dom['desc'], 'models': [m['name'] for m in ms]})
        md = [f'# {dom["title"]}', '', dom['desc'], '', '```mermaid', 'erDiagram']
        names = {m['name'] for m in ms}
        for m in ms:
            for f in m['parsed']:
                if f['ref'] and f['ref'] != 'Factory' and f['ref'] != 'User':
                    card = '|o' if f['opt'] else '||'
                    md.append(f'    {f["ref"]} {card}--o{{ {m["name"]} : "{f["relField"]}"')
        for m in ms:
            md.append(f'    {m["name"]} {{')
            md.append('        String id PK')
            for f in m['parsed'][:14]:
                key = ' FK' if f['ref'] else (' UK' if f['unique'] else '')
                md.append(f'        {f["type"]} {f["name"]}{key}')
            md.append('    }')
        md += ['```', '']
        for m in ms:
            md += [f'## {m["name"]}', '', f'Table `{m["table"]}`. {m["doc"]}', '', '| Field | Type | Rules | Meaning |', '|---|---|---|---|']
            for f in m['parsed']:
                rules = []
                if f['ref']:
                    rules.append(f'FK → {f["ref"]}')
                if f['unique']:
                    rules.append('unique')
                if f['default'] is not None:
                    rules.append(f'default {f["default"]}')
                if not f['opt'] and not f['list']:
                    rules.append('required')
                md.append(f'| {f["name"]} | {f["type"]}{"[]" if f["list"] else ""} | {", ".join(rules)} | {f["doc"] or ""} |')
            for u in m.get('uniques', []):
                md.append(f'| *unique* | | {", ".join(u)} | |')
            md.append('')
            cat['models'].append({'name': m['name'], 'table': m['table'], 'domain': dom['key'], 'doc': m['doc'],
                                  'fields': [{'name': f['name'], 'type': f['type'], 'ref': f['ref'], 'optional': f['opt'], 'unique': f['unique'], 'doc': f['doc']} for f in m['parsed']],
                                  'uniques': m.get('uniques', [])})
        with open(os.path.join(d, dom['key'] + '.md'), 'w') as fh:
            fh.write('\n'.join(md))
    index += ['', '## Enumerations', '', '| Enum | Values |', '|---|---|']
    for e in ENUMS.values():
        index.append(f'| {e["name"]} | {", ".join(e["values"])} |')
        cat['enums'][e['name']] = e['values']
    with open(os.path.join(d, 'README.md'), 'w') as fh:
        fh.write('\n'.join(index) + '\n')
    with open(os.path.join(d, 'model.json'), 'w') as fh:
        json.dump(cat, fh, indent=1)
    return cat


LABEL_PREF = ['serialNo', 'orderNo', 'code', 'docNo', 'itemNo', 'employeeNo', 'assetNo', 'grnNo', 'kitNo', 'poNo', 'ncrNo',
              'capaNo', 'reworkNo', 'deviationNo', 'inspectionNo', 'runNo', 'fatNo', 'shipmentNo', 'unitNo', 'permitNo',
              'holdNo', 'ecnNo', 'tqNo', 'transmittalNo', 'alertNo', 'obsNo', 'incidentNo', 'key', 'email', 'revision',
              'wireNo', 'jointRef', 'tag', 'title', 'name', 'label', 'topic', 'activity', 'description', 'pointRef',
              'scannedCode', 'fieldKey', 'messageType', 'entityType', 'action']


def registry():
    """Runtime registry for the generic data API and the web: one entry per model."""
    reg = {'domains': [], 'enums': {k: v['values'] for k, v in ENUMS.items()}, 'models': {}}
    for d in M.DOMAINS:
        reg['domains'].append({k: d.get(k) for k in ('key', 'title', 'titleAr', 'desc')})
    private = {m['name'] for m in MODELS.values() if m.get('private')}
    for m in MODELS.values():
        # A private model belongs to one person and is served only by its own routes: the generic
        # records API, the Excel exchange and the web's record browser never learn that it exists.
        if m['name'] in private:
            continue
        names = [f['name'] for f in m['parsed']]
        label = next((n for n in LABEL_PREF if n in names), 'id')
        fields = []
        for f in m['parsed']:
            kind = 'ref' if f['ref'] else ('enum' if f['type'] in ENUMS else 'scalar')
            fields.append({'name': f['name'], 'kind': kind, 'type': f['type'], 'ref': f['ref'],
                           'relField': f.get('relField'), 'optional': f['opt'], 'list': f['list'],
                           'unique': f['unique'], 'default': f['default'], 'doc': f['doc']})
        reg['models'][m['name']] = {
            'name': m['name'], 'delegate': lc(m['name']), 'table': m['table'], 'domain': m['domain'],
            'doc': m['doc'], 'soft': bool(m.get('soft')), 'ts': m.get('ts', True),
            'created': m.get('created', True) if not m.get('ts', True) else True,
            'tenant': 'factoryId' in names, 'label': label, 'fields': fields,
            'uniques': m.get('uniques', []),
            'back': [{'name': b['name'], 'model': b['model'], 'one': b['one']} for b in m['back'] if b['model'] not in private],
        }
    return reg


if __name__ == '__main__':
    build()
    s = prisma()
    p = os.path.join(ROOT, 'apps', 'api', 'prisma', 'schema.prisma')
    with open(p, 'w') as fh:
        fh.write(s)
    cat = docs()
    reg = registry()
    for target in [os.path.join(ROOT, 'apps', 'api', 'src', 'modules', 'data', 'registry.generated.json'),
                   os.path.join(ROOT, 'apps', 'web', 'src', 'lib', 'registry.generated.json')]:
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with open(target, 'w') as fh:
            json.dump(reg, fh, indent=1, ensure_ascii=False)
    print(f'models={len(MODELS)} enums={len(ENUMS)} lines={s.count(chr(10))}')
