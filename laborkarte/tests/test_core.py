import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from lk import demo
from lk.bus import Bus
from lk.claude import ClaudeWatcher, split_name
from lk import hosts
from lk.hosts import HostMonitor, build_extra
from lk.topology import Topology
from lk.util import clean, redact

TOPO = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "config", "topology.example.json")


class RedactTests(unittest.TestCase):
    def test_tokens(self):
        for raw in ["curl -H 'PRIVATE-TOKEN: glpat-abcdefghij1234567890' x", "password=hunter2 foo", "CF-Access-Client-Secret: abcdef0123456789abcdef0123456789abcdef",
                    "https://user:geheim@host.example/x", ("key-" + "0123456789abcdef" * 2), "--token abcdefg"]:
            out = redact(raw)
            for secret in ("glpat-abc", "hunter2", "abcdef0123", "geheim", "key-0123", "abcdefg"):
                self.assertNotIn(secret, out, raw)

    def test_plain_text_kept(self):
        for s in ("ls -la /srv/share", "docker ps -a", "ssh gpubox uptime", "sudo -u postgres psql", "git log --oneline"):
            self.assertEqual(redact(s), s)


    def test_more_forms(self):
        cases = ["curl -u admin:Wert-123abc https://host.example/", '{"password": "Wert-123abc"}', "echo 'Wert-123abc' | sudo -k -S true",
                 "sudo -S true <<< Wert-123abc", "sshpass -p Wert-123abc ssh host", "mysql -u root -pWert-123abc db",
                 "postgres://app:Wert-123abc@db.example/x", "DB_PASS=Wert-123abc ./run", "curl 'http://x/?key=Wert-123abc'",
                 "-H 'Authorization: Bearer Wert-123abc'", "Cookie: sid=Wert-123abc", "Kennwort: Wert-123abc",
                 "echo Wert-123abc | docker login --password-stdin"]
        for raw in cases:
            self.assertNotIn("Wert-123abc", redact(raw), raw)
        jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.abc123def456"
        self.assertNotIn("eyJzdWIi", redact("x " + jwt))

    def test_redact_before_shortening(self):
        raw = "x" * 20 + " glpat-abcdefghij1234567890"
        self.assertNotIn("glpat-abc", clean(raw, 34))


class TopologyTests(unittest.TestCase):
    def setUp(self):
        self.t = Topology(TOPO)

    def test_chain(self):
        self.assertEqual(self.t.hosts_in_command("ssh nas 'ssh gpubox uptime'"), ["nas", "gpu"])
        self.assertEqual(self.t.hosts_in_command("ls ~/repos"), [])
        self.assertEqual(self.t.hosts_in_command("cat > f <<'EOF'\nssh cloud-vm\nEOF"), [])   # Heredoc-Inhalt zaehlt nicht
        self.assertEqual(self.t.hosts_in_command("wake-host gpubox"), ["gpu"])                  # eigenes Befehlswort

    def test_route(self):
        r = self.t.route("nb", "vm")
        self.assertEqual((r[0], r[-1]), ("nb", "vm"))
        self.assertIn("router", r)
        self.assertIn("internet", r)

    def test_components_in_command(self):
        cmds = {"ssh cloud-vm 'docker logs ci-runner'": ["vm.runner"], "ssh cloud-vm 'borgmatic'": [], "ssh cloud-vm 'borg list'": ["vm.borg"]}
        for cmd, want in cmds.items():
            self.assertEqual(self.t.components_in_command(cmd, self.t.hosts_in_command(cmd)), want, cmd)

    def test_tool_targets(self):
        self.assertEqual(self.t.tool_nodes("WebFetch"), ["internet"])
        self.assertEqual(self.t.tool_nodes("Read"), [])

    def test_bundled_files_are_consistent(self):
        for name in ("topology.json", "topology.example.json"):
            t = Topology(os.path.join(os.path.dirname(TOPO), name))
            zones = {z["id"] for z in t.raw["zones"]}
            self.assertTrue(all(n["zone"] in zones for n in t.nodes.values()), name)
            self.assertTrue(all(e["a"] in t.nodes and e["b"] in t.nodes for e in t.edges), name)
            self.assertEqual(t.public()["home"], "nb")
            self.assertNotIn("probe", t.public()["nodes"][1])

    def test_example_has_the_names_the_plugin_expects(self):
        self.assertTrue({"nb", "vm", "anthropic"} <= set(self.t.nodes))
        comps = [c for n in self.t.nodes.values() for c in n.get("components", [])]
        self.assertTrue(any(c["id"].endswith(".borg") for c in comps))
        self.assertTrue({"Dienste", "Bauteile", "Sicherungen"} <= {c.get("sg") for c in comps})

    def test_rejects_bad_home_and_ids(self):
        node = {"id": "nb", "kind": "host", "label": "x", "zone": "z", "pos": [0, 0]}
        base = {"zones": [{"id": "z"}], "edges": [], "world": [1, 1], "nodes": [node]}

        def load(data):
            with tempfile.TemporaryDirectory() as d:
                path = os.path.join(d, "topology.json")
                with open(path, "w", encoding="utf-8") as f:
                    json.dump(data, f)
                return Topology(path)

        load(base)
        for bad in ({**base, "home": "x"}, {**base, "nodes": [{**node, "components": [{"id": "a b"}]}]},
                    {**base, "nodes": [{**node, "zone": "weg"}]}, {**base, "edges": [{"a": "nb", "b": "weg"}]}):
            self.assertRaises(ValueError, load, bad)


class HostParseTests(unittest.TestCase):
    def test_parse(self):
        topo = Topology(TOPO)
        hm = HostMonitor("gpu", topo.nodes["gpu"], mock.Mock(), {})
        out = "cpu  100 0 50 800 50 0 0 0 0 0\nMemTotal: 1024000 kB\nMemAvailable: 512000 kB\nLOAD 0.1 0.2 0.3\nUP 100\nNET 1000 2000\nGPU 7 1048576 2097152 40000\nCHK gpu.docker active\nDOCKER render|Up 3 hours\n"
        m, chk, docker, procs, timers = hm.parse(out)
        self.assertEqual(m["ram_used"], 500)
        self.assertEqual(m["gpu"], 7)
        self.assertEqual(chk["gpu.docker"], "active")
        self.assertIn("render", docker)
        hm.parse("cpu  200 0 100 900 50 0 0 0 0 0\nTIMER backup-borg active 100 90 success\n")
        m2, *_ = hm.parse("cpu  300 0 150 1000 50 0 0 0 0 0\n")
        self.assertIn("cpu", m2)

    def test_containers_switched_off_on_purpose_are_not_listed(self):
        node = {"aus_absicht": ["altdienst"]}
        docker = {"altdienst": "Exited (1) 13 days ago", "portal": "Exited (1) 2 minutes ago", "gitlab": "Up 3 days"}
        self.assertEqual([c["name"] for c in hosts.containers_shown(node, docker)], ["gitlab", "portal"])
        docker["altdienst"] = "Up 2 minutes"
        self.assertIn("altdienst", [c["name"] for c in hosts.containers_shown(node, docker)])

    def test_timer_and_docker_components(self):
        topo = Topology(TOPO)
        hm = HostMonitor("vm", topo.nodes["vm"], mock.Mock(), {})
        m, chk, docker, procs, timers = hm.parse("DOCKER git-server|Up 2 days (healthy)\nTIMER backup-borg active 100 90 success\nTIMER security-scan active 100 90 failed\n")
        states, info = hm.comp_states(chk, docker, timers, True)
        self.assertEqual(states["vm.git"], "up")
        self.assertEqual(states["vm.borg"], "up")
        self.assertEqual(states["vm.scan"], "down")
        self.assertEqual(states["vm.wiki"], "down")      # Container fehlt in der Liste
        self.assertEqual(info["vm.git"]["status"], "Up 2 days (healthy)")

    def test_extra_rejects_unsafe_names(self):
        for c in ({"id": "x", "check": {"type": "systemd", "name": "a; rm -rf /"}}, {"id": "x", "check": {"type": "systemd", "name": "a|reboot"}},
                  {"id": "x;reboot", "check": {"type": "systemd", "name": "a"}}, {"id": "x", "check": {"type": "timer", "name": "$(reboot)"}}):
            self.assertNotIn("reboot", build_extra([c]).replace("rm -rf /", "reboot"))

    @unittest.skipIf(sys.platform == "win32", "das Skript ist fuer bash auf Linux-Rechnern")
    def test_timer_script_runs(self):
        script = build_extra([{"id": "t", "check": {"type": "timer", "name": "gibt-es-nicht"}}])
        out = subprocess.run(["bash", "-s"], input=script, capture_output=True, text=True, timeout=20).stdout
        line = [x for x in out.splitlines() if x.startswith("TIMER ")]
        self.assertEqual(len(line), 1, out)
        self.assertEqual(len(line[0].split()), 6, line[0])


class ClaudeTests(unittest.TestCase):
    def test_session_and_agent(self):
        with tempfile.TemporaryDirectory() as d:
            proj = os.path.join(d, "proj")
            sub = os.path.join(proj, "abcd1234", "subagents")
            os.makedirs(sub)
            now = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())
            lines = [
                {"type": "ai-title", "aiTitle": "Testauftrag"},
                {"type": "user", "timestamp": now, "message": {"role": "user", "content": "Mach etwas token=SUPERGEHEIM123456"}},
                {"type": "assistant", "timestamp": now, "message": {"id": "m1", "model": "claude-x", "usage": {"output_tokens": 5}, "content": [
                    {"type": "tool_use", "id": "t1", "name": "Bash", "input": {"command": "ssh gpubox uptime", "description": "Laufzeit pruefen"}}]}},
                {"type": "user", "timestamp": now, "message": {"role": "user", "content": [{"type": "tool_result", "tool_use_id": "t1", "content": "up 3 days"}]}},
            ]
            with open(os.path.join(proj, "abcd1234.jsonl"), "w", encoding="utf-8") as f:
                f.write("\n".join(json.dumps(x) for x in lines) + "\n")
            with open(os.path.join(sub, "agent-xyz.jsonl"), "w") as f:
                f.write(json.dumps({"type": "user", "timestamp": now, "message": {"role": "user", "content": "Du heisst Otto"}}) + "\n")
            with open(os.path.join(sub, "agent-xyz.meta.json"), "w") as f:
                json.dump({"description": "Otto: Pruefung", "agentType": "general-purpose"}, f)
            w = ClaudeWatcher(Topology(TOPO), Bus(), {"claude_projects": d})
            w.discover()
            jobs = {j["id"]: j for j in w.summaries()}
            self.assertEqual(jobs["s:abcd1234"]["title"], "Testauftrag")
            self.assertEqual(jobs["s:abcd1234"]["targets"], ["gpu"])
            self.assertEqual(jobs["a:xyz"]["name"], "Otto")
            det = w.detail("s:abcd1234")
            blob = json.dumps(det)
            self.assertNotIn("SUPERGEHEIM", blob)
            tool = [e for e in det["events"] if e["kind"] == "tool"][0]
            self.assertEqual(tool["result"], "up 3 days")


class StoppedAgentTests(unittest.TestCase):
    def test_interrupt_is_not_a_new_task(self):
        with tempfile.TemporaryDirectory() as d:
            sub = os.path.join(d, "proj", "abcd1234", "subagents")
            os.makedirs(sub)
            now = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())
            def user(text):
                return json.dumps({"type": "user", "timestamp": now, "message": {"role": "user", "content": [{"type": "text", "text": text}]}}) + "\n"
            path = os.path.join(sub, "agent-xyz.jsonl")
            with open(path, "w") as f:
                f.write(user("Du heisst Otto") + user("[Request interrupted by user for tool use]"))
            with open(os.path.join(sub, "agent-xyz.meta.json"), "w") as f:
                json.dump({"description": "Otto: Pruefung"}, f)
            os.utime(os.path.join(sub, "agent-xyz.meta.json"), (time.time() - 60, time.time() - 60))
            w = ClaudeWatcher(Topology(TOPO), Bus(), {"claude_projects": d})
            w.discover()
            w.follow()
            job = w.jobs["a:xyz"]
            self.assertEqual((job.state(time.time()), job.doing), ("done", "wurde gestoppt"))
            with open(path, "a") as f:
                f.write(user("Mach bitte weiter"))
            w.follow()
            self.assertNotEqual(job.state(time.time()), "done")


class OriginTests(unittest.TestCase):
    """Wer hat wen losgeschickt, und wo arbeitet er."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        demo.demo_projects(self.tmp.name)
        self.w = ClaudeWatcher(Topology(TOPO), Bus(), {"claude_projects": self.tmp.name})
        self.w.discover()
        self.w.link_parents()

    def jobs(self):
        return {j["id"]: j for j in self.w.summaries()}

    def test_parent_and_mark(self):
        j = self.jobs()
        self.assertEqual((j["a:ada"]["parent"], j["a:ada"]["parent_name"], j["a:ada"]["mark"]), ("s:aaaa1111", "Claude", "A"))
        self.assertEqual((j["a:cleo"]["parent"], j["a:cleo"]["parent_name"], j["a:cleo"]["mark"]), ("a:ada", "Ada", "A"))
        self.assertEqual((j["a:finn"]["parent"], j["a:finn"]["parent_name"], j["a:finn"]["mark"]), ("a:paul", "Paul", "B"))
        self.assertEqual(j["a:mara"]["session_title"], "Vorschauvideo rendern")

    def test_places(self):
        j = self.jobs()
        self.assertEqual((j["a:cleo"]["targets"], j["a:cleo"]["comps"]), (["vm"], ["vm.git"]))
        self.assertEqual(j["a:paul"]["targets"], ["nas", "gpu"])
        self.assertEqual(j["a:emil"]["targets"], [])
        self.assertEqual(j["a:finn"]["state"], "wait")

    def test_marks_stay_when_session_vanishes(self):
        self.jobs()
        for k in [k for k, x in self.w.jobs.items() if x.sid == "aaaa1111"]:
            del self.w.jobs[k]
        self.assertEqual(self.jobs()["a:mara"]["mark"], "B")

    def test_quiet_session_stays_while_agents_work(self):
        s = self.w.jobs["s:aaaa1111"]
        s.last_ts = s.file_mtime = time.time() - 3600
        self.assertIn("s:aaaa1111", self.jobs())
        self.assertEqual(self.jobs()["a:ada"]["session_title"], "Neue Version veröffentlichen")

    def test_parent_gone_keeps_name(self):
        del self.w.jobs["a:ada"]
        self.assertEqual(self.jobs()["a:cleo"]["parent_name"], "Ada")

    def test_target_expires_after_local_work(self):
        job = self.w.jobs["a:ada"]
        later = time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(job.targets_ts + 400))
        self.w.handle(job, {"type": "assistant", "timestamp": later, "message": {"id": "m2", "content": [
            {"type": "tool_use", "id": "t2", "name": "Read", "input": {"file_path": "/x"}}]}}, True)
        self.assertEqual((job.targets, job.comps), ([], []))

    def test_names(self):
        self.assertEqual(split_name("Nora: Pruefung"), ("Nora", "Pruefung"))
        self.assertEqual(split_name("Lena (Teil 2): Film"), ("Lena", "Film"))
        self.assertEqual(split_name("Gina baut die Seite", "Gina")[0], "Gina")
        self.assertEqual(split_name("Research candidates"), (None, "Research candidates"))


class RecipientTest(unittest.TestCase):
    def test_raw_agent_ids_are_never_shown(self):
        from lk.claude import ClaudeWatcher, Job
        watch = ClaudeWatcher.__new__(ClaudeWatcher)
        job = Job("a:a0123456789abcdef", "agent", "s1", "")
        job.name = "Mara"
        watch.jobs = {job.id: job}
        self.assertEqual(watch.recipient("a0123456789abcdef"), "Mara")
        self.assertEqual(watch.recipient("afedcba9876543210"), "einem Helfer")
        self.assertEqual(watch.recipient("main"), "dem Auftraggeber")
        self.assertEqual(watch.recipient("Nora"), "Nora")


if __name__ == "__main__":
    unittest.main()
