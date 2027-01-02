"""Offline controls for advisory comparison, independent of the private client."""
import os
import runpy
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

ROOT = Path(__file__).resolve().parents[2]
impl = runpy.run_path(str(ROOT / 'scripts/handbook-shadow.py'))


class Shadow(unittest.TestCase):
    def setUp(self):
        self.records = [dict(commit='abc', tree='tree', entries=71, routes=11)]
        for arm in ['blood', 'existing', 'existing', 'blood'] * 3:
            self.records.append(dict(arm=arm, ns=1_000_000 if arm == 'blood' else 2_000_000))
        for arm, reason in zip(['blood', 'existing'] * 2,
                               ['heading mismatch', 'Broken', 'unexpected event', 'd3-control']):
            self.records.append(dict(arm=arm, reject=reason))

    def result(self):
        return impl['summarise'](self.records, 'tree', 'abc')

    def test_complete(self):
        self.assertEqual(self.result(), {'blood': 1, 'existing': 2})

    def test_missing_arm_or_control(self):
        self.records.pop()
        with self.assertRaises(ValueError):
            self.result()

    def test_wrong_tree_or_revision(self):
        for field in ['tree', 'commit']:
            with self.subTest(field=field), self.assertRaises(ValueError):
                original = self.records[0][field]
                self.records[0][field] = 'stale'
                try:
                    self.result()
                finally:
                    self.records[0][field] = original

    def test_unpaired(self):
        self.records[2]['arm'] = 'blood'
        with self.assertRaises(ValueError):
            self.result()

    def test_bad_time(self):
        self.records[1]['ns'] = 0
        with self.assertRaises(ValueError):
            self.result()

    def test_unrelated_failure(self):
        self.records[-1]['reject'] = 'timeout'
        with self.assertRaises(ValueError):
            self.result()

    def test_changed_file(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / 'fixture'
            path.write_bytes(b'changed')
            with self.assertRaises(ValueError):
                impl['verify'](path, '0' * 64)



class Stage(unittest.TestCase):
    """Run the real wrapper against disposable stubs. Never push the snapshot."""

    def test_exit_and_snapshot(self):
        with TemporaryDirectory() as temp:
            root = Path(temp)
            env = dict(PATH=str(root) + os.pathsep + os.environ['PATH'],
                       HOME=temp, BLODBOK_BIN='true', GIT_AUTHOR_NAME='Fixture',
                       GIT_AUTHOR_EMAIL='fixture@example.invalid',
                       GIT_COMMITTER_NAME='Fixture', GIT_COMMITTER_EMAIL='fixture@example.invalid')

            def git(*args):
                return subprocess.check_output(['git', *args], env=env, cwd=root, text=True).strip()

            git('init', '-q')
            for command, body in [
                ('node', 'exit "$GATE"'),
                ('python3', '''case "$*" in
                *build-handbook.py) mkdir -p target/handbook/dist
                                    echo page >target/handbook/dist/index.html ;;
                *handbook-shadow.py) echo "${GIT_INDEX_FILE:-clean}" >>"$TRACE"
                                      exit 1 ;;
                esac'''),
            ]:
                path = root / command
                path.write_text('#!/bin/sh\n' + body + '\n')
                path.chmod(0o755)
            (root / '.gitignore').write_text('target/\ntrace\n')
            git('add', '.')
            git('commit', '-qm', 'fixture')
            trace = root / 'trace'
            env.update(TRACE=str(trace), GATE='0')

            def stage():
                return subprocess.run(['bash', ROOT / 'scripts/stage-handbook.sh'],
                                      cwd=root, env=env, capture_output=True, text=True)

            normal = stage()
            self.assertEqual(normal.returncode, 0, normal.stderr)
            self.assertFalse(trace.exists())
            env.update(BLOOD_CDP_CHECKOUT='unavailable', GATE='19')
            self.assertEqual(stage().returncode, 19)
            self.assertFalse(trace.exists())
            env['GATE'] = '0'
            result = stage()
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn('inconclusive', result.stderr)
            self.assertEqual(trace.read_text(), 'clean\n')
            baseline = normal.stdout.splitlines()[0].split()[-1]
            snapshot = result.stdout.splitlines()[0].split()[-1]
            self.assertEqual(git('rev-parse', baseline + '^{tree}'),
                             git('rev-parse', snapshot + '^{tree}'))


if __name__ == '__main__':
    unittest.main()
