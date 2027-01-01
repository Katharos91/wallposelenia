// Cristal líquido que comparten la barra y el menú: refracta la foto del fondo activo en `n` piezas de esquinas redondas. (27-12-2026 — [Claude])
const VS = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;
const FS = (n) => `#version 300 es
precision highp float; uniform vec2 pant, base; uniform float alto, esc, tinte; uniform vec3 panel, ac; uniform vec4 r[${n}]; uniform float rad[${n}];
uniform sampler2D nit, bor; out vec4 o;
float caja(vec2 q, vec4 c, float k){ vec2 m = c.zw * .5, d = abs(q - c.xy - m) - m + k; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - k; }
float forma(vec2 q){ float d = 1e5; for (int i = 0; i < ${n}; i++) d = min(d, caja(q, r[i], rad[i])); return d; }
void main(){
  vec2 q = vec2(gl_FragCoord.x, alto * esc - gl_FragCoord.y) / esc; float d = forma(q);
  float sombra = .34 * exp(-max(forma(q - vec2(0., 3.)), 0.) / 6.) * smoothstep(11., 3., d);   // se acaba antes del recorte de la ventana
  if (d > 1.) { o = vec4(0., 0., 0., sombra); return; }
  vec2 n = vec2(forma(q + vec2(.7, 0.)) - forma(q - vec2(.7, 0.)), forma(q + vec2(0., .7)) - forma(q - vec2(0., .7))); n /= max(length(n), 1e-4);
  float g = 19.; for (int i = 0; i < ${n}; i++) if (caja(q, r[i], rad[i]) < 1.) g = min(19., r[i].w * .24);   // canto fino en las piezas bajas: no tapa el texto
  float t = clamp(1. + d / g, 0., 1.), lente = 1. - sqrt(1. - min(t * t, .999));          // 0 en el centro, 1 en el canto
  vec2 des = n * lente * g * 4.4, z = q + base; vec3 c;
  c.r = texture(nit, (z + des * 1.14) / pant).r; c.g = texture(nit, (z + des) / pant).g; c.b = texture(nit, (z + des * .86) / pant).b;
  c = mix(texture(bor, z / pant).rgb, c, smoothstep(.02, .5, t));
  c = mix(c, vec3(dot(c, vec3(.3, .59, .11))), -.28);
  c = mix(c, panel, tinte * (1. - .7 * smoothstep(.3, 1., t)));
  float luz = pow(abs(dot(n, normalize(vec2(-.5, -1.)))), 2.5), filo = smoothstep(-2.2, -.6, d);
  c += filo * (.16 + .62 * luz) * mix(vec3(1.), ac, .25) + .10 * lente * luz;
  c += .05 * smoothstep(1., 0., (q.y - 8.) / 20.);
  float a = clamp(.5 - d, 0., 1.); o = vec4(clamp(c, 0., 1.) * a, a + sombra * (1. - a));
}`;const rgb = (c) => { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); }, color = (k) => { const e = document.createElement('i'); e.style.color = `var(${k})`; document.body.append(e); const c = rgb(getComputedStyle(e).color); e.remove(); return c; };
const lum = (c) => { const [a, b, d] = c.map((v) => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * a + .7152 * b + .0722 * d; }, contraste = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
/** Contexto WebGL2 listo para dibujar `n` piezas, o null. */
function crearVidrio(cv, n, U) {
  const gl = cv.getContext('webgl2', { premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' }); if (!gl) return null;
  const pr = gl.createProgram(); for (const [k, c] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS(n)]]) { const h = gl.createShader(k); gl.shaderSource(h, c); gl.compileShader(h); gl.attachShader(pr, h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(h)); }
  gl.linkProgram(pr); gl.useProgram(pr); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(p); gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  for (const k of ['pant', 'base', 'alto', 'esc', 'tinte', 'panel', 'ac', 'r', 'rad', 'nit', 'bor']) U[k] = gl.getUniformLocation(pr, k); gl.uniform1i(U.nit, 0); gl.uniform1i(U.bor, 1);
  cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); setTimeout(() => location.reload(), 1000); }); return gl;
}
const TEX = [];
function textura(gl, n, src, mip) {
  gl.activeTexture(gl.TEXTURE0 + n); gl.deleteTexture(TEX[n] || null); gl.bindTexture(gl.TEXTURE_2D, TEX[n] = gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.MIRRORED_REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); if (mip) gl.generateMipmap(gl.TEXTURE_2D);
}
/** Sube la foto y los colores y devuelve el tinte más ligero con el que el texto se lee (`meta`:1 en el 95 % de las `zonas`). */
function vestirVidrio(gl, U, foto, [ox, oy], zonas, meta = 5.3, acento = .28) {
  const sw = screen.width, sh = screen.height, e = Math.max(sw / foto.width, sh / foto.height), w = foto.width * e, h = foto.height * e;
  const lienzo = (k, f) => { const c = document.createElement('canvas'); c.width = sw * k; c.height = sh * k; const x = c.getContext('2d', { willReadFrequently: !!f }), m = f ? 12 : 0; if (f) x.filter = f; x.drawImage(foto, (sw - w) / 2 * k - m, (sh - h) / 2 * k - m, w * k + 2 * m, h * k + 2 * m); return x; };
  const nit = lienzo(.75), bor = lienzo(.25, 'blur(5px)'), T1 = color('--txt'), A = color('--ac-1'), P = color('--base').map((x, k) => x * (1 - acento) + A[k] * acento), px = []; let minimo;
  for (const [x, y, an, al] of zonas) { const d = bor.getImageData(Math.max(0, (x + ox) / 4 | 0), Math.max(0, (y + oy) / 4 | 0), Math.max(1, an / 4 | 0), Math.max(1, al / 4 | 0)).data; for (let i = 0; i < d.length; i += 4 * 7) px.push([d[i], d[i + 1], d[i + 2]]); }
  for (minimo = .22; minimo < .9; minimo += .04) if (px.filter((c) => contraste(c.map((v, k) => v * (1 - minimo) + P[k] * minimo), T1) < meta).length < px.length * .05) break;
  textura(gl, 0, nit.canvas, true); textura(gl, 1, bor.canvas, false); gl.uniform3fv(U.panel, P.map((x) => x / 255)); gl.uniform3fv(U.ac, A.map((x) => x / 255)); return minimo;
}
/** 58 = lo justo para leer; el deslizador del Studio sube o baja desde ahí. */
const tinteDe = (minimo, op) => op <= 58 ? minimo * op / 58 : minimo + (.94 - minimo) * (op - 58) / 42;
/** Foto del fondo: imagen, o el primer cuadro si es un vídeo. */
async function leerFoto(inv) {
  const b = new Uint8Array(await inv('cristal_fondo')), mp4 = b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70, webm = b[0] === 0x1a && b[1] === 0x45;
  if (mp4 || webm) { const u = URL.createObjectURL(new Blob([b], { type: mp4 ? 'video/mp4' : 'video/webm' })), v = document.createElement('video'); v.muted = true; v.preload = 'auto';
    try { await new Promise((ok, mal) => { v.onloadeddata = ok; v.onerror = () => mal(Error('no pude abrir el video del fondo')); v.src = u; }); return await createImageBitmap(v); } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(u); } }
  return createImageBitmap(new Blob([b]));
}
