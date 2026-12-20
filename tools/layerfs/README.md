# LayerFS en crm-home

Integración de [LayerFS](https://layerfs.ai) (Ephemeral-AI-Lab) para trabajar con el repo
desde ramas/branches isolated, sin tocar el working tree.

## Qué resuelve

- **Store local** con toda la historia del proyecto (commits, branches, layers) — un solo SQLite.
- **Workspaces efímeros**: cada comando corre en un sandbox container (API Docker Engine:
  en esta máquina **Kiri**) con el árbol completo (incluye `node_modules`), sin instalar
  nada y sin tocar tu working tree.
- **Rewind**: cada commit es un checkpoint; podés forkear desde cualquier punto.
- **Agentes en paralelo** sobre branches distintos, con conflicto explícito si tocan el mismo archivo.

## Requisitos

| Requisito | Estado en esta máquina (2026-12-20) |
| --- | --- |
| Linux + un solo kernel (Store local) | ✓ |
| Store en ext4/xfs/btrfs **local** | ✓ (volumen en `/`, btrfs) |
| **Kiri** (motor de sandboxes, socket `/run/kiri/docker.sock`) | ✓ 0.3.3 (actualizado desde 0.3.1 el 2026-12-20), engine `running` |
| Volumen plano `layerfs-crm-home` en Kiri | ✓ **migrado 2026-12-20**: `kiri volume create` + Store copiado con `sqlite3 … ".backup …"` a `/var/lib/kiri/volumes/layerfs-crm-home/_data` (integrity_check ok, root:root 0700/0600). La copia en el Docker plano queda **stale/abandonada**. |
| Imagen sandbox `layerfs-crm-runtime` (node + bun + rust + chromium) | ✓ **cargada en Kiri 2026-12-20** con `docker -c default save layerfs-crm-runtime:latest \| kiri load`. Kiri **re-identifica** la imagen: su ID quedó `sha256:db09ff1ddc022693b0cb475a769f1155e13ef2481ef4ba2b8d564e282244ac06` (adentro: node 24.21.0 + bun 1.4.4 + cargo 1.85.1 + chromium + git). El digest fuente `sha256:1254f396…` **no resuelve en Kiri** (404); `LAYERFS_IMAGE` lleva el ID que da Kiri. |
| Daemon Linux compilado | ✓ `/home/enri/layerfs-1.x/daemon/layerfs-daemon` (LayerFS 1.x, glibc ≤ 2.34, sin OpenSSL). **No** sirve el debug de `~/layerfs/target/debug/…` (glibc 2.39 + OpenSSL 4 → muere en el contenedor con `libssl.so.4`), ni el bundle 2.0 de `~/layerfs/target/bundle/…` (rechaza el setup 1.x con `daemon I/O: private config fields`). El viejo `~/layerfs/daemon/layerfs-daemon` no existe. |
| **`workspace exec` en Kiri** | ✗ **bloqueado (protocolo), verificado en 0.3.1 y 0.3.3**: Kiri responde el `101` de `POST /exec/{id}/start` con `Content-Type: application/vnd.docker.raw-stream` (siempre, aun con `Tty:false` y payload multiplexado), y el cliente Docker del engine LayerFS 1.x exige `application/vnd.docker.multiplexed-stream` → `Protocol("Engine upgrade framing")`. `sandbox.create` y `workspace.mount` sí funcionan en Kiri. Ver "Kiri 0.3.x: incompatibilidad de exec". |
| Node ≥ 20 | ✓ 26 |
| Rust (para el addon nativo) | ✓ |
| Checkout de LayerFS | `~/tools/layerfs` — LayerFS **1.x** (commit `caebd26`, oct 2026: `api/agent` + `target/release/liblayerfs_node.so`). Ojo: `~/layerfs` es LayerFS **2.0.0** (commit `4ae22f3`, dic 2026: `api/node`, sin addon compilado, API JS distinta). |
| Otro motor en la máquina | Docker Engine plano en `/var/run/docker.sock` (29.7.2): guarda la copia vieja del Store (stale) y la imagen fuente; los sandboxes **no** corren ahí |

> **El proyecto NO se mueve.** `init` leyó el árbol una vez desde el checkout del disco
> externo (`/run/media/enri/DISCO DURO/crm-home/crm`, NTFS/fuseblk como *fuente*);
> después `LAYERFS_SOURCE` se re-apuntó al worktree vivo (`/home/enri/work/crm-home`) y
> **LayerFS nunca escribe la carpeta del repo después del init** (ver "Semántica de
> publish" abajo).

## Motor: Kiri, no Docker (esta máquina)

El pedido (D9) y `lf.env` fijan **Kiri** como motor de los sandboxes:

- `LAYERFS_DOCKER=/run/kiri/docker.sock` — la API Docker-compatible de Kiri (0.3.3).
  Actualizado 2026-12-20 desde 0.3.1 (paquete `kiri-bin` de AUR + `systemctl restart kiri`;
  los contenedores de usuario `crm-home-postgres`/`crm-home-mailpit` tienen
  `restart=no` y hubo que `docker -c kiri start` tras el reinicio; `kiri-k8s` volvió solo).
  `/var/run/docker.sock` (Docker Engine plano) es **otro** motor y no se usa para
  `lf run`.
- Los **volúmenes de Kiri viven en otro lado**: `/var/lib/kiri/volumes/<name>/_data`
  (en el Docker plano es `/var/lib/docker/volumes/<name>/_data`). Son namespace
  distintos: un volumen creado en Docker no existe para Kiri y viceversa.
- Las **imágenes** también son stores distintos (`kiri images` vs `docker images`).
- Kiri acepta los requisitos del daemon de LayerFS (CAP_SYS_ADMIN, `/dev/fuse`,
  mount dentro del contenedor: verificado).

### Migración a Kiri (hecha 2026-12-20)

El Store vivía en el volumen `layerfs-crm-home` del **Docker plano** y Kiri no tenía
volumen: el engine exige el volumen antes de crear el container (`GET
/v1.54/volumes/layerfs-crm-home` → `404 "get layerfs-crm-home: no such volume"`).
Migrado a Kiri (D9, Opción A):

```bash
kiri volume create layerfs-crm-home
# Store copiado con `sqlite3 … ".backup …"` (no `cp`: el Store corre synchronous=OFF)
sqlite3 /var/lib/docker/volumes/layerfs-crm-home/_data/global/store.sqlite \
  ".backup '/var/lib/kiri/volumes/layerfs-crm-home/_data/global/store.sqlite'"
cp -a /var/lib/docker/volumes/layerfs-crm-home/_data/crm-home \
      /var/lib/kiri/volumes/layerfs-crm-home/_data/crm-home
# root:root, dirs 0700, archivos 0600 (lo que exige el SDK)
# y en lf.env: LAYERFS_HOME=/var/lib/kiri/volumes/layerfs-crm-home/_data
#               LAYERFS_IMAGE=sha256:db09ff1d… (ID que le asignó Kiri a la runtime)
```

Verificado: `PRAGMA integrity_check` = `ok`; `./lf status`, `./lf fs read main /AGENTS.md`
y `./lf sync --dry-run` funcionan contra el Store migrado. La copia del Docker plano
queda **stale y abandonada** (su contenido se reproduce desde disco con `lf sync`).

### Kiri 0.3.x: incompatibilidad de exec (bloqueo abierto, verificado 0.3.1 y 0.3.3)

Con la migración hecha, `lf run` ya crea el sandbox en Kiri, sube y arranca el daemon
y monta el workspace (`sandbox.create` + `workspace.mount` OK). Falla en
`workspace.exec`:

```
Failed: StartFailure { …, request: ExecRequest { …, directory: "/workspaces/1", … },
  transfer: WireFailure { status: Some(101), cause: Protocol("Engine upgrade framing"), … } }
```

Evidencia (sonda HTTP cruda contra cada socket; mismo resultado en Kiri 0.3.1 y 0.3.3):

| Motor | `POST /v1.54/exec/{id}/start` (Tty=false) |
| --- | --- |
| Docker Engine 29.x (`/var/run/docker.sock`) | `HTTP/1.1 101 UPGRADED` + `Content-Type: application/vnd.docker.multiplexed-stream` |
| Kiri 0.3.3 (`/run/kiri/docker.sock`) | `HTTP/1.1 101 UPGRADED` + `Content-Type: application/vnd.docker.raw-stream` (el payload igual es multiplexado: `\x01\0\0\0\0\0\0\x06HELLO\n`) |

`engine/crates/layerfs-sandbox/src/backend/docker/http.rs:513-523` (LayerFS 1.x) exige
`Content-Type: application/vnd.docker.multiplexed-stream` en todo `101` de upgrade; si
no, `Protocol("Engine upgrade framing")`. Kiri 0.3.x manda `raw-stream` siempre (el
literal está en el binario `/usr/bin/kiri`), así que **ningún ajuste de `lf.env` lo
arregla, y actualizar 0.3.1 → 0.3.3 no lo cambió**.

Salidas posibles (decisión fuera de `tools/layerfs/`):

1. **Pasar el tooling a LayerFS 2.0** (`~/layerfs`, commit 4ae22f3): sus binarios no
   usan el hijack de `docker exec` (no contienen `multiplexed-stream`/`raw-stream`),
   pero requiere compilar el addon JS 2.0 (`node api/scripts/native-addon.mjs`), reescribir
   `lf.mjs`/`lf` a la API 2.0 (`layerfs.client(...)`/familias) y probablemente re-init del Store.
2. **Volver a Docker plano para los sandboxes**: funciona con LayerFS 1.x (Docker manda
   `multiplexed-stream`), pero contradice el pedido "Kiri, no Docker" (D9).
3. **Esperar una versión de Kiri que emita el media type de Docker** y reintentar la sonda.

Nota de limpieza: cuando `workspace.exec` falla dentro de `lf run`, `lf run` ahora hace
el unmount con `discard` (reintentando mientras el kernel reporte `Busy`, porque el
proceso del exec fallido tarda un momento en irse) y cierra el sandbox. Si aun así el
kernel lo rechaza, imprime los dos comandos exactos para terminar a mano
(`./lf workspace unmount "<n>:<path>" --discard` y `./lf sandbox close <n>`).

## Topología del Store

El Store vive **dentro de un volumen plano** (`layerfs-crm-home`) del motor que use:

- Los sandboxes solo aceptan volumes *plain* (driver `local`, sin opciones) — un
  bind volume falla con `"exact plain local VM volume"`.
- Los contenedores lo montan en `/layerfs-store`; el daemon abre
  `/layerfs-store/global/store.sqlite` ahí adentro.
- En el host, el SDK abre el mismo archivo vía `$LAYERFS_HOME/global/store.sqlite`
  (corre como root, ver abajo). `LAYERFS_HOME` apunta desde 2026-12-20 a
  `/var/lib/kiri/volumes/layerfs-crm-home/_data`, el árbol del volumen de Kiri: host y
  sandbox leen el mismo archivo. (Antes apuntaba a `/var/lib/docker/volumes/...`; esa
  copia es la abandonada.)
- Bootstrap del volume (si hay que rehacerlo): copiá el contenido del Store con un
  contenedor efímero — ver los comentarios de `lf.env.example`.
- El Store se inicializó desde el checkout del disco externo (era web-v3). Después
  se re-apuntó `LAYERFS_SOURCE` al clone vivo y se corrió `./lf sync` para que el
  `main` del Store coincida con el working tree actual.

## Semántica de publish (clave)

`branch.publish(x)` hace que el head de `x` sea el **próximo Layer de `main`, dentro
 del Store**. No existe materialize/export en el SDK público: **LayerFS nunca escribe
la carpeta del repo** después del init. Para ver el estado de main: `./lf fs read main /ruta`.
Traer cambios del Store al disco de forma masiva queda como paso aparte (pendiente de
Definir si se necesita; el valor acá es el aislamiento + historial + sandbox).

## Modelo de permisos (importante)

El Store instalado queda `root:root 0700/0600` porque los daemons de los sandboxes lo
abren como root (el SDK chequea ownership del `LAYERFS_HOME` contra el euid y exige
mode 0700/0600). Por eso:

- el **init** (one-time) necesita `sudo` → pide tu password una vez;
- **todas** las operaciones corren como root: el wrapper re-ejecuta con `sudo -E`
  (helpers y llamadas crudas al CLI por igual). La regla es: si el Store es
  inaccesible o de otro uid → sudo. Bajo un dir `0700` de root, un usuario común
  ni siquiera puede `stat` el Store (EACCES) — eso también dispara el re-exec;
- para probar sin root: `LF_NO_SUDO=1` (solo funciona con un Store no-root);
- **nunca** `sudo ./lf <cmd>` directo: sin `-E`, `HOME` pasa a `/root` y se rompen
  las rutas del checkout. El wrapper hace `sudo -E` por vos.

## Uso

```bash
cd tools/layerfs
cp lf.env.example lf.env      # defaults de esta máquina; un VAR=… en el shell gana
chmod 700 ~/$(echo $LAYERFS_HOME) 2>/dev/null || true

# 1) bootstrap (una vez; pide tu password)
./lf init

# 2) verificación end-to-end (fork → write → read → diff → merge → publish)
./lf smoke

# 3) trabajo diario
./lf fork feature-dashboard              # branch desde main (no copia archivos)
./lf run feature-dashboard "bun run test" "verify"   # sandbox: exec + commit + unmount
./lf status                            # branches + sandboxes

# 4) publicar (mergea main primero: publish avanza main al head del release)
./lf ship feature-dashboard

# 4b) re-sincronizar main con el working tree (disco → Store)
./lf sync               # fork → fs.write de los tracked → borra lo muerto → publish
./lf sync --dry-run     # solo imprime el plan (sin escribir ni publicar)

# 5) cualquier otra llamada → passthrough al CLI oficial (también con sudo re-exec)
./lf fs read main /AGENTS.md
./lf branch list_commits feature-dashboard
```

El `./lf` de la raíz del repo es un symlink a `tools/layerfs/lf` y funciona igual
(el wrapper resuelve el symlink antes de calcular `DIR`).

## `lf sync` (disco → Store)

`land` escribe Store → disco; `sync` es la operación inversa y **no** llama a `land`.
El disco es la fuente:

1. forkea un branch único `sync-<timestamp>` desde `main`;
2. enumera el árbol vivo con `git ls-files -z` (gitignore-aware por construcción);
3. escribe cada archivo de texto en su ruta absoluta (`/apps/web/...`) con `fs.write`;
   los binarios (byte NUL en los primeros 8 KB, o bytes que no hacen round-trip
   UTF-8) y los symlinks trackeados se saltean y se reportan (fs.write es text-only);
4. borra del branch lo que el árbol vivo ya no tiene, con alcance acotado:
   `/apps/web-v2` y `/apps/web-v3` enteros, y dentro de `/apps/api`, `/apps/web`,
   `/packages`, `/odd`, `/docs`, `/scripts` todo archivo que el índice git no lista.
   **Nunca** toca `node_modules`, `.git`, `graphify-out/cache` ni el `.env` de
   runtime: son untracked-but-needed (los sandboxes montan este Store);
5. publica el branch (`branch.publish`, lo mismo que usa `ship`) → `main` avanza;
6. imprime un resumen JSON: branch, archivos escritos, lista completa de binarios
   salteados, paths removidos (count + primeros 20) y el nuevo head de `main`.

Si un `fs.write` falla, reporta el path y el error y **no publica**: `main` queda
intacto y el branch a medio escribir queda inspeccionable por nombre; una nueva
corrida forkea otro branch desde `main`.

Nota: el set autoritativo es `git ls-files`, así que los archivos **untracked**
(docs nuevos, `odd/tasks/...` sin commitear) no llegan al Store.

## Gotchas del SDK (aprendidos en el smoke test)

| Situación | Comportamiento |
| --- | --- |
| `fs.write/read/...` con ruta relativa | `InvalidInput` — las rutas son absolutas dentro del árbol (`/tools/layerfs/x.md`) |
| Fork de un branch que ya existe | `NameTaken` (no `Exists`; `Exists` es para re-init del proyecto) |
| Merge a un release que ya existe | `NameTaken` — no hay API de delete de branches; usá nombres únicos |
| Re-init con socket/FIFO en el árbol | `Project(Unsupported)` — matar el daemon MCP de codegraph y `rm -rf .codegraph` antes |
| Init que falla a mitad | deja la entrada del proyecto: `sudo rm -rf $LAYERFS_HOME/crm-home` y reintentar |
| Ejecutar el CLI crudo sin root | `PermissionDenied` — el wrapper ya lo resuelve con sudo; no llamar `sudo` a mano |

## Reglas de trabajo con esto

1. **Un branch por agente/tarea.** Los forks son gratis; los commits se mergean.
2. **Ownership por superficie.** Dos agentes en el mismo archivo → `Conflict` (se rechaza,
   no se aplica a medias). Separá superficies de escritura (mismo criterio ODD).
3. **Nunca `publish` directo de un branch viejo**: `ship` mergea `main` primero y publica
   la release, así no pisás Layers publicados por otros.
4. **`.lww` solo para archivos regenerables** (`bun.lockb`, `dist/`, `.nuxt/`, `.turbo/`,
   `apps/web/.vitest/json/output.json`). Nunca para código.
5. **El historial de LayerFS no es un backup**: el Store es `synchronous=OFF`. Seguí usando git
   para el historial de verdad.

## Archivos

| Archivo | Qué es |
| --- | --- |
| `lf` | Wrapper bash: aplica `lf.env`, sudo re-exec, y delega al CLI o a `lf.mjs` |
| `lf.mjs` | Helpers de flujo (init / fork / run / ship / land / status / smoke / sync) sobre `@layerfs/agent` |
| `smoke.mjs` | Test end-to-end del flujo (invocado por `./lf smoke`) |
| `sync.mjs` | Re-sincroniza `main` del Store con el working tree (invocado por `./lf sync`) |
| `lf.env.example` | Plantilla de configuración (copiar a `lf.env`, gitignored). Los valores son defaults `${VAR:-…}`: el wrapper hace `set -a; . lf.env`, así que un `VAR=…` exportado en el shell **gana** y un `VAR=…` literal en `lf.env` pisaría el override (así se perdió el override de `LAYERFS_DAEMON`, que el engine sí lee: `deploy.daemon` → `crates/layerfs-node/src/sandbox.rs` → `SandboxCreate.executable` → `crates/layerfs-api/src/sandbox/create.rs:330 File::open`). |
