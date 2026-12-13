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

test('order entry and long queue actions clear the simulated bottom obstruction',async({page,appEnv})=>{
  await page.addInitScript(()=>{
    const viewport = new EventTarget();
    viewport.offsetTop=0;
    viewport.height=innerHeight;
    Object.defineProperty(window,'visualViewport',{value:viewport});
    window.setTestViewportHeight=height=>{
      viewport.height=height;
      viewport.dispatchEvent(new Event('resize'));
    };
  });
  await openApp(page,appEnv,320,570);
  await page.locator('#naryadQueueBtn').click();
  await page.locator('#naryadQueueAddBtn').click();
  const textarea=page.locator('#addNaryadInput');
  await expect(textarea).toBeFocused();
  await page.evaluate(()=>window.setTestViewportHeight(320));
  await textarea.fill('Вигаданий довгий наряд\n'+'Пояснення про синтетичну перевірку.\n'.repeat(40));
  const aboveObstruction=async locator=>{
    await locator.evaluate(el=>el.scrollIntoView({block:'nearest'}));
    await expect.poll(()=>locator.evaluate(el=>{
      const rect=el.getBoundingClientRect();
      const hit=document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2);
      return rect.top>=0&&rect.bottom<=window.visualViewport.height-54&&el.contains(hit);
    })).toBe(true);
  };
  await aboveObstruction(textarea);
  const date=page.locator('#addNaryadDateInput');
  const save=page.locator('#addNaryadSaveBtn');
  await aboveObstruction(date);
  await aboveObstruction(save);
  await save.click();
  await expect(page.locator('#naryadQueueListArea .card')).toHaveCount(1);

  await page.evaluate(()=>{
    window.setTestViewportHeight(innerHeight);
    naryadQueue=Array.from({length:15},(_,i)=>({
      id:String(i+1),date:currentTicketDate,createdAt:currentTicketDate+' 09:00',
      done:false,text:i===0?'Довгий останній наряд\n'+'Повтор синтетичної примітки.\n'.repeat(80):'Вигаданий наряд '+(i+1)
    }));
  });
  await page.locator('#modalCloseBtn').click();
  await page.locator('#naryadQueueBtn').click();
  const cards=page.locator('#naryadQueueListArea .card');
  await expect(cards).toHaveCount(15);
  await expect(cards.last()).toContainText('Довгий останній наряд');
  await page.locator('#modalBody').evaluate(el=>{el.scrollTop=el.scrollHeight;});
  for(const className of ['done','create','edit','reschedule','delete']){
    await aboveObstruction(cards.last().locator('.naryad-queue-'+className+'-btn'));
  }
  await cards.last().locator('.naryad-queue-delete-btn').click();
  await expect(page.getByRole('dialog',{name:'Прибрати наряд з черги?'})).toBeVisible();
  await page.locator('[data-modal-cancel]').click();
  expect(await page.evaluate(()=>naryadQueue.length)).toBe(15);
});
