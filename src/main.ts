import * as web from '@typegpu/kit/web';
import {createScene} from './simulation/scene.ts';
import type {BrushStroke} from './simulation/brush.ts';
import {createInstrument} from './instrument/instrument.ts';
import {cachedForecast,FORECAST_REFRESH_MS} from './weather/cache.ts';
import {searchPlaces} from './weather/forecast.ts';
import './style.css';
const canvas=document.querySelector<HTMLCanvasElement>('#world')!,search=document.querySelector<HTMLInputElement>('#search')!,error=document.querySelector<HTMLOutputElement>('#error')!;
const ui=createInstrument();let epoch=0,hold=false,frames=0,start=performance.now(),sample=start,sampleFrames=0,request:AbortController|null=null,searchRequest:AbortController|null=null,queryTimer=0,refreshTimer=0;
let userChose=false;
const showGraphicsError=(e:unknown)=>{error.hidden=false;error.value='Pixether requires a browser and device with working WebGPU support. Try updating your browser or enabling hardware acceleration.';console.error(e)};
let brushLast:[number,number]|null=null,activePointer:number|null=null;
let press:{id:string;x:number;y:number}|null=null;
let strike:[number,number]|null=null,lastStrike=0;
const pending:BrushStroke[]=[];
const queue=(from:[number,number],to:[number,number])=>{if(ui.brush>=0&&pending.length<64)pending.push({from,to,matter:ui.brush,radius:ui.brush===0?24:ui.brush===21?24:12})};
async function refresh(){
  request?.abort();clearTimeout(refreshTimer);
  if(document.hidden)return;
  const ac=new AbortController();request=ac;
  let delay=FORECAST_REFRESH_MS;
  try{
    const old=ui.conditions().mode;
    const {data,at}=await cachedForecast(ui.place,ac.signal);
    if(ac.signal.aborted)return;
    ui.forecast(data);
    if(old!==ui.conditions().mode)epoch++;
    delay=Math.max(1000,FORECAST_REFRESH_MS-(Date.now()-at));
  }catch{if(!ac.signal.aborted)ui.error('FORECAST UNAVAILABLE')}
  finally{
    if(request===ac){
      request=null;
      if(!ac.signal.aborted&&!document.hidden)refreshTimer=window.setTimeout(refresh,delay);
    }
  }
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){clearTimeout(refreshTimer);request?.abort();request=null}
  else void refresh();
});
function openSearch(){ui.search('');search.hidden=false;search.value='';search.focus()}
function closeSearch(){searchRequest?.abort();clearTimeout(queryTimer);search.hidden=true;ui.closeSearch()}
search.addEventListener('input',()=>{const q=search.value.trim();ui.search(q);clearTimeout(queryTimer);searchRequest?.abort();if(q.length<2)return;queryTimer=window.setTimeout(async()=>{const ac=new AbortController();searchRequest=ac;try{const r=await searchPlaces(q,ac.signal);if(!ac.signal.aborted)ui.found(r)}catch{if(!ac.signal.aborted)ui.searchFailed()}},200)});
function choose(i:number){if(ui.choose(i)){userChose=true;closeSearch();refresh()}}
search.addEventListener('keydown',e=>{if(e.key==='Escape')closeSearch();if(e.key==='Enter')choose(ui.resultIndex);if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();ui.cycle(e.key==='ArrowDown'?1:-1)}});
function activate(id:string){
  if(id==='search'){openSearch();return}
  if(id==='close-search'){closeSearch();return}
  if(id==='tilt'){void toggleTilt();return}
  if(id==='search-prev'||id==='search-next'){ui.cycle(id==='search-next'?1:-1);search.focus();return}
  if(id.startsWith('result:')){choose(Number(id.slice(7)));return}
  const action=ui.action(id);if(action==='location'){closeSearch();refresh();epoch++}if(action==='weather'||action==='reset'||action==='page')epoch++;
}
function strikeAt(x:number,y:number,direction?:number){
  lastStrike=performance.now();
  const point:[number,number]=[x,y];
  if(ui.brush===100){
    ui.smash(x,y,true);
    // Leave a small molten impact, then draw one bright leader and two
    // thinner forks using the real emissive material (HRC sees every branch).
    if(pending.length>30)return;
    pending.push({from:point,to:point,matter:100,radius:22});
    const bend=Math.min(110,Math.max(18,y*.18)),side=x>innerWidth*.5?-1:1;
    const nodes:[number,number][]=[[x+side*bend,4]];
    const segments=12;
    for(let j=1;j<=segments;j++){
      const t=j/segments,curve=side*bend*(1-t)*(1+Math.sin(t*Math.PI)*.85);
      const jitter=(Math.random()-.5)*Math.min(28,y*.13);
      nodes.push([j===segments?x:x+curve+jitter,y*t]);
    }
    for(let j=1;j<nodes.length;j++)pending.push({from:nodes[j-1],to:nodes[j],matter:101,radius:2.7});
    for(const [start,dir] of [[4,-side],[8,side]]){
      const origin=nodes[start];let prev=origin;
      const length=Math.min(105,Math.max(20,y*.25));
      for(let j=1;j<=4;j++){
        const t=j/4;
        const next:[number,number]=[origin[0]+dir*length*t*.65+(Math.random()-.5)*12,Math.min(y,origin[1]+length*t)];
        pending.push({from:prev,to:next,matter:102,radius:Math.max(0.8,2.0-t)});prev=next;
      }
    }
    // A compact molten core and a few hot droplets. Never overwrites
    // protected tablet cells, and does not turn the entire blast into lava.
    pending.push({from:point,to:point,matter:103,radius:7});
    for(let j=0;j<3;j++){
      const a=Math.PI+j*Math.PI/2+(Math.random()-.5)*.6;
      const p:[number,number]=[x+Math.cos(a)*9,y+Math.sin(a)*9];
      pending.push({from:p,to:p,matter:103,radius:2.5});
    }
  }else if(!ui.smash(x,y,false,direction))queue(point,point);
}
canvas.addEventListener('pointerdown',e=>{
  if(e.button!==0||activePointer!==null)return;
  const h=ui.hit(e.clientX,e.clientY);
  activePointer=e.pointerId;canvas.setPointerCapture(e.pointerId);
  if(h){press={id:h.id,x:e.clientX,y:e.clientY};return}
  if(ui.searching)closeSearch();
  if(ui.brush===21||ui.brush===100){strike=[e.clientX,e.clientY];strikeAt(...strike);return;}
  if(!ui.start(e.clientX,e.clientY)&&ui.brush>=0&&!ui.solidAt(e.clientX,e.clientY)){brushLast=[e.clientX,e.clientY];queue(brushLast,brushLast)}
});
canvas.addEventListener('pointermove',e=>{
  canvas.style.cursor=ui.moving?'grabbing':ui.hit(e.clientX,e.clientY)?'pointer':(ui.brush===21||ui.brush===100)?'crosshair':ui.solidAt(e.clientX,e.clientY)?'grab':ui.brush>=0?'crosshair':'default';
  if(activePointer!==e.pointerId)return;
  if(strike){
    if(ui.brush===21){const dx=e.clientX-strike[0],dy=e.clientY-strike[1],dist=Math.hypot(dx,dy);if(dist>=10){const n=Math.min(6,Math.floor(dist/10)),a=Math.atan2(dy,dx),from=strike;for(let j=1;j<=n;j++)strikeAt(from[0]+dx*j/n,from[1]+dy*j/n,a);strike=[e.clientX,e.clientY]}}else strike=[e.clientX,e.clientY];return
  }
  if(press&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>7){const p=press;press=null;if(ui.brush===21||ui.brush===100){strike=[e.clientX,e.clientY];strikeAt(...strike)}else ui.start(p.x,p.y)}
  if(ui.moving)ui.drag(e.clientX,e.clientY);
  else if(brushLast){const to:[number,number]=[e.clientX,e.clientY];queue(brushLast,to);brushLast=to}
});
function stop(e:PointerEvent){
  if(activePointer!==e.pointerId)return;
  const p=press;press=null;activePointer=null;brushLast=null;strike=null;ui.stop();
  if(p&&e.type==='pointerup'&&Math.hypot(e.clientX-p.x,e.clientY-p.y)<=7)activate(p.id);
}
canvas.addEventListener('pointerup',stop);canvas.addEventListener('pointercancel',stop);canvas.addEventListener('lostpointercapture',stop);
let lastWheel=0;
canvas.addEventListener('wheel',e=>{if(Math.abs(e.deltaY)<10||performance.now()-lastWheel<350)return;if(ui.scroll(e.deltaY)){epoch++;e.preventDefault();lastWheel=performance.now()}},{passive:false});
window.addEventListener('resize',()=>{ui.layout();epoch++;if(ui.searching)closeSearch()});
if(import.meta.env.DEV){(window as any).__pixetherHold=(v:boolean)=>{hold=v};(window as any).__pixetherPreview=(mode:string)=>{ui.previewForTest(mode);epoch++};(window as any).__pixetherTilt=(x:number,y:number)=>{ui.setTilt(true);ui.tilt(x,y)};(window as any).__pixetherUI=()=>({...ui.state(),frames,error:error.hidden?'':error.value,averageFps:(frames-1)*1000/Math.max(1,performance.now()-start)})}
window.addEventListener('keydown',e=>{if(ui.searching)return;if(e.key.toLowerCase()==='r'){ui.layout();epoch++;ui.action('cancel-brush')}if(e.key==='Escape')ui.action('cancel-brush')});
// The browser owns permission for location and motion sensors.
let orientationOrigin:{beta:number;gamma:number}|null=null;
function orientation(e:DeviceOrientationEvent){
  if(e.beta==null||e.gamma==null)return;
  orientationOrigin??={beta:e.beta,gamma:e.gamma};
  ui.tilt((e.gamma-orientationOrigin.gamma)/28,(e.beta-orientationOrigin.beta)/28);
}
let motion=false;
async function toggleTilt(){
  if(motion){motion=false;window.removeEventListener('deviceorientation',orientation);ui.setTilt(false);return}
  const C=window.DeviceOrientationEvent as typeof DeviceOrientationEvent&{requestPermission?:()=>Promise<string>};
  if(!C){ui.error('TILT NOT SUPPORTED');return}
  try{if(C.requestPermission&&await C.requestPermission()!=='granted'){ui.error('MOTION PERMISSION DENIED');return;}orientationOrigin=null;window.addEventListener('deviceorientation',orientation);motion=true;ui.setTilt(true)}catch{}
}
refresh();
if(navigator.geolocation)navigator.geolocation.getCurrentPosition(position=>{
  if(userChose||ui.searching)return;
  const {latitude,longitude}=position.coords;
  ui.setPlace({name:'Current location',latitude,longitude,admin1:'LOCAL FORECAST'});
  refresh();epoch++;
},()=>{}, {timeout:8000,maximumAge:300000});
const input={advance(dt:number){ui.step(dt);if(strike&&ui.brush===100&&performance.now()-lastStrike>400)strikeAt(...strike);if(brushLast&&!pending.length)queue(brushLast,brushLast)},polygons:ui.polygons,conditions:ui.conditions,epoch:()=>epoch,hold:()=>hold,strokes:()=>pending.splice(0,64),glyphs:()=>ui.glyphs,revision:()=>ui.revision,dioramas:ui.dioramas,takeBroken:ui.takeBroken,damage:ui.damage};
web.host((root,surface)=>{root.device.addEventListener('uncapturederror',e=>{showGraphicsError(e.error)});return createScene(root,surface,input)},{canvas,onError(e){showGraphicsError(e)},attach(stage){if(import.meta.env.DEV)(window as any).__pixetherInspect=()=>stage.scene.inspect();return{destroy(){if(import.meta.env.DEV)delete (window as any).__pixetherInspect}}},onFrame(){if(!frames)start=performance.now();frames++;sampleFrames++;const now=performance.now();if(now-sample>=1000){sample=now;sampleFrames=0}}});
