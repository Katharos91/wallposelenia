# ============================================================================
# Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
# https://github.com/Katharos91/wallposelenia · Licensed under MIT
# ============================================================================
"""Pelo y telas con huesos para «Crear» (22-12-2026, COPIA de prueba: efectos_22-12/crear).

`generar(proyecto)` limpia la separación del pelo (el recorte trae fondo pegado entre los mechones), saca cadenas de huesos
del pelo y de las telas sueltas y escribe rig_pelo.json y rig_telas.json; el motor (construirRigPelo, dibujarTela) las mueve.
Todo se calcula antes de escribir: sin cara, sin pelo o con cualquier fallo devuelve False y queda el resultado de siempre.
"""
import json
import os
import time
from pathlib import Path

import cv2
import numpy as np

from studio.pelo_frontal import rellenar

J=11            # nudos por cadena
ANCHO=2560      # todos los radios de este archivo están medidos a este ancho

# --- camino más corto desde la cabeza a cada punta (Gemini, agentes/v4/encargos/cadenas_pelo) ---
from heapq import heappop, heappush
import math


def cadenas(mascara, raices, n_max=28, radio=6.0, min_largo=12.0, puente=8.0) -> tuple:
    alto = len(mascara)
    if alto == 0:
        return ([], [])
    ancho = len(mascara[0])
    if ancho == 0:
        return ([], [])

    n = ancho * alto
    inf = math.inf
    dist_flat = [inf] * n
    cola = []

    for rx, ry in raices:
        if 0 <= rx < ancho and 0 <= ry < alto:
            idx = int(ry) * ancho + int(rx)
            if dist_flat[idx] != 0.0:
                dist_flat[idx] = 0.0
                heappush(cola, (0.0, idx))

    if not cola:
        return ([], [])

    puente_f = float(puente)
    sqrt2 = math.sqrt(2.0)
    puente_d = sqrt2 * puente_f

    pelo = bytearray(n)
    costo_o = [puente_f] * n
    costo_d = [puente_d] * n
    pos = 0
    for fila in mascara:
        for v in fila:
            if v:
                pelo[pos] = 1
                costo_o[pos] = 1.0
                costo_d[pos] = sqrt2
            pos += 1

    padre = [-1] * n
    w1 = ancho - 1
    h1 = alto - 1

    while cola:
        d, idx = heappop(cola)
        if d > dist_flat[idx]:
            continue

        y, x = divmod(idx, ancho)
        if 0 < x < w1 and 0 < y < h1:
            r_sup = idx - ancho
            r_inf = idx + ancho

            ni = r_sup - 1
            nd = d + costo_d[ni]
            if nd < dist_flat[ni]:
                dist_flat[ni] = nd
                padre[ni] = idx
                heappush(cola, (nd, ni))

            nd = d + costo_o[r_sup]
            if nd < dist_flat[r_sup]:
                dist_flat[r_sup] = nd
                padre[r_sup] = idx
                heappush(cola, (nd, r_sup))

            ni = r_sup + 1
            nd = d + costo_d[ni]
            if nd < dist_flat[ni]:
                dist_flat[ni] = nd
                padre[ni] = idx
                heappush(cola, (nd, ni))

            ni = idx - 1
            nd = d + costo_o[ni]
            if nd < dist_flat[ni]:
                dist_flat[ni] = nd
                padre[ni] = idx
                heappush(cola, (nd, ni))

            ni = idx + 1
            nd = d + costo_o[ni]
            if nd < dist_flat[ni]:
                dist_flat[ni] = nd
                padre[ni] = idx
                heappush(cola, (nd, ni))

            ni = r_inf - 1
            nd = d + costo_d[ni]
            if nd < dist_flat[ni]:
                dist_flat[ni] = nd
                padre[ni] = idx
                heappush(cola, (nd, ni))

            nd = d + costo_o[r_inf]
            if nd < dist_flat[r_inf]:
                dist_flat[r_inf] = nd
                padre[r_inf] = idx
                heappush(cola, (nd, r_inf))

            ni = r_inf + 1
            nd = d + costo_d[ni]
            if nd < dist_flat[ni]:
                dist_flat[ni] = nd
                padre[ni] = idx
                heappush(cola, (nd, ni))
        else:
            has_l = x > 0
            has_r = x < w1
            if y > 0:
                r_sup = idx - ancho
                if has_l:
                    ni = r_sup - 1
                    nd = d + costo_d[ni]
                    if nd < dist_flat[ni]:
                        dist_flat[ni] = nd
                        padre[ni] = idx
                        heappush(cola, (nd, ni))
                nd = d + costo_o[r_sup]
                if nd < dist_flat[r_sup]:
                    dist_flat[r_sup] = nd
                    padre[r_sup] = idx
                    heappush(cola, (nd, r_sup))
                if has_r:
                    ni = r_sup + 1
                    nd = d + costo_d[ni]
                    if nd < dist_flat[ni]:
                        dist_flat[ni] = nd
                        padre[ni] = idx
                        heappush(cola, (nd, ni))
            if has_l:
                ni = idx - 1
                nd = d + costo_o[ni]
                if nd < dist_flat[ni]:
                    dist_flat[ni] = nd
                    padre[ni] = idx
                    heappush(cola, (nd, ni))
            if has_r:
                ni = idx + 1
                nd = d + costo_o[ni]
                if nd < dist_flat[ni]:
                    dist_flat[ni] = nd
                    padre[ni] = idx
                    heappush(cola, (nd, ni))
            if y < h1:
                r_inf = idx + ancho
                if has_l:
                    ni = r_inf - 1
                    nd = d + costo_d[ni]
                    if nd < dist_flat[ni]:
                        dist_flat[ni] = nd
                        padre[ni] = idx
                        heappush(cola, (nd, ni))
                nd = d + costo_o[r_inf]
                if nd < dist_flat[r_inf]:
                    dist_flat[r_inf] = nd
                    padre[r_inf] = idx
                    heappush(cola, (nd, r_inf))
                if has_r:
                    ni = r_inf + 1
                    nd = d + costo_d[ni]
                    if nd < dist_flat[ni]:
                        dist_flat[ni] = nd
                        padre[ni] = idx
                        heappush(cola, (nd, ni))

    dist = [dist_flat[y * ancho : (y + 1) * ancho] for y in range(alto)]

    if n_max <= 0:
        return (dist, [])

    candidatos = [
        (-dist_flat[i], i)
        for i in range(n)
        if pelo[i] and min_largo <= dist_flat[i] < inf
    ]
    if not candidatos:
        return (dist, [])
    candidatos.sort()

    franjas = []
    if radio >= 0.0:
        r_y = h1 if radio >= h1 else int(math.floor(radio))
        for dy in range(-r_y, r_y + 1):
            ady = abs(dy)
            if ady > radio:
                continue
            if radio >= math.hypot(w1, ady):
                dx_max = w1
            else:
                dx_max = int(math.floor(math.sqrt(max(0.0, radio * radio - ady * ady))))
                while dx_max < w1 and math.hypot(dx_max + 1, ady) <= radio:
                    dx_max += 1
                while dx_max > 0 and math.hypot(dx_max, ady) > radio:
                    dx_max -= 1
            franjas.append((dy, dx_max))

    cubierto = bytearray(n)
    unos = b"\x01" * ancho
    lista = []
    cursor = 0
    total_cand = len(candidatos)

    while len(lista) < n_max:
        while cursor < total_cand and cubierto[candidatos[cursor][1]]:
            cursor += 1
        if cursor >= total_cand:
            break

        punta = candidatos[cursor][1]
        camino = []
        cur = punta
        while cur != -1:
            camino.append((cur % ancho, cur // ancho))
            cur = padre[cur]
        camino.reverse()
        lista.append(camino)

        if franjas:
            for cx, cy in camino:
                for dy, dx_max in franjas:
                    ny = cy + dy
                    if 0 <= ny < alto:
                        row = ny * ancho
                        x0 = cx - dx_max
                        if x0 < 0:
                            x0 = 0
                        x1 = cx + dx_max + 1
                        if x1 > ancho:
                            x1 = ancho
                        cubierto[row + x0 : row + x1] = unos[: x1 - x0]

    return (dist, lista)

# --- separación limpia del pelo ---
N=lambda r:np.ones((2*r+1,)*2,np.uint8)
el=lambda r:cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(2*r+1,)*2)
dil=lambda m,r:cv2.dilate(m.astype(np.uint8),el(r))>0
ero=lambda m,r:cv2.erode(m.astype(np.uint8),el(r))>0
def color(px,B=32):
    """log-probabilidad de un color Lab según un histograma 3D suavizado de la muestra (sin dependencias)"""
    q=(px/256*B).astype(int).clip(0,B-1); h=np.bincount(q@np.array([B*B,B,1]),minlength=B**3).reshape(B,B,B).astype(np.float32)
    if not h.sum(): raise ValueError('sin muestra de color')      # sin esto saldrían NaN callados
    k=np.array([.06,.24,.4,.24,.06])
    for ax in range(3): h=np.apply_along_axis(np.convolve,ax,h,k,'same')
    h=np.log(h/h.sum()+2e-7)
    return lambda x:h[tuple(np.moveaxis((x/256*B).astype(int).clip(0,B-1),-1,0))]
def mechones_cortados(lab,fig,sp,cuerpo,ho,fo):
    """Lo que falta de un mechón que el recorte de la figura partió por la mitad (el rizo de Columbina): fuera de la figura, sale del pelo
    por un cuello estrecho, tiene su color, contrasta con lo que lo rodea, tiene el borde nítido (un brillo o un halo del fondo no) y se acaba cerca. Un trozo
    pequeño, o que asoma al otro lado de algo que lo tapa (una flor), solo si color, contraste y borde son clarísimos;
    y el que salta tiene que seguir a la punta de un mechón, no estar al costado de la melena (un paraguas, un pétalo).
    Devuelve lo recuperado y los puentes: el hueco entre la punta y el trozo que salta, que al moverse quedaría a la vista. ho/fo: log-probabilidad de pelo y de fondo."""
    W=max(fig.shape); lejos=.12*W; ds=cv2.distanceTransform((~sp).astype(np.uint8),cv2.DIST_L2,5); z=~fig&~cuerpo&(ds<lejos)
    lx=np.full(fig.shape,-9.,np.float32); lx[z]=ho(lab[z])-fo(lab[z]); m=z&~sp&(cv2.GaussianBlur(np.clip(lx,-6,6),(0,0),1)>0)
    n,e,st,_=cv2.connectedComponentsWithStats(m.astype(np.uint8)); sale=np.zeros_like(sp); base=sp.copy(); puente=np.zeros(sp.shape,np.uint8); inf=[]
    gr=cv2.dilate(np.max([np.hypot(cv2.Sobel(lab[...,k],cv2.CV_32F,1,0),cv2.Sobel(lab[...,k],cv2.CV_32F,0,1)) for k in range(3)],0),N(2))
    salto=.016*W; pega=set(np.unique(e[m&(ds<3)]).tolist())
    for i in sorted(np.unique(e[m&(ds<salto)]).tolist(),key=lambda i:i not in pega):      # primero los pegados: alargan la punta de la que se salta
        x,y,a,b,ar=st[i]
        if ar<40 or ar>=.006*fig.size: continue
        w=(slice(max(y-12,0),y+b+12),slice(max(x-12,0),x+a+12)); q=e[w]==i; llega=float(ds[w][q].max()); cuello=int((q&(ds[w]<3)).sum())/2
        grosor=2*float(cv2.distanceTransform(np.pad(q,1).astype(np.uint8),cv2.DIST_L2,5).max()); anillo=dil(q,7)&~dil(q,3)&~sp[w]&~cuerpo[w]&~fig[w]
        con=float(np.linalg.norm(np.median(lab[w][ero(q,1)],0)-np.median(lab[w][anillo],0))) if anillo.any() and ero(q,1).any() else 0
        bor=q&~ero(np.pad(q,1),1)[1:-1,1:-1]&(ds[w]>6); nit=float((gr[w][bor]>90).mean()) if bor.any() else 0
        ok=ar>=120 and nit>.7 and llega>14 and llega<lejos-3 and cuello<1.2*llega and ar/grosor**2>2 and con>25
        claro=nit>.9 and con>60 and np.median(lx[w][q])>1 and ar/grosor**2>1
        if i in pega: ok=ok or claro and llega>6 and cuello<2*llega and ar<400
        else:
            R=int(salto); cy,cx=np.unravel_index(np.where(q,ds[w],1e9).argmin(),q.shape); cy+=w[0].start; cx+=w[1].start; w2=(slice(max(int(cy)-2*R,0),int(cy)+2*R),slice(max(int(cx)-2*R,0),int(cx)+2*R)); hay=base[w2]
            P=np.argwhere(hay); ok=False
            if claro and llega<1.2*salto and ar<400 and len(P):
                dh=cv2.distanceTransform((~hay).astype(np.uint8),cv2.DIST_L2,5); ay,ax=np.unravel_index(np.where(e[w2]==i,dh,1e9).argmin(),dh.shape)      # el par más cercano, contando la punta ya alargada
                qy,qx=P[np.argmin(((P-(ay,ax))**2).sum(1))]; Y,X=np.ogrid[:hay.shape[0],:hay.shape[1]]; disco=(Y-qy)**2+(X-qx)**2<(R//2)**2; ok=float(hay[disco].mean())<.34
                if ok and np.hypot(qy-ay,qx-ax)<.01*W:
                    p=np.argwhere((e[w2]==i)&((Y-ay)**2+(X-ax)**2<49)|hay&((Y-qy)**2+(X-qx)**2<49)); v=puente[w2].copy(); cv2.fillConvexPoly(v,cv2.convexHull(p[:,::-1].astype(np.int32)),1); puente[w2]=v
        inf.append((int(x),int(y),int(ar),round(llega),round(cuello),round(grosor),round(con),round(nit,2),int(i in pega),int(ok)))
        if ok:
            sale[w]|=q
            if i in pega: base[w]|=q
    print('  mechones cortados (x,y,area,llega,cuello,grosor,contraste,nitidez,pegado,ok)',sorted(inf,key=lambda t:(-t[-1],-t[2]))[:16]); puente=(puente>0)&~sp&~sale&~cuerpo; return sale|puente,puente
def separa(orig,fig,pelo,otros,fondo,cab,chispas=False):
    """bool fig/pelo/otros -> alfa del pelo (0-1), cuerpo (bool), hueco (bool). `otros`: piel, ropa, ojos y accesorios."""
    lab=cv2.cvtColor(cv2.GaussianBlur(orig,(0,0),.6),cv2.COLOR_BGR2LAB).astype(np.float32)
    ring=dil(fig,70)&~dil(fig,3); h=color(lab[ero(pelo,4)]); b=color(lab[ring])
    lr=np.full(fig.shape,-9.,np.float32); z=fig&~(otros&~pelo); lr[z]=h(lab[z])-b(lab[z])
    lr=np.where(z,cv2.GaussianBlur(np.clip(lr,-12,12),(0,0),.7),lr)
    # pelo claro sobre fondo claro: el color no decide bien y borraría mechones enteros; lo etiquetado como pelo se respeta.
    # Medido en 9 láminas (duda = pelo que se parece al fondo): limpian bien con 0,01-0,11 y rompen con 0,17-0,54.
    duda=float((lr[ero(pelo,5)]<1).mean()); prud=not duda<.14; print(f'   huesos: duda de color {duda:.2f}'+(' (modo prudente)' if prud else ''))
    # cuerpo: lo etiquetado, y lo sin etiqueta que lo toca más de cerca que al pelo
    cuerpo=otros&~pelo&fig; n,e,st,_=cv2.connectedComponentsWithStats(cuerpo.astype(np.uint8))
    for i in range(1,n):
        if st[i,4]<250: cuerpo[e==i]=False
    dc=cv2.distanceTransform((~cuerpo).astype(np.uint8),cv2.DIST_L2,5); dp=cv2.distanceTransform((~pelo).astype(np.uint8),cv2.DIST_L2,5)
    sin=fig&~pelo&~cuerpo; cuerpo|=sin&(dc<=dp)&(dc<14)
    # un objeto sin etiqueta lejos del pelo (el abanico) es cuerpo, no un hueco entre mechones
    sin&=~cuerpo; gordo=cv2.morphologyEx(sin.astype(np.uint8),cv2.MORPH_OPEN,el(6)); n,e=cv2.connectedComponents(gordo)
    lejos=np.setdiff1d(np.arange(1,n),np.unique(e[dp<=25])); cuerpo|=sin&dil(np.isin(e,lejos),9)
    zona=fig&~cuerpo
    # tercera clase: lo que tiene color de piel o ropa y está pegado al cuerpo (oreja, cuello, lazo) no es pelo ni hueco
    k=color(lab[ero(cuerpo,3)]); lk=np.full(fig.shape,-9.,np.float32); lk[zona]=k(lab[zona])-np.maximum(h(lab[zona]),b(lab[zona]))
    dc=cv2.distanceTransform((~cuerpo).astype(np.uint8),cv2.DIST_L2,5)
    ck=zona&(cv2.GaussianBlur(np.clip(lk,-6,6),(0,0),1.5)>1.2)&(dc<.03*max(fig.shape))
    n,e,st,_=cv2.connectedComponentsWithStats(ck.astype(np.uint8)); ck&=~np.isin(e,np.nonzero(st[:,4]<120)[0])&~(pelo&prud); cuerpo|=ck; zona&=~ck
    hueco=zona&(lr<0)&~(pelo&prud)
    # en la cabeza un hueco tiene que parecerse de verdad a lo de detrás: si no, es oreja, cara o reflejo del flequillo
    gf=cv2.cvtColor(cv2.GaussianBlur(fondo,(0,0),4),cv2.COLOR_BGR2LAB).astype(np.float32); df=np.linalg.norm(lab-gf,axis=2)
    mal=hueco&cab&(df>28); hueco&=~mal; q=mal&~pelo; cuerpo|=q; zona&=~q
    n,e,st,_=cv2.connectedComponentsWithStats(hueco.astype(np.uint8))             # motas: reflejos del pelo, no fondo
    chico=np.isin(e,np.nonzero(st[:,4]<60)[0]); hueco&=~chico
    cd=np.bincount(e.ravel(),dc.ravel(),n)/np.maximum(st[:,4],1); med=np.bincount(e.ravel(),df.ravel(),n)/np.maximum(st[:,4],1); raro=[i for i in range(1,n) if st[i,4]>=60 and med[i]>55 and cd[i]<10]
    print('  huecos',int((st[1:,4]>=60).sum()),'raros',[(int(st[i,4]),int(med[i])) for i in raro][:12]); raro+=[i for i in range(1,n) if st[i,4]<600 and cd[i]<14]; q=np.isin(e,raro); hueco&=~q; cuerpo|=q; zona&=~q
    # un hueco metido en el pelo que no llega a parecerse a lo que hay detrás es brillo del pelo
    sp=zona&~hueco
    # objetos sin etiqueta que no son pelo pasan enteros al cuerpo: por tono (cinta roja, cristal azul) o por compactos y pegados a la ropa (hebilla)
    ho=h(lab); pro=np.percentile(ho[pelo],25); lo,hi=np.percentile(lab[ero(pelo,4)][:,1:],[5,95],axis=0); tono=lambda x:np.linalg.norm(np.maximum(np.maximum(lo-x,x-hi),0),axis=-1)
    n,er=cv2.connectedComponents(cv2.morphologyEx((sp&(tono(lab[...,1:])>5)).astype(np.uint8),cv2.MORPH_OPEN,el(1)))
    su=cv2.morphologyEx((sp&~dil(pelo,3)).astype(np.uint8),cv2.MORPH_OPEN,el(2)); n,e,t_,_=cv2.connectedComponentsWithStats(su); inf=[]
    for i in range(1,n):
        x,y,a,b_,ar=t_[i]
        if ar<150: continue
        w_=(slice(max(y-8,0),y+b_+8),slice(max(x-8,0),x+a+8)); q=e[w_]==i; to=float(tono(np.median(lab[w_][q][:,1:],axis=0)))
        lar=ar/max(cv2.distanceTransform(np.pad(q,1).astype(np.uint8),cv2.DIST_L2,5).max(),1)**2; fuera=to>6 or (lar<15 and (ar>3000 or np.median(ho[w_][q])<pro) and dc[w_][q].min()<10)
        inf.append((int(x),int(y),int(ar),round(to,1),int(lar),int(fuera)))
        if fuera: q=dil(q,6)&sp[w_]&((tono(lab[w_][...,1:])>3)|(dil(q,3)&~pelo[w_])); cuerpo[w_]|=q; sp[w_]&=~q
        if to>6: v=np.setdiff1d(np.unique(er[w_][dil(e[w_]==i,6)]),[0]); q=dil(np.isin(er,v),2)&sp; cuerpo|=q; sp&=~q      # lo que sigue de la misma cinta, aunque esté etiquetado como pelo
    print('  sin etiqueta (x,y,area,tono,largo,fuera)',inf[:26])
    # un rayo de luz recto que cruza un mechón no lo corta: es parte de lo que se ve sobre el pelo
    g=cv2.cvtColor(orig,cv2.COLOR_BGR2GRAY); th=cv2.morphologyEx(g,cv2.MORPH_TOPHAT,el(9)); ray=np.zeros(fig.shape,np.uint8); W_=fig.shape[1]
    for l in np.reshape(L if (L:=cv2.HoughLinesP((th>28).astype(np.uint8),1,np.pi/720,120,minLineLength=int(.1*W_),maxLineGap=14)) is not None else [],(-1,4)): cv2.line(ray,l[:2].tolist(),l[2:].tolist(),1,13)
    q=hueco&(ray>0)&(cv2.morphologyEx(sp.astype(np.uint8),cv2.MORPH_CLOSE,el(14))>0); sp|=q; hueco&=~q; print('  rayos',int(q.sum()))
    # borde dentado: se alisa solo donde el mechón es grueso
    q=dil(cv2.morphologyEx(sp.astype(np.uint8),cv2.MORPH_OPEN,el(6))>0,3); li=(cv2.GaussianBlur(sp.astype(np.float32),(0,0),2.2)>.5)&zona; qu=sp&~li&q; sp=np.where(q,li&(sp|hueco),sp); hueco=(hueco&~sp)|qu
    # motas sueltas lejos del pelo etiquetado
    n,e,t_,_=cv2.connectedComponentsWithStats(sp.astype(np.uint8)); con=np.unique(e[pelo]); q=sp&~np.isin(e,con); cuerpo|=q&(dc<40); hueco|=q&(dc>=40); sp&=~q
    # puntas finas que el recorte dejó en el fondo: trazo más oscuro o más claro que su entorno, color de pelo y unido al pelo
    raya=np.maximum(cv2.morphologyEx(g,cv2.MORPH_BLACKHAT,el(9)),cv2.morphologyEx(g,cv2.MORPH_TOPHAT,el(9)))
    c2=dil(sp,int(.04*max(fig.shape)))&~fig; lx=np.zeros(fig.shape,np.float32); lx[c2]=h(lab[c2])-b(lab[c2]); q=(c2&(raya>9))|sp; n,e,t_,_=cv2.connectedComponentsWithStats((c2&(raya>9)).astype(np.uint8)); fu=np.bincount(e[c2&(raya>28)&(lx>0)],minlength=n); de=np.bincount(e[c2&(lx>0)],minlength=n)/np.maximum(t_[:,4],1)      # `de`: cuánto tiene color de pelo (el borde de un tronco, poco)
    toca=np.unique(e[dil(sp,2)]); ex=np.isin(e,[i for i in toca if i and fu[i]>50 and t_[i,4]<6000 and de[i]>.4]); print('  puntas recuperadas',int(ex.sum()),[(int(t_[i,0]),int(t_[i,1]),int(t_[i,4]),round(float(de[i]),2)) for i in toca if i and fu[i]>50 and 400<t_[i,4]<6000][:12]); sp0=sp.copy(); sp|=ex
    mas,puente=mechones_cortados(lab,fig,sp,cuerpo,h,b); sp|=mas
    if chispas:                                                                  # fuegos artificiales detrás: lo rescatado que se aleja de la figura son chispas (Miku, 25-12)
        m=(ex|mas)&~sp0; lejos=~dil(fig,int(.012*max(fig.shape))); _,e=cv2.connectedComponents(m.astype(np.uint8)); fu=np.unique(e[m&lejos]); q=m&np.isin(e,fu); sp&=~q; puente&=~dil(q,3); print('  chispas fuera del pelo',int(q.sum()),'de',int(m.sum()))
    if puente.any(): orig[puente]=rellenar(orig,~ero(sp&~dil(puente,1),1))[puente]      # el pelo que tapaba la flor, del color de los dos lados
    cuerpo|=dil(cuerpo&fig,5)&~fig&~sp&(raya>22)                                 # el contorno que el recorte se comió
    # una cinta que el recorte dejó fuera: distinta del fondo ya relleno, con color de ropa, pegada a la figura
    z2=~fig&~sp&dil(fig,70)&(np.abs(orig.astype(int)-fondo).sum(2)>60); v=np.zeros(fig.shape,np.float32); v[z2]=k(lab[z2])-b(lab[z2]); n,e,t_,_=cv2.connectedComponentsWithStats((z2&(cv2.GaussianBlur(v,(0,0),1)>1.5)).astype(np.uint8))
    q=np.isin(e,np.nonzero(t_[:,4]>200)[0])&(e>0); print('  cinta fuera',int(q.sum())); cuerpo|=q
    # isla suelta del cuerpo con más color de fondo que de ropa: es fondo
    n,e,t_,_=cv2.connectedComponentsWithStats(cuerpo.astype(np.uint8)); is_=0
    for i in np.nonzero(t_[:,4]<8000)[0]:
        x,y,a,b_,ar=t_[i]; w_=(slice(y,y+b_),slice(x,x+a)); q=e[w_]==i; c_=lab[w_][q]
        if np.median(b(c_)-k(c_))>0: cuerpo[w_]&=~q; hueco[w_]|=q&fig[w_]; is_+=1
    print('  islas de fondo',is_)
    return sp,cuerpo,hueco,prud
def alfa_suave(orig,sp,cuerpo,fondo2):
    F=rellenar(orig,~ero(sp,2)).astype(np.float32); B=np.where(dil(cuerpo,1)[...,None],rellenar(orig,~cuerpo),fondo2).astype(np.float32)
    I=orig.astype(np.float32); d=F-B; a=((I-B)*d).sum(-1)/np.maximum((d*d).sum(-1),1)
    fino=dil(sp,2)&~ero(sp,2); s=cv2.GaussianBlur(sp.astype(np.float32),(0,0),.8)
    fiable=(d*d).sum(-1)>40**2
    al=np.where(fino,np.where(fiable,np.clip(a*1.15-.06,0,1)*np.clip(s*2.2,0,1),s),sp.astype(np.float32))
    col=np.where((al<.95)[...,None],F,I)                                 # sin color del fondo en el borde
    return al,col.clip(0,255).astype(np.uint8)
def lama_borde(img,hueco,ver,L=1024):          # casillas de 1024 a la mitad: 4 veces menos cálculo
    """LaMa a resolución real solo en las casillas donde asoma algo (`ver`); el resto, difuminado, que no se destapa nunca"""
    import time,onnxruntime as ort
    from studio.rellenar import _lama,LAMA
    from studio.download_models import MODELS_DIR
    op=ort.SessionOptions(); op.enable_cpu_mem_arena=False; op.intra_op_num_threads=max(4,(os.cpu_count() or 8)-4)
    from studio import sesion_onnx
    ses=sesion_onnx(MODELS_DIR/LAMA,op)
    H,W=hueco.shape; base=rellenar(img,hueco); ac=np.zeros((H,W,3),np.float32); pe=np.zeros((H,W),np.float32); falta=ver&hueco; v=np.outer(np.hanning(L+2)[1:-1],np.hanning(L+2)[1:-1]).astype(np.float32); t=time.time(); n=0
    falta=cv2.morphologyEx(falta.astype(np.uint8),cv2.MORPH_OPEN,N(1))>0
    while falta.sum()>400 and n<24:                       # la casilla que más tapa, centrada en lo que falta
        s_=cv2.boxFilter(falta.astype(np.float32),-1,(L//2,L//2),normalize=False,borderType=cv2.BORDER_CONSTANT); y,x=np.unravel_index(s_.argmax(),s_.shape); y0,x0=int(np.clip(y-L//2,0,H-L)),int(np.clip(x-L//2,0,W-L)); w=(slice(y0,y0+L),slice(x0,x0+L))
        m_=(512,512); ac[w]+=cv2.resize(_lama(ses,cv2.resize(img[w],m_,interpolation=cv2.INTER_AREA),cv2.resize(hueco[w].astype(np.uint8),m_,interpolation=cv2.INTER_AREA)>0),(L,L),interpolation=cv2.INTER_CUBIC).astype(np.float32)*v[...,None]; pe[w]+=v; n+=1; m=(slice(max(y-L//4,0),y+L//4),slice(max(x-L//4,0),x+L//4)); falta[m]=False
        if n in (1,5): print('  lama',n,round(time.time()-t,1),'s',flush=True)
    print('  lama casillas',n,round(time.time()-t),'s',flush=True); p=np.clip(pe*6,0,1)[...,None]
    return np.where(hueco[...,None],base*(1-p)+ac/np.maximum(pe,1e-6)[...,None]*p,img).astype(np.uint8)
def franja_tapado(o,sp,cuerpo):
    """Pelo que se deja quieto debajo, alrededor de lo que lo tapa por delante (flores, lunas): es un agujero de la melena y al mecerse asomaba el relleno borroso.
    Solo donde los trazos del pelo llegan al borde y quedan cortados. Si corren a lo largo de él, es el borde de verdad del mechón, junto al aire:
    ahí la copia quieta asomaba como una rayita oscura (el mechón morado de Columbina)."""
    H,W=sp.shape; dist=lambda m:cv2.distanceTransform(m.astype(np.uint8),cv2.DIST_L2,5)
    todo=cv2.copyMakeBorder((sp|cuerpo).astype(np.uint8),1,1,1,1,cv2.BORDER_REPLICATE); lleno=cv2.morphologyEx(todo,cv2.MORPH_CLOSE,el(round(.006*W)))
    n,e,st,_=cv2.connectedComponentsWithStats(1-lleno); lleno|=np.isin(e,[k for k in range(1,n) if st[k,4]<.006*W*H]).astype(np.uint8)
    da=dist((lleno==0)|(todo>0))[1:-1,1:-1]; fr=sp&(da<.012*W)&(dist(lleno)[1:-1,1:-1]>.01*W)
    # gradiente del dibujo a favor (g·n) o a través (g×n) de la normal al agujero: trazos paralelos al borde o cortados por él
    G=lambda q:(cv2.Sobel(q,cv2.CV_32F,1,0),cv2.Sobel(q,cv2.CV_32F,0,1)); nx,ny=G(cv2.GaussianBlur(da,(0,0),3)); q=np.hypot(nx,ny)+1e-6; nx/=q; ny/=q
    lab=cv2.cvtColor(cv2.GaussianBlur(o,(0,0),1),cv2.COLOR_BGR2LAB).astype(np.float32); m=ero(sp,3)&(da<.01*W); a=np.zeros((H,W),np.float32); c=a.copy()
    for k in range(3): gx,gy=G(lab[...,k]); a+=(gx*nx+gy*ny)**2; c+=(gx*ny-gy*nx)**2
    q=m*np.minimum(1,2e4/np.maximum(np.maximum(a,c),1)); a,c=(cv2.GaussianBlur((k*q).astype(np.float32),(0,0),9) for k in (a,c))      # tope común: conserva la proporción
    aire=cv2.morphologyEx(((lleno>0)&(todo==0))[1:-1,1:-1].astype(np.uint8),cv2.MORPH_OPEN,el(2))      # sin la costura de un píxel entre pelo y cuerpo
    return fr&~((dist(aire==0)<.012*W+3)&(c<=a+50))
def limpia(o,c,fondo,pelo,otros,cab,chispas=False):
    """lámina, figura BGRA, fondo relleno, máscaras bool -> capa del pelo, cuerpo sin pelo, fondo y figura nuevos"""
    H,W=c.shape[:2]; fig=c[...,3]>127
    sp,cuerpo,hueco,prud=separa(o,fig,pelo,otros,fondo,cab,chispas)
    # fondo: la lámina original donde no hay figura de verdad; detrás, el relleno que ya había
    real=(~fig|hueco)&~dil(sp|cuerpo,4)
    if prud:                                     # en modo prudente quedan rayitas del contorno: se quita lo fino y oscuro pegado al pelo, no una flor
        L_=cv2.cvtColor(o,cv2.COLOR_BGR2LAB)[...,0]; real&=~(dil(sp|cuerpo,10)&dil(cv2.morphologyEx(L_,cv2.MORPH_BLACKHAT,el(6))>12,1))
    real&=~fig|(cv2.morphologyEx(real.astype(np.uint8),cv2.MORPH_OPEN,el(3))>0)
    # detrás: cerca de lo visible, continuación de los colores reales; lejos, el relleno que ya había
    w=np.clip(1-cv2.distanceTransform((~real).astype(np.uint8),cv2.DIST_L2,5)/(.03*W),0,1)[...,None]
    fondo2=np.where((real&(dil(fig,12)|(np.abs(o.astype(int)-fondo).sum(2)<60)))[...,None],o,np.where(real[...,None],fondo,rellenar(o,~real)*w+fondo*(1-w))).astype(np.uint8)
    # rayitas de un mechón que el recorte partió: se quedaban flotando en el fondo al apartarse la melena
    lab=cv2.cvtColor(o,cv2.COLOR_BGR2LAB).astype(np.float32); lf=cv2.cvtColor(fondo2,cv2.COLOR_BGR2LAB).astype(np.float32); G=cv2.cvtColor(fondo2,cv2.COLOR_BGR2GRAY)
    an=dil(fig,70)&~dil(fig,3); ce=dil(sp,int(.03*W))
    if an.any() and ero(sp,4).any():
        ra=np.maximum(cv2.morphologyEx(G,cv2.MORPH_BLACKHAT,el(9)),cv2.morphologyEx(G,cv2.MORPH_TOPHAT,el(9)))[ce]; de_pelo,de_aire=color(lab[ero(sp,4)]),color(lab[an]); hp=de_pelo(lf[ce]); q=np.zeros((H,W),bool)
        q[ce]=(ra>18)&(hp>de_aire(lf[ce]))|(ra>60)&((hp>np.percentile(de_pelo(lab[sp]),5)-2.5)|dil(sp,int(.008*W))[ce]&(np.abs(fondo2[ce].astype(int)-fondo[ce]).sum(-1)>150))      # o, pegado a la melena, no está en el fondo ya relleno
        n,e,st,_=cv2.connectedComponentsWithStats(q.astype(np.uint8)); q=np.isin(e,np.nonzero((st[:,4]>12)&(st[:,4]<4000))[0])&(e>0); print('  rayitas borradas del fondo',int(q.sum()))
        if q.any(): fondo2=rellenar(fondo2,dil(q,3)).astype(np.uint8)
    al,colp=alfa_suave(o,sp,cuerpo,fondo2)
    capa=np.dstack([colp,(al*255).round().astype(np.uint8)])
    # cuerpo bajo el pelo: solo en lo cóncavo (entre partes del cuerpo), nunca un halo hacia fuera
    peq=cv2.resize(cuerpo.astype(np.uint8),(W//4,H//4),interpolation=cv2.INTER_AREA); r=int(.05*W/4)
    p=cv2.copyMakeBorder(peq,r,r,r,r,cv2.BORDER_CONSTANT); cie=cv2.morphologyEx(p,cv2.MORPH_CLOSE,el(r))[r:-r,r:-r]
    bajo=(cv2.resize(cie*255,(W,H),interpolation=cv2.INTER_LINEAR)>127)&dil(sp,2)|(dil(cuerpo,3)&dil(sp,2))
    # una melena que roza el cuerpo se aparta y dejaba ver el fondo por la rendija: debajo queda quieta una franja de ese mismo pelo.
    # El cierre quita la costura de un píxel entre pelo y cuerpo, que no es aire. No cerca del aire (sería un borde doble) ni en mechones con cuerpo a los dos lados (`cie`, ahí se rellena con cuerpo).
    dist=lambda m:cv2.distanceTransform(m.astype(np.uint8),cv2.DIST_L2,5)
    franja=sp&(cv2.resize(cie*255,(W,H),interpolation=cv2.INTER_LINEAR)<=127)&(dist(~cuerpo)<.014*W)&(dist(cv2.copyMakeBorder(cv2.morphologyEx((sp|cuerpo).astype(np.uint8),cv2.MORPH_CLOSE,el(4)),1,1,1,1,cv2.BORDER_REPLICATE))[1:-1,1:-1]>.014*W)
    franja|=franja_tapado(o,sp,cuerpo)
    franja&=dil(cv2.morphologyEx(sp.astype(np.uint8),cv2.MORPH_OPEN,el(8)),2)      # de una hebra fina no: se veía doble, una quieta y otra moviéndose
    print('  franja quieta',int(franja.sum()))
    ac=np.where(cuerpo,np.where(fig,c[...,3],255),np.where(bajo,255,0)).astype(np.uint8)
    hue=dil(sp,5); P=lama_borde(o,hue,bajo&~ero(sp,int(.022*W))); lp=[cv2.cvtColor(cv2.GaussianBlur(q,(0,0),3),cv2.COLOR_BGR2LAB).astype(np.float32) for q in (P,fondo2)]
    ac=np.where(~cuerpo&~dil(cuerpo,3)&(np.linalg.norm(lp[0]-lp[1],axis=2)<22),0,ac).astype(np.uint8); ac[franja]=255
    cue=np.dstack([np.where(franja[...,None],o,np.where((hue&~cuerpo)[...,None],P,rellenar(o,~cuerpo))),np.where(cuerpo&fig&ero(cuerpo,2),ac,cv2.GaussianBlur(ac,(0,0),.7))]); 
    cc=c.copy(); cc[...,3]=np.where(hueco&~dil(sp,1),0,c[...,3]); cc[...,:3]=o
    return capa,cue,fondo2,cc

# --- huesos ---
def craneo(m,cx,cy,hf,xx,yy):
    c=m&(np.hypot(xx-cx,yy-cy)<1.3*hf)                                    # hacia el pelo que rodea la cara
    if c.any(): cx,cy=.45*cx+.55*xx[c].mean(),.45*cy+.55*yy[c].mean()
    r=np.hypot(xx-cx,yy-cy); return m&(r<max(.62*hf,r[m].min()+3))
def huesos_pelo(alfa,cara,W=420,n_max=64,cel=100,cuerpo=None,suelta=None):
    """alfa HxW 0-1 del pelo, caras [(x0,y0,x1,y1)...] en 0-1 -> dict del rig. `suelta`: cuánto puede moverse cada sitio (calma)"""
    H0,W0=alfa.shape; H=round(W*H0/W0); asp=W0/H0; m=cv2.resize(alfa.astype(np.float32),(W,H),interpolation=cv2.INTER_AREA)>.25
    yy,xx=np.mgrid[:H,:W]; raiz=np.zeros_like(m); hc=np.array([(k[3]-k[1])*H for k in cara]); cc=np.array([((k[0]+k[2])/2*W,(k[1]+k[3])/2*H) for k in cara])
    for x0,y0,x1,y1 in cara:
        if (m&(np.hypot(xx-(x0+x1)/2*W,yy-(y0+y1)/2*H)<2*(y1-y0)*H)).any(): raiz|=craneo(m,(x0+x1)/2*W,(y0+y1)/2*H,(y1-y0)*H,xx,yy)
    if cuerpo is not None and len(cara):      # una coleta que sale de detrás del abrigo no toca la cabeza: su raíz es por donde asoma
        cu=cv2.dilate(cv2.resize(cuerpo.astype(np.float32),(W,H),interpolation=cv2.INTER_AREA),np.ones((7,7)))>.25; n,e,st,_=cv2.connectedComponentsWithStats(m.astype(np.uint8))
        for i in range(1,n):
            q=e==i; s=q&cu
            if raiz[q].any() or not s.any(): continue
            _,ec,sc,_=cv2.connectedComponentsWithStats(s.astype(np.uint8)); s=ec==1+int(sc[1:,4].argmax())      # el contacto mayor: la punta también puede rozar a otro
            ys,xs=np.nonzero(s); lj=np.hypot(xs[:,None]-cc[:,0],ys[:,None]-cc[:,1])/hc; k,f=np.unravel_index(lj.argmin(),lj.shape); Y,X=np.nonzero(q); r=np.hypot(X-xs[k],Y-ys[k]); pt=r>.8*r.max()
            # larga, cerca de una cabeza y con la punta al aire; medido en 25 láminas (24-12-2026): lo encajado entre telas y lo lejano se queda quieto
            if lj[k,f]<3 and r.max()>1.1*hc[f] and cu[Y[pt],X[pt]].mean()<.26: raiz|=s&(np.hypot(xx-xs[k],yy-ys[k])<.5*hc[f]); print(f'   huesos: coleta suelta con raíz propia ({int(q.sum())} px)')
    if not raiz.any(): return None
    dist,lista=cadenas(m.astype(int).tolist(),[tuple(p) for p in np.argwhere(raiz)[:,::-1]],n_max=n_max*min(3,len(cara)),radio=W*.018,min_largo=.22*hc.min())
    # cada mechón es de la cabeza de la que sale: con la cara mediana de todos, en un grupo el pelo de casi nadie se movía (24-12-2026)
    du=[int(np.argmin(np.hypot(*(cc-np.array(k[0])).T)/hc)) for k in lista]; la=[float(np.hypot(*np.diff(np.array(k,float),axis=0).T).sum()) for k in lista]
    turno=sorted((sum(du[j]==du[i] and (la[j],-j)>(la[i],-i) for j in range(len(lista))),i) for i in range(len(lista)) if la[i]>=.22*hc[du[i]])      # el más largo de cada una, luego el segundo...
    ele=sorted(i for _,i in turno[:n_max]); lista=[lista[i] for i in ele]; du=np.array([du[i] for i in ele],int)
    if not lista: return None
    D=np.array(dist,np.float32); D[~np.isfinite(D)]=0; S=H                                      # unidad: alto de la lámina
    aP=lambda p:np.stack([(p[:,0]+.5)/S,1-(p[:,1]+.5)/S],1)
    cad=[]
    for k in lista:
        p=aP(np.array(k,float)); q=cv2.GaussianBlur(p.astype(np.float32).reshape(-1,1,2),(1,0+15),4,borderType=cv2.BORDER_REPLICATE).reshape(-1,2); q[0]=p[0]; q[-1]=p[-1]
        s=np.r_[0,np.cumsum(np.hypot(*np.diff(q,axis=0).T))]; t=np.linspace(0,s[-1],J); cad.append(np.stack([np.interp(t,s,q[:,i]) for i in (0,1)],1))
    C=np.array(cad)                                                       # n x J x 2
    # malla
    n=cel; dx=1/n; gy=int(np.ceil(H0/(W0/n))); us=np.linspace(0,1,n+1); vs=np.linspace(0,1,gy+1)
    lleno=cv2.dilate((alfa>.01).astype(np.uint8),np.ones((9,9),np.uint8)); usa=np.zeros((gy,n),bool)
    for j in range(gy):
        for i in range(n): usa[j,i]=lleno[int(j*H0/gy):int(np.ceil((j+1)*H0/gy)),int(i*W0/n):int(np.ceil((i+1)*W0/n))].any()
    idv=-np.ones((gy+1,n+1),int); V=[]; T=[]
    def v(j,i):
        if idv[j,i]<0: idv[j,i]=len(V); V.append((us[i],1-vs[j]))
        return idv[j,i]
    for j,i in np.argwhere(usa):
        a,b,c_,d=v(j,i),v(j,i+1),v(j+1,i),v(j+1,i+1); T+= [a,b,d,a,d,c_]
    V=np.array(V,np.float32); P=np.stack([V[:,0]*asp,V[:,1]],1)
    Dv=cv2.remap(D,(V[:,0]*W-.5).astype(np.float32),((1-V[:,1])*H-.5).astype(np.float32),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE).ravel()/S
    # reparto: punto más cercano de cada cadena, penalizando estar a otra altura del recorrido (mechones que se cruzan)
    A0,B0=C[:,:-1],C[:,1:]; e=B0-A0; t=np.clip(((P[:,None,None]-A0)*e).sum(-1)/np.maximum((e*e).sum(-1),1e-9),0,1); q=A0+e*t[...,None]
    L=np.hypot(*np.moveaxis(np.diff(C,axis=1),-1,0)).sum(1); sc=(np.arange(J-1)+t)/(J-1)*L[None,:,None]
    dd=np.hypot(*np.moveaxis(P[:,None,None]-q,-1,0)); co=np.hypot(dd,.45*(sc-Dv[:,None,None])); jj=co.argmin(-1)
    g=lambda z:np.take_along_axis(z,jj[...,None],-1)[...,0]; cst=g(co); par=jj+g(t)
    o=np.argsort(cst,1)[:,:5]; w=np.take_along_axis(cst,o,1); sg=.028
    if w.shape[1]<5: w=np.pad(w,((0,0),(0,5-w.shape[1])),constant_values=9); o=np.pad(o,((0,0),(0,5-o.shape[1])))
    w=np.exp(-((w-w[:,:1])/sg)**2/2); w=np.maximum(w[:,:4]-w[:,4:5]+1e-6,0); w/=w.sum(1,keepdims=True); pr=np.take_along_axis(par,o[:,:4],1)
    # junto a la cabeza no se mueve; un pelo corto no llega nunca a 0,9 caras: se mide contra su propio largo
    dv=du[o[:,0]]; re=np.array([np.clip(.75*np.percentile(L[du==i],90)*S/hc[i],.35,.9)*hc[i] if (du==i).any() else hc[i] for i in range(len(hc))])
    fl=np.clip(Dv/(re[dv]/S),0,1); fl=fl*fl*(3-2*fl)
    # un mechón que asoma suelto (entre el brazo y la cintura) está detrás del cuerpo: si se mueve, se le monta encima
    nc,ec,sc,_=cv2.connectedComponentsWithStats(cv2.dilate(m.astype(np.uint8),np.ones((3,3),np.uint8))); su=np.isin(ec,[i for i in range(1,nc) if sc[i,4]<.2*m.sum() and not raiz[ec==i].any()])
    suelto=su.astype(np.float32)
    # donde la lámina corta el pelo solo se mueve a lo largo del borde (si entrara, se vería el corte)
    mu=lambda q:cv2.remap(q,(V[:,0]*W-.5).astype(np.float32),((1-V[:,1])*H-.5).astype(np.float32),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE).ravel()
    def freno(bd,ini,fin):
        if not bd.any(): return np.ones(len(V))
        q=np.clip((mu(cv2.distanceTransform(1-bd.astype(np.uint8),cv2.DIST_L2,5)/S)-ini)/(fin-ini),0,1); return q*q*(3-2*q)
    z=np.zeros_like(m); k=3; ho,ve=z.copy(),z.copy(); ho[-k:]=m[-k:]; ho[:k]|=m[:k]; ve[:,:k]=m[:,:k]; ve[:,-k:]|=m[:,-k:]
    fl=fl*(1-.85*np.clip(mu(cv2.dilate(suelto,np.ones((7,7)))),0,1)); fy,fx=freno(ho,.012,.22),freno(ve,.012,.22)
    if suelta is not None: fl=fl*mu(cv2.resize(suelta,(W,H),interpolation=cv2.INTER_AREA))
    vec=[set() for _ in V]
    T=np.array(T)
    for a,b,c_ in T.reshape(-1,3):
        vec[a]|={b,c_};vec[b]|={a,c_};vec[c_]|={a,b}
    ad=[(sorted(map(int,x))+[i]*8)[:8] for i,x in enumerate(vec)]
    R=lambda x,k=5:np.round(np.asarray(x,float),k).ravel().tolist()
    # una melena toda corta (Remielle: la punta más larga, 0,8 caras) casi no se mueve con huesos, y con más giro se hincha el cráneo: el pelo de siempre
    lp=[np.percentile(L[du==i]*H/hc[i],[75,90]) for i in set(du.tolist())]
    if max(q[0] for q in lp)<.85 and max(q[1] for q in lp)<1.8: return None      # 1,8 y no la punta: un trozo raro a lo lejos alargaba la de Furina; una coleta de verdad sí cuenta
    # con el mismo giro, un mechón corto se desplaza poco y encima el motor lo frenaba: en un grupo el pelo no se movía. `brio`, en caras:
    # 2 hasta una cara de largo y 1 desde tres
    brio=np.clip(2.5-.5*L*H/hc[du],1,2)
    return dict(asp=asp,J=J,n=len(C),cadenas=R(C),largo=R(L),brio=R(brio,3),uv=R(V),tri=T.tolist(),cad=o[:,:4].ravel().tolist(),par=R(pr,4),peso=R(w,4),flex=R(fl,4),fx=R(fx,3),fy=R(fy,3),vec=np.array(ad).ravel().tolist())
ss=lambda a,b,x:(lambda q:q*q*(3-2*q))(np.clip((x-a)/(b-a),0,1))
def huesos_tela(tel,W,H,piel,fig,cel=100,prot=(12,60),forzar=None):
    asp=W/H; C=[]; L=[]
    for c in tel:
        p=np.array(c['puntos'],float); p=np.stack([p[:,0]/H,1-p[:,1]/H],1); s=np.r_[0,np.cumsum(np.hypot(*np.diff(p,axis=0).T))]; t=np.linspace(0,s[-1],J*8)
        q=np.stack([np.interp(t,s,p[:,i]) for i in (0,1)],1); k=np.stack([np.convolve(np.pad(q[:,i],8,mode='reflect',reflect_type='odd'),np.ones(17)/17,'valid') for i in (0,1)],1); s=np.r_[0,np.cumsum(np.hypot(*np.diff(k,axis=0).T))]
        C.append(np.stack([np.interp(np.linspace(0,s[-1],J),s,k[:,i]) for i in (0,1)],1)); L.append(.30*c.get('blando',min(1,s[-1]/.30)))
    C=np.array(C); n=cel; gy=int(np.ceil(H/(W/n))); u,v=np.meshgrid(np.linspace(0,1,n+1),np.linspace(1,0,gy+1)); V=np.stack([u.ravel(),v.ravel()],1); P=V*[asp,1]
    A0,B0=C[:,:-1],C[:,1:]; e=B0-A0; t=np.clip(((P[:,None,None]-A0)*e).sum(-1)/np.maximum((e*e).sum(-1),1e-9),0,1); dd=np.hypot(*np.moveaxis(P[:,None,None]-(A0+e*t[...,None]),-1,0))
    jj=dd.argmin(-1); g=lambda z:np.take_along_axis(z,jj[...,None],-1)[...,0]; d=g(dd); par=jj+g(t); q=par/(J-1)
    an=np.array([c['ancho']/H for c in tel]); infl=1-ss(an,an*1.7,d)
    cre=np.where([bool(c.get('dos_puntas')) for c in tel],ss(0,.45,q)*(1-ss(.6,1,q)),ss(0,.7,q)); cf=infl*cre*np.array([c.get('fuerza',1) for c in tel])
    fl=cf.max(1); xy=np.stack([(V[:,0]*W-.5).clip(0,W-1),((1-V[:,1])*H-.5).clip(0,H-1)],1).astype(np.float32); mu=lambda m:cv2.remap(m.astype(np.float32),xy[:,0],xy[:,1],cv2.INTER_LINEAR).ravel()
    fl=fl*ss(*prot,mu(cv2.distanceTransform((~piel).astype(np.uint8),cv2.DIST_L2,5)))          # la piel no se estira
    bo=np.zeros((H,W),np.uint8); bo[:3]=fig[:3]; bo[-3:]=fig[-3:]; bv=np.zeros((H,W),np.uint8); bv[:,:3]=fig[:,:3]; bv[:,-3:]=fig[:,-3:]
    fr=lambda b:ss(.008,.17,mu(cv2.distanceTransform(1-b,cv2.DIST_L2,5))/H) if b.any() else np.ones(len(V)); fy,fx=fr(bo),fr(bv)
    pe=np.exp(-(d/an)**2)+1e-9; o=np.argsort(-pe,1)[:,:4]; w=np.take_along_axis(pe,o,1); w/=w.sum(1,keepdims=True); pr=np.take_along_axis(par,o,1)
    f4=((0,0),(0,4-o.shape[1])); o,w,pr=np.pad(o,f4),np.pad(w,f4),np.pad(pr,f4)      # el motor lee siempre 4 huesos por vértice; con 1-3 telas salía desgarrado
    # primero los vértices que se mueven: el motor solo calcula esos
    ac=fl>.004; ac=ac if forzar is None else ac|np.isin(np.arange(len(V)),forzar); orden=np.r_[np.nonzero(ac)[0],np.nonzero(~ac)[0]]; nu=np.empty(len(V),int); nu[orden]=np.arange(len(V)); T=[]
    for y in range(gy):
        for x in range(n): a=y*(n+1)+x; b,c_,d_=a+1,a+n+1,a+n+2; T+=[a,b,d_,a,d_,c_]
    T=nu[np.array(T)]; vec=[set() for _ in V]
    for a,b,c_ in T.reshape(-1,3): vec[a]|={b,c_};vec[b]|={a,c_};vec[c_]|={a,b}
    na=int(ac.sum()); ad=np.array([(sorted(map(int,vec[i]))+[i]*8)[:8] for i in range(na)]); R=lambda x,k=5:np.round(np.asarray(x,float),k).ravel().tolist(); O=orden[:na]
    return dict(rejilla=O.tolist(),J=J,n=len(C),nActivos=na,cadenas=R(C),largo=R(L),uv=R(V[orden]),tri=T.tolist(),cad=o[O].ravel().tolist(),par=R(pr[O],4),peso=R(w[O],4),flex=R(fl[O],4),fx=R(fx[O],3),fy=R(fy[O],3),vec=ad.ravel().tolist())

def telas_solas(tela,piel,fig,todo,caras,img=None,piernas=None):
    """Cadenas de lo que cuelga o vuela, de lo fijo a lo suelto: [{puntos (px), ancho, fuerza}].
    Con `img` (BGR) se descartan las piernas con media, que vienen etiquetadas como ropa: tira estrecha, lisa y de tono de piel.
    Se sigue la figura desde el cuello hacia fuera; de cada camino vale el tramo final si es tela lejos de la piel y acaba en
    el contorno con aire debajo, según la gravedad o según el cuerpo (de la cara a los pies: alguien tumbado).
    Así un brazo, una rodilla o una chaqueta no dan nada, y el bajo de un vestido o una capa sí.
    `fig`: figura sin pelo; `todo`: con pelo. Los adornos no entran: ya se mueven como piezas."""
    H,W=fig.shape; w=420; h=round(w*H/W); k=W/w; cuerpo=piel if piernas is None else piel|piernas; tela=tela&~cuerpo; peq=lambda m:cv2.resize(m.astype(np.float32),(w,h),interpolation=cv2.INTER_AREA)>.5
    f,t,to=peq(fig),peq(tela),peq(todo); p=cv2.resize(cuerpo.astype(np.uint8),(w,h),interpolation=cv2.INTER_AREA)>0
    t&=f; yy,xx=np.mgrid[:h,:w]; raiz=np.zeros_like(f); hf=float(np.median([q[3]-q[1] for q in caras]))*h
    for x0,y0,x1,y1 in caras: raiz|=f&(np.hypot(xx-(x0+x1)/2*w,yy-(y1+.35*(y1-y0))*h)<.7*(y1-y0)*h)
    if not raiz.any() or not t.any(): return []
    _,cam=cadenas(f.astype(int).tolist(),[tuple(q) for q in np.argwhere(raiz)[:,::-1]],n_max=90,radio=w*.018,min_largo=.8*hf,puente=60)      # la tela no salta por el aire: iría del vestido de una figura a la punta del de otra
    dp=cv2.distanceTransform((~p).astype(np.uint8),cv2.DIST_L2,5) if p.any() else np.full(f.shape,1e3,np.float32)
    db=cv2.distanceTransform(cv2.copyMakeBorder(f.astype(np.uint8),1,1,1,1,cv2.BORDER_CONSTANT),cv2.DIST_L2,5)[1:-1,1:-1]     # el borde de la lámina también es punta
    # de quién es cada píxel: del cuerpo unido a esa cara (no de la cara más cercana: puede haber otra al fondo)
    cen=np.array([((a+q)/2*w,(b+u)/2*h) for a,b,q,u in caras]); ra=[raiz&(np.hypot(xx-(x0+x1)/2*w,yy-(y1+.35*(y1-y0))*h)<.7*(y1-y0)*h) for x0,y0,x1,y1 in caras]; _,co=cv2.connectedComponents(f.astype(np.uint8))
    de=np.argmin([np.where(np.isin(co,np.unique(co[q])[np.unique(co[q])>0]) if q.any() else False,0,1e4)+np.hypot(xx-a,yy-b) for q,(a,b) in zip(ra,cen)],0); eje=[]
    for i,q in enumerate(cen):
        z=f&(de==i); v=(np.array([xx[z].mean(),yy[z].mean()])-q) if z.any() else np.array([0,1.]); v=v/max(np.hypot(*v),1e-6); eje.append(v if v[1]<.8 else np.array([0,1.]))      # solo si está tumbada de verdad (más de 37 grados)
    def aire(q,v):                                                                   # saliendo de la punta en esa dirección, ¿deja pronto la figura y sigue libre?
        g=np.arange(0,round(.065*w)+1); X,Y=q[0]+g*v[0],q[1]+g*v[1]; xy=np.stack([X-2*v[1],X,X+2*v[1]]).round().astype(int),np.stack([Y+2*v[0],Y,Y-2*v[0]]).round().astype(int)
        l=to[xy[1].clip(0,h-1),xy[0].clip(0,w-1)].mean(0)<.5; s=int(l.argmax()) if l.any() else 10**6
        if s>.035*w or not (3<X[s]<w-4 and 3<Y[s]<h-3): return False                 # no sale, o lo corta la lámina: no es una punta
        den=(X>=0)&(X<w)&(Y>=0)&(Y<h); k=slice(s,s+round(.025*w)); return l[k][den[k]].mean()>=.9
    gr=cv2.distanceTransform(np.pad(t,1).astype(np.uint8),cv2.DIST_L2,5)[1:-1,1:-1]; sal=[]
    rv=max(2,round(.3*hf)); col=None
    if img is not None and (piel&fig).any():
        cara=hf*k; lab=cv2.cvtColor(img,cv2.COLOR_BGR2LAB).astype(np.float32); u=cv2.GaussianBlur(lab[...,0],(0,0),cara*.012)
        plie=np.hypot(cv2.Sobel(u,cv2.CV_32F,1,0),cv2.Sobel(u,cv2.CV_32F,0,1))*cara/100; col=np.median(lab[piel&fig],0)[1:]
    for c in cam:
        c=np.array(c,int); y,x=c[:,1],c[:,0]; ok=t[y,x]&(dp[y,x]>.014*w)
        i=len(c)-1
        while i>=0 and not ok[i] and len(c)-i<4: i-=1                                    # la punta misma puede caer en el contorno
        fin=i
        while i>0 and ok[max(i-3,0):i+1].any(): i-=1
        paso=np.r_[0,np.cumsum(np.hypot(*np.diff(c[:fin+1],axis=0).T))]      # el tramo suelto: de la cintura (2,2 caras bajo el cuello) a la punta; si es corto, 1,5 caras
        i=max(i,int(np.searchsorted(paso,max(min(2.2*hf,paso[-1]-1.5*hf),paso[-1]-6*hf))))
        q=c[i:fin+1]; largo=float(np.hypot(*np.diff(q,axis=0).T).sum()) if len(q)>1 else 0
        if largo<.45*hf or db[q[-1,1],q[-1,0]]>.02*w: continue
        an_=np.r_[0,np.hypot(*np.diff(c[:i+1],axis=0).T)] if i else np.zeros(1); pa=c[:i+1]; lej=np.cumsum(an_)>hf
        if (an_*(p[pa[:,1],pa[:,0]]&lej)).sum()>1.5*hf or (an_*~f[pa[:,1],pa[:,0]]).sum()>.12*hf: continue      # tras una pierna desnuda es un zapato; tras un hueco de aire, otra cosa
        if not (aire(q[-1],(0,1)) or aire(q[-1],eje[de[c[0,1],c[0,0]]])): continue     # sin aire debajo no cuelga
        anc=float(np.median([gr[max(b-rv,0):b+rv+1,max(a-rv,0):a+rv+1].max() for a,b in q[len(q)//3:]]))*2/hf      # ancho de la tira, en caras
        if col is not None and anc<1:
            z=np.zeros((H,W),np.uint8); cv2.polylines(z,[((q[:max(2,int(len(q)*.85))]+.5)*k).astype(np.int32).reshape(-1,1,2)],False,1,max(3,int(cara*.3))); z=(z>0)&fig
            # shortcut: medido con una sola pierna con media (remielle: tono 7-11, pliegues 10-22; gasa de columbina 35-72); reajustar si otra lámina falla
            if z.any() and np.hypot(*(np.median(lab[z],0)[1:]-col))<14 and plie[z].mean()<28: continue
        an=float(np.percentile(gr[q[:,1],q[:,0]],70))
        sal.append(dict(puntos=((q+.5)*k).round().tolist(),ancho=float(np.clip(an*k*1.3,.012*W,.04*W)),fuerza=.6))
    if len(sal)<3:
        for x in sal: x['fuerza']=.3                    # un hueso solo puede ser una mochila o un puño: que apenas se note
    return sal

def _mueve(a,b):
    for i in range(8):                           # el antivirus puede tener el archivo abierto un instante
        try: return os.replace(a,b)
        except PermissionError:
            if i==7: raise
            time.sleep(.25)
def generar(proyecto,personajes=None):
    """Capas limpias y huesos. False (y nada cambiado) si no se puede: «Crear» sigue como siempre."""
    d=Path(proyecto); t0=time.time()
    try:
        r=_calcula(d)
    except Exception as e:                       # WHY: un adorno del movimiento nunca debe tumbar un «Crear»
        print(f'   huesos: no se pudo ({type(e).__name__}: {e}), pelo de siempre'); return False
    if r is None: print('   huesos: sin cara o sin pelo suficiente, pelo de siempre'); return False
    imgs,textos=r; quita=('rig_pelo.json','rig_telas.json','telas_auto.json','piezas.png','piezas_indice.png','piezas.json','pelo_base.png','cuerpo_base.png','fondo_piezas.jpg')
    todos=dict.fromkeys([*quita,*imgs,*textos]); guard=[]; apartado=False
    try:
        for n,im in imgs.items():
            if not cv2.imwrite(str(d/('_huesos_'+n)),im,[1,95] if n.endswith('.jpg') else []): raise OSError(n)
        for n,s in textos.items(): (d/('_huesos_'+n)).write_text(s,encoding='utf-8')
        for n in todos:                          # lo de antes se aparta (no se borra) hasta que todo haya salido bien
            if (d/n).exists(): _mueve(d/n,d/('_guardado_'+n)); guard.append(n)
        apartado=True
        for n in (*imgs,*textos): _mueve(d/('_huesos_'+n),d/n)
        from studio import piezas
        piezas.generar(d)                        # los accesorios siguen siendo piezas; los mechones ya no
    except Exception as e:
        atascados=[]
        for n in guard:                          # primero vuelve lo de antes, cada uno por su lado y sin borrar: replace ya pisa lo nuevo
            try: _mueve(d/('_guardado_'+n),d/n)
            except OSError: atascados.append('_guardado_'+n)
        for n in todos if apartado else ():      # y luego sobra lo nuevo que antes no existía
            if n in guard or not (d/n).exists(): continue
            try: _mueve(d/n,d/('_huesos_'+n))      # con reintentos; se borra abajo
            except OSError: atascados.append(n)
        for q in d.glob('_huesos_*'):
            try: q.unlink()
            except OSError: pass
        if atascados:                            # mezcla de viejo y nuevo: seguir como si nada dejaría el proyecto roto
            raise RuntimeError(f'huesos: quedaron sin devolver {", ".join(atascados)} en {d} ({type(e).__name__}: {e}); cierra lo que tenga abierta esa carpeta y repite «Crear»') from e
        print(f'   huesos: no se pudo guardar ({type(e).__name__}: {e}), pelo de siempre'); return False
    for n in guard:
        try: (d/('_guardado_'+n)).unlink()
        except OSError: pass
    print(f'   huesos: listo en {time.time()-t0:.0f} s'); return True

def devolver(o,fondo,al,tono=26):
    """Devuelve al fondo lo que la lámina tenía junto a la figura y el relleno emborronó (flores, ramas, alas), no restos de la figura.
    o y fondo BGR, al = alfa 0-1 de la figura, los tres del mismo tamaño -> fondo, máscara de lo devuelto"""
    r=max(o.shape[:2])/2560; k=lambda n:np.ones((2*max(1,round(n*r))+1,)*2,np.uint8); fig=(al>.03).astype(np.uint8)
    cambia=np.abs(o.astype(np.int16)-fondo).max(2)>12; cerca=cv2.dilate(fig,k(2))>0                  # pegado al borde va el suavizado del contorno
    lab=lambda m:cv2.cvtColor(m.astype(np.float32)/255,cv2.COLOR_BGR2LAB); O=lab(o); n=(al>.9).astype(np.float32)
    d=np.zeros(al.shape,np.float32)                                                                 # distancia al tono de la figura que tiene al lado
    for g in (40*r,12*r):                                                                             # de lejos, un promedio más ancho: una punta suelta también es pelo
        suma=cv2.GaussianBlur(n,(0,0),g); media=cv2.GaussianBlur(O*n[...,None],(0,0),g)/np.maximum(suma,1e-6)[...,None]; d=np.where(suma>1e-5,np.linalg.norm(O-media,axis=2),d)
    si=cambia&~cerca&(cv2.GaussianBlur(d.astype(np.float32),(0,0),1.5*r)>tono); si=cv2.morphologyEx(si.astype(np.uint8),cv2.MORPH_OPEN,k(1)); si=cv2.morphologyEx(si,cv2.MORPH_CLOSE,k(4))&~cerca      # el cierre completa dibujos con partes del tono de la piel; límite: copia hebras de <8 px entre dos trozos
    _,e,st,_=cv2.connectedComponentsWithStats(si.astype(np.uint8)); v=st[:,4]>=70*r*r; v[0]=False; si=v[e]      # los trocitos son puntos del contorno del pelo
    a=cv2.GaussianBlur(si.astype(np.float32),(0,0),1.2*r)[...,None]*(~cerca)[...,None]
    return (o*a+fondo*(1-a)).round().astype(np.uint8),si>0

def rendijas(o,fondo,cue,al):
    """Repone la lámina en los huecos estrechos entre trozos del cuerpo: ahí el recorte se llevó migas del fondo y entre ellas asomaba el relleno
    oscuro (la línea azul en la luna y la «V» de Columbina, 26-12-2026). Lejos del pelo, que se mueve y descubriría su contorno.
    o y fondo BGR, cue y al = alfa 0-1 del cuerpo y del pelo -> fondo, máscara de lo repuesto"""
    r=max(o.shape[:2])/2560; k=lambda n:el(max(1,round(n*r))); a=np.maximum(cue,al); fig=(a>.5).astype(np.uint8)
    hueco=(cv2.morphologyEx(fig,cv2.MORPH_CLOSE,k(16))>0)&(a<.05)&(np.abs(o.astype(np.int16)-fondo).max(2)>12)
    lejos=cv2.dilate((al>.03).astype(np.uint8),k(3))==0; si=(cv2.dilate(hueco.astype(np.uint8),k(2))>0)&(a<.9)&lejos      # con su borde suavizado: si no, queda el hilo
    p=np.maximum(cv2.GaussianBlur(si.astype(np.float32),(0,0),r),si)[...,None]*lejos[...,None]
    return (o*p+fondo*(1-p)).round().astype(np.uint8),si

def costura(o,al,tono=6,largo=60):
    """Bordes del pelo que no son un borde del dibujo (la melena cortada por la mitad, un trozo de fondo pegado): dentro, fuera y encima del corte hay el mismo color.
    o BGR y al 0-1 del pelo, a 2560 de ancho -> máscara"""
    h=(al>.5).astype(np.uint8); den,fue=cv2.erode(h,el(3)),1-cv2.dilate(h,el(3)); fi=1-den-fue
    lab=cv2.cvtColor(o.astype(np.float32)/255,cv2.COLOR_BGR2LAB)
    def media(m): m=m.astype(np.float32); s=cv2.GaussianBlur(m,(0,0),5); return cv2.GaussianBlur(lab*m[...,None],(0,0),5)/np.maximum(s,1e-4)[...,None],s>.02
    (a,sa),(b,sb),(c,_)=media(den),media(fue),media(fi); d=lambda x,y:np.linalg.norm(x-y,axis=2)
    q=(cv2.morphologyEx(h,cv2.MORPH_GRADIENT,el(1))>0)&sa&sb&(np.maximum(d(a,b),np.maximum(d(a,c),d(b,c)))<tono)
    q=cv2.dilate(q.astype(np.uint8),el(3)); n,e,st,_=cv2.connectedComponentsWithStats(q); v=np.maximum(st[:,2],st[:,3])>=largo; v[0]=False; return v[e]

def delante(o,h,fig,piel,ropa,W=1280):
    """Lo que tapa el pelo por delante (flores): hueco de la melena cuyo color no es el del fondo de alrededor. Un hueco de aire sí lo tiene -> máscara"""
    H0,W0=h.shape; H=round(W*H0/W0); z=lambda m:cv2.resize(m.astype(np.uint8)*255,(W,H),interpolation=cv2.INTER_AREA)>127; h,fig,piel,ropa=map(z,(h,fig,piel,ropa)); ot=(piel|ropa)&~h
    ll=cv2.morphologyEx((h|fig).astype(np.uint8),cv2.MORPH_CLOSE,el(8)); n,e,st,_=cv2.connectedComponentsWithStats(1-ll); ll|=np.isin(e,[i for i in range(1,n) if st[i,4]<.0012*W*H]).astype(np.uint8)
    hu=(ll>0)&~h&~ot; fu=(cv2.dilate((h|ot|fig|hu).astype(np.uint8),el(3))==0).astype(np.float32); lab=cv2.GaussianBlur(cv2.cvtColor(cv2.resize(o,(W,H),interpolation=cv2.INTER_AREA).astype(np.float32)/255,cv2.COLOR_BGR2LAB),(0,0),1)
    G=lambda x:cv2.GaussianBlur(cv2.resize(x,(W//8,H//8),interpolation=cv2.INTER_AREA),(0,0),8); w=G(fu); m=G(lab*fu[...,None])/np.maximum(w,1e-3)[...,None]; up=lambda x:cv2.resize(x,(W,H))
    cara=cv2.dilate(cv2.morphologyEx(piel.astype(np.uint8),cv2.MORPH_CLOSE,el(25)),el(3))>0      # ojos y boca son huecos de la cara
    t=cv2.morphologyEx((hu&(np.linalg.norm(lab-up(m),axis=2)>28)&(up(w)>.02)&~cara).astype(np.uint8),cv2.MORPH_OPEN,el(2)); n,e,st,_=cv2.connectedComponentsWithStats(t)
    v=(st[:,4]>60)&(st[:,4]<.0012*W*H); v[0]=False; return cv2.resize((v[e]&(cv2.blur(h.astype(np.float32),(31,31))>.35)).astype(np.uint8),(W0,H0),interpolation=cv2.INTER_NEAREST)>0

def calma(o,al,fig,piel,ropa):
    """Cuánto puede moverse el pelo (0-1): nada donde el recorte lo corta sin que haya un borde en el dibujo; poco junto a lo que lo tapa por delante, porque se parte en trozos.
    o BGR a 2560 de ancho, al 0-1 del pelo, fig figura entera"""
    H,W=al.shape
    def freno(m,ini,fin):
        if not m.any(): return np.ones((H,W),np.float32)
        q=np.clip((cv2.distanceTransform(1-m.astype(np.uint8),cv2.DIST_L2,5)/min(H,W)-ini)/(fin-ini),0,1); return q*q*(3-2*q)
    return np.minimum(freno(costura(o,al),.01,.10),.2+.8*freno(delante(o,al>.5,fig,piel,ropa),.008,.075))

def frente_limpia(o,capa,cue,ojos,caras):
    """El párpado estira hacia abajo la franja de encima del ojo (shader `parpado`): con flequillo, ahí había piel metida en la capa del pelo y
    relleno manchado, y al parpadear se veía sucio (Ganyu, 24-12-2026). La piel vuelve al cuerpo y lo que tapa el pelo se rellena con piel.
    `ojos`, `caras`: [(x0,y0,x1,y1)] en px. Cambia `capa` y `cue` en su sitio."""
    H,W=o.shape[:2]; lab=cv2.cvtColor(o,cv2.COLOR_BGR2LAB).astype(np.float32)
    for a,b,c,d in ojos:
        k=next((k for k in caras if k[0]<=(a+c)/2<=k[2] and k[1]<=(b+d)/2<=k[3]),None)
        if k is None or c-a<3 or d-b<3: continue
        kw,kh=k[2]-k[0],k[3]-k[1]; m=lab[int(k[1]+kh/2):int(k[1]+.85*kh),int(k[0]+kw/4):int(k[0]+.75*kw)].reshape(-1,3)
        if not len(m): continue
        w,h=c-a,d-b; y0,y1,x0,x1=max(0,int(b-.65*h)),min(H,int(b+.3*h)+1),max(0,int(a-.25*w)),min(W,int(c+.25*w)+1); s=np.s_[y0:y1,x0:x1]
        if y1<=y0 or x1<=x0: continue
        es=np.linalg.norm((lab[s]-np.median(m,0))*(.6,1,1),axis=2)<16; es&=(cue[s][...,3]>127)|(capa[s][...,3]>127)      # de perfil, el fondo puede tener el tono de la piel
        if es.sum()<12: continue
        fu=~es&(cue[s][...,3]>0); q=es.astype(np.float32); r=max(2.,.3*h)
        cu=cue[s].copy(); cu[es,:3]=o[s][es]; cu[es,3]=255
        f=cv2.GaussianBlur(o[s].astype(np.float32)*q[...,None],(0,0),r); n=cv2.GaussianBlur(q,(0,0),r)[...,None]; f=np.where(n>1e-3,f/np.maximum(n,1e-3),np.median(o[s][es],0))
        A=capa[s][...,3:]/255.; f=f*A+o[s]*(1-A)      # bajo el pelo, piel; lo que se ve, el original
        cu[fu,:3]=f[fu].clip(0,255); cu[fu,3]=255; cue[s]=cu
        z=capa[s].copy(); z[es,3]=0; capa[s]=z

def _calcula(d):
    c=cv2.imread(str(d/'col_cuerpo.png'),-1); o=cv2.imread(str(d/'original_hd.png')); fondo=cv2.imread(str(d/'fondo_sin.jpg')); H0,W0=c.shape[:2]
    if o is None or fondo is None: return None
    if not .4<W0/H0<2.5: raise ValueError('lámina demasiado alargada')      # las casillas de LaMa (1024) no caben y la malla crece sin medida
    W=ANCHO; H=round(H0*W/W0); z=lambda m,i=cv2.INTER_AREA:m if m.shape[:2]==(H,W) else cv2.resize(m,(W,H),interpolation=i)
    o,fondo,c1=z(o),z(fondo),z(c); fig=c1[...,3]>127
    def g(f):
        m=cv2.imread(str(d/f),0) if (d/f).exists() else None
        return np.zeros((H,W),bool) if m is None else z(m,cv2.INTER_NEAREST)>127
    caras=json.loads((d/'caras.json').read_text(encoding='utf-8')) if (d/'caras.json').exists() else []
    caras=[(k[0]/W0,k[1]/H0,(k[0]+k[2])/W0,(k[1]+k[3])/H0) for k in caras]
    pelo=(z(cv2.imread(str(d/'mascaras.png')),cv2.INTER_NEAREST)[...,2]>127)&fig
    if not caras or pelo.sum()<.002*W*H: return None
    piel,ropa=g('piel_mascara.png'),g('ropa_mascara.png'); n,e,st,_=cv2.connectedComponentsWithStats((ropa&fig&~pelo).astype(np.uint8))
    for i in range(1,n):                                                                # una isla de «ropa» rodeada de pelo es pelo mal etiquetado
        if st[i,4]<.015*fig.sum():
            q=e==i; ropa&=~q; b=dil(q,6)&~q&fig
            if b.any() and pelo[b].mean()>.5: pelo|=q
    otros=piel|ropa|g('ojos_mascara.png')|g('accesorios_mascara.png')|g('pestanas_mascara.png')
    Y,X=np.mgrid[:H,:W]; cab=np.any([np.hypot(X-(a+q)/2*W,Y-(b+s)/2*H)<1.15*(s-b)*H for a,b,q,s in caras],0)
    capa,cue,fondo2,cc=limpia(o,c1,fondo,pelo,otros,cab,(d/'fuegos.json').exists())
    try: oj=json.loads((d/'ojos.json').read_text(encoding='utf-8'))
    except (OSError,ValueError): oj=[]
    frente_limpia(o,capa,cue,[(a*W/W0,b*H/H0,c_*W/W0,e_*H/H0) for a,b,c_,e_ in oj],[(a*W,b*H,c_*W,e_*H) for a,b,c_,e_ in caras]); al=capa[...,3]/255.
    fondo2,dv=devolver(o,fondo2,np.maximum(al,cue[...,3]/255.)); fondo2,re=rendijas(o,fondo2,cue[...,3]/255.,al); print(f'   huesos: fondo devuelto junto a la figura, {dv.mean()*100:.2f} %; en rendijas, {re.mean()*100:.2f} %')
    rp=huesos_pelo(al,caras,cuerpo=(piel|ropa)&fig&~(al>.5),suelta=calma(o,al,fig,piel,ropa))
    if rp is None: return None
    pier=g('piernas_mascara.png')&ropa&~pelo; tel=telas_solas(ropa&~pelo,piel,fig&~(al>.5),fig,caras,o,pier); escala=lambda m:m if (H,W)==(H0,W0) else cv2.resize(m,(W0,H0),interpolation=cv2.INTER_CUBIC)
    J_=lambda x:json.dumps(x,separators=(',',':'),allow_nan=False)
    txt={'rig_pelo.json':J_(rp),'mechones.json':'[]'}
    if tel: rt=huesos_tela(tel,W,H,piel|pier|g('ojos_mascara.png'),cue[...,3]>60); txt['rig_telas.json']=J_(rt); txt['telas_auto.json']=J_(tel)
    print(f"   huesos: {rp['n']} cadenas de pelo, {len(tel)} de tela")
    return {'pelo_rgba.png':escala(capa),'cuerpo_sin_pelo.png':escala(cue),'fondo_sin.jpg':escala(fondo2),'col_cuerpo.png':escala(cc)},txt

def demo():
    o=np.full((720,1280,3),(150,60,20),np.uint8); al=np.zeros((720,1280)); al[200:500,300:600]=1; o[al>0]=(30,20,40)
    o[250:300,606:650]=(250,230,180); o[400:430,600:640]=(30,20,40)                                  # una flor pegada al pelo y una punta de pelo que el recorte dejó fuera
    borroso=o.copy(); borroso[190:510,290:660]=(150,60,20); n,si=devolver(o,borroso,al)
    assert np.abs(n[260:290,615:640].astype(int)-o[260:290,615:640]).max()<3,'la flor vuelve'
    pe=np.zeros((720,1280)); pe[100:500,300:600]=1; me=np.full((720,1280,3),(200,150,90),np.uint8); me[100:700,300:600]=(40,30,60)                  # una melena que sigue hasta 700 y el recorte corta en 500
    no=np.zeros((720,1280),bool); q=calma(me,pe,pe>0,no,no); assert q[495,450]<.05 and q[200,450]>.95,'quieta en el corte, suelta lejos'
    ho=pe>0; ho[200:230,400:430]=ho[350:380,500:530]=False; mf=me.copy(); mf[~ho]=(200,150,90); mf[200:230,400:430]=(255,255,120)                  # una flor delante y un hueco de aire
    q=delante(mf,ho,ho,no,no); assert q[200:230,400:430].mean()>.3 and not q[340:390,490:540].any(),'la flor sí, el aire no'
    assert np.abs(n[400:430,600:640].astype(int)-(150,60,20)).max()<3 and not si[al>0].any(),'el pelo no vuelve al fondo'
    cu=np.zeros((720,1280)); cu[200:400,300:600]=1; cu[150:195,300:600]=1; cu[200:400,606:700]=1; pl=np.zeros((720,1280)); pl[200:400,612:700]=1; lam=np.full((720,1280,3),240,np.uint8)      # una miga de luna a 5 px del vestido y un mechón a 12
    f2,re=rendijas(lam,np.zeros_like(lam),cu*(pl==0),pl); assert f2[197,450].min()>230 and not re[300,609] and not re[100:140].any() and not re[420:].any(),'la rendija vuelve; junto al pelo y en campo abierto, no'
if __name__=='__main__': demo(); print('huesos: bien')
