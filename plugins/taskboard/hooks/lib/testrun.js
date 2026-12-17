'use strict';
/**
 * What the trace hook reports: a file's content hash, and whether a Bash command was a test run that passed.
 */
const fs = require('fs');
const crypto = require('crypto');

function fileHash(file) {
  try {
    const st = fs.statSync(file);
    if (st.size > 2 * 1024 * 1024) return `size:${st.size}:${Math.round(st.mtimeMs)}`;
    return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
  } catch { return 'deleted'; }
}

// test commands of common build tools
const TEST_RE = /(^|[\s;&|(])((\.\/)?gradlew?(\.bat)?\b[^\n]*\b(test|check|build)\b|mvnw?\b[^\n]*\b(test|verify|install)\b|(npm|pnpm|yarn|bun)\s+(run\s+)?test\b|npx\s+(jest|vitest|playwright)\b|(jest|vitest)\b(\s|$)|pytest\b|python3?\s+-m\s+pytest\b|go\s+test\b|cargo\s+test\b|dotnet\s+test\b)/;

/** Pass / fail and a short summary from a test run's output (exit code first, when the hook gets one). */
function testOutcome(out, exitCode) {
  const o = String(out || '');
  let passed = null; let failed = null; let m;
  if ((m = /Tests:\s+(?:(\d+) failed,\s+)?(?:\d+ skipped,\s+)?(\d+) passed/.exec(o))) { failed = Number(m[1] || 0); passed = Number(m[2]); } // jest
  else if ((m = /Tests\s+(?:(\d+) failed\s*\|\s*)?(\d+) passed/.exec(o))) { failed = Number(m[1] || 0); passed = Number(m[2]); } // vitest
  else if ((m = /=+ (?:(\d+) failed, )?(\d+) passed/.exec(o)) || (m = /=+ (\d+) failed(?:, (\d+) passed)?/.exec(o))) { // pytest
    if (/=+ \d+ failed/.test(m[0]) && !/passed.*failed/.test(m[0])) { failed = Number(m[1]); passed = Number(m[2] || 0); } else { failed = Number(m[1] || 0); passed = Number(m[2]); }
  } else if ((m = /test result: \w+\. (\d+) passed; (\d+) failed/.exec(o))) { passed = Number(m[1]); failed = Number(m[2]); } // cargo
  else if ((m = /Tests run: (\d+), Failures: (\d+), Errors: (\d+)/g.exec(o))) { const all = [...o.matchAll(/Tests run: (\d+), Failures: (\d+), Errors: (\d+)/g)].pop(); const run = Number(all[1]); failed = Number(all[2]) + Number(all[3]); passed = run - failed; } // maven
  else if ((m = /(\d+) tests? completed, (\d+) failed/.exec(o))) { failed = Number(m[2]); passed = Number(m[1]) - failed; } // gradle
  const failText = /BUILD FAILED|BUILD FAILURE|\bFAILED\b|^FAIL\b|\b\d+ failed\b|Exit code [1-9]/m.test(o);
  const okText = /BUILD SUCCESSFUL|BUILD SUCCESS\b|^ok\s|\ball \d+ passed\b|\b\d+ passed\b/m.test(o);
  let ok;
  if (exitCode != null && exitCode !== '') ok = Number(exitCode) === 0;
  else if (failed != null) ok = failed === 0;
  else if (failText) ok = false;
  else if (okText) ok = true;
  else return null; // can't tell: change nothing
  const summary = passed != null ? `${passed} passed${failed ? `, ${failed} failed` : ''}` : null;
  return { ok, summary };
}

module.exports = { fileHash, TEST_RE, testOutcome };
