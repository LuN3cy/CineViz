import type {FrameData} from '../types';
export function colorFromRGB(data:Uint8Array|Uint8ClampedArray,time:number,stride=3):FrameData{
 let r=0,g=0,b=0,n=0;for(let i=0;i<data.length;i+=stride){r+=data[i];g+=data[i+1];b+=data[i+2];n++;}
 r=Math.floor(r/n);g=Math.floor(g/n);b=Math.floor(b/n);const max=Math.max(r,g,b),min=Math.min(r,g,b),delta=max-min;let hue=0;
 if(delta){if(max===r)hue=((g-b)/delta+(g<b?6:0))*60;else if(max===g)hue=((b-r)/delta+2)*60;else hue=((r-g)/delta+4)*60;}
 return {time,hue,saturation:max?delta/max*100:0,brightness:max/255*100,hex:'#'+[r,g,b].map(v=>v.toString(16).padStart(2,'0')).join('')};
}
