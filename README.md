# Mesa POS

Mesa POS es un punto de venta para restaurantes pequeños. Los meseros toman pedidos desde el celular, cocina recibe las comandas en papel y administración ve en tiempo real qué mesas esperan su pedido y cuáles están listas para cobrar.

<img width="1280" height="890" alt="Vista del salón" src="https://github.com/user-attachments/assets/4c7c5375-856c-4fb2-9cff-37461b6051f8" />

Mesa POS registra pagos en efectivo, débito y transferencia. Los pagos con tarjeta se procesan en un terminal externo.

<details>
<summary>Ver la pantalla de Mesero</summary>

<img width="1280" height="890" alt="Vista de Mesero" src="https://github.com/user-attachments/assets/5f3189c3-2b8f-44c4-9b3f-4cfd6c653e1a" />

</details>

[Desarrollo](#desarrollo) · [Pruebas](#pruebas) · [Producción](#producción) · [Mantenimiento](#mantenimiento) · [Impresión en cocina](#impresión-en-cocina) · [Licencia MIT](LICENSE)

## Desarrollo

Necesitas Git, Bun 1.5.0 y Docker con Compose en ejecución. El archivo `.env` es opcional.

```sh
git clone https://github.com/luisSchleef/restaurante-pos.git
cd restaurante-pos
bun install --frozen-lockfile
bun run dev
```

| Vista | Dirección local | Acceso predeterminado |
| --- | --- | --- |
| Mesero | `http://127.0.0.1:5173/mesero` | PIN `1111` |
| Administración | `http://127.0.0.1:5173/admin` | Usuario `admin`, contraseña `admin1234` |
| Simulador de cocina | `http://127.0.0.1:9180/` | Sin contraseña |

Para usar ambos roles a la vez, abre uno en una ventana privada. Mesero y Administración comparten la sesión del navegador.

El primer arranque crea las cuentas, mesas y productos de ejemplo. Al cerrar el entorno, PostgreSQL se detiene y conserva los datos en el volumen `mesa-pos-dev_mesa-pos-data`, separado de producción.

Con el entorno en marcha, puedes conectarte a PostgreSQL en `127.0.0.1:5434`. Usa `POSTGRES_PORT` para cambiar el puerto. El nombre de la base, el usuario y la contraseña se fijan al crear el volumen. Cambiar esos valores en `.env` no modifica una base existente.

Para personalizar el entorno, copia la plantilla una sola vez.

```sh
cp -n .env.example .env
```

Cada instalación usa su propio `.env`. Desarrollo y producción comparten los nombres de las variables de PostgreSQL, la zona horaria, las credenciales y el intervalo de impresión. Git ignora el archivo y las variables de la terminal tienen prioridad.

En desarrollo solo se imprime en el simulador. Para cambiar el puerto de la web o probar tickets de 58 mm, ajusta `WEB_PORT` o `IMPRESORA_PAPEL=58` y reinicia el entorno.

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

### Comandos

| Comando | Qué hace |
| --- | --- |
| `bun run dev` | Inicia PostgreSQL local (`mesa-pos-dev`), migraciones, datos iniciales, API, web y simulador de cocina |
| `bun run db:up` | Inicia el PostgreSQL persistente de desarrollo (`mesa-pos-dev`, puerto `5434`) y permite conservar el servicio independiente de `dev` |
| `bun run db:down` | Detiene el PostgreSQL de desarrollo conservando el volumen y sus datos |
| `bun run db:migrate` | Aplica las migraciones en el PostgreSQL local (requiere `db:up`) |
| `bun run db:seed` | Carga las cuentas, mesas y productos iniciales en el PostgreSQL local (requiere `db:up`) |
| `bun run build` | Compila la aplicación web |

### Pruebas

Mantén Docker activo para que las pruebas puedan crear sus bases de datos temporales.

| Comando | Qué comprueba |
| --- | --- |
| `bun run check` | Lint, formato, tipos, migraciones (`db:check`) y pruebas unitarias y de integración |
| `bun run test` | Pruebas unitarias y de integración con PostgreSQL temporal aislado |
| `bun run test:e2e` | Flujos en el navegador, incluida la impresión simulada |

Si Playwright no tiene Chromium instalado, ejecuta `bunx --bun playwright install chromium` o define `PLAYWRIGHT_BROWSER_PATH` con la ruta de un navegador compatible.

## Producción

### Instalación

En un servidor Linux amd64 con Docker Compose, elige una [versión estable](https://github.com/luisSchleef/restaurante-pos/releases) y descarga su configuración en una carpeta vacía.

```sh
VERSION=v1.1.0
curl -fsSLO "https://raw.githubusercontent.com/luisSchleef/restaurante-pos/$VERSION/compose.yml"
curl -fsSLO "https://raw.githubusercontent.com/luisSchleef/restaurante-pos/$VERSION/.env.example"
cp -n .env.example .env
chmod 600 .env
```

Completa el `.env` del servidor antes del primer arranque. Usa secretos propios de producción y deja los ajustes de desarrollo local con sus valores predeterminados.

- Define `APP_IMAGE=ghcr.io/luisschleef/mesa-pos:v1.1.0` con la misma etiqueta que usaste en `VERSION`. Sustituye la línea de ejemplo si indica otra versión.
- Ejecuta `openssl rand -hex 24` tres veces. Usa un valor distinto para `POSTGRES_PASSWORD`, `IMPRESORA_TOKEN` y `PIN_PEPPER`. La API requiere el token incluso sin impresora.
- Define el origen público en `ALLOWED_ORIGINS`, por ejemplo `https://mesa.tudominio.com`.
- Elige una contraseña de administración (`SEED_ADMIN_PASSWORD`) y un PIN de cuatro dígitos para el primer mesero (`SEED_MESERO_PIN`). Solo se usan al crear las cuentas.

Producción rechaza las credenciales predeterminadas de desarrollo. Usa valores distintos en cada instalación, ya que el servidor no puede comparar su configuración con la de otro equipo.

```sh
docker compose up -d --no-build --wait
curl -fsS http://127.0.0.1:8096/api/salud
```

La API debe responder `{"ok":true}`. Publica la aplicación detrás de un proxy HTTPS con soporte para WebSocket en `/ws`. Consulta el [ejemplo de Caddy](deploy/Caddyfile.example).

Antes de tomar pedidos, entra en **Administración** y configura **Mesas** y **Productos**.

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

Conecta una impresora ESC/POS de 58 u 80 mm a la red del restaurante y reserva su IP en el router. Ejecuta el conector en **un solo equipo** con acceso a la impresora. En desarrollo solo se puede imprimir en el simulador.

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
