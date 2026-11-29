// Creates the account settings for AUTH_USERS on your own computer.
//
//   node security/make-user.js
//
// Passwords are typed here and never shown or sent anywhere. The output holds password hashes and
// authenticator secrets: paste it into the server's AUTH_USERS setting and keep it private.
const { hashPassword, available } = require('./password');
const { newSecret, verifyCode } = require('./totp');
const { parseUsers } = require('./users');

function read(question, hidden) {
  if (!process.stdin.isTTY) return Promise.reject(new Error('Run this in an interactive terminal.'));
  return new Promise((resolve) => {
    process.stdout.write(question);
    let value = '';
    const onData = (chunk) => {
      for (const ch of chunk.toString('utf8')) {
        if (ch === '\r' || ch === '\n') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.off('data', onData);
          process.stdout.write('\n');
          return resolve(value);
        }
        if (ch === '\u0003') { process.stdin.setRawMode(false); process.exit(1); }
        const erase = ch === '\u007f' || ch === '\b';
        if (!hidden && (!erase || value)) process.stdout.write(erase ? '\b \b' : ch);
        value = erase ? value.slice(0, -1) : value + ch;
      }
    };
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('data', onData);
  });
}

async function main() {
  if (!available) throw new Error('Node 24.7 or newer is needed.');
  const users = [];
  do {
    const name = (await read('\nUser name (3-32: a-z 0-9 . _ -): ', false)).trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(name) || users.some((u) => u.name === name)) throw new Error('That name is not acceptable.');
    const role = users.length ? ((await read('Role (admin / employee): ', false)).trim() || 'employee') : 'admin';
    if (!users.length) console.log('The first account is the administrator.');
    const password = await read('Password (12 or more characters, hidden): ', true);
    if (password !== (await read('Type it again: ', true))) throw new Error('The passwords differ.');
    const secret = newSecret();
    console.log('\nAdd this key to an authenticator app (manual entry, time-based). Shown only now:');
    console.log(`  ${secret.match(/.{1,4}/g).join(' ')}`);
    if (verifyCode(secret, (await read('Type the 6-digit code the app shows: ', false)).trim()) === null) {
      throw new Error('The code did not match. Nothing was saved; run it again.');
    }
    users.push({ name, role, password: await hashPassword(password), totp: secret });
  } while ((await read('\nAdd another user? (y/N): ', false)).trim().toLowerCase() === 'y');

  const value = Buffer.from(JSON.stringify(users)).toString('base64');
  parseUsers(value); // same checks the server makes
  console.log('\nAUTH_USERS value (private; it replaces every account):\n');
  console.log(value);
}

main().catch((err) => {
  console.error(`FAILED: ${err.message}`);
  process.exitCode = 1;
});
