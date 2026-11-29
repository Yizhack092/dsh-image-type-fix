import fs from 'node:fs';
const c = JSON.parse(fs.readFileSync('catalog.json', 'utf8'));
const e = c.plugins.find((p) => p.npm);
const problems = [];
if (!e) problems.push('catalog entry must carry an npm field for registry installs');
else {
  if (!/^[a-z0-9-~][a-z0-9-._~]*$/.test(e.npm)) problems.push('invalid npm name: ' + e.npm);
  if (e.install !== e.npm) problems.push('install must equal the npm name');
  if (e.tarball) problems.push('remove tarball: npm field takes precedence for installs');
  if (!/^https?:\/\//.test(e.url)) problems.push('catalog url must be http(s)');
  if (!Array.isArray(e.category) || e.category.length === 0) problems.push('catalog category required');
}
if (problems.length) { problems.forEach((x) => console.error(x)); process.exit(1); }
console.log('catalog npm target ok:', e.npm);
