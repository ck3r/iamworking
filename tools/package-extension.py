"""Package the browser extension as a zip for a GitHub release (load it unpacked).

Usage:
  python tools/package-extension.py            # writes dist/status-light-extension-v<version>.zip

Checks before packaging:
  - extension/core.js matches docs/core.js (run `node tools/sync-core.mjs` if not)
  - manifest.json parses, has a plain x.y.z version, and every file it names exists
  - only the extension's own file types go in; test or hidden files are left out

The zip holds one folder, status-light-extension/, so unzipping gives a folder that
can be picked straight from "Load unpacked". The same commit always gives the same zip.
"""
import hashlib, json, os, re, sys, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EXT = os.path.join(ROOT, 'extension')
DIST = os.path.join(ROOT, 'dist')
FOLDER = 'status-light-extension'
ALLOWED = {'.js', '.json', '.html', '.css', '.png'}
TEXT = {'.js', '.json', '.html', '.css'}
FIXED_TIME = (2020, 1, 1, 0, 0, 0)   # same bytes every build


def fail(msg):
    print('error: ' + msg, file=sys.stderr)
    sys.exit(1)


def read_text(path):
    with open(path, 'rb') as f:
        return f.read().decode('utf-8').replace('\r\n', '\n')


def main():
    if read_text(os.path.join(EXT, 'core.js')) != read_text(os.path.join(ROOT, 'docs', 'core.js')):
        fail('extension/core.js is out of date. Run: node tools/sync-core.mjs')

    try:
        manifest = json.loads(read_text(os.path.join(EXT, 'manifest.json')))
    except ValueError as e:
        fail(f'manifest.json does not parse: {e}')
    version = manifest.get('version', '')
    if not re.fullmatch(r'\d+\.\d+\.\d+', version):
        fail(f'manifest version should look like 1.2.3, got {version!r}')

    named = set(manifest.get('icons', {}).values())
    action = manifest.get('action', {})
    named |= set(action.get('default_icon', {}).values())
    named |= {action.get('default_popup'), manifest.get('background', {}).get('service_worker'),
              manifest.get('options_ui', {}).get('page')}
    for rel in sorted(n for n in named if n):
        if not os.path.isfile(os.path.join(EXT, rel)):
            fail(f'manifest.json names {rel}, which does not exist')

    files = []
    for dirpath, dirnames, filenames in os.walk(EXT):
        dirnames[:] = sorted(d for d in dirnames if not d.startswith(('.', '_')))
        for name in sorted(filenames):
            rel = os.path.relpath(os.path.join(dirpath, name), EXT).replace(os.sep, '/')
            ext = os.path.splitext(name)[1].lower()
            if name.startswith(('.', '_')) or ext not in ALLOWED:
                print(f'  skipped {rel}')
                continue
            files.append((rel, ext))

    os.makedirs(DIST, exist_ok=True)
    out = os.path.join(DIST, f'{FOLDER}-v{version}.zip')
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for rel, ext in files:
            path = os.path.join(EXT, rel)
            if ext in TEXT:
                data = read_text(path).encode('utf-8')
            else:
                with open(path, 'rb') as f:
                    data = f.read()
            info = zipfile.ZipInfo(f'{FOLDER}/{rel}', FIXED_TIME)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            z.writestr(info, data)

    with open(out, 'rb') as f:
        digest = hashlib.sha256(f.read()).hexdigest()
    print(f'wrote {os.path.relpath(out, ROOT)} ({len(files)} files, {os.path.getsize(out):,} bytes)')
    print(f'sha256 {digest}')
    gh = os.environ.get('GITHUB_OUTPUT')
    if gh:
        with open(gh, 'a') as f:
            f.write(f'zip={os.path.relpath(out, ROOT)}\nversion={version}\nsha256={digest}\n')


if __name__ == '__main__':
    main()
