'use strict'
// Retain the original 'main' record. Metadata lets the chooser list boards without loading images.
let currentId='main',lastWrite=Promise.resolve(true)
const library=document.getElementById('library')
const storageKey=key=>key==='main'?'flyboard':'flyboard:'+key
const boardInfo=(id,data)=>({id,title:data.title,count:data.objects.length,updated:Date.now()})
function readRecord(key){
  if(!db)return Promise.resolve(JSON.parse(localStorage.getItem(storageKey(key))))
  return new Promise((ok,fail)=>{
    const req=db.transaction('boards').objectStore('boards').get(key)
    req.onsuccess=()=>ok(req.result)
    req.onerror=()=>fail(req.error)
  })
}
async function listBoards(){
  let records
  if(db){
    records=await new Promise((ok,fail)=>{
      const req=db.transaction('boards').objectStore('boards').getAll(IDBKeyRange.bound('info:','info;'))
      req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error)
    })
  }else{
    records=Object.keys(localStorage).filter(k=>k.startsWith('flyboard:info:')).map(k=>JSON.parse(localStorage[k]))
  }
  const list=records.filter(info=>info.id!==currentId)
  list.sort((a,b)=>b.updated-a.updated)
  return [boardInfo(currentId,model()),...list]
}
async function writeRecord(id,data,activate=false){
  const entries=[]
  if(data)entries.push([id,data],['info:'+id,boardInfo(id,data)])
  if(activate)entries.push(['active',id])
  if(!db){
    for(const [key,value] of entries)localStorage.setItem(storageKey(key),JSON.stringify(value))
    return
  }
  return new Promise((ok,fail)=>{
    const tx=db.transaction('boards','readwrite')
    tx.oncomplete=()=>ok()
    tx.onabort=()=>fail(tx.error)
    const store=tx.objectStore('boards')
    for(const [key,value] of entries)store.put(value,key)
    tx.commit?.()
  })
}
let pendingWrite=false
function persistCurrent(){
  pendingWrite=true
  const id=currentId
  lastWrite=writeRecord(id,model()).then(()=>{
    if(id===currentId)status(true)
    return true
  },()=>{
    if(id===currentId)status(false)
    return false
  })
  const write=lastWrite
  write.then(saved=>{if(write===lastWrite&&saved)pendingWrite=false})
  return write
}
function cachePendingWrite(){
  if(!pendingWrite||!ready||gesture)return
  try{sessionStorage.setItem('flyboard:pending',JSON.stringify({id:currentId,data:model()}))}catch{}
}
async function restore(){
  try{
    db=await new Promise((ok,fail)=>{
      const req=indexedDB.open('FlyBoard',1)
      req.onupgradeneeded=()=>req.result.createObjectStore('boards')
      req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error)
    })
  }catch{db=null}
  try{
    let pending
    try{pending=JSON.parse(sessionStorage.getItem('flyboard:pending'))}catch{}
    if(pending){
      await writeRecord(pending.id,pending.data,true)
      sessionStorage.removeItem('flyboard:pending')
    }
    const id=await readRecord('active')||'main'
    const saved=await readRecord(id)
    if(saved){
      loadModel(saved);currentId=id
    }
    if(!saved||!await readRecord('info:'+currentId))await writeRecord(currentId,model(),true)
  }catch{
    // Do not write a blank board over an unreadable record.
    currentId='board:'+uid();status(false)
  }
  previous=structuredClone(objects);ready=true;sync()
}
function libraryPage(title,content){
  hideMenu();hideTip()
  library.innerHTML='<h2 id="libraryTitle">'+esc(title)+'<button id="closeLibrary" aria-label="Закрыть">'+icon('close')+'</button></h2>'+content+
    '<p role="alert" class="danger" id="boardError" hidden></p>'
  $('closeLibrary').onclick=()=>library.close()
  if(!library.open)library.showModal()
}
function libraryError(message){
  $('boardError').hidden=false;$('boardError').textContent=message
}
async function openLibrary(){
  if(!ready)return
  libraryPage('Мои доски','<button id="newBoard" class="primary">'+icon('plus')+'Создать доску</button>'+
    '<div class="boardList" id="boardList"></div>'+
    '<p class="small">Доски хранятся в этом браузере. Для переноса используйте экспорт JSON.</p>')
  $('newBoard').onclick=()=>newBoardForm()
  const holder=$('boardList')
  try{
    const boards=await listBoards()
    if(!holder.isConnected)return
    for(const b of boards){
      const button=document.createElement('button')
      const active=b.id===currentId
      button.className='entry'+(active?' current':'')
      button.innerHTML='<b>'+icon('boards')+'</b><span><strong>'+esc(b.title)+'</strong><small>Объектов — '+b.count+'</small></span>'+icon(active?'check':'right')
      button.onclick=()=>active?library.close():switchBoard(b.id)
      holder.append(button)
    }
  }catch{libraryError('Не удалось получить список досок.')}
}
function newBoardForm(){
  libraryPage('Новая доска','<form id="createBoard"><label>Название<input id="boardName" type="text" maxlength="100" placeholder="Новая доска" autocomplete="off"></label>'+
    '<button class="primary" type="submit">Создать</button></form>')
  $('boardName').focus()
  $('createBoard').onsubmit=e=>{
    e.preventDefault()
    const name=$('boardName').value.trim()||'Новая доска'
    switchBoard('board:'+uid(),{version:1,title:name,objects:[],view:{x:0,y:0,z:1}})
  }
}
async function switchBoard(id,fresh){
  if(!ready||gesture)return
  finishEdit()
  if(saveTimer){clearTimeout(saveTimer);saveTimer=null;persistCurrent()}
  ready=false
  try{
    if(!await lastWrite&&!await persistCurrent())throw Error('Не удалось сохранить текущую доску. Сначала экспортируйте её в JSON.')
    const next=fresh||await readRecord(id)
    if(next?.version!==1||!Array.isArray(next.objects)||!next.objects.every(valid))throw Error('Доску не удалось прочитать.')
    await writeRecord(id,fresh,true)
    currentId=id
    historyBack.length=historyNext.length=0
    clip=[];pasteCount=0;laser=[];images.clear()
    tool='select';hover=null;space=false
    loadModel(next)
    previous=structuredClone(objects)
    library.close();sync();status(true)
  }catch(e){libraryError(e.message||'Не удалось открыть доску.')}
  finally{ready=true}
}
