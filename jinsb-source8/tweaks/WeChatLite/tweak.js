// WeChat Lite v1.9
function pad(n){return (n<10?"0":"")+n;}
function get(o,n){try{const v=o[n]();return v==null?"":String(v);}catch(e){return "";}}
function toast(lines){
  try{
    const wins=views("UIWindow"); if(!wins||!wins.length) return;
    const win=wins[wins.length-1]; const W=device.width,w=Math.min(W-40,360),h=118;
    const box=cls("UIView").alloc().initWithFrame_([(W-w)/2,120,w,h]);
    box.setBackgroundColor_(cls("UIColor").colorWithRed_green_blue_alpha_(1,0.98,0.96,0.97));
    box.layer().setCornerRadius_(16); box.layer().setMasksToBounds_(true);
    lines.forEach(function(L,i){
      const lab=cls("UILabel").alloc().initWithFrame_([12,8+i*34,w-24,32]);
      lab.setText_(L.text); lab.setTextAlignment_(1);
      lab.setFont_(cls("UIFont").systemFontOfSize_(i==0?19:16));
      lab.setTextColor_(L.green?cls("UIColor").colorWithRed_green_blue_alpha_(0.35,0.8,0.1,1):cls("UIColor").colorWithRed_green_blue_alpha_(0.4,0.4,0.4,1));
      box.addSubview_(lab);
    });
    win.addSubview_(box);
    after(6,function(){try{box.removeFromSuperview();}catch(e){}});
  }catch(e){log("toast failed",String(e));}
}
hook("MessageRevokeMgr","onRevokeMsg:",function(self,orig,arg){
  const d=new Date();
  const t=d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())+" "+pad(d.getHours())+":"+pad(d.getMinutes())+":"+pad(d.getSeconds());
  const content=get(arg,"m_nsContent");
  let name="对方";
  const m=content.match(/CDATA\["([^"]+)"/); if(m) name=m[1];
  let origText="";
  try{
    const sm=content.match(/<session>([^<]+)<\/session>/), im=content.match(/<msgid>(\d+)<\/msgid>/);
    const ctx=self.valueForKey_("m_context");
    const mgr=ctx.getService_(cls("CMessageMgr"));
    log("mgr="+String(mgr)+" session="+(sm?sm[1]:"")+" msgid="+(im?im[1]:""));
    if(mgr&&sm&&im){
      const now=Math.floor(Date.now()/1000);
      log("typeof="+typeof mgr.GetMsgByCreateTimeDescending_startTime_endTime_types_offset_limit_+" responds="+mgr.respondsToSelector_("GetMsgByCreateTimeDescending:startTime:endTime:types:offset:limit:"));
      const arr=mgr.performSelector_withObject_(cls("NSSelectorFromString")?null:null,null);
      log("recent count="+(arr?arr.count():"nil"));
      let wrap=null;
      if(arr){ for(let i=0;i<arr.count();i++){ const w=arr.objectAtIndex_(i); const sid=get(w,"m_n64MesSvrID")||get(w,"m_ui64MesSvrID"); log("cand sid="+sid+" content="+get(w,"m_nsContent").slice(0,40)); if(sid===im[1]){wrap=w;break;} } }
      log("orig wrap="+String(wrap&&wrap.description?wrap.description():wrap).slice(0,500));
      if(wrap) origText=get(wrap,"m_nsContent");
    }
  }catch(e){ log("lookup failed",String(e)); }
  const lines=[{text:t,green:true},{text:"已拦截\""+name+"\"的撤回"}];
  if(origText) lines.push({text:"\""+origText.slice(0,60)+"\""});
  toast(lines);
  return undefined;
});
log("WeChat Lite anti-revoke on v1.9");
