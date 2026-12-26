const $=function(s,r){return (r||document).querySelector(s)};
const $$=function(s,r){return Array.from((r||document).querySelectorAll(s))};
let csrfToken="",dashboardData=null,refreshTimer=null,currentLiveQuote=null,liveAction=null;
const panelNames={overview:"نمای کلی",strategy:"بازار و استراتژی",backtest:"آزمایشگاه بک‌تست",settings:"پیکربندی",events:"دفتر رویدادها"};
const number=function(v,max){return Number(v||0).toLocaleString("en-US",{maximumFractionDigits:max===undefined?2:max})};
const money=function(v){return v===null||v===undefined?"—":number(v,2)+" USDC"};
const shorten=function(v){return v?v.slice(0,8)+"…"+v.slice(-6):"—"};
const readCookie=function(n){const p=document.cookie.split("; ").find(function(x){return x.startsWith(n+"=")});return p?decodeURIComponent(p.split("=").slice(1).join("=")):""};
const escapeHtml=function(v){return String(v).replace(/[&<>"']/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})};
const showToast=function(msg,error){const t=$("#toast");t.textContent=msg;t.classList.toggle("error",!!error);t.classList.add("show");setTimeout(function(){t.classList.remove("show")},3600)};
async function api(path,options){
 options=options||{};const method=(options.method||"GET").toUpperCase();const headers=Object.assign({"Content-Type":"application/json"},options.headers||{});
 if(!["GET","HEAD","OPTIONS"].includes(method)){csrfToken=readCookie("csrf_token")||csrfToken;if(csrfToken)headers["X-CSRF-Token"]=csrfToken}
 const response=await fetch(path,Object.assign({},options,{method:method,headers:headers,credentials:"same-origin"}));
 let data={};try{data=await response.json()}catch(e){}
 if(!response.ok)throw new Error(data.detail||("HTTP "+response.status));return data;
}
function setPanel(name){
 $$(".page-panel").forEach(function(p){p.classList.toggle("active",p.id==="panel-"+name)});
 $$("[data-panel]").forEach(function(b){b.classList.toggle("active",b.dataset.panel===name)});
 $("#pageTitle").textContent=panelNames[name]||"نمای کلی";$("#sidebar").classList.remove("open");$("#mobileMenu").setAttribute("aria-expanded","false");window.scrollTo({top:0,behavior:"smooth"});
 if(name==="events")loadEvents();
}
const eventLabels={admin_bootstrapped:"حساب مدیر ایجاد شد",admin_login:"ورود اپراتور",settings_updated:"تنظیمات به‌روزرسانی شد",secrets_updated:"Secret رمزنگاری شد",secret_deleted:"Secret حذف شد",live_mode_armed:"حالت Live مسلح شد",paper_mode_selected:"حالت Paper انتخاب شد",operator_control:"کنترل اپراتور",backtest_completed:"بک‌تست پایان یافت",worker_error:"خطای Worker",paper_fill:"Fill مجازی ثبت شد",signal_generated:"سیگنال تولید شد"};
function renderEvents(events,target){
 if(!events||!events.length){target.innerHTML='<div class="empty-state">هنوز رویدادی ثبت نشده است.</div>';return}
 target.innerHTML=events.map(function(event){
  const time=new Date(event.occurred_at_ms).toLocaleString("fa-IR",{hour:"2-digit",minute:"2-digit",month:"short",day:"numeric"});
  const detail=JSON.stringify(event.payload||{}).slice(0,150);
  return '<div class="event-row"><i class="event-marker '+(event.severity||"info")+'"></i><div class="event-text"><b>'+escapeHtml(eventLabels[event.event_type]||event.event_type)+'</b><small>'+escapeHtml(detail)+'</small></div><time class="event-time">'+time+'</time></div>';
 }).join("");
}
function drawChart(candles){
 const svg=$("#priceChart"),empty=$("#chartEmpty");
 if(!candles||candles.length<2){empty.hidden=false;const old=svg.querySelectorAll(".chart-line,.chart-area");old.forEach(function(n){n.remove()});return}
 empty.hidden=true;const values=candles.map(function(c){return Number(c.close_quote_per_base)}).filter(Number.isFinite);if(values.length<2)return;
 const low=Math.min.apply(null,values),high=Math.max.apply(null,values),span=Math.max(high-low,high*.0001,1e-12);
 const points=values.map(function(v,i){return [8+i/(values.length-1)*744,152-(v-low)/span*130]});
 const line=points.map(function(p,i){return (i?"L":"M")+p[0].toFixed(2)+" "+p[1].toFixed(2)}).join(" ");
 const area=line+" L"+points[points.length-1][0].toFixed(2)+" 160 L"+points[0][0].toFixed(2)+" 160 Z";
 svg.querySelectorAll(".chart-line,.chart-area").forEach(function(n){n.remove()});
 const ns="http://www.w3.org/2000/svg",a=document.createElementNS(ns,"path"),l=document.createElementNS(ns,"path");
 a.setAttribute("d",area);a.setAttribute("class","chart-area");l.setAttribute("d",line);l.setAttribute("class","chart-line");svg.append(a,l);
}
function stateLabel(value,yes,no){return value?(yes||"OK"):(no||"OFF")}
function fillSettings(settings){
 Object.keys(settings||{}).forEach(function(key){const field=$("#settingsForm").elements.namedItem(key);if(field&&settings[key]!==null&&settings[key]!==undefined)field.value=String(settings[key])});
}
function renderVaultStatus(status){
 $("#rpcSecretStatus").textContent=status.base_rpc_url?"ثبت و رمزنگاری شده":"ثبت نشده";$("#rpcSecretStatus").classList.toggle("configured",!!status.base_rpc_url);
 $("#walletSecretStatus").textContent=status.wallet_private_key?"ثبت و رمزنگاری شده":"ثبت نشده";$("#walletSecretStatus").classList.toggle("configured",!!status.wallet_private_key);
}
function renderDashboard(data,secretStatus){
 dashboardData=data;const s=data.settings||{},p=data.paper,m=data.market,sys=data.system||{};
 $("#modeBadge").textContent=s.trading_mode==="live"?"LIVE MODE":"PAPER MODE";$("#modeBadge").className="status-pill "+(s.trading_mode==="live"?"status-warning":"status-neutral");
 $("#equityValue").textContent=p&&p.equity_quote?money(p.equity_quote):money(s.paper_initial_balance);$("#cashValue").textContent=money(p&&p.cash_quote!==undefined?p.cash_quote:s.paper_initial_balance);
 const positionValue=p&&m&&m.price_quote_per_base?Number(p.position_quantity)*Number(m.price_quote_per_base):0;$("#positionValue").textContent=money(positionValue);
 $("#positionQty").textContent=p&&Number(p.position_quantity)>0?number(p.position_quantity,6)+" units":"بدون موقعیت";$("#drawdownValue").textContent=data.current_drawdown_fraction===null||data.current_drawdown_fraction===undefined?"—":number(Number(data.current_drawdown_fraction)*100,2)+"%";
 $("#marketPrice").textContent=m?number(m.price_quote_per_base,8):"—";$("#marketPair").textContent=s.base_token_address?shorten(s.base_token_address)+" / USDC":"BASE / USDC";
 $("#blockNumber").textContent=m?number(m.block_number,0):"—";$("#blockTime").textContent=m?new Date(m.block_timestamp_ms).toLocaleTimeString("fa-IR"):"—";
 const age=m?m.market_data_age_ms:null;$("#marketAge").textContent=age===null?"داده هنوز دریافت نشده":"Age "+number(age/1000,1)+"s";$("#feedAgeLarge").textContent=age===null?"—":number(age/1000,1)+"s";
 const strategyLabels={
  "baseline-momentum":{title:"Baseline Momentum",note:"Long / Flat · Spot · Original"},
  "range-mean-reversion":{title:"Range Mean-Reversion",note:"Research only · Paper / Backtest"}
 };
 const activeStrategy=strategyLabels[s.strategy_id]||strategyLabels["baseline-momentum"];
 $("#strategyActiveValue").textContent=activeStrategy.title;
 $("#strategyActiveNote").textContent=activeStrategy.note;
 $("#backtestStrategyTitle").textContent=activeStrategy.title+" · Base / USDC";
 $("#strategyPool").textContent=s.pool_address?shorten(s.pool_address):"تنظیم نشده";$("#poolDetail").textContent=s.pool_address||"—";$("#baseTokenDetail").textContent=s.base_token_address||"—";$("#quoteTokenDetail").textContent=s.quote_token_address||"—";$("#blockDetail").textContent=m?m.block_number:"—";
 const dbOk=!!sys.database;$("#dbHealth").textContent=stateLabel(dbOk);$("#dbHealth").className="health-state "+(dbOk?"good":"bad");
 $("#riskHealth").textContent=stateLabel(sys.risk_engine);$("#riskHealth").className="health-state "+(sys.risk_engine?"good":"bad");
 const feedOk=age!==null&&age<=Number(s.max_market_data_age_ms||120000);$("#feedHealth").textContent=stateLabel(feedOk,"FRESH","STALE");$("#feedHealth").className="health-state "+(feedOk?"good":"bad");
 const hb=Number(sys.worker_heartbeat_ms||0),workerOk=hb>0&&Date.now()-hb<180000;$("#workerHealth").textContent=stateLabel(workerOk,"RUNNING","IDLE");$("#workerHealth").className="health-state "+(workerOk?"good":"bad");
 const score=[dbOk,!!sys.risk_engine,feedOk,workerOk].filter(Boolean).length;$("#healthScore").textContent=score+"/4";$("#sidebarHealth").textContent=score===4?"تمام اجزا سالم‌اند":score+" از ۴ جزء سالم";
 $("#riskPauseState").classList.toggle("paused",!!sys.risk_paused);$("#riskPauseState").innerHTML=sys.risk_paused?'<i class="secure-dot" style="background:var(--red)"></i> مکث ریسک فعال است':'<i class="secure-dot"></i> مکث ریسک فعال نیست';
 renderVaultStatus(secretStatus||sys.secret_status||{});
 const strategyField=$("#settingsForm").elements.namedItem("strategy_id");
 if(strategyField)strategyField.disabled=s.trading_mode==="live";
 $("#liveGateState").textContent=sys.live_feature_enabled?"ON":"OFF";$("#liveWalletState").textContent=(secretStatus||sys.secret_status||{}).wallet_private_key?"YES":"NO";
 const monitor=sys.live_risk_monitor||{},monitorStatus=monitor.last_status||{};
 const monitorVisible=s.trading_mode==="live"||!!monitor.last_status;
 $("#liveRiskMonitor").hidden=!monitorVisible;
 const monitorHealthy=monitor.healthy===true;
 $("#liveRiskMonitorState").textContent=monitorHealthy?"HEALTHY":"STALE / BLOCKED";
 $("#liveRiskMonitorState").className=monitorHealthy?"monitor-healthy":"monitor-stale";
 $("#liveRiskEquity").textContent=monitorStatus.equity_quote?money(monitorStatus.equity_quote):"—";
 $("#liveRiskDailyLoss").textContent=monitorStatus.daily_loss_quote?money(monitorStatus.daily_loss_quote):"—";
 $("#liveRiskDrawdown").textContent=monitorStatus.drawdown_fraction!==undefined?number(Number(monitorStatus.drawdown_fraction)*100,2)+"%":"—";
 $("#liveRiskSnapshotAge").textContent=monitorStatus.market_data_age_ms!==undefined?number(Number(monitorStatus.market_data_age_ms)/1000,1)+"s":"—";
 const monitorAge=monitor.heartbeat_age_ms;
 $("#liveRiskMonitorNote").textContent=monitorHealthy
  ?"Heartbeat "+number(Number(monitorAge)/1000,0)+"s قبل · "+(monitorStatus.risk_paused?"Risk Pause فعال است":"Risk Pause فعال نیست")
  :"Heartbeat معتبر نیست؛ همه تراکنش‌های جدید Live باید مسدود بمانند.";
 const vault=secretStatus||sys.secret_status||{},ready=!!sys.live_feature_enabled&&!!sys.risk_engine&&Number(s.live_max_fee_per_gas_gwei)>0&&Number(s.live_max_gas_cost_eth)>0&&!!s.base_token_address&&!!vault.wallet_private_key&&!!vault.base_rpc_url&&!!s.factory_address&&!!s.router_address&&!!s.quoter_address&&!!s.pool_address;
 const liveExpiry=Number(sys.live_arm_expires_at_ms||0),armValid=!!sys.live_armed&&liveExpiry>Date.now();
 $("#liveModeBtn").disabled=!ready||(s.trading_mode==="live"&&armValid)||!!s.automation_enabled;
 $("#liveModeBtn").textContent=s.trading_mode==="live"?"تمدید مجوز Live (۱۵ دقیقه)":"فعال‌سازی Live";
 $("#liveLockBadge").textContent=s.trading_mode==="live"?(armValid?"ARMED · "+Math.max(1,Math.ceil((liveExpiry-Date.now())/60000))+"m":"ARM EXPIRED"):(ready?"READY":"LOCKED");
 $("#liveLockBadge").className="status-pill "+(armValid?"status-warning":"status-neutral");
 $("#paperModeBtn").hidden=s.trading_mode!=="live";
 renderEvents(data.events,$("#recentEvents"));$("#lastUpdated").textContent=new Date().toLocaleTimeString("fa-IR");
 $("#startBtn").disabled=!!s.automation_enabled;$("#stopBtn").disabled=!s.automation_enabled;$("#startBtn").textContent=s.automation_enabled?"● پایش فعال":"▶ شروع پایش";
 drawChart(data.candles||[]);
}
async function refresh(){
 try{
  const pair=await Promise.all([api("/api/dashboard"),api("/api/settings")]);
  const d=pair[0],s=pair[1];renderDashboard(d,s.secret_status);fillSettings(s.settings);
  await refreshLivePending();
 }catch(e){showToast(e.message,true);if(String(e.message).indexOf("401")>=0)showAuth(false)}
}
async function loadEvents(){try{const d=await api("/api/events?limit=200");renderEvents(d.events,$("#allEvents"))}catch(e){showToast(e.message,true)}}
function showAuth(setup){
 $("#appShell").hidden=true;$("#authGate").hidden=false;$("#authTitle").textContent=setup?"راه‌اندازی اپراتور":"ورود به سیستم";
 $("#authSubtitle").textContent=setup?"اولین حساب مدیر را بسازید؛ کد یک‌بارمصرف را از تنظیمات Render دریافت کنید.":"برای ورود به پنل عملیاتی، هویت خود را تأیید کنید.";
 $("#bootstrapTokenWrap").hidden=!setup;$("#authSubmit").textContent=setup?"ایجاد حساب امن":"ورود امن";$("#password").autocomplete=setup?"new-password":"current-password";
}
async function checkAuth(){
 const status=await api("/api/auth/status");if(status.setup_required){showAuth(true);return}
 try{const session=await api("/api/auth/session");$("#operatorName").textContent=session.username.toUpperCase();$("#authGate").hidden=true;$("#appShell").hidden=false;csrfToken=readCookie("csrf_token");await refresh();startRefresh()}
 catch(e){showAuth(false)}
}
function startRefresh(){if(refreshTimer)clearInterval(refreshTimer);refreshTimer=setInterval(refresh,15000)}
async function handleAuth(event){
 event.preventDefault();const setup=!$("#bootstrapTokenWrap").hidden;const body={username:$("#username").value.trim(),password:$("#password").value};
 if(setup)body.bootstrap_token=$("#bootstrapToken").value;
 try{const result=await api(setup?"/api/auth/bootstrap":"/api/auth/login",{method:"POST",body:JSON.stringify(body)});csrfToken=result.csrf_token;$("#operatorName").textContent=result.username.toUpperCase();$("#authGate").hidden=true;$("#appShell").hidden=false;$("#authError").textContent="";await refresh();startRefresh();showToast(setup?"حساب مدیر ایجاد شد":"با موفقیت وارد شدید")}
 catch(e){$("#authError").textContent=e.message}
}
function decimalFields(data,form){
 const decimals=["paper_initial_balance","paper_fee_bps","paper_slippage_bps","paper_gas_per_side","max_order_fraction","max_order_notional","max_asset_exposure","max_total_exposure","max_daily_loss","max_drawdown_fraction","min_pool_liquidity","max_slippage_bps","live_max_fee_per_gas_gwei","min_volume_ratio","max_atr_pct","max_realized_volatility","momentum_entry_threshold","momentum_exit_threshold"];
 const integers=["uniswap_fee_tier","max_market_data_age_ms","max_latest_candle_age_ms","market_poll_interval_seconds","feature_fast_window","feature_slow_window","feature_momentum_window","feature_atr_window","feature_volatility_window","feature_volume_window"];
 decimals.forEach(function(k){if(data[k]!==undefined)data[k]=String(data[k])});integers.forEach(function(k){if(data[k]!==undefined)data[k]=Number(data[k])});
 data.chain_id=8453;data.trading_mode=dashboardData.settings.trading_mode;data.automation_enabled=dashboardData.settings.automation_enabled;data.quote_currency="USDC";return data;
}
async function refreshLivePending(){
 try{
  const responses=await Promise.all([
   api("/api/live/pending"),
   api("/api/live/operations?limit=20")
  ]);
  const data=responses[0],operations=responses[1].operations||[];
  const live=data.mode==="live"&&data.live_armed===true;
  $("#liveExecutionControls").hidden=!live;
  const quote=data.operator_quote;
  if(quote){
   currentLiveQuote=quote;
   $("#liveQuoteResult").innerHTML=
    '<div><small>خروجی مورد انتظار</small><b>'+escapeHtml(quote.expected_amount_out)+' '+escapeHtml(quote.token_out)+'</b></div>'+
    '<div><small>حداقل خروجی</small><b>'+escapeHtml(quote.minimum_amount_out)+' '+escapeHtml(quote.token_out)+'</b></div>'+
    '<div><small>مقدار ورودی</small><b>'+escapeHtml(quote.amount_in)+' '+escapeHtml(quote.token_in)+'</b></div>'+
    '<div><small>Slippage تخمینی</small><b>'+escapeHtml(quote.estimated_slippage_bps||"—")+' bps</b></div>'+
    '<div class="quote-status '+(quote.risk_approved?"good":"bad")+'">'+(quote.risk_approved?"Rust Risk: APPROVED":"Risk Rejected: "+escapeHtml(quote.risk_reason||"unknown"))+'</div>'+
    '<div class="quote-expiry">Block '+number(quote.block_number,0)+' · Expires '+new Date(quote.expires_at_ms).toLocaleTimeString("fa-IR")+'</div>';
   $("#liveApproveBtn").disabled=!quote.risk_approved||quote.allowance_sufficient;
   $("#liveApproveBtn").textContent=quote.allowance_sufficient?"Allowance آماده است":"تأیید Allowance دقیق";
   $("#liveExecuteBtn").disabled=!quote.risk_approved||!quote.allowance_sufficient;
  }else{
   currentLiveQuote=null;
   $("#liveQuoteResult").textContent="ابتدا Quote معتبر دریافت کنید.";
   $("#liveApproveBtn").disabled=true;$("#liveExecuteBtn").disabled=true;
  }
  const worker=data.worker_quote;
  $("#workerPendingBlock").hidden=!(live&&worker&&!worker.allowance_sufficient&&worker.risk_approved);
  if(worker){$("#workerPendingText").textContent=worker.side+" · "+worker.amount_in+" token input · expires "+new Date(worker.expires_at_ms).toLocaleTimeString("fa-IR")}
  const target=$("#liveOperations");
  if(!operations.length){
   target.innerHTML='<div class="empty-state">عملیات معلقی برای تطبیق وجود ندارد.</div>';
  }else{
   const labels={
    claimed:"در حال آماده‌سازی",
    broadcast_pending:"هش ثبت شده؛ وضعیت ارسال نامشخص",
    submitted:"ارسال شده؛ منتظر نهایی‌شدن",
    reconciliation_required:"نیازمند تطبیق دستی"
   };
   target.innerHTML=operations.map(function(op){
    const hash=op.transaction_hash?shorten(op.transaction_hash):"هنوز هش ندارد";
    return '<div class="live-operation"><div><b>'+escapeHtml(labels[op.state]||op.state)+'</b><small>'+escapeHtml(op.operation)+' · '+escapeHtml(op.quote_id)+' · '+escapeHtml(hash)+'</small></div><button type="button" class="btn btn-outline" data-reconcile-id="'+escapeHtml(op.operation_id)+'">بررسی زنجیره</button></div>';
   }).join("");
   $$("[data-reconcile-id]",target).forEach(function(button){
    button.addEventListener("click",async function(){
     button.disabled=true;button.textContent="بررسی…";
     try{
      const result=await api("/api/live/reconcile",{
       method:"POST",
       body:JSON.stringify({operation_id:button.dataset.reconcileId})
      });
      const names={
       confirmed:"تراکنش پس از رسیدن بلاک به finalized head شبکه Base نهایی شد.",
       reverted:"تراکنش با وضعیت Revert نهایی شد.",
       included_pending_finality:"تراکنش داخل بلاک است؛ هنوز به finalized head شبکه Base نرسیده.",
       reorg_detected_unresolved:"Hash با بلاک canonical تطبیق ندارد؛ قفل کیف‌پول حفظ شد.",
       pending:"تراکنش هنوز Pending است.",
       not_seen_unresolved:"این RPC هنوز تراکنش را ندیده؛ قفل عمداً حفظ شد.",
       awaiting_signer:"عملیات هنوز به مرحله امضا نرسیده.",
       aborted:"عملیات پیش از امضا متوقف شد و قابل تلاش مجدد است."
      };
      showToast(names[result.status]||("وضعیت: "+result.status),!["confirmed","reverted","aborted"].includes(result.status));
      await refreshLivePending();
     }catch(e){showToast(e.message,true)}
     finally{button.disabled=false;button.textContent="بررسی زنجیره"}
    });
   });
  }
 }catch(e){if(!String(e.message).includes("401"))showToast(e.message,true)}
}
function openLiveAction(mode){
 liveAction=mode;$("#liveActionError").textContent="";$("#liveActionInput").value="";
 if(mode==="approve"){
  $("#liveActionTitle").textContent="تأیید Allowance دقیق";
  $("#liveActionText").textContent="فقط به‌اندازه ورودی همین Quote اجازه مصرف توکن به Router داده می‌شود. عبارت زیر را دقیق وارد کنید.";
  $("#liveActionInput").placeholder="APPROVE EXACT TOKEN ALLOWANCE";
 }else{
  $("#liveActionTitle").textContent="ارسال تراکنش واقعی";
  $("#liveActionText").textContent="این Swap واقعی است و پس از Broadcast قابل برگشت نیست. Quote دوباره بررسی و Risk Gate مجدداً اجرا می‌شود.";
  $("#liveActionInput").placeholder="EXECUTE REAL SWAP";
 }
 $("#liveActionModal").hidden=false;$("#liveActionInput").focus();
}
async function submitLiveAction(){
 if(!currentLiveQuote||!liveAction)return;
 const approve=liveAction==="approve",phrase=$("#liveActionInput").value;
 try{
  const result=await api(approve?"/api/live/approve":"/api/live/execute",{
   method:"POST",
   body:JSON.stringify({quote_id:currentLiveQuote.quote_id,confirmation:phrase})
  });
  $("#liveActionModal").hidden=true;liveAction=null;
  showToast(approve?(result.transaction_hash?"Approval submitted; awaiting Base finality":"Allowance already sufficient"):"Swap submitted; waiting for Base finalized head: "+result.transaction_hash);
  await refresh();
 }catch(e){$("#liveActionError").textContent=e.message;showToast(e.message,true)}
}
function bindSettings(){
 $("#settingsForm").addEventListener("submit",async function(event){
  event.preventDefault();const form=event.currentTarget,data={};new FormData(form).forEach(function(v,k){data[k]=v});decimalFields(data,form);
  try{const result=await api("/api/settings",{method:"PUT",body:JSON.stringify(data)});fillSettings(result.settings);$("#settingsMessage").textContent="ذخیره شد";showToast("تنظیمات ذخیره شد");await refresh()}
  catch(e){$("#settingsMessage").textContent=e.message;showToast(e.message,true)}
 });
}
async function runControl(action){try{await api("/api/control",{method:"POST",body:JSON.stringify({action:action})});showToast("فرمان "+action+" ثبت شد");await refresh()}catch(e){showToast(e.message,true)}}
async function runBacktest(){
 const button=$("#runBacktestBtn");button.disabled=true;button.textContent="در حال محاسبه…";
 try{
  const liquidity=$("#backtestLiquidity").value;
  const payload={
   limit:1000,
   strategy_id:$("#backtestStrategy").value
  };
  if(liquidity&&Number(liquidity)>0)payload.pool_liquidity_quote_assumption=String(liquidity);
  const result=await api("/api/backtests",{method:"POST",body:JSON.stringify(payload)});const m=result.metrics;
  const cards=[["بازده خالص",number(m.total_return_fraction*100,2)+"%"],["Buy & Hold خالص از هزینه",number(m.buy_and_hold_return_fraction*100,2)+"%"],["حداکثر Drawdown",number(m.max_drawdown_fraction*100,2)+"%"],["Sharpe",m.sharpe_ratio===null?"—":number(m.sharpe_ratio,2)],["Sortino",m.sortino_ratio===null?"—":number(m.sortino_ratio,2)],["Calmar",m.calmar_ratio===null?"—":number(m.calmar_ratio,2)],["نوسان سالانه",m.annualized_volatility===null?"—":number(m.annualized_volatility*100,2)+"%"],["Win Rate",m.win_rate===null?"—":number(m.win_rate*100,1)+"%"],["Profit Factor",m.profit_factor===null?"—":number(m.profit_factor,2)],["Turnover",money(m.total_turnover_quote)],["میانگین مواجهه",number(m.average_exposure_fraction*100,1)+"%"],["حضور در بازار",number(m.time_in_market_fraction*100,1)+"%"],["کارمزد",money(m.total_fees_quote)],["Gas",money(m.total_gas_quote)],["سرمایه پایانی",money(m.final_equity_quote)]];
  $("#backtestResult").innerHTML=
   '<p class="muted tiny">'+escapeHtml(result.strategy_id)+" · "+escapeHtml(result.strategy_version)+" · "+escapeHtml(result.parameters_hash)+'</p>'+
   cards.map(function(c){return '<div class="backtest-result"><small>'+c[0]+'</small><b>'+c[1]+'</b></div>'}).join("");
  showToast("گزارش بک‌تست آماده شد");
 }catch(e){$("#backtestResult").innerHTML='<div class="empty-state wide-empty">'+escapeHtml(e.message)+'</div>';showToast(e.message,true)}
 finally{button.disabled=false;button.textContent="▶ اجرای بک‌تست"}
}
async function runBackfill(){
 const button=$("#backfillBtn"),status=$("#backfillStatus");
 button.disabled=true;button.textContent="در حال دریافت…";status.textContent="صفحه‌های GeckoTerminal در حال دریافت و ذخیره هستند.";
 try{
  const result=await api("/api/market-data/backfill",{
   method:"POST",
   body:JSON.stringify({limit:3000,page_size:1000})
  });
  const oldest=result.oldest_bucket_start_ms?new Date(result.oldest_bucket_start_ms).toLocaleString("fa-IR"):"—";
  const newest=result.newest_bucket_start_ms?new Date(result.newest_bucket_start_ms).toLocaleString("fa-IR"):"—";
  status.textContent="دریافت شد: "+number(result.candles_stored,0)+" کندل جدید در "+number(result.pages_received,0)+" صفحه؛ کل موجود: "+number(result.candles_available,0)+". بازه: "+oldest+" تا "+newest;
  showToast("Backfill تاریخچه ذخیره شد");await refresh();
 }catch(e){status.textContent=e.message;showToast(e.message,true)}
 finally{button.disabled=false;button.textContent="↧ دریافت تاریخچه"}
}
async function runWalkForward(){
 const button=$("#runWalkForwardBtn"),target=$("#walkForwardResult");
 const training=Number($("#wfTrainingBars").value),testBars=Number($("#wfTestBars").value),folds=Number($("#wfFolds").value);
 if(!Number.isInteger(training)||!Number.isInteger(testBars)||!Number.isInteger(folds)||training<40||testBars<20||folds<1){
  showToast("مقادیر Training/Test/Fold معتبر نیستند",true);return;
 }
 const limit=training+testBars*folds;
 if(limit>10000){showToast("مجموع کندل‌های درخواستی نباید از ۱۰۰۰۰ بیشتر باشد",true);return}
 const liquidity=$("#backtestLiquidity").value;
 const payload={
  limit:limit,
  training_bars:training,
  test_bars:testBars,
  folds:folds,
  strategy_id:$("#backtestStrategy").value
 };
 if(liquidity&&Number(liquidity)>0)payload.pool_liquidity_quote_assumption=String(liquidity);
 button.disabled=true;button.textContent="در حال ارزیابی…";
 try{
  const result=await api("/api/backtests/walk-forward",{method:"POST",body:JSON.stringify(payload)});
  const summary=[
   ["میانگین بازده Foldها",number(result.mean_fold_return_fraction*100,2)+"%"],
   ["میانه بازده Foldها",number(result.median_fold_return_fraction*100,2)+"%"],
   ["بدترین Drawdown",number(result.worst_fold_drawdown_fraction*100,2)+"%"],
   ["تعداد معاملات",number(result.total_fills,0)]
  ];
  const cards=summary.map(function(item){
   return '<div class="backtest-result"><small>'+item[0]+'</small><b>'+item[1]+'</b></div>';
  }).join("");
  const foldsHtml=(result.folds||[]).map(function(fold){
   const metrics=fold.report.metrics;
   return '<div class="fold-row"><b>Fold '+fold.fold_index+'</b><span>'+number(fold.training_bars,0)+' Training / '+number(fold.test_bars,0)+' Test</span><strong>'+number(metrics.total_return_fraction*100,2)+'% بازده</strong><small>DD '+number(metrics.max_drawdown_fraction*100,2)+'% · '+number(metrics.buy_fills+metrics.sell_fills,0)+' Fill</small></div>';
  }).join("");
  target.innerHTML='<div class="backtest-grid">'+cards+'</div><div class="fold-list">'+foldsHtml+'</div><p class="muted tiny">'+escapeHtml(result.method)+' — '+escapeHtml(result.parameter_policy)+'</p>';
  showToast("گزارش Walk-forward آماده شد");
 }catch(e){target.innerHTML='<div class="empty-state">'+escapeHtml(e.message)+'</div>';showToast(e.message,true)}
 finally{button.disabled=false;button.textContent="اجرای ارزیابی خارج از نمونه"}
}
function bindEvents(){
 $$("[data-panel]").forEach(function(b){b.addEventListener("click",function(){setPanel(b.dataset.panel)})});
 $("#mobileMenu").addEventListener("click",function(){const open=$("#sidebar").classList.toggle("open");$("#mobileMenu").setAttribute("aria-expanded",String(open))});
 $("#refreshBtn").addEventListener("click",refresh);$("#eventsRefresh").addEventListener("click",loadEvents);$("#authForm").addEventListener("submit",handleAuth);bindSettings();
 $("#logoutBtn").addEventListener("click",async function(){try{await api("/api/auth/logout",{method:"POST"});location.reload()}catch(e){showToast(e.message,true)}});
 $("#openVaultBtn").addEventListener("click",function(){$("#vaultModal").hidden=false});$("#closeVault").addEventListener("click",function(){$("#vaultModal").hidden=true});$("#closeLive").addEventListener("click",function(){$("#liveModal").hidden=true});
 $("#vaultForm").addEventListener("submit",async function(event){
  event.preventDefault();const form=event.currentTarget,payload={base_rpc_url:form.elements.base_rpc_url.value||null,wallet_private_key:form.elements.wallet_private_key.value||null};
  try{const result=await api("/api/secrets",{method:"POST",body:JSON.stringify(payload)});form.reset();$("#vaultMessage").textContent="";$("#vaultModal").hidden=true;showToast(result.saved.length+" Secret رمزنگاری شد");await refresh()}
  catch(e){$("#vaultMessage").textContent=e.message}
 });
 $("#liveModeBtn").addEventListener("click",function(){$("#liveModal").hidden=false;$("#liveConfirmation").focus()});
 $("#paperModeBtn").addEventListener("click",async function(){
  if(!confirm("حالت اجرا به Paper بازگردد و Live disarm شود؟"))return;
  try{
   await api("/api/trading/mode",{method:"POST",body:JSON.stringify({mode:"paper"})});
   await refresh();showToast("Paper mode فعال و Live disarm شد");
  }catch(e){showToast(e.message,true)}
 });
 $("#liveQuoteBtn").addEventListener("click",async function(){
  const amount=$("#liveAmount").value,side=$("#liveSide").value;
  if(!amount||Number(amount)<=0){showToast("مقدار ورودی معتبر وارد کنید",true);return}
  const button=$("#liveQuoteBtn");button.disabled=true;button.textContent="در حال دریافت Quote…";
  try{
   const quote=await api("/api/live/quote",{method:"POST",body:JSON.stringify({side:side,amount:String(amount)})});
   currentLiveQuote=quote;await refreshLivePending();showToast(quote.risk_approved?"Quote و Risk Gate تأیید شدند":"Risk Gate سفارش را رد کرد",!quote.risk_approved);
  }catch(e){showToast(e.message,true)}
  finally{button.disabled=false;button.textContent="دریافت Quote و بررسی ریسک"}
 });
 $("#liveApproveBtn").addEventListener("click",function(){if(currentLiveQuote)openLiveAction("approve")});
 $("#liveExecuteBtn").addEventListener("click",function(){if(currentLiveQuote)openLiveAction("execute")});
 $("#approveWorkerBtn").addEventListener("click",async function(){
  const data=await api("/api/live/pending");const quote=data.worker_quote;
  if(!quote){showToast("سفارش معلق Worker پیدا نشد",true);return}
  const phrase=window.prompt("برای تأیید دقیقاً این عبارت را وارد کنید:\nAPPROVE EXACT TOKEN ALLOWANCE");
  if(phrase===null)return;
  try{
   const result=await api("/api/live/approve-worker",{method:"POST",body:JSON.stringify({quote_id:quote.quote_id,confirmation:phrase})});
   showToast(result.transaction_hash?"Approval برای Worker ارسال شد":"Allowance از قبل کافی بود");await refresh();
  }catch(e){showToast(e.message,true)}
 });
 $("#closeLiveAction").addEventListener("click",function(){$("#liveActionModal").hidden=true;liveAction=null});
 $("#submitLiveAction").addEventListener("click",submitLiveAction);
 $("#liveActionInput").addEventListener("keydown",function(e){if(e.key==="Enter")submitLiveAction()});
 $("#confirmLiveBtn").addEventListener("click",async function(){try{await api("/api/trading/mode",{method:"POST",body:JSON.stringify({mode:"live",confirmation:$("#liveConfirmation").value})});$("#liveModal").hidden=true;$("#liveConfirmation").value="";await refresh();showToast("حالت Live فعال شد")}catch(e){$("#liveMessage").textContent=e.message}});
 $("#startBtn").addEventListener("click",function(){runControl("start")});$("#stopBtn").addEventListener("click",function(){runControl("stop")});
 $("#pauseBtn").addEventListener("click",function(){runControl("pause")});$("#resumeBtn").addEventListener("click",function(){runControl("resume")});
 $("#killBtn").addEventListener("click",function(){if(confirm("Kill switch فعال شود؟ Worker متوقف و حالت به Paper بازمی‌گردد."))runControl("kill")});
 $("#runBacktestBtn").addEventListener("click",runBacktest);
 $("#backfillBtn").addEventListener("click",runBackfill);
 $("#runWalkForwardBtn").addEventListener("click",runWalkForward);
}
function tickClock(){const d=new Date();$("#clock").textContent=d.toISOString().slice(11,19)}
document.addEventListener("DOMContentLoaded",function(){bindEvents();tickClock();setInterval(tickClock,1000);checkAuth().catch(function(e){showAuth(false);$("#authError").textContent=e.message})});
