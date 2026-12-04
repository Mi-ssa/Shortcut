# Acortador de URLs con analítica en tiempo real

## 1. Título y descripción

Esta API de microservicios responde a la necesidad de crear enlaces cortos para campañas y medir clics por fecha, país y dispositivo. Su objetivo es responder redirecciones con baja latencia y agregar las estadísticas en segundo plano, sin bloquear al visitante.

La escalabilidad se apoya en la consulta de solo lectura del mapeo Redis en la ruta crítica, la publicación asíncrona de eventos mediante Redis Streams, el consumo independiente por analytics-service y servicios desplegables en contenedores separados. La capacidad real depende de los recursos de despliegue; los resultados medidos están en [Pruebas de carga](#10-pruebas-de-carga-k6).

## 2. Stack tecnológico

Las versiones indicadas son las etiquetas de las imágenes y los rangos declarados en `package.json`; los rangos con `^` no fijan una versión de parche.

| Tecnología | Versión declarada | Uso |
|---|---|---|
| Node.js | `node:lts-alpine`; los servicios declaran `>=22` | Runtime de los cuatro servicios |
| Fastify | `^5.2.1` | API HTTP de los servicios |
| PostgreSQL | `16-alpine` | Persistencia relacional en las bases separadas `auth_db` y `urls_db` |
| Redis | `7-alpine`; cliente `ioredis ^5.6.1` | Mapeos, contadores, rate limiting y Redis Streams |
| Nginx | `nginx:alpine` | Gateway y único punto de entrada recomendado |
| RedisInsight | `redis/redisinsight:latest` | Inspección visual de Redis |
| `@fastify/jwt` | `^10.2.9` | Emisión y validación local de JWT |
| `bcryptjs` | `^3.0.2` | Hash y verificación de contraseñas |
| `pg` | `^8.13.3` | Conexiones a PostgreSQL |
| `zod` | `^4.6.7` | Validación de configuración y entradas |
| `dotenv` | `^16.4.7` | Carga de variables de entorno |
| `geoip-lite` | `^2.0.3` | Resolución local de país a partir de IP |
| `ua-parser-js` | `^2.0.3` | Clasificación del dispositivo desde User-Agent |
| k6 | Imagen `grafana/k6` (sin etiqueta fijada en los comandos) | Pruebas de carga y consistencia |

Se usa PostgreSQL en lugar de SQLite porque la persistencia pertenece a servicios separados, requiere acceso concurrente desde contenedores y transacciones durables. Dos bases aíslan los datos de autenticación y de enlaces; SQLite necesitaría compartir un archivo y no ofrece el mismo modelo operativo para estos servicios concurrentes.

## 3. Arquitectura

```mermaid
flowchart LR
    C[Cliente] -->|HTTP| G[Gateway Nginx :8080]
    G -->|/auth/*| A[auth-service :3001]
    G -->|/links/*| U[url-service :3002]
    G -->|/{code}| R[redirect-service :3003]
    G -->|/stats/* y /reports/*| N[analytics-service :3004]

    A -->|usuarios| PA[(PostgreSQL: auth_db)]
    U -->|enlaces| PU[(PostgreSQL: urls_db)]
    N -->|lecturas de enlaces, rol de solo lectura| PU

    U -->|SET url:{code}, INCR counter:links, rate limit| D[(Redis 7)]
    R -->|GET url:{code}| D
    R -.->|XADD asíncrono: clicks:stream| D
    D -->|XREADGROUP, consumer group analytics| N
    N -->|INCR/HINCRBY: clicks:{code}, campaign:*| D
    N -->|caché de metadatos| D
    N -->|lectura de contadores| D

    D --- K1[url:{code}]
    D --- K2[counter:links y ratelimit:{userId}]
    D --- K3[clicks:{code} y agregados]
    D --- K4[clicks:stream]
```

| Microservicio | Puerto local | Responsabilidad |
|---|---:|---|
| auth-service | 3001 | Registro, login, emisión JWT e identidad del usuario |
| url-service | 3002 | CRUD de enlaces, propiedad, generación de códigos, TTL y límite de creación |
| redirect-service | 3003 | Resolver códigos desde Redis, responder 302 y publicar eventos de clic |
| analytics-service | 3004 | Consumir el stream, agregar contadores y servir estadísticas e informes |
| Gateway Nginx | 8080 | Enrutar las rutas públicas, limitar solicitudes de `/auth` y normalizar la IP reenviada |

PostgreSQL, Redis, RedisInsight y los puertos de los servicios están ligados a `127.0.0.1` en Compose. Los puertos internos de los servicios son útiles para comprobarlos durante el desarrollo; para uso normal se recomienda acceder por el gateway.

## 4. Flujos principales

### a. Crear un enlace

```mermaid
sequenceDiagram
    actor Cliente
    participant Gateway as Gateway Nginx
    participant URL as url-service
    participant Redis
    participant DB as PostgreSQL urls_db

    Cliente->>Gateway: POST /links + Bearer JWT
    Gateway->>URL: Reenvía la solicitud
    URL->>URL: Valida JWT localmente y valida entrada
    URL->>Redis: INCR ratelimit:{userId} y fija EXPIRE inicial
    alt Se excede el límite
        URL-->>Cliente: 429 + Retry-After
    else Permitido
        URL->>Redis: INCR counter:links; codifica el valor en base62
        URL->>DB: BEGIN e INSERT del enlace
        URL->>Redis: SET url:{code} con TTL o sin expiración
        URL->>DB: COMMIT
        URL-->>Cliente: 201 con código, shortUrl y fecha de expiración
    end
```

El plan free usa `DEFAULT_TTL_SECONDS` cuando no se especifica TTL (30 días por defecto) y no permite superarlo. El plan premium puede indicar `ttlSeconds`; si lo omite, el enlace no expira. El límite de creación es configurable por plan y ventana.

### b. Redirección y conteo

```mermaid
sequenceDiagram
    actor Cliente
    participant Gateway as Gateway Nginx
    participant Redirect as redirect-service
    participant Redis
    participant Analytics as analytics-service
    participant DB as PostgreSQL urls_db

    Cliente->>Gateway: GET /{code}
    Gateway->>Redirect: Reenvía la ruta del código
    Redirect->>Redis: GET url:{code}
    alt Código no existe
        Redis-->>Redirect: nil
        Redirect-->>Cliente: 404
    else Código encontrado
        Redis-->>Redirect: URL larga
        Redirect-->>Cliente: 302 + Location
        par Publicación no bloqueante
            Redirect-)Redis: XADD clicks:stream (code, timestamp, country, device)
        and Consumo del evento
            Analytics->>Redis: XREADGROUP (grupo analytics)
            Analytics->>DB: Consulta metadatos de campaña con rol de solo lectura
            Analytics->>Redis: WATCH/MULTI, incrementa contadores y marca evento
            Analytics->>Redis: XACK
        end
    end
```

## 5. Trazabilidad de requerimientos RF1–RF10

| Requerimiento | Cómo se cumple | Servicio | Archivo(s) clave | Cómo comprobarlo |
|---|---|---|---|---|
| RF1. Registro e inicio de sesión con JWT | Persiste usuario y hash; login devuelve JWT con `sub` (id) y plan | auth-service | `auth-service/src/routes/auth.js`, `auth-service/src/migrations/001_init.sql` | `POST /auth/register`, `POST /auth/login`; consultar `GET /auth/me` con token |
| RF2. Crear URL corta única | `INCR counter:links` y codificación base62; código único en `links.code` | url-service | `url-service/src/routes/links.js`, `url-service/src/shortcode.js`, `url-service/src/migrations/001_init.sql` | `POST /links` con Bearer JWT; debe responder 201 |
| RF3. Guardar código → URL con TTL o persistencia | Guarda fila en PostgreSQL y valor `url:{code}` en Redis; TTL por plan | url-service | `url-service/src/routes/links.js`, `url-service/src/config.js` | `docker compose exec redis redis-cli GET url:<code>` y `TTL url:<code>` |
| RF4. Resolver públicamente `GET /{codigo}` | Lee Redis, responde 302 y no consulta PostgreSQL | redirect-service | `redirect-service/src/app.js` | `curl.exe --include http://localhost:8080/<code>` |
| RF5. Contar clics por enlace, día, país y dispositivo | Evento contiene código, timestamp, país y dispositivo; analytics agrega en Redis | redirect-service, analytics-service | `redirect-service/src/clickEvent.js`, `analytics-service/src/consumer.js`, `analytics-service/src/stats.js` | Generar redirecciones y consultar `GET /stats/<code>` |
| RF6. Solo dueño consulta estadísticas | JWT local más consulta de propiedad `code` y `user_id`; ajeno recibe 404 | analytics-service | `analytics-service/src/app.js`, `analytics-service/src/routes/stats.js` | Consultar `GET /stats/<code>` con token de otro usuario; debe dar 404 |
| RF7. Leer y agregar estadísticas en tiempo real | API lee contadores Redis; worker agrega eventos de Redis Streams | analytics-service | `analytics-service/src/stats.js`, `analytics-service/src/consumer.js`, `analytics-service/src/routes/stats.js` | `GET /stats/<code>` y `GET /reports/campaigns` |
| RF8. Eliminar o desactivar enlaces | Operaciones autenticadas; al desactivar/eliminar se quita `url:{code}` | url-service | `url-service/src/routes/links.js` | `PATCH /links/<code>` con `{"active":false}` o `DELETE /links/<code>` |
| RF9. Rate limiting por usuario en creación | Script Lua usa `INCR` y `EXPIRE` inicial de `ratelimit:{userId}` | url-service | `url-service/src/rateLimit.js`, `url-service/src/config.js` | Superar el límite de `POST /links`; respuesta 429 con `Retry-After` |
| RF10. Reportes agregados por campaña | Consumer agrega eventos por campaña y reportes consultan contadores y enlaces | analytics-service | `analytics-service/src/consumer.js`, `analytics-service/src/reports.js`, `analytics-service/src/routes/stats.js` | `GET /reports/campaigns` o `GET /reports/campaigns/<campaign>` |

## 6. Modelo de datos y claves Redis

### PostgreSQL

Las columnas siguientes corresponden a las migraciones existentes.

| Base / tabla | Campos |
|---|---|
| `auth_db.users` | `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`, `email TEXT UNIQUE NOT NULL`, `password_hash TEXT NOT NULL`, `plan TEXT NOT NULL DEFAULT 'free'` (restringido a `free` o `premium`), `created_at TIMESTAMPTZ NOT NULL DEFAULT now()` |
| `urls_db.links` | `id UUID PRIMARY KEY DEFAULT gen_random_uuid()`, `code TEXT UNIQUE NOT NULL`, `long_url TEXT NOT NULL`, `user_id UUID NOT NULL`, `campaign TEXT NULL`, `active BOOLEAN NOT NULL DEFAULT true`, `expires_at TIMESTAMPTZ NULL`, `created_at TIMESTAMPTZ NOT NULL DEFAULT now()` |

`urls_db.links.user_id` identifica al usuario propietario, pero no tiene una foreign key a `auth_db.users`: son bases distintas. Existe un índice por `links.user_id`.

### Redis

| Clave | Tipo / contenido | TTL | Quién escribe / quién lee |
|---|---|---|---|
| `url:{code}` | String: URL larga | El TTL del enlace; sin expiración si el plan y solicitud lo permiten | url-service escribe, actualiza o elimina; redirect-service lee |
| `counter:links` | String entero usado como contador atómico | Sin TTL | url-service incrementa para generar códigos |
| `ratelimit:{userId}` | String entero de solicitudes de creación | Ventana configurada; expiración establecida en la primera solicitud de la ventana | url-service incrementa y comprueba |
| `clicks:{code}` | String entero: clics totales | Sin TTL | analytics-service incrementa; stats y reports leen |
| `clicks:{code}:{fecha}` | String entero: clics del día UTC `YYYY-MM-DD` | Sin TTL | analytics-service incrementa; stats lee |
| `clicks:{code}:country` | Hash país → cantidad | Sin TTL | analytics-service incrementa; stats lee |
| `clicks:{code}:device` | Hash dispositivo → cantidad | Sin TTL | analytics-service incrementa; stats lee |
| `campaign:{userId}:{campaign}:total` | String entero: total de campaña | Sin TTL | analytics-service incrementa; reports lee |
| `campaign:{userId}:{campaign}:daily:{fecha}` | String entero: total diario de campaña | Sin TTL | analytics-service incrementa; reports lee |
| `campaign:{userId}:{campaign}:country` | Hash país → cantidad | Sin TTL | analytics-service incrementa; reports lee |
| `campaign:{userId}:{campaign}:device` | Hash dispositivo → cantidad | Sin TTL | analytics-service incrementa; reports lee |
| `clicks:stream` | Redis Stream con campos `code`, `ts`, `country`, `device` | No tiene TTL temporal; se recorta aproximadamente a `CLICK_STREAM_MAXLEN` (100 000 por defecto) | redirect-service publica; analytics-service consume en el grupo `analytics` |
| `analytics:processed:{id}` | String `"1"` para idempotencia por ID del evento | 7 días | analytics-service escribe y consulta durante el procesamiento |
| `link:meta:{code}` | String JSON con `userId` y `campaign`, o JSON `null` | `LINK_META_TTL_SECONDS` (300 s por defecto) | analytics-service escribe al consultar PostgreSQL y lee como caché |

Las claves y sus expiraciones se implementan en `url-service/src/routes/links.js`, `url-service/src/rateLimit.js`, `url-service/src/shortcode.js`, `redirect-service/src/clickEvent.js`, `analytics-service/src/consumer.js` y `analytics-service/src/stats.js`.

## 7. API expuesta por el gateway

Todas las rutas se sirven desde `http://localhost:8080`. Excepto redirección y salud, requieren `Authorization: Bearer <JWT>` donde se indica.

| Método | Ruta | Auth | Descripción y respuestas principales |
|---|---|---|---|
| GET | `/health` | No | Salud estática del gateway: 200 |
| POST | `/auth/register` | No | Registro: 201; 400 validación; 409 correo duplicado |
| POST | `/auth/login` | No | Login: 200 con `token`; 401 con mensaje genérico |
| GET | `/auth/me` | Sí | Perfil autenticado: 200; 401 token inválido/ausente |
| POST | `/links` | Sí | Crea enlace: 201; 400 entrada/TTL; 429 rate limit |
| GET | `/links` | Sí | Lista enlaces del dueño con `limit` y `offset`: 200 |
| GET | `/links/:code` | Sí | Detalle del dueño: 200; 404 inexistente o ajeno |
| PATCH | `/links/:code` | Sí | Cambia `active`: 200; 404 ajeno/inexistente; 409 al reactivar expirado |
| DELETE | `/links/:code` | Sí | Elimina enlace: 204; 404 ajeno/inexistente |
| GET | `/:code` | No | Redirección: 302 con `Location`; 404 inválido/inexistente; 503 Redis no disponible |
| GET | `/stats/:code` | Sí | Contadores de enlace; `days` opcional (1–90, predeterminado 7): 200; 404 ajeno/inexistente |
| GET | `/reports/campaigns` | Sí | Resumen de campañas del usuario: 200 |
| GET | `/reports/campaigns/:campaign` | Sí | Detalle de campaña y enlaces principales; `days` opcional: 200 o 404 |

Las rutas para códigos cortos solo aceptan de 6 a 16 caracteres alfanuméricos. Nginx solo reenvía al servicio de redirección rutas que cumplan ese patrón.

## 8. Decisiones de diseño y seguridad

- **JWT compartido:** auth-service firma con `JWT_SECRET`; url-service y analytics-service validan localmente con el mismo secreto, sin llamada de red a auth-service. El token incluye `sub` (UUID del usuario) y, para el servicio URL, el plan. La expiración declarada por defecto es `1h`.
- **Contraseñas:** bcryptjs genera/verifica el hash (10 rondas); no se guarda la contraseña en texto plano.
- **Privacidad de recursos:** enlaces y estadísticas ajenos responden 404, en vez de revelar su existencia con 403. El login usa el mismo mensaje para usuario inexistente y contraseña incorrecta.
- **Códigos:** `INCR counter:links` genera un contador atómico que se codifica en base62. La columna `links.code` también es única.
- **Ruta rápida de redirección:** redirect-service solo lee el mapeo Redis; no se conecta a PostgreSQL. Responde 302 y agenda el XADD con `setImmediate`, registrando fallos de publicación sin retrasar la respuesta.
- **Idempotencia:** analytics-service usa `WATCH/MULTI` para incrementar contadores y guardar la marca `analytics:processed:{id}` en la misma transacción; luego confirma el evento con `XACK`.
- **Lectura de analítica:** `analytics_reader` tiene permisos de solo lectura en `urls_db`; el pool también establece transacciones de solo lectura.
- **IP de cliente:** Nginx reemplaza `X-Forwarded-For` con `$remote_addr`; evita confiar en un valor enviado por el cliente para GeoIP. Compose habilita `TRUST_PROXY` solo en redirect-service detrás de este gateway.
- **Límites en dos capas:** Nginx limita `/auth` a 10 solicitudes/s con ráfaga 20 por IP; url-service limita creación con contadores Redis por usuario/plan (por defecto, free: 5 y premium: 20 por ventana de 60 s).
- **Separación de bases de datos:** `links.user_id` no tiene clave foránea a `auth_db.users` porque cada microservicio usa su propia base de datos (`auth_db` y `urls_db`); la propiedad se valida en las consultas de la API.
- **Exposición de red:** Compose publica puertos en `127.0.0.1`, no en todas las interfaces. Los servicios Node usan el usuario `node` (`USER node`).
- **Secretos:** `.env` no se debe compartir ni versionar. Sustituye el secreto y contraseñas de ejemplo antes de ejecutar fuera de un entorno local.

## 9. Cómo ejecutar

### Requisitos y arranque

Se requiere Docker Desktop con Docker Compose y PowerShell. Desde la raíz, si todavía no existe `.env`:

```powershell
Copy-Item .env.example .env
```

Edita `.env`: establece un `JWT_SECRET` aleatorio de al menos 32 caracteres y cambia las contraseñas de PostgreSQL, incluyendo las URLs de conexión que contienen credenciales. No pegues el contenido de `.env` en tickets, capturas o repositorios.

Levanta toda la aplicación y sus dependencias:

```powershell
docker compose up -d --build
docker compose ps
```

El primer arranque tarda aproximadamente 45 segundos porque Compose espera a que PostgreSQL termine de crear `auth_db`, `urls_db` y el rol `analytics_reader`. El healthcheck de PostgreSQL comprueba por TCP ambas bases y el rol. RedisInsight también tiene healthcheck. Compose espera los healthchecks de PostgreSQL y Redis antes de iniciar los servicios que los necesitan, y espera a los cuatro servicios antes del gateway. Comprobaciones de salud:

```powershell
Invoke-RestMethod http://localhost:8080/health
Invoke-RestMethod http://localhost:3001/health
Invoke-RestMethod http://localhost:3002/health
Invoke-RestMethod http://localhost:3003/health
Invoke-RestMethod http://localhost:3004/health
```

El endpoint del gateway es estático; verifica también los healthchecks de cada servicio.

Verifica las dos bases y Redis:

```powershell
docker compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d postgres -c "SELECT datname FROM pg_database WHERE datname IN (''auth_db'', ''urls_db'') ORDER BY datname;"'
docker compose exec redis redis-cli ping
```

La primera consulta debe listar `auth_db` y `urls_db`; Redis debe responder `PONG`. Las migraciones de auth-service y url-service se ejecutan al iniciar. Los scripts de `postgres/init` se ejecutan solo al crear el volumen por primera vez; para un volumen previo, sigue las instrucciones de `load-tests/README.md` o recrea explícitamente el entorno si puedes perder sus datos.

Si el volumen ya existía y el rol de analítica todavía no se había creado, aplica el script de inicialización montado en PostgreSQL:

```powershell
docker compose exec postgres sh /docker-entrypoint-initdb.d/02-analytics-readonly.sh
```

RedisInsight queda disponible en `http://localhost:5540`; configura la conexión a Redis con host `redis` dentro de Docker, o `localhost` desde el host.

### Prueba de extremo a extremo por el gateway

Este ejemplo registra un usuario nuevo, crea un enlace de campaña, comprueba el 302 y consulta las estadísticas. No sigue automáticamente la redirección:

```powershell
$base = "http://localhost:8080"
$suffix = [guid]::NewGuid().ToString("N")
$email = "demo-$suffix@example.com"
$password = "DemoPassword123!"
$body = @{ email = $email; password = $password } | ConvertTo-Json

Invoke-RestMethod -Method Post -Uri "$base/auth/register" `
  -ContentType "application/json" -Body $body
$login = Invoke-RestMethod -Method Post -Uri "$base/auth/login" `
  -ContentType "application/json" -Body $body
$headers = @{ Authorization = "Bearer $($login.token)" }

$linkBody = @{ url = "https://example.com/campaign"; campaign = "demo" } | ConvertTo-Json
$link = Invoke-RestMethod -Method Post -Uri "$base/links" `
  -Headers $headers -ContentType "application/json" -Body $linkBody
$link

# Responde 302 y muestra la cabecera Location, sin seguirla.
curl.exe --include "$base/$($link.code)"

# Espera el consumo asíncrono y consulta estadísticas e informe de campaña.
Start-Sleep -Seconds 2
Invoke-RestMethod -Uri "$base/stats/$($link.code)" -Headers $headers
Invoke-RestMethod -Uri "$base/reports/campaigns/demo" -Headers $headers

# Desactivar quita el mapeo Redis; luego se puede borrar el registro.
Invoke-RestMethod -Method Patch -Uri "$base/links/$($link.code)" `
  -Headers $headers -ContentType "application/json" `
  -Body (@{ active = $false } | ConvertTo-Json)
Invoke-RestMethod -Method Delete -Uri "$base/links/$($link.code)" -Headers $headers
```

Para comprobar directamente cada servicio, Compose permite levantarlo con sus dependencias:

```powershell
docker compose up -d --build auth-service
docker compose up -d --build url-service
docker compose up -d --build redirect-service
docker compose up -d --build analytics-service
docker compose logs -f auth-service url-service redirect-service analytics-service
```

Para detener contenedores sin borrar datos: `docker compose down`. Para reiniciar el entorno desde cero:

```powershell
docker compose down -v
```

**Advertencia:** `down -v` elimina los volúmenes de PostgreSQL, Redis y RedisInsight, incluyendo datos, enlaces y estadísticas; es una operación destructiva.

## 10. Pruebas de carga (k6)

Las instrucciones completas, requisitos de red, variables y comandos están en [load-tests/README.md](./load-tests/README.md). En resumen: levanta el gateway, determina la red de Compose y ejecuta los scripts en la imagen `grafana/k6` conectada a esa red. Los escenarios cubren rate limit de auth, creación, redirecciones y consistencia de analítica.

Resultados registrados en este equipo:

| Escenario | Resultado |
|---|---|
| `auth-ratelimit` | 70 respuestas 401 y 431 respuestas 429; servicio disponible tras la ráfaga |
| `create-links` | 5 respuestas 201 y 5 respuestas 429 con Retry-After |
| `analytics-check` (500 clics) | 500 clics exactos (500 enviados, 500 contados), 3 checks al 100%, 0% de fallos, p95 = 5.89 ms |
| `redirect`, `MAX_RATE=100` | p95 = 2.6 ms, p99 = 5.5 ms, 0% de fallos, 0 iteraciones descartadas, 2549 redirecciones correctas; cumple todos los umbrales |
| `redirect`, `MAX_RATE=500` | p95 = 36.65 ms, p99 = 1.36 s (umbral p99 no cumplido; pico aislado), 0% de fallos, 0 iteraciones descartadas |
| `redirect`, `MAX_RATE=1000` | p95 = 14.39 ms, p99 = 38 ms, 0% de fallos, 0 descartadas, 41 092 redirecciones correctas; cumple todos los umbrales |
| `redirect`, `MAX_RATE=2000` | p95 = 301 ms, p99 = 7.24 s, 1.30% de fallos, 8008 iteraciones descartadas; el sistema se satura |

La capacidad sostenida medida en este equipo es de aproximadamente **1000 req/s**. El p99 de 1.36 s en la corrida de 500 req/s fue una anomalía puntual que no se reprodujo en la corrida de 1000 req/s.

La medición no representa un entorno de producción: el generador k6, gateway, servicios, Redis y PostgreSQL compartieron una sola máquina, con Docker limitado a unos 2.7 GB de RAM. Los umbrales y la capacidad dependen del hardware, la configuración de Docker/WSL y la carga concurrente.

## Frontend

Para iniciar la interfaz en desarrollo:

```powershell
cd frontend
npm install
npm run dev
```

Abre http://localhost:5173. La aplicación incluye registro e inicio de sesión, gestión de enlaces, estadísticas por enlace y reportes por campaña. La URL del gateway se configura con `VITE_GATEWAY_URL`; consulta `frontend/.env.example` para el valor local.

El JWT se guarda en `sessionStorage` y se elimina al cerrar sesión o cuando una ruta protegida devuelve 401. Al cerrar la pestaña, la sesión también termina. Este almacenamiento reduce la persistencia frente a `localStorage`, pero no protege contra ataques XSS; evita ejecutar código no confiable en el origen de la aplicación.

## 11. Limitaciones y trabajo futuro

- Los JWT duran una hora y no hay refresh tokens.
- El secreto JWT es simétrico y compartido; una alternativa para despliegues con mayor separación de confianza es firmar con clave privada y validar con clave pública.
- En localhost, GeoIP suele devolver país `XX`; se necesita una IP pública observada correctamente a través del gateway para obtener país.
- Los contadores de clics y campañas no expiran. Las marcas de idempotencia sí expiran a los siete días; el stream se recorta aproximadamente a su longitud máxima configurada.
- Para escalar redirecciones, ejecutar varias réplicas de redirect-service detrás de Nginx y ajustar conexiones/recursos; para Redis, evaluar cluster o réplicas de lectura según el patrón de escrituras. Revisar la retención del stream y los consumidores antes de aumentar carga.

## 12. Estructura del repositorio

```text
.
├── .github/                       # Instrucciones del repositorio para Copilot
├── auth-service/                  # Registro, login y JWT
│   ├── src/                       # API y acceso a auth_db
│   │   ├── migrations/            # Esquema de usuarios
│   │   └── routes/                # Rutas de autenticación
│   ├── Dockerfile                 # Imagen del servicio
│   └── package.json               # Dependencias y comandos
├── analytics-service/             # Consumidor de eventos, estadísticas y reportes
│   ├── src/                       # Worker, rutas, agregaciones y acceso a datos
│   │   └── routes/                # Endpoints de estadísticas y reportes
│   ├── Dockerfile                 # Imagen del servicio
│   └── package.json               # Dependencias y comandos
├── frontend/                      # Interfaz React + Vite
├── gateway/                       # Configuración de Nginx
│   └── nginx.conf                # Enrutamiento y rate limit de auth
├── load-tests/                    # Escenarios k6 e instrucciones
│   └── lib/                       # Helpers compartidos por escenarios
├── postgres/
│   └── init/                      # Creación de bases y rol de analítica
├── redirect-service/              # Resolución de códigos y publicación de clics
│   ├── src/                       # API rápida, Redis y eventos
│   ├── Dockerfile                 # Imagen del servicio
│   └── package.json               # Dependencias y comandos
├── url-service/                   # Gestión de enlaces y rate limit
│   ├── src/                       # Rutas, Redis y generación de códigos
│   │   ├── migrations/            # Esquema de enlaces
│   │   └── routes/                # CRUD de enlaces
│   ├── Dockerfile                 # Imagen del servicio
│   └── package.json               # Dependencias y comandos
├── .env.example                   # Plantilla de configuración local
├── .gitignore                     # Exclusiones de Git
├── docker-compose.yml             # Servicios, redes, puertos y volúmenes
└── README.md                      # Documentación de entrega
```

### Observaciones sobre diferencias entre el diseño y el código

- `CLICK_STREAM_KEY` permite cambiar el stream del productor, pero el consumidor de analytics usa el nombre fijo `clicks:stream`. Si se modifica esa variable, productor y consumidor dejarían de coincidir.
- `GET /health` del gateway responde directamente desde Nginx y no verifica los servicios dependientes; sus healthchecks se consultan por separado y Compose los usa para ordenar el arranque.
- Aunque el gateway es el punto de entrada recomendado, Compose también publica cada puerto de servicio en `127.0.0.1` para pruebas locales.
- Los servicios Node usan el usuario `node` (`USER node`). Compose no fija explícitamente un usuario para los contenedores de infraestructura.
- Las tablas de enlaces no tienen una relación de clave foránea con los usuarios porque están en bases distintas; la propiedad se valida en las consultas de la API.
