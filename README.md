# Mesa POS

Mesa POS es un punto de venta para restaurantes pequeños. Los meseros toman pedidos desde el celular, cocina recibe las comandas en papel y administración ve en tiempo real qué mesas esperan su pedido y cuáles están listas para cobrar.

<img width="1280" height="890" alt="Vista del salón" src="https://github.com/user-attachments/assets/4c7c5375-856c-4fb2-9cff-37461b6051f8" />

[Demostración rápida](#demostración-rápida) · [Producción](#producción) · [Impresión en cocina](#impresión-en-cocina) · [Desarrollo](#desarrollo) · [Pruebas](#pruebas) · [Licencia MIT](LICENSE)

## Demostración rápida

**Requisitos:** Linux de 64 bits (Intel o AMD) y Docker con Docker Compose.

Abre una terminal en una carpeta vacía y ejecuta el siguiente comando. No necesitas clonar el repositorio ni configurar variables de entorno.

```sh
curl -fsSL https://raw.githubusercontent.com/luisSchleef/restaurante-pos/main/compose.demo.yml | docker compose -f - up -d
```

Cuando la demo esté en marcha, copia la dirección en el navegador del equipo donde ejecutaste Docker.

| Vista | Dirección local | Acceso |
| --- | --- | --- |
| Mesero | `http://localhost:8096/mesero` | PIN `1111` |
| Administración | `http://localhost:8096/admin` | Usuario `admin`, contraseña `admin1234` |
| Simulador de cocina | `http://localhost:9180/` | Sin contraseña |

Para usar ambos roles a la vez, abre uno en una ventana privada. Mesero y Administración comparten la sesión del navegador.

1. En **Mesero**, elige una mesa libre, agrega productos y pulsa **Revisar pedido** y **Enviar a cocina**.
2. Busca el ticket en el **Simulador de cocina**. En **Administración**, la mesa aparecerá como **Por entregar**.
3. Vuelve a la mesa en **Mesero**, pulsa **Marcar entregado** y luego **Cobrar**. Al confirmar el pago, la mesa queda libre y el cobro aparece en **Ventas**.

Mesa POS registra pagos en efectivo, débito y transferencia. Los pagos con tarjeta se procesan en un terminal externo.

<details>
<summary>Ver la pantalla de Mesero</summary>

<img width="1280" height="890" alt="Vista de Mesero" src="https://github.com/user-attachments/assets/5f3189c3-2b8f-44c4-9b3f-4cfd6c653e1a" />

</details>

### Acceso desde la red local

Por defecto, la demo solo acepta conexiones desde el propio equipo. Para abrirla desde otro dispositivo, sustituye `192.168.1.50` por la IP local del servidor y usa esa IP en lugar de `localhost` en las direcciones de la tabla.

```sh
curl -fsSL https://raw.githubusercontent.com/luisSchleef/restaurante-pos/main/compose.demo.yml | DEMO_BIND_HOST=192.168.1.50 docker compose -f - up -d
```

> Usa la demo solo en una red de confianza. Las credenciales son públicas y la conexión HTTP no está cifrada. Nunca la expongas a internet.

Si un puerto está ocupado, añade `DEMO_PORT=18096` para la web o `DEMO_SIMULADOR_PORT=19180` para el visor justo antes de `docker compose`.

### Detener la demo

**Al detener la demo se borran los pedidos y los tickets.** Al volver a iniciarla tendrás los datos de ejemplo.

```sh
curl -fsSL https://raw.githubusercontent.com/luisSchleef/restaurante-pos/main/compose.demo.yml | docker compose -f - down
```

## Producción

### Instalación

En un servidor Linux amd64 con Docker Compose, elige una [versión estable](https://github.com/luisSchleef/restaurante-pos/releases) y descarga su configuración en una carpeta vacía.

```sh
VERSION=v1.0.1
curl -fsSLO "https://raw.githubusercontent.com/luisSchleef/restaurante-pos/$VERSION/compose.yml"
curl -fsSLO "https://raw.githubusercontent.com/luisSchleef/restaurante-pos/$VERSION/.env.example"
cp -n .env.example .env
chmod 600 .env
```

Completa `.env` antes del primer arranque.

- Define `APP_IMAGE=ghcr.io/luisschleef/mesa-pos:v1.0.1` con la misma etiqueta que usaste en `VERSION`. Sustituye la línea de ejemplo si indica otra versión.
- Ejecuta `openssl rand -hex 24` tres veces. Usa un valor distinto para `POSTGRES_PASSWORD`, `IMPRESORA_TOKEN` y `PIN_PEPPER`. La API requiere el token incluso sin impresora.
- Define el origen público en `ALLOWED_ORIGINS`, por ejemplo `https://mesa.tudominio.com`.
- Elige una contraseña de administración (`SEED_ADMIN_PASSWORD`) y un PIN de cuatro dígitos para el primer mesero (`SEED_MESERO_PIN`). Solo se usan al crear las cuentas. Las credenciales de la demo se rechazan en producción.

```sh
docker compose up -d --no-build --wait
curl -fsS http://127.0.0.1:8096/api/salud
```

La API debe responder `{"ok":true}`. Publica la aplicación detrás de un proxy HTTPS con soporte para WebSocket en `/ws`. Consulta el [ejemplo de Caddy](deploy/Caddyfile.example).

### Mantenimiento

Ejecuta los comandos desde la carpeta de instalación. **Nunca uses `docker compose down -v` en producción.** Elimina el volumen de PostgreSQL.

<details>
<summary>Respaldar y actualizar</summary>

1. Revisa las [notas de la versión](https://github.com/luisSchleef/restaurante-pos/releases). Al terminar el servicio, detén el conector remoto si lo usas con `docker compose --profile impresion stop impresion`. En el servidor, ejecuta lo siguiente.

```sh
docker compose --profile impresion stop impresion app
umask 077
respaldo="mesa-$(date +%Y%m%d-%H%M%S).dump"
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$respaldo" &&
docker compose exec -T db pg_restore -l < "$respaldo" > /dev/null
```

2. Si algún comando falla, no actualices. Guarda el archivo `.dump`, `.env` y `compose.yml` en un lugar seguro fuera del servidor.
3. Cambia la etiqueta de `APP_IMAGE` en `.env` en el servidor y en el conector remoto si lo usas. Si solo querías respaldar, conserva la versión actual.
4. Inicia la aplicación. Las migraciones se ejecutan al arrancar.

```sh
docker compose up -d --no-build --wait
curl -fsS http://127.0.0.1:8096/api/salud
```

Comprueba que puedes entrar en Administración y vuelve a iniciar el [conector de impresión](#impresión-en-cocina) donde corresponda.

</details>

<details>
<summary>Restaurar un respaldo o volver a la versión anterior</summary>

Se recuperarán los datos hasta el momento del respaldo. Si hubo ventas posteriores, consérvalas antes de continuar. Si usas un conector remoto, detenlo. Ejecuta `docker compose --profile impresion down` en el servidor. El volumen original se conserva.

En una carpeta vacía, copia el `compose.yml`, el `.env` y el respaldo de la misma fecha. En esa copia de `.env`, fija `COMPOSE_PROJECT_NAME` a un nombre **nunca usado**, por ejemplo `mesa-recuperada-01`. Así PostgreSQL usará un volumen nuevo. Conserva la versión original de `APP_IMAGE` y los secretos. Si activaste `COMPOSE_PROFILES=impresion`, coméntalo hasta verificar los datos.

```sh
chmod 600 .env
respaldo="mesa-20261228-120000.dump"  # Sustituye por tu archivo
docker compose up -d --wait db
docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --single-transaction' < "$respaldo"
```

Solo si la restauración termina sin errores, ejecuta `docker compose up -d --no-build --wait`. Verifica las últimas ventas y las comandas pendientes antes de reactivar la impresión con la misma versión. Usa la nueva carpeta para administrar la instalación recuperada.

</details>

<details>
<summary>Diagnosticar problemas de arranque</summary>

```sh
docker compose ps -a
docker compose logs --tail=100 app db
```

Si falla la impresión, ejecuta `docker compose --profile impresion logs --tail=100 impresion` en el equipo del conector.

</details>

## Impresión en cocina

Conecta una impresora ESC/POS de 58 u 80 mm a la red del restaurante y reserva su IP en el router. Ejecuta el conector en **un solo equipo** con acceso a la impresora. En la demo y en desarrollo solo se puede imprimir en el simulador.

**Si el servidor tiene acceso a la impresora**, activa el perfil de impresión en el servidor.

```sh
docker compose --profile impresion up -d --no-build --wait
```

**Si el servidor es externo**, copia `compose.yml` a un equipo del restaurante con Docker. Crea allí un `.env` con los mismos valores de `APP_IMAGE` e `IMPRESORA_TOKEN` del servidor y la URL pública de la API en `IMPRESION_API_URL`. El conector no necesita credenciales de PostgreSQL.

```sh
docker compose --profile impresion up -d --no-build --no-deps impresion
```

Termina la configuración en **Administración → Configuración → Impresión**.

1. Comprueba que el conector figure como **Conectado**. Introduce el nombre y la IP local de la impresora, el puerto TCP (habitualmente `9100`) y el ancho del papel. Guarda los cambios.
2. Pulsa **Probar conexión** e **Imprimir ticket de prueba**. Comprueba que el ticket salga correctamente.
3. Selecciona **Activar impresión de comandas** y guarda los cambios.

**Pausar la impresión conserva la cola.** Al reactivarla se imprimen las comandas pendientes. Si una figura como «Incierta», comprueba en cocina si salió en papel antes de autorizar otra copia.

## Desarrollo

Necesitas Git, Bun 1.5.0 y Docker en ejecución. No necesitas `.env`.

```sh
git clone https://github.com/luisSchleef/restaurante-pos.git
cd restaurante-pos
bun install --frozen-lockfile
bun run dev
```

Cuando el entorno esté listo, usa las [credenciales de la demo](#demostración-rápida) en estas direcciones locales.

- Mesero en `http://127.0.0.1:5173/mesero`
- Administración en `http://127.0.0.1:5173/admin`
- Simulador de cocina en `http://127.0.0.1:9180/`

`Ctrl+C` detiene los servicios y elimina la base temporal.

Si hay puertos ocupados, ajusta `DEV_WEB_PORT`, `DEV_API_PORT`, `DEV_SIMULADOR_HTTP_PORT` o `DEV_SIMULADOR_TCP_PORT`. Por ejemplo, `DEV_WEB_PORT=5174 bun run dev`.

Para probar tus cambios en Docker, compila la demo localmente.

```sh
docker compose -f compose.demo.yml -f compose.demo.build.yml up --build
```

### Estructura del proyecto

| Directorio | Contenido |
| --- | --- |
| [apps/web](apps/web) | Vistas de mesero y administración |
| [apps/api](apps/api) | API y eventos en tiempo real |
| [apps/impresion](apps/impresion) | Conector de impresoras ESC/POS |
| [packages/database](packages/database) | Esquema, migraciones y datos iniciales de PostgreSQL |
| [packages/contracts](packages/contracts) | Tipos y validaciones compartidas |
| [scripts](scripts) | Automatización de desarrollo y pruebas |
| [e2e](e2e) | Pruebas de extremo a extremo |

### Pruebas

Mantén Docker activo para que las pruebas puedan crear sus bases de datos temporales.

| Comando | Qué comprueba |
| --- | --- |
| `bun run check` | Lint, formato, tipos y pruebas unitarias y de integración |
| `bun run test:e2e` | Flujos en el navegador, incluida la impresión simulada |
| `bun run db:check` | Consistencia de las migraciones de Drizzle |

Si Playwright no encuentra un navegador compatible, ejecuta `bunx --bun playwright install chromium` o define `PLAYWRIGHT_BROWSER_PATH` con la ruta del ejecutable.
