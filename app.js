/* PROFACE WORKFLOW STUDIO — V11 STABLE RELEASE (V10.2-compatible)
 * V9 familiar workflow + Firebase Google sign-in + Cloudflare D1 project registry.
 * "ทำราคา กิ๊ก .xlsx", sheet "ออนไลน์", four test cases rows 7-26.
 * Firebase verifies Google identity; D1 is source of truth; browser is a pending-edits cache. Drive/Sheets require consent.
 */
(()=>{
'use strict';
const $=(s,root=document)=>root.querySelector(s);
const $$=(s,root=document)=>Array.from(root.querySelectorAll(s));
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=(n,d=0)=>(Number(n)||0).toLocaleString('th-TH',{minimumFractionDigits:d,maximumFractionDigits:d});
const n=v=>{const x=Number(v);return Number.isFinite(x)?x:0};
const uid=()=>`CW-${Date.now().toString(36).slice(-5).toUpperCase()}-${Math.floor(Math.random()*900+100)}`;
// V2 deliberately starts empty. Previous demo sample projects are never loaded.
const storageKey=window.PROFACE_CONFIG?.cloudRequired?'proface-v10-cloud-cache':'proface-workflow-demo-v7-revision1'; // V10 browser cache (never mistaken for server confirmation)
const authConfig=window.PROFACE_CONFIG||{mode:'demo'};
const apiBase=String(authConfig.apiBase||'').replace(/\/$/,'');
const cloudEnabled=()=>/^https:\/\/[^/]+$/.test(apiBase) && authConfig.mode==='firebase';
const cloudRequired=()=>authConfig.cloudRequired===true;
let cloudReady=!cloudEnabled(),cloudError='',cloudVersions=new Map(),cloudMeta=new Map(),cloudTimer=null,cloudSuspended=false;
let cloudLoading=false,cloudDriveConnected=false,cloudSaving=false,cloudNeedsResave=false;
let cloudDirty=false; // Changes are considered confirmed only after a successful D1 save
let cloudWriteGeneration=0;
const creationKeyStore='proface-v10-pending-create';
function cloudCanLeave(){
 if(!cloudEnabled() || !(cloudSaving||cloudDirty||cloudNeedsResave))return true;
 return confirm('มีข้อมูลที่ยังไม่ยืนยันว่าบันทึกลง D1 สำเร็จ การเปลี่ยนงานอาจทำให้ข้อมูลสูญหาย ต้องการดำเนินการต่อหรือไม่?');
}
async function cloudRequest(path,{method='GET',body,headers={}}={}){
  if(!cloudEnabled())throw new Error('ยังไม่ได้ตั้งค่า Cloudflare API URL ใน config.js');
  if(!googleAuthUser)throw new Error('กรุณา Login Google ก่อน');
  const token=await googleAuthUser.getIdToken();
  const response=await fetch(apiBase+path,{method,headers:{Authorization:'Bearer '+token,...(body&&!(body instanceof Blob)&&!(body instanceof ArrayBuffer)?{'content-type':'application/json'}:{}),...headers},body:body===undefined?undefined:body instanceof Blob||body instanceof ArrayBuffer?body:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Object.assign(new Error(data.error||'ไม่สามารถติดต่อระบบ Cloud ได้'),{status:response.status});
  return data;
}
function cloudRecord(entry){
 const data=entry.snapshot||{};
 return {project:{id:entry.id,name:entry.name,sales:entry.sales,contact:entry.contact,location:entry.location,note:entry.note,createdAt:entry.createdAt,cloudDriveId:entry.driveFolderId,cloudSheetId:entry.sheetsFileId,cloudState:entry.syncState},items:data.items||[],extras:data.extras||[],status:data.status||entry.status||'draft',events:data.events||[],quote:data.quote||{},priceApproval:data.priceApproval||null};
}
async function cloudBootstrap({silent=false}={}){
 if(!cloudEnabled())return;
 if(silent && (cloudDirty||cloudSaving||cloudNeedsResave))return;
 if(!silent && (cloudDirty||cloudSaving||cloudNeedsResave)&&!cloudCanLeave())return;
 const keepId=state.project?.id||null;
 const localPhotos=new Map((state.items||[]).map(x=>[x.id,x.photos||[]]));
 if(!silent){cloudReady=false;cloudLoading=true;cloudError='';render();}
 try{
   const [me,projects]=await Promise.all([cloudRequest('/api/me'),cloudRequest('/api/projects')]);
   if(me.email!==googleAuthUser.email.toLowerCase())throw new Error('บัญชี Google ไม่ตรงกับ Backend');
   const next=defaultState();
   cloudVersions.clear();cloudMeta.clear();
   for(const item of projects.projects||[]){cloudVersions.set(item.id,item.revision);cloudMeta.set(item.id,JSON.stringify([item.revision,item.deletedAt,item.syncState]));const record=cloudRecord(item);if(item.deletedAt)next.deletedProjects.push(record);else next.archive.push(record);}
   if(profile && keepId){const ix=next.archive.findIndex(r=>r.project?.id===keepId);if(ix>=0){const rec=next.archive.splice(ix,1)[0];Object.assign(next,{project:rec.project,items:rec.items,extras:rec.extras,status:rec.status,events:rec.events,quote:rec.quote,priceApproval:rec.priceApproval})}}
   if(next.project)for(const it of next.items){if(localPhotos.has(it.id))it.photos=localPhotos.get(it.id)}
   state=next;cloudDirty=false;cloudWriteGeneration=0;localStorage.setItem(storageKey,JSON.stringify(state));
   {const status=await cloudRequest('/api/google/status');cloudDriveConnected=!!status.connected;}
   cloudReady=true;cloudError='';
 }catch(e){cloudError=e.message;if(!silent){cloudReady=false;toast('เชื่อม Cloud ไม่สำเร็จ: '+e.message)}}
 finally{cloudLoading=false;if(!silent||!cloudError)render()}
}
async function cloudPoll(){
 if(!cloudEnabled()||!cloudReady||!googleAuthUser||!profile||cloudDirty||cloudSaving||cloudNeedsResave||cloudPhotoBusy||surveyCaptureBusy)return;
 if(document.visibilityState==='hidden'||document.activeElement?.matches('input,textarea,select,[contenteditable=true]'))return;
 try{
  const response=await cloudRequest('/api/projects');
  const incoming=response.projects||[];
  if(!cloudPhotoBusy&&!surveyCaptureBusy&&!cloudDirty && (incoming.length!==cloudVersions.size || incoming.some(x=>cloudMeta.get(x.id)!==JSON.stringify([x.revision,x.deletedAt,x.syncState])))){await cloudBootstrap({silent:true})}
 }catch(e){cloudError='ตรวจข้อมูลล่าสุดไม่สำเร็จ: '+e.message}
}

async function cloudPersist(){
 if(!cloudEnabled()||!cloudReady||!state.project||cloudSuspended)return;
 if(cloudSaving){cloudNeedsResave=true;return;}
 cloudSaving=true;
 const id=state.project.id;
 const writeGeneration=cloudWriteGeneration;
 try{
   const revision=cloudVersions.get(id);
   if(!revision)throw new Error('ยังไม่พบ Revision ของโปรเจกต์จากเซิร์ฟเวอร์');
   const snapshot=activeSnapshot();
   const response=await cloudRequest('/api/projects/'+encodeURIComponent(id),{method:'PUT',body:{revision,snapshot}});
   cloudVersions.set(id,response.project.revision);
   if(state.project?.id===id){
    state.project.cloudState=response.project.syncState;
    state.project.cloudDriveId=response.project.driveFolderId;
    state.project.cloudSheetId=response.project.sheetsFileId;
   }
   if(writeGeneration===cloudWriteGeneration){cloudDirty=false;cloudError='';}
   else {cloudNeedsResave=true;}
   if(response.project.syncState!=='synced')cloudError=(cloudDirty?'มีรายการรอบันทึก D1 · ':'ข้อมูลอยู่ใน D1 แล้ว · ')+'Drive/Sheets ยังไม่ซิงก์: '+(response.project.syncError||'รอเชื่อมบัญชีบริษัท');
 }catch(e){cloudDirty=true;cloudError='ข้อมูลล่าสุดยังไม่ยืนยันว่าบันทึกใน D1: '+e.message;toast(cloudError);}
 finally{cloudSaving=false;render();if(cloudNeedsResave){cloudNeedsResave=false;clearTimeout(cloudTimer);cloudTimer=setTimeout(cloudPersist,800);}}
}
function scheduleCloudSave(){if(!cloudEnabled()||!cloudReady||!state.project||cloudSuspended)return;if(cloudSaving){cloudNeedsResave=true;return;}clearTimeout(cloudTimer);cloudTimer=setTimeout(cloudPersist,900)}
// V10.2: Images are local until the matching Drive upload is confirmed in D1.
// Each queued synchronization runs sequentially; concurrent camera actions cannot be discarded.
const cloudPhotoCounts=new Map();
let cloudPhotoBusy=false;
let cloudPhotoQueue=Promise.resolve(true);
let photoRepairTimer=null,photoRepairAttempts=0;
const photoDataPattern=/^data:image\/(?:jpeg|png|webp);base64,/;
const sleepPhoto=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const photoKey=(projectId,itemId)=>projectId+'|'+itemId;
async function stablePhotoId(projectId,itemId,index,dataURL){
  if(!globalThis.crypto?.subtle)throw new Error('อุปกรณ์นี้ไม่รองรับระบบตรวจสอบรหัสรูป กรุณาเปิดผ่าน HTTPS ในเบราว์เซอร์ล่าสุด');
  const input=new TextEncoder().encode(projectId+'|'+itemId+'|'+index+'|'+dataURL);
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',input));
  const b=hash.slice(0,16);b[6]=(b[6]&15)|80;b[8]=(b[8]&63)|128;
  const h=Array.from(b,byte=>byte.toString(16).padStart(2,'0')).join('');
  return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
}
function schedulePhotoRepair(){
  if(photoRepairTimer||photoRepairAttempts>=3||!cloudEnabled()||!cloudReady)return;
  const delay=2500*(2**photoRepairAttempts++);
  photoRepairTimer=setTimeout(async()=>{
    photoRepairTimer=null;
    if(!state.project||document.visibilityState==='hidden')return;
    const ok=await cloudHydratePhotos({uploadMissing:true,notify:false});
    if(!ok)schedulePhotoRepair();
  },delay);
}
function cloudHydratePhotos(options={}){
  // Promise queue: an upload request arriving during an upload must run afterwards.
  const task=cloudPhotoQueue.catch(()=>false).then(()=>cloudHydratePhotosNow(options));
  cloudPhotoQueue=task;
  return task;
}
async function cloudHydratePhotosNow({uploadMissing=false,notify=false}={}){
  if(!cloudEnabled()||!cloudReady||!state.project)return false;
  cloudPhotoBusy=true;
  const projectId=state.project.id;
  const photosPath='/api/projects/'+encodeURIComponent(projectId)+'/photos';
  let uploaded=0,downloaded=0;
  const issuedIds=new Set();
  try{
    if(uploadMissing && (cloudDirty||cloudSaving||cloudNeedsResave)){
      if(!await cloudFlushChanges())throw new Error('บันทึกข้อมูลม่านลง D1 ไม่สำเร็จ');
    }
    let result=await cloudRequest(photosPath);
    const byItem=new Map();
    for(const p of result.photos||[]){const arr=byItem.get(p.itemId)||[];arr.push(p);byItem.set(p.itemId,arr);}
    const token=await googleAuthUser.getIdToken();
    for(const item of state.items){
      if(state.project?.id!==projectId)throw new Error('เปลี่ยนโปรเจกต์ระหว่างซิงก์ กรุณาลองใหม่');
      const records=byItem.get(item.id)||[];
      const local=item.photos||(item.photos=[]);
      if(uploadMissing && local.length>records.length){
        for(let index=records.length;index<local.length;index++){
          const dataURL=local[index];
          if(typeof dataURL!=='string'||!photoDataPattern.test(dataURL))
            throw new Error('รูปใน '+item.spot+' ลำดับ '+(index+1)+' ไม่ใช่ JPEG/PNG/WebP ที่อ่านได้');
          const id=await stablePhotoId(projectId,item.id,index,dataURL);
          let confirmed=false,lastError;
          for(let attempt=1;attempt<=3&&!confirmed;attempt++){
            try{
              await cloudUploadPhoto(item.id,dataURL,id,projectId);
              confirmed=true;
            }catch(e){
              lastError=e;
              // The upload may have completed but the mobile connection lost the response.
              // Verify by stable ID *before* retrying. Backend uses this ID idempotently.
              try{
                const current=await cloudRequest(photosPath);
                confirmed=!!(current.photos||[]).find(p=>p.photoId===id&&p.itemId===item.id);
              }catch(_e){}
              if(!confirmed && attempt<3)await sleepPhoto(650*attempt);
            }
          }
          if(!confirmed)throw new Error('อัปโหลดรูป '+(index+1)+' ของ '+item.spot+' ไม่สำเร็จ: '+(lastError?.message||'เครือข่ายขัดข้อง'));
          records.push({photoId:id,itemId:item.id});
          issuedIds.add(id);uploaded++;
          cloudPhotoCounts.set(photoKey(projectId,item.id),records.length);
          if(route==='measure'&&state.project?.id===projectId)render();
        }
      }
      // Another device (such as Admin) has no local images: download confirmed Drive photos.
      for(const p of records.slice(local.length)){
        const res=await fetch(apiBase+photosPath+'/'+encodeURIComponent(p.photoId),{headers:{Authorization:'Bearer '+token}});
        if(!res.ok)throw new Error('โหลดรูปของ '+item.spot+' ไม่สำเร็จ (HTTP '+res.status+')');
        const blob=await res.blob();
        if(!blob.type.startsWith('image/'))throw new Error('ไฟล์รูปของ '+item.spot+' ไม่ถูกต้อง');
        const dataURL=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);});
        if(state.project?.id!==projectId)throw new Error('เปลี่ยนโปรเจกต์ระหว่างโหลดรูป');
        local.push(dataURL);downloaded++;
      }
      cloudPhotoCounts.set(photoKey(projectId,item.id),records.length);
    }
    // Do not claim success on the number of images in local device alone.
    const verification=await cloudRequest(photosPath);
    const counts=new Map();
    const actualIds=new Set();
    for(const p of verification.photos||[]){counts.set(p.itemId,(counts.get(p.itemId)||0)+1);actualIds.add(p.photoId);}
    const missing=state.items.filter(it=>(it.photos||[]).length>(counts.get(it.id)||0));
    if(missing.length)throw new Error('D1 ยังไม่มีรูปครบ: '+missing.map(x=>x.spot).join(', '));
    for(const id of issuedIds)if(!actualIds.has(id))throw new Error('D1 ไม่ยืนยันรหัสภาพ '+id.slice(0,8));
    for(const it of state.items)cloudPhotoCounts.set(photoKey(projectId,it.id),counts.get(it.id)||0);
    photoRepairAttempts=0;
    if(photoRepairTimer){clearTimeout(photoRepairTimer);photoRepairTimer=null;}
    if(state.project?.id===projectId){render();if(notify)toast('Drive/D1 ยืนยันรูปแล้ว · อัปโหลด '+uploaded+' · โหลด '+downloaded+' รูป');}
    return true;
  }catch(e){
    cloudError='รูปภาพยังไม่ซิงก์ครบ: '+e.message;
    if(notify||uploadMissing)toast(cloudError);
    if(uploadMissing)schedulePhotoRepair();
    return false;
  }finally{cloudPhotoBusy=false;}
}
async function cloudUploadPhoto(itemId,dataURL,clientPhotoId,projectId=state.project?.id){
  if(!cloudEnabled()||!cloudReady||!projectId)throw new Error('Cloud ยังไม่พร้อมอัปโหลดรูป');
  const parts=dataURL.split(',');const type=(parts[0].match(/data:([^;]+)/)||[])[1]||'image/jpeg';
  const bytes=Uint8Array.from(atob(parts[1]),ch=>ch.charCodeAt(0));
  const params=new URLSearchParams({itemId,clientPhotoId});
  return await cloudRequest('/api/projects/'+encodeURIComponent(projectId)+'/photos?'+params.toString(),{method:'POST',body:new Blob([bytes],{type}),headers:{'content-type':type}});
}
async function cloudFlushChanges(){
  if(!cloudEnabled())return true;
  for(let n=0;n<5;n++){
    if(cloudSaving){await new Promise(resolve=>setTimeout(resolve,250));continue;}
    if(cloudDirty||cloudNeedsResave){clearTimeout(cloudTimer);await cloudPersist();}
    if(!cloudDirty&&!cloudSaving&&!cloudNeedsResave)return true;
  }
  return false;
}

const GOOGLE_PILOT_PROFILES=Object.freeze({
 'natthinan.proface@gmail.com':'beam',
 'chuedchai.proface@gmail.com':'tong',
 'proface.corporation@gmail.com':'gun',
 'kitchai.proface@gmail.com':'bank',
 'wachida.proface@gmail.com':'wachida',
 'chanapat.proface@gmail.com':'chanapat',
 'phonphotnuramrum@gmail.com':'creator'
});
const allowedProfileKey=()=>GOOGLE_PILOT_PROFILES[String(googleAuthUser?.email||'').trim().toLowerCase()]||null;
let firebaseError='';
let googleAuthUser=null;
const salesOwners=["S'Beam","S'Tong","S'Gun","S'Bank",'Showroom'];
const profiles=[
 {key:'beam',name:"S'Beam",owner:"S'Beam",email:'natthinan.proface@gmail.com',role:'sales',color:'#7963CA',initial:'B'},
 {key:'tong',name:"S'Tong",owner:"S'Tong",email:'chuedchai.proface@gmail.com',role:'sales',color:'#5079AA',initial:'T'},
 {key:'gun',name:"S'Gun",owner:"S'Gun",email:'proface.corporation@gmail.com',role:'admin',color:'#5B907E',initial:'G'},
 {key:'bank',name:"S'Bank",owner:"S'Bank",email:'kitchai.proface@gmail.com',role:'sales',color:'#B28C64',initial:'K'},
 {key:'wachida',name:'Showroom',owner:'Showroom',email:'wachida.proface@gmail.com',role:'admin',color:'#B47CAB',initial:'S'},
 {key:'chanapat',name:'Showroom',owner:'Showroom',email:'chanapat.proface@gmail.com',role:'admin',color:'#AB718F',initial:'S'},
 {key:'creator',name:'System Admin',owner:null,email:'phonphotnuramrum@gmail.com',role:'admin',color:'#33394E',initial:'A'}
];
let profile=null;
const profileKey='proface-v10-selected-profile';
let recentProjects={};
try{recentProjects=JSON.parse(localStorage.getItem('proface-v10-recent')||'{}')}catch(e){}
let salesFilter=salesOwners[0];
const isAdmin=()=>profile&&profile.role==='admin';
const accessible=rec=>!!(profile && (isAdmin()||rec.project?.sales===profile.owner));
const scopedProjects=()=>allProjects().filter(accessible);

const defaultState=()=>({project:null,items:[],extras:[],status:'draft',events:[],archive:[],deletedProjects:[],quote:{},priceApproval:null});
let state;
try {
  const raw=localStorage.getItem(storageKey);
  state=raw?JSON.parse(raw):defaultState();
  if(!state||!Array.isArray(state.items)||!Array.isArray(state.extras)||!Array.isArray(state.events)) throw Error('Invalid local state');
  if(!Array.isArray(state.archive))state.archive=[];
  if(!Array.isArray(state.deletedProjects))state.deletedProjects=[];
  if(!('priceApproval' in state))state.priceApproval=null;
  if(!state.quote||typeof state.quote!=='object')state.quote={};
  for(const rec of state.archive){if(!rec.quote)rec.quote={};if(!('priceApproval' in rec))rec.priceApproval=null;}
  if(!state.project) state.project=null;
  // Remove the old preloaded demonstration data from this browser origin.
  localStorage.removeItem('proface-workflow-demo-v1');
}catch(e){state=defaultState()}
let route='home';let mode='single';let toastTimer=null;let uploadingItemId=null;let salesSearch='';
const rvStored=localStorage.getItem('proface-v7-review-view');
let reviewView=['cards','table'].includes(rvStored)?rvStored:(window.matchMedia('(max-width: 800px)').matches?'cards':'table');
const auditActor=()=>googleAuthUser?.email?googleAuthUser.email:'Demo · '+(profile?.name||'Unknown');
function cacheViewOnly(){
  // Switching profiles or opening a project is a READ operation, not an edit.
  // Never PUT a possibly stale snapshot back to D1 just by viewing it.
  try{localStorage.setItem(storageKey,JSON.stringify(state));return true}
  catch(e){toast('ไม่สามารถบันทึกสถานะหน้าจอในอุปกรณ์นี้ได้');return false}
}
function save(){try{localStorage.setItem(storageKey,JSON.stringify(state));if(profile&&state.project){recentProjects[profile.key]=state.project.id;localStorage.setItem('proface-v10-recent',JSON.stringify(recentProjects))}if(cloudEnabled()&&state.project&&cloudReady){cloudDirty=true;cloudWriteGeneration++;}scheduleCloudSave();return true}catch(e){toast('พื้นที่จัดเก็บของเบราว์เซอร์เต็ม กรุณาลดจำนวนรูปหรือ Export ข้อมูล');return false}}
function toast(s){const t=$('#toast');t.textContent=s;t.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('show'),3200)}
function ico(name){const i={home:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',measure:'<path d="M3 18V6a2 2 0 0 1 2-2h13"/><path d="M7 7h10v10H7z"/><path d="M7 10h3m-3 3h2m5-6v3"/>',pricing:'<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8M8 12h3m-3 4h3m5-4v4"/>',review:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4.5V3h6v1.5M8.5 12l2 2 4.5-5"/>',order:'<path d="M7 3h9l4 4v14H7z"/><path d="M16 3v4h4M10 12h7m-7 4h7"/>',camera:'<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3"/>',check:'<path d="M4 12l5 5L20 6"/>',chevron:'<path d="M9 18l6-6-6-6"/>',plus:'<path d="M12 5v14m-7-7h14"/>',list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h1m-1 6h1m-1 6h1"/>',trend:'<path d="M3 17l6-6 4 4 8-9m-6 0h6v6"/>',shield:'<path d="M12 2l9 4v6c0 5-3.5 8-9 10-5.5-2-9-5-9-10V6z"/><path d="M8 12l3 3 5-5"/>',info:'<circle cx="12" cy="12" r="10"/><path d="M12 11v6m0-10h.01"/>'}[name]||'<circle cx="12" cy="12" r="9"/>';
return `<span class="svg-icon"><svg viewBox="0 0 24 24" aria-hidden="true">${i}</svg></span>`}
const sections=[['home','ภาพรวม','home'],['measure','วัดหน้างาน','measure'],['pricing','คำนวณราคา','pricing'],['review','ตรวจสอบงาน','review'],['order','ใบสั่งงาน','order'],['quote','ใบเสนอราคา','order'],['sales','งานของเซลล์','trend']];
function nav(){const html=sections.filter(x=>x[0]!=='quote').map(([key,label,icon],ix)=>`<button type="button" data-nav="${key}" class="nav-item ${route===key?'active':''}" aria-current="${route===key?'page':'false'}">${ico(icon)}<span>${label}</span>${ix===1?`<span class="num">${state.items.length}</span>`:''}</button>`).join('');$('#sideNav').innerHTML=html;$('#mobileNav').innerHTML=sections.filter(x=>x[0]!=='quote').map(([key,label,icon])=>`<button type="button" data-nav="${key}" class="nav-item ${route===key?'active':''}">${ico(icon)}<span>${label}</span></button>`).join('');$('#crumb').textContent=sections.find(x=>x[0]===route)?.[1]||'ภาพรวม'}
const fabricMethods={wide:'สูตรผ้าหน้ากว้าง',narrow:'สูตรผ้าหน้าแคบ',reverse:'สูตรผ้าหน้ากว้างเย็บกลับหน้าผ้า'};
const curtainNames={wave:'ม่านลอน / Wave',pleated:'ม่านจีบ / Pleated',eyelet:'ม่านตาไก่ / Eyelet',roller:'ม่านม้วน / Roller',wood:'มู่ลี่ไม้ / Wooden Blinds',other:'งานอื่น'};
const activeCurtains=new Set(['wave','pleated','eyelet','roller','wood']);
const areaCurtains=new Set(['roller','wood']);
const areaUnitNames={yard:'ตารางหลา (ตัวคูณ 1.2)',sqm:'ตารางเมตร (ตัวคูณ 1.0)'};
const curtainLabel=type=>curtainNames[type]||'ประเภทม่านอื่น';
function calc(it){
 const W=n(it.width),H=n(it.height),FW=n(it.fabricWidth),TR=n(it.trackRate),FR=n(it.fabricRate);
 if(!activeCurtains.has(it.type))return {valid:false,reason:'ประเภทงานนี้ยังไม่เปิดสูตรคำนวณใน Demo'};
 if(!(W>0&&H>0))return {valid:false,reason:'ความกว้างและความสูงต้องมากกว่า 0'};
 const effectiveWidth=Math.max(W,1);
 if(areaCurtains.has(it.type)){
   if(!Object.prototype.hasOwnProperty.call(areaUnitNames,it.areaUnit))return {valid:false,reason:'แอดมินต้องเลือกหน่วยคำนวณพื้นที่ก่อน (ตารางหลา / ตารางเมตร)'};
   if(it.fabricRate===null||it.fabricRate===undefined||!Number.isFinite(Number(it.fabricRate))||FR<0)return {valid:false,reason:'แอดมินต้องกรอกราคาต่อหน่วยพื้นที่ก่อน'};
   const factor=it.areaUnit==='yard'?1.2:1;
   const quantity=Math.max(effectiveWidth*H*factor,1.5);
   const raw=quantity*FR;
   return {valid:true,mode:'area',methodLabel:areaUnitNames[it.areaUnit],quantity,effectiveWidth,
     raw,rounded:Math.floor(raw/100+.5)*100,panels:null,notes:[`กว้างคิดขั้นต่ำ 1.00 ม. · พื้นที่คิดขั้นต่ำ 1.50 ${it.areaUnit==='yard'?'ตารางหลา':'ตารางเมตร'}`]};
 }
 const method=it.fabricMethod;
 if(!Object.prototype.hasOwnProperty.call(fabricMethods,method))return {valid:false,reason:'แอดมินต้องเลือกวิธีคำนวณผ้าก่อน'};
 if(!(FW>0)||it.fabricWidth===null||it.trackRate===null||it.fabricRate===null||TR<0||FR<0)
   return {valid:false,reason:'กรุณากรอกหน้าผ้า ราคาราง และราคาตั้ง -50% ให้ครบและไม่ติดลบ'};
 const usable=FW-0.30;
 if(usable<=0)return{valid:false,reason:'หน้าผ้าไม่เพียงพอหลังหักเผื่อเย็บ 0.30 ม.'};
 // V10.1 PRICING HOTFIX: horizontal (wide) fabric is checked against
 // the actual INSTALLATION HEIGHT, not the job width. Fabric width minus
 // 0.30 m is the usable hanging height without joining fabric.
 const needJoin=method==='wide' && H>usable+1e-9;
 if(needJoin&&!it.joinWide)return {valid:false,reason:`สูง ${money(H,3)} ม. เกินหน้าผ้าใช้ได้ ${money(usable,2)} ม. (หน้าผ้า − 0.30 ม.) ต้องให้แอดมินยืนยันการต่อผ้าก่อนคำนวณ`,geometry:'height',canJoin:true};
 if(method==='reverse'&&H>usable+1e-9)return {valid:false,reason:`สูง ${money(H,2)} ม. เกินหน้าผ้าใช้ได้ ${money(usable,2)} ม. (หน้าผ้า − 0.30 ม.)`,geometry:'height'};
 const seam=needJoin&&!!it.joinWide;
 // Pricing quantity follows the confirmed Excel panel model for wide,
 // narrow and reversed fabrics. A pricing panel is NOT proof of a join.
 const decimal=(effectiveWidth*2.4+1)/FW;
 const panels=Math.ceil(decimal-1e-10);
 const quantity=(H+1.8)*panels*1.2;
 const trackCost=W*TR,fabricCost=quantity*FR,raw=fabricCost+trackCost;
 const rounded=Math.floor(raw/100+0.5)*100;
 const notes=[];
 if(method==='wide'&&!seam)notes.push(`สูง ${money(H,3)} ม. ≤ หน้าผ้าใช้ได้ ${money(usable,2)} ม. : ไม่ต้องต่อผ้า (ชิ้นที่แสดงใช้คำนวณราคา ไม่ใช่รอยต่อ)`);
 if(seam)notes.push('สูงเกินหน้าผ้าที่ใช้ได้: ยืนยันการต่อผ้าและแจ้งลูกค้าก่อนผลิต (จำนวนชิ้นสำหรับคิดราคา ไม่ใช่ใบสั่งซื้อ)');
 if(method==='narrow'&&W>FW)notes.push('แจ้งลูกค้าว่ามีรอยต่อผ้า');
 if(method==='reverse')notes.push('เย็บกลับ: ตรวจความสูง ≤ หน้าผ้าหัก 0.30 ม.; สูตรราคายังยึดผลตัวอย่าง Excel');
 return {valid:true,mode:'fabric',method,methodLabel:seam?'สูตรผ้าหน้ากว้าง (ต่อผ้า)':fabricMethods[method],seam,usable,effectiveWidth,decimal,panels,quantity,trackCost,fabricCost,raw,rounded,notes};
}

function offsetsOf(it){const o=it?.offsets||{};return {top:o.top??null,bottom:o.bottom??null,left:o.left??null,right:o.right??null}}
function offsetsHtml(it,compact=false){const o=offsetsOf(it);const format=v=>v===null||v===''?'—':String(v);return compact?`<span class="offset-inline">ระยะติดตั้ง (ซม.) · บน ${format(o.top)} / ล่าง ${format(o.bottom)} / ซ้าย ${format(o.left)} / ขวา ${format(o.right)}</span>`:`<div class="offset-grid">${[['บน',o.top],['ล่าง',o.bottom],['ซ้าย',o.left],['ขวา',o.right]].map(([k,v])=>`<div class="offset-chip"><small>${k}</small><strong>${format(v)}</strong><small>ซม.</small></div>`).join('')}</div>`}
function pricingSignature(){return JSON.stringify({items:state.items.map(it=>[it.id,it.type,it.width,it.height,it.fabric,it.fabricMethod,it.fabricWidth,it.trackRate,it.fabricRate,it.areaUnit,it.joinWide,it.offsets]),extras:state.extras.map(x=>[x.label,x.amount])})}
function priceIsApproved(){return !!state.priceApproval && state.priceApproval.signature===pricingSignature()}
function markChanged(reason,changeAfterApproval=false){const wasConfirmed=state.status==='confirmed';const wasApproved=!!state.priceApproval;state.priceApproval=null;state.status='survey';if(wasConfirmed||wasApproved||changeAfterApproval){state.project&&(state.project.needsReapproval=true);log('ต้องตรวจราคาใหม่: '+reason)}else{log(reason)}}
function statusBadge(confirmed){return `<span class="status-badge ${confirmed?'status-done':'status-progress'}">${confirmed?'✓ ยืนยันแล้ว':'◷ กำลังดำเนินการ'}</span>`}
async function cloudEraseProject(id){
 const entered=prompt(`ยืนยันลบโปรเจกต์ ${id}\nกรอกรหัสโปรเจกต์ให้ตรง (กู้คืนได้)`);if(entered!==id)return;
 try{await cloudRequest('/api/projects/'+encodeURIComponent(id),{method:'DELETE'});await cloudBootstrap();toast('ย้ายงานไปถังเก็บแล้ว')}catch(e){toast(e.message)}
}
async function cloudRestoreProject(id){
 try{await cloudRequest('/api/projects/'+encodeURIComponent(id)+'/restore',{method:'POST'});await cloudBootstrap();toast('กู้คืนโปรเจกต์ '+id+' แล้ว')}catch(e){toast(e.message)}
}
function eraseProject(id){if(cloudEnabled()){cloudEraseProject(id);return}const rec=allProjects().find(x=>x.project?.id===id);if(!rec||!accessible(rec)){toast('ไม่มีสิทธิ์ลบโปรเจกต์นี้');return}const entered=prompt(`ยืนยันลบโปรเจกต์ ${id}\nพิมพ์รหัสงานให้ตรงเพื่อย้ายไปถังเก็บ (กู้คืนได้ใน Demo)`);if(entered!==id){toast('ยกเลิกการลบ: รหัสงานไม่ตรง');return}const record={...rec,deletedAt:new Date().toISOString(),deletedBy:auditActor()};state.deletedProjects.push(record);state.archive=state.archive.filter(r=>r.project?.id!==id);if(state.project?.id===id){Object.assign(state,{project:null,items:[],extras:[],status:'draft',events:[],quote:{},priceApproval:null});route='home'}save();render();toast('ย้ายโปรเจกต์ไปถังเก็บแล้ว (กู้คืนได้)')}
function restoreProject(id){if(cloudEnabled()){cloudRestoreProject(id);return}const ix=state.deletedProjects.findIndex(r=>r.project?.id===id);if(ix<0)return;const rec=state.deletedProjects[ix];if(!accessible(rec))return;state.deletedProjects.splice(ix,1);state.archive.push(rec);save();render();toast('กู้คืนงาน '+id+' แล้ว')}

function activeSnapshot(){return state.project?{project:state.project,items:state.items,extras:state.extras,status:state.status,events:state.events,quote:state.quote,priceApproval:state.priceApproval}:null}
function allProjects(){return [...state.archive,...(activeSnapshot()?[activeSnapshot()]:[])];}
function ownerProjects(owner){return scopedProjects().filter(v=>v.project?.sales===owner);}
function switchProject(id){
 if(!cloudCanLeave())return;
 if(state.project?.id===id){goto('home');return}
 const target=state.archive.find(x=>x.project?.id===id);if(!target||!accessible(target)){toast('คุณไม่มีสิทธิ์เข้าถึงโปรเจกต์นี้');return;}
 const idx=state.archive.findIndex(x=>x.project?.id===id);if(idx<0)return;
 const chosen=state.archive.splice(idx,1)[0];const current=activeSnapshot();if(current)state.archive.push(current);
 Object.assign(state,{project:chosen.project,items:chosen.items,extras:chosen.extras,status:chosen.status,events:chosen.events,quote:chosen.quote||{},priceApproval:chosen.priceApproval||null});
  cacheViewOnly();goto('home');if(cloudEnabled())cloudHydratePhotos();toast('เปิดโปรเจกต์ '+state.project.id+' แล้ว');
}
function exportCSV(){
 const q=x=>'"'+String(x??'').replace(/"/g,'""')+'"';
 const rows=[['project_id','sales_owner','project_name','contact','location','status','item_id','floor','room','spot','curtain_type','width_m','height_m','fabric_code','fabric_method','fabric_width_m','usable_fabric_m','track_rate','fabric_rate','area_unit','seam_join','price_raw','price_rounded','photo_count','notes','offset_top_cm','offset_bottom_cm','offset_left_cm','offset_right_cm']];
 for(const rec of scopedProjects()){if(!rec.items.length)rows.push([rec.project.id,rec.project.sales,rec.project.name,rec.project.contact,rec.project.location,rec.status,...Array(23).fill('')]);for(const it of rec.items){const c=calc(it);rows.push([rec.project.id,rec.project.sales,rec.project.name,rec.project.contact,rec.project.location,rec.status,it.id,it.floor,it.room,it.spot,it.type,it.width,it.height,it.fabric,it.fabricMethod,it.fabricWidth,c.usable??'',it.trackRate,it.fabricRate,it.areaUnit||'',(it.fabricMethod==='wide'&&n(it.height)>n(it.fabricWidth)-0.30+1e-9&&it.joinWide?'YES':'NO'),c.valid?c.raw:'',c.valid?c.rounded:'',it.photos?.length||0,it.notes,offsetsOf(it).top??'',offsetsOf(it).bottom??'',offsetsOf(it).left??'',offsetsOf(it).right??'']);}}
 downloadFile('PROFACE_V11_D1_EXPORT_FOR_SHEETS.csv','\ufeff'+rows.map(row=>row.map(q).join(',')).join('\r\n'),'text/csv;charset=utf-8');toast('ส่งออก CSV สำหรับนำเข้า Google Sheets แล้ว');
}
function totals(){const res=state.items.map(item=>({item,...calc(item)}));const valid=res.filter(v=>v.valid);const unpriced=res.filter(v=>!v.valid);const subtotal=valid.reduce((a,v)=>a+v.rounded,0)+state.extras.reduce((a,x)=>a+n(x.amount),0);const vat=+(subtotal*.07).toFixed(2);return{res,valid,unpriced,subtotal,vat,grand:subtotal+vat}}
function statCard(label,value,meta,icon){return `<div class="stat-card"><div class="stat-label">${label}${ico(icon)}</div><div class="stat-value">${value}</div><div class="stat-mini">${meta}</div></div>`}
function heading(kicker,title,subtitle,btn=''){return `<div class="page-head"><div><div class="kicker">${kicker}</div><h1 class="page-title">${title}</h1><div class="page-sub">${subtitle}</div></div>${btn}</div>`}
function stepper(which){return `<div class="stepper">${[['measure','วัดหน้างาน'],['pricing','ทำราคา'],['review','ตรวจสอบ'],['order','ใบสั่งงาน']].map(([r,label],i,a)=>`<span class="step ${i<a.findIndex(x=>x[0]===which)?'done':''} ${r===which?'current':''}"><span class="step-dot">${i+1}</span><span>${label}</span></span>${i<3?'<span class="step-line"></span>':''}`).join('')}</div>`}
function projectCreate(){return `<section class="panel onboarding" id="projectSetup">
 <div class="panel-head"><div><div class="kicker">GET STARTED / 01</div><h3>สร้างโปรเจกต์ใหม่</h3><p class="panel-desc">เลือกเซลล์เจ้าของงานให้ถูกต้อง แล้วเริ่มบันทึกขนาดและรูปหน้างาน</p></div><span class="tag">ยังไม่มีข้อมูล</span></div>
 <form id="projectForm" autocomplete="off">
  <div class="field-grid"><div class="field"><label>ชื่องาน / ชื่อลูกค้า *</label><input name="name" required placeholder="เช่น คุณ... / บ้านเลขที่..." /></div><div class="field"><label>เบอร์โทรผู้ติดต่อ</label><input type="tel" name="contact" placeholder="เบอร์ติดต่อลูกค้า" /></div>
  <div class="field"><label>ที่อยู่ / สถานที่ติดตั้ง</label><input name="location" placeholder="สถานที่ติดตั้ง" /></div><div class="field"><label>เซลล์เจ้าของงาน * (กำหนดจากโปรไฟล์)</label><select name="sales" required ${!isAdmin()?'disabled':''}><option value="">— เลือกเจ้าของงาน —</option>${salesOwners.map(x=>`<option value="${esc(x)}" ${profile?.owner===x?'selected':''}>${esc(x)}</option>`).join('')}</select>${!isAdmin()?`<input type="hidden" name="sales" value="${esc(profile.owner)}">`:``}</div></div>
  <div class="field" style="margin-top:14px"><label>หมายเหตุโปรเจกต์</label><textarea name="note" placeholder="ข้อมูลเพิ่มเติม (ถ้ามี)"></textarea></div>
  <div class="form-actions"><button type="submit" class="btn btn-primary">${ico('plus')} สร้างงานและเริ่มวัดหน้างาน →</button></div>
 </form></section>`}
function sales(){
 const chosenOwner=isAdmin()?salesFilter:profile.owner;
 const rows=(isAdmin()&&chosenOwner==='all'?scopedProjects():isAdmin()?ownerProjects(chosenOwner):scopedProjects()).filter(rec=>!salesSearch.trim()||rec.project.id.toLowerCase().includes(salesSearch.trim().toLowerCase()));
 const all=scopedProjects();const allItems=rows.flatMap(x=>x.items);const priced=allItems.filter(it=>calc(it).valid).length;const completed=rows.filter(x=>x.status==='confirmed').length;
 return `${heading('SALES / PROJECT HISTORY','งานของเซลล์และประวัติงาน','ค้นหารหัสโปรเจกต์ และดูสถานะการยืนยันงานของแต่ละเซลล์',`<button class="btn btn-light" data-action="export-csv">⇩ Export CSV</button>`)}
 <div class="panel" style="margin-bottom:20px"><div class="field-grid"><div class="field"><label>ค้นหาด้วย Project ID</label><input id="projectSearch" placeholder="เช่น PF-2026 หรือบางส่วนของรหัส" value="${esc(salesSearch)}" /></div><div class="field"><label>เซลล์เจ้าของงาน</label><select id="salesFilter" ${!isAdmin()?'disabled':''}>${isAdmin()?`<option value="all" ${chosenOwner==='all'?'selected':''}>ทุกเซลล์ / ทุกโปรเจกต์</option>`:''}${salesOwners.map(x=>`<option value="${esc(x)}" ${chosenOwner===x?'selected':''}>${esc(x)}</option>`).join('')}</select></div></div><div class="hint" style="margin-top:10px">สีเขียว = ยืนยันราคาและขนาดแล้ว · สีเหลือง = อยู่ระหว่างดำเนินงาน · สถานะการผลิต/ติดตั้งจะแยกติดตามภายหลัง</div></div>
 <div class="stats-grid">${statCard('งานที่พบ',rows.length,'ผลการค้นหาปัจจุบัน','list')}${statCard('ชุดม่าน',allItems.length,'จากงานที่แสดง','measure')}${statCard('คำนวณได้',priced,'รายการที่ผ่านสูตร','pricing')}${statCard('ยืนยันแล้ว',completed,'งานที่ตรวจรับแล้ว','check')}</div>
 <section class="panel"><div class="panel-head"><div><h3>ประวัติงาน · ${esc(chosenOwner)}</h3><p class="panel-desc">${rows.length} งานที่พบ จาก ${all.length} งานตามสิทธิ์ที่แสดงจาก Cloudflare D1</p></div><span class="tag">${cloudEnabled()?'CLOUD WORKSPACE':'DEMO'}</span></div>
 ${rows.length?rows.slice().reverse().map(rec=>`<article class="history-card history-state-${rec.status==='confirmed'?'done':'progress'}"><div class="history-content">${statusBadge(rec.status==='confirmed')}<div class="list-meta">${esc(rec.project.id)} · ${esc(rec.project.sales)}</div><h4>${esc(rec.project.name)}</h4><p>${rec.items.length} ชุด · ${esc(rec.project.location||'ไม่ระบุสถานที่')}</p></div><div class="history-actions"><button class="btn btn-soft" data-open-project="${esc(rec.project.id)}">เปิดงาน →</button>${accessible(rec)?`<button class="btn btn-light danger-btn" data-delete-project="${esc(rec.project.id)}">ลบงาน</button>`:''}</div></article>`).join(''):'<div class="empty"><strong>ไม่พบโปรเจกต์ตามรหัสที่ค้นหา</strong><p>ลองกรอกรหัสใหม่ หรือสร้างงานแรก</p></div>'}
 <div class="form-actions"><button class="btn btn-primary" data-action="new-project">+ สร้างงานใหม่</button><button class="btn btn-light" data-action="export-csv">ส่งออก CSV</button></div></section>
 ${state.deletedProjects?.some(accessible)?`<section class="panel" style="margin-top:18px"><h3>ถังเก็บโปรเจกต์ที่ลบ (กู้คืนได้)</h3>${state.deletedProjects.filter(accessible).map(rec=>`<div class="history-card"><div><b>${esc(rec.project.id)}</b><p>${esc(rec.project.name)}</p></div><button class="btn btn-light" data-restore-project="${esc(rec.project.id)}">กู้คืน</button></div>`).join('')}</section>`:''}
 <div class="notice">${cloudEnabled()?'ข้อมูลโปรเจกต์บันทึกใน Cloudflare D1 และซิงก์ Google Sheets ของบริษัท · รีเฟรชเพื่อโหลดข้อมูลล่าสุด':'โหมดจำลอง: ข้อมูลอยู่ในเบราว์เซอร์เครื่องนี้เท่านั้น'}</div>`;
}
function home(){const t=totals(),countPhoto=state.items.reduce((a,x)=>a+(x.photos?.length||0),0),exists=!!state.project;const tiles=[['01','วัดหน้างาน','กรอกขนาด · ถ่ายรูปทีละชุด','measure','measure'],['02','คำนวณราคา','ใส่หน้าผ้า · ราคาราง · ราคาผ้า','pricing','pricing'],['03','ตรวจสอบงาน','ให้ฝ่ายขายยืนยันราคาและขนาด','review','review'],['04','ใบสั่งงาน / ใบเสนอราคา','สร้างเอกสารสองชนิดจากข้อมูลเดิม','order','order']];
return `${heading('PROFACE INTERNAL SYSTEM',exists?'Workspace · '+state.project.id:'แดชบอร์ด · '+(profile?.name||'PROFACE'),'จากวัดหน้างาน สู่คำนวณราคาและใบสั่งงาน โดยไม่ต้องกรอกข้อมูลซ้ำ')}
<section class="hero"><div class="hero-copy"><div class="hero-label">MEASURE. CALCULATE. CONFIRM.</div><h2>${exists?'พร้อมบันทึกขนาด<br>และส่งต่อทำราคา':'เริ่มจากงานใหม่<br>ไม่มีข้อมูลเดิม'}</h2><p>${exists?'บันทึกทีละชุด พร้อมภาพถ่าย แล้วให้แอดมินรับช่วงต่อ':'สร้างโปรเจกต์แรก จากนั้นกรอกขนาดและแนบรูปด้วยมือถือได้ทันที'}</p><button class="btn hero-btn" ${exists?'data-nav="measure"':'data-action="start-project"'}>${ico('plus')} ${exists?'เพิ่มจุดวัด':'สร้างโปรเจกต์แรก'}</button></div><div class="hero-line"></div><svg class="hero-canvas" viewBox="0 0 360 285" fill="none" aria-hidden="true"><path d="M68 16H342V262H68z" stroke="#b29cc6" stroke-width="3"/><path d="M75 20H335V247H75z" fill="#cfbbe0" opacity=".11"/><path d="M88 35h233" stroke="#d7c8e1" stroke-width="3"/><path d="M103 38v195m21-195v195m22-195v195m23-195v195m22-195v195m24-195v195m24-195v195m22-195v195m22-195v195" stroke="#f0e9f8" stroke-width="15" opacity=".42"/><path d="M103 38v195m43-195v195m45-195v195m44-195v195m46-195v195" stroke="#b9a0ce" stroke-width="2" opacity=".7"/><path d="M95 238c44 12 66-9 110 0 42 10 72-8 113 0" stroke="#d2bedb" stroke-width="2"/><path d="M67 264H345" stroke="#ede0f4" stroke-width="2"/></svg></section>
<div class="stats-grid">${statCard('รายการม่าน',money(state.items.length),'รายการที่วัดและบันทึก','measure')}${statCard('คำนวณแล้ว',money(t.valid.length),'เฉพาะสูตรที่ตรวจสอบแล้ว','pricing')}${statCard('ภาพหน้างาน',money(countPhoto),'ภาพที่แนบกับรายการ','camera')}${statCard('ยอดราคาคำนวณ',`฿${money(t.subtotal)}`,'ยังไม่รวม VAT 7%','trend')}</div>
${exists?`<section class="panel" id="projectSetup"><div class="panel-head"><div><div class="kicker">ACTIVE PROJECT</div><h3>${esc(state.project.name)}</h3><p class="panel-desc">${esc(state.project.id)} · เจ้าของงาน: ${esc(state.project.sales)} · ${state.items.length} ชุดม่าน · ${esc(state.project.location||'ยังไม่ระบุสถานที่')}</p></div><span class="tag tag-green">งานที่กำลังทำ</span></div><div class="form-actions"><button class="btn btn-primary" data-nav="measure">${ico('plus')} เพิ่มจุดวัด</button><button class="btn btn-light" data-nav="pricing">ไปหน้าทำราคา</button><button class="btn btn-light" data-action="new-project">+ งานใหม่</button><button class="btn btn-light" data-nav="sales">Dashboard เซลล์</button><button class="btn btn-light danger-btn" data-delete-project="${esc(state.project.id)}">ลบโปรเจกต์นี้</button>${isAdmin()&&!cloudEnabled()?`<button class="btn btn-light danger-btn" data-action="reset">ล้างข้อมูลทดลองทั้งหมด</button>`:""}</div></section>`:projectCreate()}
<div class="section-top"><div><h3 class="section-title">ขั้นตอนการทำงาน</h3><div class="section-sub">เริ่มด้วยการสร้างโปรเจกต์ แล้วทำงานตามลำดับ</div></div><span class="tag">4 STEPS</span></div>
<div class="flow-grid">${tiles.map(([ix,title,sub,r,icon],i)=>`<button class="flow-card" data-nav="${r}"><span class="flow-num">STEP ${ix}</span><div class="flow-card-icon">${ico(icon)}</div><strong>${title}</strong><p>${sub}</p>${i!==3?'<span class="arrowflow">→</span>':''}</button>`).join('')}</div>
${!exists?`<div class="notice" style="margin-top:24px">${cloudEnabled()?'เริ่มงานใหม่ในระบบ Cloud · ข้อมูลจะบันทึกลง D1 และ Google Drive/Sheets ของบริษัทตามสถานะการซิงก์':'โหมด Demo เก็บข้อมูลไว้ในเบราว์เซอร์เครื่องนี้เท่านั้น'}</div>`:''}`}
function measure(){const uniqueRooms=[...new Set(state.items.map(v=>`${v.floor} / ${v.room}`))];return `${heading('STEP 01 / SITE SURVEY','แบบฟอร์มวัดหน้างาน','สำหรับเซลล์: กรอกแต่ละชุดได้รวดเร็ว ถ่ายรูปประกอบ แล้วเพิ่มจุดถัดไป',`<button class="btn btn-light" data-action="reset-form">คืนค่าฟอร์ม</button>`)}${stepper('measure')}
<div class="two-col"><div><div class="panel"><div class="panel-head"><div><h3>เพิ่มชุดม่านใหม่</h3><p class="panel-desc">กรอกหนึ่งชุด หรือใส่หลายความกว้างที่สูงเท่ากัน</p></div><span class="tag">MOBILE FIRST</span></div>
<div class="inline-switch" id="modeSwitch"><button type="button" class="${mode==='single'?'active':''}" data-mode="single">ชุดเดียว</button><button type="button" class="${mode==='multi'?'active':''}" data-mode="multi">หลายชุด · สูงเท่ากัน</button></div>
<form id="surveyForm" autocomplete="off">
<div class="form-section"><h4>01 / ตำแหน่งที่วัด</h4></div>
<div class="field-grid"><div class="field"><label>ชั้น</label><select name="floor"><option>ชั้น 1</option><option>ชั้น 2</option><option>ชั้น 3</option><option>ชั้น 4</option><option>อื่น ๆ</option></select></div><div class="field"><label>ห้อง / โซน</label><input required name="room" placeholder="เช่น ห้องนอนใหญ่" /></div></div>
<div class="form-section"><h4>02 / รูปแบบและขนาด</h4></div>
<div class="field-grid"><div class="field"><label>ประเภทม่าน</label><select name="type"><option value="wave">ม่านลอน / Wave</option><option value="pleated">ม่านจีบ / Pleated</option><option value="eyelet">ม่านตาไก่ / Eyelet</option><option value="roller">ม่านม้วน / Roller</option><option value="wood">มู่ลี่ไม้ / Wooden Blinds</option><option value="other">งานอื่น (รอสูตร)</option></select></div><div class="field"><label>รหัสผ้า (ถ้าทราบ)</label><input name="fabric" placeholder="ระบุรหัสผ้า หรือเว้นไว้ให้แอดมิน" /></div></div>
<div class="field-grid" style="margin-top:14px"><div class="field"><label id="widthLabel">ความกว้าง (เมตร)</label><input name="widths" required placeholder="1.24" /></div><div class="field"><label>ความสูง (เมตร)</label><input type="number" step="0.001" min="0.01" required name="height" /></div></div><div class="hint" id="multiHelp" style="margin-top:8px">1 ชุด = 1 ความกว้าง × 1 ความสูง</div>
<div class="field-grid" style="margin-top:14px"><div class="field"><label>เก็บผ้า / เปิดม่าน</label><select name="open"><option>เก็บซ้าย</option><option>เก็บขวา</option><option>แยกกลาง</option><option>อิสระ</option><option>อื่น ๆ</option></select></div><div class="field"><label>การติดตั้ง / ราง</label><select name="track"><option>รางงู</option><option>ราง M</option><option>รางเดิม</option><option>รางมอเตอร์</option><option>ม่านม้วนระบบโซ่</option><option>ม่านม้วนมอเตอร์</option><option>มู่ลี่ไม้ระบบเชือก</option><option>มู่ลี่ไม้มอเตอร์</option><option>รอยืนยัน</option></select></div></div>
<div class="form-section"><h4>03 / ระยะการติดตั้งรายชุด (เซนติเมตร)</h4></div>
<div class="hint">ระยะทั้งสี่ด้านเป็นข้อมูลการติดตั้ง ไม่ได้บวกขนาดหรือคำนวณราคาขายอัตโนมัติ · เมื่อเพิ่มหลายชุด ค่านี้เป็นค่าเริ่มต้นที่แก้ได้แยกรายการ</div>
<div class="field-grid cols4 offset-fields"><div class="field"><label>บน (ซม.)</label><input name="offsetTop" type="number" step="0.1" min="0" placeholder="เช่น 15" /></div><div class="field"><label>ล่าง (ซม.)</label><input name="offsetBottom" type="number" step="0.1" min="0" placeholder="เช่น 10" /></div><div class="field"><label>ซ้าย (ซม.)</label><input name="offsetLeft" type="number" step="0.1" min="0" placeholder="เช่น 10" /></div><div class="field"><label>ขวา (ซม.)</label><input name="offsetRight" type="number" step="0.1" min="0" placeholder="เช่น 10" /></div></div>
<div class="field" style="margin-top:14px"><label>หมายเหตุเฉพาะจุด</label><textarea name="notes" placeholder="เช่น สูงเต็ม 2.70 ม. / ติดฝั่งห้องนอน / ชนเสา"></textarea></div>
<div class="form-section"><h4>04 / ถ่ายรูปจุดติดตั้ง (ไม่บังคับ)</h4></div>
<label class="survey-photo-drop" for="surveyPhotoInput">${ico('camera')} <span><b>ถ่ายรูป / แนบภาพก่อนบันทึก</b><small>เลือกได้สูงสุด 5 รูปต่อครั้ง</small></span></label><input id="surveyPhotoInput" type="file" name="surveyPhotos" multiple accept="image/*" style="width:100%;margin-top:9px;font-size:11px;color:#7d7288" />
<div class="hint" style="margin-top:8px">กรณีกรอกหลายชุดพร้อมกัน ภาพชุดนี้จะอยู่กับรายการแรก และสามารถแนบรูปเฉพาะชุดอื่นเพิ่มได้หลังบันทึก</div>
<div class="form-actions"><button type="submit" class="btn btn-primary" style="flex:1">${ico('plus')} บันทึกและไปจุดถัดไป</button><button type="button" class="btn btn-light" data-action="reset-form">ล้างฟอร์ม</button></div>
</form></div><div class="notice">${ico('camera')} หลังบันทึกแล้ว กด <b>แนบรูป</b> ในรายการด้านข้างเพื่อเลือกภาพหรือเปิดกล้องมือถือ รูปจะอยู่กับชุดม่านนั้นโดยเฉพาะ</div></div>
<div><div class="panel" style="padding:19px"><div class="panel-head"><div><h3>รายการที่วัดแล้ว</h3><p class="panel-desc">${state.items.length} ชุด · ${uniqueRooms.length} ห้อง/โซน</p></div><span class="tag ${cloudDirty||cloudSaving?'tag-warn':'tag-green'}">${cloudEnabled()?(cloudSaving?'กำลังบันทึก D1':cloudDirty?'รอบันทึก D1':'บันทึก D1 แล้ว'):'บันทึกในเบราว์เซอร์'}</span></div>
<div id="measurementList">${state.items.length?state.items.map(it=>measureCard(it)).join(''):'<div class="empty"><div class="empty-icon">▧</div><strong>ยังไม่มีจุดที่วัด</strong><p>กรอกขนาดทางซ้าย แล้วบันทึกเป็นรายการแรก</p></div>'}</div><div class="form-actions">${cloudEnabled()?'<button type="button" class="btn btn-light" data-action="cloud-photos">ซิงก์/โหลดรูปจาก Drive</button>':''}<button class="btn btn-primary" data-action="submit-measurements" style="flex:1" ${!state.items.length?'disabled':''}>ส่งต่อแอดมินทำราคา →</button></div></div></div></div>`}
function measureCard(it){return `<article class="list-card"><div class="list-card-head"><div><div class="list-meta">${esc(it.floor)} · ${esc(it.room)}</div><h4>${esc(it.spot)} · ${esc(it.type==='wave'?'ม่านลอน':it.type==='pleated'?'ม่านจีบ':it.type==='eyelet'?'ม่านตาไก่':it.type==='roller'?'ม่านม้วน':it.type==='wood'?'มู่ลี่ไม้':'งานอื่น')}</h4><p><b>${money(it.width,2)} × ${money(it.height,3)} ม.</b> · ${esc(it.open)} · ${esc(it.fabric)}</p>${offsetsHtml(it,true)}${it.notes?`<p>${esc(it.notes)}</p>`:''}</div><span class="tag ${activeCurtains.has(it.type)?'tag-green':'tag-warn'}">${activeCurtains.has(it.type)?(areaCurtains.has(it.type)?'พร้อมกรอกราคา/หน่วย':'พร้อมเลือกสูตรผ้า'):'ยังไม่เปิดสูตร'}</span></div><div class="thumbnail-row">${(it.photos||[]).map((p,i)=>`<img class="thumb" src="${p}" title="ภาพ ${i+1}" alt="รูปหน้างานชุดนี้"/>`).join('')}${!it.photos?.length?'<div class="thumb-placeholder">▧</div>':''}</div><div class="list-card-actions"><button class="small-action" data-photo="${esc(it.id)}">${ico('camera')} แนบรูป (${(it.photos||[]).length})</button>${cloudEnabled()&&it.photos?.length?`<span class="small-muted" style="font-size:10px;align-self:center;color:${(cloudPhotoCounts.get(photoKey(state.project?.id,it.id))||0)>=(it.photos?.length||0)?'#16885e':'#a46b0c'}">${(cloudPhotoCounts.get(photoKey(state.project?.id,it.id))||0)>=(it.photos?.length||0)?'✓ Drive ยืนยัน':'⏳ รออัปโหลด '+Math.max(0,(it.photos?.length||0)-(cloudPhotoCounts.get(photoKey(state.project?.id,it.id))||0))+' รูป'}</span>`:''}<button class="small-action" data-duplicate="${esc(it.id)}">${ico('plus')} คัดลอก</button><button class="small-action" data-edit="${esc(it.id)}">แก้ไข</button><button class="small-action" data-delete="${esc(it.id)}">ลบชุดนี้</button></div></article>`}
function priceCard(it){const c=calc(it),isArea=areaCurtains.has(it.type);return `<article class="price-item"><div class="price-item-inner"><div class="price-heading"><div><strong>${esc(it.room)} · ${esc(it.spot)}</strong><div class="curtain-tag">${esc(curtainLabel(it.type))}</div><small>${esc(it.fabric)} · ${money(it.width,2)} × ${money(it.height,3)} ม. · ${esc(it.open)}</small></div><span class="tag ${c.valid?'tag-green':'tag-warn'}">${c.valid?'คำนวณได้':'รอตรวจสอบ'}</span></div>
<div class="field" style="margin-bottom:11px"><label>รหัสผ้า / รหัสสินค้า (แอดมินตรวจสอบ)</label><input data-fabric="${esc(it.id)}" value="${esc(it.fabric||'')}" placeholder="พิมพ์รหัสสินค้าจริง" /></div>
${isArea?`<div class="field" style="margin-bottom:12px"><label>หน่วยคำนวณราคา (แอดมินเลือก) *</label><select data-price="areaUnit" data-id="${esc(it.id)}"><option value="">— เลือกหน่วยพื้นที่ —</option>${Object.entries(areaUnitNames).map(([k,v])=>`<option value="${k}" ${it.areaUnit===k?'selected':''}>${v}</option>`).join('')}</select><p class="hint">คิดกว้างขั้นต่ำ 1.00 ม. และพื้นที่ขั้นต่ำ 1.50 หน่วย · ไม่ต้องใส่หน้าผ้าหรือราคาราง</p></div><div class="price-box one-rate"><div class="field"><label>ราคา/หน่วยพื้นที่ (บาท) *</label><input type="number" step="0.01" min="0" data-price="fabricRate" data-id="${esc(it.id)}" value="${it.fabricRate??''}" placeholder="แอดมินกรอก" /></div></div>`:
`<div class="field" style="margin-bottom:12px"><label>สูตรผ้าที่แอดมินเลือก (จำเป็น)</label><select data-price="fabricMethod" data-id="${esc(it.id)}"><option value="" ${!it.fabricMethod?'selected':''}>— เลือกวิธีคำนวณผ้า —</option>${Object.entries(fabricMethods).map(([k,v])=>`<option value="${k}" ${it.fabricMethod===k?'selected':''}>${v}</option>`).join('')}</select><p class="hint" style="margin-top:6px">${!it.fabricMethod?'เลือกวิธีผ้าเพื่อคำนวณ':it.fabricMethod==='wide'?'หน้ากว้าง: เทียบความสูงจริงกับหน้าผ้า − 0.30 ม.; ไม่เกินไม่ต้องต่อผ้า แต่คิดราคาแบบจำนวนชิ้นจาก Excel':it.fabricMethod==='narrow'?'หน้าแคบ: ความกว้างมากกว่าหน้าผ้าจะมีรอยต่อผ้า':'เย็บกลับ: ความสูงต้องไม่เกินหน้าผ้า − 0.30 ม.'}</p></div>
<div class="price-box"><div class="field"><label>หน้าผ้า (ม.) *</label><input inputmode="decimal" type="number" step="0.01" min="0.01" data-price="fabricWidth" data-id="${esc(it.id)}" value="${it.fabricWidth??''}" placeholder="แอดมินกรอก" /></div><div class="field"><label>ราคาราง (บาท/ม.) *</label><input inputmode="decimal" type="number" step="0.01" min="0" data-price="trackRate" data-id="${esc(it.id)}" value="${it.trackRate??''}" placeholder="แอดมินกรอก" /></div><div class="field"><label>ราคาตั้ง -50% (บาท) *</label><input inputmode="decimal" type="number" step="0.01" min="0" data-price="fabricRate" data-id="${esc(it.id)}" value="${it.fabricRate??''}" placeholder="แอดมินกรอก" /></div></div>
${it.fabricMethod==='wide'&&n(it.fabricWidth)>0&&n(it.height)>n(it.fabricWidth)-0.30+1e-9?`<label class="seam-option ${it.joinWide?'seam-on':''}"><input type="checkbox" data-seam="${esc(it.id)}" ${it.joinWide?'checked':''}><span><strong>ยืนยันการต่อผ้าเมื่อสูงเกินหน้าผ้า</strong><small>ความสูงหน้างานเกินหน้าผ้า − 0.30 ม.; ต้องยืนยันรอยต่อกับลูกค้าก่อนผลิต โดยสูตรจำนวนชิ้นคิดราคายึด Excel เดิม</small></span></label>`:it.fabricMethod==='wide'&&n(it.fabricWidth)>0&&n(it.height)>0?`<p class="hint">✓ สูง ${money(it.height,3)} ม. ≤ หน้าผ้าใช้ได้ ${money(n(it.fabricWidth)-0.30,2)} ม. ไม่ต้องต่อผ้า</p>`:''}`}
${c.valid?`<div class="price-result"><div><div class="section-sub">${isArea?'ปริมาณพื้นที่คิดราคา':'จำนวนชิ้น · ปริมาณคิดราคา'}</div><div style="font-weight:800;font-size:14px;margin-top:7px">${isArea?`${money(c.quantity,3)} ${it.areaUnit==='yard'?'ตารางหลา':'ตารางเมตร'}`:`${c.panels===null?'ไม่คำนวณชิ้น':c.panels+' ชิ้น'} · ${money(c.quantity,3)} หน่วยคิดราคา`}</div></div><div class="text-right"><div class="section-sub">ราคาขายหลังปัดหลักร้อย</div><div class="price-result-value">฿${money(c.rounded)}</div></div></div><div class="formula-note"><b>${esc(c.methodLabel)}</b><br>${(c.notes||[]).map(esc).join('<br>')}<br>${isArea?`MAX(MAX(กว้าง,1) × สูง × ${it.areaUnit==='yard'?'1.2':'1.0'},1.5) × ราคาต่อหน่วย`:`ชิ้นคิดราคา = ROUNDUP(((MAX(กว้าง,1) × 2.4)+1) ÷ หน้าผ้า,0) = ${c.panels}; จำนวนผ้าคิดราคา = (สูง+1.8) × ชิ้น × 1.2`}<br>จำนวน ${money(c.quantity,3)} · รวมก่อนปัด ฿${money(c.raw,2)}</div>`:`<div class="${c.geometry?'price-invalid':'notice'}" style="margin-bottom:0">${esc(c.reason)} · ไม่สามารถยืนยันรายการนี้ได้</div>`}
</div><div class="price-item-foot"><span>${esc(it.track)} · ${esc(it.hook)}</span><span>${isArea?'สูตรพื้นที่ · แอดมินกรอกราคา/หน่วย':'แอดมินเลือกแนวผ้าและกรอก 3 ช่องราคา'}</span></div></article>`}
function pricing(){const t=totals();return `${heading('STEP 02 / PRICING ENGINE','คำนวณราคาอัตโนมัติ','ม่านผ้าเลือกแนวผ้า 3 วิธี · ม่านม้วน/มู่ลี่ไม้เลือกหน่วยพื้นที่ · แอดมินกรอกราคาเองทุกชุด',`<button class="btn btn-light" data-nav="measure">← กลับไปขนาด</button>${cloudEnabled()?'<button class="btn btn-light" data-action="cloud-photos">โหลดรูปจาก Drive</button>':''}`)}${stepper('pricing')}
<div class="two-col pricing-layout"><div><div class="sample-strip" style="margin-bottom:14px">${ico('info')} ไม่กำหนดราคาสินค้าอัตโนมัติ: ทุกชุดต้องให้แอดมินกรอกราคาจริงก่อนคำนวณ</div>${state.items.length?state.items.map(priceCard).join(''):'<div class="empty">ยังไม่มีรายการสำหรับคำนวณ</div>'}
<div class="panel"><div class="panel-head"><div><h3>ค่าใช้จ่ายเพิ่มเติม</h3><p class="panel-desc">เช่น ค่าติดตั้ง กล่องบังราง หรือรื้อถอน — แอดมินกรอกยอดเงินเอง</p></div><button class="btn btn-soft" data-action="add-extra">+ เพิ่มรายการ</button></div>${state.extras.map((x,i)=>`<div class="review-row"><div class="review-row-head"><div><h4>${esc(x.label)}</h4><p>เพิ่มโดยแอดมิน ไม่ได้คำนวณจากสูตรสินค้า</p></div><div class="text-right"><b>฿${money(x.amount)}</b><div><button class="btn-reset" data-del-extra="${i}">ลบ</button></div></div></div></div>`).join('')||'<div class="hint">ยังไม่มีค่าบริการเพิ่มเติม</div>'}</div></div>
<aside class="panel summary-card"><h3>PRICING SUMMARY</h3><p class="section-sub">อัปเดตทันทีเมื่อแก้และออกจากช่องข้อมูล</p><div class="summary-line"><span>จำนวนรายการทั้งหมด</span><b>${state.items.length} ชุด</b></div><div class="summary-line"><span>คำนวณสำเร็จ</span><b>${t.valid.length} ชุด</b></div><div class="summary-line"><span>ราคาก่อน VAT</span><b>฿${money(t.subtotal)}</b></div><div class="summary-line"><span>VAT 7%</span><b>฿${money(t.vat,2)}</b></div><div style="padding-top:22px"><div class="section-sub">ราคาทั้งสิ้น</div><div class="summary-total">฿${money(t.grand,2)}</div></div><div class="approval-stage">${priceIsApproved()?`<div class="notice ok">✓ แอดมินอนุมัติราคาแล้ว · ${esc(state.priceApproval.by)} · ${esc(state.priceApproval.at)}</div>`:`<div class="notice">รอแอดมินตรวจราคาและอนุมัติก่อนให้ฝ่ายขายยืนยัน</div>`}${isAdmin()?`<button class="btn btn-outline-light" data-action="approve-price" ${t.unpriced.length||!state.items.length?'disabled':''}>✓ อนุมัติราคาทั้งงาน (Admin)</button>`:''}</div><button class="btn btn-primary" data-nav="review" ${!state.items.length?'disabled':''}>ส่งฝ่ายขายตรวจสอบ →</button><p class="summary-caption">${t.unpriced.length?`⚠ มี ${t.unpriced.length} ชุดยังคำนวณไม่ได้ จะไม่สามารถยืนยันงานจนกว่าจะครบ`: '✓ รายการที่กรอกครบคำนวณได้แล้ว'}<br>ม่านจีบ / ลอน / ตาไก่: วิธีผ้า 3 แบบ (+ต่อผ้า) · ม่านม้วน / มู่ลี่ไม้: พื้นที่ · ไม่ใช้ราคาตั้งต้น</p></aside></div>`}
function reviewItemCard({item,...c}){return `<div class="review-row"><div class="review-row-head"><div><h4>${esc(item.room)} · ${esc(item.spot)}</h4><div class="curtain-tag">${esc(curtainLabel(item.type))}</div><p>กว้าง ${money(item.width,2)} × สูง ${money(item.height,3)} ม. · ${esc(item.fabric)}<br>${areaCurtains.has(item.type)?`หน่วย: ${esc(areaUnitNames[item.areaUnit]||"ยังไม่เลือก")} · ราคา/หน่วย ฿${money(item.fabricRate)}`:`สูตรผ้า ${esc(fabricMethods[item.fabricMethod]||"ยังไม่เลือก")}${c.seam?" · ยืนยันต่อผ้า":""} · หน้าผ้า ${money(item.fabricWidth,2)} · ราคาราง ${money(item.trackRate)} · ผ้า ${money(item.fabricRate)}`}<br>${offsetsHtml(item,true)}<br>${item.photos?.length?'ภาพแนบ '+item.photos.length+' รูป':'ไม่มีภาพแนบ (ไม่บังคับ)'}</p>${item.revisions?.length?`<details class="revision-details"><summary>ประวัติการแก้ขนาด ${item.revisions.length} ครั้ง</summary>${item.revisions.slice(-3).reverse().map(rev=>`<div>ผู้แก้ ${esc(rev.by)} · ${esc(rev.at)}<br>ก่อน ${rev.before.width} × ${rev.before.height} ม. → หลัง ${rev.after.width} × ${rev.after.height} ม.<br>ระยะก่อน: ${esc(JSON.stringify(rev.before.offsets))}<br>ระยะหลัง: ${esc(JSON.stringify(rev.after.offsets))}</div>`).join('')}</details>`:''}</div><div class="text-right"><div class="number">${c.valid?'฿'+money(c.rounded):'—'}</div><div class="small-muted">${c.valid?'คำนวณแล้ว':'ข้อมูลไม่ครบ/สูตรไม่รองรับ'}</div></div></div></div>`}
function reviewItemsTable(results){return `<div class="review-table-help">เลื่อนตารางในแนวนอนเพื่อดูทุกคอลัมน์ · ระยะติดตั้งมีหน่วยเป็นเซนติเมตร</div><div class="review-table-scroll" tabindex="0" role="region" aria-label="ตารางรายการม่านสำหรับตรวจสอบ สามารถเลื่อนซ้ายขวาได้"><table class="review-data-table"><thead><tr><th class="sticky-col">ลำดับ</th><th>ชั้น / ห้อง / จุด</th><th>ประเภทม่าน</th><th>รหัสผ้า / สินค้า</th><th>กว้าง (ม.)</th><th>สูง (ม.)</th><th>การเปิด / ราง</th><th>ระยะบน</th><th>ระยะล่าง</th><th>ระยะซ้าย</th><th>ระยะขวา</th><th>สูตร / หน่วย</th><th>ภาพ</th><th>สถานะ</th><th class="price-col">ราคาขาย (บาท)</th></tr></thead><tbody>${results.map(({item,...c},i)=>{const offsets=offsetsOf(item);const offset=v=>v===null||v===undefined||v===''?'—':money(v,1).replace(/\.0$/,'');const calculation=areaCurtains.has(item.type)?(areaUnitNames[item.areaUnit]||'รอเลือกหน่วย'):(fabricMethods[item.fabricMethod]||'รอเลือกสูตร')+(c.seam?' · ต่อผ้า':'');return `<tr><td class="sticky-col">${i+1}</td><td><b>${esc(item.floor)}</b><br>${esc(item.room)}<br><span class="table-muted">${esc(item.spot)}</span></td><td>${esc(curtainLabel(item.type))}</td><td>${esc(item.fabric||'—')}</td><td class="numeric">${money(item.width,2)}</td><td class="numeric">${money(item.height,3)}</td><td>${esc(item.open||'—')}<br><span class="table-muted">${esc(item.track||'—')}</span></td><td class="numeric">${offset(offsets.top)}</td><td class="numeric">${offset(offsets.bottom)}</td><td class="numeric">${offset(offsets.left)}</td><td class="numeric">${offset(offsets.right)}</td><td>${esc(calculation)}</td><td class="numeric">${item.photos?.length||0} รูป</td><td><span class="table-mini-status ${c.valid?'table-ok':'table-pending'}">${c.valid?'คำนวณแล้ว':'รอข้อมูล'}</span></td><td class="price-cell">${c.valid?'฿'+money(c.rounded):'—'}</td></tr>`}).join('')}</tbody></table></div>`}
function review(){const t=totals(),missingPhotos=state.items.filter(it=>!(it.photos||[]).length).length,blocked=t.unpriced.length>0||!state.items.length||!priceIsApproved();return `${heading('STEP 03 / SALES CONFIRMATION','ตรวจทานก่อนออกใบสั่งงาน','เซลล์เช็กขนาด สินค้า ระยะติดตั้ง และราคาที่แอดมินคำนวณ ก่อนยืนยันเพื่อส่งต่อจัดซื้อ')}${stepper('review')}
<div class="two-col review-layout ${reviewView==='table'?'review-layout-table':''}"><div><div class="panel review-items-panel"><div class="panel-head review-panel-head"><div><h3>รายการสำหรับตรวจสอบ</h3><p class="panel-desc">${esc(state.project.name)} · ${esc(state.project.id)} · ${state.items.length} ชุด</p></div><div class="review-panel-actions"><div class="view-toggle" role="group" aria-label="เลือกรูปแบบการแสดงผล"><button type="button" data-review-view="cards" aria-pressed="${reviewView==='cards'}" class="${reviewView==='cards'?'active':''}">${ico('list')} การ์ด</button><button type="button" data-review-view="table" aria-pressed="${reviewView==='table'}" class="${reviewView==='table'?'active':''}">${ico('pricing')} ตาราง</button></div><span class="tag ${state.status==='confirmed'?'tag-green':'tag-warn'}">${state.status==='confirmed'?'ยืนยันแล้ว':'รอยืนยัน'}</span></div></div>
${!state.items.length?'<div class="empty"><strong>ยังไม่มีรายการให้ตรวจสอบ</strong><p>เริ่มจากวัดหน้างานก่อน</p></div>':reviewView==='table'?reviewItemsTable(t.res):t.res.map(reviewItemCard).join('')}</div></div>
<div><div class="panel"><h3>สรุปอนุมัติงาน</h3><div class="summary-line" style="color:#7a7480"><span>ราคาก่อน VAT</span><b>฿${money(t.subtotal)}</b></div><div class="summary-line" style="color:#7a7480"><span>VAT 7%</span><b>฿${money(t.vat,2)}</b></div><div style="font-size:29px;color:var(--purpleDark);font-weight:800;margin:17px 0">฿${money(t.grand,2)}</div><div class="notice ${!blocked?'ok':''}">${blocked?`ยังไม่พร้อมยืนยัน: ${t.unpriced.length} รายการรอราคา/สูตร · ${!priceIsApproved()?'รอแอดมินอนุมัติราคา · ':''}รูปถ่ายไม่บังคับ`:state.status==='confirmed'?'งานยืนยันแล้ว สามารถเปิดใบสั่งงานได้':`พร้อมยืนยัน · มี ${missingPhotos} รายการไม่มีรูปถ่าย (ไม่บังคับ) · โปรดตรวจสอบขนาดและราคา`}</div><button class="btn btn-primary" data-action="approve" ${blocked?'disabled':''} style="width:100%">${state.status==='confirmed'?'✓ ยืนยันเรียบร้อยแล้ว':'ฝ่ายขายยืนยันรายละเอียดและราคา'}</button><button class="btn btn-light" data-nav="pricing" style="width:100%;margin-top:9px">ย้อนกลับไปแก้ราคา</button></div><div class="panel"><h3>สถานะและประวัติ</h3><div style="margin-top:10px">${state.events.slice(-4).reverse().map(ev=>`<div style="padding:10px 0;border-top:1px solid #eee"><b style="font-size:10px">${esc(ev.text)}</b><div class="small-muted">${esc(ev.at)}</div></div>`).join('')}</div></div></div></div>`}
function order(){if(state.status!=='confirmed')return `${heading('STEP 04 / WORK ORDER','ใบสั่งงานสำหรับส่งต่อ','ใบงานจะสร้างจากข้อมูลชุดเดิมหลังฝ่ายขายยืนยันเรียบร้อย')}${stepper('order')}<div class="panel empty"><div class="empty-icon">▧</div><strong>รอฝ่ายขายยืนยันข้อมูล</strong><p>เพื่อป้องกันการออกใบสั่งงานจากราคาหรือขนาดที่ยังไม่ได้ตรวจสอบ<br>ตัวอย่างนี้ยังไม่คำนวณจำนวนผ้าสั่งซื้อของฝ่ายจัดซื้อ</p><button class="btn btn-primary" data-nav="review">ไปหน้าตรวจสอบ →</button></div>`;
return `${heading('STEP 04 / WORK ORDER','ใบสั่งงานพร้อมส่งต่อ','แปลงรายการที่ยืนยันแล้วเป็นเอกสารสำหรับทีมดำเนินงาน โดยไม่ต้องพิมพ์ขนาดใหม่',`<button class="btn btn-light print-hide" data-action="print">⎙ พิมพ์ / Save PDF</button>`)}${stepper('order')}
<div class="notice ok print-hide">${ico('check')} สถานะ: ยืนยันแล้ว — รายละเอียดด้านล่างสร้างจากข้อมูล Measurement + Pricing เดิม ไม่มีการกรอกข้อมูลซ้ำ และยังไม่รวมสูตรคำนวณจัดซื้อ</div>
<div class="work-sheet" id="printArea"><div class="paper-top"><div><h2>ใบสั่งงาน / รายการขนาดติดตั้ง</h2><small>ข้อมูลจากระบบ PROFACE WORKFLOW</small></div><div class="paper-logo">PROFACE<span>.</span></div></div><div class="paper-meta"><div><strong>เลขที่งาน:</strong> ${esc(state.project.id)}<br><strong>ชื่องาน:</strong> ${esc(state.project.name)}<br><strong>สถานที่:</strong> ${esc(state.project.location)}</div><div><strong>ฝ่ายขาย:</strong> ${esc(state.project.sales)}<br><strong>สถานะ:</strong> ตรวจสอบและยืนยันแล้ว<br><strong>จำนวนรายการ:</strong> ${state.items.length} ชุด</div></div>
<table class="paper-table"><thead><tr><th>ลำดับ</th><th>จุดติดตั้ง / ห้อง</th><th>ประเภท / ผ้า</th><th>กว้าง × สูง (ม.)</th><th>ระยะติดตั้ง (ซม.)</th><th>รูปแบบ / หมายเหตุ</th></tr></thead><tbody>${state.items.map((it,i)=>`<tr><td>${i+1}</td><td>${esc(it.floor)}<br><strong>${esc(it.room)}</strong><br>${esc(it.spot)}</td><td>${esc(curtainLabel(it.type))}<br>${esc(it.fabric)}</td><td class="mono">${money(it.width,2)} × ${money(it.height,3)}</td><td class="offset-table">${offsetsHtml(it,true)}</td><td>${esc(it.open)} · ${esc(it.track)}<br>${esc(it.notes||'–')}<br>ภาพหน้างาน: ${(it.photos||[]).length} รูป</td></tr>`).join('')}</tbody></table><div class="paper-note"><strong>หมายเหตุ:</strong> ${esc(state.project.note||'—')}<br>เอกสารตัวอย่างสำหรับดูรูปแบบเท่านั้น การคำนวณจำนวนผ้าที่ต้องสั่งซื้อและการผลิตยังอยู่ในเฟสถัดไป</div><div style="display:flex;justify-content:space-around;gap:16px;margin-top:54px;font-size:11px;color:#777"><div style="text-align:center">...................................................<br>ผู้ตรวจสอบ/ผู้อนุมัติ</div><div style="text-align:center">...................................................<br>ผู้รับใบสั่งงาน</div></div></div>
<div class="form-actions print-hide"><button class="btn btn-primary" data-nav="quote">${ico('order')} สร้างใบเสนอราคา →</button><button class="btn btn-light" data-action="download-order">ดาวน์โหลดใบงานข้อความ</button><button class="btn btn-light" data-action="print">พิมพ์ใบงาน / บันทึก PDF</button></div>`}

// V6 client-facing quotation: printable A4 document; no cloud writes.
const company={name:'บริษัท โปร เฟส คอร์ปอเรชั่น จำกัด',en:'PROFACE CORPORATION CO., LTD.',address:'95/84 ถนนสุวินทวงศ์ แขวงมีนบุรี เขตมีนบุรี กรุงเทพมหานคร 10510',tax:'0-1055-65067-41-2',phone:'092-681-2255',email:'proface.corporation@gmail.com',web:'www.proface-studio.com',bank:'ธนาคารกสิกรไทย (Kasikornbank) สาขาประเวศ (Prawet Branch)',account:'131-3-79829-8',accountName:'บจก.โปร เฟส คอร์ปอเรชั่น (PROFACE CORPORATION Co.,Ltd.)'};
function quoteInfo(){const project=state.project||{};const q=state.quote||{};const defaultNo='QT-'+String(project.id||'').replace(/^PF-20(\d{6})-/,'$1-').replace(/^PF-/,'');return{number:q.number??defaultNo,date:q.date??new Date().toLocaleDateString('th-TH',{day:'2-digit',month:'2-digit',year:'numeric'}),contactName:q.contactName??'',customerTax:q.customerTax??'',customerEmail:q.customerEmail??'',salePhone:q.salePhone??'',saleEmail:q.saleEmail??'',customerName:q.customerName??project.name??'',customerAddress:q.customerAddress??project.location??'',discount:n(q.discount||0),remarks:q.remarks??''}}
function quoteFinancials(){const t=totals(),q=quoteInfo();const discount=Math.min(Math.max(0,q.discount),t.subtotal);const net=t.subtotal-discount;const vat=Math.round(net*7)/100;const grand=+(net+vat).toFixed(2);return {...t,discount,net,vat,grand,deposit:+(grand*.60).toFixed(2),balance:+(grand-+(grand*.60).toFixed(2)).toFixed(2)}}
function bahtText(value){
 const digits=['ศูนย์','หนึ่ง','สอง','สาม','สี่','ห้า','หก','เจ็ด','แปด','เก้า'];
 function group(num){if(num===0)return '';let out='';const str=String(num);for(let i=0;i<str.length;i++){const d=Number(str[i]),p=str.length-i-1;if(!d)continue;if(p===1){out+=d===1?'สิบ':d===2?'ยี่สิบ':digits[d]+'สิบ';}else if(p===0){out+=d===1&&num>1?'เอ็ด':digits[d];}else out+=digits[d]+['','','ร้อย','พัน','หมื่น','แสน'][p];}return out;}
 function read(num){if(num===0)return 'ศูนย์';if(num>=1000000)return read(Math.floor(num/1000000))+'ล้าน'+(num%1000000?group(num%1000000):'');return group(num);}
 const cents=Math.round(Math.max(0,Number(value)||0)*100),baht=Math.floor(cents/100),sat=cents%100;
 return read(baht)+'บาท'+(sat?read(sat)+'สตางค์':'ถ้วน');
}
function quoteField(label,key,value,type='text',attr=''){return `<div class="field"><label>${label}</label><input data-quote-field="${key}" type="${type}" ${type==='number'?'min="0" step="0.01"':''} value="${esc(value)}" ${attr}></div>`}
function quote(){if(!state.project||state.status!=='confirmed')return `${heading('CLIENT / QUOTATION','ใบเสนอราคา','สร้างได้หลังเซลล์ตรวจยืนยันขนาดและราคาแล้ว')}<div class="panel empty"><strong>ยังไม่อนุมัติราคา</strong><p>โปรดยืนยันงานจากหน้า ตรวจสอบงาน ก่อนสร้างใบเสนอราคา</p><button class="btn btn-primary" data-nav="review">ไปหน้าตรวจสอบ</button></div>`;
 const q=quoteInfo(),t=quoteFinancials();const dateText=q.date||'-';
 const lineItems=[...state.items.map((it,i)=>({description:`${curtainLabel(it.type)} พร้อมชุดอุปกรณ์และบริการ`,detail:`${it.room} / ${it.spot} · ขนาด ${money(it.width,2)} × ${money(it.height,3)} ม.${it.fabric?' · รหัสผ้า '+it.fabric:''}`,qty:1,unit:calc(it).rounded,amount:calc(it).rounded})),...state.extras.map(x=>({description:x.label,detail:'ค่าบริการเพิ่มเติม',qty:1,unit:n(x.amount),amount:n(x.amount)}))];
 return `${heading('DOCUMENT / QUOTATION','สร้างใบเสนอราคา','ใช้ข้อมูลจากใบงานที่ยืนยันแล้ว · ตรวจข้อมูลลูกค้าและส่วนลดก่อนส่งลูกค้า',`<button class="btn btn-light print-hide" data-nav="order">← กลับใบสั่งงาน</button>`)}
 <div class="panel quote-settings print-hide"><div class="panel-head"><div><div class="kicker">QUOTATION SETTINGS</div><h3>รายละเอียดใบเสนอราคา</h3><p class="panel-desc">ข้อมูลในส่วนนี้แก้ไขได้เฉพาะสำเนาใบเสนอราคา ไม่เปลี่ยนข้อมูลสำรวจหน้างาน · ระบบบันทึกเมื่อออกจากช่อง</p></div><span class="tag">PROFACE V11</span></div>
 <div class="field-grid cols3">${quoteField('เลขที่ใบเสนอราคา','number',q.number)}${quoteField('วันที่ออกใบเสนอราคา','date',q.date)}${quoteField('ชื่อผู้ติดต่อ','contactName',q.contactName)}${quoteField('ชื่อลูกค้า / บริษัท','customerName',q.customerName)}${quoteField('เลขที่ผู้เสียภาษีลูกค้า','customerTax',q.customerTax)}${quoteField('อีเมลลูกค้า','customerEmail',q.customerEmail)}${quoteField('เบอร์ฝ่ายขาย','salePhone',q.salePhone,'tel')}${quoteField('อีเมลฝ่ายขาย','saleEmail',q.saleEmail,'email')}${quoteField('ส่วนลดพิเศษ (บาท)','discount',q.discount,'number')}</div>
 <div class="field-grid" style="margin-top:14px">${quoteField('ที่อยู่ลูกค้า','customerAddress',q.customerAddress)}${quoteField('หมายเหตุใบเสนอราคา','remarks',q.remarks)}</div>
 <div class="notice ok">ใบเสนอราคาจะนำยอดที่ยืนยันแล้วมาจัดเป็นรายการสินค้า จากนั้นหักส่วนลดพิเศษก่อนคิด VAT 7% — เงินมัดจำ 60% และยอดคงค้าง 40% คิดจากยอดสุทธิรวม VAT</div>
 <div class="form-actions"><button class="btn btn-primary" data-action="quote-print">⎙ พิมพ์ / บันทึก PDF</button><button class="btn btn-light" data-nav="order">กลับใบสั่งงาน</button></div></div>
 <article class="quote-sheet" id="printArea">
  <header class="q-header"><div class="q-brand"><div class="q-monogram">P<span>F</span></div><div class="q-brandword">PROFACE<small>CURTAIN &amp; WALLPAPER</small></div></div><div class="q-company"><strong>${esc(company.name)}</strong><p>${esc(company.address)}<br>เลขที่ผู้เสียภาษี ${esc(company.tax)}<br>โทร. ${esc(company.phone)} · ${esc(company.email)}<br>${esc(company.web)}</p></div><div class="q-titlebox"><div class="q-title">Quotation<small>ใบเสนอราคา</small></div><div class="q-docno"><small>ต้นฉบับ / Original</small><strong>${esc(q.number||'—')}</strong></div></div></header>
  <section class="q-info"><div class="q-info-block"><div><span>ชื่อลูกค้า / Customer Name</span><strong>${esc(q.customerName||'—')}</strong></div><div><span>เลขที่ผู้เสียภาษี / Tax ID</span>${esc(q.customerTax||'—')}</div><div><span>ผู้ติดต่อ / Contact</span>${esc(q.contactName||'—')} · ${esc(state.project.contact||'—')}</div><div><span>ที่อยู่ / Address</span>${esc(q.customerAddress||'—')}</div></div><div class="q-info-block"><div><span>วันที่ / Issue Date</span>${esc(dateText)}</div><div><span>ชื่อโปรเจกต์ / Project</span>${esc(state.project.name)}</div><div><span>การชำระเงิน / Credit Term</span>เงินสด / โอนชำระ</div></div><div class="q-info-block"><div><span>พนักงานขาย / Sales</span><strong>${esc(state.project.sales)}</strong></div><div><span>เบอร์ติดต่อฝ่ายขาย / Sales Contact</span>${esc(q.salePhone||'—')}</div><div><span>อีเมล / E-mail</span>${esc(q.saleEmail||'—')}</div></div></section>
  <table class="q-items"><thead><tr><th>ลำดับ<br><small>No.</small></th><th>รายการ<br><small>Description</small></th><th>จำนวน<br><small>Qty.</small></th><th>ราคา/หน่วย<br><small>Unit price</small></th><th>ส่วนลด<br><small>Discount</small></th><th>จำนวนเงิน<br><small>Amount (THB)</small></th></tr></thead><tbody>${lineItems.map((it,i)=>`<tr><td>${i+1}</td><td class="q-item-desc"><b>${esc(it.description)}</b><small>${esc(it.detail)}</small></td><td>${money(it.qty)}</td><td>${money(it.unit,2)}</td><td>0.00</td><td>${money(it.amount,2)}</td></tr>`).join('')}</tbody></table>
  ${q.remarks?`<div class="q-remarks"><strong>หมายเหตุ: </strong>${esc(q.remarks)}</div>`:''}
  <div class="q-bottom"><div class="q-terms"><div class="q-amount-words"><span>${esc(bahtText(t.grand))}</span><b>฿${money(t.grand,2)}</b></div><h4>หมายเหตุและเงื่อนไข (Terms &amp; Conditions)</h4><p><b>เงื่อนไขการชำระเงิน:</b> มัดจำ <b>60%</b> เมื่อทำการสั่งซื้อ / คงค้าง <b>40%</b> เมื่อติดตั้งแล้วเสร็จ</p><p><b>ยอดมัดจำ 60%:</b> ฿${money(t.deposit,2)}<br><b>ยอดคงค้าง 40%:</b> ฿${money(t.balance,2)}</p><p><b>โอนชำระเงิน (Transfer)</b><br>เลขที่บัญชี (Account No.): ${company.account}<br>${esc(company.bank)}<br>ชื่อบัญชี: ${esc(company.accountName)}</p></div>
  <div class="q-totals"><div><span>รวมเป็นเงิน<br><small>Amount</small></span><strong>${money(t.subtotal,2)}</strong></div><div><span>หักส่วนลดพิเศษ<br><small>Special Discount</small></span><strong>${money(t.discount,2)}</strong></div><div><span>ยอดรวมหลังหักส่วนลด<br><small>After Discount</small></span><strong>${money(t.net,2)}</strong></div><div><span>ภาษีมูลค่าเพิ่ม 7%<br><small>Value Added Tax</small></span><strong>${money(t.vat,2)}</strong></div><div class="q-grand"><span>จำนวนเงินรวมทั้งสิ้น<br><small>Grand Total</small></span><strong>${money(t.grand,2)}</strong></div></div></div>
  <div class="q-signatures"><div>........................................<br>ผู้อนุมัติสั่งซื้อ / Customer Signature<br>วันที่ / Date _______________</div><div class="q-sign-brand">PROFACE</div><div>........................................<br>ผู้มีอำนาจลงนาม / Authorized Signature<br>วันที่ / Date _______________</div></div>
  <div class="q-footer">${esc(company.name)} | ${esc(company.address)} | ${esc(company.web)}</div>
 </article><div class="form-actions print-hide"><button class="btn btn-primary" data-action="quote-print">⎙ พิมพ์ / บันทึกใบเสนอราคา PDF</button><button class="btn btn-light" data-nav="order">← ใบสั่งงาน</button></div>`;
}

function profileGate(){
 const gate=$('#profileGate');if(!gate)return;
 if(profile){gate.hidden=true;document.body.classList.remove('gate-open');return}
 document.body.classList.add('gate-open');gate.hidden=false;
 const live=authConfig.mode==='firebase';const eligible=(!live||!!allowedProfileKey())&&cloudReady;
 const visibleProfiles=live?profiles.filter(p=>p.key===allowedProfileKey()):profiles;
 gate.innerHTML=`<div class="gate-inner"><div class="gate-brand"><span class="gate-logo">P<span>.</span></span><div>PROFACE <small>INTERNAL WORKFLOW</small></div><span class="gate-pill">${live?'GOOGLE + D1':'STAFF DEMO'}</span></div>
 <div class="gate-head"><div class="eyebrow">STAFF PROFILES</div><h1>เข้าสู่พื้นที่ทำงาน</h1><p>${live?'เข้าสู่ระบบด้วย Google ก่อนเลือกโปรไฟล์ที่ได้รับอนุญาต':'เลือก Staff สำหรับทดสอบพื้นที่ทำงาน'}</p></div>
 ${eligible?`<div class="profile-grid">${visibleProfiles.map(p=>`<button class="profile-tile" type="button" data-profile="${p.key}" title="เข้าสู่โปรไฟล์ ${esc(p.name)}"><span class="profile-portrait" style="--profile-color:${p.color}"><span>${p.initial}</span></span><strong>${esc(p.name)}</strong><small>${p.role==='admin'?'Full Access':'Sales'}</small>${p.name==='Showroom'?`<span class="tiny-email">${p.key==='wachida'?'Wachida':'Chanapat'}</span>`:''}</button>`).join('')}</div>`:`<div class="staff-login-required"><div class="staff-lock">${ico('shield')}</div><strong>เข้าสู่ระบบ PROFACE ด้วย Google</strong><p>เปิดให้ใช้งานด้วยบัญชี Staff 7 บัญชีที่ได้รับอนุญาต</p><button class="btn btn-primary gate-signin" type="button" data-action="google-login" ${!firebaseAuth?'disabled':''}>เข้าสู่ระบบด้วย Google</button><small>${firebaseError?esc(firebaseError):cloudError?esc(cloudError):(cloudLoading?'กำลังโหลดข้อมูลจาก Cloudflare…':(!firebaseAuth?'กำลังโหลดระบบ Google Authentication…':'ใช้บัญชี Google ของ PROFACE ที่ได้รับอนุญาต'))}</small></div>`}
 <div class="gate-caption">${live&&eligible?`ยืนยันบัญชี ${esc(googleAuthUser?.email||'')} แล้ว · <b>สามารถเข้าได้เฉพาะโปรไฟล์ที่ผูกกับอีเมลนี้</b> <button type="button" class="gate-logout" data-action="google-logout">ออกจากบัญชี Google</button>`:live?'Google Login พร้อมใช้งาน · รอเชื่อมข้อมูล D1 ก่อนเข้าทำงาน':'โปรไฟล์ทั้งหมดเป็นเพียง <b>โหมดจำลองสำหรับทดสอบในเบราว์เซอร์เครื่องนี้</b> ไม่ใช่การยืนยันตัวตนพนักงานจริง · ยังไม่ซิงก์ Google Drive/Sheets'}</div></div>`;
}
let firebaseAuth=null;
async function loadFirebase(){const load=url=>new Promise((resolve,reject)=>{const sc=document.createElement('script');sc.src=url;sc.onload=resolve;sc.onerror=reject;document.head.append(sc)});
 try{if(!authConfig.firebase?.apiKey||!authConfig.firebase?.projectId)throw Error('ยังไม่ได้กรอก Firebase Configuration ใน config.js');
 await load('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');await load('https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js');
 firebase.initializeApp(authConfig.firebase);firebaseAuth=firebase.auth();
 await firebaseAuth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);
 firebaseAuth.onAuthStateChanged(async user=>{
   const mail=String(user?.email||'').trim().toLowerCase();
   const authorized=!!GOOGLE_PILOT_PROFILES[mail] && !!user?.emailVerified &&
     !!user?.providerData?.some(p=>p.providerId==='google.com');
   if(authorized){
     if(googleAuthUser?.uid!==user.uid || (profile && profile.key!==GOOGLE_PILOT_PROFILES[mail])){
       profile=null;sessionStorage.removeItem(profileKey);route='home';
     }
     googleAuthUser=user;firebaseError='';if(cloudEnabled())await cloudBootstrap();else render();
   }else{
     googleAuthUser=null;profile=null;sessionStorage.removeItem(profileKey);route='home';render();
     if(user)firebaseAuth.signOut().catch(()=>{}).finally(()=>toast('บัญชีนี้ยังไม่ได้รับอนุญาตให้ใช้ PROFACE V11'));
   }
 },err=>{
   googleAuthUser=null;profile=null;sessionStorage.removeItem(profileKey);
   firebaseError='อ่านสถานะการเข้าสู่ระบบไม่สำเร็จ: '+err.message;render();
 });
 render();
 }catch(err){firebaseError='เปิด Firebase ไม่สำเร็จ: '+err.message;render();toast(firebaseError)}
}
async function signInGoogle(){if(!firebaseAuth)return toast('ตั้งค่า Firebase และเปิดเว็บผ่าน HTTPS ก่อน');try{await firebaseAuth.signInWithPopup(new firebase.auth.GoogleAuthProvider())}catch(err){toast('ไม่สามารถเข้าสู่ระบบ Google: '+(err.code||err.message))}}
function chooseProfile(key){
 if(authConfig.mode==='firebase'&&key!==allowedProfileKey()){toast('คุณไม่มีสิทธิ์เลือกโปรไฟล์นี้');return;}
 if(cloudEnabled()&&!cloudReady){toast('รอเชื่อม Cloudflare ให้สำเร็จก่อน');return;}
 const chosen=profiles.find(x=>x.key===key);if(!chosen)return;
 if(state.project){const snap=activeSnapshot();if(snap && !state.archive.some(x=>x.project.id===snap.project.id))state.archive.push(snap);Object.assign(state,{project:null,items:[],extras:[],status:'draft',events:[],quote:{},priceApproval:null})}
 profile=chosen;salesFilter=isAdmin()?'all':chosen.owner;
 sessionStorage.setItem(profileKey,key);
 const last=recentProjects[key];const rec=last?state.archive.find(x=>x.project?.id===last):null;
 if(rec && accessible(rec)){const idx=state.archive.indexOf(rec);state.archive.splice(idx,1);Object.assign(state,{project:rec.project,items:rec.items,extras:rec.extras,status:rec.status,events:rec.events,quote:rec.quote||{},priceApproval:rec.priceApproval||null})}
  cacheViewOnly();route='home';render();if(cloudEnabled()&&state.project)cloudHydratePhotos();toast('เข้าสู่พื้นที่ทำงาน '+chosen.name+(authConfig.mode==='firebase'?' · ยืนยัน Google แล้ว':' · Demo'));
}
function leaveProfile(){if(profile&&state.project){recentProjects[profile.key]=state.project.id;localStorage.setItem('proface-v10-recent',JSON.stringify(recentProjects))}
 profile=null;sessionStorage.removeItem(profileKey);route='home';render();}
function makeProjectId(){if(cloudRequired())throw new Error('Cloud mode ต้องขอเลขจาก Cloudflare เท่านั้น');let id;do{id='PF-'+new Date().toISOString().slice(0,10).replace(/-/g,'')+'-'+Math.random().toString(36).slice(2,7).toUpperCase()}while(allProjects().some(x=>x.project?.id===id));return id}
function workspaceStoragePanel(){if(!state.project)return '';
 const p=state.project;
 if(cloudEnabled()){
  const folder=p.cloudDriveId?`<a href="https://drive.google.com/drive/folders/${encodeURIComponent(p.cloudDriveId)}" target="_blank" rel="noopener noreferrer">เปิดโฟลเดอร์ Google Drive</a>`:'ยังไม่ได้สร้างโฟลเดอร์ Drive';
  const sheet=p.cloudSheetId?`<a href="https://docs.google.com/spreadsheets/d/${encodeURIComponent(p.cloudSheetId)}/edit" target="_blank" rel="noopener noreferrer">เปิด Google Sheet ของงานนี้</a>`:'ยังไม่ได้สร้าง Google Sheet';
  return `<section class="panel cloud-panel"><div class="panel-head"><div><div class="kicker">V11 / COMPANY DATA HUB</div><h3>${esc(p.id)}</h3><p class="panel-desc">ทะเบียนโครงการอยู่ใน Cloudflare D1; โฟลเดอร์และชีตใช้สิทธิ์บัญชีบริษัท</p></div><span class="tag ${p.cloudState==='synced'?'':'tag-warn'}">${p.cloudState==='synced'?'Drive/Sheets ซิงก์แล้ว':'Drive/Sheets '+esc(p.cloudState||'รอดำเนินการ')}</span></div><div class="cloud-layout"><div class="cloud-tree"><div class="folder-strong">☁ Cloudflare D1: ${esc(p.id)}</div><div class="folder-child">📁 งานขายปี / เดือน / ${esc(p.sales)} / ${esc(p.id)}</div><div class="folder-child inner">${folder}</div><div class="folder-child inner">${sheet}</div></div><div class="cloud-right"><div class="cloud-mini-head">สถานะ</div><p>ลงทะเบียนจาก Firebase: ${esc(googleAuthUser?.email||'')}</p><p>ข้อมูล D1: ${cloudSaving?'กำลังบันทึก…':cloudDirty?'มีรายการรอบันทึก':'พร้อมตรวจสอบ'}</p><p>Drive OAuth: ${cloudDriveConnected?'เชื่อมแล้ว':'ยังไม่เชื่อม'}</p><button class="btn btn-light" data-action="cloud-retry" type="button">ลองซิงก์ Drive/Sheets</button></div></div></section>`;
 }
const files=['PROJECT_INFO','MEASUREMENTS','PRICING','PHOTOS','STATUS_LOG'];
 return `<section class="panel cloud-panel"><div class="panel-head"><div><div class="kicker">DATA HUB / STORAGE PLAN</div><h3>พื้นที่เก็บข้อมูลของ ${esc(p.id)}</h3><p class="panel-desc">ตัวอย่างโครงสร้างที่จะสร้างใน Gmail กลางเมื่อเชื่อม Backend จริง</p></div><span class="tag tag-warn">จำลอง · ยังไม่ซิงก์</span></div>
 <div class="cloud-layout"><div class="cloud-tree"><div class="folder-strong">📁 PROFACE WORKFLOW DATA</div><div class="folder-child">📁 ${esc(p.sales)}</div><div class="folder-child inner">📂 ${esc(p.id)} · ${esc(p.name)}</div><div class="folder-child deeper">📊 ${esc(p.id)} — Project_Data</div><div class="folder-child deeper">📁 Site_Photos</div><div class="folder-child deeper">📁 Documents</div></div>
 <div class="cloud-right"><div class="cloud-mini-head">Google Sheets · ตารางข้อมูลที่จะจัดเก็บ</div>${files.map(f=>`<span class="sheet-pill">${f}</span>`).join('')}<div class="sheet-preview-wrap"><table class="sheet-preview"><thead><tr><th>จุด</th><th>ประเภทม่าน</th><th>ขนาด (ม.)</th><th>รูป</th></tr></thead><tbody>${state.items.length?state.items.slice(0,4).map((it,i)=>`<tr><td>${esc(it.spot)}</td><td>${esc(curtainLabel(it.type))}</td><td>${money(it.width,2)} × ${money(it.height,2)}</td><td>${it.photos?.length||0}</td></tr>`).join(''):`<tr><td colspan="4" class="preview-empty">ข้อมูลจะปรากฏเมื่อบันทึกการวัดชุดแรก</td></tr>`}</tbody></table></div><button class="btn btn-soft" data-action="export-csv">⇩ ส่งออกตาราง CSV ทดลอง</button></div></div><p class="cloud-footnote">ข้อมูลจริงตอนนี้ถูกบันทึกใน LocalStorage เครื่องนี้เท่านั้น · ยังไม่มีการสร้างโฟลเดอร์หรือ Google Sheets ออนไลน์</p></section>`;
}
function roleNotice(){return (cloudRequired()&&!cloudEnabled()?`<div class="notice" style="margin-bottom:16px;color:#a12828"><b>⚠️ Cloudflare ยังไม่เชื่อม: เปิด Google Login ได้ แต่ปิดการสร้างโครงการจริงไว้ก่อน</b> · โปรด Deploy Worker และใส่ apiBase ใน config.js</div>`:'')+(cloudEnabled()?`<div class="notice" style="margin-bottom:16px">☁ PROFACE V11 Cloud · Login: ${esc(googleAuthUser?.email||'')} · ${cloudError?`<b style="color:#ae2c2c">${esc(cloudError)}</b>`:(cloudSaving?'กำลังบันทึก D1…':cloudDirty?'⚠ ข้อมูลรอบันทึก D1':'D1 พร้อมใช้งาน')+' · Google Drive/Sheets '+(cloudDriveConnected?'เชื่อมสิทธิ์แล้ว':'ยังไม่ได้เชื่อมสิทธิ์')} <span class="cloud-auto-note">อัปเดตอัตโนมัติทุก 30 วินาที</span> <button type="button" class="btn btn-light" data-action="cloud-refresh">รีเฟรชข้อมูล Cloud</button>${isAdmin()&&!cloudDriveConnected?` <button type="button" class="btn btn-primary" data-action="cloud-connect">เชื่อม Gmail บริษัท</button>`:''}${state.project?.cloudState==='error'?` <button type="button" class="btn btn-light" data-action="cloud-retry">ลองซิงก์ Drive อีกครั้ง</button>`:''}</div>`:(authConfig.mode==='firebase'?`<div class="notice" style="margin-bottom:16px">✓ เข้าสู่ระบบด้วย Google: ${esc(googleAuthUser?.email||'')} · Google Login · ยืนยันกับ Cloudflare D1</div>`:''))+(profile&&!isAdmin()&&route==='pricing'?`<div class="notice" style="margin-bottom:16px">🔒 ฝ่ายขายดูสถานะราคาได้ แต่แก้ราคาและอนุมัติราคาได้เฉพาะ Admin</div>`:'')}
function workspaceHeader(){const p=state.project;const bar=$('#workspaceRibbon');if(!bar)return;
 bar.innerHTML=profile?`<div class="workspace-ribbon"><div class="ribbon-identity"><span class="ribbon-dot"></span><strong>${p?esc(p.id)+' · '+esc(p.name):'MY WORKSPACE · '+esc(profile.name)}</strong><small>${p?`เจ้าของงาน ${esc(p.sales)} · ${state.items.length} ชุด`:`${esc(profile.email)} · ยังไม่ได้เปิดโปรเจกต์`}</small></div><div class="ribbon-actions">${p?`<span class="chip-status">${state.status==='confirmed'?'ยืนยันแล้ว':'กำลังดำเนินการ'}</span>`:''}<button class="ribbon-switch" data-action="switch-profile">⇄ เปลี่ยน Staff</button>${authConfig.mode==='firebase'?`<button class="ribbon-switch" data-action="google-logout">ออกจาก Google</button>`:''}</div></div>`:'';
 const f=$('.side-footer');if(f)f.innerHTML=profile?`<span class="avatar">${esc(profile.initial)}</span><span><strong>${esc(profile.name)}</strong><small>${esc(profile.role==='admin'?'Full Access':'Sales · Personal')}</small></span><span class="online"></span>`:'';
}
function render(){profileGate();if(!profile){$('#content').innerHTML='';$('#workspaceRibbon').innerHTML='';return;}
 nav();workspaceHeader();document.body.dataset.printDoc=route==='quote'?'quote':'order';
 let content=({home,measure,pricing,review,order,quote,sales})[route]();
 if(route==='home'&&state.project){
 if(cloudEnabled())content+=`<section class="panel" style="margin-top:18px;padding:18px"><h3>Google Drive / Sheets ของงานนี้</h3><p>สถานะ: ${esc(state.project.cloudState||'pending')}</p>${state.project.cloudDriveId?`<p><a href="https://drive.google.com/drive/folders/${encodeURIComponent(state.project.cloudDriveId)}" target="_blank" rel="noopener noreferrer">เปิดโฟลเดอร์งานใน Google Drive</a></p>`:''}${state.project.cloudSheetId?`<p><a href="https://docs.google.com/spreadsheets/d/${encodeURIComponent(state.project.cloudSheetId)}/edit" target="_blank" rel="noopener noreferrer">เปิด Project_Data ใน Google Sheets</a></p>`:''}</section>`;
 else content+=workspaceStoragePanel();
 }
 $('#content').innerHTML=roleNotice()+content;
 if(route==='measure')updateModeUi();
 if(!isAdmin())$$('[data-action="reset"]',$('#content')).forEach(el=>el.hidden=true);
 if(route==='pricing'&&!isAdmin())$$('[data-price],[data-fabric],[data-seam]',$('#content')).forEach(el=>el.disabled=true);
 document.title=`PROFACE / ${state.project?state.project.id+' / ':''}${sections.find(x=>x[0]===route)?.[1]}`;
}
function goto(p){if(!profile)return;if(!sections.some(x=>x[0]===p))return;if(!state.project&&p!=='home'&&p!=='sales'){route='home';render();toast('สร้างโปรเจกต์ใหม่ก่อนเริ่มกรอกขนาด');$('#projectSetup')?.scrollIntoView({behavior:'smooth',block:'start'});return}route=p;render();window.scrollTo({top:0,behavior:'smooth'})}
function updateModeUi(){const input=$('input[name="widths"]');if(!input)return;$$('#modeSwitch button').forEach(b=>b.classList.toggle('active',b.dataset.mode===mode));$('#widthLabel').textContent=mode==='multi'?'ความกว้างหลายชุด (เมตร)':'ความกว้าง (เมตร)';$('#multiHelp').textContent=mode==='multi'?'ตัวอย่าง 1.67, 1.66, 1.66, 1.66, 0.72 → จะสร้าง 5 ชุดแยกกัน แต่สูงเท่ากัน':'1 ชุด = 1 ความกว้าง × 1 ความสูง';input.placeholder=mode==='multi'?'1.67, 1.66, 1.66, 1.66, 0.72':'1.24'}
async function submitMeasurementToAdmin(){
   if(surveyCaptureBusy){toast('กำลังอ่านรูปจากกล้อง กรุณารอให้บันทึกเสร็จก่อนส่งงาน');return;}
   if(!state.project||!state.items.length){toast('กรุณาบันทึกขนาดม่านก่อนส่งต่อแอดมิน');return;}
   if(!cloudEnabled()){goto('pricing');return;}
   if(!cloudReady){toast('ยังเชื่อม D1 ไม่สำเร็จ กรุณาตรวจสอบ Cloud ก่อนส่ง');return;}
   if(cloudSaving||cloudPhotoBusy){toast('กำลังบันทึกและอัปโหลดรูป กรุณารอให้ตรวจสอบครบ');if(cloudPhotoBusy)await cloudPhotoQueue;}
   if(!await cloudFlushChanges()){toast('D1 ยังไม่ยืนยันข้อมูลม่าน กรุณาตรวจสอบก่อนส่งต่อ');return;}
   // A handoff must not succeed while the sales device has photos absent from Drive.
   if(!await cloudHydratePhotos({uploadMissing:true})){toast('ส่งต่อยังไม่สำเร็จ: รูปยังซิงก์เข้า Drive ไม่ครบ');return;}
   state.status='submitted';
   log('ฝ่ายขายส่งขนาด '+state.items.length+' ชุดให้แอดมินทำราคา');
   save();
   if(!await cloudFlushChanges()){toast('ส่งต่อยังไม่สำเร็จ: D1 ยังไม่ยืนยันการบันทึก');return;}
   goto('pricing');
   toast('ส่ง '+state.items.length+' ชุดและรูปแนบให้แอดมินแล้ว · D1/Drive ยืนยัน');
 }
function resetForm(){const f=$('#surveyForm');if(f)f.reset();toast('ล้างช่องกรอกแล้ว')}
function readOffset(v){return v===null||String(v).trim()===''?null:Math.max(0,Number(v))}
let surveyCaptureBusy=false;
async function addFromSurvey(form){if(surveyCaptureBusy){toast('กำลังประมวลผลรูป กรุณารอ');return;}surveyCaptureBusy=true;try{const fd=new FormData(form);const val=String(fd.get('widths')||'').trim();const ws=(mode==='multi'?val.split(/[,，;\s]+/):[val]).filter(Boolean).map(v=>Number(v));const h=Number(fd.get('height'));if(!ws.length||ws.some(w=>!(w>0))||!(h>0)){toast('กรุณากรอกความกว้างและความสูงให้ถูกต้อง');return}
if(ws.length>25){toast('กรอกได้ไม่เกิน 25 ชุดต่อครั้ง');return}
const type=String(fd.get('type'));const floor=String(fd.get('floor'));const room=String(fd.get('room')).trim();if(!room){toast('กรุณากรอกชื่อห้อง');return}
const photoFiles=Array.from(form.querySelector('#surveyPhotoInput')?.files||[]).filter(f=>f.type.startsWith('image/')).slice(0,5);
if(ws.length>1&&photoFiles.length>0){toast('โหมดหลายชุด: กรุณาบันทึกม่านก่อน แล้วแนบรูปแยกแต่ละจุด เพื่อไม่ให้รูปสลับชุด');return;}
const preparedPhotos=[];
for(const file of photoFiles){try{preparedPhotos.push(await resizeDataURL(file))}catch(e){toast('อ่านรูป '+file.name+' ไม่สำเร็จ: '+e.message+' · ยังไม่บันทึกรายการ');return;}}
const existingPoints=state.items.map(it=>Number((String(it.spot||'').match(/^จุดที่\s*(\d+)/)||[])[1])||0);const numberStart=Math.max(0,...existingPoints)+1;const newlyAdded=[];ws.forEach((w,i)=>{const item={id:uid(),floor,room,spot:`จุดที่ ${String(numberStart+i).padStart(2,'0')}`,type,width:w,height:h,open:String(fd.get('open')),track:String(fd.get('track')),hook:areaCurtains.has(type)?'—':'ใต้ราง',fabric:String(fd.get('fabric')||'').trim(),fabricMethod:null,fabricWidth:null,trackRate:null,fabricRate:null,areaUnit:null,joinWide:false,notes:String(fd.get('notes')||''),offsets:{top:readOffset(fd.get('offsetTop')),bottom:readOffset(fd.get('offsetBottom')),left:readOffset(fd.get('offsetLeft')),right:readOffset(fd.get('offsetRight'))},revisions:[],photos:[]};state.items.push(item);newlyAdded.push(item)});
newlyAdded[0].photos.push(...preparedPhotos);
markChanged(`ฝ่ายขายบันทึกขนาดใหม่ ${ws.length} ชุด`);
if(!save()){toast('บันทึกรูปในเครื่องไม่สำเร็จ ห้ามปิดหน้านี้ · กรุณาสำรองข้อมูล');return;}
render();toast(`บันทึกรายการ ${ws.length} ชุดในเครื่องแล้ว · กำลังส่ง Cloud`);
$('#surveyForm')?.scrollIntoView({behavior:'smooth',block:'start'});
if(cloudEnabled() && await cloudFlushChanges() && preparedPhotos.length)
  await cloudHydratePhotos({uploadMissing:true,notify:true});
}finally{surveyCaptureBusy=false;} }
function log(text){state.events.push({at:new Date().toLocaleString('th-TH',{dateStyle:'short',timeStyle:'short'}),text})}
function modal(html){$('#modalRoot').innerHTML=`<div class="modal" role="dialog" aria-modal="true">${html}</div>`}function closeModal(){$('#modalRoot').innerHTML=''}
function editItem(id){const it=state.items.find(x=>x.id===id);if(!it)return;modal(`<div class="modal-title"><h3>แก้ไขชุดม่าน · ${esc(it.id)}</h3><button class="icon-only" data-action="close">×</button></div><form id="editForm"><input type="hidden" name="id" value="${esc(it.id)}"/><div class="field-grid"><div class="field"><label>ประเภทม่าน</label><select name="type">${Object.entries(curtainNames).map(([key,name])=>`<option value="${key}" ${it.type===key?'selected':''}>${esc(name)}</option>`).join('')}</select></div><div class="field"><label>รหัสผ้า / สินค้า</label><input name="fabric" value="${esc(it.fabric||'')}"/></div></div><div class="field-grid"><div class="field"><label>ชั้น</label><input name="floor" required value="${esc(it.floor)}"/></div><div class="field"><label>ห้อง</label><input name="room" required value="${esc(it.room)}"/></div><div class="field"><label>จุดติดตั้ง</label><input name="spot" required value="${esc(it.spot)}"/></div><div class="field"><label>เปิดม่าน</label><select name="open">${['เก็บซ้าย','เก็บขวา','แยกกลาง','อิสระ','อื่น ๆ'].map(x=>`<option ${it.open===x?'selected':''}>${x}</option>`).join('')}</select></div><div class="field"><label>กว้าง (เมตร)</label><input type="number" step="0.001" min="0.01" name="width" required value="${it.width}"/></div><div class="field"><label>สูง (เมตร)</label><input type="number" step="0.001" min="0.01" name="height" required value="${it.height}"/></div></div><div class="form-section"><h4>ระยะติดตั้งเฉพาะชุด (ซม.)</h4></div><div class="field-grid cols4 offset-fields">${[['บน','top'],['ล่าง','bottom'],['ซ้าย','left'],['ขวา','right']].map(([label,key])=>`<div class="field"><label>${label} (ซม.)</label><input type="number" min="0" step="0.1" name="offset_${key}" value="${offsetsOf(it)[key]??''}" /></div>`).join('')}</div><div class="field" style="margin-top:12px"><label>หมายเหตุ</label><textarea name="notes">${esc(it.notes)}</textarea></div><div class="form-actions"><button class="btn btn-primary" type="submit">บันทึกการแก้ไข</button><button type="button" class="btn btn-light" data-action="close">ยกเลิก</button></div></form>`)}
function duplicateItem(id){const it=state.items.find(x=>x.id===id);if(!it)return;
 modal(`<div class="modal-title"><h3>คัดลอกชุดที่วัดแล้ว</h3><button class="icon-only" data-action="close">×</button></div><p class="page-sub">ขนาด/ห้อง/จุด/ภาพเดิมจะถูกใช้ซ้ำ แต่ราคาเดิมจะไม่ถูกคัดลอก เพื่อให้แอดมินใส่ราคารายการใหม่</p><form id="duplicateForm"><input type="hidden" name="sourceId" value="${esc(it.id)}"/><div class="field-grid"><div class="field"><label>ประเภทม่านสำหรับชุดใหม่</label><select name="type">${Object.entries(curtainNames).map(([key,name])=>`<option value="${key}" ${it.type===key?'selected':''}>${esc(name)}</option>`).join('')}</select></div><div class="field"><label>รหัสผ้า / รายการสินค้าใหม่</label><input name="fabric" value="" placeholder="ผ้าโปร่ง / รหัสใหม่ หรือเว้นไว้ก่อน" /></div></div><div class="field" style="margin-top:12px"><label>หมายเหตุชุดใหม่</label><textarea name="notes">${esc(it.notes||'')}</textarea></div><label class="seam-option"><input type="checkbox" name="photos" checked><span><strong>ใช้รูปภาพหน้างานเดิม</strong><small>ชุดใหม่อ้างอิงภาพเดิมจากจุดติดตั้งเดียวกัน (เพิ่มภาพภายหลังได้)</small></span></label><div class="form-actions"><button class="btn btn-primary" type="submit">+ สร้างรายการที่คัดลอก</button><button type="button" class="btn btn-light" data-action="close">ยกเลิก</button></div></form>`);
}
function addExtra(){modal(`<div class="modal-title"><h3>เพิ่มค่าใช้จ่ายอื่น</h3><button class="icon-only" data-action="close">×</button></div><p class="page-sub">รายการเหล่านี้ให้แอดมินป้อนยอดเอง ยังไม่ได้เชื่อมสูตรอุปกรณ์อื่น</p><form id="extraForm"><div class="field-grid"><div class="field"><label>ชื่อรายการ</label><input required name="label" placeholder="เช่น ค่าติดตั้ง"/></div><div class="field"><label>จำนวนเงิน (บาท)</label><input required type="number" min="0" step="1" name="amount" placeholder="2500"/></div></div><div class="form-actions"><button type="submit" class="btn btn-primary">เพิ่มรายการ</button><button class="btn btn-light" type="button" data-action="close">ยกเลิก</button></div></form>`)}
function downloadFile(name,text,type='text/plain;charset=utf-8'){const blob=new Blob([text],{type});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500)}
function downloadOrder(){if(!state.project){toast('กรุณาสร้างโปรเจกต์ก่อน');return}const lines=[`PROFACE / ใบสั่งงาน — ${state.project.id}`,`ชื่องาน: ${state.project.name}`,`สถานที่: ${state.project.location}`,`ฝ่ายขาย: ${state.project.sales}`,'',...state.items.map((it,i)=>`${i+1}. ${it.floor} / ${it.room} / ${it.spot}\n   ${curtainLabel(it.type)} · ${it.fabric} · ${it.width} × ${it.height} ม. · ${it.open} · ${it.track} · ${areaCurtains.has(it.type)?(areaUnitNames[it.areaUnit]||"รอเลือกหน่วย"):(fabricMethods[it.fabricMethod]||"รอเลือกสูตร")}${calc(it).seam?" [ต่อผ้า]":""}\n   ระยะติดตั้ง (ซม.): บน ${offsetsOf(it).top??'-'} ล่าง ${offsetsOf(it).bottom??'-'} ซ้าย ${offsetsOf(it).left??'-'} ขวา ${offsetsOf(it).right??'-'}
   หมายเหตุ: ${it.notes||'-'} · รูปแนบ ${it.photos?.length||0} รูป`),'','หมายเหตุ: เอกสารนี้มีเฉพาะรายการขนาดติดตั้ง ยังไม่รวมสูตรคำนวณจัดซื้อ'];downloadFile(`PROFACE_WORK_ORDER_${state.project.id}.txt`,lines.join('\n'))}
function exportState(){if(!state.project){toast('ยังไม่มีโปรเจกต์ให้ Export');return}downloadFile(`PROFACE_V11_BACKUP_${state.project.id}.json`,JSON.stringify({...state,calculationSummary:totals().res.map(v=>({id:v.item.id,raw:v.raw,rounded:v.rounded,valid:v.valid,reason:v.reason}))},null,2),'application/json;charset=utf-8');toast('ดาวน์โหลดข้อมูล JSON ของโปรเจกต์นี้แล้ว')}
function resizeDataURL(file,max=720){return new Promise((resolve,reject)=>{const img=new Image();const u=URL.createObjectURL(file);img.onload=()=>{const s=Math.min(1,max/Math.max(img.width,img.height));const canvas=document.createElement('canvas');canvas.width=Math.round(img.width*s);canvas.height=Math.round(img.height*s);const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0,canvas.width,canvas.height);URL.revokeObjectURL(u);resolve(canvas.toDataURL('image/jpeg',.55))};img.onerror=()=>{URL.revokeObjectURL(u);reject(Error('ไม่สามารถอ่านภาพได้'))};img.src=u})}
document.addEventListener('click',async ev=>{const button=ev.target.closest('button');if(!button)return;
if(button.dataset.action==='demo-login'&&authConfig.mode==='demo'){chooseProfile('creator');return}
if(button.dataset.action==='google-login'){signInGoogle();return}
if(button.dataset.action==='google-logout'&&authConfig.mode==='firebase'){if(!cloudCanLeave())return;profile=null;googleAuthUser=null;sessionStorage.removeItem(profileKey);route='home';render();firebaseAuth?.signOut().catch(err=>toast('ออกจากระบบไม่สำเร็จ: '+err.message));return}
if(button.dataset.profile){chooseProfile(button.dataset.profile);return;}
if(!profile)return;
if(button.dataset.nav){goto(button.dataset.nav);return}
if(button.dataset.reviewView){reviewView=button.dataset.reviewView==='table'?'table':'cards';localStorage.setItem('proface-v7-review-view',reviewView);render();return}
if(button.dataset.mode){mode=button.dataset.mode;updateModeUi();return}
if(button.dataset.openProject){switchProject(button.dataset.openProject);return}
if(button.dataset.deleteProject){eraseProject(button.dataset.deleteProject);return}
if(button.dataset.restoreProject){restoreProject(button.dataset.restoreProject);return}
if(button.dataset.edit){editItem(button.dataset.edit);return}
if(button.dataset.duplicate){duplicateItem(button.dataset.duplicate);return}
if(button.dataset.delete){if(!confirm('ลบรายการม่านชุดนี้?'))return;state.items=state.items.filter(x=>x.id!==button.dataset.delete);markChanged('ลบรายการม่าน');save();render();toast('ลบรายการแล้ว');return}
if(button.dataset.photo){uploadingItemId=button.dataset.photo;$('#photoInput').click();return}
if(button.dataset.delExtra!==undefined){state.extras.splice(Number(button.dataset.delExtra),1);markChanged('ลบค่าบริการ');save();render();toast('ลบค่าใช้จ่ายแล้ว');return}
const act=button.dataset.action;
if(act==='switch-profile'){if(!cloudCanLeave())return;leaveProfile();return}
if(act==='submit-measurements'){submitMeasurementToAdmin();return}
if(act==='cloud-refresh'){cloudBootstrap();return}
 if(act==='cloud-photos'){if(!await cloudFlushChanges()){toast('D1 ยังบันทึกไม่สำเร็จ ต้องแก้ก่อนซิงก์รูป');return;}await cloudHydratePhotos({uploadMissing:true,notify:true});return}
if(act==='cloud-retry'){if(state.project)cloudRequest('/api/projects/'+encodeURIComponent(state.project.id)+'/sync',{method:'POST'}).then(r=>{state.project.cloudState=r.project.syncState;state.project.cloudDriveId=r.project.driveFolderId;state.project.cloudSheetId=r.project.sheetsFileId;render();toast(r.sync.ok?'Google Drive/Sheets ซิงก์สำเร็จ':'ยังซิงก์ไม่สำเร็จ: '+r.sync.error)}).catch(e=>toast(e.message));return}
if(act==='cloud-connect'){if(!confirm('คำเตือน: Backend รุ่นทดสอบยังขอสิทธิ์จัดการ Google Drive ทั้งบัญชีบริษัท\n\nควรตรวจขอบเขตสิทธิ์และหน้า Privacy Policy ก่อนอนุญาต\n\nต้องการเปิดหน้าขออนุญาต Google จริงหรือไม่?'))return;cloudRequest('/api/google/connect',{method:'POST'}).then(r=>location.assign(r.url)).catch(e=>toast(e.message));return}
if(act==='close'){closeModal();return}
if(act==='reset'){if(cloudEnabled()){toast('ปิดล้างข้อมูลทั้งหมดในโหมด Cloud เพื่อความปลอดภัย');return;}if(!isAdmin()){toast('เฉพาะ Admin ที่ล้างข้อมูลได้');return;}if(confirm('ลบข้อมูลทั้งหมดทุกโปรเจกต์ รวมรูปภาพและประวัติใน Demo เครื่องนี้? ข้อมูลจะกู้คืนไม่ได้')){state=defaultState();localStorage.removeItem(storageKey);route='home';render();toast('ล้างข้อมูลแล้ว พร้อมสร้างงานใหม่')}return}

if(act==='new-project'){if(!cloudCanLeave())return;if(state.project){state.archive.push(activeSnapshot());Object.assign(state,{project:null,items:[],extras:[],status:'draft',events:[],quote:{},priceApproval:null});}save();goto('home');$('#projectSetup')?.scrollIntoView({behavior:'smooth',block:'start'});toast('พร้อมสร้างโปรเจกต์ใหม่');return}
if(act==='export-csv'){exportCSV();return}
if(act==='start-project'){$('#projectSetup')?.scrollIntoView({behavior:'smooth',block:'start'});$('#projectSetup input[name="name"]')?.focus({preventScroll:true});return}
if(act==='reset-form'){resetForm();return}
if(act==='approve-price'){if(!isAdmin())return toast('ต้องใช้สิทธิ์แอดมิน');const t=totals();if(t.unpriced.length||!state.items.length)return toast('ราคาไม่ครบทุกชุด');state.priceApproval={signature:pricingSignature(),by:auditActor(),at:new Date().toLocaleString('th-TH')};state.project.needsReapproval=false;log('แอดมินอนุมัติราคาทั้งงาน');save();render();toast('ราคาได้รับอนุมัติแล้ว ส่งให้ฝ่ายขายตรวจได้');return}
if(act==='approve'){const t=totals();if(!priceIsApproved()){toast('ต้องให้แอดมินอนุมัติราคาก่อน');return}if(t.unpriced.length||!state.items.length){toast('ยังไม่สามารถยืนยันได้: มีรายการไม่ครบ');return}state.status='confirmed';log('ฝ่ายขายยืนยันรายการขนาดและราคา');save();goto('order');toast('ยืนยันงานแล้ว · สร้างใบสั่งงานตัวอย่างได้');return}
if(act==='add-extra'){addExtra();return}
if(act==='print'){window.print();return}
if(act==='quote-print'){if(route!=='quote'||state.status!=='confirmed'){toast('ยืนยันงานก่อนพิมพ์ใบเสนอราคา');return}window.print();return}
if(act==='download-order'){downloadOrder();return}
});
document.addEventListener('submit',async ev=>{if(ev.target.id==='projectForm'){ev.preventDefault();if(state.project){toast('มีโปรเจกต์แล้ว กรุณาล้างข้อมูลเพื่อเริ่มใหม่');return}const f=new FormData(ev.target);const name=String(f.get('name')||'').trim();const owner=isAdmin()?String(f.get('sales')||''):profile.owner;if(!name||!salesOwners.includes(owner)){toast('กรอกชื่องานและเลือกเซลล์เจ้าของงานจากรายชื่อจริงก่อน');return}if(cloudRequired()&&!cloudEnabled()){toast('ยังไม่ได้ตั้งค่า Cloudflare API URL; ไม่สามารถออกเลขงานจริงได้');return;}
 if(cloudEnabled()){
 if(!cloudReady){toast('ยังเชื่อม Cloudflare ไม่สำเร็จ กรุณาตรวจ API URL');return}
 const button=ev.target.querySelector('button[type="submit"]');if(button.disabled)return;button.disabled=true;
 try{
   const key=sessionStorage.getItem(creationKeyStore)||crypto.randomUUID().replaceAll('-','');
   sessionStorage.setItem(creationKeyStore,key);
   const response=await cloudRequest('/api/projects',{method:'POST',body:{name,contact:String(f.get('contact')||'').trim(),location:String(f.get('location')||'').trim(),sales:owner,note:String(f.get('note')||'').trim()},headers:{'Idempotency-Key':key}});
   sessionStorage.removeItem(creationKeyStore);
   cloudVersions.set(response.project.id,response.project.revision);
   state.project={id:response.project.id,name:response.project.name,contact:response.project.contact,location:response.project.location,sales:response.project.sales,note:response.project.note,createdAt:response.project.createdAt,createdBy:auditActor(),cloudDriveId:response.project.driveFolderId,cloudSheetId:response.project.sheetsFileId,cloudState:response.project.syncState};
   state.quote={};state.priceApproval=null;state.events=[];
   log('สร้างโปรเจกต์ใหม่ด้วย Cloudflare · '+state.project.id);save();goto('measure');
   toast(response.project.syncState==='synced'?'สร้างงานและไฟล์บน Google สำเร็จ':'ออกเลขโปรเจกต์จาก D1 แล้ว · Drive/Sheets ยังไม่ซิงก์ กรุณาให้ Admin เชื่อม Gmail บริษัท');
 }catch(e){toast('ไม่สามารถสร้างงานบน Cloudflare: '+e.message);button.disabled=false;}return;
 }
 state.project={id:makeProjectId(),name,contact:String(f.get('contact')||'').trim(),location:String(f.get('location')||'').trim(),sales:owner,createdBy:auditActor(),createdAt:new Date().toISOString(),note:String(f.get('note')||'').trim()};state.quote={};state.priceApproval=null;state.events=[];log('สร้างโปรเจกต์ใหม่');save();goto('measure');toast('สร้างโปรเจกต์แล้ว เริ่มบันทึกจุดวัดแรกได้เลย');return}
if(ev.target.id==='surveyForm'){ev.preventDefault();addFromSurvey(ev.target)}
if(ev.target.getAttribute('id')==='editForm'){ev.preventDefault();const f=new FormData(ev.target);const it=state.items.find(x=>x.id===f.get('id'));if(!it)return;const originalType=it.type;const before={width:it.width,height:it.height,offsets:offsetsOf(it),type:it.type};Object.assign(it,{type:String(f.get('type')),fabric:String(f.get('fabric')||''),floor:String(f.get('floor')),room:String(f.get('room')),spot:String(f.get('spot')),open:String(f.get('open')),width:Number(f.get('width')),height:Number(f.get('height')),notes:String(f.get('notes')||''),offsets:{top:readOffset(f.get('offset_top')),bottom:readOffset(f.get('offset_bottom')),left:readOffset(f.get('offset_left')),right:readOffset(f.get('offset_right'))}});const diff=JSON.stringify(before)!==JSON.stringify({width:it.width,height:it.height,offsets:offsetsOf(it),type:it.type});if(diff)(it.revisions||(it.revisions=[])).push({before,after:{width:it.width,height:it.height,offsets:offsetsOf(it),type:it.type},by:auditActor(),at:new Date().toISOString()});if(originalType!==it.type){it.fabricMethod=null;it.areaUnit=null;it.joinWide=false;it.fabricWidth=null;it.trackRate=null;it.fabricRate=null;}if(Number(before.height)!==Number(it.height))it.joinWide=false;markChanged(`แก้ไขขนาด/ข้อมูล ${it.id}`);save();closeModal();render();toast('บันทึกการแก้ไขแล้ว · หากเคยอนุมัติราคา ต้องให้แอดมินตรวจใหม่')}
if(ev.target.id==='duplicateForm'){ev.preventDefault();const f=new FormData(ev.target);const source=state.items.find(x=>x.id===f.get('sourceId'));if(!source)return;const clone={...source,id:uid(),type:String(f.get('type')),fabric:String(f.get('fabric')||'').trim(),notes:String(f.get('notes')||''),photos:f.has('photos')?[...(source.photos||[])]:[],fabricMethod:null,areaUnit:null,joinWide:false,fabricWidth:null,trackRate:null,fabricRate:null,revisions:[]};state.items.push(clone);markChanged('คัดลอกจุดวัดเดิมเป็นรายการสินค้าใหม่');save();closeModal();render();toast('คัดลอกรายการเรียบร้อยแล้ว · กรอกราคาของชุดใหม่ในหน้าแอดมิน');return}
if(ev.target.id==='extraForm'){ev.preventDefault();const fd=new FormData(ev.target);state.extras.push({label:String(fd.get('label')),amount:n(fd.get('amount'))});markChanged('เพิ่มค่าบริการ');save();closeModal();render();toast('เพิ่มค่าใช้จ่ายแล้ว')}});
document.addEventListener('input',ev=>{if(ev.target.id==='projectSearch'){salesSearch=ev.target.value;document.querySelectorAll('.history-card.history-state-done,.history-card.history-state-progress').forEach(card=>{const id=card.querySelector('.list-meta')?.textContent||'';card.style.display=id.toLowerCase().includes(salesSearch.trim().toLowerCase())?'':'none'})}});
document.addEventListener('change',ev=>{const input=ev.target;
if(input.id==='salesFilter'){if(isAdmin())salesFilter=input.value;render();return}
if(input.dataset.quoteField){if(input.dataset.quoteField==='discount'&&!isAdmin()){toast('ส่วนลดพิเศษต้องให้แอดมินอนุมัติ');render();return}if(!state.quote)state.quote={};state.quote[input.dataset.quoteField]=input.type==='number'?Math.max(0,n(input.value)):String(input.value);save();render();toast('อัปเดตใบเสนอราคาแล้ว');return}
if(input.dataset.fabric){if(!isAdmin()){toast('เฉพาะ Admin ที่แก้ไขราคาได้');return;}const it=state.items.find(x=>x.id===input.dataset.fabric);if(!it)return;const updated=input.value.trim();if(updated!==it.fabric){it.fabric=updated;it.fabricRate=null;it.trackRate=null;it.fabricWidth=null;it.joinWide=false;markChanged('แก้รหัสผ้า/สินค้า · ราคาเดิมต้องตรวจใหม่');save();render();toast('เปลี่ยนรหัสสินค้าแล้ว · กรุณายืนยันราคาและหน้าผ้าใหม่');}return}
if(input.dataset.seam){if(!isAdmin()){toast('เฉพาะ Admin ที่แก้ไขราคาได้');return;}const it=state.items.find(x=>x.id===input.dataset.seam);if(!it)return;it.joinWide=!!input.checked;markChanged('เปลี่ยนวิธีต่อผ้า');save();render();toast('อัปเดตวิธีต่อผ้าแล้ว');return}
if(input.dataset.price){if(!isAdmin()){toast('เฉพาะ Admin ที่แก้ไขราคาได้');return;}const it=state.items.find(x=>x.id===input.dataset.id);if(!it)return;const k=input.dataset.price;it[k]=(k==='fabricMethod'||k==='areaUnit')?(input.value||null):(input.value.trim()===''?null:n(input.value));if(k==='fabricMethod'&&input.value!=='wide')it.joinWide=false;if(k==='fabricWidth'&&n(it.fabricWidth)>0&&n(it.height)<=n(it.fabricWidth)-0.30+1e-9)it.joinWide=false;markChanged('ปรับราคา/สูตร · รออนุมัติใหม่');save();render();toast('คำนวณราคาใหม่แล้ว · รออนุมัติ');return}

});
$('#photoInput').addEventListener('change',async ev=>{const it=state.items.find(x=>x.id===uploadingItemId);const files=Array.from(ev.target.files||[]).filter(f=>f.type.startsWith('image/'));if(!it||!files.length)return;let count=0;for(const f of files.slice(0,5)){try{const data=await resizeDataURL(f);if((it.photos||[]).length<5){(it.photos||(it.photos=[])).push(data);count++}}catch(e){toast('รูปบางรูปอ่านไม่ได้: '+e.message)}}log('เพิ่มรูปภาพหน้างาน');if(!save()){toast('พื้นที่จัดเก็บในเครื่องไม่พอ ห้ามปิดหน้านี้ กรุณาสำรองรูป');return;}if(route==='measure')render();toast(`แนบ ${count} รูปในเครื่อง · กำลังซิงก์ Drive`);ev.target.value='';uploadingItemId=null;if(cloudEnabled()&&await cloudFlushChanges())await cloudHydratePhotos({uploadMissing:true,notify:true});});
$('#exportBtn').addEventListener('click',exportState);
$('#modalRoot').addEventListener('click',ev=>{if(ev.target.id==='modalRoot')closeModal()});
window.addEventListener('keydown',ev=>{if(ev.key==='Escape')closeModal()});
if(authConfig.mode==='firebase'){render();loadFirebase();}else{render()}
// V10: poll every 30s and when app regains focus; never reload an unsaved form.
setInterval(cloudPoll,30000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){cloudPoll();if(cloudError.includes('รูปภาพยังไม่ซิงก์ครบ'))schedulePhotoRepair();}});
window.addEventListener('online',()=>{if(cloudError.includes('รูปภาพยังไม่ซิงก์ครบ'))schedulePhotoRepair();});
})();
