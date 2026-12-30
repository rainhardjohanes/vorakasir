import {bindGeneral} from '/dashboard-server-general.js';
import {bindOrders} from '/dashboard-server-orders.js';
import {bindPeople} from '/dashboard-server-people.js';
import {peopleViews,orderViews,checkPeriod} from '/dashboard-report-read.js';
import {commissionGeneratedLabel,commissionReportTimezone} from '/dashboard-commission-report-model.js';

const last = new Map();
let owner;
export function clearRemote(){last.clear();owner=undefined}
const unavailable=()=>new Error('Data tidak sesuai dengan laporan yang dipilih. Muat ulang laporan.');
async function fingerprint(text){
  const raw=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return Array.from(new Uint8Array(raw),b=>b.toString(16).padStart(2,'0')).join('');
}
function markup(text){
  if(typeof text!=='string')throw unavailable();
  const template=document.createElement('template');
  template.innerHTML=text;
  if(template.content.querySelector('script,iframe,frame,link,object,embed,base,form,meta,template,style'))throw unavailable();
  for(const el of template.content.querySelectorAll('*')){
    for(const attr of el.attributes){
      if(/^on|^srcdoc$/i.test(attr.name)||(/^(?:src|href|xlink:href|action|formaction)$/i.test(attr.name)&&
          !attr.value.startsWith('#')))throw unavailable();
    }
  }
  return text;
}
async function request(api,body,signal){
  const {data,error}=await api.client.functions.invoke('dashboard-reports-v1',{body,signal,timeout:24000});
  if(error||!data)throw error||unavailable();
  if(signal.aborted||!api.isCurrent())throw new DOMException('Dibatalkan','AbortError');
  return data;
}
function restore(data,base){
  if(typeof data.html==='string')return data.html;
  if(!base||!Array.isArray(data.patch))throw unavailable();
  if(!data.patch.length)return base.html;
  let size=0;
  return data.patch.map(item=>{
    if(typeof item==='string')return item;
    if(!Array.isArray(item)||item.length!==2||!item.every(Number.isSafeInteger)||
       item[0]<0||item[1]<0||item[0]+item[1]>base.html.length||(size+=item[1])>4000000)throw unavailable();
    return base.html.slice(item[0],item[0]+item[1]);
  }).join('');
}
async function screen(api,query,signal){
  const {view,outletId,range,all,eventRegister}=query;
  const scope=JSON.stringify([api.user.id,outletId,range.start,range.end]);
  if(owner!==scope){clearRemote();owner=scope}
  const key=JSON.stringify([scope,view,all,eventRegister]);
  const prior=last.get(key),base=prior?.expires>Date.now()?prior:null;
  const data=await request(api,{...query,base:base?.digest||''},signal);
  if(data.outletId!==outletId||data.view!==view||data.range?.start!==range.start||data.range?.end!==range.end)throw unavailable();
  const html=restore(data,base);
  if(!html||await fingerprint(html)!==data.digest)throw unavailable();
  if(signal.aborted||!api.isCurrent())throw new DOMException('Dibatalkan','AbortError');
  markup(html);
  if(owner===scope&&html.length<350000){
    last.delete(key);
    if(last.size>=4)last.delete(last.keys().next().value);
    last.set(key,{digest:data.digest,html,expires:Date.now()+150000});
  }
  return {html,scopeName:data.scopeName};
}

export async function prepareScreen(api,{view,features,all,eventRegister,refresh}){
  const {outlet,range,signal}=api;
  checkPeriod(view,range);
  const query={view,range,outletId:outlet.id,all,eventRegister};
  const first={filters:{},page:0};
  const {html,scopeName}=await screen(api,{...query,...first,refresh},signal);
  const report={remote:true,outletId:outlet.id,range,all,eventRegister,scopeName,refundEvents:eventRegister,
    date_from:range.start,date_until:range.end};
  const bind=peopleViews.includes(view)?bindPeople:orderViews.includes(view)?bindOrders:bindGeneral;
  return {html,report,mount(host){
    let frame=first,currentRequest,timer,release,closed=false;
    const live=()=>!closed&&api.isCurrent()&&host.isConnected;
    const cancel=()=>{clearTimeout(timer);currentRequest?.abort()};
    const cleanup=()=>{closed=true;cancel();release?.();signal.removeEventListener('abort',cleanup)};
    signal.addEventListener('abort',cleanup,{once:true});
    const detail=async id=>{
      if(!live()||host.hasAttribute('aria-busy'))return null;
      cancel();
      const controller=currentRequest=new AbortController();
      const modalBefore=document.querySelector('.modal-panel');
      const {modal}=await request(api,{...query,...frame,detail:id},controller.signal);
      if(controller.signal.aborted||!live()||modalBefore!==document.querySelector('.modal-panel'))return null;
      return api.modal({...modal,content:markup(modal.content),footer:markup(modal.footer||'')});
    };
    function attach(){
      // The display timestamp and worksheet must use the browser's original
      // timezone fallback even when the server runs in another region.
      const ledger=host.querySelector('[data-commission-report]');
      if(view==='commission-report'&&ledger){
        const zone=commissionReportTimezone(outlet.timezone||outlet.time_zone);
        ledger.dataset.timeZone=zone;
        const meta=ledger.querySelector('.cr-report-meta>div:last-child');
        if(meta){
          meta.querySelector('strong').textContent=commissionGeneratedLabel(ledger.dataset.generatedAt,zone);
          meta.querySelector('small').textContent=zone;
        }
      }
      release=bind(host,{...api,features,view,report,...frame,detail,load})
    }
    function load(next){
      if(!live())return;
      cancel();
      host.setAttribute('aria-busy','true');
      const controller=currentRequest=new AbortController();
      const typing=host.contains(document.activeElement)&&document.activeElement.matches('input:not([type="date"])');
      timer=setTimeout(async()=>{
        try{
          const updated=await screen(api,{...query,...next},controller.signal);
          if(controller.signal.aborted||!live())return;
          const focused=document.activeElement,fields='input,select,textarea';
          const index=[...host.querySelectorAll(fields)].indexOf(focused);
          const start=focused.selectionStart,end=focused.selectionEnd;
          const y=window.scrollY;
          release?.();frame=next;host.innerHTML=updated.html;attach();
          const replacement=host.querySelectorAll(fields)[index];
          if(replacement&&focused.tagName===replacement.tagName&&focused.type===replacement.type){
            replacement.focus({preventScroll:true});
            if(start!=null&&end!=null)replacement.setSelectionRange(start,end);
          }
          window.scrollTo(0,y);
        }catch{
          if(!live()||controller.signal.aborted)return;
          release?.();
          report.invalid=true;
          host.innerHTML='<section class="card error-state" role="alert"><h2>Gagal memuat laporan</h2><p>Periksa koneksi lalu muat ulang untuk melihat angka terbaru.</p><button class="btn btn-primary" data-action="refresh">Muat ulang</button></section>';
        }finally{if(live()&&currentRequest===controller)host.removeAttribute('aria-busy')}
      },typing?300:0);
    }
    attach();return cleanup;
  }};
}
