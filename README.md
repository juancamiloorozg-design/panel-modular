# Oficio

Panel administrativo configurable para negocios.

[**Abrir Oficio en Vercel**](https://panel-modular.vercel.app/) · [Demo en GitHub Pages](https://juancamiloorozg-design.github.io/panel-modular/)

La demo incluye dos espacios ficticios, Mercado Raíz y Distrito Barber, para mostrar las diferencias entre una tienda y una barbería con el mismo código.

## Funcionalidades

- Resumen con conteos del catálogo, promociones y sedes.
- Identidad editable con nombre, color, logo por URL HTTPS y datos de contacto.
- Módulos opcionales y catálogo con nombre configurable y hasta tres campos adicionales, por ejemplo unidad de venta o duración.
- Creación de negocios con plantillas de tienda, servicios, taller o en blanco.
- Búsqueda por texto, filtro de estado, gestión de registros y exportación JSON del espacio activo.
- Roles de administrador, editor y solo lectura en modo servidor, con acceso limitado a los espacios que se asignen a cada cuenta.

## Probar la demo

Requiere Node.js 24 o superior. No hay dependencias externas.

```bash
npm start
```

Abre http://127.0.0.1:3000. Prueba cambiar de negocio y luego entra en **Configuración**. Los cambios de la demo se guardan en el navegador. Usa datos ficticios en la demo pública. La rama principal contiene la edición estática para GitHub Pages.

## Ejecutar con cuentas y SQLite

Define las cuentas mediante `PANEL_ACCOUNTS` y ejecuta `npm start`. Este ejemplo de PowerShell usa una contraseña ilustrativa que debes sustituir antes de crear tu cuenta.

```powershell
$env:PANEL_ACCOUNTS='[{"user":"admin","password":"CAMBIA-ESTA-CLAVE","role":"admin","businesses":["mercado","barberia"]}]'
npm start
```

| Rol | Alcance dentro de los espacios asignados |
| --- | --- |
| `admin` | Configuración y edición de módulos habilitados |
| `editor` | Edición de módulos habilitados |
| `reader` | Consulta de módulos habilitados |

El servidor inicializa los dos espacios de ejemplo y guarda los cambios en `data/panel.db`. Usa `PANEL_DB` para elegir otra ruta. Las cuentas y los espacios iniciales se definen en la configuración del servidor y el código, respectivamente. Cada espacio nuevo del modo servidor queda asociado a la cuenta que lo creó. Las sesiones duran hasta ocho horas, caducan tras 30 minutos de inactividad y se reinician con el proceso. El proxy debe conservar el encabezado Host original para que la API pueda comprobar el origen. Para un despliegue con cuentas, sirve la aplicación detrás de HTTPS, configura `PANEL_SECURE_COOKIE=1` y usa un volumen persistente para la base de datos.

## Pruebas

```bash
npm test
```

Las pruebas cubren el arranque de la demo, los permisos por rol y espacio, la validación y persistencia de cambios y el control de versiones de los registros.

## Estructura

- `public/` contiene la interfaz y el modelo compartido.
- `server-local.js` sirve la demo y habilita la API autenticada al configurar cuentas.
- `test/` contiene las pruebas de integración.

## Conectar la página de un cliente

En **Conectar sitio web**, configura el título, la descripción y los módulos que quieres mostrar. La vista previa aplica el logo y color del negocio. Si alojas el servidor de Oficio bajo HTTPS, un administrador puede activar la publicación y obtener una URL de lectura que no necesita cookies ni claves de acceso adicionales. Al desactivarla, esa URL queda revocada.

En un sitio estático, descarga `catalogo-publico.json` y súbelo como cualquier otro archivo del sitio. Con el servidor de Oficio, usa la URL de lectura para recibir los cambios guardados en el panel. En cualquier caso, la web del cliente decide cómo representar los datos.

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

El JSON público contiene solo los módulos habilitados y los registros activos. Excluye cuentas, datos de sesión, correos y teléfonos internos. Publica direcciones y campos personalizados únicamente cuando deban aparecer en la web del cliente. La demo en Vercel permite previsualizar y exportar un archivo JSON, y la sincronización requiere el modo servidor.


## Piloto alojado con Supabase

El piloto usa el mismo panel con cuentas de correo verificadas y almacenamiento PostgreSQL. Usa un proyecto reservado para Oficio. Aplica la migración `supabase/migrations/202611270001_oficio_pilot.sql` antes de iniciar el servidor. El esquema privado almacena negocios y miembros. Solo el servidor llama las funciones PostgreSQL usando la clave secreta. La identidad del usuario se comprueba con Supabase Auth antes de cada operación administrativa.

Configura estas variables en el servidor, sin incluir valores reales en Git:

| Variable | Uso |
| --- | --- |
| `SUPABASE_URL` | URL HTTPS del proyecto |
| `SUPABASE_PUBLISHABLE_KEY` | Clave publicable de Supabase Auth |
| `SUPABASE_SECRET_KEY` | Clave secreta, reservada al servidor |
| `OFICIO_ORIGIN` | Dominio exacto del piloto, por ejemplo https://oficio-piloto.example |
| `OFICIO_PILOT_EMAILS` | Correos permitidos en el piloto separados por coma. Si se omite, el registro queda abierto |
| `HOST`, `PORT` | Dirección y puerto del servidor Node. Usa 0.0.0.0 cuando el alojamiento lo requiera |

Activa la confirmación de correo y configura el dominio del servidor como Site URL. La recuperación funciona con la plantilla predeterminada de Supabase usando PKCE. Solicita el enlace desde Oficio y ábrelo en el mismo navegador. Si habilitas SMTP propio, puedes usar estas plantillas alternativas:

- Confirmar registro: `{{ .SiteURL }}/#type=signup&token={{ .TokenHash }}`
- Recuperar contraseña: `{{ .SiteURL }}/#type=recovery&token={{ .TokenHash }}`

Ejecuta `npm run start:hosted` detrás de HTTPS. El servidor guarda solo el token de acceso en una cookie HttpOnly con vigencia máxima de una hora. El modo demo existente se inicia con `npm start`. En el piloto, cada usuario crea su propio negocio. Los roles de miembros están modelados en la base de datos y todavía se asignan fuera de la interfaz. El registro de facturación permite administración manual del estado en la base de datos; el cobro automático queda pendiente.

Cuando se publica un catálogo, el panel entrega la URL de datos y un fragmento HTML para insertar una lista básica en el sitio del cliente. El cliente también puede consumir la URL desde su propio diseño. Para el piloto, valida un cambio de precio entre dos navegadores, permisos entre dos cuentas y restauración de un respaldo antes de conectar una tienda real.

### Integración con Vercel

Usa un proyecto dedicado, con raíz del repositorio (`.`), preset Node y rama de producción `oficio-piloto`. En ese proyecto, el servidor devuelve 503 hasta recibir la configuración de Supabase, el origen HTTPS exacto y al menos un correo permitido para el piloto. Guarda la clave secreta únicamente como variable sensible de producción. En Supabase, configura el mismo dominio en Auth → URL Configuration antes de probar el registro.


## Entrega independiente por negocio

Usa esta rama como base para una copia privada por cliente o para un proyecto de Vercel del cliente con acceso al repositorio. Despliega una instancia de Oficio por negocio, con un proyecto Supabase exclusivo. El cliente administra sus cuentas de Vercel y Supabase, su facturación y sus respaldos. Cada copia tiene un despliegue y una base propios.

1. Crea el proyecto de Supabase bajo la organización del cliente. Aplica todas las migraciones de `supabase/migrations` en orden. En Supabase Auth, configura la URL del panel de ese cliente y prueba confirmación de correo y recuperación.
2. En el proyecto de Oficio del cliente en Vercel, configura `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `OFICIO_ORIGIN`, `OFICIO_PILOT_EMAILS` y `OFICIO_INTEGRATION_EMAIL`. Sirve la aplicación por HTTPS. Usa el correo empresarial del responsable de la integración en `OFICIO_INTEGRATION_EMAIL`. La gestión de la conexión requiere un correo verificado que coincida con este valor y un rol de administrador en el negocio. Si se omite el correo de integración, esa sección queda deshabilitada. Guarda las claves únicamente como variables del proyecto y evita reutilizarlas entre clientes.
3. Arranca el panel, crea o migra el espacio del cliente y prueba sus accesos. Si es un traslado, toma un respaldo, migra solo los datos del negocio y asigna cada membresía a su cuenta en el Supabase nuevo. Si se crean cuentas nuevas, entrega el acceso por el flujo de autenticación del cliente. Comprueba catálogo, promociones y sedes, así como los permisos por rol, antes de cambiar la conexión de la tienda.
4. Publica el catálogo desde el panel nuevo. Configura en la tienda el origen de ese panel, su enlace de publicación y el acceso por `/admin`. En Carnecol corresponden a `OFICIO_ORIGIN` y `OFICIO_PILOTO_CATALOGO_URL`. Prueba con la URL de Vercel antes de asignar el dominio oficial.
5. Verifica recuperación, exportación de datos y un cambio de catálogo en la tienda. Conserva el respaldo y el despliegue anterior hasta completar la validación. Revoca el acceso temporal del integrador y, cuando el negocio confirme la entrega, retira la conexión antigua.
