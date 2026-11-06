import type {FrameData} from '../types';
import type { CutScores } from './modelCore';
import type { DecodedInfo } from './mp4Frames';
export type BrowserCutReport = CutScores & {video:DecodedInfo;colorFrames:FrameData[];totalWallMs:number};
export function detectBrowserCuts(file:File,onProgress:(p:number)=>void,signal?:AbortSignal):Promise<BrowserCutReport>{
  return new Promise((resolve,reject)=>{
    if(signal?.aborted){reject(new DOMException('Aborted','AbortError'));return;}
    const worker=new Worker(new URL('./cut.worker.ts',import.meta.url),{type:'module'});
    const cleanup=()=>{worker.terminate();signal?.removeEventListener('abort',onAbort);};
    const onAbort=()=>{cleanup();reject(new DOMException('Aborted','AbortError'));};
    signal?.addEventListener('abort',onAbort,{once:true});
    worker.onmessage=e=>{
      if(e.data.type==='progress')onProgress(e.data.value);
      else if(e.data.type==='result'){cleanup();resolve(e.data.result);}
      else if(e.data.type==='error'){cleanup();reject(new Error(e.data.message));}
    };
    worker.onerror=e=>{cleanup();reject(new Error(e.message||'本地分析引擎加载失败'));};
    const modelBase=new URL(import.meta.env.VITE_CINECUT_MODEL_BASE || `${import.meta.env.BASE_URL}models.local/`,window.location.href).href;
    worker.postMessage({file,modelBase});
  });
}
