// WeChat Lite v1.3
function pad(n){return (n<10?"0":"")+n;}
function get(obj,name){ try{ const v=obj[name](); return v==null?"":String(v); }catch(e){ return ""; } }
function toast(text){
  try{
    const wins=views("UIWindow"); if(!wins||!wins.length) return;
    const win=wins[wins.length-1];
    const W=device.width, w=Math.min(W-40,360), h=110;
    const label=cls("UILabel").alloc().initWithFrame_([(W-w)/2,120,w,h]);
    label.setText_(text); label.setNumberOfLines_(0); label.setTextAlignment_(1);
    label.setFont_(cls("UIFont").systemFontOfSize_(16));
    label.setTextColor_(cls("UIColor").colorWithRed_green_blue_alpha_(0.25,0.25,0.25,1));
    label.setBackgroundColor_(cls("UIColor").colorWithRed_green_blue_alpha_(1,0.98,0.96,0.97));
    label.layer().setCornerRadius_(16); label.layer().setMasksToBounds_(true);
    win.addSubview_(label);
    after(6,function(){ try{label.removeFromSuperview();}catch(e){} });
  }catch(e){ log("toast failed",String(e)); }
}
hook("MessageRevokeMgr","onRevokeMsg:",function(self,orig,arg){
  const d=new Date();
  const t=d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())+" "+pad(d.getHours())+":"+pad(d.getMinutes())+":"+pad(d.getSeconds());
  const from=get(arg,"m_nsFromUsr"), content=get(arg,"m_nsContent"), type=get(arg,"m_uiMessageType");
  log("revoke fields from="+from+" type="+type+" content="+content);
  toast(t+"\n已拦截一条撤回"+(content?"\n"+content:""));
  return undefined;
});
log("WeChat Lite anti-revoke on v1.3");
