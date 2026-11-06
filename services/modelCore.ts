import * as ort from 'onnxruntime-web/wasm';
import wasmUrl from '../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url';
import mjsUrl from '../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url';

export interface ModelManifest {
  schema: string; id: string; status: string; source: string;
  channelOrder: 'RGB' | 'BGR'; inputSize: number; window: number; threshold: number;
  backbone: {url: string; sha256: string}; temporal: {url: string; sha256: string};
}
export interface CutScores { scores: number[]; mad: number[]; pts: number[]; frameIndices: number[]; cuts: number[]; initMs: number; inferenceMs: number; manifest: ModelManifest; }
const abortCheck = (signal?: AbortSignal) => { if (signal?.aborted) throw new DOMException('Aborted', 'AbortError'); };
async function verifiedAsset(base: string, asset: {url: string; sha256: string}) {
  const response = await fetch(new URL(asset.url, base));
  if (!response.ok) throw new Error(`模型文件不可用（${response.status}）`);
  const bytes = await response.arrayBuffer();
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))).map(v => v.toString(16).padStart(2,'0')).join('');
  if (digest !== asset.sha256) throw new Error('模型文件校验失败，请重新下载模型');
  return bytes;
}
export class LocalCutModel {
  private backbone!: ort.InferenceSession;
  private temporal!: ort.InferenceSession;
  private states: ort.Tensor[] = [];
  private features: Float32Array[] = [];
  private previous?: Uint8Array;
  private scores: number[] = [];
  private mad: number[] = [];
  private pts: number[] = [];
  private inferenceMs = 0;
  private initMs = 0;
  manifest!: ModelManifest;
  async load(base?: string) {
    const started = performance.now();
    const root = new URL(base || `${import.meta.env.BASE_URL}models.local/`, self.location.href).href;
    const response = await fetch(new URL('manifest.json', root));
    if (!response.ok || !response.headers.get('content-type')?.includes('json')) throw new Error('本地实验模型尚未配置。请安装模型包，或使用 EDL 导入切点。');
    this.manifest = await response.json();
    if (this.manifest.inputSize !== 96 || this.manifest.window !== 7) throw new Error('不兼容的模型配置');
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: mjsUrl };
    const assets = await Promise.all([verifiedAsset(root,this.manifest.backbone),verifiedAsset(root,this.manifest.temporal)]);
    this.backbone = await ort.InferenceSession.create(assets[0],{executionProviders:['wasm'],graphOptimizationLevel:'all'});
    try { this.temporal = await ort.InferenceSession.create(assets[1],{executionProviders:['wasm'],graphOptimizationLevel:'all'}); }
    catch (e) { await this.backbone.release(); throw e; }
    this.states = [new ort.Tensor('float32',new Float32Array(128),[1,1,1,128]), new ort.Tensor('float32',new Float32Array(128),[1,1,1,128])];
    this.initMs = performance.now()-started;
  }
  async pushRGB(rgb: Uint8Array, pts: number, signal?: AbortSignal) {
    abortCheck(signal);
    const started = performance.now();
    const tensor = new Float32Array(96*96*3);
    let difference = 0;
    for (let i=0;i<rgb.length;i+=3) {
      const reverse = this.manifest.channelOrder === 'BGR';
      tensor[i] = Math.fround(Math.fround(rgb[i+(reverse?2:0)] * Math.fround(1/127.5))-1);
      tensor[i+1] = Math.fround(Math.fround(rgb[i+1] * Math.fround(1/127.5))-1);
      tensor[i+2] = Math.fround(Math.fround(rgb[i+(reverse?0:2)] * Math.fround(1/127.5))-1);
      if (this.previous) for (let c=0;c<3;c++) difference += Math.abs(rgb[i+c]-this.previous[i+c]);
    }
    this.previous = rgb;
    this.mad.push(this.pts.length ? difference/rgb.length : 0); this.pts.push(pts);
    const input = new ort.Tensor('float32',tensor,[1,96,96,3]);
    const outputs = await this.backbone.run({data:input}); input.dispose();
    const feature = new Float32Array(outputs[this.backbone.outputNames[0]].data as Float32Array);
    Object.values(outputs).forEach(t=>t.dispose());
    await this.pushFeature(feature);
    this.inferenceMs += performance.now()-started;
  }
  private async pushFeature(feature: Float32Array) {
    this.features.push(feature);
    // ByteNN retains both GRU states across overlapping windows. Resetting them changes cuts.
    if (this.features.length < 8) return;
    const data = new Float32Array(128*7);
    for (let j=0;j<128;j++) for(let k=0;k<7;k++) data[j*7+k]=this.features[k+1][j];
    const input = new ort.Tensor('float32',data,[1,128,1,7]);
    const results = await this.temporal.run({data:input,'GRU_8/initial_state':this.states[0],'GRU_11/initial_state':this.states[1]});
    input.dispose(); this.states.forEach(t=>t.dispose());
    const names = this.temporal.outputNames;
    this.scores.push(Number(results[names[0]].data[0]));results[names[0]].dispose();
    this.states=[results[names[1]],results[names[2]]];this.features.shift();
  }
  // Numerical validation only: same native preprocessed features, without decoder differences.
  async validateFeatures(features: Float32Array, progress?: (n:number)=>void) {
    for(let i=0;i<features.length/128;i++){await this.pushFeature(features.slice(i*128,(i+1)*128));if(i%128===0)progress?.(i);}
    return this.scores.slice();
  }
  result(): CutScores {
    const frameIndices: number[]=[];let rising=false;
    for(let i=1;i+1<this.scores.length;i++){
      const p=this.scores[i];rising=rising || this.scores[i-1]<p;
      if(p>this.scores[i+1] && rising){
        if(p>this.manifest.threshold){
          const cut=4+i;let shifted=cut;
          if(Math.abs(p-this.scores[i-1])<.1 && this.mad[cut]>2*this.mad[cut-1])shifted=cut-1;
          else if(Math.abs(p-this.scores[i+1])<.1 && this.mad[cut+1]<2*this.mad[cut+2])shifted=cut+1;
          const firstNewFrame=shifted+1;
          if(firstNewFrame>0 && firstNewFrame<this.pts.length)frameIndices.push(firstNewFrame);
        }
        rising=false;
      }
    }
    return {scores:this.scores.slice(),mad:this.mad.slice(),pts:this.pts.slice(),frameIndices,cuts:frameIndices.map(i=>this.pts[i]),initMs:this.initMs,inferenceMs:this.inferenceMs,manifest:this.manifest};
  }
  async dispose() {this.states.forEach(t=>t.dispose());await this.backbone?.release();await this.temporal?.release();}
}
