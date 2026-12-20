# LayerFS en crm-home

Integración de [LayerFS](https://layerfs.ai) (Ephemeral-AI-Lab) para trabajar con el repo
desde ramas/branches aislados, sin tocar el working tree hasta el `land`.

## Qué resuelve

- **Store local** con toda la historia del proyecto (commits, branches, layers) — un solo SQLite.
- **Workspaces efímeros**: cada comando corre en un sandbox container (API Docker Engine plano
  en `/var/run/docker.sock`) con el árbol completo (incluye `node_modules`), sin instalar
  nada y sin tocar tu working tree. Medido: `./lf run` con `node -v && bun -v && pwd`
  responde en **0.44–0.73 s**.
- **Rewind**: cada commit es un checkpoint; podés forkear desde cualquier punto.
- **Agentes en paralelo** sobre branches distintos, con conflicto explícito si tocan el mismo archivo.

## Requisitos

| Requisito | Estado en esta máquina (2026-12-20) |
| --- | --- |
| Linux + un solo kernel (Store local) | ✓ |
| Store en ext4/xfs/btrfs **local** | ✓ `/var/lib/docker` está en btrfs |
| **Docker Engine plano** (motor de sandboxes, socket `/var/run/docker.sock`) | ✓ 29.10.1, ApiVersion 1.57, MinAPIVersion 1.40. LayerFS fija `/v1.54` sin negociación: cae dentro del rango |
| Contexto del CLI `docker` | ⚠ **el default apunta a Kiri** (`docker context ls` → `kiri *` en `/run/kiri/docker.sock`, que contesta "Server: Kiri, engine 27.5.1"). Siempre `docker -H unix:///var/run/docker.sock …`; un `docker` pelado describe el motor equivocado |
| Volumen plano `layerfs-crm-home` en Docker | ✓ Driver `local`, Scope `local`, `Options: null` por la API (el CLI imprime `map[]`), mountpoint `/var/lib/docker/volumes/layerfs-crm-home/_data`. Store migrado con `sqlite3 … ".backup …"`, `integrity_check: ok`, ~337 MB, `root:root 0600` |
| Imagen sandbox `layerfs-crm-runtime` | ✓ `sha256:1254f3967197b7d112f6cd8f3dbc5a1bec58927899015b76c134224d3a407e08` en Docker (`docker -H unix:///var/run/docker.sock image inspect layerfs-crm-runtime:latest --format '{{.Id}}'`). Adentro: node 24.21.0 + bun 1.4.4 + rust 1.85.1 + chromium. **El digest es local al motor**: en Kiri la misma imagen era `sha256:db09ff1d…` y ese digest da 404 acá |
| Daemon Linux compilado | ✓ `/home/enri/layerfs-1.x/daemon/layerfs-daemon` (LayerFS 1.x, NEEDED sólo `libc`/`libm`/`libgcc_s` → GLIBC ≤ 2.34, sin OpenSSL). **No** sirve el debug de `~/layerfs/target/debug/…` (glibc 2.39 + OpenSSL 4 → muere en el contenedor con `libssl.so.4`), ni el bundle 2.0 de `~/layerfs/target/bundle/…` (rechaza el setup 1.x con `daemon I/O: private config fields`). El viejo `~/layerfs/daemon/layerfs-daemon` no existe |
| **`workspace exec`** | ✓ **funciona**: con Docker el `101` trae `Content-Type: application/vnd.docker.multiplexed-stream`, que es lo que exige `http.rs:512-523`. `./lf run` ejecuta y commitea (sandbox con `node_modules` y `.nuxt/tsconfig.json`) |
| **Kiri** (motor anterior) | ✗ **descartado por protocolo**, verificado en 0.3.1 y 0.3.3: responde `application/vnd.docker.raw-stream` y LayerFS 1.x aborta con `Protocol("Engine upgrade framing")`. El literal está compilado en `/usr/bin/kiri`. Historia en "Kiri 0.3.x" |
| Node ≥ 20 | ✓ host 26.8.1 (el sandbox usa el del image: 24.21.0) |
| bun | ✓ host 1.4.5 (sandbox 1.4.4) |
| Rust (para el addon nativo) | ✓ 1.100.1 |
| Checkout de LayerFS | `~/tools/layerfs` — LayerFS **1.x** (commit `caebd26`, oct 2026: `api/agent` + `target/release/liblayerfs_node.so`). Ojo: `~/layerfs` es LayerFS **2.0.0** (commit `4ae22f3`, dic 2026: `api/node`, sin addon compilado, API JS distinta) |
| Otro motor en la máquina | Kiri 0.3.3 en `/run/kiri/docker.sock` (es el contexto default del CLI; no se usa para `lf run`). Los contenedores de usuario (`crm-home-postgres`, `crm-home-mailpit`) viven en el motor real, no en Kiri |

> **El proyecto NO se mueve.** `init` leyó el árbol una vez desde el checkout del disco
> externo (`/run/media/enri/DISCO DURO/crm-home/crm`, NTFS/fuseblk como *fuente*);
> después `LAYERFS_SOURCE` se re-apuntó al worktree vivo (`/home/enri/work/crm-home`).
> Esa carpeta sólo recibe escrituras en `land` (delta de texto, con clobber-check);
> `ship` y `sync` no la tocan.

## Motor: Docker Engine plano, no Kiri

`lf.env` fija el motor: `LAYERFS_DOCKER=/var/run/docker.sock`. Es el único selector en
Linux: el wrapper aplica `lf.env` con `set -a` y el agente lo hereda (`api/agent/src/
transport/client.js` usa el mismo path por defecto). El contexto del CLI `docker` **no**
le importa a LayerFS, pero sí te importa a vos cuando inspeccionás el motor:

```bash
docker -H unix:///var/run/docker.sock version        # 29.10.1 / API 1.57 / min 1.40
docker -H unix:///var/run/docker.sock ps             # contenedores del motor real
```

Trampas del cambio de motor, medidas hoy:

- **Contexto por defecto**: `docker version` sin `-H` muestra el cliente 29.10.1 contra
  el server de **Kiri** (engine 27.5.1, API 1.47). Los stores de imágenes y volúmenes son
  distintos: `/var/lib/docker/volumes/<n>/_data` vs `/var/lib/kiri/volumes/<n>/_data`.
- **Digest**: un digest sólo vale en el motor que lo acuñó (`sha256:1254f3967197…` en
  Docker, `sha256:db09ff1d…` en Kiri). `LAYERFS_IMAGE` lleva el de Docker.
- **Volumen**: `layerfs-crm-home` existe en Docker como volume plano (Driver local,
  Scope local, sin opciones), que es lo que exige `plain_volume`.

### Migración del Store (hecha 2026-12-20)

El Store vivía en el volumen `layerfs-crm-home` de Docker, pasó por Kiri (cuando se creía
que Kiri era el motor) y volvió a Docker cuando se midió la incompatibilidad de exec:

```bash
# copia consistente (el Store corre synchronous=OFF: NO usar cp)
sqlite3 /var/lib/kiri/volumes/layerfs-crm-home/_data/global/store.sqlite \
  ".backup '/var/lib/docker/volumes/layerfs-crm-home/_data/global/store.sqlite'"
# root:root, dirs 0700, archivos 0600 (lo que exige el SDK)
```

`PRAGMA integrity_check` = `ok`. La copia de Kiri queda **stale y abandonada**. El Store
quedó en `/var/lib/docker/volumes/layerfs-crm-home/_data/global/store.sqlite`, que es
también lo que apunta `LAYERFS_HOME`.

### Kiri 0.3.x: incompatibilidad de exec (historia registrada)

Ésta es la razón por la que el motor es Docker y no Kiri; queda como evidencia para que
nadie lo reintente. `sandbox.create` y `workspace.mount` sí funcionaban en Kiri; fallaba
`workspace.exec`:

```
Failed: StartFailure { …, request: ExecRequest { …, directory: "/workspaces/1", … },
  transfer: WireFailure { status: Some(101), cause: Protocol("Engine upgrade framing"), … } }
```

Sonda HTTP cruda contra cada socket (mismo resultado en Kiri 0.3.1 y 0.3.3):

| Motor | `POST /v1.54/exec/{id}/start` (Tty=false) |
| --- | --- |
| Docker Engine 29.x (`/var/run/docker.sock`) | `HTTP/1.1 101 UPGRADED` + `Content-Type: application/vnd.docker.multiplexed-stream` |
| Kiri 0.3.3 (`/run/kiri/docker.sock`) | `HTTP/1.1 101 UPGRADED` + `Content-Type: application/vnd.docker.raw-stream` (el payload igual es multiplexado: `\x01\0\0\0\0\0\0\x06HELLO\n`) |

`engine/crates/layerfs-sandbox/src/backend/docker/http.rs:512-523` (LayerFS 1.x) exige
`multiplexed-stream` en todo `101` de upgrade; si no, `Protocol("Engine upgrade framing")`.
Kiri manda `raw-stream` siempre (el literal está en `/usr/bin/kiri`), así que **ningún
ajuste de `lf.env` lo arregla, y actualizar 0.3.1 → 0.3.3 no lo cambió**. Se resolvió
volviendo al Docker plano (D3), que es el motor actual.

Nota de limpieza: cuando `workspace.exec` falla dentro de `lf run`, `lf run` hace el
unmount con `discard` (reintentando mientras el kernel reporte `Busy`) y cierra el
sandbox. Si aun así el kernel lo rechaza, imprime los dos comandos exactos para terminar
a mano (`./lf workspace unmount "<n>:<path>" --discard` y `./lf sandbox close <n>`).

## Topología del Store

- Los sandboxes sólo aceptan volumes *plain* (driver `local`, sin opciones) — un bind
  volume se rechaza con `"exact plain local VM volume"` (`container.rs:41-91`).
- Los contenedores lo montan en `/layerfs-store`; el daemon abre
  `/layerfs-store/global/store.sqlite` ahí adentro.
- En el host, el SDK abre el mismo archivo vía `$LAYERFS_HOME/global/store.sqlite`
  (`/var/lib/docker/volumes/layerfs-crm-home/_data`). Host y sandbox leen el mismo archivo.
- El Store se inicializó desde el checkout del disco externo (era web-v3). Después se
  re-apuntó `LAYERFS_SOURCE` al clone vivo y se corrió `./lf sync` para que el `main`
  del Store coincida con el working tree actual.

## Semántica de publish (clave)

`branch.publish(x)` hace que el head de `x` sea el **próximo Layer de `main`, dentro del
Store**. Alrededor de eso hay tres operaciones distintas, y confundirlas es el error más
caro:

| Comando | Dirección | Toca la carpeta del repo | Costo |
| --- | --- | --- | --- |
| `./lf land <branch>` | Store → disco | **sí** (delta de texto, clobber-check) | recorre todo el delta `main`→release y consulta `git check-ignore` **una vez por path**: una renovación de dependencias tardó **2m48s** |
| `./lf ship <branch>` | Store → Store (`main`) | no | sólo mergea y publica |
| `./lf sync` | disco → Store (`main`) | no | lee `git ls-files` y escribe el árbol vivo |

**Usá `ship` cuando el cambio no tiene que llegar al disco** (dependencias, build output,
cualquier cosa gitignored): `land` lo saltearía igual, pero después de recorrer miles de
paths. Usá `land` cuando el cambio tiene que aparecer en la carpeta del repo.

## Modelo de permisos (importante)

**El Store no puede salir de root en LayerFS 1.x**, por dos rechazos independientes del
engine:

1. `sandbox/create.rs:313-320` no acepta ningún `setup.store` que no sea
   `/layerfs-store/global/store.sqlite` (y ese mount tiene que ser el volumen mismo);
2. un volumen bind-backed se rechaza porque `plain_volume` exige `Options` vacío y un bind
   siempre reporta opciones.

Así que el path del host queda forzado bajo el data root de Docker (`/var/lib/docker` es
`root:root 0710`) y **cada llamada a `./lf` re-ejecuta con `sudo -E`** (helpers y CLI crudo
por igual). No intentes mover el Store a un directorio propio: en 1.x no se puede.

- el **init** (one-time) necesita `sudo` → pide tu password una vez;
- si el Store es inaccesible o de otro uid → sudo (bajo un dir `0700` de root ni siquiera
  se puede `stat` el archivo: EACCES);
- `sudo` en esta máquina tiene `timestamp_type=global` (`/etc/sudoers.d/10-timestamp-global`):
  un ticket de `sudo -v` conseguido en cualquier terminal **también vale para un shell de
  agente sin TTY** hasta que expira. Chequealo con `sudo -n -v` (exit 0 = vivo);
- sin ticket ni TTY: `export SUDO_ASKPASS="$HOME/.lf-askpass"` (el script lee
  `$HOME/.env.password` e imprime `$PASSWORD`); el wrapper agrega `-A` sólo si
  `SUDO_ASKPASS` está seteado. **Nunca leas, imprimas ni copies `.env.password`**, y no
  hardcodees la credencial. Si el ticket expira, pedí `sudo -v`: `faillock` está en
  `deny=10`;
- para probar sin root: `LF_NO_SUDO=1` (sólo funciona con un Store no-root);
- **nunca** `sudo ./lf <cmd>` directo: sin `-E`, `HOME` pasa a `/root` y se rompen las
  rutas del checkout. El wrapper hace `sudo -E` por vos.

## Uso

```bash
cd tools/layerfs
cp lf.env.example lf.env      # defaults de esta máquina; un VAR=… en el shell gana
sudo -n -v || sudo -v         # ticket: con timestamp_type=global alcanza para todo el shell

# 1) bootstrap (una vez; pide tu password)
./lf init

# 2) verificación end-to-end (fork → write → read → diff → merge → publish)
./lf smoke

# 3) trabajo diario
./lf fork feature-dashboard              # branch desde main (no copia archivos)
./lf run feature-dashboard "node -v" "verify"   # sandbox: exec + commit + unmount
./lf status                            # branches + sandboxes

# 4) publicar
./lf land feature-dashboard "msg"      # Store → disco + publish (main avanza)
./lf ship feature-dashboard "msg"      # Store → Store solamente (sin tocar el disco)

# 4b) re-sincronizar main con el working tree (disco → Store)
./lf sync               # fork → fs.write de los tracked → borra lo muerto → publish
./lf sync --dry-run     # solo imprime el plan (sin escribir ni publicar)

# 5) cualquier otra llamada → passthrough al CLI oficial (también con sudo re-exec)
./lf fs read main /AGENTS.md
./lf branch list_commits feature-dashboard
```

El `./lf` de la raíz del repo es un symlink a `tools/layerfs/lf` y funciona igual
(el wrapper resuelve el symlink antes de calcular `DIR`).

Gotchas de `./lf run` (medidos):

- **`run` necesita un Branch, no `main`**: `./lf run main "true"` sale 125 con
  `NoSuchBranch: Branch main does not exist`. Forkeá primero y corré sobre el branch; el
  sandbox se cierra igual cuando el mount falla.
- La salida es `{"exec":{"exitCode","stdout","stderr"}}` + `{"committed":{…}}`, y el exit
  del wrapper es el de tu comando. `committed.kind` es `UpToDate` si no escribió nada.
- **Todo lo que el comando deje en el workspace se commitea**: un simple `git status`
  adentro generó un commit (reescribe `.git/index`). Los chequeos de sólo lectura, que no
  escriban.

## Dependencias (`node_modules`)

`sync` enumera `git ls-files`, así que `node_modules` **nunca** llega por esa vía: lo que
hay en el Store es lo que capturó `init`. Cuando esa copia quedó vieja (era de la época
web-v3), la suite web fallaba 43/43 con `no tests` y
`[TSCONFIG_ERROR] Failed to load tsconfig '.nuxt/tsconfig.json'`.

Receta (una vez, en `main` — no por branch):

```bash
./lf fork task-deps-<x>
./lf run task-deps-<x> "bun install && bunx nuxt prepare" "deps: refresh node_modules"
./lf ship task-deps-<x> "deps: refresh node_modules"   # ship, no land
```

Verificado después: dentro del sandbox la suite unitaria web corre 51 archivos / 449 tests,
igual que en disco, y `apps/web/.nuxt/tsconfig.json` existe.

## Resolución de conflictos

Un merge que se pisa en las mismas líneas se rechaza entero: `./lf land` sale **125**,
escribe el rechazo en **stdout** (stderr vacío) y no crea nada — ni branch, ni release, ni
marcadores, ni cambios en el disco; las dos ramas quedan como estaban.

```json
{
  "code": "Conflict",
  "message": "Conflict: main + probe-conflict-b conflict in 1 file(s); nothing was created",
  "detail": {
    "sources": [{"ref":"main","node":"327cd4b4…"},{"ref":"probe-conflict-b","node":"12a69518…"}],
    "mergeBase": "32445e79ed091cbd4848329d86345e966afc83f0b8cb7d04f2ca8443a3b41d6f70",
    "conflicts": [{
      "path": "/tools/layerfs/CONFLICT-PROBE.md", "kind": "content", "blocks": 1,
      "hunksOmitted": false,
      "hunks": [{"line": 4, "ours": ["owner: probe-a"],
                 "theirs": ["owner: probe-b"]}]
    }],
    "lww": [], "conflictsTruncated": false, "lwwTruncated": false,
    "units": [], "unitsTruncated": false
  }
}
```

Rutas de resolución (todas verificadas):

1. **Arreglar** (código): leer `main` y el branch (y `./lf fs diff_files <mergeBase> <path>
   <branch> <path>`), componer el archivo, forkear dos ramas —`res-main-<x>` desde `main` y
   `res-b-<x>` desde el branch en conflicto—, escribir **el mismo contenido** en las dos, y
   `./lf branch merge res-main-<x> res-b-<x> res-merge-<x> -m "…"` (sale 0 con
   `conflicts: []`). Recién ahí `./lf land res-merge-<x>`.
2. **Reglar con `/.lww`** (sólo regenerables: lockfiles, `dist/`, `.nuxt/`, `.turbo/`):
   la regla se lee del lado `a` del merge —para `land`, `main`— así que agregá el path al
   `/.lww` de `main` y volvé a mergear. El resultado trae
   `"lww":[{"path":"…","kept":"theirs","deleted":false,"rule":"…"}]`; gana el lado con
   mtime más nuevo. **Nunca** código fuente.
3. **Sin `force`**: `branch.merge` no tiene overwrite. Copiá el lado elegido sobre `a`
   (`./lf fs write`), o publicá el branch que quieras.

Para borrar del Store un archivo que quedó de una prueba: `./lf fs rm <branch> <path>` y
después `./lf land <branch>` (el `land` lo borra también del disco).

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

## Gotchas del SDK (aprendidos en el smoke test y en el probe de conflictos)

| Situación | Comportamiento |
| --- | --- |
| `fs.write/read/...` con ruta relativa | `InvalidInput` — las rutas son absolutas dentro del árbol (`/tools/layerfs/x.md`) |
| Fork de un branch que ya existe | `NameTaken` (no `Exists`; `Exists` es para re-init del proyecto) |
| Merge a un release que ya existe | `NameTaken` — no hay API de delete de branches; usá nombres únicos |
| `lf run main "<cmd>"` | `NoSuchBranch: Branch main does not exist`, exit 125 — `run` monta un Branch, no un Layer |
| `lf run` con un comando que escribe | commitea lo que quedó en el workspace (incluso `.git/index` por un `git status`); el resto de los casos da `kind: "UpToDate"` |
| `lf ship` con `<branch>-release` ya existente | se rechaza antes de hacer nada (exit 2) — no hay delete; renombrá el branch |
| `lf land` sobre un delta de dependencias | 2m48s (un `git check-ignore` por path) y saltea todo lo gitignored: usá `ship` |
| Re-init con socket/FIFO en el árbol | `Project(Unsupported)` — matar el daemon MCP de codegraph y `rm -rf .codegraph` antes |
| Init que falla a mitad | deja la entrada del proyecto: `sudo rm -rf $LAYERFS_HOME/crm-home` y reintentar |
| Ejecutar el CLI crudo sin root | `PermissionDenied` — el wrapper ya lo resuelve con sudo; no llamar `sudo` a mano |

## Reglas de trabajo con esto

1. **Un branch por agente/tarea.** Los forks son gratis; los commits se mergean.
2. **Ownership por superficie.** Dos agentes en el mismo archivo → `Conflict` (se rechaza,
   no se aplica a medias). Separá superficies de escritura (mismo criterio ODD).
3. **Nunca `publish` directo de un branch viejo**: `land`/`ship` mergean `main` primero y
   publican la release, así no pisás Layers publicados por otros.
4. **`land` si tiene que llegar al disco; `ship` si es sólo Store.** Y nunca `land` sobre
   un refresh de dependencias.
5. **`.lww` solo para archivos regenerables** (`bun.lock`, `dist/`, `.nuxt/`, `.turbo/`,
   `apps/web/.vitest/json/output.json`). Nunca para código.
6. **El historial de LayerFS no es un backup**: el Store es `synchronous=OFF`. Seguí usando git
   para el historial de verdad.

## Archivos

| Archivo | Qué es |
| --- | --- |
| `lf` | Wrapper bash: aplica `lf.env`, sudo re-exec, y delega al CLI o a `lf.mjs` |
| `lf.mjs` | Helpers de flujo (init / fork / run / ship / land / status / smoke / sync) sobre `@layerfs/agent` |
| `smoke.mjs` | Test end-to-end del flujo (invocado por `./lf smoke`) |
| `sync.mjs` | Re-sincroniza `main` del Store con el working tree (invocado por `./lf sync`) |
| `lf.env.example` | Plantilla de configuración (copiar a `lf.env`, gitignored). Los valores son defaults `${VAR:-…}`: el wrapper hace `set -a; . lf.env`, así que un `VAR=…` exportado en el shell **gana** y un `VAR=…` literal en `lf.env` pisaría el override (así se perdió el override de `LAYERFS_DAEMON`, que el engine sí lee: `deploy.daemon` → `crates/layerfs-node/src/sandbox.rs` → `SandboxCreate.executable` → `crates/layerfs-api/src/sandbox/create.rs:330 File::open`). |
