"""Offline controls for advisory comparison, independent of the private client."""
import runpy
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


if __name__ == '__main__':
    unittest.main()
