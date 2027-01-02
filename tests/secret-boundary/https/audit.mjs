// Separate observer. Read final files only after both processes stop.
import { readFileSync } from "node:fs";
const read = path => readFileSync(path, "utf8");
const marker = read(0);
const clean = text => !text.includes(marker);
const access = read("access.log");
const receiver = read("receiver.log");
const statuses = ["403", "415", "413", "403", "200", "403"];
const format = lines => lines.join("\n") + "\n";
const posts = access.split("\n").filter(line => line.startsWith("POST "));
const expected = statuses.map(code => "POST " + code + " " + code);
if (!/^[0-9a-f]{48}$/.test(marker) || clean("seed=" + marker) ||
    ![access, receiver, read("error.log"), read("proxy.log")].every(clean) ||
    format(posts) !== format(expected) ||
    receiver !== format(access.trimEnd().split("\n").map(line => line.split(" ")[2])) ||
    !/^(?:(?:GET|POST) (\d{3}) \1\n)+$/.test(access)) process.exit(1);
