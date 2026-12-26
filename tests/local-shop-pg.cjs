/** Creates a fresh, password-protected loopback Postgres cluster per run.
 * No credentials or addresses are accepted from the caller. Never targets a running service.
 */
const { execFileSync } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const path = require("node:path"),
  fs = require("node:fs"),
  net = require("node:net");
const { Client } = require("pg");
const bin = path.resolve(
  process.argv[2] ||
    "../node_modules/@embedded-postgres/windows-x64/native/bin",
);
const cluster = fs.mkdtempSync(path.resolve("../puni-pg-"));
const datadir = path.join(cluster, "data");
function pg(tool, args, options = {}) {
  return execFileSync(
    path.join(bin, tool + (process.platform === "win32" ? ".exe" : "")),
    args,
    { windowsHide: true, timeout: 45000, ...options },
  );
}
async function run() {
  if (fs.existsSync(".env"))
    throw Error("Use a clean test checkout without .env");
  const password = randomBytes(24).toString("hex");
  const pw = path.join(cluster, "fixture.pass");
  fs.writeFileSync(pw, password + "\n", { flag: "wx", mode: 0o600 });
  try {
    pg("initdb", [
      "-D",
      datadir,
      "--encoding=UTF8",
      "--locale=C",
      "--auth=scram-sha-256",
      "-U",
      "puni_fixture",
      "--pwfile=" + pw,
    ]);
  } finally {
    fs.unlinkSync(pw);
  }
  const server = net.createServer();
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  const port = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  const url =
    "postgresql://puni_fixture:" +
    password +
    "@127.0.0.1:" +
    port +
    "/postgres";
  const env = {
    ...process.env,
    DATABASE_URL: url,
    APP_ENC_KEY: randomBytes(32).toString("hex"),
    PUNI_LOCAL_RUN: "1",
  };
  try {
    pg(
      "pg_ctl",
      [
        "-D",
        datadir,
        "-o",
        "-h 127.0.0.1 -p " + port,
        "-l",
        path.join(cluster, "postgres.log"),
        "-w",
        "start",
      ],
      { stdio: "ignore" },
    );
    const sql = execFileSync(
      process.execPath,
      [
        "node_modules/prisma/build/index.js",
        "migrate",
        "diff",
        "--from-empty",
        "--to-schema-datamodel",
        "prisma/schema.prisma",
        "--script",
      ],
      { env, encoding: "utf8", windowsHide: true },
    );
    const c = new Client({ connectionString: url });
    try {
      await c.connect();
      await c.query(sql);
      console.log("PASS fresh PostgreSQL schema");
    } finally {
      await c.end();
    }
    execFileSync(
      process.execPath,
      ["--import", "tsx", "tests/shop-operations.test.ts"],
      { env, stdio: "inherit", windowsHide: true, timeout: 90000 },
    );
  } finally {
    if (fs.existsSync(path.join(datadir, "postmaster.pid")))
      pg("pg_ctl", ["-D", datadir, "-m", "fast", "-w", "stop"]);
  }
}
run().catch((e) => {
  console.error("Local QA failed", e.code || e.status || e.name);
  process.exitCode = 1;
});
