# Mesa POS

Mesa POS es un punto de venta para restaurantes pequeños. Los meseros toman pedidos desde el celular, cocina recibe las comandas en papel y administración ve en tiempo real qué mesas esperan su pedido y cuáles están listas para cobrar.

[Demostración rápida](#demostración-rápida) · [Desarrollo](#desarrollo) · [Pruebas](#pruebas) · [Producción](#producción) · [Impresión en cocina](#impresión-en-cocina) · [Arquitectura](#arquitectura) · [Licencia](#licencia)

<img width="1280" height="890" alt="mesero" src="https://github.com/user-attachments/assets/5f3189c3-2b8f-44c4-9b3f-4cfd6c653e1a" />
<img width="1280" height="890" alt="salon" src="https://github.com/user-attachments/assets/4c7c5375-856c-4fb2-9cff-37461b6051f8" />

## Demostración rápida

Para probar una [release](https://github.com/luisSchleef/restaurante-pos/releases) con Docker Compose en Linux amd64, abre una carpeta vacía y sustituye `v1.0.0` por la etiqueta publicada. Conserva las variables en la misma terminal para los siguientes comandos.

```sh
VERSION=v1.0.0
curl -fsSLO "https://raw.githubusercontent.com/luisSchleef/restaurante-pos/$VERSION/compose.demo.yml"
export DEMO_APP_IMAGE="ghcr.io/luisschleef/mesa-pos:$VERSION"
export DEMO_SIMULADOR_IMAGE="ghcr.io/luisschleef/mesa-pos-simulador:$VERSION"
docker compose -f compose.demo.yml up --no-build
```

Para compilar desde el código fuente, incluso antes de la primera release, usa una terminal sin esas variables.

```sh
git clone https://github.com/luisSchleef/restaurante-pos.git
cd restaurante-pos
docker compose -f compose.demo.yml up --build
```

El arranque levanta la web compilada con la API, PostgreSQL 16 temporal con migraciones y datos de ejemplo, el conector de impresión y el simulador ESC/POS con visor web.

| Vista | Acceso local | Credenciales demo |
| --- | --- | --- |
| Mesero | [http://localhost:8096/mesero](http://localhost:8096/mesero) | PIN `1111` |
| Administración | [http://localhost:8096/admin](http://localhost:8096/admin) | Usuario `admin`, contraseña `admin1234` |
| Simulador de cocina | [http://localhost:9180/](http://localhost:9180/) | Visor de tickets |

### Del pedido al cobro

Abre Mesero y Administración en navegadores distintos o usa una ventana privada para uno de los roles. Ambas vistas comparten la misma cookie de sesión.

1. En **Mesero**, elige una mesa libre, agrega productos y escribe una nota para cocina. Envía el pedido.
2. Revisa el ticket en el **Simulador de cocina**. En **Administración**, comprueba que la mesa aparezca como «Por entregar» sin recargar la página.
3. Marca la ronda como entregada. Puedes agregar otra ronda a la misma cuenta o cobrar cuando no queden entregas pendientes.
4. Registra el pago en efectivo, débito o transferencia. La mesa queda libre y el cobro aparece en **Ventas**.

El mesero puede anular productos o rondas pendientes de entrega. Si la comanda ya se imprimió, cocina recibe un ticket de anulación. Mesa POS registra el pago en una sola operación. El cobro con tarjeta se realiza en un terminal externo.

### Parada y reinicio limpio

**Cada inicio parte limpio.** Tanto PostgreSQL como el historial del visor usan memoria temporal (`tmpfs`). Pulsa `Ctrl+C` para detener los servicios y descartar los datos; el siguiente `docker compose -f compose.demo.yml up` recrea la base de datos y los datos de ejemplo desde cero. Para eliminar también los contenedores detenidos y la red temporal, ejecuta `docker compose -f compose.demo.yml down`.

Los servicios de demostración no usan credenciales ni destinos de producción definidos en `.env`, corren en su propia red lógica (`demo`), no exponen PostgreSQL ni el puerto TCP 9100 y limitan el conector a `127.0.0.1` para impedir impresiones a equipos reales. Si convive en el mismo equipo con un despliegue de producción (que puede definir `COMPOSE_PROJECT_NAME` en `.env` o usar el puerto `8096`), arranca la demostración con un proyecto distinto y un puerto libre para no tocar recursos productivos:

```sh
DEMO_PORT=18096 docker compose -f compose.demo.yml -p mesa-pos-demo up
```

### Acceso opcional desde una LAN de confianza (homelab)

Por defecto la demostración escucha solo en `127.0.0.1`. Si la ejecutas en un homelab y quieres abrirla desde el navegador de otro equipo en tu red local, indica la IP LAN del servidor al arrancar:

```sh
DEMO_BIND_HOST=192.168.1.50 docker compose -f compose.demo.yml up
```

Luego abre `http://192.168.1.50:8096/mesero`, `http://192.168.1.50:8096/admin` y `http://192.168.1.50:9180/` (reemplazando por la IP real del servidor). También puedes usar `DEMO_BIND_HOST=0.0.0.0` si necesitas escuchar en todas las interfaces, o ajustar `DEMO_PORT`, `DEMO_SIMULADOR_PORT` y `DEMO_ALLOWED_ORIGINS` detrás de un proxy.

> **Advertencia de seguridad:** la demostración utiliza credenciales públicas (`admin` / `admin1234` y PIN `1111`) sobre HTTP sin cifrado. Activa `DEMO_BIND_HOST` únicamente en una red local de confianza y nunca publiques esta configuración en internet.

## Desarrollo

Para editar código con recarga rápida necesitas Bun 1.5.0 y Docker en ejecución. No requiere `.env`.

```sh
bun install --frozen-lockfile
bun run dev
```

| Vista | Acceso de desarrollo |
| --- | --- |
| [Mesero](http://127.0.0.1:5173/mesero) | PIN `1111` |
| [Administración](http://127.0.0.1:5173/admin) | Usuario `admin` y contraseña `admin1234` |
| [Simulador de cocina](http://127.0.0.1:9180/) | Visor de tickets |

Al pulsar `Ctrl+C` se detienen los servicios y se elimina el contenedor temporal de PostgreSQL. Los borradores se guardan en el navegador. Si un puerto está ocupado, define la variable correspondiente al iniciar, por ejemplo `DEV_WEB_PORT=5174 bun run dev`.

| Servicio local | Puerto | Variable |
| --- | --- | --- |
| Web | 5173 | `DEV_WEB_PORT` |
| API | 3001 | `DEV_API_PORT` |
| Visor de tickets | 9180 | `DEV_SIMULADOR_HTTP_PORT` |
| Impresora simulada | 9100 | `DEV_SIMULADOR_TCP_PORT` |

## Pruebas

Las pruebas crean sus propias bases temporales de PostgreSQL 16. Mantén Docker activo.

`bun run test:e2e` busca Chrome, Chromium, Brave o Edge y usa el primero que Playwright pueda abrir. Si ninguno funciona, prueba el Chromium de Playwright. Solo necesitas instalarlo si no hay una opción disponible:

```sh
bunx --bun playwright install chromium
```

Para elegir un navegador concreto, define `PLAYWRIGHT_BROWSER_PATH` con la ruta de su ejecutable antes de iniciar las pruebas.

| Comando | Qué comprueba |
| --- | --- |
| `bun run check` | Lint, formato, tipos y pruebas unitarias y de integración |
| `bun run test` | Solo pruebas unitarias y de integración |
| `bun run test:e2e` | Flujos en navegador contra la web compilada, incluida la impresión simulada |
| `bun run db:check` | Consistencia de las migraciones de Drizzle |
| `bun run build:web` | Compilación de la web en `apps/web/dist` |

## Producción

Para instalar una release en Linux amd64 basta con [compose.yml](compose.yml) y [.env.example](.env.example) de esa versión. En el servidor, prepara la configuración en la carpeta que contiene ambos archivos.

```sh
cp -n .env.example .env
chmod 600 .env
```

Completa los valores de la [plantilla](.env.example) antes del primer arranque.

| Variable | Qué configurar |
| --- | --- |
| `APP_IMAGE` | Imagen con la etiqueta exacta de la release, por ejemplo `ghcr.io/luisschleef/mesa-pos:v1.0.0`. Usa la misma versión en el conector remoto. |
| `POSTGRES_PASSWORD` | Contraseña de la base de datos. Usa hexadecimal para evitar caracteres reservados en la URL de conexión. |
| `IMPRESORA_TOKEN` | Secreto compartido con el conector. La API lo requiere incluso si todavía no usas impresora. |
| `PIN_PEPPER` | Secreto independiente de al menos 16 caracteres para los PIN de meseros. |
| `ALLOWED_ORIGINS` | Origen público de la aplicación, por ejemplo `https://mesa.tudominio.com`. |
| `SEED_ADMIN_PASSWORD` y `SEED_MESERO_PIN` | Contraseña inicial de administración y PIN de cuatro dígitos para el primer mesero. Usa credenciales propias. |

Genera cada uno de los tres primeros secretos por separado con `openssl rand -hex 24`. Las variables `SEED_*` solo crean los registros que faltan. Para cambiar la contraseña de administración usa **Configuración**. Para cambiar un PIN usa **Meseros**.

```sh
docker compose up -d --no-build --wait
curl -fsS http://127.0.0.1:8096/api/salud
```

La API debe responder `{"ok":true}`. Para compilar desde el repositorio, deja `APP_IMAGE` sin definir y sustituye `--no-build` por `--build` también en los comandos de impresión.

Publica la web y la API detrás de un proxy HTTPS con soporte para WebSocket en `/ws`. El [ejemplo de Caddy](deploy/Caddyfile.example) apunta a `127.0.0.1:8096`. PostgreSQL escucha en `127.0.0.1:5433` en el servidor.

**Los datos de producción se guardan en el volumen `mesa-pos-data`.** Haz un respaldo antes de actualizar. Evita `docker compose down -v` porque elimina el volumen.

## Impresión en cocina

Mesa POS admite una impresora ESC/POS por TCP con papel de 58 u 80 mm. Conéctala a la red del restaurante y reserva su dirección IPv4 privada en el router. Ejecuta el conector en un solo equipo que tenga acceso a esa red.

### Si el servidor puede acceder a la impresora

Activa el perfil de impresión en el servidor. El conector se comunica con la API por la red interna de Docker.

```sh
docker compose --profile impresion up -d --no-build --wait
```

### Si la API está en un servidor externo

En un equipo del restaurante con Docker, copia `compose.yml` y crea un `.env` con los mismos valores de `APP_IMAGE` e `IMPRESORA_TOKEN` del servidor y la URL pública de la API en `IMPRESION_API_URL`. Por ejemplo, `https://mesa.tudominio.com`. Inicia solo el conector.

```sh
docker compose --profile impresion up -d --no-build --no-deps impresion
```

El equipo de cocina no necesita credenciales de PostgreSQL. Mantén el puerto de la impresora dentro de la red local.

### Configurar y probar la impresora

1. Abre **Administración → Configuración → Impresión** y comprueba la última comunicación del conector.
2. Introduce el nombre, la IP de la impresora, el puerto TCP (habitualmente `9100`) y el ancho del papel. Guarda la configuración.
3. Pulsa **Probar conexión** y luego **Imprimir ticket de prueba**. Comprueba el papel antes de activar las comandas. Estas pruebas no crean pedidos.
4. Selecciona **Activar impresión de comandas** y guarda los cambios. El conector los aplica sin reiniciar Docker.

En la demostración y en desarrollo el simulador local en `127.0.0.1` viene preconfigurado y es el único destino permitido.

**Pausar la impresión conserva la cola.** Al reactivarla, el conector procesa las comandas pendientes. Si una figura como «Incierta», comprueba en cocina si salió en papel antes de autorizar una copia para evitar duplicados.

## Publicar una release

Publica una release en GitHub con una etiqueta válida para Docker, por ejemplo `v1.0.0` o `v1.1.0-rc.1`. GitHub Actions ejecuta las pruebas y, si pasan, publica `mesa-pos` y `mesa-pos-simulador` en GHCR con esa misma etiqueta. Las versiones preliminares también se publican. Guardar un borrador o subir solo el tag deja las imágenes intactas.

El flujo usa el `GITHUB_TOKEN` del repositorio. Tras la primera publicación, para permitir descargas sin iniciar sesión, abre cada paquete en **Packages → Package settings → Change visibility** y selecciona **Public**. GitHub considera este cambio irreversible.

## Arquitectura

| Directorio | Responsabilidad |
| --- | --- |
| [apps/web](apps/web) | Vistas de mesero y administración con React, Mantine, TanStack Query y Vite. |
| [apps/api](apps/api) | Sesiones, pedidos, cobros, ventas y eventos WebSocket con Bun y Elysia. |
| [apps/impresion](apps/impresion) | Sincronización con la API y envío de tickets ESC/POS por TCP. |
| [packages/contracts](packages/contracts) | Tipos y validaciones compartidos. |
| [packages/database](packages/database) | Esquema de PostgreSQL, migraciones y datos iniciales con Drizzle. |
| [scripts](scripts) | Arranque y limpieza de los entornos de desarrollo y pruebas. |

## Licencia

Distribuido bajo licencia MIT. Consulta [LICENSE](LICENSE).
