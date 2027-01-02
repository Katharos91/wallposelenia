# Política de Privacidad — Wallposelenia Studio

**Última actualización:** enero de 2027 · **Estudio / Publicador:** Mistic_Labs

Wallposelenia Studio está diseñado con un principio simple: **tus datos son tuyos y se quedan en tu PC**.

## 1. Qué datos se guardan (solo en local)
Toda la configuración se almacena únicamente en tu equipo, en:
- `%LOCALAPPDATA%\FlorDeNoche\` (notas, favoritos, juegos registrados, ajustes de barra y respaldos).
- `%APPDATA%\com.flordenoche.studio\` (copias optimizadas de tus fondos activos y progreso de biblioteca).

**No** existe cuenta obligatoria, **no** se recopila telemetría, **no** se suben capturas, archivos ni historial de portapapeles a ningún servidor.

## 2. Conexiones de red que puede realizar la app
La aplicación funciona sin conexión a internet. Estas son todas las peticiones de red, ligadas a funciones concretas:
1. **Conversor de divisas en `Win+Alt+Espacio`:** consulta tasas de cambio públicas a `https://open.er-api.com` cuando escribes una conversión de moneda.
2. **Búsqueda web explícita (`? ...`):** abre tu navegador predeterminado con la consulta que escribiste.
3. **Portadas automáticas en Biblioteca :** envía únicamente el título de la carpeta/serie/juego a **AniList GraphQL**, **Wikipedia/Wikimedia** o **Steam Store API** para descargar su carátula pública (nunca sube archivos ni rutas).
4. **Comprobación de actualizaciones:** consulta el enlace HTTPS oficial de versiones y verifica el hash SHA-256 antes de ejecutar cualquier instalador.
5. **Clima (calendario de la barra y Studio):** consulta `api.open-meteo.com` y `geocoding-api.open-meteo.com` con la ciudad que hayas puesto (o sus coordenadas).
6. **Instalar «Crear con IA» (opcional):** descarga Python, librerías y modelos desde GitHub, Hugging Face, PyPI, PyTorch, python.org y Microsoft. Después, «Crear» trabaja en tu PC y no sube tus imágenes.

## 3. Portapapeles y aplicaciones externas
- El historial de portapapeles vive únicamente en memoria (se borra al cerrar) e ignora automáticamente contenido marcado por gestores de contraseñas (`ExcludeClipboardContentFromMonitorProcessing`).
- Al aplicar paletas a aplicaciones externas (como Vivaldi, Obsidian o Windows Terminal), siempre se crea un respaldo previo de los archivos tocados y solo se ejecuta cuando el usuario lo solicita o activa expresamente.
