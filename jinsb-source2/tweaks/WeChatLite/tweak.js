// WeChat Lite v1.2 - anti-revoke with toast.
function pad(n){return (n<10?"0":"")+n;}
function toast(text){
  try{
    const wins=views("UIWindow"); if(!wins||!wins.length) return;
    const win=wins[0];
    const W=device.width, w=Math.min(W-48,340), h=92;
    const label=cls("UILabel").alloc().initWithFrame_([(W-w)/2,110,w,h]);
    label.setText_(text);
    label.setNumberOfLines_(0);
    label.setTextAlignment_(1);
    label.setFont_(cls("UIFont").systemFontOfSize_(15));
    label.setTextColor_(cls("UIColor").colorWithRed_green_blue_alpha_(0.25,0.25,0.25,1));
    label.setBackgroundColor_(cls("UIColor").colorWithRed_green_blue_alpha_(1,0.98,0.96,0.96));
    const layer=label.layer();
    layer.setCornerRadius_(16);
    layer.setMasksToBounds_(true);
    win.addSubview_(label);
    after(3.5,function(){ try{label.removeFromSuperview();}catch(e){} });
  }catch(e){ log("WeChat Lite toast failed",String(e)); }
}
hook("MessageRevokeMgr","onRevokeMsg:",function(self,orig,arg){
  const d=new Date();
  const t=d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate())+" "+pad(d.getHours())+":"+pad(d.getMinutes())+":"+pad(d.getSeconds());
  let info="";
  try{ info=String(arg&&arg.description?arg.description():arg); }catch(e){}
  log("WeChat Lite: revoke blocked",info);
  toast(t+"\n已拦截一条撤回");
  return undefined;
});
log("WeChat Lite anti-revoke on (hook+toast)");
