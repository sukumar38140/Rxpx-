const app=document.querySelector('#app');let state={events:[]},page='Home',operator=sessionStorage.getItem('operator')||'',pending=[];const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));const money=n=>'₹'+Number(n||0).toFixed(2);
const hex=bytes=>Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
const hashPassword=async(password,salt=crypto.getRandomValues(new Uint8Array(16)))=>{
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
  const bits=await crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations:100000,hash:'SHA-256'},key,256);
  return `${hex(salt)}:${hex(new Uint8Array(bits))}`;
};
const verifyPassword=async(password,stored)=>{
  if(!stored?.includes(':'))return false;
  const [saltHex,hashHex]=stored.split(':');
  const salt=new Uint8Array(saltHex.match(/.{2}/g).map(byte=>parseInt(byte,16)));
  const actual=await hashPassword(password,salt);
  const [actualSalt,actualHash]=actual.split(':');
  return actualSalt===saltHex&&actualHash===hashHex;
};
async function api(body){
  try{
    const r=await fetch('/api/hms',body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
    const text=await r.text();
    let j={};
    try{j=JSON.parse(text)}catch{}
    if(!r.ok)throw Error(j.error||`Server error (${r.status})`);
    return j;
  }catch(error){
    if(error instanceof SyntaxError||!String(error.message).includes('Server error')){}
    const isUnavailable=error instanceof TypeError||/^Server error \((404|405|501)\)/.test(error.message)||error.message.startsWith('Unexpected');
    if(!isUnavailable)throw error;
    const key='rxpx-hms-demo-events';
    const demoEvents=()=>{try{return JSON.parse(localStorage.getItem(key)||'[]')}catch{return[]}};
    const saveEvents=events=>localStorage.setItem(key,JSON.stringify(events));
    const day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    if(!body){
      const demoRole=sessionStorage.getItem('demo-role');
      if(!demoRole)throw Error('Login required');
      return {role:demoRole,events:demoEvents(),day:day()};
    }
    if(body.action==='login'){
      const email=String(body.operator||body.email||'').trim().toLowerCase(),password=String(body.password||'');
      const account=(JSON.parse(localStorage.getItem('rxpx-hms-demo-accounts')||'[]')).find(a=>a.email===email);
      const authenticated=account&&await verifyPassword(password,account.passwordHash);
      if(!authenticated)throw Error('Invalid login');
      sessionStorage.setItem('demo-role','staff');
      return {role:'staff'};
    }
    if(body.action==='register'){
      const email=String(body.email||'').trim().toLowerCase();
      const accounts=JSON.parse(localStorage.getItem('rxpx-hms-demo-accounts')||'[]');
      if(accounts.some(a=>a.email===email))throw Error('An account already exists for this email');
      if(!body.password||body.password.length<8)throw Error('Password must be at least 8 characters');
      accounts.push({email,name:body.name,passwordHash:await hashPassword(body.password),role:'staff'});
      localStorage.setItem('rxpx-hms-demo-accounts',JSON.stringify(accounts));
      return {ok:true};
    }
    if(body.action==='logout'){sessionStorage.removeItem('demo-role');return {ok:true}};
    if(body.action==='save'){
      const events=demoEvents();
      if(events.some(e=>e.id===body.requestId))return {ok:true,ref:events.find(e=>e.id===body.requestId).ref};
      const type=body.type,data=body.data||{};
      if(['Price','Correction'].includes(type)&&sessionStorage.getItem('demo-role')!== 'doctor')throw Error('Doctor only');
      if(!['OP','IP','Pharmacy','Lab','Purchase','Price','Correction','Payment'].includes(type))throw Error('Invalid record type');
      if(type==='Purchase'){
        if(!Array.isArray(data.items)||!data.items.length||!data.supplier||!data.invoice)throw Error('Supplier, invoice and items required');
        if(events.some(e=>e.type==='Purchase'&&String(e.supplier).toLowerCase()===String(data.supplier).toLowerCase()&&e.invoice===data.invoice))throw Error('Duplicate supplier invoice');
        if(data.items.some(i=>!i.medicine||!i.batch||!(Number(i.quantity)>0)||!Number.isFinite(Number(i.cost))||Number(i.cost)<0))throw Error('Invalid stock row');
      }
      if(type==='OP'&&!data.name)throw Error('Patient name required');
      if(['IP','Lab','Pharmacy'].includes(type)&&!events.some(e=>e.type==='OP'&&e.uhid===data.uhid))throw Error('Unknown UHID');
      if(type==='IP'&&!events.some(e=>e.type==='OP'&&e.ref===data.op&&e.uhid===data.uhid))throw Error('Invalid OP link');
      if(type==='Price'&&(!data.item||!Number.isFinite(Number(data.amount))||Number(data.amount)<0))throw Error('Invalid price');
      if(type==='Pharmacy'){
        const stock=events.filter(e=>e.type==='Purchase').flatMap(e=>e.items||[]).filter(i=>i.medicine===data.item&&i.batch===data.batch&&i.expiry>=day()).reduce((sum,i)=>sum+Number(i.quantity),0)-events.filter(e=>e.type==='Pharmacy'&&e.item===data.item&&e.batch===data.batch).reduce((sum,e)=>sum+Number(e.quantity),0);
        if(!(Number(data.quantity)>0)||Number(data.quantity)>stock)throw Error('Insufficient usable stock');
      }
      if(['OP','IP','Lab','Pharmacy'].includes(type)){
        const priceKey=type==='OP'?'OP consultation':data.item;
        const price=[...events].reverse().find(e=>e.type==='Price'&&e.item===priceKey);
        if(!price)throw Error('Doctor must configure price: '+priceKey);
        data.amount=Number(price.amount)*Number(type==='Pharmacy'?data.quantity:1);
        data.tax=Number(price.tax||0);
        data.total=Math.round(data.amount*(1+data.tax/100)*100)/100;
      }
      if(type==='OP'&&!data.uhid)data.uhid='UHID-'+crypto.randomUUID().slice(0,12);
      const ref=body.type+'-'+day().replaceAll('-','')+'-'+crypto.randomUUID().slice(0,12);
      events.push({id:body.requestId,date:day(),type:body.type,operator:body.operator,ref,...body.data,at:new Date().toISOString()});
      saveEvents(events);
      return {ok:true,ref};
    }
    throw error;
  }
}function notice(t){document.querySelector('#notice').textContent=t}async function refresh(){state=await api();render()}function login(){let mode='signin';const rememberedEmail=sessionStorage.getItem('operator')||'';const renderForm=()=>{app.innerHTML=`<main class="login-page"><section class="login"><div class="login-logo"><img src="logo.png" alt="RxPx Hospitals"></div><h1>${mode==='signin'?'Welcome back':'Create account'}</h1><div class="login-tabs" role="tablist"><button class="${mode==='signin'?'active':''}" type="button" role="tab" aria-selected="${mode==='signin'}" data-mode="signin">Sign in</button><button class="${mode==='register'?'active':''}" type="button" role="tab" aria-selected="${mode==='register'}" data-mode="register">Create account</button></div><form id="login">${mode==='register'?'<label>Full name<input type="text" name="name" autocomplete="name" required></label>':''}<label>Email<input type="email" name="operator" value="${esc(rememberedEmail)}" autocomplete="username" required></label><label>Password<div class="password-field"><input type="password" name="password" autocomplete="${mode==='signin'?'current-password':'new-password'}" required><button type="button" id="toggle-password" aria-label="Show password"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="3"/></svg><span>Show</span></button></div></label>${mode==='register'?'<label>Confirm password<input type="password" name="confirmPassword" autocomplete="new-password" required></label>':''}<button class="login-submit ${mode==='register'?'create-account-submit':''}">${mode==='signin'?'Sign in':'Create account'}</button></form><p id="notice" class="login-note" role="alert"></p></section></main>`;document.querySelectorAll('.login-tabs button').forEach(button=>button.onclick=()=>{mode=button.dataset.mode;renderForm()});const password=document.querySelector('[name="password"]');document.querySelector('#toggle-password').onclick=e=>{const show=password.type==='password';password.type=show?'text':'password';e.currentTarget.querySelector('span').textContent=show?'Hide':'Show';e.currentTarget.setAttribute('aria-label',show?'Hide password':'Show password')};document.querySelector('#login').onsubmit=async e=>{e.preventDefault();const button=e.currentTarget.querySelector('.login-submit');const d=Object.fromEntries(new FormData(e.currentTarget));if(mode==='register'&&d.password!==d.confirmPassword){notice('Passwords do not match.');return}button.disabled=true;button.textContent=mode==='signin'?'Signing in...':'Creating account...';notice('');try{if(mode==='signin'){const loginResult=await api({action:'login',password:d.password,operator:d.operator});operator=d.operator;sessionStorage.setItem('operator',operator);state={role:loginResult.role,events:[],day:new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())};try{await refresh()}catch{render()}}else{await api({action:'register',role:'staff',name:d.name,email:d.operator,password:d.password});mode='signin';sessionStorage.setItem('operator',d.operator);renderForm();notice('Account created. Sign in to continue.')}}catch(error){button.disabled=false;button.textContent=mode==='signin'?'Sign in':'Create account';notice(error.message)}}};renderForm()}const field=(n,l,t='text',required=true)=>`<label>${l}<input name="${n}" type="${t}" ${required?'required':''} ${t==='number'?'step="any" min="0"':''}></label>`;const table=(rows,keys)=>`<div class="scroll"><table><thead><tr>${keys.map(k=>`<th>${esc(k)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${keys.map(k=>`<td>${esc(r[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;const form=(type,fields)=>`<section><h2>New ${type} record</h2><form data-type="${type}"><div class="fields">${fields}</div><button>Save record</button></form></section>`;
function dashboardData(events,day){
  const dates=Array.from({length:7},(_,i)=>{
    const d=new Date(day+'T00:00:00');d.setDate(d.getDate()-6+i);return d.toISOString().slice(0,10);
  });
  const chart=dates.map(date=>{
    const dayEvents=events.filter(e=>e.date===date);
    return {date,label:new Date(date+'T00:00:00').toLocaleDateString('en-US',{weekday:'short'}),value:dayEvents.reduce((sum,e)=>sum+Number(e.total||0),0),count:dayEvents.length};
  });
  const types=['OP','IP','Pharmacy','Lab'];
  const counts=Object.fromEntries(types.map(type=>[type,events.filter(e=>e.type===type).length]));
  const todays=events.filter(e=>e.date===day);
  return {chart,counts,todays,revenue:todays.reduce((sum,e)=>sum+Number(e.total||0),0)};
}
function render(){const ev=state.events, today=ev.filter(e=>e.date===state.day),doctor=state.role==='doctor';app.innerHTML=`<header><img src="logo.png" alt="RxPx Hospitals"><span>${esc(operator)} · ${esc(state.role)} <button class="secondary" id="logout">Logout</button></span></header><main><nav>${['Home','OP','IP','Pharmacy','Lab','Billing','Reports',...(doctor?['Settings']:[])].map(p=>`<button class="${p===page?'':'secondary'}" data-page="${p}">${p}</button>`).join('')}</nav><div id="notice" role="status"></div><div id="content"></div></main>`;const c=document.querySelector('#content');if(page==='Home'){
  const dashboard=dashboardData(ev,state.day);
  const maxRevenue=Math.max(...dashboard.chart.map(d=>d.value),1);
  const opCount=today.filter(e=>e.type==='OP').length;
  const ipCount=today.filter(e=>e.type==='IP').length;
  const pharmacyCount=today.filter(e=>e.type==='Pharmacy').length;
  const labCount=today.filter(e=>e.type==='Lab').length;
  const totalDepartments=opCount+ipCount+pharmacyCount+labCount||1;
  const opPct=opCount/totalDepartments*100;
  const ipPct=ipCount/totalDepartments*100;
  const pharmacyPct=pharmacyCount/totalDepartments*100;
  const recent=[...ev].reverse().slice(0,5);
  c.innerHTML=`
    <div class="page-heading dashboard-heading">
      <div><p class="dashboard-eyebrow">Hospital overview</p><h1>Good day, ${esc((operator.split('@')[0]||'Team').replace(/\b\w/g,x=>x.toUpperCase()))}</h1><p>${esc(state.day)} · Live hospital records</p></div>
      <button class="dashboard-action" data-page="OP">+ New OP record</button>
    </div>
    <div class="dashboard-kpis">
      <article class="kpi-card kpi-op" data-page="OP"><div class="kpi-icon">OP</div><div><p>Outpatients</p><strong>${opCount}</strong><span>Today · ${dashboard.counts.OP} total</span></div></article>
      <article class="kpi-card kpi-ip" data-page="IP"><div class="kpi-icon">IP</div><div><p>Inpatients</p><strong>${ipCount}</strong><span>Today · ${dashboard.counts.IP} total</span></div></article>
      <article class="kpi-card kpi-pharmacy" data-page="Pharmacy"><div class="kpi-icon">Rx</div><div><p>Pharmacy sales</p><strong>${pharmacyCount}</strong><span>Today · ${dashboard.counts.Pharmacy} total</span></div></article>
      <article class="kpi-card kpi-lab" data-page="Lab"><div class="kpi-icon">Lab</div><div><p>Lab reports</p><strong>${labCount}</strong><span>Today · ${dashboard.counts.Lab} total</span></div></article>
    </div>
    <div class="dashboard-grid">
      <section class="revenue-panel">
        <div class="panel-heading"><div><p class="panel-kicker">Revenue</p><h2>${money(dashboard.revenue)}</h2></div><span class="live-badge"><i></i> Today</span></div>
        <div class="revenue-chart" aria-label="Revenue for the last seven days">
          ${dashboard.chart.map(d=>{
            const height=Math.round(d.value/maxRevenue*100);
            return `<div class="bar-column" title="${esc(d.date)}: ${money(d.value)}"><div class="bar-track"><div class="bar-fill" style="height:${height}%"></div></div><span>${esc(d.label)}</span></div>`;
          }).join('')}
        </div>
      </section>
      <section class="mix-panel">
        <div class="panel-heading"><div><p class="panel-kicker">Activity mix</p><h2>Today's workload</h2></div></div>
        <div class="mix-content">
          <div class="donut" style="--op:${opPct}%;--ip:${ipPct}%;--pharmacy:${pharmacyPct}%"><div><strong>${today.length}</strong><span>Records</span></div></div>
          <div class="mix-legend">
            <div><i class="dot-op"></i><span>OP</span><strong>${opCount}</strong></div>
            <div><i class="dot-ip"></i><span>IP</span><strong>${ipCount}</strong></div>
            <div><i class="dot-pharmacy"></i><span>Pharmacy</span><strong>${pharmacyCount}</strong></div>
            <div><i class="dot-lab"></i><span>Lab</span><strong>${labCount}</strong></div>
          </div>
        </div>
      </section>
    </div>
    <div class="dashboard-grid dashboard-bottom">
      <section class="activity-panel">
        <div class="panel-heading"><div><p class="panel-kicker">Operations</p><h2>Recent activity</h2></div><button class="text-button" data-page="Reports">View all</button></div>
        <div class="activity-list">${recent.length?recent.map(e=>`
          <div class="activity-row"><span class="activity-type ${esc(e.type.toLowerCase())}">${esc(e.type)}</span><div><strong>${esc(e.name||e.item||e.ref||e.type)}</strong><span>${esc(e.ref||'')} · ${esc(e.date||'')}</span></div><b>${money(e.total||0)}</b></div>`).join(''):'<div class="empty-state">No activity recorded yet</div>'}</div>
      </section>
      <section class="patient-search-panel">
        <div class="panel-heading"><div><p class="panel-kicker">Patient lookup</p><h2>Find a patient</h2></div></div>
        <input id="search" placeholder="Search name or UHID"><div id="results"><div class="search-empty">Enter a name or UHID to search records</div></div>
      </section>
    </div>`;
  document.querySelector('#search').oninput=e=>{
    const value=e.target.value.trim().toLowerCase();
    document.querySelector('#results').innerHTML=value?table(ev.filter(x=>x.type==='OP'&&JSON.stringify(x).toLowerCase().includes(value)),['uhid','name','ref','date']):'<div class="search-empty">Enter a name or UHID to search records</div>';
  };
}if(page==='Billing'){
  c.innerHTML=`<section class="billing-module"><iframe src="billing.html" title="RxPx Pharmacy and Lab Billing" class="billing-frame"></iframe></section>`;
}if(page==='OP')c.innerHTML=form('OP',field('uhid','Existing UHID (leave blank for new patient)','text',false)+field('name','Patient name')+field('age','Age','number')+field('gender','Gender')+field('phone','Mobile')+field('address','Address')+field('complaint','Reason / complaints')+field('allergies','Allergies','text',false))+billSection('OP records',ev.filter(e=>e.type==='OP'),['date','ref','uhid','name','phone','complaint','total']);if(page==='IP')c.innerHTML=form('IP',field('uhid','UHID')+field('op','Linked OP ID')+field('item','Approved admission service')+field('room','Room')+field('bed','Bed')+field('reason','Admission reason'))+billSection('Admissions',ev.filter(e=>e.type==='IP'),['date','ref','uhid','op','room','bed','total']);if(page==='Lab')c.innerHTML=form('Lab',field('uhid','UHID')+field('item','Approved test name')+field('result','Result / notes','text',false))+billSection('Laboratory records',ev.filter(e=>e.type==='Lab'),['date','ref','uhid','item','result','total']);if(page==='Pharmacy'){const stock={};for(const e of ev.filter(e=>e.type==='Purchase'))for(const i of e.items){const k=i.medicine+'|'+i.batch;stock[k]??={...i,quantity:0};stock[k].quantity+=Number(i.quantity)}for(const e of ev.filter(e=>e.type==='Pharmacy')){const k=e.item+'|'+e.batch;if(stock[k])stock[k].quantity-=Number(e.quantity)}c.innerHTML=`<section><h2>Upload supplier CSV</h2><p>Required headers: medicine,batch,quantity,cost,expiry (YYYY-MM-DD). Other columns are retained.</p><a href="sample.csv" download>Download sample CSV</a><form id="purchase"><div class="fields">${field('supplier','Supplier')}${field('invoice','Supplier invoice number')}<label>CSV file<input id="csv" type="file" accept=".csv" required></label></div><div id="preview"></div><button>Save purchase</button></form></section>`+section('Current stock',Object.values(stock),['medicine','batch','quantity','cost','expiry'])+form('Pharmacy',field('uhid','UHID')+field('item','Medicine name')+field('batch','Batch')+field('quantity','Quantity','number'))+billSection('Sales',ev.filter(e=>e.type==='Pharmacy'),['date','ref','uhid','item','quantity','total'])+section('Purchase history',ev.filter(e=>e.type==='Purchase'),['date','supplier','invoice','ref']);document.querySelector('#csv').onchange=async e=>{try{pending=parseCSV(await e.target.files[0].text());document.querySelector('#preview').innerHTML=table(pending,Object.keys(pending[0]||{}))}catch(e){pending=[];notice(e.message)}};document.querySelector('#purchase').onsubmit=e=>{e.preventDefault();save('Purchase',{...Object.fromEntries(new FormData(e.target)),items:pending},e.target)}}if(page==='Settings')c.innerHTML=form('Price',field('item','Service / medicine name (OP consultation for OP)')+field('amount','Approved price','number')+field('tax','Applicable GST %','number'))+section('Price history',ev.filter(e=>e.type==='Price'),['date','item','amount','tax','operator']);if(page==='Reports'){c.innerHTML=`<section><h2>Transaction history</h2><label>Date filter<input id="date" type="date"></label>${doctor?'<button id="export">Download Excel</button>':''}<div id="report"></div></section>`;const draw=()=>document.querySelector('#report').innerHTML=table(ev.filter(e=>!document.querySelector('#date').value||e.date===document.querySelector('#date').value),['date','type','ref','uhid','name','item','total','operator']);draw();document.querySelector('#date').onchange=draw;if(doctor)document.querySelector('#export').onclick=async()=>{const r=await fetch('/api/hms',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'export',date:document.querySelector('#date').value})});if(!r.ok)return notice('Export failed');const a=document.createElement('a');a.href=URL.createObjectURL(await r.blob());a.download='HMS_'+(document.querySelector('#date').value||'all')+'.xlsx';a.click();URL.revokeObjectURL(a.href)}}document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>{page=b.dataset.page;render()});document.querySelector('#logout').onclick=async()=>{await api({action:'logout'});login()};document.querySelectorAll('[data-bill]').forEach(b=>b.onclick=()=>{const record=state.events.find(e=>String(e.id)===b.dataset.bill);if(record){c.innerHTML=billDocument(record);document.querySelector('#bill-back').onclick=render;document.querySelector('#bill-print').onclick=()=>window.print()}});document.querySelectorAll('form[data-type]').forEach(f=>f.onsubmit=e=>{e.preventDefault();save(f.dataset.type,Object.fromEntries(new FormData(f)),f)})}function section(title,rows,keys){return `<section><h2>${title}</h2>${table(rows,keys)}</section>`}function billSection(title,rows,keys){return `<section class="bill-list"><h2>${title}</h2><div class="scroll"><table><thead><tr>${keys.map(k=>`<th>${esc(k)}</th>`).join('')}<th>Bill</th></tr></thead><tbody>${rows.map(r=>`<tr>${keys.map(k=>`<td>${esc(r[k])}</td>`).join('')}<td><button class="bill-row-button" data-bill="${esc(r.id)}" ${r.id?'':'disabled'}>Print bill</button></td></tr>`).join('')}</tbody></table></div></section>`}function billDocument(record){const patient=record.type==='OP'?record:state.events.find(e=>e.type==='OP'&&e.uhid===record.uhid)||{};const labels={OP:'OP PROCEDURES BILL',IP:'INPATIENT BILL',Lab:'INVESTIGATION BILL',Pharmacy:'PHARMACY BILL'};const quantity=Math.max(1,Number(record.quantity)||1);const subtotal=Number(record.amount??record.total??0);const total=Number(record.total??subtotal);const tax=Math.max(0,total-subtotal);const item=record.type==='OP'?'OP consultation':record.item||record.type;const displayDate=record.date?new Date(record.date+'T00:00:00').toLocaleDateString('en-IN'):'—';const printedAt=new Date().toLocaleString('en-IN',{timeZone:'Asia/Kolkata'});return `<div class="bill-actions"><button id="bill-back" class="secondary">Back to records</button><button id="bill-print">Print bill</button></div><article class="bill-document"><header class="bill-brand"><img src="logo.webp" alt="RxPx Hospitals"><div><h1>RxPx Hospitals</h1><p>Patient bill / itemized statement</p></div></header><h2 class="bill-title">${labels[record.type]||'PATIENT BILL'}</h2><div class="bill-meta"><div><span>Bill / reference no.</span><strong>${esc(record.ref||'—')}</strong></div><div><span>Bill date</span><strong>${esc(displayDate)}</strong></div><div><span>Patient name</span><strong>${esc(patient.name||record.name||'—')}</strong></div><div><span>UHID / MR no.</span><strong>${esc(record.uhid||patient.uhid||'—')}</strong></div><div><span>Age / gender</span><strong>${esc([patient.age,patient.gender].filter(Boolean).join(' / ')||'—')}</strong></div><div><span>Mobile</span><strong>${esc(patient.phone||'—')}</strong></div><div><span>Doctor</span><strong>${esc(record.doctor||patient.doctor||'—')}</strong></div><div><span>Department / type</span><strong>${esc(record.type)}</strong></div></div><table class="bill-items"><thead><tr><th>S.No.</th><th>Service / item</th><th>Rate</th><th>Qty</th><th>Amount</th></tr></thead><tbody><tr><td>1</td><td>${esc(item)}</td><td>${money(subtotal/quantity)}</td><td>${quantity}</td><td>${money(subtotal)}</td></tr></tbody></table><div class="bill-totals"><div><span>Subtotal</span><strong>${money(subtotal)}</strong></div><div><span>Tax / GST</span><strong>${money(tax)}</strong></div><div class="bill-total"><span>Total bill amount</span><strong>${money(total)}</strong></div><div><span>Collection status</span><strong>Not recorded in this system</strong></div></div><div class="insurance-box"><h3>Insurance / TPA details (if applicable)</h3><div><span>Insurer / TPA</span><i></i><span>Policy / member ID</span><i></i></div><div><span>Pre-authorization / claim reference</span><i></i></div><p>This is an itemized hospital bill only. It is not a cashless authorization, insurance claim submission, or guarantee of reimbursement. Coverage and reimbursement are decided by your insurer / TPA. Please submit this bill and any supporting records they request.</p></div><div class="bill-signatures"><div><span>Patient / attendant signature</span><i></i></div><div><span>Authorized signature / stamp</span><i></i></div></div><footer class="bill-footer">Printed ${esc(printedAt)} · Prepared by ${esc(record.operator||operator)} · Please retain this bill for your records.</footer></article>`}async function save(type,data,f){const btn=f.querySelector('button');btn.disabled=true;try{f.dataset.requestId??=crypto.randomUUID();const result=await api({action:'save',type,data,operator,requestId:f.dataset.requestId});pending=[];await refresh();notice('Saved successfully. '+(result.ref||''))}catch(e){notice(e.message);btn.disabled=false}}function parseCSV(text){let rows=[],row=[],v='',q=false;for(let i=0;i<text.length;i++){let c=text[i];if(c==='"'){if(q&&text[i+1]==='"'){v+='"';i++}else q=!q}else if(!q&&c===','){row.push(v);v=''}else if(!q&&c==='\n'){row.push(v.replace(/\r$/,''));rows.push(row);row=[];v=''}else v+=c}if(q)throw Error('Unclosed CSV quote');if(v||row.length){row.push(v.replace(/\r$/,''));rows.push(row)}const headers=rows.shift().map(s=>s.replace(/^\uFEFF/,'').trim().toLowerCase());if(!['medicine','batch','quantity','cost','expiry'].every(k=>headers.includes(k)))throw Error('Missing required CSV headers');return rows.filter(r=>r.some(Boolean)).map(r=>{if(r.length!==headers.length)throw Error('Invalid CSV row length');return Object.fromEntries(headers.map((h,i)=>[h,r[i].trim()]))})}refresh().catch(login);
