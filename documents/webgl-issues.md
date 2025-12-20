## WebGL Client: Issues & Fixes (Patch Version web-fix-005)

### Current Patch Marker
- `[WebPatch] Version=web-fix-005` logged from `UOFileManager.Load()` (via `WebGLSyncHelper.PatchVersion`).

### Major Issues Observed
1) WebGL freeze at `UOFileManager.Load()` (initial)
   - Cause: `Task.Run().Wait()` deadlocks + `MemoryMappedFile` unsupported on WebGL.
   - Fix: Added `RunOnWorkerOrInline` to load synchronously on WebGL; replaced mmap with `ReadAllBytes` + pinned buffers; added per-loader start/finish logs.

2) IDBFS sync failures / missing files
   - Cause: `FS.syncfs` errors and no explicit wait before entering `GameState`.
   - Fix: `WebGLSyncHelper.SyncToIndexedDB` with timeout, error capture from JS, and hard fail on sync error; sync before entering `GameState` and after downloads; added `MUO_ExposeFS` for console inspection.

3) File download integrity
   - Cause: Partial/corrupt downloads.
   - Fix: Size verification after each download; delete + retry (up to 3); enhanced logging; stop on sync failure.

4) Cliloc and loader blocking
   - Cause: Legacy `Task.Run` and mmap in loaders.
   - Fix: WebGL-safe `ClilocLoader` (direct `FileStream`), all loaders use `RunOnWorkerOrInline`; granular start/finish logs.

5) ObjectDisposedException from `UnmanagedMemoryAccessor`
   - Cause: Accessor disposed/absent on WebGL.
   - Fix: Guarded `ReadArray`/`ReadStruct` in `UOFile` to fall back to pinned buffer when accessor unavailable.

6) Coroutine start failure
   - Cause: Download GameObject inactive -> `StartCoroutine` fails.
   - Fix guidance: Ensure Download GO active before starting downloader; move coroutines to an always-active host if needed; add guard/log on inactive presenter.

7) Out-of-memory (OOM) in WebGL
   - Cause: Reading and pinning every asset file (`ReadAllBytes` + `GCHandle`) loads hundreds of MB into WASM heap.
   - Fix options:
     - Short-term: Increase WebGL Initial/Max Memory (512–1024 MB initial; up to 2 GB max if supported); enable memory growth.
     - Medium-term: On-demand loading (read/pin when accessed, unpin after use or LRU cache).
     - Long-term: Lazy load and stream large assets; avoid pinning all files at startup.

### Key Files Touched
- `Assets/Scripts/ClassicUO/src/IO/UOFileManager.cs` — WebPatch log, per-loader logging, WebGL-safe load flow.
- `Assets/Scripts/ClassicUO/src/IO/UOFile.cs` — WebGL fallback load, pinned-buffer reads, accessor guards.
- `Assets/Scripts/ClassicUO/src/IO/Resources/ClilocLoader.cs` — WebGL-safe file IO, RunOnWorkerOrInline.
- `Assets/Scripts/ClassicUO/src/IO/UOFileLoader.cs` — RunOnWorkerOrInline helper.
- `Assets/Scripts/WebGLSyncHelper.cs` & `Assets/Plugins/WebGL/IDBFSSync.jslib` — Sync, error propagation, FS exposure.
- `Assets/Scripts/States/DownloadState.cs`, `Assets/Scripts/DirectoryDownloader.cs` — Sync before GameState, size verification, retries.

### Recommended Next Actions
- Bump WebGL memory (Initial/Max) and enable growth; rebuild.
- Optionally implement on-demand file loading to reduce heap usage.
- Ensure Download GO is active before starting downloads; add a guard log/error if inactive.
- After rebuild, confirm log shows `[WebPatch] Version=web-fix-005` and watch for new errors.

### Current Solution:
Player Settings -> Publishing Settings:
Target WebAssembly 2023: true
Use WebAssembly.Table: true
Enable BigInt: true
Initial Memory Size(MB): 1024
Memory Growth Mode: Linear
Maximum Memory Size(MB): 4096
Linear Memory Growth Step(MB): 64

**Futher test:**
Maximum Memory Size(MB): 2048
Linear Memory Growth Step(MB): 16 or 32