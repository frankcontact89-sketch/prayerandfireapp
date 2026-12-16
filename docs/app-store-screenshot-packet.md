# Prayer & Fire Global — capturas oficiales

Preparar **después** de validar el binario definitivo. No usar la galería
Chromium, la beta diagnóstica, maquetas ni versiones escaladas. La selección
de idioma se hace en la app: inglés (principal), español o portugués, sin
cerrar la sesión. Elegir la traducción bíblica por separado. Usar únicamente
perfiles, conversaciones y materiales de demostración, sin identificadores,
mensajes reales ni datos privados. Academy debe mostrar un curso de demostración
efectivamente autorizado, no una matrícula o un reproductor simulados.

Preparar el mismo recorrido en `en-US`, `es-MX`, `pt-BR` (comprobar las
localizaciones de la ficha antes del envío):
`01-home.png`, `02-community.png`, `03-prayer-room.png`, `04-bible.png`,
`05-library.png`, `06-abba-academy.png`.

Guardar los PNG verticales en `<idioma>/iphone-large/` (1320 × 2868)
y `<idioma>/ipad-13/` (2064 × 2752). El proyecto también admite iPad.
Son las dimensiones elegidas de las [especificaciones de Apple](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/).
Confirmar los tamaños y cualquier formato nuevo aplicable al SDK del binario
antes del envío. No cambiar los tamaños mediante interpolación.

Ejecutar `python3 scripts/check-app-store-screenshots.py <carpeta>` para comprobar
archivos, dimensiones, duplicados y huellas. La herramienta no comprueba
procedencia, idioma, privacidad, contraste, recortes ni veracidad de la
pantalla: revisar cada una manualmente, incluida la interfaz de iPad. Adjuntar
a la entrega para aprobación la versión/build y el dispositivo usado para
capturar. Guardar las imágenes y el resultado de la verificación para Francisco.
Esta guía ni su validador autorizan cargar o publicar en App Store Connect.
