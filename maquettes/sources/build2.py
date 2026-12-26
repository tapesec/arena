import base64,glob,os,json
b=lambda p:base64.b64encode(open(p,'rb').read()).decode()
F='node_modules/@fontsource/'
fonts=[('Alegreya Sans','alegreya-sans',w) for w in (400,700,800)]
css=''.join(f'@font-face{{font-family:"{n}";font-weight:{w};src:url(data:font/woff2;base64,{b(F+s+"/files/"+s+"-latin-"+str(w)+"-normal.woff2")}) format("woff2")}}\n' for n,s,w in fonts)
img={os.path.basename(p)[:-5]:'data:image/webp;base64,'+b(p) for p in glob.glob('w2/*.webp')}
h=open('page2.html').read().replace('/*FONTS*/',css).replace('/*IMG*/{}',json.dumps(img)).replace('/*AB*/{}',open('ab.json').read())
o='../interface-raccord.html'; open(o,'w').write(h); print(len(h)//1024,'KB')
