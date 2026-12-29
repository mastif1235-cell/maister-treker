import os,tempfile,subprocess,threading,http.server,ssl,pathlib
from playwright.sync_api import sync_playwright
class Handler(http.server.SimpleHTTPRequestHandler):
 def log_message(self,*a):pass
 def do_GET(self):
  if self.path.startswith('/p/'): self.path=self.path[2:]
  if self.path.startswith('/lab'):
   self.send_response(200);self.send_header('Content-Type','text/html');self.end_headers();self.wfile.write(b'<body>lab</body>');return
  if self.path.startswith('/sw.js') and not updated:
   self.send_response(200);self.send_header('Content-Type','application/javascript');self.end_headers();self.wfile.write(b"self.addEventListener('activate',e=>e.waitUntil(clients.claim()))");return
  super().do_GET()
def test(name,b,data):print('PASS' if b else 'FAIL',name,data,flush=True)
updated=False
with tempfile.TemporaryDirectory() as d,sync_playwright() as pw:
 k=d+'/k';c=d+'/c'
 subprocess.run(['openssl','req','-x509','-nodes','-newkey','rsa:2048','-keyout',k,'-out',c,'-days','1','-subj','/CN=localhost'],check=True,stderr=subprocess.DEVNULL)
 s=http.server.ThreadingHTTPServer(('127.0.0.1',0),Handler);ctx=ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER);ctx.load_cert_chain(c,k);s.socket=ctx.wrap_socket(s.socket,server_side=True);threading.Thread(target=s.serve_forever,daemon=True).start()
 url='https://127.0.0.1:'+str(s.server_port)+'/lab'
 b=pw.chromium.launch(executable_path=os.environ.get('CHROME','/tmp/chromium'),args=['--no-sandbox','--disable-background-networking','--ignore-certificate-errors','--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1'])
 print('Chromium',b.version)
 x=b.new_context(ignore_https_errors=True,timezone_id='Europe/Kyiv')
 x.route('**/*',lambda r:r.continue_() if r.request.url.startswith(url[:-3]) else r.abort())
 def tab():
  p=x.new_page()
  if updated:x.new_cdp_session(p).send('Network.setBypassServiceWorker',{'bypass':True})
  p.goto(url if updated else url.replace('/lab','/p/lab'))
  for m in ['storage-registry','single-writer-lock','sync-journal-storage','sync-engine-core','sync-engine-runtime','sync-contract','sync-transport']:
   p.add_script_tag(content=pathlib.Path('js/'+m+'.js').read_text())
  return p
 p=tab();p.evaluate("async()=>{await navigator.serviceWorker.register('/p/sw.js');await navigator.serviceWorker.ready}")
 a=p.evaluate('MTSingleWriterLock.acquire()');q=tab();r=q.evaluate('MTSingleWriterLock.acquire()')
 test('two-tabs',a and not r,[a,r])
 q.close()
 p.evaluate("""async()=>{window.online=false;window.e=await new MTSyncEngineRuntime.Engine({online:()=>online,payload:(_,t)=>t,transport:{send:async()=>new Promise(()=>{})}}).init();await e.recordDiff('ticket',[],[{id:'test',content:'one'}],{id:'intent1'});online=true;e.flush()}""")
 p.wait_for_function("e.state.records['ticket:test'].head.attempted")
 updated=True
 p.evaluate('async()=>{window.reg=await navigator.serviceWorker.ready;await reg.update()}')
 p.wait_for_function('!!reg.waiting',timeout=20000)
 test('sw-wait',p.evaluate("!!reg.waiting && !!reg.active"),p.evaluate('reg.waiting.state'))
 p.close();p=tab();p.evaluate('MTSingleWriterLock.acquire()')
 p.wait_for_function("async()=>!(await navigator.serviceWorker.getRegistration('/p/')).waiting")
 z=p.evaluate("""async()=>{window.j=MTSyncJournalStorage;let s=await j.load();return [s.records['ticket:test'].head.attempted,(await j.recovery()).id,await caches.keys()]}""")
 test('sw-restart',z[:2]==[True,'intent1'] and any(pathlib.Path('sw.js').read_text().split("'")[1]==h for h in z[2]),z)
 z=p.evaluate("""async()=>{let put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...a){this.transaction.abort();throw new DOMException('quota','QuotaExceededError')};let rejected=false;try{await j.save({records:{}})}catch{rejected=true}finally{IDBObjectStore.prototype.put=put}return [rejected,Object.keys((await j.load()).records).length]}""")
 test('abort',z==[True,1],z)
 z=p.evaluate("""async()=>{let on=false,rows=[],e=await new MTSyncEngineRuntime.Engine({online:()=>on,transport:MTSyncTransport.create({url:()=>'https://fixture.invalid',secret:()=>'S'.repeat(40),random:()=>crypto.randomUUID(),fetch:async(u,o)=>Response.json(o.method==='GET'?{}:{status:'ok'})})}).init();on=true;await e.flush();window.syncEngine=e;return [rows.length,e.pendingCount(),MTSyncEngineCore.pending(await j.load()).length]}""")
 test('partial-ack-remote-memory-idb',z==[0,1,1],z)
 app=pathlib.Path('app.js').read_text();renderer=pathlib.Path('js/tickets-render.js').read_text()
 p.add_script_tag(content="window.tickets=[{id:'test'}];window.getScriptUrl=()=>'mock';window.escapeHtml=String;"+app[app.index('function isEntitySynced('):app.index('function ticketToSyncPayload(')]+renderer[renderer.index('function ticketDeliveryBadges('):renderer.index('function dispatcherFailureDetails(')])
 badge=p.evaluate("()=>{document.body.innerHTML=ticketDeliveryBadges(tickets[0]);return document.body.innerText}")
 test('partial-ack-badge','✅' not in badge,badge)
 b.close();s.shutdown()
