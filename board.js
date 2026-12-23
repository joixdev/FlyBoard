'use strict'
const popup=$('popup'),format=$('format'),tools=$('tools')
const esc=s=>String(s??'').replace(/[&<>"']/g,v=>'&#'+v.charCodeAt(0)+';')
const uid=()=>crypto.randomUUID?.()||Math.random().toString(36).slice(2)
const palette=['#ffffff','#fff29a','#ffc78e','#ffa9b2','#f9b9e8','#d4c2ff','#dddfe7','#d7f59c','#a0efc9','#95e8ed','#a6cdff','#aaa8ff','#242539','#f5ae19','#f77240','#e73b65','#ad49c8','#6346ef','#737889','#79bb2f','#14a77f','#12a8c4','#3874ed',transparent]
const toolbar=[
  ['select','Выделение','V'],['hand','Рука','H'],null,
  ['note','Стикер','N'],['text','Текст','T'],['shape','Фигуры','S'],['arrow','Линии и стрелки','L'],
  ['pen','Рисование','P'],['eraser','Ластик','E'],['frame','Фрейм','F'],null,
  ['image','Изображение','I'],['comment','Комментарий','C'],['more','Ещё инструменты','M']
]
const extras={marker:'Маркер',smart:'Умное рисование',laser:'Лазерная указка',lasso:'Лассо',card:'Карточка',table:'Таблица',emoji:'Эмодзи',mind:'Интеллект-карта',group:'Шаблоны'}
const shapes={rect:'Прямоугольник',round:'Скруглённый прямоугольник',ellipse:'Эллипс',diamond:'Ромб',triangle:'Треугольник',hex:'Шестиугольник',star:'Звезда',parallelogram:'Параллелограмм',cylinder:'Цилиндр'}
const arrows={arrow:'Стрелка',line:'Линия',both:'Двойная стрелка',elbow:'Угловая стрелка',curve:'Кривая стрелка'}
const pens=['pen','marker','smart','laser'],submenus=['note','shape','arrow','pen','frame']
const nameOf=t=>toolbar.find(v=>v?.[0]===t)?.[1]||extras[t]||t
let title='Моя доска',tool='select',kind='rect',connector='arrow',ratio=0,emoji='👍',noteColor=palette[1],size=3,stroke=ink,highlighter='#f5ae19'
let space=false,clip=[],pasteCount=0,menuName='',anchor=null,toastTimer,tipTimer,db,ready=false
const touches=new Map(),historyBack=[],historyNext=[]
let previous=[],pinch=null
const model=()=>({version:1,title,objects,grid,paper,snap,view:presenting?.old||view,mini})
function toast(s){
  clearTimeout(toastTimer);$('notice').textContent=s;$('notice').hidden=false
  toastTimer=setTimeout(()=>$('notice').hidden=true,2900)
}
function status(ok){
  $('status').classList.toggle('error',!ok)
  $('status').innerHTML=icon(ok?'saved':'close')
  $('status').title=ok?'Сохранено в этом браузере':'Не удалось сохранить. Сделайте экспорт JSON'
  if(!ok)toast($('status').title)
}
function save(){
  if(!ready||gesture||editing)return
  return persistCurrent()
}
let saveTimer
function schedule(){clearTimeout(saveTimer);saveTimer=setTimeout(()=>{saveTimer=null;save()},300)}
function rename(value){
  title=value.trim().slice(0,100)||'Моя доска'
  $('title').firstElementChild.textContent=title
  document.title=title+' · FlyBoard'
}
function loadModel(m){
  if(m.version!==1||!Array.isArray(m.objects)||!m.objects.every(valid))throw Error('Формат доски не поддерживается')
  objects=m.objects;grid=['squares','dots','off'].includes(m.grid)?m.grid:'squares'
  paper=typeof m.paper==='string'?m.paper:'#fafbfe';snap=!!m.snap;mini=!!m.mini;$('map').hidden=!mini
  if(m.view&&[m.view.x,m.view.y,m.view.z].every(Number.isFinite)&&m.view.z>0)view={x:m.view.x,y:m.view.y,z:clamp(m.view.z,.005,8)}
  rename(String(m.title||''));selection.clear()
}
function valid(o){
  if(!o||typeof o.id!=='string'||!o.id||o.id.length>200||!['shape','note','text','image','frame','mind','pen','marker','arrow','card','comment','table','emoji'].includes(o.type))return false
  if(![o.x,o.y,o.w,o.h].every(n=>Number.isFinite(n)&&Math.abs(n)<1e10)||o.w<0||o.h<0)return false
  if(typeof o.text!=='string'||!Number.isFinite(o.size)||o.size<1||o.size>600)return false
  if(isPath(o)&&(!Array.isArray(o.points)||o.points.length<2||!o.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite))))return false
  if(o.type==='image'&&(typeof o.src!=='string'||!/^data:image\//.test(o.src)))return false
  if(o.type==='arrow'&&o.points.length!==2)return false
  if(o.attach!=null&&(!Array.isArray(o.attach)||o.attach.length!==2||o.attach.some(a=>a!=null&&(typeof a.id!=='string'||![0,1,2,3].includes(a.side)))))return false
  if([o.fill,o.stroke,o.color].some(c=>typeof c!=='string'||!CSS.supports('color',c)))return false
  if(!Number.isFinite(o.width)||o.width<=0||o.width>1000)return false
  if(o.kind!=null&&typeof o.kind!=='string')return false
  if(o.type==='table'&&(!Number.isInteger(o.rows)||!Number.isInteger(o.cols)||o.cols<1||o.rows<1||!Array.isArray(o.cells)||o.cells.length!==o.rows*o.cols||o.cells.some(v=>typeof v!=='string')))return false
  return true
}
function sync(){
  $('undo').disabled=!historyBack.length;$('redo').disabled=!historyNext.length
  updateTools();refreshFormat();draw()
}
function commit(){
  historyBack.push({objects:previous})
  if(historyBack.length>80)historyBack.shift()
  historyNext.length=0;previous=structuredClone(objects)
  sync();save()
}
function travel(back){
  const [from,to]=back?[historyBack,historyNext]:[historyNext,historyBack]
  if(!from.length)return
  const entry=from.pop()
  to.push({objects:previous,settings:entry.settings?boardSettings():null})
  previous=entry.objects;objects=structuredClone(previous)
  if(entry.settings)loadModel({...entry.settings,objects})
  selection.clear();sync();save()
}
function zoom(z,p=mid()){
  const w=world(p)
  view.z=clamp(z,.05,8);view.x=p.x-w.x*view.z;view.y=p.y-w.y*view.z
  draw();schedule()
}
function focusBox(r,pad=104,max=3){
  if(!r){view={x:0,y:0,z:1};draw();return}
  const z=clamp(Math.min((innerWidth-2*pad)/(r.w||1),(innerHeight-2*pad)/(r.h||1)),.005,max)
  view={x:innerWidth/2-center(r).x*z,y:innerHeight/2-center(r).y*z,z};draw()
}
function fit(list=objects){focusBox(bounds(list),Math.min(104,innerWidth*.2,innerHeight*.2));schedule()}
function resize(){
  board.width=innerWidth*(devicePixelRatio||1);board.height=innerHeight*(devicePixelRatio||1)
  hideMenu()
  if(presenting)showSlide(0)
  else draw()
}
function base(type,x,y,w,h,props={}){
  return {id:uid(),type,x,y,w,h,text:'',size:20,color:ink,stroke:ink,fill:'#fff',width:2,...props}
}
function select(list=[]){selection=new Set(list.map(o=>o.id));refreshFormat();draw()}
function insert(list){
  setTool('select');objects.push(...list);selection=new Set(list.map(o=>o.id));commit()
}
function pathTo(o,ps){
  const r=bounds(ps.map(p=>({...p,w:0,h:0})))
  Object.assign(o,r)
  o.points=ps.map(p=>[(p.x-r.x)/(r.w||1),(p.y-r.y)/(r.h||1)])
  return o
}
function attachment(p){
  const target=pick(p,connectable)
  if(!target)return null
  const ds=ports(target).map(q=>dist(p,q))
  return {id:target.id,side:ds.indexOf(Math.min(...ds))}
}
function branch(parent){
  const siblings=objects.filter(o=>o.parent===parent.id)
  const child=base('mind',parent.x+parent.w+115,parent.y+siblings.length*102,172,64,{fill:'#f0ecff',kind:'round',stroke:accent,parent:parent.id})
  while(objects.some(o=>o.type==='mind'&&inside(center(child),o)))child.y+=100
  const line=pathTo(base('arrow',0,0,1,1,{kind:'curve',stroke:accent,attach:[{id:parent.id,side:1},{id:child.id,side:3}]}),[ports(parent)[1],ports(child)[3]])
  insert([line,child]);select([child]);beginEdit(child)
}
function expanded(list){
  const set=new Set(list)
  for(const a of set){
    if(a.group)objects.filter(o=>o.group===a.group).forEach(o=>set.add(o))
    if(a.type==='frame')objects.filter(o=>o.type!=='frame'&&inside(center(bounds([o])),a)).forEach(o=>set.add(o))
  }
  for(const o of objects)if(o.attach?.length===2&&o.attach.every(v=>v&&set.has(byId(v.id))))set.add(o)
  return objects.filter(o=>set.has(o))
}
function remove(){
  const gone=selected().filter(o=>!o.locked)
  if(!gone.length)return
  for(const o of objects)if(o.attach?.some(a=>a&&gone.includes(byId(a.id)))){
    pathTo(o,points(o));o.attach=o.attach.map(a=>a&&gone.includes(byId(a.id))?null:a)
  }
  objects=objects.filter(o=>!gone.includes(o));selection.clear();commit()
}
function copy(){
  const list=expanded(selected())
  clip=structuredClone(list);pasteCount=0
  clip.forEach((o,i)=>{
    if(o.type!=='arrow')return
    pathTo(o,points(list[i]))
    if(o.attach)o.attach=o.attach.map(a=>a&&list.includes(byId(a.id))?a:null)
  })
}
function paste(){
  if(!clip.length)return
  const list=structuredClone(clip),ids=new Map(),d=++pasteCount*24/view.z
  for(const o of list){ids.set(o.id,uid());if(o.group&&!ids.has(o.group))ids.set(o.group,uid())}
  for(const o of list){
    o.x+=d;o.y+=d;o.id=ids.get(o.id);o.locked=false
    if(o.group)o.group=ids.get(o.group)
    if(o.parent)o.parent=ids.get(o.parent)
    for(const a of o.attach||[])if(a&&ids.has(a.id))a.id=ids.get(a.id)
  }
  insert(list)
}
function setTool(t){
  hideMenu();tool=t;hover=null;selection.clear()
  updateTools();refreshFormat();draw()
}
function updateTools(){
  const active=pens.includes(tool)?'pen':toolbar.some(x=>x?.[0]===tool)?tool:'more'
  for(const b of tools.querySelectorAll('button')){
    const yes=b.dataset.tool===active
    b.classList.toggle('active',yes);b.setAttribute('aria-pressed',String(yes))
    if(b.dataset.tool==='pen')b.innerHTML=icon(pens.includes(tool)?tool:'pen')
  }
  board.style.cursor=space||tool==='hand'?'grab':tool==='select'?'default':tool==='text'?'text':'crosshair'
}
function positionEditor(){
  const {o,index}=editing
  const frame=o.type==='frame',z=view.z,r=cellBox(o,index)
  const l=layout(ctx,o,editor.value,index)
  if(o.type==='text')o.h=Math.max(l.total+3,o.size*1.28+3)
  const p=screen(r)
  Object.assign(editor.style,{
    left:p.x+'px',top:(frame?p.y-29:p.y)+'px',width:(frame?Math.max(160,o.w*z):r.w)+'px',
    height:(frame?26:r.h)+'px',font:font(o,frame?15:l.size),lineHeight:frame?'24px':l.lh+'px',
    textAlign:frame?'left':l.align,color:o.color,padding:frame?'0 5px':(l.y-r.y)+'px '+(l.x-r.x)+'px 0',
    transform:'scale('+(frame?1:z)+')',background:frame?'#fff':'transparent'
  })
}
function beginEdit(o,index,created=false){
  if(!editable(o)||o.locked)return
  if(editing)finishEdit()
  hideMenu();selection=new Set([o.id])
  if(o.type==='table')index??=0
  editing={o,index,created,initial:o.type==='table'?o.cells[index]:o.text}
  editor.value=editing.initial;editor.hidden=false;format.hidden=true
  draw();editor.focus({preventScroll:true});editor.select()
}
function finishEdit(cancel=false){
  if(!editing)return
  const {o,index,created,initial}=editing
  const value=cancel?initial:editor.value
  editing=null;editor.hidden=true
  if(o.type==='text')o.h=layout(ctx,o,value).total+3
  if(o.type==='table')o.cells[index]=value
  else o.text=value
  if((created&&cancel)||(o.type==='text'||o.type==='comment')&&!value.trim()){
    objects=objects.filter(a=>a!==o);selection.clear()
  }
  if(created&&!objects.includes(o))sync()
  else if(created||value!==initial||!objects.includes(o))commit()
  else sync()
}
editor.oninput=draw
editor.onblur=()=>finishEdit()
editor.onkeydown=e=>{
  e.stopPropagation()
  const {o,index}=editing
  if(e.key==='Escape'){e.preventDefault();finishEdit(true);return}
  if(e.key==='Enter'&&(e.ctrlKey||e.metaKey||!e.shiftKey&&['frame','mind','table','note','comment','card','shape'].includes(o.type))){
    e.preventDefault();finishEdit()
  }
  if(e.key==='Tab'&&['table','mind','note'].includes(o.type)){
    e.preventDefault();finishEdit()
    if(o.type==='table')beginEdit(o,(index+(e.shiftKey?-1:1)+o.cells.length)%o.cells.length)
    if(o.type==='mind')branch(o)
    if(o.type==='note')createItem('note',{x:o.x+1.5*o.w+16,y:o.y+o.h/2})
  }
}

function createItem(t,p,r){
  const dims={note:[180,180],shape:[170,120],frame:[640,640/(ratio||16/9)],table:[450,180],card:[235,110],text:[250,38],comment:[215,80],mind:[190,72],emoji:[96,96]}
  const [w,h]=dims[t]
  if(!r)r={x:p.x-(t==='text'?0:w/2),y:p.y-(t==='text'?h*.42:h/2),w,h}
  const o=base(t,r.x,r.y,r.w,r.h)
  if(t==='note')Object.assign(o,{fill:noteColor,size:24})
  if(t==='frame')o.text='Фрейм '+(objects.filter(a=>a.type==='frame').length+1)
  if(t==='table')Object.assign(o,{cols:3,rows:3,cells:Array(9).fill(''),size:17,stroke:'#b2b5c8'})
  if(t==='card')Object.assign(o,{align:'left',size:18,stroke:accent})
  if(t==='comment')Object.assign(o,{align:'left',size:16})
  if(t==='emoji')Object.assign(o,{text:emoji,size:Math.min(500,o.h*.65)})
  if(t==='text')o.size=26
  if(t==='shape')o.kind=kind
  if(t==='mind')Object.assign(o,{kind:'round',stroke:accent,fill:'#ebe7ff',bold:true})
  objects.push(o);setTool('select');selection.add(o.id)
  if(['note','text','card','mind','comment'].includes(t))beginEdit(o,undefined,true)
  else commit()
}
function smartShape(o){
  const ps=points(o),span=Math.max(o.w,o.h)
  if(span<15)return
  if(dist(ps[0],ps.at(-1))>span*.32){
    if(ps.every(p=>segment(p,ps[0],ps.at(-1))<span*.1)){
      o.type='arrow';o.kind='line';pathTo(o,[ps[0],ps.at(-1)])
    }
    return
  }
  const near=pt=>ps.some(p=>dist(p,pt)<span*.1)
  o.kind=corners(o).every(near)?'rect':ports(o).every(near)&&ps.every(p=>Math.abs(p.x-center(o).x)/o.w+Math.abs(p.y-center(o).y)/o.h<.63)?'diamond':'ellipse'
  o.type='shape';o.fill=transparent;delete o.points
}
function pos(e){return {x:e.clientX,y:e.clientY}}
function snapped(p){return snap?{x:Math.round(p.x/24)*24,y:Math.round(p.y/24)*24}:p}
function updateFigure(g,p,shift){
  const t=g.tool,a=g.start
  let b=snapped(p)
  if(t==='arrow'){
    if(shift){
      const theta=Math.round(Math.atan2(b.y-a.y,b.x-a.x)*4/Math.PI)*Math.PI/4
      b={x:a.x+dist(a,b)*Math.cos(theta),y:a.y+dist(a,b)*Math.sin(theta)}
    }
    hover=pick(b,connectable)
    const dest=attachment(b)
    g.o.attach=[g.attach,dest?.id===g.attach?.id?null:dest]
    pathTo(g.o,[a,b]);return
  }
  const k=shift?1:t==='frame'?ratio:0
  if(k)b.y=a.y+Math.sign(b.y-a.y||1)*Math.abs(b.x-a.x)/k
  Object.assign(g.o,box(a,b))
}
function startFigure(t,p){
  const a=snapped(p),o=base(t,a.x,a.y,1,1)
  if(t==='shape')o.kind=kind
  if(t==='arrow'){o.kind=connector;o.points=[[0,0],[1,1]]}
  if(t==='note')o.fill=noteColor
  if(t==='table')Object.assign(o,{cols:3,rows:3,cells:Array(9).fill('')})
  if(t==='emoji')o.text=emoji
  objects.push(o)
  return {mode:'figure',o,start:a,tool:t,attach:t==='arrow'?attachment(a):null}
}
function startSelect(e,p){
  let list=selected()
  const i=handles(list).findIndex(a=>dist(a,p)<10/view.z)
  if(i>=0){
    const o=list[0]
    if(list.length===1&&o.type==='arrow')return {mode:'end',o,i,ps:points(o)}
    return {mode:'resize',list,orig:structuredClone(list),r:bounds(list),i,start:p}
  }
  const hitObject=pick(p)
  const multi=e.shiftKey||e.ctrlKey||e.metaKey
  if(!hitObject){
    if(!multi)select()
    return {mode:'marquee',start:p,end:p,prior:selected()}
  }
  const members=hitObject.group?objects.filter(o=>o.group===hitObject.group):[hitObject]
  if(multi){
    const was=selection.has(hitObject.id)
    for(const o of members)was?selection.delete(o.id):selection.add(o.id)
    sync();return null
  }
  if(!selection.has(hitObject.id))select(members)
  if(hitObject.locked)return null
  list=expanded(selected()).filter(o=>!o.locked)
  return {mode:'move',start:p,list,orig:structuredClone(list),ends:list.map(o=>o.type==='arrow'?points(o):null)}
}
function erase(p){
  const o=pick(p,a=>!a.locked&&['pen','marker'].includes(a.type))
  if(o)objects.splice(objects.indexOf(o),1)
  return !!o
}
board.onpointerdown=e=>{
  if(!ready||presenting)return
  e.preventDefault();finishEdit();hideMenu();hideTip()
  board.focus({preventScroll:true});board.setPointerCapture(e.pointerId)
  const s=pos(e),p=world(s)
  if(e.pointerType==='touch'){
    touches.set(e.pointerId,s)
    if(touches.size>=2){
      cancelGesture()
      const [a,b]=[...touches.values()]
      pinch={d:dist(a,b)||1,z:view.z,c:world(center(box(a,b)))}
      return
    }
  }
  if(gesture)return
  if(e.button!==0||tool==='hand'||space){
    board.style.cursor='grabbing';gesture={mode:'pan',s,view:{...view},right:e.button===2}
  }else if(tool==='select')gesture=startSelect(e,p)
  else if(tool==='lasso')gesture={mode:'lasso',ps:[p],start:p}
  else if(tool==='eraser')gesture={mode:'erase',changed:erase(p)}
  else if(tool==='laser'){laser=[{...p,time:performance.now()}];gesture={mode:'laser'}}
  else if(pens.includes(tool)){
    const o=base(tool==='marker'?'marker':'pen',p.x,p.y,0,0,{width:tool==='marker'?size*5:size,stroke:tool==='marker'?highlighter:stroke})
    const ps=[p,{x:p.x+.01,y:p.y+.01}]
    objects.push(pathTo(o,ps));gesture={mode:'ink',o,ps}
  }else gesture=startFigure(tool,p)
  if(gesture){gesture.pointer=e.pointerId;gesture.down=s}
  draw()
}
function moveObjects(g,p){
  let dx=p.x-g.start.x,dy=p.y-g.start.y
  if(snap){
    const a=g.orig[0];dx=Math.round((a.x+dx)/24)*24-a.x;dy=Math.round((a.y+dy)/24)*24-a.y
  }
  g.list.forEach((o,i)=>{
    const a=g.orig[i]
    if(o.type==='arrow'){
      pathTo(o,g.ends[i].map(q=>({x:q.x+dx,y:q.y+dy})))
      o.attach=a.attach?.map(v=>v&&g.list.includes(byId(v.id))?v:null)
    }else{o.x=a.x+dx;o.y=a.y+dy}
  })
}
function resizeObjects(g,p,shift){
  const anchor=corners(g.r)[(g.i+2)%4],q=snapped(p)
  let w=Math.max(10,Math.abs(anchor.x-q.x)),h=Math.max(10,Math.abs(anchor.y-q.y))
  if(shift||g.orig[0].type==='image'||g.orig[0].type==='emoji')h=w*(g.r.h||1)/(g.r.w||1)
  const x=anchor.x-([0,3].includes(g.i)?w:0),y=anchor.y-(g.i<2?h:0)
  const sx=w/(g.r.w||1),sy=h/(g.r.h||1)
  g.list.forEach((o,i)=>{
    const a=g.orig[i]
    o.x=x+(a.x-g.r.x)*sx;o.y=y+(a.y-g.r.y)*sy;o.w=a.w*sx;o.h=a.h*sy
    if(['text','emoji'].includes(o.type))o.size=clamp(Math.round(a.size*sy),6,500)
    if(o.type==='text')o.h=layout(ctx,o,o.text).total+3
  })
}
board.onpointermove=e=>{
  const s=pos(e),p=world(s),g=gesture
  if(touches.has(e.pointerId))touches.set(e.pointerId,s)
  if(pinch&&touches.size>=2){
    const [a,b]=[...touches.values()],m=center(box(a,b))
    const z=clamp(pinch.z*dist(a,b)/pinch.d,.05,8)
    view={z,x:m.x-pinch.c.x*z,y:m.y-pinch.c.y*z};draw();schedule();return
  }
  if(!g){
    if(tool==='arrow'){const prev=hover;hover=pick(p,connectable);if(prev!==hover)draw()}
    if(tool==='select'&&!space&&!presenting){
      const index=handles(selected()).findIndex(a=>dist(a,p)<10/view.z)
      board.style.cursor=index>=0?(index%2?'nesw-resize':'nwse-resize'):pick(p)?'move':'default'
    }
    return
  }
  if(g.pointer!==e.pointerId)return
  if(dist(g.down,s)>3)g.moved=true
  if(!g.moved&&g.mode!=='ink')return
  if(g.mode==='pan'){
    view.x=g.view.x+s.x-g.down.x;view.y=g.view.y+s.y-g.down.y
  }else if(g.mode==='move')moveObjects(g,p)
  else if(g.mode==='resize')resizeObjects(g,p,e.shiftKey)
  else if(g.mode==='end'){
    hover=pick(p,connectable);g.ps[g.i]=p;pathTo(g.o,g.ps)
    g.o.attach??=[null,null];g.o.attach[g.i]=attachment(p)
  }else if(g.mode==='marquee')g.end=p
  else if(g.mode==='lasso')g.ps.push(p)
  else if(g.mode==='laser')laser.push({...p,time:performance.now()})
  else if(g.mode==='figure')updateFigure(g,p,e.shiftKey)
  else if(g.mode==='erase')g.changed=erase(p)||g.changed
  else if(g.mode==='ink'){
    if(dist(p,g.ps.at(-1))*view.z<1)return
    g.ps.push(p);pathTo(g.o,g.ps)
  }
  draw()
}
function inLasso(p,ps){
  let yes=false
  for(let i=0,j=ps.length-1;i<ps.length;j=i++){
    const a=ps[i],b=ps[j]
    if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)yes=!yes
  }
  return yes
}
board.onpointerup=e=>{
  touches.delete(e.pointerId)
  if(touches.size<2)pinch=null
  const g=gesture
  if(!g||g.pointer!==e.pointerId)return
  gesture=null;hover=null;updateTools()
  if(g.mode==='pan'){
    schedule()
    if(!g.moved&&g.right)contextMenu(pos(e))
  }else if(g.mode==='marquee'||g.mode==='lasso'){
    const a=objects.filter(o=>g.moved&&!o.locked&&(g.mode==='lasso'?inLasso(center(bounds([o])),g.ps):inside(center(bounds([o])),box(g.start,g.end))))
    select([...g.prior||[],...a])
  }else if(g.mode==='figure'){
    if(g.tool==='arrow'){
      if(!g.moved)updateFigure(g,{x:g.start.x+155,y:g.start.y},false)
      setTool('select');selection.add(g.o.id);commit()
    }else{
      objects.pop()
      const {x,y,w,h}=g.o
      createItem(g.tool,g.start,g.moved&&w>=10&&h>=10?{x,y,w,h}:null)
    }
  }else if(g.mode==='ink'){
    if(tool==='smart')smartShape(g.o)
    commit()
  }else if(g.mode==='erase'?g.changed:g.mode!=='laser'&&g.moved)commit()
  draw()
}
function cancelGesture(){
  if(gesture&&gesture.mode!=='pan')objects=structuredClone(previous)
  gesture=null;hover=null;updateTools();draw()
}
board.onlostpointercapture=e=>{
  if(gesture?.pointer===e.pointerId)cancelGesture()
}
board.onpointercancel=e=>{touches.delete(e.pointerId);pinch=null;cancelGesture()}
board.oncontextmenu=e=>e.preventDefault()
board.ondblclick=e=>{
  if(tool!=='select'||presenting||editing)return
  const p=world(pos(e)),o=pick(p)
  if(!o){createItem('text',p);return}
  let idx
  if(o.type==='table')idx=clamp(Math.floor((p.y-o.y)*o.rows/o.h),0,o.rows-1)*o.cols+clamp(Math.floor((p.x-o.x)*o.cols/o.w),0,o.cols-1)
  beginEdit(o,idx)
}
board.onwheel=e=>{
  e.preventDefault()
  if(gesture||presenting)return
  hideMenu()
  if(e.shiftKey||(!e.ctrlKey&&Math.abs(e.deltaX)>0)){
    view.x-=e.shiftKey?e.deltaY:e.deltaX;view.y-=e.shiftKey?0:e.deltaY;draw();schedule()
  }else zoom(view.z*Math.exp(-clamp(e.deltaY*(e.deltaMode?20:1),-180,180)*(e.ctrlKey?.008:.0017)),pos(e))
}

const btn=(a,ic,label,cls='')=>'<button class="'+cls+'" data-action="'+esc(a)+'" aria-label="'+esc(label)+'">'+icon(ic)+'</button>'
const row=(a,ic,label,key='',cls='')=>'<button class="row '+cls+'" data-action="'+esc(a)+'">'+(ic?icon(ic):'')+'<span>'+esc(label)+'</span><kbd>'+esc(key)+'</kbd></button>'
const head=s=>'<h3>'+esc(s)+'</h3>'
const chosen=b=>b?'chosen':''
const swatch=color=>'<span class="swatch '+(color===transparent?'blank':'')+'" style="--c:'+esc(color)+'"></span>'
const swatchBtn=(type,label,color)=>'<button data-action="'+type+'" aria-label="'+label+'">'+swatch(color)+(type==='color'?icon('text'):type==='stroke'?icon('pen'):'')+'</button>'
function colors(prop,value,all=true){
  return '<div class="colors">'+palette.slice(0,all?24:12).map(c=>'<button aria-label="'+(c===transparent?'Без заливки':c)+'" class="'+chosen(c===value)+(c===transparent?' blank':'')+'" data-action="paint:'+prop+':'+c+'" style="--c:'+c+'"></button>').join('')+'</div><div class="group"><input type="color" aria-label="Свой цвет" data-prop="'+prop+'" value="'+(value===transparent?'#ffffff':esc(value))+'"> Свой цвет</div>'
}
function tiles(obj,action,value){
  return '<div class="tiles">'+Object.entries(obj).map(([k,v])=>btn(action+':'+k,k,v,chosen(k===value))).join('')+'</div>'
}
function hideMenu(){
  popup.hidden=true;menuName='';anchor?.classList?.remove('on');anchor=null
}
function showMenu(name,element,html,width=244){
  hideMenu();hideTip();menuName=name;anchor=element;anchor?.classList?.add('on')
  popup.innerHTML=html;popup.style.width=width+'px';popup.hidden=false;popup.scrollTop=0
  const p=element.getBoundingClientRect?.()||element
  let x=p.left,y=p.bottom+10
  if(tools.contains(element.nodeType?element:null)){
    x=tools.getBoundingClientRect().right+12;y=p.top-8
    popup.style.maxWidth='calc(100vw - '+(x+10)+'px)'
  }else{
    popup.style.maxWidth=''
    if(y+popup.offsetHeight>innerHeight-10)y=p.top-popup.offsetHeight-10
    if(p.right>innerWidth*.7)x=p.right-popup.offsetWidth
  }
  popup.style.left=clamp(x,10,innerWidth-popup.offsetWidth-10)+'px'
  popup.style.top=clamp(y,10,innerHeight-popup.offsetHeight-10)+'px'
}
function toolClick(t,b){
  if(t==='image'){$('media').click();return}
  if(t==='select'&&tool==='select')t='hand'
  if(t==='more'){
    showMenu(t,b,head('Ещё инструменты')+['mind','table','card','emoji','group','lasso','laser'].map(k=>row('extra:'+k,k,extras[k])).join('')+'<hr>'+row('project','upload','Импорт JSON')+row('keys','keyboard','Горячие клавиши','?'))
    return
  }
  setTool(t)
  if(t==='note')showMenu(t,b,head('Цвет стикера')+colors('note',noteColor,false)+row('bulk','note','Несколько стикеров'))
  if(t==='shape')showMenu(t,b,head('Фигуры')+tiles(shapes,'kind',kind))
  if(t==='arrow')showMenu(t,b,head('Линии и стрелки')+Object.entries(arrows).map(([k,v])=>row('line:'+k,k,v,'',chosen(k===connector))).join(''))
  if(t==='pen')penMenu(b)
  if(t==='frame')showMenu(t,b,head('Фрейм')+['Свободный размер','16 × 9','4 × 3','1 × 1','9 × 16'].map((v,i)=>row('ratio:'+i,'frame',v,ratio===[0,16/9,4/3,1,9/16][i]?'✓':'')).join(''))
}
function thickness(prop,val){
  return '<div class="group">'+[1,2,3,5,8,12].map(n=>'<button style="min-width:24px" aria-label="Толщина '+n+'" data-action="'+prop+':'+n+'" class="'+chosen(val===n)+'"><span style="width:'+n+'px;height:'+n+'px;border-radius:50%;background:currentColor"></span></button>').join('')+'</div>'
}
function penMenu(b){
  showMenu('pen',b,head(nameOf(tool)) + tiles(Object.fromEntries([...pens,'eraser','lasso'].map(t=>[t,nameOf(t)])),'penType',tool)+thickness('size',size)+colors('ink',tool==='marker'?highlighter:stroke))
}
function refreshFormat(){
  const list=selected(),o=list[0]
  format.innerHTML=''
  if(!o||editing){format.hidden=true;return}
  let h=''
  if(list.some(x=>x.locked))h=btn('unlock','unlock','Разблокировать')
  else{
    if(list.length===1){
      if(o.type==='mind')h+=btn('branch','plus','Добавить ветвь')
      if(o.type==='table')h+=btn('tableSize','table','Строки и столбцы')
      if(['note','table','shape','frame','card','mind','comment'].includes(o.type))h+=swatchBtn('fill','Заливка',o.fill)
      if(isPath(o)||['shape','mind','card','table'].includes(o.type))h+=swatchBtn('stroke','Контур',o.stroke)
      if(editable(o)&&o.type!=='frame'){
        h+=swatchBtn('color','Цвет текста',o.color)
        h+='<select aria-label="Размер текста" id="fontSize">'+[...new Set([10,12,14,16,18,20,24,28,32,36,48,64,80,96,o.size])].sort((a,b)=>a-b).map(n=>'<option '+(o.size===n?'selected':'')+'>'+n+'</option>').join('')+'</select>'
        h+=btn('bold','bold','Жирный',chosen(o.bold))+btn('italic','italic','Курсив',chosen(o.italic))+btn('align',(o.align|| (o.type==='text'?'left':'center'))==='left'?'align':'center','Выравнивание')
      }
      if(editable(o))h+=btn('edit','pen','Редактировать')
    }else h+=btn('group','group',o.group?'Разгруппировать':'Сгруппировать')+btn('arrange','align','Выровнять')
    h+=(h?'<i></i>':'')+btn('copyNew','copy','Дублировать')+btn('delete','trash','Удалить')+btn('object','dots','Другие действия')
  }
  format.innerHTML=h
}
function positionFormat(){
  const list=selected()
  format.hidden=!list.length||!!editing||!!gesture||!!presenting
  if(format.hidden)return
  const r=bounds(list),p=screen(r),x=screen(center(r)).x
  if(p.y>innerHeight||p.x>innerWidth||p.y+r.h*view.z<0||p.x+r.w*view.z<0){format.hidden=true;return}
  const min=innerWidth>580?86:65
  let y=p.y-(list[0].type==='frame'?82:58)
  if(y<76)y=Math.min(innerHeight-110,p.y+r.h*view.z+14)
  format.style.left=clamp(x-format.offsetWidth/2,min,innerWidth-format.offsetWidth-8)+'px'
  format.style.top=clamp(y,8,innerHeight-56)+'px'
}
function objectRows(){
  const list=selected()
  if(list.some(o=>o.locked))return row('unlock','unlock','Разблокировать')
  return row('front','layers','На передний план')+row('back','layers','На задний план')+row('lock','lock','Заблокировать')+row('wrapFrame','frame','Поместить во фрейм')
}
function contextMenu(p){
  const o=pick(world(p))
  if(!selection.has(o?.id))select(o?[o]:[])
  const h=o?objectRows()+'<hr>'+row('copyNew','copy','Дублировать','Ctrl D')+row('delete','trash','Удалить','Del'):row('quick:note','note','Добавить стикер','N')+row('quick:text','text','Добавить текст','T')+row('quick:shape','shape','Добавить фигуру','S')+(clip.length?row('paste','copy','Вставить','Ctrl V'):'')+'<hr>'+row('all','select','Выделить всё','Ctrl A')+row('fit','fit','Показать всё','Shift 1')
  showMenu('context',{left:p.x,right:p.x,top:p.y,bottom:p.y},h)
}
function searchMenu(b,layers=false){
  const name=layers?'Слои и фреймы':'Поиск по доске'
  showMenu(layers?'layers':'search',b,head(name)+'<input id="query" type="search" placeholder="Поиск" aria-label="Поиск"><div id="results"></div>',296)
  const q=$('query')
  function results(){
    const filter=q.value.toLowerCase()
    const list=objects.slice().reverse().filter(o=>layers||o.text||o.cells)
    if(layers)list.sort((a,b)=>(b.type==='frame')-(a.type==='frame'))
    $('results').innerHTML=list.filter(o=>(o.text+' '+nameOf(o.type)+' '+(o.cells||[]).join(' ')).toLowerCase().includes(filter)).map(o=>row('locate:'+objects.indexOf(o),o.type,o.text||o.cells?.join(' ').trim()||nameOf(o.type),o.locked?'🔒':'')).join('')||'<div class="muted">'+(objects.length?'Ничего не найдено':'Доска пока пустая')+'</div>'
  }
  results();q.oninput=results;q.focus()
  q.onkeydown=e=>{if(e.key==='Enter')$('results').firstElementChild?.click()}
}
function change(props){
  for(const o of selected()){
    if(o.locked)continue
    Object.assign(o,props)
    if(o.type==='text')o.h=layout(ctx,o,o.text).total+3
  }
  commit()
}
function template(n,lines){
  const p=world(mid()),list=[]
  const add=(...args)=>{const o=base(...args);list.push(o);return o}
  if(n==='bulk'){
    lines.forEach((s,i)=>add('note',p.x+i%4*200,p.y+Math.floor(i/4)*200,180,180,{fill:noteColor,text:s,size:24}))
  }else if(n==='flow'){
    const nodes=['Старт','Решение','Результат'].map((s,i)=>add('shape',p.x+i*270,p.y,170,110,{text:s,kind:i===1?'diamond':'round',stroke:accent,fill:'#f2efff'}))
    for(let i=0;i<2;i++)pathTo(add('arrow',0,0,1,1,{kind:'arrow',attach:[{id:nodes[i].id,side:1},{id:nodes[i+1].id,side:3}]}),[ports(nodes[i])[1],ports(nodes[i+1])[3]])
  }else{
    const names=n==='kanban'?['Задачи','В работе','Готово']:['Что получилось','Что улучшить','План действий']
    names.forEach((s,i)=>{
      const x=p.x+i*294
      add('frame',x,p.y,276,410,{text:s})
      add('text',x+20,p.y+18,240,32,{size:21,bold:true,text:s})
      add('note',x+48,p.y+80,180,180,{fill:palette[[1,10,8][i]]})
    })
  }
  if(!list.length)return
  const c=center(bounds(list))
  for(const o of list){o.x+=p.x-c.x;o.y+=p.y-c.y}
  insert(list);fit(list)
}
function tableSize(a){
  const o=selected()[0],cols=clamp(o.cols+(a==='col'?1:a==='lessCol'?-1:0),1,50),rows=clamp(o.rows+(a==='row'?1:a==='lessRow'?-1:0),1,50)
  const cells=Array.from({length:cols*rows},(_,i)=>i%cols<o.cols?o.cells[Math.floor(i/cols)*o.cols+i%cols]||'':'')
  change({cells,w:o.w*cols/o.cols,h:o.h*rows/o.rows,cols,rows})
}

function action(code,b){
  const [a,v,c]=code.split(':'),list=selected(),o=list[0],source=anchor
  const keep=popup.contains(b)?anchor:b
  if(menuName===code){hideMenu();return}
  hideMenu();hideTip()
  const show=(html,w)=>showMenu(code,keep,html,w)
  switch(a){
    case 'boards':openLibrary();break
    case 'newBoard':newBoardForm();break
    case 'menu':show(head(title)+row('boards','boards','Мои доски')+row('newBoard','plus','Создать доску')+'<hr>'+row('rename','pen','Переименовать')+row('project','upload','Импорт JSON')+row('export','download','Экспорт')+'<hr>'+row('grid','grid','Сетка и фон')+row('mini','map','Мини-карта',mini?'✓':'')+row('keys','keyboard','Горячие клавиши','?')+'<hr>'+row('clear','trash','Очистить доску','','danger'));break
    case 'rename':{
      show(head('Название доски')+'<input type="text" maxlength="100" id="newTitle"><div class="group"><button data-action="saveTitle" class="primary">Готово</button></div>')
      const input=$('newTitle');input.value=title;input.select();input.onkeydown=e=>{if(e.key==='Enter')action('saveTitle',input)};break
    }
    case 'saveTitle':rename($('newTitle').value);save();break
    case 'clear':show(head('Очистить доску?')+'<div class="group"><button data-action="close">Отмена</button><button class="danger" data-action="confirmClear">Очистить</button></div>');break
    case 'confirmClear':objects=[];selection.clear();commit();fit();break
    case 'search':case 'layers':searchMenu(keep,a==='layers');break
    case 'locate':{const item=objects[+v];setTool('select');select([item]);focusBox(bounds([item]),100,1.4);schedule();break}
    case 'export':show(head('Экспорт')+row('png','image','Изображение PNG')+row('json','file','Файл доски JSON')+'<hr>'+row('project','upload','Импорт JSON')+(list.length?row('portion','select','Выделение в PNG'):''));break
    case 'png':case 'portion':exportPNG(a==='portion'?list:objects);break
    case 'json':download(new Blob([JSON.stringify(model())],{type:'application/json'}),'json');break
    case 'project':$('project').click();break
    case 'grid':show(head('Сетка и фон')+['Клетка','Точки','Без сетки'].map((s,i)=>row('gridSet:'+i,['grid','dots','rect'][i],s,grid===['squares','dots','off'][i]?'✓':'')).join('')+'<hr>'+row('snap','fit','Привязка к сетке',snap?'✓':'')+'<hr>'+head('Цвет фона')+'<div class="colors">'+['#fafbfe','#ffffff','#fffbee','#eff9f6','#edf4ff','#f4f0ff'].map(k=>'<button aria-label="'+k+'" class="'+chosen(k===paper)+'" style="--c:'+k+'" data-action="paper:'+k+'"></button>').join('')+'</div>');break
    case 'paper':paper=v;draw();save();break
    case 'gridSet':grid=['squares','dots','off'][+v];draw();save();break
    case 'snap':snap=!snap;save();break
    case 'mini':mini=!mini;$('map').hidden=!mini;draw();save();break
    case 'zoom':show([25,50,75,100,150,200,400].map(n=>row('zoomTo:'+n,'',n+'%',Math.round(view.z*100)===n?'✓':'')).join('')+'<hr>'+row('fit','fit','Показать всё')+row('mini','map','Мини-карта',mini?'✓':''),194);break
    case 'zoomTo':zoom(+v/100);break
    case 'plus':zoom(view.z*1.25);break
    case 'minus':zoom(view.z/1.25);break
    case 'fit':fit();break
    case 'fullscreen':(document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(()=>toast('Полноэкранный режим недоступен'));break
    case 'undo':case 'redo':travel(a==='undo');break
    case 'present':present();break
    case 'next':case 'prev':showSlide(a==='next'?1:-1);break
    case 'exit':stopShow();break
    case 'kind':kind=v;break
    case 'line':connector=v;break
    case 'ratio':ratio=[0,16/9,4/3,1,9/16][+v];break
    case 'penType':setTool(v);if(['pen','marker','smart'].includes(v))penMenu(source);break
    case 'size':size=+v;penMenu(source);break
    case 'paint':
      if(v==='note')noteColor=c
      else if(v==='ink'){if(tool==='marker')highlighter=c;else stroke=c}
      else change({[v]:c})
      break
    case 'bulk':show(head('По одному стикеру на строку')+'<textarea id="bulk" style="width:100%;height:130px;resize:vertical" aria-label="Список стикеров"></textarea><div class="group"><button class="primary" data-action="makeNotes">Добавить</button></div>',290);$('bulk').focus();break
    case 'makeNotes':template('bulk',$('bulk').value.split('\n').map(s=>s.trim()).filter(Boolean));break
    case 'extra':
      if(v==='emoji')show(head('Эмодзи')+'<div class="tiles">'+Array.from('👍👎👏🙌😀😍🤔🥳💡🔥🚀🎯✅❌⭐❤️👀💜⚡📌'.replace('️','')).map(s=>'<button data-action="emoji:'+s+'">'+s+'</button>').join('')+'</div>')
      else if(v==='group')show(head('Шаблоны')+row('template:kanban','table','Канбан')+row('template:retro','note','Ретроспектива')+row('template:flow','mind','Блок-схема'))
      else setTool(v)
      break
    case 'template':template(v);break
    case 'emoji':emoji=v;setTool('emoji');break
    case 'quick':createItem(v,world({x:source.left,y:source.top}));break
    case 'branch':branch(o);break
    case 'tableSize':show(row('table:row','plus','Добавить строку')+row('table:col','plus','Добавить столбец')+row('table:lessRow','minus','Убрать нижнюю строку')+row('table:lessCol','minus','Убрать правый столбец'));break
    case 'table':tableSize(v);break
    case 'color':case 'stroke':case 'fill':show((a==='stroke'&&o.type!=='card'?thickness('width',o.width):'')+colors(a,o[a]));break
    case 'width':change({width:+v});break
    case 'edit':beginEdit(o);break
    case 'bold':case 'italic':change({[a]:!o[a]});break
    case 'align':change({align:(o.align||(o.type==='text'?'left':'center'))==='left'?'center':'left'});break
    case 'group':change({group:o.group?null:uid()});break
    case 'arrange':show(['Слева','По центру','Справа','Сверху','По середине','Снизу'].map((s,i)=>row('arr:'+i,'align',s)).join(''));break
    case 'arr':{
      const r=bounds(list),axis=v<3?'x':'y',d=v<3?'w':'h'
      for(const item of list)item[axis]=r[axis]+(r[d]-item[d])*(+v%3)/2
      commit();break
    }
    case 'copyNew':copy();paste();break
    case 'paste':paste();break
    case 'delete':remove();break
    case 'all':setTool('select');select(objects.filter(o=>!o.locked));break
    case 'object':show(objectRows());break
    case 'lock':change({locked:true});select();break
    case 'unlock':list.forEach(item=>item.locked=false);commit();break
    case 'front':case 'back':{
      const other=objects.filter(o=>!selection.has(o.id))
      objects=a==='front'?[...other,...list]:[...list,...other];commit();break
    }
    case 'wrapFrame':{
      const r=bounds(list);createItem('frame',r,{x:r.x-32,y:r.y-32,w:r.w+64,h:r.h+64});break
    }
    case 'keys':show(head('Горячие клавиши')+toolbar.filter(Boolean).map(([k,s,key])=>[s,key]).concat([['Перемещение','Пробел + мышь'],['Выделить всё','Ctrl A'],['Дублировать','Ctrl D'],['Группировать','Ctrl G'],['Отмена / повтор','Ctrl Z / Ctrl Y'],['Редактировать','Enter'],['Новая ветвь карты','Tab'],['Показать всё','Shift 1'],['Масштаб 100%','Ctrl 0'],['Выход из режима','Esc']]).map(([s,k])=>'<div class="keys">'+s+'<kbd>'+k+'</kbd></div>').join(''),290);break
  }
}
function present(){
  const slides=objects.filter(o=>o.type==='frame')
  if(!slides.length)slides.push(bounds(objects)||{...world({x:0,y:0}),w:innerWidth/view.z,h:innerHeight/view.z})
  presenting={slides,i:0,old:{...view}}
  $('ui').hidden=true;$('slides').hidden=false;board.style.cursor='default';showSlide(0)
}
function showSlide(d){
  const s=presenting
  s.i=clamp(s.i+d,0,s.slides.length-1)
  $('counter').textContent=(s.i+1)+' / '+s.slides.length
  $('slides').querySelector('[data-action=prev]').disabled=!s.i
  $('slides').querySelector('[data-action=next]').disabled=s.i===s.slides.length-1
  focusBox(s.slides[s.i],64,8)
}
function stopShow(){
  view=presenting.old;presenting=null;$('ui').hidden=false;$('slides').hidden=true;updateTools();draw();schedule()
}
function download(blob,ext){
  const link=document.createElement('a')
  link.download=title.replace(/[\\/:*?"<>|]/g,'-')+'.'+ext;link.href=URL.createObjectURL(blob);link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
async function exportPNG(list){
  try{
    await Promise.all(list.filter(o=>o.type==='image').map(o=>{
      let image=images.get(o.src)
      if(!image){image=new Image();images.set(o.src,image);image.src=o.src}
      return image.decode()
    }))
  }catch{toast('Одно из изображений не загрузилось. Проверьте доску перед экспортом.');return}
  const r=bounds(list)||{...world({x:0,y:0}),w:innerWidth/view.z,h:innerHeight/view.z}
  const out=document.createElement('canvas'),z=Math.min(2,6000/(r.w+80),6000/(r.h+80))
  out.width=Math.ceil((r.w+80)*z);out.height=Math.ceil((r.h+80)*z)
  const c=out.getContext('2d')
  c.fillStyle=paper;c.fillRect(0,0,out.width,out.height)
  c.translate((40-r.x)*z,(40-r.y)*z);c.scale(z,z)
  for(const frame of [true,false])for(const o of list)if((o.type==='frame')===frame)paint(c,o,z,true)
  out.toBlob(b=>b?download(b,'png'):toast('Ошибка экспорта'))
}
async function addImages(files,p=world(mid())){
  const destination=currentId
  const list=[]
  for(const file of files){
    if(!file.type.startsWith('image/'))continue
    try{
      const src=await new Promise((ok,fail)=>{const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=fail;reader.readAsDataURL(file)})
      const img=new Image();img.src=src;await img.decode();images.set(src,img)
      const scale=Math.min(1,560/img.naturalWidth,440/img.naturalHeight)
      const w=img.naturalWidth*scale,h=img.naturalHeight*scale
      list.push(base('image',p.x-w/2,p.y-h/2,w,h,{src}))
      p.x+=36;p.y+=36
    }catch{toast('Не удалось прочитать изображение')}
  }
  if(list.length&&ready&&currentId===destination)insert(list)
}
$('project').onchange=e=>{
  const file=e.target.files[0];e.target.value=''
  if(file)previewImport(file)
}
$('media').onchange=e=>{addImages([...e.target.files]);e.target.value=''}
board.ondragover=e=>e.preventDefault()
board.ondrop=e=>{
  e.preventDefault()
  if(presenting||gesture)return
  const files=[...e.dataTransfer.files]
  const json=files.find(f=>/\.json$/i.test(f.name))
  if(json)previewImport(json)
  else addImages(files,world(pos(e)))
}
$('map').onclick=e=>{
  const r=$('map').getBoundingClientRect(),{z,dx,dy}=mapView
  view.x=innerWidth/2-((e.clientX-r.left)*384/r.width-dx)*view.z/z
  view.y=innerHeight/2-((e.clientY-r.top)*240/r.height-dy)*view.z/z;draw();schedule()
}

function hideTip(){clearTimeout(tipTimer);$('tip').hidden=true}
document.addEventListener('pointerover',e=>{
  const b=e.target.closest('button[aria-label]')
  hideTip()
  if(!b||e.pointerType==='touch'||gesture)return
  tipTimer=setTimeout(()=>{
    const tip=$('tip'),r=b.getBoundingClientRect()
    tip.innerHTML=esc(b.ariaLabel)+(b.dataset.key?'<kbd>'+esc(b.dataset.key)+'</kbd>':'')
    tip.hidden=false
    const left=tools.contains(b)
    tip.style.left=clamp(left?r.right+16:r.left+(r.width-tip.offsetWidth)/2,6,innerWidth-tip.offsetWidth-6)+'px'
    tip.style.top=(left?r.top+(r.height-tip.offsetHeight)/2:r.top>innerHeight/2?r.top-tip.offsetHeight-10:r.bottom+10)+'px'
  },520)
})
document.addEventListener('pointerout',hideTip)
document.addEventListener('pointerdown',e=>{
  hideTip()
  if(!popup.contains(e.target)&&!anchor?.contains?.(e.target)&&e.target!==board)hideMenu()
})
document.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(!b||!ready||gesture)return
  if(b.dataset.tool){
    if(anchor===b&&menuName)hideMenu()
    else toolClick(b.dataset.tool,b)
  }else if(b.dataset.action)action(b.dataset.action,b)
})
document.addEventListener('change',e=>{
  if(e.target.dataset.prop)action('paint:'+e.target.dataset.prop+':'+e.target.value,e.target)
  if(e.target.id==='fontSize')change({size:+e.target.value})
})
const toolButton=t=>tools.querySelector('[data-tool="'+t+'"]')
function hotkey(a){action(a,document.querySelector('[data-action="'+a+'"]')||$('title'))}
document.addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]'))return
  if(presenting){
    if(e.key==='Escape')stopShow()
    else if(['ArrowRight','ArrowDown','Space','Enter'].includes(e.code))showSlide(1)
    else if(['ArrowLeft','ArrowUp'].includes(e.code))showSlide(-1)
    else return
    e.preventDefault();return
  }
  if(e.key==='Escape'){
    if(gesture)cancelGesture()
    if(!popup.hidden)hideMenu()
    else setTool('select')
    board.focus();return
  }
  if(!ready||gesture||e.target.matches('input,textarea,select'))return
  const key=e.code.replace('Key',''),mod=e.ctrlKey||e.metaKey
  if(key==='Space'){space=true;board.style.cursor='grab';e.preventDefault();return}
  if(mod){
    const command={Z:e.shiftKey?'redo':'undo',Y:'redo',A:'all',D:'copyNew',F:'search',G:'group',S:'json',Digit0:'zoomTo:100',Equal:'plus',Minus:'minus'}[key]
    if(command){
      e.preventDefault()
      if(!['group','copyNew'].includes(command)||selection.size)hotkey(command)
    }
    return
  }
  const o=selected()[0]
  if(o&&key.startsWith('Arrow')){
    const delta=e.shiftKey?10:1
    for(const obj of expanded(selected()).filter(v=>!v.locked)){
      obj.x+=delta*((key==='ArrowRight')-(key==='ArrowLeft'))
      obj.y+=delta*((key==='ArrowDown')-(key==='ArrowUp'))
    }
    commit();e.preventDefault();return
  }
  if(key==='Delete'||key==='Backspace'){e.preventDefault();remove();return}
  if(key==='Enter'&&o){e.preventDefault();beginEdit(o);return}
  if(key==='Tab'&&o?.type==='mind'&&!o.locked){e.preventDefault();branch(o);return}
  if(key==='Digit1'&&e.shiftKey){fit();return}
  if(key==='Slash'){hotkey('keys');return}
  if(key==='Minus'||key==='Equal'){hotkey(key==='Minus'?'minus':'plus');return}
  const item=toolbar.find(x=>x?.[2]===key)
  if(item&&!e.altKey&&!e.repeat){
    e.preventDefault()
    if(key==='V')setTool('select')
    else toolClick(item[0],toolButton(item[0]))
  }
})
window.addEventListener('keyup',e=>{if(e.code==='Space'){space=false;updateTools()}})
window.addEventListener('blur',()=>{space=false;updateTools()})
function nativeInput(e){return document.querySelector('dialog[open]')||presenting||editing||e.target.matches('input,textarea,select')}
for(const name of ['copy','cut'])document.addEventListener(name,e=>{
  if(nativeInput(e)||!selection.size)return
  e.preventDefault();copy()
  e.clipboardData.setData('text/plain',selected().map(o=>o.text).join('\n')||'FlyBoard')
  e.clipboardData.setData('application/x-flyboard','local')
  if(name==='cut')remove()
})
document.addEventListener('paste',e=>{
  if(nativeInput(e))return
  const d=e.clipboardData
  if(d.files.length)addImages(d.files)
  else if(d.getData('application/x-flyboard')&&clip.length)paste()
  else if(d.getData('text/plain')){
    const p=world(mid()),o=base('text',p.x-160,p.y-18,320,36,{text:d.getData('text/plain')})
    o.h=layout(ctx,o,o.text).total+3;insert([o])
  }else paste()
  e.preventDefault()
})
window.addEventListener('pagehide',()=>{
  clearTimeout(saveTimer)
  if(presenting)view=presenting.old
  if(editing)finishEdit()
  if(!gesture&&saveTimer)save()
  cachePendingWrite()
})
window.addEventListener('resize',resize)
for(const el of document.querySelectorAll('[data-icon]'))el.innerHTML=icon(el.dataset.icon)
tools.innerHTML=toolbar.map(entry=>{
  if(!entry)return '<i></i>'
  const [k,s,key]=entry
  return '<button class="'+(submenus.includes(k)?'sub':'')+'" data-key="'+key+'" data-tool="'+k+'" aria-label="'+s+'">'+icon(k)+'</button>'
}).join('')
resize();updateTools();
window.addEventListener('DOMContentLoaded',restore)
