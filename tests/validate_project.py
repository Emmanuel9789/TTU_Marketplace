"""Offline source checks; never connects to AWS."""
import ast
import subprocess
import sys
from pathlib import Path
from html.parser import HTMLParser
from urllib.parse import urlsplit, unquote

ROOT = Path(__file__).resolve().parents[1]
SKIP = {'.git', 'Video', 'reference-backend', 'node_modules', '.venv', 'venv', '__pycache__'}
errors = []
counts = dict(python=0, javascript=0, html=0)

class References(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.path = path
    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if not value or key not in ('src', 'href', 'poster'):
                continue
            url = urlsplit(value)
            if url.scheme or url.netloc or not url.path:
                continue
            target = (ROOT / unquote(url.path.lstrip('/')) if url.path.startswith('/')
                      else self.path.parent / unquote(url.path))
            if not target.exists():
                errors.append(f'{self.path.relative_to(ROOT)}:{self.getpos()[0]}: missing {value}')

for path in sorted(ROOT.rglob('*')):
    if not path.is_file() or SKIP.intersection(path.relative_to(ROOT).parts):
        continue
    try:
        if path.suffix == '.py':
            counts['python'] += 1
            ast.parse(path.read_text(encoding='utf-8-sig'), filename=str(path))
        elif path.suffix == '.js':
            counts['javascript'] += 1
            result = subprocess.run(['node', '--input-type=module', '--check'],
                                    input=path.read_text(encoding='utf-8'),
                                    text=True, encoding="utf-8", capture_output=True)
            if result.returncode:
                errors.append(f'{path.relative_to(ROOT)}: {result.stderr}')
        elif path.suffix == '.html':
            counts['html'] += 1
            References(path).feed(path.read_text(encoding='utf-8-sig'))
    except (OSError, SyntaxError, ValueError) as exc:
        errors.append(f'{path.relative_to(ROOT)}: {exc}')
for required in ('index.html', 'home.html', 'js', 'backend'):
    if not (ROOT / required).exists():
        errors.append(f'Missing required project path: {required}')
for kind, count in counts.items():
    print(f'{kind}: {count} files checked')
    if not count:
        errors.append(f'No {kind} files found')
for error in errors:
    print(error, file=sys.stderr)
print(f'{len(errors)} errors')
sys.exit(bool(errors))
