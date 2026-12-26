import base64,glob,os,json
b=lambda p:base64.b64encode(open(p,'rb').read()).decode()
F='node_modules/@fontsource/'
fonts=[('Marcellus','marcellus',400),('Barlow','barlow',400),('Barlow','barlow',600),('Cormorant','cormorant',600),('Alegreya Sans','alegreya-sans',400),('Alegreya Sans','alegreya-sans',700),('Cinzel','cinzel',600),('Barlow Semi Condensed','barlow-semi-condensed',400),('Barlow Semi Condensed','barlow-semi-condensed',600)]
css=''.join(f'@font-face{{font-family:"{n}";font-weight:{w};src:url(data:font/woff2;base64,{b(F+s+"/files/"+s+"-latin-"+str(w)+"-normal.woff2")}) format("woff2")}}\n' for n,s,w in fonts)
img={os.path.basename(p)[:-5]:'data:image/webp;base64,'+b(p) for p in glob.glob('w/*.webp')}
h=open('page.html').read().replace('/*FONTS*/',css).replace('/*IMG*/{}',json.dumps(img)).replace('/*AB*/{}',open('ab.json').read())
o='../interface-lumiere-obscurite.html'; open(o,'w').write(h); print(len(h)//1024,'KB')
