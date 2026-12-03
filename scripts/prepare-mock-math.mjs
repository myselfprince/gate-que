import fs from 'node:fs/promises';

const components = new URL('../node_modules/mathjax/es5/', import.meta.url);
const license = new URL('../LICENSE', components);
const destination = new URL('../public/vendor/mathjax/', import.meta.url);

try {
  await fs.access(new URL('tex-mml-chtml.js', components));
  await fs.access(license);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  console.error('Local MathJax files are missing. Run npm ci in the workspace, then retry.');
  process.exit(1);
}

// Pin and serve the complete component tree, including dynamically loaded TeX
// extensions and fonts, so mock attempts do not depend on a third-party CDN.
await fs.mkdir(destination, { recursive: true });
await fs.cp(components, destination, { recursive: true });
await fs.copyFile(license, new URL('LICENSE', destination));
console.log('Local mock math components prepared.');
