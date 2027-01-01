// Los doce estilos (color y joya de cada uno): los comparten la barra de tareas (cristal.html) y el menú (menu.html). Dibujos propios, sin arte de ningún juego. (27-12-2026 — [Claude])
// color del panel y del acento de cada efecto; el orden es el `ef` del sombreador
const EF = { viento: ['#0b3b3a', '#7ff0d0'], roca: ['#2c1c08', '#ffc75a'], rayo: ['#1d0f3d', '#c48bff'], hoja: ['#0e2c14', '#a6ec5c'], marea: ['#082a55', '#6ccbff'], llama: ['#360d06', '#ff8a3c'], escarcha: ['#12304d', '#bfeaff'],
  carmesi: ['#190307', '#ff3348'], luna: ['#1b1640', '#d6c8ff'], mecanismo: ['#0f2140', '#8dbcf5'], abismo: ['#071a3a', '#58b4ff'], experimento: ['#04262b', '#3ff3e0'] };
const JOYAS = `#version 300 es
precision highp float; precision highp int; uniform float T, tinte, K, An, Al; uniform int n; uniform vec4 pz[4]; const int ef = EFECTO; uniform vec3 pan, ac; uniform sampler2D nit, bor; out vec4 o;
const float A = 30.; const float PI = 3.14159;
float h1(float x){ return fract(sin(x * 127.1) * 43758.5453); } float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 h2(vec2 p){ return vec2(h1(p), h1(p + 17.3)); }
float ru(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + 1.), f.x), f.y); }
float fbm(vec2 p){ return .54 * ru(p) + .28 * ru(p * 2.1 + 3.) + .18 * ru(p * 4.3 + 7.); }
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
vec4 pieza(vec2 q){ vec4 m = pz[0]; float c = 1e9; for (int i = 0; i < n; i++){ float e = max(pz[i].x - q.x, q.x - pz[i].x - pz[i].z); if (e < c){ c = e; m = pz[i]; } } return m; }   // la mas cercana
float forma(vec2 q){ vec4 c = pieza(q); vec2 m = c.zw * .5, d = abs(q - c.xy - m) - m + m.y; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - m.y; }
float enX(vec2 q, float m){ vec4 c = pieza(q); return smoothstep(0., m, q.x - c.x - 8.) * smoothstep(0., m, c.x + c.z - 8. - q.x); }   // 1 encima de una pieza, 0 en los huecos
float lin(float d, float g){ return clamp(g + .5 - abs(d), 0., 1.); }
vec2 gra(vec2 p, float s, out vec2 id){ id = floor(p / s); return p - (id + .25 + .5 * h2(id)) * s; }                                          // partículas en rejilla
vec2 bordeV(vec2 p){ vec2 i = floor(p), f = fract(p); float a = 9., b = 9., k = 0.; for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++){ vec2 g = vec2(x, y), r = g + h2(i + g) - f; float d = dot(r, r); if (d < a){ b = a; a = d; k = h1(i + g + 5.); } else b = min(b, d); } return vec2(sqrt(b) - sqrt(a), k); }
float hojaS(vec2 p, float l, float w){ p.x -= l * .5; float u = clamp(p.x / (l * .5), -1., 1.); return max(abs(p.y) - w * (1. - u * u) * (1. - .25 * u), abs(p.x) - l * .5); }   // hoja o pluma: negativo dentro
float engr(vec2 p, float R, float n, float a){ float t = atan(p.y, p.x) + a, l = length(p), di = R + R * .13 * clamp(cos(t * n) * 3., -1., 1.); float e = l - di; e = max(e, R * .3 - l); float ra = abs(fract(t / PI * 2.5) - .5); return (l > R * .42 && l < R * .74) ? max(e, (.13 - ra * .5) * l * 2.) : e; }
vec4 sobre(vec4 a, vec4 b){ return a * (1. - b.a) + b; } vec4 luzz(vec3 c, float i){ return vec4(c * i, 0.); }
float E, PX, AF;                                                                 // distancia a la joya (para su brillo) y pixeles por unidad de joya
float cub(float e){ return clamp(.5 - e * PX, 0., 1.); }
void pon(inout vec4 f, float e, vec3 c){ E = min(E, e); f = sobre(f, vec4(pan * .3, 1.) * cub(e - .75) * .8 * AF); f = sobre(f, vec4(c, 1.) * cub(e) * AF); }   // pieza con su filo oscuro: se lee sobre fondos claros
float circ(vec2 p, float r){ return length(p) - r; }
float rombo(vec2 p, float w, float h){ return (abs(p.x) / w + abs(p.y) / h - 1.) * w * h / length(vec2(w, h)); }
vec3 met(vec3 c, float y){ return mix(c * .55, mix(c, vec3(1.), .6), smoothstep(5., -10., y)); }                                                    // mas claro arriba
/** Una joya pequena por pieza, a caballo del borde de arriba, y dos brazos finos que se apagan hacia los lados. Nada flota sobre el escritorio ni pasa por los iconos. */
vec4 efecto(vec2 q, float d, float t){                                       // rgb premultiplicado + cobertura (0 = solo luz)
  vec4 f = vec4(0.); if (ef < 0) return f; float den = step(d, 0.), mayor = 0.; vec4 c = pieza(q); for (int i = 0; i < n; i++) mayor = max(mayor, pz[i].z);
  float g = c.z > mayor - 1. ? 1. : .7, L = min(135., c.z * .5 / g - 30.); PX = g * K; E = 1e3;
  f += luzz(ac, den * lin(d + 3.6, .1) * (.16 + .5 * pow(.5 + .5 * sin(q.x * .006 - t * .5), 10.)));                                                  // segundo filo, por dentro
  vec2 p = (q - vec2(c.x + c.z * .5, A)) / g, a = vec2(abs(p.x), p.y); if (a.y > 16. || a.x > L + 12.) return f;
  float x = a.x, y = a.y; AF = max(step(x, 30.), smoothstep(L, L - 24., x)); float s = clamp((x - 14.) / max(L - 14., 1.), 0., 1.), w = mix(1., .3, s), fin = max(x - L, 13. - x); vec3 blanco = vec3(1.), cl = mix(ac, blanco, .55);
  if (ef == 0){                                                              // lira y cecilias
    AF = 1.; float cu = -2.4 + 1.5 * sin(x * .085 - t * .8) * smoothstep(20., 50., x); pon(f, max(abs(y - cu) - w * .8, max(24. - x, x - L)), cl); AF = 1.; pon(f, abs(circ(a - vec2(L, cu - 2.6), 2.6)) - .45, cl);
    for (float i = 0.; i < 2.; i++){ vec2 u = a - vec2(17. + i * 15., -4. + i * 1.4); float R = 6.4 - i * 1.9, h = atan(u.y, u.x) + .3 + .06 * sin(t + i); pon(f, length(u) - R * (.5 + .5 * abs(cos(h * 2.5))), mix(vec3(.72, .95, .88), blanco, clamp(length(u) / R, 0., 1.))); pon(f, circ(u, R * .2), vec3(1., .82, .35)); }
    float br = 5. + 2.4 * sin((y + 1.) * .33); vec3 oro = met(vec3(.95, .74, .35), y); pon(f, max(abs(x - br) - .95, max(-17. - y, y - 1.)), oro); pon(f, max(abs(y + 13.) - .8, x - 6.), oro); pon(f, max(abs(y - 1.) - 1.6, x - 4.6), oro);
    f += luzz(ac, step(-13., y) * step(y, 0.) * (lin(x, .2) + lin(x - 2.4, .2)) * (.55 + .45 * sin(t * 2.2 + p.x * 2.)));
  } else if (ef == 1){                                                       // gema de ambar tallada y greca recta
    AF = 1.;
    pon(f, max(abs(y + 2.6) - w * .75, max(27. - x, x - L)), met(ac, y - 3.)); AF = 1.; pon(f, rombo(a - vec2(L, -2.6), 3.6, 3.6), met(ac, y - 4.));
    for (float i = 0.; i < 3.; i++){ vec2 u = a - vec2(40. + i * 15., -2.6); if (u.x + 40. < L - 8.) pon(f, max(abs(max(abs(u.x), abs(u.y + 2.4)) - 2.4) - .45, 0.) , met(ac, y)); }
    for (float i = 0.; i < 2.; i++) pon(f, max(abs((x + abs(y + 3.) * .8) - 18. - i * 5.) - 1.1, abs(y + 3.) - 7. + i * 2.4), met(ac, y));
    vec2 u = p - vec2(0., -4.); float e = rombo(u, 11., 13.); pon(f, e, ac * .5); vec3 k = u.x < 0. ? (u.y < 0. ? mix(ac, blanco, .7) : ac * .85) : (u.y < 0. ? ac * .95 : ac * .5); pon(f, rombo(u, 8.6, 10.4), k); f = sobre(f, vec4(mix(ac, blanco, .35), 1.) * cub(rombo(u, 3.6, 4.6))); f += luzz(blanco, .5 * cub(rombo(u, 8.6, 10.4)) * exp(-abs(u.x + u.y * .6 - mod(t * 14., 90.) + 25.) / 1.6));
  } else if (ef == 2){                                                       // tres comas que giran, abanico y un hilo electrico
    for (float i = 0.; i < 3.; i++) pon(f, hojaS(rot(-.08 - i * .36) * (a - vec2(7., -3. - i)), 23. - i * 4.5, 2.6), mix(ac * .55, cl, .25 * i + .5 * smoothstep(8., 30., x)));
    float z = (fbm(vec2(x * .16, floor(t * 7.) * 2.7)) - .5) * 7. * smoothstep(L, L - 30., x), on = pow(.5 + .5 * sin(t * 1.1 + c.x), 8.); pon(f, max(abs(y + 2.2) - w * .45, max(28. - x, x - L)), ac * .8); f += luzz(mix(ac, blanco, .7), step(27., x) * step(x, L) * on * (exp(-abs(y + 3. - z) / .8) + .3 * exp(-abs(y + 3. - z) / 3.)));
    vec2 u = p - vec2(0., -5.5); pon(f, circ(u, 9.6), pan * 1.3); f = sobre(f, vec4(cl, 1.) * cub(abs(circ(u, 9.)) - .55)); float an = atan(u.y, u.x) + t * .35, r = length(u); an = mod(an, PI * 2. / 3.); float v = an / 1.75; float k = min(length(vec2(r * cos(an) - 4.4, r * sin(an))) - 2.5, max(abs(r - 4.4 - 2.2 * v) - 2.3 * (1. - v), -an * r)); f = sobre(f, vec4(mix(ac, blanco, .35), 1.) * cub(k));
  } else if (ef == 3){                                                       // brote y enredadera
    float cu = -1.6 + 1.5 * sin(x * .15); pon(f, max(abs(y - cu) - w * .7, max(8. - x, x - L)), vec3(.35, .6, .2));
    for (float j = -1.; j < 1.; j++){ float k = floor((x - 24.) / 12.) - j, xx = 24. + k * 12.; if (k < 0. || xx > L - 6.) continue; float up = mod(k, 2.) * 2. - 1., yy = -1.6 + 1.5 * sin(xx * .15), l = mix(11., 6., xx / L); vec2 u = rot(up * (.75 + .07 * sin(t * .9 + k))) * (a - vec2(xx, yy)); pon(f, hojaS(u, l, l * .24), mix(vec3(.22, .55, .16), ac, .4 + .6 * step(u.y * up, 0.))); }
    for (float i = 0.; i < 3.; i++){ vec2 u = rot(-.32 - i * .52 - .03 * sin(t * .8 + i)) * (a - vec2(1., -2.)); float l = 19. - i * 1.2; pon(f, hojaS(u, l, 3.9), mix(vec3(.2, .52, .16), ac, .35 + .22 * i + .25 * step(u.y, 0.))); f = sobre(f, vec4(vec3(.92, 1., .7), 1.) * cub(max(abs(u.y) - .3, max(-u.x, u.x - l * .8))) * .7); }
    pon(f, circ(p - vec2(0., -2.5), 3.4), vec3(.95, 1., .85)); f = sobre(f, vec4(ac * .7, 1.) * cub(circ(p - vec2(0., -2.5), 1.7)));
  } else if (ef == 4){                                                       // gota, lazo y olitas
    float o = 3.6 * pow(abs(sin(x * .1 - t * .45)), 1.6) * mix(1., .35, s), cr = -1. - o; pon(f, max(max(cr - y, y - .6), max(20. - x, x - L)), mix(vec3(.12, .42, .85), ac, smoothstep(0., -4., y))); f = sobre(f, vec4(blanco, 1.) * cub(max(abs(y - cr) - .4, max(20. - x, x - L))) * .9);
    for (float i = 0.; i < 2.; i++){ vec2 u = rot(i < 1. ? .16 : -.36) * (a - vec2(3., -3.)); float l = i < 1. ? 27. : 20., e = hojaS(u, l, i < 1. ? 2.6 : 5.4); pon(f, e, mix(vec3(.07, .2, .5), vec3(.2, .5, .92), smoothstep(3., -5., u.y))); f = sobre(f, vec4(.88, .96, 1., 1.) * cub(abs(e + 1.) - .35) * .9); }
    float v = clamp((y + 18.) / 20., 0., 1.), e = max(x - 9.6 * pow(v, 1.25) * sqrt(1. - v) * 1.45, max(-18. - y, y - 2.)); pon(f, e - .9, vec3(.93, .8, .5)); f = sobre(f, vec4(mix(vec3(.75, .95, 1.), vec3(.08, .4, .9), smoothstep(-14., 1., y + p.x * .5)), 1.) * cub(e + .3)); f += luzz(blanco, .9 * exp(-length(p - vec2(-1.8, -5.)) / 1.1));
    for (float i = 0.; i < 3.; i++){ float k = fract(t * .11 + i * .37), xx = 34. + i * 27.; if (xx > L) break; f += luzz(cl, lin(circ(a - vec2(xx + 2. * sin(t + i), -4. - 13. * k), 1.3 + i * .4), .25) * sin(k * PI)); }
  } else if (ef == 5){                                                       // medio sol y brasas bajas
    float h = 8.5 * mix(1., .4, s) * (.25 + fbm(vec2(x * .13 + 3., y * .05 + t * 1.3))) * smoothstep(L, L - 40., x), z = (y + h) / max(h, .5); f = sobre(f, vec4(mix(vec3(1., .85, .4), vec3(.85, .16, .03), smoothstep(.1, 1., -y / max(h, .5))), 1.) * smoothstep(0., .3, z) * step(y, .5) * step(8., x) * step(x, L) * .95);
    vec2 u = p - vec2(0., -1.); float r = length(u), an = atan(u.x, -u.y), k = floor(an / .349 + .5), lo = mod(k, 2.) < .5 ? 18. : 13.5, da = abs(an - k * .349) * r; pon(f, max(max(da - 2.7 * (lo - r) / (lo - 7.), 7. - r), y - 1.), met(vec3(1., .6, .2), y + 4.)); pon(f, abs(r - 8.) - .7, vec3(1., .82, .45)); pon(f, circ(u, 6.4), mix(vec3(1., .5, .12), vec3(.75, .1, .04), smoothstep(1., 6.5, r + 1.2 * sin(an * 6. + t))));
    f += luzz(vec3(1., .85, .5), exp(-r / 2.4) * .9);
  } else if (ef == 6){                                                       // tiara de hielo
    pon(f, max(abs(y + 1.4) - w * .7, max(8. - x, x - L)), cl); for (float j = 0.; j < 2.; j++){ float k = floor((x - 30.) / 9.) + j, xx = 30. + k * 9.; if (k < 0. || xx > L - 5.) continue; float hh = (mod(k, 2.) < .5 ? 7.5 : 3.5) * mix(1., .45, xx / L); pon(f, max((abs(x - xx) + (y + 1. + hh) * -.26 - .0) * .97 - .0, max(y, -1. - hh - y)), x < xx ? blanco : ac * .75); }
    for (float i = 2.; i >= 0.; i--){ float hh = 19. - i * 4.4; vec2 u = rot(-i * .3) * (a - vec2(i * 5.4, .5)); float ww = 3.1 - i * .35, e = max(abs(u.x) - ww * clamp((hh + u.y) / 5.5, 0., 1.), max(u.y - 1.5, -hh - u.y)); pon(f, e, u.x < -.6 ? blanco : u.x < .9 ? vec3(.7, .88, 1.) : vec3(.36, .6, .9)); }
    pon(f, rombo(p - vec2(0., -2.), 4., 4.6), vec3(.25, .5, .9)); f = sobre(f, vec4(.85, .95, 1., 1.) * cub(rombo(p - vec2(-.6, -2.8), 1.7, 2.2))); vec2 u = p - vec2(0., -18.); float b = pow(.5 + .5 * sin(t * 1.4), 4.); f += luzz(blanco, b * (exp(-length(u) / 1.3) + .8 * exp(-abs(u.x * u.y) * 1.4 - length(u) / 3.5)));
  } else if (ef == 7){                                                       // hojas cruzadas e hilo de arana
    float ar = -2. - 4. * abs(sin((x - 12.) * PI / 28.)) * mix(1., .4, s), br = pow(.5 + .5 * sin(x * .05 - t * .9), 14.); pon(f, max(abs(y + 1.6) - w * .5, max(12. - x, x - L)), vec3(.55, .04, .08)); pon(f, max(abs(y - ar) - .4, max(12. - x, x - L)), mix(vec3(.7, .08, .12), vec3(1., .75, .75), br));
    float kx = 12. + 28. * floor((x - 12.) / 28. + .5); if (kx > 20. && kx < L) pon(f, rombo(a - vec2(kx, -1.8), 1.8, 3.), ac);
    for (float i = -1.; i < 2.; i += 2.){ vec2 u = rot(i * .5) * (p - vec2(0., -5.)); float e = abs(u.y) - 1.9 * (1. - pow(abs(u.x) / 23., 1.5)); e = max(e, abs(u.x) - 23.); pon(f, e, mix(vec3(.06, .01, .02), vec3(.95, .1, .16), smoothstep(5., 19., abs(u.x)))); f = sobre(f, vec4(1., .6, .62, 1.) * cub(abs(e + .8) - .2) * .55); }
    pon(f, rombo(p - vec2(0., -5.), 5.2, 6.6), vec3(.07, .01, .02)); f = sobre(f, vec4(mix(ac, blanco, .15 + .15 * sin(t * 1.2)), 1.) * cub(rombo(p - vec2(0., -5.), 2.9, 4.)));
  } else if (ef == 8){                                                       // luna acostada, alas y encaje
    float en = -1.2 - 3.4 * abs(sin(x * .19)) * mix(1., .5, s); pon(f, max(abs(y + 1.) - w * .4, max(22. - x, x - L)), cl); pon(f, max(abs(y - en) - .4, max(24. - x, x - L)), mix(ac, blanco, .3)); f += luzz(blanco, step(24., x) * step(x, L) * exp(-length(vec2((fract(x * .19 / PI) - .5) * PI / .19, y + 5.6 - s * 1.6)) / .7) * .9);
    for (float i = 0.; i < 4.; i++){ vec2 u = rot(-.02 - i * .27 - .035 * sin(t * .8 - i * .4)) * (a - vec2(7., -2.5 - i * .6)); float l = 24. - i * 4.; pon(f, hojaS(u, l, 2.5), mix(vec3(.62, .52, .95), blanco, .3 + .7 * smoothstep(0., l, u.x))); }
    vec2 u = p - vec2(0., -8.); float m = max(circ(u, 8.6), 7.9 - length(u - vec2(0., -3.9))); pon(f, m, mix(vec3(.93, .86, 1.), vec3(1., .96, .85), smoothstep(-2., 8., u.y))); vec2 z = p - vec2(0., -11.); float b = .55 + .45 * sin(t * 1.3); f += luzz(vec3(1., .97, .9), b * (exp(-length(z) / 1.2) + .7 * exp(-abs(z.x * z.y) * 1.6 - length(z) / 3.)));
  } else if (ef == 9){                                                       // llave de cuerda, engranajes y regla
    float ti = abs(fract(x / 5. + .5) - .5) * 5., la = mod(floor(x / 5. + .5), 4.) < .5 ? 5.4 : 3.; pon(f, max(abs(y + 1.) - .6, max(24. - x, x - L)), met(ac, y)); pon(f, max(ti - .42, max(max(-1. - la * mix(1., .6, s) - y, y + 1.), max(25. - x, x - L))), met(ac, y - 3.));
    pon(f, max(engr(a - vec2(17., -1.), 6.6, 9., -t * .5), y - 1.), met(ac * vec3(.62, .8, 1.), y)); pon(f, max(engr(p, 10.5, 13., t * .33), y - 1.), met(ac, y)); float co = cos(t * .8), W = 4.6 * max(abs(co), .16); vec3 or = mix(vec3(.75, .5, .25), vec3(1., .9, .62), .5 + .5 * co * sign(p.x + .01));
    pon(f, max(x - 1.1, max(-17. - y, y + 3.)), met(ac, y)); vec2 u = vec2((x - W) / max(W / 4.6, .2), y + 17.); pon(f, (abs(circ(u, 3.3)) - 1.) * max(W / 4.6, .35), or); pon(f, circ(p, 2.6), vec3(.85, .2, .25));
  } else if (ef == 10){                                                      // dos filos de agua en anillo, gema roja y un narval pequeno
    float cu = -2.2 + 1.3 * sin(x * .1 - t * .7); pon(f, max(abs(y - cu) - w * .8, max(17. - x, x - L)), cl); pon(f, max(abs(y - cu + 2.6 * (1. - s)) - w * .35, max(17. - x, x - L * .8)), ac);
    if (g > .9){ float ci = mod(t * 9., 2. * L + 160.) - L - 30., fas = ci / 34. * PI; vec2 u = p - vec2(ci, -3. - 10. * abs(sin(fas))); u = rot(-.55 * cos(fas) * sign(sin(fas))) * u; float v = u.x / 14., ey = u.y - 2. * v * v, pr = 4.6 * sqrt(clamp(1. - v, 0., 1.)) * pow(clamp((v + 1.) * .5, 0., 1.), 1.1) * 1.3 + .3; float e = max(abs(ey) - pr * (ey > 0. ? .75 : 1.), abs(u.x) - 14.); vec2 ta = u - vec2(-13., 2.); e = min(e, min(hojaS(rot(PI + .75) * ta, 7., 1.7), hojaS(rot(PI - .45) * ta, 7., 1.6))); e = min(e, max(abs(u.y - .3) - .7 * (1. - (u.x - 13.) / 10.), max(13. - u.x, u.x - 23.)));
      float ve = smoothstep(16., 24., x) * step(y, .5) * step(x, L); f = sobre(f, vec4(mix(vec3(.08, .22, .55), vec3(.5, .8, 1.), smoothstep(3., -4., ey)), 1.) * cub(e) * ve); f += luzz(blanco, exp(-length(u - vec2(8.5, -.4)) / .6) * ve); }
    float an = -5.; float m = max(circ(a - vec2(1.5, an), 11.), 10.4 - length(a - vec2(-4.6, an))); m = max(m, 1.7 - x); pon(f, m, p.x > 0. ? mix(vec3(.25, .6, 1.), blanco, smoothstep(4., -14., y)) : mix(vec3(.5, .35, .95), blanco, smoothstep(4., -14., y))); pon(f, rombo(p - vec2(0., an), 3.8, 5.), vec3(.8, .08, .12)); f = sobre(f, vec4(1., .6, .55, 1.) * cub(rombo(p - vec2(-.7, an - 1.2), 1.3, 1.8)));
  } else {                                                                   // celda con liquido, pico y pulso
    float ca = mod(t * 34., L + 90.), u0 = x - ca, pu = -7.5 * exp(-pow((u0 + 5.) / 1.6, 2.)) + 4. * exp(-pow((u0 + 9.) / 1.5, 2.)) - 2.4 * exp(-pow((u0 + 16.) / 2.6, 2.)); pon(f, max((abs(y + 2.6 - pu) - w * .7) * .55, max(29. - x, x - L)), mix(ac * .75, blanco, .8 * exp(-abs(u0 + 5.) / 8.)));
    for (float i = 0.; i < 2.; i++) pon(f, max(abs(y + 5. - i * 3.6 + (x - 12.) * -.1) - (2. - i * .6) * (1. - (x - 11.) / (19. - i * 5.)), max(11. - x, x - 30. + i * 5.)), met(mix(ac, vec3(.75, .85, .95), .55), y + 3.));
    vec2 u = p - vec2(0., -6.); vec2 h = abs(u); float hx = max(h.y * .866 + h.x * .5, h.x) - 9.4; pon(f, hx, met(vec3(.7, .85, .95), y)); f = sobre(f, vec4(pan * .9, 1.) * cub(hx + 1.7)); float ni = u.y - 1. - 1.1 * sin(u.x * .5 + t * 1.6); f = sobre(f, vec4(mix(ac, vec3(0., .45, .5), smoothstep(0., 8., u.y)), 1.) * cub(max(hx + 2.4, -ni))); f += luzz(blanco, cub(hx + 2.4) * exp(-abs(ni) / .5) * .7); float bu = fract(t * .4); f += luzz(blanco, lin(circ(u - vec2(1.5 * sin(t * 2.), 6. - 6. * bu), 1.), .2) * (1. - bu));
  }
  f += luzz(ac, .28 * exp(-max(E, 0.) / 4.) * smoothstep(L + 11., L - 20., x) * smoothstep(16., 6., y) * (1. - clamp(f.a, 0., 1.)));
  return f;
}
`;
const NOMBRES = { viento: 'Viento', roca: 'Roca', rayo: 'Rayo', hoja: 'Hoja', marea: 'Marea', llama: 'Llama', escarcha: 'Escarcha', carmesi: 'Carmesí', luna: 'Luna nueva', mecanismo: 'Mecanismo', abismo: 'Abismo', experimento: 'Experimento' };
