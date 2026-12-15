import {readFile,readdir,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import assert from 'node:assert/strict';
import {references,scan,textTypes} from './asset-graph.mjs';
for(const [dir,site,staging]of [['dist','https://fixnow.com.ar',false],['dist-staging','https://mediumpurple-pig-827825.hostingersite.com',true]]){
 const manifest=JSON.parse(await readFile(dir+'/ASSET-MANIFEST.json','utf8'));
 for(const [source,name] of Object.entries(manifest)){
  const bytes=await readFile(dir+'/'+name),hex=createHash('sha256').update(bytes).digest('hex').slice(0,12);
  if(/\.[a-f0-9]{12}\./.test(name))assert.ok(name.includes('.'+hex+'.'),name+' incorrect hash');
  if(textTypes.test(name)||name==='.htaccess'){
   const text=bytes.toString();assert.ok(!text.includes('{{')&&!text.includes('example.invalid'),name+' has template');assert.ok(!/\?v=\d/.test(text),name+' has legacy token');
   const local=text.replaceAll(site,'{{SITE_URL}}');
   for(const target of references(local,name).values())await stat(path.join(dir,target));
  }
 }
 const index=await readFile(dir+'/index.html','utf8'),privacy=await readFile(dir+'/privacidad.html','utf8'),htaccess=await readFile(dir+'/.htaccess','utf8'),robots=await readFile(dir+'/robots.txt','utf8');
 assert.match(index,/<title>Reparación de celulares en CABA \| FixNow<\/title>/);
 // Google Ads policy: pages stay brand-neutral and avoid technical-support wording.
 for(const page of ['index.html','contacto.html','nosotros.html','privacidad.html','garantia.html','cambio-de-pantalla.html','cambio-de-bateria.html','vidrio-trasero.html','404.html']){
  const html=(await readFile(dir+'/'+page,'utf8')).replace(/apple-touch-icon[^"']*/g,'');
  assert.ok(!/iphone|ipad|apple|macbook|pro max|servicio t[eé]cnico|asistencia t[eé]cnica|soporte t[eé]cnico/i.test(html),page+' has brand or tech-support wording');
 }
 const graph=JSON.parse(index.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1]);assert.equal(graph['@graph'].length,5);assert.equal(graph['@graph'].filter(x=>x['@type']==='LocalBusiness').length,4);assert.ok(!index.includes('aggregateRating'));
 assert.equal((index.match(/data-service-panel=/g)||[]).length,6);
 for(const node of graph['@graph'])assert.match(node.telephone,/^\+5411\d{8}$/);
 const organization=graph['@graph'].find(x=>x['@type']==='Organization');
 assert.equal(organization.email,'info@fixnow.com.ar');
 assert.equal(organization.telephone,'+541156327284');
 const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday'];
 const spec=(dayOfWeek,opens,closes)=>({'@type':'OpeningHoursSpecification',dayOfWeek,opens,closes});
 const branchSchedules={
  'FixNow Belgrano':[spec(weekdays,'10:00','19:00')],
  'FixNow Villa Urquiza':[spec(weekdays.slice(0,4),'11:30','19:00'),spec(['Friday'],'12:00','19:00'),spec(['Saturday'],'12:00','15:00')],
  'FixNow Villa Crespo':[spec(weekdays,'10:00','19:00'),spec(['Saturday'],'11:00','16:00')],
  'FixNow Recoleta':[spec(weekdays,'10:00','18:00'),spec(['Saturday'],'10:00','16:00')]
 };
 for(const [name,schedule] of Object.entries(branchSchedules)){
  const branch=graph['@graph'].find(x=>x.name===name);
  assert.deepEqual(branch.openingHoursSpecification,schedule,name+' schedule');
  assert.ok(!branch.address.postalCode);
 }
 assert.equal((index.match(/<h1\b/g)||[]).length,1);
 assert.ok(!index.includes('data-phone-scene="hero"')&&!index.includes('hero-phone'));
 assert.ok(manifest['assets/hero-technician-desktop.webp']&&manifest['assets/hero-technician-mobile.webp']);
 assert.match(index,/<picture><source media="\(max-width: 899px\)"[^>]+hero-technician-mobile/);
 assert.match(index,/href="#diagnostico">Ver reparaciones/);
 assert.match(index,/data-repair-replay[^>]*>[^]*?Repetir animación<\/button>/);
 assert.match(index,/data-service-panel="0"[^]*?data-detail="time">Desde 30 min</);
 assert.match(index,/data-service-panel="1"[^]*?data-detail="time">Desde 20 min</);
 assert.ok(!index.includes('menos de una hora')&&!index.includes('menos de 1 hora'));
 assert.ok(!index.includes('href="#"')&&!index.includes('586 reseñas'));
 assert.match(index,/id="preguntas"/);
 assert.ok(!index.includes('rating-value'));
 assert.match(index,/class="disp reviews-title"/);
 assert.match(index,/90 días de garantía por escrito/);
 assert.match(index,/Los repuestos electrónicos que instalamos cuentan con 90 días de garantía por defectos de fabricación\./);
 assert.ok(!index.includes('No cubre daños'));
 assert.ok(!/data-service-panel="2"[^]*?Garantía[^]*?data-service-panel="3"/.test(index));
 assert.equal((index.match(/class="service-pitch"/g)||[]).length,6);
 { const script=await readFile(new URL('../landing/script.js',import.meta.url),'utf8'); assert.match(script,/service-conditions[^]*?hidden = index === 2/); }
 assert.match(index,/3 cuotas sin interés con Visa y Mastercard bancarias/);
 assert.equal((index.match(/90 días por escrito<\/span>/g)||[]).length,4);

 assert.match(index,/class="hero-cash"><strong>20% de descuento<\/strong> pagando en efectivo/);
 assert.match(index,/id="specialist-title">Jhon, especialista de FixNow\.</);
 assert.equal((index.match(/class="branch-photo"/g)||[]).length,8);
 for(const slug of ['belgrano','villa-urquiza','villa-crespo','recoleta'])assert.ok(manifest['assets/branch-'+slug+'.webp']);
 assert.equal((index.match(/mailto:info@fixnow\.com\.ar/g)||[]).length,2);
 assert.equal((index.match(/https:\/\/maps\.app\.goo\.gl\/UuMmBuNvhXpXYEUr6/g)||[]).length,3);
 assert.equal((index.match(/WhatsApp 11 2842-0033/g)||[]).length,2);
 assert.ok(!index.includes('tel:+541128420033'));
 assert.match(index,/data-service-panel="2"[^]*?data-detail="time">Entre 1 y 4 h según el modelo</);
 for(const file of ['index.html','privacidad.html','garantia.html','cambio-de-pantalla.html','cambio-de-bateria.html','vidrio-trasero.html','404.html']){
  const html=await readFile(dir+'/'+file,'utf8');if(staging)assert.match(html,/<meta name="robots" content="noindex,nofollow">/);assert.ok(!/fonts\.googleapis\.com|fonts\.gstatic\.com|unpkg\.com/.test(html));
 }
 if(staging){assert.match(robots,/Disallow: \//);assert.match(htaccess,/X-Robots-Tag "noindex, nofollow"/)}else{assert.ok(!htaccess.includes('X-Robots-Tag'));assert.match(robots,/Allow: \//);assert.match(privacy,/noindex,follow/);{const medicionJs=await readFile(dir+'/'+manifest['assets/medicion.js'],'utf8');assert.ok(/assets\/meta-param-builder\.[0-9a-f]+\.js/.test(medicionJs),'medicion must lazy-load the fingerprinted Meta parameter builder');for(const f of ['cambio-de-pantalla','cambio-de-bateria','vidrio-trasero']){const h=await readFile(dir+'/'+f+'.html','utf8');assert.ok(h.includes('crm.fixnow.com.ar/w.js')&&/assets\/medicion\.[0-9a-f]+\.js/.test(h),f+' needs w.js and medicion');assert.ok(h.includes('tel:+541156327284')&&h.includes('wa.me/5491156327284'),f+' needs call and WhatsApp');assert.ok(!/\$\s?\d/.test(h),f+' must not show prices');}assert.ok(!/garant/i.test(await readFile(dir+'/vidrio-trasero.html','utf8')),'vidrio-trasero must not mention warranty');assert.match(htaccess,/pantallas\/turnos\/\?\$ \S+\/cambio-de-pantalla \[R=302,L\]/);}{const g=await readFile(dir+'/garantia.html','utf8');assert.match(g,/noindex,nofollow/);assert.ok(!index.includes('garantia.html')&&!/href="\/garantia/.test(index),'garantia must stay unlisted');for(const f of ['cambio-de-pantalla','cambio-de-bateria','vidrio-trasero'])assert.ok(index.includes('href="/'+f+'"'),'home must link '+f);assert.ok(!(await readFile(dir+'/sitemap.xml','utf8')).includes('garantia'));}assert.ok(!index.includes('noindex'));}
 {const shop=/href="https:\/\/tienda\.fixnow\.com\.ar\/\?utm_source=fixnow\.com\.ar&amp;utm_medium=web&amp;utm_campaign=(boton|pie)-tienda" data-tienda="(boton|pie)"/g;for(const f of ['index','contacto','nosotros']){const h=await readFile(dir+'/'+f+'.html','utf8');const m=h.match(shop)||[];assert.ok(m.some(x=>x.includes('boton-tienda'))&&m.some(x=>x.includes('pie-tienda')),f+' needs the Tienda button and footer link');assert.ok(!/data-tienda[^>]*target=/.test(h),f+' Tienda opens in the same tab');}for(const f of ['cambio-de-pantalla','cambio-de-bateria','vidrio-trasero'])assert.ok(!(await readFile(dir+'/'+f+'.html','utf8')).includes('tienda.fixnow'),f+' must not link the store');}
 {const med=await readFile(new URL('../landing/assets/medicion.js',import.meta.url),'utf8');assert.match(med,/var COOKIES_MODO = 'A';/,'cookie notice mode A (opt-out) by default');assert.match(med,/gtag\('consent', 'default'/);assert.match(med,/data-cookies-config/);const priv=await readFile(dir+'/privacidad.html','utf8');assert.match(priv,/id="cookies"/);assert.match(priv,/data-cookies-config/);assert.match(priv,/Ley 25\.326/);assert.ok(!priv.includes('en frente de vos'));assert.ok(!/residente europeo|boletín/.test(priv));for(const f of ['garantia','404']){assert.match(await readFile(dir+'/'+f+'.html','utf8'),/href="\/privacidad\.html"/,f+' links the privacy policy');}}
 assert.equal(Object.keys(manifest).some(x=>x.startsWith('assets/vendor')),false);assert.equal(Object.keys(manifest).some(x=>x.endsWith('.png')&&x.startsWith('assets/phone-')),false);
 console.log('PASS',dir,Object.keys(manifest).length,'content hashes and complete references, SEO/staging/allowlist');
}
// This should fail on a missing reference without modifying source/build directories.
const {mkdtemp,writeFile,rm}=await import('node:fs/promises');const tmp=await mkdtemp('/tmp/fixnow-build-negative-');await writeFile(tmp+'/index.html','<img src="missing.webp">');await assert.rejects(()=>scan(tmp,['index.html']),/Missing referenced file/);await rm(tmp,{recursive:true});console.log('PASS missing-reference negative check');
