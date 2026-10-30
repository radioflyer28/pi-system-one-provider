import net from 'node:net';
import tls from 'node:tls';
import http from 'node:http';
import https from 'node:https';
import dgram from 'node:dgram';
import { syncBuiltinESMExports } from 'node:module';

// Accidental-network guard, not a sandbox for hostile code. Tests inject fake fetches.
const blocked = () => { throw new Error('TEST_NETWORK_FORBIDDEN'); };
net.connect = net.createConnection = net.Socket.prototype.connect = blocked;
tls.connect = blocked;
http.request = http.get = https.request = https.get = blocked;
dgram.createSocket = blocked;
globalThis.fetch = async () => blocked();
syncBuiltinESMExports();
