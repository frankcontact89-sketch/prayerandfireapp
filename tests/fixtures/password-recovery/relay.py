import socketserver, threading, os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
class SMTP(socketserver.StreamRequestHandler):
 def handle(self):
  self.wfile.write(b'220 localhost SMTP fixture\r\n')
  while req:=self.rfile.readline():
   cmd=req.split(maxsplit=1)[0].upper() if req.strip() else b''
   if cmd==b'DATA':
    self.wfile.write(b'354 End with dot\r\n'); data=[]
    while line:=self.rfile.readline():
     if line in (b'.\r\n', b'.\n'):break
     data.append(line[1:] if line.startswith(b'..') else line)
    Path('mail.eml').write_bytes(b''.join(data)); self.wfile.write(b'250 captured\r\n')
   elif cmd==b'QUIT': self.wfile.write(b'221 bye\r\n');return
   else: self.wfile.write(b'250 ok\r\n')
class Template(BaseHTTPRequestHandler):
 def do_GET(self):
  if self.path!='/recovery.html': self.send_error(404);return
  self.send_response(200);self.send_header('Content-Type','text/html');self.end_headers()
  self.wfile.write(Path(os.environ['PF_RESET_EMAIL_TEMPLATE']).read_bytes())
threading.Thread(target=socketserver.ThreadingTCPServer(('127.0.0.1',11025),SMTP).serve_forever,daemon=True).start()
ThreadingHTTPServer(('127.0.0.1',18101),Template).serve_forever()
