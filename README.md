# Oficio

Panel administrativo configurable para negocios.

[Demo en Vercel](https://panel-modular.vercel.app/) · [Demo en GitHub Pages](https://juancamiloorozg-design.github.io/panel-modular/)

## Qué incluye

- Resumen, catálogo, promociones y sedes con módulos y nombres de menú configurables.
- Personalización de la identidad y del encabezado, con vista previa antes de guardar.
- Creación de negocios desde cero o con plantillas de comercio, servicios y taller.
- Filtros, edición de registros, exportación JSON y publicación de un catálogo de solo lectura.
- Cuentas y roles por negocio en SQLite. Los negocios suspendidos o vencidos pueden consultarse y exportarse según los permisos de cada cuenta.

## Probar la demo

Requiere Node.js 24 o superior. No hay dependencias externas.

```bash
npm start
```

Abre http://127.0.0.1:3000. En una instalación nueva, sin cuentas ni base con usuarios, se abre el modo demostración. Los cambios de la demo se guardan en el navegador. También puedes publicar `public/` como sitio estático. Usa datos ficticios en la demo pública.

## Entregar Oficio a un negocio

Esta modalidad instala un negocio en un servidor Node.js 24 o superior. Usa una base SQLite nueva en un volumen persistente y una cuenta para el dueño. El comando crea el negocio sin datos de muestra. Puedes elegir la plantilla `tienda`, `servicios`, `taller` o `blanco`.

Desde Bash, en el directorio del proyecto:

```sh
export PANEL_DB=/var/data/oficio/cliente.sqlite
read -r -s -p 'Contraseña para el cliente: ' PANEL_ADMIN_PASSWORD
export PANEL_ADMIN_PASSWORD
npm run oficio:instalar -- "Mi negocio" dueno tienda
unset PANEL_ADMIN_PASSWORD
```

En PowerShell, define `PANEL_DB` con una ruta absoluta y ejecuta `$env:PANEL_ADMIN_PASSWORD = Read-Host -MaskInput 'Contraseña para el cliente'` antes del mismo comando npm. Quita la variable con `Remove-Item Env:PANEL_ADMIN_PASSWORD` después de instalar. Usa una ruta nueva, fuera de la carpeta pública. El instalador rechaza la ruta si el archivo ya existe.

Arranca el servidor con la misma base y estas variables. En el ejemplo el proxy corre en la misma máquina. Si corre en otro servicio, ajusta `HOST` para que pueda alcanzar Node.js.

```sh
export PANEL_DB=/var/data/oficio/cliente.sqlite
export PANEL_SINGLE_BUSINESS=1
export PANEL_MOUNT_ADMIN=1
export PANEL_ORIGIN=https://www.empresa.example
export PANEL_SECURE_COOKIE=1
export HOST=127.0.0.1
export PORT=3000
npm start
```

Para probar en local, usa `PANEL_ORIGIN=http://127.0.0.1:3000` y `PANEL_SECURE_COOKIE=0`. Abre `http://127.0.0.1:3000/admin`. El modo de un negocio deshabilita la creación de negocios adicionales y conserva la edición, la configuración y la exportación.

En una vista previa de la web del cliente, revisa primero si `/admin` ya está ocupado. Configura su servidor web para enviar `/admin`, `/admin/*` y `/api/public/website/*` a Oficio conservando los prefijos y el dominio visible. Mantén el encabezado `Origin` de la petición, `Set-Cookie` de la respuesta y las instrucciones de caché. El resto de las rutas sigue en la web del cliente. En **Conectar sitio web**, publica el catálogo y agrega su URL JSON a la sección de productos de la página, como se muestra más adelante.

Antes de publicar con autorización del cliente, comprueba en la vista previa que el dueño pueda iniciar sesión, editar un precio y verlo en la web, y que los datos sobrevivan a un reinicio. Genera un respaldo con `npm run oficio:db -- respaldar <ruta-nueva>` y prueba su restauración en una ruta separada. Entrega al dueño su enlace `/admin`, su cuenta y la ubicación de los respaldos.

## Ejecutar con cuentas y SQLite

Para iniciar una instalación local con cuentas, configura `PANEL_ACCOUNTS` con el secreto de arranque. En este ejemplo de PowerShell, sustituye `TU-CLAVE-DE-12-O-MAS-CARACTERES` antes de ejecutar el servidor.

```powershell
$env:PANEL_ACCOUNTS='[{"user":"admin","password":"TU-CLAVE-DE-12-O-MAS-CARACTERES","role":"admin","businesses":["mercado","barberia"]}]'
npm start
```

| Rol en el negocio | Alcance |
| --- | --- |
| `admin` | Configuración, edición y exportación del negocio |
| `editor` | Edición de los módulos habilitados |
| `reader` | Consulta de los módulos habilitados |

Al arrancar, Oficio inicializa o migra la base. `PANEL_ACCOUNTS` se usa una sola vez, mientras la tabla de usuarios está vacía. Las cuentas y sus roles quedan guardados en SQLite. Tras practicar un inicio de sesión, puedes retirar el secreto de arranque y reiniciar con la misma base. Cambiar esa variable después de la inicialización no cambia las contraseñas ni los roles existentes.

## Despliegue con disco persistente

Publica el backend SQLite en **un proceso de Node.js de larga duración con un disco persistente**, por ejemplo una VM o un servicio de Render con disco. Ejecuta `npm start` y monta el volumen antes de arrancar. Para SQLite y sesiones en memoria, utiliza una sola instancia de la aplicación. [Discos persistentes de Render](https://render.com/docs/disks)

La demo puede quedarse como sitio estático en Vercel o GitHub Pages. Vercel Functions tiene un sistema de archivos de solo lectura y usa `/tmp` como espacio temporal. Para conservar cuentas y cambios del catálogo entre reinicios con este backend, usa el servidor con disco persistente. [Sistema de archivos de Vercel Functions](https://vercel.com/docs/functions/runtimes#file-system-support)

| Variable | Configuración |
| --- | --- |
| `PANEL_DB` | Ruta absoluta dentro del volumen, por ejemplo `/var/data/oficio/panel.sqlite`. El servidor local usa `data/panel.db` por defecto. |
| `PANEL_SECURE_COOKIE` | `1` cuando los usuarios acceden por HTTPS. |
| `PORT` | Puerto HTTP interno. Usa el que asigna el proveedor o deja `3000` para una VM con proxy local. |
| `HOST` | `127.0.0.1` detrás de un proxy en la misma máquina. En contenedores o plataformas que necesitan alcanzar el proceso, usa `0.0.0.0`. |
| `PANEL_ACCOUNTS` | Secreto de arranque para inicializar una base sin usuarios. |

Ejemplo para un servicio con disco montado en `/var/data` y HTTPS terminado por la plataforma:

```sh
export PANEL_DB=/var/data/oficio/panel.sqlite
export PANEL_SECURE_COOKIE=1
export HOST=0.0.0.0
export PORT=10000
umask 077
npm start
```

Crea el directorio de la base con acceso de escritura para el usuario del proceso y acceso exclusivo para operadores autorizados. En Linux, usa permisos `0700` para el directorio y `0600` para la base y sus copias. En Windows, configura los permisos equivalentes con ACL. Mantén toda la base, sus archivos auxiliares de SQLite y los respaldos fuera de `public/` y del repositorio. Configura los secretos en el proveedor y conserva el encabezado `Host` público en el proxy para la validación del origen. Las sesiones duran hasta ocho horas, tienen un límite de 30 minutos de inactividad y se reinician con el proceso.

## Gestionar suscripciones

Ejecuta la utilidad en el servidor, desde una cuenta del sistema autorizada, con `PANEL_DB` apuntando a la **misma ruta absoluta que usa Oficio**. La utilidad exige que el archivo exista. Muestra el ID, el nombre, el plan, el estado, el vencimiento y la versión. No muestra credenciales ni modifica los registros del catálogo.

```sh
npm run oficio:db -- listar
npm run oficio:db -- ver mercado
npm run oficio:db -- actualizar mercado --plan pro --estado active --vence 2027-01-01T05:00:00Z
```

El último comando muestra los valores antes y después. Para guardarlos, repite la operación con `--aplicar` y la `--version` que devolvió la vista previa. Por ejemplo, si la versión era `7`:

```sh
npm run oficio:db -- actualizar mercado --plan pro --estado active --vence 2027-01-01T05:00:00Z --aplicar --version 7
```

Puedes cambiar solo uno de los campos. Los planes son `demo`, `basic` y `pro`. Los estados son `active` y `suspended`. `--vence sin-vencimiento` quita la fecha. Una fecha sin hora vence a las 00:00 UTC de ese día. Usa una hora terminada en `Z` para establecer el instante exacto. Si la versión cambió desde la vista previa, la utilidad rechaza la operación y puedes volver a consultar el negocio antes de aplicarla.

## Respaldar y restaurar

Antes de migrar o hacer cambios administrativos, genera un respaldo en un directorio privado que exista. Usa un nombre nuevo en cada ejecución.

```sh
npm run oficio:db -- respaldar /var/data/oficio/backups/oficio-2026-12-09.sqlite
```

La utilidad usa el respaldo en línea de SQLite, comprueba la integridad y publica la copia terminada con permisos de archivo privados en sistemas POSIX. Requiere un sistema de archivos con soporte de enlaces duros y conserva cualquier archivo que ya exista en el destino. Conserva además una copia cifrada fuera del volumen y limita su acceso. El respaldo incluye datos del negocio y hashes de contraseñas. [API de respaldo de Node.js](https://nodejs.org/download/release/latest-v24.x/docs/api/sqlite.html#sqlitebackup-sourcedb-path-options)

Para restaurar, valida primero una copia en un entorno separado. Detén Oficio, conserva la base actual y sus archivos auxiliares, y copia el respaldo verificado a una ruta limpia del volumen. Ajusta sus permisos, apunta `PANEL_DB` a esa ruta y arranca el servicio. Comprueba que puedes iniciar sesión y consultar un negocio antes de reabrir el acceso. No reutilices archivos `-wal`, `-shm` o `-journal` de la base anterior con la restaurada.

## Conectar la página de un cliente

En **Conectar sitio web**, configura el título, la descripción y los módulos visibles. En modo servidor, un administrador puede publicar el catálogo y obtener una URL de lectura que la página del cliente consume sin cookies. Al despublicarlo, el enlace anterior queda revocado. En la demo estática, puedes descargar `catalogo-publico.json` para integrarlo como un archivo.

```js
const response = await fetch(urlDelCatalogo, { credentials: 'omit' });
if (!response.ok) throw new Error('Catálogo no disponible');
const { catalog } = await response.json();
for (const item of catalog?.items ?? []) {
  const row = document.createElement('li');
  row.textContent = item.name;
  document.querySelector('#catalogo').append(row);
}
```

El JSON público contiene los módulos seleccionados y sus registros activos. Publica direcciones y campos personalizados solo cuando deban aparecer en la web del cliente.

## Pruebas y estructura

```sh
npm test
```

- `server.js` inicia el servidor en modo demostración o autenticado.
- `src/` contiene SQLite, autenticación y las utilidades HTTP.
- `public/` contiene la interfaz, el modelo y el acceso a datos del navegador.
- `scripts/oficio-db.js` administra las suscripciones y genera respaldos.
- `test/` verifica rutas, permisos, persistencia, revocación del catálogo y bloqueo por suscripción.
