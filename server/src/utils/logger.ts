export const logger = {
  info(msg: string, meta?: Record<string, unknown>) {
    if (process.env.NODE_ENV === 'test' && process.env.TEST_LOGS !== 'true') return;
    console.log(
      JSON.stringify({ level: 'info', ts: new Date().toISOString(), msg, ...meta }),
    );
  },
  warn(msg: string, meta?: Record<string, unknown>) {
    if (process.env.NODE_ENV === 'test' && process.env.TEST_LOGS !== 'true') return;
    console.warn(
      JSON.stringify({ level: 'warn', ts: new Date().toISOString(), msg, ...meta }),
    );
  },
  error(msg: string, meta?: Record<string, unknown>) {
    if (process.env.NODE_ENV === 'test' && process.env.TEST_LOGS !== 'true') return;
    console.error(
      JSON.stringify({ level: 'error', ts: new Date().toISOString(), msg, ...meta }),
    );
  },
};
