/* diagnostico-categorias.js — SOLO LEE. node diagnostico-categorias.js [carpeta] */
const fs=require('fs'),path=require('path');
const base=path.resolve(process.argv[2]||'.');
let D;try{D=require(path.join(base,'node_modules','better-sqlite3'));}catch(e){D=require('better-sqlite3');}
const d=new D(path.join(base,'datos.db'),{readonly:true});
console.log('== materiales por categoría ==');
for(const r of d.prepare("select coalesce(nullif(trim(categoria),''),'(sin categoría)') c,count(*) n from materiales group by 1 order by 2 desc").all())console.log(String(r.n).padStart(4)+'  '+r.c);
console.log('\n== tabla categorias ==\n'+d.prepare('select nombre from categorias').all().map(r=>r.nombre).join(' | '));
console.log('\n== respaldos ==');
const bk=fs.readdirSync(base).filter(f=>f.startsWith('datos.db.backup-categorias-'));
console.log(bk.length?bk.join('\n'):'NINGUNO (no se ha aplicado --aplicar)');
for(const f of ['almacen.html','inventario.html']){
  const p=path.join(base,'public',f);
  if(!fs.existsSync(p)){console.log('\n'+f+': no existe');continue;}
  const s=fs.readFileSync(p,'utf8');
  console.log('\n'+f+': filtro categoría '+(/id="pcat"|id="fCat"/.test(s)?'SÍ está':'NO está')+'  ('+s.length+' bytes)');
}
