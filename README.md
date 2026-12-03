# Acortador de URLs con analítica

Proyecto académico de una API de acortamiento de URLs basada en microservicios.

## Fase 1: infraestructura base

PostgreSQL 16 contiene las bases `auth_db` y `urls_db`; Redis 7 usa persistencia.
RedisInsight está disponible para inspeccionar Redis.

## Fase 2: auth-service

El servicio registra usuarios, inicia sesión y emite JWT. La migración de
`auth_db` se aplica automáticamente antes de iniciar el servidor.

### Requisitos y configuración

- Docker Desktop con Docker Compose
- Copia `.env.example` a `.env` solo si aún no existe y revisa sus valores.
- `AUTH_DB_URL` debe apuntar a `auth_db` usando el host `postgres` dentro de
  Docker. Si cambias la contraseña de PostgreSQL, actualiza también la URL.
- No uses credenciales de desarrollo ni el `JWT_SECRET` de ejemplo en
  producción.

### Levantar la infraestructura y el servicio

Desde la raíz del proyecto (PowerShell):

```powershell
docker compose up -d --build auth-service
docker compose ps
```

Compose inicia PostgreSQL primero y espera a que su healthcheck pase. El
auth-service queda publicado solo en `127.0.0.1`, en el puerto indicado por
`AUTH_PORT` (3001 por defecto).

### Comprobar el healthcheck

```powershell
Invoke-RestMethod http://localhost:3001/health
```

Debe responder `{ "status": "ok" }`. La respuesta comprueba además la conexión
a PostgreSQL.

### Probar registro, login y JWT

```powershell
$baseUrl = "http://localhost:3001"
$body = @{ email = "demo@example.com"; password = "Password123!" } | ConvertTo-Json

# Registro: 201 y datos públicos del usuario
$user = Invoke-RestMethod -Method Post -Uri "$baseUrl/auth/register" `
  -ContentType "application/json" -Body $body
$user

# Registro duplicado: 409
try {
  Invoke-RestMethod -Method Post -Uri "$baseUrl/auth/register" `
    -ContentType "application/json" -Body $body
} catch {
  [int]$_.Exception.Response.StatusCode
}

# Login correcto: devuelve un token
$login = Invoke-RestMethod -Method Post -Uri "$baseUrl/auth/login" `
  -ContentType "application/json" -Body $body
$login.token

# Login incorrecto: 401 con mensaje genérico
$badLoginBody = @{ email = "demo@example.com"; password = "incorrecta" } | ConvertTo-Json
try {
  Invoke-RestMethod -Method Post -Uri "$baseUrl/auth/login" `
    -ContentType "application/json" -Body $badLoginBody
} catch {
  [int]$_.Exception.Response.StatusCode
}

# GET /auth/me sin token: 401
try {
  Invoke-RestMethod -Uri "$baseUrl/auth/me"
} catch {
  [int]$_.Exception.Response.StatusCode
}

# GET /auth/me con token: devuelve id, email y plan
$headers = @{ Authorization = "Bearer $($login.token)" }
Invoke-RestMethod -Uri "$baseUrl/auth/me" -Headers $headers
```

## Fase 3: url-service

El url-service crea y administra enlaces usando PostgreSQL (`urls_db`) y Redis.
Los enlaces del plan free expiran según `DEFAULT_TTL_SECONDS` (30 días por
defecto); el plan premium no expira si no se envía `ttlSeconds`. El límite free
por defecto es de cinco creaciones por minuto. Los valores se configuran en
`.env`.

### Levantar url-service

Desde la raíz del proyecto:

```powershell
docker compose up -d --build url-service
docker compose ps
Invoke-RestMethod http://localhost:3002/health
```

Compose espera a que PostgreSQL y Redis estén saludables. El servicio se
publica solo en `127.0.0.1:3002`; la migración de `urls_db` se ejecuta al
arrancar.

### Probar propiedad, administración y rate limit

Este ejemplo crea dos usuarios de prueba vía auth-service. Usa un propietario
nuevo para que el límite inicial de cinco enlaces no esté consumido:

```powershell
$authUrl = "http://localhost:3001"
$urlBase = "http://localhost:3002"
$suffix = [guid]::NewGuid().ToString("N")
$ownerEmail = "owner-$suffix@example.com"
$otherEmail = "other-$suffix@example.com"
$password = "Password123!"

foreach ($email in @($ownerEmail, $otherEmail)) {
  $body = @{ email = $email; password = $password } | ConvertTo-Json
  Invoke-RestMethod -Method Post -Uri "$authUrl/auth/register" `
    -ContentType "application/json" -Body $body | Out-Null
}

$ownerLogin = Invoke-RestMethod -Method Post -Uri "$authUrl/auth/login" `
  -ContentType "application/json" `
  -Body (@{ email = $ownerEmail; password = $password } | ConvertTo-Json)
$otherLogin = Invoke-RestMethod -Method Post -Uri "$authUrl/auth/login" `
  -ContentType "application/json" `
  -Body (@{ email = $otherEmail; password = $password } | ConvertTo-Json)
$ownerHeaders = @{ Authorization = "Bearer $($ownerLogin.token)" }
$otherHeaders = @{ Authorization = "Bearer $($otherLogin.token)" }

# Crear con token; devuelve code, shortUrl, longUrl y expiresAt
$createBody = @{ url = "https://example.com/campaign"; campaign = "demo" } | ConvertTo-Json
$link = Invoke-RestMethod -Method Post -Uri "$urlBase/links" `
  -Headers $ownerHeaders -ContentType "application/json" -Body $createBody
$link

# Crear sin token: espera 401
try {
  Invoke-RestMethod -Method Post -Uri "$urlBase/links" `
    -ContentType "application/json" -Body $createBody
} catch {
  [int]$_.Exception.Response.StatusCode
}

# Listar y consultar detalle como dueño
Invoke-RestMethod -Uri "$urlBase/links?limit=20&offset=0" -Headers $ownerHeaders
Invoke-RestMethod -Uri "$urlBase/links/$($link.code)" -Headers $ownerHeaders

# Consultar el enlace con otro usuario: espera 404
try {
  Invoke-RestMethod -Uri "$urlBase/links/$($link.code)" -Headers $otherHeaders
} catch {
  [int]$_.Exception.Response.StatusCode
}

# Desactivar y reactivar
Invoke-RestMethod -Method Patch -Uri "$urlBase/links/$($link.code)" `
  -Headers $ownerHeaders -ContentType "application/json" `
  -Body (@{ active = $false } | ConvertTo-Json)
Invoke-RestMethod -Method Patch -Uri "$urlBase/links/$($link.code)" `
  -Headers $ownerHeaders -ContentType "application/json" `
  -Body (@{ active = $true } | ConvertTo-Json)

# Verificar que Redis contiene el destino y un TTL positivo
docker compose exec redis redis-cli GET "url:$($link.code)"
docker compose exec redis redis-cli TTL "url:$($link.code)"

# Eliminar el enlace: espera 204; la clave Redis queda borrada
Invoke-RestMethod -Method Delete -Uri "$urlBase/links/$($link.code)" `
  -Headers $ownerHeaders
docker compose exec redis redis-cli GET "url:$($link.code)"

# El primer enlace ya consumió 1 de 5. Crear 4 más debe pasar; el siguiente da 429.
for ($i = 0; $i -lt 4; $i++) {
  $body = @{ url = "https://example.com/rate-test/$i" } | ConvertTo-Json
  Invoke-RestMethod -Method Post -Uri "$urlBase/links" `
    -Headers $ownerHeaders -ContentType "application/json" -Body $body | Out-Null
}
$lastBody = @{ url = "https://example.com/rate-test/blocked" } | ConvertTo-Json
try {
  Invoke-RestMethod -Method Post -Uri "$urlBase/links" `
    -Headers $ownerHeaders -ContentType "application/json" -Body $lastBody
} catch {
  [int]$_.Exception.Response.StatusCode
  $_.Exception.Response.Headers["Retry-After"]
}
```

## Fase 4: redirect-service

El redirect-service sirve las redirecciones públicas leyendo únicamente Redis.
Tras una respuesta 302 publica el evento de clic sin esperar la escritura en el
stream `clicks:stream`. El evento incluye código, timestamp, país y dispositivo;
no almacena la IP. `TRUST_PROXY` queda desactivado por defecto y solo debe
activarse detrás de un proxy confiable.

### Levantar y comprobar

```powershell
docker compose up -d --build redirect-service
docker compose ps
Invoke-RestMethod http://localhost:3003/health
```

### Probar redirección, errores y stream

Usa un usuario nuevo si necesitas crear otro enlace (límite free: cinco por
minuto). Estas instrucciones suponen que `url-service` y `auth-service` ya
están levantados:

```powershell
$authUrl = "http://localhost:3001"
$urlBase = "http://localhost:3002"
$redirectBase = "http://localhost:3003"
$email = "redirect-$([guid]::NewGuid().ToString('N'))@example.com"
$password = "Password123!"
$authBody = @{ email = $email; password = $password } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$authUrl/auth/register" `
  -ContentType "application/json" -Body $authBody | Out-Null
$login = Invoke-RestMethod -Method Post -Uri "$authUrl/auth/login" `
  -ContentType "application/json" -Body $authBody
$headers = @{ Authorization = "Bearer $($login.token)" }
$linkBody = @{ url = "https://example.com/redirect-test" } | ConvertTo-Json
$link = Invoke-RestMethod -Method Post -Uri "$urlBase/links" `
  -Headers $headers -ContentType "application/json" -Body $linkBody

# No seguir redirecciones: espera HTTP/1.1 302 y Location correcto.
curl.exe --include "$redirectBase/$($link.code)"

# Código base62 válido pero inexistente: 404.
curl.exe --include "$redirectBase/zzzzzz"

# Formato inválido: 404 sin consultar Redis.
curl.exe --include "$redirectBase/not-valid!"

# Espera un momento para que se escriba el evento de forma asíncrona.
Start-Sleep -Milliseconds 200
docker compose exec redis redis-cli XLEN clicks:stream
docker compose exec redis redis-cli XRANGE clicks:stream - + COUNT 5

# Desactivar quita la clave Redis y la redirección pasa a 404 inmediatamente.
Invoke-RestMethod -Method Patch -Uri "$urlBase/links/$($link.code)" `
  -Headers $headers -ContentType "application/json" `
  -Body (@{ active = $false } | ConvertTo-Json)
curl.exe --include "$redirectBase/$($link.code)"
```

Para comprobar la latencia local de 200 redirecciones sin seguir los 302:
reactiva el enlace después de la prueba de desactivación anterior:

```powershell
Invoke-RestMethod -Method Patch -Uri "$urlBase/links/$($link.code)" `
  -Headers $headers -ContentType "application/json" `
  -Body (@{ active = $true } | ConvertTo-Json) | Out-Null
$code = $link.code
$handler = [System.Net.Http.HttpClientHandler]::new()
$handler.AllowAutoRedirect = $false
$client = [System.Net.Http.HttpClient]::new($handler)
$watch = [System.Diagnostics.Stopwatch]::StartNew()
1..200 | ForEach-Object {
  $response = $client.GetAsync("$redirectBase/$code").GetAwaiter().GetResult()
  $response.Dispose()
}
$watch.Stop()
$client.Dispose()
"200 solicitudes: $([math]::Round($watch.Elapsed.TotalMilliseconds, 2)) ms total; " +
"$([math]::Round($watch.Elapsed.TotalMilliseconds / 200, 2)) ms promedio"
```

## Fase 5: analytics-service

El analytics-service consume `clicks:stream` con el grupo `analytics`, agrega
contadores en Redis y expone estadísticas/reportes autenticados. Para iniciar:

```powershell
docker compose up -d --build analytics-service
docker compose ps
Invoke-RestMethod http://localhost:3004/health
```

El servicio usa el usuario PostgreSQL de solo lectura `analytics_reader`.
`postgres/init/02-analytics-readonly.sh` lo crea en una instalación nueva y
concede `SELECT` sobre las tablas existentes y futuras de `urls_db`. Los scripts
de inicialización de PostgreSQL solo se ejecutan al crear el volumen por primera
vez. Si ya tenías el volumen de las fases anteriores, aplica el mismo script
una vez. Recrear el contenedor actualiza el montaje del script y su variable de
entorno; conserva el volumen de datos:

```powershell
docker compose up -d --force-recreate postgres
do {
  Start-Sleep -Seconds 1
  docker compose exec -T postgres pg_isready -U url_admin -d urls_db | Out-Null
} until ($LASTEXITCODE -eq 0)
docker compose exec postgres sh /docker-entrypoint-initdb.d/02-analytics-readonly.sh
docker compose restart analytics-service
```

`ANALYTICS_DB_URL` debe usar la contraseña de `ANALYTICS_DB_PASSWORD`; ambos
valores están en `.env`. El pool también inicia transacciones en modo de solo
lectura.

### Probar clics, propiedad y reportes

Se asume que auth-service, url-service y redirect-service ya están levantados.
Los comandos generan usuarios únicos para que la prueba se pueda repetir:

```powershell
$authUrl = "http://localhost:3001"
$urlBase = "http://localhost:3002"
$redirectBase = "http://localhost:3003"
$analyticsBase = "http://localhost:3004"
$suffix = [guid]::NewGuid().ToString("N")
$password = "Password123!"
$ownerEmail = "analytics-owner-$suffix@example.com"
$otherEmail = "analytics-other-$suffix@example.com"

foreach ($email in @($ownerEmail, $otherEmail)) {
  $body = @{ email = $email; password = $password } | ConvertTo-Json -Compress
  curl.exe -sS -X POST "$authUrl/auth/register" `
    -H "Content-Type: application/json" --data-raw $body | Out-Null
}

$ownerBody = @{ email = $ownerEmail; password = $password } | ConvertTo-Json -Compress
$otherBody = @{ email = $otherEmail; password = $password } | ConvertTo-Json -Compress
$ownerLogin = curl.exe -sS -X POST "$authUrl/auth/login" `
  -H "Content-Type: application/json" --data-raw $ownerBody | ConvertFrom-Json
$otherLogin = curl.exe -sS -X POST "$authUrl/auth/login" `
  -H "Content-Type: application/json" --data-raw $otherBody | ConvertFrom-Json
$ownerHeaders = @("-H", "Authorization: Bearer $($ownerLogin.token)")
$otherHeaders = @("-H", "Authorization: Bearer $($otherLogin.token)")

# Crear el enlace con campaña demo y guardar su código.
$linkBody = @{ url = "https://example.com/analytics-one"; campaign = "demo" } |
  ConvertTo-Json -Compress
$link = curl.exe -sS -X POST "$urlBase/links" @ownerHeaders `
  -H "Content-Type: application/json" --data-raw $linkBody | ConvertFrom-Json
$link

# Generar diez redirecciones HTTP 302 sin seguirlas.
1..10 | ForEach-Object {
  curl.exe -sS -o NUL -w "%{http_code}`n" `
    -H "User-Agent: analytics-test" "$redirectBase/$($link.code)"
}
Start-Sleep -Seconds 2

# El total debe ser 10; byDay incluye hoy en UTC. En local se espera XX/unknown.
$stats = curl.exe -sS "$analyticsBase/stats/$($link.code)" @ownerHeaders |
  ConvertFrom-Json
$stats | ConvertTo-Json -Depth 5
(Get-Date).ToUniversalTime().ToString("yyyy-MM-dd")

# Otro usuario obtiene 404 y una llamada sin token obtiene 401.
curl.exe -sS -o NUL -w "HTTP %{http_code}`n" `
  "$analyticsBase/stats/$($link.code)" @otherHeaders
curl.exe -sS -o NUL -w "HTTP %{http_code}`n" `
  "$analyticsBase/stats/$($link.code)"

# Segundo enlace de la misma campaña y cinco clics adicionales.
$secondBody = @{ url = "https://example.com/analytics-two"; campaign = "demo" } |
  ConvertTo-Json -Compress
$secondLink = curl.exe -sS -X POST "$urlBase/links" @ownerHeaders `
  -H "Content-Type: application/json" --data-raw $secondBody | ConvertFrom-Json
1..5 | ForEach-Object {
  curl.exe -sS -o NUL -w "%{http_code}`n" `
    -H "User-Agent: analytics-test" "$redirectBase/$($secondLink.code)"
}
Start-Sleep -Seconds 2

# La campaña debe sumar 15 clics y listar dos enlaces; el topLinks los ordena.
curl.exe -sS "$analyticsBase/reports/campaigns" @ownerHeaders |
  ConvertFrom-Json | ConvertTo-Json -Depth 5
curl.exe -sS "$analyticsBase/reports/campaigns/demo" @ownerHeaders |
  ConvertFrom-Json | ConvertTo-Json -Depth 5

# Reiniciar no debe alterar los 15 ya contabilizados ni perder clics nuevos.
$beforeRestart = curl.exe -sS "$analyticsBase/reports/campaigns/demo" @ownerHeaders |
  ConvertFrom-Json
docker compose restart analytics-service
do {
  Start-Sleep -Seconds 1
  try {
    $health = Invoke-RestMethod "$analyticsBase/health"
  } catch {
    $health = $null
  }
} until ($health.status -eq "ok")
$afterRestart = curl.exe -sS "$analyticsBase/reports/campaigns/demo" @ownerHeaders |
  ConvertFrom-Json
"Antes: $($beforeRestart.total); después del reinicio: $($afterRestart.total)"

curl.exe -sS -o NUL -w "%{http_code}`n" `
  -H "User-Agent: analytics-test" "$redirectBase/$($link.code)"
do {
  Start-Sleep -Milliseconds 300
  $afterNewClick = curl.exe -sS "$analyticsBase/reports/campaigns/demo" @ownerHeaders |
    ConvertFrom-Json
} until ($afterNewClick.total -eq ($beforeRestart.total + 1))
"Después del clic nuevo: $($afterNewClick.total) (esperado: 16)"

# El grupo debe quedar con cero pendientes; muestra también las claves de enlace.
docker compose exec redis redis-cli XINFO GROUPS clicks:stream
docker compose exec redis redis-cli XPENDING clicks:stream analytics
docker compose exec redis redis-cli KEYS "clicks:*"
```

Las diez primeras respuestas de redirección y las cinco siguientes deben ser
`302`; las respuestas de propiedad deben ser `404` para el otro usuario y `401`
sin token. El reporte de `demo` debe mostrar total `15`, dos enlaces y el clic
adicional tras el reinicio elevarlo a `16`. En localhost se esperan el país
`XX` y dispositivo `unknown`. `XINFO GROUPS` debe mostrar `pending` en `0`;
`XPENDING` debe indicar cero eventos sin confirmar.

La escritura de contadores y la marca `analytics:processed:<id-del-stream>` se
hacen en una misma transacción Redis con `WATCH/MULTI`. La marca dura siete días:
si el proceso cae después de contar pero antes de `XACK`, el reintento detecta la
marca, no incrementa otra vez y confirma el mensaje. El consumidor reclama los
pendientes al arrancar; si falla un evento, queda pendiente y el error se
registra. Los contadores no tienen TTL.

### Verificar las bases y Redis

```powershell
docker compose exec postgres psql -U url_admin -d postgres -c "SELECT datname FROM pg_database WHERE datname IN ('auth_db', 'urls_db') ORDER BY datname;"
docker compose exec redis redis-cli ping
```

La consulta debe incluir `auth_db` y `urls_db`; Redis debe responder `PONG`.
La migración se ejecuta idempotentemente al iniciar auth-service.

### Detener

```powershell
docker compose down
```

Para borrar también los datos persistidos (acción irreversible):

```powershell
docker compose down --volumes
```

## Fase 6: gateway Nginx

Nginx Alpine es el punto de entrada unificado en `http://localhost:8080`. El
gateway espera los healthchecks de los cuatro servicios. Conserva las rutas
originales de auth, links, stats y reports, y envía los códigos cortos al
redirect-service. El servicio de redirección confía en los encabezados del
gateway; Nginx reemplaza `X-Forwarded-For` con la IP del cliente y aplica
`10 r/s` con ráfaga de `20` a `/auth/*`.

### Levantar y comprobar

Desde la raíz del proyecto:

```powershell
docker compose up -d gateway
docker compose ps
Invoke-RestMethod http://localhost:8080/health
```

Compose levanta los cuatro servicios requeridos si aún no están activos. La
respuesta de health debe ser `{ "status": "ok" }`. Usa `http://localhost:8080`
como base URL para crear enlaces; el `shortUrl` generado debe apuntar al gateway.

Para comprobar la protección de `/auth/login`, envía varias solicitudes
consecutivas desde la misma IP y observa respuestas `429` después de consumir
la ráfaga. Para probar GeoIP localmente, cambia temporalmente en
`gateway/nginx.conf` el valor de `X-Forwarded-For` de `$remote_addr` a
`$http_x_forwarded_for`, recrea el gateway y envía un encabezado con una IP
pública conocida. Restaura `$remote_addr` al terminar: no habilites el
encabezado entrante en un entorno accesible a terceros.
