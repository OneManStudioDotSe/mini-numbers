// A mail server for the browser tests: it accepts every message and saves it as a file, so a test can read the
// email reports the app really sent. Plain SMTP without TLS or sign-in, on localhost only.
// Usage: node mail-catcher.js <port> <directory>
const net = require('net');
const fs = require('fs');
const path = require('path');

const [port, dir] = process.argv.slice(2);
fs.rmSync(dir, { recursive: true, force: true });
fs.mkdirSync(dir, { recursive: true });
let saved = 0;

net.createServer((socket) => {
  socket.setEncoding('utf8');
  const reply = (line) => socket.write(`${line}\r\n`);
  let buffer = '';
  let message = null; // the lines of a message while DATA is being read

  reply('220 mail-catcher ready');
  socket.on('data', (chunk) => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\r\n')) >= 0) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (message) {
        if (line === '.') {
          fs.writeFileSync(path.join(dir, `${Date.now()}-${++saved}.eml`), message.join('\r\n'));
          message = null;
          reply('250 saved');
        } else {
          message.push(line.startsWith('..') ? line.slice(1) : line);
        }
        continue;
      }
      const command = line.slice(0, 4).toUpperCase();
      if (command === 'EHLO' || command === 'HELO') reply('250 mail-catcher');
      else if (command === 'DATA') { message = []; reply('354 end with a line holding only a dot'); }
      else if (command === 'QUIT') { reply('221 bye'); socket.end(); }
      else reply('250 ok'); // MAIL FROM, RCPT TO, RSET, NOOP
    }
  });
  socket.on('error', () => {});
}).listen(Number(port), '127.0.0.1');
