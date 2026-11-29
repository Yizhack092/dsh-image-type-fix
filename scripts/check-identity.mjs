import fs from 'node:fs';
const p = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const patch = fs.readFileSync('cordis.patch.yml', 'utf8');
const client = fs.readFileSync('client.js', 'utf8');
const problems = [];
if (p.private) problems.push('package must be publishable: remove private');
if (!patch.includes("name: '" + p.name + "'")) problems.push('cordis.patch.yml name mismatch');
if (!client.includes("id: '" + p.name + "'")) problems.push('client.js id mismatch');
if (!p.publishConfig || p.publishConfig.access !== 'public') problems.push('publishConfig.access must be public');
if (problems.length) { problems.forEach((x) => console.error(x)); process.exit(1); }
console.log('npm identity ok:', p.name);
