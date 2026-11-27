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

Abre http://127.0.0.1:3000. Prueba cambiar de negocio y luego entra en **Configuración**. Los cambios de la demo se guardan en el navegador. Usa datos ficticios en la demo pública. También puedes publicar la carpeta `public/` en un alojamiento estático como GitHub Pages.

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
- `server.js` sirve la demo y habilita la API autenticada al configurar cuentas.
- `test/` contiene las pruebas de integración.
