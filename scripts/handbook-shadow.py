"""Run the private, pinned comparison in disposable Linux scratch space."""
import contextlib
import hashlib
import json
import os
from pathlib import Path
import runpy
import shutil
import statistics
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
PINS = ROOT / 'tests/handbook-shadow/inputs.sha256'
SHELL = '698e182d4e1144476a76e1453057a7cd8b4a5532270ff8813942df620b02a802'
REFERENCE = '0ab9d0a4afb2f5020a2686c06d427da7c27f70aebedcee658410ae61c7eb9c05'
LOCK = '6424d20f9bf0a2e5f4517692ac0b751be3d98256fba96afd1adbb4ff2fa50f61'


def digest(path):
    with path.open('rb') as source:
        return hashlib.file_digest(source, 'sha256').hexdigest()


def verify(path, expected):
    if digest(path) != expected:
        raise ValueError(f'Unexpected digest for {path.name}')


def fingerprint(dist):
    files = {p.relative_to(dist).as_posix(): digest(p)
             for p in sorted(dist.rglob('*')) if p.is_file()}
    return hashlib.sha256(json.dumps(files).encode()).hexdigest()


def summarise(records, tree, revision):
    if len(records) != 17:
        raise ValueError('Incomplete comparison')
    pin, *rows = records
    if pin['tree'] != tree or pin['commit'] != revision or pin['routes'] != 11:
        raise ValueError('Handbook inputs differ')
    arms = ['blood', 'existing']
    if [r['arm'] for r in rows] != (arms + arms[::-1]) * 3 + arms * 2:
        raise ValueError('Unpaired comparison')
    if any(type(r.get('ns')) is not int or r['ns'] <= 0 for r in rows[:12]):
        raise ValueError('Missing time')
    if [r.get('reject') for r in rows[12:]] != [
            'heading mismatch', 'Broken', 'unexpected event', 'd3-control']:
        raise ValueError('Wrong mutation outcome')
    return {arm: round(statistics.median(
        r['ns'] for r in rows[:12] if r['arm'] == arm) / 1e6, 3) for arm in arms}


def compare(work):
    checkout = Path(os.environ['BLOOD_CDP_CHECKOUT']).resolve(strict=True)
    archive = Path(os.environ['BLOOD_CDP_SHELL']).resolve(strict=True)
    dist = ROOT / 'target/handbook/dist'
    if dist.resolve() != dist:
        raise ValueError('Expected a local handbook directory')
    with contextlib.redirect_stdout(sys.stderr):
        runpy.run_path(str(ROOT / 'scripts/build-handbook.py'))['verify_distribution'](dist)
    tree = fingerprint(dist)
    revision = subprocess.check_output(
        ['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
    # Stage copies first. Never execute a script or import a module from the checkout.
    shutil.copytree(dist, work / 'target/handbook/dist')
    for line in PINS.read_text().splitlines():
        expected, name = line.split('  ')
        if not name.startswith('lab/') or '..' in Path(name).parts:
            raise ValueError('Invalid input path')
        path = work / name
        path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(checkout / name, path)
        verify(path, expected)
    verify(ROOT / 'tests/package-lock.json', LOCK)
    shutil.copytree(ROOT / 'tests/node_modules/playwright-core',
                    work / 'tests/node_modules/playwright-core')
    test = work / 'tests/handbook-browser.mjs'
    shutil.copyfile(ROOT / 'tests/handbook-browser.mjs', test)
    verify(test, REFERENCE)
    shutil.copyfile(archive, work / 'shell.zip')
    verify(work / 'shell.zip', SHELL)
    env = dict(PATH=os.environ['PATH'], HOME=str(work), TMPDIR=str(work), BLOOD_OFFLINE='1')
    for name in ('BLOOD_CC', 'LD_LIBRARY_PATH'):
        if name in os.environ:
            env[name] = os.environ[name]
    subprocess.run(['unzip', '-q', 'shell.zip'], cwd=work, env=env, check=True)
    (work / 'chrome-headless-shell-linux64').rename(work / 'shell')
    subprocess.run([sys.executable, '-IB', 'lab/d3/transport/build.py',
                    'lab/d2/host/launch.c', 'client', 'lab/d2/journey/journey.blood',
                    'lab/d3/edda-web/product.blood'], cwd=work, env=env,
                   stdout=sys.stderr, timeout=120, check=True)
    env['CHROME_BIN'] = str(work / 'shell/chrome-headless-shell')
    # The inner namespace drops root. No external interfaces or host credentials.
    runner = """
import fcntl, os, socket, struct, sys
from pathlib import Path
if [line.split(":")[0].strip() for line in Path("/proc/net/dev").read_text().splitlines()[2:]] != ['lo']:
    raise RuntimeError('Unexpected network interface')
with socket.socket() as s:
    fcntl.ioctl(s, 0x8914, struct.pack('16sH22x', b'lo', 73))
os.execvp('unshare', ['unshare','--map-user=1000','--map-group=1000',
                     sys.executable,'-IB','lab/d3/edda-web/shadow.py',sys.argv[1]])
"""
    outcome = subprocess.run(
        ['timeout', '-k', '4', '180', 'unshare', '-Urnpf', '--mount-proc',
         sys.executable, '-IB', '-c', runner, revision],
        cwd=work, env=env, check=True, stdout=subprocess.PIPE, text=True)
    records = list(map(json.loads, outcome.stdout.splitlines()))
    if fingerprint(dist) != tree or fingerprint(work / 'target/handbook/dist') != tree:
        raise ValueError('Handbook changed during comparison')
    return dict(status='pass', inputs=digest(PINS), median_ms=summarise(records, tree, revision),
                records=records)


if __name__ == '__main__':
    try:
        with tempfile.TemporaryDirectory() as tmp:
            result = compare(Path(tmp).resolve())
        print(json.dumps(result))
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as exc:
        print(f'Handbook comparison unavailable: {type(exc).__name__}', file=sys.stderr)
        print(json.dumps(dict(status='inconclusive')))
        sys.exit(1)
