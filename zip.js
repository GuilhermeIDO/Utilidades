// ZIP simples: grava sem compressão (as fotos já são JPEG) e lê com ou sem compressão.
const Zip = (() => {
  const T = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
  const crc = b => { let c = -1; for (let i = 0; i < b.length; i++) c = T[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const cab = campos => {   // [tamanho, valor]
    const d = new DataView(new ArrayBuffer(campos.reduce((s, c) => s + c[0], 0))); let p = 0;
    for (const [t, v] of campos) { t === 4 ? d.setUint32(p, v, true) : d.setUint16(p, v, true); p += t; }
    return d.buffer;
  };
  const criar = () => {
    const partes = [], indice = []; let pos = 0, n = 0, tam = 0;
    const d = new Date(), hora = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, dia = d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate();
    return {
      juntar(nome, dados) {
        const b = typeof dados === 'string' ? new TextEncoder().encode(dados) : new Uint8Array(dados), nm = new TextEncoder().encode(nome);
        const comum = [[2, 20], [2, 0x800], [2, 0], [2, hora], [2, dia], [4, crc(b)], [4, b.length], [4, b.length], [2, nm.length], [2, 0]];
        partes.push(new Blob([cab([[4, 0x04034b50], ...comum]), nm, b]));
        indice.push(cab([[4, 0x02014b50], [2, 20], ...comum, [2, 0], [2, 0], [2, 0], [4, 0], [4, pos]]), nm);
        pos += 30 + nm.length + b.length; tam += 46 + nm.length; n++;
      },
      fechar: () => new Blob([...partes, ...indice, cab([[4, 0x06054b50], [2, 0], [2, 0], [2, n], [2, n], [4, tam], [4, pos], [2, 0]])], {type: 'application/zip'}),
    };
  };
  const ler = async arq => {
    const ini = Math.max(0, arq.size - 65557), fim = new DataView(await arq.slice(ini).arrayBuffer());
    let p = fim.byteLength - 22; while (p >= 0 && fim.getUint32(p, true) !== 0x06054b50) p--;
    if (p < 0) throw new Error('zip');
    const tam = fim.getUint32(p + 12, true), off = fim.getUint32(p + 16, true);
    const d = new DataView(await arq.slice(off, off + tam).arrayBuffer()), itens = new Map();
    for (let q = 0; q + 46 <= d.byteLength && d.getUint32(q, true) === 0x02014b50;) {
      const nn = d.getUint16(q + 28, true);
      itens.set(new TextDecoder().decode(new Uint8Array(d.buffer, q + 46, nn)), {modo: d.getUint16(q + 10, true), comp: d.getUint32(q + 20, true), pos: d.getUint32(q + 42, true)});
      q += 46 + nn + d.getUint16(q + 30, true) + d.getUint16(q + 32, true);
    }
    return {
      nomes: [...itens.keys()],
      async abrir(nome) {
        const i = itens.get(nome); if (!i) return null;
        const c = new DataView(await arq.slice(i.pos, i.pos + 30).arrayBuffer()), a = i.pos + 30 + c.getUint16(26, true) + c.getUint16(28, true);
        const b = arq.slice(a, a + i.comp);
        return i.modo === 0 ? b.arrayBuffer() : new Response(b.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
      },
    };
  };
  return {criar, ler};
})();
