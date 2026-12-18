// Uses a CI-only pinned Playwright installation outside the guest app.
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {once} from 'node:events';
import {createLabServer} from '../server.mjs';
assert(process.env.PLAYWRIGHT_ENTRY,'Set PLAYWRIGHT_ENTRY to pinned Playwright entry');
const {chromium}=await import(pathToFileURL(process.env.PLAYWRIGHT_ENTRY).href);
const server=createLabServer({VERCEL_ENV:'production',MATHCOOL_GUEST_SQL_RELEASE:'1'}).listen(0,'127.0.0.1');
await once(server,'listening');const origin='http://127.0.0.1:'+server.address().port;
let browser;
try{
 browser=await chromium.launch({headless:true});
 for(const viewport of [{width:1280,height:800},{width:390,height:844}]){
  const context=await browser.newContext({viewport});
  const page=await context.newPage(); const errors=[],outbound=[];
  page.on('pageerror',e=>errors.push(e.message));
  await context.route('**/*',async route=>{
   if(new URL(route.request().url()).origin!==origin){outbound.push(route.request().url());await route.abort()}
   else await route.continue();
  });
  await page.goto(origin+'/sql-lab/');
  assert(await page.getByRole('heading',{name:'One rover. Many ideas.'}).isVisible());
  assert(await page.getByRole('button',{name:'Open secret door'}).isDisabled());
  await page.locator('#guess').selectOption('5');await page.getByRole('button',{name:'Run the rover'}).click();
  assert.match(await page.locator('#feedback').textContent(),/Not quite/);
  assert(await page.getByRole('button',{name:'Open secret door'}).isDisabled());
  await page.locator('#guess').selectOption('4');await page.getByRole('button',{name:'Run the rover'}).click();
  await page.locator('#hops').selectOption('3');await page.locator('#guess').selectOption('6');
  await page.getByRole('button',{name:'Run the rover'}).click();
  assert.equal(await page.locator('#notes-body tr').count(),2);
  await page.getByRole('button',{name:'Run the rover'}).click();
  assert.equal(await page.locator('#notes-body tr').count(),2);
  await page.getByRole('button',{name:'Open secret door'}).focus();await page.keyboard.press('Enter');
  await page.waitForSelector('#receipt:not([hidden])');
  assert.equal(await page.locator('#results-body tr').count(),2);
  assert.match(await page.locator('#sql').textContent(),/SELECT \* FROM runs ORDER BY id;/);
  assert.match(await page.locator('#predictions').textContent(),/stride × hops → predicts 9/);
  await page.getByLabel('First run only').check();
  await page.getByRole('button',{name:'Run SELECT'}).click();
  await page.waitForSelector('#receipt:not([hidden])');assert.equal(await page.locator('#results-body tr').count(),1);
  assert.match(await page.locator('#sql').textContent(),/LIMIT 1/);
  assert.match(await page.locator('#predictions').textContent(),/stride \+ hops → predicts 6/);
  await page.getByLabel('Last run only').check();await page.getByRole('button',{name:'Run SELECT'}).click();
  await page.waitForSelector('#receipt:not([hidden])');assert.equal(await page.locator('#results-body tr').count(),1);assert.match(await page.locator('#sql').textContent(),/DESC LIMIT 1/);
  await page.getByRole('button',{name:'Give me a hint'}).click();assert.match(await page.locator('#guide-message').textContent(),/two rules/);
  await page.getByRole('button',{name:'Tell me more'}).click();assert.match(await page.locator('#guide-message').textContent(),/different landings/);
  assert(await page.getByRole('button',{name:'Give me a hint (done)'}).isDisabled());
  await page.getByRole('button',{name:'Reset lab'}).click();
  assert(await page.getByRole('button',{name:'Open secret door'}).isDisabled());assert.equal(await page.locator('#notes-body tr').count(),0);
  await page.locator('#guess').selectOption('4');await page.getByRole('button',{name:'Run the rover'}).click();
  await page.reload();
  assert.equal(await page.locator('#notes-body tr').count(),0);
  assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  assert.equal((await context.cookies()).length,0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth),false,'page overflow');
  assert.deepEqual(outbound,[]);assert.deepEqual(errors,[]);
  await context.close();
  console.log('PASS browser '+viewport.width+'px: predictions, secret door, real SQL, row selection, guide, reset/reload, keyboard, no client storage or third-party requests');
 }
 console.log('GUEST_SQL_BROWSER_ACCEPTANCE_PASS');
}finally{
 await browser?.close();
 server.closeAllConnections();await new Promise(r=>server.close(r));
}
