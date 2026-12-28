'use strict';
const {test,expect,gotoApp}=require('./app-test');

async function assertGrid(group){
  await expect(group).toBeVisible();
  const data=await group.evaluate(el=>{
    const rows=[...el.querySelectorAll(':scope > .btn')].filter(b=>b.getClientRects().length);
    const r=rows.map(b=>{const v=b.getBoundingClientRect(),s=getComputedStyle(b);return {w:v.width,h:v.height,x:v.x,y:v.y,r:v.right,b:v.bottom,overflow:b.scrollWidth>b.clientWidth+1||b.scrollHeight>b.clientHeight+1,radius:s.borderRadius,padding:s.padding,font:s.fontSize};});
    const box=el.getBoundingClientRect(),style=getComputedStyle(el);
    return {r,box:{x:box.left,r:box.right},gap:parseFloat(style.columnGap),rowGap:parseFloat(style.rowGap),display:style.display};
  });
  const {r,box,gap,rowGap}=data;
  expect(r.length).toBeGreaterThan(1);
  expect(data.display).toBe('grid');
  for(let i=0;i<r.length;i++){
    const cell=r[i], first=r[0];
    expect(Math.abs(cell.w-first.w)).toBeLessThan(1);
    expect(Math.abs(cell.h-first.h)).toBeLessThan(1);
    expect(cell.radius).toBe(first.radius);
    expect(cell.padding).toBe(first.padding);
    expect(cell.font).toBe(first.font);
    expect(cell.overflow).toBe(false);
    expect(cell.x).toBeGreaterThanOrEqual(box.x-1);
    expect(cell.r).toBeLessThanOrEqual(box.r+1);
    if(i%2===1){
      expect(Math.abs(cell.y-r[i-1].y)).toBeLessThan(1);
      expect(Math.abs(cell.x-r[i-1].r-gap)).toBeLessThan(1);
    }else if(i>0){
      expect(Math.abs(cell.y-r[i-2].b-rowGap)).toBeLessThan(1);
      expect(Math.abs(cell.x-first.x)).toBeLessThan(1);
    }
  }
}
test('peer action groups remain symmetric on real dispatcher and ticket cards in all themes',async({page,appEnv})=>{
  await gotoApp(page,appEnv.url);
  await page.context().setOffline(true);
  await page.evaluate(()=>{
    const base={...blankTicketObject(),id:'qa-linked-ticket',date:currentTicketDate,time:'09:00',type:'Ремонт',city:'Тестове',street:'Тестова',house:'3',address:'Тестова 3',geoLink:'https://maps.google.com/?q=48,35',content:'Синтетична заявка'};
    tickets=[base];naryadQueue=[
      {id:'qa-1',text:'Тестовий наряд',createdAt:currentTicketDate+' 09:00',date:currentTicketDate,done:false},
      {id:'qa-2',text:'Виконано, є зв’язок',createdAt:currentTicketDate+' 09:01',date:currentTicketDate,done:true,completedDay:currentTicketDate,ticketId:base.id},
      {id:'qa-3',text:'Виконано без зв’язку',createdAt:currentTicketDate+' 09:02',date:currentTicketDate,done:true,completedDay:currentTicketDate},
      {id:'qa-4',text:'Незакритий зі зв’язком',createdAt:currentTicketDate+' 09:03',date:currentTicketDate,done:false,ticketId:base.id}
    ];renderTicketsScreen();
  });
  for(const theme of ['light','dark','winter']){
    await page.evaluate(t=>{settings.theme=t==='light'?'light':'dark';settings.winterThemeEnabled=t==='winter';applyTheme();},theme);
    for(const width of [320,360,412]){
      await page.setViewportSize({width,height:740});
      await page.locator('#naryadQueueBtn').click();
      const groups=page.locator('.naryad-action-grid');
      await expect(groups).toHaveCount(4);
      for(const group of await groups.all()){
        const data=await group.evaluate(el=>{
          const rows=[];
          for(const b of el.querySelectorAll(':scope > .btn')){
            const r=b.getBoundingClientRect();let row=rows.find(row=>Math.abs(row[0].y-r.y)<1);
            if(!row){row=[];rows.push(row);}
            row.push({w:r.width,h:r.height,x:r.x,y:r.y,right:r.right,bottom:r.bottom,overflow:b.scrollWidth>b.clientWidth+1||b.scrollHeight>b.clientHeight+1,cls:b.className});
          }
          const box=el.getBoundingClientRect();
          return {rows,box:{x:box.x,right:box.right},active:el.classList.contains('naryad-actions-active'),linked:!!el.querySelector('.naryad-queue-edit-ticket-btn'),gap:parseFloat(getComputedStyle(el).columnGap),rowGap:parseFloat(getComputedStyle(el).rowGap)};
        });
        expect(data.rows.map(r=>r.length)).toEqual(data.active?(data.linked?[2,3,1]:[2,3]):data.linked?[2,2]:[3]);
        const first=data.rows[0][0],del=data.rows.flat().find(r=>r.cls.includes('naryad-queue-delete-btn'));
        expect(del).toBeDefined();
        if(data.active){
          expect(data.rows[0].map(x=>x.cls).join(' ')).toContain('naryad-queue-create-btn');
          expect(data.rows[1][0].cls).toContain('naryad-queue-edit-btn');
          expect(data.rows[1][1].cls).toContain('naryad-queue-reschedule-btn');
          expect(data.rows[1][2].cls).toContain('naryad-queue-delete-btn');
        }
        for(const [j,row] of data.rows.entries()){
          expect(Math.abs(row[0].x-data.box.x)).toBeLessThan(1);
          expect(Math.abs(row.at(-1).right-data.box.right)).toBeLessThan(1);
          if(j)expect(Math.abs(row[0].y-data.rows[j-1][0].bottom-data.rowGap)).toBeLessThan(1);
          for(const [i,cell] of row.entries()){
            expect(Math.abs(cell.w-row[0].w)).toBeLessThan(1);
            expect(Math.abs(cell.h-first.h)).toBeLessThan(1);
            expect(cell.h).toBeGreaterThanOrEqual(40);
            expect(cell.overflow).toBe(false);
            if(i)expect(Math.abs(cell.x-row[i-1].right-data.gap)).toBeLessThan(1);
          }
        }
      }
      await expect(page.locator('.naryad-action-grid .naryad-queue-delete-btn')).toHaveCount(4);
      await page.locator('#modalCloseBtn').click();
      // Use the actual production ticket-card renderer, keeping synthetic data separate.
      await page.evaluate(()=>openModal('Синтетичні дії',renderTicketCard(tickets[0])));
      await assertGrid(page.locator('#modalBody .tc-actions'));
      await page.locator('#modalCloseBtn').click();
      // Other callers of the common CSS contract: intentionally long/short labels
      // and mixed btn/btn-sm styles must obey the same geometry.
      const callers=['abonent-action-grid','home-passport-actions','node-detail-actions','tools-network-preview-actions','tools-offline-download-actions','ticket-photo-actions','cable-history-actions','ticket-view-actions'];
      await page.evaluate(list=>openModal('Сітки дій',list.map(c=>'<div class="'+c+'">'+['Дія','Відкрити довгу примітку','Перенести','Редагувати заявку'].map((label,i)=>'<button type="button" class="btn '+(i%2?'btn-sm':'')+'">'+label+'</button>').join('')+'</div>').join('')),callers);
      for(const cls of callers)await assertGrid(page.locator('#modalBody .'+cls));
      await page.locator('#modalCloseBtn').click();
    }
  }
});
