import { escapeHtml, money } from '../ui.js?v=2';

const width=600,height=264,left=48,right=12,top=12,bottom=32;
const plotWidth=width-left-right,plotHeight=height-top-bottom;
const coords = p => p.x.toFixed(2)+' '+p.y.toFixed(2);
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
export function homeChartSvg(geometry,label) {
  const {points,axis}=geometry;
  if(!points.length)return '';
  let line='M '+coords(points[0]);
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],dx=(b.x-a.x)/3;
    // Монотонная кривая между точными значениями, без ложных пиков.
    line+=' C '+coords({x:a.x+dx,y:a.y})+', '+coords({x:b.x-dx,y:b.y})+', '+coords(b);
  }
  const last=points.at(-1),first=points[0],base=top+plotHeight;
  const area=line+' L '+coords({x:last.x,y:base})+' L '+coords({x:first.x,y:base})+' Z';
  const ticks=Array.from({length:5},(_,i)=>{
    const y=base-i*plotHeight/4;
    return '<line class="gh-gridline" x1="'+left+'" x2="'+(width-right)+'" y1="'+y+'" y2="'+y+'"/>'+
      '<text x="'+(left-7)+'" y="'+(y+4)+'" text-anchor="end">'+compact(i*axis.step)+'</text>';
  }).join('');
  const n=Math.min(5,points.length);
  const indices=Array.from({length:n},(_,i)=>Math.round(i*(points.length-1)/Math.max(1,n-1)));
  const middle=Math.round((points.length-1)/2);
  const dates=indices.map((i,j)=>'<text class="gh-chart-date'+(i!==0&&i!==middle&&i!==points.length-1?' gh-extra-date':'')+'" x="'+points[i].x+'" y="'+(height-5)+'" text-anchor="'+(n===1?'middle':j===0?'start':j===n-1?'end':'middle')+'">'+escapeHtml(points[i].label)+'</text>').join('');
  return '<svg class="gh-svg" viewBox="0 0 '+width+' '+height+'" role="img" aria-label="'+escapeHtml(label)+'">'+
    '<defs><linearGradient id="ghArea" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="var(--green)" stop-opacity=".23"/><stop offset="100%" stop-color="var(--green)" stop-opacity=".015"/></linearGradient></defs>'+
    ticks+(points.length>1?'<path d="'+area+'" fill="url(#ghArea)"/><path class="gh-line" d="'+line+'"/>':'')+
    '<line class="gh-cross" x1="'+last.x+'" x2="'+last.x+'" y1="'+top+'" y2="'+base+'" visibility="hidden"/>'+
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
    '<div class="gh-tooltip" hidden><span></span><strong></strong></div>';
  const svg=holder.querySelector('svg'),control=holder.querySelector('input'),tip=holder.querySelector('.gh-tooltip');
  const cross=svg.querySelector('.gh-cross'),dot=svg.querySelector('.gh-dot');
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
    tip.hidden=!show;
  }
  const reveal=()=>select(Number(control.value),true);
  const reset=()=>{
    if(document.activeElement===control)return;
    control.value=String(g.points.length-1);select(Number(control.value),false);
  };
  select(g.points.length-1,false);
  control.addEventListener('input',reveal);
  control.addEventListener('focus',reveal);
  control.addEventListener('blur',reset);
  control.addEventListener('pointermove',event=>{
    if(event.pointerType!=='mouse')return;
    const r=control.getBoundingClientRect();
    const relative=Math.max(0,Math.min(1,(event.clientX-r.left)/r.width));
    control.value=String(Math.round(relative*(g.points.length-1)));reveal();
  });
  control.addEventListener('pointerleave',reset);
}
