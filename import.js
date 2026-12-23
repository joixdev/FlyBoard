'use strict'
const transfer=$('transfer')
function boardSettings(){
  const {objects:unused,...options}=model()
  return structuredClone(options)
}
function cleanColor(value,fallback){
  return typeof value==='string'&&value.length<=80&&CSS.supports('color',value)?value:fallback
}
function importObject(raw,i){
  const v=typeof raw==='string'?{type:'note',text:raw}:raw
  if(!v||typeof v!=='object')throw Error()
  const type=v.type||v.kind||'note'
  const alias={sticky:'note',stickyNote:'note','sticky-note':'note',rectangle:'shape',rect:'shape',ellipse:'shape',circle:'shape',line:'arrow',drawing:'pen',freehand:'pen'}
  const t=Object.hasOwn(alias,type)?alias[type]:type
  const free=t==='text'
  const props={text:v.text??v.content??v.body??v.label??v.title}
  if(props.text==null&&['text','note','comment','card'].includes(t))throw Error()
  const w=v.w??v.width??(free?250:180),h=v.h??v.height??(free?38:180)
  const o=base(t,v.x??v.position?.x??(i%4)*210,v.y??v.position?.y??Math.floor(i/4)*210,w,h)
  o.id=String(v.id??o.id)
  o.size=v.size??v.fontSize??(free?26:20)
  o.width=v.strokeWidth??(v.w!=null?v.width:undefined)??2
  o.color=cleanColor(v.textColor??v.color,ink)
  o.fill=cleanColor(v.fill??v.backgroundColor??(type==='sticky'?v.color:null),t==='note'?palette[1]:'#fff')
  o.stroke=cleanColor(v.stroke??v.strokeColor,ink)
  o.text=props.text??''
  for(const key of ['italic','bold','locked'])if(v[key]!=null)o[key]=!!v[key]
  for(const key of ['group','parent'])if(v[key]!=null)o[key]=String(v[key])
  if(['left','center'].includes(v.align))o.align=v.align
  if(t==='shape'||t==='mind')o.kind=v.kind??v.shape??(['ellipse','circle'].includes(type)?'ellipse':'rect')
  if(t==='arrow')o.kind=v.kind??(type==='line'?'line':'arrow')
  if(t==='image')o.src=v.src??v.dataUrl
  if(t==='table')Object.assign(o,{cells:v.cells,cols:v.cols,rows:v.rows})
  if(isPath(o)){
    if(!Array.isArray(v.points)||v.points.length<2)throw Error()
    if(v.points[0]?.x!=null)pathTo(o,v.points)
    else o.points=v.points
    if(v.attach!=null)o.attach=v.attach.map(a=>a?{id:String(a.id),side:a.side}:null)
  }
  if(!valid(o))throw Error()
  if(free&&v.h==null&&v.height==null)o.h=layout(ctx,o,o.text).total+3
  return o
}
function parseBoard(data){
  const d=data?.board??data?.data??data
  const records=Array.isArray(d)?d:d?.objects??d?.notes??d?.entries??d?.items??d?.elements
  if(!Array.isArray(records))throw Error('В файле нет списка объектов или записей.')
  const ids=new Set()
  const list=records.map((item,i)=>{
    try{
      const o=importObject(item,i)
      if(ids.has(o.id))throw Error()
      ids.add(o.id);return o
    }catch{throw Error('Не удалось прочитать объект № '+(i+1)+'. Проверьте формат записи.')}
  })
  const v=d.view
  const camera=v&&[v.x,v.y,v.z].every(Number.isFinite)&&v.z>0?{x:v.x,y:v.y,z:v.z}:null
  return {version:1,title:typeof d.title==='string'?d.title:'Моя доска',objects:list,
    grid:d.grid,paper:cleanColor(d.paper,'#fafbfe'),view:camera,snap:!!d.snap,mini:!!d.mini}
}
function mergeBoard(list){
  // Remap references before insertion so importing the same file twice is safe.
  const ids=new Map(list.map(o=>[o.id,uid()])),groups=new Map()
  const existing=bounds(objects)
  for(const o of list){
    o.id=ids.get(o.id)
    if(o.group){
      if(!groups.has(o.group))groups.set(o.group,uid())
      o.group=groups.get(o.group)
    }
    if(o.parent)o.parent=ids.get(o.parent)
    if(o.attach)o.attach=o.attach.map(a=>a&&ids.has(a.id)?{...a,id:ids.get(a.id)}:null)
  }
  objects=objects.concat(list)
  const r=bounds(list)
  if(existing&&r){
    const dx=existing.x+existing.w+96-r.x,dy=existing.y-r.y
    for(const o of list){o.x+=dx;o.y+=dy}
  }
  selection=new Set(list.map(o=>o.id))
}
async function previewImport(file){
  finishEdit();hideMenu()
  const destination=currentId
  let data
  try{
    const raw=JSON.parse((await file.text()).replace(/^\uFEFF/,''))
    data=parseBoard(raw)
  }catch(err){
    toast(err instanceof SyntaxError?'JSON повреждён или имеет неверный синтаксис.':err.message||'Не удалось открыть файл.')
    return
  }
  if(!ready||destination!==currentId)return
  const header='<h2 id="transferTitle">Импорт JSON<button aria-label="Отмена" id="cancelImport">'+icon('close')+'</button></h2>'
  const total=data.objects.length
  transfer.innerHTML=header+'<p><b>'+esc(file.name)+'</b><br>Объектов в файле — '+total+'. На доске — '+objects.length+'.</p>'+
    (total?'<button class="primary" id="merge">Добавить к доске</button><p class="small">Записи появятся справа от текущих объектов. Связи внутри файла сохранятся.</p>':'')+
    '<button class="row" id="replace">'+icon('file')+(objects.length?'Заменить текущую доску':'Открыть как доску')+'</button>'+
    '<p class="small">Импорт можно отменить с помощью Ctrl+Z.</p>'
  transfer.showModal()
  $('cancelImport').onclick=()=>transfer.close()
  function apply(merge){
    const settings=boardSettings()
    transfer.close();setTool('select')
    if(merge)mergeBoard(data.objects)
    else loadModel(data)
    if(merge||!data.view)fit()
    commit();historyBack.at(-1).settings=settings
    toast('Импортировано объектов — '+total)
  }
  if(total)$('merge').onclick=()=>apply(true)
  $('replace').onclick=()=>apply(false)
}
