const G=Gatehouse,$=s=>document.querySelector(s);
let cos=JSON.parse(localStorage.getItem('gh.cos')||'[]'),cur=null,tab='plan',lastVerify=null,warn={};
const save=()=>localStorage.setItem('gh.cos',JSON.stringify(cos));
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const $$=n=>'$'+n;
function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('on');clearTimeout(t._);t._=setTimeout(()=>t.classList.remove('on'),2600)}
function pick(){const id=location.hash.slice(1);cur=cos.find(c=>c.id===id)||cos[cos.length-1]||null;if(cur)history.replaceState(null,'','#'+cur.id)}
function sw(){const s=$('#sw');s.innerHTML=cos.map(c=>`<option value="${c.id}" ${cur&&c.id===cur.id?'selected':''}>${esc(c.plan.brief.name)}</option>`).join('');s.onchange=()=>{location.hash=s.value;pick();render()}}
const stat={ready:['Ready',''],pending:['Needs approval','gate'],approved:['Approved','warn'],released:['Released','ok'],rejected:['Rejected','']};
function taskHTML(t,q){const r=G.RISK[t.risk];const art=cur.artifacts[t.id];
 return `<div class="task ${r.gate?'gated':''} ${t.status}" data-id="${t.id}"><div class="h"><div><div class="t"><span class="num" style="color:var(--mute)">${t.id}</span> ${esc(t.title)}</div><div class="s">${esc(t.detail)}</div></div><div style="display:flex;gap:6px;flex-wrap:wrap"><span class="pill ${r.gate?'gate':''}">${r.label}</span>${t.cost?`<span class="pill num">${$$(t.cost)}</span>`:''}<span class="pill ${stat[t.status][1]}">${stat[t.status][0]}</span></div></div>
 ${art&&!q?`<details class="art"><summary>${t.risk==='draft'?'Open draft':'Open release packet'}</summary><pre class="art">${esc(art)}</pre></details>`:''}
 ${q?actions(t):''}${t.note&&!q?`<div class="s">Note: ${esc(t.note)}</div>`:''}</div>`}
function actions(t){
 if(t.status==='pending'){const c=G.canApprove(cur,t);return `<div class="actions"><label class="s">Cost cap $<input class="cost" type="number" min="0" value="${t.cost}" data-a="cost" aria-label="Cost cap"></label><input data-a="note" placeholder="Optional note for the log" aria-label="Note"><button class="btn sm ok" data-a="approve" ${c.ok?'':'aria-disabled="true"'}>Approve</button><button class="btn sm bad" data-a="reject">Reject</button></div>${c.ok?'':`<div class="why">${esc(c.why)}</div>`}${warn[t.id]&&warn[t.id]!==c.why?`<div class="why">${esc(warn[t.id])}</div>`:''}`}
 if(t.status==='approved')return `<div class="actions"><label class="s">Actual cost $<input class="cost" type="number" min="0" value="${t.reserved}" data-a="actual" aria-label="Actual cost"></label><button class="btn sm" data-a="release">Mark released</button><button class="btn sm bad" data-a="reject">Pull back</button></div><div class="s" style="margin-top:6px">Carry out the packet, then record what it cost. Reserved ${$$(t.reserved)}.</div>${warn[t.id]?`<div class="why">${esc(warn[t.id])}</div>`:''}`;
 return ''}
function plan(){const days={};cur.plan.tasks.forEach(t=>(days[t.day]=days[t.day]||[]).push(t));
 return Object.keys(days).map(d=>`<div class="day"><div class="d">DAY ${d}</div><div>${days[d].map(t=>taskHTML(t,false)).join('')}</div></div>`).join('')}
function approvals(){const p=cur.plan.tasks.filter(t=>t.status==='pending'||t.status==='approved');
 if(!p.length)return '<div class="empty">The queue is clear. Nothing is waiting on you.</div>';
 const pend=p.filter(t=>t.status==='pending'),ap=p.filter(t=>t.status==='approved');
 return `<div class="queue">${pend.length?`<h3 style="font-family:var(--serif);margin:0 0 10px">Waiting for your decision (${pend.length})</h3>${pend.map(t=>taskHTML(t,true)).join('')}`:''}${ap.length?`<h3 style="font-family:var(--serif);margin:20px 0 10px">Approved, not yet released (${ap.length})</h3>${ap.map(t=>taskHTML(t,true)).join('')}`:''}</div>`}
function budget(){const l=G.ledger(cur),cap=l.cap||0,pc=v=>cap?Math.min(100,v/cap*100):0;
 const rows=cur.plan.tasks.filter(t=>t.cost>0);
 return `<div class="stats"><div class="stat"><b>${$$(l.cap)}</b><span>Cap</span></div><div class="stat"><b>${$$(l.spent)}</b><span>Spent</span></div><div class="stat"><b>${$$(l.reserved)}</b><span>Reserved</span></div><div class="stat"><b>${$$(l.remaining)}</b><span>Remaining</span></div></div>
 <div class="meter" role="img" aria-label="Budget used"><i class="m-spent" style="width:${pc(l.spent)}%"></i><i class="m-res" style="width:${pc(l.reserved)}%"></i></div>
 <div class="actions" style="margin:16px 0 22px"><label class="s">Set cap $<input class="cost" id="cap" type="number" min="0" value="${l.cap}"></label><button class="btn sm" id="setcap">Update cap</button><span class="s">Every change is logged. A cap below committed money is refused.</span></div>
 <div class="tbl-wrap"><table><tr><th>Item</th><th>Lane</th><th>Status</th><th>Est.</th><th>Reserved</th><th>Spent</th></tr>${rows.map(t=>`<tr><td>${t.id} ${esc(t.title)}</td><td>${t.lane}</td><td>${stat[t.status][0]}</td><td class="num">${$$(t.cost)}</td><td class="num">${$$(t.reserved||0)}</td><td class="num">${$$(t.spent||0)}</td></tr>`).join('')}</table></div>
 <p class="s" style="color:var(--mute);font-size:13px">Plan total if everything is approved: ${$$(cur.plan.estSpend)}. ${cur.plan.estSpend>l.cap?'That is above the cap, so some items will stay blocked until you raise it.':'Fits inside the cap.'}</p>`}
function audit(){const v=lastVerify;
 return `<div class="actions" style="margin:0 0 14px"><button class="btn sm" id="verify">Verify chain</button><button class="btn sm ghost" id="json">Export JSON</button><button class="btn sm ghost" id="csv">Export CSV</button>${v?`<span class="pill ${v.ok?'ok':'gate'}">${v.ok?'Chain intact, '+v.length+' entries':'Broken at entry '+v.brokenAt}</span>`:''}</div>
 <div class="tbl-wrap"><table><tr><th>#</th><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Detail</th><th>Hash</th></tr>${cur.log.slice().reverse().map(e=>`<tr><td class="num">${e.seq}</td><td class="num">${e.ts.slice(11,19)}</td><td>${e.actor}</td><td>${e.action}</td><td>${e.target}</td><td>${esc(e.detail)}</td><td class="h">${e.hash.slice(0,12)}</td></tr>`).join('')}</table></div>`}
function render(){const root=$('#root');
 if(!cur){root.innerHTML='<div class="empty" style="margin-top:40px">No company yet. <a href="./">Describe one in a sentence.</a></div>';return}
 sw();const b=cur.plan.brief,l=G.ledger(cur),pend=cur.plan.tasks.filter(t=>t.status==='pending').length,done=cur.plan.tasks.filter(t=>t.status==='released'||t.status==='ready').length;
 root.innerHTML=`<div class="app"><aside class="side"><div class="panel"><h4>Brief</h4><div class="brief">${esc(b.raw)}</div></div>
 <div class="panel"><h4>Read as</h4><div class="kv"><span>Name</span><span>${esc(b.name)}</span></div><div class="kv"><span>Type</span><span>${b.label}</span></div><div class="kv"><span>For</span><span>${esc(b.audience)}</span></div><div class="kv"><span>Price</span><span>${esc(cur.plan.price)}</span></div><div class="kv"><span>Built in</span><span class="num">${cur.plan.ms} ms</span></div></div>
 <div class="panel"><h4>Position</h4><div style="font-size:14px">${esc(cur.plan.positioning)}</div><div style="font-size:14px;margin-top:8px;color:var(--mute)">${esc(cur.plan.firstMove)}</div></div></aside>
 <main><div class="tabs" role="tablist">${[['plan','Plan'],['approvals','Approvals'],['budget','Budget'],['audit','Audit log']].map(([k,n])=>`<button class="tab" role="tab" aria-selected="${tab===k}" data-tab="${k}">${n}${k==='approvals'&&pend?`<span class="badge">${pend}</span>`:''}</button>`).join('')}</div>
 <div id="pane">${tab==='plan'?plan():tab==='approvals'?approvals():tab==='budget'?budget():audit()}</div></main></div>`;
 root.querySelectorAll('.tab').forEach(t=>t.onclick=()=>{tab=t.dataset.tab;render()});
 const q=(el,s)=>el.closest('.task').querySelector(s);
 root.querySelectorAll('[data-a]').forEach(el=>{if(el.tagName!=='BUTTON')return;el.onclick=async()=>{const id=el.closest('.task').dataset.id,a=el.dataset.a;let r;
  if(a==='approve'){const c=q(el,'[data-a=cost]');if(c&&Number(c.value)!==G.canApprove&&true){const t=cur.plan.tasks.find(x=>x.id===id);if(Number(c.value)!==t.cost)await G.edit(cur,id,'cost',c.value)}
   r=await G.approve(cur,id,q(el,'[data-a=note]').value);if(!r.ok)warn[id]=r.why;else{delete warn[id];toast('Approved. Nothing has run yet.')}}
  if(a==='reject'){r=await G.reject(cur,id,(q(el,'[data-a=note]')||{}).value);toast('Rejected and logged.')}
  if(a==='release'){r=await G.release(cur,id,q(el,'[data-a=actual]').value);if(!r.ok)warn[id]=r.why;else{delete warn[id];toast('Release recorded.')}}
  save();render()}});
 const sc=$('#setcap');if(sc)sc.onclick=async()=>{const r=await G.setCap(cur,Math.max(0,Number($('#cap').value)||0));toast(r.ok?'Cap updated and logged.':r.why);save();render()};
 const vb=$('#verify');if(vb)vb.onclick=async()=>{lastVerify=await G.verifyLog(cur.log);render()};
 const dl=(n,txt,m)=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([txt],{type:m}));a.download=n;a.click()};
 const jb=$('#json');if(jb)jb.onclick=()=>dl(b.name+'-audit.json',JSON.stringify(cur.log,null,2),'application/json');
 const cb=$('#csv');if(cb)cb.onclick=()=>dl(b.name+'-audit.csv','seq,ts,actor,action,target,detail,hash\n'+cur.log.map(e=>[e.seq,e.ts,e.actor,e.action,e.target,'"'+e.detail.replace(/"/g,'""')+'"',e.hash].join(',')).join('\n'),'text/csv')}
addEventListener('hashchange',()=>{pick();render()});pick();render();
