import type { createInstrument } from '../instrument/instrument.ts';
type Instrument = ReturnType<typeof createInstrument>;
import {cachedForecast,FORECAST_REFRESH_MS} from '../weather/cache.ts';
import {searchPlaces} from '../weather/forecast.ts';

export function createWeatherController(ui:Instrument,search:HTMLInputElement,invalidate:()=>void){
  let request:AbortController|null=null,searchRequest:AbortController|null=null,queryTimer=0,refreshTimer=0,userChose=false;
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
    if(old!==ui.conditions().mode)invalidate();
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
  function start(){
refresh();
if(navigator.geolocation)navigator.geolocation.getCurrentPosition(position=>{
  if(userChose||ui.searching)return;
  const {latitude,longitude}=position.coords;
  ui.setPlace({name:'Current location',latitude,longitude,admin1:'LOCAL FORECAST'});
  refresh();invalidate();
},()=>{}, {timeout:8000,maximumAge:300000});
  }
  return {start,refresh,openSearch,closeSearch,choose,focus:()=>search.focus()};
}
