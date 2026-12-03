import { execFile } from 'node:child_process';
import { access, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

async function windowsExecutable(command, cwd) {
  const directories = path.basename(command) === command
    ? [cwd, ...String(process.env.Path || process.env.PATH || '').split(path.delimiter)] : [cwd];
  const name = path.extname(command) ? command : `${command}.exe`;
  for (const directory of directories) {
    if (!directory) continue;
    const filename = path.resolve(directory.replace(/^"|"$/g, ''), name);
    try { await access(filename); return filename; } catch (error) {
      if (!['ENOENT', 'ENOTDIR', 'EACCES'].includes(error.code)) throw error;
    }
  }
  return null;
}

export async function runPdfTool(command, args, options = {}) {
  const executable = process.platform === 'win32' ? await windowsExecutable(command, options.cwd || process.cwd()) : null;
  if (executable) {
    const files = await readdir(path.dirname(await realpath(executable)));
    if (files.some(name => /^miktex\d+-app\.dll$/i.test(name))) {
      // MiKTeX processes these switches before it loads its package database or logging configuration.
      args = ['--miktex-disable-installer', '--miktex-disable-maintenance', '--miktex-disable-diagnose', ...args];
    }
  }
  return run(executable || command, args, { ...options, windowsHide: true });
}
