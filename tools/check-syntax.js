// Syntax-check the text/babel script inside index.html using babel-standalone.
const fs = require('fs');
const Babel = require(require('path').join(process.env.TEMP, 'babelcheck', 'lib', 'babel.min.js'));
const html = fs.readFileSync('D:/ccfb/runs/45112/workspace/index.html', 'utf8');
const m = html.match(/<script type="text\/babel"[^>]*>([\s\S]*?)<\/script>/);
if (!m) { console.error('NO BABEL SCRIPT FOUND'); process.exit(1); }
try {
  const out = Babel.transform(m[1], { presets: ['react'] });
  // Also parse the compiled output to catch anything odd downstream.
  new Function(out.code);
  console.log('OK: JSX compiled,', out.code.length, 'chars of JS');
} catch (e) {
  console.error('SYNTAX ERROR:', e.message);
  process.exit(1);
}
