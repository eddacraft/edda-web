import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

export function endpoints(name, round) {
  const base = 24170 + 100 * round + ["chromium", "firefox", "webkit"].indexOf(name) * 10;
  return [0, 1, 2].map(n => "https://127.0.0.1:" + (base + n));
}

export async function proxy(dir, fronts, upstreams) {
  for (const file of ["access.log", "error.log"]) writeFileSync(dir + "/" + file, "");
  // Keep the negative listener on a full TLS 1.2 handshake. Trusted listeners
  // still negotiate the platform defaults. Cancellation never counts as denial.
  const blocks = fronts.map((url, i) => {
    const key = i === 2 ? "wrong" : "valid";
    return `server {
      listen ${new URL(url).host} ssl;
      ${i === 2 ? "ssl_protocols TLSv1.2;" : ""}
      ssl_certificate ../${key}.pem;
      ssl_certificate_key ../${key}.key;
      location / {
        ${i === 2 ? "return 200 valid;" : `
        proxy_ssl_verify on;
        proxy_ssl_trusted_certificate ../ca.pem;
        proxy_ssl_name receiver.test;
        proxy_set_header Host $http_host;
        proxy_set_header Connection close;
        proxy_pass ${upstreams[i]};`}
      }
    }`;
  });
  writeFileSync(dir + "/nginx.conf", `
    pid nginx.pid;
    error_log error.log warn;
    events {}
    http {
      log_format minimal '$request_method $status $upstream_status';
      access_log access.log minimal;
      client_body_temp_path body;
      proxy_temp_path proxy;
      fastcgi_temp_path fast;
      uwsgi_temp_path uwsgi;
      scgi_temp_path scgi;
      ${blocks.join("\n")}
    }`);
  const child = spawn("nginx", ["-p", dir + "/", "-c", "nginx.conf", "-e", "stderr",
    "-g", "daemon off; master_process off;"], {cwd: dir});
  const closed = once(child, "close");
  let diagnostic = "";
  child.stderr.on("data", part => { diagnostic += part; });
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw Error("proxy startup");
    try {
      if (Number(readFileSync(dir + "/nginx.pid")) === child.pid) break;
    } catch {}
    await delay(20);
  }
  return async () => {
    if (!child.kill("SIGQUIT") || (await closed)[0] !== 0) throw Error("proxy exit");
    return diagnostic;
  };
}

export function audit(dir, marker, receiver, diagnostic) {
  writeFileSync(dir + "/receiver.log", receiver);
  writeFileSync(dir + "/proxy.log", diagnostic);
  execFileSync(process.execPath, [new URL("./audit.mjs", import.meta.url).pathname],
    {cwd: dir, input: marker, stdio: "pipe"});
}
