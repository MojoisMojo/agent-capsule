"""Render vector footage and the accessible transcripts from recorded receipts."""
import html
import json
import pathlib
import re
import textwrap

ASSETS = pathlib.Path(__file__).resolve().parents[2] / 'docs/assets/demos'


def esc(value):
    return html.escape(str(value), quote=True)


def text(x, y, value, style):
    return f'<text class="{style}" x="{x}" y="{y}" xml:space="preserve">{esc(value)}</text>'


def rect(x, y, w, h, cl, r=0):
    return f'<rect class="{cl}" x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}"/>'


def rule(x1, y1, x2, y2, cl='rule'):
    return f'<path class="{cl}" d="M{x1} {y1}L{x2} {y2}"/>'


def wrap(line, width):
    return textwrap.wrap(
        line, width=width, break_long_words=False, break_on_hyphens=False,
        replace_whitespace=False, drop_whitespace=True,
    ) or ['']


def animate(points):
    return (
        '<animate attributeName="opacity" dur="30s" repeatCount="indefinite" calcMode="discrete" '
        + 'keyTimes="' + ';'.join(f'{secs/30:.8f}'.rstrip('0').rstrip('.') or '0' for secs, _ in points) + '" '
        + 'values="' + ';'.join(str(val) for _, val in points) + '"/>'
    )


def panel(d, mobile=False):
    W, H = (304, 275) if mobile else (840, 400)
    x = 14 if mobile else 30
    frame = d['scenes']
    n = len(frame)
    layout = 'mobile' if mobile else 'desktop'
    body = [
        f'<svg class="{layout}" width="100%" height="100%" viewBox="0 0 {W} {H}" preserveAspectRatio="none">',
        rect(0.5, 0.5, W - 1, H - 1, 'bg', 8),
        rect(1, 1, W - 2, 32 if mobile else 45, 'bar', 8),
        rule(1, 33 if mobile else 46, W - 1, 33 if mobile else 46),
    ]
    hh = 15 if mobile else 23
    pw, ph = (18, 10) if mobile else (22, 12)
    py = hh - ph // 2 + 1
    body += [
        f'<rect x="{x}" y="{py}" width="{pw}" height="{ph}" rx="{ph/2}" fill="none" stroke="var(--live)" stroke-width="1.6"/>',
        f'<path d="M{x + pw/2 - 1} {py}v{ph}" stroke="var(--live)" stroke-width="1.4"/>',
        f'<circle cx="{x + pw*0.73:.1f}" cy="{py + ph/2:.1f}" r="{1.6 if mobile else 2.1}" fill="var(--live)"/>',
        text(x + (24 if mobile else 30), hh + 4, 'capsule', 'brand small' if mobile else 'brand'),
        text(W - x, hh + 4, 'TERMINAL REPLAY', 'right label sm' if mobile else 'right label'),
    ]
    for i, s in enumerate(frame):
        start, end = i * 30 / n, (i + 1) * 30 / n
        states = ([(0, 0), (start, 1)] if i else [(0, 1)]) + ([(end, 0), (30, 0)] if i < n - 1 else [(30, 1)])
        parts = [f'<g class="scene motion phase-{i}" opacity="{1 if i == 0 else 0}">', animate(states)]
        width = 36 if mobile else 81
        ty = 55 if mobile else 78
        parts += [
            text(x, ty, s['tag'], 'eyebrow sm' if mobile else 'eyebrow'),
            text(W - x, ty, f'{i+1:02} / {n:02}', 'right label sm' if mobile else 'right label'),
        ]
        titlelines = wrap(s['title'], 26 if mobile else 54)
        for j, line in enumerate(titlelines):
            parts += [text(x, ty + (21 if mobile else 37) + (22 if mobile else 38) * j, line, 'title smtitle' if mobile else 'title')]
        y = ty + (21 if mobile else 37) + (len(titlelines) - 1) * (22 if mobile else 38)
        y += 18 if mobile else 29
        parts += [text(x, y, s['actor'].upper(), 'label sm' if mobile else 'label')]
        lineh = 15 if mobile else 23
        y += 18 if mobile else 30

        def ink(rows, delay):
            tick = round(delay * 10)
            if tick == 0 or (d.get('immediateFrame') and i == 0):
                return ''.join(rows)
            return '<g class="ink" opacity="0">' + animate([(0, 0), (start + delay, 1), (30, 1)]) + ''.join(rows) + '</g>'

        row = 0
        for cmd in s['commands']:
            prefix = '› ' if 'slash' in s['actor'].lower() else '$ '
            for j, line in enumerate(wrap(cmd, width - 2)):
                parts += [ink([
                    text(x, y, prefix if j == 0 else '  ', 'prompt tsm' if mobile else 'prompt terminal'),
                    text(x + (16 if mobile else 23), y, line, 'terminal tsm' if mobile else 'terminal'),
                ], 0 if row == 0 else 0.1 + row * 0.2)]
                y += lineh
                row += 1
        if s['commands'] and s['output']:
            y += 3 if mobile else 7
        outrow = 0
        for line in (s['compact'] if mobile else s['output']):
            for seg in wrap(line, width):
                ok = line.lstrip().startswith(('+', '4 pass', '"passed": true', 'resume: /cap', 'review.capsule'))
                color = 'oktext' if ok else 'out'
                parts += [ink([text(x, y, seg, color + (' tsm' if mobile else ' terminal'))], 1 + outrow * 0.3)]
                y += lineh
                outrow += 1
        separator = H - (49 if mobile else 78)
        if y - lineh > separator - 5:
            raise ValueError((d['name'], s['title'], layout, 'row overflow', y - lineh, separator))
        parts += [
            rule(x, separator, W - x, separator),
            ink([
                text(x, separator + (20 if mobile else 33), s['metric'], 'metric mmetric' if mobile else 'metric'),
                text(x if mobile else W - x, separator + (36 if mobile else 32), s['detail'], 'detail sm' if mobile else 'detail right'),
            ], 2.5),
        ]
        gap = 3 if mobile else 4
        barW = (W - 2 * x - gap * (n - 1)) / n
        for j in range(n):
            color = 'unlit' if j > i else 'lit'
            if j == i and '→' in s['tag']:
                color = 'rewrite'
            if j == i and ('BASE' in s['tag'] or 'DELTA' in s['tag'] or 'WARM' in s['tag'] or s['tag'] == 'DISTILL'):
                color = 'storage'
            parts += [rect(round(x + j * (barW + gap), 2), H - (6 if mobile else 11), round(barW, 2), 2, color)]
        body += parts + ['</g>']
        if i == n - 1:
            still = re.sub(r'<animate [^>]+/>', '', ''.join(parts[1:])).replace('<g class="ink" opacity="0">', '<g>')
            body += ['<g class="still">', still, '</g>']
    return ''.join(body) + '</svg>'


def svg(d, compact=False):
    theme = '''
:root{width:100%;height:100%;color-scheme:dark light;--bg:#0A0C10;--bar:#11151C;--rule:#21262D;--title:#F0F6FC;--copy:#ACB5BF;--soft:#9DA7B2;--live:#2DD4BF;--mark:#10B981}
@media(prefers-color-scheme:light){:root{--bg:#F8FAFC;--bar:#EEF2F6;--rule:#CAD1D9;--title:#11151C;--copy:#283442;--soft:#404B55;--live:#065B49;--mark:#08715A}}
text{font-family:"JetBrains Mono",SFMono-Regular,Menlo,monospace;fill:var(--title)}
.bg{fill:var(--bg);stroke:var(--rule);stroke-width:1}.bar{fill:var(--bar)}.rule,.primary-stroke{fill:none;stroke:var(--rule);stroke-width:1}.primary-stroke{stroke:var(--live);stroke-width:1.8}
.right{text-anchor:end}.brand{font-size:17px;font-weight:700;letter-spacing:-.5px}.brand.small{font-size:14px}
.eyebrow,.label{font-size:13px;font-weight:600;letter-spacing:.8px;fill:var(--soft)}.eyebrow,.prompt,.oktext,.metric{fill:var(--live)}
.sm{font-size:10px;letter-spacing:.2px}.title,.metric{font-family:Inter,-apple-system,BlinkMacSystemFont,sans-serif;font-weight:650}
.title{font-size:32px;letter-spacing:-.8px}.smtitle{font-size:19px;letter-spacing:-.45px}.terminal,.out{font-size:16px}.tsm{font-size:12px}
.out,.detail{fill:var(--copy)}.metric{font-size:24px}.mmetric{font-size:17px}.detail{font-size:13px}.detail.sm{font-size:10px;letter-spacing:0}
.lit{fill:var(--mark)}.unlit{fill:var(--rule)}.rewrite{fill:#F59E0B}.storage{fill:#3B82F6}.still,.mobile{display:none}
@media(max-width:519px){.desktop{display:none}.mobile{display:inline}}
'''
    reduced = '@media(prefers-reduced-motion:reduce){.motion{display:none}.still{display:inline}}'
    size = 'width="304" height="275"' if compact else 'width="840" height="400"'
    if compact:
        theme += '.desktop{display:none}.mobile{display:inline}'
    return f'''<svg xmlns="http://www.w3.org/2000/svg" {size} role="img" aria-labelledby="t d"><title id="t">{esc(d['name'])}</title><desc id="d">{esc(d['caption'])}</desc>
<style>{theme}{reduced}</style>
{panel(d) if not compact else ''}
{panel(d, True)}
</svg>
'''


def transcript(data):
    s = [
        '# Terminal recordings',
        '',
        'The 30-second loops use native tool calls and selected CLI JSON fields. Playback time is compressed. Wall times are rounded process measurements, including CLI startup. Byte counters measure CAS object bodies. Each transcript links to its raw-output SHA-256 identifiers in the portable receipts. [Capsule launch recordings](capsule-recordings.json) · [Original recordings](recordings.json) · [Quota and warm-path recordings](sprint-recordings.json)',
    ]
    for d in data:
        s += ['', f"## {d['name']}", '', d['caption'], '']
        for scene in d['scenes']:
            s += ['', f"**{scene['title']}**", '']
            if scene['commands']:
                s += ['```' + ('text' if 'slash' in scene['actor'].lower() else 'sh'), *scene['commands'], '```', '']
            if scene['output']:
                s += ['```text', *scene['output'], '```', '']
            s += [scene['metric'] + ' · ' + scene['detail'] + '.']
    s += [
        '',
        '## Reproduce the artwork',
        '',
        'From a repository checkout, run `python3 scripts/demos/render.py`. The renderer reads the recording manifests and regenerates the SVGs and both transcripts. It uses no external fonts, packages, network, or model. The [capture sources](../../../scripts/demos/) define the scripted native tools, inputs, and assertions.',
    ]
    return '\n'.join(s) + '\n'


def html_transcript(data):
    style = """
:root{color-scheme:dark light;--bg:#0A0C10;--fg:#F0F6FC;--panel:#11151C;--rule:#21262D;--muted:#ACB5BF;--accent:#2DD4BF}
@media(prefers-color-scheme:light){:root{--bg:#F8FAFC;--fg:#11151C;--panel:#EEF2F6;--rule:#CAD1D9;--muted:#404B55;--accent:#065B49}}
*{box-sizing:border-box}body{max-width:800px;margin:0 auto;padding:36px 20px 80px;font:16px/1.55 Inter,-apple-system,BlinkMacSystemFont,sans-serif;background:var(--bg);color:var(--fg)}
a{color:var(--accent)}h1,h2,h3{line-height:1.18}h1{font-size:clamp(2.1rem,7vw,3.5rem);margin:.5em 0}h2{margin:2em 0 .5em;font-size:1.8rem}h3{font-size:1.13rem;margin:1.6em 0 .6em}p{color:var(--muted)}pre{background:var(--panel);border:1px solid var(--rule);padding:13px 16px;white-space:pre-wrap;overflow-wrap:anywhere;margin:0}code{font:14px/1.5 'JetBrains Mono',SFMono-Regular,Menlo,monospace}nav{display:flex;flex-wrap:wrap;gap:1em}a:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
"""
    out = [
        '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Terminal transcripts · Capsule</title><style>' + style + '</style><main>',
        '<a href="../../product/">Capsule</a><h1>Terminal transcripts</h1><p>Recorded commands, selected native tool results and CLI JSON fields. Loop timings are edited for playback. Process wall times include CLI startup.</p>',
        '<nav aria-label="Recordings">' + ''.join(f'<a href="#{esc(d["anchor"])}">{esc(d["name"])}</a>' for d in data) + '</nav>',
    ]
    for d in data:
        out += ['<section id="' + esc(d['anchor']) + '"><h2>' + esc(d['name']) + '</h2><p>' + esc(d['caption']) + '</p>']
        for s in d['scenes']:
            lines = s['commands'] + s['output']
            out += [
                '<h3>' + esc(s['title']) + '</h3>',
                '<pre><code>' + esc('\n'.join(lines)) + '</code></pre>' if lines else '',
                '<p>' + esc(s['metric'] + ' · ' + s['detail']) + '</p>',
            ]
        out += ['</section>']
    return '\n'.join(out + ['<p><a href="capsule-recordings.json">Capsule launch receipts</a> · <a href="recordings.json">Original receipts</a> · <a href="sprint-recordings.json">Quota and warm-path receipts</a></p></main></html>']) + '\n'


if __name__ == '__main__':
    legacy = json.loads((ASSETS / 'recordings.json').read_text()) + json.loads((ASSETS / 'sprint-recordings.json').read_text())
    capsule_file = ASSETS / 'capsule-recordings.json'
    capsule = json.loads(capsule_file.read_text()) if capsule_file.exists() else []
    for demo in legacy + capsule:
        image = svg(demo)
        assert len(image.encode()) < 300_000
        (ASSETS / demo['file']).write_text(image)
        (ASSETS / demo['file'].replace('.svg', '-compact.svg')).write_text(svg(demo, True))
    seen = set()
    ordered = []
    for demo in capsule + legacy:
        if demo['file'] not in seen:
            seen.add(demo['file'])
            ordered.append(demo)
    (ASSETS / 'README.md').write_text(transcript(ordered))
    (ASSETS / 'transcript.html').write_text(html_transcript(ordered))
