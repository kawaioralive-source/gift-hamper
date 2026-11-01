import { connect as connectTls } from 'node:tls';

type MailMessage = { to: string; subject: string; text: string };

function readSmtpResponses(socket: ReturnType<typeof connectTls>) {
  let buffer = '';
  const queuedLines: string[] = [];
  let waiter: { lines: string[]; resolve: (value: string) => void; reject: (error: Error) => void } | null = null;

  const flush = () => {
    while (waiter && queuedLines.length) {
      const line = queuedLines.shift()!;
      waiter.lines.push(line);
      if (/^\d{3} /.test(line)) {
        const active = waiter;
        waiter = null;
        active.resolve(active.lines.join('\n'));
      }
    }
  };

  socket.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    queuedLines.push(...lines.map((line) => line.replace(/\r$/, '')));
    flush();
  });
  socket.on('error', (error) => {
    if (waiter) {
      const active = waiter;
      waiter = null;
      active.reject(error);
    }
  });

  return () => new Promise<string>((resolve, reject) => {
    if (waiter) return reject(new Error('SMTP response already pending'));
    waiter = { lines: [], resolve, reject };
    flush();
  });
}

function expectCode(response: string, expected: string) {
  if (!response.split('\n').some((line) => line.startsWith(`${expected} `))) {
    throw new Error('SMTP server rejected a request');
  }
}

function encodedSubject(subject: string) {
  return `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
}

export function isSmtpConfigured() {
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASSWORD);
}

export async function sendSmtpMail(message: MailMessage) {
  const username = process.env.SMTP_USER?.trim();
  const password = process.env.SMTP_PASSWORD?.replace(/\s+/g, '');
  if (!username || !password) return false;

  const host = process.env.SMTP_HOST?.trim() || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT || 465);
  if (port !== 465) throw new Error('Corporate SMTP requires the TLS submission port 465');

  const socket = connectTls({ host, port, servername: host, timeout: 15000 });
  socket.setTimeout(15000, () => socket.destroy(new Error('SMTP connection timed out')));
  const readResponse = readSmtpResponses(socket);

  const command = async (value: string, expected: string) => {
    socket.write(`${value}\r\n`);
    expectCode(await readResponse(), expected);
  };

  try {
    expectCode(await readResponse(), '220');
    await command('EHLO kawaiora.com', '250');
    await command('AUTH LOGIN', '334');
    await command(Buffer.from(username, 'utf8').toString('base64'), '334');
    await command(Buffer.from(password, 'utf8').toString('base64'), '235');
    await command(`MAIL FROM:<${username}>`, '250');
    await command(`RCPT TO:<${message.to}>`, '250');
    await command('DATA', '354');

    const fromName = (process.env.SMTP_FROM_NAME || 'Kawaiora Corporate Gifting').replace(/[\r\n"<>]/g, '').trim();
    const body = Buffer.from(message.text, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n');
    const mail = [
      `From: "${fromName}" <${username}>`,
      `To: <${message.to}>`,
      `Subject: ${encodedSubject(message.subject)}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      body,
      '.',
      '',
    ].join('\r\n');
    socket.write(mail);
    expectCode(await readResponse(), '250');
    socket.write('QUIT\r\n');
    await readResponse().catch(() => '');
    return true;
  } finally {
    socket.end();
  }
}
