Actúa como un ingeniero backend senior. Vas a ayudarme a construir un proyecto académico de microservicios. Lee todo el contexto antes de escribir código y trabaja SOLO la fase que te indique al final.

# CONTEXTO DEL PROYECTO

API de acortador de URLs con analítica en tiempo real. Una empresa de marketing necesita acortar URLs para campañas y saber en tiempo real cuántos clics recibe cada enlace, desde qué país y dispositivo. Debe ser escalable (miles de redirecciones por segundo), solo usuarios autenticados crean y administran enlaces, y se exige Redis (mapeos código-URL y contadores en tiempo real), microservicios y JWT.

## Requerimientos funcionales
- RF1. Registro e inicio de sesión; devuelve un JWT con el id del usuario.
- RF2. Usuario autenticado crea una URL corta desde una larga; el código corto debe ser único.
- RF3. La relación código -> URL larga se guarda en Redis con TTL configurable (o persistente según el plan del usuario).
- RF4. GET /{codigo} es público y resuelve la URL desde Redis con la menor latencia posible.
- RF5. Cada redirección incrementa contadores en Redis (clics por enlace, por día y por país/dispositivo).
- RF6. Solo el dueño del enlace (verificado con JWT) puede consultar sus estadísticas.
- RF7. Endpoint de estadísticas que lee contadores de Redis y los agrega en tiempo real.
- RF8. Usuario autenticado puede eliminar o desactivar sus enlaces; al hacerlo se elimina la entrada en Redis.
- RF9. Rate limiting por usuario (contadores en Redis) para la creación de enlaces.
- RF10. Microservicio de analítica que consume eventos de clics y genera reportes agregados por campaña.

## Microservicios
- auth-service: usuarios y JWT.
- url-service: creación, administración y eliminación de enlaces.
- redirect-service: redirección de alta velocidad, solo lectura de Redis.
- analytics-service: consumo de eventos, contadores y reportes.

# STACK DEFINITIVO (no lo cambies)
- Node.js LTS con Fastify en los 4 servicios.
- Lenguaje: JavaScript con ES Modules (cámbialo a TypeScript solo si te lo pido).
- PostgreSQL 16 con dos bases separadas: auth_db (auth-service) y urls_db (url-service). SQLite NO se usa.
- Redis 7 (cliente ioredis): mapeos, contadores, rate limiting y Redis Streams para eventos de clic.
- Nginx alpine como API Gateway (único punto de entrada).
- Docker + Docker Compose para todo.
- Librerías: @fastify/jwt, bcryptjs, ioredis, pg, zod, geoip-lite, ua-parser-js, nanoid, dotenv.
- Pruebas de carga con k6 (carpeta load-tests). Frontend React + Vite + Recharts al final y opcional.

# DECISIONES DE ARQUITECTURA
- JWT firmado con secreto compartido (JWT_SECRET en .env); cada servicio lo valida localmente, sin llamar a auth-service en cada petición. El payload incluye el id del usuario.
- redirect-service debe ser mínimo: leer Redis, responder 302 y publicar el evento de clic en un Redis Stream de forma asíncrona, sin esperar la publicación para responder.
- analytics-service consume el stream con consumer groups y agrega los datos en Redis.
- Código corto: contador atómico INCR de Redis codificado en base62 (evita colisiones).
- Claves Redis:
  - url:{codigo} -> URL larga (con TTL)
  - clicks:{codigo} -> total
  - clicks:{codigo}:{YYYY-MM-DD} -> por día
  - clicks:{codigo}:country y clicks:{codigo}:device -> hashes
  - ratelimit:{userId} -> contador con INCR + EXPIRE
- Cada servicio es un proyecto Node independiente con su propio package.json y Dockerfile.

# ESTRUCTURA DEL REPOSITORIO
url-shortener/
├── docker-compose.yml
├── .env  (y .env.example)
├── .gitignore
├── README.md
├── gateway/ (nginx.conf)
├── auth-service/
├── url-service/
├── redirect-service/
├── analytics-service/
├── frontend/   (al final)
└── load-tests/ (scripts k6)

# REGLAS DE TRABAJO
- Código limpio, comentarios breves en español, manejo de errores y validación con zod.
- Nunca pongas secretos en el código; todo por variables de entorno.
- Incluye healthchecks en Docker y depends_on con condition: service_healthy.
- Al terminar cada fase, explícame qué creaste, cómo ejecutarlo y cómo comprobar que funciona. No avances a la siguiente fase sin que yo lo confirme.

# FASE ACTUAL: FASE 1 – INFRAESTRUCTURA BASE
Crea únicamente:
1. La estructura de carpetas y el .gitignore (node_modules, .env, etc.).
2. .env y .env.example con: credenciales de PostgreSQL, JWT_SECRET, REDIS_URL y puertos de cada servicio.
3. docker-compose.yml con PostgreSQL 16 y Redis 7 (con volúmenes y healthchecks), más un script de inicialización que cree las bases auth_db y urls_db.
4. Un README.md inicial con los comandos para levantar todo.
5. Opcional pero deseable: RedisInsight en el compose para inspeccionar Redis.

NO escribas todavía el código de los servicios ni el gateway. Al final dame los comandos para verificar que PostgreSQL (con las dos bases) y Redis levantan correctamente.