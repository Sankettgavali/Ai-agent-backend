// sessionStore.js
const SESSION_DURATION = 60 * 60 * 1000; // 1 hour

const sessions = new Map();

export function getSession(userId) {
  const session = sessions.get(userId);
  if(!session) return null
  return session;
}

export function createSession(userId) {
  const newSession = {
    createdAt: Date.now(),
    history: [],           // chat history
    pendingIntent: null,   // e.g. "get_sum"
    pendingArgs: {},       // e.g. { a: 2 } but missing b
  };
  sessions.set(userId, newSession);
  return newSession;
}

export function updateSession(userId, data) {
  const session = getSession(userId) || createSession(userId);
  Object.assign(session, data);
  sessions.set(userId, session);
}
