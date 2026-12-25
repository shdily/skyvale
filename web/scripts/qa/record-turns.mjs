import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {join} from 'node:path';
import assert from 'node:assert/strict';

// Record the browser compositor, including the real controls. This run is
// deliberately separate from frame timing and HDR readback measurements.
export async function recordTurns(page,out,id) {
  const client=await page.context().newCDPSession(page);
  const frames=[];
  const capture=({metadata,data,sessionId})=>{
    frames.push([metadata.timestamp,Buffer.from(data,'base64')]);
    void client.send('Page.screencastFrameAck',{sessionId}).catch(()=>{});
  };
  client.on('Page.screencastFrame',capture);
  await client.send('Page.startScreencast',{format:'jpeg',quality:95,everyNthFrame:1});
  await page.waitForTimeout(580);
  return async()=>{
    await page.waitForTimeout(620);
    await client.send('Page.stopScreencast');
    client.off('Page.screencastFrame',capture);
    await client.detach();
    assert.ok(frames.length>=12);
    const encoder=spawn(process.env.FFMPEG_PATH??'ffmpeg',[
      '-v','error','-y','-f','image2pipe','-framerate','30','-c:v','mjpeg','-i','pipe:0',
      '-an','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-c:v','libx264','-preset','veryfast','-crf','16','-pix_fmt','yuv420p',
      '-movflags','+faststart',join(out,id+'.mp4')
    ],{windowsHide:true,stdio:['pipe','ignore','inherit']});
    const done=once(encoder,'close');
    const seconds=frames.at(-1)[0]-frames[0][0];
    assert.ok(seconds>0 && seconds<60);
    // Preserve wall-clock duration including slow presents and held poses.
    for(let i=0,k=0;i<Math.round(seconds*30);i++){
      while(k+1<frames.length && frames[k+1][0]-frames[0][0]<=i/30) k++;
      if(!encoder.stdin.write(frames[k][1]))await once(encoder.stdin,'drain');
    }
    encoder.stdin.end();
    assert.equal((await done)[0],0);
    return {seconds,captures:frames.length};
  };
}
