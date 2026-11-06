/// <reference lib="webworker" />
import { LocalCutModel } from './modelCore';
import { decodeMp4RGB } from './mp4Frames';
import {colorFromRGB} from './colorMath';
import type {FrameData} from '../types';
self.onmessage=async(event:MessageEvent<{file:File;modelBase?:string}>)=>{
  const model=new LocalCutModel();const started=performance.now();
  try{
    self.postMessage({type:'progress',value:0});await model.load(event.data.modelBase);self.postMessage({type:'progress',value:2});
    const colorFrames:FrameData[]=[];let lastColor=-Infinity;
    const video=await decodeMp4RGB(event.data.file,async(rgb,pts)=>{if(pts-lastColor>=.49){colorFrames.push(colorFromRGB(rgb,pts));lastColor=pts;}await model.pushRGB(rgb,pts);},n=>self.postMessage({type:'progress',value:2+n*.98}));
    self.postMessage({type:'result',result:{...model.result(),video,colorFrames,totalWallMs:performance.now()-started}});
  }catch(e){self.postMessage({type:'error',message:e instanceof Error?e.message:String(e)});}
  finally{await model.dispose();}
};
