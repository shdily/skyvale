import assert from 'node:assert/strict';

/** Play through the same visible command buttons as the user, never adjust combat state. */
export async function petRounds(page,report,photo,exercise=false) {
  const dialog=page.getByRole('dialog',{name:'精灵对战'});
  const start=async()=>{
    const approach=page.locator('.world__interact-prompt').filter({hasText:/迎战|挑战|交战/}).first();
    if(await approach.isVisible()) await approach.tap();
    else await page.locator('.adventure-controls__strike').tap();
    await dialog.waitFor({timeout:9000});
  };
  const ready=async()=>page.locator('.duel[aria-busy=false]').waitFor({timeout:14000});
  if(!await dialog.isVisible()) await start();
  const frames=[];
  (report.duels??=[]).push(frames);
  if(exercise) {
    await page.waitForTimeout(700);
    await photo('duel-start');
    const before=await dialog.innerText();
    assert.equal(await dialog.locator('[data-skill=resonance]').isDisabled(),true);
    await page.waitForTimeout(1600);
    assert.equal(await dialog.innerText(),before);
    await dialog.getByRole('button',{name:'撤离',exact:true}).tap();
    await dialog.getByRole('button',{name:'继续战斗'}).tap();
    const swap=dialog.getByRole('button',{name:'换宠'});
    if(await swap.isEnabled()){
      await swap.tap();
      await photo('duel-team');
      await dialog.locator('.duel__team button:enabled').first().tap();
      await ready();
      assert.equal(await dialog.getAttribute('data-turn'),'2');
      await photo('duel-swap');
    }
    await dialog.getByRole('button',{name:'撤离',exact:true}).tap();
    await dialog.getByRole('button',{name:'撤离战斗'}).tap();
    await dialog.waitFor({state:'hidden'});
    await page.waitForTimeout(450);
    await start();
    assert.equal(await dialog.getAttribute('data-turn'),'1');
  }
  for(let i=0;i<52;i++) {
    await ready();
    const turn=Number(await dialog.getAttribute('data-turn'));
    const result=await dialog.getAttribute('data-result');
    const info=await dialog.locator('.duel__report').innerText();
    const frame={turn,result,info,heads:await dialog.locator('header').innerText()};
    frames.push(frame);
    if(photo) await photo('duel-'+String(i+1).padStart(2,'0'));
    assert.notEqual(result,'lost',JSON.stringify(frame));
    if(result==='won'){
      await dialog.getByRole('button',{name:'继续净化'}).tap();
      await dialog.waitFor({state:'hidden'});
      return i;
    }
    if(result==='replace') await dialog.locator('.duel__team button:enabled').first().tap();
    else {
      const options=info.includes('崩潮重压')?['shelter','resonance','signature','pulse']:['resonance','signature','pulse'];
      for (const move of options) {
        const button=dialog.locator('[data-skill='+move+']');
        if(await button.isEnabled()){frame.move=move;await button.tap();break;}
      }
    }
    await page.waitForFunction(t=>{
      const e=document.querySelector('.duel');
      return e?.ariaBusy==='true' || Number(e?.dataset.turn)>t;
    },turn,{timeout:5500});
    await ready();
    assert.equal(Number(await dialog.getAttribute('data-turn')),turn+(result==='replace'?0:1));
  }
  throw Error('turn limit');
}
