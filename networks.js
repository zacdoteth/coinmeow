var NETWORKS = (function() {
  "use strict";
  const names = { solana: "Solana", eth: "Ethereum", bitcoin: "Bitcoin" };
  const symbols = { solana: "SOL", eth: "ETH", bitcoin: "BTC" };
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  function address(s) {
    if (typeof s !== "string") return null;
    if (/^0x[a-fA-F0-9]{40}$/.test(s)) return "eth";
    if (/^bc1[qp][ac-hj-np-z02-9]{38}(?:[ac-hj-np-z02-9]{20})?$/i.test(s) && (s === s.toLowerCase() || s === s.toUpperCase())) return "bitcoin";
    if (!/^[1-9A-HJ-NP-Za-km-z]{26,44}$/.test(s)) return null;
    let n = 0n;
    for (const ch of s) n = n * 58n + BigInt(alphabet.indexOf(ch));
    const bytes = s.match(/^1*/)[0].length + (n ? Math.ceil(n.toString(2).length / 8) : 0);
    if (bytes === 25 && /^[13]/.test(s)) return "bitcoin";
    return bytes === 32 ? "solana" : null;
  }
  function ens(s) {
    return typeof s === "string" && s.length <= 240 && /^(?:[\p{L}\p{M}\p{N}\p{S}\u200d_-]+\.)+eth$/iu.test(s);
  }
  return { address, names, symbols, ens };
})();
if (typeof module !== "undefined") module.exports = NETWORKS;
