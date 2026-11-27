import { createServer } from 'node:http';
import { createHostedOffice } from './server-hosted.js';

const origin = process.env.OFICIO_ORIGIN;
const supabaseUrl = process.env.SUPABASE_URL;
const publicKey = process.env.SUPABASE_PUBLISHABLE_KEY;
const serviceKey = process.env.SUPABASE_SECRET_KEY;
const pilotEmails = (process.env.OFICIO_PILOT_EMAILS ?? '').split(',').map(value => value.trim()).filter(Boolean);

const server = origin && supabaseUrl && publicKey && serviceKey && pilotEmails.length
  ? createHostedOffice({ origin, supabaseUrl, publicKey, serviceKey, pilotEmails })
  : createServer((_request, response) => {
    response.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end('Oficio Piloto está pendiente de configuración.');
  });

export default server;

if (import.meta.main && !process.env.VERCEL) server.listen(Number(process.env.PORT ?? 3000));
