"""bin/image: the image kept before a build, the rollback and the pin, against a stand-in docker. python3 bin/image_test.py"""
import os
import stat
import subprocess
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
IMAGE = os.path.join(HERE, 'image')
# a docker that remembers its tags in $FAKE/tags (name sha) and logs every call to $FAKE/calls
STUB = r'''#!/usr/bin/env bash
echo "$*" >> "$FAKE/calls"
tags() { cat "$FAKE/tags" 2>/dev/null || true; }
case "$1 $2" in
  "image inspect") grep -q "^$3 " "$FAKE/tags" 2>/dev/null ;;
  "compose ps") [[ -f "$FAKE/container" ]] && echo c1 || true ;;
  "inspect -f") cat "$FAKE/container" ;;
  "compose up") touch "$FAKE/up" ;;
  tag*) sha=$(grep "^$2 " "$FAKE/tags" | cut -d' ' -f2); [[ -n $sha ]] || sha=$2
        { grep -v "^$3 " "$FAKE/tags" 2>/dev/null || true; echo "$3 $sha"; } > "$FAKE/tags.new"; mv "$FAKE/tags.new" "$FAKE/tags" ;;
esac
'''


class Image(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.TemporaryDirectory()
        self.fake, self.state = os.path.join(self.d.name, 'fake'), os.path.join(self.d.name, 'state')
        os.makedirs(self.fake)
        self.docker = os.path.join(self.d.name, 'docker')
        with open(self.docker, 'w') as f:
            f.write(STUB)
        os.chmod(self.docker, os.stat(self.docker).st_mode | stat.S_IEXEC)
        self.tags({})

    def tearDown(self):
        self.d.cleanup()

    def tags(self, t):
        with open(os.path.join(self.fake, 'tags'), 'w') as f:
            f.write(''.join(f'{k} {v}\n' for k, v in t.items()))

    def running(self, sha):
        with open(os.path.join(self.fake, 'container'), 'w') as f:
            f.write(sha)

    def got(self):
        out = {}
        with open(os.path.join(self.fake, 'tags')) as f:
            for l in f.read().split('\n'):
                if l:
                    k, v = l.split(' ')
                    out[k] = v
        return out

    def run_image(self, *a, name='m1'):
        env = {**os.environ, 'DOCKER': self.docker, 'FAKE': self.fake, 'STATE': self.state, 'NAME': name}
        return subprocess.run([IMAGE, *a], env=env, capture_output=True, text=True)

    def test_keep_tags_what_runs_not_what_was_just_built(self):
        self.running('sha-old')
        self.tags({'concierge:local': 'sha-new-unswapped'})  # a build that waits for a quiet moment replaced local
        self.assertEqual(self.run_image('keep').returncode, 0)
        self.assertEqual(self.got()['concierge:previous'], 'sha-old')

    def test_keep_without_a_container_changes_nothing(self):
        self.tags({'concierge:previous': 'sha-prev', 'concierge:local': 'sha-new'})
        self.assertEqual(self.run_image('keep').returncode, 0)
        self.assertEqual(self.got()['concierge:previous'], 'sha-prev')

    def test_rollback_swaps_the_images_pins_and_recreates_without_building(self):
        self.tags({'concierge:previous': 'sha-old', 'concierge:local': 'sha-bad'})
        r = self.run_image('rollback')
        self.assertEqual(r.returncode, 0, r.stderr)
        t = self.got()
        self.assertEqual((t['concierge:local'], t['concierge:rolled-back']), ('sha-old', 'sha-bad'))
        self.assertEqual(t['concierge:previous'], 'sha-old')
        self.assertEqual(self.run_image('pinned').returncode, 0)
        calls = open(os.path.join(self.fake, 'calls')).read()
        self.assertIn('compose up -d --no-build', calls)
        self.assertNotIn('compose build', calls)

    def test_rollback_without_a_previous_image_does_nothing(self):
        self.tags({'concierge:local': 'sha-bad'})
        r = self.run_image('rollback')
        self.assertNotEqual(r.returncode, 0)
        self.assertEqual(self.run_image('pinned').returncode, 1)  # not pinned
        self.assertEqual(self.got(), {'concierge:local': 'sha-bad'})

    def test_the_pin_is_per_machine_and_resume_lifts_it(self):
        self.run_image('pin')
        self.assertEqual(self.run_image('pinned').returncode, 0)
        self.assertEqual(self.run_image('pinned', name='other').returncode, 1)
        self.run_image('resume')
        self.assertEqual(self.run_image('pinned').returncode, 1)


if __name__ == '__main__':
    unittest.main()
