# Publicar la web oficial de Wallposelenia Studio (GitHub Pages)

1. Sube esta carpeta `docs/` a tu repositorio de GitHub (rama `main`).
2. Crea tu primer Release `v1.0.0` subiendo:
   - `WallposeleniaSetup-1.0.0.exe`
   - `WallposeleniaSetup-1.0.0.exe.sha256`
3. Abre `docs/app.js` y cambia la línea `githubRepo: ''` por tu repositorio, por ejemplo:
   ```js
   githubRepo: 'tu-usuario/wallposelenia-studio',
   ```
4. En GitHub ve a **Settings → Pages → Build and deployment**:
   - Source: **Deploy from a branch**
   - Branch: **`main`** / folder: **`/docs`** → **Save**.
5. En ~1 minuto tu web quedará pública en `https://tu-usuario.github.io/wallposelenia-studio/` con el botón de descarga siempre apuntando al último Release.
