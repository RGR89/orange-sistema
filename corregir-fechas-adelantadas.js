/* corregir-fechas-adelantadas.js — Lista (y con --aplicar corrige) las cotizaciones que quedaron con fecha de MAÑANA por el error de hora universal.
 *  Solo toca cotizaciones cuya fecha es posterior a HOY en la Ciudad de México (una fecha futura no puede ser cierta): les resta un día.
 *  node corregir-fechas-adelantadas.js            → solo muestra cuáles son (no cambia nada)
 *  node corregir-fechas-adelantadas.js --aplicar  → respalda la base (respaldos/antes-fechas-<sello>.db) y las corrige
 * Corre dentro de /root/orange-local. */
const fs=require('fs'),path=require('path');
const Database=require('better-sqlite3');
const APLICAR=process.argv.includes('--aplicar');
const db=new Database(path.join(__dirname,'datos.db'));
const hoy=new Date().toLocaleDateString('en-CA',{timeZone:'America/Mexico_City'});
const filas=db.prepare("SELECT id,cliente,descripcion,fecha FROM cotizaciones WHERE fecha > ? ORDER BY fecha,id").all(hoy);
console.log('Hoy en Ciudad de México: '+hoy+'. Cotizaciones con fecha posterior: '+filas.length);
filas.forEach(r=>console.log('  '+r.id+'  '+r.fecha+'  →  '+db.prepare("SELECT date(?, '-1 day') d").get(r.fecha).d+'   '+(r.cliente||'')+' · '+String(r.descripcion||'').slice(0,50)));
if(!filas.length||!APLICAR){console.log(filas.length?'\nPara corregirlas: node corregir-fechas-adelantadas.js --aplicar':'');process.exit(0);}
const sello=new Date().toISOString().replace(/\D/g,'').slice(0,12);
fs.mkdirSync(path.join(__dirname,'respaldos'),{recursive:true});
db.exec("VACUUM INTO '"+path.join(__dirname,'respaldos','antes-fechas-'+sello+'.db').replace(/'/g,"''")+"'");
const r=db.prepare("UPDATE cotizaciones SET fecha=date(fecha,'-1 day') WHERE fecha > ?").run(hoy);
console.log('\nCorregidas: '+r.changes+'. Respaldo: respaldos/antes-fechas-'+sello+'.db');
