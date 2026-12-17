'use strict';
/**
 * Files the board writes into a project, only on the user's click and never over a foreign file.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const board = require('../board');

module.exports = {
  /** 1.21: writes a release draft to <project>/.taskboard/releases/<version>.md, only on click and never over a foreign file. */
  writeRelease(a) {
    const r = (this.state.releases || []).find((x) => x.id === (a && a.id));
    if (!r) throw new Error('Release not found');
    const { markdown } = board.apply(this.state, 'releaseDraft', { id: r.id }).result;
    let real; try { real = fs.realpathSync(r.project); } catch { throw new Error('The project folder was not found'); }
    const tb = path.join(real, '.taskboard'); const dir = path.join(tb, 'releases');
    for (const d of [tb, dir]) { try { const st = fs.lstatSync(d); if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(`${path.basename(d)} in the project is not a plain folder`); } catch (e) { if (e.code !== 'ENOENT') throw e; fs.mkdirSync(d); } }
    try { fs.writeFileSync(path.join(tb, '.gitignore'), '# written by the taskboard: attachments stay out of git\n*\n', { flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
    const name = `${String(r.version).replace(/[^\w.-]+/g, '-').replace(/^[.-]+/, '') || 'release'}.md`;
    const file = path.join(dir, name);
    let st = null; try { st = fs.lstatSync(file); } catch { /* new file */ }
    if (st && (st.isSymbolicLink() || !fs.readFileSync(file, 'utf8').startsWith('<!-- taskboard release -->'))) throw new Error(`${name} already exists and was not written by the taskboard. Copy the Markdown instead.`);
    fs.writeFileSync(file, markdown + '\n');
    return { file: file.replace(os.homedir(), '~') };
  },

  /** Writes the project's decision log to DECISIONS.md in the project root, only on the user's click and never over a foreign file. */
  writeDecisions(a) {
    const p = a && a.project;
    if (!p || !this.state.projects[p]) throw new Error('Project not found on the board');
    if (!path.isAbsolute(p) || !fs.existsSync(p)) throw new Error('The project folder was not found');
    // another name is allowed: a plain .md file name in the project root, nothing else
    const name = a.name ? String(a.name).trim() : 'DECISIONS.md';
    if (!/^[\w.-]{1,80}\.md$/.test(name) || name.startsWith('.')) throw new Error('Use a plain file name ending in .md');
    const file = path.join(p, name);
    if (fs.existsSync(file) && !fs.readFileSync(file, 'utf8').startsWith('<!-- taskboard decisions -->')) { const e = new Error(`${name} already exists and was not written by the taskboard. Choose another name or copy the Markdown.`); e.foreign = true; throw e; }
    const { markdown } = board.apply(this.state, 'decisions', { project: p }).result;
    fs.writeFileSync(file, markdown + '\n');
    return { file: file.replace(os.homedir(), '~') };
  },
};
