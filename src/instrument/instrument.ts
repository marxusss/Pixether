import Matter from 'matter-js';
import type {Diorama} from '../simulation/dioramas.ts';
import type {Polygon} from '../simulation/cave.ts';
import {conditions,description,modeOf,seattle,sunPosition,forecastAt,type Forecast,type Mode,type Place} from '../weather/forecast.ts';
const {Bodies,Body,Bounds,Collision,Query,Engine,Composite,Vertices}=Matter;
type Rect={x:number;y:number;w:number;h:number};
export type Glyph={text?:string;x:number;y:number;size:number;weight:number;angle:number;align:CanvasTextAlign;width?:number;height?:number;accent?:boolean;native?:boolean};
type Panel={id:string;rect:Rect;tone:number;body:Matter.Body;movable:boolean;outline:{x:number;y:number}[];chips:{x:number;y:number;r:number;a:number}[]};
type Hit={id:string;rect:Rect;label:string;angle?:number};
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
const brushNames=['ROCK','WATER','SNOW','LAVA','PICKAXE','BOLT','ERASE'];
const brushIds=[1,3,2,4,21,100,0];
export function createInstrument(){
  let forecast:Forecast|null=null,place:Place=seattle,preview:Mode|null=null,night=false,fahrenheit=true,mph=true,notice='',query='',searchStatus='',searching=false,results:Place[]=[],resultIndex=0,brush=-1,page=0,locked=false,selected=0,playing=false,playElapsed=0,playback=false,tiltEnabled=false,tiltX=0,tiltY=0;
  const engine=Engine.create({gravity:{x:0,y:0,scale:0},positionIterations:18,velocityIterations:12,constraintIterations:5,enableSleeping:false});
  let grab:{x:number;y:number;lx:number;ly:number}|null=null;
  let panels:Panel[]=[],hits:Hit[]=[],glyphs:Glyph[]=[],dioramas:Diorama[]=[],broken:Polygon[]=[],revision=0,scale=1,ox=0,oy=0,mobile=false;
  let dragging:Panel|null=null;
  let arena:Rect={x:0,y:0,w:0,h:0};
  const toScreen=(r:Rect):Rect=>({x:ox+r.x*scale,y:oy+r.y*scale,w:r.w*scale,h:r.h*scale});
  const rect=(x:number,y:number,w:number,h:number):Rect=>({x,y,w,h});
  function panel(id:string,r:Rect,tone=1,movable=true){
    const s=toScreen(r),body=Bodies.rectangle(s.x+s.w/2,s.y+s.h/2,s.w,s.h,{isStatic:!movable,frictionAir:.15,friction:.10,restitution:0,slop:.015,chamfer:{radius:Math.max(2,5*scale)}});
    Composite.add(engine.world,body);
    const p:Panel={id,rect:s,tone,body,movable,outline:body.vertices.map(v=>({x:v.x-body.position.x,y:v.y-body.position.y})),chips:[]};panels.push(p);return p;
  }
  function local(p:Panel,x:number,y:number){
    const a=p.body.angle,dx=x*scale-p.rect.w/2,dy=y*scale-p.rect.h/2;
    return {x:p.body.position.x+dx*Math.cos(a)-dy*Math.sin(a),y:p.body.position.y+dx*Math.sin(a)+dy*Math.cos(a)};
  }
  function text(p:Panel,value:string,x:number,y:number,size=14,weight=500,align:CanvasTextAlign='left',accent=false){
    const at=local(p,x,y);glyphs.push({text:value,x:at.x,y:at.y,size:size*scale,weight,angle:p.body.angle,align,accent,native:!['hourly','daily'].includes(p.id)&&((!mobile&&(size>=32||p.id==='current'&&size>=18||['location','wind','humidity','precip'].includes(p.id)&&size>=18&&value.length<=18||p.id==='daily'&&size>=14&&x===18))||mobile&&size>=32&&value.length<=12)});
  }
  function bar(p:Panel,x:number,y:number,w:number,h:number,accent=false){
    const at=local(p,x+w/2,y+h/2);glyphs.push({x:at.x,y:at.y,size:0,weight:0,angle:p.body.angle,align:'center',width:w*scale,height:h*scale,accent,native:!mobile&&h>=4});
  }
  function mini(p:Panel,x:number,y:number,w:number,h:number,code:number,day=true,kind='weather',strength=1,direction=0,terrain=0,solar?:{sunX:number;sunY:number;solar?:number}){
    const at=local(p,x+w/2,y+h/2);
    dioramas.push({x:at.x,y:at.y,w:w*scale,h:h*scale,angle:p.body.angle,mode:modeOf(code),day,kind,strength,direction,terrain,seed:Math.abs(Math.round(place.latitude*137+place.longitude*311)),...solar});
  }
  function button(p:Panel,id:string,label:string,x:number,y:number,w:number,h:number,active=false,fontSize=13){
    const a=local(p,x+w/2,y+h/2);hits.push({id,label,angle:p.body.angle,rect:{x:a.x-w*scale/2,y:a.y-h*scale/2,w:w*scale,h:h*scale}});
    const tool=id.startsWith('brush:');
    if(tool){
      const pict=['\uE000','\uE001','\uE002','\uE003','\uE004','\uE005','\uE006'][brushIds.indexOf(Number(id.slice(6)))]??'';
      const size=mobile?12:17;
      text(p,pict,x+w/2,y+h*.28,size,700,'center',active);
      text(p,label,x+w/2,y+h*.72,mobile?10:12,650,'center',active);
      if(active)bar(p,x+w*.22,y+h-2,w*.56,2,true);
      if(x>10)bar(p,x,y+5,0.8,h-10,false);
    }else{
      if(active)bar(p,x+w*.24,y+h-4,w*.52,1.4,true);
      text(p,label,x+w/2,y+h/2,Math.min(fontSize,(w-12)/Math.max(1,label.length)/.78),650,'center',active||id.startsWith('page:'));
    }
  }
  function target(p:Panel,id:string,x:number,y:number,w:number,h:number){const a=local(p,x+w/2,y+h/2);hits.push({id,label:'',angle:p.body.angle,rect:{x:a.x-w*scale/2,y:a.y-h*scale/2,w:w*scale,h:h*scale}})}
  const temp=(n:unknown)=>n==null?'—':Math.round(fahrenheit?Number(n)*1.8+32:Number(n))+'°';
  const num=(n:unknown)=>n==null?'—':String(Math.round(Number(n)));
  const terrainFor=(key:string,index:number)=>((Array.from(key).reduce((hash,ch)=>(Math.imul(hash,31)+ch.charCodeAt(0))>>>0,17)+index)%3);
  const icon=(code:number,isDay=true)=>{const m=modeOf(code);return m==='clear'?(isDay?'☀':'☾'):m==='rainy'?'☂':m==='snowy'?'❄':m==='foggy'?'≋':m==='thunderstorm'?'ϟ':'☁'};
  function layout(){
    mobile=innerWidth<700||innerHeight>innerWidth;
    const W=mobile?390:1440,H=mobile?844:900;
    scale=Math.min(innerWidth/W,innerHeight/H);ox=(innerWidth-W*scale)/2;oy=(innerHeight-H*scale)/2;
    dragging=null;grab=null;broken=[];Composite.clear(engine.world,false);panels=[];
    if(mobile){
      panel('location',rect(14,15,362,72),2);
      panel('tools',rect(14,96,362,36),3);
      if(page===0){
        panel('current',rect(14,141,362,218),2);
        panel('hourly',rect(14,368,362,74),3);
        panel('daily',rect(14,451,362,74),4);
        panel('wind',rect(14,534,171,93),3);panel('humidity',rect(205,534,171,93),4);
        panel('precip',rect(14,636,362,79),1);
      }else panel(page===1?'hourly':'daily',rect(14,141,362,574),page===1?3:4);
      panel('controls',rect(14,724,362,88),3);
    }else{
      panel('tools',rect(956,24,364,48),3);
      panel('location',rect(120,24,420,100),2);
      if(page===0){
        panel('current',rect(120,150,1200,210),2);
        panel('hourly',rect(120,374,596,242),3);
        panel('daily',rect(732,374,588,242),4);
        panel('wind',rect(120,630,384,105),3);
        panel('humidity',rect(520,630,384,105),4);
        panel('precip',rect(920,630,400,105),1);
      }else panel(page===1?'hourly':'daily',rect(120,150,1200,585),page===1?3:4);
      panel('controls',rect(120,750,1200,76),3);
    }
    arena={x:5,y:5,w:innerWidth-10,h:innerHeight-10};
    const w=innerWidth,h=innerHeight;
    Composite.add(engine.world,[Bodies.rectangle(w/2,-45,w+200,100,{isStatic:true}),Bodies.rectangle(w/2,h+45,w+200,100,{isStatic:true}),Bodies.rectangle(-45,h/2,100,h+200,{isStatic:true}),Bodies.rectangle(w+45,h/2,100,h+200,{isStatic:true})]);
    rebuild();
  }
  function rebuild(){
    glyphs=[];hits=[];dioramas=[];
    const c=forecast?.current,h=forecast?.hourly,d=forecast?.daily;
    const hourlyIndex=Math.max(0,h?.time.findIndex(t=>t>=String(c?.time).slice(0,13)+':00')??0);
    const forecastDetail=page===1&&h?(playback?forecastAt(forecast!,Math.min(h.time.length-1,hourlyIndex+selected)):forecast):null;
    for(const p of panels){
      const w=p.rect.w/scale,hh=p.rect.h/scale;
      switch(p.id){
        case 'tools':{
          const labels=[['unit',fahrenheit?'°F':'°C'],['wind-unit',mph?'MPH':'KM/H'],['reset','RESET'],...(mobile?[['tilt',tiltEnabled?'TILT ON':'TILT']]:[['lock',locked?'LOCKED':'MOVE']])];
          const bw=(w-12)/labels.length;
          labels.forEach(([id,label],j)=>button(p,id,label,6+j*bw,2,bw,hh-4,id==='unit'||id==='wind-unit'||id==='lock'&&locked||id==='tilt'&&tiltEnabled,mobile?11:13));
          break;}
        case 'location':
          if(searching){
            text(p,(query||'TYPE A CITY').slice(0,25)+'_',15,18,13,650,'left',true);
            button(p,'close-search','X',w-35,2,30,27);
            if(results.length){
              const result=results[resultIndex];
              button(p,'result:'+resultIndex,result.name.slice(0,24),8,31,w-80,hh-35);
              button(p,'search-prev','<',w-68,31,28,hh-35);
              button(p,'search-next','>',w-35,31,28,hh-35);
            }else text(p,query.length>=2?(searchStatus||'SEARCHING...'):'ENTER A CITY',15,hh-17,12,500);
          }else{
            target(p,'search',0,0,w,hh);
            text(p,'LOCATION',18,14,11,650,'left',true);
            const label=place.name==='Current location'?'Near you':place.name.length>28?place.name.slice(0,27)+'…':place.name;
            const font=Math.min(mobile?26:40,(w-36)/Math.max(1,label.length)/.96);
            text(p,label,18,mobile?34:46,font,750);
            text(p,notice||[place.admin1,place.country].filter(Boolean).join(', ').slice(0,mobile?35:52),18,hh-13,mobile?10:12,500);
            text(p,'SEARCH >',w-14,14,10,600,'right',true);
          }break;
        case 'current':{
          const live=conditions(forecast,preview),code=preview?({clear:0,cloudy:3,rainy:63,snowy:73,foggy:45,thunderstorm:95}[preview]):Number(c?.weather_code??3);
          mini(p,10,10,w-20,hh-20,code,night?false:!!live.day,'current',Math.max(.04,live.rain||live.snow||live.cloud*.3),0,0,sunPosition(forecast));
          text(p,'CURRENT',24,27,12,650,'left',true);
          if(w>700){
            text(p,temp(c?.temperature_2m),28,94,64,750);
            text(p,c?description(Number(c.weather_code)):'Loading forecast',w*.25,63,24,650);
            text(p,'H '+temp(d?.temperature_2m_max[0])+' L '+temp(d?.temperature_2m_min[0]),w*.25,98,16,550);
            text(p,'FEELS '+temp(c?.apparent_temperature),w*.25,120,16,550);
          }else{
            text(p,temp(c?.temperature_2m),24,mobile?79:92,mobile?56:68,750);
            text(p,c?description(Number(c.weather_code)):'Loading forecast',24,hh-85,18,650);
            text(p,'H '+temp(d?.temperature_2m_max[0])+' L '+temp(d?.temperature_2m_min[0]),24,hh-60,13,550);
            text(p,'FEELS '+temp(c?.apparent_temperature),w-24,hh-60,13,550,'right');
          }
          break;}
        case 'hourly':{
          const expanded=page===1,compact=mobile&&!expanded;
          text(p,'NEXT 12 HOURS',18,19,compact?11:14,700,'left',true);
          button(p,expanded?'page:0':'page:1',expanded?'BACK':'EXPAND >',w-95,2,90,26);
          if(!h){text(p,'Loading forecast',18,45);break}
          if(expanded&&forecastDetail){
            const k=hourlyIndex+selected,fc=forecastDetail.current,showH=mobile?156:190;
            mini(p,10,31,w-20,showH,Number(fc.weather_code),!!Number(fc.is_day),'current',Math.max(.1,Number(h.precipitation_probability[k]??0)/100),0,0,sunPosition(forecast,String(fc.time)));
            text(p,!playback?'NOW':String(fc.time).slice(11,16),20,47,mobile?10:13,650,'left',true);
            text(p,description(Number(fc.weather_code)),mobile?100:150,47,mobile?12:17,650);
            text(p,temp(fc.temperature_2m),20,mobile?87:94,mobile?25:34,750);
            const detailY=mobile?118:137;
            text(p,'FEELS '+temp(fc.apparent_temperature)+'  RH '+num(fc.relative_humidity_2m)+'%',20,detailY,mobile?11:16,600);
            text(p,'WIND '+num(fc.wind_speed_10m==null?null:Number(fc.wind_speed_10m)*(mph?.621371:1))+' '+(mph?'MPH':'KM/H'),w-20,detailY,mobile?11:16,600,'right');
            text(p,'PRECIP '+(fc.precipitation==null?'—':Number(fc.precipitation).toFixed(1))+' mm  '+num(h.precipitation_probability?.[k])+'%',20,detailY+19,mobile?11:14,600);
            text(p,'GUST '+num(fc.wind_gusts_10m==null?null:Number(fc.wind_gusts_10m)*(mph?.621371:1)),w-20,detailY+19,mobile?11:14,600,'right');
            const bw=(w-20)/4;
            ['<',playing?'PAUSE':'PLAY HOURS','>','NOW'].forEach((label,j)=>button(p,['hour-prev','play','hour-next','live'][j],label,10+j*bw,showH+33,bw,24,j===1&&playing||j===3&&!playback,mobile?10:13));
            for(let j=0;j<12;j++)bar(p,12+j*(w-24)/12,showH+59,(w-24)/12-2,2,j===selected);
            text(p,(playback?'FORECAST '+(selected+1)+'/12':'LIVE CONDITIONS'),w/2,showH+72,mobile?9:11,650,'center',true);
            const y=showH+84,cols=mobile?3:6,cw=(w-20)/cols,rh=(hh-y-8)/Math.ceil(12/cols);
            for(let j=0;j<12;j++){
              const a=hourlyIndex+j;if(!h.time[a])break;
              const x=10+j%cols*cw,yy=y+Math.floor(j/cols)*rh;
              mini(p,x+2,yy+2,cw-4,rh-4,h.weather_code[a],h.is_day[a]===1,'weather',Math.max(.1,Number(h.precipitation_probability[a]??0)/100),0,terrainFor(String(h.time[a]).slice(0,10),j),sunPosition(forecast,String(h.time[a])));
              text(p,j===0?'NOW':String(h.time[a]).slice(11,16),x+cw/2,yy+12,11,700,'center',true);
              text(p,temp(h.temperature_2m[a])+'  '+num(h.precipitation_probability[a])+'%',x+cw/2,yy+rh*.64,mobile?11:16,700,'center');
              if(j===selected)bar(p,x+3,yy+rh-4,cw-6,2,true);
              target(p,'hour:'+j,x,yy,cw,rh);
            }
          }else{
            const cols=compact?3:6,cw=(w-20)/cols,rh=compact?39:(hh-37)/2;
            for(let j=0;j<(compact?3:12);j++){
              const k=hourlyIndex+j;if(!h.time[k])break;const x=10+j%cols*cw,y=29+Math.floor(j/cols)*rh;
              mini(p,x+3,y+3,cw-6,rh-7,h.weather_code[k],h.is_day[k]===1,'weather',Math.max(.1,Number(h.precipitation_probability[k]??50)/100),0,terrainFor(String(h.time[k]).slice(0,10),j),sunPosition(forecast,String(h.time[k])));
              if(compact)text(p,(j===0?'NOW':String(h.time[k]).slice(11,16))+' '+temp(h.temperature_2m[k]),x+cw/2,y+rh*.5,11,700,'center');
              else{text(p,j===0?'NOW':String(h.time[k]).slice(11,16),x+cw/2,y+16,13,650,'center',true);text(p,temp(h.temperature_2m[k]),x+cw/2,y+rh*.53,18,700,'center');text(p,num(h.precipitation_probability[k])+'%',x+cw/2,y+rh*.75,12,600,'center',true);}
              target(p,'hour:'+j,x,y,cw,rh);
            }
          }break;}
        case 'daily':{
          const expanded=page===2,compact=mobile&&!expanded;
          text(p,'7 DAY OUTLOOK',18,19,compact?11:14,700,'left',true);
          button(p,expanded?'page:0':'page:2',expanded?'BACK':'EXPAND >',w-95,2,90,26);
          if(!d){text(p,'Loading forecast',18,45);break}
          const showH=expanded?(mobile?181:210):0;
          if(expanded){
            const j=selected,wind=d.wind_speed_10m_max?.[j],date=String(d.time[j]);
            const label=j===0?'TODAY':new Date(date+'T12:00:00').toLocaleDateString('en',{weekday:'long'}).toUpperCase();
            text(p,label+'  HOURLY',18,43,mobile?13:17,700,'left',true);
            text(p,temp(d.temperature_2m_min[j])+' / '+temp(d.temperature_2m_max[j]),w-18,43,mobile?13:18,700,'right');
            const samples=(h?.time??[]).map((time,k)=>({time:String(time),k})).filter(a=>a.time.startsWith(date+'T'));
            const shown=samples.filter(a=>Number(a.time.slice(11,13))%4===0);
            const cols=mobile?3:6,cw=(w-20)/cols,rh=mobile?56:120;
            shown.slice(0,6).forEach(({time,k},n)=>{
              const x=10+n%cols*cw,y=58+Math.floor(n/cols)*rh;
              mini(p,x+2,y+2,cw-4,rh-5,h!.weather_code[k],h!.is_day[k]===1,'weather',Math.max(.1,Number(h!.precipitation_probability[k]??0)/100),0,terrainFor(date,n),sunPosition(forecast,time));
              text(p,time.slice(11,16),x+cw/2,y+12,mobile?9:12,650,'center',true);
              text(p,temp(h!.temperature_2m[k])+' '+num(h!.precipitation_probability[k])+'%',x+cw/2,y+rh*.59,mobile?10:15,700,'center');
            });
            if(!shown.length)text(p,'HOURLY FORECAST UNAVAILABLE',w/2,90,12,650,'center');
            text(p,'PRECIP '+num(d.precipitation_sum?.[j])+' mm  UV '+num(d.uv_index_max?.[j]),18,showH+13,mobile?9:14,600);
            text(p,'WIND '+num(wind==null?null:Number(wind)*(mph?.621371:1))+' '+(mph?'MPH':'KM/H'),w-18,showH+13,mobile?9:14,600,'right');
            text(p,'SUN '+String(d.sunrise?.[j]??'—').slice(11,16)+' / '+String(d.sunset?.[j]??'—').slice(11,16),18,showH+27,mobile?9:12,600);
          }
          const rows=mobile&&!compact,base=expanded?showH+40:32,available=hh-base-6;
          const large=rows?available/8.35*1.45:available*.57,small=rows?available/8.35:available*.43;
          for(let j=0;j<(compact?3:7);j++){
            const first=j<3,rh=compact?39:first?large:small,span=rows?w-16:(w-16)/(first?3:4);
            const y=base+(compact?0:rows?(first?j*large:3*large+(j-3)*small):first?0:large),mid=y+rh/2,x=8+(rows?0:(first?j:j-3)*span);
            const label=j===0?'TODAY':new Date(d.time[j]+'T12:00:00').toLocaleDateString('en',{weekday:'short'}).toUpperCase();
            mini(p,x+2,y+2,span-4,rh-5,d.weather_code[j],true,'weather',Math.max(.1,Number(d.precipitation_probability_max[j]??50)/100),0,terrainFor(String(d.time[j]).slice(0,7),j),sunPosition(forecast,d.time[j]+'T12:00'));
            if(compact)text(p,label+' '+temp(d.temperature_2m_max[j]),x+span/2,mid,11,700,'center');
            else if(rows){text(p,label,x+12,mid,first?15:12,650);text(p,num(d.precipitation_probability_max[j])+'%',w*.59,mid,12,600,'center',true);text(p,temp(d.temperature_2m_min[j]),w*.79,mid,14,600,'center');text(p,temp(d.temperature_2m_max[j]),w-17,mid,15,700,'right',true);}
            else{text(p,label,x+12,y+17,first?15:12,650);text(p,num(d.precipitation_probability_max[j])+'%',x+span-10,y+17,12,600,'right',true);text(p,temp(d.temperature_2m_min[j])+' / '+temp(d.temperature_2m_max[j]),x+span/2,y+rh*.60,first?18:13,700,'center');}
            if(expanded&&j===selected)bar(p,x+3,y+rh-4,span-6,2,true);
            target(p,'day:'+j,x,y,span,rh);
          }
          break;}
        case 'wind':{
          const speed=Number(c?.wind_speed_10m??0),dir=Number(c?.wind_direction_10m??0),factor=mph?0.621371:1;
          const wind=Math.sin((dir+180)*Math.PI/180)*Math.min(1,speed/90);
          const direction=['N','NE','E','SE','S','SW','W','NW'][Math.round(dir/45)%8]??'—';
          mini(p,9,9,w-18,hh-18,63,true,'wind',wind,dir);
          text(p,'WIND',17,19,12,650,'left',true);text(p,num(c?speed*factor:null),17,hh*.43,26,700);
          text(p,mph?'mph':'km/h',17,hh*.64,10,500);
          text(p,'GUST '+num(c?Number(c.wind_gusts_10m)*factor:null),17,hh-15,mobile?8:10,600);
          text(p,'N',w*.80,17,10,700,'center',true);
          text(p,'FROM '+direction,mobile?w-12:w*.80,hh-15,mobile?8:10,700,mobile?'right':'center',true);
          if(!mobile)text(p,'E/W FLOW',w*.50,hh-14,10,600,'center',true);
          break;}
        case 'humidity':{
          const rh=Number(c?.relative_humidity_2m??0)/100;
          mini(p,9,9,w-18,hh-18,45,true,'humidity',rh);
          text(p,'HUMIDITY',17,19,12,650,'left',true);text(p,num(c?.relative_humidity_2m)+'%',17,hh*.46,mobile?20:28,700);
          text(p,'RH',17,hh-14,10,500);
          text(p,'0',w*.52,hh-14,10,600,'center',true);
          text(p,'100',w*.87,hh-14,10,600,'center',true);
          break;}
        case 'precip':{
          const amount=Math.max(0,Number(c?.precipitation??0));
          mini(p,9,9,w-18,hh-18,63,true,'precip',Math.min(1,amount/10));
          text(p,w<200?'RAIN':'PRECIPITATION',17,19,12,650,'left',true);
          text(p,(c?amount.toFixed(1):'—')+' mm',17,hh*.49,mobile?20:25,700);
          text(p,'0-10 MM',w*.54,hh-13,10,650,'center',true);
          text(p,'CHANCE',w-17,hh*.36,11,600,'right',true);
          text(p,num(h?.precipitation_probability[hourlyIndex])+'%',w-17,hh*.65,18,700,'right');
          break;}
        case 'controls':{
          text(p,brush<0?'PLAY WITH THE WEATHER':'TAP OR DRAG TO APPLY',w/2,10,mobile?10:12,650,'center',true);
          if(mobile){
            const bw=(w-16)/4;
            brushNames.slice(0,4).forEach((v,j)=>button(p,'brush:'+brushIds[j],v,8+j*bw,19,bw,29,brush===brushIds[j]));
            const tw=(w-16)/3;
            brushNames.slice(4).forEach((v,j)=>button(p,'brush:'+brushIds[j+4],v,8+j*tw,50,tw,30,brush===brushIds[j+4]));
          }else{
            const bw=(w-16)/7;
            brushNames.forEach((v,j)=>button(p,'brush:'+brushIds[j],v,8+j*bw,20,bw,49,brush===brushIds[j]));
          }
          break;}
      }
    }
    revision++;
  }
  function hit(x:number,y:number){return hits.findLast(h=>{const r=h.rect,dx=x-r.x-r.w/2,dy=y-r.y-r.h/2,a=h.angle??0,c=Math.cos(a),s=Math.sin(a);return Math.abs(dx*c+dy*s)<=r.w/2&&Math.abs(-dx*s+dy*c)<=r.h/2})}
  function solidAt(x:number,y:number){return panels.some(p=>Query.point([p.body],{x,y}).length>0)}
  function start(x:number,y:number){
    const p=panels.find(p=>p.movable&&Query.point([p.body],{x,y}).length);
    if(!p||locked)return false;
    stop();dragging=p;
    const b=p.body,dx=x-b.position.x,dy=y-b.position.y,c=Math.cos(b.angle),s=Math.sin(b.angle);
    grab={x,y,lx:dx*c+dy*s,ly:-dx*s+dy*c};
    return true;
  }
  function drag(x:number,y:number){if(grab){grab.x=clamp(x,8,innerWidth-8);grab.y=clamp(y,8,innerHeight-8)}}
  function stop(){grab=null;dragging=null}
  // Use actual child shapes for residual collision checks, just as Matter's
  // compound-body detector does. The parent convex hull is broadphase only.
  function contact(a:Matter.Body,b:Matter.Body){
    if(!Bounds.overlaps(a.bounds,b.bounds))return null;
    const aa=a.parts.length>1?a.parts.slice(1):a.parts,bb=b.parts.length>1?b.parts.slice(1):b.parts;
    let best:{depth:number;nx:number;ny:number}|null=null;
    for(const x of aa)for(const y of bb){
      if(!Bounds.overlaps(x.bounds,y.bounds))continue;
      const c=Collision.collides(x,y);
      if(!c||best&&c.depth<=best.depth)continue;
      let nx=c.normal.x,ny=c.normal.y;
      if((x.position.x-y.position.x)*nx+(x.position.y-y.position.y)*ny<0){nx=-nx;ny=-ny}
      best={depth:c.depth,nx,ny};
    }
    return best;
  }
  let accumulated=0,maxPenetration=0,maxStep=0;
  const dynamic=()=>panels.filter(p=>p.movable);
  function step(dt:number){
    if(playing&&(playElapsed+=dt)>=1.6){playElapsed=0;const n=Math.min(11,Math.max(0,(forecast?.hourly.time.length??1)-1-Math.max(0,forecast?.hourly.time.findIndex(t=>t>=String(forecast?.current.time).slice(0,13)+':00')??0)));if(selected<n)selected++;else playing=false;rebuild()}
    if(locked)return;
    const moving=dynamic(),before=moving.map(p=>[p.body.position.x,p.body.position.y,p.body.angle]);
    accumulated=Math.min(.05,accumulated+dt);
    while(accumulated>=1/240){
      const saved=moving.map(p=>({p,x:p.body.position.x,y:p.body.position.y,a:p.body.angle}));
      // Velocity-limited pointer servo, not an unbounded positional constraint.
      if(dragging&&grab){
        const b=dragging.body,c=Math.cos(b.angle),s=Math.sin(b.angle);
        const ax=grab.lx*c-grab.ly*s,ay=grab.lx*s+grab.ly*c;
        const dx=grab.x-b.position.x-ax,dy=grab.y-b.position.y-ay;
        const speed=Math.hypot(dx,dy),gain=Math.min(.28,13/Math.max(1,speed));
        const vx=dx*gain,vy=dy*gain;
        Body.setVelocity(b,{x:b.velocity.x*.25+vx*.75,y:b.velocity.y*.25+vy*.75});
        const torque=(ax*vy-ay*vx)/Math.max(1000,dragging.rect.w*dragging.rect.w+dragging.rect.h*dragging.rect.h);
        Body.setAngularVelocity(b,clamp(b.angularVelocity*.58+torque*1.05,-.045,.045));
      }
      for(const p of moving){
        if(tiltEnabled&&mobile&&p!==dragging)Body.applyForce(p.body,p.body.position,{x:p.body.mass*tiltX*.00008,y:p.body.mass*tiltY*.00008});
        const b=p.body,v=b.velocity,s=Math.hypot(v.x,v.y);
        if(s>13)Body.setVelocity(b,{x:v.x*13/s,y:v.y*13/s});
        if(Math.abs(b.angularVelocity)>.045)Body.setAngularVelocity(b,Math.sign(b.angularVelocity)*.045);
      }
      Engine.update(engine,1000/240);
      // Matter transfers momentum; reject rare tunnelling before updating the material mask.
      // Resolve residual contacts locally rather than rolling back all bodies on each touch.
      for(let pass=0;pass<5;pass++){
        for(let j=0;j<moving.length;j++){
          const b=moving[j].body;
          for(let k=j+1;k<moving.length;k++){
            const q=moving[k].body,col=contact(b,q);
            if(!col||col.depth<.08)continue;
            const {nx,ny}=col;
            const push=(col.depth+.06)/(b.inverseMass+q.inverseMass);
            Body.translate(b,{x:nx*push*b.inverseMass,y:ny*push*b.inverseMass});
            Body.translate(q,{x:-nx*push*q.inverseMass,y:-ny*push*q.inverseMass});
          }
          const dx=b.bounds.min.x<5?5-b.bounds.min.x:b.bounds.max.x>innerWidth-5?innerWidth-5-b.bounds.max.x:0;
          const dy=b.bounds.min.y<5?5-b.bounds.min.y:b.bounds.max.y>innerHeight-5?innerHeight-5-b.bounds.max.y:0;
          if(dx||dy){Body.translate(b,{x:dx,y:dy});Body.setVelocity(b,{x:dx?0:b.velocity.x,y:dy?0:b.velocity.y})}
        }
      }
      let penetration=0,escaped=false;
      for(const p of moving){
        const b=p.body;
        if(b.bounds.min.x<4||b.bounds.min.y<4||b.bounds.max.x>innerWidth-4||b.bounds.max.y>innerHeight-4)escaped=true;
        for(const q of panels)if(q!==p){const collision=contact(b,q.body);if(collision)penetration=Math.max(penetration,collision.depth)}
      }
      if(escaped||penetration>.55){
        for(const v of saved){Body.setPosition(v.p.body,{x:v.x,y:v.y});Body.setAngle(v.p.body,v.a);Body.setVelocity(v.p.body,{x:0,y:0});Body.setAngularVelocity(v.p.body,0);v.p.body.positionImpulse.x=0;v.p.body.positionImpulse.y=0;}
      }else{
        maxPenetration=Math.max(maxPenetration,penetration);
        for(const v of saved)maxStep=Math.max(maxStep,Math.hypot(v.p.body.position.x-v.x,v.p.body.position.y-v.y));
      }
      accumulated-=1/240;
    }
    if(moving.some((p,j)=>Math.abs(p.body.position.x-before[j][0])+Math.abs(p.body.position.y-before[j][1])+Math.abs(p.body.angle-before[j][2])>.0001))rebuild();
  }
  function polygons():Polygon[]{
    const gap=Math.max(1.25,Math.max(innerWidth,innerHeight)/640);
    const out=panels.map(p=>{
      const b=p.body,c=Math.cos(b.angle),s=Math.sin(b.angle),sx=Math.max(.8,1-2*gap/p.rect.w),sy=Math.max(.8,1-2*gap/p.rect.h);
      return Object.assign(p.outline.map(v=>{
        const u=v.x*sx,z=v.y*sy;
        return {x:b.position.x+u*c-z*s,y:b.position.y+u*s+z*c};
      }),{tone:p.tone,center:b.position,angle:b.angle});
    });
    return out;
  }
  function chipPolygon(p:Panel,ch:{x:number;y:number;r:number;a:number}):Polygon{
    const at=local(p,ch.x,ch.y),a=ch.a+p.body.angle,c=Math.cos(a),s=Math.sin(a),r=ch.r*scale;
    const points=[[-r,-1.3*scale],[-r*.4,-3.5*scale],[-r*.12,-5.0*scale],[r*.3,-1.8*scale],[r,0],[r*.18,3.2*scale],[-r*.12,5*scale],[-r*.4,1.5*scale]];
    return Object.assign(points.map(([x,y])=>({x:at.x+x*c-y*s,y:at.y+x*s+y*c})),{tone:1,center:at,angle:p.body.angle});
  }
  function damage(){return panels.flatMap(p=>p.chips.map(ch=>chipPolygon(p,ch)))}
  // Rebuild only the damaged tablet's collision shape. A coarse occupancy
  // grid is converted into merged rectangles, preserving concave edge notches
  // and interior holes without adding a physics body for every GPU cell.
  function rebuildHull(p:Panel){
    const old=p.body,w=p.rect.w/scale,h=p.rect.h/scale;
    const cols=Math.ceil(w/4),rows=Math.ceil(h/4),dx=w/cols,dy=h/rows;
    const removed=new Uint8Array(cols*rows),angle=old.angle,c=Math.cos(angle),s=Math.sin(angle);
    const contains=(poly:{x:number;y:number}[],x:number,y:number)=>{
      let inside=false;
      for(let a=0,b=poly.length-1;a<poly.length;b=a++){
        const v=poly[a],z=poly[b];
        if((v.y>y)!==(z.y>y)&&x<(z.x-v.x)*(y-v.y)/(z.y-v.y)+v.x)inside=!inside;
      }
      return inside;
    };
    for(const ch of p.chips){
      const poly=chipPolygon(p,ch).map(v=>{const x=v.x-old.position.x,y=v.y-old.position.y;return{x:(x*c+y*s)/scale+w/2,y:(-x*s+y*c)/scale+h/2}});
      const x0=Math.max(0,Math.floor(Math.min(...poly.map(v=>v.x))/dx)),x1=Math.min(cols-1,Math.floor(Math.max(...poly.map(v=>v.x))/dx));
      const y0=Math.max(0,Math.floor(Math.min(...poly.map(v=>v.y))/dy)),y1=Math.min(rows-1,Math.floor(Math.max(...poly.map(v=>v.y))/dy));
      for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if(contains(poly,(x+.5)*dx,(y+.5)*dy))removed[y*cols+x]=1;
    }
    if(!removed.some(Boolean))return;
    const pieces:Matter.Body[]=[],active=new Map<string,{x:number;y:number;w:number;h:number}>();
    // Clip each surviving rectangle against the exact original chamfered
    // outline, so rebuilding cannot add any collision material at the corners.
    type Point={x:number;y:number};
    const clip=(poly:Point[],axis:'x'|'y',edge:number,sign:number)=>{
      const out:Point[]=[];
      for(let a=0,b=poly.length-1;a<poly.length;b=a++){
        const start=poly[b],end=poly[a],ds=(start[axis]-edge)*sign,de=(end[axis]-edge)*sign;
        if((ds>=0)!==(de>=0)){
          const t=ds/(ds-de);out.push({x:start.x+(end.x-start.x)*t,y:start.y+(end.y-start.y)*t});
        }
        if(de>=0)out.push(end);
      }
      return out;
    };
    const flush=(v:{x:number;y:number;w:number;h:number})=>{
      const left=(v.x-w/2)*scale,right=(v.x+v.w-w/2)*scale;
      const top=(v.y-h/2)*scale,bottom=(v.y+v.h-h/2)*scale;
      const polygon=clip(clip(clip(clip(p.outline,'x',left,1),'x',right,-1),'y',top,1),'y',bottom,-1);
      if(polygon.length<3||Vertices.area(polygon)<.01)return;
      pieces.push(Body.create({position:Vertices.centre(polygon),vertices:polygon}));
    };
    for(let y=0;y<rows;y++){
      const next=new Map<string,{x:number;y:number;w:number;h:number}>();
      for(let x=0;x<cols;){
        if(removed[y*cols+x]){x++;continue}
        const start=x;while(x<cols&&!removed[y*cols+x])x++;
        const key=start+':'+x,v=active.get(key)??{x:start*dx,y:y*dy,w:(x-start)*dx,h:0};
        v.h+=dy;next.set(key,v);
      }
      for(const [key,v] of active)if(!next.has(key))flush(v);
      active.clear();for(const [key,v] of next)active.set(key,v);
    }
    for(const v of active.values())flush(v);
    if(!pieces.length){Composite.remove(engine.world,old);panels=panels.filter(q=>q!==p);return;}
    const anchor={x:old.position.x,y:old.position.y};
    const body=pieces.length===1?pieces[0]:Body.create({parts:pieces});
    body.frictionAir=.15;body.friction=.10;body.restitution=0;body.slop=.015;
    // Keep the tablet coordinate system stable while its physical shape changes.
    Body.setCentre(body,{x:0,y:0});
    Body.setAngle(body,angle);Body.setPosition(body,anchor);
    Body.setVelocity(body,{...old.velocity});Body.setAngularVelocity(body,old.angularVelocity);
    if(!p.movable)Body.setStatic(body,true);
    Composite.remove(engine.world,old);Composite.add(engine.world,body);p.body=body;
  }
  function smash(x:number,y:number,blast=false,direction?:number){
    const p=panels.find(p=>Query.point([p.body],{x,y}).length)??panels.find(p=>{if(!p.chips.length)return false;const dx=x-p.body.position.x,dy=y-p.body.position.y,c=Math.cos(p.body.angle),s=Math.sin(p.body.angle);return Math.abs(dx*c+dy*s)<p.rect.w/2&&Math.abs(-dx*s+dy*c)<p.rect.h/2});
    if(!p)return false;
    const dx=x-p.body.position.x,dy=y-p.body.position.y,a=p.body.angle;
    const u=(dx*Math.cos(a)+dy*Math.sin(a)+p.rect.w/2)/scale,v=(-dx*Math.sin(a)+dy*Math.cos(a)+p.rect.h/2)/scale;
    if(p.chips.length>=180)return true;
    const n=blast?9:1;
    for(let j=0;j<n;j++){
      const k=p.chips.length,angle=blast?k*2.399963+j*.5:direction==null?k*2.399963:direction-a;
      const ch={x:u+Math.cos(angle)*(blast?8:0),y:v+Math.sin(angle)*(blast?8:0),r:blast?24+j%3*9:24,a:angle};
      p.chips.push(ch);broken.push(chipPolygon(p,ch));
    }
    rebuildHull(p);rebuild();return true;
  }
  layout();
  return {layout,step,polygons,smash,damage, takeBroken:()=>broken.splice(0),dioramas:()=>dioramas,hit,start,drag,stop,solidAt,get moving(){return !!dragging},scroll(delta:number){const next=clamp(page+(delta>0?1:-1),0,2);if(next===page)return false;page=next;selected=0;playing=false;playback=false;brush=-1;layout();return true},get brush(){return brush},get revision(){return revision},get glyphs(){return glyphs},get place(){return place},get searching(){return searching},get results(){return results},get resultIndex(){return resultIndex},
    state(){return {place:place.name,condition:forecast?description(Number(forecast.current.weather_code)):'Loading forecast',revision,searching,searchStatus,results:results.map(r=>r.name),hits,panels:panels.map(p=>({id:p.id,tone:p.tone,movable:p.movable,x:p.body.position.x,y:p.body.position.y,angle:p.body.angle,w:p.rect.w,h:p.rect.h,collisionParts:p.body.parts.length>1?p.body.parts.length-1:1,collisionArea:p.body.area,vertices:p.body.vertices.map(v=>({x:v.x,y:v.y}))})),arena,mobile,page,selected,playing,playback,tiltEnabled,brush,mph,dioramas:dioramas.length,chips:panels.reduce((n,p)=>n+p.chips.length,0),locked,resultIndex,maxPenetration,maxStep,mode:night?'night':preview??'live'}},
    conditions(){const h=forecast?.hourly,base=Math.max(0,h?.time.findIndex(t=>t>=String(forecast?.current.time).slice(0,13)+':00')??0);const f=playback&&page===1&&forecast&&h?forecastAt(forecast,Math.min(h.time.length-1,base+selected)):forecast;const c=conditions(f,preview);return {...c,...sunPosition(f),...(night?{day:0,cloud:.05}:{})}},
    setPlace(p:Place){place=p;forecast=null;rebuild()},tilt(x:number,y:number){tiltX=clamp(x,-1,1);tiltY=clamp(y,-1,1)},setTilt(v:boolean){tiltEnabled=v;if(!v){tiltX=tiltY=0}rebuild()},
    previewForTest(mode:string){if(!import.meta.env.DEV)return;night=mode==='night';preview=mode==='live'?null:night?'clear':mode as Mode;rebuild()},
    forecast(f:Forecast){forecast=f;notice='';rebuild()},error(s:string){notice=s;rebuild()},
    search(q:string){query=q;searchStatus='';searching=true;results=[];resultIndex=0;rebuild()},found(r:Place[]){results=r;searchStatus=r.length?'':'NO RESULTS';resultIndex=0;rebuild()},searchFailed(){results=[];searchStatus='SEARCH UNAVAILABLE';rebuild()},cycle(n:number){if(results.length){resultIndex=(resultIndex+n+results.length)%results.length;rebuild()}},closeSearch(){searching=false;query='';results=[];rebuild()},
    choose(i:number){const p=results[i];if(p){place=p;forecast=null;searching=false;query='';results=[];rebuild()}return p},
    action(id:string){if(id==='cancel-brush'){brush=-1;rebuild()}if(id==='lock'){locked=!locked;stop();for(const p of dynamic()){Body.setVelocity(p.body,{x:0,y:0});Body.setAngularVelocity(p.body,0)}rebuild()}if(id==='reset'){layout();return 'reset'}if(id==='unit'){fahrenheit=!fahrenheit;rebuild()}if(id==='wind-unit'){mph=!mph;rebuild()}if(id.startsWith('page:')){page=Number(id.slice(5));selected=0;playing=false;playback=false;brush=-1;layout();return 'page'}if(id.startsWith('hour:')||id.startsWith('day:')){const next=id.startsWith('hour:')?1:2;selected=Number(id.split(':')[1]);playing=false;playback=next===1;brush=-1;if(page!==next){page=next;layout();return 'page'}rebuild();return 'weather'}if(id==='play'){playing=!playing;if(playing&&selected>=11)selected=0;playback=true;playElapsed=0;rebuild();return 'weather'}if(id==='live'){playing=false;playback=false;selected=0;rebuild();return 'weather'}if(id==='hour-next'||id==='hour-prev'){selected=clamp(selected+(id==='hour-next'?1:-1),0,11);playing=false;playback=true;rebuild();return 'weather'}if(id.startsWith('brush:')){const next=Number(id.slice(6));brush=brush===next?-1:next;rebuild()}return ''}
  };
}
