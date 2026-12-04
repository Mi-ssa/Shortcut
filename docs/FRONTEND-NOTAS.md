# Notas de estudio del frontend

Este documento describe cómo la interfaz refleja las reglas actuales del backend. La validación del navegador mejora la experiencia, pero el servidor sigue siendo la fuente de verdad.

## Reglas de validación

| Campo | Regla y archivo del backend | Motivo |
|---|---|---|
| Correo | Se recorta, debe tener formato de email y se convierte a minúsculas. `auth-service/src/schemas.js`; el correo es único en `auth-service/src/migrations/001_init.sql`. | Es el identificador de registro e inicio de sesión. Normalizarlo evita tratar variantes con espacios o mayúsculas como direcciones distintas. |
| Contraseña | Mínimo 8 caracteres; el backend no define máximo ni reglas de composición. `auth-service/src/schemas.js`. | Evita aceptar claves demasiado cortas. El backend guarda un hash bcrypt, pero el hash no sustituye una contraseña suficientemente larga. |
| URL larga | Obligatoria, recortada, máximo 2048 caracteres, debe ser una URL válida y usar `http:` o `https:`. `url-service/src/schemas.js`. | El servicio crea una redirección web y no acepta otros esquemas. El código fija el límite de longitud, pero no documenta una justificación más específica. |
| Campaña | Opcional. Si se envía, se recorta y debe tener entre 1 y 200 caracteres; no se exige un patrón de caracteres. `url-service/src/schemas.js`. | Permite agrupar enlaces para los informes de campañas. El límite es el que aplica el esquema; el backend no describe otro motivo para el máximo. |
| TTL | Opcional como `ttlSeconds`; debe ser un entero positivo y no superar 2 147 483 647 segundos. `url-service/src/schemas.js`. | Redis recibe la duración en segundos enteros. El máximo coincide con el límite entero configurado para esa entrada. |
| TTL free | Si se omite, usa `DEFAULT_TTL_SECONDS`; no se permite superar ese valor. `url-service/src/config.js` y `url-service/src/routes/links.js`. | Limita cuánto tiempo se conserva cada enlace free en Redis. El TTL de la entrada Redis expira junto con el enlace. |
| Periodo de estadísticas | Entero de 1 a 90 días; valor predeterminado 7. `analytics-service/src/stats.js`. | Limita el rango consultado y el número de días agregados en la respuesta. |
| Creación de enlaces | Contador Redis por usuario: valores predeterminados free 5 y premium 20 dentro de una ventana de 60 segundos. `url-service/src/config.js` y `url-service/src/rateLimit.js`. | Controla la frecuencia de creación. El script incrementa el contador y fija su expiración cuando se crea la clave; si se supera el límite responde 429 y `Retry-After`. |

El cliente valida email, contraseña, URL, campaña, TTL y días en los mismos rangos visibles en la interfaz. Recorta email, URL y campaña antes de enviarlos. El backend repite esas validaciones porque una petición puede enviarse sin usar la interfaz o modificarse en el navegador; nunca debe confiar en datos controlados por el cliente. Si hay una discrepancia, prevalece la respuesta del servidor y el frontend muestra su `message`.

## TTL y conversión de unidades

TTL significa *Time To Live*: cuánto tiempo seguirá funcionando el enlace. Al vencer, Redis deja de resolver el código y la redirección responde como enlace inexistente. La interfaz convierte el número elegido a segundos justo antes de enviar `ttlSeconds`:

| Unidad | Conversión a segundos |
|---|---:|
| Minuto | número × 60 |
| Hora | número × 3 600 |
| Día | número × 86 400 |
| Semana | número × 604 800 |
| Mes | número × 2 592 000 (30 días) |

Un TTL vacío usa el valor predeterminado free. En premium, un TTL vacío significa que no expira; el checkbox “Sin expiración” conserva explícitamente ese comportamiento. El servicio omite el TTL de Redis en ese caso.

### Valores configurables

El backend no expone al frontend sus variables privadas de entorno. Por eso el cliente usa los espejos públicos `VITE_DEFAULT_TTL_SECONDS`, `VITE_RATE_LIMIT_FREE`, `VITE_RATE_LIMIT_PREMIUM` y `VITE_RATE_LIMIT_WINDOW_SECONDS`, con valores locales documentados en `frontend/.env.example`: 2 592 000, 5, 20 y 60 respectivamente. Si se cambia la configuración del backend, estos valores deben sincronizarse y el frontend debe reconstruirse. La validación real y los límites efectivos siguen correspondiendo al backend.

## Planes

| Diferencia implementada | Free | Premium | Fuente |
|---|---|---|---|
| TTL predeterminado al omitirlo | `DEFAULT_TTL_SECONDS` (2 592 000 s por defecto) | Sin expiración | `url-service/src/config.js`, `url-service/src/routes/links.js` |
| Máximo de TTL | Igual a `DEFAULT_TTL_SECONDS` | El máximo general del esquema: 2 147 483 647 s, o sin expiración si se omite | `url-service/src/config.js`, `url-service/src/routes/links.js`, `url-service/src/schemas.js` |
| Creaciones por ventana | 5 por 60 s por defecto | 20 por 60 s por defecto | `url-service/src/config.js`, `url-service/src/rateLimit.js` |
| Persistencia del mapeo | El mapeo `url:{code}` expira con su TTL | Con TTL indicado, expira; sin TTL, Redis lo conserva sin expiración | `url-service/src/routes/links.js` |

Los valores de límites y TTL pueden cambiar mediante variables de entorno del servicio URL. Los números de la tabla son los valores predeterminados del código, no una lectura dinámica de la configuración desplegada.

El esquema de usuarios asigna `free` al crear la cuenta (`auth-service/src/migrations/001_init.sql`). El código revisado no implementa una ruta o mecanismo para cambiar el plan; la interfaz solo presenta el plan que devuelve el perfil.

## Fuentes tipográficas

Las fuentes se instalan localmente mediante `@fontsource`, sin CDN:

| Fuente | Uso | Licencia |
|---|---|---|
| Source Sans 3 | Interfaz | SIL Open Font License 1.1 |
| Source Serif 4 | Título de inicio de sesión | SIL Open Font License 1.1 |
| JetBrains Mono | Códigos cortos y URLs | SIL Open Font License 1.1 |

## Comprobaciones

| Prueba | Cómo se comprueba | Qué verifica |
|---|---|---|
| Resolución de fuentes | Confirmar cada import CSS en `frontend/node_modules/@fontsource/` y ejecutar `npm install`. | Que los tres paquetes estén instalados y que las rutas `latin-600.css`, `latin-400.css` y `latin-700.css` usadas por `frontend/src/main.jsx` existan. |
| Desarrollo y respuesta HTTP | Ejecutar `npm run dev` en `frontend` y solicitar `http://localhost:5173`; se obtuvo HTTP 200 y el HTML incluyó `#root`. | Que Vite resuelva los imports y sirva la página, no solo que el bundle de producción compile. |
| Build | Ejecutar `npm run build` en `frontend`; la compilación terminó correctamente. | Que Vite pueda construir los módulos y estilos de producción. |
| Formularios vacíos | En login y registro, dejar ambos campos vacíos; en creación, dejar URL vacía. | El botón queda deshabilitado mientras los campos requeridos sean inválidos. |
| Email y contraseña | En login, introducir `mal` y una contraseña de 3 caracteres y salir de cada campo. En registro, enviar un email con espacios y mayúsculas junto a una contraseña válida. | Los errores aparecen al perder foco; el mínimo es 8; email se normaliza y el registro e inicio de sesión funcionan. |
| URL y campaña | Probar `javascript:alert(1)`, una URL de más de 2048 caracteres y una campaña de más de 200 caracteres. | Se rechazan esquemas no HTTP(S) y se muestran los máximos reales del esquema. |
| Unidades TTL | Elegir 1 minuto, hora, día, semana y mes; comprobar la vista previa local en cada selección. | Cambia la fecha estimada según cada multiplicador; el mes equivale a 30 días. |
| TTL máximo free | En una cuenta free, introducir 31 días con el valor predeterminado local de 30 días. | Aparece “Máximo Free: 30 días” y el botón se deshabilita. |
| Periodo de estadísticas | Abrir `days=91` y probar las opciones 1 y 90 del selector. | El valor inválido vuelve a 7 por defecto y el selector ofrece exactamente 1–90 días. |
| Límite 429 | Con un usuario free de prueba, crear cinco enlaces y enviar un sexto dentro de la ventana predeterminada de 60 segundos. | Las primeras cinco peticiones se crean; la sexta obtiene HTTP 429 y el frontend muestra el mensaje y los segundos indicados por `Retry-After`. |
| Token vencido (401) | Enviar al gateway un JWT HS256 de prueba con fecha `exp` pasada. | El backend responde HTTP 401. |
| Manejo de 401 en la interfaz | Recargar el panel usando la sesión de prueba después de retirar ese usuario de prueba; el backend responde 401 por usuario inexistente. | La interfaz elimina el token, vuelve a login y muestra el mensaje del servidor. |
