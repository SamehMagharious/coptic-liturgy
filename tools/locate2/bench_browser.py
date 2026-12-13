"""Speed / memory / parity benchmark of the in-browser acoustic models in headless Chromium (WASM, 1 thread).
Usage: npx vite build --config tools/locate2/bench/vite.config.ts
       (npx vite preview --config tools/locate2/bench/vite.config.ts &)
       python3 tools/locate2/bench_browser.py   # needs /tmp/clip_{ar,en}.bin and /tmp/ref_{ar,en}.bin (see LOCATE2.md)
"""
import json, subprocess, sys
from playwright.sync_api import sync_playwright

def rss_mb(pattern="chrom"):
    out = subprocess.run(["ps", "-eo", "rss,comm"], capture_output=True, text=True).stdout.splitlines()[1:]
    return sum(int(l.split()[0]) for l in out if pattern in l.lower()) / 1024

URL = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4180/"
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page()
    pg.on("console", lambda m: print("console:", m.text) if m.type == "error" else None)
    for name in ["ar", "en"]:
        for kind in ["clip", "ref"]:
            body = open(f"/tmp/{kind}_{name}.bin", "rb").read()
            pg.route(f"**/{kind}_{name}.bin", (lambda data: lambda route: route.fulfill(body=data))(body))
    pg.goto(URL, wait_until="networkidle")
    base = rss_mb()
    for mid, n in [(a.split(":")[0], a.split(":")[1]) for a in (sys.argv[2:] or ["en-small:en", "fc-ar:ar"])]:
        res = pg.evaluate(f"window.bench('{mid}', '/clip_{n}.bin', '/ref_{n}.bin')")
        res["rssMbWithModelLoaded"] = round(rss_mb() - base)
        pg.evaluate("window.benchDispose()")
        print(json.dumps(res, ensure_ascii=False))
    b.close()
