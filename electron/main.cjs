const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { app, BrowserWindow, shell } = require("electron");

let mainWindow = null;
let serverHandle = null;

function isSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

async function bootEmbeddedServer() {
  process.env.T3_ELECTRON_EMBEDDED = "1";
  process.env.NODE_ENV = "production";

  const appRoot = app.getAppPath();
  const serverPath = path.join(appRoot, "dist-server", "server.mjs");
  const distDir = path.join(appRoot, "dist");

  const mod = await import(pathToFileURL(serverPath).href);
  return mod.startServer({
    port: 0,
    host: "127.0.0.1",
    distDir,
    production: true,
    allowLocalNetwork: true,
  });
}

async function createMainWindow() {
  if (!serverHandle) {
    serverHandle = await bootEmbeddedServer();
  }

  const iconPath = path.join(app.getAppPath(), "electron", "icon.png");
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    title: "T3 Code",
    icon: iconPath,
    backgroundColor: "#0a0a0c",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  await mainWindow.loadURL(`http://127.0.0.1:${serverHandle.port}`);

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  void createMainWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createMainWindow();
    }
  });
});

app.on("window-all-closed", async () => {
  if (serverHandle) {
    await serverHandle.close().catch(() => {});
    serverHandle = null;
  }
  if (process.platform !== "darwin") {
    app.quit();
  }
});
