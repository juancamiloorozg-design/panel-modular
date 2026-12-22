import { createServer } from 'node:http';
import { neon } from '@neondatabase/serverless';
import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { createNeonRepository } from './neon/repository.js';
import { createFirebaseAuth } from './neon/firebase-auth.js';
import { createHostedOffice } from './server-hosted.js';

const origin = process.env.OFICIO_ORIGIN;
const supabaseUrl = process.env.SUPABASE_URL;
const publicKey = process.env.SUPABASE_PUBLISHABLE_KEY;
const serviceKey = process.env.SUPABASE_SECRET_KEY;
const adminOrigins = (process.env.OFICIO_ADMIN_ORIGINS ?? '').split(',').map(value => value.trim()).filter(Boolean);
const pilotEmails = (process.env.OFICIO_PILOT_EMAILS ?? '').split(',').map(value => value.trim()).filter(Boolean);

function firebaseServer() {
  const connection = process.env.DATABASE_URL;
  const credentialJson = process.env.OFICIO_FIREBASE_SERVICE_ACCOUNT;
  const apiKey = process.env.OFICIO_FIREBASE_API_KEY;
  const projectId = process.env.OFICIO_FIREBASE_PROJECT_ID;
  if (!origin || !connection || !credentialJson || !apiKey || !projectId || !pilotEmails.length) {
    return unavailable();
  }
  const serviceAccount = JSON.parse(credentialJson);
  if (serviceAccount.project_id !== projectId) return unavailable();
  const firebaseApp = initializeApp({ projectId, credential: cert(serviceAccount) });
  const sql = neon(connection);
  const repository = createNeonRepository((statement, parameters) => sql.query(statement, parameters));
  const auth = createFirebaseAuth({ admin: getAuth(firebaseApp), apiKey, repository });
  return createHostedOffice({
    origin, pilotEmails, adminOrigins, hostedBackend: { ...auth, rpc: repository.rpc },
  });
}

function unavailable() {
  return createServer((_request, response) => {
    response.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end('Oficio está pendiente de configuración.');
  });
}

const server = process.env.OFICIO_AUTH_PROVIDER === 'firebase'
  ? firebaseServer()
  : origin && supabaseUrl && publicKey && serviceKey && pilotEmails.length
  ? createHostedOffice({ origin, supabaseUrl, publicKey, serviceKey, pilotEmails })
  : unavailable();

export default server;

if (import.meta.main && !process.env.VERCEL) server.listen(Number(process.env.PORT ?? 3000));
