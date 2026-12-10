'use strict';
pages.inbox=()=>heading('APPROVAL <em>INBOX.</em>','Review evidence and sign provider release decisions.')+'<section class="panel" id="provider-signing">Loading provider release…</section><section class="panel" id="wallet-inbox">Loading reference wallet…</section><section class="panel" id="review-inbox">Loading requests…</section>';
function recoverySummary(r){
 const previous=JSON.parse(r.files['target-for-comparison.json']).source_commits;
 const scope=JSON.parse(r.files['drill-scope.json']);
 const rows=Object.entries(r.target.engines).map(([name,pin])=>{
  const {restore,reopen}=JSON.parse(r.files[name+'.json']);
  return '<tr><td>'+esc(name)+'</td><td>'+esc(pin.commit.slice(0,12))+'</td><td>'+esc(restore.elapsed_ms)+' ms</td><td>'+
   esc(reopen.elapsed_ms)+' ms</td><td>'+esc(Object.entries(reopen.rows).map(([k,n])=>k+' '+n).join(', '))+'</td></tr>';
 });
 return '<p>Core at drill <code>'+esc(previous.core)+'</code></p><p>Core under review <code>'+esc(r.target.core)+'</code></p>'+
  table(['Engine','Source revision','Restore','Reopen','Restored rows'],rows)+'<p>'+esc(scope.scope_limit)+'</p>';
}
async function refreshInbox(){await Promise.all([refreshRecoveryInbox(),refreshProviderSigning(),refreshWalletInbox()]);}
async function refreshRecoveryInbox(){
 const panel=$('review-inbox');if(!panel)return;
 const data=await request('/api/recovery-review'),r=data.review;
 panel.innerHTML=r?'<h2>Engine volume recovery</h2><p>'+tag(r.status)+' · '+esc(r.target.core)+' · Evidence valid until '+esc(time(r.expires))+'</p>'+
  (!r.current?'<p>The deployment or reviewer authorization has changed.</p>':'')+
  recoverySummary(r)+'<p>Review SHA-256 <code>'+esc(r.digest)+'</code></p>'+
  Object.entries(r.files).map(([name,body])=>'<details><summary>'+esc(name)+'</summary><pre class="doc-code">'+esc(body)+'</pre></details>').join(''):'<p>No recovery review assigned.</p>';
 if(data.owner){
  const contact=data.reviewers.find(v=>v.id===r?.reviewer)?.person_ref;
  if(r?.status==='pending' && contact && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact)){
   const link=document.createElement('a');
   link.href='mailto:'+encodeURIComponent(contact)+'?subject='+encodeURIComponent('XDPLAY · Review pemulihan engine')+
    '&body='+encodeURIComponent('Ada permintaan review pemulihan engine untuk Anda di XDPLAY. Buka https://xd-play.com/console#inbox dan masuk dengan akun staf Anda.');
   link.textContent='Prepare email notification';panel.append(link);
  }
  if(!data.reviewers.length){panel.insertAdjacentHTML('beforeend','<p>Invite the reviewer from Staff &amp; MFA with the Auditor / assigned technical reviewer role. They can receive requests after activating their account.</p>');return;}
  panel.insertAdjacentHTML('beforeend','<h3>Request technical review</h3><form id="review-request-form"><label>Reviewer<select name="reviewer">'+
   data.reviewers.map(v=>'<option value="'+esc(v.id)+'">'+esc(v.username)+'</option>').join('')+
   '</select></label><label>Extracted recovery report folder<input type="file" name="reports" webkitdirectory required></label>'+
   '<button class="btn-primary">Submit review request</button></form>');
  panel.querySelector('form').onsubmit=async event=>{
   event.preventDefault();const form=event.currentTarget,submit=form.querySelector('button');submit.disabled=true;
   try{
    const files={};const names=['LAPORAN.md','target-for-comparison.json','drill-scope.json','uno.json','mahjong.json','skygate.json'];
    for(const file of form.elements.reports.files){if(!names.includes(file.name))continue;
     if(file.size>32000||Object.hasOwn(files,file.name))throw Error('Choose one extracted report folder.');
     files[file.name]=await file.text();}
    if(Object.keys(files).length!==names.length)throw Error('Select the extracted recovery folder containing LAPORAN.md, target-for-comparison.json and materials.');
    await post('/api/recovery-review',{files,reviewer:form.elements.reviewer.value,previous:r?.id||null});await refreshInbox();
   }catch(e){notice(e.message);}finally{submit.disabled=false;}
  };
 }else if(r?.status==='pending'){
  const actions=data.registered?['approve','retest']:['register'];
  for(const action of actions){
   const control=document.createElement('button');control.type='button';control.className='btn-primary';
   control.textContent={approve:'Approve with passkey',retest:'Request a new test',register:'Register my passkey'}[action];
   control.disabled=action==='approve'&&(!r.current||Date.now()>=r.expires);
   control.onclick=async()=>{
    control.disabled=true;
    try{
     await inboxPasskey('/api/recovery-review',{id:r.id,digest:r.digest,action});await refreshInbox();
    }catch(e){notice(e.message);}finally{control.disabled=false;}
   };panel.append(control);
  }
 }
}

async function refreshProviderSigning(){
 const panel=$('provider-signing');if(!panel)return;
 const data=await request('/api/provider-signing'),r=data.review;
 panel.innerHTML='<h2>Provider release</h2>';
 if(!data.available){panel.insertAdjacentHTML('beforeend','<p>Available on a production release candidate.</p>');return;}
 if(r){
  const state=r.approved?'Approved':r.restartRequired?'A new request is required':r.requested?'Awaiting final approval':'Awaiting request';
  panel.insertAdjacentHTML('beforeend','<p>'+tag(state)+'</p><p>Requester: '+esc(r.requester)+' · Approver: '+esc(r.approver)+'</p>'+
   '<p>Core revision <code>'+esc(r.target[1])+'</code></p>'+
   (r.digest?'<p>Evidence SHA-256 <code>'+esc(r.digest)+'</code></p>':'<p>Waiting for verified release evidence.</p>')+
   (r.pending?.length?'<p>Pending checks: '+r.pending.map(esc).join(', ')+'</p>':''));
  if(r.current && r.action && (!r.registered||r.canSign)){
   const action=r.registered?r.action:'register',button=document.createElement('button');
   button.className='btn-primary';button.textContent={register:'Register my passkey',request:'Submit release with passkey',approve:'Approve release with passkey'}[action];
   button.onclick=async()=>{
    button.disabled=true;
    try{
     await inboxPasskey('/api/provider-signing',{id:r.id,digest:r.digest,action});await refreshProviderSigning();
    }catch(e){notice(e.message);}finally{button.disabled=false;}
   };panel.append(button);
  }
 }else panel.insertAdjacentHTML('beforeend','<p>No provider release assigned.</p>');
 if(!data.owner)return;
 const choices=people=>'<option value="">Choose a staff member</option>'+people.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.username)+'</option>').join('');
 panel.insertAdjacentHTML('beforeend','<form><label>Release requester<select required name="requester">'+choices(data.staff.filter(p=>p.canRequest))+
  '</select></label><label>Final approver<select required name="approver">'+choices(data.staff.filter(p=>p.canApprove))+
  '</select></label><button class="btn-primary">'+(r?'Replace release request':'Assign release signers')+'</button></form>');
 panel.querySelector('form').onsubmit=async event=>{
  event.preventDefault();const f=event.currentTarget,button=f.querySelector('button');
  if(r&&!window.confirm('Replace this request and invalidate its signatures?'))return;
  button.disabled=true;
  try{await post('/api/provider-signing',{requester:f.elements.requester.value,approver:f.elements.approver.value,previous:r?.id??null});await refreshProviderSigning();}
  catch(e){notice(e.message);}finally{button.disabled=false;}
 };
}

async function refreshWalletInbox(){
 const panel=$('wallet-inbox');if(!panel)return;
 const data=await request('/api/wallet-reference-review'),r=data.review;
 panel.innerHTML='<h2>Reference wallet verification</h2>';
 if(r){
  const report=r.report;
  panel.insertAdjacentHTML('beforeend','<p>'+tag(r.status)+' · '+esc(r.reviewer)+'</p><p>Wallet revision <code>'+esc(r.target.wallet)+
   '</code></p><p>QA run <code>'+esc(report.run_id)+'</code></p><p>Evidence SHA-256 <code>'+esc(r.digest)+'</code></p>'+
   table(['Wallet check','Result'],report.cases.map(c=>'<tr><td>'+esc(c.name)+'</td><td>'+esc(c.status)+'</td></tr>'))+
   '<details><summary>Restart and ledger evidence</summary><pre>'+esc(JSON.stringify(report,null,2))+'</pre></details>');
  if(r.canDecide)for(const action of r.registered?['approve','retest']:['register']){
   const b=document.createElement('button');b.className='btn-primary';b.disabled=action==='approve'&&!r.current;
   b.textContent={register:'Register my passkey',approve:'Approve wallet with passkey',retest:'Request wallet retest'}[action];
   b.onclick=async()=>{b.disabled=true;try{await inboxPasskey('/api/wallet-reference-review',{id:r.id,digest:r.digest,action});await refreshInbox();}catch(e){notice(e.message);}finally{b.disabled=false;}};
   panel.append(b);
  }
 }else panel.insertAdjacentHTML('beforeend','<p>No wallet reference review assigned.</p>');
 if(!data.owner||!data.available||!data.reviewers.length)return;
 panel.insertAdjacentHTML('beforeend','<form><label>Engineering reviewer<select required name="reviewer"><option value="">Choose a reviewer</option>'+
  data.reviewers.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.username)+'</option>').join('')+'</select></label>'+
  '<label>Preproduction wallet report (JSON)<textarea name="report" required maxlength="32768"></textarea></label>'+
  '<button class="btn-primary">Request wallet review</button></form>');
 panel.querySelector('form').onsubmit=async e=>{e.preventDefault();const f=e.currentTarget,b=f.querySelector('button');b.disabled=true;
  try{await post('/api/wallet-reference-review',{reviewer:f.elements.reviewer.value,previous:r?.id??null,report:JSON.parse(f.elements.report.value)});await refreshWalletInbox();}
  catch(err){notice(err.message);}finally{b.disabled=false;}};
}
async function inboxPasskey(path,payload){
 if(!window.PublicKeyCredential?.parseRequestOptionsFromJSON)throw Error('Use a current browser at xd-play.com/console.');
 const options=await post(path+'/options',payload);
 const credential=payload.action==='register'?await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(options)}):
  await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(options)});
 return post(path+'/confirm',{...payload,response:credential.toJSON()});
}
