// Isolated Electron experiment. It never launches or calls the Litzio daemon.
const { app, BrowserWindow, desktopCapturer, ipcMain, protocol, session } = require("electron");
const { open, mkdir, readFile, writeFile } = require("node:fs/promises");
const path = require("node:path");

const root = path.resolve(process.argv[2]);
const mode = process.argv[3];
if (!["baseline", "mic-only", "capture", "crash", "check-crash"].includes(mode)) throw new Error("Unknown probe mode");
const allowCapture = ["mic-only", "capture", "crash"].includes(mode);
const allowDisplay = ["capture", "crash"].includes(mode);
app.setPath("userData", path.join(root, "electron-profile"));
protocol.registerSchemesAsPrivileged([{
  scheme: "litzio", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}]);

let win;
const streams = new Map();
const permissions = [];
const trusted = url => url.startsWith("litzio://app/");
const authorized = event => event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame
  && trusted(event.senderFrame.url);

app.whenReady().then(async () => {
  const output = path.join(root, mode);
  await mkdir(output, { recursive: true });
  protocol.handle("litzio", async request => {
    const url = new URL(request.url);
    if (!trusted(request.url)) return new Response(null, { status: 403 });
    const filename = url.pathname === "/" ? "capture.html" : "capture-renderer.js";
    return new Response(await readFile(path.join(__dirname, filename)), {
      headers: {
        "Content-Type": filename.endsWith(".html") ? "text/html" : "text/javascript",
        "Content-Security-Policy": "default-src 'self'; script-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'",
      },
    });
  });
  function clipboard(contents, permission, details) {
    return contents === win.webContents && details.isMainFrame && trusted(details.requestingUrl || "")
      && permission === "clipboard-sanitized-write";
  }
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    const media = allowCapture && contents === win.webContents && details.isMainFrame && trusted(details.requestingUrl || "")
      && ((permission === "media" && details.mediaTypes?.length === 1 && details.mediaTypes[0] === "audio")
        || (allowDisplay && permission === "display-capture"));
    permissions.push({ request: permission, mediaTypes: details.mediaTypes });
    callback(clipboard(contents, permission, details) || media);
  });
  session.defaultSession.setPermissionCheckHandler((contents, permission, origin, details) => {
    const media = allowCapture && contents === win.webContents && details.isMainFrame && origin === "litzio://app"
      && ((permission === "media" && details.mediaType === "audio") || (allowDisplay && permission === "display-capture"));
    permissions.push({ check: permission, mediaType: details.mediaType });
    return (origin === "litzio://app" && clipboard(contents, permission, details)) || media;
  });
  if (allowCapture) {
    session.defaultSession.setDisplayMediaRequestHandler(async (request, resolve) => {
      if (request.frame !== win.webContents.mainFrame || !trusted(request.frame.url)
          || request.securityOrigin.replace(/\/$/, "") !== "litzio://app" || !request.userGesture || !request.audioRequested) {
        resolve(null);
        return;
      }
      try {
        const [screen] = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } });
        resolve(screen ? { video: screen, audio: "loopback" } : null);
      } catch {
        resolve(null);
      }
    });
  }
  ipcMain.handle("spike:append", async (event, name, bytes) => {
    if (!authorized(event) || !["mic", "system", "mixed"].includes(name)) throw new Error("Unexpected capture frame");
    let state = streams.get(name);
    if (!state) {
      state = { file: await open(path.join(output, `${name}.webm`), "w"), chunks: [] };
      streams.set(name, state);
    }
    const data = Buffer.from(bytes);
    await state.file.appendFile(data);
    await state.file.sync();
    state.chunks.push(data.length);
    if (mode === "crash" && name === "system" && state.chunks.length === 5) {
      win.webContents.forcefullyCrashRenderer();
    }
  });
  ipcMain.handle("spike:read", async (event, name) => {
    if (!authorized(event) || !(streams.has(name) || mode === "check-crash" && name === "system")) {
      throw new Error("Unexpected capture frame");
    }
    const bytes = await readFile(path.join(mode === "check-crash" ? path.join(root, "crash") : output, `${name}.webm`));
    return Uint8Array.from(bytes).buffer;
  });
  ipcMain.handle("spike:finish", async (event, report) => {
    if (!authorized(event)) throw new Error("Unexpected report frame");
    for (const [name, state] of streams) {
      await state.file.close();
      if (report[name]) report[name].chunksOnDisk = state.chunks;
    }
    report.permissions = permissions;
    await writeFile(path.join(output, "result.json"), JSON.stringify(report, null, 2));
    app.exit(0);
  });
  win = new BrowserWindow({
    width: 480, height: 260, autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "capture-preload.cjs"), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true },
  });
  win.webContents.on("render-process-gone", () => app.exit(2));
  await win.loadURL(mode === "check-crash" ? "litzio://app/?verify" : "litzio://app/");
  setTimeout(() => {
    win.focus();
    for (const type of ["mouseDown", "mouseUp"]) {
      win.webContents.sendInputEvent({ type, x: 55, y: 19, button: "left", clickCount: 1 });
    }
  }, 500);
  setTimeout(() => app.exit(3), 40000).unref();
}).catch(error => { console.error(error); app.exit(1); });
