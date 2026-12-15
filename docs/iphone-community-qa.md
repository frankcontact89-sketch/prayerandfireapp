# Prayer & Fire: Community y Prayer Room en dos iPhones

## Base y alcance

- Base reproducida: TestFlight 1.1 (128201), código 62c6ddfc2eaee069c6110232c6bb249582c5df0b; [compilación que subió Apple](https://github.com/frankcontact89-sketch/prayerandfireapp/actions/runs/45701747826).
- No integrar en main automáticamente: la base de beta y main divergen, con conflictos en Community, el manejador de notificaciones y el proyecto iOS. Usar una rama de validación aislada.
- No reutilizar credenciales ni backend de Movement Church o ABBA Academy. No registrar mensajes reales, audio, nombres, credenciales, identificadores de notificación, pistas ICE/SDP, IP ni URLs secretas en evidencia compartida.

## Hallazgos y cambios preparados

| Área | Hallazgo verificable en el código base | Cambio y límite de la verificación |
| --- | --- | --- |
| Audio remoto | La reproducción en WKWebView solo se reintentaba en cambios puntuales y no al activarse la sesión de CallKit. Una falla del control nativo de micrófono encendía un aviso para activar la **reproducción**, no el micrófono. | El puente nativo notifica la activación; se reintenta la salida al activarse o al cambiar de ruta. El selector muestra el puerto real (auricular iPhone, altavoz, auriculares o Bluetooth). Silenciar detiene el micrófono local de inmediato; no se abre automáticamente al recuperar audio. Errores de captura/salida separados. El motivo exacto del fallo original requiere evidencia física. |
| Invitaciones | El diálogo mostraba todos los destinatarios por defecto y un enlace entraba sin pedir confirmación explícita. El enlace web funciona con las reglas de acceso existentes; no hay evidencia de Universal Links para el paquete iOS. | Acceso rápido a incorporar por nombre o usar las acciones existentes de correo y número; compartir enlace desde la hoja nativa (SMS o WhatsApp si están disponibles); confirmación para entrar. Avisar al grupo, avisar a seleccionados y entrar sin avisar son acciones distintas. Aceptación atómica, con caducidad, revocación y límite de uso. No se abrió una búsqueda pública de correos ni se cambió quién puede encontrarse por número. |
| Community | La pantalla esperaba perfiles, bloqueos y rol por separado. La lista consultaba historiales y recibos completos, y repetía la lectura inicial de mensajes privados. | Perfil, bloqueos y permisos se hidratan al fondo, sin conceder privilegios anticipadamente. Caché breve por cuenta en memoria, sin cuerpos de mensajes, URL de avatar firmada ni privilegios. Respuestas antiguas no sustituyen la cuenta vigente. RPC con RLS devuelve solo una fila por grupo y conserva contadores y último mensaje. Hasta instalar la migración se conserva el acceso anterior. |
| Notificaciones | La app podía marcar éxito aunque fallara el registro con el servidor; la espera no abarcaba la llamada nativa; al no saber el token podía apagar otros teléfonos. Los mensajes privados no invocaban al servicio. | Se comprueba confirmación del servidor, límite de espera y iPhone exacto. El botón abre los ajustes nativos; estado vuelve a leerse al regresar. Alertas privadas sin exponer el texto al proveedor ni en la pantalla bloqueada. El destinatario se deduce de la fila autenticada, no del cuerpo de la petición; una sola reclamación por mensaje. Se mantienen mensajes de grupo, menciones y avisos fijados; no existe un tipo independiente de anuncio global en esta base. No comprobado con APNs activo. |
| Interfaz | Permisos y acciones de grupo mostraban texto oscuro sobre fondos oscuros y algunas pantallas eran oscuras aun con tema claro. | Colores por tema en incorporación y notificaciones, controles legibles de Prayer Room y textos paralelos ES/EN/PT modificados. Falta inspección física de cada tema e idioma. |

## Pruebas técnicas y barreras de liberación

- TypeScript, compilación Vite y revisión de parches.
- Tests automatizados de permisos/lectura cruzada, caducidad/revocación de invitación, una reclamación por mensaje, contador correcto bajo RLS y registro/desactivación de un solo dispositivo, control de acceso al envío APNs con destino simulado y regresiones existentes.
- Transporte WebRTC de escritorio: dos pares locales intercambian tonos distintos; 64 paquetes en cada sentido, ruta local, sin APNs ni Xcode. Confirma transporte en este caso, no reproducción, permisos ni enrutamiento en iPhones.
- Comparar con un build de simulador iOS en la rama candidata. TestFlight requiere artefacto firmado y número nuevo, no App Review. Las migraciones y el servicio de notificación nuevos deben comprobarse primero en un entorno de validación de Prayer & Fire, no en otro proyecto.
- Los avisos privados emplean entrega de mejor esfuerzo (igual que los mensajes de grupo existentes). El mensaje persiste aunque la alerta falle. No se afirma entrega garantizada si falla la red del remitente o el proveedor rechaza la notificación.

## Matriz de prueba física, después de instalar la misma beta en ambos equipos

1. **Audio:** en Wi-Fi para ambos y después con un teléfono en datos móviles, A habla 5 s mientras B escucha; B habla 5 s mientras A escucha. Repetir invirtiendo quién abre la sala. Probar Automatic/iPhone/Speaker en ambos; el puerto visible debe coincidir y el audio debe continuar. Probar permiso denegado, silenciar/activar, un bloqueo/desbloqueo de pantalla y volver de una interrupción. No debe abrirse el micrófono por sí solo. Ante silencio, anotar sentido A→B/B→A, estados live/enabled/muted, incremento de paquetes de entrada/salida, rechazo de reproducción y puerto efectivo. Sin incluir identificadores ni contenido.
2. **Invitación:** encontrar un miembro por nombre visible, usar número inscrito voluntariamente y el flujo de incorporación por correo. Compartir enlace por Mensajes, WhatsApp y copiarlo. Verificar que “Cancelar” no añade, “Unirme” añade una vez, repetir no gasta otro uso y los enlaces revocados/caducados fallan. Comprobar destinatarios del grupo/de la selección y que una persona no autorizada no entra ni envía avisos. Verificar si el enlace abre Safari antes de llegar a la app.
3. **Rendimiento:** medir desde el toque hasta la primera fila útil, con carga fría, al volver durante 30 s, y con red lenta. La lista anterior debe aparecer antes del refresco sin parpadear ni mezclar cuentas. Revisar badges, archivados, fotos, mensajes privados y lista tras desconexión/reconexión.
4. **Alertas:** activar en A y B, salir y volver de Ajustes; verificar que la app y servidor coinciden. Probar DM, mensaje de grupo, mención y aviso fijado con pantalla abierta, en segundo plano y bloqueada. Tocar alerta y verificar destino. Apagar en A y verificar que B sigue recibiendo. Comprobar resultados APNs sin exponer claves o tokens. Si se necesitan anuncios fuera de Community, confirmar el origen y el público antes de habilitar una ruta.
5. **Diseño y regresiones:** ES/EN/PT, claro/oscuro; contraste, VoiceOver para los controles principales, botones sin recortes, notas de voz, adjuntos, reacciones, grupos, búsqueda y las pantallas no relacionadas.
6. **Criterio final:** los dos iPhones deben oírse mutuamente y la prueba de avisos reales debe pasar, además de las pruebas automatizadas. No publicar en App Store sin autorización.

## Ampliación de Community

- Conversaciones con filtros Todos / No leídos / Favoritos / Grupos, búsqueda sin depender de acentos, y salida clara de búsqueda. Las preferencias de chats privados se guardan por cuenta y teléfono; no se promete sincronización entre dispositivos.
- La invitación expira en el servidor. Su QR se crea localmente, sin enviar el enlace ni el token a un proveedor de QR. Compartir conserva la hoja nativa de iOS. Revocar pide confirmación, e invalida enlace y QR.
- La eliminación confirmada de un grupo hace una sola operación y requiere una fila eliminada. El servidor conserva la autoridad y sus cascadas; el cliente ya no borra membresías antes de saber si la eliminación está autorizada. Guardar nombre o foto requiere confirmación de la fila para no mostrar falsos éxitos.
- Cerrar sesión intenta quitar solo el registro de avisos de ese dispositivo, no los demás. Si el servidor no responde o el teléfono aún no conoce su token, no se eliminan registros ajenos. Un rechazo ambiguo de APNs por un token no desactiva por sí solo el dispositivo.
- La revisión de Explore solo afecta grupos inequívocamente de QA. Conservar registros y mensajes; prohibido filtrar por coincidencias vagas de nombres. Probar como usuario normal y como administrador.
- Al probar invitaciones, comprobar además QR en un segundo teléfono, revocación, y que pasar a otro grupo no reutiliza el enlace anterior. En administración, cancelar revocación y expulsión no debe cambiar registros; un permiso del servidor rechazado no debe parecer exitoso.

## Mensajería y llamadas: segunda ronda

- Así se mide en los dos iPhones: comparar el último TestFlight y el nuevo candidato. En la misma red y con cuentas de prueba, medir 10 veces desde el toque hasta el primer chat visible y desde el toque en una conversación hasta el primer mensaje legible. Separar arranque frío de reabrir dentro de 30 segundos. Anotar p50/p95, y medir por separado envío confirmado y aparición en el otro iPhone. No registrar contenido en la medición.
- En laboratorio con 150 ms de red artificial, la lectura caliente en memoria no espera la red. Esta cifra mide la obtención de la lista, no el primer píxel, ni latencia real de Supabase o iOS.
- En grupos, al volver al chat se precargan hasta 100 mensajes durante 30 segundos. En privados se precargan los últimos 50. La memoria es por cuenta, no persiste en disco y no guarda enlaces firmados de adjuntos. Repetir con dos cuentas en un iPhone, quitando una membresía, y con mensajes nuevos durante la desconexión.
- El audio recibe primero sin pedir micrófono. Hablar requiere una acción explícita; silenciar detiene la pista, no solo su transmisión. Verificar el indicador de iOS tras entrar, activar, silenciar, minimizar, volver y salir. Probar una interrupción, negar permiso al micrófono sin perder la escucha y probar Bluetooth conectado/desconectado. Una prueba local de red no demuestra audio en el auricular: confirmar ambos sentidos hablando en los teléfonos.
- Probar subida y bajada de mano desde ambos equipos, quién puede moderar, conexión tras pérdida breve de Wi-Fi y cambio Wi-Fi/datos. Verificar que solo quien sale abandona la llamada. Esta versión no presenta un botón para finalizar una sesión para todos: no hay una operación del servidor que cierre la sesión de forma compatible con los clientes actuales. La sala 24H no debe cerrarse globalmente.

### Interface-language regression (internal beta)

1. With an existing synthetic account, verify the expected profile and a joined Community group. Join the 24H Prayer & Fire room, then minimize the call.
2. Open Profile → Language. Save English → Spanish → Portuguese → English. After each save, confirm the profile remains open, the same Community group can be opened with its existing permissions, the Library catalog loads, and the minimized room can be restored without rejoining. Do not change the Bible translation in this test.
3. With the isolated gateway unavailable, Community should report that it could not check the connection and offer a retry, not suggest requesting access. A failure in an optional Library section must not hide the Academy entry or the available articles.
4. The browser regression uses synthetic HTTP and WebSocket responses and checks joins/leaves. It does not verify native iPhone audio or physical device results. To run it, build with `VITE_SUPABASE_URL=https://fixture.invalid VITE_SUPABASE_PUBLISHABLE_KEY=local-fixture VITE_PF_ISOLATED_STAGE=1 npm run build`, serve the build locally with Vite preview, then run `node --test tests/ios-language-navigation-browser.mjs` with `playwright-core` installed (or `PLAYWRIGHT_MODULE` pointing to its entry) and a Chromium executable (`CHROMIUM_PATH`). Override the local preview address with `PF_TEST_URL` if needed.

### Cold notification taps (isolated source verification)

The app shell attaches the native listener before Community mounts. A native
tap is handled only for the currently signed-in, opted-in recipient with a
known installation, and each native notification ID is opened at most once
per launch. The target stays in memory, not in the URL. Community still checks
fresh group membership or the account's authorized direct-message history.
Opening from a native tap does not request permission or refresh registration.

The additively scoped sender must be rolled out **before** any production
client that consumes these taps; legacy payloads without a recipient cannot
safely open or acknowledge a conversation in the updated client. Older clients
can ignore the new field. This is a release dependency, not a deployment
authorization. No change is needed to the isolated TestFlight profile; APNs
stays disabled there. Live validation, if separately authorized, must verify
taps in background/terminated states on physical hardware with the scoped
sender and correctly provisioned app. Use only the synthetic APNs sender
and browser fixture for local verification.
