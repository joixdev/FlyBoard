// Run node build.cjs to package the editor as a standalone HTML file.
const fs=require('node:fs')
const read=file=>fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'')
const script=file=>'<script>'+read(file).replace(/<\/script/gi,'<\\/script')+'\n</script>'
const scripts=[]
const logo='data:image/svg+xml;base64,'+Buffer.from(read('plane.svg')).toString('base64')
const page=read('index.html')
  .replace(/<script defer src="([^"]+)"><\/script>/g,(_,name)=>{scripts.push(name);return ''})
  .replace('<link rel="stylesheet" href="style.css">',()=>'<style>'+read('style.css')+'</style>')
  .replaceAll('"plane.svg"','"'+logo+'"')
const bundle=page.replace('</body>',()=>[...scripts.map(script),'</body>'].join('\n'))
fs.writeFileSync('FlyBoard.html',bundle)
