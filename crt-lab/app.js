
{
const CFG = Object.assign({LIVE_SYMBOL:"PAXGUSDT",LIVE_LABEL:"Oro live (PAXG)",DEFAULT_SOURCE:"live",SUPABASE_URL:"",SUPABASE_ANON_KEY:""}, window.CFG||{});
const $ = s => document.querySelector(s);
const TF = {M5:300, M15:900, M30:1800, H1:3600, H4:14400};
const ZONES = [
  ['range','Range CRT','#d4af37'],['crh','CRH','#f3d98b'],['crl','CRL','#c98b2e'],['eq','50% range','#8f887a'],
  ['ts','Turtle Soup','#e07bd6'],['sweep','Sweep','#ffe066'],['mss','MSS / OB','#5ec8e5'],['tp','Take profit','#3dbb84'],
  ['sl','Stop loss','#e0565b'],['dol','DOL (bias)','#ffd24a'],['tdo','True Day Open','#a9a395']
];
const NUMS = ['minRisk','maxShow','maxInside','swing','tsLook','ltfSwing','mssLook','buf','minRR','partial'];
const SELS = ['htf','keyMode','entry','tz'];
const CHKS = ['noWeekend','useBias','useWin','mClassic','mTwo','mInside','mDouble'];
const S = {strategy:'crt', htf:'H4', ltf:'M15', keyMode:'key', entry:'ob', tz:'utc', useBias:true, useWin:false, noWeekend:true, minRisk:2,
  mClassic:true, mTwo:true, mInside:true, mDouble:true, maxShow:2, maxInside:2, swing:2, tsLook:30, ltfSwing:2,
  mssLook:20, buf:0.5, minRR:1, partial:50,
  show:Object.fromEntries(ZONES.map(z=>[z[0],true])), col:Object.fromEntries(ZONES.map(z=>[z[0],z[2]]))};
let base = [], baseSec = 300, cur = {L:[], H:[], D:[], ls:900, hs:14400, setups:[], tdo:[], bias:null, ver:0, sel:null};
let profile = null, db = null, uid = null, store = 'none';

/* ---------- ora di New York ---------- */
function nthSun(y,m,n){const dow=new Date(Date.UTC(y,m,1)).getUTCDay();return Date.UTC(y,m,1+((7-dow)%7)+(n-1)*7)/1000}
function nyOff(t){
  if(S.tz==='broker') return -7;
  const y=new Date(t*1000).getUTCFullYear();
  return t>=nthSun(y,2,2)+7*3600&&t<nthSun(y,10,1)+6*3600?-4:-5;
}
const nyMin=t=>{const s=t+nyOff(t)*3600;return Math.floor((((s%86400)+86400)%86400)/60)};
const PH = {H1:0, H4:3600, D:17*3600}; // H4 alle 1,5,9,13,17,21 NY; giorno dalle 17:00 NY

/* ---------- dati demo ---------- */
function rng(a){return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
let G=null;
function nextBar(){
  const r=G.r, g=()=>{let u=0;for(let i=0;i<6;i++)u+=r();return u-3};
  if(G.i%160===0) G.mu=(r()-.5)*0.6;
  const t=G.t, hr=new Date(t*1000).getUTCHours(), v=hr>=12&&hr<17?1.9:hr<6?0.7:1.15;
  const o=G.p; let h=o,l=o,c=o;
  for(let k=0;k<5;k++){c+=G.mu*0.2+(3700-c)*0.0004+g()*v*0.6;h=Math.max(h,c);l=Math.min(l,c)}
  G.p=c; G.t+=300; G.i++;
  return {time:t,open:+o.toFixed(2),high:+h.toFixed(2),low:+l.toFixed(2),close:+c.toFixed(2)};
}
function gen(){
  const n=8064, end=Math.floor(Date.now()/1000/300)*300;
  G={r:rng(42),p:3690,mu:0,i:0,t:end-n*300};
  const out=[]; for(let i=0;i<n;i++) out.push(nextBar());
  return out;
}
function agg(bars, sec, phase=0){
  const out=[]; let c=null;
  for(const b of bars){
    const o=nyOff(b.time)*3600, t=Math.floor((b.time+o-phase)/sec)*sec+phase-o;
    if(!c||c.time!==t){c={time:t,open:b.open,high:b.high,low:b.low,close:b.close};out.push(c)}
    else{c.high=Math.max(c.high,b.high);c.low=Math.min(c.low,b.low);c.close=b.close}
  }
  return out;
}
const findIdx=(A,t)=>{let lo=0,hi=A.length;while(lo<hi){const m=(lo+hi)>>1;if(A[m].time<t)lo=m+1;else hi=m}return lo};

/* ---------- bias DOL dalla candela daily ---------- */
function biasFor(D,d){
  if(d<2) return null;
  const a=D[d-1], b=D[d-2];
  let dir, why;
  if(a.close>b.high){dir=1;why='chiusura sopra il giorno prima'}
  else if(a.close<b.low){dir=-1;why='chiusura sotto il giorno prima'}
  else if(a.high>b.high&&a.low>=b.low){dir=-1;why='stoppino sopra, chiusura dentro'}
  else if(a.low<b.low&&a.high<=b.high){dir=1;why='stoppino sotto, chiusura dentro'}
  else{const tr=a.close-D[Math.max(0,d-6)].close;dir=tr>0?-1:1;why=tr>0?'chiusura dentro in trend rialzista':'chiusura dentro in trend ribassista'}
  return {dir,why,dol:dir>0?a.high:a.low,t:D[d].time};
}

/* ---------- rilevamento CRT ---------- */
function keyOk(t,hs){
  if(S.keyMode==='all') return true;
  const h=Math.floor(nyMin(t)/60);
  if(S.keyMode==='9am') return h===9;
  return hs===TF.H4?[1,5,9].includes(h):[2,3,8,9,10].includes(h);
}
function findRange(H,k){
  const c2=H[k];
  const maxN=S.mInside?S.maxInside:0;
  for(let n=0;n<=maxN;n++){
    const j=k-1-n; if(j<0) break;
    const R=H[j]; let ok=true;
    for(let m=j+1;m<k;m++) if(H[m].high>R.high||H[m].low<R.low){ok=false;break}
    if(!ok) break;
    const sL=c2.low<R.low, sH=c2.high>R.high;
    if(sL===sH) continue;
    const dir=sL?1:-1, inside=c2.close>R.low&&c2.close<R.high, two=dir>0?c2.close>=R.high:c2.close<=R.low;
    if(n>0){if(inside) return {j,dir,model:'Inside Bar'};continue}
    if(inside&&S.mClassic) return {j,dir,model:'Classic'};
    if(two&&S.mTwo) return {j,dir,model:'Two Candle'};
  }
  if(S.mDouble&&k>=2){
    const R=H[k-2], p=H[k-1];
    const pIn=p.close>R.low&&p.close<R.high, cIn=c2.close>R.low&&c2.close<R.high;
    const pL=p.low<R.low&&p.high<=R.high, pH=p.high>R.high&&p.low>=R.low;
    if(pIn&&cIn){
      if(pH&&c2.low<R.low&&c2.high<=Math.max(R.high,p.high)) return {j:k-2,dir:1,model:'Double Purge'};
      if(pL&&c2.high>R.high&&c2.low>=Math.min(R.low,p.low)) return {j:k-2,dir:-1,model:'Double Purge'};
    }
  }
  return null;
}
function mkSig(dir,kind,t,price,x,crh,crl,mid,status){
  const sl=dir>0?x-S.buf:x+S.buf, tp=dir>0?crh:crl, risk=Math.abs(price-sl);
  const rr=risk>0?(tp-price)*dir/risk:0, m=nyMin(t);
  return {dir,kind,t,price,sl,tp,tp1:S.partial>0&&(dir>0?mid>price:mid<price)?mid:null,rr,status,
    valid:rr>=S.minRR&&risk>=S.minRisk&&(!S.useWin||(m>=540&&m<=630))};
}
function detect(L,H,D,hs){
  const out=[], s=S.swing, q=S.ltfSwing, ls=cur.ls;
  for(let k=1;k<H.length;k++){
    const c2=H[k];
    if(!keyOk(c2.time,hs)) continue;
    const f=findRange(H,k); if(!f) continue;
    const {j,dir,model}=f, R=H[j], crh=R.high, crl=R.low, mid=(crh+crl)/2;
    const bias=biasFor(D,findIdx(D,c2.time+1)-1);
    if(S.useBias&&bias&&bias.dir!==dir) continue;
    const st={dir,model,bias,t1:R.time,t1End:H[k-1].time+hs,t2:c2.time,crh,crl,mid,tEnd:c2.time+2*hs,
      forming:k===H.length-1,sweepT:c2.time,sweepP:dir>0?c2.low:c2.high};
    // Turtle soup: swing HTF non ancora preso oltre il range
    for(let jj=j-s;jj>=s&&jj>=j-S.tsLook;jj--){
      let ok=true;
      for(let d=1;d<=s;d++){
        if(dir>0){if(H[jj-d].low<=H[jj].low||H[jj+d].low<=H[jj].low){ok=false;break}}
        else{if(H[jj-d].high>=H[jj].high||H[jj+d].high>=H[jj].high){ok=false;break}}
      }
      if(!ok) continue;
      const lv=dir>0?H[jj].low:H[jj].high;
      if(dir>0?lv>=crl:lv<=crh) continue;
      let taken=false;
      for(let m=jj+1;m<k;m++) if(dir>0?H[m].low<lv:H[m].high>lv){taken=true;break}
      if(taken) continue;
      st.ts={t:H[jj].time,p:lv,swept:dir>0?c2.low<lv:c2.high>lv}; break;
    }
    // sweep sul TF basso
    const a=findIdx(L,c2.time), b=findIdx(L,c2.time+hs), e=Math.min(findIdx(L,c2.time+2*hs),L.length);
    let si=-1, ext=dir>0?Infinity:-Infinity;
    for(let m=a;m<b&&m<L.length;m++){
      if(dir>0&&L[m].low<ext){ext=L[m].low;si=m}
      if(dir<0&&L[m].high>ext){ext=L[m].high;si=m}
    }
    if(si<0||(dir>0?ext>=crl:ext<=crh)){out.push(st);continue}
    st.sweepT=L[si].time; st.sweepP=ext;
    let entryI=-1, entry=null, x=ext;
    if(S.entry==='mss'){
      let sw=-1;
      for(let m=si-q;m>=q&&m>=si-S.mssLook;m--){
        let ok=true;
        for(let d=1;d<=q;d++){
          if(dir>0){if(L[m-d].high>=L[m].high||L[m+d].high>=L[m].high){ok=false;break}}
          else{if(L[m-d].low<=L[m].low||L[m+d].low<=L[m].low){ok=false;break}}
        }
        if(ok){sw=m;break}
      }
      if(sw>=0){
        const lvl=dir>0?L[sw].high:L[sw].low; st.lvl={t1:L[sw].time,p:lvl,wait:true,name:'MSS'};
        for(let m=si+1;m<e;m++){
          if(dir>0){if(L[m].low<x)x=L[m].low;if(L[m].close>lvl){entryI=m;entry=L[m].close;break}}
          else{if(L[m].high>x)x=L[m].high;if(L[m].close<lvl){entryI=m;entry=L[m].close;break}}
        }
        if(entryI>=0){st.lvl.wait=false;st.lvl.t2=L[entryI].time}
      }
    }else{
      // Model #1: la candela che scava sotto il minimo (sopra il massimo) e viene inglobata = OB
      let ob=si;
      for(let m=si;m>=Math.max(0,si-3);m--) if(dir>0?L[m].close<L[m].open:L[m].close>L[m].open){ob=m;break}
      const lvl=dir>0?L[ob].high:L[ob].low;
      st.lvl={t1:L[ob].time,p:lvl,wait:true,name:'OB',obLow:L[ob].low,obHigh:L[ob].high};
      let ei=-1;
      for(let m=si+1;m<e;m++){
        if(dir>0){if(L[m].low<x)x=L[m].low;if(L[m].close>lvl){ei=m;break}}
        else{if(L[m].high>x)x=L[m].high;if(L[m].close<lvl){ei=m;break}}
      }
      if(ei>=0){
        st.lvl.t2=L[ei].time;
        let status='attesa';
        for(let m=ei+1;m<e;m++){
          if(dir>0?L[m].low<x:L[m].high>x){status='annullato';break}
          if(dir>0?L[m].low<=lvl:L[m].high>=lvl){entryI=m;entry=lvl;status='eseguito';break}
        }
        if(status==='attesa'&&L[L.length-1].time>=c2.time+2*hs-cur.ls) status='scaduto';
        if(entryI>=0){st.lvl.wait=false;st.lvl.t2=L[entryI].time}
        st.sig=mkSig(dir,'LIMIT',L[ei].time,lvl,x,crh,crl,mid,status);
      }
    }
    if(S.entry==='mss'&&entryI>=0) st.sig=mkSig(dir,'MERCATO',L[entryI].time,entry,x,crh,crl,mid,'eseguito');
    if(entryI<0){out.push(st);continue}
    const sl=dir>0?x-S.buf:x+S.buf, tp=dir>0?crh:crl, risk=Math.abs(entry-sl);
    if(risk<=0||(dir>0?tp<=entry:tp>=entry)){out.push(st);continue}
    const rr=Math.abs(tp-entry)/risk, p=S.partial/100;
    const tp1=p>0&&(dir>0?mid>entry:mid<entry)?mid:null, r1=tp1?Math.abs(tp1-entry)/risk:0;
    const em=nyMin(L[entryI].time), inWin=em>=540&&em<=630;
    let res='aperto', exitT=null, pnl=0, hit1=false, slc=sl;
    for(let m=entryI+(S.entry==='ob'?0:1);m<L.length;m++){
      const B=L[m];
      if(m===entryI){ // barra di fill dell'OB: conta solo i livelli raggiunti dopo il tocco
        if(dir>0?B.low<=slc:B.high>=slc){res='stop';exitT=B.time;pnl=-1;break}
        continue;
      }
      if(dir>0?B.low<=slc:B.high>=slc){res=hit1?'BE':'stop';exitT=B.time;pnl=hit1?p*r1:-1;break}
      if(tp1&&!hit1&&(dir>0?B.high>=tp1:B.low<=tp1)){hit1=true;slc=entry}
      if(dir>0?B.high>=tp:B.low<=tp){res='target';exitT=B.time;pnl=tp1?p*r1+(1-p)*rr:rr;break}
    }
    st.trade={t:L[entryI].time,entry,sl,tp,tp1,rr,res,exitT,pnl,hit1,
      valid:rr>=S.minRR&&risk>=S.minRisk&&(!S.useWin||inWin),barLow:L[entryI].low,barHigh:L[entryI].high};
    out.push(st);
  }
  return out;
}

/* ---------- grafico ---------- */
const chart = LightweightCharts.createChart($('#chart'), {
  autoSize:true,
  layout:{background:{type:'solid',color:'#0b0b0c'},textColor:'#a9a395',fontFamily:'Manrope, sans-serif'},
  grid:{vertLines:{color:'#17161a'},horzLines:{color:'#17161a'}},
  rightPriceScale:{borderColor:'#2b2620'},
  timeScale:{borderColor:'#2b2620',timeVisible:true,rightOffset:12},
  crosshair:{mode:0}
});
const series = chart.addCandlestickSeries({upColor:'#d4af37',downColor:'#4a4741',borderVisible:true,borderUpColor:'#d4af37',borderDownColor:'#b9b3a6',wickUpColor:'#d4af37',wickDownColor:'#b9b3a6'});
const cv=$('#ov'), ctx=cv.getContext('2d'), box=$('.chartbox');
const fmt=p=>p.toFixed(2);
function legend(b){
  if(!b) return; const c=b.close>=b.open?'up':'dn';
  $('#legend').innerHTML=`<strong>${esc($('#sym').textContent)}</strong> · ${S.ltf} · <span class="num">O <span class="${c}">${fmt(b.open)}</span> H <span class="${c}">${fmt(b.high)}</span> L <span class="${c}">${fmt(b.low)}</span> C <span class="${c}">${fmt(b.close)}</span></span>`;
}
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
chart.subscribeCrosshairMove(p=>{const d=p&&p.seriesData?p.seriesData.get(series):null;legend(d||cur.L[cur.L.length-1])});

function xOf(t,off=0){
  const L=cur.L; if(!L.length) return null; const n=L.length-1; let i;
  if(t>=L[n].time) i=n+(t-L[n].time)/cur.ls;
  else if(t<=L[0].time) i=(t-L[0].time)/cur.ls;
  else{const lo=findIdx(L,t);i=L[lo].time===t?lo:lo-1+(t-L[lo-1].time)/(L[lo].time-L[lo-1].time)}
  return chart.timeScale().logicalToCoordinate(i+off);
}
const yOf=p=>series.priceToCoordinate(p);
function hline(t1,t2,p,col,w,dash,label){
  const x1=xOf(t1),x2=xOf(t2),y=yOf(p); if(x1==null||x2==null||y==null) return;
  ctx.strokeStyle=col; ctx.lineWidth=w; ctx.setLineDash(dash||[]);
  ctx.beginPath(); ctx.moveTo(x1,y); ctx.lineTo(x2,y); ctx.stroke(); ctx.setLineDash([]);
  if(label) LB.push({x:x2+4,y:y+4,s:label,c:col});
}
function rect(t1,t2,p1,p2,col,a,off=-.5){
  const x1=xOf(t1,off),x2=xOf(t2,off),y1=yOf(p1),y2=yOf(p2); if(x1==null||x2==null||y1==null||y2==null) return;
  ctx.globalAlpha=a; ctx.fillStyle=col; ctx.fillRect(x1,Math.min(y1,y2),x2-x1,Math.abs(y2-y1)); ctx.globalAlpha=1;
}
function arrow(t,p,dir,col,big){
  const x=xOf(t), y=yOf(p); if(x==null||y==null) return;
  const s=big?9:7, y0=dir>0?y+6:y-6, d=dir>0?1:-1;
  ctx.fillStyle=col; ctx.beginPath();
  ctx.moveTo(x,y0); ctx.lineTo(x-s,y0+d*s*1.3); ctx.lineTo(x-s/3,y0+d*s*1.3); ctx.lineTo(x-s/3,y0+d*s*2.4);
  ctx.lineTo(x+s/3,y0+d*s*2.4); ctx.lineTo(x+s/3,y0+d*s*1.3); ctx.lineTo(x+s,y0+d*s*1.3); ctx.closePath(); ctx.fill();
}
function text(t,p,str,col,dy=4){const x=xOf(t),y=yOf(p);if(x==null||y==null)return;LB.push({x:x+4,y:y+dy,s:str,c:col})}
let LB=[];
// scritte: dentro il grafico e mai sovrapposte
function flushLabels(paneW){
  ctx.font='600 11px Manrope, sans-serif';
  const done=[];
  LB.sort((a,b)=>a.y-b.y);
  for(const l of LB){
    const w=ctx.measureText(l.s).width;
    let x=Math.min(l.x,paneW-w-4), y=l.y, moved=true, n=0;
    while(moved&&n<20){moved=false;n++;
      for(const d of done) if(Math.abs(d.y-y)<13&&x<d.x+d.w+4&&d.x<x+w+4){y=d.y+13;moved=true}}
    ctx.fillStyle=l.c; ctx.fillText(l.s,x,y); done.push({x,y,w});
  }
  LB=[];
}

function draw(){
  const dpr=window.devicePixelRatio||1, w=box.clientWidth, h=box.clientHeight;
  if(cv.width!==w*dpr||cv.height!==h*dpr){cv.width=w*dpr;cv.height=h*dpr;cv.style.width=w+'px';cv.style.height=h+'px'}
  ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,w,h); LB=[];
  if(S.strategy!=='crt'||!cur.L.length) return;
  ctx.save(); ctx.beginPath(); ctx.rect(0,0,chart.timeScale().width(),h-chart.timeScale().height()); ctx.clip();
  const C=S.col, V=S.show, L=cur.L, lastT=L[L.length-1].time;
  if(V.dol&&cur.bias){const b=cur.bias;hline(b.t,b.t+86400,b.dol,C.dol,1.5,[8,4],'DOL '+(b.dir>0?'▲':'▼'))}
  if(V.tdo) cur.tdo.slice(-2).forEach((o,i,a)=>hline(o.t,o.t+17*3600,o.p,C.tdo,1,[2,3],i===a.length-1?'True Day Open':''));
  const N=cur.setups.length, vis=cur.setups.filter((s,i)=>i>=N-S.maxShow||s.t1===cur.sel);
  for(const s of vis){
    const lab=s===vis[vis.length-1]||s.t1===cur.sel, T=x=>lab?x:'', tr=s.trade, hasT=!!(tr&&V.tp&&V.sl);
    const rc=s.forming?'#6f6a60':(s.dir>0?C.range:'#e0565b');
    if(V.range){rect(s.t1,s.t1End,s.crh,s.crl,rc,.16);if(lab)text(s.t1,s.crh,s.model,'#f3d98b',-6)}
    if(V.crh) hline(s.t1,s.tEnd,s.crh,C.crh,1.2,null,T(hasT&&s.dir>0?'':'CRH'));
    if(V.crl) hline(s.t1,s.tEnd,s.crl,C.crl,1.2,null,T(hasT&&s.dir<0?'':'CRL'));
    if(V.eq) hline(s.t1,s.tEnd,s.mid,C.eq,1,[4,4],T(hasT&&tr.tp1?'':'50%'));
    if(V.ts&&s.ts) hline(s.ts.t,s.tEnd,s.ts.p,C.ts,s.ts.swept?2:1,s.ts.swept?null:[5,4],T(s.ts.swept?'TS preso':'TS'));
    if(V.sweep) arrow(s.sweepT,s.sweepP,s.dir,C.sweep);
    if(s.lvl&&V.mss){
      const live=s.tEnd>lastT;
      if(s.lvl.wait) hline(s.lvl.t1,live?lastT+5*cur.ls:s.tEnd,s.lvl.p,C.mss,1,[2,3],live&&lab?s.lvl.name+' (attesa)':'');
      else hline(s.lvl.t1,s.lvl.t2,s.lvl.p,C.mss,2,null,T(s.lvl.name));
      if(s.lvl.name==='OB'&&lab) rect(s.lvl.t1,s.lvl.t1+cur.ls,s.lvl.obHigh,s.lvl.obLow,C.mss,.35);
    }
    if(hasT){
      const t2=tr.exitT||(tr.t+20*cur.ls), a=tr.valid?.25:.08;
      rect(tr.t,t2,tr.entry,tr.tp,C.tp,a,0); rect(tr.t,t2,tr.entry,tr.sl,C.sl,a,0);
      if(lab){
        text(t2,tr.tp,'TP2 = '+(s.dir>0?'CRH ':'CRL ')+fmt(tr.tp),'#e6e6e6'); text(t2,tr.sl,'SL '+fmt(tr.sl),'#e6e6e6');
        if(tr.tp1) text(t2,tr.tp1,'TP1 = 50% '+fmt(tr.tp1),'#e6e6e6');
        text(t2,tr.entry,(s.dir>0?'BUY ':'SELL ')+fmt(tr.entry)+'  RR '+tr.rr.toFixed(1),'#ffffff');
      }
    }
    if(tr&&V.mss) arrow(tr.t,s.dir>0?tr.barLow:tr.barHigh,s.dir,C.mss,true);
  }
  flushLabels(chart.timeScale().width());
  ctx.restore();
}
let sig='';
(function loop(){
  const r=chart.timeScale().getVisibleLogicalRange(), last=cur.L[cur.L.length-1];
  const k=r?`${r.from.toFixed(2)}|${r.to.toFixed(2)}|${last?series.priceToCoordinate(last.close):0}|${box.clientWidth}|${box.clientHeight}|${cur.ver}`:'';
  if(k!==sig){sig=k;draw()}
  requestAnimationFrame(loop);
})();

/* ---------- ricalcolo ---------- */
// mercato dell'oro chiuso: da venerdì 17:00 a domenica 17:00 ora di New York
function isWknd(t){const x=new Date((t+nyOff(t)*3600)*1000),d=x.getUTCDay(),h=x.getUTCHours();return d===6||(d===5&&h>=17)||(d===0&&h<17)}
function rebuild(keepView){
  if(TF[S.ltf]<baseSec) S.ltf=['M5','M15','M30'].find(k=>TF[k]>=baseSec)||S.ltf;
  if(TF[S.ltf]>=TF[S.htf]) S.htf='H4';
  cur.ls=TF[S.ltf]; cur.hs=TF[S.htf];
  const B=S.noWeekend?base.filter(b=>!isWknd(b.time)):base;
  cur.L=TF[S.ltf]===baseSec?B:agg(B,cur.ls);
  cur.H=agg(B,cur.hs,PH[S.htf]); cur.D=agg(B,86400,PH.D);
  cur.bias=biasFor(cur.D,cur.D.length-1);
  cur.setups=S.strategy==='crt'?detect(cur.L,cur.H,cur.D,cur.hs):[];
  cur.tdo=[]; for(let i=1;i<cur.L.length;i++) if(nyMin(cur.L[i].time)<cur.ls/60&&nyMin(cur.L[i-1].time)>=cur.ls/60) cur.tdo.push({t:cur.L[i].time,p:cur.L[i].open});
  cur.ver++;
  const range=chart.timeScale().getVisibleLogicalRange();
  series.setData(cur.L);
  if(!keepView||!range) chart.timeScale().setVisibleLogicalRange({from:cur.L.length-160,to:cur.L.length+14});
  renderTF(); renderSignals(); renderFeed(); renderBias(); legend(cur.L[cur.L.length-1]); sig='';
}
function renderTF(){
  $('#tfs').innerHTML=['M5','M15','M30'].map(k=>`<button type="button" data-tf="${k}" aria-pressed="${k===S.ltf}" ${TF[k]<baseSec||TF[k]>=TF[S.htf]?'disabled style="opacity:.35"':''}>${k}</button>`).join('');
}
function renderBias(){
  const b=cur.bias, el=$('#biasBox');
  if(!b||S.strategy!=='crt'){el.innerHTML='';return}
  el.innerHTML=`<span>Bias di oggi</span><strong class="${b.dir>0?'up':'dn'}">${b.dir>0?'Rialzista':'Ribassista'}</strong><span class="num">DOL ${fmt(b.dol)}</span><small>${b.why}</small>`;
}
const RES={target:['Target','up'],BE:['TP1 + BE','up'],stop:['Stop','dn'],aperto:['Aperto','mu']};
/* ---------- segnali BUY / SELL LIMIT sotto il grafico ---------- */
const seen=new Set(); let feedReady=false;
const ST={attesa:['In attesa','gold'],eseguito:['Eseguito','up'],annullato:['Annullato','dn'],scaduto:['Scaduto','mu']};
const OUT={target:['Chiuso al target','up'],BE:['TP1 + breakeven','up'],stop:['Chiuso in stop','dn']};
function nyLabel(t){const s=t+nyOff(t)*3600,x=new Date(s*1000);return String(x.getUTCDate()).padStart(2,'0')+'/'+String(x.getUTCMonth()+1).padStart(2,'0')+' '+String(x.getUTCHours()).padStart(2,'0')+':'+String(x.getUTCMinutes()).padStart(2,'0')+' NY'}
// storico: ogni segnale nato resta salvato, anche se poi il setup si annulla
let sigLog=null, logKey='', feedAll=false;
function curLogKey(){return 'crtlab.sig.'+[$('#sym').textContent,S.htf,S.ltf,S.entry,S.keyMode,S.useBias,S.useWin,S.noWeekend,S.minRR,S.minRisk,S.mClassic,S.mTwo,S.mInside,S.mDouble].join('|')}
function loadLog(){const k=curLogKey();if(k===logKey&&sigLog)return;logKey=k;feedReady=false;try{sigLog=JSON.parse(localStorage.getItem(k)||'{}')}catch(e){sigLog={}}}
function saveLog(){try{const v=Object.values(sigLog).sort((a,b)=>b.t-a.t).slice(0,300);const o={};for(const x of v)o[x.t+'|'+x.dir]=x;sigLog=o;localStorage.setItem(logKey,JSON.stringify(o))}catch(e){}}
function renderFeed(){
  const box=$('#feedList'); if(!box) return;
  if(S.strategy!=='crt'){box.innerHTML='<p class="hint">Attiva la strategia per vedere i segnali.</p>';return}
  loadLog();
  const now=new Set(), fresh=[];
  for(const s of cur.setups){
    if(!s.sig||!s.sig.valid) continue;
    const g=s.sig, k=g.t+'|'+g.dir, tr=s.trade; now.add(k);
    if(!sigLog[k]&&feedReady) fresh.push(k);
    sigLog[k]={t:g.t,dir:g.dir,kind:g.kind,price:g.price,sl:g.sl,tp:g.tp,tp1:g.tp1,rr:g.rr,status:g.status,
      model:s.model,s1:s.t1,res:tr&&g.status==='eseguito'?tr.res:null,pnl:tr?tr.pnl:0};
  }
  const first=cur.L.length?cur.L[0].time:0;
  for(const k in sigLog){const x=sigLog[k];if(!now.has(k)&&x.t>=first&&x.status==='attesa')x.status='annullato'}
  saveLog();
  const list=Object.values(sigLog).sort((a,b)=>b.t-a.t);
  box.classList.toggle('all',feedAll);
  box.innerHTML=list.length?list.map(g=>{
    const k=g.t+'|'+g.dir;
    let st=ST[g.status]||ST.scaduto;
    if(g.status==='eseguito'&&OUT[g.res]) st=[OUT[g.res][0]+' '+(g.pnl>=0?'+':'')+g.pnl.toFixed(1)+'R',OUT[g.res][1]];
    return `<article class="sg ${g.dir>0?'buy':'sell'}${fresh.includes(k)?' new':''}" data-s="${g.s1}" data-t="${g.t}" tabindex="0">
      <div class="sg-h"><strong>${g.dir>0?'BUY':'SELL'} ${esc(g.kind)}</strong><span class="pill ${st[1]}">${st[0]}</span></div>
      <div class="sg-p num">${fmt(g.price)}</div>
      <dl class="num"><div><dt>SL</dt><dd>${fmt(g.sl)}</dd></div><div><dt>TP1</dt><dd>${g.tp1?fmt(g.tp1):'—'}</dd></div><div><dt>TP2</dt><dd>${fmt(g.tp)}</dd></div><div><dt>RR</dt><dd>${g.rr.toFixed(1)}</dd></div></dl>
      <div class="sg-f">${esc(g.model)} · ${nyLabel(g.t)}</div></article>`}).join('')
    :'<p class="hint">Nessun segnale con queste regole. Prova "Candele: Tutte" o togli il filtro bias.</p>';
  const more=$('#feedMore'); if(more){more.hidden=list.length<=6;more.textContent=feedAll?'Mostra meno':`Mostra tutti i segnali (${list.length})`}
  $('#feedCount').textContent=list.length?`${list.length} segnali`:'';
  if(fresh.length){const g=sigLog[fresh[0]];toast(`Nuovo segnale: ${g.dir>0?'BUY':'SELL'} ${g.kind} a ${fmt(g.price)}`)}
  feedReady=true;
}
let toastT=null;
function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('on'),4000)}
$('#feedMore').onclick=()=>{feedAll=!feedAll;renderFeed()};
$('#feedList').addEventListener('click',e=>{
  const c=e.target.closest('.sg'); if(!c) return;
  const i=findIdx(cur.L,+c.dataset.t); cur.sel=+c.dataset.s; sig='';
  chart.timeScale().setVisibleLogicalRange({from:i-70,to:i+50}); box.scrollIntoView({behavior:'smooth',block:'start'});
});
/* simulazione live sui dati demo */
let liveT=null;
function setLive(sp){
  clearInterval(liveT); liveT=null;
  document.querySelectorAll('[data-live]').forEach(b=>b.setAttribute('aria-pressed',String(+b.dataset.live===sp)));
  $('#liveDot').classList.toggle('on',sp>0);
  if(!sp||!G) return;
  liveT=setInterval(()=>{
    const r=chart.timeScale().getVisibleLogicalRange(), atEnd=r&&r.to>=cur.L.length-3;
    for(let k=0;k<sp;k++) base.push(nextBar());
    rebuild(true); if(atEnd) chart.timeScale().scrollToRealTime();
  },1000);
}
$('#liveCtl').addEventListener('click',e=>{const b=e.target.closest('[data-live]');if(b)setLive(+b.dataset.live)});
function renderSignals(){
  const tr=cur.setups.filter(s=>s.trade&&s.trade.valid);
  const closed=tr.filter(s=>s.trade.res!=='aperto'), wins=closed.filter(s=>s.trade.pnl>0);
  const R=closed.reduce((a,s)=>a+s.trade.pnl,0), on=S.strategy==='crt';
  $('#sigTitle').textContent=on?'Segnali CRT Albania':'Nessuna strategia attiva';
  $('#stats').innerHTML=on?[
    ['Setup CRT validi',cur.setups.length,''],
    ['Entrate',tr.length,''],
    ['Trade in profitto',closed.length?Math.round(wins.length/closed.length*100)+'%':'—',''],
    ['Risultato',(R>=0?'+':'')+R.toFixed(1)+' R',R>=0?'up':'dn']
  ].map(([a,b,c])=>`<div class="stat"><span>${a}</span><strong class="num ${c}">${b}</strong></div>`).join(''):'';
  const d=t=>{const s=t+nyOff(t)*3600,x=new Date(s*1000);return String(x.getUTCDate()).padStart(2,'0')+'/'+String(x.getUTCMonth()+1).padStart(2,'0')+' '+String(x.getUTCHours()).padStart(2,'0')+':'+String(x.getUTCMinutes()).padStart(2,'0')};
  $('#rows').innerHTML=on?tr.slice().reverse().map(s=>{const t=s.trade,r=RES[t.res];return`<tr data-t="${t.t}" data-s="${s.t1}">
    <td class="num">${d(t.t)}</td><td>${s.model}</td><td class="${s.dir>0?'up':'dn'}">${s.dir>0?'Buy':'Sell'}</td>
    <td class="num">${fmt(t.entry)}</td><td class="num">${fmt(t.sl)}</td><td class="num">${fmt(t.tp)}</td>
    <td class="num">${t.rr.toFixed(1)}</td><td class="${r[1]}">${r[0]}${t.res==='aperto'?'':` <span class="num">${t.pnl>=0?'+':''}${t.pnl.toFixed(1)}R</span>`}</td></tr>`}).join('')
    ||'<tr><td colspan="8" class="mu">Nessuna entrata con queste regole. Prova "Candele: Tutte" o togli il filtro bias.</td></tr>':'';
}

/* ---------- controlli ---------- */
$('#zones').innerHTML=ZONES.map(([k,n])=>`<label class="zone"><input type="checkbox" data-z="${k}" checked>${n}<input type="color" data-c="${k}" value="${S.col[k]}" aria-label="Colore ${n}"></label>`).join('');
function syncUI(){
  $('#strat').value=S.strategy;
  for(const k of SELS) $('#'+k).value=S[k];
  for(const k of NUMS) $('#'+k).value=S[k];
  for(const k of CHKS) $('#'+k).checked=!!S[k];
  document.querySelectorAll('[data-z]').forEach(i=>i.checked=S.show[i.dataset.z]!==false);
  document.querySelectorAll('[data-c]').forEach(i=>i.value=S.col[i.dataset.c]||i.value);
  $('#params').style.opacity=S.strategy==='crt'?1:.5;
}
$('#strat').onchange=e=>{S.strategy=e.target.value;syncUI();rebuild(true)};
for(const k of SELS) $('#'+k).onchange=e=>{S[k]=e.target.value;rebuild(true)};
for(const k of CHKS) $('#'+k).onchange=e=>{S[k]=e.target.checked;rebuild(true)};
for(const k of NUMS) $('#'+k).onchange=e=>{const v=parseFloat(e.target.value);if(!isNaN(v)){S[k]=v;rebuild(true)}};
$('#zones').addEventListener('input',e=>{
  const z=e.target.dataset.z, c=e.target.dataset.c;
  if(z) S.show[z]=e.target.checked; if(c) S.col[c]=e.target.value; sig='';
});
$('#tfs').addEventListener('click',e=>{const b=e.target.closest('button[data-tf]');if(!b||b.disabled)return;S.ltf=b.dataset.tf;rebuild(false)});
$('#rows').addEventListener('click',e=>{
  const r=e.target.closest('tr[data-t]'); if(!r) return;
  const i=findIdx(cur.L,+r.dataset.t); cur.sel=+r.dataset.s; sig='';
  chart.timeScale().setVisibleLogicalRange({from:i-70,to:i+50}); box.scrollIntoView({behavior:'smooth',block:'start'});
});

/* ---------- CSV MT5 ---------- */
$('#csv').onchange=async e=>{
  const f=e.target.files[0]; if(!f) return;
  const txt=await f.text(), out=[];
  for(const line of txt.split(/\r?\n/)){
    const p=line.trim().split(/[\t,;]+/); if(p.length<5) continue;
    let ds, rest;
    if(p[0].includes(' ')){ds=p[0];rest=p.slice(1)} else if(p[1]&&p[1].includes(':')){ds=p[0]+' '+p[1];rest=p.slice(2)} else continue;
    const m=ds.replace(/\./g,'-').match(/(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})/); if(!m) continue;
    const t=Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5])/1000, [o,h,l,c]=rest.slice(0,4).map(Number);
    if([o,h,l,c].some(isNaN)) continue; out.push({time:t,open:o,high:h,low:l,close:c});
  }
  out.sort((a,b)=>a.time-b.time);
  const clean=out.filter((b,i)=>i===0||b.time>out[i-1].time);
  if(clean.length<100){$('#demo').textContent='CSV non riconosciuto: serve un export MT5 con data, ora, open, high, low, close';return}
  let d=Infinity; for(let i=1;i<Math.min(clean.length,500);i++) d=Math.min(d,clean[i].time-clean[i-1].time);
  if(d>TF.M30){$('#demo').textContent='Il CSV deve essere M5, M15 o M30';return}
  setLive(0); closeWS(); srcNow='csv'; if(!$('#src option[value=csv]')) $('#src').insertAdjacentHTML('beforeend','<option value="csv">CSV caricato</option>'); $('#src').value='csv'; G=null; $('#liveCtl').hidden=true; base=clean; baseSec=d; S.tz='broker'; syncUI();
  $('#sym').textContent=f.name.replace(/\.(csv|txt)$/i,'').slice(0,24);
  $('#demo').textContent=`Dati caricati: ${clean.length} candele · orario broker GMT+2/+3 (cambialo in Parametri avanzati se usi Exness)`;
  rebuild(false);
};

/* ---------- fonte dei prezzi: live (Binance), demo, CSV ---------- */
// ---------- fonti dei prezzi live: se una non risponde passa alla successiva ----------
async function getJSON(url,ms=8000){
  const c=new AbortController(), t=setTimeout(()=>c.abort(),ms);
  try{const r=await fetch(url,{signal:c.signal,cache:'no-store'});if(!r.ok)throw new Error('HTTP '+r.status);return await r.json()}
  finally{clearTimeout(t)}
}
const binBar=x=>({time:x[0]/1000,open:+x[1],high:+x[2],low:+x[3],close:+x[4]});
const PROV={
  binance:{name:'Binance',ws:true,
    async hist(){
      let out=[], end=Date.now();
      for(let k=0;k<8;k++){
        let a;
        try{a=await getJSON(`https://data-api.binance.vision/api/v3/klines?symbol=${CFG.LIVE_SYMBOL}&interval=5m&limit=1000&endTime=${end}`)}
        catch(e){a=await getJSON(`https://api.binance.com/api/v3/klines?symbol=${CFG.LIVE_SYMBOL}&interval=5m&limit=1000&endTime=${end}`)}
        if(!a.length) break;
        out=a.map(binBar).concat(out); end=a[0][0]-1;
        $('#demo').textContent=`Carico i prezzi live da Binance… ${out.length} candele`;
      }
      return out;
    },
    async recent(){
      try{return (await getJSON(`https://data-api.binance.vision/api/v3/klines?symbol=${CFG.LIVE_SYMBOL}&interval=5m&limit=300`)).map(binBar)}
      catch(e){return (await getJSON(`https://api.binance.com/api/v3/klines?symbol=${CFG.LIVE_SYMBOL}&interval=5m&limit=300`)).map(binBar)}
    }},
  coinbase:{name:'Coinbase',ws:false,
    async page(endMs){
      const end=new Date(endMs).toISOString(), start=new Date(endMs-300*300000).toISOString();
      const a=await getJSON(`https://api.exchange.coinbase.com/products/PAXG-USD/candles?granularity=300&start=${start}&end=${end}`);
      return a.map(x=>({time:x[0],low:+x[1],high:+x[2],open:+x[3],close:+x[4]})).sort((p,q)=>p.time-q.time);
    },
    async hist(){
      let out=[], end=Date.now();
      for(let k=0;k<10;k++){
        const a=await this.page(end); if(!a.length) break;
        out=a.concat(out); end=a[0].time*1000-1;
        $('#demo').textContent=`Carico i prezzi live da Coinbase… ${out.length} candele`;
      }
      return out;
    },
    async recent(){return this.page(Date.now())}},
  kraken:{name:'Kraken',ws:false,
    async hist(){
      const j=await getJSON('https://api.kraken.com/0/public/OHLC?pair=PAXGUSD&interval=5');
      const k=Object.keys(j.result||{}).find(x=>x!=='last'); if(!k) throw new Error('nessun dato');
      return j.result[k].map(x=>({time:+x[0],open:+x[1],high:+x[2],low:+x[3],close:+x[4]}));
    },
    async recent(){return this.hist()}}
};
const ORDER=['binance','coinbase','kraken'];
let ws=null, wsTimer=null, srcNow='demo', prov='binance', lastUpd=0, lastMsg=0, gapBusy=false, pend=null;
const hhmmss=t=>new Date(t||Date.now()).toLocaleTimeString('it-IT');
function closeWS(){if(ws){ws.onclose=null;try{ws.close()}catch(e){}ws=null}clearTimeout(wsTimer);$('#liveDot').classList.remove('on')}
function loadDemo(){
  closeWS(); srcNow='demo'; $('#liveCtl').hidden=false;
  base=gen(); baseSec=300; S.tz='utc'; syncUI();
  $('#sym').textContent='XAUUSD demo';
  $('#demo').textContent='Dati simulati · premi Live ×1 o ×10 per vedere nascere i segnali';
  rebuild(false);
}
async function loadLive(){
  setLive(0); closeWS(); srcNow='live'; $('#liveCtl').hidden=true;
  $('#demo').textContent='Carico i prezzi live…';
  const errs=[];
  for(const p of ORDER){
    try{
      let out=await PROV[p].hist();
      out=out.filter((b,i)=>i===0||b.time>out[i-1].time);
      if(out.length<300) throw new Error('storico corto');
      if(srcNow!=='live') return;
      prov=p; G=null; base=out; baseSec=300; S.tz='utc'; syncUI();
      $('#sym').textContent=CFG.LIVE_LABEL;
      rebuild(false); lastUpd=Date.now(); lastMsg=Date.now(); status();
      if(PROV[p].ws) openWS();
      return;
    }catch(e){errs.push(PROV[p].name+': '+(e.name==='AbortError'?'tempo scaduto':e.message))}
  }
  $('#src').value='demo'; loadDemo();
  $('#demo').textContent='Nessuna fonte live raggiungibile ('+errs.join(' · ')+'). Tocca qui per riprovare.';
}
function status(){
  if(srcNow!=='live') return;
  const last=base[base.length-1], age=Math.round((Date.now()-lastUpd)/1000);
  const el=$('#demo');
  if(age>45){el.textContent=`⚠ ${PROV[prov].name}: nessun prezzo nuovo da ${age} s · tocca qui per riprovare`;el.classList.add('warn')}
  else{el.textContent=`${CFG.LIVE_LABEL} · ${PROV[prov].name} · ${last?fmt(last.close):''} · aggiornato alle ${hhmmss(lastUpd)}`;el.classList.remove('warn')}
}
setInterval(status,1000);
function scheduleRebuild(){
  if(pend) return;
  pend=setTimeout(()=>{
    pend=null;
    const r=chart.timeScale().getVisibleLogicalRange(), atEnd=r&&r.to>=cur.L.length-3;
    rebuild(true); if(atEnd) chart.timeScale().scrollToRealTime();
  },800);
}
function mergeBar(b){
  if(!(b.time>0)||!(b.close>0)) return;
  const i=findIdx(base,b.time);
  if(i<base.length&&base[i].time===b.time) base[i]=b;
  else if(i===base.length) base.push(b);
  else base.splice(i,0,b);
}
// chiede le ultime candele alla fonte attiva (anche come riserva se la diretta si ferma)
async function fillGap(){
  if(gapBusy||srcNow!=='live') return; gapBusy=true;
  try{
    const a=await PROV[prov].recent();
    for(const b of a) mergeBar(b);
    lastUpd=Date.now(); $('#liveDot').classList.add('on'); scheduleRebuild();
  }catch(e){}
  gapBusy=false;
}
function openWS(){
  closeWS();
  try{ws=new WebSocket('wss://data-stream.binance.vision/ws/'+CFG.LIVE_SYMBOL.toLowerCase()+'@kline_5m')}catch(e){ws=null;return}
  ws.onopen=()=>{$('#liveDot').classList.add('on')};
  ws.onmessage=ev=>{
    let k; try{k=JSON.parse(ev.data).k}catch(e){return} if(!k) return;
    lastMsg=lastUpd=Date.now();
    mergeBar({time:k.t/1000,open:+k.o,high:+k.h,low:+k.l,close:+k.c});
    $('#liveDot').classList.add('on'); scheduleRebuild();
  };
  ws.onclose=()=>{ws=null;$('#liveDot').classList.remove('on');if(srcNow==='live'&&PROV[prov].ws) wsTimer=setTimeout(openWS,3000)};
}
// ogni 10 s: senza diretta chiede i prezzi; con la diretta ferma da 15 s recupera e riconnette
setInterval(()=>{
  if(srcNow!=='live'||document.hidden) return;
  if(!PROV[prov].ws){fillGap();return}
  if(Date.now()-lastMsg>15000){fillGap();openWS()}
},10000);
$('#demo').addEventListener('click',()=>{if($('#demo').textContent.includes('riprovare')){$('#src').value='live';loadLive()}});
// grafico ufficiale TradingView (XAUUSD vero) da affiancare all'analisi
let tvLoaded=false;
function loadTV(){
  if(tvLoaded) return; tvLoaded=true;
  const sc=document.createElement('script'); sc.src='https://s3.tradingview.com/tv.js';
  sc.onload=()=>{try{new TradingView.widget({container_id:'tv',autosize:true,symbol:CFG.TV_SYMBOL||'OANDA:XAUUSD',interval:'15',
    timezone:'America/New_York',theme:'dark',style:'1',locale:'it',backgroundColor:'#0b0b0c',gridColor:'#17161a',
    hide_side_toolbar:false,allow_symbol_change:true,withdateranges:true})}catch(e){$('#tv').textContent='Grafico TradingView non disponibile'}};
  sc.onerror=()=>{$('#tv').textContent='Grafico TradingView non raggiungibile';tvLoaded=false};
  document.head.appendChild(sc);
}
$('#view').addEventListener('click',e=>{
  const b=e.target.closest('button[data-v]'); if(!b) return;
  const tv=b.dataset.v==='tv';
  document.querySelectorAll('#view button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));
  $('#tv').hidden=!tv; if(tv) loadTV();
});
$('#src').onchange=e=>{const v=e.target.value;if(v==='live')loadLive();else if(v==='demo'){setLive(0);loadDemo()}};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&srcNow==='live'){fillGap();if(PROV[prov].ws)openWS()}});
window.addEventListener('online',()=>{if(srcNow==='live'){fillGap();if(PROV[prov].ws)openWS()}});

/* ---------- account: Supabase se configurato, altrimenti su questo browser ---------- */
const modal=$('#modal');
let sb=null, sbUser=null, authMode='signup';
try{if(CFG.SUPABASE_URL&&CFG.SUPABASE_ANON_KEY&&window.supabase) sb=window.supabase.createClient(CFG.SUPABASE_URL,CFG.SUPABASE_ANON_KEY)}catch(e){sb=null}
store=sb?'cloud':'local';
function modalMode(){
  const needAuth=sb&&!sbUser, login=needAuth&&authMode==='login', has=!!profile;
  $('#authFields').hidden=!needAuth; $('#profFields').hidden=login; $('#mSwitch').hidden=!needAuth;
  $('#mSwitch').textContent=login?'Non hai un account? Registrati':'Hai già un account? Accedi';
  $('#mTitle').textContent=login?'Accedi':needAuth?'Crea il tuo account':has?'Il tuo profilo':'Crea il tuo profilo';
  $('#mOk').textContent=login?'Accedi':needAuth?'Registrati':'Salva';
  $('#mDel').hidden=!(sbUser||(!sb&&has)); $('#mDel').textContent=sbUser?'Esci':'Elimina profilo';
  $('#mSub').textContent=sb?'Strategia, regole e colori restano salvati sul tuo account e li ritrovi su ogni dispositivo.'
    :'Il profilo viene salvato su questo browser. Per gli account online collega Supabase (vedi README).';
  $('#mErr').textContent='';
}
function openModal(){
  if(profile){$('#rName').value=profile.name||'';$('#rLevel').value=profile.level||'Intermedio';$('#rMarket').value=profile.market||'XAUUSD';$('#rOk').checked=true}
  modalMode(); modal.classList.add('open');
  (($('#authFields').hidden?$('#rName'):$('#rEmail'))).focus();
}
const closeModal=()=>modal.classList.remove('open');
$('#mClose').onclick=closeModal;
$('#mSwitch').onclick=()=>{authMode=authMode==='login'?'signup':'login';modalMode()};
modal.addEventListener('click',e=>{if(e.target===modal)closeModal()});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal()});
$('#userBtn').onclick=openModal;
function snapshotSettings(){const o={};for(const k of ['strategy','ltf',...SELS,...NUMS,...CHKS])o[k]=S[k];o.show={...S.show};o.col={...S.col};return o}
async function persist(p){
  if(sb&&sbUser){
    const {error}=await sb.from('profiles').upsert({id:sbUser.id,name:p.name,level:p.level,market:p.market,settings:p.settings,updated_at:new Date().toISOString()});
    if(error) throw new Error(error.message); return;
  }
  try{localStorage.setItem('crtlab.profile',JSON.stringify(p))}catch(e){throw new Error('salvataggio non disponibile in questo browser')}
}
function showUser(){const b=$('#userBtn');b.textContent=profile?profile.name:(sb&&!sbUser?'Accedi':'Registrati');b.classList.toggle('ghost',!!profile)}
function formProfile(){return {name:$('#rName').value.trim(),level:$('#rLevel').value,market:$('#rMarket').value,created:profile?.created||Date.now(),settings:snapshotSettings()}}
$('#regForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const err=m=>{$('#mErr').textContent=m};
  const login=sb&&!sbUser&&authMode==='login';
  if(!login){
    if(!$('#rName').value.trim()) return err('Inserisci un nome utente');
    if(!$('#rOk').checked) return err('Conferma di aver letto l’avviso sui rischi');
  }
  $('#mOk').disabled=true;
  try{
    if(sb&&!sbUser){
      const email=$('#rEmail').value.trim(), password=$('#rPass').value;
      if(!email||password.length<6) throw new Error('Inserisci email e una password di almeno 6 caratteri');
      if(login){
        const {data,error}=await sb.auth.signInWithPassword({email,password}); if(error) throw error;
        sbUser=data.user; await loadCloudProfile(); closeModal();
      }else{
        const p=formProfile();
        const {data,error}=await sb.auth.signUp({email,password,options:{data:{name:p.name,level:p.level,market:p.market}}}); if(error) throw error;
        if(!data.session){err('Ti ho mandato un’email: conferma l’indirizzo e poi accedi.');authMode='login';$('#mOk').disabled=false;setTimeout(modalMode,2500);return}
        sbUser=data.user; await persist(p); profile=p; showUser(); closeModal();
        $('#saveMsg').textContent='Account creato: le tue impostazioni sono salvate.';
      }
    }else{
      const p=formProfile(); await persist(p); profile=p; showUser(); closeModal();
      $('#saveMsg').textContent='Profilo salvato.';
    }
  }catch(x){err('Non è andata: '+(x.message||'errore'))}
  $('#mOk').disabled=false;
});
$('#mDel').onclick=async()=>{
  if(sbUser){await sb.auth.signOut();sbUser=null;profile=null;showUser();closeModal();$('#saveMsg').textContent='Sei uscito.';return}
  try{localStorage.removeItem('crtlab.profile')}catch(e){}
  profile=null; showUser(); closeModal(); $('#saveMsg').textContent='Profilo eliminato.';
};
$('#save').onclick=async()=>{
  if(!profile){openModal();return}
  profile={...profile,settings:snapshotSettings()};
  try{await persist(profile);$('#saveMsg').textContent='Impostazioni salvate alle '+new Date().toLocaleTimeString('it-IT',{hour:'2-digit',minute:'2-digit'})}
  catch(e){$('#saveMsg').textContent='Salvataggio non riuscito: '+e.message}
};
function applyProfile(p){
  profile=p; showUser();
  if(p&&p.settings){
    const s=p.settings, keep=S.tz;
    for(const k of Object.keys(s)) if(k in S&&k!=='show'&&k!=='col') S[k]=s[k];
    if(s.show) Object.assign(S.show,s.show); if(s.col) Object.assign(S.col,s.col);
    S.tz=keep; syncUI(); rebuild(true);
  }
}
async function loadCloudProfile(){
  const {data}=await sb.from('profiles').select('*').eq('id',sbUser.id).maybeSingle();
  if(data) applyProfile({name:data.name,level:data.level,market:data.market,settings:data.settings});
  else{const m=sbUser.user_metadata||{};const p={name:m.name||sbUser.email.split('@')[0],level:m.level||'Intermedio',market:m.market||'XAUUSD',settings:snapshotSettings()};try{await persist(p)}catch(e){}profile=p;showUser()}
}

/* ---------- pagine del sito ---------- */
let shown=false;
function route(){
  const v=['home','strategia','piattaforma'].includes(location.hash.slice(1))?location.hash.slice(1):'home';
  document.querySelectorAll('[data-view]').forEach(el=>el.hidden=el.dataset.view!==v);
  document.querySelectorAll('nav a[href^="#"]').forEach(a=>a.setAttribute('aria-current',a.getAttribute('href')==='#'+v?'page':'false'));
  if(v==='piattaforma'&&!shown){shown=true;requestAnimationFrame(()=>{chart.timeScale().setVisibleLogicalRange({from:cur.L.length-160,to:cur.L.length+14});sig=''})}
  window.scrollTo(0,0);
}
window.addEventListener('hashchange',route);
document.querySelectorAll('[data-open-account]').forEach(b=>b.addEventListener('click',openModal));

/* ---------- avvio ---------- */
syncUI(); loadDemo(); route();
if(CFG.DEFAULT_SOURCE!=='demo'){$('#src').value='live';loadLive()}
(async()=>{
  if(sb){
    try{
      const {data}=await sb.auth.getSession(); sbUser=data.session?data.session.user:null;
      if(sbUser) await loadCloudProfile(); else showUser();
      sb.auth.onAuthStateChange((_e,s)=>{sbUser=s?s.user:null;if(!sbUser){profile=null;showUser()}});
    }catch(e){showUser()}
    return;
  }
  try{const raw=localStorage.getItem('crtlab.profile');if(raw)applyProfile(JSON.parse(raw))}catch(e){}
})();
}
