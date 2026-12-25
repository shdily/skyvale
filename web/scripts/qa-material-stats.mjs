import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const worker = fileURLToPath(new URL('./qa-material-stats.py', import.meta.url));
const result = spawnSync(process.env.ECHO_REVIEW_PYTHON || 'python', [worker, ...process.argv.slice(2)], {
  stdio: 'inherit',
});
if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
