import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { APP_ORIGIN, REHEARSAL_PASSWORD, resetRehearsal } from './rehearsal-data.mjs'
import { documentKey, decodeDocument } from '../src/utils/realtimeDocuments.js'

await resetRehearsal()
{
 const response = await fetch('http://127.0.0.1:9909/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-interclasse-key', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'professor@ensaio.local',password:REHEARSAL_PASSWORD,returnSecureToken:true})})
 assert.equal(response.status,200)
 const { idToken } = await response.json()
 const endpoint = 'http://127.0.0.1:9009/event/documents.json?ns=demo-interclasse-ensaio-default-rtdb'
 for (const suffix of ['', '&auth='+encodeURIComponent(idToken)]) {
   assert.equal((await fetch(endpoint+suffix)).status,401)
   assert.equal((await fetch(endpoint+suffix,{method:'PUT',headers:{'Content-Type':'application/json'},body:'{}'})).status,401)
 }
 console.log('OK visitantes e participantes não podem ler ou gravar no novo banco')
}
{
const readGame = async () => { const response=await fetch('http://127.0.0.1:9009/event/documents/'+documentKey('games/ensaio-futebol')+'.json?ns=demo-interclasse-ensaio-default-rtdb',{headers:{Authorization:'Bearer owner'}}); return decodeDocument((await response.json()).value) }
const browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined, headless:true })
const context = await browser.newContext({ viewport:{width:1440,height:1000},timezoneId:'America/Sao_Paulo' })
let rejectPoint = false, rejected = 0
await context.route('**/*', async route => {
  const request = route.request(), url = new URL(request.url())
  if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname)) return route.abort()
  if(rejectPoint && url.port==='9009' && request.method()==='PUT') {
    rejected++
    return route.fulfill({status:429,contentType:'application/json',body:JSON.stringify({error:{code:429,status:'RESOURCE_EXHAUSTED',message:'Quota exceeded.'}})})
  }
  return route.continue()
})
const admin = await context.newPage()
try {
  await admin.goto(APP_ORIGIN + '/#login')
  assert.equal(await admin.locator('input[autocomplete="username"]').inputValue(),'Suporte')
  assert.equal(await admin.locator('input[autocomplete="username"]').getAttribute('readonly'),'')
  await admin.locator('input[autocomplete="current-password"]').fill(REHEARSAL_PASSWORD)
  await admin.getByRole('button',{name:'Entrar',exact:true}).click()
  const nav = admin.getByRole('navigation',{name:'Seções do painel master'})
  await nav.waitFor({timeout:25000})
  assert.equal(await nav.getByRole('button',{name:/^Palpites/}).count(),0)
  assert.equal(await nav.getByRole('button',{name:/^Participantes/}).count(),0)
  await nav.getByRole('button',{name:/^Ao vivo/}).click()
  await admin.locator('.school-shift-tabs').first().getByRole('button',{name:/Manhã/}).click()
  await admin.getByRole('combobox',{name:'Partida para iniciar',exact:true}).selectOption('ensaio-futebol')
  await admin.getByRole('button',{name:'Preparar partida',exact:true}).click()
  const dialog=admin.locator('.match-start-dialog')
  await dialog.getByRole('button',{name:/^Todos presentes.*equipe A$/}).click()
  await dialog.getByRole('button',{name:/^Todos presentes.*equipe B$/}).click()
  await dialog.getByRole('button',{name:'Salvar e iniciar agora',exact:true}).click()
  await dialog.waitFor({state:'hidden',timeout:20000})
  const card=admin.locator('.live-control-card').filter({hasText:'Futebol'})
  const point=card.getByRole('button',{name:'Gol de Ana Beatriz Silva · equipe A',exact:true})
  await point.click()
  await card.locator('.quick-team-A .quick-team-score strong').filter({hasText:/^1$/}).waitFor()
  assert.equal((await readGame()).liveScoreA,1)
  console.log('OK ponto gravado e exibido na tela')
  rejectPoint=true
  await point.click()
  await card.getByText('O Firebase atingiu a cota de uso.',{exact:false}).waitFor({timeout:20000})
  assert.equal((await readGame()).liveScoreA,1)
  assert.equal(await card.locator('.quick-team-A .quick-team-score strong').innerText(),'1')
  assert(rejected>0)
  console.log('OK erro de cota aparece no lançamento e não exibe ponto como salvo')
} catch(error) { console.log((await admin.locator('body').innerText()).slice(0,3500)); throw error } finally {await browser.close()}
}
{
const browser=await chromium.launch({channel:'msedge',headless:true})
let blockedFirestore=0
try{
 const context=await browser.newContext({viewport:{width:1440,height:1000}})
 await context.route('**/*',route=>{const url=new URL(route.request().url());if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))return route.abort();if(url.port==='8180'){blockedFirestore++;return route.abort()}return route.continue()})
 const first=await context.newPage()
 await first.goto(APP_ORIGIN+'/#login')
 await first.locator('input[autocomplete="current-password"]').fill(REHEARSAL_PASSWORD)
 await first.getByRole('button',{name:'Entrar',exact:true}).click()
 const point=page=>page.locator('.live-control-card').filter({hasText:'Futebol'}).getByRole('button',{name:'Gol de Ana Beatriz Silva · equipe A',exact:true})
 await point(first).waitFor({timeout:20000})
 const second=await context.newPage()
 await second.goto(APP_ORIGIN+'/#admin')
 await point(second).waitFor({timeout:20000})
 const score=page=>page.locator('.live-control-card').filter({hasText:'Futebol'}).locator('.quick-team-A .quick-team-score strong')
 const initial=Number(await score(first).innerText())
 await Promise.all([point(first).click(),point(second).click()])
 for(const page of [first,second]) await score(page).filter({hasText:new RegExp('^'+(initial+2)+'$')}).waitFor({timeout:20000})
 await first.reload()
 await score(first).filter({hasText:new RegExp('^'+(initial+2)+'$')}).waitFor({timeout:20000})
 const response=await fetch('http://127.0.0.1:9009/event/documents/'+documentKey('games/ensaio-futebol')+'.json?ns=demo-interclasse-ensaio-default-rtdb',{headers:{Authorization:'Bearer owner'}})
 assert.equal(decodeDocument((await response.json()).value).liveScoreA,initial+2)
 assert.equal(blockedFirestore,0)
 console.log('OK dois pontos simultâneos de duas telas foram preservados e persistem após recarregar, sem usar Firestore')
}finally{await browser.close()}
}

