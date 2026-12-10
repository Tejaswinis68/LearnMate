/* LearnMate front end: draws the pages and talks to the Flask API with fetch.
   No scoring or prediction happens here; the server and the ML model do that. */
"use strict";
const LABEL={concept:'Concept',output:'Predict the output',error:'Identify the error',analysis:'Code analysis',scenario:'Scenario'};
const I={
 c:'<svg viewBox="0 0 24 24"><path d="M8 6 3 12l5 6M16 6l5 6-5 6M13.5 4l-3 16"/></svg>',
 java:'<svg viewBox="0 0 24 24"><path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9zM16 10h2a2 2 0 0 1 0 4h-2M7 3c0 1.5 1 1.5 1 3M11 3c0 1.5 1 1.5 1 3"/></svg>',
 web:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/></svg>',
 dsa:'<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="2.2"/><circle cx="6" cy="18" r="2.2"/><circle cx="18" cy="18" r="2.2"/><path d="m11 7-4 9M13 7l4 9"/></svg>',
 target:'<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/></svg>',
 search:'<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4M11 8v6M8 11h6"/></svg>',
 plan:'<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="17" rx="3"/><path d="M8 3v3M16 3v3M8 11h8M8 15h5"/></svg>',
 book:'<svg viewBox="0 0 24 24"><path d="M4 5c3-1.5 5-1 8 1 3-2 5-2.500 8-1v13c-3-1.500-5-1-8 1-3-2-5-2.500-8-1z M12 6v13"/></svg>',
 chart:'<svg viewBox="0 0 24 24"><path d="M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6"/></svg>',
 trend:'<svg viewBox="0 0 24 24"><path d="m3 17 6-6 4 4 8-8M15 7h6v6"/></svg>'
};

/* ============ Helpers and API ============ */
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const mem={};
const store={get(k){try{return localStorage.getItem(k)}catch(e){return mem[k]||null}},set(k,v){mem[k]=v;try{localStorage.setItem(k,v)}catch(e){}}};
const band=p=>p<60?'weak':p<80?'avg':'strong';                 // colour of an overall SCORE
const cls=level=>({Weak:'weak',Average:'avg',Strong:'strong'}[level]); // colour of an ML prediction
const BL={weak:'Weak: needs improvement',avg:'Average: practice recommended',strong:'Strong'};
const VAR={weak:'--bad',avg:'--warn',strong:'--good'};
const BC=b=>getComputedStyle(document.documentElement).getPropertyValue(VAR[b]).trim();
const fmt=d=>new Date(d).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'});
const pct=v=>Math.round(v*100)+'%';
const signed=v=>v===null||v===undefined?'<span class="muted">First attempt</span>':v===0?'<span class="muted">No change</span>':v>0?`<span class="up">+${Math.round(v)}%</span>`:`<span class="dn">${Math.round(v)}%</span>`;
const levelPill=t=>`<span class="pill ${cls(t.level)}" title="Model confidence ${pct(t.confidence)}">${t.level}</span>`;
function toast(msg,kind){const t=document.createElement('div');t.className='toast '+(kind||'ok');t.textContent=msg;$('#toast').appendChild(t);setTimeout(()=>t.remove(),3800)}

/* Every request to the Flask backend goes through this function. */
async function api(path,method='GET',body){
 const headers={},token=store.get('lm_token');
 if(token)headers.Authorization='Bearer '+token;
 if(body!==undefined)headers['Content-Type']='application/json';
 let res;
 try{res=await fetch('/api'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)})}
 catch(e){throw new Error('Cannot reach the server. Is python backend/app.py running?')}
 const data=await res.json().catch(()=>({}));
 if(!res.ok){
  const err=new Error(data.error||'Request failed ('+res.status+').');err.status=res.status;err.fields=data.fields||{};
  if(res.status===401&&S.user){clearSession();go('login')}
  throw err;
 }
 return data;
}

/* ============ State ============ */
const S={user:null,data:null,view:'home',menu:false,quiz:null,result:null,planDom:'c',chartDom:null,modal:null,authMsg:null,model:null,busy:false};
const VIEWS=['home','login','register','dashboard','domains','assess','results','plans','progress','model'];
const APP_VIEWS=['dashboard','domains','assess','results','plans','progress','model'];
let charts=[],DL=[],DOM={},DEPTS=[];
const attemptsOf=d=>S.data.assessments.filter(a=>!d||a.domain===d);
const topicsOf=d=>S.data.topics.filter(t=>!d||t.domain===d);
const loadData=async()=>{S.data=await api('/progress');S.user=S.data.student};
function clearSession(){store.set('lm_token','');S.user=S.data=S.quiz=S.result=null;S.modal=null;S.busy=false}

/* ============ Auth ============ */
async function openSession(res,message){store.set('lm_token',res.token);await loadData();S.quiz=S.result=null;toast(message);go('dashboard')}
const FIELDS={name:'r-name',email:'r-email',password:'r-pw',department:'r-dept'};
async function doRegister(){
 const v=id=>$('#'+id).value,name=v('r-name').trim(),email=v('r-email').trim(),password=v('r-pw'),department=v('r-dept');
 if(v('r-pw2')!==password){showErrors({'r-pw2':'The passwords do not match.'});return}
 showErrors({});
 try{const res=await api('/auth/register','POST',{name,email,password,department});await openSession(res,'Account created. Welcome to LearnMate, '+name.split(' ')[0]+'!')}
 catch(e){const f={};for(const k in e.fields||{})f[FIELDS[k]]=e.fields[k];if(Object.keys(f).length)showErrors(f);else toast(e.message,'err')}
}
async function doLogin(){
 const email=$('#l-email').value.trim(),password=$('#l-pw').value,e={};
 if(!email)e['l-email']='Enter your email address.';
 if(!password)e['l-pw']='Enter your password.';
 showErrors(e);if(Object.keys(e).length)return;
 try{const res=await api('/auth/login','POST',{email,password});await openSession(res,'Welcome back, '+res.student.name.split(' ')[0]+'.')}
 catch(err){S.authMsg=err.message;render()}
}
async function demoLogin(){await openSession(await api('/auth/demo','POST',{}),'Signed in as the demo student.')}
async function logout(){try{await api('/auth/logout','POST',{})}catch(e){}clearSession();toast('You have been logged out.');go('home')}
function showErrors(e){document.querySelectorAll('.err[data-for]').forEach(p=>{const m=e[p.dataset.for];p.textContent=m||'';const i=$('#'+p.dataset.for);if(i)i.classList.toggle('bad',!!m)});const first=Object.keys(e)[0];if(first)$('#'+first).focus()}

/* ============ Assessment ============ */
async function startQuiz(domain,retest){
 const q=await api('/assessments/start','POST',{domain,retest:!!retest});
 S.quiz={id:q.quiz_id,dom:q.domain,retest:q.retest,items:q.questions,i:0,sel:q.questions.map(()=>null)};
 S.modal=null;go('assess');
}
async function submitQuiz(){
 const z=S.quiz;
 const result=await api('/assessments/submit','POST',{quiz_id:z.id,answers:z.sel});
 await loadData();S.result=result;S.quiz=null;S.modal=null;go('results');
}

/* ============ Views ============ */
const logo=(sub)=>`<span class="logo"><svg viewBox="0 0 40 40" aria-hidden="true"><defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2F5BFF"/><stop offset="1" stop-color="#7B3FF2"/></linearGradient></defs><rect width="40" height="40" rx="11" fill="url(#lg)"/><path d="M8 25.500c3.500-1.800 7-1.800 12 .6 5-2.400 8.500-2.400 12-.6V16c-3.500-1.800-7-1.800-12 .6-5-2.400-8.500-2.400-12-.6z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="M20 16.600V26" stroke="#fff" stroke-width="2"/><path d="m26 12 3.500-3.500L33 12M29.500 8.500V14" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="11" cy="11" r="2" fill="#fff"/></svg><span>LearnMate${sub?'<small>BY TEAM COGNIFY</small>':''}</span></span>`;

function viewHome(){
 const feats=[['target','Smart Assessments','Short, ten-question checks mixing concepts, output prediction, bug spotting, code reading and scenarios.'],['search','Weak Topic Detection','A trained Decision Tree classifies every topic as Weak, Average or Strong.'],['plan','Personalized Study Plans','A prioritised plan with reasons, practice tasks and a 7-day schedule built from your results.'],['book','Curated Learning Resources','Videos, official docs and practice searches matched to each weak topic.'],['chart','Performance Analytics','Topic-wise charts, strengths and weaknesses, and trends across attempts.'],['trend','Continuous Progress Tracking','Retest, compare with your last attempt and watch weak topics turn strong.']];
 const steps=['Choose Your Programming Domain','Take a Short Assessment','Discover Your Weak Topics','Follow Your Personalized Study Plan and Retest'];
 const sub=['C, Java, Web Development or Data Structures and Algorithms.','Ten multiple-choice questions, one at a time, scored automatically.','See topic-wise scores and which areas need attention first.','Work through resources and tasks, then retest to prove the improvement.'];
 const nav=(id,l)=>`<button data-act="scroll" data-to="${id}">${l}</button>`;
 return `<header class="nav"><div class="wrap"><button class="logo" data-act="scroll" data-to="home" aria-label="LearnMate home">${logo(true)}</button>
 <button class="burger" data-act="menu" aria-label="Open menu" aria-expanded="${S.menu}">☰</button>
 <nav class="links ${S.menu?'open':''}" aria-label="Main">${nav('home','Home')}${nav('features','Features')}${nav('how','How It Works')}${nav('about','About Us')}<button data-act="go" data-v="login">Login</button><button class="btn btn-primary btn-sm" data-act="go" data-v="register">Sign Up</button></nav></div></header>
 <main><section class="hero" id="home"><div class="wrap"><div>
 <span class="pill info">Built for Computer Science and Engineering students</span>
 <h1 style="margin-top:16px">Your Learning Journey, <span class="grad">Personalized.</span></h1>
 <p class="sub">Discover your programming strengths, identify knowledge gaps, and follow a personalized learning path designed just for you.</p>
 <div class="cta"><button class="btn btn-primary" data-act="go" data-v="register">Get Started</button><button class="btn btn-ghost" data-act="scroll" data-to="features">Explore Features</button></div>
 <div class="facts"><div><b>${DL.length}</b>programming domains</div><div><b>${DL.reduce((s,d)=>s+d.topics.length,0)}</b>topics tracked</div><div><b>${DL.reduce((s,d)=>s+d.question_count,0)}</b>practice questions</div></div></div>
 <div class="mock" aria-label="Dashboard preview"><div class="bar"><i></i><i></i><i></i></div>
 <div class="tiles"><div class="tile"><b>50%</b><span>Latest score</span></div><div class="tile"><b>2</b><span>Weak topics</span></div><div class="tile"><b>+20%</b><span>vs last try</span></div></div>
 <div style="margin-top:14px;font:700 14px var(--display)">C Programming: topic performance</div>
 ${[['Variables',100,'good'],['Loops',100,'good'],['Functions',50,'warn'],['Arrays',0,'bad'],['Pointers',0,'bad']].map(r=>`<div class="mrow"><span>${r[0]}</span><div class="track"><i style="width:${Math.max(r[1],4)}%;background:var(--${r[2]})"></i></div><span>${r[1]}%</span></div>`).join('')}
 <div class="flag">Priority: Pointers, Arrays</div><p class="tag">Sample data for illustration</p></div></div></section>
 <section class="sec" id="how"><div class="wrap"><h2>How It Works</h2><p class="lead">From first question to measurable improvement in four steps.</p><div class="steps">${steps.map((s,i)=>`<div class="card step"><div class="n">${i+1}</div><h3>${s}</h3><p>${sub[i]}</p></div>`).join('')}</div></div></section>
 <section class="sec" id="features" style="padding-top:24px"><div class="wrap"><h2>Everything you need to close the gaps</h2><p class="lead">LearnMate turns a short quiz into a plan you can act on this week.</p><div class="feats">${feats.map(f=>`<div class="card feat"><div class="ic">${I[f[0]]}</div><h3>${f[1]}</h3><p>${f[2]}</p></div>`).join('')}</div></div></section>
 <section class="sec" id="about"><div class="wrap about"><div><span class="pill info">About COGNIFY</span><h2 style="margin-top:12px">Learning that starts with what you don't know yet</h2>
 <p>LearnMate is the project of Team COGNIFY. Students often study everything equally and still miss the topics that cost them marks. We built a platform that assesses programming knowledge, pinpoints weak topics, generates a personalized study plan, recommends resources and tracks improvement through retests.</p>
 <p>It is focused on Computer Science and Engineering students, so every question and every plan sits inside programming and computing.</p></div>
 <div class="band"><h2>Discover Your Weakness. Strengthen Your Knowledge.</h2><p>Try the prototype with the demo account in one click.</p><button class="btn" data-act="demo">Try the demo</button></div></div></section></main>
 <footer class="ft"><div class="wrap"><span>© 2026 Team COGNIFY. LearnMate prototype.</span><span>Discover Your Weakness. Strengthen Your Knowledge.</span></div></footer>`;
}

function viewAuth(mode){
 const reg=mode==='register';
 const pw=(id,label,ph)=>`<div class="field"><label for="${id}">${label}</label><div class="pwrap"><input class="inp" id="${id}" type="password" autocomplete="${reg?'new-password':'current-password'}" placeholder="${ph}"><button type="button" data-act="pw" data-for="${id}" aria-label="Show or hide ${label}">Show</button></div><p class="err" data-for="${id}" role="alert"></p></div>`;
 const txt=(id,label,type,ph,ac)=>`<div class="field"><label for="${id}">${label}</label><input class="inp" id="${id}" type="${type}" placeholder="${ph}" autocomplete="${ac}"><p class="err" data-for="${id}" role="alert"></p></div>`;
 return `<div class="authw"><aside class="authside"><button class="logo" data-act="go" data-v="home" style="color:#fff">${logo(true)}</button><div><h2>Discover Your Weakness. Strengthen Your Knowledge.</h2><p>Take a ten-question assessment, see which topics need work, and get a plan that starts with your weakest areas.</p><ul><li>C, Java, Web Development and DSA</li><li>Topic-wise scores and charts</li><li>Study plans with resources and retests</li></ul></div><small style="opacity:.75">Team COGNIFY</small></aside>
 <main class="authmain"><div class="authbox"><h1>${reg?'Create your account':'Welcome back'}</h1><p class="muted">${reg?'Start your personalized learning path in under a minute.':'Log in to continue your learning journey.'}</p>
 ${S.authMsg?`<div class="alert err" role="alert">${esc(S.authMsg)}</div>`:''}
 <form data-form="${mode}" novalidate>
 ${reg?txt('r-name','Full Name','text','e.g. Ananya Sharma','name')+txt('r-email','Email Address','email','you@college.edu','email')+pw('r-pw','Password','At least 8 characters')+pw('r-pw2','Confirm Password','Repeat your password')+`<div class="field"><label for="r-dept">Course / Department</label><select class="inp" id="r-dept"><option value="">Select your course</option>${DEPTS.map(o=>`<option>${o}</option>`).join('')}</select><p class="err" data-for="r-dept" role="alert"></p></div>`
  :txt('l-email','Email Address','email','you@college.edu','email')+pw('l-pw','Password','Your password')}
 <button class="btn btn-primary" style="width:100%;margin-top:22px" type="submit">${reg?'Create Account':'Log In'}</button></form>
 <div class="or">or</div><button class="btn btn-ghost" style="width:100%" data-act="demo">Use demo login</button>
 ${reg?'':'<div class="hint">Demo account: demo@learnmate.app with password Demo@123. It comes with sample C and Java results.</div>'}
 <p style="margin-top:18px;text-align:center" class="muted">${reg?'Already registered?':'New to LearnMate?'} <a href="#${reg?'login':'register'}" data-act="go" data-v="${reg?'login':'register'}">${reg?'Log in':'Create an account'}</a> · <a href="#home" data-act="go" data-v="home">Back to home</a></p></div></main></div>`;
}

function shell(inner){
 const tabs=[['dashboard','Dashboard'],['domains','Domains'],['plans','Study Plans'],['progress','Progress'],['model','ML Model']];
 const cur=S.view==='assess'?'domains':S.view==='results'?'plans':S.view;
 return `<header class="top"><div class="wrap"><button class="logo" data-act="go" data-v="dashboard" aria-label="LearnMate dashboard">${logo()}</button>
 <nav class="tabs" aria-label="App">${tabs.map(t=>`<button class="${cur===t[0]?'on':''}" data-act="go" data-v="${t[0]}" ${cur===t[0]?'aria-current="page"':''}>${t[1]}</button>`).join('')}</nav>
 <div class="me"><div class="av" aria-hidden="true">${esc(S.user.name.trim()[0].toUpperCase())}</div><span class="nm">${esc(S.user.name)}</span><button class="btn btn-ghost btn-sm" data-act="logout">Log out</button></div></div></header>
 <main class="page"><div class="wrap">${inner}</div></main>${S.modal?modalHtml():''}`;
}

const domCard=d=>{const n=topicsOf(d.id).length;return `<article class="card dcard"><div class="dico">${I[d.id]}</div><h3>${d.name}</h3><p>${d.desc}</p><div class="meta"><span>${d.topics.length} topics</span><span>${n} of ${d.topics.length} assessed</span></div><details><summary>View topics</summary><ul class="tl">${d.topics.map(t=>`<li>${t}</li>`).join('')}</ul></details><button class="btn btn-primary" data-act="start" data-dom="${d.id}">Start Assessment</button></article>`};

const predictionTable=rows=>`<div class="tw"><table class="tb"><thead><tr><th>Topic</th><th>Domain</th><th>Accuracy</th><th>ML prediction</th><th>Confidence</th><th>Difficulty</th></tr></thead><tbody>${rows.map(t=>`<tr><td>${esc(t.topic)}</td><td>${DOM[t.domain].name}</td><td>${Math.round(t.accuracy)}%</td><td>${levelPill(t)}</td><td>${pct(t.confidence)}</td><td>${pct(t.difficulty)}</td></tr>`).join('')}</tbody></table></div>`;

const recommendationList=()=>{const all=Object.values(S.data.plans).flat().sort((a,b)=>(a.level!=='Weak')-(b.level!=='Weak')||a.priority-b.priority).slice(0,4);
 return all.length?all.map(p=>`<div class="rev"><h4>${esc(p.topic)} <span class="pill ${cls(p.level)}">${p.level}</span></h4><p class="muted" style="font-size:14px">${DOM[p.domain].name} · About ${p.hours} hour${p.hours>1?'s':''} · ${esc(p.tip)}</p><button class="btn btn-ghost btn-sm" style="margin-top:8px" data-act="plan" data-dom="${p.domain}">Open study plan</button></div>`).join(''):'<div class="empty">Recommendations appear after an assessment finds topics to improve.</div>'};

function viewDashboard(){
 const at=S.data.assessments,all=S.data.topics,count=l=>all.filter(x=>x.level===l).length;
 const weak=all.filter(x=>x.level==='Weak');   // already sorted hardest first by the server
 const last=at[at.length-1];
 const doms=DL.filter(d=>topicsOf(d.id).length);
 if(!doms.some(d=>d.id===S.chartDom))S.chartDom=last?last.domain:null;
 const nextHtml=!at.length?`<div><h3>Take your first assessment</h3><p>Pick a domain below. It takes about ten minutes and unlocks your study plan.</p></div><button class="btn" data-act="go" data-v="domains">Choose a domain</button>`
  :weak.length?`<div><h3>Next focus: ${esc(weak[0].topic)}</h3><p>${DOM[weak[0].domain].name}, predicted Weak with ${pct(weak[0].difficulty)} difficulty. Your plan lists resources and practice tasks for it.</p></div><button class="btn" data-act="plan" data-dom="${weak[0].domain}">Open study plan</button>`
  :`<div><h3>No weak topics right now</h3><p>Take another assessment to cover more topics and keep your edge.</p></div><button class="btn" data-act="go" data-v="domains">Start an assessment</button>`;
 const names=l=>all.filter(x=>x.level===l).map(x=>`<span class="pill ${cls(l)}">${esc(x.topic)}</span>`).join('')||'<span class="muted">None yet</span>';
 const recent=at.slice(-5).reverse();
 return `<div class="ph"><div><h1>Hi ${esc(S.user.name.split(' ')[0])}, here is where you stand</h1><p>${esc(S.user.department)} · ${last?'Last assessment '+fmt(last.taken_at):'No assessments yet'}</p></div></div>
 <div class="next">${nextHtml}</div>
 <div class="card" style="margin-bottom:18px;display:flex;gap:16px;align-items:center;flex-wrap:wrap"><div class="av" aria-hidden="true">${esc(S.user.name.trim()[0].toUpperCase())}</div><div><h3 style="margin:0">${esc(S.user.name)}</h3><p class="muted">${esc(S.user.email)} · ${esc(S.user.department)} · Joined ${fmt(S.user.created_at)}</p></div></div>
 <div class="stats"><div class="card stat"><span>Assessments completed</span><b>${at.length}</b></div><div class="card stat"><span>Latest score</span><b>${last?last.score+'%':'–'}</b></div><div class="card stat"><span>Average score</span><b>${at.length?Math.round(at.reduce((s,a)=>s+a.score,0)/at.length)+'%':'–'}</b></div><div class="card stat"><span>Weak topics</span><b>${at.length?count('Weak'):'–'}</b></div></div>
 <div class="g2"><div class="card"><h3>Score trend by domain</h3>${at.length?'<div class="cv"><canvas id="ch-trend" aria-label="Line chart of assessment scores by attempt"></canvas></div>':'<div class="empty">Your score trend appears after your first assessment.</div>'}</div>
 <div class="card"><h3>Topic strength</h3>${all.length?'<div class="cv"><canvas id="ch-dn" aria-label="Doughnut chart of weak, average and strong topics"></canvas></div>':'<div class="empty">Topic strength appears after your first assessment.</div>'}</div></div>
 ${all.length?`<div class="g2e" style="margin-bottom:18px"><div class="card"><h3>Topic-wise performance</h3><div class="dtabs">${doms.map(d=>`<button class="${d.id===S.chartDom?'on':''}" data-act="chartdom" data-dom="${d.id}">${d.name}</button>`).join('')}</div><div class="cv" style="height:300px"><canvas id="ch-dash" aria-label="Bar chart of topic accuracy"></canvas></div></div>
 <div class="card"><h3>Study recommendations</h3>${recommendationList()}</div></div>
 <div class="card" style="margin-bottom:18px"><h3>Weak, average and strong topics</h3>${['Weak','Average','Strong'].map(l=>`<p style="margin:10px 0 6px;font-weight:700">${l}</p><div class="tchips">${names(l)}</div>`).join('')}</div>
 <div class="card" style="margin-bottom:18px"><h3>ML predictions</h3><p class="muted" style="margin-bottom:10px">From the trained Decision Tree, using your latest result on each topic.</p>${predictionTable(all)}</div>`:''}
 <div class="card" style="margin-bottom:18px"><h3>Previous assessments</h3>${recent.length?`<div class="tw"><table class="tb"><thead><tr><th>Date</th><th>Domain</th><th>Score</th><th>Result</th><th></th></tr></thead><tbody>${recent.map(a=>`<tr><td>${fmt(a.taken_at)}</td><td>${DOM[a.domain].name}${a.is_retest?' <span class="pill info">Retest</span>':''}</td><td>${a.correct}/${a.total} (${a.score}%)</td><td><span class="pill ${band(a.score)}">${band(a.score)==='weak'?'Needs work':band(a.score)==='avg'?'Average':'Strong'}</span></td><td><button class="btn btn-ghost btn-sm" data-act="viewattempt" data-id="${a.id}">View</button></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">Nothing here yet.</div>'}</div>
 <h2 style="font-size:22px;margin:26px 0 14px">Programming domains</h2><div class="g4">${DL.map(domCard).join('')}</div>`;
}

function viewDomains(){return `<div class="ph"><div><h1>Choose a programming domain</h1><p>Each assessment has 10 questions on five topics. Pick one domain at a time. New assessments favour topics you have not covered or scored low on.</p></div></div><div class="g4">${DL.map(domCard).join('')}</div>`}

const modalHtml=()=>{const un=S.quiz.sel.filter(x=>x===null).length;return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="mt"><div class="card"><h3 id="mt">Submit your assessment?</h3><p class="muted">${un?`You left ${un} question${un>1?'s':''} unanswered. They will be marked incorrect.`:'You have answered every question. You cannot change answers after submitting.'}</p><div class="acts"><button class="btn btn-ghost" data-act="closemodal">Keep working</button><button class="btn btn-primary" data-act="confirmsubmit">Submit now</button></div></div></div>`};

function viewAssess(){
 const z=S.quiz,it=z.items[z.i],n=z.items.length,done=z.sel.filter(x=>x!==null).length,d=DOM[z.dom];
 return `<div class="qwrap"><div class="qhead"><span>${d.name}${z.retest?' · Retest':''}</span><span>Question ${z.i+1} of ${n}</span></div>
 <div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="${n}" aria-valuenow="${done}" aria-label="Questions answered"><i style="width:${done/n*100}%"></i></div>
 <div class="dots" aria-label="Question navigator">${z.items.map((_,k)=>`<button data-act="jump" data-i="${k}" class="${k===z.i?'cur':z.sel[k]!==null?'ans':''}" aria-label="Question ${k+1}${z.sel[k]!==null?', answered':''}">${k+1}</button>`).join('')}</div>
 <div class="card"><span class="pill info">${LABEL[it.type]}</span><p class="qtxt">${esc(it.question)}</p>${it.code?`<pre class="code"><code>${esc(it.code)}</code></pre>`:''}
 <div class="opts" role="radiogroup" aria-label="Answer options">${it.options.map((o,k)=>`<button class="opt ${z.sel[z.i]===k?'sel':''}" role="radio" aria-checked="${z.sel[z.i]===k}" data-act="pick" data-k="${k}"><b>${'ABCD'[k]}</b><span>${esc(o)}</span></button>`).join('')}</div>
 <div class="qnav"><button class="btn btn-ghost" data-act="prev" ${z.i===0?'disabled':''}>Previous</button><span class="muted" style="align-self:center;font-size:13px">Tip: press 1 to 4 to answer</span>${z.i<n-1?`<button class="btn btn-primary" data-act="next">Next</button>`:`<button class="btn btn-primary" data-act="submit">Submit Assessment</button>`}</div></div>
 <p style="margin-top:14px"><button class="btn btn-ghost btn-sm" data-act="submit">Submit early</button></p></div>`;
}

function feedbackText(a){
 const weak=a.topics.filter(x=>x.level==='Weak').map(x=>x.topic),strong=a.topics.filter(x=>x.level==='Strong').map(x=>x.topic);
 let m=a.score>=80?'Excellent result. Your fundamentals in this domain are solid.':a.score>=60?'Good foundation. A few focused sessions will lift your score.':'There is plenty of room to grow here, and a targeted plan is the quickest way to do it.';
 if(strong.length)m+=` The model rates you Strong in ${esc(strong.join(', '))}.`;
 if(weak.length)m+=` Prioritise ${esc(weak.join(', '))} first: they lead your study plan.`;
 else m+=' The model did not predict any topic in this assessment as Weak.';
 return m;
}
function viewResults(){
 const a=S.result,d=DOM[a.domain];
 const grp=l=>a.topics.filter(x=>x.level===l);
 const chips=l=>grp(l).length?`<div class="tchips">${grp(l).map(x=>`<span class="pill ${cls(l)}">${esc(x.topic)} ${Math.round(x.accuracy)}%${x.improvement===null?'':` (${x.improvement>=0?'+':''}${Math.round(x.improvement)}%)`}</span>`).join('')}</div>`:'<p class="muted">None in this assessment.</p>';
 return `<div class="ph"><div><h1>${d.name} results</h1><p>${fmt(a.taken_at)}${a.is_retest?' · Retest':''}${a.change!==null?` · ${signed(a.change)} versus your previous attempt`:''}</p></div><div class="cta"><button class="btn btn-primary" data-act="plan" data-dom="${a.domain}">View study plan</button><button class="btn btn-ghost" data-act="start" data-dom="${a.domain}">Take another assessment</button></div></div>
 <div class="g2"><div class="card"><div class="score"><div class="ring" style="--p:${a.score};--c:${BC(band(a.score))}"><div>${a.score}%</div></div><div><h3 style="margin-bottom:4px">${a.correct} out of ${a.total} correct</h3><span class="pill ${band(a.score)}">${BL[band(a.score)]}</span><div class="kv"><div><b>${a.correct}</b>Correct</div><div><b>${a.total-a.correct}</b>Incorrect</div><div><b>${a.score}%</b>Overall</div></div></div></div>
 <p style="margin-top:18px">${feedbackText(a)}</p></div>
 <div class="card"><h3>Topic-wise performance</h3><div class="cv"><canvas id="ch-topics" aria-label="Bar chart of topic scores"></canvas></div></div></div>
 <div class="g2e" style="margin-bottom:18px"><div class="card"><h3>Weak topics</h3>${chips('Weak')}<p class="muted" style="margin-top:12px;font-size:14px">Predicted by the model. Needs improvement.</p></div><div class="card"><h3>Strong topics</h3>${chips('Strong')}<p class="muted" style="margin-top:12px;font-size:14px">Predicted by the model.</p></div></div>
 ${grp('Average').length?`<div class="card" style="margin-bottom:18px"><h3>Average topics</h3>${chips('Average')}<p class="muted" style="margin-top:12px;font-size:14px">Practice recommended.</p></div>`:''}
 <div class="card" style="margin-bottom:18px"><h3>ML predictions for this assessment</h3>${predictionTable(a.topics.map(t=>({...t,domain:a.domain})))}<p class="muted" style="margin-top:10px;font-size:13px">The model weighs your topic accuracy, wrong answers, overall score and earlier attempts, so a level can differ from the raw percentage. It was trained on synthetic sample data.</p></div>
 <div class="card"><h3>Review your answers</h3>${a.review.map((r,k)=>`<div class="rev"><h4>${k+1}. ${esc(r.question)} <span class="pill info" style="margin-left:6px">${esc(r.topic)}</span></h4>${r.code?`<pre class="code"><code>${esc(r.code)}</code></pre>`:''}<div class="opts">${r.options.map((o,i)=>`<div class="opt ${i===r.answer?'right':i===r.selected?'wrong':''}"><b>${'ABCD'[i]}</b><span>${esc(o)}</span></div>`).join('')}</div><div class="exp">${r.selected===null?'You skipped this question. ':r.selected===r.answer?'Correct. ':'Incorrect. '}${esc(r.explanation)}</div></div>`).join('')}</div>`;
}

function viewPlans(){
 const d=DOM[S.planDom],es=topicsOf(d.id),plan=S.data.plans[d.id]||[];
 const head=`<div class="ph"><div><h1>Personalized study plan</h1><p>Built from the model's prediction for your latest result on each topic. The hardest topics come first.</p></div></div><div class="dtabs" role="tablist">${DL.map(x=>`<button role="tab" aria-selected="${x.id===d.id}" class="${x.id===d.id?'on':''}" data-act="plantab" data-dom="${x.id}">${x.name}</button>`).join('')}</div>`;
 if(!es.length)return head+`<div class="card empty"><h3>No results for ${d.name} yet</h3><p>Take an assessment and LearnMate will build your plan from the weak topics it finds.</p><button class="btn btn-primary" data-act="start" data-dom="${d.id}">Start Assessment</button></div>`;
 const weak=plan.filter(p=>p.level==='Weak'),avg=plan.filter(p=>p.level==='Average'),strong=es.filter(e=>e.level==='Strong');
 const tasks=weak.flatMap(p=>p.tasks),pc=tasks.length?Math.round(tasks.filter(t=>t.done).length/tasks.length*100):0;
 const buckets=[[],[],[],[],[]];weak.forEach((e,i)=>buckets[i%5].push(e.topic));
 const sched=`<div class="card" style="margin:18px 0"><h3>Your 7-day schedule</h3><div class="sched">${buckets.map((ts,i)=>`<div class="day"><b>Day ${i+1}</b>${ts.length?ts.map(esc).join(' and '):'Revise notes and review past mistakes'}</div>`).join('')}<div class="day"><b>Day 6</b>Mixed practice${avg.length?': '+avg.map(x=>esc(x.topic)).join(', '):''}</div><div class="day"><b>Day 7</b>Retest your weak topics</div></div></div>`;
 const card=p=>`<article class="card ptc"><div class="rank" aria-label="Priority ${p.priority}">${p.priority}</div><div><h3>${esc(p.topic)} <span class="pill ${cls(p.level)}">${p.level}</span> <span class="pill info">About ${p.hours} hour${p.hours>1?'s':''}</span>${p.tasks.every(t=>t.done)?' <span class="pill strong">Tasks complete</span>':''}</h3>
  <p><b>Why it needs work:</b> ${esc(p.reason)}</p><p class="muted" style="margin-top:6px"><b>Study tip:</b> ${esc(p.tip)}</p>
  <div class="row"><div class="res"><h4>Learning resources</h4>${p.resources.map(r=>`<a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer"><span class="k">${esc(r.kind)}</span>${esc(r.title)}</a>`).join('')}</div>
  <div><h4>Practice tasks</h4>${p.tasks.map((t,i)=>`<label class="task ${t.done?'done':''}"><input type="checkbox" data-act="task" data-topic="${esc(p.topic)}" data-i="${i}" ${t.done?'checked':''}><span>${esc(t.text)}</span></label>`).join('')}</div></div></div></article>`;
 return head+`<div class="stats"><div class="card stat"><span>Weak topics</span><b>${weak.length}</b></div><div class="card stat"><span>Average topics</span><b>${avg.length}</b></div><div class="card stat"><span>Strong topics</span><b>${strong.length}</b></div><div class="card stat"><span>Plan progress</span><b>${tasks.length?pc+'%':'–'}</b></div></div>
 ${tasks.length?`<div class="prog" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pc}" aria-label="Plan progress"><i style="width:${pc}%"></i></div>`:''}
 ${weak.length?`<div class="pt">${weak.map(card).join('')}</div>${sched}`:`<div class="card empty"><h3>No weak topics in ${d.name}</h3><p>The model does not predict any assessed topic as Weak. Retest to cover more topics.</p></div>`}
 ${avg.length?`<h2 style="font-size:20px;margin:24px 0 12px">Practice recommended</h2><div class="pt">${avg.map(card).join('')}</div>`:''}
 <div class="next" style="margin:18px 0 0"><div><h3>Ready to check your progress?</h3><p>${plan.length?'The retest starts with '+(weak.length?weak:avg).slice(0,5).map(x=>esc(x.topic)).join(', ')+' and fills the rest with other topics.':'The next assessment covers topics you have not tried yet.'}</p></div><button class="btn" data-act="${plan.length?'retest':'start'}" data-dom="${d.id}">${weak.length?'Retest weak topics':'Take next assessment'}</button></div>`;
}

function viewProgress(){
 const at=S.data.assessments,head=`<div class="ph"><div><h1>Your progress</h1><p>Scores over time, topic mastery and every assessment you have taken.</p></div></div>`;
 if(!at.length)return head+`<div class="card empty"><h3>Nothing to track yet</h3><p>Complete an assessment and your progress appears here.</p><button class="btn btn-primary" data-act="go" data-v="domains">Choose a domain</button></div>`;
 const mast=DL.map(d=>{const es=topicsOf(d.id).slice().sort((a,b)=>a.accuracy-b.accuracy);if(!es.length)return'';
  return `<div class="card"><h3>${d.name}</h3>${es.map(x=>`<div class="mrow" style="grid-template-columns:minmax(110px,190px) 1fr 44px"><span>${esc(x.topic)}</span><div class="track" title="Predicted ${x.level}"><i style="width:${Math.max(x.accuracy,3)}%;background:var(${VAR[cls(x.level)]})"></i></div><span>${Math.round(x.accuracy)}%</span></div>`).join('')}<p class="muted" style="font-size:13px;margin-top:12px">${es.length} of ${d.topics.length} topics assessed. Bar colour shows the ML prediction.</p></div>`}).join('');
 // Previous versus current result for topics attempted at least twice.
 const changes=S.data.topics.filter(t=>t.improvement!==null).map(t=>{const hist=attemptsOf(t.domain).flatMap(a=>a.topics.filter(x=>x.topic===t.topic));return{t,before:hist[hist.length-2]}});
 return head+`<div class="card" style="margin-bottom:18px"><h3>Score trend by domain</h3><div class="cv"><canvas id="ch-trend" aria-label="Line chart of assessment scores by attempt"></canvas></div></div>
 <div class="card" style="margin-bottom:18px"><h3>Topic-wise improvement</h3>${changes.length?`<div class="tw"><table class="tb"><thead><tr><th>Topic</th><th>Previous</th><th>Current</th><th>Change</th><th>Previous prediction</th><th>Updated prediction</th></tr></thead><tbody>${changes.map(({t,before})=>`<tr><td>${esc(t.topic)} <span class="muted">(${DOM[t.domain].name})</span></td><td>${Math.round(before.accuracy)}%</td><td>${Math.round(t.accuracy)}%</td><td>${signed(t.improvement)}</td><td>${levelPill(before)}</td><td>${levelPill(t)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">Retake an assessment to compare previous and current performance.</div>'}</div>
 <h2 style="font-size:20px;margin:24px 0 12px">Topic mastery</h2><div class="g2e">${mast}</div>
 <div class="card" style="margin-top:18px"><h3>Assessment history</h3><div class="tw"><table class="tb"><thead><tr><th>Date</th><th>Domain</th><th>Score</th><th>Change</th><th></th></tr></thead><tbody>${at.slice().reverse().map(a=>`<tr><td>${fmt(a.taken_at)}</td><td>${DOM[a.domain].name}${a.is_retest?' <span class="pill info">Retest</span>':''}</td><td>${a.correct}/${a.total} (${a.score}%)</td><td>${signed(a.change)}</td><td><button class="btn btn-ghost btn-sm" data-act="viewattempt" data-id="${a.id}">View</button></td></tr>`).join('')}</tbody></table></div></div>`;
}

function viewModel(){
 const head=`<div class="ph"><div><h1>ML model evaluation</h1><p>How the Decision Tree Classifier performs on data it did not see during training.</p></div></div>`,m=S.model;
 if(!m)return head+'<div class="card empty">Loading evaluation results…</div>';
 const f1=v=>v.toFixed(2);
 return head+`<div class="hint" style="margin:0 0 18px">The model was trained and tested on synthetic sample data, not real student records. These figures describe that data only.</div>
 <div class="stats"><div class="card stat"><span>Test accuracy</span><b>${pct(m.accuracy)}</b></div><div class="card stat"><span>5-fold cross-validation</span><b>${pct(m.cv_mean)}</b></div><div class="card stat"><span>Fixed-threshold baseline</span><b>${pct(m.baseline_threshold_rule)}</b></div><div class="card stat"><span>Majority-class baseline</span><b>${pct(m.baseline_majority)}</b></div></div>
 <div class="g2e" style="margin-bottom:18px"><div class="card"><h3>Precision, recall and F1</h3><div class="tw"><table class="tb"><thead><tr><th>Class</th><th>Precision</th><th>Recall</th><th>F1</th><th>Test rows</th></tr></thead><tbody>${m.classes.map(c=>{const r=m.report[c];return `<tr><td><span class="pill ${cls(c)}">${c}</span></td><td>${f1(r.precision)}</td><td>${f1(r.recall)}</td><td>${f1(r['f1-score'])}</td><td>${r.support}</td></tr>`}).join('')}</tbody></table></div></div>
 <div class="card"><h3>Confusion matrix</h3><div class="tw"><table class="tb"><thead><tr><th>Actual \\ Predicted</th>${m.classes.map(c=>`<th>${c}</th>`).join('')}</tr></thead><tbody>${m.confusion_matrix.map((row,i)=>`<tr><th>${m.classes[i]}</th>${row.map((v,j)=>`<td>${i===j?`<b>${v}</b>`:v}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div></div>
 <div class="g2e"><div class="card"><h3>Feature importance</h3><div class="cv"><canvas id="ch-feat" aria-label="Bar chart of feature importance"></canvas></div></div>
 <div class="card"><h3>Training details</h3><p>${m.total_rows} rows: ${m.train_rows} for training, ${m.test_rows} for testing.</p><p>Classes: ${m.classes.map(c=>c+' '+m.class_counts[c]).join(', ')}.</p><p>Tree depth ${m.tree_depth}, ${m.tree_leaves} leaves.</p><p>Training accuracy ${pct(m.train_accuracy)}.</p></div></div>
 <div class="card" style="margin-top:18px"><h3>First three levels of the tree</h3><pre class="code"><code>${esc(m.tree_rules)}</code></pre></div>`;
}

/* ============ Charts ============ */
function drawCharts(){
 if(!window.Chart)return;
 const cs=getComputedStyle(document.documentElement),cv=n=>cs.getPropertyValue(n).trim();
 Chart.defaults.color=cv('--muted');Chart.defaults.font.family="'Manrope',system-ui,sans-serif";Chart.defaults.borderColor=cv('--line');
 const mk=(id,cfg)=>{const c=document.getElementById(id);if(c)charts.push(new Chart(c,cfg))};
 const cols=['#2F5BFF','#7B3FF2','#0FA3B1','#E58A00'];
 if(document.getElementById('ch-trend')){
  const ds=DL.map((d,i)=>({label:d.name,data:attemptsOf(d.id).map(a=>a.score),borderColor:cols[i],backgroundColor:cols[i],tension:.3,pointRadius:5,borderWidth:2.5})).filter(x=>x.data.length);
  const n=Math.max(...ds.map(x=>x.data.length));
  mk('ch-trend',{type:'line',data:{labels:Array.from({length:n},(_,i)=>'Attempt '+(i+1)),datasets:ds},options:{responsive:true,maintainAspectRatio:false,scales:{y:{min:0,max:100,ticks:{callback:v=>v+'%'}}},plugins:{legend:{position:'bottom'},tooltip:{callbacks:{label:c=>c.dataset.label+': '+c.raw+'%'}}}}});
 }
 if(document.getElementById('ch-dn')){
  const c=l=>S.data.topics.filter(x=>x.level===l).length;
  mk('ch-dn',{type:'doughnut',data:{labels:['Weak','Average','Strong'],datasets:[{data:[c('Weak'),c('Average'),c('Strong')],backgroundColor:[cv('--bad'),cv('--warn'),cv('--good')],borderColor:cv('--surface'),borderWidth:3}]},options:{responsive:true,maintainAspectRatio:false,cutout:'62%',plugins:{legend:{position:'bottom'}}}});
 }
 const bars=(id,rows)=>mk(id,{type:'bar',data:{labels:rows.map(x=>x.topic),datasets:[{data:rows.map(x=>Math.round(x.accuracy)),backgroundColor:rows.map(x=>BC(cls(x.level))),borderRadius:8,maxBarThickness:28,minBarLength:4}]},options:{indexAxis:'y',responsive:true,maintainAspectRatio:false,scales:{x:{min:0,max:100,ticks:{callback:v=>v+'%'}}},plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>{const r=rows[c.dataIndex];return `${r.correct} of ${r.total} correct, predicted ${r.level}`}}}}}});
 if(document.getElementById('ch-topics')&&S.result)bars('ch-topics',S.result.topics);
 if(document.getElementById('ch-dash'))bars('ch-dash',topicsOf(S.chartDom));
 if(document.getElementById('ch-feat')&&S.model){
  const f=Object.entries(S.model.feature_importance).sort((a,b)=>b[1]-a[1]);
  mk('ch-feat',{type:'bar',data:{labels:f.map(x=>x[0].replace(/_/g,' ')),datasets:[{data:f.map(x=>+(x[1]*100).toFixed(1)),backgroundColor:cols[1],borderRadius:8,minBarLength:3}]},options:{indexAxis:'y',responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false},tooltip:{callbacks:{label:c=>c.raw+'%'}}}}});
 }
}

/* ============ Router, render, events ============ */
function resolve(v){
 if(!VIEWS.includes(v))v=S.user?'dashboard':'home';
 if(APP_VIEWS.includes(v)&&!S.user)return'login';
 if((v==='login'||v==='register')&&S.user)return'dashboard';
 if(v==='assess'&&!S.quiz)return'domains';
 if(v==='results'&&!S.result)return'dashboard';
 return v;
}
function render(){
 charts.forEach(c=>c.destroy());charts=[];
 const v=S.view;let h;
 if(v==='home')h=viewHome();
 else if(v==='login'||v==='register')h=viewAuth(v);
 else h=shell({dashboard:viewDashboard,domains:viewDomains,assess:viewAssess,results:viewResults,plans:viewPlans,progress:viewProgress,model:viewModel}[v]());
 $('#app').innerHTML=h;drawCharts();
 if(v==='model'&&!S.model&&!S.loadingModel){S.loadingModel=true;run(async()=>{S.model=await api('/model/evaluation');render()}).finally(()=>S.loadingModel=false)}
}
function go(v){v=resolve(v);S.view=v;S.menu=false;S.authMsg=null;try{if(location.hash!=='#'+v)location.hash=v}catch(e){}render();window.scrollTo(0,0)}
addEventListener('hashchange',()=>{const v=resolve(location.hash.slice(1));if(v!==S.view){S.view=v;S.menu=false;render();window.scrollTo(0,0)}});

/* Shows any API error as a message instead of failing silently. */
async function run(job){try{await job()}catch(e){toast(e.message,'err')}}
/* Like run, but ignores extra clicks while a request is still in progress. */
async function once(job){if(S.busy)return;S.busy=true;try{await run(job)}finally{S.busy=false}}

const ACT={
 go:el=>go(el.dataset.v),
 menu:()=>{S.menu=!S.menu;render()},
 scroll:el=>{const to=el.dataset.to,scroll=()=>{const t=document.getElementById(to);if(t&&to!=='home')t.scrollIntoView({behavior:'smooth',block:'start'});else window.scrollTo({top:0,behavior:'smooth'})};
  if(S.view!=='home'){go('home');setTimeout(scroll,60)}else{S.menu=false;const l=document.querySelector('.links');if(l)l.classList.remove('open');scroll()}},
 demo:()=>once(demoLogin),
 logout:()=>once(logout),
 pw:el=>{const i=$('#'+el.dataset.for),show=i.type==='password';i.type=show?'text':'password';el.textContent=show?'Hide':'Show'},
 start:el=>once(()=>startQuiz(el.dataset.dom)),
 retest:el=>once(()=>startQuiz(el.dataset.dom,true)),
 pick:el=>{S.quiz.sel[S.quiz.i]=+el.dataset.k;render();const s=document.querySelector('.opt.sel');if(s)s.focus()},
 prev:()=>{if(S.quiz.i>0){S.quiz.i--;render()}},
 next:()=>{if(S.quiz.i<S.quiz.items.length-1){S.quiz.i++;render()}},
 jump:el=>{S.quiz.i=+el.dataset.i;render()},
 submit:()=>{S.modal=true;render()},
 closemodal:()=>{S.modal=null;render()},
 confirmsubmit:()=>once(submitQuiz),
 plan:el=>{S.planDom=el.dataset.dom;go('plans')},
 plantab:el=>{S.planDom=el.dataset.dom;render()},
 chartdom:el=>{S.chartDom=el.dataset.dom;render()},
 task:el=>run(async()=>{
  const task=S.data.plans[S.planDom].find(p=>p.topic===el.dataset.topic).tasks[+el.dataset.i],done=el.checked;
  try{await api('/study-plan/tasks','PUT',{domain:S.planDom,topic:el.dataset.topic,task_index:+el.dataset.i,done});task.done=done}
  finally{render()}
 }),
 viewattempt:el=>once(async()=>{S.result=await api('/assessments/'+el.dataset.id);go('results')})
};
document.addEventListener('click',e=>{const el=e.target.closest('[data-act]');if(!el)return;if(el.tagName==='A')e.preventDefault();const f=ACT[el.dataset.act];if(f)f(el,e)});
document.addEventListener('submit',e=>{const f=e.target.dataset.form;if(!f)return;e.preventDefault();once(f==='register'?doRegister:doLogin)});
document.addEventListener('input',e=>{const t=e.target;if(t.classList&&t.classList.contains('bad')){t.classList.remove('bad');const p=document.querySelector('.err[data-for="'+t.id+'"]');if(p)p.textContent=''}});
document.addEventListener('keydown',e=>{
 if(S.view!=='assess'||S.modal||!S.quiz||/INPUT|SELECT|TEXTAREA/.test(e.target.tagName))return;
 if(['1','2','3','4'].includes(e.key))ACT.pick({dataset:{k:+e.key-1}});
 else if(e.key==='ArrowRight')ACT.next();else if(e.key==='ArrowLeft')ACT.prev();
});
(async function init(){
 try{const d=await api('/domains');DL=d.domains;DEPTS=d.departments;DOM=Object.fromEntries(DL.map(x=>[x.id,x]))}
 catch(e){$('#app').innerHTML=`<main class="wrap page"><div class="card empty"><h3>LearnMate could not start</h3><p>${esc(e.message)}</p></div></main>`;return}
 if(store.get('lm_token'))try{await loadData()}catch(e){clearSession()}
 S.view=resolve(location.hash.slice(1)||(S.user?'dashboard':'home'));
 render();
})();
