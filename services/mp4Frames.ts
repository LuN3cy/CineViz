import { createFile, DataStream } from 'mp4box';
export interface DecodedInfo { frameCount:number; duration:number; width:number; height:number; decodeWallMs:number; }
const check = (signal?:AbortSignal) => {if(signal?.aborted)throw new DOMException('Aborted','AbortError');};
export async function decodeMp4RGB(file:File, onFrame:(rgb:Uint8Array,pts:number)=>Promise<void>, onProgress?:(n:number)=>void, signal?:AbortSignal):Promise<DecodedInfo> {
  if(typeof VideoDecoder==='undefined')throw new Error('当前浏览器不支持逐帧解码，请使用新版 Chrome/Edge，或导入 EDL。');
  const started=performance.now();const mp4=createFile();
  let track:any;let decoder:VideoDecoder|undefined;let failure:Error|undefined;let outputChain=Promise.resolve();let pending=0;let frameCount=0;let firstPts:number|undefined;let lastPts=-Infinity;let lastEnd=0;
  const canvas=new OffscreenCanvas(96,96);const ctx=canvas.getContext('2d',{willReadFrequently:true,alpha:false});
  if(!ctx)throw new Error('无法建立视频分析画面');ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='low';
  const samples:any[]=[];
  mp4.onError=(message:any)=>{failure=new Error(`MP4 读取失败：${message}`);};
  mp4.onReady=(info:any)=>{
    track=info.videoTracks[0];if(!track){failure=new Error('文件中没有视频轨道');return;}
    const entry=(mp4.getTrackById(track.id) as any).mdia.minf.stbl.stsd.entries[0];let description:Uint8Array|undefined;
    for(const key of ['avcC','hvcC','vpcC','av1C'])if(entry[key]){const stream=new DataStream();entry[key].write(stream);description=new Uint8Array(stream.buffer.slice(8));break;}
    decoder=new VideoDecoder({
      error:e=>{failure=e;},
      output:frame=>{
        if(failure||signal?.aborted){frame.close();return;}
        const rawPts=frame.timestamp/1e6;firstPts ??=rawPts;const pts=rawPts-firstPts;
        if(pts<lastPts){failure=new Error('解码帧的时间顺序异常，已停止分析');frame.close();return;}lastPts=pts;lastEnd=pts+(frame.duration||0)/1e6;
        ctx.drawImage(frame,0,0,96,96);frame.close();const rgba=ctx.getImageData(0,0,96,96).data;const rgb=new Uint8Array(96*96*3);
        for(let i=0,j=0;i<rgba.length;i+=4){rgb[j++]=rgba[i];rgb[j++]=rgba[i+1];rgb[j++]=rgba[i+2];}
        pending++;outputChain=outputChain.then(async()=>{check(signal);await onFrame(rgb,pts);frameCount++;onProgress?.(Math.min(99,Math.round(frameCount/track.nb_samples*100)));}).catch(e=>{failure=e;}).finally(()=>{pending--;});
      }
    });
    try {decoder.configure({codec:track.codec,codedWidth:track.video.width,codedHeight:track.video.height,description,hardwareAcceleration:'prefer-hardware'});mp4.setExtractionOptions(track.id,null,{nbSamples:32});mp4.start();}
    catch(e){failure=e instanceof Error?e:new Error(String(e));}
  };
  mp4.onSamples=(_id:any,_user:any,part:any[])=>{samples.push(...part);};
  async function drain(){
    while(samples.length){
      check(signal);if(failure)throw failure;
      while(decoder && (decoder.decodeQueueSize>12||pending>24)){await new Promise(r=>setTimeout(r,0));check(signal);if(failure)throw failure;}
      const sample=samples.shift();decoder!.decode(new EncodedVideoChunk({type:sample.is_sync?'key':'delta',timestamp:Math.round(sample.cts/sample.timescale*1e6),duration:Math.round(sample.duration/sample.timescale*1e6),data:sample.data}));
      mp4.releaseUsedSamples(track.id,sample.number+1);
    }
  }
  try{
    const chunkSize=8*1024*1024;
    for(let offset=0;offset<file.size;offset+=chunkSize){check(signal);const buffer=await file.slice(offset,offset+chunkSize).arrayBuffer() as ArrayBuffer & {fileStart:number};buffer.fileStart=offset;mp4.appendBuffer(buffer);await drain();}
    mp4.flush();await drain();if(failure)throw failure;if(!decoder||!track)throw new Error('暂不支持此容器，请使用 MP4/MOV，或通过 EDL 导入切点。');
    await decoder.flush();await outputChain;check(signal);if(failure)throw failure;if(frameCount<2)throw new Error('解码帧不足');
    return {frameCount,duration:Math.max(lastEnd,track.duration/track.timescale),width:track.video.width,height:track.video.height,decodeWallMs:performance.now()-started};
  }finally{mp4.stop();if(decoder?.state!=='closed')decoder?.close();samples.length=0;}
}
