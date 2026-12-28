'use strict';
const path=require('node:path');
const {test,expect,gotoApp,waitServiceWorkerCacheReady}=require('./app-test');

const longTag='Довгий синтетичний тег для перевірки перенесення та НерозривнийІдентифікаторВигаданогоЗавдання';
const city='Вигадане місто';
const street='Довга вулиця Випробувальна Набережна біля навчального полігону';
const notification='Синтетичне повідомлення. Заявку збережено локально. Запис зміни в локальному журналі не підтверджено. Звільніть місце й перевірте чергу перед закриттям застосунку.';

async function setup(page,appEnv,width,height){
  await page.setViewportSize({width,height});
  await gotoApp(page,appEnv.url);
  await waitServiceWorkerCacheReady(page);
  await page.context().setOffline(true);
  await page.evaluate(({longTag,city,street})=>{
    settings.tags=[longTag];
    settings.masters=[];
    settings.cities=[city];
    settings.streets={[city]:[street]};
    tickets=Array.from({length:12},(_,i)=>({
      ...blankTicketObject(),id:'layout-'+i,date:currentTicketDate,time:'10:'+String(i).padStart(2,'0'),
      type:i%2?'Інше':'Ремонт',city,street,house:'123',address:street+' 123',
      otherNote:'Синтетична нотатка',content:'Синтетична заявка',payment:'Готівка',sum:660,tags:[longTag]
    }));
    renderTicketsScreen();
  },{longTag,city,street});
}

async function scaleText(page){
  await page.evaluate(()=>{
    const nodes=[...document.querySelectorAll('body *')].filter(node=>node instanceof HTMLElement);
    const sizes=nodes.map(node=>parseFloat(getComputedStyle(node).fontSize));
    nodes.forEach((node,i)=>{if(sizes[i])node.style.fontSize=sizes[i]*1.3+'px';});
  });
}

async function screenshot(page,name){
  if(process.env.MT_VISUAL_SCREENSHOTS)await page.screenshot({path:path.join(process.env.MT_VISUAL_SCREENSHOTS,name),animations:'disabled'});
}

for(const [width,height] of [[320,640],[360,720],[412,915]]){
  test('compact search and its buttons stay on one row at '+width+'px',async({page,appEnv})=>{
    await setup(page,appEnv,width,height);
    await page.evaluate(()=>{tickets.find(ticket=>ticket.id==='layout-0').content='Синтетичний маркер Орбіта';});
    const row=page.locator('.search-row');
    const input=row.locator('#searchInput');
    const geometry=await row.locator(':scope > *').evaluateAll(elements=>elements.map(element=>{
      const {left,right,top,width,height}=element.getBoundingClientRect();
      return {id:element.id,left,right,top,width,height};
    }));
    expect(geometry.map(item=>item.id)).toEqual(['searchInput','filterToggleBtn','addrNavToggleBtn','calendarToggleBtn','reportToggleBtn']);
    expect(geometry[0].width).toBeGreaterThan(0);
    expect(geometry.at(-1).right).toBeLessThanOrEqual(width);
    for(let i=1;i<geometry.length;i++){
      expect(geometry[i].top).toBe(geometry[0].top);
      expect(geometry[i].width).toBe(width<=412?38:44);
      expect(geometry[i].height).toBe(44);
      expect(geometry[i].left-geometry[i-1].right).toBe(width<=412?4:8);
    }

    await input.fill('Орбіта');
    const cards=page.locator('#ticketList .ticket-card');
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toHaveAttribute('data-id','layout-0');
    if(width===320)await screenshot(page,'Master-Tracker-runtime-9180-search-320.png');
    await input.clear();
    await expect(cards).toHaveCount(12);
    await row.locator('#filterToggleBtn').click();
    await expect(page.locator('#tagFilterPanel')).toBeVisible();
  });
}

for(const width of [320,360,412,1024]){
  test('floating action, navigation and tag wrapping at '+width+'px',async({page,appEnv})=>{
    await setup(page,appEnv,width,width===320?640:width===360?720:width===412?915:800);
    await page.locator('.ticket-card[data-id="layout-0"] .tc-expand-btn').click();
    await page.locator('#filterToggleBtn').click();
    if(width===360)await scaleText(page);
    const chipGeometry=await page.evaluate(()=>{
      const nav=document.querySelector('nav.tabbar');
      const buttons=[...nav.querySelectorAll('button')];
      const boxes=buttons.map(button=>button.getBoundingClientRect());
      const labels=buttons.map(button=>button.querySelector('.tab-label'));
      const chips=[...document.querySelectorAll('#tagFilterChips .chip,.tc-tags .chip')].filter(chip=>chip.getBoundingClientRect().width>0);
      return {
        fullWidth:boxes[0].left>=0&&boxes.at(-1).right<=innerWidth,
        equal:Math.max(...boxes.map(r=>r.width))-Math.min(...boxes.map(r=>r.width))<1&&boxes.every(r=>r.height===boxes[0].height),
        readable:labels.every(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1),
        chips:chips.length>=2&&chips.every(el=>el.getBoundingClientRect().right<=innerWidth&&el.scrollWidth<=el.clientWidth+1),
        noScroll:document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth+1
      };
    });
    expect(chipGeometry).toEqual({fullWidth:true,equal:true,readable:true,chips:true,noScroll:true});

    await page.locator('#filterToggleBtn').click();
    await expect(page.locator('.ticket-card[data-id="layout-0"] .tc-expand-btn')).toHaveCSS('min-height','44px');
    if(width===360){
      await page.locator('.ticket-card[data-id="layout-0"] .tc-tags').evaluate(el=>el.scrollIntoView({block:'center'}));
      await screenshot(page,'Master-Tracker-runtime-9179-list-large.png');
    }
    const add=page.locator('#screen-tickets #addTicketFab');
    const floating=await add.evaluate(button=>{
      const screen=document.querySelector('main.screens');
      const rect=()=>button.getBoundingClientRect().toJSON();
      const style=getComputedStyle(button);
      screen.scrollTop=0;
      const start=rect();
      screen.scrollTop=160;
      const end=rect();
      const hit=document.elementFromPoint(end.x+end.width/2,end.y+end.height/2);
      return {
        scroll:screen.scrollTop,
        fixed:start.x===end.x&&start.y===end.y,
        position:style.position,
        right:innerWidth-end.right,
        bottom:innerHeight-end.bottom,
        height:end.height,
        radius:style.borderRadius,
        clickable:button.contains(hit)
      };
    });
    expect(floating).toEqual({scroll:160,fixed:true,position:'fixed',right:16,bottom:82,height:50,radius:'999px',clickable:true});

    await page.locator('#ticketViewModeBtn').click();
    await expect(page.locator('#ticketViewModeBtn')).toHaveAttribute('aria-pressed','true');
    await add.click();
    await expect(page.getByRole('dialog',{name:'Оберіть тип заявки'})).toBeVisible();
    const close=page.getByRole('button',{name:'Закрити',exact:true});
    await close.click({trial:true});
    expect((await close.boundingBox()).width).toBeGreaterThanOrEqual(44);
    expect((await close.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await close.click();
    await expect(add).toBeVisible();
  });
}

test('street tray clears on blur and a long notification leaves controls clickable',async({page,appEnv})=>{
  await setup(page,appEnv,320,640);
  await page.locator('#addTicketFab').click();
  await page.locator('.ticket-type-pick-btn[data-type="Ремонт"]').click();
  const add=page.locator('#addTicketFab');
  await expect(add).toBeHidden();
  await page.locator('#f_city').fill(city);
  await page.locator('#citySuggestions button').first().click();
  await page.locator('#f_street').fill(street.slice(0,30));
  const tray=page.locator('#streetSuggestions');
  await expect(tray).toBeVisible();
  const shifts=page.locator('[data-tab="shifts"]');
  expect((await tray.boundingBox()).y+(await tray.boundingBox()).height).toBeLessThan((await shifts.boundingBox()).y);
  await shifts.click({trial:true});
  await screenshot(page,'Master-Tracker-runtime-9179-address-320.png');
  await page.locator('#f_street').press('Tab');
  if(await tray.isVisible())await page.keyboard.press('Tab');
  await expect(tray).toBeHidden();
  await page.locator('#f_street').focus();
  await tray.locator('button').first().click();
  await expect(page.locator('#f_street')).toHaveValue(street);
  await expect(tray).toBeHidden();

  await page.locator('#f_callFee').fill('660');
  await page.locator('#f_payment').selectOption('');
  await page.locator('#saveTicketBtn').click();
  const payment=page.locator('#f_payment');
  const error=page.locator('#ticketPaymentError');
  await expect(payment).toBeFocused();
  await expect(payment).toHaveAttribute('aria-invalid','true');
  await expect(error).toBeVisible();
  await expect(page.locator('#toastRoot')).not.toContainText('Оберіть спосіб оплати');
  await scaleText(page);
  await screenshot(page,'Master-Tracker-runtime-9179-payment-320.png');
  await payment.selectOption('Готівка');
  await expect(error).toBeHidden();
  await expect(payment).not.toHaveAttribute('aria-invalid','true');

  const image=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=80;canvas.height=60;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#3a7275';ctx.fillRect(0,0,80,60);
    return canvas.toDataURL().split(',')[1];
  });
  const chooserPromise=page.waitForEvent('filechooser');
  await page.locator('#photoGalleryBtn').click();
  const chooser=await chooserPromise;
  await chooser.setFiles([1,2,3].map(n=>({name:'synthetic-'+n+'.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')})));
  await expect(page.locator('#ticketPhotoCount')).toHaveText('3/3');
  const removes=page.locator('#photoPreviewWrap .photo-remove');
  const boxes=await Promise.all([0,1,2].map(i=>removes.nth(i).boundingBox()));
  expect(boxes.every((box,i)=>box.width>=44&&box.height>=44&&boxes.every((other,j)=>i===j||!(box.x<other.x+other.width&&box.x+box.width>other.x&&box.y<other.y+other.height&&box.y+box.height>other.y)))).toBe(true);
  await removes.nth(1).click();
  await expect(page.locator('#ticketPhotoCount')).toHaveText('2/3');
  await page.locator('#saveTicketBtn').click();
  await expect(page.locator('#screen-tickets')).toBeVisible();

  const hit=await page.evaluate(message=>{
    const root=document.querySelector('#toastRoot');
    root.replaceChildren();
    showToast(message,5000);
    const toast=root.lastElementChild;
    const button=document.querySelector('.ticket-card[data-id="layout-4"] .goto-profile-btn');
    button.scrollIntoView({block:'center'});
    const main=document.querySelector('main');
    const r=button.getBoundingClientRect(),t=toast.getBoundingClientRect();
    main.scrollTop+=r.top+r.height/2-(t.top+t.height/2);
    const buttonNow=button.getBoundingClientRect();
    const left=Math.max(buttonNow.left,t.left),right=Math.min(buttonNow.right,t.right);
    const y=(Math.max(buttonNow.top,t.top)+Math.min(buttonNow.bottom,t.bottom))/2;
    return {overlap:right>left&&y>=buttonNow.top&&y<=buttonNow.bottom&&y>=t.top&&y<=t.bottom,
      target:button.contains(document.elementFromPoint((left+right)/2,y)),
      fits:t.left>=0&&t.right<=innerWidth};
  },notification);
  expect(hit).toEqual({overlap:true,target:true,fits:true});
});

test('toast fits the visible viewport with keyboard, all themes and compact widths',async({page,appEnv})=>{
  await setup(page,appEnv,320,640);
  await page.locator('#addTicketFab').click();
  await page.locator('.ticket-type-pick-btn[data-type="Ремонт"]').click();
  for(const width of [320,360,412]){
    for(const theme of ['light','dark','winter']){
      await page.setViewportSize({width,height:720});
      await page.locator('#f_client').focus();
      const message=notification+' '+('Нерозривний'.repeat(5));
      await page.evaluate(({theme,message})=>{
        settings.theme=theme==='light'?'light':'dark';
        settings.winterThemeEnabled=theme==='winter';
        applyTheme();
        document.querySelector('#toastRoot').replaceChildren();
        showToast(message,30000);
      },{theme,message});
      for(const height of [720,342]){
        // Keyboard emulation via real Chromium viewport resize, with a focused input.
        await page.setViewportSize({width,height});
        await page.locator('#f_client').evaluate(el=>el.focus({preventScroll:true}));
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
        const result=await page.evaluate(()=>{
          const toast=document.querySelector('#toastRoot .toast'),r=toast.getBoundingClientRect(),v=visualViewport;
          const overlap=[...document.querySelectorAll('#saveTicketBtn,.fab,.tabbar')].some(node=>{
            const b=node.getBoundingClientRect();
            return b.height>0&&b.width>0&&b.bottom>r.top&&r.bottom>b.top&&b.left<r.right&&r.left<b.right;
          });
          return {theme:document.documentElement.dataset.holiday||document.documentElement.dataset.theme,
            focused:document.activeElement.id,text:toast.textContent,wrap:r.height>55,
            fits:r.left>=0&&r.right<=v.width&&r.top>=v.offsetTop&&r.bottom<=v.offsetTop+v.height,
            full:toast.scrollWidth<=toast.clientWidth&&toast.scrollHeight<=toast.clientHeight,
            passThrough:getComputedStyle(toast).pointerEvents==='none',overlap};
        });
        expect(result,JSON.stringify({width,height,theme})).toEqual({theme,focused:'f_client',text:message,
          wrap:true,fits:true,full:true,passThrough:true,overlap:false});
      }
    }
  }
});
