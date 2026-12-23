"""An unfamiliar host out on the internet, used by the lab so the proxy log has one
outbound request to an external destination for students to notice. It just answers
200 to any GET and keeps nothing."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
class H(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200); self.end_headers(); self.wfile.write(b"ok\n")
    def log_message(self, *a): pass
ThreadingHTTPServer(("", 80), H).serve_forever()
