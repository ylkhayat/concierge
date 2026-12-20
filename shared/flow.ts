// A flow the Board plays: the parts of a system as boxes, and scenes in which requests travel between them. The agent
// gives the data only (the parts, where they stand, what happens in each scene); the player is ours, designed once:
// tokens that run along the edges, counters that tick, one sentence a scene, and controls to step, replay and pause.
// A part clicked shows only what it talks to. Pure: data in, an HTML fragment out (served like any visual, sandboxed).
import * as v from 'valibot'

const short = (n: number) =>
  v.pipe(
    v.string(),
    v.transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, n)),
    v.minLength(1),
  )
const id = short(24)
const Tone = v.picklist(['accent', 'ok', 'warn', 'bad'])
export const Flow = v.object({
  kind: v.literal('flow'),
  nodes: v.pipe(
    v.array(
      v.object({
        id,
        label: short(22),
        sub: v.optional(short(34)),
        col: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(5)),
        row: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(4)),
        tone: v.optional(Tone),
      }),
    ),
    v.minLength(2),
    v.maxLength(12),
  ),
  counters: v.optional(v.pipe(v.array(short(22)), v.maxLength(5))),
  scenes: v.pipe(
    v.array(
      v.object({
        title: v.optional(short(28)),
        say: short(170),
        moves: v.optional(
          v.pipe(
            v.array(
              v.object({
                path: v.pipe(v.array(id), v.minLength(2), v.maxLength(6)),
                tone: v.optional(Tone),
                drop: v.optional(v.boolean()),
              }),
            ),
            v.maxLength(4),
          ),
        ),
        count: v.optional(v.record(v.string(), v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(99)))),
      }),
    ),
    v.minLength(1),
    v.maxLength(8),
  ),
})
export type Flow = v.InferOutput<typeof Flow>

export const FLOW_HINT =
  '{"kind":"flow","nodes":[{"id":ID,"label":NAME,"sub":WORDS,"col":0-5,"row":0-4,"tone":"accent"|"ok"|"warn"|"bad"}],"counters":[NAME,…],"scenes":[{"title":"Before","say":SENTENCE,"moves":[{"path":[ID,ID,…],"tone":…,"drop":bool}],"count":{NAME:N}}]}: ' +
  'the parts of the system as 2 to 12 boxes on a grid (col left to right in the order work flows, row top to bottom; never two boxes in one cell), and 1 to 8 scenes that play one after another. ' +
  'In a scene, each move is a request that travels along path from box to box (drop: it is thrown away at the end of its path), count adds to the counters when the scene ends, and say is the one sentence shown under the picture. ' +
  'Tell it as a story: the scenes of the old behaviour first (title "Before"), then the new ("After"); counters for what the change saves or adds (calls, runs, drops). tone marks a state only: accent what the change adds, bad what fails or is lost, ok what ends well, warn what waits'

// (.fl is the whole frame, never more: nothing scrolls)
const CSS =
  '.fl{display:flex;flex-direction:column;gap:10px;height:100vh;padding:10px 14px 12px}' +
  '.fl-top{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 18px;min-height:20px}' +
  '.fl-title{font:590 11px/1.4 var(--font);letter-spacing:.07em;text-transform:uppercase;color:var(--fg-3)}' +
  '.fl-c{font:12px var(--mono);color:var(--fg-3)}.fl-c b{display:inline-block;min-width:1.2em;font-weight:600;color:var(--fg-1);transition:color .3s}.fl-c b.up{color:var(--accent)}' +
  '.fl svg{display:block;flex:1 1 0;min-height:0;width:100%;height:0;margin:0 auto;overflow:visible}' +
  '.fl-n rect{fill:color-mix(in oklch,var(--fg-1) 4%,transparent);stroke:var(--line);stroke-width:1.5;transition:stroke .25s,fill .25s,opacity .25s}' +
  '.fl-n{cursor:pointer;transition:opacity .25s}.fl-n text{pointer-events:none}' +
  '.fl-n .l{font:590 14px var(--font);fill:var(--fg-1);text-anchor:middle}.fl-n .s{font:11.5px var(--font);fill:var(--fg-3);text-anchor:middle}' +
  '.fl-n.hit rect{stroke:var(--tone,var(--accent));fill:color-mix(in oklch,var(--tone,var(--accent)) 14%,transparent)}' +
  '.fl-e{stroke:var(--fg-3);stroke-width:1.5;fill:none;opacity:.3;transition:opacity .25s,stroke .25s}.fl-e.on{opacity:1;stroke:var(--tone,var(--accent));stroke-width:2}' +
  '.fl .dim{opacity:.18}' +
  '.fl-say{margin:0;min-height:2.9em;flex:none;font:13.5px/1.45 var(--font);color:var(--fg-1)}.fl-say i{font-style:normal;color:var(--fg-3);margin-right:.5em}' +
  '.fl-bar{display:flex;align-items:center;gap:8px}.fl-bar button{min-width:30px;padding:4px 8px}' +
  '.fl-dots{display:flex;gap:6px;margin-left:6px}.fl-dots button{min-width:0;width:22px;height:6px;padding:0;border:0;border-radius:3px;background:var(--line)}.fl-dots button.on{background:var(--accent)}'

// the player, as text: it runs inside the visual's sandboxed frame (no network, no access to the page)
const PLAYER = String.raw`(function(){
var el=document.currentScript.parentNode,D=JSON.parse(el.querySelector('script[type="application/json"]').textContent);
var NS='http://www.w3.org/2000/svg',CW=230,CH=118,HW=82,INK={accent:'var(--accent)',ok:'var(--ok)',warn:'var(--warn)',bad:'var(--bad)'};
var still=matchMedia('(prefers-reduced-motion: reduce)').matches;
function S(t,a,p){var e=document.createElementNS(NS,t);for(var k in a)e.setAttribute(k,a[k]);if(p)p.appendChild(e);return e}
function H(t,c,p,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;if(p)p.appendChild(e);return e}
var N={},cols=0,rows=0;D.nodes.forEach(function(n){n.hh=n.sub?30:24;n.cx=n.col*CW+CW/2;n.cy=n.row*CH+CH/2;N[n.id]=n;cols=Math.max(cols,n.col+1);rows=Math.max(rows,n.row+1)});
var top=H('div','fl-top',el),title=H('span','fl-title',top),C={};
(D.counters||[]).forEach(function(c){var s=H('span','fl-c',top,c+' ');C[c]=H('b','',s,'0')});
var svg=S('svg',{viewBox:'0 0 '+cols*CW+' '+rows*CH,role:'img'},el);svg.style.maxWidth=Math.round(cols*CW*1.3)+'px';var gE=S('g',{},svg),gN=S('g',{},svg),gT=S('g',{},svg);
function clip(a,b){var dx=b.cx-a.cx,dy=b.cy-a.cy,t=Math.min(dx?(HW+5)/Math.abs(dx):9,dy?(a.hh+5)/Math.abs(dy):9);return[a.cx+dx*t,a.cy+dy*t]}
var E={};function edge(a,b){var k=a+'>'+b;if(E[k]||!N[a]||!N[b]||a===b)return E[k];var p=clip(N[a],N[b]),q=clip(N[b],N[a]);
var ang=Math.atan2(q[1]-p[1],q[0]-p[0]),hx=q[0]-Math.cos(ang)*9,hy=q[1]-Math.sin(ang)*9;
var d='M'+p[0]+' '+p[1]+'L'+q[0]+' '+q[1]+'M'+(hx-Math.sin(ang)*4.5)+' '+(hy+Math.cos(ang)*4.5)+'L'+q[0]+' '+q[1]+'L'+(hx+Math.sin(ang)*4.5)+' '+(hy-Math.cos(ang)*4.5);
return E[k]={a:a,b:b,p:p,q:q,el:S('path',{class:'fl-e',d:d},gE)}}
D.scenes.forEach(function(s){(s.moves||[]).forEach(function(m){for(var i=0;i+1<m.path.length;i++)edge(m.path[i],m.path[i+1])})});
var pick=null;D.nodes.forEach(function(n){var g=S('g',{class:'fl-n'},gN);n.g=g;if(n.tone)g.style.setProperty('--tone',INK[n.tone]);
var r=S('rect',{x:n.cx-HW,y:n.cy-n.hh,width:HW*2,height:n.hh*2,rx:8},g);if(n.tone)r.style.stroke=INK[n.tone];
S('text',{class:'l',x:n.cx,y:n.cy+(n.sub?-3:5)},g).textContent=n.label;if(n.sub)S('text',{class:'s',x:n.cx,y:n.cy+15},g).textContent=n.sub;
g.addEventListener('click',function(){pick=pick===n.id?null:n.id;focus()})});
function focus(){D.nodes.forEach(function(n){var near=!pick||n.id===pick;for(var k in E)if((E[k].a===pick&&E[k].b===n.id)||(E[k].b===pick&&E[k].a===n.id))near=true;n.g.classList.toggle('dim',!near)});
for(var k in E)E[k].el.classList.toggle('dim',!!pick&&E[k].a!==pick&&E[k].b!==pick)}
var say=H('p','fl-say',el),bar=H('div','fl-bar',el),prev=H('button','',bar,'\u2039'),play=H('button','',bar,''),next=H('button','',bar,'\u203a'),dots=H('div','fl-dots',bar);
prev.setAttribute('aria-label','Previous scene');next.setAttribute('aria-label','Next scene');
var db=D.scenes.map(function(s,i){var b=H('button','',dots);b.setAttribute('aria-label','Scene '+(i+1));b.addEventListener('click',function(){go(i,false)});return b});
var at=0,run=0,playing=!still,timer=0;
function counts(upto){var t={};for(var c in C)t[c]=0;for(var i=0;i<upto;i++){var k=D.scenes[i].count||{};for(var c in k)if(c in t)t[c]+=k[c]}return t}
function show(t,flash){for(var c in C){var was=C[c].textContent;C[c].textContent=t[c];if(flash&&was!=String(t[c])){C[c].classList.add('up');(function(b){setTimeout(function(){b.classList.remove('up')},700)})(C[c])}}}
function label(){play.textContent=playing?'Pause':'Play';play.setAttribute('aria-pressed',playing)}
function go(i,auto){clearTimeout(timer);var me=++run;at=(i+D.scenes.length)%D.scenes.length;if(!auto){playing=false;label()}
var s=D.scenes[at];title.textContent=s.title||'';say.textContent='';H('i','',say,(at+1)+' / '+D.scenes.length);say.appendChild(document.createTextNode(s.say));
db.forEach(function(b,k){b.classList.toggle('on',k===at)});gT.textContent='';show(counts(at),false);
for(var k in E){E[k].el.classList.remove('on');E[k].el.style.removeProperty('--tone')}D.nodes.forEach(function(n){n.g.classList.remove('hit')});
var moves=s.moves||[],left=moves.length;
function done(){if(me!==run)return;show(counts(at+1),true);if(playing)timer=setTimeout(function(){go(at+1,true)},1700)}
if(!left||still){moves.forEach(function(m){for(var j=0;j+1<m.path.length;j++){var e=E[m.path[j]+'>'+m.path[j+1]];if(e){e.el.classList.add('on');e.el.style.setProperty('--tone',INK[m.tone||'accent'])}}});timer=setTimeout(done,still?0:900);return}
moves.forEach(function(m,mi){var ink=INK[m.tone||(m.drop?'bad':'accent')],dot=S('circle',{r:6.5,fill:ink,opacity:0},gT),seg=0;
function hit(idn){var n=N[idn];if(!n)return;n.g.style.setProperty('--tone',ink);n.g.classList.add('hit');setTimeout(function(){if(me===run)n.g.classList.remove('hit');if(n.tone)n.g.style.setProperty('--tone',INK[n.tone])},520)}
function leg(){if(me!==run)return;var e=E[m.path[seg]+'>'+m.path[seg+1]];if(!e){end();return}e.el.classList.add('on');e.el.style.setProperty('--tone',ink);if(seg===0)hit(m.path[0]);
var t0=performance.now(),len=Math.hypot(e.q[0]-e.p[0],e.q[1]-e.p[1]),ms=Math.max(420,Math.min(900,len*2.6));dot.setAttribute('opacity',1);
(function f(now){if(me!==run)return;var u=Math.min(1,(now-t0)/ms),z=u<.5?2*u*u:1-Math.pow(-2*u+2,2)/2;dot.setAttribute('cx',e.p[0]+(e.q[0]-e.p[0])*z);dot.setAttribute('cy',e.p[1]+(e.q[1]-e.p[1])*z);
if(u<1)requestAnimationFrame(f);else{hit(m.path[seg+1]);seg++;if(seg+1<m.path.length)setTimeout(leg,140);else end()}})(t0)}
function end(){if(m.drop){var x=+dot.getAttribute('cx'),y=+dot.getAttribute('cy');dot.remove();S('path',{d:'M'+(x-5)+' '+(y-5)+'L'+(x+5)+' '+(y+5)+'M'+(x+5)+' '+(y-5)+'L'+(x-5)+' '+(y+5),stroke:ink,'stroke-width':2.5,'stroke-linecap':'round'},gT)}
if(--left===0)timer=setTimeout(done,500)}
setTimeout(leg,250+mi*320)})}
prev.addEventListener('click',function(){go(at-1,false)});next.addEventListener('click',function(){go(at+1,false)});
play.addEventListener('click',function(){playing=!playing;label();if(playing)go(at,true);else clearTimeout(timer)});
label();go(0,true)})()`

/** The flow as an HTML fragment: its data as JSON beside the player that draws and plays it. */
export const flowHtml = (f: Flow): string =>
  `<style>${CSS}</style><div class="fl" data-fit><script type="application/json">${JSON.stringify(f).replace(/</g, '\\u003c')}</script><script>${PLAYER}</script></div>`

/** A flow that holds together: every move runs between boxes that exist, and no two boxes share a cell. */
export function soundFlow(f: Flow): Flow | undefined {
  const ids = new Set(f.nodes.map((n) => n.id)),
    cells = new Set(f.nodes.map((n) => `${n.col}:${n.row}`))
  if (ids.size !== f.nodes.length || cells.size !== f.nodes.length) return undefined
  const scenes = f.scenes.map((s) => ({ ...s, moves: (s.moves ?? []).filter((m) => m.path.every((p) => ids.has(p))) }))
  return scenes.some((s) => s.moves.length) ? { ...f, scenes } : undefined
}
