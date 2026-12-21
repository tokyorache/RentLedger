import { money, escapeHtml, emptyState } from './ui.js';

export function compactTrendValue(value,kind){const n=Number(value)||0;return n>=10000?(n/1000).toLocaleString('ru-RU',{maximumFractionDigits:0})+' тыс.':Math.round(n).toLocaleString('ru-RU');}
export function trendPointText(value,kind){return kind==='income'||kind==='payout'?money(value):(Number(value)||0).toLocaleString('ru-RU',{maximumFractionDigits:1})+(kind==='minutes'||kind==='balance'?' мин.':kind==='sessions'?' сессий':'');}
export function renderAccountMonthlyChart(items,uid,options={}){
 if(!items.length)return '<div class="empty trend-empty">'+emptyState('Недостаточно данных для графика','Нужен хотя бы один месяц с начислениями.')+'</div>';
 const legendLabel=options.legendLabel||'Начислено за месяц',ariaLabel=options.ariaLabel||'Помесячная динамика начислений аккаунта';
 const W=760,H=330,L=66,R=22,T=28,B=58,PW=W-L-R,PH=H-T-B;
 const values=items.map(x=>Math.max(0,Number(x.value)||0)),maxRaw=Math.max(1,...values),step=Math.pow(10,Math.floor(Math.log10(maxRaw))),max=Math.ceil(maxRaw/(step/2))*(step/2)||1;
 const x=i=>L+(items.length===1?PW/2:PW*i/(items.length-1)),y=v=>T+PH-(v/max)*PH;
 const points=values.map((v,i)=>({x:x(i),y:y(v),v,label:items[i].label}));
 const path=points.map((p,i)=>(i?'L':'M')+p.x.toFixed(1)+' '+p.y.toFixed(1)).join(' ');
 const area=path+' L '+points[points.length-1].x.toFixed(1)+' '+(T+PH)+' L '+points[0].x.toFixed(1)+' '+(T+PH)+' Z';
 let grid='';
 for(let i=0;i<=4;i++){const value=max*i/4,yy=y(value);grid+='<line class="account-chart-grid" x1="'+L+'" y1="'+yy.toFixed(1)+'" x2="'+(W-R)+'" y2="'+yy.toFixed(1)+'"></line><text class="account-chart-y" x="'+(L-12)+'" y="'+(yy+4).toFixed(1)+'" text-anchor="end">'+compactTrendValue(value,'income')+'</text>';}
 const gap=items.length>1?PW/(items.length-1):PW*.5,bw=Math.min(34,Math.max(12,gap*.48));
 const bars=points.map(p=>'<rect class="account-chart-bar" x="'+(p.x-bw/2).toFixed(1)+'" y="'+p.y.toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+Math.max(0,T+PH-p.y).toFixed(1)+'" rx="5"><title>'+escapeHtml(p.label)+' · '+trendPointText(p.v,'income')+'</title></rect>').join('');
 const marks=points.map((p,i)=>'<circle class="account-chart-point" cx="'+p.x.toFixed(1)+'" cy="'+p.y.toFixed(1)+'" r="5"><title>'+escapeHtml(p.label)+' · '+trendPointText(p.v,'income')+'</title></circle>').join('');
 const dense=points.length>8;
 const labels=points.map((p,i)=>{const extra=dense&&i!==0&&i!==points.length-1&&i%3!==0;return '<text class="account-chart-x'+(extra?' account-chart-x-extra':'')+'" x="'+p.x.toFixed(1)+'" y="'+(H-22)+'" text-anchor="'+(i===0?'start':i===points.length-1?'end':'middle')+'">'+escapeHtml(p.label)+'</text>';}).join('');
 const total=values.reduce((a,b)=>a+b,0),peak=Math.max(...values),peakIndex=values.indexOf(peak),average=total/values.length;
 return '<div class="account-chart-shell"><div class="account-chart-summary"><div><span>За период</span><strong>'+money(total)+'</strong></div><div><span>В среднем за месяц</span><strong>'+money(average)+'</strong></div><div><span>Лучший месяц</span><strong>'+escapeHtml(items[peakIndex].label)+' · '+money(peak)+'</strong></div></div><div class="account-chart-legend"><span><i></i> '+escapeHtml(legendLabel)+'</span><span class="account-chart-period">'+items.length+' '+(items.length===1?'месяц':'мес.')+'</span></div><svg class="account-monthly-svg" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+escapeHtml(ariaLabel)+'"><title>'+escapeHtml(ariaLabel)+'</title><defs><linearGradient id="'+uid+'Fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="var(--color-accent)" stop-opacity=".20"></stop><stop offset="100%" stop-color="var(--color-accent)" stop-opacity=".015"></stop></linearGradient></defs>'+grid+'<path class="account-chart-area" d="'+area+'" fill="url(#'+uid+'Fill)"></path>'+bars+'<path class="account-chart-line" d="'+path+'"></path>'+marks+labels+'</svg></div>';
}
export function renderTrendSvg(items,label,uid,kind,priorValues){
 if(!items.length)return '<div class="empty trend-empty">'+emptyState('Нет данных за выбранный период','Измените период или импортируйте данные.')+'</div>';
 const W=760,H=248,L=54,R=18,T=18,B=36,PW=W-L-R,PH=H-T-B;
 const values=items.map(x=>Math.max(0,Number(x.value)||0)), prior=(priorValues||[]).map(x=>Math.max(0,Number(x)||0)), max=Math.max(1,...values,...prior),pts=[];
 values.forEach((v,i)=>pts.push({x:items.length===1?L+PW/2:L+PW*i/(items.length-1),y:T+PH-v/max*PH,v,label:items[i].label}));
 const path=ps=>ps.map((p,i)=>(i?'L':'M')+p.x.toFixed(1)+' '+p.y.toFixed(1)).join(' ');
 const line=path(pts),area=line+' L '+pts[pts.length-1].x.toFixed(1)+' '+(T+PH)+' L '+pts[0].x.toFixed(1)+' '+(T+PH)+' Z';
 const priorPts=prior.map((v,i)=>({x:items.length===1?L+PW/2:L+PW*i/(items.length-1),y:T+PH-v/max*PH,v})),priorLine=path(priorPts);
 let grid='';
 for(let i=0;i<4;i++){const y=T+PH-PH*i/3;grid+='<line class="gridline" x1="'+L+'" y1="'+y.toFixed(1)+'" x2="'+(W-R)+'" y2="'+y.toFixed(1)+'"></line><text x="'+(L-9)+'" y="'+(y+3).toFixed(1)+'" text-anchor="end">'+compactTrendValue(max*i/3,kind)+'</text>';}
 const marks=pts.map(p=>'<circle class="trend-point" cx="'+p.x.toFixed(1)+'" cy="'+p.y.toFixed(1)+'" r="'+(items.length>45?2.7:4)+'"><title>'+escapeHtml(p.label)+' · '+trendPointText(p.v,kind)+'</title></circle>').join('');
 const n=Math.min(6,items.length),ids=[...new Set(Array.from({length:n},(_,i)=>Math.round(i*(items.length-1)/Math.max(1,n-1))))];
 const labels=ids.map(i=>'<text x="'+pts[i].x.toFixed(1)+'" y="'+(H-8)+'" text-anchor="'+(i===0?'start':i===items.length-1?'end':'middle')+'">'+escapeHtml(pts[i].label)+'</text>').join('');
 return '<svg class="trend-svg" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+escapeHtml(label)+'"><title>'+escapeHtml(label)+'</title><defs><linearGradient id="'+uid+'" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="var(--color-accent)" stop-opacity=".24"></stop><stop offset="100%" stop-color="var(--color-accent)" stop-opacity="0"></stop></linearGradient></defs>'+grid+'<path class="trend-area" d="'+area+'" style="fill:url(#'+uid+')"></path><path class="trend-line" d="'+line+'"></path>'+(prior.length?'<path class="trend-prior" d="'+priorLine+'"></path>':'')+marks+labels+'</svg>';
}
export function renderDashboardTrendSvg(items,label,uid,kind,priorValues){
 if(!items.length)return '<div class="empty trend-empty">'+emptyState('Нет данных за выбранный период','Измените период или импортируйте данные.')+'</div>';
 const W=760,H=270,L=48,R=18,T=20,B=38,PW=W-L-R,PH=H-T-B;
 const values=items.map(x=>Math.max(0,Number(x.value)||0)),prior=(priorValues||[]).map(x=>Math.max(0,Number(x)||0)),max=Math.max(1,...values,...prior);
 const pts=values.map((v,i)=>({x:items.length===1?L+PW/2:L+PW*i/(items.length-1),y:T+PH-v/max*PH,v,label:items[i].label}));
 const smooth=ps=>{if(ps.length<2)return ps.length?'M '+ps[0].x+' '+ps[0].y:'';let d='M '+ps[0].x.toFixed(1)+' '+ps[0].y.toFixed(1);for(let i=0;i<ps.length-1;i++){const a=ps[i],b=ps[i+1],dx=(b.x-a.x)/3;d+=' C '+(a.x+dx).toFixed(1)+' '+a.y.toFixed(1)+', '+(b.x-dx).toFixed(1)+' '+b.y.toFixed(1)+', '+b.x.toFixed(1)+' '+b.y.toFixed(1);}return d;};
 const line=smooth(pts),area=line+' L '+pts[pts.length-1].x.toFixed(1)+' '+(T+PH)+' L '+pts[0].x.toFixed(1)+' '+(T+PH)+' Z';
 const priorPts=prior.map((v,i)=>({x:items.length===1?L+PW/2:L+PW*i/(items.length-1),y:T+PH-v/max*PH})),priorLine=smooth(priorPts);
 let grid='';for(let i=0;i<5;i++){const v=max*i/4,y=T+PH-PH*i/4;grid+='<line class="dashboard-gridline" x1="'+L+'" y1="'+y.toFixed(1)+'" x2="'+(W-R)+'" y2="'+y.toFixed(1)+'"></line><text x="'+(L-10)+'" y="'+(y+4).toFixed(1)+'" text-anchor="end">'+compactTrendValue(v,kind)+'</text>';}
 const n=Math.min(6,items.length),ids=[...new Set(Array.from({length:n},(_,i)=>Math.round(i*(items.length-1)/Math.max(1,n-1))))],labels=ids.map(i=>'<text x="'+pts[i].x.toFixed(1)+'" y="'+(H-9)+'" text-anchor="'+(i===0?'start':i===items.length-1?'end':'middle')+'">'+escapeHtml(pts[i].label)+'</text>').join('');
 const last=pts[pts.length-1],marks=pts.map(p=>'<circle class="dashboard-hit" cx="'+p.x.toFixed(1)+'" cy="'+p.y.toFixed(1)+'" r="9"><title>'+escapeHtml(p.label)+' · '+trendPointText(p.v,kind)+'</title></circle>').join('');
 return '<svg class="dashboard-trend-svg" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+escapeHtml(label)+'"><title>'+escapeHtml(label)+'</title><defs><linearGradient id="'+uid+'" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="var(--color-accent)" stop-opacity=".38"></stop><stop offset="100%" stop-color="var(--color-accent)" stop-opacity=".015"></stop></linearGradient><filter id="'+uid+'Glow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="5" result="blur"></feGaussianBlur><feMerge><feMergeNode in="blur"></feMergeNode><feMergeNode in="SourceGraphic"></feMergeNode></feMerge></filter></defs>'+grid+'<path class="dashboard-trend-area" d="'+area+'" fill="url(#'+uid+')"></path>'+(prior.length?'<path class="dashboard-trend-prior" d="'+priorLine+'"></path>':'')+'<path class="dashboard-trend-line" d="'+line+'"></path>'+marks+'<circle class="dashboard-trend-last-glow" cx="'+last.x.toFixed(1)+'" cy="'+last.y.toFixed(1)+'" r="10" filter="url(#'+uid+'Glow)"></circle><circle class="dashboard-trend-last" cx="'+last.x.toFixed(1)+'" cy="'+last.y.toFixed(1)+'" r="5.5"></circle>'+labels+'</svg>';
}
