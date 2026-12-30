require('./guard.cjs')
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict')
const {create}=require(process.cwd()+'/js/monthly-drive-backup')
const source=fs.readFileSync('js/photo-telegram-domain.js','utf8')
const id='test_file_000000',digest='1'.repeat(64)
async function run(){
  for(const wrong of [{format:undefined},{format:'JSON'},{digest:'0'.repeat(64)},{digest:[digest]},{id:[id]},{id:'different_file_000'},{size:'3'},{size:4},{saved:'true'},{automatic:1},{when:3}]){
    const state={key:'fake',grant:'dummy',pending:{month:'2026-12',id,size:3,format:'MTB2',digest,mode:'auto'}}
    const requests=[]
    const app=create({ready:()=>true,online:()=>true,clock:()=>new Date(2026,11,10),binary:true,read:async()=>state,
      request:async p=>{requests.push(p);return {saved:true,format:'MTB2',id,size:3,digest,automatic:true,...wrong}},
      write:async s=>{Object.assign(state,s);return true}})
    await app.run();assert.ok(!state.last&&state.pending);assert.deepEqual(requests,['/check'])
    console.log('PASS Drive reject',Object.keys(wrong)[0],typeof Object.values(wrong)[0])
  }
  const store=new Map(),calls=[]
  let fail=true
  const ctx=()=>vm.createContext({crypto,TextEncoder,AbortController,AbortSignal,FormData,setTimeout,clearTimeout,
    localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
    settings:{tgBotToken:'fake'},showToast(){},fetch:async(u,o)=>{
      const id=JSON.parse(o.body).chat_id;calls.push(id)
      if(id==='2'&&fail)return Response.json({ok:false,description:'invalid chat'},{status:400})
      return Response.json({ok:true,result:{message_id:9,chat:{id}}})
    }})
  let a=ctx();vm.runInContext(source,a);require('../helpers/load-telegram-security.cjs')(a)
  await a.mtForward('t',['1','2'],'synthetic')
  fail=false;a=ctx();vm.runInContext(source,a);require('../helpers/load-telegram-security.cjs')(a)
  await a.mtForward('t',['1','2'],'synthetic')
  assert.deepEqual(calls.sort(),['1','2','2'])
  console.log('PASS partial dispatcher retry, restart, recipient counts 1 + 2')
  for(const target of ['sendPhoto','sendMediaGroup','sendDocument','sendMessage']){
    const ticket={id:'ticket1',tgBackupPending:true}
    let marker,commits=0
    Object.assign(a,{saveTicketsLocalOnly:async()=>{marker=ticket.tgBackupAmbiguous;return true},tickets:[ticket],navigator:{onLine:true},
      fetch:async()=>{commits++;a.navigator.onLine=false;throw Error('lost')}})
    await assert.rejects(a.telegramBackupFetchJson('https://example.invalid/'+target,{},ticket),e=>e.telegramAmbiguous===true)
    assert.ok(marker);assert.equal(commits,1)
    console.log('PASS persisted intent and ambiguous outcome after commit',target)
  }
}
run().catch(e=>{console.error(e);process.exitCode=1})
