# Servidor de salas

Un solo archivo para [Bun](https://bun.sh), sin dependencias ni base de datos. No guarda nada: ni nombres, ni voz, ni partidas.

```
bun server/index.js      # escucha en 127.0.0.1:3007, ruta /skitch
bun server/prueba.js     # prueba completa, en un puerto aparte
```

Variables: `PORT` (3007), `HOST` (127.0.0.1), `RUTA` (/skitch), `ORIGENES` (páginas que pueden conectarse, separadas por comas; por defecto `https://seip25.github.io`). `http://localhost` siempre puede.

## En un VPS con nginx y HTTPS

`instalar.sh` hace todo: se copia junto a `index.js` y se corre como root (`bash instalar.sh`). Revisa el puerto, guarda copia de la configuración de nginx, agrega el servicio y la ruta, comprueba, y si algo falla deja nginx como estaba. Sirve también para actualizar. Variables: `DOMINIO` y `PORT`.

A mano son estos pasos:

1. Copiar `server/index.js` a `/opt/skitch/index.js`.
2. Servicio `/etc/systemd/system/skitch-salas.service` (`which bun` dice la ruta de Bun):

```
[Unit]
Description=Salas de Skitch Storm
After=network.target

[Service]
ExecStart=/usr/local/bin/bun /opt/skitch/index.js
Environment=PORT=3007
DynamicUser=yes
Restart=always
MemoryMax=300M

[Install]
WantedBy=multi-user.target
```

3. Dentro del `server { listen 443 ssl; … }` que ya existe, sin tocar lo demás:

```
location /skitch {
    proxy_pass http://127.0.0.1:3007;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_read_timeout 120s;
    proxy_buffering off;
}
```

4. `systemctl daemon-reload && systemctl enable --now skitch-salas`, y `nginx -t && systemctl reload nginx`.
5. Comprobar: `https://EL-DOMINIO/skitch/salud` responde `{"ok":true,…}`.

`DynamicUser` corre el servicio con un usuario sin permisos: Bun tiene que estar en una carpeta que ese usuario pueda leer (no dentro de `/root`).
