// Read only the Ethereum address record from mainnet. Never follow
// resolver-supplied URLs or send a wallet or account token to an RPC.
import { createClient, fallback, http } from 'viem';
import { mainnet } from 'viem/chains';
import { getEnsAddress, normalize } from 'viem/ens';

const rpc = createClient({
  chain: mainnet,
  ccipRead: false,
  transport: fallback(['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org'].map(url =>
    http(url, { timeout: 3500, retryCount: 0 })), { retryCount: 0 })
});
const cache = new Map(), pending = new Map();
const unavailable = {status:503, body:{ok:false, error:'ENS is unavailable. Try again or paste the address.'}};

async function read(name) {
  const address = await getEnsAddress(rpc, {name});
  const result = address
    ? {status:200, body:{ok:true, name, address}}
    : {status:404, body:{ok:false, error:'No Ethereum address set for this name.'}};
  if (cache.size >= 256) cache.delete(cache.keys().next().value);
  cache.set(name, {result, until: Date.now() + (address ? 60000 : 10000)});
  return result;
}

export async function resolveName(input) {
  let name;
  try { name = normalize(input); } catch {
    return {status:400, body:{ok:false, error:'Check the ENS name.'}};
  }
  const kept = cache.get(name);
  if (kept && kept.until > Date.now()) return kept.result;
  if (pending.has(name)) return pending.get(name);
  if (pending.size >= 16) return unavailable;
  const task = read(name).catch(() => unavailable).finally(() => pending.delete(name));
  pending.set(name, task);
  return task;
}
