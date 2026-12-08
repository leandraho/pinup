"""Bundle Pinup's screen files (src/*.dc.html) into one index.html.

Run:  python build.py
Then open index.html in a browser, or serve the folder:  python -m http.server 5173
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).parent
SRC = ROOT / 'src'
# StudyPage first: Main imports it
ORDER = ['StudyPage', 'Main']
ENTRY = 'Main'


def read_component(path: Path) -> dict:
    text = path.read_text(encoding='utf-8')
    tpl = re.search(r'<x-dc>(.*)</x-dc>', text, re.S)
    script = re.search(r'<script type="text/x-dc"([^>]*)>(.*?)</script>', text, re.S)
    if not tpl or not script:
        raise SystemExit(f'{path.name}: missing <x-dc> template or <script type="text/x-dc">')
    defaults = {}
    props = re.search(r"data-props='([^']*)'", script.group(1))
    if props:
        for key, spec in json.loads(props.group(1)).items():
            if not key.startswith('$') and isinstance(spec, dict) and 'default' in spec:
                defaults[key] = spec['default']
    return {'template': tpl.group(1), 'script': script.group(2), 'defaults': defaults}


def main() -> None:
    parts = []
    defs = []
    for name in ORDER:
        c = read_component(SRC / f'{name}.dc.html')
        parts.append(f'<template id="dc-{name}">{c["template"]}</template>')
        defs.append(
            f'<script>\nDC.define({json.dumps(name)}, {json.dumps("dc-" + name)}, function (DCLogic) {{\n'
            f'{c["script"]}\nreturn Component;\n}}, {json.dumps(c["defaults"])});\n</script>'
        )
    html = (
        '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
        '<title>Pinup</title>\n</head>\n<body>\n<div id="app"></div>\n'
        + '\n'.join(parts)
        + '\n<script src="dc-runtime.js"></script>\n'
        + '\n'.join(defs)
        + f'\n<script>DC.mount({json.dumps(ENTRY)}, document.getElementById("app"));</script>\n</body>\n</html>\n'
    )
    (ROOT / 'index.html').write_text(html, encoding='utf-8')
    print('wrote', ROOT / 'index.html')


if __name__ == '__main__':
    main()
