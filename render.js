'use strict'
const $ = id => document.getElementById(id)
const board = $('board'), ctx = board.getContext('2d'), editor = $('editor')
const accent = '#6447f5', ink = '#242539', transparent = 'transparent'
const clamp = (x,l,h) => Math.min(h,Math.max(l,x))
const dist = (p,q) => Math.hypot(p.x-q.x,p.y-q.y)
const center = r => ({x:r.x+r.w/2,y:r.y+r.h/2})
const inside = (p,r,t=0) => p.x>=r.x-t && p.x<=r.x+r.w+t && p.y>=r.y-t && p.y<=r.y+r.h+t
const box = (a,b) => ({x:Math.min(a.x,b.x),y:Math.min(a.y,b.y),w:Math.abs(a.x-b.x),h:Math.abs(a.y-b.y)})
const at = (r,u,v) => ({x:r.x+u*r.w,y:r.y+v*r.h})
const byId = id => objects.find(o=>o.id===id)
const selected = () => objects.filter(o=>selection.has(o.id))
const corners = r => [at(r,0,0),at(r,1,0),at(r,1,1),at(r,0,1)]
const connectable = o => ['shape','note','card','mind','image','text','table'].includes(o.type)
const editable = o => ['shape','note','card','mind','text','comment','frame','table'].includes(o.type)
const ports = r => [at(r,.5,0),at(r,1,.5),at(r,.5,1),at(r,0,.5)]
const isPath = o => ['pen','marker','arrow'].includes(o.type)
const screen = p => ({x:p.x*view.z+view.x,y:p.y*view.z+view.y})
const world = p => ({x:(p.x-view.x)/view.z,y:(p.y-view.y)/view.z})
const mid = () => ({x:innerWidth/2,y:innerHeight/2})
let objects=[], selection=new Set(), view={x:0,y:0,z:1}, grid='squares', paper='#fafbfe', snap=false
let gesture=null, editing=null, presenting=null, laser=[], mini=false, mapView, hover=null
const images=new Map()
let laserFrame=0

function segment(p,a,b){
  const u=b.x-a.x,v=b.y-a.y
  const t=clamp(((p.x-a.x)*u+(p.y-a.y)*v)/(u*u+v*v||1),0,1)
  return dist(p,{x:a.x+u*t,y:a.y+v*t})
}
function points(o){
  return o.points.map(([u,v],i)=>{
    const port=o.attach?.[i], target=port && byId(port.id)
    return target ? ports(target)[port.side] : at(o,u,v)
  })
}
function bounds(list){
  if(!list.length)return null
  let x=Infinity,y=Infinity,x2=-Infinity,y2=-Infinity
  for(const o of list){
    for(const p of o.type==='arrow'?points(o):[o,at(o,1,1)]){
      x=Math.min(x,p.x);y=Math.min(y,p.y);x2=Math.max(x2,p.x);y2=Math.max(y2,p.y)
    }
  }
  return {x,y,w:x2-x,h:y2-y}
}
function route(o){
  const [a,b]=points(o)
  const x=(a.x+b.x)/2
  if(o.kind==='elbow')return [a,{x,y:a.y},{x,y:b.y},b]
  if(o.kind!=='curve')return [a,b]
  return Array.from({length:25},(_,i)=>{
    const t=i/24,s=1-t
    return {x:a.x*s**3+3*s*t*x+b.x*t**3,y:a.y+(b.y-a.y)*t*t*(3-2*t)}
  })
}
function hit(o,p){
  const t=6/view.z
  if(o.type==='frame' && inside(p,{x:o.x,y:o.y-27/view.z,w:o.w,h:27/view.z}))return true
  if(!inside(p,bounds([o]),t+(o.width||0)/2))return false
  if(isPath(o)){
    const ps=o.type==='arrow'?route(o):points(o)
    return ps.some((v,i)=>segment(p,v,ps[i+1]||v)<=t+o.width/2)
  }
  if(o.type==='frame')return !inside(p,o,-t)
  if(o.kind==='ellipse')return Math.hypot((p.x-center(o).x)/(o.w/2+t),(p.y-center(o).y)/(o.h/2+t))<=1
  return true
}
function pick(p,filter=()=>true){
  return objects.findLast(o=>o.type!=='frame'&&filter(o)&&hit(o,p))||objects.findLast(o=>o.type==='frame'&&filter(o)&&hit(o,p))
}
function background(c,w,h){
  c.fillStyle=paper;c.fillRect(0,0,w,h)
  if(grid==='off'||presenting)return
  let step=24*view.z
  while(step<14)step*=2
  while(step>43)step/=2
  const dx=view.x%step,dy=view.y%step
  if(grid==='dots'){
    c.fillStyle='#c2c6d3'
    for(let x=dx;x<w;x+=step)for(let y=dy;y<h;y+=step){
      c.beginPath();c.arc(x,y,1.1,0,Math.PI*2);c.fill()
    }
    return
  }
  c.strokeStyle='rgba(78,93,136,.105)';c.lineWidth=1;c.beginPath()
  for(let x=dx;x<w;x+=step){const n=Math.floor(x)+.5;c.moveTo(n,0);c.lineTo(n,h)}
  for(let y=dy;y<h;y+=step){const n=Math.floor(y)+.5;c.moveTo(0,n);c.lineTo(w,n)}
  c.stroke()
}
function poly(c,ps,closed=false){
  c.beginPath();c.moveTo(ps[0].x,ps[0].y)
  for(const p of ps.slice(1))c.lineTo(p.x,p.y)
  if(closed)c.closePath()
}
function shape(c,o){
  const {x,y,w,h,kind}=o
  c.beginPath()
  if(kind==='ellipse')c.ellipse(x+w/2,y+h/2,w/2,h/2,0,0,Math.PI*2)
  else if(kind==='cylinder'){
    const r=h*.13
    c.ellipse(x+w/2,y+r,w/2,r,0,Math.PI,Math.PI*2)
    c.ellipse(x+w/2,y+h-r,w/2,r,0,0,Math.PI);c.closePath()
  }else if(kind==='star'){
    poly(c,Array.from({length:10},(_,i)=>{
      const r=i%2?.23:.5,t=i*Math.PI/5
      return at(o,.5+r*Math.sin(t),.5-r*Math.cos(t))
    }),true)
  }else{
    const vertices={
      diamond:[[.5,0],[1,.5],[.5,1],[0,.5]],triangle:[[.5,0],[1,1],[0,1]],
      hex:[[.24,0],[.76,0],[1,.5],[.76,1],[.24,1],[0,.5]],
      parallelogram:[[.2,0],[1,0],[.8,1],[0,1]]
    }[kind]
    if(vertices)poly(c,vertices.map(([u,v])=>at(o,u,v)),true)
    else c.roundRect(x,y,w,h,kind==='round'?Math.min(18,h/3):1)
  }
  c.fill();c.stroke()
  if(kind==='cylinder'){c.beginPath();c.ellipse(x+w/2,y+h*.13,w/2,h*.13,0,0,Math.PI);c.stroke()}
}
function font(o,size){return (o.italic?'italic ':'')+(o.bold?'700 ':'400 ')+size+'px "Segoe UI", Arial, sans-serif'}
function wrap(c,value,w){
  const lines=[]
  for(const row of value.split('\n')){
    let line=''
    for(const word of row.split(/(\s+)/)){
      if(line && c.measureText(line+word).width>w){lines.push(line);line=''}
      if(c.measureText(word).width<=w){line+=word;continue}
      for(const ch of word){
        if(line && c.measureText(line+ch).width>w){lines.push(line);line=''}
        line+=ch
      }
    }
    lines.push(line)
  }
  return lines
}
function cellBox(o,index){
  if(o.type!=='table')return o
  const w=o.w/o.cols,h=o.h/o.rows
  return {x:o.x+(index%o.cols)*w,y:o.y+Math.floor(index/o.cols)*h,w,h}
}
function layout(c,o,value,index){
  const r=cellBox(o,index),free=o.type==='text',pad=free?1:Math.min(r.w/8,r.h/8,12)
  const w=Math.max(2,r.w-pad*2)
  let size=o.size||20,lines
  do{
    c.font=font(o,size);lines=wrap(c,value,w)
    if(free||size<=6||lines.length*size*1.28<=r.h-2*pad)break
    size--
  }while(size>0)
  const lh=size*1.28,total=lines.length*lh,align=o.align||(free?'left':'center')
  return {size,lines,lh,total,align,r,x:r.x+pad,w,y:r.y+(free?pad:Math.max(pad,(r.h-total)/2))}
}
function label(c,o,value,index){
  if(!value||editing?.o===o && editing.index===index)return
  c.save()
  const {lines,lh,r,x,w,y,align}=layout(c,o,value,index)
  c.beginPath();c.rect(r.x,r.y,r.w,r.h);c.clip()
  c.textAlign=align;c.textBaseline='middle';c.fillStyle=o.color||ink
  lines.forEach((s,i)=>c.fillText(s,x+(align==='center'?w/2:0),y+lh*(i+.5)))
  c.restore()
}
function arrowhead(c,end,prev,width){
  const t=Math.atan2(end.y-prev.y,end.x-prev.x),d=10+width*1.5
  c.beginPath()
  for(const a of [t-.5,t+.5]){
    c.moveTo(end.x,end.y);c.lineTo(end.x-d*Math.cos(a),end.y-d*Math.sin(a))
  }
  c.stroke()
}
function paint(c,o,z,output=false){
  const {x,y,w,h,type}=o
  c.save()
  c.strokeStyle=o.stroke||ink;c.fillStyle=o.fill||'white';c.lineWidth=o.width||2
  c.lineCap=c.lineJoin='round'
  if(isPath(o)){
    const ps=type==='arrow'?route(o):points(o)
    if(type==='marker')c.globalAlpha=.4
    poly(c,ps);c.stroke()
    if(type==='arrow'&&o.kind!=='line'){
      arrowhead(c,ps.at(-1),ps.at(-2),o.width)
      if(o.kind==='both')arrowhead(c,ps[0],ps[1],o.width)
    }
  }else if(type==='image'){
    let img=images.get(o.src)
    if(!img){img=new Image();images.set(o.src,img);img.onload=draw;img.src=o.src}
    if(img.naturalWidth)c.drawImage(img,x,y,w,h)
  }else if(type==='frame'){
    c.fillRect(x,y,w,h)
    if(!output&&!presenting){
      c.lineWidth=1/z;c.strokeStyle='#b8bdd1';c.strokeRect(x,y,w,h)
      if(editing?.o!==o){c.fillStyle='#60637a';c.font=font(o,14/z);c.fillText(o.text,x,y-8/z,w)}
    }
  }else if(type==='table'){
    const cw=w/o.cols,rh=h/o.rows
    c.fillRect(x,y,w,h);c.fillStyle='#7463df17';c.fillRect(x,y,w,rh)
    c.lineWidth=1;c.beginPath()
    for(let i=0;i<=o.rows;i++){c.moveTo(x,y+rh*i);c.lineTo(x+w,y+rh*i)}
    for(let i=0;i<=o.cols;i++){c.moveTo(x+cw*i,y);c.lineTo(x+cw*i,y+h)}
    c.stroke();o.cells.forEach((s,i)=>label(c,o,s,i))
  }else{
    if(type==='shape'||type==='mind')shape(c,o)
    if(['note','card','comment'].includes(type)){
      c.shadowColor='#25234528';c.shadowBlur=8*z;c.shadowOffsetY=3*z
      c.beginPath();c.roundRect(x,y,w,h,type==='note'?2:12);c.fill();c.shadowColor='transparent'
      if(type==='card'){c.fillStyle=o.stroke;c.fillRect(x+12,y+10,Math.min(w/3,46),4)}
      if(type==='comment'){
        c.beginPath();c.arc(x+5,y+5,9,0,Math.PI*2);c.fillStyle=accent;c.fill()
        c.strokeStyle='white';c.lineWidth=2;c.stroke()
      }
    }
    label(c,o,o.text)
  }
  c.restore()
}
function handles(list){
  if(!list.length||list.some(o=>o.locked))return []
  const o=list[0]
  if(list.length===1 && o.type==='arrow')return points(o)
  return corners(bounds(list))
}
function outline(c,r){
  const a=screen(r)
  c.strokeRect(a.x,a.y,r.w*view.z,r.h*view.z)
}
function decorate(c){
  const list=selected()
  c.save();c.strokeStyle=accent;c.lineWidth=1.5;c.fillStyle='white'
  if(list.length&&!editing){
    const r=bounds(list)
    if(list.length!==1||list[0].type!=='arrow')outline(c,r)
    for(const h of handles(list)){
      const p=screen(h)
      c.beginPath();c.roundRect(p.x-4,p.y-4,8,8,2);c.fill();c.stroke()
    }
  }
  if(hover){
    outline(c,hover)
    for(const pt of ports(hover)){
      const p=screen(pt);c.beginPath();c.arc(p.x,p.y,5,0,Math.PI*2);c.fill();c.stroke()
    }
  }
  if(gesture?.mode==='marquee'||gesture?.mode==='lasso'){
    c.fillStyle='#6346ef15';c.setLineDash([5,4])
    if(gesture.mode==='lasso')poly(c,gesture.ps.map(screen),true)
    else{const r=box(screen(gesture.start),screen(gesture.end));c.beginPath();c.rect(r.x,r.y,r.w,r.h)}
    c.fill();c.stroke()
  }
  c.restore()
  if(laser.length){
    laser=laser.filter(p=>performance.now()-p.time<650)
    if(laser.length){
      c.save();c.strokeStyle='#ff2855';c.shadowColor='#ff3e65';c.shadowBlur=6;c.lineWidth=4;c.lineCap='round'
      poly(c,laser.map(screen));c.stroke();c.restore()
      if(!laserFrame)laserFrame=requestAnimationFrame(()=>{laserFrame=0;draw()})
    }
  }
}
function render(c,z,dx,dy,output=false){
  c.save();c.translate(dx,dy);c.scale(z,z)
  const slide=presenting?.slides[presenting.i]
  if(slide?.type==='frame'){
    c.beginPath();c.rect(slide.x,slide.y,slide.w,slide.h);c.clip()
  }
  for(const frame of [true,false]){
    for(const o of objects){
      if((o.type==='frame')!==frame||frame&&slide&&o!==slide)continue
      const r=bounds([o])
      if(!output && (r.x*z+dx>innerWidth+80||r.y*z+dy>innerHeight+80||(r.x+r.w)*z+dx< -80||(r.y+r.h)*z+dy< -80))continue
      paint(c,o,z,output)
    }
  }
  c.restore()
}
function drawMap(){
  const m=$('map').getContext('2d'),r={...world({x:0,y:0}),w:innerWidth/view.z,h:innerHeight/view.z}
  const all=bounds([...objects,r]),z=Math.min(360/all.w,216/all.h)
  const dx=192-center(all).x*z,dy=120-center(all).y*z
  mapView={z,dx,dy};m.clearRect(0,0,384,240)
  m.save();m.translate(dx,dy);m.scale(z,z)
  for(const o of objects){
    const b=bounds([o]);m.fillStyle=o.type==='frame'?'#ededf5':o.type==='note'?o.fill:'#aaa3d4'
    m.fillRect(b.x,b.y,Math.max(b.w,2/z),Math.max(b.h,2/z))
  }
  m.lineWidth=2/z;m.strokeStyle=accent;m.fillStyle='#6544ff0d'
  m.fillRect(r.x,r.y,r.w,r.h);m.strokeRect(r.x,r.y,r.w,r.h);m.restore()
}
function draw(){
  const d=window.devicePixelRatio||1
  ctx.setTransform(d,0,0,d,0,0)
  background(ctx,innerWidth,innerHeight)
  render(ctx,view.z,view.x,view.y)
  if(!presenting)decorate(ctx)
  if(mini)drawMap()
  $('percent').textContent=Math.round(view.z*100)+'%'
  if(editing)positionEditor()
  positionFormat()
}
