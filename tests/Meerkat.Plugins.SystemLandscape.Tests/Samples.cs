namespace Meerkat.Plugins.SystemLandscape.Tests;

/// <summary>Answers in the shape of the Laborkarte, with invented machines. Nothing here belongs to anybody's lab.</summary>
internal static class Samples
{
    public const string Topology = """
        {
          "title": "Lab",
          "world": [1500, 900],
          "zones": [
            {"id": "claude", "label": "Sessions", "rect": [20, 40, 400, 820], "color": "#a78bfa"},
            {"id": "lan", "label": "Local network", "rect": [450, 40, 450, 820], "color": "#34d399"},
            {"id": "cloud", "label": "Cloud", "rect": [940, 40, 540, 820], "color": "#60a5fa"}
          ],
          "nodes": [
            {"id": "claude", "kind": "claude", "label": "Assistant", "zone": "claude", "pos": [200, 120], "color": "#a78bfa"},
            {"id": "router", "kind": "network", "label": "Router", "zone": "lan", "pos": [675, 120], "color": "#94a3b8",
             "links": [{"label": "Router page", "url": "http://router.example/"}]},
            {"id": "nb", "kind": "host", "label": "Workstation", "sub": "workstation", "role": "main machine", "zone": "lan", "pos": [560, 330], "color": "#4c8dff"},
            {"id": "srv1", "kind": "host", "label": "Server one", "zone": "lan", "pos": [790, 330], "color": "#a855f7"},
            {"id": "srv2", "kind": "host", "label": "Server two", "zone": "lan", "pos": [560, 560], "color": "#14b8a6"},
            {"id": "nas", "kind": "device", "label": "NAS", "zone": "lan", "pos": [790, 560], "color": "#b7791f"},
            {"id": "internet", "kind": "network", "label": "Internet", "zone": "cloud", "small": true, "pos": [1000, 120], "color": "#cbd5e1"},
            {"id": "vm", "kind": "host", "label": "Cloud VM", "zone": "cloud", "pos": [1300, 330], "color": "#be123c",
             "links": [{"label": "Control panel", "url": "https://panel.example/"}, {"label": "Bad", "url": "javascript:alert(1)"},
                       {"label": "Secret", "url": "https://user:pass@panel.example/"}, {"label": "File", "url": "file:///etc/passwd"}]}
          ],
          "edges": [
            {"a": "nb", "b": "router", "type": "link", "bus": 620},
            {"a": "srv1", "b": "router", "type": "link", "bus": 620},
            {"a": "srv2", "b": "router", "type": "link", "bus": 620},
            {"a": "nas", "b": "router", "type": "link", "bus": 620},
            {"a": "router", "b": "internet", "type": "link", "label": "Uplink"},
            {"a": "internet", "b": "vm", "type": "link", "bus": 1150},
            {"a": "srv1", "b": "srv2", "type": "service", "label": "wake"}
          ]
        }
        """;

    public const string Summary = """
        {
          "t": 1796575085.2,
          "version": "1.0.0",
          "hosts_online": 4,
          "hosts_total": 5,
          "jobs": {"run": 3, "wait": 1, "done": 1, "sessions": 2, "agents": 3},
          "alerts": [],
          "nodes": [
            {"id": "claude", "label": "Assistant", "kind": "claude", "zone": "claude", "pos": [200, 120], "color": "#a78bfa", "state": "on", "msg": "2 sessions", "cpu": null, "ram_used": null, "ram_total": null, "gpu": null},
            {"id": "router", "label": "Router", "kind": "network", "zone": "lan", "pos": [675, 120], "color": "#94a3b8", "state": "on", "msg": "ping 1.0 ms", "cpu": null, "ram_used": null, "ram_total": null, "gpu": null},
            {"id": "nb", "label": "Workstation", "kind": "host", "zone": "lan", "pos": [560, 330], "color": "#4c8dff", "state": "on", "msg": "", "cpu": 8.1, "ram_used": 7995, "ram_total": 15762, "gpu": null},
            {"id": "srv1", "label": "Server one", "kind": "host", "zone": "lan", "pos": [790, 330], "color": "#a855f7", "state": "warn", "msg": "disk almost full", "cpu": 95.5, "ram_used": 7616, "ram_total": 30663, "gpu": 42},
            {"id": "srv2", "label": "Server two", "kind": "host", "zone": "lan", "pos": [560, 560], "color": "#14b8a6", "state": "off", "msg": "no answer to ping", "cpu": null, "ram_used": null, "ram_total": null, "gpu": null},
            {"id": "nas", "label": "NAS", "kind": "device", "zone": "lan", "pos": [790, 560], "color": "#b7791f", "state": "down", "msg": "no answer to ping", "cpu": null, "ram_used": null, "ram_total": null, "gpu": null},
            {"id": "internet", "label": "Internet", "kind": "network", "zone": "cloud", "pos": [1000, 120], "color": "#cbd5e1", "state": "on", "msg": "ping 19 ms", "cpu": null, "ram_used": null, "ram_total": null, "gpu": null},
            {"id": "vm", "label": "Cloud VM", "kind": "host", "zone": "cloud", "pos": [1300, 330], "color": "#be123c", "state": "on", "msg": "", "cpu": 16.1, "ram_used": 9933, "ram_total": 15991, "gpu": null}
          ],
          "active": [
            {"id": "s:11111111-aaaa", "name": "Assistant", "label": "Write the report", "kind": "session", "state": "run", "targets": ["srv1"], "current": "reading files", "age": 7},
            {"id": "a:agent1", "name": "Anna", "label": "Anna", "kind": "agent", "state": "run", "targets": ["srv1", "vm"], "current": "ssh server-one 'make test'", "age": 22},
            {"id": "a:agent2", "name": "Ben", "label": "Ben", "kind": "agent", "state": "wait", "targets": ["nas"], "current": "waiting for an answer", "age": 90},
            {"id": "a:agent3", "name": "Cleo", "label": "Cleo", "kind": "agent", "state": "done", "targets": ["srv2"], "current": "done", "age": 109},
            {"id": "a:agent4", "name": "Dora", "label": "Dora", "kind": "agent", "state": "run", "targets": ["nb"], "current": "", "age": 3}
          ]
        }
        """;

    public static string SummaryWithAlerts(string alerts) => Summary.Replace("\"alerts\": []", "\"alerts\": " + alerts, StringComparison.Ordinal);
}
