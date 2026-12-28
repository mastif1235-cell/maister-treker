'use strict';
const {test,expect,gotoApp}=require('./app-test');

async function openApp(page,appEnv,width=360,height=640){
  await page.setViewportSize({width,height});
  await gotoApp(page,appEnv.url);
  await page.context().setOffline(true);
}

async function seedAddresses(page){
  await page.evaluate(()=>{
    const rows=[
      ['Таромське','Калинова','12','21','Вигаданий абонент'],
      ['Таромське','Калинова','12','30','Інший вигаданий абонент'],
      ['Таромське','Калинова','45','',''],
      ['Таромське','Лісова','120','21',''],
      ['Таврійське','Калинівська','12','99',''],
      ['Київ','Тарасівська','21','21','']
    ];
    tickets=rows.map(([city,street,house,apartment,clientName],id)=>({
      ...blankTicketObject(),id:'qa-address-'+id,date:currentTicketDate,time:'09:00',
      city,street,house,apartment,clientName,address:street+' '+house,type:'Ремонт',
      content:id===5?'Окрема синтетична мітка':'Вигадана заявка'
    }));
    renderTicketsScreen();
  });
}

test('compass filters the current city, street, house and apartment lists',async({page,appEnv})=>{
  await openApp(page,appEnv);
  await seedAddresses(page);
  await page.locator('#addrNavToggleBtn').click();
  const query=page.locator('#addrNavSearchInput');
  await expect(query).toHaveAccessibleName('Пошук населеного пункту');
  await query.fill('та');
  await expect(page.locator('.addr-nav-city-btn')).toHaveCount(2);
  await expect(page.locator('.addr-nav-city-btn[data-city="Київ"]')).toHaveCount(0);
  await expect(page.locator('.addr-profile-btn')).toHaveCount(0);
  await page.locator('.addr-nav-city-btn[data-city="Таромське"]').click();

  await expect(query).toHaveAccessibleName('Пошук вулиці');
  await expect(query).toHaveValue('');
  await query.fill('калин');
  await expect(page.locator('.addr-nav-street-btn')).toHaveCount(1);
  await page.locator('.addr-nav-street-btn[data-street="Калинова"]').click();

  await expect(query).toHaveAccessibleName('Пошук будинку');
  await query.fill('12');
  await expect(page.locator('.addr-nav-house-btn')).toHaveCount(1);
  await page.locator('.addr-nav-house-btn[data-house="12"]').click();

  await expect(query).toHaveAccessibleName('Пошук квартири');
  await expect(query).toHaveValue('');
  await query.fill('99');
  await expect(page.locator('.addr-profile-btn')).toHaveCount(0);
  await page.locator('#addrNavClearSearchBtn').click();
  await expect(page.locator('.addr-profile-btn')).toHaveCount(2);
  await query.fill('21');
  await expect(page.locator('.addr-profile-btn')).toHaveCount(1);
  await page.locator('.addr-profile-btn[data-apartment="21"]').click();
  await expect(page.locator('.abonent-profile-card')).toContainText('Вигаданий абонент');
  await expect(query).toHaveCount(0);
  await page.locator('#modalBody [data-app-back]').click();
  await expect(query).toHaveValue('21');
  await page.locator('[data-crumb="city"]').click();
  await expect(query).toHaveValue('');
  await expect(page.locator('.addr-nav-city-btn')).toHaveCount(3);
});

test('global ticket search and the Compass order checker keep their own paths',async({page,appEnv})=>{
  await openApp(page,appEnv);
  await seedAddresses(page);
  await page.locator('#searchInput').fill('окрема синтетична мітка');
  await expect(page.locator('#ticketList .ticket-card')).toHaveCount(1);
  await expect(page.locator('#ticketList .ticket-card').first()).toHaveAttribute('data-id','qa-address-5');
  await page.locator('#searchInput').clear();
  await expect(page.locator('#ticketList .ticket-card')).toHaveCount(6);
  await page.locator('#addrNavToggleBtn').click();
  await page.locator('#addrNavSearchInput').fill('та');
  await page.locator('#openNaryadCheckerBtn').click();
  await expect(page.getByRole('dialog',{name:/Перевірка наряду|Перевірити наряд/})).toBeVisible();
});

async function installKeyboardFixture(page){
  await page.addInitScript(()=>{
    const viewport=new EventTarget();
    viewport.offsetTop=0;
    viewport.height=innerHeight;
    Object.defineProperty(window,'visualViewport',{value:viewport});
    window.setKeyboardFixture=(height,offsetTop=0,obstruction=0)=>{
      Object.assign(viewport,{height,offsetTop});
      let cover=document.getElementById('qa-keyboard-cover');
      if(!cover){
        cover=document.createElement('div');
        cover.id='qa-keyboard-cover';
        document.body.append(cover);
      }
      Object.assign(cover.style,{
        position:'fixed',inset:(offsetTop+height-obstruction)+'px 0 0',
        background:'#423c37',zIndex:'10000'
      });
      viewport.dispatchEvent(new Event('resize'));
    };
  });
}

async function expectReachable(locator,obstruction=0,{scroll=true}={}){
  if(scroll)await locator.evaluate(el=>el.scrollIntoView({block:'nearest'}));
  await expect.poll(()=>locator.evaluate((el,reserve)=>{
    const rect=el.getBoundingClientRect();
    const hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
    return rect.top>=visualViewport.offsetTop
      &&rect.bottom<=visualViewport.offsetTop+visualViewport.height-reserve
      &&el.contains(hit);
  },obstruction),{timeout:3500}).toBe(true);
}

test('compass keeps street search and first hit visible while typing and clearing',async({page,appEnv})=>{
  await installKeyboardFixture(page);
  await openApp(page,appEnv,360,640);
  await seedAddresses(page);
  await page.evaluate(()=>{
    const template=tickets[0];
    tickets.push(...Array.from({length:20},(_,i)=>({
      ...template,id:'qa-street-'+i,street:'Калинова лінія '+i
    })));
  });
  await page.locator('#addrNavToggleBtn').click();
  await page.locator('.addr-nav-city-btn[data-city="Таромське"]').click();
  const query=page.locator('#addrNavSearchInput');
  await query.focus();
  await page.evaluate(()=>window.setKeyboardFixture(280,16));
  const streets=page.locator('.addr-nav-street-btn');
  await expectReachable(query,0,{scroll:false});
  await query.evaluate(el=>Promise.all(el.closest('.modal').getAnimations().map(animation=>animation.finished)));
  const topBefore=(await query.boundingBox()).y;
  await query.pressSequentially('калин');
  await expect(streets).toHaveCount(21);
  expect(Math.abs((await query.boundingBox()).y-topBefore)).toBeLessThan(2);
  await expectReachable(streets.first(),0,{scroll:false});
  await expectReachable(streets.last());
  expect(Math.abs((await query.boundingBox()).y-topBefore)).toBeLessThan(2);
  await page.locator('#addrNavClearSearchBtn').click();
  await expect(query).toBeFocused();
  await expect(streets).toHaveCount(22);
  await expectReachable(streets.first(),0,{scroll:false});
  await page.evaluate(()=>window.setKeyboardFixture(236,18));
  await query.fill('лісов');
  await expect(streets).toHaveCount(1);
  await expectReachable(streets.first(),0,{scroll:false});
});

test('order entry keeps actions reachable from one to two and in a long queue',async({page,appEnv})=>{
  await installKeyboardFixture(page);
  await openApp(page,appEnv,320,600);
  await page.locator('#naryadQueueBtn').click();
  const add=page.locator('#naryadQueueAddBtn');
  const input=page.locator('#addNaryadInput');
  const date=page.locator('#addNaryadDateInput');
  const save=page.locator('#addNaryadSaveBtn');
  const cards=page.locator('#naryadQueueListArea .card');
  const long='Найдовший перший тестовий наряд\n'+'Синтетична примітка.\n'.repeat(55);
  const cover=74;
  for(const [idx,text] of [long,'Друга синтетична заявка'].entries()){
    await expectReachable(add,idx?cover:0);
    await add.click();
    await expect(input).toBeFocused();
    await page.evaluate(reserve=>window.setKeyboardFixture(252,18,reserve),cover);
    await input.fill(text);
    for(const control of [input,date,save])await expectReachable(control,cover);
    await save.click();
    await expect(cards).toHaveCount(idx+1);
    for(const card of [cards.first(),cards.last()]){
      await expectReachable(card.locator('.naryad-queue-edit-btn'),cover);
      await expectReachable(card.locator('.naryad-queue-delete-btn'),cover);
    }
  }
  await page.evaluate(()=>{
    naryadQueue.push(...Array.from({length:13},(_,i)=>({
      id:`${Date.now()+i+100}_test${i}`,date:currentTicketDate,createdAt:currentTicketDate+' 09:00',
      done:false,text:i===12?'Довгий останній тестовий наряд\n'+'Синтетична примітка.\n'.repeat(70):'Тестовий наряд '+(i+3)
    })));
  });
  await page.locator('#naryadQueueNextDayBtn').click();
  await page.locator('#naryadQueuePrevDayBtn').click();
  await expect(cards).toHaveCount(15);
  const longCard=cards.filter({hasText:'Довгий останній'});
  await expect(longCard).toHaveCount(1);
  await page.evaluate(reserve=>window.setKeyboardFixture(312,10,reserve),cover);
  for(const name of ['done','create','edit','reschedule','delete']){
    for(const card of [cards.last(),longCard])await expectReachable(card.locator('.naryad-queue-'+name+'-btn'),cover);
  }
  await page.evaluate(()=>window.setKeyboardFixture(innerHeight));
  await cards.last().locator('.naryad-queue-delete-btn').click();
  await expect(page.getByRole('dialog',{name:'Прибрати наряд з черги?'})).toBeVisible();
  await page.locator('[data-modal-cancel]').click();
  expect(await page.evaluate(()=>naryadQueue.length)).toBe(15);
});

test('short lists keep Compass sheet near top at each address level',async({page,appEnv})=>{
 await openApp(page,appEnv,360,640);await seedAddresses(page);await page.locator('#addrNavToggleBtn').click();
 for(const selector of ['.addr-nav-city-btn[data-city="Таромське"]','.addr-nav-street-btn[data-street="Калинова"]','.addr-nav-house-btn[data-house="12"]']){
   await page.waitForTimeout(230);expect((await page.locator('#modalOverlay .modal').boundingBox()).y).toBeLessThan(20);
   await page.locator(selector).click();
 }
 await page.waitForTimeout(230);expect((await page.locator('#modalOverlay .modal').boundingBox()).y).toBeLessThan(20);
});

test('dispatcher match, queue and checker stay top-aligned above Android clipboard notice',async({page,appEnv})=>{
  await installKeyboardFixture(page);
  await openApp(page,appEnv,360,640);
  await page.evaluate(()=>{
    tickets=[{...blankTicketObject(),id:'qa-match',date:currentTicketDate,time:'09:00',
      city:'Тестове',street:'Макетна',house:'13',address:'Макетна 13',
      phone:'(067)123-45-67',type:'Ремонт',content:'Синтетична заявка'}];
    renderTicketsScreen();
  });
  const modal=page.locator('#modalOverlay .modal');
  const top=async()=>{
    await modal.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)));
    expect((await modal.boundingBox()).y).toBeLessThanOrEqual(
      await page.evaluate(()=>visualViewport.offsetTop+12));
  };
  await page.locator('#naryadQueueBtn').click();
  await top();
  await page.locator('#naryadQueueAddBtn').click();
  await top();
  await page.locator('#addNaryadInput').fill('0671234567 Синтетичний наряд');
  // Mock Android system clipboard notice at the bottom of the visible screen.
  await page.evaluate(()=>window.setKeyboardFixture(innerHeight,0,74));
  await page.locator('#addNaryadSaveBtn').click();
  await expect(page.getByRole('dialog',{name:/Знайдено збіг/})).toBeVisible();
  await top();
  await expectReachable(page.locator('.open-address-btn'),74);
  await expectReachable(page.locator('#naryadMatchContinueBtn'),74);
  await page.locator('#naryadMatchContinueBtn').click();
  await top();
  await page.locator('.naryad-queue-reschedule-btn').click();
  await top();
  await expectReachable(page.locator('#rescheduleNaryadSaveBtn'),74);
  await page.locator('#modalCloseBtn').click();
  await top();
  await page.locator('#modalCloseBtn').click();
  await page.evaluate(()=>window.setKeyboardFixture(innerHeight));
  await page.locator('#addrNavToggleBtn').click();
  await page.locator('#openNaryadCheckerBtn').click();
  await top();
  await page.evaluate(()=>window.setKeyboardFixture(280,18,74));
  await page.locator('#naryadInput').fill('0671234567');
  await expectReachable(page.locator('#naryadCheckBtn'),74);
  await page.locator('#naryadCheckBtn').click();
  await expectReachable(page.locator('.open-address-btn'),74);
  await expectReachable(page.locator('#naryadBackBtn'),74);
});
