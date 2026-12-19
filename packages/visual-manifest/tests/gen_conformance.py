#!/usr/bin/env python3
"""Regenerates tests/conformance.json.

Resolution cases (combination pictures, feature 030) carry expected output computed by an independent reference implementation
(below, plain Python, written from the contract without looking at the Rust). Picture cases carry the recorded kind and verdict; alt
cases carry hand-written expected text. The Rust tests, the npm package replay and the Admin UI tests all read the file.
Run: python3 tests/gen_conformance.py (layered pictures and their application cases were removed by feature 087)
"""
import json, random, pathlib

def resolve(v, selected):
    S = set(selected)
    combo_out = []
    for cv in sorted(v.get('combination_views', []), key=lambda c: c['idx']):
        slots_out = []
        for slot_def in cv.get('slots', []):
            best_rule = None
            best_key = None
            for rule in slot_def.get('combinations', []):
                if all(pair[1] in S for pair in rule['when']):
                    key = sorted((pair[0], pair[1]) for pair in rule['when'])
                    if best_rule is None or len(key) > len(best_key) or (len(key) == len(best_key) and key < best_key):
                        best_rule = rule
                        best_key = key
            if best_rule is not None:
                pic = {'media': best_rule['media']}
                if best_rule.get('alt') is not None:
                    pic['alt'] = best_rule['alt']
                slots_out.append(pic)
            elif slot_def.get('base') is not None:
                slots_out.append({'media': slot_def['base']})
            else:
                slots_out.append(None)
        cv_out = {'view': cv['idx'], 'slots': slots_out}
        if slots_out and slots_out[0] and slots_out[0].get('alt') is not None:
            cv_out['alt'] = slots_out[0]['alt']
        combo_out.append(cv_out)
    return {'combination_views': combo_out}

cases = []
def add(name, v, selected):
    cases.append({'name': name, 'visuals': v, 'selected': selected, 'expected': resolve(v, selected)})

# ---- combination view cases (feature 030: 13 core + 3 total-order tie-breakers)
def media_ours(i=0):
    return {'kind': 'ours', 'sha256': f'{i:064x}', 'format': 'png', 'bytes': 1024, 'alt': f'Picture {i}'}

def media_ext(ref='https://cdn.example.com/pic.jpg'):
    return {'kind': 'external', 'ref': ref, 'alt': 'External picture'}

def cvis(combo_views, media=None):
    return {
        'schema': 2,
        'media': media or [media_ours(i) for i in range(6)],
        'combination_views': combo_views,
    }

def cview(idx, slots, title='cv', on_screen=True, on_quote=True, depends_on=None):
    return {
        'idx': idx,
        'title': title,
        'on_screen': on_screen,
        'on_quote': on_quote,
        'depends_on': depends_on if depends_on is not None else [],
        'slots': slots,
    }

def crule(when, media_idx, alt=None):
    r = {'when': when, 'media': media_idx}
    if alt is not None:
        r['alt'] = alt
    return r

# 1. Exact single-feature match
add('combo: exact 1-feature match', cvis([cview(0, [{'combinations': [crule([[0, 10]], 1)]}])]), [10])
# 2. Exact two-feature match
add('combo: exact 2-feature match', cvis([cview(0, [{'combinations': [crule([[0, 10], [1, 20]], 2)]}])]), [10, 20])
# 3. Most specific (more features) wins over less specific
add('combo: more specific rule wins over 1-feature rule', cvis([cview(0, [{'combinations': [crule([[0, 10]], 1), crule([[0, 10], [1, 20]], 2)]}])]), [10, 20])
# 4. Partial match falls back to less specific rule
add('combo: partial match falls back to 1-feature rule', cvis([cview(0, [{'combinations': [crule([[0, 10]], 1), crule([[0, 10], [1, 20]], 2)]}])]), [10, 21])
# 5. No match falls back to base
add('combo: no rule match falls back to base', cvis([cview(0, [{'base': 0, 'combinations': [crule([[0, 10]], 1)]}])]), [11])
# 6. No match and no base resolves slot to null
add('combo: no match and no base resolves to null', cvis([cview(0, [{'combinations': [crule([[0, 10]], 1)]}])]), [11])
# 7. External media item resolves identically by media index
add('combo: external media item resolves by index', cvis([cview(0, [{'combinations': [crule([[0, 10]], 1)]}])], media=[media_ours(0), media_ext()]), [10])
# 8. Rule with alt text carries alt on resolved slot
add('combo: rule alt text preserved', cvis([cview(0, [{'combinations': [crule([[0, 10]], 1, alt='Red oak table')]}])]), [10])
# 9. Multiple slots in one combination view resolve independently
add('combo: multiple slots resolve independently', cvis([cview(0, [
    {'base': 0, 'combinations': [crule([[0, 10]], 1)]},
    {'base': 2, 'combinations': [crule([[0, 11]], 3)]},
])]), [10])
# 10. Multiple combination views sorted by idx
add('combo: combination views sorted by idx', cvis([
    cview(5, [{'base': 1, 'combinations': []}], title='later'),
    cview(2, [{'base': 0, 'combinations': []}], title='earlier'),
]), [])
# 12. Checkbox option ON matches rule
add('combo: checkbox on matches rule', cvis([cview(0, [{'base': 0, 'combinations': [crule([[0, 100]], 1), crule([[0, 101]], 2)]}])]), [101])
# 13. Checkbox option OFF matches off-rule
add('combo: checkbox off matches off rule', cvis([cview(0, [{'base': 0, 'combinations': [crule([[0, 100]], 1), crule([[0, 101]], 2)]}])]), [100])
# 14. Checkbox unselected falls back to base
add('combo: checkbox unselected falls back to base', cvis([cview(0, [{'base': 0, 'combinations': [crule([[0, 100]], 1), crule([[0, 101]], 2)]}])]), [])
# 15. Total-order tie-breaker 1: equal specificity, smaller first position wins
add('combo tie: smaller feature position wins', cvis([cview(0, [{'combinations': [
    crule([[2, 30]], 2),
    crule([[0, 10]], 1),
]}])]), [10, 30])
# 16. Total-order tie-breaker 2: same first position, smaller second position wins
add('combo tie: same first pos, smaller second pos wins', cvis([cview(0, [{'combinations': [
    crule([[0, 10], [3, 40]], 3),
    crule([[0, 10], [1, 20]], 2),
]}])]), [10, 20, 40])
# 17. Total-order tie-breaker 3: unsorted when pairs normalized before comparison
add('combo tie: unsorted when pairs normalized before comparison', cvis([cview(0, [{'combinations': [
    crule([[2, 30], [0, 10]], 2),
    crule([[1, 20], [3, 40]], 3),
]}])]), [10, 20, 30, 40])

# ---- pictures (feature 018): expectations are decided here from how each file is made, not by running the Rust ----
import base64, struct
FIX = pathlib.Path(__file__).with_name('fixtures') / 'pictures'
picture_cases = []

def pic(name, data, kind, ok, code=None):
    picture_cases.append({'name': name, 'bytes_b64': base64.b64encode(data).decode(), 'kind': kind, 'ok': ok, 'code': code})

def read(n):
    return (FIX / n).read_bytes()

def seg(marker, body):
    return bytes([0xff, marker]) + struct.pack('>H', len(body) + 2) + body

def tiff(gps):
    n = 2 if gps else 1
    t = b'II*\x00' + struct.pack('<IH', 8, n) + struct.pack('<HHIHH', 0x0112, 3, 1, 1, 0)
    if gps:
        t += struct.pack('<HHII', 0x8825, 4, 1, 8 + 2 + 24 + 4)
    t += struct.pack('<I', 0)
    if gps:
        t += struct.pack('<HI', 0, 0)
    return t

def with_segment(jpeg, segment):
    return jpeg[:2] + segment + jpeg[2:]

for n, k, ok, code in [('real.png', 'png', True, None), ('real-baseline.jpg', 'jpeg', True, None), ('real-progressive.jpg', 'jpeg', True, None),
                       ('real-grey.jpg', 'jpeg', True, None), ('real-cmyk.jpg', 'jpeg', False, 'VISUAL_JPEG_INVALID'),
                       ('real-lossy.webp', 'webp', True, None), ('real-lossless.webp', 'webp', True, None), ('real-alpha.webp', 'webp', True, None),
                       ('real-animated.webp', 'webp', False, 'VISUAL_WEBP_INVALID')]:
    pic('real file ' + n, read(n), k, ok, code)

j = read('real-baseline.jpg')
pic('jpeg cut short', j[:-1], 'jpeg', False, 'VISUAL_JPEG_INVALID')
pic('jpeg with a byte after the end', j + b'\x00', 'jpeg', False, 'VISUAL_JPEG_INVALID')
pic('jpeg cut after the header', j[:20], 'jpeg', False, 'VISUAL_JPEG_INVALID')
pic('jpeg with a harmless EXIF', with_segment(j, seg(0xe1, b'Exif\x00\x00' + tiff(False))), 'jpeg', True)
pic('jpeg with a GPS pointer in EXIF', with_segment(j, seg(0xe1, b'Exif\x00\x00' + tiff(True))), 'jpeg', False, 'PICTURE_HAS_LOCATION')
pic('jpeg with GPS in XMP', with_segment(j, seg(0xe1, b'http://ns.adobe.com/xap/1.0/\x00<x exif:GPSLatitude="1"/>')), 'jpeg', False, 'PICTURE_HAS_LOCATION')
pic('jpeg with an XMP title only', with_segment(j, seg(0xe1, b'http://ns.adobe.com/xap/1.0/\x00<x dc:title="swatch"/>')), 'jpeg', True)
pic('jpeg with an unreadable EXIF', with_segment(j, seg(0xe1, b'Exif\x00\x00II*\x00' + struct.pack('<I', 0x7ffffff0))), 'jpeg', False, 'VISUAL_JPEG_INVALID')

def riff(chunks):
    body = b'WEBP'
    for cid, data in chunks:
        body += cid + struct.pack('<I', len(data)) + data + (b'\x00' if len(data) % 2 else b'')
    return b'RIFF' + struct.pack('<I', len(body)) + body

w = read('real-lossy.webp')
vp8 = w[20:20 + struct.unpack('<I', w[16:20])[0]]
def vp8x(flags, cw, ch):
    return struct.pack('<B3x', flags) + (cw - 1).to_bytes(3, 'little') + (ch - 1).to_bytes(3, 'little')
pic('webp with a byte after the end', w + b'\x00', 'webp', False, 'VISUAL_WEBP_INVALID')
pic('webp cut short', w[:-2], 'webp', False, 'VISUAL_WEBP_INVALID')
pic('webp with a wrong RIFF size', w[:4] + struct.pack('<I', len(w) - 4) + w[8:], 'webp', False, 'VISUAL_WEBP_INVALID')
pic('webp extended with a harmless EXIF', riff([(b'VP8X', vp8x(0x08, 24, 16)), (b'VP8 ', vp8), (b'EXIF', tiff(False))]), 'webp', True)
pic('webp extended with a GPS pointer in EXIF', riff([(b'VP8X', vp8x(0x08, 24, 16)), (b'VP8 ', vp8), (b'EXIF', tiff(True))]), 'webp', False, 'PICTURE_HAS_LOCATION')
pic('webp extended with GPS in XMP', riff([(b'VP8X', vp8x(0x04, 24, 16)), (b'VP8 ', vp8), (b'XMP ', b'<x exif:GPSLongitude="2"/>')]), 'webp', False, 'PICTURE_HAS_LOCATION')
pic('webp whose canvas differs from its picture', riff([(b'VP8X', vp8x(0x00, 48, 32)), (b'VP8 ', vp8)]), 'webp', False, 'VISUAL_WEBP_INVALID')
pic('webp flagged as animated', riff([(b'VP8X', vp8x(0x02, 24, 16)), (b'VP8 ', vp8)]), 'webp', False, 'VISUAL_WEBP_INVALID')

SVG_OK = b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><g id="a"><circle cx="5" cy="5" r="4" fill="#c1272d"/></g></svg>'
pic('a safe drawing', SVG_OK, 'svg', True)
pic('a drawing after a byte order mark and a line', b'\xef\xbb\xbf\n' + SVG_OK, 'svg', True)
pic('a drawing with a script', SVG_OK.replace(b'<g', b'<script>x</script><g', 1), 'svg', False)
pic('a GIF', b'GIF89a\x01\x00\x01\x00\x00\x00\x00;', None, False, 'PICTURE_KIND_NOT_ACCEPTED')
pic('a BMP', b'BM\x1e\x00\x00\x00\x00\x00\x00\x00\x1a\x00\x00\x00', None, False, 'PICTURE_KIND_NOT_ACCEPTED')
pic('an empty file', b'', None, False, 'PICTURE_KIND_NOT_ACCEPTED')
pic('a PDF', b'%PDF-1.4\n', None, False, 'PICTURE_KIND_NOT_ACCEPTED')

# --- dynamic alt text (feature 025) ---

def _split_top_level_commas(s):
    parts = []
    cur = []
    in_brace = False
    for ch in s:
        if ch == '{':
            in_brace = True
            cur.append(ch)
        elif ch == '}':
            in_brace = False
            cur.append(ch)
        elif ch == ',' and not in_brace:
            parts.append(''.join(cur))
            cur = []
        else:
            cur.append(ch)
    parts.append(''.join(cur))
    return parts

def _last_top_level_colon(s):
    in_brace = False
    last = -1
    for i, ch in enumerate(s):
        if ch == '{':
            in_brace = True
        elif ch == '}':
            in_brace = False
        elif ch == ':' and not in_brace:
            last = i
    return last

def _expand_fragment(frag, values):
    out = []
    i = 0
    n = len(frag)
    while i < n:
        if frag[i] == '{':
            end = frag.find('}', i + 1)
            if end == -1:
                out.append(frag[i:])
                break
            inner = frag[i + 1:end]
            if '|' in inner:
                code, fallback = inner.split('|', 1)
            else:
                code, fallback = inner, None
            val = values.get(code)
            if val is not None:
                out.append(val)
            elif fallback is not None:
                out.append(fallback)
            else:
                return None
            i = end + 1
        else:
            out.append(frag[i])
            i += 1
    return ''.join(out)

def _clean_spaces(s):
    s = ''.join(ch for ch in s if ord(ch) >= 0x20 and ord(ch) != 0x7f)
    out = []
    prev_space = False
    for ch in s:
        if ch == ' ':
            if not prev_space:
                out.append(' ')
            prev_space = True
        else:
            out.append(ch)
            prev_space = False
    return ''.join(out).strip()

def py_alt_text(template, selected, features):
    chosen = set(selected)
    values = {}
    for f in features:
        kind = f['kind']
        opts = f['options']
        if kind == 'single_choice':
            for o in opts:
                if o['idx'] in chosen:
                    values[f['code']] = o['name']
                    break
        elif kind == 'boolean':
            if len(opts) >= 2 and opts[1]['idx'] in chosen:
                values[f['code']] = f['name']
        elif kind == 'multi_choice':
            names = [o['name'] for o in opts if o['idx'] in chosen]
            if len(names) == 1:
                values[f['code']] = names[0]
            elif len(names) == 2:
                values[f['code']] = f'{names[0]} and {names[1]}'
            elif len(names) >= 3:
                values[f['code']] = f'{", ".join(names[:-1])} and {names[-1]}'

    segments = _split_top_level_commas(template)
    kept = []
    for seg in segments:
        colon_idx = _last_top_level_colon(seg)
        if colon_idx != -1:
            prefix = seg[:colon_idx + 1]
            body = seg[colon_idx + 1:]
            exp_prefix = _expand_fragment(prefix, values)
            if exp_prefix is None:
                continue
            exp_body = _expand_fragment(body, values)
            if exp_body is None:
                c = _clean_spaces(exp_prefix)
                if c:
                    kept.append((c, True))
            else:
                c = _clean_spaces(exp_prefix + exp_body)
                if c:
                    kept.append((c, False))
        else:
            exp = _expand_fragment(seg, values)
            if exp is not None:
                c = _clean_spaces(exp)
                if c:
                    kept.append((c, False))

    parts = []
    for idx_k, (text, is_colon_prefix) in enumerate(kept):
        has_next = idx_k + 1 < len(kept)
        if is_colon_prefix:
            if has_next:
                parts.append(text + ' ')
            else:
                parts.append(text[:-1].rstrip())
        else:
            parts.append(text)
            if has_next:
                parts.append(', ')

    res = _clean_spaces(''.join(parts)).strip(',').strip()
    if len(res) > 250:
        cut = res[:250]
        sp = cut.rfind(' ')
        if sp > 0:
            cut = cut[:sp]
        res = cut.rstrip(' ,')
    return res

PERGOLA_ALT_FEATURES = [
    {'code': 'frame', 'name': 'Frame', 'kind': 'single_choice', 'options': [
        {'idx': 0, 'name': 'Wall-mounted'},
        {'idx': 1, 'name': 'Freestanding'},
        {'idx': 2, 'name': 'Corner'},
    ]},
    {'code': 'roof', 'name': 'Roof', 'kind': 'single_choice', 'options': [
        {'idx': 3, 'name': 'Glass panels'},
        {'idx': 4, 'name': 'Wide louvres'},
        {'idx': 5, 'name': 'Insulated'},
    ]},
    {'code': 'colour', 'name': 'Colour', 'kind': 'single_choice', 'options': [
        {'idx': 6, 'name': 'Blue'},
        {'idx': 7, 'name': 'Red'},
        {'idx': 8, 'name': 'Forest & Gold <Special>'},
    ]},
    {'code': 'accessories', 'name': 'Accessories', 'kind': 'multi_choice', 'options': [
        {'idx': 9, 'name': 'Lights'},
        {'idx': 10, 'name': 'Heater'},
        {'idx': 11, 'name': 'Hook'},
        {'idx': 12, 'name': 'Screen'},
    ]},
    {'code': 'anchors', 'name': 'Ground anchors', 'kind': 'boolean', 'options': [
        {'idx': 13, 'name': 'No'},
        {'idx': 14, 'name': 'Yes'},
    ]},
    {'code': 'gutter', 'name': 'Rear Gutter', 'kind': 'boolean', 'options': [
        {'idx': 15, 'name': 'Off'},
        {'idx': 16, 'name': 'On'},
    ]},
]

alt_cases = []
def add_alt(name, template, selected, features=PERGOLA_ALT_FEATURES):
    alt_cases.append({
        'name': name,
        'template': template,
        'selected': selected,
        'features': features,
        'expected': py_alt_text(template, selected, features),
    })

# Basic & single-choice
add_alt('plain text no placeholders', 'Side view of a pergola', [])
add_alt('empty template', '', [0])
add_alt('all single choice answered', 'Side view of a pergola: {frame} frame, {roof} roof, in {colour}', [0, 3, 6])
add_alt('different single choice options', 'Side view of a pergola: {frame} frame, {roof} roof, in {colour}', [1, 4, 7])
add_alt('selected in reverse order still deterministic', 'Side view: {frame}, {roof}, {colour}', [7, 4, 1])
add_alt('unknown selected idx ignored', 'Side view: {frame}', [999, 0])

# Clause-collapse (pinned >= 12 cases)
add_alt('collapse first after colon', 'Side view: {frame} frame, {roof} roof, in {colour}', [3, 6])
add_alt('collapse middle clause', 'Side view: {frame} frame, {roof} roof, in {colour}', [0, 6])
add_alt('collapse last clause', 'Side view: {frame} frame, {roof} roof, in {colour}', [0, 3])
add_alt('collapse all after colon', 'Side view: {frame} frame, {roof} roof, in {colour}', [])
add_alt('collapse first no colon', '{frame} frame, {roof} roof', [3])
add_alt('collapse second no colon', '{frame} frame, {roof} roof', [0])
add_alt('collapse all no colon', '{frame} frame, {roof} roof', [])
add_alt('collapse middle of three', '{frame}, {roof}, {colour}', [0, 6])
add_alt('collapse first two of three', '{frame}, {roof}, {colour}', [6])
add_alt('collapse last two of three', '{frame}, {roof}, {colour}', [0])
add_alt('collapse with fallback kept', 'Pergola with {frame|standard} frame, in {colour}', [7])
add_alt('collapse with fallback and second dropped', 'Pergola with {frame|standard} frame, in {colour}', [])

# Fallbacks
add_alt('fallback used when unanswered', '{frame|Any} frame in {colour|default finish}', [])
add_alt('fallback ignored when answered', '{frame|Any} frame in {colour|default finish}', [2, 6])
add_alt('empty fallback drops only placeholder', 'Pergola {frame|}view', [])
add_alt('fallback with comma inside braces', '{frame|any, standard} frame, {colour}', [6])
add_alt('fallback with colon inside braces', '{frame|style: standard}, {colour}', [])

# Multi-choice
add_alt('multi 0 chosen drops clause', 'Pergola: {frame} frame, with {accessories}', [0])
add_alt('multi 0 chosen uses fallback', 'Pergola: {frame} frame, {accessories|no extras}', [0])
add_alt('multi 1 chosen', 'Pergola with {accessories}', [9])
add_alt('multi 2 chosen', 'Pergola with {accessories}', [9, 10])
add_alt('multi 3 chosen', 'Pergola with {accessories}', [9, 10, 11])
add_alt('multi 4 chosen', 'Pergola with {accessories}', [9, 10, 11, 12])
add_alt('multi chosen out of order still sorted by option order', 'Pergola with {accessories}', [12, 9, 11])

# Boolean
add_alt('boolean on expands to feature name', 'Pergola: {frame} frame, {anchors}', [0, 14])
add_alt('boolean off option drops clause', 'Pergola: {frame} frame, {anchors}', [0, 13])
add_alt('boolean unselected drops clause', 'Pergola: {frame} frame, {anchors}', [0])
add_alt('boolean off uses fallback', 'Pergola: {frame} frame, {anchors|no anchors}', [0, 13])
add_alt('boolean on ignores fallback', 'Pergola: {frame} frame, {anchors|no anchors}', [0, 14])
add_alt('two booleans mixed', '{frame} frame, {anchors}, {gutter}', [1, 14, 15])
add_alt('two booleans both on', '{frame} frame, {anchors}, {gutter}', [1, 14, 16])
add_alt('boolean only on', '{anchors}', [14])
add_alt('boolean only off', '{anchors}', [13])

# Special characters & control chars
add_alt('ampersand and angle brackets kept as plain text', 'Pergola in {colour}', [8])
add_alt('control chars stripped from option name', 'Pergola in {x}', [0], [
    {'code': 'x', 'name': 'X', 'kind': 'single_choice', 'options': [{'idx': 0, 'name': 'Red\n\tBlue\x07'}]}
])
add_alt('control chars stripped from template', 'Side\tview\n: {frame}', [0])

# Length > 250 word-boundary trimming
long_opts = [{'idx': 0, 'name': 'Ultra-long bespoke anodized titanium terrace edition ' * 5}]
long_feat = [{'code': 'frame', 'name': 'Frame', 'kind': 'single_choice', 'options': long_opts}]
add_alt('over 250 chars trimmed at word boundary', 'Side view of {frame}', [0], long_feat)

# No spaces > 250 chars hard trim
nospace_feat = [{'code': 'frame', 'name': 'Frame', 'kind': 'single_choice', 'options': [{'idx': 0, 'name': 'A' * 260}]}]
add_alt('over 250 chars no spaces hard trimmed', '{frame}', [0], nospace_feat)

# Exactly 250 chars untouched
exact_feat = [{'code': 'frame', 'name': 'Frame', 'kind': 'single_choice', 'options': [{'idx': 0, 'name': 'B' * 250}]}]
add_alt('exactly 250 chars not trimmed', '{frame}', [0], exact_feat)

# Additional combinations to reach >= 65 cases
for i, f_idx in enumerate([0, 1, 2]):
    for j, w_idx in enumerate([3, 4, 5]):
        add_alt(f'matrix frame {i} roof {j}', 'Pergola: {frame} frame, {roof} roof, {colour|standard}, {anchors}', [f_idx, w_idx, 14 if (i + j) % 2 == 0 else 13])

for k in range(12):
    sel = [k % 3, 3 + (k % 3), 6 + (k % 3)]
    if k % 2 == 0:
        sel.append(9 + (k % 4))
    if k % 3 == 0:
        sel.append(14)
    add_alt(f'combo {k}', 'View: {frame} frame, {roof} roof, in {colour}, {accessories}, {anchors}', sel)

assert len(alt_cases) >= 60, len(alt_cases)

out = {'resolve': cases, 'pictures': picture_cases, 'alt': alt_cases}
lines = ['{']
sections = list(out.items())
for si, (sec_name, sec_items) in enumerate(sections):
    lines.append(f' {json.dumps(sec_name)}: [')
    for ii, item in enumerate(sec_items):
        comma = ',' if ii + 1 < len(sec_items) else ''
        lines.append(f'  {json.dumps(item, separators=(",", ":"), sort_keys=False)}{comma}')
    sec_comma = ',' if si + 1 < len(sections) else ''
    lines.append(f' ]{sec_comma}')
lines.append('}')
p = pathlib.Path(__file__).with_name('conformance.json')
p.write_text('\n'.join(lines) + '\n')
print(len(cases), 'resolution cases,', len(picture_cases), 'picture cases,', len(alt_cases), 'alt cases')
