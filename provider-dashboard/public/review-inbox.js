'use strict';
pages.inbox=()=>heading('APPROVAL <em>INBOX.</em>','Review engine recovery evidence for the current XDPLAY release.')+'<section class="panel" id="review-inbox">Loading requests…</section>';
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
async function refreshInbox(){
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
     if(!window.PublicKeyCredential||!PublicKeyCredential.parseRequestOptionsFromJSON)throw Error('Use an up-to-date browser at xd-play.com/console.');
     const payload={id:r.id,digest:r.digest,action},options=await post('/api/recovery-review/options',payload);
     const registration=action==='register';
     const publicKey=registration?PublicKeyCredential.parseCreationOptionsFromJSON(options):PublicKeyCredential.parseRequestOptionsFromJSON(options);
     const result=registration?await navigator.credentials.create({publicKey}):await navigator.credentials.get({publicKey});
     await post('/api/recovery-review/confirm',{...payload,response:result.toJSON()});await refreshInbox();
    }catch(e){notice(e.message);}finally{control.disabled=false;}
   };panel.append(control);
  }
 }
}
