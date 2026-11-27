# Oficio

[**Abrir Oficio en Vercel**](https://panel-modular.vercel.app/) · [Demo en GitHub Pages](https://juancamiloorozg-design.github.io/panel-modular/)

Panel administrativo configurable para negocios que manejan catálogos de productos o servicios. Incluye dos espacios ficticios, Mercado Raíz y Distrito Barber, para mostrar las diferencias entre una tienda y una barbería con el mismo código.

## Funcionalidades

- Resumen con conteos del catálogo, promociones y sedes.
- Identidad editable con nombre, color, logo por URL HTTPS y datos de contacto.
- Módulos opcionales y catálogo con nombre configurable y un campo adicional, por ejemplo unidad de venta o duración.
- Búsqueda por texto, filtro de estado y gestión de registros.
- Roles de administrador, editor y solo lectura en modo servidor, con acceso limitado a los espacios que se asignen a cada cuenta.

## Probar la demo

Requiere Node.js 24 o superior. No hay dependencias externas.

```bash
npm start
```

Abre http://127.0.0.1:3000. Prueba cambiar de negocio y luego entra en **Configuración**. Los cambios de la demo se guardan en el navegador. También puedes publicar la carpeta `public/` en un alojamiento estático como GitHub Pages.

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

El servidor inicializa los dos espacios de ejemplo y guarda los cambios en `data/panel.db`. Usa `PANEL_DB` para elegir otra ruta. Las cuentas y los espacios iniciales se definen en la configuración del servidor y el código, respectivamente. Las sesiones duran ocho horas y se reinician con el proceso. Para un despliegue con cuentas, sirve la aplicación detrás de HTTPS, configura `PANEL_SECURE_COOKIE=1` y usa un volumen persistente para la base de datos.

## Pruebas

```bash
npm test
```

Las pruebas cubren el arranque de la demo, los permisos por rol y espacio, la validación y persistencia de cambios y el control de versiones de los registros.

## Estructura

- `public/` contiene la interfaz y el modelo compartido.
- `server.js` sirve la demo y habilita la API autenticada al configurar cuentas.
- `test/` contiene las pruebas de integración.
