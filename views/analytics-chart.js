import {escapeHtml,money} from '../ui.js?v=2';
import {homeAxis} from './home-chart.js?v=3';

export const number=n=>n.toLocaleString('ru-RU',{maximumFractionDigits:1});
export function rangeLabel(range) {
  if(!range)return 'За всё время';
  const last=new Date(range.end.getTime()-1);
  const showYear=range.start.getFullYear()!==last.getFullYear()||last.getFullYear()!==new Date().getFullYear();
  if(range.start.getFullYear()!==last.getFullYear()||range.start.getMonth()!==last.getMonth()){
    const numeric=d=>d.toLocaleDateString('ru-RU',{year:'2-digit',month:'2-digit',day:'2-digit'});
    return numeric(range.start)+'–'+numeric(last);
  }
  const date=d=>d.toLocaleDateString('ru-RU',{day:'numeric',month:'short',...(showYear?{year:'2-digit'}:{})}).replace(/ г\.$/,'');
  if(range.start.getMonth()===last.getMonth()&&range.start.getFullYear()===last.getFullYear()&&range.start.getDate()!==last.getDate())
    return range.start.getDate()+'–'+date(last);
  return date(range.start)===date(last)?date(range.start):date(range.start)+' – '+date(last);
}
const tick=n=>Math.abs(n)>=1000?number(n/1000)+' тыс.':n.toLocaleString('ru-RU',{maximumFractionDigits:2});
const shortDate=(d,grain)=>d.toLocaleDateString('ru-RU',grain==='year'?{year:'numeric'}:grain==='month'?{month:'short',year:'2-digit'}:{day:'numeric',month:'short'});
const coords=p=>p.x.toFixed(2)+' '+p.y.toFixed(2);

// Каждая линия состоит только из фактических агрегированных точек; отсутствующий интервал не заменяется нулём.
export function analyticsGeometry(trend,metric,width) {
  const count=Math.max(trend.current.length,trend.previous.length);
  const axis=homeAxis([...trend.current,...trend.previous].map(point=>point[metric]));
  const height=width<450?168:228,left=axis.max>=1000?64:48,right=10,top=10,bottom=30;
  const plotWidth=width-left-right,base=height-bottom,plotHeight=base-top;
  const x=i=>count===1?left+plotWidth/2:left+plotWidth*i/(count-1);
  const project=points=>points.map((point,i)=>({...point,x:x(i),y:base-point[metric]/axis.max*plotHeight,value:point[metric]}));
  return {count,width,height,left,right,top,base,plotHeight,axis,x,
    current:project(trend.current),previous:project(trend.previous)};
}
function line(points) {
  if(!points.length)return '';
  return 'M '+points.map(coords).join(' L ');
}
export function analyticsSvg(g,grain,metric) {
  const {width,height,left,right,top,base,plotHeight,axis,current,previous,count,x}=g;
  if(!count)return '';
  const ticks=Array.from({length:5},(_,i)=>{
    const y=base-i*plotHeight/4;
    return '<path class="ga-grid" d="M'+left+' '+y+'H'+(width-right)+'"/><text x="'+(left-6)+'" y="'+(y+4)+'" text-anchor="end">'+tick(axis.step*i)+(metric==='income'&&axis.max<1000?' ₽':'')+'</text>';
  }).join('');
  const compact=grain==='day'&&count<=31&&current.length===count&&current[0].start.getDate()===1;
  const n=Math.min(count,compact?5:width<450?3:6),indices=Array.from({length:n},(_,i)=>Math.round(i*(count-1)/Math.max(1,n-1)));
  const dates=indices.map((i,j)=>{
    const p=current[i]||previous[i];
    return '<text x="'+x(i)+'" y="'+(height-7)+'" text-anchor="'+(n===1?'middle':j===0?'start':j===n-1?'end':'middle')+'">'+compact?p.start.getDate():escapeHtml(shortDate(p.start,grain))+'</text>';
  }).join('');
  const path=line(current),prior=line(previous);
  const area=current.length>1?path+' L '+coords({x:current.at(-1).x,y:base})+' L '+coords({x:current[0].x,y:base})+' Z':'';
  const draw=(pts,path,cls)=>pts.length===1?'<circle class="'+cls+'-point" cx="'+pts[0].x+'" cy="'+pts[0].y+'" r="4"/>':pts.length?'<path class="'+cls+'" d="'+path+'"/>':'';
  return '<svg class="ga-svg" viewBox="0 0 '+width+' '+height+'" role="img" aria-label="'+
    (metric==='income'?'Начисления в рублях':'Длительность в тарифных минутах')+'"><defs><linearGradient id="gaArea" x1="0" x2="0" y1="0" y2="1"><stop stop-color="var(--ga-accent)" stop-opacity=".08"/><stop offset="1" stop-color="var(--ga-accent)" stop-opacity=".015"/></linearGradient></defs>'+
    ticks+(area?'<path d="'+area+'" fill="url(#gaArea)"/>':'')+draw(previous,prior,'ga-prior')+draw(current,path,'ga-line')+
    '<path class="ga-cross" visibility="hidden" d="M'+left+' '+top+'V'+base+'"/><circle class="ga-current-dot" r="4" visibility="hidden"/><circle class="ga-prior-dot" r="4" visibility="hidden"/>'+dates+'</svg>';
}
export function mountAnalyticsTrend(holder,trend,metric) {
  holder.replaceChildren();
  const g=analyticsGeometry(trend,metric,Math.max(240,holder.clientWidth||600));
  if(!g.count)return;
  holder.innerHTML=analyticsSvg(g,trend.grain,metric)+'<input class="ga-scrub" type="range" min="0" max="'+(g.count-1)+'" step="1" value="'+(g.count-1)+'" aria-label="Точки графика">'+
    '<div class="ga-tip" hidden></div>';
  const svg=holder.querySelector('svg'),control=holder.querySelector('input'),tip=holder.querySelector('.ga-tip');
  const currentDot=svg.querySelector('.ga-current-dot'),priorDot=svg.querySelector('.ga-prior-dot'),cross=svg.querySelector('.ga-cross');
  const value=n=>metric==='income'?money(n):number(n)+' мин';
  control.style.left=g.left/g.width*100+'%';control.style.width=(g.width-g.left-g.right)/g.width*100+'%';
  function select(index,show) {
    const current=g.current[index],prior=g.previous[index],x=g.x(index);
    const lines=[['Текущий',current],['Предыдущий',prior]].filter(([,p])=>p);
    control.setAttribute('aria-valuetext',lines.map(([label,p])=>label+': '+rangeLabel(p)+' · '+value(p.value)).join('; '));
    tip.innerHTML=lines.map(([label,p])=>'<span>'+label+' · '+escapeHtml(rangeLabel(p))+'</span><strong>'+value(p.value)+'</strong>').join('');
    tip.style.setProperty('--tip-x',(x/g.width*100)+'%');tip.hidden=!show;
    cross.setAttribute('d','M'+x+' '+g.top+'V'+g.base);cross.setAttribute('visibility',show?'visible':'hidden');
    for(const [dot,p] of [[currentDot,current],[priorDot,prior]]){
      if(p){dot.setAttribute('cx',p.x);dot.setAttribute('cy',p.y);}
      dot.setAttribute('visibility',p&&(show||dot===currentDot)?'visible':'hidden');
    }
  }
  const reveal=()=>select(Number(control.value),true);
  const reset=()=>{if(document.activeElement!==control){control.value=String(g.count-1);select(g.count-1,false);}};
  select(g.count-1,false);
  control.addEventListener('input',reveal);control.addEventListener('focus',reveal);control.addEventListener('blur',reset);
  control.addEventListener('pointermove',event=>{
    if(event.pointerType!=='mouse')return;
    const rect=control.getBoundingClientRect();
    control.value=String(Math.round(Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width))*(g.count-1)));reveal();
  });
  control.addEventListener('pointerleave',reset);
}
