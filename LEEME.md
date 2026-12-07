# Orange Domotics — Servidor local (Node.js + SQLite)

Sistema de gestión que corre en tu propio servidor. Reaprovecha las
pantallas originales; el backend es Node + Express + SQLite.

## Estructura
- `server.js`   — servidor y toda la lógica (API).
- `db.js`       — base de datos SQLite (esquema + datos iniciales).
- `datos.db`    — la base de datos (se crea sola al arrancar). **Respaldo = copiar este archivo.**
- `public/`     — las pantallas (login, inicio, almacen, etc.) + `gas-shim.js`.

## 1. Contenedor en Proxmox
Crea un contenedor **LXC con Ubuntu 24.04** (2 vCPU, 2 GB RAM, 8 GB disco sobra).
Entra por consola y actualiza:
```
apt update && apt upgrade -y
```

## 2. Instalar Node.js 20
```
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt install -y nodejs
node -v      # debe decir v20.x
```

## 3. Copiar el proyecto y arrancar
Sube esta carpeta al contenedor (por ejemplo a /opt/orange). Dentro:
```
cd /opt/orange
npm install
npm start
```
Verás: `Orange Domotics local en http://localhost:3000`
Y en consola el usuario inicial: **rodolfo / admin123** (cámbialo pronto).

Pruébalo desde una PC en la misma red: `http://IP-DEL-CONTENEDOR:3000`

## 4. Dejarlo corriendo siempre (servicio)
Con PM2 arranca solo aunque reinicies el servidor:
```
npm install -g pm2
pm2 start server.js --name orange
pm2 save
pm2 startup     # copia y ejecuta la línea que te muestre
```

## 5. Acceso desde fuera de la oficina (Cloudflare Tunnel)
Da HTTPS y una URL pública **sin abrir puertos**. Además, el HTTPS es
**necesario para que la cámara (escáner) y el dictado por voz funcionen en celulares.**
```
# instalar cloudflared
curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 -o /usr/local/bin/cloudflared
chmod +x /usr/local/bin/cloudflared

# prueba rápida (URL temporal)
cloudflared tunnel --url http://localhost:3000
```
Para una URL fija con tu dominio, crea una cuenta gratis en Cloudflare,
`cloudflared tunnel login`, crea un túnel y apúntalo a `http://localhost:3000`.

## 6. Primeros pasos dentro del sistema
1. Entra con **rodolfo / admin123**.
2. Ve a **Personal**, edita tu usuario y **cambia la contraseña**.
3. Da de alta tu equipo (cada quien con su usuario y contraseña).
4. Carga **Clientes** (con sus direcciones), **Proveedores** y **Productos**.
5. Empieza a registrar **órdenes** y **reportes**.

## 7. Respaldo
Copia el archivo `datos.db` a un lugar seguro (o prográmalo con cron).
Es toda tu información en un solo archivo.

## Notas
- Cambia el usuario/estatus desde el módulo Personal.
- La generación de PDF de reportes queda pendiente para una siguiente versión
  (hoy el reporte se guarda y se consulta; el PDF lo agregamos con una librería).
