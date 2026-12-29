#!/bin/bash
# Instala o actualiza las salas de Skitch Storm en un VPS con systemd, nginx y HTTPS ya andando. Se corre como root, junto a index.js.
# Sólo agrega: /opt/skitch, el servicio skitch-salas y la ruta /skitch del dominio. Si algo falla, deja nginx como estaba.
set -u
DOMINIO="${DOMINIO:-vps-5161722-x.dattaweb.com}"; PORT="${PORT:-3007}"; ACA="$(cd "$(dirname "$0")" && pwd)"
DIR=/opt/skitch; UNIDAD=/etc/systemd/system/skitch-salas.service; COPIA="/root/respaldo-skitch-$(date +%Y%m%d-%H%M%S)"
corta() { echo "NO SE INSTALÓ: $*"; exit 1; }
# Lo que contesta una ruta del dominio pidiendo un WebSocket (101 = anda).
ruta() { curl -sk -m 4 --http1.1 -o /dev/null -w '%{http_code}' -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' -H 'Origin: https://seip25.github.io' "https://$DOMINIO$1"; }

echo "1/4 Revisando"
[ "$(id -u)" = 0 ] || corta "hay que correrlo como root"
for x in nginx systemctl python3 curl ss; do command -v $x >/dev/null || corta "falta $x"; done
[ -f "$ACA/index.js" ] || corta "falta index.js"
nginx -t 2>/dev/null || corta "nginx ya tenía un error en su configuración (ver: nginx -t)"
if ! systemctl is-active -q skitch-salas && ss -ltnH "sport = :$PORT" | grep -q .; then corta "el puerto $PORT lo usa otro programa"; fi
BUN=""; for b in "$(command -v bun)" /usr/local/bin/bun /root/.bun/bin/bun $(ls -d /home/*/.bun/bin/bun 2>/dev/null); do [ -n "$b" ] && [ -x "$b" ] && BUN="$(readlink -f "$b")" && break; done
[ -n "$BUN" ] || corta "no encontré Bun en este servidor"
ANTES="$(ruta /ws)"; echo "    Bun: $BUN $("$BUN" --version) · puerto $PORT libre o nuestro · game-armas (/ws) contesta $ANTES"

# Busca el bloque «server» con HTTPS del dominio. Modo «mira»: dice cuál es. Modo «pone»: agrega la ruta antes de su llave final.
cat > "$ACA/ruta.py" <<'PY'
import re, sys
modo, dominio, puerto = sys.argv[1:4]
todo = sys.stdin.buffer.read().decode('utf8', 'surrogateescape')  # lo que da nginx -T
def limpio(t):  # tapa comentarios y textos entre comillas sin mover las posiciones
    return re.sub(r'"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'|(?<!\S)#[^\n]*', lambda m: ' ' * len(m[0]), t)
hallados = []
for f in dict.fromkeys(re.findall(r'^# configuration file (.+):\r?$', todo, re.M)):
    t = open(f, encoding='utf8', errors='surrogateescape', newline='').read(); l = limpio(t)
    for m in re.finditer(r'(?<![\w$])server\s*\{', l):
        n, i = 1, m.end()
        while n and i < len(l): n += (l[i] == '{') - (l[i] == '}'); i += 1
        b = l[m.end():i - 1]; nombres = ' '.join(re.findall(r'server_name\s+([^;]+);', b)).split()
        if re.search(r'listen\s[^;]*\b443\b', b): hallados.append((f, i - 1, dominio in nombres, bool(re.search(r'location\s[^{]*/ws\b', b)), bool(re.search(r'location\s[^{]*/skitch\b', b))))
buenos = [h for h in hallados if h[2]] or [h for h in hallados if h[3]]
if len(buenos) > 1: buenos = [h for h in buenos if h[3]] or buenos
if len(buenos) != 1: sys.exit(f'esperaba un solo sitio HTTPS para {dominio} y hay {len(buenos)}')
f, fin, _, _, ya = buenos[0]
if modo == 'mira': print(('ya ' if ya else 'falta ') + f); sys.exit()
if ya: sys.exit()
t = open(f, encoding='utf8', errors='surrogateescape', newline='').read()
nuevo = f'''
    # Salas de Skitch Storm
    location ^~ /skitch {{
        proxy_pass http://127.0.0.1:{puerto};
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_read_timeout 120s;
        proxy_buffering off;
    }}
'''
open(f, 'w', encoding='utf8', errors='surrogateescape', newline='').write(t[:fin].rstrip(' \t') + nuevo + t[fin:])
PY
SITIO="$(nginx -T 2>/dev/null | python3 "$ACA/ruta.py" mira "$DOMINIO" "$PORT" 2>&1)" || corta "$SITIO"
ARCHIVO="$(readlink -f "${SITIO#* }")"; echo "    nginx: ${SITIO#* }"

echo "2/4 Servicio"
mkdir -p "$COPIA" "$DIR" || corta "no pude crear las carpetas"
cp -p "$ARCHIVO" "$COPIA/nginx.conf" || corta "no pude guardar la copia de nginx"
[ -f "$DIR/index.js" ] && cp -p "$DIR/index.js" "$COPIA/index.js"; [ -f "$UNIDAD" ] && cp -p "$UNIDAD" "$COPIA/servicio"
# El servicio corre sin permisos y no puede leer /root ni /home: si Bun está ahí, usa una copia propia.
case "$BUN" in /root/*|/home/*) install -m 755 "$BUN" "$DIR/bun.nuevo" && mv -f "$DIR/bun.nuevo" "$DIR/bun" && BUN="$DIR/bun" || corta "no pude copiar Bun";; esac
install -m 644 "$ACA/index.js" "$DIR/index.js" || corta "no pude copiar el servidor"; chmod 755 "$DIR"
cat > "$UNIDAD" <<U
[Unit]
Description=Salas de Skitch Storm
After=network.target

[Service]
ExecStart=$BUN $DIR/index.js
WorkingDirectory=$DIR
Environment=PORT=$PORT
DynamicUser=yes
Restart=always
RestartSec=2
MemoryMax=300M

[Install]
WantedBy=multi-user.target
U
atras_servicio() {
  journalctl -u skitch-salas -n 15 --no-pager 2>/dev/null
  if [ -f "$COPIA/servicio" ]; then cp -p "$COPIA/servicio" "$UNIDAD"; cp -p "$COPIA/index.js" "$DIR/index.js"; systemctl daemon-reload; systemctl restart skitch-salas
  else systemctl disable --now skitch-salas 2>/dev/null; rm -f "$UNIDAD"; systemctl daemon-reload; fi
}
systemctl daemon-reload; systemctl enable -q skitch-salas; systemctl restart skitch-salas
BIEN=""; for i in 1 2 3 4 5 6 7 8 9 10; do sleep 1; curl -sf -m 2 "http://127.0.0.1:$PORT/skitch/salud" >/dev/null && BIEN=1 && break; done
[ -n "$BIEN" ] || { atras_servicio; corta "el servidor de salas no arrancó. nginx no se tocó"; }
echo "    andando en 127.0.0.1:$PORT"

echo "3/4 Ruta en nginx"
atras_nginx() { cp -p "$COPIA/nginx.conf" "$ARCHIVO"; nginx -t 2>/dev/null && systemctl reload nginx; }
if [ "${SITIO%% *}" = falta ]; then
  nginx -T 2>/dev/null | python3 "$ACA/ruta.py" pone "$DOMINIO" "$PORT" || { atras_nginx; corta "no pude agregar la ruta. nginx quedó como estaba"; }
  nginx -t 2>"$ACA/error" || { cat "$ACA/error"; atras_nginx; corta "nginx no aceptó el cambio. Quedó como estaba"; }
  systemctl reload nginx || { atras_nginx; corta "nginx no se pudo recargar. Quedó como estaba"; }
  sleep 1
else echo "    ya estaba"; fi

echo "4/4 Comprobando"
AHORA="$(ruta /skitch)"; ARMAS="$(ruta /ws)"
if [ "$ARMAS" != "$ANTES" ]; then atras_nginx; corta "game-armas cambió de $ANTES a $ARMAS. nginx quedó como estaba"; fi
[ "$AHORA" = 101 ] || { atras_nginx; corta "/skitch contestó $AHORA y no 101. nginx quedó como estaba"; }
echo "LISTO: /skitch anda (101) y game-armas sigue igual ($ARMAS). Copia de lo anterior en $COPIA"
