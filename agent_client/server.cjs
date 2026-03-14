const https = require("https");
const fs = require("fs");
const os = require("os");
const path = require("path");
const next = require("next");

const dev = process.env.NODE_ENV !== "production";
const app = next({ dev });
const handle = app.getRequestHandler();

const HOST = process.env.HOST || "0.0.0.0";
const PORT = process.env.PORT || 3000;
const LOCAL_HOSTNAME = process.env.LOCAL_HOSTNAME || "localhost";
const HTTPS_KEY_PATH =
  process.env.HTTPS_KEY_PATH ||
  path.join(__dirname, "certs", "localhost-key.pem");
const HTTPS_CERT_PATH =
  process.env.HTTPS_CERT_PATH || path.join(__dirname, "certs", "localhost.pem");

const httpsOptions = {
  key: fs.readFileSync(HTTPS_KEY_PATH),
  cert: fs.readFileSync(HTTPS_CERT_PATH),
};

function getLocalIPs() {
  const nets = os.networkInterfaces();
  const results = [];

  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (
        net.family === "IPv4" &&
        !net.internal &&
        net.address.startsWith("192.168.")
      ) {
        results.push(net.address);
      }
    }
  }

  return results;
}

app.prepare().then(() => {
  https.createServer(httpsOptions, (req, res) => handle(req, res)).listen(
    PORT,
    HOST,
    () => {
      console.log("HTTPS server running");
      console.log(`-> Local access: https://${LOCAL_HOSTNAME}:${PORT}`);
      const ips = getLocalIPs();
      ips.forEach((ip) => console.log(`-> LAN access: https://${ip}:${PORT}`));
    },
  );
});
