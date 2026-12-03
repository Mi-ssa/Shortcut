# Pruebas de carga con k6

Estas pruebas se ejecutan en un contenedor `grafana/k6`; no es necesario
instalar k6 en Windows. Todos los escenarios usan el gateway existente y no
modifican los servicios.

## Preparación

Desde PowerShell, en la raíz del repositorio, levanta el gateway y sus
dependencias:

```powershell
docker compose up -d gateway
docker compose ps
Invoke-RestMethod http://localhost:8080/health
```

Consulta las redes para ver el nombre que asignó Compose:

```powershell
docker network ls
```

Para obtener automáticamente la red a la que está conectado el gateway:

```powershell
$gatewayId = docker compose ps -q gateway
if (-not $gatewayId) { throw "No se encontró el contenedor gateway. Ejecuta docker compose up -d gateway." }
$network = docker inspect $gatewayId --format '{{range $name, $value := .NetworkSettings.Networks}}{{$name}}{{end}}'
if (-not $network) { throw "No se pudo determinar la red de Compose." }
$network
```

El nombre suele ser `<proyecto>_default`. El contenedor k6 se conecta a esa red
y llama al servicio como `http://gateway:80`. Los ejemplos montan la carpeta
local en `/scripts` para ejecutar los archivos sin copiarlos a una imagen.

## Escenarios

### 1. Consistencia de analítica (`analytics-check.js`)

Crea un usuario y un enlace únicos, envía exactamente 500 redirecciones sin
seguir los 302 y consulta `GET /stats/:code` hasta que el consumidor de eventos
llegue a 500. Falla si hay pérdida, duplicados o se agota el tiempo. Ajusta la
cantidad o espera con `CLICKS` y `ANALYTICS_TIMEOUT_SECONDS`.

```powershell
docker run --rm --network $network -e BASE_URL=http://gateway:80 -e CLICKS=500 -v "${PWD}\load-tests:/scripts" grafana/k6 run /scripts/analytics-check.js
```

Resultado esperado: el escenario termina con éxito y el total de estadísticas
es exactamente 500.

### 2. Redirecciones bajo carga (`redirect.js`)

En `setup()` registra un usuario nuevo e inicia sesión. Crea cinco enlaces
consecutivos: son exactamente el límite free de cinco enlaces por minuto, por
lo que no hace falta esperar entre creaciones ni usar un plan premium. La carga
se reparte entre los cinco códigos y cada petición desactiva el seguimiento de
redirects (`redirects: 0`). Se comprueban HTTP 302 y `Location`.

Las etapas suben hasta 100, 500, 1000 y 2000 solicitudes por segundo; k6 sube
al siguiente escalón en un segundo y mantiene cada tasa durante 25 segundos.
`MAX_RATE` limita la mayor tasa y omite los escalones que la superan. Por
ejemplo, `MAX_RATE=100` ejecuta solo la etapa de 100 req/s.
`PRE_ALLOCATED_VUS` y `MAX_VUS` permiten ajustar el número de VUs si k6 no puede
mantener la tasa solicitada. El contador `successful_redirects` informa cuántas
redirecciones respondieron 302 con el destino correcto.

```powershell
docker run --rm --network $network -e BASE_URL=http://gateway:80 -e MAX_RATE=100 -v "${PWD}\load-tests:/scripts" grafana/k6 run /scripts/redirect.js
```

Cuando la máquina esté estable, incrementa gradualmente la tasa máxima:

```powershell
docker run --rm --network $network -e BASE_URL=http://gateway:80 -e MAX_RATE=500 -v "${PWD}\load-tests:/scripts" grafana/k6 run /scripts/redirect.js
docker run --rm --network $network -e BASE_URL=http://gateway:80 -e MAX_RATE=1000 -v "${PWD}\load-tests:/scripts" grafana/k6 run /scripts/redirect.js
docker run --rm --network $network -e BASE_URL=http://gateway:80 -e MAX_RATE=2000 -v "${PWD}\load-tests:/scripts" grafana/k6 run /scripts/redirect.js
```

Los umbrales configurados son `http_req_failed < 1%`, p95 de duración menor de
100 ms y p99 menor de 250 ms, además de cero iteraciones descartadas. Son metas
de referencia: dependen de la CPU, memoria, Docker/WSL, red y carga de la
máquina, y no constituyen una garantía del entorno de producción.

### 3. Rate limit de Nginx (`auth-ratelimit.js`)

Registra un usuario único y genera logins inválidos a 100 req/s durante cinco
segundos desde el mismo contenedor/IP. El check acepta 401 (credenciales
inválidas atendidas por auth-service) y 429 (rechazo de Nginx), pero los
umbrales exigen que aparezcan ambos. Después de la ráfaga comprueba el health
del gateway y que un login válido vuelve a funcionar. Se pueden ajustar
`AUTH_RATE`, `AUTH_DURATION` y `AUTH_RECOVERY_SECONDS`.

```powershell
docker run --rm --network $network -e BASE_URL=http://gateway:80 -v "${PWD}\load-tests:/scripts" grafana/k6 run /scripts/auth-ratelimit.js
```

Resultado esperado: hay respuestas 401 y 429, los checks pasan y el gateway y
auth-service siguen respondiendo al terminar la ráfaga.

### 4. Rate limit de creación (`create-links.js`)

Crea un usuario free nuevo y realiza diez intentos secuenciales de creación.
Los cinco primeros deben responder 201; los cinco siguientes, 429 con
`Retry-After`.

```powershell
docker run --rm --network $network -e BASE_URL=http://gateway:80 -v "${PWD}\load-tests:/scripts" grafana/k6 run /scripts/create-links.js
```

Resultado esperado: los contadores muestran exactamente cinco respuestas 201
y cinco respuestas 429; cualquier otro resultado hace fallar checks o
umbrales.

## Interpretación y recursos

- `http_reqs` indica las solicitudes HTTP emitidas; revisa su `rate` para ver
  la tasa efectiva. En el escenario de redirección compara esa tasa con el
  escalón solicitado y comprueba también que `dropped_iterations` sea cero.
- `http_req_duration` muestra latencias. Compara p95 (el 95% de las peticiones
  queda por debajo de ese tiempo) y p99 (el 99% queda por debajo) con los
  umbrales del escenario.
- `http_req_failed` es la proporción de solicitudes clasificadas como fallidas
  por k6. El escenario de redirección exige menos del 1%; el de auth configura
  401/429 como respuestas esperadas y comprueba sus cantidades por separado.
- `checks` informa la proporción de verificaciones exitosas. Los checks
  comprueban status, cabecera `Location`, `Retry-After`, salud y consistencia
  final. El resumen también incluye los contadores personalizados de cada
  escenario.

En otra consola PowerShell vigila el consumo mientras corre k6:

```powershell
docker stats
```

Si Docker Desktop/WSL limita la memoria (por ejemplo, alrededor de 2.7 GB),
puedes aumentarla mediante `%UserProfile%\.wslconfig`, por ejemplo:

```ini
[wsl2]
memory=6GB
processors=4
```

Guarda el archivo y aplica el cambio reiniciando WSL:

```powershell
wsl --shutdown
```

Vuelve a iniciar Docker Desktop y verifica sus recursos antes de repetir una
carga alta. Ajusta `MAX_RATE`, `PRE_ALLOCATED_VUS` o `MAX_VUS` a la capacidad
disponible.
