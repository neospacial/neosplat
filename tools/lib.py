"""Shared helpers: local server, test browser, output folder.
Set NEOSPLAT_GPU=1 to use the real GPU in Google Chrome. Without it, the tests use a slow software GPU."""
import functools, http.server, os, pathlib, threading
from contextlib import contextmanager
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / 'out'; OUT.mkdir(exist_ok=True)
GPU = os.environ.get('NEOSPLAT_GPU') == '1'

class _H(http.server.SimpleHTTPRequestHandler):
    def __init__(s, *a, **k): super().__init__(*a, directory=str(ROOT), **k)
    def log_message(s, *a): pass

@contextmanager
def browser(**ctx):
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), _H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{srv.server_port}'
    args = ['--enable-unsafe-webgpu', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']
    if not GPU: args += ['--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan', '--enable-unsafe-swiftshader', '--no-sandbox']
    with sync_playwright() as p:
        b = p.chromium.launch(channel='chrome' if GPU else 'chromium', headless=not GPU, args=args)
        c = b.new_context(**ctx)
        blocked = []   # any request that leaves this computer is an error in the app
        def gate(r):
            if r.request.url.startswith((base, 'blob:', 'data:')): r.continue_()
            else: blocked.append(r.request.url); r.abort()
        c.route('**/*', gate)
        pg = c.new_page(); pg.set_default_timeout(0)
        pg.on('pageerror', lambda e: print('PAGE ERROR', e, flush=True))
        try: yield pg, base, blocked
        finally: b.close(); srv.shutdown()
