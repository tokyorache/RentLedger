// Canonical RentLedger mark. ViewBox (0,0,64,64); all units are vector units.
// Half of an isosceles triangular funnel with a circular fillet at each
// horizontal corner. The diagonal cut ends on the straight outer sides.
export const center=32;
export const radius=3.2;
export const leftVertex={x:1.5,y:5};
export const apex={x:32,y:49};
export const slope=(apex.y-leftVertex.y)/(apex.x-leftVertex.x);
const hyp=Math.hypot(apex.x-leftVertex.x,apex.y-leftVertex.y);
const ux=(apex.x-leftVertex.x)/hyp, uy=(apex.y-leftVertex.y)/hyp;
const length=radius*(1+ux)/uy;
export const horizontal={x:leftVertex.x+length,y:leftVertex.y};
export const tangent={x:leftVertex.x+length*ux,y:leftVertex.y+length*uy};
export const circle={x:horizontal.x,y:horizontal.y+radius};
export const cutSlope=-5/9;
export const cutY=30;
const intercept=cutY-cutSlope*center;
export const leftCut={
 x:(intercept-leftVertex.y+slope*leftVertex.x)/(slope-cutSlope),
};
leftCut.y=leftVertex.y+slope*(leftCut.x-leftVertex.x);
export const rightCut={
 x:(leftVertex.y+slope*(64-leftVertex.x)-intercept)/(slope+cutSlope),
};
rightCut.y=intercept+cutSlope*rightCut.x;
const f=n=>Number(n.toFixed(7)).toString();
const point=(x,y)=>f(x)+' '+f(y);
export const halfPath=[
 'M'+point(horizontal.x,horizontal.y),'H'+f(64-horizontal.x),
 'A'+f(radius)+' '+f(radius)+' 0 0 1 '+point(64-tangent.x,tangent.y),
 'L'+point(rightCut.x,rightCut.y),point(leftCut.x,leftCut.y),point(tangent.x,tangent.y),
 'A'+f(radius)+' '+f(radius)+' 0 0 1 '+point(horizontal.x,horizontal.y),'Z',
].join(' ');
export const mark='<path d="'+halfPath+'"/><path d="'+halfPath+'" transform="rotate(180 32 32)"/>';
export const background='#101112', foreground='#f6f7f8';
export const normalScale=.76, maskableScale=.60, faviconScale=.86;
export function artwork(size,scale,rounded=false){
 return '<svg xmlns="http://www.w3.org/2000/svg" width="'+size+'" height="'+size+'" viewBox="0 0 64 64"><rect width="64" height="64"'+(rounded?' rx="12"':'')+' fill="'+background+'"/><g fill="'+foreground+'" transform="translate(32 32) scale('+scale+') translate(-32 -32)">'+mark+'</g></svg>';
}
