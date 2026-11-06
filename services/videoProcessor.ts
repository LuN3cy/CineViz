import type {AnalysisData,FrameData,Shot} from '../types';
import {detectBrowserCuts,type BrowserCutReport} from './browserCutDetector';
import {colorFromRGB} from './colorMath';
const check=(signal?:AbortSignal)=>{if(signal?.aborted)throw new DOMException('Aborted','AbortError');};
async function mediaReady(video:HTMLVideoElement,signal?:AbortSignal){
 await new Promise<void>((resolve,reject)=>{
  const cleanup=()=>{video.removeEventListener('loadeddata',ready);video.removeEventListener('error',fail);signal?.removeEventListener('abort',abort);};
  const ready=()=>{cleanup();resolve();};const fail=()=>{cleanup();reject(new Error('浏览器无法播放此视频，请转为 MP4/H.264 后重试。'));};const abort=()=>{cleanup();reject(new DOMException('Aborted','AbortError'));};
  video.addEventListener('loadeddata',ready,{once:true});video.addEventListener('error',fail,{once:true});signal?.addEventListener('abort',abort,{once:true});video.load();
 });
}
async function seek(video:HTMLVideoElement,time:number,signal?:AbortSignal){
 check(signal);const target=Math.max(0,Math.min(time,video.duration-.0001));if(video.readyState>=2 && Math.abs(video.currentTime-target)<.00001)return;
 await new Promise<void>((resolve,reject)=>{
  const cleanup=()=>{video.removeEventListener('seeked',done);video.removeEventListener('error',fail);signal?.removeEventListener('abort',abort);clearTimeout(timer);};
  const done=()=>{cleanup();resolve();};const fail=()=>{cleanup();reject(new Error('视频画面读取失败'));};const abort=()=>{cleanup();reject(new DOMException('Aborted','AbortError'));};
  const timer=setTimeout(()=>{cleanup();reject(new Error('读取画面超时，请重试或换用 MP4 视频。'));},15000);
  video.addEventListener('seeked',done,{once:true});video.addEventListener('error',fail,{once:true});signal?.addEventListener('abort',abort,{once:true});video.currentTime=target;
 });
}
export const processVideo=async(file:File,onProgress:(progress:number)=>void,signal?:AbortSignal,_fileSize=0,edlCuts?:number[]):Promise<AnalysisData>=>{
 check(signal);let detection:BrowserCutReport|undefined;
 if(edlCuts===undefined)detection=await detectBrowserCuts(file,p=>onProgress(p*.85),signal);
 check(signal);const video=document.createElement('video');const url=URL.createObjectURL(file);video.src=url;video.muted=true;video.playsInline=true;video.preload='auto';
 try{
  await mediaReady(video,signal);check(signal);const duration=video.duration;if(!Number.isFinite(duration)||duration<=0)throw new Error('视频时长无效');
  const cuts=[0,...(edlCuts || detection!.cuts)].filter(t=>Number.isFinite(t)&&t>=0&&t<duration).sort((a,b)=>a-b).filter((t,i,a)=>i===0||t-a[i-1]>1e-6);
  const canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw new Error('无法读取视频画面');
  const shots:Shot[]=[];const representativeFrames:FrameData[]=[];
  for(let i=0;i<cuts.length;i++){
   check(signal);const start=cuts[i],end=cuts[i+1]??duration;if(end-start<.00001)continue;const mid=(start+end)/2;
   await seek(video,mid,signal);ctx.drawImage(video,0,0,320,180);const rgba=ctx.getImageData(0,0,320,180).data;const color=colorFromRGB(rgba,mid,4);representativeFrames.push(color);
   shots.push({id:shots.length+1,startTime:start,endTime:end,duration:end-start,thumbnail:canvas.toDataURL('image/jpeg',.7),dominantColor:color.hex});
   onProgress(85+15*(i+1)/cuts.length);
  }
  const frames=detection?.colorFrames.length?detection.colorFrames:representativeFrames;
  const lengths=shots.map(s=>s.duration).sort((a,b)=>a-b);const n=lengths.length;const msl=n ? n%2 ? lengths[Math.floor(n/2)] : (lengths[n/2-1]+lengths[n/2])/2 :0;
  const cuttingDensity=[];for(let t=0;t<duration;t+=2){const start=Math.max(0,t-10),end=Math.min(duration,t+10);const count=shots.filter(s=>s.startTime>start&&s.startTime<end).length;cuttingDensity.push({time:t,density:count/(end-start)*60});}
  return {fileName:file.name,duration,shots,frames,asl:n?duration/n:0,msl,cuttingDensity,palette:[...shots].filter(s=>s.duration>1).sort((a,b)=>b.duration-a.duration).slice(0,10).map(s=>({color:s.dominantColor,thumbnail:s.thumbnail})),polarData:frames.map(f=>({time:f.time,hue:f.hue,saturation:f.saturation,color:f.hex})),
   analysisMethod:detection?'ONNX 实验引擎 · 全帧切点检测':'EDL 导入',analysisStatus:detection?'experimental':'external',
   analysisNote:detection?'切点逐帧检测；色彩约每0.5秒采样，平均RGB代表色。单例验证不代表通用准确率认证。':'切点以EDL为准；色彩使用每个镜头的中间代表帧。',
   detection:detection?{modelId:detection.manifest.id,frameCount:detection.video.frameCount,engine:'ONNX Runtime Web / WASM / 1 thread',totalWallMs:detection.totalWallMs,initMs:detection.initMs,inferenceMs:detection.inferenceMs,sourceFrameIndices:detection.frameIndices,sourcePts:detection.frameIndices.map(i=>detection!.pts[i]),ptsLayout:'per-cut'}:undefined};
 }finally{video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(url);}
};
