"""PROTOTYPE. Serves this folder to strudel.cc."""
import functools, http.server, pathlib

here = pathlib.Path(__file__).parent


class H(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".mjs": "text/javascript"}

    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()


print("Open http://localhost:8124/", flush=True)
http.server.ThreadingHTTPServer(("127.0.0.1", 8124), functools.partial(H, directory=here)).serve_forever()
