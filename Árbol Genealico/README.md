# Legado Familiar — Árbol Genealógico Interactivo

Sitio web listo para publicar gratis en **GitHub Pages** y compartir con toda tu familia.

## ¿Por qué GitHub Pages y no Google Sites?

- **Lienzo infinito real**: Se expande hacia arriba, abajo y los lados conforme despliegas ramas familiares.
- **Familias complejas**: Soporta múltiples matrimonios, divorcios, parejas anteriores, **hijastros**, **medios hermanos** y la fusión de dos familias completas (esposo y esposa) con espacio reservado para su futuro hijo/a.
- **Solo lectura para tu familia, editable solo para ti**: Cuando publicas el sitio, tus familiares ven un diseño limpio en **Solo lectura**. Solo tú tienes acceso al repositorio de GitHub para subir el `data/family.json` actualizado (y tus fotos/videos en la carpeta `media/`).
- **100% gratis, sin límites ni anuncios**, y tus datos siempre son tuyos en un simple archivo JSON respaldable.

---

## Cómo publicarlo en GitHub Pages (en 4 pasos)

1. Crea una cuenta gratuita en [github.com](https://github.com) y un nuevo repositorio público (por ejemplo: `arbol-familiar`).
2. Sube todos los archivos de esta carpeta:
   - `index.html`
   - `styles.css`
   - `app.js`
   - `data/family.json`
   - `media/` (aquí puedes guardar fotos y videos `.mp4` pequeños)
3. En tu repositorio ve a **Settings → Pages → Build and deployment → Source: Deploy from a branch**, selecciona la rama `main` y la carpeta `/ (root)`. Guarda.
4. En ~1 minuto tendrás tu enlace listo para compartir con tu familia: `https://TU-USUARIO.github.io/arbol-familiar/`.

---

## Cómo editar tu familia y actualizar la web

1. Abre tu sitio (o agrega `?editar=1` al final de la URL) y activa el botón **Solo lectura → Editando** (puedes configurar un PIN en **Respaldo**).
2. Usa **Respaldo → Empezar con mi pareja** si quieres partir de cero con solo Esposo, Esposa y Futuro Hijo.
3. Edita cada persona (nombre, fecha y lugar de nacimiento, estatus, descripción, dato curioso, tags de personalidad, fotos y videos).
4. Cuando termines una tanda de cambios, ve a **Respaldo → Exportar family.json**.
5. Reemplaza el archivo `data/family.json` en tu repositorio de GitHub (puedes subirlo directo desde el botón **Add file → Upload files** en la web de GitHub). ¡Listo! Toda tu familia verá la versión actualizada al instante.

### Tip para fotos y videos en GitHub Pages
- **Fotos**: Al subir una foto desde la app se comprime automáticamente (~40–60 KB) y se guarda dentro de `family.json`, o puedes subirlas a `media/nombre.jpg` y escribir `media/nombre.jpg` en el campo de URL.
- **Videos**: Para que tu página cargue rápido para toda tu familia, lo más práctico es subir el video a **YouTube en modo Oculto (Unlisted)** y pegar el enlace, o subir archivos `.mp4` cortos a la carpeta `media/` y escribir `media/archivo.mp4`.
