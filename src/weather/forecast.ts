export type Mode='clear'|'cloudy'|'rainy'|'snowy'|'foggy'|'thunderstorm';
export type Place={name:string; latitude:number; longitude:number; admin1?:string; country?:string};
export const seattle:Place={name:'Seattle',latitude:47.6062,longitude:-122.3321,admin1:'Washington',country:'United States'};
export type Forecast={timezone:string;current:Record<string,number|string>;hourly:Record<string,any[]>;daily:Record<string,any[]>};
export const modes:Mode[]=['clear','cloudy','rainy','snowy','foggy','thunderstorm'];
export function modeOf(code:number):Mode{if(code>=95)return 'thunderstorm';if((code>=71&&code<=77)||code===85||code===86)return 'snowy';if(code>=51)return 'rainy';if(code>=45)return 'foggy';return code>=2?'cloudy':'clear'}
export const description=(c:number)=>({0:'Clear sky',1:'Mostly clear',2:'Partly cloudy',3:'Overcast',45:'Fog',48:'Freezing fog',51:'Light drizzle',53:'Drizzle',55:'Heavy drizzle',61:'Light rain',63:'Rain',65:'Heavy rain',71:'Light snow',73:'Snow',75:'Heavy snow',80:'Rain showers',81:'Rain showers',82:'Heavy showers',85:'Snow showers',86:'Heavy snow showers',95:'Thunderstorm',96:'Thunderstorm',99:'Thunderstorm'} as Record<number,string>)[c]??modeOf(c);
export async function searchPlaces(name:string,signal:AbortSignal):Promise<Place[]>{const r=await fetch('https://geocoding-api.open-meteo.com/v1/search?'+new URLSearchParams({name,count:'6',language:'en',format:'json'}),{signal});if(!r.ok)throw Error('Location search unavailable');return (await r.json()).results??[]}
export async function getForecast(p:Place,signal:AbortSignal):Promise<Forecast>{const q=new URLSearchParams({latitude:String(p.latitude),longitude:String(p.longitude),timezone:'auto',forecast_days:'8',current:'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,rain,snowfall,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,surface_pressure',hourly:'temperature_2m,weather_code,precipitation_probability,visibility,relative_humidity_2m,is_day,apparent_temperature,wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation,rain,snowfall,cloud_cover',daily:'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max,precipitation_sum,wind_speed_10m_max,wind_gusts_10m_max'});const r=await fetch('https://api.open-meteo.com/v1/forecast?'+q,{signal});if(!r.ok)throw Error('Weather service unavailable');return r.json()}
export type Conditions={mode:Mode;rain:number;snow:number;fog:number;wind:number;cloud:number;temperature:number;day:number;sunX?:number;sunY?:number;solar?:number};
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
export function conditions(w:Forecast|null,preview:Mode|null):Conditions{const c=w?.current;const mode=preview??modeOf(Number(c?.weather_code??3));if(preview||!c){return {mode,rain:mode==='rainy'?.48:mode==='thunderstorm'?.85:0,snow:mode==='snowy'?.24:0,fog:mode==='foggy'?.75:0,wind:mode==='thunderstorm'?.85:mode==='rainy'?.3:mode==='snowy'?.2:.08,cloud:mode==='clear'?.06:mode==='cloudy'?.78:.92,temperature:mode==='snowy'?-3:12,day:1}}
const index=Math.max(0,w!.hourly.time.findIndex(t=>t>=String(c.time).slice(0,13)+':00'));
const visibility=Number(w!.hourly.visibility[index]??10000);return {mode,rain:clamp(Number(c.rain)*.12+(mode==='rainy'||mode==='thunderstorm'?.15:0)),snow:clamp(Number(c.snowfall)*.3+(mode==='snowy'?.08:0)),fog:clamp((1-visibility/10000)*.8),wind:Math.sin(Number(c.wind_direction_10m)*Math.PI/180+Math.PI)*clamp(Number(c.wind_speed_10m)/55),cloud:Number(c.cloud_cover)/100,temperature:Number(c.temperature_2m),day:Number(c.is_day)}}

/** Approximate daylight arc in the forecast location's local time. */
export function sunPosition(f:Forecast|null,time?:string){
  const stamp=time??String(f?.current.time??''),index=f?.daily.time.indexOf(stamp.slice(0,10))??-1;
  const minutes=(v:unknown)=>{const match=String(v??'').match(/T(\d\d):(\d\d)/);return match?Number(match[1])*60+Number(match[2]):NaN};
  const rise=minutes(f?.daily.sunrise?.[index]),set=minutes(f?.daily.sunset?.[index]),now=minutes(stamp);
  const p=Number.isFinite(rise+set+now)&&set>rise?clamp((now-rise)/(set-rise)):.5;
  const height=Math.sin(Math.PI*p);
  return {sunX:.14+.72*p,sunY:.69-.55*height,solar:height};
}
export function forecastAt(f:Forecast,index:number):Forecast{
  const h=f.hourly, current:Forecast['current']={...f.current,time:h.time[index]};
  for(const key of ['temperature_2m','apparent_temperature','relative_humidity_2m','is_day','precipitation','rain','snowfall','weather_code','cloud_cover','wind_speed_10m','wind_direction_10m','wind_gusts_10m']){
    current[key]=h[key]?.[index]??(key==='weather_code'?3:key==='is_day'?1:key==='cloud_cover'?50:0);
  }
  return {...f,current};
}

