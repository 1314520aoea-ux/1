// 七彩虹商城签到（Egern 版，多账号极简通知）凌晨 02:40
// 抓取：打开七彩虹小程序「我的」页；多账号逐个微信号打开一次。
// 换了签到体系，解密小程序源码，已修复签到
// --- SHA-256 / HMAC (pure JS) --- / HMAC (pure JS, no CryptoJS download) ---
const K=[1116352408,1899447441,3049323471,3921009573,961987163,1508970993,2453635748,2870763221,3624381080,310598401,607225278,1426881987,1925078388,2162078206,2614888103,3248222580,3835390401,4022224774,264347078,604807628,770255983,1249150122,1555081692,1996064986,2554220882,2821834349,2952996808,3210313671,3336571891,3584528711,113926993,338241895,666307205,773529912,1294757372,1396182291,1695183700,1986661051,2177026350,2456956037,2730485921,2820302411,3259730800,3345764771,3516065817,3600352804,4094571909,275423344,430227734,506948616,659060556,883997877,958139571,1322822218,1537002063,1747873779,1955562222,2024104815,2227730452,2361852424,2428436474,2756734187,3204031479,3329325298];
function sha256(bytes){
  let h=[1779033703,3144134277,1013904242,2773480762,1359893119,2600822924,528734635,1541459225];
  const l=bytes.length;const withOne=bytes.concat([0x80]);
  while(withOne.length%64!==56)withOne.push(0);
  const bitLen=l*8;
  for(let i=7;i>=0;i--)withOne.push(Math.floor(bitLen/Math.pow(2,i*8))&0xff);
  const rotr=(x,n)=>(x>>>n)|(x<<(32-n));
  for(let off=0;off<withOne.length;off+=64){
    const w=new Array(64);
    for(let i=0;i<16;i++)w[i]=(withOne[off+i*4]<<24)|(withOne[off+i*4+1]<<16)|(withOne[off+i*4+2]<<8)|withOne[off+i*4+3];
    for(let i=16;i<64;i++){const s0=rotr(w[i-15],7)^rotr(w[i-15],18)^(w[i-15]>>>3);const s1=rotr(w[i-2],17)^rotr(w[i-2],19)^(w[i-2]>>>10);w[i]=(w[i-16]+s0+w[i-7]+s1)|0}
    let[a,b,c,d,e,f,g,hh]=h;
    for(let i=0;i<64;i++){
      const S1=rotr(e,6)^rotr(e,11)^rotr(e,25);
      const ch=(e&f)^(~e&g);
      const t1=(hh+S1+ch+K[i]+w[i])|0;
      const S0=rotr(a,2)^rotr(a,13)^rotr(a,22);
      const maj=(a&b)^(a&c)^(b&c);
      const t2=(S0+maj)|0;
      hh=g;g=f;f=e;e=(d+t1)|0;d=c;c=b;b=a;a=(t1+t2)|0;
    }
    h=[(h[0]+a)|0,(h[1]+b)|0,(h[2]+c)|0,(h[3]+d)|0,(h[4]+e)|0,(h[5]+f)|0,(h[6]+g)|0,(h[7]+hh)|0];
  }
  const out=[];h.forEach(x=>{out.push((x>>>24)&0xff,(x>>>16)&0xff,(x>>>8)&0xff,x&0xff)});
  return out;
}
function utf8(s){const o=[];for(let i=0;i<s.length;i++){let c=s.charCodeAt(i);if(c<0x80)o.push(c);else if(c<0x800)o.push(0xc0|(c>>6),0x80|(c&0x3f));else o.push(0xe0|(c>>12),0x80|((c>>6)&0x3f),0x80|(c&0x3f))}return o}
function hmacSha256B64(msg,key){
  let k=utf8(key);if(k.length>64)k=sha256(k);while(k.length<64)k.push(0);
  const ipad=k.map(x=>x^0x36),opad=k.map(x=>x^0x5c);
  const inner=sha256(ipad.concat(utf8(msg)));
  const outer=sha256(opad.concat(inner));
  const chars='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let b64='';
  for(let i=0;i<outer.length;i+=3){
    const a=outer[i],b=outer[i+1],c=outer[i+2];
    b64+=chars[a>>2]+chars[((a&3)<<4)|((b||0)>>4)]+(b===undefined?'=':chars[((b&15)<<2)|((c||0)>>6)])+(c===undefined?'=':chars[c&63]);
  }
  return b64;
}

const NAME='七彩虹商城', STORE='qch_egern_store_v1';
const BASE='https://interface.skycolorful.com';
const APP_ID='5d7cb68f-57b8-4659-892b-93575c8b2f27';
const SIGN_KEY='4f9af7a9-5779-4077-8801-3267871cef61';
const UA='Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.62(0x18003e36) NetType/WIFI Language/zh_CN';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const rnd=(a,b)=>a+Math.random()*(b-a);
function load(ctx){try{return JSON.parse(ctx.storage.get(STORE)||'{}')}catch(_){return{}}}
function save(ctx,s){ctx.storage.set(STORE,JSON.stringify(s))}
function mask(p){const s=String(p||'');return s.length>=11?s.slice(0,3)+'****'+s.slice(-4):s}
function label(a){return mask(a.mobile)||a.nickName||('账号'+String(a.id||'').slice(-4))}
function hex(bytes){return bytes.map(b=>b.toString(16).padStart(2,'0')).join('')}
function sha256Hex(s){return hex(sha256(utf8(s)))}
function hmacHex(msg,key){
  let k=utf8(key);if(k.length>64)k=sha256(k);while(k.length<64)k.push(0);
  const inner=sha256(k.map(x=>x^0x36).concat(utf8(msg)));
  return hex(sha256(k.map(x=>x^0x5c).concat(inner)));
}
function uuid(){return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==='x'?r:(r&0x3|0x8)).toString(16)})}
async function api(ctx,acc,method,path,bodyObj){
  const url=BASE+path;
  const body=bodyObj===undefined?'':JSON.stringify(bodyObj);
  const ticks=String(Date.now()),nonce=uuid();
  const qi=path.indexOf('?');const pth=qi<0?path:path.slice(0,qi);const qry=qi<0?'':path.slice(qi+1).split('&').filter(Boolean).sort().join('&');
  const canon=[method.toUpperCase(),pth,qry,sha256Hex(body),ticks,nonce].join('\n');
  const headers={'Content-Type':'application/json','User-from':'xcx',source:'Wx',version:'2.0.0',UcSource:'30',
    AppId:APP_ID,Ticks:ticks,Nonce:nonce,'Sign-Version':'2',Sign:hmacHex(canon,SIGN_KEY),'User-Agent':UA,
    Referer:'https://servicewechat.com/wx49018277e65fc3e1/101/page-frame.html'};
  if(acc.authorization)headers.Authorization=acc.authorization;
  if(acc.xAuthorization)headers['X-Authorization']=acc.xAuthorization;
  const opts={headers,timeout:20000};
  if(body)opts.body=body;
  const resp=method==='GET'?await ctx.http.get(url,opts):await ctx.http.post(url,opts);
  const text=await resp.text();
  try{return JSON.parse(text||'{}')}catch(_){throw new Error('响应非JSON：'+text.slice(0,80))}
}

async function points(ctx,acc){
  try{const r=await api(ctx,acc,'GET','/api/User/GetUserInfo');
    const d=r.Data||{};return (d.UserExpPoint&&d.UserExpPoint.Points)!=null?d.UserExpPoint.Points:(d.Point!=null?d.Point:null);
  }catch(e){console.log('查积分失败：'+e.message);return null}
}
async function likeTask(ctx,acc){
  const page=1+Math.floor(Math.random()*5);
  let r=await api(ctx,acc,'GET','/api/Bbs/GetPostingList?Page='+page+'&Size=20&ModuleId=&IsNewest=true&IsEssence=false');
  let list=(r.Data&&r.Data.DataList)||[];
  if(!list.length&&page!==1){r=await api(ctx,acc,'GET','/api/Bbs/GetPostingList?Page=1&Size=20&ModuleId=&IsNewest=true&IsEssence=false');list=(r.Data&&r.Data.DataList)||[]}
  const posts=list.map(x=>({id:String(x.Id),title:(x.Title||'无标题').trim(),isLike:!!x.IsLike}))
    .sort((a,b)=>(a.isLike-b.isLike)||(Math.random()-0.5)).slice(0,3+Math.floor(Math.random()*3));
  console.log('点赞任务：抽选 '+posts.length+' 个帖子');
  let ok=0;
  for(let i=0;i<posts.length;i++){
    const post=posts[i];
    try{
      if(post.isLike){await api(ctx,acc,'POST','/api/Bbs/UnLike',{postId:post.id,postReplyId:'0'});await sleep(rnd(800,2000))}
      let lr=await api(ctx,acc,'POST','/api/Bbs/Like',{postId:post.id,postReplyId:'0'});
      if(lr.Code!==0&&/已点赞|重复/.test(lr.Message||'')){
        await api(ctx,acc,'POST','/api/Bbs/UnLike',{postId:post.id,postReplyId:'0'});await sleep(rnd(800,2000));
        lr=await api(ctx,acc,'POST','/api/Bbs/Like',{postId:post.id,postReplyId:'0'});
      }
      if(lr.Code===0){ok++;console.log('点赞 '+(i+1)+'/'+posts.length+' 成功：《'+post.title.slice(0,14)+'》');
        await sleep(rnd(3000,8000));await api(ctx,acc,'POST','/api/Bbs/UnLike',{postId:post.id,postReplyId:'0'})}
      else console.log('点赞 '+(i+1)+'/'+posts.length+' 失败：'+(lr.Message||lr.Code));
    }catch(e){console.log('点赞 '+(i+1)+'/'+posts.length+' 异常：'+e.message)}
    if(i+1<posts.length)await sleep(rnd(4000,10000));
  }
  console.log('点赞任务结束：'+ok+'/'+posts.length);
  return ok;
}
async function drawTask(ctx,acc,store){
  const acts=(store.__draw||[]).filter(a=>new Date(a.endTime)>new Date());
  if(!acts.length){console.log('抽奖：没有已抓到的活动，打开小程序抽奖页抓一次');return []}
  const prizes=[];
  for(const act of acts){
    console.log('抽奖活动：'+act.title);
    for(let i=0;i<20;i++){
      const r=await api(ctx,acc,'POST','/api/LuckyDraw/Do',{Key:act.key});
      if(r.Code===0&&r.Data){prizes.push(r.Data.Name||'未命名奖品');console.log('抽中：'+(r.Data.Name||''));await sleep(1500);continue}
      console.log('抽奖结束：'+(r.Message||r.Code));break;
    }
  }
  return prizes;
}

function jwtExp(token){
  try{const part=String(token||'').replace(/^Bearer\s+/i,'').split('.')[1];
    const b64=part.replace(/-/g,'+').replace(/_/g,'/');
    const chars='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    let bin='',buf=0,bits=0;
    for(const c of b64){const v=chars.indexOf(c);if(v<0)continue;buf=(buf<<6)|v;bits+=6;
      if(bits>=8){bits-=8;bin+=String.fromCharCode((buf>>bits)&0xff)}}
    return JSON.parse(bin).exp||0;
  }catch(_){return 0}
}
async function refreshIfNeeded(ctx,acc,store,key){
  const exp=jwtExp(acc.authorization),now=Math.floor(Date.now()/1000);
  const remain=exp-now;
  console.log('CK剩余：'+(exp?Math.round(remain/3600*10)/10+'小时':'未知'));
  if(exp&&remain>3600)return;
  if(!acc.xAuthorization){console.log('没有刷新凭证，无法续期');return}
  try{
    const r=await api(ctx,acc,'POST','/api/User/RefreshToken',{});
    const d=r.Data||r;
    const at=d.access_token||d.accessToken||d.Token;
    const rt=d.refresh_token||d.refreshToken||d.RefreshToken;
    if(at){acc.authorization=/^Bearer/i.test(at)?at:'Bearer '+at}
    if(rt){acc.xAuthorization=/^Bearer/i.test(rt)?rt:'Bearer '+rt}
    if(at||rt){store[key]=acc;save(ctx,store);console.log('CK续期成功')}
    else console.log('CK续期未返回新凭证：'+(r.Message||r.Code));
  }catch(e){console.log('CK续期失败：'+e.message)}
}
async function execute(ctx,acc,store,key){
  console.log('['+label(acc)+'] 开始运行');
  await refreshIfNeeded(ctx,acc,store,key);
  const before=await points(ctx,acc);
  console.log('当前积分：'+(before==null?'未知':before));
  const st=await api(ctx,acc,'GET','/api/User/IsUserSign');
  console.log('签到状态：'+JSON.stringify(st.Data||st.Message||st));
  if(st.Code!==0)throw new Error(st.Message||'查询签到状态失败');
  if(st.Data&&st.Data.IsSign)console.log('今日已签到');
  else{
    const sr=await api(ctx,acc,'POST','/api/User/UserSign',{});
    console.log('签到结果：'+(sr.Message||JSON.stringify(sr).slice(0,120)));
    if(sr.Code!==0&&!/已签/.test(sr.Message||''))console.log('签到失败，继续其他任务');
  }
  await sleep(rnd(2000,6000));
  let liked=0;try{liked=await likeTask(ctx,acc)}catch(e){console.log('点赞任务异常：'+e.message)}
  const after=await points(ctx,acc);
  console.log('['+label(acc)+'] 运行结束，积分 '+(before==null?'?':before)+' -> '+(after==null?'?':after)+'，点赞 '+liked+'');
  let line=label(acc);
  if(before!=null&&after!=null)line+='｜积分'+before+'+'+(after-before);
  else line+='｜今日已签到';
  return line;
}
export default async function(ctx){
  const mode=(ctx.env&&ctx.env.MODE)||'schedule';
  try{
    if(mode==='capture_draw'){
      const body=JSON.parse(await ctx.response.text()||'{}');
      const ld=body.Data&&body.Data.LuckyDraw;
      if(ld&&ld.LuckyDrawKey&&ld.EndTime&&new Date(ld.EndTime)>new Date()){
        const store=load(ctx);store.__draw=store.__draw||[];
        const ex=store.__draw.find(a=>a.key===ld.LuckyDrawKey);
        if(ex){ex.title=ld.Title||ex.title;ex.endTime=ld.EndTime}
        else{store.__draw.push({key:ld.LuckyDrawKey,title:ld.Title||'幸运抽奖',endTime:ld.EndTime});
          ctx.notify({title:NAME,body:'抽奖活动已保存：'+(ld.Title||'幸运抽奖')})}
        save(ctx,store);console.log('抽奖活动已保存：'+(ld.Title||''));
      }
      return;
    }
    if(mode==='capture'){
      const h={};Object.keys(ctx.request.headers||{}).forEach(k=>h[k.toLowerCase()]=ctx.request.headers[k]);
      const body=JSON.parse(await ctx.response.text()||'{}');
      const d=body.Data||{};
      const key=d.Id||d.Mobile;
      console.log('用户信息字段：'+Object.keys(d).join(','));
      if(!key||!h.authorization){console.log('抓取跳过：参数缺失');return}
      const store=load(ctx),isNew=!store[key];
      store[key]=Object.assign({},store[key],{id:d.Id,mobile:d.Mobile||'',nickName:d.NickName||'',
        authorization:h.authorization,xAuthorization:h['x-authorization']||'',updatedAt:Date.now()});
      save(ctx,store);const n=Object.keys(store).length;
      console.log((isNew?'新账号已保存':'账号已更新')+'（共 '+n+' 个）：'+label(store[key]));
      if(isNew)ctx.notify({title:NAME,body:'新账号已保存（共 '+n+' 个）：'+label(store[key])});
      return;
    }
    const store=load(ctx),keys=Object.keys(store).filter(k=>k!=='__draw');
    if(!keys.length){ctx.notify({title:NAME,body:'还没有账号，先打开小程序我的页抓取'});return}
    const lines=[];
    for(let i=0;i<keys.length;i++){
      const acc=store[keys[i]];
      try{lines.push(await execute(ctx,acc,store,keys[i]))}
      catch(e){console.log('['+label(acc)+'] 执行失败：'+e.message);
        lines.push(label(acc)+'｜'+(/登录|授权|401|过期/i.test(e.message)?'登录已失效':'执行失败'))}
      if(i+1<keys.length)await sleep(rnd(5000,15000));
    }
    ctx.notify({title:NAME,body:lines.join('\n')});
  }catch(e){
    console.log('执行失败：'+e.message);
    if(mode==='schedule')ctx.notify({title:NAME,body:'执行失败：'+e.message});
  }
}
