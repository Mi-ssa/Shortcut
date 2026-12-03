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
