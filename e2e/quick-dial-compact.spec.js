'use strict';
const {test,expect,gotoApp}=require('./app-test');

test('quick dial stays tappable in two compact mobile columns',async({page,appEnv})=>{
  await page.setViewportSize({width:320,height:740});
  const errors=await gotoApp(page,appEnv.url);
  await page.evaluate(()=>{
    settings.quickDialContacts=[
      {name:'Оля',phone:'+380 67 111 22 33'},
      {name:'Диспетчер Олександр Великий',phone:'+380 67 222 33 44'},
      {name:'Марія',phone:'+380 67 333 44 55'},
      {name:'Черговий майстер',phone:'+380 67 444 55 66'}
    ];
    renderQuickDialButtons();
  });

  const card=page.locator('#quickDialCard');
  const links=card.locator('#quickDialButtons > a');
  await expect(card).toBeVisible();
  await expect(card).toContainText('Швидкий набір');
  await expect(card).not.toContainText('Номери з Налаштувань');
  await expect(links).toHaveCount(4);
  await expect(links.nth(0)).toHaveAttribute('href','tel:+380671112233');
  await expect(links.nth(1)).toContainText('Диспетчер Олександр Великий');
  const boxes=await links.evaluateAll(nodes=>nodes.map(node=>{
    const rect=node.getBoundingClientRect();
    return {x:rect.x,y:rect.y,width:rect.width,height:rect.height};
  }));
  expect(boxes[0].y).toBe(boxes[1].y);
  expect(boxes[2].y).toBe(boxes[3].y);
  expect(boxes[2].y).toBeGreaterThan(boxes[0].y);
  expect(Math.abs(boxes[0].width-boxes[1].width)).toBeLessThan(1);
  expect(Math.abs(boxes[0].height-boxes[1].height)).toBeLessThan(1);
  expect(boxes.every(box=>box.height>=44)).toBe(true);
  expect(await card.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('footer actions stay symmetric between ticket list and actual quick dial in all mobile themes',async({page,context,appEnv})=>{
  await context.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/,r=>r.abort());
  await gotoApp(page,appEnv.url);
  await page.evaluate(()=>{
    tickets=Array.from({length:20},(_,i)=>({...blankTicketObject(),id:'footer-'+i,date:currentTicketDate,time:'10:00',type:'Ремонт',clientName:'Synthetic '+i,content:'Synthetic record '+i}));
    settings.quickDialContacts=[{name:'Тест 1',phone:'+380000000001'},{name:'Тест 2',phone:'+380000000002'}];
    renderTicketsScreen();renderQuickDialButtons();
  });
  for(const width of [320,360,412]){
    await page.setViewportSize({width,height:740});
    for(const theme of ['light','dark','winter']){
      await page.evaluate(theme=>{settings.theme=theme==='light'?'light':'dark';settings.winterThemeEnabled=theme==='winter';applyTheme();},theme);
      await page.locator('.ticket-view-actions').evaluate(el=>el.scrollIntoView({block:'center'}));
      const layout=await page.evaluate(()=>{
        const list=document.getElementById('ticketList').getBoundingClientRect(),actions=document.querySelector('.ticket-view-actions').getBoundingClientRect(),dial=document.getElementById('quickDialCard').getBoundingClientRect();
        const targets=[document.getElementById('showVizitkaBtn'),document.getElementById('ticketViewModeBtn')];
        const [a,b]=targets.map(el=>el.getBoundingClientRect());
        return {footer:actions.top>=list.bottom+9&&dial.top>=actions.bottom+9,
          equal:Math.abs(a.width-b.width)<1&&Math.abs(a.height-b.height)<1&&a.top===b.top,
          accessible:targets.every(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),
          noOverflow:document.querySelector('main.screens').scrollWidth<=document.querySelector('main.screens').clientWidth};
      });
      expect(layout,{message:width+' '+theme}).toEqual({footer:true,equal:true,accessible:true,noOverflow:true});
    }
  }
});
