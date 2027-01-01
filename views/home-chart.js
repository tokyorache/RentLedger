import { escapeHtml, money } from '../ui.js?v=2';

const width=600,height=280,left=62,right=12,top=12,bottom=32;
const plotWidth=width-left-right,plotHeight=height-top-bottom;
const coords = p => p.x+' '+p.y;
const compact = n => n>=1000?(n/1000).toLocaleString('ru-RU',{maximumFractionDigits:1})+' тыс.':n.toLocaleString('ru-RU',{maximumFractionDigits:3});

export function homeAxis(values) {
  const max=values.reduce((m,v)=>Math.max(m,v),0);
  if(max<=0)return {step:1,max:4};
  const target=max/4;
  const scale=10**Math.floor(Math.log10(target));
  const step=([1,2,2.5,5,10].find(x=>x*scale>=target)||10)*scale;
  return {step,max:step*4};
}
export function homeChartGeometry(items) {
  const axis=homeAxis(items.map(p=>p.value));
  const points=items.map((p,i)=>({...p,x:items.length===1?left+plotWidth/2:left+plotWidth*i/(items.length-1),
    y:top+plotHeight-p.value/axis.max*plotHeight}));
  return {points,axis};
}
// Limit tangents to the smaller adjacent secant, setting them to zero at
// extrema and plateaus. Each cubic's controls stay in monotone order.
export function homeMonotoneSegments(points) {
  const slopes=points.slice(1).map((p,i)=>(p.y-points[i].y)/(p.x-points[i].x));
  const tangents=points.map((_,i)=>{
    if(i===0)return slopes[0]??0;
    if(i===points.length-1)return slopes.at(-1)??0;
    const a=slopes[i-1],b=slopes[i];
    return a*b>0?Math.sign(a)*Math.min(Math.abs(a),Math.abs(b)):0;
  });
  return points.slice(1).map((end,i)=>{
    const start=points[i],dx=(end.x-start.x)/3;
    return {start,c1:{x:start.x+dx,y:start.y+tangents[i]*dx},
      c2:{x:end.x-dx,y:end.y-tangents[i+1]*dx},end};
  });
}
export function homeChartSvg(geometry,label) {
  const {points,axis}=geometry;
  if(!points.length)return '';
  const line='M '+coords(points[0])+homeMonotoneSegments(points).map(({c1,c2,end})=>' C '+coords(c1)+' '+coords(c2)+' '+coords(end)).join('');
  const last=points.at(-1),base=top+plotHeight;
  const ticks=Array.from({length:5},(_,i)=>{
    const y=base-i*plotHeight/4;
    return '<line class="gh-gridline" x1="'+left+'" x2="'+(width-right)+'" y1="'+y+'" y2="'+y+'"/>'+
      '<text x="0" y="'+(y+4)+'" text-anchor="start">'+compact(i*axis.step)+' ₽</text>';
  }).join('');
  const n=Math.min(5,points.length);
  const indices=Array.from({length:n},(_,i)=>Math.round(i*(points.length-1)/Math.max(1,n-1)));
  const middle=Math.round((points.length-1)/2);
  const dates=indices.map((i,j)=>'<text class="gh-chart-date'+(i!==0&&i!==middle&&i!==points.length-1?' gh-extra-date':'')+'" x="'+points[i].x+'" y="'+(height-5)+'" text-anchor="'+(n===1?'middle':j===0?'start':j===n-1?'end':'middle')+'">'+escapeHtml(points[i].label)+'</text>').join('');
  return '<svg class="gh-svg" viewBox="0 0 '+width+' '+height+'" role="img" aria-label="'+escapeHtml(label)+'">'+
    '<defs><linearGradient id="gh-area-fill" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="'+top+'" y2="'+base+'"><stop offset="0" class="gh-area-start"/><stop offset="1" class="gh-area-end"/></linearGradient></defs>'+
    ticks+(points.length>1?'<path class="gh-area" d="'+line+' L '+last.x+' '+base+' L '+points[0].x+' '+base+' Z"/>':'')+
    '<line class="gh-cross" x1="'+last.x+'" x2="'+last.x+'" y1="'+top+'" y2="'+base+'" visibility="hidden"/>'+
    (points.length>1?'<path class="gh-line" d="'+line+'"/>':'')+
    '<circle class="gh-dot" cx="'+last.x+'" cy="'+last.y+'" r="5"/>'+dates+'</svg>';
}

export function mountHomeTrend(holder,trend) {
  holder.replaceChildren();
  if(!trend.points.length){
    holder.textContent='Нет сессий за выбранный период';
    holder.classList.add('gh-chart-empty');
    return;
  }
  holder.classList.remove('gh-chart-empty');
  const g=homeChartGeometry(trend.points);
  const grouping=trend.unit==='day'?'по дням':trend.unit==='month'?'по месяцам':'по годам';
  holder.innerHTML=homeChartSvg(g,'Динамика начислений '+grouping)+
    '<input class="gh-scrub" type="range" min="0" max="'+Math.max(0,g.points.length-1)+'" step="1" value="'+(g.points.length-1)+'" aria-label="Начисления по точкам графика">'+
    '<div class="gh-hit-area" aria-hidden="true"></div>'+
    '<div class="gh-tooltip" hidden><span></span><strong></strong></div>';
  const svg=holder.querySelector('svg'),control=holder.querySelector('input'),tip=holder.querySelector('.gh-tooltip');
  const cross=svg.querySelector('.gh-cross'),dot=svg.querySelector('.gh-dot'),hit=holder.querySelector('.gh-hit-area');
  let touchId=null;
  function select(index,show) {
    const p=g.points[Math.max(0,Math.min(g.points.length-1,index))];
    if(!p)return;
    const value=money(p.value);
    control.setAttribute('aria-valuetext',p.detail+' · '+value);
    dot.setAttribute('cx',p.x);dot.setAttribute('cy',p.y);
    cross.setAttribute('x1',p.x);cross.setAttribute('x2',p.x);
    cross.setAttribute('visibility',show?'visible':'hidden');
    tip.querySelector('span').textContent=p.detail;
    tip.querySelector('strong').textContent=value;
    tip.style.setProperty('--tip-x',(p.x/width*100)+'%');
    dot.setAttribute('data-focused',String(show));
    tip.hidden=!show;
    if(show){
      const size=tip.offsetWidth||0;
      tip.style.setProperty('--tip-width',size+'px');
      tip.style.setProperty('--tip-half',size/2+'px');
    }
  }
  const reveal=()=>select(Number(control.value),true);
  const reset=()=>{
    control.value=String(g.points.length-1);select(Number(control.value),false);
  };
  const pick=event=>{
    const r=hit.getBoundingClientRect();
    const relative=Math.max(0,Math.min(1,(event.clientX-r.left)/r.width));
    control.value=String(Math.round(relative*(g.points.length-1)));reveal();
  };
  select(g.points.length-1,false);
  control.addEventListener('input',reveal);
  control.addEventListener('focus',reveal);
  control.addEventListener('blur',reset);
  control.addEventListener('keydown',event=>{if(event.key==='Escape')reset();});
  hit.addEventListener('pointerenter',event=>{if(event.pointerType==='mouse')pick(event);});
  hit.addEventListener('pointermove',event=>{
    if(event.pointerType==='mouse'||event.pointerId===touchId)pick(event);
  });
  hit.addEventListener('pointerdown',event=>{
    if(event.pointerType!=='mouse'){
      if(touchId!==null)return;
      touchId=event.pointerId;
      hit.setPointerCapture(event.pointerId);
    }
    pick(event);
  });
  const finish=event=>{
    if(event.pointerId!==touchId)return;
    touchId=null;
    reset();
  };
  hit.addEventListener('pointerup',finish);
  hit.addEventListener('pointercancel',finish);
  hit.addEventListener('lostpointercapture',finish);
  hit.addEventListener('pointerleave',event=>{if(event.pointerType==='mouse')reset();});
}
