import io
import json
import tarfile
import tempfile
import unittest
from pathlib import Path

from verify import archive_version, baselines


class CandidateTests(unittest.TestCase):
    def test_tag_and_commit_must_match_the_download(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "candidate.tgz"
            data = json.dumps({"name": "agent-capsule", "version": "1.3.1", "gitHead": "a" * 40}).encode()
            with tarfile.open(path, "w:gz") as archive:
                info = tarfile.TarInfo("package/package.json")
                info.size = len(data)
                archive.addfile(info, io.BytesIO(data))
            self.assertEqual(archive_version(path, tag="v1.3.1", revision="a" * 40), "1.3.1")
            with self.assertRaisesRegex(RuntimeError, "tag"):
                archive_version(path, tag="v1.3.1-dev.1")
            with self.assertRaisesRegex(RuntimeError, "commit"):
                archive_version(path, revision="b" * 40)


class BaselineTests(unittest.TestCase):
    def test_stable_filters_prereleases_current_future_and_duplicates(self):
        versions = ["1.2.8", "1.2.10", "1.3.0", "1.3.1-dev.2", "1.3.1", "1.3.2", "1.3.0"]
        self.assertEqual(baselines("1.3.1", versions), ["1.3.0", "1.2.10", "1.2.8"])

    def test_preview_orders_iterations_numerically_and_fills_with_stable(self):
        versions = ["1.2.0-dev.2", "1.3.1-dev.10", "1.3.1-dev.11", "1.3.1", "1.3.0", "1.2.4"]
        self.assertEqual(baselines("1.3.1-dev.11", versions), ["1.3.1-dev.10", "1.2.0-dev.2", "1.3.0"])

    def test_three_older_previews_take_priority(self):
        versions = ["1.2.3-dev.1", "1.2.4-dev.1", "1.2.4-dev.2", "1.3.0-dev.1", "1.3.0"]
        self.assertEqual(baselines("1.3.1-dev.1", versions), ["1.3.0-dev.1", "1.2.4-dev.2", "1.2.4-dev.1"])

    def test_invalid_inputs_and_short_lists_fail(self):
        for versions in (None, {}, ["1.0.0", 2], ["1.0.0", "1.1.0", "1.2.0-rc.1"]):
            with self.assertRaises(ValueError):
                baselines("1.3.1", versions)
        with self.assertRaises(ValueError):
            baselines("1.3.1-dev.0", ["1.0.0", "1.1.0", "1.2.0"])
