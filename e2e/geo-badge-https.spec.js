'use strict';
const {test,expect,gotoApp}=require('./app-test');
const {execFileSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),https=require('node:https');
// The app is deployed over HTTPS. A local HTTP fixture hid a URL-resolution bug.
// Generate a disposable cert for this isolated localhost fixture only.
test.use({ignoreHTTPSErrors:true,launchOptions:{...(process.env.MT_CHROME ? {executablePath:process.env.MT_CHROME} : {}),args:['--ignore-certificate-errors','--proxy-server=http://127.0.0.1:1','--disable-background-networking']}});
test('HTTPS calculator shows no saved location until a real point or link is added and clears immediately',async({page,context,appEnv})=>{
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'mt-geo-tls-'));
  const key=path.join(tmp,'key.pem'),cert=path.join(tmp,'cert.pem');
  // Optional, disposable localhost fixture for hosts without OpenSSL.
  if(process.env.MT_TEST_TLS_DIR){
    fs.copyFileSync(path.join(process.env.MT_TEST_TLS_DIR,'key'),key);
    fs.copyFileSync(path.join(process.env.MT_TEST_TLS_DIR,'cert'),cert);
  }else{
    execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'});
  }
  const server=https.createServer({key:fs.readFileSync(key),cert:fs.readFileSync(cert)},(req,res)=>{
    const upstream=http.request(appEnv.url+req.url,{method:req.method,headers:{...req.headers,host:new URL(appEnv.url).host}},source=>{res.writeHead(source.statusCode,source.headers);source.pipe(res);});
    upstream.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});req.pipe(upstream);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
    const url='https://127.0.0.1:'+server.address().port;
    await gotoApp(page,url);
    await page.locator('.tab-btn[data-tab="calculator"]').click();
    expect(await page.evaluate(()=>location.protocol)).toBe('https:');
    await expect(page.locator('#geoBadge')).toBeHidden();
    await expect(page.locator('#geoLink')).not.toHaveAttribute('href',/.+/);
    await expect(page.locator('#geoBtn')).toHaveText('☐ Додати геолокацію');
    await page.locator('#geoBtn').click();
    await page.locator('#geoPasteInput').fill('48.4321, 34.8121');
    await page.locator('#geoPasteAddBtn').click();
    await expect(page.locator('#geoBadge')).toBeVisible();
    await expect(page.locator('#geoCoordinates')).toContainText('48.432100, 34.812100');
    await expect(page.locator('#geoLink')).toHaveAttribute('href',/^https:\/\/www\.google\.com\/maps\//);
    await page.locator('#geoClearBtn').click();
    await expect(page.locator('#geoBadge')).toBeHidden();
    await expect(page.locator('#geoLink')).not.toHaveAttribute('href',/.+/);
    await expect(page.locator('#geoBtn')).toHaveText('☐ Додати геолокацію');
    expect(await page.evaluate(()=>[calcState.geoLink,calcState.geoLat,calcState.geoLng])).toEqual(['',null,null]);
    // A legacy short Maps link without coordinates is still valid.
    await page.evaluate(()=>setGeoLink('https://maps.app.goo.gl/example'));
    await expect(page.locator('#geoBadge')).toBeVisible();
    await expect(page.locator('#geoLink')).toHaveAttribute('href','https://maps.app.goo.gl/example');
    await page.locator('#geoClearBtn').click();
    await expect(page.locator('#geoBadge')).toBeHidden();
    await page.locator('.tab-btn[data-tab="shifts"]').click();
    await expect(page.locator('#screen-shifts')).toBeVisible();
    await page.locator('.tab-btn[data-tab="calculator"]').click();
    await expect(page.locator('#geoBadge')).toBeHidden();
  } finally {server.closeAllConnections?.();await new Promise(resolve=>server.close(resolve));fs.rmSync(tmp,{recursive:true,force:true});}
});
