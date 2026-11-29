// Customers are served public/pay.html. The new pay page is not approved, so its output
// is removed: no address, however it is written, can reach it.
const fs = require('fs');
const path = require('path');
const out = path.join(__dirname, '..', 'out');
for (const name of fs.readdirSync(out)) {
  if (name === 'pay' || name.startsWith('pay.')) fs.rmSync(path.join(out, name), { recursive: true, force: true });
}
if (fs.existsSync(path.join(out, 'pay.html'))) throw new Error('pay.html is still in the build output');
