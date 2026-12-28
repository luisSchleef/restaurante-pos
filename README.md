# Mesa POS

Mesa POS es un punto de venta para restaurantes pequeños. Los meseros toman pedidos desde el celular, cocina recibe las comandas en papel y administración ve en tiempo real qué mesas esperan su pedido y cuáles están listas para cobrar.

<img width="1280" height="890" alt="Vista del salón" src="https://github.com/user-attachments/assets/4c7c5375-856c-4fb2-9cff-37461b6051f8" />

<img width="1280" height="890" alt="Vista de Mesero" src="https://github.com/user-attachments/assets/5f3189c3-2b8f-44c4-9b3f-4cfd6c653e1a" />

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

Para personalizar los ajustes locales, copia la plantilla y edita `.env`.

```sh
cp -n .env.example .env
```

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
| `bun run dev` | Prepara la base de datos e inicia la API, la web y el simulador de cocina |
| `bun run db:up` | Inicia PostgreSQL en `127.0.0.1:5434` y lo mantiene activo al cerrar `dev` |
| `bun run db:down` | Detiene PostgreSQL y conserva los datos |
| `bun run db:migrate` | Aplica las migraciones en el PostgreSQL local |
| `bun run db:seed` | Crea las cuentas iniciales que falten y sincroniza el simulador. Solo añade mesas y productos en la primera inicialización |
| `bun run build` | Compila la aplicación web |

Solo puede ejecutarse un `bun run dev` por equipo. Para migrar o cargar datos manualmente, cierra `dev` e inicia PostgreSQL con `bun run db:up`.

### Pruebas

| Comando | Qué comprueba |
| --- | --- |
| `bun run check` | Lint, formato, tipos, migraciones (`db:check`) y pruebas unitarias y de integración |
| `bun run test` | Pruebas unitarias y de integración con PostgreSQL temporal aislado |
| `bun run test:e2e` | Flujos en el navegador, incluida la impresión simulada |

## Producción

En un servidor Linux amd64 con Docker Compose, elige una [versión estable](https://github.com/luisSchleef/restaurante-pos/releases) y descarga su configuración en una carpeta vacía.

```sh
VERSION=v1.1.1
curl -fsSLO "https://raw.githubusercontent.com/luisSchleef/restaurante-pos/$VERSION/compose.yml"
curl -fsSLO "https://raw.githubusercontent.com/luisSchleef/restaurante-pos/$VERSION/.env.example"
cp -n .env.example .env
chmod 600 .env
```

Antes del primer arranque, completa `.env`.

- Define `APP_IMAGE=ghcr.io/luisschleef/mesa-pos:v1.1.1` y el origen HTTPS en `ALLOWED_ORIGINS`.
- Genera un valor distinto con `openssl rand -hex 24` para `POSTGRES_PASSWORD`, `IMPRESORA_TOKEN` y `PIN_PEPPER`.
- Elige una contraseña para `SEED_ADMIN_PASSWORD` y un PIN de cuatro dígitos para `SEED_MESERO_PIN`. Evita los valores de desarrollo.

```sh
docker compose up -d --no-build --wait
curl -fsS http://127.0.0.1:8096/api/salud
```

Publica la aplicación detrás de un [proxy HTTPS](deploy/Caddyfile.example) y configura las mesas y los productos en Administración.

## Impresión en cocina

Conecta una impresora ESC/POS de 58 u 80 mm a la red del restaurante y reserva su IP en el router. Ejecuta el conector en **un solo equipo** con acceso a la impresora. En desarrollo solo se puede imprimir en el simulador.

**Si el servidor tiene acceso a la impresora**, activa el perfil de impresión en el servidor.

```sh
docker compose --profile impresion up -d --no-build --wait
```

**Si el conector se ejecuta en otro equipo**, copia allí `compose.yml` y configura su `.env` con los mismos valores de `APP_IMAGE` e `IMPRESORA_TOKEN`. Indica la URL pública de la API en `IMPRESION_API_URL`.

```sh
docker compose --profile impresion up -d --no-build --no-deps impresion
```

Termina la configuración en **Administración → Configuración → Impresión**.

1. Comprueba que el conector figure como **Conectado**. Introduce el nombre y la IP local de la impresora, el puerto TCP (habitualmente `9100`) y el ancho del papel. Guarda los cambios.
2. Pulsa **Probar conexión** e **Imprimir ticket de prueba**. Comprueba que el ticket salga correctamente.
3. Selecciona **Activar impresión de comandas** y guarda los cambios.

**Pausar la impresión conserva la cola.** Al reactivarla se imprimen las comandas pendientes. Si una figura como «Incierta», comprueba en cocina si salió en papel antes de autorizar otra copia.
