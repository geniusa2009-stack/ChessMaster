"""Checks source.py against a local web server and a stand-in for GitHub: python3 corpus-builder/test_source.py"""
import hashlib, http.server, json, os, random, stat, subprocess, sys, tempfile, threading
HERE = os.path.dirname(os.path.abspath(__file__)); DATA = random.Random(1).randbytes(1050); state = {"etag": '"a"', "cut": 0, "ranges": []}
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        a, b = map(int, self.headers["Range"][6:].split("-")); state["ranges"].append(a); part = DATA[a:b + 1]; self.send_response(206); self.send_header("ETag", state["etag"]); self.send_header("Content-Range", f"bytes {a}-{b}/{len(DATA)}"); self.send_header("Content-Length", str(len(part))); self.end_headers()
        if state["cut"]: state["cut"] -= 1; part = part[:40]; self.close_connection = True
        self.wfile.write(part)
GH = '''#!/usr/bin/env python3
import json, os, shutil, sys
a, d = sys.argv[1:], os.environ["FAKE"]; rels = [x for x in os.listdir(d)]
if a[0] == "api" and "-X" in a: shutil.rmtree(os.path.join(d, a[3].split("/")[-1]))
elif a[0] == "api" and "/assets" in a[1]: r = os.path.join(d, a[1].split("/")[-2]); print(json.dumps([{"name": n, "size": os.path.getsize(os.path.join(r, n)), "state": "uploaded"} for n in os.listdir(r)]))
elif a[0] == "api": print(json.dumps([{"tag_name": n, "id": n, "draft": n.startswith("source-")} for n in rels]))
elif a[1] == "create": os.mkdir(os.path.join(d, a[2]))
elif a[1] == "upload":
    left = os.path.join(d, "..", "left"); n = int(open(left).read()) if os.path.exists(left) else 99
    if n == 0: os.kill(os.getppid(), 9); sys.exit(1)
    open(left, "w").write(str(n - 1)); shutil.copy(a[3], os.path.join(d, a[2]))
elif a[1] == "download": shutil.copy(os.path.join(d, a[2], a[a.index("-p") + 1]), a[a.index("-D") + 1])
'''
with tempfile.TemporaryDirectory() as t:
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H); threading.Thread(target=s.serve_forever, daemon=True).start(); url = f"http://127.0.0.1:{s.server_port}/f"
    os.makedirs(t + "/bin"); os.makedirs(t + "/rel/corpus-site-keep"); open(t + "/bin/gh", "w").write(GH); os.chmod(t + "/bin/gh", 0o755)
    env = {**os.environ, "PATH": t + "/bin:" + os.environ["PATH"], "FAKE": t + "/rel", "PIECE": "100", "GITHUB_REPOSITORY": "o/r", "GITHUB_OUTPUT": t + "/out", "RUNNER_TEMP": t}
    run = lambda *a: subprocess.run([sys.executable, "-I", HERE + "/source.py", *a], env=env, capture_output=True); fetch = lambda m="9": run("fetch", url, "1050", '"a"', "k", m); out = lambda: open(t + "/out").read().split()[-1]
    open(t + "/left", "w").write("4"); assert fetch().returncode == -9, "stopped by force"; assert len(os.listdir(t + "/rel/source-k")) == 4; assert run("cat", "k", "1050").returncode, "an incomplete file is never used"
    os.remove(t + "/left"); assert fetch("0").returncode == 0 and out() == "done=false", "no time left: says so"; state["ranges"].clear(); state["cut"] = 2; r = fetch(); assert r.returncode == 0 and out() == "done=true", r.stderr
    assert min(state["ranges"]) == 400 and 440 in state["ranges"], "saved pieces are not read again, a dropped connection continues at its byte"; state["ranges"].clear(); assert fetch().returncode == 0 and not state["ranges"]
    r = run("cat", "k", "1050"); assert r.stdout == DATA, r.stderr; open(t + "/rel/source-k/piece-003", "wb").write(b"x"); state["etag"] = '"b"'; assert fetch().returncode, "a changed source is refused"; state["etag"] = '"a"'; assert fetch().returncode == 0 and run("cat", "k", "1050").stdout == DATA, "a short piece is replaced"
    assert run("drop", "k").returncode == 0 and os.listdir(t + "/rel") == ["corpus-site-keep"], "only the temporary draft is deleted"; print("source.py: all checks passed")
