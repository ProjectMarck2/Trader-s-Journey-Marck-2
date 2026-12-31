import nodemailer from 'nodemailer';
import { SMTPServer } from 'smtp-server';
import { simpleParser } from 'mailparser';
import { AddressInfo } from 'net';
import { createMailTransport, ConsoleMailTransport, MailDeliveryError, SmtpMailTransport } from '../../src/modules/mail';
import { buildPasswordChangedEmail, buildPasswordResetEmail, buildResetLink } from '../../src/modules/mail/templates';
import { generateToken } from '../../src/common/tokens';
import { testConfig } from '../support/fixtures';

describe('reset email templates', () => {
  const token = generateToken();

  it('puts the token in the URL fragment, never in the query string', () => {
    const link = buildResetLink('https://app.example.com/reset-password?x=1', token);
    expect(link).toBe(`https://app.example.com/reset-password#token=${token}`);
    expect(new URL(link).search).toBe('');
    expect(new URL(link).hash).toBe(`#token=${token}`);
  });

  it('works with an Android deep link', () => {
    expect(buildResetLink('tradersjourney://reset-password', token)).toBe(`tradersjourney://reset-password#token=${token}`);
  });

  it('describes expiry and one-time use, and escapes HTML', () => {
    const m = buildPasswordResetEmail({ to: 'a@b.dev', resetUrlBase: 'https://x.test/r', token, ttlMinutes: 30 });
    expect(m.to).toBe('a@b.dev');
    expect(m.subject).toBe("Reset your Trader's Journey password");
    expect(m.text).toContain('30 minutes');
    expect(m.text).toContain('one use only');
    expect(m.text).toContain(`#token=${token}`);
    expect(m.html).toContain("Trader&#39;s Journey");
    expect(m.html).not.toContain("Trader's Journey"); // raw apostrophe must be escaped
  });

  it('the password-changed notice contains no token or link', () => {
    const m = buildPasswordChangedEmail({ to: 'a@b.dev' });
    expect(m.text).not.toMatch(/https?:\/\//);
    expect(m.text).not.toContain('token');
  });
});

describe('transport selection', () => {
  it('uses the console transport for development configuration', () => {
    expect(createMailTransport(testConfig())).toBeInstanceOf(ConsoleMailTransport);
  });

  it('uses SMTP when configured', () => {
    const t = createMailTransport(testConfig({ MAIL_TRANSPORT: 'smtp', SMTP_HOST: 'localhost', MAIL_FROM: 'a@b.dev' }));
    expect(t).toBeInstanceOf(SmtpMailTransport);
  });

  it('the console transport refuses to exist in production', () => {
    expect(() => new ConsoleMailTransport('production')).toThrow(/must not be used in production/);
    const lines: string[] = [];
    void new ConsoleMailTransport('development', (l) => lines.push(l)).send({ to: 'a@b.dev', subject: 's', text: 'body', html: '<p>x</p>' });
    expect(lines[0]).toContain('[DEV MAIL]');
  });
});

describe('SMTP transport', () => {
  it('maps a message onto nodemailer without adding or dropping fields', async () => {
    const json = nodemailer.createTransport({ jsonTransport: true });
    const transport = new SmtpMailTransport(json, 'Trader <no-reply@tj.test>');
    let captured: any;
    const spy = { sendMail: async (o: any) => { captured = await json.sendMail(o); return captured; } };
    await new SmtpMailTransport(spy, 'Trader <no-reply@tj.test>').send({ to: 'u@x.dev', subject: 'Hi', text: 'plain', html: '<b>h</b>' });
    const msg = JSON.parse(captured.message);
    expect(msg).toMatchObject({ subject: 'Hi', text: 'plain', html: '<b>h</b>' });
    expect(msg.to).toEqual([{ address: 'u@x.dev', name: '' }]);
    expect(msg.from.address).toBe('no-reply@tj.test');
    expect(transport).toBeDefined();
  });

  it('delivers over a real SMTP connection with authentication', async () => {
    const received: Array<{ raw: string; user?: string }> = [];
    const server = new SMTPServer({
      secure: false, disabledCommands: ['STARTTLS'], allowInsecureAuth: true,
      onAuth(auth, _s, cb) {
        if (auth.username === 'mailer' && auth.password === 'mailer-secret') cb(null, { user: auth.username });
        else cb(new Error('bad credentials'));
      },
      onData(stream, session, cb) {
        let raw = '';
        stream.on('data', (d) => (raw += d.toString()));
        stream.on('end', () => { received.push({ raw, user: (session.user as string) }); cb(); });
      },
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.server.address() as AddressInfo).port;
    try {
      const transport = SmtpMailTransport.fromSettings({
        host: '127.0.0.1', port, tls: 'none', user: 'mailer', pass: 'mailer-secret', from: 'no-reply@tj.test',
      });
      await transport.send({ to: 'trader@x.dev', subject: 'Reset', text: 'hello text', html: '<p>hello html</p>' });
      expect(received).toHaveLength(1);
      const parsed = await simpleParser(received[0].raw);
      expect(parsed.subject).toBe('Reset');
      expect(parsed.text).toContain('hello text');
      expect(parsed.to).toMatchObject({ text: 'trader@x.dev' });
      expect(received[0].user).toBe('mailer');

      const wrongLogin = SmtpMailTransport.fromSettings({ host: '127.0.0.1', port, tls: 'none', user: 'mailer', pass: 'wrong', from: 'a@b.dev' });
      await expect(wrongLogin.send({ to: 'a@b.dev', subject: 's', text: 't', html: 'h' })).rejects.toBeInstanceOf(MailDeliveryError);
    } finally {
      await new Promise((r) => server.close(() => r(undefined)));
    }
  });

  it('wraps connection failures in MailDeliveryError', async () => {
    const transport = SmtpMailTransport.fromSettings({ host: '127.0.0.1', port: 1, tls: 'none', from: 'a@b.dev' });
    const err = await transport.send({ to: 'a@b.dev', subject: 's', text: 't', html: 'h' }).catch((e) => e);
    expect(err).toBeInstanceOf(MailDeliveryError);
    expect(err.message).toBe('SMTP delivery failed');
  });
});
