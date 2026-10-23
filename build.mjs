// Assemble src/ into dist/index.html.  Usage: node build.mjs [production|staging]
import fs from 'node:fs'; import path from 'node:path';
const target = process.argv[2] || process.env.APP_ENV || 'production';
const root = path.dirname(new URL(import.meta.url).pathname);
const rd = f => fs.readFileSync(path.join(root, f), 'utf8');
function env(name) {
  const f = path.join(root, 'env', `.env.${name}`);
  if (!fs.existsSync(f)) { console.error(`Manque env/.env.${name} (copiez env/.env.${name}.example)`); process.exit(1); }
  const o = {}; for (const l of fs.readFileSync(f, 'utf8').split('\n')) { const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/); if (m) o[m[1]] = m[2]; }
  return o;
}
const e = env(target);
for (const k of ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY']) if (!e[k] || /VOTRE|YOUR/.test(e[k])) { console.error(`${k} manquant dans env/.env.${target}`); process.exit(1); }
const js = fs.readdirSync(path.join(root, 'src/js')).filter(f => f.endsWith('.js')).sort().map(f => rd('src/js/' + f)).join('');
let html = rd('src/head.html') + rd('src/styles.css') + rd('src/mid.html') + rd('src/body.html') + js + rd('src/tail.html');
const rep = (re, to) => { if (!re.test(html)) throw new Error('motif introuvable: ' + re); html = html.replace(re, () => to); };
rep(/const SUPABASE_URL = '[^']*'/, `const SUPABASE_URL = '${e.SUPABASE_URL}'`);
rep(/const SUPABASE_ANON_KEY = '[^']*'/, `const SUPABASE_ANON_KEY = '${e.SUPABASE_PUBLISHABLE_KEY}'`);
rep(/<link rel="preconnect" href="https:\/\/cdn\.jsdelivr\.net"/, `<link rel="preconnect" href="${e.SUPABASE_URL}" crossorigin>\n<link rel="preconnect" href="https://cdn.jsdelivr.net"`); // connexion anticipée à Supabase
if (target !== 'production') {
  rep(/<body>/, `<body>\n<div style="position:fixed;top:0;left:0;right:0;z-index:99999;background:#d97706;color:#fff;font:700 12px sans-serif;text-align:center;padding:3px">ENVIRONNEMENT DE TEST (${target.toUpperCase()}) – données fictives uniquement</div>`);
  rep(/<title>/, '<title>[TEST] ');
}
if (e.SENTRY_DSN) { // optionnel : alertes d'erreurs navigateur (voir docs/MONITORING.md)
  const s = `<script src="https://browser.sentry-cdn.com/8.33.1/bundle.min.js" crossorigin="anonymous"></script>\n<script>window.Sentry&&Sentry.init({dsn:'${e.SENTRY_DSN}',environment:'${target}'})</script>\n`;
  rep(/<\/head>/, s + '</head>');
}
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/index.html'), html);
if (fs.existsSync(path.join(root, 'public'))) { // manifest, service worker, icons, APK download page
  fs.cpSync(path.join(root, 'public'), path.join(root, 'dist'), { recursive: true });
  if (fs.existsSync(path.join(root, 'public/assetlinks.json'))) { // Android verification file must be served at /.well-known/assetlinks.json
    fs.mkdirSync(path.join(root, 'dist/.well-known'), { recursive: true });
    fs.renameSync(path.join(root, 'dist/assetlinks.json'), path.join(root, 'dist/.well-known/assetlinks.json'));
  }
}
// contrôle de syntaxe du JS assemblé
new Function(js.replace(/^[\s\S]*$/, m => m)); 
console.log(`dist/index.html (${target}) : ${(html.length / 1024).toFixed(0)} Ko`);
