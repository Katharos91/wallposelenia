# Publicar la web oficial de Wallposelenia Studio (GitHub Pages)

1. Sube esta carpeta `docs/` a tu repositorio de GitHub (rama `main`).
2. Cada versión se publica como un Release `vX.Y.Z-beta` con `WallposeleniaSetup-vX.Y.Z-beta.exe` y su `.sha256`.
3. `docs/app.js` ya apunta a `Katharos91/wallposelenia`; actualiza sus `fallback*` en cada versión.
4. En GitHub ve a **Settings → Pages → Build and deployment**:
   - Source: **Deploy from a branch**
   - Branch: **`main`** / folder: **`/docs`** → **Save**.
5. En ~1 minuto tu web quedará pública en `https://tu-usuario.github.io/wallposelenia-studio/` con el botón de descarga siempre apuntando al último Release.
