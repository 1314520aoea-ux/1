// WeChat Lite v1.1 - anti-revoke via hook() (always() crashed WeChat on launch).
let installed=false;
function apply(){
  if(installed) return;
  try{
    hook("MessageRevokeMgr","onRevokeMsg:",function(orig,self,arg){
      log("WeChat Lite: revoke blocked");
      return undefined;
    });
    installed=true;
    log("WeChat Lite anti-revoke on (hook)");
  }catch(e){ log("WeChat Lite: hook failed",String(e)); }
}
apply();
