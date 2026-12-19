#!/usr/bin/env python3
"""One-off conversion for feature 027, kept for review: opens the reply-side lists and objects of the schemas.

  * an enum on the reply side becomes {"type": "string", "x-known-values": [...]}
  * a reply object stops saying additionalProperties: false and says x-documented-members instead (request-side files and Discounts stay closed)
  * TraceEntry and PriceDetail get a fallback branch for an unknown `kind` (x-unknown-variant)

Run from packages/api-types. Idempotent: running it twice changes nothing."""
import json, glob, os, sys

REQUEST_FILES = {'evaluate-request', 'quote-issue-request', 'approval-request', 'replay-request'}
CLOSED_OBJECTS = {('common', '/$defs/Discounts'), ('common', '/$defs/Discounts/properties/lines/items')}
# enums that stay closed: (file, json pointer)
CLOSED_ENUMS = {('evaluate-request', '/properties/want/items'), ('evaluate-response', '/$defs/NestedResult/properties/status')}
UNION_KIND = {('evaluate-response', '/$defs/PriceDetail/oneOf/0/properties/kind')}  # handled with the union

def walk(node, path, fn):
    fn(node, path)
    if isinstance(node, dict):
        for k, v in node.items():
            walk(v, f'{path}/{k}', fn)
    elif isinstance(node, list):
        for i, v in enumerate(node):
            walk(v, f'{path}/{i}', fn)

def convert(name):
    p = f'schemas/{name}.schema.json'
    doc = json.load(open(p))
    changed = []

    def fn(n, path):
        if not isinstance(n, dict):
            return
        if 'enum' in n and (name, path) not in CLOSED_ENUMS and (name, path) not in UNION_KIND:
            values = n.pop('enum')
            nullable = None in values
            known = [v for v in values if v is not None]
            n['type'] = ['string', 'null'] if nullable else 'string'
            n['x-known-values'] = known
            changed.append(path)
        if n.get('additionalProperties') is False and name not in REQUEST_FILES and (name, path) not in CLOSED_OBJECTS:
            # the object still lists every member this release knows; a later release may add more, so readers must not refuse them
            del n['additionalProperties']
            n['x-documented-members'] = True
            changed.append(path + ' (object)')

    walk(doc, '', fn)
    return p, doc, changed

def unknown_variant(doc, defname, known_kinds, node_ref):
    d = doc['$defs'][defname]
    if any(b.get('x-unknown-variant') for b in d['oneOf']):
        return False
    d['oneOf'].append({
        'x-unknown-variant': True,
        'description': 'A variant this release does not know: any object with a `kind` that is not listed above. Clients must show or skip it, never fail.',
        'type': 'object',
        'required': ['node', 'kind'],
        'properties': {
            'node': {'$ref': node_ref},
            'kind': {'type': 'string', 'not': {'enum': known_kinds}},
        },
    })
    return True

for fname in sorted(glob.glob('schemas/*.schema.json')):
    name = os.path.basename(fname)[:-len('.schema.json')]
    p, doc, changed = convert(name)
    if name == 'evaluate-response':
        # PriceDetail's first branch: kind slab or range is a tag, so it is an enum of known tags (kept closed inside the union)
        node = 'common.schema.json#/$defs/PriceLineIdx'
        unknown_variant(doc, 'TraceEntry', ['fixed', 'percent', 'sum', 'tier', 'block'], node)
        unknown_variant(doc, 'PriceDetail', ['slab', 'range', 'block'], node)
        changed.append('unknown variants')
    if name == 'error-response':
        # the union of SimpleError and IncompleteConfiguration was told apart by an ajv discriminator on a closed enum;
        # with an open code the open branch must say it is not the incomplete one
        doc.pop('discriminator', None)
        doc['$defs']['SimpleError']['properties']['error']['not'] = {'const': 'INCOMPLETE_CONFIGURATION'}
    json.dump(doc, open(p, 'w'), indent=2, ensure_ascii=False)
    open(p, 'a').write('\n')
    print(name, len(changed))
