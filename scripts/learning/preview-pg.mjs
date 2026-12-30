// Local synthetic data only. No DATABASE_URL or external database is accepted.
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, statSync, writeFileSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [, , command, binPath, existing] = process.argv;
if (!binPath || !["init","start","restart","stop"].includes(command))
  throw new Error("Usage: preview-pg.mjs init|start|restart|stop <postgres-bin> [stand-directory]");
const bin = resolve(binPath);
const dir = command === "init" ? mkdtempSync("/private/tmp/axiona-preview-") : realpathSync(existing);
if (!/^\/private\/tmp\/axiona-preview-[a-zA-Z0-9]{6}$/.test(dir) ||
    statSync(dir).uid !== process.getuid() || (statSync(dir).mode & 0o077)) throw new Error("Invalid private directory");
const data = join(dir,"data");
const env = { PATH: process.env.PATH, LC_ALL:"C", HOME:dir, TMPDIR:dir };
const run = (cmd,...args) => execFileSync(join(bin,cmd),args,{env,stdio:["ignore","pipe","inherit"]});
const ctl = (...args) => run("pg_ctl","-D",data,"-w","-t","30",...args);
const marker = join(dir,".axiona-preview");
if (command === "init") {
  run("initdb","-D",data,"-U","axiona_preview","--auth-local=trust","--auth-host=reject","-E","UTF8","--no-locale");
  writeFileSync(marker,dir,{mode:0o600});
}
if (realpathSync(data)!==data || readFileSync(marker,"utf8")!==dir) throw new Error("Not a preview cluster");
if (command==="stop" || command==="restart") ctl("-m","fast","stop");
if (command!=="stop") ctl("-l",join(dir,"pg.log"),"-o","-k "+dir+" -c listen_addresses=''","start");
console.log(dir);
