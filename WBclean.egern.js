// 微博净化（Egern 版，源自 ZenmoFeiShi QX WB.snippet）
// 去信息流/评论/搜索广告与荐读、关注推荐、大家都在搜、超话推荐等卡片，精简「我的」页。
function str(v){return v==null?'':String(v)}
function authTitle(o){if(!o||typeof o!=='object')return'';const d=o.data&&typeof o.data==='object'?o.data:{};const b=d.blog&&typeof d.blog==='object'?d.blog:{};return str((o.content_auth_info||{}).content_auth_title||(o.content_auth_info_dark||{}).content_auth_title||o.content_auth_title||(d.content_auth_info||{}).content_auth_title||(d.content_auth_info_dark||{}).content_auth_title||d.content_auth_title||(b.content_auth_info||{}).content_auth_title||(b.content_auth_info_dark||{}).content_auth_title||b.content_auth_title)}
function isAd(o){
  if(!o||typeof o!=='object'||Array.isArray(o))return false;
  const d=o.data&&typeof o.data==='object'?o.data:{};
  const b=d.blog&&typeof d.blog==='object'?d.blog:{};
  const s=o.status&&typeof o.status==='object'?o.status:{};
  const t=authTitle(o);
  if(t==='荐读'||t==='广告')return true;
  if(str(o.mblogtypename)==='广告'||str(d.mblogtypename)==='广告'||str(b.mblogtypename)==='广告'||str(s.mblogtypename)==='广告')return true;
  if(o.ad_object!=null||d.ad_object!=null||o.adid!=null||d.adid!=null)return true;
  if(o.is_ad_card===1||o.is_ad_card===true||d.is_ad_card===1||d.is_ad_card===true)return true;
  if(o.ad_marked===true||d.ad_marked===true)return true;
  if(o.promotion!=null||d.promotion!=null)return true;
  if(str((o.actionlog||{}).source)==='ad'||str((d.actionlog||{}).source)==='ad'||str((b.actionlog||{}).source)==='ad')return true;
  if(str(o.source)==='ad'||str(d.source)==='ad')return true;
  if(str((o.dynamic_info||{}).type)==='ad'||str((d.dynamic_info||{}).type)==='ad')return true;
  if(o.is_ad===1||o.is_ad===true||d.is_ad===1||d.is_ad===true)return true;
  if(str(o.hint)==='大家都在搜'||str(d.hint)==='大家都在搜')return true;
  if(str(o.itemid)==='top_searching'||str(d.itemid)==='top_searching')return true;
  if(str(o.type)==='comment_header_filter'||str(d.type)==='comment_header_filter')return true;
  if(str(o.url_title)==='点击跳转淘水果'||str(d.url_title)==='点击跳转淘水果')return true;
  // 关注推荐
  if(d.card_type===4&&str(d.desc)==='关注推荐')return true;
  if(d.card_type===86&&Array.isArray(d.sub_cards)&&d.sub_cards[0]&&Array.isArray(d.sub_cards[0].buttons)&&d.sub_cards[0].buttons[0]&&str(d.sub_cards[0].buttons[0].type)==='follow')return true;
  // 你可能感兴趣 / 优质博主 / 热门人物 / 社交圈 / 超话
  const title=str(((o.header||{}).title||{}).content||((o.header||{}).title||{}).text||(o.title||{}).content||(o.title||{}).text||((d.header||{}).title||{}).content||((d.title||{}).text)||d.title);
  if(title==='你可能感兴趣的内容'||title==='你可能感兴趣'||title==='近期热门人物推荐'||title==='丰富你的社交圈')return true;
  if(d.card_type===186)return true;
  if(str(o.trend_name)==='user_recommend_card')return true;
  if(/relationcard_new/.test(str(o.itemId))||/relationcard_new/.test(str(d.itemid)))return true;
  if((o.card_type===1008||d.card_type===1008)&&/关注你感兴趣的超话/.test(str((o.title||{}).text||(d.title||{}).text)))return true;
  // 博主好物种草
  if(title==='博主好物种草')return true;
  // searchall 广告 feed / 相关搜索
  if(str(o.category)==='feed'&&((d.extend_info||{}).ad!=null||(o.itemExt&&/res_from:ads/.test(str(o.itemExt.anchorId)))||/res_from:ads/.test(str(d.analysis_extra))))return true;
  if((str(o.category)==='group'||str(o.category)==='card')&&str(d.desc)==='相关搜索')return true;
  // guest 热门
  if(d.ad_state===1||str(d.timestamp_text)==='推荐内容')return true;
  return false;
}
function clean(v){
  if(Array.isArray(v))return v.map(clean).filter(x=>!isAd(x));
  if(v&&typeof v==='object'){
    const out={};
    for(const k of Object.keys(v)){
      if(k==='ug_red_paper')continue;
      out[k]=clean(v[k]);
    }
    return out;
  }
  return v;
}
function cleanProfileMe(root){
  if(!root||!Array.isArray(root.items))return root;
  const keep=['profileme_mine','100505_-_top8','100505_-_profilevisitor'];
  const top8keep=['100505_-_album','100505_-_like','100505_-_watchhistory','100505_-_draft'];
  root.items=root.items.filter(x=>x&&keep.indexOf(str(x.itemId))>=0).map(x=>{
    if(str(x.itemId)==='profileme_mine'&&x.header){delete x.header.vipView;delete x.header.vipIcon}
    if(str(x.itemId)==='100505_-_top8'&&Array.isArray(x.items))x.items=x.items.filter(i=>i&&top8keep.indexOf(str(i.itemId))>=0);
    if(str(x.itemId)==='100505_-_profilevisitor')delete x.footer;
    return x;
  });
  return root;
}
export default async function(ctx){
  const mode=(ctx.env&&ctx.env.MODE)||'clean';
  if(mode==='reject')return{body:'{}'};
  let raw;
  try{raw=await ctx.response.text()}catch(_){return}
  if(!raw)return;
  let data;
  try{data=JSON.parse(raw)}catch(_){return}
  const url=str(ctx.request&&ctx.request.url);
  try{
    if(/\/2\/profile\/me/.test(url))data=cleanProfileMe(data);
    else if(/\/2\/statuses\/extend/.test(url)){if(data&&typeof data==='object')delete data.top_cards}
    else if(/\/2\/comments\/build_comments/.test(url)){
      if(data&&Array.isArray(data.datas))data.datas.forEach(x=>{if(x&&typeof x.adType==='string'&&x.adType.indexOf('荐读')>=0)delete x.adType});
    }else{
      data=clean(data);
      if(/\/2\/search\/finder/.test(url)&&data&&data.channelInfo&&Array.isArray(data.channelInfo.channels)){
        data.channelInfo.channels=data.channelInfo.channels.filter(c=>c&&(str(c.key)==='discover_channel'||str(c.title)==='热点'||str(c.name)==='热点'));
        const first=data.channelInfo.channels[0];
        if(first&&first.payload&&first.payload.loadedInfo)delete first.payload.loadedInfo.searchBarContent;
      }
    }
  }catch(e){console.log('微博净化失败：'+e.message);return}
  return{body:JSON.stringify(data)};
}
