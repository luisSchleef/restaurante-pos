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
| `bun run dev` | Inicia PostgreSQL local (`mesa-pos-dev`), migraciones, datos iniciales, API, web y simulador de cocina |
| `bun run db:up` | Inicia el PostgreSQL persistente de desarrollo (`mesa-pos-dev`, puerto `5434`) y permite conservar el servicio independiente de `dev` |
| `bun run db:down` | Detiene el PostgreSQL de desarrollo conservando el volumen y sus datos |
| `bun run db:migrate` | Aplica las migraciones en el PostgreSQL local (requiere `db:up`) |
| `bun run db:seed` | Carga las cuentas, mesas y productos iniciales en el PostgreSQL local (requiere `db:up`) |
| `bun run build` | Compila la aplicación web |

### Pruebas

| Comando | Qué comprueba |
| --- | --- |
| `bun run check` | Lint, formato, tipos, migraciones (`db:check`) y pruebas unitarias y de integración |
| `bun run test` | Pruebas unitarias y de integración con PostgreSQL temporal aislado |
| `bun run test:e2e` | Flujos en el navegador, incluida la impresión simulada |

## Producción

En un servidor Linux amd64 con Docker Compose, elige una [versión estable](https://github.com/luisSchleef/restaurante-pos/releases) y descarga su configuración en una carpeta vacía.

```sh
VERSION=v1.1.0
curl -fsSLO "https://raw.githubusercontent.com/luisSchleef/restaurante-pos/$VERSION/compose.yml"
curl -fsSLO "https://raw.githubusercontent.com/luisSchleef/restaurante-pos/$VERSION/.env.example"
cp -n .env.example .env
chmod 600 .env
```

```sh
docker compose up -d --no-build --wait
curl -fsS http://127.0.0.1:8096/api/salud
```

</details>

## Impresión en cocina

Conecta una impresora ESC/POS de 58 u 80 mm a la red del restaurante y reserva su IP en el router. Ejecuta el conector en **un solo equipo** con acceso a la impresora. En desarrollo solo se puede imprimir en el simulador.

**Si el servidor tiene acceso a la impresora**, activa el perfil de impresión en el servidor.

```sh
docker compose --profile impresion up -d --no-build --wait
```

```sh
docker compose --profile impresion up -d --no-build --no-deps impresion
```

Termina la configuración en **Administración → Configuración → Impresión**.

1. Comprueba que el conector figure como **Conectado**. Introduce el nombre y la IP local de la impresora, el puerto TCP (habitualmente `9100`) y el ancho del papel. Guarda los cambios.
2. Pulsa **Probar conexión** e **Imprimir ticket de prueba**. Comprueba que el ticket salga correctamente.
3. Selecciona **Activar impresión de comandas** y guarda los cambios.

**Pausar la impresión conserva la cola.** Al reactivarla se imprimen las comandas pendientes. Si una figura como «Incierta», comprueba en cocina si salió en papel antes de autorizar otra copia.
