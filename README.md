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
