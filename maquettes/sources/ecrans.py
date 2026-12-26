# Accueil, mort, résultat, stats dans le style nacre et obsidienne. Reprend le CSS et les données de page3.html.
import re,base64,glob,os,json
p3=open('page3.html').read()
def between(a,b,s=p3): i=s.index(a); return s[i:s.index(b,i)]
shell=between(':root{color-scheme','/* ---------- commun aux maquettes')
base=between('/* ---------- commun aux maquettes','/* ---------- A. ')
C='\n'.join(l for l in p3.split('\n') if re.match(r'(#stage)?\.C[\[ {]',l))
CL=between('const CL={','["arcaniste","gardien"')
fitjs=between('/* taille */','stage.style.setProperty("--fight"')
body=open('ecrans.html').read()
for k,v in (('/*SHELL*/',shell),('/*BASE*/',base),('/*CSSC*/',C),('/*CL*/',CL),('/*FIT*/',fitjs)): assert k in body; body=body.replace(k,v)
b=lambda p:base64.b64encode(open(p,'rb').read()).decode(); F='node_modules/@fontsource/'
fonts=[('Cinzel','cinzel',600),('Barlow Semi Condensed','barlow-semi-condensed',400),('Barlow Semi Condensed','barlow-semi-condensed',600)]
css=''.join(f'@font-face{{font-family:"{n}";font-weight:{w};src:url(data:font/woff2;base64,{b(F+s+"/files/"+s+"-latin-"+str(w)+"-normal.woff2")}) format("woff2")}}\n' for n,s,w in fonts)
want=['g0','g1','p0','p1','a0','a1','l0','l1','nacre','obsidian','fight']+['i-'+x for x in('smite','firebolt','bite','lacerate','powerStrike','fireElementals')]
img={n:'data:image/webp;base64,'+b(f'w3/{n}.webp') for n in want}
h,t=body.split('<script>',1); i=h.index('<body>'); body=h[:i]+re.sub(r' ([:;!?])',' \\1',h[i:])+'<script>'+t
open('../ecrans-nacre-obsidienne.html','w').write(body.replace('/*FONTS*/',css).replace('/*IMG*/{}',json.dumps(img))); print(os.path.getsize('../ecrans-nacre-obsidienne.html')//1024,'KB')
