# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""Fuegos artificiales pintados: los encuentra y separa su luz para que el motor los abra, titile y apague (engine.js, pirotecnia.json).
CLIP dice si la lámina los tiene y confirma cada uno; dónde están lo dice el dibujo: una explosión es un punto del que salen trazos en todas direcciones.
Ante la duda no marca: un fuego sin marcar se queda quieto; uno inventado apaga una farola. 24-12-2026: 16 láminas de examen y 48 sin fuegos (ninguna pasó CLIP_LAMINA)."""
import json
import os
from pathlib import Path

import cv2
import numpy as np

TEXTOS=('fireworks exploding in the sky','paper lanterns','street lights and city lights','flowers','the moon and stars','trees and leaves','a person in a kimono','magic light','water splash','clothes with a pattern')      # el primero contra los demás
CLIP_LAMINA=.45      # medido el 24-12-2026: con fuegos, de 0,60 a 0,97; sin fuegos, hasta 0,22
CLIP_FUEGO,CLIP_CENTRO=.6,.8      # el recorte entero y su mitad central: la ciudad entre dos explosiones sacaba 0,92 y 0,75
ALTO,SECTORES,MAXIMO=450,16,16


def _trazos(bgr,libre):
    """(dirección del trazo, peso = luz sobre el cielo x claridad del trazo)."""
    g=cv2.cvtColor(bgr,cv2.COLOR_BGR2GRAY).astype(np.float32); gx,gy=cv2.Sobel(g,5,1,0),cv2.Sobel(g,5,0,1); b=lambda x:cv2.GaussianBlur(x,(0,0),2)
    jx,jy,jz=b(gx*gx),b(gy*gy),b(gx*gy); coh=np.sqrt((jx-jy)**2+4*jz**2)/(jx+jy+30); luz=np.maximum(0,g-cv2.GaussianBlur(cv2.morphologyEx(g,cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(23,23))),(0,0),10))
    return .5*np.arctan2(2*jz,jx-jy)+np.pi/2,np.sqrt(np.clip(luz-4,0,80))*coh**2*libre


def _votos(ang,w,desde,hasta):
    """Cada trazo vota por los puntos de su propia recta, a los dos lados."""
    H,W=w.shape; ys,xs=np.nonzero(w>.6); p=w[ys,xs]; dx,dy=np.cos(ang[ys,xs]),np.sin(ang[ys,xs]); ac=np.zeros(H*W)
    for t in range(desde,hasta,2):
        for s in(-t,t):
            x,y=np.rint(xs+s*dx).astype(int),np.rint(ys+s*dy).astype(int); k=(x>=0)&(x<W)&(y>=0)&(y<H); ac+=np.bincount(y[k]*W+x[k],p[k]/t**.5,H*W)
    return cv2.GaussianBlur(ac.reshape(H,W).astype(np.float32),(0,0),3)


def _explosion(ang,w,libre,x,y):
    """(nota 0-1, radio): sectores con trazos que salen de (x, y) entre los que se ven, y hasta dónde llegan."""
    H,W=w.shape; R=int(.42*H); x0,x1,y0,y1=max(0,x-R),min(W,x+R+1),max(0,y-R),min(H,y+R+1); t=np.s_[y0:y1,x0:x1]; yy,xx=np.mgrid[y0:y1,x0:x1]
    d=np.hypot(xx-x,yy-y); a=np.arctan2(yy-y,xx-x); va=w[t]*(np.abs(np.cos(ang[t]-a))>.95); an=np.minimum((d/(.03*H)).astype(int),14); to=np.bincount(an.ravel(),w[t].ravel(),15); si=np.bincount(an.ravel(),va.ravel(),15)
    f=si/np.maximum(to,1e-3); hasta=1
    for i in range(1,14):
        if f[i]>.36 and to[i]>25: hasta=i+1
        elif i-hasta>=1: break
    r=hasta*.03*H; m=(d<r)&(d>.015*H); se=((a+np.pi)/(2*np.pi)*SECTORES).astype(int)%SECTORES
    s_=lambda q:np.bincount(se[m],q[m],SECTORES); ve=s_(libre[t])/np.maximum(np.pi*r*r/SECTORES,1); total,buenos=s_(w[t]),s_(va); ok=(ve>.35); n=int(ok.sum())
    if n<5 or hasta<3: return 0.,r
    return float(((buenos>.36*total)&(total>.25*np.median(total[ok]))&(total>6)&ok).sum())/n*min(1,n/8),r


def marcas(bgr,clip,figura=None):
    """bgr = lámina o fondo; clip = probabilidad de TEXTOS[0]; figura = bool, lo que no es cielo. {'fuegos': [...]}, o None si no hay fuegos claros."""
    if clip<CLIP_LAMINA: return None
    H=ALTO; W=round(H*bgr.shape[1]/bgr.shape[0]); im=cv2.resize(bgr,(W,H),interpolation=cv2.INTER_AREA)
    libre=np.ones((H,W),np.float32) if figura is None else 1-cv2.dilate(cv2.resize(figura.astype(np.uint8),(W,H)),np.ones((7,7))).astype(np.float32)
    ang,w=_trazos(im,libre); C=[]
    for desde,hasta in((6,34),(14,90)):
        v=_votos(ang,w,desde,hasta); pico=(v==cv2.dilate(v,np.ones((13,13))))&(v>1.25*cv2.blur(v,(61,61))); ys,xs=np.nonzero(pico); o=np.argsort(-v[ys,xs])[:50]
        for x,y in zip(xs[o],ys[o]):
            n,r=_explosion(ang,w,libre,int(x),int(y))
            if n<.3: continue
            C.append(max((_explosion(ang,w,libre,int(np.clip(x+i,0,W-1)),int(np.clip(y+j,0,H-1)))+(int(x+i),int(y+j)) for i in(-5,0,5) for j in(-5,0,5)),key=lambda q:q[0]*q[1]**.5))
    F=[]
    for n,r,x,y in sorted(C,key=lambda q:-q[0]*q[1]**.5):
        if n<.6 or any(np.hypot(x-a,y-b)<.75*max(r,s) for _,s,a,b in F): continue
        F.append((n,r,x,y))
    F=[dict(c=[round(x/W,4),round(y/H,4)],r=round(1.3*r/H,3),nota=round(n,2)) for n,r,x,y in F[:MAXIMO]]
    if not F: return None
    F.sort(key=lambda z:-z['r'])
    if len(F)>1: F[0].update(fase=.05,periodo=7.6); F[1].update(fase=.55,periodo=7.6)      # las dos mayores, a contratiempo: el cielo nunca queda vacío
    return dict(fuegos=F)


def confirmar(bgr,m,clip):
    """Quita los fuegos que CLIP no ve en el recorte entero y en su mitad central. clip = función(recortes RGB, textos) -> probabilidades."""
    H,W=bgr.shape[:2]; rgb=bgr[...,::-1]; rec=[]
    for z in m['fuegos']:
        x,y,r=z['c'][0]*W,z['c'][1]*H,max(z['r']/1.3*H,.06*H)
        for q in(r,max(r*.5,.045*H)): rec.append(rgb[int(max(0,y-q)):int(y+q)+1,int(max(0,x-q)):int(x+q)+1].copy())
    p=[x[0] for x in clip(rec,TEXTOS)]; F=[z for z,a,b in zip(m['fuegos'],p[::2],p[1::2]) if a>=CLIP_FUEGO and b>=CLIP_CENTRO]
    for z in F: z.pop('fase',None); z.pop('periodo',None)
    if len(F)>1: F[0].update(fase=.05,periodo=7.6); F[1].update(fase=.55,periodo=7.6)      # las dos mayores, a contratiempo: el cielo nunca queda vacío
    return F


def quietas(rgb,F,models_dir=None):
    """Torres, edificios y luna, que brillan como un fuego y al apagarse él se borraban (la punta de la torre de París). Máscara, o None."""
    from studio.accesorios import _cargar,_consulta,_soltar
    H,W=rgb.shape[:2]; sale=np.zeros((H,W),np.uint8)
    try:
        m=_cargar(models_dir); m['sam'].set_image(rgb)
        for t in('tower','building','moon'):
            for _,b in _consulta(m,rgb,t,.35)[:6]:
                ms,sc,_=m['sam'].predict(box=np.array(b),multimask_output=True); k=ms[int(sc.argmax())]>0
                if sc.max()>=.7 and k.mean()<.15 and not any(k[min(H-1,int(z['c'][1]*H)),min(W-1,int(z['c'][0]*W))] for z in F): sale[k]=255
    finally: _soltar()
    return sale if sale.any() else None


def poner(salida,models_dir=None):
    """Tras guardar escena.json. True si la escena queda con fuegos; sin fuegos.json (lo escribe accesorios.py si CLIP los ve) no hace nada."""
    from studio.accesorios import _clip
    D=Path(salida); [(D/n).unlink(missing_ok=True) for n in('pirotecnia.json','pirotecnia_luz.png','pirotecnia_indice.png')]
    if not (D/'fuegos.json').exists(): return False
    o=cv2.imread(str(D/'original_hd.png')); e=960/o.shape[1]; o=cv2.resize(o,None,fx=e,fy=e,interpolation=cv2.INTER_AREA); H,W=o.shape[:2]; fig=np.zeros((H,W),bool)
    for n in['col_cuerpo.png',*sorted(str(p.relative_to(D)) for p in (D/'instancias').glob('*.png'))]:
        z=cv2.imread(str(D/n),-1)
        if z is not None: fig|=cv2.resize(z[...,3] if z.ndim==3 and z.shape[2]==4 else z if z.ndim==2 else z.max(2),(W,H),interpolation=cv2.INTER_AREA)>100
    m=marcas(o,json.loads((D/'fuegos.json').read_text(encoding='utf-8'))['clip'],fig); F=confirmar(o,m,lambda r,t:_clip(models_dir,r,t,gpu=True)) if m else []
    print(f"   Fuegos artificiales: {len(F)} de {len(m['fuegos']) if m else 0} candidatos")
    if not F: return False
    pasa=['agua_mascara.png']; (D/'fuegos_quietas.png').unlink(missing_ok=True)
    try: k=quietas(o[...,::-1].copy(),F,models_dir)
    except Exception as e: k=None; print(f"   Sin proteger torres ni luna ({type(e).__name__}: {e})")
    if k is not None: cv2.imwrite(str(D/'fuegos_quietas.png'),cv2.dilate(k,np.ones((5,5),np.uint8))); pasa.append('fuegos_quietas.png'); print(f"   Torres, edificios y luna quietos: {k.mean()/2.55:.1f} %")
    suelo=max(.7,min(1,max(z['c'][1] for z in F)+.12)); preparar(D,dict(fuegos=F,suave=9,quitar=[[[0,suelo],[1,suelo],[1,1],[0,1]]],quitar_mascaras=[n for n in pasa if (D/n).exists()]))
    return True


def preparar(D,M):
    """Separa la luz de los fuegos del cielo y dice de qué explosión es cada trazo. M = {fuegos, quitar: polígonos que no se tocan, quitar_mascaras, suave, grano}."""
    if not M['fuegos']: return
    esc=json.loads((D/'escena.json').read_text(encoding='utf-8-sig')); A=esc['assets']
    nf=A.get('fondoPiezas') if (D/(A.get('fondoPiezas') or '-')).is_file() else A.get('fondo','fondo_sin.jpg')
    f0=cv2.imread(str(D/nf)); H0,W0=f0.shape[:2]; k=min(1,2560/max(W0,H0)); W,H=round(W0*k),round(H0*k); f=cv2.resize(f0,(W,H),interpolation=cv2.INTER_AREA) if W<W0 else f0
    M=dict(M,fuegos=M['fuegos'][:24]); q=4; p=cv2.resize(f,(W//q,H//q),interpolation=cv2.INTER_AREA)
    def sin_trazos(g):          # cielo: lo más oscuro de alrededor, suavizado; g = grosor que se quita, en fracción del alto
        k=g*H/q; c=cv2.morphologyEx(p,cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(max(3,int(k)|1),)*2)); return f.astype(np.float32)-cv2.resize(cv2.GaussianBlur(c,(0,0),k*.45),(W,H),interpolation=cv2.INTER_CUBIC)
    luz=sin_trazos(M.get('grano',.075)); fina=sin_trazos(M.get('grano_cohete',.045)); g=cv2.cvtColor(f,cv2.COLOR_BGR2GRAY).astype(np.float32)
    s=H/900; gx,gy=cv2.Sobel(g,5,1,0),cv2.Sobel(g,5,0,1); b=lambda x:cv2.GaussianBlur(x,(0,0),5*s); jx,jy,jz=b(gx*gx),b(gy*gy),b(gx*gy)
    ang=.5*np.arctan2(2*jz,jx-jy)+np.pi/2; coh=np.sqrt((jx-jy)**2+4*jz**2)/(jx+jy+1e-3)          # dirección del trazo y cuánto se define
    yy,xx=np.mgrid[0:H,0:W].astype(np.float32); C=[]; Wt=[]
    for z in M['fuegos']:
        if z.get('tipo')=='cohete':
            a=np.array(z['base'])*[W,H]; t=np.array(z['c'])*[W,H]; e=t-a; n=np.hypot(*e); u=e/n; al=(xx-a[0])*u[0]+(yy-a[1])*u[1]; d=np.abs(-(xx-a[0])*u[1]+(yy-a[1])*u[0]); an=z.get('ancho',.012)*H
            d=np.hypot(d,np.maximum(0,np.maximum(-al,al-n))); w=np.clip(1.6-d/an,0,1); C.append(np.where(w>0,d/an*.6-.6,9)); Wt.append(w)
        else:
            x,y=z['c'][0]*W,z['c'][1]*H; d=np.hypot(xx-x,yy-y)/(z['r']*H); mal=np.abs(np.sin(ang-np.arctan2(yy-y,xx-x)))
            C.append(np.where(d<1.2,.55*d+1.1*coh*mal,9)); Wt.append(np.clip((1.2-d)/.18,0,1))
    for z in M['fuegos']:      # el centro de cada explosión se pinta oscuro: apagada, ese hueco toma el color del cielo que lo rodea
        if z.get('tipo')=='cohete': continue
        d=np.hypot(xx-z['c'][0]*W,yy-z['c'][1]*H)/(z['r']*H); an=(d>.45)&(d<.75); t=d<.62
        if an.any(): cl=(f-luz)[an].mean(0); luz[t]-=np.maximum(0,cl-(f[t]-luz[t]))*np.clip((.62-d[t])/.4,0,1)[:,None]*M.get('relleno',.85)
    C=np.stack([np.where(x>8,9,cv2.GaussianBlur(x,(0,0),3*s)) for x in C]); i=C.argmin(0); w=np.take_along_axis(np.stack(Wt),i[None],0)[0]*(C.min(0)<8)
    no=np.zeros((H,W),np.float32)
    for P in M.get('quitar',[]): cv2.fillPoly(no,[np.int32(np.array(P)*[W,H])],1)
    for m in M.get('quitar_mascaras',[]):
        z=cv2.imread(str(D/m),0); no=np.maximum(no,cv2.dilate((cv2.resize(z,(W,H))>60).astype(np.float32),np.ones((5,5))))
    es=np.array([z.get('tipo')=='cohete' for z in M['fuegos']])[i]; se=np.max([np.zeros((H,W),np.float32)]+[w for w,z in zip(Wt,M['fuegos']) if z.get('tipo')!='cohete'],axis=0)[...,None]; luz=np.where(es[...,None],np.maximum(fina*(1-se)+luz*se,0),luz); luz*=(w*(1-cv2.GaussianBlur(no,(0,0),M.get('suave',2.5)*s)))[...,None];  idx=np.where(w>0,i+1,0).astype(np.uint8)
    out=[]; O=np.array(M['fuegos'],object)
    for n,z in enumerate(M['fuegos']):
        m=(idx==n+1); v=f[m].astype(np.float32); pe=np.maximum(luz[m],0).sum(1)**2+1e-3; col=(v*pe[:,None]).sum(0)/pe.sum() if len(v) else np.ones(3); col=col[::-1]/max(1,col.max())
        au=(n*.61803)%1; z=dict(z); z['r']=z.get('r',.1); z.setdefault('fase',round(au,3)); z.setdefault('periodo',round((4.6 if z.get('tipo')=='cohete' else 7.0)+1.8*((n*.381)%1),2)); z['color']=[round(float(x),3) for x in col]; out.append(z)
    luzs=luz.copy(); cv2.imwrite(str(D/'pirotecnia_luz.png'),np.clip(np.rint(128+luz/2),0,255).astype(np.uint8))      # con signo, a medio paso
    luz=np.clip(luz,0,255).astype(np.uint8); bor=np.ones((H,W),np.float32); seg=np.argsort(C,axis=0)[1] if len(C)>1 else i*0; seg=np.where(np.take_along_axis(C,seg[None],0)[0]<8,seg+1,0)      # cuánto falta para la explosión vecina y cuál es
    for n in range(1,len(C)+1):
        m=idx==n; otro=(idx>0)&~m
        if m.any() and otro.any(): x,y,a,b_=cv2.boundingRect(m.astype(np.uint8)); t=np.s_[max(0,y-40):y+b_+40,max(0,x-40):x+a+40]; di=cv2.distanceTransform((~otro[t]).astype(np.uint8),cv2.DIST_L2,3)/(34*s); bor[t]=np.where(m[t],np.clip(di,0,1),bor[t])
    cv2.imwrite(str(D/'pirotecnia_indice.png'),np.dstack([np.where(idx>0,seg,0).astype(np.uint8),np.rint(bor*255).astype(np.uint8),idx]))
    (D/'pirotecnia.json').write_text(json.dumps(dict(luz='pirotecnia_luz.png',indice='pirotecnia_indice.png',fuegos=out),ensure_ascii=False),encoding='utf-8')
    A['pirotecnia']='pirotecnia.json'
    for q in esc['capas']:
        if q.get('tipo')=='rayos': q['visible']=False      # salen del punto más brillante, que aquí es un fuego: al apagarse quedarían solos
    esc['assets']=A; t=D/'escena.json.tmp'; t.write_text(json.dumps(esc,ensure_ascii=False,indent=2),encoding='utf-8'); os.replace(t,D/'escena.json')      # al final y de una vez: un fallo antes deja la escena como estaba


if __name__=='__main__':      # autoprueba: dos explosiones dibujadas, un farol y una rejilla de luces
    im=np.full((900,1600,3),40,np.uint8)
    for cx,cy,r in((700,300,190),(1200,420,120)):
        for a in np.linspace(0,2*np.pi,36,endpoint=False): cv2.line(im,(int(cx+22*np.cos(a)),int(cy+22*np.sin(a))),(int(cx+r*np.cos(a)),int(cy+r*np.sin(a))),(200,220,255),3,cv2.LINE_AA)
    cv2.circle(im,(300,600),50,(120,220,255),-1)
    for x in range(100,1500,40): cv2.rectangle(im,(x,800),(x+16,820),(150,220,255),-1)
    m=marcas(im,.9); assert m and len(m['fuegos'])==2,m; [min(np.hypot(z['c'][0]*1600-a,z['c'][1]*900-b) for a,b in((700,300),(1200,420)))<25 or exit('centro mal '+str(z)) for z in m['fuegos']]
    assert marcas(im,.2) is None and marcas(np.full((900,1600,3),40,np.uint8),.9) is None; print('bien',m)
    F=confirmar(im,m,lambda r,t:[[.9]]*2+[[.9],[.3]]); assert len(F)==1 and 'fase' not in F[0]; print('confirmar bien')
