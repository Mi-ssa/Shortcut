# Acortador de URLs con analítica

Proyecto académico de una API de acortamiento de URLs basada en microservicios.

## Fase 1: infraestructura base

Esta fase configura PostgreSQL 16 con las bases `auth_db` y `urls_db`, Redis 7
con persistencia y RedisInsight para inspección. Los servicios de aplicación y
el gateway se añadirán en fases posteriores.

### Requisitos

- Docker Desktop con Docker Compose

### Preparación y arranque

Desde la raíz del proyecto, copia `.env.example` a `.env` (en PowerShell):

```powershell
Copy-Item .env.example .env
```

Revisa los valores locales de `.env` y levanta la infraestructura:

```powershell
docker compose --env-file .env up -d
docker compose ps
```

PostgreSQL ejecuta `postgres/init/01-create-databases.sql` únicamente al
inicializar un volumen de datos vacío. Los datos se conservan en volúmenes
Docker aunque se detengan o eliminen los contenedores.

### Comprobación

Comprueba que PostgreSQL creó ambas bases:

```powershell
docker compose exec postgres psql -U url_admin -d postgres -c "SELECT datname FROM pg_database WHERE datname IN ('auth_db', 'urls_db') ORDER BY datname;"
```

El resultado debe incluir `auth_db` y `urls_db`. Comprueba Redis:

```powershell
docker compose exec redis redis-cli ping
```

Debe responder `PONG`. RedisInsight queda disponible en
<http://localhost:5540>; añade una conexión a `redis:6379` desde la interfaz
web.

### Detener

```powershell
docker compose down
```

Para borrar también los datos persistidos (acción irreversible):

```powershell
docker compose down --volumes
```

No uses credenciales de desarrollo ni el `JWT_SECRET` de `.env` en producción.
