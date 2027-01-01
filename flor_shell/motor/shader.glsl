#version 300 es
// ============================================================================
// Wallposelenia Studio (Flor de Noche) · © 2026 Mistic_Labs / Katharos91
// https://github.com/Katharos91/wallposelenia · Licensed under MIT
// ============================================================================
// Motor de Flor de Noche Studio, escena v18: la imagen se desplaza por capas de movimiento,
// cada una limitada a su zona pintada. Burbujas, destellos y widgets se dibujan en el lienzo 2D.
// Optimizado para especializacion por escena (#define HAY_* y CAPAS_DESENROLLADAS) + textureLod(..., 0.0)
// sin perder compatibilidad si se compila sin preprocesado externo.
precision highp float;

#ifndef HAY_COREO
#define HAY_COREO 1
#endif
#ifndef HAY_SEC
#define HAY_SEC 1
#endif
#ifndef HAY_ROTAR
#define HAY_ROTAR 1
#endif
#ifndef HAY_PIEZAS
#define HAY_PIEZAS 1
#endif
#ifndef HAY_PELO_MALLA
#define HAY_PELO_MALLA 1
#endif
#ifndef HAY_PELO
#define HAY_PELO 1
#endif
#ifndef HAY_RIM
#define HAY_RIM 1
#endif
#ifndef HAY_VIS_BOKEH
#define HAY_VIS_BOKEH 1
#endif
#ifndef HAY_VIS_CAS
#define HAY_VIS_CAS 1
#endif
#ifndef HAY_VIS_BLOOM
#define HAY_VIS_BLOOM 1
#endif
#ifndef HAY_VIS_COLOR
#define HAY_VIS_COLOR 1
#endif
#ifndef HAY_RESALTE
#define HAY_RESALTE 1
#endif
#ifndef HAY_AGUA
#define HAY_AGUA 1
#endif
#ifndef HAY_LATIR
#define HAY_LATIR 1
#endif
#ifndef HAY_KIRA
#define HAY_KIRA 1
#endif
#ifndef HAY_RAYOS
#define HAY_RAYOS 1
#endif
#ifndef HAY_AURA
#define HAY_AURA 1
#endif
#ifndef HAY_ESPECTRO
#define HAY_ESPECTRO 1
#endif
#ifndef HAY_BANCO_A
#define HAY_BANCO_A 1
#endif
#ifndef HAY_BANCO_B
#define HAY_BANCO_B 1
#endif
#ifndef HAY_BANCO_C
#define HAY_BANCO_C 1
#endif
#ifndef HAY_BANCO_D
#define HAY_BANCO_D 1
#endif
#ifndef HAY_BANCO_E
#define HAY_BANCO_E 1
#endif

in vec2 v_uv;
out vec4 color;

uniform sampler2D u_fondo;
uniform sampler2D u_cuerpo;
uniform sampler2D u_zonasA;   // zonas de las capas 0-3, una por canal RGBA
uniform sampler2D u_zonasB;   // zonas de las capas 4-7
uniform sampler2D u_zonasC;   // zonas de las capas 8-11
uniform sampler2D u_zonasD;   // zonas de las capas 12-15
uniform sampler2D u_zonasE;   // zonas de las capas 16-19
uniform sampler2D u_mechones; // mapa de mechones: R = índice + 1, G = posición en el mechón (0 raíz), B = peso
uniform vec2 u_mRaiz[24];     // raíz de cada mechón (coordenadas de imagen)
uniform float u_mAng[24];     // ángulo de cada mechón ahora mismo (lo integra engine.js, resorte)
uniform float u_bandas[16];   // espectro del audio (0-1), del puente; 0 sin puente
uniform float u_bajo;         // nivel de bajos (0-1)
uniform float u_extra[20];    // un número propio por capa (espectro: radio; respirar: aire 0..1; parpadeo: 0..1)
uniform sampler2D u_pelo;     // el pelo en su capa (pelo_frontal.py), por encima del cuerpo; 1x1 vacío si no hay
uniform float u_hayPelo;
uniform sampler2D u_peloMalla; // FBO con malla elástica independiente de pelo + mechones Verlet (RGBA premultiplicado)
uniform float u_hayPeloMalla;  // 1 = usa malla independiente (0 = respaldo clásico o coreografía/secuencia)
// Piezas (studio/piezas.py): todas en una textura con índice.
uniform sampler2D u_piezas;
uniform sampler2D u_piezasIdx;
uniform int u_npiezas;
uniform vec2 u_pzRaiz[32];     // pivote de cada pieza (coords de imagen, y hacia arriba)
uniform float u_pzAng[32];     // giro de su resorte
uniform vec2 u_pzDesp[32];     // desplazamiento propio (el paralaje de más del primer plano)
uniform float u_pzTipo[32];    // 0 mechón (va con el pelo), 1 accesorio (con el cuerpo), 2 primer plano, 3 farolillo del fondo
uniform float u_aspecto;       // ancho/alto de la lámina
uniform float u_enPelo[20];    // 1 = la capa mueve solo el pelo (ondular del pelo, mechones)
uniform float u_viento;        // la ráfaga común (~0.3-1.6) de este cuadro
uniform vec2 u_inercia;        // lo que las puntas se quedan atrás cuando la figura se mueve
uniform float u_paralaje;      // multiplicador del paralaje

uniform vec2 u_cubrir;         // escala de uv para que la imagen llene la pantalla sin deformarse
uniform float u_tiempo;
uniform vec2 u_mouse;          // cursor en coordenadas de imagen (origen abajo-izquierda)
uniform vec2 u_mirada;         // adónde miran los ojos: el cursor + las sacadas con el cursor quieto

uniform int u_ncapas;
uniform int u_tipo[20];        // 0 ninguno, 1 ondular, 2 respirar, 3 mirada, 4 agua, 5 parpadeo, 6 tela, 7 coleta,
                               // 8 kira, 9 rayos, 10 aura, 11 mechones, 12 espectro, 13 mecer, 14 giro, 15 coreo, 16 rotar, 17 latir
uniform vec4 u_param[20];      // x intensidad, y velocidad, z dirección (radianes), w aspecto
uniform vec2 u_centro[20];     // centro de cada zona (coordenadas de imagen)
uniform float u_radio[20];     // radio de cada zona (distancia máx. al centro, con aspecto)
uniform int u_resaltada;       // capa que se edita en el estudio (-1 ninguna)
uniform vec4 u_ojoA[20];       // parpadeo: caja de cada ojo (x0, y_abajo, x1, y_arriba)
uniform vec4 u_ojoB[20];

// Coreografía
uniform vec4 u_coreo;
uniform vec2 u_coreoPiv;
uniform vec4 u_coreoCaja;
uniform vec4 u_coreoMov;
uniform vec3 u_coreoLag;
uniform vec3 u_camara;
uniform float u_coreoOjos;
uniform sampler2D u_gesto;
uniform float u_coreoGesto;

// Secuencia
uniform sampler2D u_secuencia;
uniform float u_secActiva;
uniform vec4 u_secCaja;
uniform vec4 u_secRect;

// Rotar
uniform sampler2D u_rot;
uniform float u_hayRot;
uniform vec2 u_rotC;
uniform vec4 u_rotA;
uniform vec4 u_rotAi;
uniform vec4 u_rotP;
uniform float u_rotR;
uniform int u_rotCapa;
uniform vec4 u_rotS;
uniform float u_rotDel;
uniform vec2 u_tam;

// Acabado cinematografico
uniform vec4 u_visA;           // x bloom, y rimLight, z contraste+vibranza, w nitidez CAS-lite
uniform vec4 u_visB;           // x desenfoqueFondo 2.5D, y vineta, z calidez (-1..1), w grano anime
uniform vec2 u_invTam;

float canal(vec4 v, int c) {
  if (c == 0) return v.x;
  if (c == 1) return v.y;
  if (c == 2) return v.z;
  return v.w;
}

// Hash puramente ALU (sin sin() trascendental: 4x mas rapido en ANGLE/D3D11 y sin banding en GPUs modernas).
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

#if HAY_ROTAR
vec4 aspas(vec2 uvF) {
  vec2 p = vec2(uvF.x * u_tam.x, (1.0 - uvF.y) * u_tam.y) - u_rotC;
  vec2 q = vec2(u_rotAi.x * p.x + u_rotAi.y * p.y, u_rotAi.z * p.x + u_rotAi.w * p.y);
  float rad = length(q);
  if (rad > u_rotR) return vec4(0.0);
  float ang = atan(q.y, q.x);
  vec4 acc = vec4(0.0);
  float j = hash(gl_FragCoord.xy + fract(u_tiempo) * 17.0);
  // 4 muestras jittered: estela igual de sedosa y 2x menos lecturas de textura que 8
  for (int k = 0; k < 4; k++) {
    float a = ang - u_rotP.z + u_rotP.w * (float(k) + j) * 0.25;
    float b = mod(a - u_rotP.x + 0.5 * u_rotP.y, u_rotP.y) - 0.5 * u_rotP.y + u_rotP.x;
    vec2 qt = rad * vec2(cos(b), sin(b));
    vec2 pt = vec2(u_rotA.x * qt.x + u_rotA.y * qt.y, u_rotA.z * qt.x + u_rotA.w * qt.y) + u_rotC;
    vec4 s = textureLod(u_rot, vec2(pt.x / u_tam.x, 1.0 - pt.y / u_tam.y), 0.0);
    acc += vec4(s.rgb * s.a, s.a);
  }
  acc *= 0.25;
  return vec4(acc.rgb / max(acc.a, 1e-4), acc.a);
}

float sombraAspas(vec2 uvF) {
  vec2 p = vec2(uvF.x * u_tam.x, (1.0 - uvF.y) * u_tam.y) - u_rotC - u_rotS.xy;
  p /= u_rotS.z;
  vec2 q = vec2(u_rotAi.x * p.x + u_rotAi.y * p.y, u_rotAi.z * p.x + u_rotAi.w * p.y);
  float rad = length(q);
  if (rad > u_rotR) return 0.0;
  float ang = atan(q.y, q.x), a = 0.0;
  float j = hash(gl_FragCoord.yx + fract(u_tiempo) * 13.0);
  for (int k = 0; k < 4; k++) {
    float an = ang - u_rotP.z + u_rotP.w * 1.6 * (float(k) + j) * 0.25;
    float b = mod(an - u_rotP.x + 0.5 * u_rotP.y, u_rotP.y) - 0.5 * u_rotP.y + u_rotP.x;
    vec2 qt = rad * vec2(cos(b), sin(b));
    vec2 pt = vec2(u_rotA.x * qt.x + u_rotA.y * qt.y, u_rotA.z * qt.x + u_rotA.w * qt.y) + u_rotC;
    a += textureLod(u_rot, vec2(pt.x / u_tam.x, 1.0 - pt.y / u_tam.y), 0.0).a;
  }
  return a * 0.25;
}

float rotFijo(vec2 p) {
  int ci = u_rotCapa;
  vec4 zf = ci < 4 ? textureLod(u_zonasA, p, 0.0) : (ci < 8 ? textureLod(u_zonasB, p, 0.0) : (ci < 12 ? textureLod(u_zonasC, p, 0.0)
          : (ci < 16 ? textureLod(u_zonasD, p, 0.0) : textureLod(u_zonasE, p, 0.0))));
  return canal(zf, ci - (ci / 4) * 4);
}
#endif

float ruido(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

// 2 octavas para haces de luz suaves: mismo aspecto volumetrico, 33% menos instrucciones por pixel
float fbm2(vec2 p) {
  return 0.6667 * ruido(p) + 0.3333 * ruido(p * 2.0);
}

float parpado(vec4 caja, vec2 uv, float p) {
  float ancho = caja.z - caja.x;
  if (ancho <= 0.0 || p <= 0.0) return 0.0;
  float alto = caja.w - caja.y;
  float banda = alto * 0.3;
  float piel = alto * 0.5;
  float u = (uv.x - (caja.x + caja.z) * 0.5) / (ancho * 0.5);
  float lados = 1.0 - smoothstep(0.85, 1.25, abs(u));
  float s = p * (alto - banda) * 1.05 * (1.0 - 0.3 * u * u) * lados;
  if (s <= 0.0) return 0.0;
  float techo = caja.w + piel;
  if (uv.y > techo || uv.y < caja.w - banda - s) return 0.0;
  if (uv.y < caja.w - s) return s;
  return techo - (techo - uv.y) * piel / (piel + s) - uv.y;
}

// Cara inclinada (Columbina con pétalos, 23-12-2026: 35 grados): el párpado recto arrastraba el flequillo. Baja en los ejes del ojo.
vec2 parpadoInclinado(vec4 caja, vec2 uv, float p, vec2 cs, vec2 asp) {
  vec2 t = (caja.zw - caja.xy) * asp;
  float doble = cs.x * cs.x - cs.y * cs.y, suma = dot(t, t), dif = abs(doble) < 0.2 ? 0.0 : (t.x * t.x - t.y * t.y) / doble;
  float a = sqrt(max(0.5 * (suma + dif), 0.0)), b = sqrt(max(0.5 * (suma - dif), 0.3025 * a * a));
  vec2 r = (uv - 0.5 * (caja.xy + caja.zw)) * asp;
  float s = parpado(vec4(-a, -b, a, b) * 0.5, vec2(dot(r, cs), dot(r, vec2(-cs.y, cs.x))), p);
  return vec2(-cs.y, cs.x) * s / asp;
}

vec2 parpados(vec4 a, vec4 b, vec2 uv, vec2 ya, float p) {
  vec2 asp = vec2(max(0.2, u_aspecto), 1.0);
  vec2 eje = (a.xy + a.zw - b.xy - b.zw) * asp;
  if (eje.x < 0.0) eje = -eje;
  float giro = b.z > b.x && dot(eje, eje) > 0.0 ? atan(eje.y, eje.x) : 0.0;
  if (abs(giro) < 0.3) return vec2(0.0, parpado(a, uv, p) + parpado(b, uv, p));
  vec2 cs = vec2(cos(giro * 0.7), sin(giro * 0.7));   // la línea de los ojos exagera la inclinación de cada uno
  uv += ya;   // respirar y girar ya han movido el ojo: en una cara pequeña, su caja quieta se comía las pestañas
  return parpadoInclinado(a, uv, p, cs, asp) + parpadoInclinado(b, uv, p, cs, asp);
}

#if HAY_COREO
vec2 cabecear(vec2 uv, float a, vec2 desl) {
  vec2 aspC = vec2(max(0.2, u_aspecto), 1.0);
  vec2 rel = (uv - desl - u_coreoPiv) * aspC;
  float ca = cos(a), sa = sin(a);
  vec2 dC = u_coreoPiv + vec2(rel.x * ca - rel.y * sa, rel.x * sa + rel.y * ca) / aspC - uv;
  float bx = (dC.x < 0.0 ? uv.x : 1.0 - uv.x) * aspC.x;
  return uv + dC * vec2(smoothstep(0.0, 0.16, bx), dC.y > 0.0 ? smoothstep(0.0, 0.2, 1.0 - uv.y) : 1.0);
}
#endif

// --- Helpers de capa (permite desenrollado exacto por escena sin switch de 17 ramas) ---

void capaOndular(int i, float m, vec2 uv, inout vec2 d, inout vec2 dP) {
  float fuerza = u_param[i].x;
  float t = u_tiempo * (0.25 + 1.75 * u_param[i].y) + float(i) * 1.7;
  float asp = max(0.2, u_param[i].w);
  vec2 rel = (uv - u_centro[i]) * vec2(asp, 1.0);
  float dn = length(rel) / max(0.05, u_radio[i]);
  float punta = smoothstep(0.0, 1.0, dn);
  punta *= punta;
  float desfase = 0.5 * sin(atan(rel.y, rel.x) * 3.0);
  float rafaga = u_viento;
  float fase = t * 1.8 - dn * 1.6 + desfase;
  float empujeViento = max(0.0, rafaga - 0.68) * 0.52;
  float vaiven = empujeViento + sin(fase) * 0.78 + sin(fase * 0.53 + 1.3) * 0.30 + sin(fase * 2.15 + desfase * 2.0) * 0.11 * punta;
  vec2 dir = vec2(cos(u_param[i].z), sin(u_param[i].z));
  vec2 dO = (dir * vaiven + vec2(-dir.y, dir.x) * sin(fase * 0.72 + 0.9) * 0.26) * (0.45 + 0.55 * rafaga) * punta * 0.0145 * fuerza * m;
  dO += u_inercia * punta * m;
  if (u_enPelo[i] > 0.5) dP += dO; else d += dO;
}

void capaColeta(int i, float m, vec2 uv, inout vec2 d, inout vec2 dP) {
  float fuerza = u_param[i].x;
  float t = u_tiempo * (0.25 + 1.75 * u_param[i].y) + float(i) * 1.7;
  vec2 relC = uv - u_centro[i];
  float aspC = max(0.2, u_param[i].w);
  vec2 relA = relC * vec2(aspC, 1.0);
  float dnC = clamp(length(relA) / max(0.05, u_radio[i]), 0.0, 1.5);
  float flex = 0.25 + 0.75 * smoothstep(0.0, 0.58, dnC);
  float brisaC = 0.55 + 0.50 * u_viento;
  float empujeC = (u_viento - 0.85) * 0.24;
  float balanceo = (empujeC + sin(t * 0.9) * 0.68 + sin(t * 1.7 + 1.3) * 0.30) * 0.085 * brisaC * fuerza * flex;
  float cs = cos(balanceo), sn = sin(balanceo);
  vec2 dC = (vec2(relA.x * cs - relA.y * sn, relA.x * sn + relA.y * cs) / vec2(aspC, 1.0) - relC) * m;
  dC += u_inercia * min(1.0, dnC * dnC) * m;
  if (u_enPelo[i] > 0.5) dP += dC; else d += dC;
}

void capaRespirar(int i, float m, vec2 uv, inout vec2 d) {
  float fuerza = u_param[i].x;
  float aire = u_extra[i];
  d.y -= aire * 0.0052 * fuerza * m;
  d.x -= (uv.x - u_centro[i].x) * aire * 0.02 * fuerza * 4.0 * m * (1.0 - m);
  d.x += (uv.y - u_centro[i].y) * (aire - 0.5) * 0.0032 * fuerza * m;
}

void capaMirada(int i, float m, inout vec2 dB) {
  vec2 hacia = u_mirada - u_centro[i];
  hacia /= max(1.0, length(hacia) * 2.5);
  dB -= hacia * 0.02 * u_param[i].x * m;
}

void capaAgua(int i, float m, vec2 uv, inout vec2 d, inout vec2 dF, inout float aguaBrillo) {
  float fuerza = u_param[i].x;
  float t = u_tiempo * (0.25 + 1.75 * u_param[i].y) + float(i) * 1.7;
  float w1 = sin(uv.y * 54.0 + t * 2.3 + sin(uv.x * 19.0 + t * 1.05) * 0.9);
  float w2 = sin(uv.y * 31.0 - t * 1.55 + uv.x * 27.0 + cos(uv.y * 14.0 - t * 0.9) * 0.7);
  float temblor = sin(uv.x * 43.0 - t * 1.7) * 0.25;
  float onda = w1 * 0.62 + w2 * 0.38;
  vec2 dA = vec2((onda + temblor) * 0.0036, (w2 * 0.55 + cos(uv.x * 46.0 + t * 1.5) * 0.45) * 0.0013) * fuerza * m;
  d += dA;
  dF += dA;
  float cresta = smoothstep(0.72, 0.98, onda * 0.5 + 0.5);
  aguaBrillo += cresta * cresta * 0.22 * fuerza * m;
}

void capaGiro(int i, float m, inout vec2 d) {
  float asp = max(0.2, u_param[i].w);
  vec2 haciaG = (u_mouse - u_centro[i]) * vec2(asp, 1.0);
  haciaG /= max(1.0, length(haciaG) * 2.0);
  float cz = cos(u_param[i].z);
  d -= haciaG / vec2(asp, 1.0) * m * cz * 0.02 * u_param[i].x;
#if HAY_COREO
  d -= vec2(u_coreo.w * 0.05, 0.0) * m * cz;
#endif
}

void capaMecer(int i, float m, vec2 uv, inout vec2 d, inout vec2 dF) {
  float fuerza = u_param[i].x;
  float t = u_tiempo * (0.25 + 1.75 * u_param[i].y) + float(i) * 1.7;
  float rafagaM = u_viento;
  float faseM = t * 1.1 - uv.x * 3.0 + uv.y * 1.5;
  float sesgoM = max(0.0, rafagaM - 0.72) * 0.45;
  vec2 dM = vec2(sesgoM + sin(faseM) * 0.74 + sin(faseM * 0.61 + 2.0) * 0.26, cos(faseM * 0.83) * 0.30)
            * (0.5 + 0.5 * rafagaM) * 0.0044 * fuerza * m;
  if (u_extra[i] > 5.0) {      // capa.brisa: la misma brisa de 3 s de los huesos, con su retraso; así todo va con un solo viento
    float fb = u_tiempo * 2.0944 - uv.x * 4.0 + uv.y * 1.5 - (u_extra[i] - 10.0);
    dM = vec2(sin(fb) * 0.92 + sin(fb * 2.0 + 1.1) * 0.08, sin(fb - 1.2) * 0.30) * (0.5 + 0.5 * rafagaM) * 0.0044 * fuerza * m;
  }
  d += dM;
  dF += dM;
}

void capaParpadeo(int i, float m, vec2 uv, inout vec2 d, inout vec2 dB) {
  float fuerza = u_param[i].x;
  float t = u_tiempo * (0.25 + 1.75 * u_param[i].y) + float(i) * 1.7;
  float parpAuto = u_extra[i];
  if (parpAuto < 0.0) {
    float ciclo = fract(t * 0.0625 + float(i) * 0.13);
    parpAuto = smoothstep(0.0, 0.02, ciclo) * (1.0 - smoothstep(0.02, 0.06, ciclo));
  }
  float parp = parpAuto * (1.0 - u_coreoOjos);
  if (u_ojoA[i].z > u_ojoA[i].x) {
    float p = max(parp * min(fuerza, 1.0), u_coreo.y);
    vec2 baja = parpados(u_ojoA[i], u_ojoB[i], uv, d, p);
    d += baja;
    if (baja.x != 0.0) dB *= 1.0 - p;   // inclinado: el párpado cerrado no sigue la mirada, o se come las pestañas
  } else {
    dB.y += (uv.y - u_centro[i].y) * parp * 0.9 * fuerza * m;
  }
}

void capaLatir(int i, float m, vec2 uv, inout float pantalla) {
  float fuerza = u_param[i].x;
  float t = u_tiempo * (0.25 + 1.75 * u_param[i].y) + float(i) * 1.7;
  float celdas = u_extra[i] > 0.0 ? u_extra[i] : 6.0;
  float ph = hash(floor(uv * celdas)) * 6.2832;
  float md = mod(u_tiempo + ph * 2.0, 13.0) - 0.6;
  float noti = exp(-md * md * 7.0);
  float ritmo = u_param[i].z;
  if (ritmo > 2.5) {
    float corte = step(0.94, hash(vec2(floor(u_tiempo * 9.0), ph))) * step(0.5, hash(vec2(floor(u_tiempo * 0.7), ph * 1.3)));
    pantalla += m * fuerza * ((1.0 - corte) * (0.3 + 0.08 * sin(u_tiempo * 47.0 + ph)) - corte * 1.6);
  } else if (ritmo > 1.0) {
    float llama = 0.6 * ruido(vec2(u_tiempo * 7.0 + ph * 11.0, ph * 5.0)) + 0.4 * ruido(vec2(u_tiempo * 1.3 + ph * 3.0, ph));
    pantalla += m * fuerza * (0.15 + 1.1 * llama);
  } else {
    pantalla += m * fuerza * (0.55 + 0.45 * sin(t * 0.9 + ph) + 0.9 * noti);
  }
}

// Llamas (latir con ritmo «fuego»): arden con su propio color. Todo sale de ruido continuo en el espacio, no por celdas:
// cada farol lleva su ritmo y ninguno se parte por la mitad. Zona a 1: llama dibujada, que además sube y lame; hasta 0.5: farol de papel y resplandor, solo luz.
void capaFuego(int i, float m, vec2 uv, inout vec2 d, inout vec2 dF, inout float fuego) {
  float fuerza = u_param[i].x;
  float t = u_tiempo * (0.5 + u_param[i].y);
  vec2 q = uv * vec2(max(0.2, u_param[i].w), 1.0);
  float farol = 0.6 * ruido(q * 7.0 + vec2(t * 5.0, 3.0)) + 0.4 * ruido(q * 4.0 + vec2(11.0, t * 1.6));
  float lame = ruido(vec2(q.x * 45.0, q.y * 28.0 - t * 4.5));
  float sube = ruido(vec2(q.x * 30.0 + 9.0, q.y * 20.0 - t * 3.0));
  float viva = smoothstep(0.55, 0.95, m);
  fuego += min(1.0, m * 1.6) * fuerza * ((farol - 0.42) * 1.1 + (lame - 0.5) * 0.7 * viva);
  vec2 dL = vec2(lame - 0.5, (sube - 0.5) * 1.4) * 0.006 * fuerza * viva;
  d += dL;
  dF += dL;
}

void capaKira(int i, float m, vec2 uv, inout float kira) {
  float fuerza = u_param[i].x;
  float t = u_tiempo * (0.25 + 1.75 * u_param[i].y) + float(i) * 1.7;
  float s = dot((uv - u_centro[i]) * vec2(max(0.2, u_param[i].w), 1.0), vec2(0.7071));
  float R = u_radio[i] + 0.05;
  float pos = -R + mod(t + float(i) * 2.3, 2.0 * R / 0.3 + 3.0) * 0.3;
  float d1 = (s - pos) / 0.012;
  float d2 = (s - pos + 0.03) / 0.006;
  kira += (exp(-d1 * d1) + 0.6 * exp(-d2 * d2)) * fuerza * m;
}

void capaRayos(int i, float m, vec2 uv, inout float rayos) {
  float fuerza = u_param[i].x;
  float t = u_tiempo * (0.25 + 1.75 * u_param[i].y) + float(i) * 1.7;
  vec2 relR = (uv - u_centro[i]) * vec2(max(0.2, u_param[i].w), 1.0);
  float dR = length(relR);
  vec2 haciaR = relR / max(dR, 1e-4);
  float haz1 = smoothstep(0.40, 0.76, fbm2(haciaR * 6.0 + vec2(t * 0.036, -t * 0.022)));
  float haz2 = smoothstep(0.45, 0.82, ruido(haciaR * 3.4 - vec2(t * 0.024, t * 0.018) + vec2(2.3, 1.1)));
  float haz = haz1 * 0.65 + haz2 * 0.45;
  rayos += haz * (0.76 + 0.16 * sin(t * 0.7 + haciaR.x * 5.0) + 0.08 * u_viento) * exp(-dR / 0.58) * fuerza * m;
}

void capaMechones(int i, float m, vec2 uv, inout vec2 dP) {
  vec4 mm = textureLod(u_mechones, uv, 0.0);
  int k = int(mm.r * 255.0 + 0.5) - 1;
  if (k >= 0 && k < 24) {
    float asp = max(0.2, u_param[i].w);
    float a = u_mAng[k] * mm.g * mm.g;
    float ca = cos(a), sa = sin(a);
    vec2 rel = (uv - u_mRaiz[k]) * vec2(asp, 1.0);
    vec2 girado = vec2(rel.x * ca + rel.y * sa, -rel.x * sa + rel.y * ca);
    dP += (girado - rel) / vec2(asp, 1.0) * mm.b * m;
    dP += u_inercia * mm.g * mm.g * mm.b * m;
  }
}

void capaEspectro(int i, float m, vec2 uv, inout float espectro, inout float latido, inout float contornoAudio, inout vec2 latidoCentro) {
  float fuerza = u_param[i].x;
  vec2 relE = (uv - u_centro[i]) * vec2(max(0.2, u_param[i].w), 1.0);
  float rE = length(relE);
  float bandaF = (1.0 - abs(atan(relE.x, relE.y)) / 3.14159) * 15.99;
  float nivel = u_bandas[int(bandaF)];
  float rin = u_extra[i];
  float largo = nivel * 0.12;
  float fb = fract(bandaF);
  float barra = smoothstep(0.0, 0.08, fb) * (1.0 - smoothstep(0.62, 0.7, fb));
  float dentro = smoothstep(rin - 0.004, rin, rE) * (1.0 - smoothstep(rin + largo, rin + largo + 0.006, rE));
  espectro += dentro * barra * step(0.02, nivel) * (0.45 + 0.55 * nivel) * fuerza * m;
  latido = u_bajo * 0.012 * fuerza;
  contornoAudio = (u_bajo * 0.9 + (u_bandas[3] + u_bandas[6] + u_bandas[9]) * 0.2) * fuerza;
  latidoCentro = u_centro[i];
}

vec4 g_luz = vec4(0.0);      // auras con color propio (capa.color): rgb por peso, y peso
void capaAura(int i, float m, vec2 uv, inout float aura) {
  float fuerza = u_param[i].x;
  float t = u_tiempo * (0.25 + 1.75 * u_param[i].y) + float(i) * 1.7;
  float ola1 = sin(uv.y * 9.5 - t * 1.55 + uv.x * 2.6);
  float ola2 = sin(uv.y * 17.0 - t * 2.35 - uv.x * 4.2 + 1.4);
  float flujo = 0.56 + 0.20 * sin(t * 0.85) + 0.16 * ola1 + 0.10 * ola2 + u_bajo * 0.24;
  float v = max(0.0, flujo) * fuerza * m;
  if (u_extra[i] < 0.0) {      // -1 - 0xRRGGBB: sobre nubes blancas, la luz de una gema roja salía blanca
    float k = -1.0 - u_extra[i];
    v = (0.22 + 0.85 * pow(0.5 + 0.5 * sin(t * 1.25), 1.6) + 0.06 * ola1 + u_bajo * 0.3) * fuerza * m;      // late, no solo fluye
    g_luz += vec4(floor(k / 65536.0), mod(floor(k / 256.0), 256.0), mod(k, 256.0), 255.0) / 255.0 * v;
  } else aura += v;
}

void capaTela(int i, float m, vec2 uv, inout vec2 dB) {
  float fuerza = u_param[i].x;
  float t = u_tiempo * (0.25 + 1.75 * u_param[i].y) + float(i) * 1.7;
  float dnT = clamp((u_centro[i].y - uv.y) / max(0.05, u_radio[i]), 0.0, 1.5);
  float vuelo = smoothstep(0.0, 1.0, dnT);
  float faseT = t * 1.2 - dnT * 1.85 + uv.x * 2.1;
  float sesgoT = max(0.0, u_viento - 0.72) * 0.42;
  float caida = sesgoT + sin(faseT) * 0.68 + sin(faseT * 0.57 + 1.3) * 0.30;
  dB.x += caida * vuelo * 0.0095 * fuerza * m * (0.55 + 0.45 * u_viento);
  dB.y += cos(faseT * 0.82) * vuelo * 0.0032 * fuerza * m;
  dB += u_inercia * vuelo * 0.85 * m;
}

void main() {
  vec2 uv = (v_uv - 0.5) * u_cubrir + 0.5;
#if HAY_COREO
  uv = u_camara.xy + (uv - u_camara.xy) / max(u_camara.z, 0.01);
#endif
  vec2 uvF = uv;
  float sonrojo = 0.0;
#if HAY_COREO
  if (u_coreo.x != 0.0 || u_coreoLag.x != 0.0 || dot(abs(u_coreoMov.xy) + abs(u_coreoLag.yz), vec2(1.0)) > 0.0) {
    float wC = smoothstep(u_coreoCaja.z, u_coreoCaja.w, uv.y)
             * smoothstep(u_coreoCaja.x - 0.08, u_coreoCaja.x, uv.x) * (1.0 - smoothstep(u_coreoCaja.y, u_coreoCaja.y + 0.08, uv.x));
    vec2 uvN = cabecear(uv, u_coreo.x * wC, u_coreoMov.xy * wC);
    float lw = 0.35 * smoothstep(u_coreoMov.z, u_coreoMov.w, length((uv - u_camara.xy) * vec2(max(0.2, u_aspecto), 1.0)));
    uv = mix(uvN, cabecear(uv, u_coreoLag.x * wC, u_coreoLag.yz * wC), lw);
  }
#endif
  vec2 d = vec2(0.0);
  vec2 dF = vec2(0.0);
  vec2 dP = vec2(0.0);
  vec2 dB = vec2(0.0);
  float resalte = 0.0;
  float kira = 0.0;
  float aguaBrillo = 0.0;
  float pantalla = 0.0;
  float fuego = 0.0;
  float rayos = 0.0;
  float aura = 0.0;
  float espectro = 0.0;
  float latido = 0.0;
  float contornoAudio = 0.0;
  vec2 latidoCentro = vec2(0.5);

#if HAY_BANCO_A
  vec4 zA = u_ncapas > 0 ? textureLod(u_zonasA, uv, 0.0) : vec4(0.0);
#endif
#if HAY_BANCO_B
  vec4 zB = u_ncapas > 4 ? textureLod(u_zonasB, uv, 0.0) : vec4(0.0);
#endif
#if HAY_BANCO_C
  vec4 zC = u_ncapas > 8 ? textureLod(u_zonasC, uv, 0.0) : vec4(0.0);
#endif
#if HAY_BANCO_D
  vec4 zD = u_ncapas > 12 ? textureLod(u_zonasD, uv, 0.0) : vec4(0.0);
#endif
#if HAY_BANCO_E
  vec4 zE = u_ncapas > 16 ? textureLod(u_zonasE, uv, 0.0) : vec4(0.0);
#endif

#ifdef CAPAS_DESENROLLADAS
  /*__CAPAS__*/
#else
  for (int i = 0; i < 20; i++) {
    if (i >= u_ncapas) break;
    float m = i < 4 ? canal(zA, i) : (i < 8 ? canal(zB, i - 4) : (i < 12 ? canal(zC, i - 8) : (i < 16 ? canal(zD, i - 12) : canal(zE, i - 16))));
    if (i == u_resaltada) resalte = m;
    if (m < 0.004 || u_tipo[i] == 0) continue;
    int tp = u_tipo[i];
    if (tp == 1) capaOndular(i, m, uv, d, dP);
    else if (tp == 7) capaColeta(i, m, uv, d, dP);
    else if (tp == 2) capaRespirar(i, m, uv, d);
    else if (tp == 3) capaMirada(i, m, dB);
    else if (tp == 4) capaAgua(i, m, uv, d, dF, aguaBrillo);
    else if (tp == 14) capaGiro(i, m, d);
    else if (tp == 13) capaMecer(i, m, uv, d, dF);
    else if (tp == 5) capaParpadeo(i, m, uv, d, dB);
    else if (tp == 17 && u_param[i].z > 4.0) capaFuego(i, m, uv, d, dF, fuego);
    else if (tp == 17) capaLatir(i, m, uv, pantalla);
    else if (tp == 8) capaKira(i, m, uv, kira);
    else if (tp == 9) capaRayos(i, m, uv, rayos);
    else if (tp == 11) capaMechones(i, m, uv, dP);
    else if (tp == 12) capaEspectro(i, m, uv, espectro, latido, contornoAudio, latidoCentro);
    else if (tp == 10) capaAura(i, m, uv, aura);
    else if (tp == 15) sonrojo = m;
    else if (tp == 6) capaTela(i, m, uv, dB);
  }
#endif

  vec2 cursor = u_mouse - vec2(0.5);
  vec2 pFondo = uvF + dF - cursor * 0.0025 * u_paralaje;
  vec2 reposo = vec2(sin(u_tiempo * 0.31) * 0.0008, sin(u_tiempo * 0.23 + 1.3) * 0.0006);
#if HAY_PELO
  vec2 pCuerpo = uv + d + dB + cursor * 0.0045 * u_paralaje + reposo;
#else
  vec2 pCuerpo = uv + d + dB + dP + cursor * 0.0045 * u_paralaje + reposo;
#endif
#if HAY_ESPECTRO
  pCuerpo = latidoCentro + (pCuerpo - latidoCentro) * (1.0 - latido);
#endif
  vec2 pPelo = uv + d + dP + cursor * 0.0045 * u_paralaje + reposo;
#if HAY_ESPECTRO
  pPelo = latidoCentro + (pPelo - latidoCentro) * (1.0 - latido);
#endif

  vec4 cuerpo = textureLod(u_cuerpo, pCuerpo, 0.0);
#if HAY_PELO_MALLA
  vec4 hairM = u_hayPeloMalla > 0.5 ? textureLod(u_peloMalla, v_uv, 0.0) : vec4(0.0);
  vec4 pelo = (u_hayPelo > 0.5 && u_hayPeloMalla < 0.5) ? textureLod(u_pelo, pPelo, 0.0) : vec4(0.0);
  float alphaPelo = u_hayPeloMalla > 0.5 ? hairM.a : pelo.a;
#elif HAY_PELO
  vec4 hairM = vec4(0.0);
  vec4 pelo = textureLod(u_pelo, pPelo, 0.0);
  float alphaPelo = pelo.a;
#else
  vec4 hairM = vec4(0.0);
  vec4 pelo = vec4(0.0);
  float alphaPelo = 0.0;
#endif
  float alphaFig = max(cuerpo.a, alphaPelo);
  vec3 fondo = textureLod(u_fondo, pFondo, 0.0).rgb;

#if HAY_VIS_BOKEH
  if (u_visB.x > 0.01 && alphaFig < 0.98) {
    vec2 db = vec2(0.0042 / max(0.2, u_aspecto), 0.0042) * u_visB.x;
    vec3 fb = (textureLod(u_fondo, pFondo + vec2(db.x, db.y), 0.0).rgb
             + textureLod(u_fondo, pFondo + vec2(-db.x, db.y), 0.0).rgb
             + textureLod(u_fondo, pFondo + vec2(db.x, -db.y), 0.0).rgb
             + textureLod(u_fondo, pFondo + vec2(-db.x, -db.y), 0.0).rgb) * 0.25;
    fondo = mix(fondo, fb, u_visB.x * (1.0 - alphaFig));
  }
#endif

#if HAY_ROTAR
  if (u_hayRot > 0.5 && u_rotS.w > 0.0) fondo *= 1.0 - u_rotS.w * sombraAspas(pFondo);
  if (u_hayRot > 0.5 && u_rotDel < 0.5) {
    vec4 asp = aspas(pFondo);
    if (asp.a > 0.002) fondo = mix(fondo, asp.rgb, asp.a * (1.0 - rotFijo(pFondo)));
  }
#endif

#if HAY_PIEZAS
  // tipo 3: farolillos del fondo. Giran rígidos desde su enganche, detrás de la figura; debajo, el fondo ya no los tiene pintados.
  if (u_npiezas > 0) {
    int kf = int(textureLod(u_piezasIdx, pFondo, 0.0).b * 255.0 + 0.5) - 1;
    if (kf >= 0 && kf < u_npiezas && u_pzTipo[kf] > 2.5) {
      vec2 aspF = vec2(max(0.2, u_aspecto), 1.0);
      vec2 relF = (pFondo - u_pzRaiz[kf]) * aspF;
      float cf = cos(u_pzAng[kf]), sf = sin(u_pzAng[kf]);
      vec2 srcF = u_pzRaiz[kf] + vec2(relF.x * cf + relF.y * sf, -relF.x * sf + relF.y * cf) / aspF;
      if (int(textureLod(u_piezasIdx, srcF, 0.0).r * 255.0 + 0.5) - 1 == kf) {
        vec4 pzF = textureLod(u_piezas, srcF, 0.0);
        fondo = mix(fondo, pzF.rgb, pzF.a);
      }
    }
  }
#endif

#if HAY_ESPECTRO
  fondo = min(vec3(1.0), fondo + espectro * (fondo * 0.6 + vec3(0.35, 0.4, 0.5)));
#endif

  vec3 c = mix(fondo, cuerpo.rgb, cuerpo.a);

#if HAY_COREO
  c = mix(c, c * vec3(1.0, 0.52, 0.58), clamp(sonrojo * u_coreo.z, 0.0, 1.0) * cuerpo.a);
  if (u_coreoGesto > 0.001) {
    vec4 gesto = textureLod(u_gesto, pCuerpo, 0.0);
    c = mix(c, gesto.rgb, gesto.a * u_coreoGesto);
  }
#endif

#if HAY_PELO_MALLA
  if (u_hayPeloMalla > 0.5 && cuerpo.a > 0.05 && hairM.a < 0.98) {
    vec2 luzS = normalize(vec2(cos(u_tiempo * 0.26) * 0.55 + (u_mouse.x - 0.5) * 0.45, 0.82));
    vec2 offS = vec2(luzS.x * 0.0044 / max(0.2, u_aspecto), luzS.y * 0.0062) / max(u_cubrir, vec2(0.01));
    float s1 = textureLod(u_peloMalla, v_uv + offS, 0.0).a;
    float s2 = textureLod(u_peloMalla, v_uv + offS * 1.75, 0.0).a;
    float somPelo = clamp((s1 * 0.65 + s2 * 0.35) * (1.0 - hairM.a * 0.92), 0.0, 1.0) * cuerpo.a;
    c = mix(c, c * vec3(0.76, 0.72, 0.84), somPelo * 0.26);
  }
  if (u_hayPeloMalla > 0.5) {
    c = c * (1.0 - hairM.a) + hairM.rgb;
  } else {
    c = mix(c, pelo.rgb, pelo.a);
  }
#elif HAY_PELO
  c = mix(c, pelo.rgb, pelo.a);
#endif

#if HAY_RIM
  float rimAmb = max(u_visA.y, aura * 0.38) * (0.80 + 0.20 * sin(u_tiempo * 0.85)) * 0.82;
  float fuerzaBorde = max(contornoAudio, rimAmb);
  if (fuerzaBorde > 0.04) {
    vec2 e = vec2(0.0042 / max(0.2, u_aspecto), 0.0042);
    vec2 invCub = 1.0 / max(u_cubrir, vec2(0.01));
#if HAY_PELO_MALLA
    #define SILUETA(o) max(textureLod(u_cuerpo, pCuerpo + (o), 0.0).a, textureLod(u_peloMalla, v_uv + (o) * invCub, 0.0).a)
#elif HAY_PELO
    #define SILUETA(o) max(textureLod(u_cuerpo, pCuerpo + (o), 0.0).a, textureLod(u_pelo, pPelo + (o), 0.0).a)
#else
    #define SILUETA(o) textureLod(u_cuerpo, pCuerpo + (o), 0.0).a
#endif
    float aE = SILUETA(vec2(e.x, 0.0));
    float aO = SILUETA(-vec2(e.x, 0.0));
    float aN = SILUETA(vec2(0.0, e.y));
    float aS = SILUETA(vec2(0.0, -e.y));
    #undef SILUETA
    float minV = min(min(aE, aO), min(aN, aS));
    float maxV = max(max(aE, aO), max(aN, aS));
    float bordeIn = clamp(alphaFig - minV, 0.0, 1.0) * step(0.03, alphaFig);
    float haloOut = clamp(maxV - alphaFig, 0.0, 1.0);
    if (bordeIn > 0.005 || haloOut > 0.005) {
      vec2 gradB = vec2(aO - aE, aS - aN);
      vec2 nB = gradB / max(length(gradB), 1e-3);
      vec2 luzDir = normalize(vec2(cos(u_tiempo * 0.26) * 0.65 + (u_mouse.x - 0.5) * 0.6, 0.75 + 0.22 * sin(u_tiempo * 0.19)));
      float dirLuz = 0.42 + 0.58 * smoothstep(-0.35, 0.85, dot(nB, luzDir));
      float filoFino = smoothstep(0.18, 0.86, bordeIn);
      vec3 colorVivo = mix(fondo * 0.72 + vec3(0.26, 0.29, 0.35), max(fondo, c) * 1.18 + vec3(0.16), 0.52);
      float f = min(1.75, fuerzaBorde);
      c = min(vec3(1.0), c + colorVivo * ((bordeIn * 0.62 + filoFino * 0.58) * dirLuz + haloOut * 0.34) * f);
    }
  }
#endif

#if HAY_ROTAR
  if (u_hayRot > 0.5 && u_rotDel > 0.5) {
    vec4 asp = aspas(pFondo);
    if (asp.a > 0.002) c = mix(c, asp.rgb, asp.a * (1.0 - rotFijo(pFondo)));
  }
#endif

#if HAY_SEC
  if (u_secActiva > 0.5 && pCuerpo.x >= u_secCaja.x && pCuerpo.x <= u_secCaja.y
      && pCuerpo.y >= u_secCaja.z && pCuerpo.y <= u_secCaja.w) {
    vec2 local = vec2((pCuerpo.x - u_secCaja.x) / max(1e-4, u_secCaja.y - u_secCaja.x),
                       (pCuerpo.y - u_secCaja.z) / max(1e-4, u_secCaja.w - u_secCaja.z));
    vec2 pSec = vec2(mix(u_secRect.x, u_secRect.y, local.x), mix(u_secRect.z, u_secRect.w, local.y));
    vec4 cuadro = textureLod(u_secuencia, pSec, 0.0);
    c = mix(c, cuadro.rgb, cuadro.a);
  }
#endif

#if HAY_PIEZAS
  if (u_npiezas > 0) {
    vec4 pidx = textureLod(u_piezasIdx, pCuerpo, 0.0);
    int k = int(pidx.b * 255.0 + 0.5) - 1;
    if (k >= 0 && k < u_npiezas && u_pzTipo[k] < 2.5) {
      int tipoP = int(u_pzTipo[k] + 0.5);
      if (u_hayPeloMalla < 0.5 || tipoP != 0) {
        vec2 p0 = tipoP == 0 ? pPelo : pCuerpo;
        float g = tipoP == 0 ? textureLod(u_piezasIdx, p0, 0.0).g : pidx.g;
        float a = u_pzAng[k] * (tipoP == 2 ? 1.0 : g * g);
        vec2 asp = vec2(max(0.2, u_aspecto), 1.0);
        vec2 rel = (p0 - u_pzRaiz[k]) * asp;
        float ca = cos(a), sa = sin(a);
        vec2 src = u_pzRaiz[k] + vec2(rel.x * ca + rel.y * sa, -rel.x * sa + rel.y * ca) / asp
                   + u_pzDesp[k];
        if (tipoP != 2) src += u_inercia * g * g;
        if (int(textureLod(u_piezasIdx, src, 0.0).r * 255.0 + 0.5) - 1 == k) {
          vec4 pz = textureLod(u_piezas, src, 0.0);
          c = mix(c, pz.rgb, pz.a);
        }
      }
    }
  }
#endif

#if HAY_LATIR
  c = min(vec3(1.0), c * max(vec3(0.4), 1.0 + fuego * (fuego < 0.0 ? vec3(0.35, 0.95, 1.1) : vec3(1.05, 1.0, 0.9))));   // al bajar va hacia el naranja: el amarillo a media luz es verde oliva
  if (pantalla >= 0.0) c = min(vec3(1.0), c + (c * 0.45 + vec3(0.45, 0.62, 0.85) * 0.25) * pantalla);
  else c *= 1.0 + pantalla * 0.5 * smoothstep(0.3, 0.75, dot(c, vec3(0.299, 0.587, 0.114)));
#endif

#if HAY_AGUA
  if (aguaBrillo > 0.002) {
    float lumAgua = smoothstep(0.18, 0.85, dot(c, vec3(0.299, 0.587, 0.114)));
    c = min(vec3(1.0), c + (c * 0.45 + vec3(0.68, 0.86, 1.0) * 0.55) * aguaBrillo * (0.35 + 0.65 * lumAgua));
  }
#endif

#if HAY_KIRA
  if (kira > 0.001) {
    c = min(vec3(1.0), c + vec3(1.0, 0.97, 0.88) * kira * (0.2 + 0.9 * dot(c, vec3(0.299, 0.587, 0.114))));
  }
#endif

#if HAY_RAYOS || HAY_AURA
  vec3 tintAura = mix(vec3(0.76, 0.86, 1.0), max(c, fondo) * 1.45 + vec3(0.14), 0.65);
  c = min(vec3(1.0), c + vec3(0.72, 0.84, 1.0) * (rayos * 0.5) + tintAura * (aura * 0.36));
  if (g_luz.a > 0.001) {
    vec3 luzP = g_luz.rgb / g_luz.a;
    float q = 1.0 - exp(-g_luz.a * 0.9);
    c = min(vec3(1.0), mix(c, luzP * (0.5 + 0.65 * dot(c, vec3(0.299, 0.587, 0.114))), q * 0.7) + luzP * (q * 0.3) + mix(luzP, vec3(1.0), 0.5) * 0.42 * smoothstep(0.75, 1.6, g_luz.a));      // en lo alto del latido, el centro se enciende
  }
#endif

#if HAY_VIS_CAS
  if (u_visA.w > 0.01) {
    vec2 px = u_invTam * u_cubrir;
    vec3 nN, nS, nE, nO;
    if (u_hayPeloMalla > 0.5 && hairM.a > 0.5) {
      vec4 mN = textureLod(u_peloMalla, v_uv + vec2(0.0, u_invTam.y), 0.0);
      vec4 mS = textureLod(u_peloMalla, v_uv - vec2(0.0, u_invTam.y), 0.0);
      vec4 mE = textureLod(u_peloMalla, v_uv + vec2(u_invTam.x, 0.0), 0.0);
      vec4 mO = textureLod(u_peloMalla, v_uv - vec2(u_invTam.x, 0.0), 0.0);
      nN = mN.a > 0.02 ? mN.rgb / mN.a : c;
      nS = mS.a > 0.02 ? mS.rgb / mS.a : c;
      nE = mE.a > 0.02 ? mE.rgb / mE.a : c;
      nO = mO.a > 0.02 ? mO.rgb / mO.a : c;
    } else if (u_hayPelo > 0.5 && pelo.a > 0.5) {
      nN = textureLod(u_pelo, pPelo + vec2(0.0, px.y), 0.0).rgb;
      nS = textureLod(u_pelo, pPelo - vec2(0.0, px.y), 0.0).rgb;
      nE = textureLod(u_pelo, pPelo + vec2(px.x, 0.0), 0.0).rgb;
      nO = textureLod(u_pelo, pPelo - vec2(px.x, 0.0), 0.0).rgb;
    } else if (cuerpo.a > 0.5) {
      nN = textureLod(u_cuerpo, pCuerpo + vec2(0.0, px.y), 0.0).rgb;
      nS = textureLod(u_cuerpo, pCuerpo - vec2(0.0, px.y), 0.0).rgb;
      nE = textureLod(u_cuerpo, pCuerpo + vec2(px.x, 0.0), 0.0).rgb;
      nO = textureLod(u_cuerpo, pCuerpo - vec2(px.x, 0.0), 0.0).rgb;
    } else {
      nN = textureLod(u_fondo, pFondo + vec2(0.0, px.y), 0.0).rgb;
      nS = textureLod(u_fondo, pFondo - vec2(0.0, px.y), 0.0).rgb;
      nE = textureLod(u_fondo, pFondo + vec2(px.x, 0.0), 0.0).rgb;
      nO = textureLod(u_fondo, pFondo - vec2(px.x, 0.0), 0.0).rgb;
    }
    vec3 mn = min(c, min(min(nN, nS), min(nE, nO)));
    vec3 mx = max(c, max(max(nN, nS), max(nE, nO)));
    vec3 amp = clamp(min(mn, 1.0 - mx) / max(mx, vec3(0.001)), 0.0, 1.0);
    vec3 wCas = sqrt(amp) * (-0.18 * u_visA.w);
    c = clamp((c + (nN + nS + nE + nO) * wCas) / (1.0 + 4.0 * wCas), 0.0, 1.0);
  }
#endif

#if HAY_VIS_BLOOM
  if (u_visA.x > 0.01) {
    vec2 bp = u_invTam * u_cubrir * 4.2;
    vec3 bAcc = vec3(0.0);
    if (u_hayPeloMalla > 0.5 && hairM.a > 0.5) {
      vec2 bm = u_invTam * 4.2;
      bAcc += max(vec3(0.0), textureLod(u_peloMalla, v_uv + vec2( bm.x,  bm.y), 0.0).rgb - 0.62);
      bAcc += max(vec3(0.0), textureLod(u_peloMalla, v_uv + vec2(-bm.x,  bm.y), 0.0).rgb - 0.62);
      bAcc += max(vec3(0.0), textureLod(u_peloMalla, v_uv + vec2( bm.x, -bm.y), 0.0).rgb - 0.62);
      bAcc += max(vec3(0.0), textureLod(u_peloMalla, v_uv + vec2(-bm.x, -bm.y), 0.0).rgb - 0.62);
    } else if (cuerpo.a > 0.5) {
      bAcc += max(vec3(0.0), textureLod(u_cuerpo, pCuerpo + vec2( bp.x,  bp.y), 0.0).rgb - 0.62);
      bAcc += max(vec3(0.0), textureLod(u_cuerpo, pCuerpo + vec2(-bp.x,  bp.y), 0.0).rgb - 0.62);
      bAcc += max(vec3(0.0), textureLod(u_cuerpo, pCuerpo + vec2( bp.x, -bp.y), 0.0).rgb - 0.62);
      bAcc += max(vec3(0.0), textureLod(u_cuerpo, pCuerpo + vec2(-bp.x, -bp.y), 0.0).rgb - 0.62);
    } else {
      bAcc += max(vec3(0.0), textureLod(u_fondo, pFondo + vec2( bp.x,  bp.y), 0.0).rgb - 0.62);
      bAcc += max(vec3(0.0), textureLod(u_fondo, pFondo + vec2(-bp.x,  bp.y), 0.0).rgb - 0.62);
      bAcc += max(vec3(0.0), textureLod(u_fondo, pFondo + vec2( bp.x, -bp.y), 0.0).rgb - 0.62);
      bAcc += max(vec3(0.0), textureLod(u_fondo, pFondo + vec2(-bp.x, -bp.y), 0.0).rgb - 0.62);
    }
    bAcc = (bAcc * 0.25) + max(vec3(0.0), c - 0.68) * 0.45;
    c = 1.0 - (1.0 - c) * (1.0 - clamp(bAcc * u_visA.x * 0.95, 0.0, 0.85));
  }
#endif

#if HAY_VIS_COLOR
  if (u_visA.z > 0.005) {
    vec3 sc = c * c * (3.0 - 2.0 * c);
    c = mix(c, sc, u_visA.z * 0.32);
    float lum = dot(c, vec3(0.299, 0.587, 0.114));
    float satActual = max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b);
    float vib = 1.0 + u_visA.z * 0.36 * (1.0 - satActual);
    c = clamp(mix(vec3(lum), c, vib), 0.0, 1.0);
  }
  if (abs(u_visB.z) > 0.005) {
    vec3 tint = u_visB.z > 0.0
      ? vec3(1.0 + 0.14 * u_visB.z, 1.0 + 0.04 * u_visB.z, 1.0 - 0.13 * u_visB.z)
      : vec3(1.0 + 0.11 * u_visB.z, 1.0 + 0.02 * u_visB.z, 1.0 - 0.15 * u_visB.z);
    c = clamp(c * tint, 0.0, 1.0);
  }
  if (u_visB.y > 0.005) {
    float dv = length((v_uv - 0.5) * vec2(1.16, 1.0));
    float vig = 1.0 - smoothstep(0.42, 1.28, dv) * u_visB.y * 0.62;
    c *= vig;
  }
  if (u_visB.w > 0.005) {
    float gr = (hash(gl_FragCoord.xy + fract(u_tiempo * 0.7) * 97.0) - 0.5) * 0.055 * u_visB.w;
    c = clamp(c + vec3(gr), 0.0, 1.0);
  }
#endif

#if HAY_RESALTE
  c = mix(c, vec3(0.85, 0.76, 0.54), resalte * 0.32 * (0.65 + 0.35 * sin(u_tiempo * 4.0)));
#endif

  color = vec4(c, 1.0);
}
