# page.html (artefact 1) -> page3.html : Éclipse seule, personnages rendus depuis les modèles du jeu
import re
s=open('page.html').read(); q=open('page2.html').read()
def r(a,b):
    global s
    assert s.count(a)==1,(s.count(a),a[:90]); s=s.replace(a,b)
def cut(a,b,new=''):
    global s
    i=s.index(a); j=s.index(b,i); s=s[:i]+new+s[j:]
r('.gear{width:26px','.cdn[hidden]{display:none}\n.gear{width:26px')
cut('.A .hero{','.A .camp{','.A .hero{width:1100px;height:1120px;pointer-events:none;-webkit-mask:linear-gradient(#000 74%,transparent 97%);mask:linear-gradient(#000 74%,transparent 97%)}\n')
r('<title>Interface lumière et obscurité</title>','<title>Lobbys avec les personnages du jeu</title>')
cut('  <h1>','  <div class="bar">','''  <h1>Les trois lobbys avec les vrais personnages du jeu</h1>
  <p class="muted">Trois styles de lobby au choix. Change de camp, de classe ou de compétence dans l'image. En combat, clique une compétence pour voir sa recharge. Sur téléphone, passe en plein écran et tourne-le.</p>
''')
cut('  <div class="notes" id="notes"','</div>\n<script>','''  <div class="notes">
    <div><h2>Ce qui vient de la première version</h2><p>Les trois styles de lobby, leur mise en page, leur typographie et toutes les icônes de compétences. Le combat reste en Éclipse.</p></div>
    <div><h2>Ce qui vient de la deuxième</h2><p>Les huit personnages, partout où on les voit : dans le lobby, dans les vignettes et dans les cadres de combat. Ce sont des rendus des modèles 3D du jeu.</p></div>
  </div>
  <p id="pick"></p>
  <div class="foot">
    <h2>À savoir avant de choisir</h2>
    <p>Six icônes montrent quelqu'un d'autre que le personnage du jeu : une femme aux cheveux bruns pour la Lame de l'Aube (Estoc, Ombrelle, Envol), un chevalier casqué pour le Gardien (Charge, Garde), une silhouette mince pour le Prêtre (Pas de lumière). Si tu gardes ce mix, je conseille de repeindre ces six-là.</p>
    <p class="muted">Les personnages sont ici des images fixes, et le combat montre toujours le Gardien. Les pseudos, points de vie et scores sont des exemples. Le fond du combat est une vraie capture du jeu.</p>
  </div>
''')
# personnages : cadrages de l'artefact 2
cut('const CL={','const CAMP=',q[q.index('const CL={'):q.index('const CAMP=')])
cut('function bust(','const P=',q[q.index('function bust('):q.index('const P=')].replace('src(k,c)','hero(k,c)'))
cut('const D={A:','let S=','const D={A:{n:"Éclipse",id:"eclipse"},B:{n:"Clair-obscur",id:"clair-obscur"},C:{n:"Obsidienne",id:"obsidienne"}};\n')
r('foc=null;','foc=null,shown="",raf=0;')
cut('const mates=()=>','const salon=','const mates=()=>[["Isolde337",S.k,1],...["pretre",S.c?"lame":"arcaniste","gardien"].filter(k=>k!==S.k).slice(0,2).map(k=>[{pretre:S.c?"Bedwyr":"Mira",arcaniste:"Tamsin",lame:"Cadoc",gardien:"Rowan"}[k],k,0])];\n\n')
r(''' <img class="hero abs" src="${hero(S.k,S.c)}" alt="">''',''' <img class="hero abs" src="${hero(S.k,S.c)}" alt="" style="left:250px;top:${790-c.b[S.c]}px;transform-origin:50% ${c.b[S.c]}px;transform:scale(${S.k==="lame"?.82:.66})">''')
i=s.index('\nB(){const u=units()'); j=s.index('\n\nfunction seg',i); s=s[:i].rstrip(',')+'};'+s[j:]
cut('const feed=','const ring=','const feed=()=>`<span>Manche 1 <b style="color:var(--ally)">gagnée</b></span>`;\n')
cut(' const d=D[S.d];',' paint();\n}'); r(' paint();\n}',' tick();\n}')
r(' stage.className=S.d;',' if(S.s!==shown){shown=S.s;cd=shown==="combat"?{charge:{t:performance.now()-1e4,n:20}}:{}}\n stage.className=S.d;')
r('const h=`${D[S.d].id}-${S.s}','const h=`${S.s==="salon"?D[S.d].id+"-":""}${S.s}')
cut('function read(){','stage.onclick','function read(){const m=location.hash.slice(1).match(/^(?:(eclipse|clair-obscur|obsidienne)-)?(salon|combat)-(aube|crepuscule)$/);if(m){if(m[1])S.d=Object.keys(D).find(k=>D[k].id===m[1]);S.s=m[2];S.c=m[3]==="aube"?0:1}render()}\n')
r('cd={charge:{t:performance.now()-9000,n:20,hold:true}};\n','')
r('c.hold?.5:','')
cut(' if(S.d==="A")m.style','let raf=0;',' m.style.transform=`translateX(${(S.c?-1:1)*p*100}%)`})}\n')
r('let raf=0;function tick','function tick')
r('Object.values(cd).some(c=>!c.hold)?','Object.keys(cd).length&&S.s==="combat"?')
r('stage.className=S.d;','stage.className=S.s==="combat"?"A":S.d;')
r('(S.s==="salon"?salon:combat)[S.d]()','(S.s==="salon"?salon[S.d]:combat.A)()')
r(' tick();\n}',' $("#sd").hidden=S.s!=="salon";const n=D[S.d].n;$("#pick").innerHTML=`<button hidden class="pbtn primary" data-amp-action="send" data-amp-message="Je choisis le lobby ${n}, avec les vrais personnages du jeu et le combat en Éclipse. Décline-le sur l’accueil et l’écran de fin.">Choisir ${n}</button>`;\n tick();\n}')
r('.seg button{all:unset','.seg[hidden]{display:none}\n.seg button{all:unset')
# Clair-obscur : les quatre modèles, pieds au même niveau
r('.B .fig{bottom:206px;height:560px;transform:translateX(-50%);transition:filter .4s,opacity .4s}','.B .fig{bottom:206px;height:560px}')
r('.B .fig img{height:100%;display:block;transition:filter .4s;','.B .fig img{position:absolute;width:1100px;height:1120px;pointer-events:none;transition:filter .4s;')
r('.B .fig[aria-pressed=true]{z-index:2;height:600px}','.B .fig[aria-pressed=true]{z-index:2}')
r('<img src="${hero(k,S.c)}" alt=""></button>','<img src="${hero(k,S.c)}" alt="" style="left:-400px;top:${560-CL[k].b[S.c]}px;transform-origin:50% ${CL[k].b[S.c]}px;transform:scale(${(k==="lame"?.66:.52)*(k===S.k?1.12:1)})"></button>')
r('filter:brightness(.2) saturate(.35)','filter:brightness(.38) saturate(.55)')
s=s.replace('stop-opacity=".1"','stop-opacity=".3"')
# zone cliquable = largeur du personnage dessiné
r('style="left:${xs[i]}px"><img','style="left:${xs[i]+(X[k][S.c][0]-550)*sc(k)}px;width:${(X[k][S.c][1]-X[k][S.c][0])*sc(k)}px"><img')
r('style="left:-400px;top:${560','style="left:${(550-X[k][S.c][0])*sc(k)-550}px;top:${560')
r('transform:scale(${(k==="lame"?.66:.52)*(k===S.k?1.12:1)})','transform:scale(${sc(k)})')
r('const mates=()=>','const X={gardien:[[185,964],[230,977]],pretre:[[158,753],[230,969]],arcaniste:[[35,715],[229,740]],lame:[[175,861],[134,832]]},sc=k=>(k==="lame"?.66:.52)*(k===S.k?1.12:1);\nconst mates=()=>')
r('const CL={','for(const a of Object.values(AB))a.d=a.d.replace(/(\\d) (?=(s|m|%)(?![a-zà-ÿ]))/g,"$1\\u00a0").replace(/ ([:;])/g,"\\u00a0$1");\nconst CL={')
r('S.c,v=>S.c=+v);','S.c,v=>{S.c=+v;S.a=0});')
# Obsidienne
r('alt="" style="left:770px;top:122px;height:654px;transform:translateX(-50%)">','alt="" style="width:1100px;height:1120px;pointer-events:none;left:220px;top:${756-c.b[S.c]}px;transform-origin:50% ${c.b[S.c]}px;transform:scale(${S.k==="lame"?.8:.62})">')
r('bust(k,S.c,240,136,470)','bust(k,S.c,240,136,1.25)')
# ---------- 10 classes : six places réservées, silhouettes grises ----------
r('const CAMP=[','["arcaniste","gardien","lame","pretre","arcaniste","gardien"].forEach((b,i)=>{CL["c"+(i+5)]={...CL[b],n:"Classe "+(i+5),r:"Rôle à définir",s:"Place réservée à une future classe.",k:"x"+CL[b].k,base:b,ab:["ph1","ph2","ph3","ph4"],ab2:null}});\nfor(let i=1;i<5;i++)AB["ph"+i]={n:"Compétence "+i,d:"Texte d\'exemple.",cd:10};\nconst bk=k=>CL[k].base||k,keys=()=>Object.keys(CL).slice(0,S.n);\nconst CAMP=[')
r('let S={d:"A",','let S={n:4,d:"A",')
r('style="background-image:url(${IMG["i-"+id]})"','style="${IMG["i-"+id]?`background-image:url(${IMG["i-"+id]})`:"background:#25242a;box-shadow:inset 0 0 0 1px #5a5862"}"')
s=s.replace('S.k==="lame"','bk(S.k)==="lame"').replace('sc=k=>(k==="lame"','sc=k=>(bk(k)==="lame"')
r('    <div class="seg" role="group" aria-label="Écran" id="ss"></div>','    <div class="seg" role="group" aria-label="Nombre de classes" id="sn"></div>\n    <div class="seg" role="group" aria-label="Écran" id="ss"></div>')
r(' seg("#ss",',' seg("#sn",[[4,"4 classes"],[10,"10 classes"]],S.n,v=>{S.n=+v;if(!keys().includes(S.k)){S.k="gardien";S.a=0}});\n seg("#ss",')
r('$("#sd").hidden=S.s','$("#sn").hidden=$("#sd").hidden=S.s')
r('${S.s}-${S.c?"crepuscule":"aube"}`','${S.s}-${S.c?"crepuscule":"aube"}${S.s==="salon"&&S.n>4?"-10":""}`')
r('(aube|crepuscule)$/);if(m){','(aube|crepuscule)(-10)?$/);if(m){if(m[2]==="salon"){S.n=m[4]?10:4;if(!keys().includes(S.k))S.k="gardien"}')
# Éclipse : les médaillons suivent le bas du cercle
i=s.index(' <div class="abs" style="left:0;right:0;bottom:26px;display:flex;justify-content:center;gap:40px'); j=s.index('\n',i)
s=s[:i]+' ${S.n>4?keys().map((k,i)=>{const t=(150-i*120/9)*Math.PI/180;return `<button class="cls abs" data-k="${k}" ${P(k===S.k)} aria-label="${CL[k].n}" title="${CL[k].n}" style="left:${795+378*Math.cos(t)-39}px;top:${408+378*Math.sin(t)-39}px"><span class="nm">${CL[k].n}</span><span class="disc" style="display:block;width:78px">${bust(k,S.c,78,78)}</span></button>`}).join(""):`'+s[i+1:j].replace('Object.keys(CL)','keys()')+'`}'+s[j:]
r('style="left:250px;top:${790-c.b[S.c]}px;transform-origin:50% ${c.b[S.c]}px;transform:scale(${bk(S.k)==="lame"?.82:.66})"','style="left:${S.n>4?245:250}px;top:${(S.n>4?765:790)-c.b[S.c]}px;transform-origin:50% ${c.b[S.c]}px;transform:scale(${(bk(S.k)==="lame"?.82:.66)*(S.n>4?.92:1)})"')
r('.A .cls{display:block;','.A .cls.abs .disc{background:#050506;border-radius:50%}\n.A .cls.abs[aria-pressed=false]:not(:hover) .bust{filter:brightness(.68) saturate(.8)}\n.A .cls .nm{position:absolute;z-index:3;left:50%;bottom:calc(100% + 6px);transform:translateX(-50%);white-space:nowrap;padding:2px 9px;border-radius:99px;background:rgba(5,5,6,.85);visibility:hidden}\n.A .cls.abs:hover,.A .cls.abs:focus-visible{z-index:4}\n.A .cls:hover .nm,.A .cls:focus-visible .nm{visibility:visible}\n.A .cls{display:block;')
# Clair-obscur : la classe choisie avance au centre, les autres attendent derrière
r('ks=Object.keys(CL),xs=[290,630,970,1310],hx=xs[ks.indexOf(S.k)]','ks=keys(),many=S.n>4,xs=[290,630,970,1310],hx=many?800:xs[ks.indexOf(S.k)]')
i=s.index(' ${ks.map((k,i)=>`<button class="fig abs"'); j=s.index('\n',i); four=s[i+3:j-1]
ten='ks.map((k,i)=>{let d=(i-ks.indexOf(k&&S.k)+10)%10;if(d>5)d-=10;const n=Math.abs(d),z=d?(bk(k)==="lame"?1.27:1)*(.45-.03*n):sc(k),x=800+Math.sign(d)*(d?251+(n-1)*122:0),w=d?122:380;return `<button class="fig abs" data-k="${k}" ${P(!d)} aria-label="${CL[k].n}" title="${CL[k].n}" style="left:${x-w/2}px;width:${w}px;z-index:${d?0:2}"><img src="${hero(k,S.c)}" alt="" style="left:${w/2-550}px;top:${560-CL[k].b[S.c]-n*9}px;transform-origin:50% ${CL[k].b[S.c]}px;transform:scale(${z})"></button>`}).join("")'
s=s[:i]+' ${many?'+ten+':'+four+'}'+s[j:]
# Obsidienne : deux colonnes de cinq plaques
i=s.index('${Object.keys(CL).map((k,i)=>`<button class="plate row'); j=s.index('.join("")}</div>',i); one=s[i+2:j].replace('Object.keys(CL)','keys()')
two='keys().map((k,i)=>`<button class="plate row ${k===S.k?"on":""}" data-k="${k}" ${P(k===S.k)} style="--x:10px;left:${(i%2)*184}px;top:${(i>>1)*126}px;width:176px;height:116px">${bust(k,S.c,150,110,1.25)}<span class="t" style="position:absolute;left:14px;bottom:10px;font-size:20px;line-height:1.1;text-shadow:0 0 6px #000,0 1px 3px #000;color:${k===S.k?"var(--lit)":"#d3cec4"}">${CL[k].n}</span></button>`)'
s=s[:i]+'${(S.n>4?'+two+':'+one+')'+s[j:]
r('Trois styles de lobby au choix.','Trois styles de lobby au choix, avec 4 ou 10 classes.')
r('    <p class="muted">Les personnages sont ici','    <p>Avec 10 classes, les personnages en gris sont des places réservées : ils reprennent les modèles actuels, en attendant les futures classes.</p>\n    <p class="muted">Les personnages sont ici')
r('const v=b.dataset;\n','const v=b.dataset;if(v.k&&S.n>4&&S.d==="B"&&e.detail>1)return;\n')
r('const cdt=id=>AB','const cdt=id=>id.startsWith("ph")?"":AB')
i=s.index('font-size:44px;line-height:1;color:var(--lit)">${c.n}</div>')+len('font-size:44px;line-height:1;color:var(--lit)">${c.n}</div>'); s=s[:i]+'${S.n>4?`<div style="position:absolute;right:28px;top:44px;font-size:20px;color:var(--ink)">${c.r}</div>`:""}'+s[i:]
r('style="font-size:44px;line-height:1;color:var(--lit)">${c.n}','style="font-size:${S.n>4?36:44}px;line-height:44px;color:var(--lit)">${c.n}')
r('class="plate row ${k===S.k?"on":""}" data-k="${k}" ${P(k===S.k)} style="--x:10px','class="plate row mini ${k===S.k?"on":""}" data-k="${k}" ${P(k===S.k)} style="--x:10px')
# ---------- Nacre (Aube) et obsidienne (Crépuscule) : même gabarit, la matière suit le camp ----------
a=s.index('\nC(){const a=abs()'); b=s.index('/* combat : positions',a); C=s[a:b]
for x,y in (('#b1aca2','var(--t2)'),('#d3cec4','var(--t1)'),('#c9c4ba','var(--t1)'),('#d6d1c7','var(--t1)'),('color:var(--lit)','color:var(--tl)'),('"var(--lit)"','"var(--tl)"'),('text-shadow:0 0 6px #000,0 1px 3px #000','text-shadow:var(--ts)')): C=C.replace(x,y)
def rc(x,y):
    global C
    assert C.count(x)==1,(C.count(x),x); C=C.replace(x,y)
rc('font-size:20px;color:var(--dim);line-height:76px','font-size:20px;color:var(--bd);line-height:76px')
rc('font-size:30px;color:var(--ink)','font-size:30px;color:var(--bi)')
rc('<div class="fill" style="background:radial-gradient(520px','<div class="fill" style="background:${S.c?"":"radial-gradient(560px 90px at 48% 84%,rgba(255,240,212,.5),transparent),radial-gradient(760px 700px at 48% 42%,#d3b88f,#987c5b 48%,transparent),linear-gradient(#66523f,#403227)"}${S.c?"radial-gradient(520px')
rc('radial-gradient(900px 700px at 50% 50%,#17181c,#060708)"></div>','radial-gradient(900px 700px at 50% 50%,#17181c,#060708)":""}"></div>')
rc('at ${S.c?"60% 40%":"40% 40%"}','at 60% 40%')
s=s[:a]+C+s[b:]
r('"background:#25242a;','"background:var(--ph,#25242a);')
r('.C .t{font-family','.C{--t1:#d3cec4;--t2:#b1aca2;--tl:var(--lit);--bd:var(--dim);--bi:var(--ink);--ts:0 0 6px #000,0 1px 3px #000}\n.C .t{font-family')
r('.C .key{left:-3px',"""#stage.C[data-c="0"]{background:#3b2e24;--ink:#2a2018;--dim:#5f4e3b;--t1:#372b20;--t2:#5f4f3d;--tl:#74430b;--bd:#fbf1e0;--bi:#fff6e6;--ph:#ddd3c7;--ts:0 0 5px #fff,0 0 9px #fff,0 0 3px #fff}
.C[data-c="0"] .plate{background:linear-gradient(125deg,#fff 0%,#dfc89d 24%,#a98a5c 62%,#e9d8b6 100%)}
.C[data-c="0"] .plate::before{background:linear-gradient(180deg,rgba(255,255,255,.5),transparent 30%,rgba(120,92,58,.16)),var(--nacre) center/var(--sz,1300px);box-shadow:inset 0 0 0 1px rgba(255,255,255,.9)}
.C[data-c="0"] .plate.on{background:linear-gradient(125deg,#ffe9b4 0%,#d49a35 30%,#8f5c12 100%)}
.C[data-c="0"] .plate.on::before{inset:3.5px;background:linear-gradient(125deg,rgba(247,196,98,.62),rgba(247,204,122,.18) 60%,transparent),var(--nacre) center/1300px}
.C[data-c="0"] .row .bust{filter:saturate(.6) opacity(.72)}
.C[data-c="0"] .row.on .bust,.C[data-c="0"] .row:hover .bust{filter:none}
.C[data-c="0"] .plate:not(.row) .bust{background-color:#cbb591}
.C[data-c="0"] .mini .t{left:0!important;right:0;bottom:0!important;padding:5px 14px 9px;background:rgba(250,245,236,.86)}
.C[data-c="0"] .sqi{box-shadow:0 0 0 1px #fff,0 0 0 2px #a98a5c}
.C[data-c="0"] .ab{color:var(--t1)}
.C[data-c="0"] .ab[aria-pressed=true]{color:var(--tl);background:linear-gradient(90deg,rgba(222,160,58,.42),rgba(222,160,58,.06))}
.C[data-c="0"] .ab[aria-pressed=true] .sqi{box-shadow:0 0 0 1px #fff,0 0 0 3px #b0741c}
.C[data-c="0"] .ready.plate{background:linear-gradient(180deg,#fff3d2,#8f5c12)}
.C[data-c="0"] .ready.plate::before{background:linear-gradient(180deg,#ffe6ae,#dda545 60%,#b47a24)}
#stage.C button:focus-visible{outline:3px solid #fff;outline-offset:3px;box-shadow:0 0 0 3px #2a1a08}
#stage.C button.plate:focus-visible::after{content:"";position:absolute;inset:5px;z-index:9;border:3px solid #2a1a08;box-shadow:inset 0 0 0 2px #fff;pointer-events:none}
.C .key{left:-3px""")
r('C:{n:"Obsidienne",','C:{n:"Nacre et obsidienne",')
r('stage.style.setProperty("--obsidian"','stage.style.setProperty("--nacre",`url(${IMG.nacre})`);stage.style.setProperty("--obsidian"')
r('Trois styles de lobby au choix, avec 4 ou 10 classes.','Trois styles de lobby au choix, avec 4 ou 10 classes. Dans Nacre et obsidienne, la matière change avec le camp.')
h,t=s.split('<script>',1); i=h.index('<body>'); s=h[:i]+re.sub(r' ([:;])',' \\1',h[i:])+'<script>'+t
# (fin)
# plein écran : croix dans la marge, page derrière hors du clavier
r('@media(orientation:portrait){#close','@media(orientation:landscape){#close{left:auto;right:5px;top:5px;margin:0;width:30px;height:30px;font-size:14px;padding:0}}\n@media(orientation:landscape) and (pointer:coarse){#close{width:44px;height:44px;font-size:20px}}\n@media(orientation:portrait){#close')
r('fr.classList.toggle("full",on);','fr.classList.toggle("full",on);document.querySelectorAll(".page>:not(#frame):not(#close)").forEach(e=>e.inert=on);')
i=s.count('m:1100,p:"l1"'); assert i==2; s=s.replace('m:1100,p:"l1"','m:1300,p:"l1"')
open('page3.html','w').write(s)
