// Runs inside Ego. Use a temporary, agent-created tab, never navigate a draft.
async function checkDouyinIdentity(task, expected) {
  const browser=await taskSpace(task.id);
  const space=(await listTaskSpaces()).find(it=>it.id===browser.spaceId);
  if(space?.profileId!==expected.profileId || space.name!==task.name)
    return {ok:false,reason:'抖音任务空间与指定资料不符'};
  const page=await browser.newPage();
  let close=true;
  try {
    try {
      await page.goto('https://creator.douyin.com/creator-micro/home');
    } catch(error) {
      if(error.name!=='PageNavigationTimeoutError' && !/page.goto timed out/.test(error.message)) throw error;
    }
    const {createHash}=await import('node:crypto');
    for(let n=0;n<16;n++){
      const actual=await page.evaluate(()=>{
        if(location.origin!=='https://creator.douyin.com'||location.pathname!=='/creator-micro/home')return null;
        const rows=document.body.innerText.split('\n').map(s=>s.trim()).filter(s=>/^抖音号\s*[:：]/.test(s));
        if(rows.length!==1)return null;
        return rows[0].match(/^抖音号\s*[:：]\s*([^\s]+)$/)?.[1]||null;
      });
      if(actual) return createHash('sha256').update(actual).digest('hex')===expected.idHash
        ? {ok:true} : {ok:false,reason:'登录的抖音号与选定账号不一致，未操作投稿页'};
      await new Promise(r=>setTimeout(r,500));
    }
    return {ok:false,reason:'无法核实当前抖音号，请在对应资料中确认登录'};
  } catch(error) {
    close=false;
    throw error;
  } finally {
    if(close) await page.close();
  }
}
